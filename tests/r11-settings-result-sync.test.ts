import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test, { type TestContext } from 'node:test';
import {
  DEFAULT_WORKSPACE_PREFERENCES, readWorkspacePreferences, saveWorkspacePreferences,
} from '../src/app/workspace-catalog';
import { buildWorkspaceUrl, loadResultSnapshot, RESULT_SNAPSHOT_STORAGE_KEY } from '../src/app/workspace-router';
import { createAsyncGeneration } from '../src/lib/async-generation';
import {
  EXTERNAL_AI_JUMP_CHANGED_EVENT, EXTERNAL_AI_JUMP_STORAGE_KEY, loadExternalAiQuickJumpSettings,
} from '../src/external-ai-share';
import {
  CASES_STORE_EVENT, deletePersonalCase, getActiveCaseId, loadPersonalCases, loadTemporaryCase,
  personalCaseRecencyKey, savePersonalCase, saveTemporaryCase, setActiveCaseId, upsertPersonalCase,
  type PersonalCase,
} from '../src/v2-ui/cases-store';
import { BACKUP_FORMAT_TAG, importLocalDataBackup, importLocalDataBackupAsync } from '../src/v2-ui/data-backup';
import {
  ACTIVE_CASE_ID_STORAGE_KEY, COMPATIBILITY_RECORDS_STORAGE_KEY, PERSONAL_CASES_STORAGE_KEY, buildBirthText,
} from '../src/v2-ui/history-codec';
import type { ResultPageContext, ResultPageController } from '../src/v2-ui/result-page';
import type { PersonFormWorkspaceHandle } from '../src/app/components/person/person-form-helpers';
import type { ActiveResultMeta } from '../src/app/workspace-result-restore';
import {
  DEFAULT_GLOBAL_RULES, GLOBAL_RULES_CHANGED_EVENT, GLOBAL_RULES_STORAGE_KEY, loadGlobalRules, saveGlobalRules,
  withSettingsWriteLock, type GlobalRulesSettings,
} from '../src/web-settings';

function setGlobal(t: TestContext, name: string, value: unknown) {
  const original = Object.getOwnPropertyDescriptor(globalThis, name);
  Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, name, original);
    else Reflect.deleteProperty(globalThis, name);
  });
}

function mockImports(t: TestContext, replacements: Record<string, Record<string, object>>) {
  const name = `r11-settings-result-sync:${t.name}`;
  setGlobal(t, name, replacements);
  const hook = registerHooks({
    resolve(specifier, context, next) {
      const parent = context.parentURL?.split('/').at(-1) ?? '';
      const replacement = replacements[parent]?.[specifier];
      if (!replacement) return next(specifier, context);
      const source = Object.keys(replacement).map((key) =>
        `export const ${key} = globalThis[${JSON.stringify(name)}][${JSON.stringify(parent)}][${JSON.stringify(specifier)}].${key};`,
      ).join('\n');
      return { url: 'data:text/javascript,' + encodeURIComponent(source), shortCircuit: true };
    },
  });
  t.after(() => hook.deregister());
}

function hookHarness(t: TestContext) {
  let cursor = 0;
  const slots: unknown[] = [];
  const effects = new Map<number, { deps: readonly unknown[]; cleanup?: () => void }>();
  const queue: Array<() => void> = [];
  const useState = <T>(initial: T | (() => T)) => {
    const slot = cursor++;
    if (!(slot in slots)) slots[slot] = typeof initial === 'function' ? (initial as () => T)() : initial;
    return [slots[slot] as T, (update: T | ((value: T) => T)) => {
      slots[slot] = typeof update === 'function' ? (update as (value: T) => T)(slots[slot] as T) : update;
    }] as const;
  };
  const useEffect = (run: () => void | (() => void), deps: readonly unknown[] = []) => {
    const slot = cursor++;
    const previous = effects.get(slot);
    if (previous?.deps.length === deps.length && deps.every((value, i) => Object.is(previous.deps[i], value))) return;
    queue.push(() => {
      previous?.cleanup?.();
      effects.set(slot, { deps, cleanup: run() || undefined });
    });
  };
  t.after(() => [...effects.values()].reverse().forEach(({ cleanup }) => cleanup?.()));
  return {
    hooks: {
      useState, useEffect, useLayoutEffect: useEffect,
      useRef: <T>(current: T) => useState({ current })[0],
      useCallback: <T>(callback: T) => callback,
      useMemo: <T>(factory: () => T) => factory(),
      useSyncExternalStore: <T>(_subscribe: unknown, getSnapshot: () => T) => getSnapshot(),
    },
    render<T>(render: () => T): T {
      cursor = 0;
      const result = render();
      queue.splice(0).forEach((run) => run());
      return result;
    },
  };
}

const prefsKey = 'mingyu_workspace_preferences_v5';
const initialPrefs = { ...DEFAULT_WORKSPACE_PREFERENCES, theme: 'jade' as const };
const initialRules = structuredClone(DEFAULT_GLOBAL_RULES);
initialRules.casting.preferManualMode = 'auto';
const restoredTime = {
  ...DEFAULT_GLOBAL_RULES.time,
  defaultTimeStandard: 'true-solar',
  defaultPlaceDisplayName: '新疆 乌鲁木齐市',
  defaultPlaceLongitude: 87.6168,
  defaultPlaceLatitude: 43.8256,
} as const;
const nextTurn = () => new Promise<void>((resolve) => setImmediate(resolve));

class TabElement extends EventTarget {
  textContent = '';
  children: TabElement[] = [];
  attributes = new Map<string, string>();
  classList = { add() {}, remove() {}, toggle() {} };
  append(...children: TabElement[]) { this.children.push(...children); }
  appendChild(child: TabElement) { this.append(child); }
  replaceChildren(...children: TabElement[]) { this.children = children; }
  setAttribute(name: string, value: string) { this.attributes.set(name, value); }
  removeAttribute(name: string) { this.attributes.delete(name); }
}

function browserFixture(t: TestContext) {
  const entries = new Map<string, string>();
  let failedKey: string | undefined;
  const storage = {
    get length() { return entries.size; },
    key: (index: number) => [...entries.keys()][index] ?? null,
    getItem: (key: string) => entries.get(key) ?? null,
    setItem(key: string, value: string) {
      if (key === failedKey) throw new DOMException('storage is full', 'QuotaExceededError');
      entries.set(key, value);
    },
    removeItem: (key: string) => { entries.delete(key); },
    clear: () => entries.clear(),
  } satisfies Storage;
  const attributes = new Map<string, string>();
  const location = { pathname: '/home', search: '' };
  const window = Object.assign(new EventTarget(), {
    localStorage: storage,
    sessionStorage: storage,
    location,
    history: {
      state: { mingyuResultEntryId: 'r11' } as { mingyuResultEntryId: string } | null,
      replaceState(state: { mingyuResultEntryId: string } | null, _title: string, href?: string) {
        this.state = state;
        if (href === undefined) return;
        const url = new URL(href, 'https://mingyu.test');
        Object.assign(location, { pathname: url.pathname, search: url.search });
      },
    },
    requestAnimationFrame: () => 1,
  });
  setGlobal(t, 'window', window);
  setGlobal(t, 'localStorage', storage);
  setGlobal(t, 'document', {
    createElement: () => new TabElement(),
    createElementNS: () => new TabElement(),
    documentElement: {
      getAttribute: (key: string) => attributes.get(key) ?? null,
      setAttribute: (key: string, value: string) => attributes.set(key, value),
      removeAttribute: (key: string) => attributes.delete(key),
    },
  });
  storage.setItem(GLOBAL_RULES_STORAGE_KEY, JSON.stringify(initialRules));
  saveWorkspacePreferences(initialPrefs);
  return {
    storage, window, attributes,
    failWritesTo: (key?: string) => { failedKey = key; },
  };
}

function rulesBackup(time: GlobalRulesSettings['time'], bazi = initialRules.bazi) {
  return JSON.stringify({
    format: BACKUP_FORMAT_TAG, schemaVersion: 1,
    items: { [GLOBAL_RULES_STORAGE_KEY]: JSON.stringify({ ...initialRules, time, bazi }) },
  });
}

function restoreRules(time: GlobalRulesSettings['time'], bazi = initialRules.bazi) {
  return importLocalDataBackup(rulesBackup(time, bazi));
}

type Props = Record<string, unknown>;
function findProps(node: unknown, match: (props: Props) => boolean): Props | undefined {
  if (Array.isArray(node)) {
    for (const child of node) {
      const found = findProps(child, match);
      if (found) return found;
    }
  } else if (node && typeof node === 'object' && 'props' in node) {
    const props = node.props as Props;
    return match(props) ? props : findProps(props.children, match);
  }
}

