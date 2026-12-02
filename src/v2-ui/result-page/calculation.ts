import { runRangeScanInBackground } from '../../workers/range-runner';
import { timeReverseRangePayload } from '../history-codec';
import { methodLabels, type Method } from '../../method-meta';
import { runCalculateInBackground } from '../../workers/calc-runner';
import { clearVisualBoard, preloadVisualBoardAssets } from '../../web-boards';
import { applyGlobalRulesToPayload, loadGlobalRules } from '../../web-settings';
import { setTransientFortuneTimingMode } from '../../router-model/fortune-scope';
import { ResultCache, resultInputKey } from '../result-cache';
import { closeActiveCustomSelect } from '../custom-select';
import { getPersonalCaseById, isSamePersonalCaseRevision } from '../cases-store';
import {
  normalizeCompatibilityPayload, type CompatComputedEntry, type MultiCompatData, runMultiCompat, saveCompatSystems,
} from '../multi-compat';
import { type HecanComputedEntry, type HecanSystemId, type MultiHecanData } from '../multi-hecan-meta';
import type { PersonalCase } from '../history-codec';
import {
  buildCompatibilityChartPayload, buildPersonalChartPayload, isCompatibilityChartMethod,
  isPersonalChartMethod, resolveSyncYearsRange, type CompatibilityChartTabId,
} from '../chart-payloads';
import { supportsClassicalReferences, type ResultPageOptions, type ResultState, type ResultPageContext } from './state';
import type { ResultBoard } from './board';
import type { ResultPrompt } from './prompt';
import type { ResultLayout } from './layout';
import type { ResultTabs } from './tabs';

function waitForCalculation<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  let abort: () => void;
  const cancelled = new Promise<never>((_, reject) => {
    abort = () => reject(signal.reason);
    if (signal.aborted) abort();
    else signal.addEventListener('abort', abort, { once: true });
  });
  return Promise.race([work, cancelled]).finally(() => signal.removeEventListener('abort', abort));
}

export { buildPersonalChartPayload as buildPersonalResultPayload };

export interface ResultPublicationContext extends ResultPageContext {
  canPublishResult?: () => boolean | undefined;
  selectRestoringTab?: (method: Method) => boolean;
}

// The controller forwards the original context as the owner. Carry the case used
// for the chart with its payload, including through prompt-only payload copies.
export const calculatedPersonalCase = Symbol('calculatedPersonalCase');
export type PersonalResultPayload = Record<string, unknown> & { [calculatedPersonalCase]?: PersonalCase };

const TIMING_SWITCH_METHODS = new Set<Method>(['bazi', 'ziwei', 'astrolabe', 'qizheng', 'qimen-lifetime']);

export function supportsResultTimingMode(method: Method): boolean {
  return TIMING_SWITCH_METHODS.has(method);
}

export function buildResultPageInputKey(
  method: Method,
  payload: Record<string, unknown>,
  guidance: ReturnType<typeof loadGlobalRules>['prompt'],
  state: Pick<ResultState, 'selectedTimingMode'>,
): string {
  return resultInputKey(method, payload,
    supportsResultTimingMode(method) ? { ...guidance, timingMode: state.selectedTimingMode } : guidance);
}

export async function calculateMingluForCandidate(
  payload: Record<string, unknown>,
  range: NonNullable<PersonalCase['timeReverseBirthRange']>,
  rules: ReturnType<typeof loadGlobalRules>,
) {
  const [
    { minglu }, { mingluInput }, { baziBirthRange }, { finalizePrompt }, { resolvePromptReferenceTime },
    { normalizeOutputLanguage },
  ] = await Promise.all([
    import('../../systems/minglu'), import('../../schemas/birth'), import('../../schemas/shared'),
    import('../../prompt-finalize'), import('../../prompt-reference-time'), import('../../output-language'),
  ]);
  // The public input accepts either source. Internally Minglu dispatches birthRange
  // to BaZi and uses birth for the other sections.
  const input = mingluInput.parse(payload);
  const birthRange = baziBirthRange.parse(timeReverseRangePayload(range));
  const { outputLanguage, ...source } = input;
  const currentTime = input.currentTime ?? new Date().toISOString();
  const result = await minglu({ ...source, birthRange, currentTime });
  const requestedLanguage = normalizeOutputLanguage(outputLanguage);
  return {
    ...result,
    currentTime,
    promptOptions: input.prompt,
    outputLanguage: requestedLanguage,
    prompt: finalizePrompt('minglu', result.prompt, {
      question: input.question,
      guidance: rules.prompt,
      referenceTime: resolvePromptReferenceTime('minglu', input, currentTime),
      promptOptions: input.prompt,
      outputLanguage: requestedLanguage,
    }),
  };
}

