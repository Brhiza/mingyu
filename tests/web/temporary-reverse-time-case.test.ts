import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test, { type TestContext } from 'node:test';
import {
  applyShichenPatchWithPersistence,
  syncShichenReverseSelfState,
} from '../../src/app/hooks/useWorkspaceExecution';
import { calculateAshtakoota, NAKSHATRA_YONI } from '../../src/systems/vedic/ashtakoota';
import {
  createDefaultPersonalCase, getActiveCaseId, upsertPersonalCase,
  saveTemporaryCase,
  trySaveTemporaryCase,
} from '../../src/web/workspace/cases-store';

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

test('打开已保存命例时清理临时逆推草稿并选择该命例', async (t) => {
  withMockWindowStorage(t);
  const saved = upsertPersonalCase({ name: '已保存命例' });
  const reactStub = 'data:text/javascript,' + encodeURIComponent(`
    export const useRef = current => ({ current });
    export const useMemo = read => read();
    export const useState = initial => [typeof initial === 'function' ? initial() : initial, () => {}];
    export const useLayoutEffect = effect => { effect(); };
    export const useEffect = () => {};
  `);
  const loader = registerHooks({
    resolve(specifier, context, next) {
      if (specifier === 'react' && context.parentURL?.includes('/useWorkspaceExecution.ts?case-open')) {
        return { url: reactStub, shortCircuit: true };
      }
      return next(specifier, context);
    },
  });
  t.after(() => loader.deregister());
  const { useWorkspaceExecution } = await import('../../src/app/hooks/useWorkspaceExecution.ts?case-open');
  const actions: string[] = [];
  const execution = useWorkspaceExecution(
    {} as never, { personalCases: [saved], setStoreRevision() {} },
    { routeStateRef: { current: { activeRoute: 'time-reverse' } },
      navigateToRoute(route: string) { actions.push(route); } } as never,
    { preferredPersonalChartTab: 'bazi', setPreferredPersonalChartTab() {} } as never,
    { async openResult(context: { person: { id: string } }) {
      assert.equal(context.person.id, saved.id);
      assert.equal(getActiveCaseId(), saved.id);
      actions.push('open');
    } } as never,
    {} as never,
    { setEphemeralSelfSeed(person: unknown) { assert.equal(person, null); actions.push('clear'); } } as never,
  );
  await execution.openChartForCase(saved);
  assert.deepEqual(actions, ['clear', 'result', 'open']);
});

test('临时命例在 localStorage 写盘失败时保留内存逆推草稿并正确回传 persisted 标志', (t) => {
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

test('临时命例在 localStorage 可写时返回 persisted: true 并清空内存草稿', (t) => {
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

test('修改 Ashtakoota 返回结果中的 yoni 对象不会污染模块级 NAKSHATRA_YONI 查找表', () => {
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