test('a backup-triggered recalculation commits the matching case, metadata and AI result together', { timeout: 5000 }, async (t) => {
  const harness = hookHarness(t);
  const selectionHarness = hookHarness(t);
  const navigationHarness = hookHarness(t);
  const dialogsHarness = hookHarness(t);
  const editorHarness = hookHarness(t);
  const executionHarness = hookHarness(t);
  const browser = browserFixture(t);
  const stage = { hidden: false };
  const boardContainer = { style: { visibility: '' }, replaceChildren() {}, removeAttribute() {} };
  const chartSlot = { contains: () => true };
  const chartTabsHost = new TabElement();
  const loadingBanner = Object.assign(new TabElement(), { hidden: true });
  const boardErrors: string[] = [];
  const renderedBoards: string[] = [];
  const renderedPrompts: string[] = [];
  let pauseBoard: (() => Promise<void>) | undefined;
  type Snapshot = NonNullable<ResultPageContext['initialResult']>;
  const calls: Array<{
    method: string;
    payload: Record<string, unknown>;
    work: ReturnType<typeof Promise.withResolvers<Snapshot>>;
  }> = [];
  let started = Promise.withResolvers<void>();
  const enqueueCalculation = (method: string, payload: Record<string, unknown>) => {
    const work = Promise.withResolvers<Snapshot>();
    calls.push({ method, payload, work });
    started.resolve();
    return work.promise;
  };
  const multiCompat = await import('../src/v2-ui/multi-compat');
  const compatibilityCalculations: string[] = [];
  mockImports(t, {
    'useWorkspaceResults.ts': {
      react: harness.hooks,
      '../preload-scheduler': { preloadChartExecution() {}, schedulePostMountIdlePrefetch() {} },
    },
    'useWorkspaceCaseSelection.ts': {
      react: selectionHarness.hooks, './useHomeFortunePreview': { useHomeFortunePreview: () => null },
    },
    'useWorkspaceExecution.ts': { react: executionHarness.hooks },
    'useWorkspaceBrowserNavigation.ts': {
      react: navigationHarness.hooks, './useEdgeSwipeBack': { useEdgeSwipeBack: () => ({}) },
    },
    'useWorkspaceDialogs.ts': {
      react: dialogsHarness.hooks,
      '../../v2-ui/birth-place-modal': { createBirthPlaceModal: () => ({}) },
      './useModalBackDismiss': { useModalBackDismiss: () => ({}) },
      './usePwaStatus': { usePwaStatus: () => ({}) },
    },
    'CaseEditorModal.tsx': {
      react: editorHarness.hooks, './person/PersonFormCard': { PersonFormCard() {} },
    },
    'controller.ts': {
      './board': {
        createResultBoard: () => ({
          chartGridSingle: {}, boardContainer, birthCompletenessBanner: { style: {} },
          loadingBanner,
          showLoadingSkeleton() {
            loadingBanner.hidden = false;
            loadingBanner.setAttribute('aria-busy', 'true');
          },
          showLoadingError: (message: string) => boardErrors.push(message),
          resetReport() {}, syncInteractiveControlsBar() {}, applyChartViewMode() {}, attachReportModalTrigger() {},
          async renderBoardAndReport(_method: string, result: Snapshot) {
            renderedBoards.push(result.prompt?.text ?? '');
            await pauseBoard?.();
            return true;
          },
        }),
      },
      './layout': {
        createResultLayout: () => ({
          chartShell: {}, divinationPageWrap: {}, chartResultSection: chartSlot,
          chartTabsHost, chartBackBtn: new TabElement(), switchCaseBtn: new TabElement(),
          personSummaryBadge: new TabElement(),
          resetMobileAssistant() {}, syncLayoutAndMode() {}, disposeLayout() {},
        }),
      },
      './prompt': {
        createResultPrompt: () => ({
          questionTextarea: {}, divinationCurrentQuestionStrong: {}, cancelPendingWork() {}, syncPromptTierButtons() {},
          syncContextExtractBar() {}, syncGuideState() {}, clearResultPreview() {},
          syncResultPromptDisplay(_method: string, _payload: unknown, result: Snapshot) {
            renderedPrompts.push(result.prompt?.text ?? '');
            return result;
          },
          syncPendingQuestionAfterResult() {},
        }),
      },
    },
    'tabs.ts': { './layout': { preloadResultWorkspace() {} } },
    'result-page.ts': { './result-page/layout': { preloadResultPageStyles() {}, preloadResultWorkspace() {} } },
    'calculation.ts': {
      '../../calculate': { preloadMethodCalculator: async () => {} },
      '../../workers/calc-runner': { runCalculateInBackground: enqueueCalculation },
      '../../web-boards': { clearVisualBoard() {}, preloadVisualBoardAssets() {} },
      '../multi-compat': {
        ...multiCompat,
        async runMultiCompat({ person1 }: Parameters<typeof multiCompat.runMultiCompat>[0]) {
          compatibilityCalculations.push(person1.name);
          assert.equal(compatibilityCalculations.length, 1, 'history should restore once');
          return { result: { prompt: { text: '合盘提示词' }, data: { kind: 'multi-compat' } } };
        },
      },
      '../../web-boards/compat-overview-board': {
        renderCompatOverviewBoard() { renderedBoards.push('合盘提示词'); },
      },
    },
  });
  const a = upsertPersonalCase({ name: 'A', year: '1990' });
  const b = upsertPersonalCase({ name: 'B', year: '1995' });
  const c = upsertPersonalCase({ name: 'C', year: '1999' });
  setActiveCaseId(a.id);
  browser.window.location.pathname = '/result/bazi';
  browser.window.location.search = `?case=${a.id}`;
  const meta = { current: { mode: 'personal', caseId: a.id, featureId: 'bazi', domainHint: 'personal-chart' } as ActiveResultMeta };
  const context = { current: { person: a } as { person: PersonalCase } };
  const generation = createAsyncGeneration();
  const controller = { current: null as ResultPageController | null };
  const publications: Array<{ text: string; caseId: string | null; metaId?: string; personId: string }> = [];
  let visiblePrompt: string | undefined;
  const { useWorkspaceResults, workspaceCaseReopeners } = await import('../src/app/hooks/useWorkspaceResults');
  const { useWorkspaceCaseSelection } = await import('../src/app/hooks/useWorkspaceCaseSelection');
  const { useWorkspaceDialogs } = await import('../src/app/hooks/useWorkspaceDialogs');
  const workspaceRoute = {
    activeRoute: 'result', activeMethod: 'bazi', activeDomain: 'personal-chart',
    initialLocation: { route: 'home', canonicalPath: '/result/bazi' + browser.window.location.search },
    setActiveMethod() {}, setPreferredPersonalChartTab() {}, setCompatibilityMethod() {},
  } as unknown as Parameters<typeof useWorkspaceResults>[3];
  const navigateToRoute: Parameters<typeof useWorkspaceResults>[4]['navigateToRoute'] = (route, params) => {
    generation.invalidate();
    controller.current?.prepareForTransition(params?.resultRef?.mode, params?.method);
    workspaceRoute.activeRoute = route;
    if (params?.historyMode === 'none') return;
    if (route === 'result' && params?.resultRef && params.featureId && params.domain) {
      meta.current = { ...params.resultRef, mode: params.resultRef.mode ?? 'personal', featureId: params.featureId, domainHint: params.domain };
      const entry = { mingyuResultEntryId: 'opened-result' };
      browser.window.history.replaceState(entry, '', buildWorkspaceUrl({ route, ...params, domainHint: params.domain }));
    } else {
      browser.window.history.replaceState(null, '', `/${route}`);
    }
  };
  const resultState = {
    resultStageRef: { current: stage as unknown as HTMLDivElement }, resultOpenGeneration: generation,
    resultControllerRef: controller, activeResultMetaRef: meta, lastResultContextRef: context,
    setResultControllerReady() {}, setMobileResultAssistantOpen() {},
  };
  const renderDialogs = () => dialogsHarness.render(useWorkspaceDialogs);
  const attachments: Array<string | null> = [];
  let storeRevision = 0;
  const onCasesChange = () => { storeRevision++; };
  browser.window.addEventListener(CASES_STORE_EVENT, onCasesChange);
  t.after(() => browser.window.removeEventListener(CASES_STORE_EVENT, onCasesChange));
  const renderSelection = () => selectionHarness.render(() => useWorkspaceCaseSelection({
    personalCases: loadPersonalCases(), storeRevision,
    setStoreRevision: (update) => { storeRevision = typeof update === 'function' ? update(storeRevision) : update; },
  }, {
    handleAgentSelectAttachedCase: (id) => { attachments.push(id); },
  }, renderDialogs(), workspaceRoute, resultState));
  const results = harness.render(() => useWorkspaceResults({
    sharedAiPane: null,
    bridge: {
      clearReading() { visiblePrompt = undefined; },
      setAiPrompt({ text }) {
        visiblePrompt = text;
        publications.push({ text, caseId: getActiveCaseId(), metaId: meta.current.caseId, personId: context.current.person.id });
      },
    },
  }, resultState, initialPrefs, workspaceRoute, { navigateToRoute, navigateToUtilities() {} }, renderDialogs()));
  await results.openResult({
    mode: 'personal', activeMethod: 'bazi', person: a,
    initialPayload: { question: 'A' }, initialResult: { prompt: { text: 'A 的盘' } },
  });
  assert.equal(visiblePrompt, 'A 的盘');

  const reopen = workspaceCaseReopeners.get(meta)!;
  const switching = renderSelection().handleGlobalSelectCase(b.id);
  assert.ok(switching);
  let switchSettled = false;
  void switching.then(() => { switchSettled = true; });
  await Promise.race([started.promise, switching]);
  assert.equal(calls.length, 1, boardErrors.join('\n'));
  assert.equal(getActiveCaseId(), a.id);
  assert.equal(meta.current.caseId, a.id);
  assert.equal(visiblePrompt, undefined);
  assert.equal((calls[0]?.payload.birth as { year: number }).year, 1995);

  started = Promise.withResolvers<void>();
  assert.equal(restoreRules(restoredTime, { ...initialRules.bazi, yearBoundary: 'lunar-new-year' }).settingsRestored, 1);
  await started.promise;
  assert.equal(calls.length, 2);
  assert.equal((calls[1]?.payload.birth as { year: number }).year, 1995);
  assert.deepEqual(calls[1]?.payload.rules, { yearBoundary: 'lunar-new-year' });
  calls[0]!.work.resolve({ prompt: { text: 'B 的旧盘' } });
  await nextTurn();
  assert.equal(switchSettled, false);
  assert.equal(getActiveCaseId(), a.id);
  assert.equal(meta.current.caseId, a.id);
  assert.equal(context.current.person.id, a.id);
  assert.equal(visiblePrompt, undefined);

  calls[1]!.work.resolve({ prompt: { text: 'B 按恢复规则计算的盘' } });
  await switching;
  assert.deepEqual(publications, [
    { text: 'A 的盘', caseId: a.id, metaId: a.id, personId: a.id },
    { text: 'B 按恢复规则计算的盘', caseId: b.id, metaId: b.id, personId: b.id },
  ]);
  assert.equal(new URLSearchParams(browser.window.location.search).get('case'), b.id);
  assert.equal(loadResultSnapshot('r11')?.caseId, b.id);
  assert.equal(loadResultSnapshot('r11')?.initialResult?.prompt?.text, 'B 按恢复规则计算的盘');
  assert.deepEqual(attachments.splice(0), [b.id]);

  started = Promise.withResolvers<void>();
  const failing = reopen(c, () => assert.fail('failed or cancelled case must not be selected'));
  await Promise.race([started.promise, failing]);
  assert.equal(calls.length, 3, boardErrors.join('\n'));
  calls[2]!.work.reject(new Error('排盘失败'));
  await failing;
  assert.deepEqual(boardErrors, ['排盘失败']);
  assert.equal(meta.current.caseId, b.id);
  assert.equal(getActiveCaseId(), b.id);
  assert.equal(visiblePrompt, undefined);

  started = Promise.withResolvers<void>();
  assert.equal(restoreRules(restoredTime, { ...initialRules.bazi, yearBoundary: 'dongzhi' }).settingsRestored, 1);
  await started.promise;
  generation.invalidate();
  controller.current!.prepareForTransition();
  calls[3]!.work.resolve({ prompt: { text: 'C 的迟到盘' } });
  await nextTurn();
  assert.equal(publications.length, 2);
  assert.equal(getActiveCaseId(), b.id);
  assert.equal(meta.current.caseId, b.id);
  assert.equal(loadResultSnapshot('r11')?.caseId, b.id);

  const { CaseEditorModal } = await import('../src/app/components/CaseEditorModal');
  const showPreviousResult = (person: PersonalCase, text: string) => results.openResult({
    mode: 'personal', activeMethod: 'bazi', person,
    initialPayload: { question: text }, initialResult: { prompt: { text } },
  }, () => {
    const id = person.isTemporary ? undefined : person.id;
    setActiveCaseId(id ?? null);
    meta.current = { ...meta.current, caseId: id };
  });
  const currentUrl = () => browser.window.location.pathname + browser.window.location.search;
  const snapshot = () => loadResultSnapshot(browser.window.history.state?.mingyuResultEntryId);

  await t.test('a failed global new-case editor calculation keeps A selected and restores its result', async (contextTest) => {
    await showPreviousResult(a, 'A 的盘');
    const previousUrl = currentUrl();
    const selectionsOnWrite: Array<string | null> = [];
    const onStoreChange = () => selectionsOnWrite.push(getActiveCaseId());
    browser.window.addEventListener(CASES_STORE_EVENT, onStoreChange);
    contextTest.after(() => browser.window.removeEventListener(CASES_STORE_EVENT, onStoreChange));
    renderDialogs().setCaseEditorState({ open: true, editingCase: null });
    const dialogs = renderDialogs();
    let pending: Promise<void> | undefined;
    const selection = renderSelection();
    const editor = editorHarness.render(() => CaseEditorModal({
      open: dialogs.caseEditorState.open, editingCase: null, birthPlaceModal: dialogs.sharedPlaceModal,
      onSaved(saved) { pending = selection.handleCaseSaved(saved); }, onClose: dialogs.closeCaseEditor,
    }));
    const form = findProps(editor, (props) => props.sectionTitle === '出生资料')!;
    (form.ref as { current: unknown }).current = {
      validate: () => ({ ok: true }),
      getPerson: () => ({ ...a, name: 'New B', year: '1996' }),
    };
    started = Promise.withResolvers<void>();
    (findProps(editor, ({ children }) => children === '保存档案')!.onClick as () => void)();
    assert.equal(renderDialogs().caseEditorState.open, false);
    const saved = loadPersonalCases().find(({ name }) => name === 'New B');
    assert.ok(saved);
    assert.deepEqual(selectionsOnWrite, [a.id]);
    assert.equal(renderSelection().activeStoreCaseId, a.id);
    assert.equal(currentUrl(), previousUrl);
    assert.equal(snapshot()?.caseId, a.id);
    assert.ok(pending);
    await Promise.race([pending, started.promise]);
    assert.equal((calls.at(-1)?.payload.birth as { year: number }).year, 1996);
    calls.at(-1)!.work.reject(new Error('新档案计算失败'));
    await pending;
    assert.equal(renderSelection().activeStoreCaseId, a.id);
    assert.equal(getActiveCaseId(), a.id);
    assert.equal(meta.current.caseId, a.id);
    assert.equal(context.current.person.id, a.id);
    assert.equal(currentUrl(), previousUrl);
    assert.equal(snapshot()?.caseId, a.id);
    assert.equal(snapshot()?.initialResult?.prompt?.text, 'A 的盘');
    assert.equal(visiblePrompt, 'A 的盘');
    assert.deepEqual(attachments, []);
  });

  await t.test('a successful calculation cannot publish B when persisting its selection hits quota', async () => {
    await showPreviousResult(loadTemporaryCase(), '临时盘');
    const previousUrl = currentUrl();
    const previousEntry = browser.window.history.state?.mingyuResultEntryId;
    const publicationStart = publications.length;
    const error = t.mock.fn();
    browser.window.addEventListener('mingyu:toast', error);
    browser.failWritesTo(ACTIVE_CASE_ID_STORAGE_KEY);
    started = Promise.withResolvers<void>();
    const pending = renderSelection().handleGlobalSelectCase(b.id);
    assert.ok(pending);
    await Promise.race([pending, started.promise]);
    assert.equal((calls.at(-1)?.payload.birth as { year: number }).year, 1995);
    calls.at(-1)!.work.resolve({ prompt: { text: 'B 的新盘' } });
    await pending;
    assert.equal(error.mock.callCount(), 1);
    assert.equal(renderSelection().activeStoreCaseId, null);
    assert.equal(browser.storage.getItem(ACTIVE_CASE_ID_STORAGE_KEY), null);
    assert.equal(meta.current.caseId, undefined);
    assert.equal(context.current.person.id, 'temporary');
    assert.equal(currentUrl(), previousUrl);
    assert.equal(browser.window.history.state?.mingyuResultEntryId, previousEntry);
    assert.equal(snapshot()?.caseId, undefined);
    assert.equal(snapshot()?.initialResult?.prompt?.text, '临时盘');
    assert.equal(visiblePrompt, '临时盘');
    assert.deepEqual(publications.slice(publicationStart).map(({ text }) => text), ['临时盘']);
    assert.deepEqual(attachments, []);

    // Recency is best effort once the active case itself can be persisted.
    browser.failWritesTo(PERSONAL_CASES_STORAGE_KEY);
    started = Promise.withResolvers<void>();
    const retry = renderSelection().handleGlobalSelectCase(b.id);
    assert.ok(retry);
    const beforeRetry = calls.length;
    await Promise.race([retry, started.promise]);
    if (calls.length > beforeRetry) calls.at(-1)!.work.resolve({ prompt: { text: 'B 的新盘' } });
    await retry;
    assert.equal(renderSelection().activeStoreCaseId, b.id);
    assert.equal(new URLSearchParams(browser.window.location.search).get('case'), b.id);
    assert.equal(snapshot()?.caseId, b.id);
    assert.equal(visiblePrompt, 'B 的新盘');
    assert.deepEqual(attachments, [b.id]);
    browser.failWritesTo();
    browser.window.removeEventListener('mingyu:toast', error);
  });

  await t.test('a failed rules-change replacement restores the previous case and prompt', async () => {
    await showPreviousResult(a, 'A 的盘');
    const previousUrl = currentUrl();
    started = Promise.withResolvers<void>();
    const switching = renderSelection().handleGlobalSelectCase(c.id);
    assert.ok(switching);
    await Promise.race([started.promise, switching]);
    const original = calls.at(-1)!;
    started = Promise.withResolvers<void>();
    assert.equal(restoreRules(restoredTime, { ...initialRules.bazi, yearBoundary: 'lichun' }).settingsRestored, 1);
    await Promise.race([started.promise, switching]);
    const replacement = calls.at(-1)!;
    assert.notEqual(replacement, original);
    replacement.work.reject(new Error('按新规则重算失败'));
    await switching;
    original.work.resolve({ prompt: { text: 'C 的迟到盘' } });
    await nextTurn();
    assert.equal(boardErrors.at(-1), '按新规则重算失败');
    assert.equal(getActiveCaseId(), a.id);
    assert.equal(meta.current.caseId, a.id);
    assert.equal(context.current.person.id, a.id);
    assert.equal(currentUrl(), previousUrl);
    assert.equal(snapshot()?.caseId, a.id);
    assert.equal(visiblePrompt, 'A 的盘');
  });

  await t.test('birth edits during A → B keep the switch pending until the latest B chart commits', async () => {
    await showPreviousResult(a, 'A 的盘');
    const previousUrl = currentUrl();
    const publicationStart = publications.length;
    const attachmentStart = attachments.length;
    started = Promise.withResolvers<void>();
    const switching = renderSelection().handleGlobalSelectCase(b.id);
    assert.ok(switching);
    let settled = false;
    void switching.then(() => { settled = true; });
    await Promise.race([started.promise, switching]);
    let calculation = calls.at(-1)!;
    assert.equal((calculation.payload.birth as { year: number }).year, 1995);

    for (const year of [1997, 1998]) {
      savePersonalCase({ year: String(year) }, b.id);
      started = Promise.withResolvers<void>();
      calculation.work.resolve({ prompt: { text: 'B 的旧盘' } });
      await Promise.race([started.promise, switching]);
      await nextTurn();
      assert.equal(settled, false);
      calculation = calls.at(-1)!;
      assert.equal((calculation.payload.birth as { year: number }).year, year);
      assert.equal(getActiveCaseId(), a.id);
      assert.equal(meta.current.caseId, a.id);
      assert.equal(currentUrl(), previousUrl);
      assert.equal(visiblePrompt, undefined);
      assert.deepEqual(publications.slice(publicationStart), []);
    }

    calculation.work.resolve({ prompt: { text: 'B 按最新出生资料计算的盘' } });
    await switching;
    assert.equal(getActiveCaseId(), b.id);
    assert.equal(meta.current.caseId, b.id);
    assert.equal(context.current.person.year, '1998');
    assert.equal(new URLSearchParams(browser.window.location.search).get('case'), b.id);
    assert.equal(snapshot()?.caseId, b.id);
    assert.equal(snapshot()?.person?.year, '1998');
    assert.deepEqual(attachments.slice(attachmentStart), [b.id]);
    assert.deepEqual(publications.slice(publicationStart), [
      { text: 'B 按最新出生资料计算的盘', caseId: b.id, metaId: b.id, personId: b.id },
    ]);
  });

  await t.test('a failed birth-edit replacement restores A after the edited calculation settles', async () => {
    await showPreviousResult(a, 'A 的盘');
    const previousUrl = currentUrl();
    const publicationStart = publications.length;
    savePersonalCase({ year: '2000' }, b.id);
    started = Promise.withResolvers<void>();
    const switching = renderSelection().handleGlobalSelectCase(b.id);
    assert.ok(switching);
    await Promise.race([started.promise, switching]);
    const original = calls.at(-1)!;
    assert.equal((original.payload.birth as { year: number }).year, 2000);
    savePersonalCase({ year: '2001' }, b.id);
    started = Promise.withResolvers<void>();
    original.work.resolve({ prompt: { text: 'B 的旧盘' } });
    await Promise.race([started.promise, switching]);
    await nextTurn();
    assert.equal(visiblePrompt, undefined);
    const replacement = calls.at(-1)!;
    assert.equal((replacement.payload.birth as { year: number }).year, 2001);
    replacement.work.reject(new Error('新出生资料计算失败'));
    await switching;
    assert.equal(boardErrors.at(-1), '新出生资料计算失败');
    assert.equal(getActiveCaseId(), a.id);
    assert.equal(meta.current.caseId, a.id);
    assert.equal(currentUrl(), previousUrl);
    assert.equal(snapshot()?.caseId, a.id);
    assert.equal(visiblePrompt, 'A 的盘');
    assert.deepEqual(publications.slice(publicationStart).map(({ text }) => text), ['A 的盘']);
  });

  await t.test('a superseded case switch leaves a newer result open on the same history entry', async () => {
    await showPreviousResult(a, 'A 的盘');
    const previousUrl = currentUrl();
    const entryId = browser.window.history.state?.mingyuResultEntryId;
    const publicationStart = publications.length;
    started = Promise.withResolvers<void>();
    const switching = renderSelection().handleGlobalSelectCase(b.id);
    assert.ok(switching);
    await Promise.race([started.promise, switching]);
    const original = calls.at(-1)!;
    assert.equal((original.payload.birth as { year: number }).year, 2001);
    savePersonalCase({ year: '2002' }, b.id);
    started = Promise.withResolvers<void>();
    original.work.resolve({ prompt: { text: 'B 的旧盘' } });
    await Promise.race([started.promise, switching]);
    const edited = calls.at(-1)!;
    assert.equal((edited.payload.birth as { year: number }).year, 2002);

    started = Promise.withResolvers<void>();
    const opening = results.openResult({ mode: 'personal', activeMethod: 'bazi', person: a, question: '重新打开 A' });
    await Promise.race([started.promise, opening]);
    await switching;
    assert.equal(currentUrl(), previousUrl);
    assert.equal(browser.window.history.state?.mingyuResultEntryId, entryId);
    assert.equal(visiblePrompt, undefined);
    assert.deepEqual(publications.slice(publicationStart), []);
    const latest = calls.at(-1)!;
    assert.equal((latest.payload.birth as { year: number }).year, 1990);
    latest.work.resolve({ prompt: { text: 'A 的新盘' } });
    await opening;
    edited.work.resolve({ prompt: { text: 'B 的迟到盘' } });
    await nextTurn();
    assert.equal(getActiveCaseId(), a.id);
    assert.equal(meta.current.caseId, a.id);
    assert.equal(snapshot()?.initialResult?.prompt?.text, 'A 的新盘');
    assert.deepEqual(publications.slice(publicationStart).map(({ text }) => text), ['A 的新盘']);
  });

  const { useWorkspaceBrowserNavigation } = await import('../src/app/hooks/useWorkspaceBrowserNavigation');
  let restoration: Promise<void> | undefined;
  navigationHarness.render(() => useWorkspaceBrowserNavigation(
    workspaceRoute as unknown as Parameters<typeof useWorkspaceBrowserNavigation>[0],
    { ...resultState, mobileResultAssistantOpen: false },
    { consumeModalBackPopState: () => false, hasOpenWorkspaceModal: false },
    initialPrefs, { agentSessionsRef: { current: [] }, setActiveAgentSessionId() {} },
    { navigateToRoute, navBackStackRef: { current: [] } }, {
      callbacksRef: results.callbacksRef,
      restoreResultFromLocation(...args) {
        restoration = results.restoreResultFromLocation(...args);
        return restoration;
      },
    },
  ));

  const prepareBackToResult = async (person: PersonalCase, text: string) => {
    const history = browser.window.history;
    const entry = { mingyuResultEntryId: 'history-result' };
    const url = '/result/bazi' + (person.isTemporary ? '' : `?case=${person.id}`);
    navigateToRoute('result', { historyMode: 'none' });
    history.replaceState(entry, '', url);
    await showPreviousResult(person, text);
    assert.equal(snapshot()?.initialResult?.prompt?.text, text);

    navigateToRoute('cases');
    await renderSelection().handleGlobalSelectCase(b.id);
    assert.equal(getActiveCaseId(), b.id);
    assert.equal(workspaceRoute.activeRoute, 'cases');
    assert.equal(currentUrl(), '/cases');

    return () => {
      history.replaceState(entry, '', url);
      restoration = undefined;
      browser.window.dispatchEvent(new Event('popstate'));
      assert.ok(restoration);
      return restoration;
    };
  };
  const editCurrentResult = () => {
    results.callbacksRef.current.onBackToForm('bazi', 'personal');
    assert.equal(workspaceRoute.activeRoute, 'chart-input');
    return renderSelection().seededPerson;
  };
  const saveFromAnotherTab = (id: string, year: string) => {
    const otherTab = Object.assign(new EventTarget(), { localStorage: browser.storage });
    const global = globalThis as { window: unknown };
    const previousWindow = global.window;
    global.window = otherTab;
    try {
      return savePersonalCase({ year }, id);
    } finally {
      global.window = previousWindow;
    }
  };

  await t.test('global A → B retries overlapping B edits with the same timestamp', async (test) => {
    await showPreviousResult(a, 'A 的盘');
    const before = loadPersonalCases().find(({ id }) => id === b.id)!;
    test.mock.method(Date, 'now', () => Date.parse(before.updatedAt) + 1);
    const boardStart = renderedBoards.length;
    const publicationStart = publications.length;
    const previousUrl = currentUrl();
    let firstEdit: PersonalCase | undefined;
    let switchToB: ReturnType<ReturnType<typeof renderSelection>['handleGlobalSelectCase']>;
    const selection = renderSelection();
    const getItem = browser.storage.getItem;
    const pauseRead = test.mock.method(browser.storage, 'getItem', (key: string) => {
      const value = getItem(key);
      if (key === personalCaseRecencyKey(b.id)) {
        pauseRead.mock.restore();
        firstEdit = savePersonalCase({ year: '1997', month: '7' }, b.id);
        switchToB = selection.handleGlobalSelectCase(b.id);
      }
      return value;
    });
    started = Promise.withResolvers<void>();
    const latest = savePersonalCase({ year: '1998', month: '7' }, b.id);
    assert.ok(firstEdit);
    assert.ok(switchToB!);
    assert.equal(firstEdit.updatedAt, latest.updatedAt);
    assert.equal(loadPersonalCases().find(({ id }) => id === b.id)?.year, '1998');
    await Promise.race([started.promise, switchToB]);
    const stale = calls.at(-1)!;
    assert.equal((stale.payload.birth as { year: number }).year, 1997);

    started = Promise.withResolvers<void>();
    stale.work.resolve({ prompt: { text: 'B 的 1997 年盘' } });
    await Promise.race([started.promise, switchToB]);
    const retry = calls.at(-1)!;
    assert.notEqual(retry, stale);
    assert.equal((retry.payload.birth as { year: number }).year, 1998);
    assert.equal(getActiveCaseId(), a.id);
    assert.equal(currentUrl(), previousUrl);
    assert.deepEqual(renderedBoards.slice(boardStart), []);
    assert.deepEqual(publications.slice(publicationStart), []);

    retry.work.resolve({ prompt: { text: 'B 的 1998 年盘' } });
    await switchToB;
    assert.equal(getActiveCaseId(), b.id);
    assert.equal(meta.current.caseId, b.id);
    assert.equal(snapshot()?.person?.year, '1998');
    assert.deepEqual(renderedBoards.slice(boardStart), ['B 的 1998 年盘']);
    assert.deepEqual(publications.slice(publicationStart).map(({ text }) => text), ['B 的 1998 年盘']);
  });

  await t.test('Browser Back restores the saved snapshot, activates A and seeds its birth details', async () => {
    const back = await prepareBackToResult(a, 'A 的会话快照');
    const beforeRestore = calls.length;
    await back();
    assert.equal(calls.length, beforeRestore);
    assert.equal(workspaceRoute.activeRoute, 'result');
    assert.equal(currentUrl(), `/result/bazi?case=${a.id}`);
    assert.equal(visiblePrompt, 'A 的会话快照');
    assert.equal(meta.current.caseId, a.id);
    assert.equal(getActiveCaseId(), a.id);
    assert.equal(renderSelection().activeStoreCaseId, a.id);
    const form = editCurrentResult();
    assert.equal(form.id, a.id);
    assert.equal(form.year, a.year);
  });

  await t.test('Browser Back activates A when its chart needs a fresh calculation', async () => {
    const back = await prepareBackToResult(a, 'A 的会话快照');
    browser.storage.removeItem(`${RESULT_SNAPSHOT_STORAGE_KEY}:history-result`);
    started = Promise.withResolvers<void>();
    const restoring = back();
    await Promise.race([restoring, started.promise]);
    assert.equal(getActiveCaseId(), a.id);
    assert.equal((calls.at(-1)?.payload.birth as { year: number }).year, 1990);
    calls.at(-1)!.work.resolve({ prompt: { text: 'A 的重算盘' } });
    await restoring;
    assert.equal(visiblePrompt, 'A 的重算盘');
    assert.equal(editCurrentResult().id, a.id);
  });

  await t.test('Browser Back discards results when the saved case changes during calculation or board preparation', async () => {
    const person = upsertPersonalCase({ name: '并发修改档案', year: '1981' });
    const back = await prepareBackToResult(person, '档案的会话快照');
    browser.storage.removeItem(`${RESULT_SNAPSHOT_STORAGE_KEY}:history-result`);
    browser.storage.removeItem(RESULT_SNAPSHOT_STORAGE_KEY);
    const boardStart = renderedBoards.length;
    const promptStart = renderedPrompts.length;
    const publicationStart = publications.length;
    const calculationStart = calls.length;

    started = Promise.withResolvers<void>();
    const restoring = back();
    await Promise.race([restoring, started.promise]);
    assert.equal(calls.length, calculationStart + 1);
    const original = calls.at(-1)!;
    assert.equal((original.payload.birth as { year: number }).year, 1981);

    savePersonalCase({ year: '1982' }, person.id);
    started = Promise.withResolvers<void>();
    original.work.resolve({ prompt: { text: '旧的 1981 年盘' } });
    await Promise.race([restoring, started.promise]);
    const edited = calls.at(-1)!;
    assert.equal((edited.payload.birth as { year: number }).year, 1982);
    assert.deepEqual(renderedBoards.slice(boardStart), []);
    assert.deepEqual(renderedPrompts.slice(promptStart), []);
    assert.deepEqual(publications.slice(publicationStart), []);

    const boardStarted = Promise.withResolvers<void>();
    const resumeBoard = Promise.withResolvers<void>();
    pauseBoard = () => {
      boardStarted.resolve();
      return resumeBoard.promise;
    };
    edited.work.resolve({ prompt: { text: '旧的 1982 年盘' } });
    await Promise.race([restoring, boardStarted.promise]);
    assert.equal(boardContainer.style.visibility, 'hidden');
    const latest = savePersonalCase({ year: '1983' }, person.id);
    started = Promise.withResolvers<void>();
    pauseBoard = undefined;
    resumeBoard.resolve();
    await Promise.race([restoring, started.promise]);
    const replacement = calls.at(-1)!;
    assert.equal((replacement.payload.birth as { year: number }).year, 1983);
    assert.deepEqual(renderedPrompts.slice(promptStart), []);
    assert.deepEqual(publications.slice(publicationStart), []);
    assert.equal(visiblePrompt, undefined);

    replacement.work.resolve({ prompt: { text: '最新的 1983 年盘' } });
    await restoring;
    assert.equal(boardContainer.style.visibility, '');
    assert.deepEqual(renderedPrompts.slice(promptStart), ['最新的 1983 年盘']);
    assert.deepEqual(publications.slice(publicationStart).map(({ text }) => text), ['最新的 1983 年盘']);
    assert.equal(snapshot()?.caseUpdatedAt, latest.updatedAt);
    assert.equal(snapshot()?.person?.year, '1983');
    assert.equal(editCurrentResult().year, '1983');
  });

  await t.test('Browser Back retries the selected Ziwei tab after another tab edits the saved case', async () => {
    const person = upsertPersonalCase({ name: 'A', year: '1984' });
    const back = await prepareBackToResult(person, 'A 的会话快照');
    browser.storage.removeItem(`${RESULT_SNAPSHOT_STORAGE_KEY}:history-result`);
    browser.storage.removeItem(RESULT_SNAPSHOT_STORAGE_KEY);
    const publicationStart = publications.length;
    const boardStart = renderedBoards.length;
    const calculationStart = calls.length;

    started = Promise.withResolvers<void>();
    const restoring = back();
    await Promise.race([restoring, started.promise]);
    const bazi = calls[calculationStart]!;
    assert.equal(bazi.method, 'bazi');

    started = Promise.withResolvers<void>();
    const ziweiTab = chartTabsHost.children.find((button) => button.textContent === '紫微');
    assert.ok(ziweiTab);
    ziweiTab.dispatchEvent(new Event('click'));
    await Promise.race([restoring, started.promise]);
    const ziwei = calls[calculationStart + 1]!;
    assert.equal(ziwei.method, 'ziwei');
    assert.equal((ziwei.payload.birth as { year: number }).year, 1984);
    assert.equal(ziweiTab.attributes.get('aria-selected'), 'true');
    assert.equal(loadingBanner.hidden, false);

    const latest = saveFromAnotherTab(person.id, '1985');
    started = Promise.withResolvers<void>();
    bazi.work.resolve({ prompt: { text: 'A 的旧八字盘' } });
    ziwei.work.resolve({ prompt: { text: 'A 的旧紫微盘' } });
    await Promise.race([restoring, started.promise]);
    assert.equal(calls.length, calculationStart + 3, 'the active Ziwei tab must recalculate');
    const retry = calls[calculationStart + 2]!;
    assert.equal(retry.method, 'ziwei');
    assert.equal((retry.payload.birth as { year: number }).year, 1985);
    assert.deepEqual(renderedBoards.slice(boardStart), []);
    assert.deepEqual(publications.slice(publicationStart), []);

    retry.work.resolve({ prompt: { text: 'A 的最新紫微盘' } });
    await restoring;
    assert.equal(loadingBanner.hidden, true);
    assert.equal(loadingBanner.attributes.has('aria-busy'), false);
    assert.equal(ziweiTab.attributes.get('aria-selected'), 'true');
    assert.equal(getActiveCaseId(), person.id);
    assert.equal(currentUrl(), `/result/ziwei?case=${person.id}`);
    assert.equal(snapshot()?.activeMethod, 'ziwei');
    assert.equal(snapshot()?.person?.year, '1985');
    assert.equal(snapshot()?.caseUpdatedAt, latest.updatedAt);
    assert.deepEqual(renderedBoards.slice(boardStart), ['A 的最新紫微盘']);
    assert.deepEqual(publications.slice(publicationStart).map(({ text }) => text), ['A 的最新紫微盘']);
  });

  await t.test('a chart tab switch after Back retries overlapping cross-tab edits with the same timestamp', async (test) => {
    const person = upsertPersonalCase({ name: 'A', year: '1986' });
    const back = await prepareBackToResult(person, 'A 的会话快照');
    await back();
    assert.equal(visiblePrompt, 'A 的会话快照');
    const boardStart = renderedBoards.length;
    const publicationStart = publications.length;
    const historyEntry = browser.window.history.state;

    test.mock.method(Date, 'now', () => Date.parse(person.updatedAt) + 1);
    started = Promise.withResolvers<void>();
    const ziweiTab = chartTabsHost.children.find((button) => button.textContent === '紫微');
    assert.ok(ziweiTab);
    let firstEdit: PersonalCase | undefined;
    const getItem = browser.storage.getItem;
    const recencyKey = personalCaseRecencyKey(person.id);
    // Tab 2 has read the original case. Tab 1 saves and the workspace switches
    // charts before Tab 2 goes on to save its edit based on that same original.
    const pauseRead = test.mock.method(browser.storage, 'getItem', (key: string) => {
      const value = getItem(key);
      if (key === recencyKey) {
        pauseRead.mock.restore();
        firstEdit = saveFromAnotherTab(person.id, '1987');
        const global = globalThis as { window: unknown };
        const editingWindow = global.window;
        global.window = browser.window;
        try {
          ziweiTab.dispatchEvent(new Event('click'));
        } finally {
          global.window = editingWindow;
        }
      }
      return value;
    });
    const latest = saveFromAnotherTab(person.id, '1988');
    assert.ok(firstEdit);
    assert.equal(firstEdit.updatedAt, latest.updatedAt);
    assert.notEqual(firstEdit.year, latest.year);
    await started.promise;
    const edited = calls.at(-1)!;
    assert.equal(edited.method, 'ziwei');
    assert.equal((edited.payload.birth as { year: number }).year, 1987);

    const calculationCount = calls.length;
    started = Promise.withResolvers<void>();
    edited.work.resolve({ prompt: { text: 'A 的旧紫微盘' } });
    await Promise.race([started.promise, nextTurn()]);
    assert.equal(calls.length, calculationCount + 1);
    const retry = calls.at(-1)!;
    assert.equal(retry.method, 'ziwei');
    assert.equal((retry.payload.birth as { year: number }).year, 1988);
    assert.deepEqual(renderedBoards.slice(boardStart), []);
    assert.deepEqual(publications.slice(publicationStart), []);

    retry.work.resolve({ prompt: { text: 'A 的最新紫微盘' } });
    await nextTurn();
    assert.equal(visiblePrompt, 'A 的最新紫微盘');
    assert.deepEqual(renderedBoards.slice(boardStart), ['A 的最新紫微盘']);
    assert.deepEqual(publications.slice(publicationStart).map(({ text }) => text), ['A 的最新紫微盘']);
    assert.equal(ziweiTab.attributes.get('aria-selected'), 'true');
    assert.equal(loadingBanner.hidden, true);
    assert.equal(browser.window.history.state, historyEntry);
    assert.equal(currentUrl(), `/result/ziwei?case=${person.id}`);
    assert.equal(snapshot()?.activeMethod, 'ziwei');
    assert.equal(snapshot()?.caseUpdatedAt, latest.updatedAt);
    assert.equal(snapshot()?.person?.year, '1988');
    assert.equal(context.current.person.updatedAt, latest.updatedAt);
    assert.equal(editCurrentResult().year, '1988');
  });

  await t.test('Browser Back checks the snapshot and pending chart against same-timestamp case edits', async () => {
    const person = upsertPersonalCase({ name: 'A', year: '1971' });
    const back = await prepareBackToResult(person, 'A 的 1971 年会话快照');
    const publicationStart = publications.length;
    const boardStart = renderedBoards.length;
    const calculationStart = calls.length;
    const writeSameRevision = (year: string) => {
      const edited = { ...person, year };
      // A concurrent list write can leave the previous content in the legacy key.
      browser.storage.setItem(`mingyu.v2.personalCase:${person.id}`, JSON.stringify({
        ...edited, birthText: buildBirthText(edited),
      }));
    };

    writeSameRevision('1972');
    started = Promise.withResolvers<void>();
    const restoring = back();
    await Promise.race([restoring, started.promise]);
    assert.equal(calls.length, calculationStart + 1);
    const edited = calls.at(-1)!;
    assert.equal((edited.payload.birth as { year: number }).year, 1972);

    writeSameRevision('1973');
    started = Promise.withResolvers<void>();
    edited.work.resolve({ prompt: { text: 'A 的旧 1972 年盘' } });
    await Promise.race([restoring, started.promise]);
    assert.equal(calls.length, calculationStart + 2);
    const latest = calls.at(-1)!;
    assert.equal((latest.payload.birth as { year: number }).year, 1973);
    assert.deepEqual(renderedBoards.slice(boardStart), []);
    assert.deepEqual(publications.slice(publicationStart), []);

    latest.work.resolve({ prompt: { text: 'A 的最新 1973 年盘' } });
    await restoring;
    assert.equal(visiblePrompt, 'A 的最新 1973 年盘');
    assert.deepEqual(publications.slice(publicationStart).map(({ text }) => text), ['A 的最新 1973 年盘']);
    assert.equal(snapshot()?.caseUpdatedAt, person.updatedAt);
    assert.equal(snapshot()?.person?.year, '1973');
  });

  await t.test('a quota error leaves the restored A chart and its birth details available', async (test) => {
    const back = await prepareBackToResult(a, 'A 的会话快照');
    browser.failWritesTo(ACTIVE_CASE_ID_STORAGE_KEY);
    test.after(() => browser.failWritesTo());
    await back();
    assert.equal(getActiveCaseId(), b.id);
    assert.equal(meta.current.caseId, a.id);
    assert.equal(visiblePrompt, 'A 的会话快照');
    const form = editCurrentResult();
    assert.equal(form.id, a.id);
    assert.equal(form.year, a.year);
  });

  await t.test('a temporary chart uses the snapshot birth details after Back, even if the draft changed', async () => {
    const temporary = saveTemporaryCase({ year: '1988' });
    const back = await prepareBackToResult(temporary, '临时档案快照');
    saveTemporaryCase({ year: '2002' });
    await back();
    assert.equal(getActiveCaseId(), null);
    assert.equal(renderSelection().activeStoreCaseId, null);
    assert.equal(visiblePrompt, '临时档案快照');
    const form = editCurrentResult();
    assert.equal(form.id, 'temporary');
    assert.equal(form.year, '1988');
    assert.equal(loadTemporaryCase().year, '2002');
  });

  await t.test('deletion after restoration opens the displayed birth details as a temporary draft', async () => {
    const back = await prepareBackToResult(a, 'A 的会话快照');
    await back();
    deletePersonalCase(a.id);
    setActiveCaseId(b.id);
    assert.equal(visiblePrompt, 'A 的会话快照');
    const form = editCurrentResult();
    assert.equal(form.id, 'temporary');
    assert.equal(form.isTemporary, true);
    assert.equal(form.year, a.year);
  });

  const { useWorkspaceExecution } = await import('../src/app/hooks/useWorkspaceExecution');
  const renderExecution = () => executionHarness.render(() => useWorkspaceExecution(
    resultState, { personalCases: loadPersonalCases(), setStoreRevision() {} },
    { navigateToRoute } as Parameters<typeof useWorkspaceExecution>[2],
    { ...workspaceRoute, preferredPersonalChartTab: 'bazi', isCompatibilityMode: false },
    results, renderDialogs(), renderSelection(),
  ));
  const selectZiwei = () => {
    const tab = chartTabsHost.children.find((button) => button.textContent === '紫微');
    assert.ok(tab);
    tab.dispatchEvent(new Event('click'));
  };
  const calculationYear = (call: (typeof calls)[number]) => (call.payload.birth as { year: number }).year;

  await t.test('manual chart tabs publish after a completed global case switch', async () => {
    const previous = upsertPersonalCase({ name: '原档案', year: '1973' });
    navigateToRoute('result', {
      featureId: 'bazi', method: 'bazi', domain: 'personal-chart', resultRef: { mode: 'personal', caseId: previous.id },
    });
    await showPreviousResult(previous, '原档案八字盘');
    assert.equal(visiblePrompt, '原档案八字盘');
    const selected = upsertPersonalCase({ name: '切换档案', year: '1974' });
    started = Promise.withResolvers<void>();
    const switching = renderSelection().handleGlobalSelectCase(selected.id);
    assert.ok(switching);
    await Promise.race([started.promise, switching]);
    calls.at(-1)!.work.resolve({ prompt: { text: '切换后的八字盘' } });
    await switching;
    assert.equal(visiblePrompt, '切换后的八字盘');

    saveFromAnotherTab(selected.id, '1975');
    const before = calls.length;
    started = Promise.withResolvers<void>();
    selectZiwei();
    await started.promise;
    assert.equal(calls.length, before + 1);
    const ziwei = calls.at(-1)!;
    assert.equal(ziwei.method, 'ziwei');
    assert.equal(calculationYear(ziwei), 1975);
    ziwei.work.resolve({ prompt: { text: '切换后的紫微盘' } });
    await nextTurn();
    assert.equal(visiblePrompt, '切换后的紫微盘');
    assert.equal(loadingBanner.hidden, true);
    assert.equal(currentUrl(), `/result/ziwei?case=${selected.id}`);
    assert.equal(snapshot()?.person?.year, '1975');
  });

  await t.test('an unchecked save keeps edited birth details across chart tabs and unchanged cases keep their ID', async (test) => {
    const { persistOptionalPersonCase } = await import('../src/app/components/person/person-form-helpers');
    const saved = upsertPersonalCase({ name: '表单档案', year: '1976' });
    let draft = { ...saved, year: '1977' };
    const card = {
      getPerson: () => draft,
      shouldSaveToCase: () => false,
      saveToCasesStore: () => assert.fail('save to case is unchecked'),
    };
    const { personWorkspaceRef } = renderDialogs();
    test.after(() => { personWorkspaceRef.current = null; });
    personWorkspaceRef.current = {
      validate: () => ({ ok: true }),
      persistIfRequested: () => ({ self: persistOptionalPersonCase(card) }),
    } as PersonFormWorkspaceHandle;
    const submit = async (year: number, text: string, question = '') => {
      navigateToRoute('chart-input');
      started = Promise.withResolvers<void>();
      const execution = renderExecution();
      execution.pendingChartQuestionRef.current = question;
      const submitting = execution.handleChartSubmit();
      await Promise.race([started.promise, submitting]);
      const bazi = calls.at(-1)!;
      assert.equal(bazi.method, 'bazi');
      assert.equal(calculationYear(bazi), year);
      bazi.work.resolve({ prompt: { text } });
      await submitting;
      assert.equal(visiblePrompt, text);
    };
    await submit(1977, '草稿八字盘');
    assert.equal(meta.current.caseId, undefined);
    assert.equal(currentUrl(), '/result/bazi');
    assert.equal(snapshot()?.person?.id, 'temporary');
    assert.equal(snapshot()?.person?.isTemporary, true);

    started = Promise.withResolvers<void>();
    selectZiwei();
    await started.promise;
    const ziwei = calls.at(-1)!;
    assert.equal(ziwei.method, 'ziwei');
    assert.equal(calculationYear(ziwei), 1977);
    ziwei.work.resolve({ prompt: { text: '草稿紫微盘' } });
    await nextTurn();
    assert.equal(visiblePrompt, '草稿紫微盘');
    assert.equal(currentUrl(), '/result/ziwei');
    assert.equal(snapshot()?.person?.year, '1977');
    assert.equal(loadPersonalCases().find(({ id }) => id === saved.id)?.year, '1976');

    draft = { ...saved };
    await submit(1976, '原档案八字盘');
    assert.equal(meta.current.caseId, saved.id);
    assert.equal(currentUrl(), `/result/bazi?case=${saved.id}`);
    assert.equal(snapshot()?.person?.id, saved.id);

    deletePersonalCase(saved.id);
    // A distinct question gives this submission its own calculation cache key.
    await submit(1976, '已删档案降级八字盘', '事业');
    assert.equal(meta.current.caseId, undefined);
    assert.equal(currentUrl(), '/result/bazi');
    assert.equal(snapshot()?.person?.id, 'temporary');
    assert.equal(snapshot()?.person?.isTemporary, true);
  });

  await t.test('opening from Cases retries same-timestamp edits before rendering or publishing the prompt', async () => {
    const person = upsertPersonalCase({ name: '直接打开档案', year: '1978' });
    const editSameTimestamp = (year: string) => {
      const edited = { ...person, year };
      browser.storage.setItem(`mingyu.v2.personalCase:${person.id}`, JSON.stringify({ ...edited, birthText: buildBirthText(edited) }));
      assert.equal(loadPersonalCases().find(({ id }) => id === person.id)?.updatedAt, person.updatedAt);
    };
    const boardStart = renderedBoards.length;
    const promptStart = renderedPrompts.length;
    const publicationStart = publications.length;
    navigateToRoute('cases');
    started = Promise.withResolvers<void>();
    const opening = renderExecution().openChartForCase(person);
    await Promise.race([started.promise, opening]);
    const original = calls.at(-1)!;
    assert.equal(calculationYear(original), 1978);

    editSameTimestamp('1979');
    started = Promise.withResolvers<void>();
    original.work.resolve({ prompt: { text: '旧八字盘' } });
    await Promise.race([started.promise, opening]);
    const retry = calls.at(-1)!;
    assert.equal(calculationYear(retry), 1979);
    assert.deepEqual(renderedBoards.slice(boardStart), []);

    const rendering = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    pauseBoard = () => { rendering.resolve(); return release.promise; };
    retry.work.resolve({ prompt: { text: '中间八字盘' } });
    await rendering.promise;
    assert.equal(boardContainer.style.visibility, 'hidden');
    editSameTimestamp('1980');
    pauseBoard = undefined;
    started = Promise.withResolvers<void>();
    release.resolve();
    await Promise.race([started.promise, opening]);
    const latest = calls.at(-1)!;
    assert.equal(calculationYear(latest), 1980);
    assert.deepEqual(renderedPrompts.slice(promptStart), []);
    assert.deepEqual(publications.slice(publicationStart), []);

    latest.work.resolve({ prompt: { text: '最新八字盘' } });
    await opening;
    assert.equal(boardContainer.style.visibility, '');
    assert.equal(renderedBoards.at(-1), '最新八字盘');
    assert.deepEqual(renderedPrompts.slice(promptStart), ['最新八字盘']);
    assert.equal(visiblePrompt, '最新八字盘');
    assert.equal(currentUrl(), `/result/bazi?case=${person.id}`);
    assert.equal(snapshot()?.person?.year, '1980');
  });

  await t.test('history restores an imported compatibility record with a blank name once', async () => {
    const { getCompatibilityRecordById } = await import('../src/v2-ui/cases-store');
    const { restoreWorkspaceCompatibility } = await import('../src/app/hooks/useWorkspaceResultActions');
    const id = 'imported-compatibility';
    const summary = importLocalDataBackup(JSON.stringify({
      format: BACKUP_FORMAT_TAG, schemaVersion: 1,
      items: {
        [COMPATIBILITY_RECORDS_STORAGE_KEY]: JSON.stringify([{
          id, person1: { ...a, name: '' }, person2: b, method: 'bazi-synastry',
          createdAt: a.createdAt, updatedAt: a.updatedAt,
        }]),
      },
    }));
    assert.equal(summary.compatibilityAdded, 1);
    const imported = getCompatibilityRecordById(id)!;
    assert.equal(imported.person1.name, '');
    const publicationStart = publications.length;
    navigateToRoute('history');
    await restoreWorkspaceCompatibility({
      route: workspaceRoute, navigation: { navigateToRoute, selectDivinationMethod() {} },
      dialogs: renderDialogs(), results, resultOpenGeneration: generation,
    }, imported, generation.begin());
    await nextTurn();
    assert.deepEqual(compatibilityCalculations, ['']);
    assert.deepEqual(publications.slice(publicationStart).map(({ text }) => text), ['合盘提示词']);
    assert.equal(visiblePrompt, '合盘提示词');
    assert.equal(snapshot()?.recordId, id);
  });
});

