import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test, { type TestContext } from 'node:test';
import { calculate } from '../../src/calculate';
import { reprompt } from '../../src/reprompt';
import { createAsyncGeneration } from '../../src/lib/async-generation';
import { buildInitialRangeSeed, resolveScanEndpoints } from '../../src/app/components/BirthRangeScanPanel';
import { buildFortuneReportKey } from '../../src/web/workspace/fortune-storage';
import { buildFortuneCacheKey, getCachedFortuneResult, hashFortuneInput, loadFortuneDataOnly, readCachedHomeFortunePreview } from '../../src/app/hooks/fortune-cache';
import { buildCompatibilityRestoreContext, restoreResultFromLocationAction } from '../../src/app/workspace-result-restore';
import { isCompatibilityResultStale } from '../../src/app/hooks/useWorkspaceResultActions';
import { loadResultSnapshot, parseWorkspaceLocation, saveResultSnapshot } from '../../src/app/workspace-router';
import { evaluatePersonalMethodReadiness } from '../../src/web/workspace/birth-completeness';
import { deletePersonalCase, getActiveCaseId, savePersonalCase, setActiveCaseId, upsertCompatibilityRecord, upsertPersonalCase } from '../../src/web/workspace/cases-store';
import { importLocalDataBackupAsync } from '../../src/web/workspace/data-backup';
import { createDefaultPersonalCase, decodePersonalCase, PERSONAL_CASES_STORAGE_KEY } from '../../src/web/workspace/case-codec';
import { encodeBackupPayload } from '../../src/web/workspace/workspace-migrations';
import { runMultiHecan } from '../../src/web/workspace/multi-hecan';
import { buildPersonalResultPayload, calculateMingluForCandidate } from '../../src/app/components/result/calculate-result';
import { buildResultPageRepromptRequest } from '../../src/app/components/result/result-prompt';
import type { ResultPageContext } from '../../src/app/components/result/result-state';
import { buildTimeReverseCandidatePatch, computeTimeReverseCandidates, createEmptyTimeReverseDraft, resolveTimeReverseKnownPlace, timeReversePlacePatch } from '../../src/web/workspace/time-reverse';
import { renderMarkdownContent } from '../../src/web/markdown-renderer';
import { loadGlobalRules } from '../../src/web/web-settings';

function memoryStorage(): Storage {
  const values = new Map<string, string>();
  return {
    get length() { return values.size; },
    key: (index) => [...values.keys()][index] ?? null,
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => { values.set(key, value); },
    removeItem: (key) => { values.delete(key); },
    clear: () => values.clear(),
  };
}

function setGlobal(t: TestContext, name: string, value: unknown) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, name);
  Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, name, previous);
    else Reflect.deleteProperty(globalThis, name);
  });
}

function installStorage(t: TestContext) {
  const localStorage = memoryStorage();
  const sessionStorage = memoryStorage();
  const location = { pathname: '/result/bazi', search: '' };
  const history = {
    state: {},
    replaceState(state: object, _title: string, next: string) {
      const url = new URL(next, 'https://example.test');
      Object.assign(location, { pathname: url.pathname, search: url.search });
      this.state = state;
    },
  };
  const browser = Object.assign(new EventTarget(), { localStorage, sessionStorage, history, location });
  setGlobal(t, 'window', browser);
  setGlobal(t, 'localStorage', localStorage);
  setGlobal(t, 'sessionStorage', sessionStorage);
  return browser;
}

const preferences = { defaultChartFeature: 'bazi', defaultDivinationFeature: 'liuyao' } as const;
function restoreRecorder() {
  const opened: Array<ResultPageContext | 'fallback'> = [];
  const deps: Parameters<typeof restoreResultFromLocationAction>[0] = {
    activeResultMetaRef: { current: { mode: 'personal', featureId: 'bazi', domainHint: 'personal-chart' } },
    setCompatibilityMethod() {}, setPreferredPersonalChartTab() {}, isCurrent: () => true,
    async openResult(ctx, commit) { commit(); opened.push(ctx); },
    navigateToRoute() { opened.push('fallback'); },
  };
  return { opened, deps };
}

