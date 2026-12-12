import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test, type TestContext, describe } from 'node:test';
import { calculate } from '../../src/calculate';
import { reprompt } from '../../src/reprompt';
import { createAsyncGeneration } from '../../src/lib/async-generation';
import { buildInitialRangeSeed, resolveScanEndpoints } from '../../src/app/components/BirthRangeScanPanel';
import { buildFortuneReportKey } from '../../src/web/workspace/fortune-storage';
import {
  buildFortuneCacheKey,
  getCachedFortuneResult,
  hashFortuneInput,
  loadFortuneDataOnly,
  readCachedHomeFortunePreview,
} from '../../src/app/hooks/fortune-cache';
import { buildCompatibilityRestoreContext, restoreResultFromLocationAction } from '../../src/app/workspace-result-restore';
import { isCompatibilityResultStale } from '../../src/app/hooks/useWorkspaceResultActions';
import { loadResultSnapshot, parseWorkspaceLocation, saveResultSnapshot } from '../../src/app/workspace-router';
import { evaluatePersonalMethodReadiness } from '../../src/web/workspace/birth-completeness';
import {
  deletePersonalCase,
  getActiveCaseId,
  savePersonalCase,
  setActiveCaseId,
  upsertCompatibilityRecord,
  upsertPersonalCase,
  deleteDivinationRecord,
  getPersonalCaseById,
  saveDivinationRecord,
  togglePersonalCasePin,
  loadCompatibilityRecords,
  type PersonalCase,
} from '../../src/web/workspace/cases-store';
import { importLocalDataBackupAsync, buildLocalDataBackupAsync } from '../../src/web/workspace/data-backup';
import { createDefaultPersonalCase, decodePersonalCase, PERSONAL_CASES_STORAGE_KEY, DIVINATION_RECORDS_STORAGE_KEY } from '../../src/web/workspace/case-codec';
import { encodeBackupPayload } from '../../src/web/workspace/workspace-migrations';
import { runMultiHecan } from '../../src/web/workspace/multi-hecan';
import { buildPersonalResultPayload, calculateMingluForCandidate } from '../../src/app/components/result/calculate-result';
import { buildResultPageRepromptRequest, formatPromptForTier } from '../../src/app/components/result/result-prompt';
import { type ResultPageContext } from '../../src/app/components/result/result-state';
import {
  buildTimeReverseCandidatePatch,
  computeTimeReverseCandidates,
  createEmptyTimeReverseDraft,
  resolveTimeReverseKnownPlace,
  timeReversePlacePatch,
} from '../../src/web/workspace/time-reverse';
import { renderMarkdownContent } from '../../src/web/markdown-renderer';
import { loadGlobalRules } from '../../src/web/web-settings';
import { DEFAULT_WORKSPACE_PREFERENCES } from '../../src/app/workspace-catalog';
import { buildDivinationPayload, type DivinationFormStateSnapshot } from '../../src/app/components/divination/divination-form-helpers';
import { computeDayangThreeChanges } from '../../src/app/components/divination/ritual-rng';
import {
  addFloorPlanMarker,
  commitHouseProfilesStore,
  createDefaultHouseProfile,
  loadHouseProfilesStore,
  MAX_FLOOR_PLAN_MARKERS,
  saveHouseProfilesStore,
  updateHouseProfile,
  type FloorPlanMarker,
  createDefaultFloorPlan,
  loadFloorPlanImageBlob,
  PROFILES_STORAGE_KEY,
  saveFloorPlanImageBlob,
} from '../../src/app/components/fengshui/fengshui-store';
import { DomainError } from '../../src/core/domain-error';
import { fetchJsonAssetWithReload, parseJsonObjectAsset } from '../../src/data/loaders/json-asset';
import { splitPromptQuestion } from '../../src/prompt/prompt-question';
import { normalizeAgentToolInput } from '../../src/core/tool-input-normalizer';
import { listCaseBirthRepeatedOffsets, resolveCaseTimeZoneFields } from '../../src/web/workspace/case-birth';
import { WEB_AI_STORAGE_KEYS, writeWebAiConfig, fetchBuiltinAiStatus, setBuiltinAiToken, setWebAiMode } from '../../src/web/web-ai';
import { setGlobal } from '../fixtures/board-dom';
import { readFileSync } from 'node:fs';
import { type PersonFormCardProps } from '../../src/app/components/person/PersonFormCard';
import { type PersonFormCardHandle, type PersonFormWorkspaceHandle } from '../../src/app/components/person/person-form-helpers';
import { loadStoredSingleReadings, MAX_STORED_SINGLE_READINGS, saveStoredSingleReading, SINGLE_READINGS_STORAGE_KEY } from '../../src/web/workspace/single-reading-storage';
import { isQizhengPeriodShard } from '../../src/data/loaders/data-shard-validation';
import worker from '../../src/worker';
import { packRepromptToken } from '../../src/core/compact';
import { openVisualResultFromAgentAction, applyLocalAgentRecommendationAction, type AgentActionDeps } from '../../src/app/workspace-agent-actions';
import { shouldClearCompatibilityEditSelf } from '../../src/app/hooks/useWorkspaceNavigation';
import { baziSynastryIndependent } from '../../src/systems/bazi-synastry';
import { buildCompatibilityChartPayload, inferCompatibilityFlowFromQuestion, resolveSyncYearsRange } from '../../src/web/workspace/chart-payloads';

describe("workspace identity and case flows", () => {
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
});

