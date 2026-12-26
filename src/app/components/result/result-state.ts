import { resolveCalculationRequest } from '../../../web/workspace/calculation-request';
import { methodLabels, type Method } from '../../../method-meta';
import {
  resolveInitialPromptTier,
  supportsClassicalReferences,
  supportsPromptClassicsTier as supportsUiClassicsTier,
  type PromptTier as PromptDensityTier,
} from '../../../prompt/prompt-tiers';
import { isBuiltinWebAiActive } from '../../../web/web-ai-core';
import { loadGlobalRules } from '../../../web/web-settings';
import { getSynastryRelationshipOption, type SynastryRelationship } from '../../../systems/focus-presets';
import { parseDivinationAppendix, querentConflict } from '../../../web/workspace/querent-background';
import { parseQuestionContext } from '../../../systems/question-context';
import type { FortuneTimingMode } from '../../../router-model/fortune-scope';
import type { CompatibilityChartTabId, SyncYearsPreset } from '../../../web/workspace/chart-payloads';
import type { HistoryResultSnapshot } from '../../../web/workspace/divination-codec';
import { readSavedCompatSystems, type CompatComputedEntry } from '../../../web/workspace/multi-compat';
import {
  readSavedHecanSystems,
  type HecanComputedEntry, type HecanOmittedEntry, type HecanSystemId,
} from '../../../web/workspace/multi-hecan-meta';
import { ResultCache } from '../../../web/workspace/result-cache';
import { DEFAULT_SUPPLEMENTARY_VALUES, formatSupplementaryAppendix, type SupplementaryInfoValues } from '../../../web/workspace/supplementary-info';
import { createDefaultResultAdvancedOptions, type ResultAdvancedOptions } from './result-advanced-options';

import type { ResultFollowUp, ResultPageContext, ResultPublicationContext, ResultViewState } from './result-contract';
export * from './result-contract';
export { hydrateResultState, restoreHecanSnapshot } from './restore-result-state';

export { supportsClassicalReferences, supportsUiClassicsTier, type PromptDensityTier };

export type ResultFallbackQuestion = (method: Method, isPersonalHecanMode: (method: Method) => boolean, isCompatOverviewMode: () => boolean) => string;

interface ResultStateData {
  currentCtx: ResultPublicationContext | null;
  includeClassics: boolean;
  promptDensityTier: PromptDensityTier;
  promptOptionsVersion: number;
  schoolOverride?: import('../../../prompt/schools').SchoolSelections;
  selectedTimingMode: FortuneTimingMode;
  selectedOutputLanguage: string;
  latestRawPromptText: string;
  latestFollowUps: ResultFollowUp[];
  compatRelationship: SynastryRelationship;
  questionDraft: string;
  lastAppliedQuestion: string;
  latestPayload: Record<string, unknown>;
  latestResult: HistoryResultSnapshot | null;
  selectedHecanSystems: HecanSystemId[];
  hecanSystemCache: ResultCache<HecanComputedEntry>;
  latestHecanComputedMap: Partial<Record<HecanSystemId, HecanComputedEntry>>;
  latestHecanOmitted: HecanOmittedEntry[];
  latestHecanIncludeClassics: boolean;
  compatViewMode: 'overview' | 'single';
  selectedCompatSystems: CompatibilityChartTabId[];
  compatSystemCache: ResultCache<CompatComputedEntry>;
  resultCache: ResultCache<{ payload: Record<string, unknown>; result: NonNullable<ResultPageContext["initialResult"]>; }>;
  referenceTime: string;
  defaultReferenceTime: string;
  selectedFlowYear: number | null;
  selectedSyncYearsPreset: SyncYearsPreset;
  flowCurrentYear: number;
  advancedOptions: ResultAdvancedOptions;
  supplementary: SupplementaryInfoValues;
}

export function getResultQuestionDraft({
  currentCtx, questionDraft, lastAppliedQuestion,
}: Pick<ResultStateData, 'currentCtx' | 'questionDraft'> & Partial<Pick<ResultStateData, 'lastAppliedQuestion'>>): string | undefined {
  const draft = questionDraft.trim();
  if (draft) return draft;
  // A blank draft can mean either a cleared question or an untouched default.
  return (lastAppliedQuestion || currentCtx?.question === '') ? '' : undefined;
}