test('个人快照先核验档案版本，删除清除会话索引，旧表单只能另存新 ID', async (t) => {
  installStorage(t);
  const first = upsertPersonalCase({ name: '旧命主', year: '1990' });
  const parsed = parseWorkspaceLocation('/result/bazi', `?mode=personal&case=${first.id}`, preferences);
  const { deps, opened } = restoreRecorder();
  const save = (entryId?: string) => saveResultSnapshot({
    url: parsed.canonicalPath, mode: 'personal', activeMethod: 'bazi', featureId: 'bazi',
    domainHint: 'personal-chart', caseId: first.id, caseUpdatedAt: first.updatedAt, person: first,
    initialResult: { data: { source: '旧快照' } }, entryId,
  });
  save();
  await restoreResultFromLocationAction(deps, parsed);
  assert.deepEqual((opened.at(-1) as ResultPageContext)?.initialResult?.data, { source: '旧快照' });
  const edited = upsertPersonalCase({ year: '1991' }, first.id);
  await restoreResultFromLocationAction(deps, parsed);
  assert.equal((opened.at(-1) as ResultPageContext)?.person?.year, edited.year);
  assert.equal((opened.at(-1) as ResultPageContext)?.initialResult, undefined);
  save('second');
  deletePersonalCase(first.id);
  assert.equal(loadResultSnapshot(), null);
  assert.equal(loadResultSnapshot('second'), null);
  // A tab may still carry an older snapshot when it resumes from suspension.
  save();
  await restoreResultFromLocationAction(deps, parsed);
  assert.equal(opened.at(-1), 'fallback');
  assert.equal(loadResultSnapshot(), null);
  assert.throws(() => upsertPersonalCase(first, first.id), /已删除/);
  assert.notEqual(upsertPersonalCase(first).id, first.id);
});

test('合盘使用打开时的版本，记录更新后从新的资料和问题重算', async (t) => {
  installStorage(t);
  const left = createDefaultPersonalCase({ name: '甲' });
  const right = createDefaultPersonalCase({ name: '乙' });
  const original = upsertCompatibilityRecord(left, right, { question: '旧问题' });
  const ctx = buildCompatibilityRestoreContext(original);
  const updated = upsertCompatibilityRecord({ ...left, birthPlace: '东京' }, right, { question: '新问题' });
  assert.equal(updated.id, original.id);
  const parsed = parseWorkspaceLocation('/result/bazi-synastry', `?mode=compatibility&record=${original.id}`, preferences);
  const { deps, opened } = restoreRecorder();
  const save = (recordUpdatedAt?: string) => saveResultSnapshot({
    url: parsed.canonicalPath, mode: 'compatibility', recordId: original.id, recordUpdatedAt,
    activeMethod: 'bazi-synastry', featureId: 'compatibility', domainHint: 'personal-chart',
    person: left, partner: right, question: '旧问题', initialResult: { data: { source: '旧盘' } },
  });
  save();
  assert.equal(loadResultSnapshot()?.recordUpdatedAt, undefined);
  assert.equal(isCompatibilityResultStale({ ...deps.activeResultMetaRef.current, mode: 'compatibility', recordId: original.id }, ctx), true);
  save(ctx.recordUpdatedAt);
  await restoreResultFromLocationAction(deps, parsed);
  const restored = opened.at(-1) as ResultPageContext;
  assert.equal(restored.person?.birthPlace, '东京');
  assert.equal(restored.question, '新问题');
  assert.equal(restored.recordUpdatedAt, updated.updatedAt);
  assert.equal(restored.initialResult, undefined);
});