test('compatibility result publication checks same-timestamp record edits', async (t) => {
  const { storage } = browserFixture(t);
  const { compatibilityRecordRevision, getCompatibilityRecordById, upsertCompatibilityRecord } =
    await import('../src/v2-ui/cases-store');
  const { buildCompatibilityRestoreContext } = await import('../src/app/workspace-result-restore');
  const { isCompatibilityResultStale } = await import('../src/app/hooks/useWorkspaceResultActions');
  const { id } = upsertCompatibilityRecord({ name: '甲', year: '1997' }, { name: '乙' }, { question: '原问题' });
  const opened = getCompatibilityRecordById(id)!;
  const context = {
    ...buildCompatibilityRestoreContext(opened),
    compatibilityRecordRevision: compatibilityRecordRevision(opened),
  };
  const meta: ActiveResultMeta = { mode: 'compatibility', recordId: id, featureId: 'compatibility', domainHint: 'personal-chart' };
  assert.equal(isCompatibilityResultStale(meta, context), false);

  const person1 = { ...opened.person1, year: '1998' };
  for (const changes of [{ person1 }, { relationship: 'marriage' }, { question: '新问题' }]) {
    storage.setItem(COMPATIBILITY_RECORDS_STORAGE_KEY, JSON.stringify([{ ...opened, ...changes }]));
    assert.equal(getCompatibilityRecordById(id)?.updatedAt, opened.updatedAt);
    assert.equal(isCompatibilityResultStale(meta, context), true);
  }
});

