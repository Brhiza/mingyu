import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test, { type TestContext } from 'node:test';
import {
  applyShichenPatchWithPersistence,
  syncShichenReverseSelfState,
} from '../src/app/hooks/useWorkspaceExecution';
import { calculateAshtakoota, NAKSHATRA_YONI } from '../src/systems/vedic/ashtakoota';
import {
  createDefaultPersonalCase,
  saveTemporaryCase,
  trySaveTemporaryCase,
} from '../src/v2-ui/cases-store';

function withMockWindowStorage(
  t: TestContext,
  options: { throwOnSet?: boolean } = {},
): Map<string, string> {
  const store = new Map<string, string>();
  const beforeWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const beforeLocalStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const mockLocalStorage = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      if (options.throwOnSet) {
        throw new Error('QuotaExceededError');
      }
      store.set(key, String(value));
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
  };
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: mockLocalStorage,
  });
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      localStorage: mockLocalStorage,
      dispatchEvent: () => true,
    },
  });
  t.after(() => {
    if (beforeLocalStorage) Object.defineProperty(globalThis, 'localStorage', beforeLocalStorage);
    else Reflect.deleteProperty(globalThis, 'localStorage');
    if (beforeWindow) Object.defineProperty(globalThis, 'window', beforeWindow);
    else Reflect.deleteProperty(globalThis, 'window');
  });
  return store;
}

test('R38-1: 打开已保存命例或切换当前档案时清空临时逆推草稿状态', () => {
  const executionSource = fs.readFileSync(
    path.join(process.cwd(), 'src/app/hooks/useWorkspaceExecution.ts'),
    'utf8',
  );
  const openChartMatch = /const openChartForCase = \(record: PersonalCase\) => \{[\s\S]*?\n  \};/.exec(
    executionSource,
  );
  assert.ok(openChartMatch, '应存在 openChartForCase');
  const openChartBody = openChartMatch[0];
  const clearIdx = openChartBody.indexOf('setEphemeralSelfSeed(null)');
  const setActiveIdx = openChartBody.indexOf('setActiveCaseId(record.id)');
  assert.ok(clearIdx >= 0, 'openChartForCase 应清空 ephemeralSelfSeed');
  assert.ok(setActiveIdx > clearIdx, 'openChartForCase 应在切换当前档案前清空 ephemeralSelfSeed');

  const selectionSource = fs.readFileSync(
    path.join(process.cwd(), 'src/app/hooks/useWorkspaceCaseSelection.ts'),
    'utf8',
  );
  assert.match(
    selectionSource,
    /prevActiveCaseIdRef\.current !== activeStoreCaseId[\s\S]*?setEphemeralSelfSeed\(null\)/,
    'activeStoreCaseId 变化时应自动清空旧的 ephemeralSelfSeed',
  );

  const openReverseMatch = /const handleOpenTimeReverse:[\s\S]*?\n  \};/.exec(executionSource);
  assert.ok(openReverseMatch, '应存在 handleOpenTimeReverse');
  assert.match(openReverseMatch[0], /trySaveTemporaryCase\(person\)/);
  assert.match(openReverseMatch[0], /setEphemeralSelfSeed\(saved\.persisted \? null : saved\.person\)/);
});