test('纽约回拨两次中点分别进入合参和扫描，跨回拨端点可独立选偏移', async () => {
  const known = createEmptyTimeReverseDraft({
    year: '2024', month: '11', day: '3', gender: 'male',
    birthPlace: '纽约', longitude: -74.006, latitude: 40.7128, timeZoneId: 'America/New_York',
  }).known;
  const result = await computeTimeReverseCandidates(known);
  const repeated = result?.candidates.filter((candidate) =>
    new Date(candidate.birthRange.startTimestamp + candidate.civilOffset * 3_600_000).getUTCHours() === 1) ?? [];
  assert.deepEqual([...new Set(repeated.map((candidate) => candidate.civilOffset))], [-4, -5]);
  const instants = [];
  for (const candidate of repeated) {
    const person = createDefaultPersonalCase({ ...known, gender: 'male', ...buildTimeReverseCandidatePatch(candidate) });
    const restored = decodePersonalCase(JSON.parse(JSON.stringify(person)))!;
    assert.equal(restored.birthTimeKind, 'candidate-midpoint');
    assert.equal(evaluatePersonalMethodReadiness(restored, 'astrolabe').status, 'estimated');
    const seed = buildInitialRangeSeed(restored);
    assert.equal(seed.preferredOffset, candidate.civilOffset);
    const endpoints = resolveScanEndpoints(seed.birthDate, seed.startTime, seed.endTime, seed.location!.zone,
      { start: seed.preferredOffset, end: seed.preferredOffset });
    instants.push(endpoints.start.utcTimestamp);
    assert.equal(endpoints.start.timezone, candidate.civilOffset);
    const hecan = await runMultiHecan({
      person: restored, selectedSystems: ['bazi', 'ziwei', 'astrolabe'], question: '核对纽约回拨',
    });
    assert.deepEqual(hecan.result.data.computedSystems, ['bazi', 'ziwei', 'astrolabe']);
    assert.ok(hecan.computedMap.bazi?.payload.birthRange);
  }
  assert.equal(instants[1]! - instants[0]!, 3_600_000);
  const zone = { timeZoneId: 'America/New_York' };
  assert.throws(() => resolveScanEndpoints('2024-11-03', '01:20', '01:40', zone), /回拨歧义/);
  const split = resolveScanEndpoints('2024-11-03', '01:55', '01:05', zone, { start: -4, end: -5 });
  assert.equal(split.end.utcTimestamp - split.start.utcTimestamp, 10 * 60_000);
  const after = resolveScanEndpoints('2024-11-03', '01:55', '02:05', { ...zone, timezone: -4 });
  assert.equal(after.end.timezone, -5);
});

test('逆推手改地点清空旧城市元数据并重新解析，命录同时保留八字区间和其余章节', async () => {
  const initial = createEmptyTimeReverseDraft({
    birthPlace: '纽约', timeZoneId: 'America/New_York', timezone: -4, longitude: -74,
    latitude: 40, provinceId: 'old', cityId: 'old', districtId: 'old',
    year: '1990', month: '5', day: '15', gender: 'male',
  }).known;
  const typed = { ...initial, ...timeReversePlacePatch('东京') };
  for (const key of ['provinceId', 'cityId', 'districtId', 'longitude', 'latitude', 'timeZoneId', 'timezone'] as const) {
    assert.equal(typed[key], undefined);
  }
  const known = await resolveTimeReverseKnownPlace(typed);
  assert.equal(known.timeZoneId, 'Asia/Tokyo');
  assert.ok(known.longitude! > 130);
  const candidates = await computeTimeReverseCandidates(known);
  assert.ok(candidates?.candidates.length);
  const candidate = candidates.candidates[3]!;
  const person = createDefaultPersonalCase({ ...known, gender: 'male', ...buildTimeReverseCandidatePatch(candidate) });
  assert.match(evaluatePersonalMethodReadiness(person, 'minglu').bannerText ?? '', /区间中点/);
  const payload = buildPersonalResultPayload(person, 'minglu', '核对逆推候选');
  const result = await calculateMingluForCandidate(payload, candidate.birthRange, loadGlobalRules());
  assert.ok(result.data.bazi.unknown?.segments.length);
  assert.equal(result.data.sections.length, 10);
  assert.ok(result.data.astrolabe?.points.length);
});

test('严格备份逐条拒绝空日期、非法公历和错误农历闰月', async () => {
  const storage = memoryStorage();
  const row = { year: '2020', month: '4', day: '5', calendar: 'lunar', isLeapMonth: true };
  const backup = encodeBackupPayload({
    [PERSONAL_CASES_STORAGE_KEY]: JSON.stringify([
      { id: 'empty' },
      { id: 'bad-solar', year: '2021', month: '2', day: '29' },
      { ...row, id: 'bad-leap', month: '5' },
      { ...row, id: 'bad-day', day: '31' },
      { ...row, id: 'good' },
    ]),
  });
  const summary = await importLocalDataBackupAsync(JSON.stringify(backup), storage);
  assert.equal(summary.personalCasesAdded, 1);
  assert.deepEqual(summary.invalidCaseRecords?.map(({ id }) => id), ['empty', 'bad-solar', 'bad-leap', 'bad-day']);
});

test('保存双方资料与激活档案是独立操作', (t) => {
  installStorage(t);
  const current = upsertPersonalCase({ name: '当前命主' });
  setActiveCaseId(current.id);
  const first = savePersonalCase({ name: '原甲方' });
  const second = savePersonalCase({ name: '原乙方' });
  assert.equal(getActiveCaseId(), current.id);
  assert.notEqual(first.id, second.id);
});