describe("workspace reference and draft flows", () => {
  const currentTime = '2026-06-15T00:00:00Z';
  const question = '原问题';

  function mockImports(t: TestContext, modules: Record<string, Record<string, object>>) {
    const registry = 'batch11-imports';
    setGlobal(t, registry, modules);
    const hook = registerHooks({
      resolve(specifier, context, next) {
        const filename = context.parentURL?.split('/').at(-1) ?? '';
        const replacement = modules[filename]?.[specifier];
        if (!replacement) return next(specifier, context);
        const path = [registry, filename, specifier].map((part) => `[${JSON.stringify(part)}]`).join('');
        const source = Object.keys(replacement).map((key) => `export const ${key} = globalThis${path}.${key};`).join('\n');
        return { url: 'data:text/javascript,' + encodeURIComponent(source), shortCircuit: true };
      },
      load(url, context, next) {
        return url.endsWith('.css') ? { format: 'module', source: '', shortCircuit: true } : next(url, context);
      },
    });
    t.after(() => hook.deregister());
  }

  function hookRenderer(t: TestContext, ...files: string[]) {
    let cursor = 0;
    const slots: unknown[] = [];
    const cleanups = new Map<number, () => void>();
    const pending: Array<() => void> = [];
    const remember = <T>(slot: number, make: () => T): T => {
      if (!(slot in slots)) slots[slot] = make();
      return slots[slot] as T;
    };
    const useMemo = <T>(make: () => T, deps?: readonly unknown[]): T => {
      const slot = cursor++;
      const old = slots[slot] as { deps?: readonly unknown[]; value: T } | undefined;
      if (deps && old?.deps?.length === deps.length && deps.every((dep, index) => Object.is(dep, old.deps?.[index]))) return old.value;
      const value = make();
      slots[slot] = { deps, value };
      return value;
    };
    const useEffect = (effect: () => void | (() => void), deps?: readonly unknown[]) => {
      const slot = cursor;
      useMemo(() => pending.push(() => {
        cleanups.get(slot)?.();
        const cleanup = effect();
        if (cleanup) cleanups.set(slot, cleanup);
        else cleanups.delete(slot);
      }), deps);
    };
    const hooks = {
      forwardRef: (render: unknown) => ({ render }),
      lazy: () => () => null,
      Suspense: () => null,
      useId: () => 'test-id-' + cursor++,
      useMemo,
      useCallback: <T>(fn: T, deps?: readonly unknown[]) => useMemo(() => fn, deps),
      useEffect,
      useLayoutEffect: useEffect,
      useRef: <T>(current: T) => remember(cursor++, () => ({ current })),
      useState<T>(init: T | (() => T)) {
        const slot = cursor++;
        return [remember(slot, () => typeof init === 'function' ? (init as () => T)() : init),
          (next: T | ((previous: T) => T)) => {
            slots[slot] = typeof next === 'function' ? (next as (value: T) => T)(slots[slot] as T) : next;
          }];
      },
      useImperativeHandle<T>(ref: { current: T }, make: () => T) { if (ref) ref.current = make(); },
    };
    const reset = () => {
      for (const cleanup of cleanups.values()) cleanup();
      cleanups.clear();
      slots.length = 0;
    };
    mockImports(t, Object.fromEntries(files.map((file) => [file, { react: hooks }])));
    t.after(reset);
    return {
      reset,
      render<T>(render: () => T) {
        cursor = 0;
        const tree = render();
        for (const effect of pending.splice(0)) effect();
        return tree;
      },
    };
  }

  type Props = Record<string, any>;
  function findProps(tree: unknown, predicate: (props: Props) => boolean): Props | undefined {
    if (Array.isArray(tree)) {
      for (const child of tree) {
        const found = findProps(child, predicate);
        if (found) return found;
      }
    }
    if (tree && typeof tree === 'object' && 'props' in tree) {
      const props = tree.props as Props;
      return predicate(props) ? props : findProps(props.children, predicate);
    }
  }

  function memoryStorage() {
    const entries = new Map<string, string>();
    return {
      getItem: (key: string) => entries.get(key) ?? null,
      setItem: (key: string, value: string) => entries.set(key, value),
      removeItem: (key: string) => entries.delete(key),
    };
  }

  test('all four range engines keep a terminal question and retain every branch and comparison rule when cleared', async () => {
    const range = { start: '2026-06-15T22:40:00+08:00', end: '2026-06-16T00:40:00+08:00' };
    const followUp = '追问原话\n\n【任务】\n保留标题\n\n【问题】\n也保留这一行';
    const methods = [
      ['qimen', { qimen: { scope: 'hour', method: 'feipan' } }],
      ['liuren', {}],
      ['taiyi', { taiyi: { scope: 'hour' } }],
      ['huangji-jingshi', { huangji: { mode: 'datetime' } }],
    ] as const;
    for (const [method, settings] of methods) {
      const result = await calculate(method, { range, ...settings, question, currentTime });
      const count = result.data.branches.length;
      assert.ok(count > 1, method);
      assert.equal([...result.prompt.text.matchAll(/^【问题】$/gm)].length, 1, method);
      const replay = await reprompt({ method, result, question: followUp, currentTime });
      for (const [raw, expectedQuestion] of [[result.prompt.text, question], [replay.prompt.text, followUp]]) {
        const { body, questionSection } = splitPromptQuestion(raw);
        assert.equal(questionSection, `【问题】\n${expectedQuestion}`, method);
        assert.match(body, /【范围任务】/);
        for (const tier of ['brief', 'standard', 'deep'] as const) {
          const cleared = formatPromptForTier(raw, tier, '');
          assert.equal([...cleared.matchAll(/^【分支 \d+】$/gm)].length, count, method + ' ' + tier);
          assert.match(cleared, /【范围任务】/);
          assert.doesNotMatch(cleared, /【问题】|追问原话|原问题/);
          assert.ok(formatPromptForTier(raw, tier, expectedQuestion).endsWith(questionSection));
        }
      }
    }
  });

  test('flat and wrapped dual-person births reconcile embedded offsets with numeric and IANA fields', () => {
    const birth = { year: 2024, month: 2, day: 4, clock: '08:00+08:00' };
    const conflict = (path: string) => (error: unknown) =>
      error instanceof DomainError && error.path === path && /冲突/.test(error.message);
    for (const method of ['bazi-synastry', 'ziwei-synastry', 'astrolabe-synastry', 'maya', 'suyao'] as const) {
      for (const fields of [{ timezone: 9 }, { timeZoneId: 'America/Los_Angeles' }]) {
        for (const [person, path] of [
          [{ ...birth, ...fields }, 'person2.timezone'],
          [{ birth: { ...birth, ...fields } }, 'person2.birth.timezone'],
          [{ birth, ...fields }, 'person2.birth.timezone'],
          [{ ...fields, birth: '2024-02-04 08:00+08:00' }, 'person2.birth.timezone'],
        ] as const) {
          assert.throws(() => normalizeAgentToolInput(method, { person2: person }), conflict(path), method);
        }
      }
      for (const person of [
        { ...birth, clock: '01:30-08:00', month: 11, day: 3, timezone: '-8', timeZoneId: 'America/Los_Angeles' },
        { birth: { ...birth, clock: '08:00Z' }, timeZoneId: 'Etc/UTC' },
      ]) {
        const { person1 } = normalizeAgentToolInput(method, { person1: person });
        const normalized = method === 'ziwei-synastry' ? (person1 as Props).birth : person1 as Props;
        assert.equal(normalized.timezone, 'birth' in person ? 0 : -8);
      }
    }
  });

  test('chart history stores Zi Wei and restores it on Back, Forward, and reload', async (t) => {
    const browser = new EventTarget();
    const stack = [{ url: new URL('https://batch11.example/'), state: null as any }];
    let index = 0;
    const history = {
      get state() { return stack[index].state; },
      pushState(state: unknown, _unused: string, url: string) {
        stack.splice(index + 1, stack.length, { state: structuredClone(state), url: new URL(url, stack[index].url) });
        index++;
      },
      replaceState(state: unknown, _unused: string, url: string) {
        stack[index] = { state: structuredClone(state), url: new URL(url, stack[index].url) };
      },
      go(delta: number) { index += delta; browser.dispatchEvent(new Event('popstate')); },
    };
    const renderer = hookRenderer(t, 'useWorkspaceRouteState.ts', 'useWorkspaceNavigation.ts?chart-history', 'useWorkspaceBrowserNavigation.ts', 'useEdgeSwipeBack.ts');
    Object.defineProperty(browser, 'location', { get: () => stack[index].url });
    setGlobal(t, 'window', Object.assign(browser, { history, innerWidth: 1000 }));
    const [{ useWorkspaceRouteState }, { useWorkspaceNavigation }, { useWorkspaceBrowserNavigation }] = await Promise.all([
      import('../../src/app/hooks/useWorkspaceRouteState'), import(new URL('../../src/app/hooks/useWorkspaceNavigation.ts?chart-history', import.meta.url).href),
      import('../../src/app/hooks/useWorkspaceBrowserNavigation'),
    ]);
    const prefs = { ...DEFAULT_WORKSPACE_PREFERENCES, defaultChartFeature: 'bazi' as const };
    const noop = () => {};
    const chat = { agentRunningRef: { current: true }, activeAgentSessionId: '', agentSessionsRef: { current: [] },
      setActiveAgentSessionId: noop, addAgentSession: noop };
    const result = { mobileResultAssistantOpen: false, resultControllerRef: { current: null },
      activeResultMetaRef: { current: {} }, lastResultContextRef: { current: {} },
      resultOpenGeneration: { invalidate: noop }, setMobileResultAssistantOpen: noop };
    const dialogs = { consumeModalBackPopState: () => false, hasOpenWorkspaceModal: false,
      setDrawerTab: noop, setDrawerFillTarget: noop, setChartError: noop, setTimeReverseContext: noop };
    const view = () => renderer.render(() => {
      const route = useWorkspaceRouteState(prefs);
      const navigation = useWorkspaceNavigation(route, chat, result as never, dialogs, { setStoreRevision: noop });
      const ui = useWorkspaceBrowserNavigation(route, result as never, dialogs, prefs, chat, navigation,
        { restoreResultFromLocation: async () => {}, callbacksRef: { current: {} } } as never);
      return { route, navigation, ui };
    });
    view().navigation.navigateToRoute('chart-input', { featureId: 'ziwei', method: 'ziwei', domain: 'personal-chart' });
    assert.equal(history.state.mingyuNavigation.chartMethod, 'ziwei');
    view().ui.domainTabs.find(({ id }) => id === 'tools')!.onClick();
    history.go(-1);
    assert.equal(view().route.preferredPersonalChartTab, 'ziwei');
    assert.equal(view().route.activeMethod, 'ziwei');
    history.go(1);
    assert.equal(view().route.activeRoute, 'tools');
    view().navigation.navigateToRoute('chart-input', { featureId: 'qizheng', method: 'qizheng', domain: 'personal-chart' });
    history.go(-2);
    assert.equal(view().route.activeMethod, 'ziwei');
    history.go(2);
    assert.equal(view().route.activeMethod, 'qizheng');
    renderer.reset();
    assert.equal(view().route.preferredPersonalChartTab, 'qizheng');
    assert.equal(parseWorkspaceLocation('/chart', '', prefs).method, 'bazi');
    assert.equal(parseWorkspaceLocation('/chart', '', prefs, { mingyuNavigation: { chartMethod: 'tarot' } }).method, 'bazi');
  });

  test('switching New York to Chicago clears the overlapping DST selection in the person draft', async (t) => {
    const renderer = hookRenderer(t, 'PersonFormCard.tsx', 'usePersonFormCard.ts', 'ChartInputView.tsx');
    const [{ PersonFormCard }, { ChartInputView }] = await Promise.all([
      import('../../src/app/components/person/PersonFormCard'), import('../../src/app/views/ChartInputView'),
    ]);
    let confirm: ((selection: Props) => void) | undefined;
    const birthPlaceModal = { open: (options: Props) => { confirm = options.onConfirm; } };
    const initialCase = createDefaultPersonalCase({
      year: '2024', month: '11', day: '3', birthHour: '01', birthMinute: '30',
      birthPlace: 'New York', timeZoneId: 'America/New_York', timezone: -5, longitude: -74, latitude: 40.71,
    });
    type Person = typeof initialCase;
    let updated: Person | undefined;
    const view = () => renderer.render(() => (PersonFormCard as unknown as { render(props: Props): unknown }).render({
      initialCase, birthPlaceModal, onChange: (person: Person) => { updated = person; },
    }));
    const choose = (displayName: string, timeZoneId: string, timezone: number) => {
      findProps(view(), (props) => props.id === 'self-birth-place-input')!.onClick();
      confirm!({ displayName, timeZoneId, timezone, longitude: -87.63, latitude: 41.88,
        provinceId: '', provinceName: '', cityId: '', cityName: '', districtId: '', districtName: '' });
    };
    choose('New York area', 'America/New_York', -4);
    assert.equal(resolveCaseTimeZoneFields(updated!).timezone, -5);
    choose('Chicago', 'America/Chicago', -6);
    assert.equal(updated!.timeZoneId, 'America/Chicago');
    assert.deepEqual(listCaseBirthRepeatedOffsets(updated!), [-5, -6]);
    assert.equal(updated!.timezone, undefined);
    assert.equal(resolveCaseTimeZoneFields(updated!).timezone, undefined);
    const cardTree = view();
    assert.equal(findProps(cardTree, (props) => Boolean(findProps(props.children, (child) =>
      child.children === '选择回拨前或回拨后')) && typeof props.onChange === 'function')?.value, '');
    renderer.reset();
    const onSubmit = () => {};
    const chart = renderer.render(() => ChartInputView({
      seededPerson: updated!, personFormReady: true, onSubmit,
    } as Parameters<typeof ChartInputView>[0]));
    assert.equal(findProps(chart, (props) => props.onClick === onSubmit)?.disabled, true);
  });

  test('JSON asset failure cancels unread responses and aborts each attempt before retry or rejection', async (t) => {
    const signals: AbortSignal[] = [];
    const canceled: Array<RequestCache | undefined> = [];
    const caches: Array<RequestCache | undefined> = [];
    let wrongMime = true;
    setGlobal(t, 'fetch', async (_url: string, init: RequestInit) => {
      if (signals.length) assert.equal(signals.at(-1)!.aborted, true);
      if (!wrongMime && init.cache === 'reload') return Response.json({ valid: true });
      caches.push(init.cache);
      signals.push(init.signal!);
      return wrongMime
        ? new Response(new ReadableStream({ cancel() { canceled.push(init.cache); } }),
          { headers: { 'content-type': 'text/html' } })
        : new Response('{', { headers: { 'content-type': 'application/json' } });
    });
    const parse = (response: Response) => parseJsonObjectAsset(response, '资源不可用', '格式有误');
    await assert.rejects(fetchJsonAssetWithReload('/asset.json', parse), /资源不可用/);
    assert.deepEqual(caches, [undefined, 'reload']);
    assert.deepEqual(canceled, caches);
    assert.ok(signals.every((signal) => signal.aborted));

    wrongMime = false;
    assert.deepEqual(await fetchJsonAssetWithReload('/asset.json', parse), { valid: true });
  });

  test('concurrent marker writes check the shared floor plan at the 30-marker limit', async (t) => {
    const storage = memoryStorage();
    setGlobal(t, 'window', { localStorage: storage });
    const marker = (index: number): FloorPlanMarker => ({ id: `m${index}`, kind: 'door', label: '门', x: 50, y: 50 });
    const profile = createDefaultHouseProfile({ id: 'house' });
    profile.floorPlan.markers = Array.from({ length: MAX_FLOOR_PLAN_MARKERS - 1 }, (_, index) => marker(index));
    assert.ok(saveHouseProfilesStore({ profiles: [profile], activeId: profile.id }));
    const add = (index: number) => commitHouseProfilesStore((live) =>
      updateHouseProfile(live, profile.id, (current) => addFloorPlanMarker(current, marker(index))));
    const [first, second] = await Promise.all([add(29), add(30)]);
    for (const store of [first, second, loadHouseProfilesStore()]) {
      const markers = store!.profiles[0].floorPlan.markers;
      assert.equal(markers.length, 30);
      assert.equal(markers.at(-1)!.id, 'm29');
    }
  });

  test('cross-tab mode changes replace the pending AI request status in both actions', { timeout: 10_000 }, async (t) => {
    const renderer = hookRenderer(t, 'WebAiConfigForm.tsx');
    const storage = memoryStorage();
    const browser = Object.assign(new EventTarget(), { localStorage: storage, location: new URL('https://batch11.example/') });
    setGlobal(t, 'window', browser);
    setGlobal(t, 'localStorage', storage);
    assert.ok(writeWebAiConfig({ baseUrl: 'https://example.com/v1', apiKey: 'test', model: 'test' }));
    const changeMode = (mode: string) => {
      storage.setItem(WEB_AI_STORAGE_KEYS.mode, mode);
      const event = Object.assign(new Event('storage'), { key: WEB_AI_STORAGE_KEYS.mode });
      browser.dispatchEvent(event);
    };
    let started = Promise.withResolvers<AbortSignal>();
    let response = Promise.withResolvers<Response>();
    setGlobal(t, 'fetch', async (url: string, init: RequestInit) => {
      if (!String(url).endsWith('/models')) return Response.json({ builtinEnabled: true });
      started.resolve(init.signal!);
      return response.promise;
    });
    const { WebAiConfigForm } = await import('../../src/app/components/WebAiConfigForm');
    const view = () => renderer.render(() => WebAiConfigForm({}));
    const button = (label: string) => findProps(view(), (props) => typeof props.onClick === 'function'
      && Boolean(findProps(props.children, (child) => child.children === label)))!;
    const status = () => findProps(view(), (props) => props.role === 'status')?.children;
    for (const [label, pendingText] of [['获取模型', '获取中…'], ['测试连通', '检测中…']]) {
      const request = button(label).onClick() as Promise<void>;
      const signal = await started.promise;
      assert.equal(status(), pendingText);
      changeMode('builtin');
      view();
      assert.equal(signal.aborted, true);
      changeMode('custom');
      assert.match(status(), /其他标签页.*已取消/);
      assert.equal(button(label).disabled, false);
      response.resolve(Response.json({ data: [{ id: 'test' }] }));
      await request;
      assert.match(status(), /其他标签页.*已取消/);
      started = Promise.withResolvers<AbortSignal>();
      response = Promise.withResolvers<Response>();
    }
  });

  test('simulated and mixed yarrow casts replay all splits and retain their source in both prompt paths', async () => {
    for (const source of ['simulated', 'mixed'] as const) {
      const lines = Array.from({ length: 6 }, (_, index) =>
        computeDayangThreeChanges(source === 'mixed' && index === 0 ? 23 : undefined, () => 0.42));
      const { liuyao } = buildDivinationPayload({
        method: 'liuyao', liuyaoCastMode: 'yarrow', liuyaoYarrowLines: lines, question, liveNowDate: new Date(currentTime),
      } as DivinationFormStateSnapshot) as { liuyao: Props };
      assert.equal(liuyao.yarrowSplitSource, source);
      const splits = lines.flatMap(({ changes }) => changes.map(({ left }) => left));
      assert.equal(splits.length, 18);
      assert.deepEqual(liuyao.yarrowSplits, splits);
      const label = source === 'mixed' ? /手工与程序模拟混合/ : /程序随机模拟蓍草/;
      const input = { liuyao, question, currentTime };
      const result = await calculate('liuyao', input);
      assert.deepEqual(result.data.yaoArray, lines.map(({ value }) => value));
      assert.equal(result.data.generation.yarrow.splitSource, source);
      assert.deepEqual(result.data.generation.yarrow.lines.flatMap(({ changes }: Props) => changes.map(({ left }: Props) => left)), splits);
      for (const saved of [result, await calculate('liuyao', { ...input, range: {
        start: '2026-06-15T00:00:00Z', end: '2026-06-15T00:02:00Z',
      } })]) {
        const replay = await reprompt({ method: 'liuyao', result: saved, question, currentTime });
        const genFact = saved.data.kind === 'range'
          ? saved.data.branches[0].data.evidenceAnalysis.generationFact
          : saved.data.evidenceAnalysis.generationFact;
        assert.match(genFact.promptText, label);
        for (const text of [saved.prompt.text, replay.prompt.text]) {
          assert.doesNotMatch(text, /分堆方式：手工分堆/);
          assert.ok(text.includes((saved.data.kind === 'range' ? saved.data.branches[0].data : saved.data).originalName));
        }
      }
      const { yarrowSplitSource: _source, ...oldSettings } = liuyao;
      const legacy = await calculate('liuyao', { ...input, liuyao: oldSettings });
      assert.match(legacy.data.evidenceAnalysis.generationFact.promptText, /调用方提供的蓍草分堆/);
      const legacyReplay = await reprompt({ method: 'liuyao', result: legacy, question, currentTime });
      assert.ok(legacyReplay.prompt.text.includes(legacy.data.originalName));
    }
  });

  describe('case drafts and floor plan backups', () => {
    function setGlobal(t: TestContext, key: string, value: unknown) {
      const previous = Object.getOwnPropertyDescriptor(globalThis, key);
      Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
      t.after(() => {
        if (previous) Object.defineProperty(globalThis, key, previous);
        else Reflect.deleteProperty(globalThis, key);
      });
    }

    function browserStorage(t: TestContext, beforeWrite?: (key: string, value: string) => void) {
      const rows = new Map<string, string>();
      const storage: Storage = {
        get length() { return rows.size; },
        key: (index) => [...rows.keys()][index] ?? null,
        getItem: (key) => rows.get(key) ?? null,
        setItem(key, value) { beforeWrite?.(key, value); rows.set(key, value); },
        removeItem: (key) => { rows.delete(key); },
        clear: () => rows.clear(),
      };
      setGlobal(t, 'window', Object.assign(new EventTarget(), { localStorage: storage }));
      setGlobal(t, 'localStorage', storage);
      setGlobal(t, 'indexedDB', undefined);
      return storage;
    }

    // Render the actual components and drive their handlers without adding a DOM renderer.
    function componentHarness(t: TestContext, parent: string) {
      let cursor = 0;
      const slots: unknown[] = [];
      const remember = <T>(slot: number, make: () => T): T => {
        if (!(slot in slots)) slots[slot] = make();
        return slots[slot] as T;
      };
      const hooks = {
        forwardRef: (render: unknown) => ({ render }),
        useState<T>(initial: T | (() => T)) {
          const slot = cursor++;
          return [remember(slot, () => typeof initial === 'function' ? (initial as () => T)() : initial),
            (next: T | ((previous: T) => T)) => {
              slots[slot] = typeof next === 'function' ? (next as (previous: T) => T)(slots[slot] as T) : next;
            }];
        },
        useRef: <T>(current: T) => remember(cursor++, () => ({ current })),
        useMemo: <T>(make: () => T) => make(),
        useCallback: <T>(callback: T) => callback,
        useEffect() {},
        useLayoutEffect() {},
        useImperativeHandle<T>(ref: { current: T }, make: () => T) { ref.current = make(); },
      };
      const key = `batch6:${parent}`;
      setGlobal(t, key, hooks);
      const hook = registerHooks({
        resolve(specifier, context, next) {
          if (specifier !== 'react' || !context.parentURL || !(context.parentURL.endsWith(parent) || (parent.endsWith('PersonFormCard.tsx') && context.parentURL.endsWith('/usePersonFormCard.ts')))) return next(specifier, context);
          const source = Object.keys(hooks).map((name) => `export const ${name} = globalThis[${JSON.stringify(key)}].${name};`).join('\n');
          return { url: 'data:text/javascript,' + encodeURIComponent(source), shortCircuit: true };
        },
        load(url, context, next) {
          return url.endsWith('.css') ? { format: 'module', source: '', shortCircuit: true } : next(url, context);
        },
      });
      t.after(() => hook.deregister());
      return {
        reset: () => { slots.length = 0; },
        render<T>(render: () => T): T { cursor = 0; return render(); },
      };
    }

    function findProps(tree: unknown, matches: (props: Record<string, any>) => boolean): Record<string, any> | undefined {
      if (Array.isArray(tree)) {
        for (const child of tree) {
          const found = findProps(child, matches);
          if (found) return found;
        }
      }
      if (tree && typeof tree === 'object' && 'props' in tree && tree.props) {
        const props = tree.props as Record<string, any>;
        return matches(props) ? props : findProps(props.children, matches);
      }
    }

    test('single and compatibility chart forms save only draft edits and reject conflicting partner changes before saving either case', async (t) => {
      browserStorage(t);
      const cards = componentHarness(t, '/PersonFormCard.tsx');
      const workspace = componentHarness(t, '/PersonFormWorkspace.tsx?case-drafts');
      const { PersonFormCard } = await import('../../src/app/components/person/PersonFormCard');
      const { default: PersonFormWorkspace } = await import(new URL('../../src/app/components/person/PersonFormWorkspace.tsx?case-drafts', import.meta.url).href);
      const card = PersonFormCard as unknown as { render: (props: PersonFormCardProps, ref: object) => unknown };
      const form = PersonFormWorkspace as unknown as { render: (props: object, ref: object) => unknown };
      const mounted = { current: null as PersonFormWorkspaceHandle | null };
      const first = savePersonalCase({ name: '甲方' });
      const second = savePersonalCase({ name: '乙方' });
      const mount = (mode: 'single' | 'compatibility') => {
        workspace.reset();
        const tree = workspace.render(() => form.render({
          mode, initialSelf: first, defaultSaveToCase: true,
          initialSaveChoices: { self: true, partner: true },
        }, mounted));
        for (const role of mode === 'single' ? ['self'] : ['self', 'partner']) {
          const props = findProps(tree, (props) => props.role === role && typeof props.onChange === 'function')!;
          cards.reset();
          cards.render(() => card.render(props, props.ref));
        }
        return mounted.current!;
      };
      const single = mount('single');
      togglePersonalCasePin(first.id);
      savePersonalCase({ month: '7' }, first.id);
      single.selfCard!.updatePerson({ name: '甲方更新' });
      assert.equal(single.persistIfRequested().self.pinned, true);
      assert.equal(getPersonalCaseById(first.id)?.month, '7');
      assert.equal(getPersonalCaseById(first.id)?.name, '甲方更新');

      const pair = mount('compatibility');
      const partner: PersonFormCardHandle = pair.partnerCard!;
      partner.setPerson(second);
      togglePersonalCasePin(second.id);
      savePersonalCase({ year: '1995' }, second.id);
      partner.updatePerson({ year: '1996' });
      pair.selfCard!.setPerson(getPersonalCaseById(first.id)!);
      pair.selfCard!.updatePerson({ day: '18' });
      assert.throws(() => pair.persistIfRequested(), /其他标签页修改.*重新打开档案/);
      assert.notEqual(getPersonalCaseById(first.id)?.day, '18');
      assert.equal(getPersonalCaseById(second.id)?.year, '1995');
      partner.setPerson(getPersonalCaseById(second.id)!);
      partner.updatePerson({ day: '12' });
      const saved = pair.persistIfRequested();
      assert.equal(saved.partner?.pinned, true);
      assert.equal(saved.partner?.day, '12');
      assert.equal(saved.self.day, '18');

      const shared = mount('compatibility');
      const sameCase = getPersonalCaseById(first.id)!;
      shared.selfCard!.setPerson(sameCase);
      shared.partnerCard!.setPerson(sameCase);
      shared.selfCard!.updatePerson({ month: '2' });
      shared.partnerCard!.updatePerson({ day: '15' });
      assert.throws(() => shared.persistIfRequested(), /出生日期.*冲突/);
      assert.deepEqual(getPersonalCaseById(first.id), sameCase);
      shared.partnerCard!.setPerson(sameCase);
      shared.partnerCard!.updatePerson({ name: '合并命例' });
      const combined = shared.persistIfRequested();
      assert.equal(combined.self.month, '2');
      assert.equal(combined.self.name, '合并命例');
      assert.deepEqual(combined.self, combined.partner);
    });

    function floorPlanDatabase(t: TestContext, initial: Map<string, unknown>) {
      const request = (result: unknown) => {
        const value = { result, onsuccess: () => {} };
        queueMicrotask(() => value.onsuccess());
        return value;
      };
      let rows = initial;
      let rejectWrites = false;
      setGlobal(t, 'indexedDB', { open(name: string) {
        if (name !== 'mingyu-fengshui-assets') {
          // A fresh history database has two empty stores.
          return request({
            close() {},
            transaction() {
              const tx = { oncomplete() {}, objectStore: () => ({ getAll: () => request([]) }) };
              setImmediate(() => tx.oncomplete());
              return tx;
            },
          });
        }
        return request({
          close() {},
          transaction(_name: string, mode: string) {
            if (rejectWrites && mode === 'readwrite') throw new DOMException('Quota', 'QuotaExceededError');
            const staged = new Map(rows);
            const tx = {
              oncomplete() {},
              objectStore: () => ({
                get: (key: string) => request(staged.get(key)),
                put: (value: unknown, key: string) => { staged.set(key, value); return request(key); },
                delete: (key: string) => { staged.delete(key); return request(undefined); },
              }),
            };
            setImmediate(() => {
              if (mode === 'readwrite') {
                rows.clear();
                for (const [key, value] of staged) rows.set(key, value);
              }
              tx.oncomplete();
            });
            return tx;
          },
        });
      } });
      return {
        useDatabase: (next: Map<string, unknown>) => { rows = next; },
        rejectWrites: (reject: boolean) => { rejectWrites = reject; },
      };
    }

    test('floor-plan backups round-trip original blobs before publishing references and report invalid, missing and legacy images', async (t) => {
      const target = new Map<string, unknown>();
      let restoring = false;
      const storage = browserStorage(t, (key, raw) => {
        if (!restoring || key !== PROFILES_STORAGE_KEY) return;
        for (const { floorPlan } of JSON.parse(raw).profiles) {
          if (floorPlan.imageId) assert.ok(target.get('profile:' + floorPlan.imageId) instanceof Blob);
        }
      });
      const db = floorPlanDatabase(t, new Map());
      const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aWfoAAAAASUVORK5CYII=', 'base64');
      setGlobal(t, 'createImageBitmap', async (blob: Blob) => {
        assert.deepEqual(Buffer.from(await blob.arrayBuffer()), png);
        return { width: 1, height: 1, close() {} };
      });
      const profiles = ['original', 'missing', 'unsafe', 'too-large'].map((id) => createDefaultHouseProfile({
        id, floorPlan: { ...createDefaultFloorPlan(), imageId: id + '-img', imageName: id + '.png' },
      }));
      storage.setItem(PROFILES_STORAGE_KEY, JSON.stringify({ version: 1, activeId: 'original', profiles }));
      await saveFloorPlanImageBlob('original-img', new Blob([png], { type: 'image/png' }));
      await saveFloorPlanImageBlob('unsafe-img', new Blob(['<svg/>'], { type: 'image/svg+xml' }));
      await saveFloorPlanImageBlob('too-large-img', new Blob([new Uint8Array(50 * 1024 * 1024 + 1)], { type: 'image/png' }));
      const backup = await buildLocalDataBackupAsync();
      assert.equal(backup.floorPlanImagesMissing, 3);
      assert.deepEqual(backup.floorPlanImages?.map(({ imageId, mime }) => [imageId, mime]), [['original-img', 'image/png']]);
      storage.clear();
      db.useDatabase(target);
      restoring = true;
      const restored = await importLocalDataBackupAsync(JSON.stringify(backup));
      assert.equal(restored.floorPlanImagesMissing, 3);
      const imported = JSON.parse(storage.getItem(PROFILES_STORAGE_KEY)!);
      const importedId = imported.profiles[0].floorPlan.imageId;
      assert.deepEqual(Buffer.from(await (await loadFloorPlanImageBlob(importedId))!.arrayBuffer()), png);
      assert.ok(imported.profiles.slice(1).every(({ floorPlan }: any) => floorPlan.imageId === ''));

      storage.clear();
      const legacy = encodeBackupPayload(backup.items);
      assert.equal((await importLocalDataBackupAsync(JSON.stringify(legacy))).floorPlanImagesMissing, 4);
      storage.clear();
      db.rejectWrites(true);
      const unavailable = await importLocalDataBackupAsync(JSON.stringify(backup));
      assert.equal(unavailable.floorPlanImagesMissing, 4);
      db.rejectWrites(false);
      assert.equal((await importLocalDataBackupAsync(JSON.stringify(backup))).floorPlanImagesMissing, 3);
      assert.ok(JSON.parse(storage.getItem(PROFILES_STORAGE_KEY)!).profiles[0].floorPlan.imageId);
      storage.clear();
      const tampered = { ...backup, floorPlanImages: [{ ...backup.floorPlanImages![0], mime: 'image/webp' }] };
      assert.equal((await importLocalDataBackupAsync(JSON.stringify(tampered))).floorPlanImagesMissing, 4);
    });

    async function waitUntil(predicate: () => boolean, timeoutMs = 3000) {
      const deadline = Date.now() + timeoutMs;
      while (!predicate() && Date.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
    }

    test('the real single-chart start and follow-up use the current site token through the Worker gate', async (t) => {
      browserStorage(t);
      const env = {
        AI_REQUIRE_TOKEN: 'true', AI_ACCESS_TOKEN: 'site-token', AI_BUILTIN_ENABLED: 'true',
        AI_API_KEY: 'provider-key', AI_BASE_URL: 'https://model.example/v1', AI_MODEL: 'mock-model',
        ASSETS: { async fetch() { return new Response(null, { status: 404 }); } },
      };
      const statuses: number[] = [];
      const messages: string[][] = [];
      setGlobal(t, 'fetch', async (input: string | Request, init?: RequestInit) => {
        const url = new URL(typeof input === 'string' ? input : input.url, 'https://site.example');
        if (url.origin === 'https://model.example') {
          const request = typeof input === 'string' ? new Request(input, init) : input;
          assert.equal(request.headers.get('authorization'), 'Bearer provider-key');
          messages.push((await request.json()).messages.map(({ content }: { content: string }) => content));
          const frame = { choices: [{ delta: { content: `第 ${messages.length} 次回复` }, finish_reason: 'stop' }] };
          return new Response(`data: ${JSON.stringify(frame)}\n\ndata: [DONE]\n\n`, { headers: { 'content-type': 'text/event-stream' } });
        }
        const request = new Request(url, init);
        const response = await worker.fetch(request, env);
        if (url.pathname === '/api/ai/chat') statuses.push(response.status);
        return response;
      });
      assert.equal(setWebAiMode('builtin', true), true);
      assert.equal(setBuiltinAiToken('site-token'), true);
      assert.equal((await fetchBuiltinAiStatus()).builtinEnabled, true);
      const { mountSingleReading } = await import('./reading-panel-harness');
      const reading = mountSingleReading(t, '本命盘原文');
      reading.start();
      await waitUntil(() => loadStoredSingleReadings().length > 0);
      assert.deepEqual(statuses, [200]);
      assert.equal(loadStoredSingleReadings()[0]?.messages[0]?.content, '第 1 次回复');

      env.AI_ACCESS_TOKEN = 'rotated-site-token';
      assert.equal(setBuiltinAiToken(env.AI_ACCESS_TOKEN), true);
      reading.ask('再看事业');
      await waitUntil(() => loadStoredSingleReadings()[0]?.messages.length === 3);
      assert.deepEqual(statuses, [200, 200]);
      assert.ok(messages[1].includes('第 1 次回复'));
      assert.match(messages[1].at(-1)!, /再看事业/);
      assert.equal(loadStoredSingleReadings()[0]?.messages.at(-1)?.content, '第 2 次回复');
    });

    test('IndexedDB 不可用环境下的占卜保存与删除直接写入单源 localStorage，IDB 故障时不降级脏写', async (t) => {
      const storage = browserStorage(t);
      setGlobal(t, 'indexedDB', undefined);
      const saved = await saveDivinationRecord({ method: 'tarot', question: '新问', inputJson: '{}', result: { prompt: { text: '原盘' } } });
      assert.ok(saved);
      assert.equal(JSON.parse(storage.getItem(DIVINATION_RECORDS_STORAGE_KEY)!).length, 1);
      assert.deepEqual(await deleteDivinationRecord(saved.id), []);
      assert.deepEqual(JSON.parse(storage.getItem(DIVINATION_RECORDS_STORAGE_KEY)!), []);

      setGlobal(t, 'indexedDB', { open() { throw new DOMException('unavailable', 'UnknownError'); } });
      assert.equal(await saveDivinationRecord({ method: 'tarot', question: '故障写', inputJson: '{}', result: { prompt: { text: '原盘' } } }), null);
      assert.deepEqual(JSON.parse(storage.getItem(DIVINATION_RECORDS_STORAGE_KEY)!), []);
    });

    test('backup import accepts only remaining single-reading slots and existing conversations stay writable over the limit', async (t) => {
      const storage = browserStorage(t);
      const entry = (key: string, value = '原回复', updatedAt = '2026-12-01T00:00:00Z') =>
        ({ key, model: 'builtin', updatedAt, messages: [{ role: 'assistant' as const, content: value }] });
      const existing = Array.from({ length: MAX_STORED_SINGLE_READINGS - 1 }, (_, index) =>
        entry(`old-${index}`, '原回复', new Date(Date.UTC(2026, 9, 1 + index)).toISOString()));
      storage.setItem(SINGLE_READINGS_STORAGE_KEY, JSON.stringify(existing));
      const summary = await importLocalDataBackupAsync(JSON.stringify(encodeBackupPayload({
        [SINGLE_READINGS_STORAGE_KEY]: JSON.stringify([entry('added'), entry('skip'), entry('skip'), entry('skip-2'),
          entry('old-0', '备份中的新回复', '2026-12-02T00:00:00Z')]),
      })));
      assert.equal(summary.singleReadingsSkippedCapacity, 2);
      assert.equal(loadStoredSingleReadings().length, MAX_STORED_SINGLE_READINGS);
      assert.equal(loadStoredSingleReadings().find(({ key }) => key === 'old-0')?.messages[0].content, '备份中的新回复');
      assert.ok(saveStoredSingleReading(entry('old-0', '满额仍可更新', '2026-12-02T12:00:00Z')));
      assert.equal(saveStoredSingleReading(entry('new-over-limit', '新解读触发淘汰', '2026-12-03T00:00:00Z')), true);
      const afterEvict = loadStoredSingleReadings();
      assert.equal(afterEvict.length, MAX_STORED_SINGLE_READINGS);
      assert.equal(afterEvict[0]?.key, 'new-over-limit');
      assert.equal(afterEvict[0]?.messages[0].content, '新解读触发淘汰');
      assert.equal(afterEvict.some(({ key }) => key === 'old-1'), false);
    });

    test('an undecodable annual shard reloads once and is evicted if the retry fails', async (t) => {
      const shard = JSON.parse(readFileSync('src/systems/qizheng/period-data/shard-2025-2049.json', 'utf8'));
      const bad = { years: { ...shard.years, 2026: { ...shard.years[2026], planets: 'AA==' } } };
      const missing = { years: { 2026: { ...shard.years[2026], mean: undefined } } };
      assert.equal(isQizhengPeriodShard(missing), false);
      assert.equal(isQizhengPeriodShard(bad), false);
      const requests: Array<RequestCache | undefined> = [];
      let fixed = false;
      setGlobal(t, '__MINGYU_BROWSER_ASSETS__', true);
      setGlobal(t, 'fetch', async (url: string, init?: RequestInit) => {
        assert.match(url, /shard-2025-2049\.json$/);
        requests.push(init?.cache);
        return Response.json(fixed && init?.cache === 'reload' ? shard : bad);
      });
      const input = {
        question: '年度流曜', birth: { year: 1990, month: 6, day: 15, hour: 12, minute: 0, timezone: 8, longitude: 121.47, latitude: 31.23 },
        flow: { kind: 'year' as const, year: 2026 }, periodEvents: true,
      };
      await assert.rejects(calculate('qizheng', input), /七政/);
      assert.deepEqual(requests, [undefined, 'reload']);
      fixed = true;
      assert.ok((await calculate('qizheng', input)).data.flowing?.period?.events.length);
      assert.deepEqual(requests, [undefined, 'reload', undefined, 'reload']);
      await calculate('qizheng', input);
      assert.equal(requests.length, 4);
    });
  });
});

describe("compatibility routes and records", () => {
  function setGlobal(t: TestContext, name: string, value: unknown) {
    const before = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { configurable: true, value });
    t.after(() => {
      if (before) Object.defineProperty(globalThis, name, before);
      else Reflect.deleteProperty(globalThis, name);
    });
  }

  function memoryStorage(blockedWrites = false): Storage {
    const entries = new Map<string, string>();
    return {
      get length() { return entries.size; },
      clear: () => entries.clear(),
      getItem: (key) => entries.get(key) ?? null,
      key: (index) => [...entries.keys()][index] ?? null,
      removeItem: (key) => { entries.delete(key); },
      setItem: (key, value) => {
        if (blockedWrites) throw new DOMException('QuotaExceededError', 'QuotaExceededError');
        entries.set(key, value);
      },
    };
  }

  test('合盘记录使用不透明 ID 避免在 URL 中泄露双方出生资料，并保留本地查重', (t) => {
    setGlobal(t, 'localStorage', memoryStorage());
    const uuid = '1c4731cc-355a-4b6d-b95c-baa71994ce2d';
    t.mock.method(crypto, 'randomUUID', () => uuid);
    const first = createDefaultPersonalCase({
      id: 'case-a', name: '甲测试', year: '1992', month: '07', day: '14',
      birthHour: '09', birthMinute: '35', longitude: 116.4074, latitude: 39.9042, timeZoneId: 'Asia/Shanghai',
    });
    const second = createDefaultPersonalCase({
      id: 'case-b', name: '乙测试', year: '1994', month: '11', day: '28',
      birthHour: '21', birthMinute: '18', longitude: 121.4737, latitude: 31.2304, timeZoneId: 'Asia/Singapore',
    });
    const created = upsertCompatibilityRecord(first, second, { relationship: 'career', method: 'bazi-synastry' });
    assert.equal(created.id, `compat_${uuid}`);
    const deduplicated = upsertCompatibilityRecord(first, second, { relationship: 'career', method: 'ziwei-synastry' });
    assert.equal(deduplicated.id, created.id);
    assert.equal(loadCompatibilityRecords().length, 1);
  });

  test('合盘历史写入失败时保留提示，仍允许打开合盘结果页且不写入无效 recordId', async (t) => {
    setGlobal(t, 'localStorage', memoryStorage(true));
    const routes: Array<{ page: string; recordId?: string }> = [];
    let openedCompat = false;
    const profile = {
      year: 1995, month: 3, day: 15, gender: 'male', calendarType: 'solar',
      timeIndex: 4, timeKind: 'exact', hour: 7, minute: 26,
    } as const;
    await applyLocalAgentRecommendationAction({
      isCurrent: () => true,
      seededPerson: createDefaultPersonalCase(),
      compatRelationship: 'general',
      pendingChartQuestionRef: { current: '' },
      setPartnerSeed() {},
      setCompatRelationship() {},
      setCompatibilityMethod() {},
      setPreferredPersonalChartTab() {},
      openHomeTileWorkbench() { assert.fail('不应只打开工作台'); },
      async executeDivination() { assert.fail('不应走占卜入口'); },
      async quickExecuteHomeTile() { assert.fail('不应走快占'); },
      navigateToRoute(page, options) {
        routes.push({ page, recordId: options?.resultRef?.recordId });
      },
      async openResult(request) {
        openedCompat = request.mode === 'compatibility';
      },
    }, {
      method: 'bazi-synastry',
      query: '合盘测试',
      isTwoPerson: true,
      structured: {},
      profiles: [{ ...profile, name: '甲' }, { ...profile, name: '乙' }],
    });
    assert.equal(openedCompat, true);
    assert.equal(routes.length, 1);
    assert.equal(routes[0]?.page, 'result');
    assert.equal(routes[0]?.recordId, undefined);
    assert.equal(typeof openVisualResultFromAgentAction, 'function');
  });

  test('奇门范围与终身局追问拒绝缺失或篡改暗干', async () => {
    const rangeInput = {
      question: '合作推进如何？',
      currentTime: '2026-06-15T04:00:00Z',
      range: { start: '2024-02-19T03:00:00Z', end: '2024-02-19T05:00:00Z' },
      qimen: { scope: 'hour' as const },
    };
    const rangeResult = await calculate('qimen', rangeInput);
    const legacyRangeData = JSON.parse(JSON.stringify(rangeResult.data)) as {
      branches: Array<{ data: { jiuGongGe: Array<Record<string, unknown>> } }>;
    };
    for (const branch of legacyRangeData.branches) {
      for (const palace of branch.data.jiuGongGe) delete palace.anGan;
    }
    const incompleteRange = await packRepromptToken({ ...rangeResult, data: legacyRangeData });
    await assert.rejects(reprompt({ repromptToken: incompleteRange, question: '继续核对暗干' }),
      { code: 'REPROMPT_SNAPSHOT_TAMPERED' });
    const rangeToken = await packRepromptToken(rangeResult);
    const repromptedRange = await reprompt({
      method: 'qimen',
      repromptToken: rangeToken,
      question: '请分时段总结关键门星',
      currentTime: '2026-06-15T04:00:00Z',
    });
    assert.ok(repromptedRange.prompt.text.includes('【时间范围】'));

    const tamperedRangeData = JSON.parse(JSON.stringify(rangeResult.data)) as {
      branches: Array<{ data: { jiuGongGe: Array<{ anGan: { stem: string } }> } }>;
    };
    tamperedRangeData.branches[0]!.data.jiuGongGe[0]!.anGan.stem = '乙';
    const tamperedRangeToken = await packRepromptToken({ ...rangeResult, data: tamperedRangeData });
    await assert.rejects(() => reprompt({
      method: 'qimen',
      repromptToken: tamperedRangeToken,
      question: '追问',
      currentTime: '2026-06-15T04:00:00Z',
    }), { code: 'REPROMPT_SNAPSHOT_TAMPERED' });

    const lifetimeInput = {
      question: '一生事业脉络如何？',
      currentTime: '2026-06-15T04:00:00Z',
      birth: { year: 1990, month: 5, day: 15, hour: 14, minute: 30, second: 0, timezone: 8 },
    };
    const lifetimeResult = await calculate('qimen-lifetime', lifetimeInput);
    const legacyLifetimeData = JSON.parse(JSON.stringify(lifetimeResult.data)) as {
      baseChart: {
        jiuGongGe: Array<Record<string, unknown>>;
        evidenceAnalysis?: { candidates?: Array<{ palace?: Record<string, unknown> }> };
      };
    };
    for (const palace of legacyLifetimeData.baseChart.jiuGongGe) delete palace.anGan;
    for (const candidate of legacyLifetimeData.baseChart.evidenceAnalysis?.candidates ?? []) {
      if (candidate.palace) delete candidate.palace.anGan;
    }
    const incompleteLifetime = await packRepromptToken({ ...lifetimeResult, data: legacyLifetimeData });
    await assert.rejects(reprompt({ repromptToken: incompleteLifetime, question: '继续核对暗干' }),
      { code: 'REPROMPT_SNAPSHOT_TAMPERED' });
    const lifetimeToken = await packRepromptToken(lifetimeResult);
    const repromptedLifetime = await reprompt({
      method: 'qimen-lifetime',
      repromptToken: lifetimeToken,
      question: '结合阶段继续解读',
      currentTime: '2026-06-15T04:00:00Z',
    });
    assert.ok(repromptedLifetime.prompt.text.includes('【问题】'));

    const tamperedLifetimeData = JSON.parse(JSON.stringify(lifetimeResult.data)) as {
      baseChart: { jiuGongGe: Array<{ anGan: { stem: string } }> };
    };
    tamperedLifetimeData.baseChart.jiuGongGe[0]!.anGan.stem = '丙';
    const tamperedLifetimeToken = await packRepromptToken({ ...lifetimeResult, data: tamperedLifetimeData });
    await assert.rejects(() => reprompt({
      method: 'qimen-lifetime',
      repromptToken: tamperedLifetimeToken,
      question: '追问',
      currentTime: '2026-06-15T04:00:00Z',
    }), { code: 'REPROMPT_SNAPSHOT_TAMPERED' });
  });

  function ignoreCss(t: TestContext) {
    const hook = registerHooks({
      load(url, context, nextLoad) {
        return url.endsWith('.css') ? { format: 'module', source: '', shortCircuit: true } : nextLoad(url, context);
      },
    });
    t.after(() => hook.deregister());
  }

  test('从已保存合盘进入配偶时辰逆推时不清空第一人草稿，离开至其他页才清理', () => {
    assert.equal(shouldClearCompatibilityEditSelf('chart-input', 'time-reverse'), false);
    assert.equal(shouldClearCompatibilityEditSelf('time-reverse', 'chart-input', 'compatibility'), false);
    assert.equal(shouldClearCompatibilityEditSelf('chart-input', 'chart-input', 'compatibility'), false);

    assert.equal(shouldClearCompatibilityEditSelf('time-reverse', 'chart-input', 'bazi'), true);
    assert.equal(shouldClearCompatibilityEditSelf('time-reverse', 'home'), true);
    assert.equal(shouldClearCompatibilityEditSelf('chart-input', 'chart-input', 'bazi'), true);
    assert.equal(shouldClearCompatibilityEditSelf('chart-input', 'result', 'compatibility'), true);

    assert.equal(shouldClearCompatibilityEditSelf('result', 'chart-input', 'compatibility'), false);
  });

  test('助手待预填提问按目标表单隔离，跳去黄历后不再串填到后续打开的塔罗表单', async (t) => {
    ignoreCss(t);
    const { consumePendingDivinationQuestion } = await import('../../src/app/views/DivinationInputView');

    const workbenchCalls: string[] = [];
    const pendingChartQuestionRef = { current: '' };
    const pendingDivinationQuestionRef: AgentActionDeps['pendingDivinationQuestionRef'] = { current: null };
    const deps: AgentActionDeps = {
      isCurrent: () => true,
      seededPerson: createDefaultPersonalCase(),
      compatRelationship: 'general',
      pendingChartQuestionRef,
      pendingDivinationQuestionRef,
      setPartnerSeed() {},
      setCompatRelationship() {},
      setCompatibilityMethod() {},
      setPreferredPersonalChartTab() {},
      openHomeTileWorkbench(itemId) { workbenchCalls.push(itemId); },
      async executeDivination() {},
      async quickExecuteHomeTile() {},
      navigateToRoute() {},
      async openResult() {},
    };

    await applyLocalAgentRecommendationAction(deps, {
      method: 'almanac',
      query: '下周哪天适合搬家入宅？',
      profiles: [],
      structured: {},
      isTwoPerson: false,
    });
    assert.deepEqual(workbenchCalls, ['almanac']);
    assert.equal(pendingChartQuestionRef.current, '');
    assert.equal(pendingDivinationQuestionRef.current, null);
    assert.equal(consumePendingDivinationQuestion(pendingDivinationQuestionRef, 'tarot'), null);

    await applyLocalAgentRecommendationAction(deps, {
      method: 'horary',
      query: '这笔合同能否顺利签下？',
      profiles: [],
      structured: {},
      isTwoPerson: false,
    });
    assert.deepEqual(pendingDivinationQuestionRef.current, {
      method: 'horary',
      text: '这笔合同能否顺利签下？',
    });
    assert.equal(consumePendingDivinationQuestion(pendingDivinationQuestionRef, 'tarot'), null);
    assert.equal(pendingDivinationQuestionRef.current, null);

    pendingDivinationQuestionRef.current = { method: 'horary', text: '这笔合同能否顺利签下？' };
    assert.equal(
      consumePendingDivinationQuestion(pendingDivinationQuestionRef, 'horary'),
      '这笔合同能否顺利签下？',
    );
    assert.equal(pendingDivinationQuestionRef.current, null);
  });

  function makeCase(overrides: Partial<PersonalCase> = {}): PersonalCase {
    return {
      id: 'case-1',
      name: '测试命主',
      gender: 'male',
      calendar: 'solar',
      year: '1990',
      month: '5',
      day: '15',
      timeIndex: 7,
      birthHour: '14',
      birthMinute: '30',
      birthSecond: '0',
      useTrueSolarTime: false,
      birthPlace: '北京市',
      latitude: 39.9042,
      longitude: 116.4074,
      timezone: 8,
      timeZoneId: 'Asia/Shanghai',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
      ...overrides,
    };
  }

  test('resolveSyncYearsRange 正确计算各预设的起止年份并限制在合法范围内', () => {
    assert.equal(resolveSyncYearsRange('none', 2026), null);
    assert.deepEqual(resolveSyncYearsRange('next3', 2026), { startYear: 2026, endYear: 2028 });
    assert.deepEqual(resolveSyncYearsRange('next5', 2026), { startYear: 2026, endYear: 2030 });
    assert.deepEqual(resolveSyncYearsRange('around5', 2026), { startYear: 2024, endYear: 2028 });
    assert.deepEqual(resolveSyncYearsRange('next10', 2026), { startYear: 2026, endYear: 2035 });
    assert.deepEqual(resolveSyncYearsRange('next10', 2095), { startYear: 2095, endYear: 2100 });
    assert.deepEqual(resolveSyncYearsRange('around5', 1900), { startYear: 1900, endYear: 1902 });
  });

  test('buildCompatibilityChartPayload 在三种合盘中正确携带流年与多年同步参数', () => {
    const p1 = makeCase({ id: 'p1', name: '甲', gender: 'male' });
    const p2 = makeCase({ id: 'p2', name: '乙', gender: 'female', year: '1992', month: '8', day: '12' });
    const syncYears = { startYear: 2026, endYear: 2030 };

    const baziPayload = buildCompatibilityChartPayload(p1, p2, 'bazi-synastry', '合盘看流年', {
      relationship: 'marriage',
      flowYear: 2028,
      syncYears,
    });
    assert.equal(baziPayload.referenceTime, '2028-06-15T12:00:00+08:00');
    assert.deepEqual(baziPayload.syncYears, syncYears);

    const ziweiPayload = buildCompatibilityChartPayload(p1, p2, 'ziwei-synastry', '紫微流年', {
      relationship: 'career',
      flowYear: 2027,
      syncYears,
    });
    assert.equal(ziweiPayload.referenceTime, '2027-06-15T12:00:00+08:00');
    assert.deepEqual(ziweiPayload.syncYears, syncYears);

    const astroPayload = buildCompatibilityChartPayload(p1, p2, 'astrolabe-synastry', '星盘行运', {
      flowYear: 2029,
      syncYears,
    });
    assert.equal(astroPayload.referenceTime, '2029-06-15T12:00:00+08:00');
    assert.deepEqual(astroPayload.syncYears, syncYears);

    const unknownPartner = makeCase({ id: 'p3', name: '丙', timeIndex: 'unknown' });
    const baziUnknownPayload = buildCompatibilityChartPayload(
      p1,
      unknownPartner,
      'bazi-synastry',
      '未知时辰合盘',
      { flowYear: 2028, syncYears },
    );
    assert.equal(baziUnknownPayload.referenceTime, undefined);
    assert.equal(baziUnknownPayload.syncYears, undefined);
  });

  test('baziSynastryIndependent 在双方精确出生与性别时返回各自的大运与流年定位数据', async () => {
    const res = await baziSynastryIndependent({
      question: '查看双方 2028 年大运流年合参',
      person1: {
        name: '甲',
        gender: 'male',
        year: 1990,
        month: 5,
        day: 15,
        clock: { kind: 'exact', hour: 14, minute: 30, second: 0 },
        timezone: 8,
      },
      person2: {
        name: '乙',
        gender: 'female',
        year: 1992,
        month: 8,
        day: 12,
        clock: { kind: 'exact', hour: 9, minute: 0, second: 0 },
        timezone: 8,
      },
      relationship: 'marriage',
      referenceTime: '2028-06-15T12:00:00+08:00',
      syncYears: { startYear: 2026, endYear: 2028 },
    });

    const charts = res.data.charts as {
      person1?: { fortune?: { cycles?: unknown[] }; located?: { flowYear?: number } };
      person2?: { fortune?: { cycles?: unknown[] }; located?: { flowYear?: number } };
    };
    assert.ok(charts.person1?.fortune?.cycles?.length);
    assert.ok(charts.person2?.fortune?.cycles?.length);
    assert.equal(charts.person1?.located?.flowYear, 2028);
    assert.equal(charts.person2?.located?.flowYear, 2028);
    assert.ok(res.data.compatibility?.fortuneComparison);
    assert.equal(res.data.compatibility?.annualSync?.years.length, 3);
  });

  test('inferCompatibilityFlowFromQuestion 能从提问自动推断流年与多年同步范围', () => {
    const singleYear = inferCompatibilityFlowFromQuestion('我们 2028 年适合结婚吗？', 2026);
    assert.equal(singleYear.flowYear, 2028);
    assert.equal(singleYear.syncYears, null);

    const multiYear = inferCompatibilityFlowFromQuestion('未来五年我们合伙运势如何？', 2026);
    assert.equal(multiYear.flowYear, null);
    assert.ok(multiYear.syncYears);
    assert.equal(multiYear.syncYears.startYear, 2026);
    assert.equal(multiYear.syncYears.endYear, 2030);

    const p1 = makeCase({ id: 'p1', name: '甲', gender: 'male' });
    const p2 = makeCase({ id: 'p2', name: '乙', gender: 'female', year: 1992, month: 8, day: 12 });
    const autoPayload = buildCompatibilityChartPayload(
      p1,
      p2,
      'bazi-synastry',
      '我们 2028 年适合结婚吗？',
    );
    assert.equal(autoPayload.referenceTime, '2028-06-15T12:00:00+08:00');
  });
});