export function createResultCalculation(
  options: ResultPageOptions,
  state: ResultState,
  board: ResultBoard,
  prompt: ResultPrompt,
  layout: ResultLayout,
  tabs: ResultTabs,
) {
  let activeCalculation: {
    controller: AbortController;
    completion?: Promise<void>;
    canPublishPersonalTab?: () => boolean;
  } | undefined;
  let revealBoard: (() => void) | undefined;
  let hasCompatOverviewBoard = false;
  let previousCompat: {
    payload: ResultState['latestPayload'];
    result: NonNullable<ResultState['latestResult']>;
    rawPromptText: string;
    followUps: ResultState['latestFollowUps'];
    questionDraft: string;
  } | undefined;

  function cancelCalculation() {
    ++state.computeToken;
    state.cancelCompatToggle();
    activeCalculation?.controller.abort();
    activeCalculation = undefined;
  }

  function canPublishCurrentResult() {
    const context = state.currentCtx as ResultPublicationContext | null;
    return context?.canPublishResult?.() ?? activeCalculation?.canPublishPersonalTab?.();
  }

  function resultPayloadForPublication(payload: Record<string, unknown>): PersonalResultPayload {
    return activeCalculation?.canPublishPersonalTab
      ? { ...payload, [calculatedPersonalCase]: state.currentCtx?.person }
      : payload;
  }

  async function renderResultToPanes(
    method: Method,
    payload: Record<string, unknown>,
    result: NonNullable<ResultPageContext['initialResult']>,
    token: number,
    signal?: AbortSignal,
  ) {
    if (token !== state.computeToken) return;
    const fresh = canPublishCurrentResult();
    if (fresh === false) return;

    let reveal: (() => void) | undefined;
    if (fresh === true) {
      // The async renderer can mount the board before its report finishes preparing.
      revealBoard?.();
      const { style } = board.boardContainer;
      const visibility = style.visibility;
      style.visibility = 'hidden';
      reveal = revealBoard = () => {
        style.visibility = visibility;
        revealBoard = undefined;
      };
    }
    let readyToPublish = false;
    try {
      const rendered = await board.renderBoardAndReport(method, result, token, signal);
      if (token !== state.computeToken || canPublishCurrentResult() === false || !rendered) return;
      readyToPublish = true;
    } finally {
      if (reveal && revealBoard === reveal) {
        if (!readyToPublish && token === state.computeToken) {
          clearVisualBoard(board.boardContainer);
          board.resetReport();
        }
        reveal();
      }
    }
    const publishedPayload = resultPayloadForPublication(payload);
    const displayResult = prompt.syncResultPromptDisplay(method, publishedPayload, result);
    board.attachReportModalTrigger();

    board.loadingBanner.hidden = true;
    board.loadingBanner.removeAttribute('aria-busy');
    board.applyChartViewMode(method);
    options.onActiveResultChange?.(method, publishedPayload, { ...displayResult, followUps: state.latestFollowUps }, state.getResultViewState());
    void prompt.syncPendingQuestionAfterResult();
  }
  function invalidateResult(keepBoard = false) {
    closeActiveCustomSelect(options.container);
    board.boardContainer.removeAttribute('aria-busy');
    state.latestPayload = {};
    state.latestResult = null;
    state.latestRawPromptText = '';
    state.latestFollowUps = [];
    state.latestHecanComputedMap = {};
    state.latestHecanOmitted = [];
    state.hecanComputing = false;
    board.resetReport();
    prompt.clearResultPreview();
    options.onResultInvalidated?.();
    if (!keepBoard) {
      hasCompatOverviewBoard = false;
      previousCompat = undefined;
      clearVisualBoard(board.boardContainer);
      revealBoard?.();
    }
  }

  function beginCompatOverviewRecalculation() {
    // A debounced or superseding recalculation can start after the result was cleared.
    if (state.latestResult) {
      previousCompat = {
        payload: state.latestPayload,
        result: state.latestResult,
        rawPromptText: state.latestRawPromptText,
        followUps: [...state.latestFollowUps],
        questionDraft: prompt.displayedQuestion ?? state.lastAppliedQuestion,
      };
      invalidateResult(true);
    }
    board.boardContainer.setAttribute('aria-busy', 'true');
    board.loadingBanner.className = 'workspace-ui-surface';
    board.loadingBanner.textContent = '计算中…';
    board.loadingBanner.setAttribute('aria-label', '计算中');
    board.loadingBanner.setAttribute('aria-busy', 'true');
    board.loadingBanner.hidden = false;
  }

  async function loadAndRenderActiveTab(retry?: { systemId: CompatibilityChartTabId; previous: MultiCompatData }) {
    if (state.disposed || !state.currentCtx) return;
    cancelCalculation();
    const run: NonNullable<typeof activeCalculation> = { controller: new AbortController() };
    activeCalculation = run;
    run.completion = calculateWithCurrentCase(run, state.currentCtx, state.computeToken, retry);
    try {
      await run.completion;
    } finally {
      if (activeCalculation === run) activeCalculation = undefined;
    }
  }

  async function calculateWithCurrentCase(
    run: NonNullable<typeof activeCalculation>,
    context: ResultPublicationContext,
    token: number,
    retry?: { systemId: CompatibilityChartTabId; previous: MultiCompatData },
  ) {
    const { signal } = run.controller;
    const person = context.person;
    // An in-flight history restoration already retries with its own versioned context.
    if (context.mode !== 'personal' || !person || person.isTemporary || person.id === 'temporary' ||
        !tabs.hasSwitchedPersonalTab?.(context) || context.canPublishResult?.() !== undefined) {
      await calculateActiveTab(token, signal, retry);
      return;
    }

    while (token === state.computeToken && !signal.aborted) {
      const latest = getPersonalCaseById(person.id);
      if (!latest) {
        invalidateResult();
        board.showLoadingError('此档案已删除，请重新选择命主。');
        return;
      }
      if (!isSamePersonalCaseRevision(context.person, latest)) {
        context.person = latest;
        tabs.renderTabsBar();
      }
      run.canPublishPersonalTab = () => isSamePersonalCaseRevision(getPersonalCaseById(latest.id), latest);
      await calculateActiveTab(token, signal, retry);
      if (token !== state.computeToken || run.canPublishPersonalTab()) return;
    }
  }

  async function waitForReplacementCalculation(context: ResultPageContext) {
    // A rules or tab change can restart the work while the same context owns the result.
    while (state.currentCtx === context && activeCalculation?.completion) {
      await activeCalculation.completion;
    }
  }

  async function calculateActiveTab(
    token: number,
    signal: AbortSignal,
    retry?: { systemId: CompatibilityChartTabId; previous: MultiCompatData },
  ) {
    if (!state.currentCtx) return;
    closeActiveCustomSelect(options.container);
    const method = state.currentCtx.activeMethod;
    const rules = loadGlobalRules();
    setTransientFortuneTimingMode(supportsResultTimingMode(method) && state.selectedTimingMode !== rules.prompt.timingMode
      ? state.selectedTimingMode : undefined);

    if (state.isCompatOverviewMode() && state.currentCtx.person && state.currentCtx.partner) {
      const systems = [...state.selectedCompatSystems];
      const retryQuestion = retry && typeof state.latestPayload.question === 'string'
        ? state.latestPayload.question : undefined;
      const questionDraft = retryQuestion === undefined
        ? state.questionDraft.trim() : prompt.displayedQuestion ?? state.lastAppliedQuestion;
      const activeQuestion = retryQuestion ?? state.buildComposedQuestion(method);
      const hasOverview =
        hasCompatOverviewBoard ||
        previousCompat !== undefined ||
        (state.latestResult?.data as MultiCompatData | undefined)?.kind === 'multi-compat';
      if (hasOverview) {
        beginCompatOverviewRecalculation();
      } else {
        invalidateResult();
        board.showLoadingSkeleton('正在生成双人综合合盘总览');
      }
      board.syncInteractiveControlsBar(method);

      try {
        const cache = new ResultCache<CompatComputedEntry>();
        for (const [key, entry] of state.compatSystemCache) cache.set(key, entry);
        const { result: compatRes } = await waitForCalculation(runMultiCompat({
          person1: state.currentCtx.person,
          person2: state.currentCtx.partner,
          selectedSystems: systems,
          relationship: state.compatRelationship,
          question: activeQuestion,
          options: {
            flowYear: state.selectedFlowYear,
            syncYears: resolveSyncYearsRange(
              state.selectedSyncYearsPreset,
              state.selectedFlowYear ?? state.flowCurrentYear,
            ),
            includeClassics: state.includeClassics,
            cache,
            referenceTime: state.referenceTime,
            retry,
          },
        }), signal);
        if (token !== state.computeToken) return;
        state.compatSystemCache = cache;
        const compatPayload: Record<string, unknown> = {
          question: activeQuestion,
          selectedSystems: systems,
          relationship: state.compatRelationship,
          prompt: { includeClassics: state.includeClassics },
        };
        await renderCompatOverview(method, compatPayload, compatRes, token, questionDraft);
        if (token === state.computeToken) state.lastAppliedQuestion = questionDraft;
      } catch (err) {
        if (token !== state.computeToken || state.disposed) return;
        board.boardContainer.removeAttribute('aria-busy');
        board.showLoadingError(err instanceof Error && /[\u3400-\u9fff]/.test(err.message)
          ? err.message : '盘面加载失败，请核对双方出生资料后重试。');
        if (previousCompat) {
          const snapshot = previousCompat;
          previousCompat = undefined;
          state.lastAppliedQuestion = snapshot.questionDraft;
          const restoredDisplay = prompt.syncResultPromptDisplay(
            method, snapshot.payload, snapshot.result, snapshot.questionDraft, snapshot,
          );
          options.onActiveResultChange?.(method, snapshot.payload, {
            ...restoredDisplay, followUps: state.latestFollowUps,
          }, state.getResultViewState());
        }
      }
      return;
    }

    invalidateResult();
    if (state.isPersonalHecanMode(method) && state.currentCtx.person) {
      state.hecanComputing = true;
      board.loadingBanner.hidden = true;
      board.loadingBanner.removeAttribute('aria-busy');
      state.lastHasBoard = true;
      board.renderHecanConfigPanel(state.currentCtx.person);
      board.applyChartViewMode(method);

      try {
        const activeQuestion = state.buildComposedQuestion(method);
        const { runMultiHecan } = await waitForCalculation(import('../multi-hecan'), signal);
        if (token !== state.computeToken) return;
        const cache = new ResultCache<HecanComputedEntry>();
        for (const [key, entry] of state.hecanSystemCache) cache.set(key, entry);
        const person = state.currentCtx.person;
        const rulesSig = JSON.stringify(rules);
        const { result: hecanRes, computedMap, omitted } = await waitForCalculation(runMultiHecan({
          person,
          selectedSystems: state.selectedHecanSystems,
          question: activeQuestion,
          options: {
            flowYear: state.selectedFlowYear,
            referenceTime: state.referenceTime,
            includeClassics: state.includeClassics,
            cache,
            rulesSig,
            applyGlobalRules: true,
          },
        }), signal);
        if (token !== state.computeToken) return;
        state.hecanSystemCache = cache;
        state.hecanComputing = false;
        state.latestHecanComputedMap = computedMap;
        state.latestHecanOmitted = omitted;
        state.latestHecanIncludeClassics = state.includeClassics;

        const hecanPayload: Record<string, unknown> = {
          question: activeQuestion,
          selectedSystems: state.selectedHecanSystems,
          ...(state.selectedFlowYear ? { flowYear: state.selectedFlowYear } : {}),
          prompt: { includeClassics: state.includeClassics },
        };
        if (state.includeClassics) {
          hecanPayload.hecanSourcePrompts = Object.fromEntries(Object.entries(computedMap).map(
            ([id, entry]) => [id, entry.result.prompt?.text],
          ));
        }
        renderHecanResult(method, hecanPayload, hecanRes, hecanRes.data);
      } catch (err) {
        if (token !== state.computeToken) return;
        state.hecanComputing = false;
        board.showLoadingError(err instanceof Error && /[\u3400-\u9fff]/.test(err.message)
          ? err.message : '盘面加载失败，请核对出生资料后重试。');
      }
      return;
    }

    board.showLoadingSkeleton(`正在排盘计算「${(methodLabels[method] ?? method).replace(/（(?:基础)?预览）/g, '')}」`);

    // 与后端/引擎计算并发预加载盘面渲染器、域 CSS 与经典卡片，减少等待链路
    preloadVisualBoardAssets(method);

    try {
      const activeQuestion = state.buildComposedQuestion(method);
      let rawPayload: Record<string, unknown>;
      if (state.currentCtx.mode === 'personal' && state.currentCtx.person && isPersonalChartMethod(method)) {
        rawPayload = buildPersonalChartPayload(state.currentCtx.person, method, activeQuestion, {
          flowYear: state.selectedFlowYear,
          referenceTime: state.referenceTime,
        });
      } else if (
        state.currentCtx.mode === 'compatibility' &&
        state.currentCtx.person &&
        state.currentCtx.partner &&
        isCompatibilityChartMethod(method)
      ) {
        rawPayload = buildCompatibilityChartPayload(
          state.currentCtx.person,
          state.currentCtx.partner,
          method,
          activeQuestion,
          {
            relationship: state.compatRelationship,
            referenceTime: state.referenceTime,
            flowYear: state.selectedFlowYear,
            syncYears: resolveSyncYearsRange(
              state.selectedSyncYearsPreset,
              state.selectedFlowYear ?? state.flowCurrentYear,
            ),
          },
        );
      } else {
        rawPayload = {
          ...(state.currentCtx.initialPayload ?? {}),
          ...(activeQuestion.trim() ? { question: activeQuestion.trim() } : {}),
        };
      }

      if (method === 'astrolabe-range' || method === 'qizheng-range') {
        const result = await runRangeScanInBackground(method, rawPayload, { signal }) as NonNullable<ResultPageContext['initialResult']>;
        if (token === state.computeToken) await renderResultToPanes(method, rawPayload, result, token, signal);
        return;
      }

      const payload = state.currentCtx.mode === 'compatibility' && isCompatibilityChartMethod(method)
        ? normalizeCompatibilityPayload(method, rawPayload, state.includeClassics, rules)
        : state.applyExplicitClassicsOption(method, applyGlobalRulesToPayload(
            method, rawPayload, supportsClassicalReferences(method), rules,
          ) as Record<string, unknown>);
      const candidateRange = method === 'minglu' && state.currentCtx.mode === 'personal'
        ? state.currentCtx.person?.timeReverseBirthRange : undefined;
      const key = buildResultPageInputKey(method, candidateRange ? { ...payload, candidateRange } : payload, rules.prompt, state);
      const cached = state.currentCtx.mode === 'compatibility'
        ? state.compatSystemCache.get(key) ?? state.resultCache.get(key)
        : state.currentCtx.mode === 'personal' ? state.resultCache.get(key) : undefined;
      if (cached) {
        await renderResultToPanes(method, cached.payload, cached.result, token, signal);
        return;
      }

      if (!candidateRange) {
        const { preloadMethodCalculator } = await waitForCalculation(import('../../calculate'), signal);
        await waitForCalculation(preloadMethodCalculator(method), signal);
      }
      if (token !== state.computeToken) return;
      const res = await waitForCalculation<NonNullable<ResultPageContext['initialResult']>>(candidateRange
        ? calculateMingluForCandidate(payload, candidateRange, rules)
        : runCalculateInBackground<NonNullable<ResultPageContext['initialResult']>>(method, payload, {
            promptGuidance: rules.prompt,
          }), signal);
      if (token !== state.computeToken) return;
      state.resultCache.set(key, { payload, result: res });
      await renderResultToPanes(method, payload, res, token, signal);
    } catch (err) {
      if (token !== state.computeToken) return;
      board.showLoadingError(err instanceof Error && /[\u3400-\u9fff]/.test(err.message)
        ? err.message : '盘面加载失败，请核对出生资料后重试。');
    }
  }
  function renderHecanResult(
    method: Method,
    payload: Record<string, unknown>,
    result: NonNullable<ResultPageContext['initialResult']>,
    data: MultiHecanData,
  ) {
    if (!state.currentCtx?.person) return;
    if (canPublishCurrentResult() === false) return;
    state.latestHecanIncludeClassics = state.includeClassics;
    const publishedPayload = resultPayloadForPublication(payload);
    const displayResult = prompt.syncResultPromptDisplay(method, publishedPayload, result);
    board.renderHecanConfigPanel(state.currentCtx.person, data);
    state.lastHasBoard = true;
    state.lastHasReport = false;
    board.loadingBanner.hidden = true;
    board.loadingBanner.removeAttribute('aria-busy');
    board.applyChartViewMode(method);
    options.onActiveResultChange?.(method, publishedPayload, {
      ...displayResult,
      followUps: state.latestFollowUps,
    }, state.getResultViewState());
    void prompt.syncPendingQuestionAfterResult();
  }

  function restoreHecanResult(
    method: Method,
    payload: Record<string, unknown>,
    result: NonNullable<ResultPageContext['initialResult']>,
    data: MultiHecanData,
  ) {
    const sourcePrompts = payload.hecanSourcePrompts as Partial<Record<HecanSystemId, unknown>> | undefined;
    state.latestHecanComputedMap = Object.fromEntries(data.computedSystems.map((id) => [id, {
      systemId: id,
      payload: {},
      result: {
        data: data.charts[id],
        ...(typeof sourcePrompts?.[id] === 'string' ? { prompt: { text: sourcePrompts[id] } } : {}),
      },
    }]));
    state.latestHecanOmitted = data.omitted;
    renderHecanResult(method, payload, result, data);
  }

  async function renderCompatOverview(
    method: Method,
    payload: Record<string, unknown>,
    result: NonNullable<ResultPageContext['initialResult']> & { data: MultiCompatData },
    token: number,
    questionDraft = state.questionDraft.trim(),
  ) {
    const { renderCompatOverviewBoard } = await import('../../web-boards/compat-overview-board');
    if (token !== state.computeToken) return;
    renderCompatOverviewBoard(board.boardContainer, result.data, {
      onToggleSystems: (systems) => {
        if (state.disposed || !state.isCompatOverviewMode() || !state.currentCtx) return;
        options.onActiveMethodChange?.(state.currentCtx.activeMethod);
        state.selectedCompatSystems = saveCompatSystems(systems);
        cancelCalculation();
        beginCompatOverviewRecalculation();
        state.compatToggleTimer = window.setTimeout(() => void loadAndRenderActiveTab(), 80);
      },
      onRetrySystem: (systemId) => {
        if (state.compatToggleTimer !== undefined || board.boardContainer.getAttribute('aria-busy') === 'true') return;
        const sameSystems = state.selectedCompatSystems.length === result.data.selectedSystems.length &&
          state.selectedCompatSystems.every((id) => result.data.selectedSystems.includes(id));
        void loadAndRenderActiveTab(sameSystems ? { systemId, previous: result.data } : undefined);
      },
      onOpenSystemTab: (sysId) => {
        if (!state.currentCtx) return;
        state.compatViewMode = 'single';
        state.currentCtx.activeMethod = sysId;
        options.onActiveMethodChange?.(sysId);
        tabs.renderTabsBar();
        layout.syncLayoutAndMode();
        prompt.syncGuideState();
        prompt.syncContextExtractBar();
        void loadAndRenderActiveTab();
      },
    });
    previousCompat = undefined;
    invalidateResult(true);
    hasCompatOverviewBoard = true;
    const display = prompt.syncResultPromptDisplay(method, payload, result, questionDraft);
    state.lastHasBoard = true;
    board.loadingBanner.hidden = true;
    board.loadingBanner.removeAttribute('aria-busy');
    board.applyChartViewMode(method);
    options.onActiveResultChange?.(method, payload, { ...display, followUps: state.latestFollowUps }, state.getResultViewState());
  }

  return {
    cancelCalculation,
    loadAndRenderActiveTab,
    waitForReplacementCalculation,
    invalidateResult,
    renderCompatOverview,
    restoreHecanResult,
    renderResultToPanes,
  };
}

export type ResultCalculation = ReturnType<typeof createResultCalculation>;