test('历史原盘序列化后使用同一请求信封保留续问语言', async () => {
  const initial = await calculate('liuyao', { question: '原问题', outputLanguage: 'en', liuyao: { method: 'manual', yaos: [6, 7, 8, 9, 7, 8] }, currentTime: '2026-06-01T00:00:00.000Z' });
  const snapshot = JSON.parse(JSON.stringify(initial));
  const result = await reprompt(buildResultPageRepromptRequest(
    'liuyao', '新问题', snapshot.currentTime, { latestPayload: {}, latestResult: snapshot }, {},
  ));
  assert.equal(result.outputLanguage, 'en');
  assert.match(result.prompt.text, /English|英语|英文/);
  snapshot.pointTimeInput.currentTime = '2026-06-02T00:00:00.000Z';
  await assert.rejects(reprompt(buildResultPageRepromptRequest(
    'liuyao', '新问题', snapshot.currentTime, { latestPayload: {}, latestResult: snapshot }, {},
  )), { code: 'REPROMPT_SNAPSHOT_TAMPERED' });
});

test('运势会话键随同 ID 生辰或提示词变化，预览与完整缓存命中刷新 LRU', async (t) => {
  installStorage(t);
  const initial = createDefaultPersonalCase({ id: 'same', year: '1990' });
  const params = { scope: 'daily' as const, year: 2030, month: 1, day: 1, selectedCase: initial };
  const versionA = buildFortuneCacheKey(params);
  const versionB = buildFortuneCacheKey({ ...params, selectedCase: { ...initial, year: '1991' } });
  assert.notEqual(versionA, versionB);
  const report = (input: string, prompt: string) =>
    buildFortuneReportKey('daily', 2030, 1, 1, initial.id, hashFortuneInput(JSON.stringify([input, prompt])));
  assert.notEqual(report(versionA, '甲'), report(versionB, '甲'));
  assert.notEqual(report(versionA, '甲'), report(versionA, '乙'));
  const query = (day: number) => ({ ...params, day, selectedCase: null });
  for (let day = 1; day <= 20; day++) await loadFortuneDataOnly(query(day));
  const keys = [1, 2, 3].map((day) => buildFortuneCacheKey(query(day)));
  assert.ok(readCachedHomeFortunePreview(keys[0]!));
  assert.ok(getCachedFortuneResult(keys[1]!));
  await loadFortuneDataOnly(query(21));
  assert.ok(getCachedFortuneResult(keys[0]!));
  assert.ok(getCachedFortuneResult(keys[1]!));
  assert.equal(getCachedFortuneResult(keys[2]!), null);
});

class NodeStub {
  children: NodeStub[] = [];
  className = '';
  classList = { toggle() {}, add() {}, contains: (name: string) => this.className.split(' ').includes(name) };
  style = { setProperty() {} };
  attributes = new Map<string, string>();
  constructor(readonly tag: string, private label = '') {}
  get textContent(): string { return this.label + this.children.map((item) => item.textContent).join(''); }
  set textContent(value: string) { this.label = value; this.children = []; }
  get childNodes() { return this.children; }
  setAttribute(key: string, value: string) { this.attributes.set(key, String(value)); }
  addEventListener() {}
  append(...nodes: Array<NodeStub | string>) {
    this.children.push(...nodes.map((node) => typeof node === 'string' ? new NodeStub('#text', node) : node));
  }
  appendChild(node: NodeStub) { this.append(node); return node; }
  replaceChildren(...nodes: NodeStub[]) { this.children = nodes; }
  querySelectorAll(selector: string): NodeStub[] {
    return this.children.flatMap((child) => {
      const match = selector.startsWith('.')
        ? (child.attributes.get('class') ?? child.className).split(' ').includes(selector.slice(1))
        : child.tag === selector;
      return [...(match ? [child] : []), ...child.querySelectorAll(selector)];
    });
  }
  querySelector(selector: string) { return this.querySelectorAll(selector)[0] ?? null; }
}

function installDom(t: TestContext) {
  setGlobal(t, 'document', {
    createElement: (tag: string) => new NodeStub(tag),
    createElementNS: (_ns: string, tag: string) => new NodeStub(tag),
    createTextNode: (label: string) => new NodeStub('#text', label),
  });
}

