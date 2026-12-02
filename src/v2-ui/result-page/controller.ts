import { methodLabels, type Method } from '../../method-meta';
import { clearVisualBoard } from '../../web-boards';
import { destroyBoardModal } from '../../web-boards/dom';
import { GLOBAL_RULES_CHANGED_EVENT, loadGlobalRules } from '../../web-settings';
import { isSynastryRelationship } from '../../systems/focus-presets';
import { parseQuestionContext } from '../../systems/question-context';
import { setTransientFortuneTimingMode } from '../../router-model/fortune-scope';
import { getActiveCaseId, getPersonalCaseById, type PersonalCase } from '../cases-store';
import { resultInputKey } from '../result-cache';
import { closeActiveCustomSelect } from '../custom-select';
import { DEFAULT_SUPPLEMENTARY_VALUES } from '../supplementary-info';
import { normalizeCompatSystems, readSavedCompatSystems, restoreMultiCompatData } from '../multi-compat';
import { inferCompatibilityFlowFromQuestion } from '../chart-payloads';
import { HECAN_SYSTEM_MAP, readSavedHecanSystems, normalizeHecanSystems, type MultiHecanData } from '../multi-hecan-meta';
import { DEFAULT_RESULT_QUESTIONS, createResultState, supportsUiClassicsTier, type ResultFallbackQuestion, type ResultPageController, type ResultPageContext, type ResultPageOptions } from './state';
import { createResultBoard } from './board';
import { createResultPrompt } from './prompt';
import { createResultLayout } from './layout';
import { createResultTabs } from './tabs';
import { buildResultPageInputKey, createResultCalculation, supportsResultTimingMode } from './calculation';

export function restoreHecanSnapshot(data: unknown): MultiHecanData | undefined {
  if (!data || typeof data !== 'object') return;
  const value = data as MultiHecanData;
  if (value.kind !== 'multi-hecan' || !Array.isArray(value.selectedSystems) || !value.selectedSystems.length ||
      !value.selectedSystems.every((id) => HECAN_SYSTEM_MAP.has(id)) ||
      !Array.isArray(value.computedSystems) ||
      !value.charts || typeof value.charts !== 'object' ||
      !value.computedSystems.every((id) => value.selectedSystems.includes(id) && Object.hasOwn(value.charts, id)) ||
      !Array.isArray(value.omitted) ||
      !value.omitted.every((entry) => entry && typeof entry.id === 'string' && typeof entry.reason === 'string')) return;
  return value;
}

