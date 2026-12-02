import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test, { type TestContext } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { calculate } from '../src/core';
import { lookupMetaphysicsTerm } from '../src/systems/terms';
import {
  deletePersonalCase,
  saveDivinationRecord,
  setActiveCaseId,
  togglePersonalCasePin,
  upsertPersonalCase,
} from '../src/v2-ui/cases-store';
import {
  buildLocalDataBackupAsync,
  downloadLocalDataBackupAsync,
  HISTORY_DB_BACKUP_UNAVAILABLE,
} from '../src/v2-ui/data-backup';
import {
  ACTIVE_CASE_ID_STORAGE_KEY,
  DIVINATION_RECORDS_STORAGE_KEY,
  PERSONAL_CASES_STORAGE_KEY,
} from '../src/v2-ui/history-codec';
import { SettingsDataTab } from '../src/app/components/settings/SettingsDataTab';
import { loadGlobalRules } from '../src/web-settings';

function setGlobal(t: TestContext, name: string, value: unknown) {
  const before = Object.getOwnPropertyDescriptor(globalThis, name);
  Object.defineProperty(globalThis, name, { configurable: true, value });
  t.after(() => {
    if (before) Object.defineProperty(globalThis, name, before);
    else Reflect.deleteProperty(globalThis, name);
  });
}

function setupMemoryStorage(t: TestContext, blockedKeys = new Set<string>()) {
  const entries = new Map<string, string>();
  const storage: Storage = {
    get length() { return entries.size; },
    getItem: (key) => entries.get(key) ?? null,
    key: (index) => [...entries.keys()][index] ?? null,
    clear: () => entries.clear(),
    removeItem: (key) => { entries.delete(key); },
    setItem: (key, value) => {
      if (blockedKeys.has(key)) throw new DOMException('quota', 'QuotaExceededError');
      entries.set(key, value);
    },
  };
  setGlobal(t, 'localStorage', storage);
  return storage;
}

test('R14-1: IndexedDB 无法打开时仍阻止无提示假全量导出，但支持显式标记的仅本地备份导出', async (t) => {
  setupMemoryStorage(t);
  setGlobal(t, 'indexedDB', {
    open() {
      const request = {
        error: new DOMException('blocked', 'UnknownError'),
        onerror: null as (() => void) | null,
        onsuccess: null as (() => void) | null,
        onupgradeneeded: null as (() => void) | null,
      };
      queueMicrotask(() => request.onerror?.());
      return request;
    },
  });

  const savedCase = upsertPersonalCase({ name: '本地档案' });
  const input = { question: '本地兜底导出测试' };
  const result = await calculate('tarot', input);
  const record = await saveDivinationRecord({
    method: 'tarot',
    question: input.question,
    inputJson: JSON.stringify(input),
    result,
  });
  assert.ok(record);

  await assert.rejects(
    () => buildLocalDataBackupAsync(),
    (err: unknown) =>
      err instanceof Error &&
      (err as Error & { code?: string }).code === HISTORY_DB_BACKUP_UNAVAILABLE &&
      /无法读取 IndexedDB 中的完整占卜历史/.test(err.message),
  );

  const localOnly = await buildLocalDataBackupAsync(undefined, { localOnly: true });
  const cases = JSON.parse(localOnly.items[PERSONAL_CASES_STORAGE_KEY]!);
  assert.equal(cases[0]?.id, savedCase.id);
  const history = JSON.parse(localOnly.items[DIVINATION_RECORDS_STORAGE_KEY]!);
  assert.equal(history.length, 1);
  assert.equal(history[0]?.id, record.id);
  assert.deepEqual(history[0]?.result?.data, JSON.parse(JSON.stringify(result.data)));

  let downloadedName = '';
  const fakeAnchor = {
    href: '',
    download: '',
    click() { downloadedName = this.download; },
    remove() {},
  };
  setGlobal(t, 'document', {
    createElement: () => fakeAnchor,
    body: { appendChild() {} },
  });
  const BaseUrl = URL;
  class FakeUrl extends BaseUrl {
    static createObjectURL() { return 'blob:r14-local-only'; }
    static revokeObjectURL() {}
  }
  setGlobal(t, 'URL', FakeUrl);

  const downloadInfo = await downloadLocalDataBackupAsync(undefined, { localOnly: true });
  assert.match(downloadInfo.fileName, /^mingyu-local-only-backup-\d{4}-\d{2}-\d{2}\.json$/);
  assert.equal(downloadedName, downloadInfo.fileName);

  const settingsSource = readFileSync(
    new URL('../src/app/components/settings/SettingsDataTab.tsx', import.meta.url),
    'utf8',
  );
  assert.match(settingsSource, /HISTORY_DB_BACKUP_UNAVAILABLE/);
  assert.match(settingsSource, /downloadLocalDataBackupAsync\(undefined,\s*\{\s*localOnly:\s*true\s*\}\)/);
  assert.match(settingsSource, /仅导出本地备份/);
  const markup = renderToStaticMarkup(createElement(SettingsDataTab, {
    open: true,
    hasRemoteAssets: false,
    onRulesRestored: () => loadGlobalRules(),
  }));
  assert.match(markup, /导出备份/);
});