test('Markdown 表格区分转义竖线、反斜线和实际分隔符', (t) => {
  installDom(t);
  const host = new NodeStub('div');
  const lines = [
    String.raw`| 甲\|乙 | 表头 |`,
    '| --- | --- |',
    String.raw`| **甲 \| 乙** | 丙 |`,
    '| `' + String.raw`x\|y` + '` | 尾\\|',
    String.raw`| 斜线 \\| 末列 |`,
  ];
  renderMarkdownContent(host as never, lines.join('\n'));
  assert.deepEqual(host.querySelectorAll('th').map((node) => node.textContent), ['甲|乙', '表头']);
  assert.deepEqual(host.querySelectorAll('td').map((node) => node.textContent), [
    '甲 | 乙', '丙', 'x|y', '尾|', '斜线 \\', '末列',
  ]);
});

function mockImports(t: TestContext, parent: string, replacements: Record<string, object>) {
  const name = `r3w3:${parent}`;
  setGlobal(t, name, replacements);
  const hook = registerHooks({
    resolve(specifier, context, next) {
      if (!context.parentURL?.includes(parent) || !Object.hasOwn(replacements, specifier)) return next(specifier, context);
      const source = Object.keys(replacements[specifier]!).map((key) =>
        `export const ${key} = globalThis[${JSON.stringify(name)}][${JSON.stringify(specifier)}].${key};`,
      ).join('\n');
      return { url: 'data:text/javascript,' + encodeURIComponent(source), shortCircuit: true };
    },
  });
  t.after(() => hook.deregister());
}

const simpleHooks = {
  useRef: <T>(current: T) => ({ current }),
  useCallback: <T>(fn: T) => fn,
  useMemo: <T>(fn: () => T) => fn(),
  useState: <T>(initial: T | (() => T)) => [typeof initial === 'function' ? (initial as () => T)() : initial, () => {}],
  useEffect() {},
  useLayoutEffect: (fn: () => void) => fn(),
  useSyncExternalStore: <T>(_subscribe: unknown, getSnapshot: () => T) => getSnapshot(),
};

test('首页运势预览未展示时既不读取缓存也不启动计算', async (t) => {
  installStorage(t);
  let loads = 0;
  let reads = 0;
  mockImports(t, 'useHomeFortunePreview.ts', {
    react: { ...simpleHooks, useEffect: simpleHooks.useLayoutEffect },
    './fortune-cache': {
      buildFortuneCacheKey: () => 'preview',
      getCachedFortuneResult() { reads++; return null; },
      readCachedHomeFortunePreview() { reads++; return null; },
      async loadFortuneDataOnly() { loads++; return { preview: null }; },
    },
  });
  const { useHomeFortunePreview } = await import('../../src/app/hooks/useHomeFortunePreview');
  assert.equal(useHomeFortunePreview(null, false), null);
  assert.equal(reads, 0);
  assert.equal(loads, 0);
  useHomeFortunePreview(null, true);
  assert.equal(loads, 1);
});

function findProps(tree: unknown, predicate: (props: Record<string, unknown>) => boolean): Record<string, unknown> | undefined {
  if (Array.isArray(tree)) {
    for (const child of tree) {
      const found = findProps(child, predicate);
      if (found) return found;
    }
  } else if (tree && typeof tree === 'object' && 'props' in tree) {
    const props = tree.props as Record<string, unknown>;
    return predicate(props) ? props : findProps(props.children, predicate);
  }
}

