import * as React from 'react';
import { toast } from '../../../components/ui/toast';
import { resolveInitialPromptTier } from '../../../prompt/prompt-tiers';
import type { FortuneTimingMode } from '../../../router-model/fortune-timing-provider';
import { getSynastryRelationshipOption, type SynastryRelationship } from '../../../systems/focus-presets';
import { onStorageChange } from '../../../web/browser-storage';
import { isBuiltinWebAiActive } from '../../../web/web-ai-core';
import { GLOBAL_RULES_CHANGED_EVENT, loadGlobalRules } from '../../../web/web-settings';
import { getPersonalCaseById, type PersonalCase } from '../../../web/workspace/cases-store';
import type { CompatibilityChartTabId, SyncYearsPreset } from '../../../web/workspace/chart-payloads';
import { saveCompatSystems, type MultiCompatData } from '../../../web/workspace/multi-compat';
import { saveHecanSystems, type HecanSystemId } from '../../../web/workspace/multi-hecan-meta';
import type { SupplementaryInfoValues } from '../../../web/workspace/supplementary-info';
import type { ResultAdvancedOptions } from './result-advanced-options';
import type { CompatRetry } from './calculate-result';
import { restoreCalculatedResult } from './result-calculation-flow';
import { transformResultPrompt } from './result-prompt';
import {
  executeResultCalculation,
  refreshResultPrompt,
  startResultLoading,
  type ResultSessionActionContext,
} from './result-session-actions';
import {
  cancelResultOperations,
  clearAutoStartAi,
  clearQuestionTimer,
  createInitialResultSessionState,
  createResultSessionRuntime,
  prepareResultTransition,
  publishResultSnapshot,
  type ResultMode,
  type ResultSessionState,
  type ResultTab,
} from './result-session-runtime';
import {
  supportsUiClassicsTier,
  type PromptDensityTier,
  type ResultPageController,
  type ResultPageOptions,
  type ResultPublicationContext,
  type ResultState,
} from './result-state';