test('R38-2: 临时命例在 localStorage 写盘失败时保留内存逆推草稿并正确回传 persisted 标志', (t) => {
  withMockWindowStorage(t, { throwOnSet: true });

  const baseTemp = createDefaultPersonalCase({
    id: 'temporary',
    isTemporary: true,
    name: '临时命例',
    year: '1991',
    month: '6',
    day: '15',
    timeIndex: 'unknown',
  });

  const savedResult = trySaveTemporaryCase({ ...baseTemp, timeIndex: 7 });
  assert.equal(savedResult.persisted, false);
  assert.equal(savedResult.person.isTemporary, true);
  assert.equal(savedResult.person.year, '1991');
  assert.equal(savedResult.person.timeIndex, 7);

  // saveTemporaryCase 向后兼容，继续直接返回规范化对象
  const legacySaved = saveTemporaryCase({ ...baseTemp, timeIndex: 8 });
  assert.equal(legacySaved.timeIndex, 8);

  const applied = applyShichenPatchWithPersistence(baseTemp, { timeIndex: 7 });
  assert.equal(applied.persisted, false);
  assert.equal(applied.person.isTemporary, true);
  assert.equal(applied.person.year, '1991');
  assert.equal(applied.person.timeIndex, 7);

  let ephemeralSeed: typeof baseTemp | null = null;
  let revision = 0;
  let compatEditSelf: typeof baseTemp | undefined;
  syncShichenReverseSelfState(applied, {
    isCompatibilityMode: false,
    setEphemeralSelfSeed: (person) => {
      ephemeralSeed = person;
    },
    setStoreRevision: (updater) => {
      revision = typeof updater === 'function' ? updater(revision) : updater;
    },
    setCompatibilityEditSelf: (person) => {
      compatEditSelf = person;
    },
  });
  assert.equal(ephemeralSeed?.timeIndex, 7);
  assert.equal(ephemeralSeed?.year, '1991');
  assert.equal(revision, 0);
  assert.equal(compatEditSelf, undefined);
});

test('R38-2: 临时命例在 localStorage 可写时返回 persisted: true 并清空内存草稿', (t) => {
  const storage = withMockWindowStorage(t, { throwOnSet: false });
  const baseTemp = createDefaultPersonalCase({
    id: 'temporary',
    isTemporary: true,
    year: '1994',
    timeIndex: 'unknown',
  });

  const applied = applyShichenPatchWithPersistence(baseTemp, { timeIndex: 4 });
  assert.equal(applied.persisted, true);
  assert.equal(applied.person.timeIndex, 4);
  assert.equal(applied.person.year, '1994');
  assert.ok(storage.size >= 1);

  let ephemeralSeed: typeof baseTemp | null = baseTemp;
  let revision = 0;
  syncShichenReverseSelfState(applied, {
    isCompatibilityMode: false,
    setEphemeralSelfSeed: (person) => {
      ephemeralSeed = person;
    },
    setStoreRevision: (updater) => {
      revision = typeof updater === 'function' ? updater(revision) : updater;
    },
    setCompatibilityEditSelf: () => {},
  });
  assert.equal(ephemeralSeed, null);
  assert.equal(revision, 1);
});

test('R38-3: 修改 Ashtakoota 返回结果中的 yoni 对象不会污染模块级 NAKSHATRA_YONI 查找表', () => {
  const p1 = { rashiIndex: 0, degreeInSign: 5, nakshatraIndex: 0, pada: 2 }; // Ashwini: Horse (M)
  const p2 = { rashiIndex: 10, degreeInSign: 12, nakshatraIndex: 23, pada: 2 }; // Shatabhisha: Horse (F)

  const res1 = calculateAshtakoota(p1, p2);
  assert.equal(res1.yoni.score, 4);
  assert.notEqual(res1.yoni.p1, NAKSHATRA_YONI[0]);
  assert.notEqual(res1.yoni.p2, NAKSHATRA_YONI[23]);

  res1.yoni.p1.gender = 'F';
  res1.yoni.p1.animalIdx = 8;
  res1.yoni.p2.gender = 'M';

  assert.equal(NAKSHATRA_YONI[0].animalIdx, 0);
  assert.equal(NAKSHATRA_YONI[0].gender, 'M');
  assert.equal(NAKSHATRA_YONI[23].gender, 'F');

  const res2 = calculateAshtakoota(p1, p2);
  assert.equal(res2.yoni.score, 4);
  assert.equal(res2.yoni.p1.animalIdx, 0);
  assert.equal(res2.yoni.p1.gender, 'M');
  assert.equal(res2.yoni.p2.gender, 'F');
});