test('从乙方逆推时保留甲方未保存日期和双方勾选，仅回填乙方', async (t) => {
  installStorage(t);
  const self = createDefaultPersonalCase({ id: 'self', birthHour: '12', birthMinute: '30', isLeapMonth: true, calendar: 'lunar' });
  const partner = createDefaultPersonalCase({ id: 'partner', birthHour: '8', birthMinute: '30' });
  const form = {
    getState: () => ({ self, partner }),
    selfCard: { shouldSaveToCase: () => false },
    partnerCard: { shouldSaveToCase: () => true },
  };
  let selfSeed: unknown;
  let partnerSeed: Partial<typeof partner> | undefined;
  let reverse: { person: typeof partner; role: 'partner'; compatibilitySaveChoices: { self: boolean; partner: boolean } } | null = null;
  const routeChanges: string[] = [];
  mockImports(t, 'useWorkspaceExecution.ts', { react: simpleHooks });
  const { useWorkspaceExecution } = await import('../../src/app/hooks/useWorkspaceExecution');
  const generation = createAsyncGeneration();
  const run = () => useWorkspaceExecution(
    { resultOpenGeneration: generation },
    {} as never,
    {
      navigateToRoute(route: string) { routeChanges.push(route); },
      rangeNavigationGeneration: { current: 0 },
      routeStateRef: { current: { activeRoute: routeChanges.at(-1) ?? 'chart-input' } },
    } as never,
    {
      isCompatibilityMode: true, compatibilityMethod: 'bazi-synastry',
      setCompatibilityEditSelf(value: unknown) { selfSeed = value; },
    } as never,
    { openResult() { assert.fail('合盘回填应返回双人表单'); } } as never,
    {
      personWorkspaceRef: { current: form }, timeReverseContext: reverse,
      setPartnerSeed(value: Partial<typeof partner>) { partnerSeed = value; },
      setTimeReverseContext(value: typeof reverse) { reverse = value; },
    } as never,
    { seededPerson: self } as never,
  );
  run().handleOpenTimeReverse(partner, 'partner');
  assert.deepEqual(selfSeed, self);
  assert.deepEqual(partnerSeed, partner);
  assert.deepEqual(reverse, {
    person: partner, role: 'partner', compatibilitySaveChoices: { self: false, partner: true },
  });
  const known = createEmptyTimeReverseDraft(partner).known;
  await run().handleApplyShichenFromReverse(3, known, true);
  assert.deepEqual(selfSeed, self);
  assert.equal(partnerSeed?.timeIndex, 3);
  assert.equal(partnerSeed?.birthHour, '');
  assert.deepEqual(routeChanges, ['time-reverse', 'chart-input']);
});

test('互换甲乙时保存勾选和输入模式跟随资料', async (t) => {
  const refs: Array<{ current: unknown }> = [];
  mockImports(t, 'PersonFormWorkspace.tsx', {
    react: {
      ...simpleHooks,
      useRef: <T>(current: T) => {
        const ref = { current };
        refs.push(ref);
        return ref;
      },
      forwardRef: <T>(fn: T) => fn,
      useImperativeHandle() {},
    },
    './PersonFormCard': { PersonFormCard() {} },
  });
  const { default: workspace } = await import('../../src/app/components/person/PersonFormWorkspace');
  const person1 = createDefaultPersonalCase({ id: 'first', calendar: 'lunar' });
  const person2 = createDefaultPersonalCase({ id: 'second' });
  const formCard = (initial: typeof person1, save: boolean, mode: string) => ({
    person: initial, save, mode,
    getPerson() { return this.person; },
    setPerson(person: typeof person1) { this.person = person; },
    shouldSaveToCase() { return this.save; },
    setSaveToCase(value: boolean) { this.save = value; },
    getInputMode() { return this.mode; },
    setInputMode(value: string) { this.mode = value; },
  });
  const first = formCard(person1, true, 'lunar');
  const second = formCard(person2, false, 'solar');
  const tree = (workspace as unknown as (props: Record<string, unknown>) => unknown)({ mode: 'compatibility' });
  refs[0]!.current = first;
  refs[1]!.current = second;
  const swap = findProps(tree, (props) => typeof props.className === 'string' && props.className.includes('is-secondary is-small'));
  assert.ok(swap);
  (swap.onClick as () => void)();
  assert.deepEqual([first.person.id, first.mode, first.save], ['second', 'solar', false]);
  assert.deepEqual([second.person.id, second.mode, second.save], ['first', 'lunar', true]);
});