function createResultSession(callbacks: () => ResultPageOptions, updateView: (state: ResultSessionState) => void) {
  const state = createInitialResultSessionState();
  const rt = createResultSessionRuntime();
  const render = () => updateView({ ...state, currentCtx: state.currentCtx && { ...state.currentCtx } });
  const markPromptError = () => {
    state.promptError = true;
    render();
  };
  const actionCtx: ResultSessionActionContext = { state, rt, callbacks, render, markPromptError };
  const calculate = (retry?: CompatRetry, opts?: Parameters<typeof executeResultCalculation>[2]) =>
    executeResultCalculation(actionCtx, retry, opts);
  const refreshPrompt = () => refreshResultPrompt(actionCtx);

  function setMobileAssistantOpen(open: boolean) {
    state.mobileAssistantOpen = open && state.activeMethod !== 'minglu' && !state.isPersonalHecanMode();
    callbacks().onMobileAssistantToggle?.(state.mobileAssistantOpen);
    render();
  }

  const prepare = (mode?: ResultMode, method?: ResultSessionState['activeMethod'], nextOwner?: ResultPublicationContext) =>
    prepareResultTransition(state, rt, callbacks, setMobileAssistantOpen, mode, method, nextOwner);

  function applyQuestion() {
    clearQuestionTimer(rt);
    if (rt.promptDirty || state.questionDraft.trim() !== state.lastAppliedQuestion) void refreshPrompt();
  }

  function changePromptDraft(update: Partial<Pick<ResultState, 'questionDraft' | 'supplementary'>>, apply = false) {
    if (Object.keys(update).length) {
      if (state.currentCtx?.mode === 'divination' && update.questionDraft !== undefined
          && update.questionDraft.trim() !== state.questionDraft.trim()
          && (state.supplementary.gender || state.supplementary.birthDate || state.supplementary.birthYear)) {
        state.supplementary = { ...state.supplementary, pendingBackground: true };
      }
      Object.assign(state, update);
      rt.promptDirty = true;
      render();
    }
    if (apply) return applyQuestion();
    clearQuestionTimer(rt);
    rt.debounce = setTimeout(applyQuestion, 320);
  }

  function updateCalculation<K extends 'selectedFlowYear' | 'selectedSyncYearsPreset' | 'selectedHecanSystems' | 'advancedOptions'>(
    key: K,
    value: ResultSessionState[K],
  ) {
    clearAutoStartAi(state, rt);
    state[key] = value;
    void calculate();
  }

  const controller: ResultPageController = {
    dispose: () => cancelResultOperations(rt),
    prepareForTransition: prepare,
    async openWithContext(ctx: ResultPublicationContext) {
      prepare(ctx.mode, ctx.activeMethod, ctx);
      await calculate(undefined, { initial: restoreCalculatedResult(state, ctx) });
      // Tab and rules changes can replace work while this context still owns the result.
      while (rt.owner === ctx && rt.active) await rt.active.completion;
    },
    async refreshForActiveCase(person: PersonalCase) {
      if (state.currentCtx?.mode !== 'personal') return;
      state.currentCtx.person = person;
      await calculate();
    },
    getResultViewState: state.getResultViewState,
    isMobileAssistantOpen: () => state.mobileAssistantOpen,
    setMobileAssistantOpen,
  };

  return {
    state,
    controller,
    applyQuestion,
    refreshPrompt,
    selectTab(tab: ResultTab) {
      const ctx = state.currentCtx;
      if (!ctx || (state.isCompatOverviewMode() ? tab === 'overview' : tab === ctx.activeMethod)) return;
      if (ctx.mode === 'personal' && ctx.person && !ctx.person.isTemporary && ctx.person.id !== 'temporary') {
        if (!getPersonalCaseById(ctx.person.id)) {
          toast.error('此档案已删除，请重新选择命主。');
          return;
        }
        rt.guardPersonalTab = true;
      }
      state.compatViewMode = tab === 'overview' ? 'overview' : 'single';
      if (tab !== 'overview') state.activeMethod = ctx.activeMethod = tab;
      if (!supportsUiClassicsTier(ctx.activeMethod) && state.promptDensityTier === 'deep') state.promptDensityTier = 'standard';
      clearAutoStartAi(state, rt);
      callbacks().onActiveMethodChange?.(ctx.activeMethod, rt.owner);
      void calculate();
    },
    consumeAutoStartAi(token: number) {
      if (state.autoStartAiToken === token) state.autoStartAiToken = 0;
    },
    setQuestion: (text: string, apply = false) =>
      changePromptDraft(text === state.questionDraft ? {} : { questionDraft: text }, apply),
    setSupplementary(update: React.SetStateAction<SupplementaryInfoValues>) {
      changePromptDraft({ supplementary: typeof update === 'function' ? update(state.supplementary) : update });
    },
    setRelationship(relationship: SynastryRelationship) {
      if (state.compatRelationship === relationship) return;
      clearAutoStartAi(state, rt);
      state.compatRelationship = relationship;
      if (!getSynastryRelationshipOption(relationship).stageOptions.some(({ value }) => value === state.supplementary.lifeStageContext)) {
        state.supplementary = { ...state.supplementary, lifeStageContext: '' };
      }
      void calculate();
    },
    setTier(tier: PromptDensityTier) {
      if (state.promptDensityTier === tier) return;
      clearAutoStartAi(state, rt);
      const refreshClassics = state.includeClassics !== (tier === 'deep');
      state.includeClassics = tier === 'deep';
      state.promptDensityTier = tier;
      state.promptOptionsVersion++;
      render();
      if (!refreshClassics && state.latestResult && !rt.promptDirty && !rt.active) {
        const raw = state.latestRawPromptText;
        const text = transformResultPrompt(raw, state.activeMethod, state);
        publishResultSnapshot(
          state, rt, callbacks, render, state.activeMethod,
          { payload: state.latestPayload, result: { ...state.latestResult, prompt: { text } } },
          state.lastAppliedQuestion, { preserveBoard: true, raw },
        );
      } else {
        void refreshPrompt();
      }
    },
    setTiming(mode: FortuneTimingMode) {
      clearAutoStartAi(state, rt);
      state.selectedTimingMode = mode;
      state.promptOptionsVersion++;
      render();
      void refreshPrompt();
    },
    setReadingSchools(options: NonNullable<ResultState['schoolOverride']>) {
      if (state.currentCtx?.mode !== 'divination' || !state.latestResult?.data) return;
      clearAutoStartAi(state, rt);
      state.schoolOverride = options;
      state.promptOptionsVersion++;
      render();
      void refreshPrompt();
    },
    setOutputLanguage(outputLanguage: string) {
      if (state.selectedOutputLanguage === outputLanguage) return;
      clearAutoStartAi(state, rt);
      state.selectedOutputLanguage = outputLanguage;
      state.promptOptionsVersion++;
      render();
      void refreshPrompt();
    },
    setFlowYear(year: number | null) {
      if (year !== state.selectedFlowYear || state.referenceTime) {
        state.referenceTime = '';
        updateCalculation('selectedFlowYear', year);
      }
    },
    setFlowDate(date: string | null) {
      const nextRef = date ? `${date}T12:00:00+08:00` : '';
      const nextYear = date ? Number(date.slice(0, 4)) : state.selectedFlowYear;
      if (nextRef === state.referenceTime && nextYear === state.selectedFlowYear) return;
      state.referenceTime = nextRef;
      updateCalculation('selectedFlowYear', nextYear);
    },
    setSyncYears: (preset: SyncYearsPreset) => updateCalculation('selectedSyncYearsPreset', preset),
    setAdvancedOptions(update: React.SetStateAction<ResultAdvancedOptions>) {
      const next = typeof update === 'function' ? update(state.advancedOptions) : update;
      updateCalculation('advancedOptions', next);
    },
    setHecanSystems: (ids: HecanSystemId[]) => updateCalculation('selectedHecanSystems', saveHecanSystems(ids)),
    setCompatSystems(ids: CompatibilityChartTabId[]) {
      if (!state.currentCtx || !state.isCompatOverviewMode()) return;
      clearAutoStartAi(state, rt);
      callbacks().onActiveMethodChange?.(state.activeMethod, rt.owner);
      state.selectedCompatSystems = saveCompatSystems(ids);
      cancelResultOperations(rt);
      startResultLoading(state, rt, callbacks, render, Boolean(state.board));
      rt.compatTimer = setTimeout(() => { void calculate(); }, 80);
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
      state.selectedOutputLanguage = rules.outputLanguage;
      state.promptDensityTier = resolveInitialPromptTier(
        rules, supportsUiClassicsTier(state.activeMethod), isBuiltinWebAiActive(),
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
