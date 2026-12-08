import { onStorageChange } from '../../../web/browser-storage';
import * as React from 'react';
import type { Method } from '../../../method-meta';
import { toast } from '../../../components/ui/toast';
import { getPersonalCaseById, isSamePersonalCaseRevision, type PersonalCase } from '../../../web/workspace/cases-store';
import type { CompatibilityChartTabId, SyncYearsPreset } from '../../../web/workspace/chart-payloads';
import { saveCompatSystems, type MultiCompatData } from '../../../web/workspace/multi-compat';
import { saveHecanSystems, type HecanSystemId } from '../../../web/workspace/multi-hecan-meta';
import type { SupplementaryInfoValues } from '../../../web/workspace/supplementary-info';
import { GLOBAL_RULES_CHANGED_EVENT, loadGlobalRules } from '../../../web/web-settings';
import { isBuiltinWebAiActive, isWebAiConfigured, isWebAiEnabled } from '../../../web/web-ai';
import { resolveInitialPromptTier } from '../../../prompt/prompt-tiers';
import { getSynastryRelationshipOption, type SynastryRelationship } from '../../../systems/focus-presets';
import type { FortuneTimingMode } from '../../../router-model/fortune-timing-provider';
import {
  calculatedPersonalCase, createResultState, getResultQuestionDraft, supportsUiClassicsTier,
  type PromptDensityTier, type ResultPageContext,
  type ResultPageController, type ResultPageOptions, type ResultPublicationContext, type ResultState,
} from './result-state';
import { calculateResult, type CalculatedResult, type CompatRetry } from './calculate-result';
import { buildPromptFollowUps, stripDefaultResultQuestion, transformResultPrompt } from './result-prompt';
import { repromptResult, restoreCalculatedResult } from './result-calculation-flow';

type Snapshot = CalculatedResult['result'];
type Mode = ResultPageContext['mode'];
type Tab = Method | 'overview';

interface ResultSessionState extends ResultState {
  mode?: Mode;
  activeMethod: Method;
  board: { result: Snapshot; method: Method } | null;
  loading: boolean;
  error: string;
  promptError: boolean;
  mobileAssistantOpen: boolean;
  contextKey: number;
  readingRevision: number;
  autoStartAiToken: number;
  autoStartAiPending: boolean;
}

