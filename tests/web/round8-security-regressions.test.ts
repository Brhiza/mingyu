import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, test } from 'node:test';
import {
  COMPATIBILITY_RECORDS_STORAGE_KEY,
  MAX_COMPATIBILITY_RECORDS,
  createDefaultPersonalCase,
  type CompatibilityRecord,
} from '../../src/web/workspace/case-codec';
import { persistCompatibilityRecords } from '../../src/web/workspace/cases-store-compat';
import { restoreLocalItems } from '../../src/web/workspace/backup-local-restore';
import {
  BACKUP_FORMAT_TAG,
  BACKUP_SCHEMA_VERSION,
  MAX_BACKUP_FILE_BYTES,
  parseAndValidateBackupPayload,
} from '../../src/web/workspace/workspace-migrations';
import { characterQueryInput, numberEnergyInput } from '../../src/schemas/reference';

function createMemoryStorage(initial: Record<string, string> = {}): Storage {
  const data = new Map(Object.entries(initial));
  return {
    get length() { return data.size; },
    key: (index: number) => [...data.keys()][index] ?? null,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => { data.set(key, value); },
    removeItem: (key: string) => { data.delete(key); },
    clear: () => { data.clear(); },
  };
}

function makeCompatibilityRecord(id: string, name = id): CompatibilityRecord {
  const person1 = createDefaultPersonalCase({ id: `${id}_p1`, name: '甲', year: '1990', month: '5', day: '15' });
  const person2 = createDefaultPersonalCase({ id: `${id}_p2`, name: '乙', year: '1992', month: '8', day: '20' });
  return {
    id,
    type: 'compatibility',
    name,
    primaryName: person1.name,
    partnerName: person2.name,
    person1,
    person2,
    method: 'bazi-synastry',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
}

describe('Round 8 security regressions', () => {
  test('backup import enforces 128 MiB limit in both UI guard and parser', () => {
    assert.equal(MAX_BACKUP_FILE_BYTES, 128 * 1024 * 1024);
    const oversized = ' '.repeat(MAX_BACKUP_FILE_BYTES + 1);
    assert.throws(() => parseAndValidateBackupPayload(oversized), /128 MB 上限/);

    const valid = parseAndValidateBackupPayload(JSON.stringify({
      format: BACKUP_FORMAT_TAG,
      schemaVersion: BACKUP_SCHEMA_VERSION,
      items: {},
    }));
    assert.deepEqual(valid.items, {});

    const uiSource = readFileSync('src/app/components/settings/SettingsDataTab.tsx', 'utf8');
    const sizeGuardIdx = uiSource.indexOf('file.size > MAX_BACKUP_FILE_BYTES');
    const readTextIdx = uiSource.indexOf('file.text()');
    assert.ok(sizeGuardIdx > 0 && readTextIdx > sizeGuardIdx, 'file.size guard must run before file.text()');
  });

  test('compatibility persistence and backup restore retain undecodable rows and respect their IDs and capacity', () => {
    const futureRow = { id: 'compat_future', schemaVersion: 99, payload: 'keep-me' };
    const idlessRow = { legacyCorrupt: true, note: 'also-keep' };
    const existing = makeCompatibilityRecord('compat_existing');
    const storage = createMemoryStorage({
      [COMPATIBILITY_RECORDS_STORAGE_KEY]: JSON.stringify([null, futureRow, idlessRow, existing]),
    });

    const colliding = makeCompatibilityRecord('compat_future', 'should-not-overwrite');
    const fresh = makeCompatibilityRecord('compat_new', 'new-entry');
    const summary = restoreLocalItems({
      [COMPATIBILITY_RECORDS_STORAGE_KEY]: JSON.stringify([colliding, fresh]),
    }, storage);

    assert.equal(summary.compatibilityAdded, 1);
    const storedAfterImport = JSON.parse(storage.getItem(COMPATIBILITY_RECORDS_STORAGE_KEY)!) as Array<Record<string, unknown>>;
    assert.equal(storedAfterImport.length, 4);
    assert.deepEqual(storedAfterImport.filter((row) => row.id === 'compat_future'), [futureRow]);
    assert.deepEqual(storedAfterImport.filter((row) => row.legacyCorrupt === true), [idlessRow]);
    assert.ok(storedAfterImport.some((row) => row.id === 'compat_existing'));
    assert.ok(storedAfterImport.some((row) => row.id === 'compat_new'));

    persistCompatibilityRecords((live) => ({
      records: live.filter((row) => row.id !== 'compat_new'),
      value: true,
    }), storage);
    const storedAfterDelete = JSON.parse(storage.getItem(COMPATIBILITY_RECORDS_STORAGE_KEY)!) as Array<Record<string, unknown>>;
    assert.equal(storedAfterDelete.length, 3);
    assert.deepEqual(storedAfterDelete.filter((row) => row.id === 'compat_future'), [futureRow]);
    assert.deepEqual(storedAfterDelete.filter((row) => row.legacyCorrupt === true), [idlessRow]);

    // Capacity check must include retained undecodable rows so total never exceeds MAX_COMPATIBILITY_RECORDS.
    const almostFull = [
      { id: 'compat_retained_cap', futureOnly: true },
      ...Array.from({ length: MAX_COMPATIBILITY_RECORDS - 1 }, (_, i) => makeCompatibilityRecord(`compat_cap_${i}`)),
    ];
    const fullStorage = createMemoryStorage({
      [COMPATIBILITY_RECORDS_STORAGE_KEY]: JSON.stringify(almostFull),
    });
    const capSummary = restoreLocalItems({
      [COMPATIBILITY_RECORDS_STORAGE_KEY]: JSON.stringify([makeCompatibilityRecord('compat_overflow')]),
    }, fullStorage);
    assert.equal(capSummary.compatibilityAdded, 0);
    assert.ok(capSummary.failedItems.includes(COMPATIBILITY_RECORDS_STORAGE_KEY));
    const afterCap = JSON.parse(fullStorage.getItem(COMPATIBILITY_RECORDS_STORAGE_KEY)!) as unknown[];
    assert.equal(afterCap.length, MAX_COMPATIBILITY_RECORDS);
  });

  test('reference schemas enforce raw string length limits before trim or normalization', () => {
    const oversizedNumber = numberEnergyInput.safeParse({
      question: '测号码',
      value: `${'-'.repeat(250)}13800138000`,
    });
    assert.equal(oversizedNumber.success, false);
    assert.match(oversizedNumber.error.issues[0]?.message ?? '', /256/);

    const validNumber = numberEnergyInput.safeParse({
      question: '测号码',
      value: ' 1380-0138-000 ',
    });
    assert.equal(validNumber.success, true);

    const oversizedQuery = characterQueryInput.safeParse({
      question: '查汉字',
      query: { kind: 'text', text: `${' '.repeat(128)}甲` },
    });
    assert.equal(oversizedQuery.success, false);
    assert.match(oversizedQuery.error.issues[0]?.message ?? '', /128/);

    const validQuery = characterQueryInput.safeParse({
      question: '查汉字',
      query: { kind: 'text', text: '  𠮷𠀀𪚥  ' },
    });
    assert.equal(validQuery.success, true);
  });
});