test('Settings saves only edited fields and waits for the entire storage batch', async (t) => {
  const harness = hookHarness(t);
  const secondTabHarness = hookHarness(t);
  const browser = browserFixture(t);
  // Separate module instances model the separate in-process queues of browser tabs.
  const secondTabRules = await import(new URL('../src/web-settings.ts?r11-tab-b', import.meta.url).href);
  mockImports(t, {
    'SettingsModal.tsx': { react: harness.hooks, './settings/SettingsAiTab': { SettingsAiTab() {} } },
    'SettingsModal.tsx?r11-tab-b': {
      react: secondTabHarness.hooks, '../../web-settings': secondTabRules,
    },
  });
  const { SettingsModal } = await import('../src/app/components/SettingsModal');
  const notifications: string[] = [];
  for (const event of [GLOBAL_RULES_CHANGED_EVENT, 'mingyu:theme-changed', EXTERNAL_AI_JUMP_CHANGED_EVENT]) {
    browser.window.addEventListener(event, () => notifications.push(event));
  }
  let open = true;
  let saves = 0;
  let tab: Parameters<typeof SettingsModal>[0]['initialTab'] = 'time-casting';
  const render = () => harness.render(() => SettingsModal({
    open, initialTab: tab, preferences: initialPrefs, birthPlaceModal: {} as never, onOpenAiConnect() {},
    onOpenChange(next) { open = next; },
    onSaveAll(prefs, rules) {
      saves++;
      assert.deepEqual(readWorkspacePreferences(), prefs);
      assert.deepEqual(loadGlobalRules(), rules);
      // This is the same save/publish order as the WorkspaceApp callback.
      saveWorkspacePreferences(prefs);
      saveGlobalRules(rules);
    },
  }));
  const save = () => (findProps(render(), ({ children }) => children === '保存设置')!.onClick as () => void)();
  const timeCasting = () => findProps(render(), (props) => 'onUpdateCastingRule' in props)!;
  const openAt = (page: typeof tab) => {
    open = false;
    render();
    tab = page;
    open = true;
    render();
  };
  const goTo = (label: string) => {
    const page = findProps(render(), (props) => props.type === 'button' &&
      Boolean(findProps(props.children, (child) => child.children === label)));
    (page!.onClick as () => void)();
  };
  const errorText = () => findProps(render(), ({ role }) => role === 'alert')?.children;

  await t.test('quota failure rolls back prior writes, leaves draft open and publishes nothing until retry', () => {
    render();
    (timeCasting().onUpdateTimeRule as (key: string, value: string) => void)('defaultTimeStandard', 'true-solar');
    goTo('外观与常用');
    const general = findProps(render(), (props) => 'colorScheme' in props)!;
    (general.setDraft as (prefs: ReturnType<typeof readWorkspacePreferences>) => void)({ ...initialPrefs, theme: 'indigo' });
    goTo('AI 模型');
    const ai = findProps(render(), (props) => 'quickJumpDraft' in props)!;
    (ai.setQuickJumpDraft as (next: unknown) => void)({ ...loadExternalAiQuickJumpSettings(), enabled: false });

    const originalPrefs = browser.storage.getItem(prefsKey);
    const originalRules = browser.storage.getItem(GLOBAL_RULES_STORAGE_KEY);
    for (const key of [GLOBAL_RULES_STORAGE_KEY, EXTERNAL_AI_JUMP_STORAGE_KEY]) {
      browser.failWritesTo(key);
      save();
      assert.equal(open, true);
      assert.match(String(errorText()), /保存设置失败.*存储空间不足.*重试/);
      assert.equal(saves, 0);
      assert.deepEqual(notifications, []);
      assert.equal(browser.attributes.get('data-accent-theme'), 'jade');
      assert.equal(browser.storage.getItem(prefsKey), originalPrefs);
      assert.equal(browser.storage.getItem(GLOBAL_RULES_STORAGE_KEY), originalRules);
      assert.equal(browser.storage.getItem(EXTERNAL_AI_JUMP_STORAGE_KEY), null);
      assert.equal(loadGlobalRules().time.defaultTimeStandard, 'beijing');
      goTo('时间与起卦');
      assert.equal((timeCasting().rulesDraft as GlobalRulesSettings).time.defaultTimeStandard, 'true-solar');
    }

    browser.failWritesTo(GLOBAL_RULES_STORAGE_KEY);
    assert.throws(() => saveGlobalRules({ ...initialRules, time: restoredTime }), { name: 'QuotaExceededError' });
    assert.deepEqual(notifications, []);
    browser.failWritesTo();
    save();
    assert.equal(open, false);
    assert.equal(saves, 1);
    assert.equal(readWorkspacePreferences().theme, 'indigo');
    assert.equal(loadGlobalRules().time.defaultTimeStandard, 'true-solar');
    assert.equal(loadExternalAiQuickJumpSettings().enabled, false);
    assert.deepEqual(notifications, ['mingyu:theme-changed', GLOBAL_RULES_CHANGED_EVENT, EXTERNAL_AI_JUMP_CHANGED_EVENT]);
  });

  await t.test('a casting edit preserves a backup restored in another tab', () => {
    saveGlobalRules(initialRules);
    openAt('time-casting');
    (timeCasting().onUpdateCastingRule as (key: string, value: string) => void)('preferManualMode', 'manual');

    // Tab B shares storage with Tab A, and its custom backup events stay in Tab B.
    const tabB = Object.assign(new EventTarget(), { localStorage: browser.storage });
    (globalThis as { window: unknown }).window = tabB;
    try {
      assert.equal(restoreRules(restoredTime).settingsRestored, 1);
    } finally {
      (globalThis as { window: unknown }).window = browser.window;
    }
    assert.equal((timeCasting().rulesDraft as GlobalRulesSettings).time.defaultTimeStandard, 'beijing');
    save();
    assert.equal(open, false);
    assert.equal(saves, 2);
    assert.deepEqual(loadGlobalRules().time, restoredTime);
    assert.equal(loadGlobalRules().casting.preferManualMode, 'manual');
  });

  await t.test('a conflicting edit keeps the restored value and shows a Chinese conflict message', () => {
    saveGlobalRules(initialRules);
    openAt('time-casting');
    (timeCasting().onUpdateDefaultPlace as (place: object) => void)({
      displayName: '上海市', longitude: 121.4737, latitude: 31.2304,
    });
    assert.equal(restoreRules(restoredTime).settingsRestored, 1);
    save();
    assert.equal(open, true);
    assert.equal(saves, 2);
    assert.match(String(errorText()), /其他页面修改.*冲突/);
    assert.deepEqual(loadGlobalRules().time, restoredTime);
    assert.equal((timeCasting().rulesDraft as GlobalRulesSettings).time.defaultPlaceDisplayName, '上海市');
  });

  await t.test('simultaneous saves in two tabs preserve casting and time edits under the same Web Lock', async () => {
    const { SettingsModal: SecondTabModal } = await import(
      new URL('../src/app/components/SettingsModal.tsx?r11-tab-b', import.meta.url).href
    ) as typeof import('../src/app/components/SettingsModal');
    saveGlobalRules(initialRules);
    openAt('time-casting');
    (timeCasting().onUpdateCastingRule as (key: string, value: string) => void)('preferManualMode', 'manual');
    let secondOpen = true;
    const secondPublications: GlobalRulesSettings[] = [];
    const renderSecond = () => secondTabHarness.render(() => SecondTabModal({
      open: secondOpen, initialTab: 'time-casting', preferences: initialPrefs, birthPlaceModal: {} as never,
      onOpenChange(next) { secondOpen = next; },
      onOpenAiConnect() {},
      onSaveAll(_prefs, rules) {
        assert.deepEqual(loadGlobalRules(), rules);
        secondPublications.push(rules);
      },
    }));
    renderSecond();
    const secondTime = findProps(renderSecond(), ({ onUpdateTimeRule }) => Boolean(onUpdateTimeRule))!;
    (secondTime.onUpdateTimeRule as (key: string, value: string) => void)('defaultTimeStandard', 'true-solar');

    const requests: string[] = [];
    const gate = Promise.withResolvers<void>();
    let tail = gate.promise;
    let held = false;
    Object.assign(browser.window, { navigator: { locks: {
      request<T>(name: string, write: () => T | Promise<T>) {
        requests.push(name);
        const pending = tail.then(async () => {
          assert.equal(held, false);
          held = true;
          try { return await write(); } finally { held = false; }
        });
        tail = pending.then(() => {}, () => {});
        return pending;
      },
    } } });
    const checkedWrites: Array<[boolean, string]> = [];
    const rawSetItem = browser.storage.setItem;
    browser.storage.setItem = (key, value) => {
      if (key === GLOBAL_RULES_STORAGE_KEY) checkedWrites.push([held, value]);
      rawSetItem(key, value);
    };

    const saveButton = (view: unknown) => findProps(view, ({ children }) => children === '保存设置')!;
    const firstClick = saveButton(render()).onClick as () => Promise<void>;
    const secondClick = saveButton(renderSecond()).onClick as () => Promise<void>;
    const first = firstClick();
    const duplicate = firstClick();
    const second = secondClick();
    try {
      assert.deepEqual(requests, ['mingyu_settings_write', 'mingyu_settings_write']);
      assert.equal(saveButton(render()).disabled, true);
      assert.equal(saveButton(renderSecond()).disabled, true);
      assert.deepEqual(checkedWrites, []);
      assert.equal(saves, 2);
      assert.equal(open, true);
      assert.equal(secondOpen, true);
      gate.resolve();
      await Promise.all([first, duplicate, second]);
      assert.equal(open, false);
      assert.equal(secondOpen, false);
      assert.equal(saves, 3);
      assert.equal(secondPublications.length, 1);
      assert.equal(loadGlobalRules().casting.preferManualMode, 'manual');
      assert.equal(loadGlobalRules().time.defaultTimeStandard, 'true-solar');
      assert.deepEqual(checkedWrites.map(([underLock, raw]) => {
        const rules: GlobalRulesSettings = JSON.parse(raw);
        return [underLock, rules.casting.preferManualMode, rules.time.defaultTimeStandard];
      }), [[true, 'manual', 'beijing'], [true, 'manual', 'true-solar']]);

      const restore = importLocalDataBackupAsync(rulesBackup(restoredTime));
      assert.equal(requests.at(-1), 'mingyu_settings_write');
      assert.equal(checkedWrites.length, 2);
      assert.equal((await restore).settingsRestored, 1);
      assert.equal(checkedWrites.at(-1)?.[0], true);
      assert.deepEqual(loadGlobalRules().time, restoredTime);
    } finally {
      gate.resolve();
      await Promise.allSettled([first, duplicate, second]);
      browser.storage.setItem = rawSetItem;
      Reflect.deleteProperty(browser.window, 'navigator');
    }
  });
});

test('settings writes queue locally without Web Locks and a rejected write releases the queue', async (t) => {
  browserFixture(t);
  const gate = Promise.withResolvers<void>();
  const order: string[] = [];
  const first = withSettingsWriteLock(async () => {
    order.push('first start');
    await gate.promise;
    order.push('first end');
    throw new Error('write failed');
  });
  const firstFailed = assert.rejects(first, /write failed/);
  const second = withSettingsWriteLock(() => order.push('second'));
  assert.deepEqual(order, ['first start']);
  gate.resolve();
  await firstFailed;
  await second;
  assert.deepEqual(order, ['first start', 'first end', 'second']);
  assert.equal(withSettingsWriteLock(() => 'immediate'), 'immediate');
});