export function createResultState(getFallback: ResultFallbackQuestion = getFallbackQuestion) {
  const promptRules = loadGlobalRules().prompt;
  const state: ResultStateData = {
    currentCtx: null,
    includeClassics: promptRules.includeClassics,
    promptDensityTier: resolveInitialPromptTier(promptRules, true, isBuiltinWebAiActive()),
    promptOptionsVersion: 0,
    selectedTimingMode: promptRules.timingMode,
    selectedOutputLanguage: promptRules.outputLanguage,
    latestRawPromptText: '',
    latestFollowUps: [],
    compatRelationship: 'general',
    questionDraft: '',
    lastAppliedQuestion: '',
    latestPayload: {},
    latestResult: null,
    selectedHecanSystems: readSavedHecanSystems(),
    hecanSystemCache: new ResultCache<HecanComputedEntry>(),
    latestHecanComputedMap: {},
    latestHecanOmitted: [],
    latestHecanIncludeClassics: promptRules.includeClassics,
    compatViewMode: 'single',
    selectedCompatSystems: readSavedCompatSystems(),
    compatSystemCache: new ResultCache<CompatComputedEntry>(),
    resultCache: new ResultCache<{
      payload: Record<string, unknown>;
      result: NonNullable<ResultPageContext['initialResult']>;
    }>(),
    referenceTime: '',
    defaultReferenceTime: '',
    selectedFlowYear: null,
    selectedSyncYearsPreset: 'none',
    flowCurrentYear: new Date().getFullYear(),
    advancedOptions: createDefaultResultAdvancedOptions(),
    supplementary: { ...DEFAULT_SUPPLEMENTARY_VALUES },
  };

  function isCompatOverviewMode(): boolean {
    return state.currentCtx?.mode === 'compatibility' && state.compatViewMode === 'overview';
  }
  function isPersonalHecanMode(method = state.currentCtx?.activeMethod): boolean {
    return state.currentCtx?.mode === 'personal' && method === 'bazi-ziwei';
  }
  function getResultViewState(): ResultViewState | undefined {
    if (state.currentCtx?.mode !== 'compatibility' && state.currentCtx?.mode !== 'personal') return undefined;
    return {
      compatibilityView: state.compatViewMode,
      flowYear: state.selectedFlowYear,
      syncYearsPreset: state.selectedSyncYearsPreset,
      referenceTime: state.referenceTime,
      timingMode: state.selectedTimingMode,
      promptDensityTier: state.promptDensityTier,
      outputLanguage: state.selectedOutputLanguage,
      ...(state.currentCtx.mode === 'compatibility' ? {
        relationship: state.compatRelationship,
        selectedCompatSystems: state.selectedCompatSystems,
      } : {}),
    };
  }

  function applyExplicitClassicsOption(
    method: Method,
    payload: Record<string, unknown>,
  ): Record<string, unknown> {
    return resolveCalculationRequest(method, payload, {
      includeClassics: state.includeClassics, outputLanguage: state.selectedOutputLanguage,
    });
  }
  const stripAppendixFromQuestion = (raw: string) => parseQuestionContext(raw).cleanQuestion;

  function hydrateSupplementaryFromQuestion(raw: string): Partial<SupplementaryInfoValues> {
    if (state.currentCtx?.mode === 'divination') return parseDivinationAppendix(raw);
    const { gender, birthYear, subjectRole, lifeStageContext, timeHorizon } = parseQuestionContext(raw);
    const roles = ['自己', '伴侣对象', '家人长辈', '子女晚辈', '职场合作方'];
    const horizons = ['近期几天', '一三个月', '半年一年', '长期走向'];
    return {
      ...(gender === '男' || gender === '女' ? { gender } : {}),
      ...(birthYear && { birthYear: String(birthYear) }),
      ...(lifeStageContext && { lifeStageContext }),
      ...(subjectRole && roles.includes(subjectRole) && { subjectRole: subjectRole as SupplementaryInfoValues['subjectRole'] }),
      ...(timeHorizon && horizons.includes(timeHorizon) && { timeHorizon: timeHorizon as SupplementaryInfoValues['timeHorizon'] }),
    };
  }

  function buildComposedQuestion(method: Method): string {
    const draft = getResultQuestionDraft(state);
    if (draft === '') return '';
    const base = draft ?? (
      stripAppendixFromQuestion(state.currentCtx?.question ?? '') ||
      getFallback(method, isPersonalHecanMode, isCompatOverviewMode)
    );
    const label = state.currentCtx?.mode === 'compatibility'
      ? getSynastryRelationshipOption(state.compatRelationship).tagLabel : undefined;
    const values = label === undefined ? state.supplementary : { ...state.supplementary, compatRelationshipLabel: label };
    const blocked = state.currentCtx?.mode === 'divination' && querentConflict(base, values);
    const suppAppendix = formatSupplementaryAppendix(blocked ? { ...values, pendingBackground: true } : values);
    if (!blocked && state.currentCtx?.mode === 'divination') {
      // 同题换派保留原题附言与非枚举对象，换题、撤销或重填资料后不复用。
      const raw = state.currentCtx.question?.trim() || String(state.currentCtx.initialPayload?.question ?? '').trim();
      if (raw && base === stripAppendixFromQuestion(raw) && suppAppendix === formatSupplementaryAppendix(parseDivinationAppendix(raw))) {
        return raw;
      }
    }
    return suppAppendix ? `${base}\n\n${suppAppendix}` : base;
  }

  return Object.assign(state, {
    isCompatOverviewMode,
    isPersonalHecanMode,
    getResultViewState,
    applyExplicitClassicsOption,
    stripAppendixFromQuestion,
    hydrateSupplementaryFromQuestion,
    buildComposedQuestion,
  });
}

export type ResultState = ReturnType<typeof createResultState>;

function getFallbackQuestion(
  method: Method,
  isPersonalHecanMode: (method: Method) => boolean,
  isCompatOverviewMode: () => boolean,
): string {
  return isPersonalHecanMode(method)
    ? '请按本次已选择并实际计算的体系分别列出盘面事实、本体系规则依据、适用范围和输入缺失；不得为不同术数自创标签映射、投票或强求共识；仅当提示词实际包含同一确切出生时刻八字×紫微的既有结构化互证条目时才可复述该配对互证与反证，否则明确“无法比较/依据不足”；给出的阶段建议应可现实核验。'
    : isCompatOverviewMode() ? '请综合分析双方关系。' : (methodLabels[method] ?? '综合排盘分析');
}