function hookHarness() {
  const slots: unknown[] = [];
  const cleanups = new Map<number, () => void>();
  const effects: Array<() => void> = [];
  let cursor = 0;
  const changed = (previous: readonly unknown[] | undefined, next: readonly unknown[] = []) =>
    !previous || next.length !== previous.length || next.some((item, index) => !Object.is(item, previous[index]));
  const useMemo = <T>(fn: () => T, deps: readonly unknown[]) => {
    const slot = cursor++;
    const previous = slots[slot] as { value: T; deps: readonly unknown[] } | undefined;
    if (previous && !changed(previous.deps, deps)) return previous.value;
    const value = fn();
    slots[slot] = { value, deps };
    return value;
  };
  const useEffect = (run: () => void | (() => void), deps?: readonly unknown[]) => {
    const slot = cursor++;
    if (!changed(slots[slot] as readonly unknown[] | undefined, deps)) return;
    slots[slot] = deps;
    effects.push(() => {
      cleanups.get(slot)?.();
      const cleanup = run();
      if (cleanup) cleanups.set(slot, cleanup);
      else cleanups.delete(slot);
    });
  };
  return {
    hooks: {
      useMemo, useEffect, useLayoutEffect: useEffect,
      useCallback: <T>(fn: T, deps: readonly unknown[]) => useMemo(() => fn, deps),
      useRef: <T>(current: T) => useMemo(() => ({ current }), []),
      useState<T>(initial: T | (() => T)) {
        const slot = cursor++;
        if (!Object.hasOwn(slots, slot)) slots[slot] = typeof initial === 'function' ? (initial as () => T)() : initial;
        return [slots[slot] as T, (value: T | ((prev: T) => T)) => {
          slots[slot] = typeof value === 'function' ? (value as (prev: T) => T)(slots[slot] as T) : value;
        }];
      },
      useSyncExternalStore: <T>(_subscribe: unknown, getSnapshot: () => T) => getSnapshot(),
    },
    render<T>(component: () => T) {
      cursor = 0;
      const tree = component();
      for (const run of effects.splice(0)) run();
      return tree;
    },
    dispose() { for (const cleanup of cleanups.values()) cleanup(); },
  };
}

test('运势同 ID 改档立即中止旧 AI 流，迟到结果无法写入新旧报告', async (t) => {
  const harness = hookHarness();
  t.after(() => harness.dispose());
  const { localStorage } = installStorage(t);
  const input = { scope: 'daily' as const, year: 2030, month: 1, day: 1, selectedCase: null };
  const fixture = await loadFortuneDataOnly(input);
  let signal: AbortSignal | undefined;
  let complete!: (reply: { content: string; finishReason: string }) => void;
  let messagesSent = 0;
  const response = new Promise<{ content: string; finishReason: string }>((resolve) => { complete = resolve; });
  mockImports(t, 'FortunePage.tsx', { react: harness.hooks });
  mockImports(t, 'useFortuneAiReport.ts', {
    react: harness.hooks,
    '../../ai': {
      streamChat(_cfg: unknown, messages: unknown[], _onChunk: unknown, requestSignal: AbortSignal) {
        messagesSent = messages.length;
        signal = requestSignal;
        return response;
      },
    },
    '../../web/web-ai': {
      isWebAiConfigured: () => true, isWebAiEnabled: () => true, readWebAiConfig: () => ({}),
      subscribeWebAiConfig: () => () => {}, requireCurrentWebAiModeForConfig: () => {}, WebAiModeChangedError: class extends Error {},
    },
    '../hooks/fortune-cache': {
      buildFortuneCacheKey, hashFortuneInput,
      getCachedFortuneResult: (key: string) => ({ ...fixture, promptText: '【问题】\n' + key }),
      ensureFortunePrompt: () => Promise.resolve(fixture),
      resolveLuckySwatchHex: () => '#ffffff',
    },
  });
  mockImports(t, 'useFortuneCalculation.ts', { react: harness.hooks,
    '../hooks/fortune-cache': {
      buildFortuneCacheKey, hashFortuneInput,
      getCachedFortuneResult: (key: string) => ({ ...fixture, promptText: '【问题】\n' + key }),
      ensureFortunePrompt: () => Promise.resolve(fixture),
      resolveLuckySwatchHex: () => '#ffffff',
    },
  });
  const { FortunePage } = await import('../../src/app/components/FortunePage');
  let cases = [createDefaultPersonalCase({ id: 'same-ai-case', year: '1990' })];
  const render = () => {
    const tree = harness.render(() => FortunePage({ cases, initialCaseId: 'same-ai-case' }));
    return findProps(tree, (props) => typeof props.onGenerateReport === 'function')!;
  };
  let report = render();
  assert.ok(report.promptText);
  (report.onGenerateReport as () => void)();
  assert.ok(messagesSent);
  assert.equal(signal?.aborted, false);
  cases = [{ ...cases[0]!, year: '2000' }];
  render();
  assert.equal(signal?.aborted, true);
  complete({ content: '已过期的回复', finishReason: 'stop' });
  await Promise.resolve();
  await Promise.resolve();
  report = render();
  assert.deepEqual(report.aiMessages, []);
  assert.equal(localStorage.getItem('mingyu.v2.fortune.reports'), null);
});