export function createResultController(
  options: ResultPageOptions & { onResultInvalidated?: (owner?: ResultPageContext) => void },
  getFallbackQuestion: ResultFallbackQuestion,
): ResultPageController {
  const state = createResultState(getFallbackQuestion);
  const { onActiveResultChange, onActiveMethodChange, onResultInvalidated } = options;
  let contextOwner: ResultPageContext | undefined;
  options = {
    ...options,
    onActiveMethodChange: (method) => {
      if (!supportsResultTimingMode(method)) setTransientFortuneTimingMode(undefined);
      onActiveMethodChange?.(method, contextOwner);
    },
    onActiveResultChange: (method, payload, result, view) => {
      if (state.currentCtx) onActiveResultChange?.(method, payload, result, view, contextOwner);
    },
    onResultInvalidated: () => onResultInvalidated?.(contextOwner),
  };
  const loadAndRenderActiveTab = (): Promise<void> => calculation.loadAndRenderActiveTab();
  const board = createResultBoard(options, state, loadAndRenderActiveTab);
  const prompt = createResultPrompt(options, state, board, loadAndRenderActiveTab);
  const layout = createResultLayout(options, state, board, prompt);
  const tabs = createResultTabs(options, state, layout, prompt, loadAndRenderActiveTab);
  const calculation = createResultCalculation(options, state, board, prompt, layout, tabs);

  function prepareForTransition(
    mode?: 'personal' | 'compatibility' | 'divination',
    method?: Method,
    nextOwner?: ResultPageContext,
  ) {
    if (state.disposed) return;
    setTransientFortuneTimingMode(undefined);
    prompt.cancelPendingWork();
    calculation.cancelCalculation();
    destroyBoardModal(options.container);
    state.currentCtx = null;
    contextOwner = nextOwner;
    calculation.invalidateResult();
    board.birthCompletenessBanner.hidden = true;
    if (board.birthCompletenessBanner.style) board.birthCompletenessBanner.style.display = 'none';
    if (!mode) {
      board.loadingBanner.hidden = true;
      board.loadingBanner.removeAttribute('aria-busy');
      return;
    }

    if (mode === 'divination') {
      layout.chartShell.hidden = true;
      layout.divinationPageWrap.hidden = false;
      if (!layout.divinationBoardBodySlot.contains(board.chartGridSingle)) {
        layout.divinationBoardBodySlot.appendChild(board.chartGridSingle);
      }
      if (method) {
        layout.divinationPanelTitle.textContent = (methodLabels[method] ?? '占卜结果')
          .replace(/（(?:基础)?预览）/g, '')
          .replace('住宅风水', '阳宅风水');
      }
    } else if (mode === 'personal' || mode === 'compatibility') {
      layout.chartShell.hidden = false;
      layout.divinationPageWrap.hidden = true;
      if (!layout.chartResultSection.contains(board.chartGridSingle)) {
        layout.chartResultSection.appendChild(board.chartGridSingle);
      }
    }

    const label = method
      ? `正在排盘「${(methodLabels[method] ?? method).replace(/（(?:基础)?预览）/g, '')}」`
      : '正在排盘计算';
    board.showLoadingSkeleton(label);
  }

  async function openWithContext(ctx: ResultPageContext) {
    if (state.disposed) return;
    prepareForTransition(ctx.mode, ctx.activeMethod, ctx);
    const context = { ...ctx };
    state.currentCtx = context;
    const initialData = ctx.initialResult?.data as { kind?: unknown; selectedSystems?: unknown } | undefined;
    const storedView = ctx.viewState?.compatibilityView;
    const isOverviewSnapshot = ctx.mode === 'compatibility' &&
      (initialData?.kind === 'multi-compat' || storedView === 'overview');
    const restoredOverview = isOverviewSnapshot && typeof ctx.initialResult?.prompt?.text === 'string'
      ? restoreMultiCompatData(initialData, ctx.person, ctx.partner) : undefined;
    state.compatViewMode = !isOverviewSnapshot && ctx.mode === 'compatibility' &&
      (storedView === 'single' || ctx.initialResult) ? 'single' : 'overview';
    if (ctx.mode === 'compatibility') {
      const savedSystems = restoredOverview?.selectedSystems ?? ctx.viewState?.selectedCompatSystems ??
        ctx.initialPayload?.selectedSystems ?? (isOverviewSnapshot ? initialData?.selectedSystems : undefined);
      state.selectedCompatSystems = Array.isArray(savedSystems)
        ? normalizeCompatSystems(savedSystems)
        : readSavedCompatSystems();
    }
    const isHecan = state.isPersonalHecanMode();
    const hecan = isHecan ? restoreHecanSnapshot(initialData) : undefined;
    if (isHecan) {
      const savedSystems = hecan?.selectedSystems ?? ctx.initialPayload?.selectedSystems ?? initialData?.selectedSystems;
      state.selectedHecanSystems = Array.isArray(savedSystems) ? normalizeHecanSystems(savedSystems) : readSavedHecanSystems();
    }
    const storedYear = ctx.viewState?.flowYear;
    state.selectedFlowYear = null;
    if (typeof storedYear === 'number' && Number.isInteger(storedYear) && storedYear >= 1900 && storedYear <= 2100) {
      state.selectedFlowYear = storedYear;
    } else if (!ctx.viewState && ctx.mode === 'compatibility') {
      state.selectedFlowYear = inferCompatibilityFlowFromQuestion(ctx.question ?? '').flowYear;
    }
    const storedPreset = ctx.viewState?.syncYearsPreset;
    state.selectedSyncYearsPreset = storedPreset && ['none', 'next3', 'next5', 'around5', 'next10'].includes(storedPreset)
      ? storedPreset : 'none';
    const storedReference = ctx.viewState?.referenceTime;
    state.referenceTime = typeof storedReference === 'string' && Number.isFinite(Date.parse(storedReference))
      ? storedReference : new Date(Math.floor(Date.now() / 1000) * 1000).toISOString();
    layout.resetMobileAssistant();
    state.supplementary = { ...DEFAULT_SUPPLEMENTARY_VALUES };
    prompt.guideDrawerOpen = false;
    const initialPromptOpts = ctx.initialPayload?.prompt as
      | { includeClassics?: boolean; liuyaoTemplate?: string; liurenTemplate?: string }
      | undefined;
    const savedPromptRules = loadGlobalRules().prompt;
    state.selectedTimingMode = savedPromptRules.timingMode;
    state.includeClassics =
      typeof initialPromptOpts?.includeClassics === 'boolean'
        ? initialPromptOpts.includeClassics
        : savedPromptRules.includeClassics;
    const activeTiMethod = state.currentCtx?.activeMethod ?? 'bazi';
    const preferredTier =
      typeof initialPromptOpts?.includeClassics === 'boolean'
        ? (initialPromptOpts.includeClassics ? 'deep' : 'standard')
        : savedPromptRules.defaultTier;
    state.promptDensityTier =
      preferredTier === 'deep' && !supportsUiClassicsTier(activeTiMethod)
        ? 'standard'
        : preferredTier;
    prompt.syncPromptTierButtons();
    prompt.syncContextExtractBar();
    prompt.syncGuideState();

    const rawCtxQ =
      ctx.question?.trim() ||
      (typeof ctx.initialPayload?.question === 'string'
        ? ctx.initialPayload.question.trim()
        : '');
    const initialRelCandidate =
      ctx.compatibilityRelationship
      ?? ctx.viewState?.relationship
      ?? restoredOverview?.relationship
      ?? (typeof ctx.initialPayload?.relationship === 'string'
        ? ctx.initialPayload.relationship
        : undefined)
      ?? parseQuestionContext(rawCtxQ).synastryRelationship;
    state.compatRelationship =
      initialRelCandidate && isSynastryRelationship(initialRelCandidate)
        ? initialRelCandidate
        : 'general';
    const hydrated = state.hydrateSupplementaryFromQuestion(rawCtxQ);
    if (Object.keys(hydrated).length > 0) {
      state.supplementary = { ...state.supplementary, ...hydrated };
    }
    const activeCaseId = getActiveCaseId();
    const activeCaseForDiv = activeCaseId ? getPersonalCaseById(activeCaseId) : null;
    if (ctx.mode === 'divination' && activeCaseForDiv) {
      if (!state.supplementary.gender) {
        state.supplementary.gender =
          activeCaseForDiv.gender === 'male'
            ? '男'
            : activeCaseForDiv.gender === 'female'
              ? '女'
              : '';
      }
      if (!state.supplementary.birthYear) {
        const yNum = Number.parseInt(activeCaseForDiv.year, 10);
        if (Number.isInteger(yNum) && yNum >= 1800 && yNum <= 2200) {
          state.supplementary.birthYear = String(yNum);
        }
      }
    }
    prompt.syncContextExtractBar();
    prompt.syncGuideState();
    const cleanRawCtxQ = state.stripAppendixFromQuestion(rawCtxQ);
    state.questionDraft = cleanRawCtxQ && !DEFAULT_RESULT_QUESTIONS.has(cleanRawCtxQ) ? cleanRawCtxQ : '';
    state.lastAppliedQuestion = state.questionDraft;
    prompt.questionTextarea.value = state.questionDraft;

    tabs.renderTabsBar();
    layout.syncLayoutAndMode();
    prompt.syncGuideState();

    if (isHecan) {
      if (hecan && ctx.person && ctx.initialPayload && ctx.initialResult?.prompt?.text &&
          (!state.includeClassics || ctx.initialPayload.hecanSourcePrompts)) {
        calculation.restoreHecanResult(ctx.activeMethod, ctx.initialPayload, ctx.initialResult, hecan);
      } else {
        await calculation.loadAndRenderActiveTab();
      }
    } else if (ctx.initialResult && ctx.initialPayload && (!isOverviewSnapshot || restoredOverview)) {
      const token = ++state.computeToken;
      const guidance = loadGlobalRules().prompt;
      if (restoredOverview) {
        for (const entry of Object.values(restoredOverview.computedResults ?? {})) {
          if (!entry?.payload || !entry.result) continue;
          state.compatSystemCache.set(resultInputKey(entry.systemId, entry.payload, guidance), entry);
        }
        await calculation.renderCompatOverview(ctx.activeMethod, ctx.initialPayload, {
          ...ctx.initialResult, data: restoredOverview,
        }, token);
      } else {
        state.resultCache.set(buildResultPageInputKey(ctx.activeMethod, ctx.initialPayload, guidance, state), {
          payload: ctx.initialPayload, result: ctx.initialResult,
        });
        await calculation.renderResultToPanes(ctx.activeMethod, ctx.initialPayload, ctx.initialResult, token);
      }
    } else {
      await calculation.loadAndRenderActiveTab();
    }

    await calculation.waitForReplacementCalculation(context);
  }

  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener(GLOBAL_RULES_CHANGED_EVENT, () => {
      const nextPromptRules = loadGlobalRules().prompt;
      state.includeClassics = nextPromptRules.includeClassics;
      state.selectedTimingMode = nextPromptRules.timingMode;
      setTransientFortuneTimingMode(undefined);
      state.promptDensityTier =
        nextPromptRules.defaultTier === 'deep' && !supportsUiClassicsTier(state.currentCtx?.activeMethod ?? 'bazi')
          ? 'standard'
          : nextPromptRules.defaultTier;
      prompt.syncPromptTierButtons();
      if (!options.container.hidden && state.currentCtx && (state.currentCtx.mode === 'personal' || state.currentCtx.mode === 'compatibility')) {
        void calculation.loadAndRenderActiveTab();
      }
    }, state.listenerOptions);
  }

  async function refreshForActiveCase(person: PersonalCase) {
    if (options.container.hidden || !state.currentCtx || state.currentCtx.mode !== 'personal') return;
    state.currentCtx.person = { ...person };
    tabs.renderTabsBar();
    layout.syncLayoutAndMode();
    prompt.syncGuideState();
    await calculation.loadAndRenderActiveTab();
  }

  function dispose() {
    if (state.disposed) return;
    state.disposed = true;
    setTransientFortuneTimingMode(undefined);
    calculation.cancelCalculation();
    state.currentCtx = null;
    contextOwner = undefined;
    state.lifetime.abort();
    prompt.cancelPendingWork();
    closeActiveCustomSelect(options.container);
    layout.disposeLayout();
    destroyBoardModal(options.container);
    clearVisualBoard(board.boardContainer);
  }
  return {
    dispose,
    openWithContext,
    prepareForTransition,
    refreshForActiveCase,
    setMobileAssistantOpen: layout.setMobileAssistantOpen,
    isMobileAssistantOpen: layout.isMobileAssistantOpen,
    getResultViewState: state.getResultViewState,
  };
}