test('R14-2: 仅切换/打开已有档案时最近使用时间写入失败不阻断打开，真实编辑删除仍严格报错', (t) => {
  const blocked = new Set<string>();
  const storage = setupMemoryStorage(t, blocked);
  t.mock.timers.enable({ apis: ['Date'] });

  const first = upsertPersonalCase({ name: '档案甲' });
  const second = upsertPersonalCase({ name: '档案乙' });
  t.mock.timers.tick(1);
  assert.equal(setActiveCaseId(second.id).id, second.id);

  const firstRecencyKey = `mingyu.v2.personalCaseRecency:${first.id}`;
  blocked.add(firstRecencyKey);
  const selected = setActiveCaseId(first.id);
  assert.equal(selected.id, first.id);
  assert.equal(selected.name, '档案甲');
  assert.equal(selected.lastUsedAt, first.lastUsedAt);
  assert.equal(storage.getItem(ACTIVE_CASE_ID_STORAGE_KEY), first.id);
  blocked.delete(firstRecencyKey);

  blocked.add(PERSONAL_CASES_STORAGE_KEY);
  assert.throws(() => upsertPersonalCase({ name: '档案丙' }), /档案保存失败/);
  assert.throws(() => togglePersonalCasePin(first.id), /档案保存失败/);
  assert.throws(() => deletePersonalCase(first.id), /档案保存失败/);

  blocked.delete(PERSONAL_CASES_STORAGE_KEY);
  blocked.add(ACTIVE_CASE_ID_STORAGE_KEY);
  assert.throws(() => setActiveCaseId(second.id), /无法保存当前选中的档案/);
  assert.equal(storage.getItem(ACTIVE_CASE_ID_STORAGE_KEY), first.id);
});

test('R14-3: 术语百科先按原始标题精确匹配再去除括号，太阳/月亮（行星）可直达词条', () => {
  assert.equal(lookupMetaphysicsTerm('太阳（行星）')?.term, '太阳（行星）');
  assert.equal(lookupMetaphysicsTerm('月亮（行星）')?.term, '月亮（行星）');
  assert.equal(lookupMetaphysicsTerm('太阳（行星）', { category: '占星' })?.term, '太阳（行星）');
  assert.equal(lookupMetaphysicsTerm('太阳（行星）', { category: '紫微' })?.term, '太阳（行星）');
  assert.equal(lookupMetaphysicsTerm('太阳', { category: '占星' })?.term, '太阳（行星）');
  assert.equal(lookupMetaphysicsTerm('太阳', { category: '紫微' })?.term, '太阳星');
});