function createResultSession(callbacks: () => ResultPageOptions, updateView: (state: ResultSessionState) => void) {
  const state: ResultSessionState = Object.assign(createResultState(), {
    mode: undefined,
    activeMethod: 'bazi' as Method,
    board: null,
    loading: false,
    error: '',
    promptError: false,
    mobileAssistantOpen: false,
    contextKey: 0,
    readingRevision: 0,
    autoStartAiToken: 0,
    autoStartAiPending: false,
  });
  function render() {
    updateView({ ...state, currentCtx: state.currentCtx && { ...state.currentCtx } });
  }

  let owner: ResultPublicationContext | undefined;
  let active: { controller: AbortController; completion: Promise<void> } | undefined;
  let debounce: ReturnType<typeof setTimeout> | undefined;
  let compatTimer: ReturnType<typeof setTimeout> | undefined;
  let guardPersonalTab = false;
  let promptDirty = false;
  let pendingQuestionChange = false;
  let pendingAutoStartAi = false;
  let autoStartSeq = 0;
  let overviewFallback: { data: CalculatedResult; raw: string; draft: string } | undefined;

  function clearAutoStartAi() {
    pendingAutoStartAi = false;
    state.autoStartAiToken = 0;
    state.autoStartAiPending = false;
  }

  function clearQuestionTimer() {
    clearTimeout(debounce);
    debounce = undefined;
  }

  function cancel() {
    clearQuestionTimer();
    clearTimeout(compatTimer);
    compatTimer = undefined;
    active?.controller.abort();
    active = undefined;
  }

  function invalidate(keepBoard = false) {
    Object.assign(state, {
      latestPayload: {}, latestResult: null, latestRawPromptText: '', latestFollowUps: [],
      promptError: false, readingRevision: state.readingRevision + 1,
    });
    if (!keepBoard) {
      state.board = null;
      overviewFallback = undefined;
    }
    callbacks().onResultInvalidated?.(owner);
  }

  function prepare(mode?: Mode, method?: Method, nextOwner?: ResultPublicationContext) {
    cancel();
    owner = nextOwner;
    const autoAi = Boolean(nextOwner?.autoStartAi && isWebAiEnabled() && isWebAiConfigured());
    pendingAutoStartAi = autoAi;
    Object.assign(state, {
      currentCtx: null, mode, activeMethod: method ?? 'bazi', loading: Boolean(mode), error: '',
      latestHecanComputedMap: {}, latestHecanOmitted: [], contextKey: state.contextKey + 1,
      autoStartAiToken: 0, autoStartAiPending: autoAi,
    });
    guardPersonalTab = false;
    promptDirty = false;
    pendingQuestionChange = false;
    invalidate();
    setMobileAssistantOpen(autoAi);
  }

  function publish(
    method: Method, { payload, result, hecan }: CalculatedResult, draft: string,
    opts: { preserveBoard?: boolean; raw?: string; person?: PersonalCase } = {},
  ) {
    const raw = opts.raw ?? stripDefaultResultQuestion(result.prompt?.text ?? '');
    const text = opts.raw === undefined ? transformResultPrompt(raw, method, { ...state, questionDraft: draft })
      : result.prompt?.text ?? '';
    const display = { ...result, prompt: result.prompt && { text } };
    const publishedPayload = opts.person ? { ...payload, [calculatedPersonalCase]: opts.person } : payload;
    const followUps = text ? buildPromptFollowUps(method, result, state.compatRelationship, state.flowCurrentYear) : [];
    // A case switch can fail during its storage commit. Keep the new display private until accepted.
    const operation = active;
    const accepted = callbacks().onActiveResultChange?.(
      method, publishedPayload, { ...display, followUps }, state.getResultViewState(), owner,
    );
    if (accepted === false || active !== operation) return;

    if (hecan) {
      state.latestHecanComputedMap = hecan.computedMap;
      state.latestHecanOmitted = hecan.omitted;
      state.latestHecanIncludeClassics = state.includeClassics;
    }
    if (state.latestResult?.prompt?.text !== text) state.readingRevision++;
    Object.assign(state, {
      latestRawPromptText: raw, latestResult: display, latestPayload: publishedPayload, latestFollowUps: followUps,
      lastAppliedQuestion: draft, promptError: false, loading: false,
    });
    if (state.currentCtx && typeof payload.question === 'string' && getResultQuestionDraft(state) !== undefined) {
      state.currentCtx.question = payload.question;
    }
    if (!opts.preserveBoard) state.board = { result, method };
    promptDirty = false;
    overviewFallback = undefined;
    if (pendingAutoStartAi && text.trim()) {
      pendingAutoStartAi = false;
      state.autoStartAiPending = false;
      state.autoStartAiToken = ++autoStartSeq;
    } else if (state.autoStartAiPending) {
      state.autoStartAiPending = false;
    }
    render();
  }

  function run(
    work: (signal: AbortSignal) => Promise<void>,
  ): Promise<void> {
    cancel();
    const controller = new AbortController();
    // Let the caller update the visible state before work starts, even for a cached chart.
    const operation = { controller, completion: Promise.resolve().then(() => {
      controller.signal.throwIfAborted();
      return work(controller.signal);
    }).catch((error: unknown) => {
      if (controller.signal.aborted) return;
      clearAutoStartAi();
      state.error = error instanceof Error && /[\u3400-\u9fff]/.test(error.message)
        ? error.message : '盘面加载失败，请核对出生资料后重试。';
      if (overviewFallback) {
        const { data, raw, draft } = overviewFallback;
        publish(state.activeMethod, data, draft, { preserveBoard: true, raw });
      }
      state.loading = false;
      render();
    }).finally(() => {
      if (active === operation) active = undefined;
    }) };
    active = operation;
    return operation.completion;
  }

  function canPublish(signal: AbortSignal) {
    return !signal.aborted && owner?.canPublishResult?.() !== false;
  }

  function startLoading(keepBoard: boolean) {
    if (keepBoard && state.latestResult) {
      overviewFallback = {
        data: { payload: state.latestPayload, result: state.latestResult },
        raw: state.latestRawPromptText, draft: state.lastAppliedQuestion,
      };
    }
    invalidate(keepBoard);
    state.error = '';
    state.loading = true;
    render();
  }

  function calculate(retry?: CompatRetry, { keepReady = false, initial }: {
    keepReady?: boolean; initial?: CalculatedResult;
  } = {}) {
    const ctx = state.currentCtx;
    if (!ctx) return Promise.resolve();
    if (!keepReady) startLoading(state.isCompatOverviewMode() && Boolean(
      state.board && (state.board.result.data as MultiCompatData | undefined)?.kind === 'multi-compat',
    ));
    const method = ctx.activeMethod;
    return run(async (signal) => {
      while (!signal.aborted) {
        let person = ctx.person;
        const checkRevision = guardPersonalTab && person && owner?.canPublishResult?.() === undefined;
        if (checkRevision && person) {
          const latest = getPersonalCaseById(person.id);
          if (!latest) throw new Error('此档案已删除，请重新选择命主。');
          person = ctx.person = latest;
        }
        const draft = state.questionDraft.trim();
        const version = state.promptOptionsVersion;
        const previousQuestion = overviewFallback?.data.payload.question;
        const question = retry && typeof previousQuestion === 'string' ? previousQuestion : state.buildComposedQuestion(method);
        let data: CalculatedResult;
        try {
          data = initial ?? await calculateResult(state, ctx, question, signal, retry);
        } catch (error) {
          if (!keepReady || signal.aborted) throw error;
          markPromptError();
          return;
        }
        initial = undefined;
        if (!canPublish(signal)) return;
        if (checkRevision && !isSamePersonalCaseRevision(getPersonalCaseById(person?.id), person)) continue;
        const nextDraft = state.questionDraft.trim();
        if (draft !== nextDraft || version !== state.promptOptionsVersion || pendingQuestionChange) {
          pendingQuestionChange = false;
          if (ctx.mode !== 'divination') continue;
          const question = nextDraft === '' && draft ? '' : state.buildComposedQuestion(method);
          let failed = false;
          try {
            data = await repromptResult(state, data.result, data.payload, method, question, nextDraft, signal, data.hecan);
          } catch {
            failed = true;
          }
          if (!canPublish(signal)) return;
          if (state.questionDraft.trim() !== nextDraft || version !== state.promptOptionsVersion) {
            initial = data;
            pendingQuestionChange = true;
            continue;
          }
          if (failed) {
            promptDirty = true;
            Object.assign(state, {
              board: { result: data.result, method }, loading: false, latestResult: data.result, latestPayload: data.payload,
            });
            markPromptError();
            return;
          }
        }
        publish(method, data, nextDraft, { person: checkRevision ? person : undefined });
        return;
      }
    });
  }

  async function openWithContext(ctx: ResultPublicationContext) {
    prepare(ctx.mode, ctx.activeMethod, ctx);
    await calculate(undefined, { initial: restoreCalculatedResult(state, ctx) });
    // Tab and rules changes can replace work while this context still owns the result.
    while (owner === ctx && active) await active.completion;
  }

  function selectTab(tab: Tab) {
    const ctx = state.currentCtx;
    if (!ctx || (state.isCompatOverviewMode() ? tab === 'overview' : tab === ctx.activeMethod)) return;
    if (ctx.mode === 'personal' && ctx.person && !ctx.person.isTemporary && ctx.person.id !== 'temporary') {
      if (!getPersonalCaseById(ctx.person.id)) {
        toast.error('此档案已删除，请重新选择命主。');
        return;
      }
      guardPersonalTab = true;
    }
    state.compatViewMode = tab === 'overview' ? 'overview' : 'single';
    if (tab !== 'overview') state.activeMethod = ctx.activeMethod = tab;
    if (!supportsUiClassicsTier(ctx.activeMethod) && state.promptDensityTier === 'deep') state.promptDensityTier = 'standard';
    clearAutoStartAi();
    callbacks().onActiveMethodChange?.(ctx.activeMethod, owner);
    void calculate();
  }

  function setMobileAssistantOpen(open: boolean) {
    state.mobileAssistantOpen = open && state.activeMethod !== 'minglu' && !state.isPersonalHecanMode();
    callbacks().onMobileAssistantToggle?.(state.mobileAssistantOpen);
    render();
  }

  function applyQuestion() {
    clearQuestionTimer();
    if (promptDirty || state.questionDraft.trim() !== state.lastAppliedQuestion) void refreshPrompt();
  }

  function markPromptError() {
    state.promptError = true;
    render();
  }

  function refreshPrompt() {
    clearQuestionTimer();
    clearAutoStartAi();
    const ctx = state.currentCtx;
    if (!ctx) return Promise.resolve();
    const method = ctx.activeMethod;
    const chart = state.latestResult;
    const draft = state.questionDraft.trim();
    if (state.isCompatOverviewMode()) return calculate(undefined, { keepReady: Boolean(chart) });
    if (!chart) {
      pendingQuestionChange = true;
      return Promise.resolve();
    }
    if (method === 'minglu' || !chart.data ||
        (state.isPersonalHecanMode(method) && state.latestHecanIncludeClassics !== state.includeClassics)) {
      if (ctx.mode !== 'divination') return calculate(undefined, { keepReady: true });
      markPromptError();
      return Promise.resolve();
    }
    const question = state.buildComposedQuestion(method);
    return run(async (signal) => {
      const payload = state.latestPayload;
      const isCurrent = () => canPublish(signal) && state.questionDraft.trim() === draft;
      try {
        const data = await repromptResult(state, chart, payload, method, question, draft, signal);
        if (isCurrent()) publish(method, data, draft, { preserveBoard: true });
      } catch {
        if (isCurrent()) markPromptError();
      }
    });
  }

  const controller: ResultPageController = {
    dispose: cancel,
    prepareForTransition: prepare,
    openWithContext,
    async refreshForActiveCase(person) {
      if (state.currentCtx?.mode !== 'personal') return;
      state.currentCtx.person = person;
      await calculate();
    },
    getResultViewState: state.getResultViewState,
    isMobileAssistantOpen: () => state.mobileAssistantOpen,
    setMobileAssistantOpen,
  };

  function changePromptDraft(update: Partial<Pick<ResultState, 'questionDraft' | 'supplementary'>>, apply = false) {
    if (Object.keys(update).length) {
      Object.assign(state, update);
      promptDirty = true;
      render();
    }
    if (apply) return applyQuestion();
    clearQuestionTimer();
    debounce = setTimeout(applyQuestion, 320);
  }

  function updateCalculation<K extends 'selectedFlowYear' | 'selectedSyncYearsPreset' | 'selectedHecanSystems'>(key: K, value: ResultSessionState[K]) {
    clearAutoStartAi();
    state[key] = value;
    void calculate();
  }

  return {
    state, controller, selectTab, applyQuestion, refreshPrompt,
    consumeAutoStartAi(token: number) {
      if (state.autoStartAiToken === token) state.autoStartAiToken = 0;
    },
    setQuestion(text: string, apply = false) {
      changePromptDraft(text === state.questionDraft ? {} : { questionDraft: text }, apply);
    },
    setSupplementary(update: React.SetStateAction<SupplementaryInfoValues>) {
      const supplementary = typeof update === 'function' ? update(state.supplementary) : update;
      changePromptDraft({ supplementary });
    },
    setRelationship(relationship: SynastryRelationship) {
      if (state.compatRelationship === relationship) return;
      clearAutoStartAi();
      state.compatRelationship = relationship;
      if (!getSynastryRelationshipOption(relationship).stageOptions.some(({ value }) => value === state.supplementary.lifeStageContext)) {
        state.supplementary = { ...state.supplementary, lifeStageContext: '' };
      }
      void calculate();
    },
    setTier(tier: PromptDensityTier) {
      if (state.promptDensityTier === tier) return;
      clearAutoStartAi();
      const refreshClassics = state.includeClassics !== (tier === 'deep');
      state.includeClassics = tier === 'deep';
      state.promptDensityTier = tier;
      state.promptOptionsVersion++;
      render();
      if (!refreshClassics && state.latestResult && !promptDirty && !active) {
        const raw = state.latestRawPromptText;
        const text = transformResultPrompt(raw, state.activeMethod, state);
        publish(state.activeMethod, { payload: state.latestPayload, result: { ...state.latestResult, prompt: { text } } },
          state.lastAppliedQuestion, { preserveBoard: true, raw });
      } else {
        void refreshPrompt();
      }
    },
    setTiming(mode: FortuneTimingMode) {
      clearAutoStartAi();
      state.selectedTimingMode = mode;
      state.promptOptionsVersion++;
      render();
      void refreshPrompt();
    },
    setFlowYear(year: number | null) {
      if (year === state.selectedFlowYear) return;
      updateCalculation('selectedFlowYear', year);
    },
    setSyncYears(preset: SyncYearsPreset) {
      updateCalculation('selectedSyncYearsPreset', preset);
    },
    setHecanSystems(ids: HecanSystemId[]) {
      updateCalculation('selectedHecanSystems', saveHecanSystems(ids));
    },
    setCompatSystems(ids: CompatibilityChartTabId[]) {
      if (!state.currentCtx || !state.isCompatOverviewMode()) return;
      clearAutoStartAi();
      callbacks().onActiveMethodChange?.(state.activeMethod, owner);
      state.selectedCompatSystems = saveCompatSystems(ids);
      cancel();
      startLoading(Boolean(state.board));
      compatTimer = setTimeout(() => { void calculate(); }, 80);
    },
    retryCompatSystem(systemId: CompatibilityChartTabId, previous: MultiCompatData) {
      if (state.loading || !state.isCompatOverviewMode()) return;
      const sameSystems = state.selectedCompatSystems.length === previous.selectedSystems.length &&
        state.selectedCompatSystems.every((id) => previous.selectedSystems.includes(id));
      void calculate(sameSystems ? { systemId, previous } : undefined);
    },
    syncRules(visible: boolean) {
      const rules = loadGlobalRules().prompt;
      state.includeClassics = rules.includeClassics;
      state.selectedTimingMode = rules.timingMode;
      state.promptDensityTier = resolveInitialPromptTier(
        rules,
        supportsUiClassicsTier(state.activeMethod),
        isBuiltinWebAiActive(),
      );
      state.promptOptionsVersion++;
      if (visible && state.currentCtx && state.currentCtx.mode !== 'divination') void calculate();
      else render();
    },
  };
}

export type ResultSession = ReturnType<typeof createResultSession>;

export function useResultCalculation(callbacks: React.RefObject<ResultPageOptions>, visible: boolean) {
  const [view, setView] = React.useState<ResultSessionState>();
  const [session] = React.useState(() => createResultSession(() => callbacks.current, setView));
  React.useLayoutEffect(() => () => session.controller.dispose(), [session]);
  React.useEffect(() => {
    const sync = () => session.syncRules(visible);
    return onStorageChange(false, [GLOBAL_RULES_CHANGED_EVENT], sync);
  }, [session, visible]);
  return React.useMemo(() => ({ ...session, state: view ?? session.state }), [session, view]);
}
