import { asRecord } from '../../../lib/record-coerce';
import { methodLabels, type Method } from '../../../method-meta';
import { NON_CLASSICS_METHODS } from '../../../method-registry';
import { loadGlobalRules } from '../../../web/web-settings';
import { getSynastryRelationshipOption, type SynastryRelationship } from '../../../systems/focus-presets';
import { parseQuestionContext } from '../../../systems/question-context';
import type { FortuneTimingMode } from '../../../router-model/fortune-scope';
import type { CompatibilityChartTabId, SyncYearsPreset } from '../../../web/workspace/chart-payloads';
import type { HistoryResultSnapshot } from '../../../web/workspace/history-codec';
import { readSavedCompatSystems, type CompatComputedEntry } from '../../../web/workspace/multi-compat';
import {
  readSavedHecanSystems,
  type HecanComputedEntry, type HecanOmittedEntry, type HecanSystemId,
} from '../../../web/workspace/multi-hecan-meta';
import { ResultCache } from '../../../web/workspace/result-cache';
import { DEFAULT_SUPPLEMENTARY_VALUES, formatSupplementaryAppendix, type SupplementaryInfoValues } from '../../../web/workspace/supplementary-info';

import type { ResultFollowUp, ResultPageContext, ResultPublicationContext, ResultViewState } from './result-contract';
export * from './result-contract';
export { hydrateResultState, restoreHecanSnapshot } from './restore-result-state';

export function supportsClassicalReferences(method: Method): boolean {
  return !NON_CLASSICS_METHODS.has(method);
}

const METHODS_WITHOUT_CLASSICS_TIER = new Set<Method>([
  'tarot',
  'lenormand',
  'ssgw',
  'sanshan-shengbei',
  'zhuge',
  'runes',
  'ziwei-cards',
  'yapai',
]);

export function supportsUiClassicsTier(method: Method): boolean {
  return supportsClassicalReferences(method) && !METHODS_WITHOUT_CLASSICS_TIER.has(method);
}

export const NO_RESULT_QUESTION = '未指定具体问题';

export const DEFAULT_RESULT_QUESTIONS = new Set([
  NO_RESULT_QUESTION,
  '请综合解析当前盘面重点与应对建议。',
  '请解析当前时刻的即时盘象与重点提示。',
  '这件事接下来的走向如何，我当下该如何应对？',
  '请筛选近期适合办理此事的黄道吉日与吉时。',
  '这套住宅的坐向格局与居住人是否相合，布局上需要注意什么？',
  '这一年的五运六气气候节律与日常调养重点是什么？',
  '这一阶段的元会运世值年卦象与大势主线如何理解？',
  '请分析这组号码的八星磁场分布与数理吉凶。',
]);

export type PromptDensityTier = 'brief' | 'standard' | 'deep';

export type ResultFallbackQuestion = (method: Method, isPersonalHecanMode: (method: Method) => boolean, isCompatOverviewMode: () => boolean) => string;

interface ResultStateData {
  currentCtx: ResultPublicationContext | null;
  includeClassics: boolean;
  promptDensityTier: PromptDensityTier;
  promptOptionsVersion: number;
  selectedTimingMode: FortuneTimingMode;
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
  selectedFlowYear: number | null;
  selectedSyncYearsPreset: SyncYearsPreset;
  flowCurrentYear: number;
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
    promptDensityTier: promptRules.defaultTier,
    promptOptionsVersion: 0,
    selectedTimingMode: promptRules.timingMode,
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
    compatViewMode: 'overview',
    selectedCompatSystems: readSavedCompatSystems(),
    compatSystemCache: new ResultCache<CompatComputedEntry>(),
    resultCache: new ResultCache<{
      payload: Record<string, unknown>;
      result: NonNullable<ResultPageContext['initialResult']>;
    }>(),
    referenceTime: '',
    selectedFlowYear: null,
    selectedSyncYearsPreset: 'none',
    flowCurrentYear: new Date().getFullYear(),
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
    if (!supportsClassicalReferences(method)) return payload;
    return { ...payload, prompt: { ...asRecord(payload.prompt), includeClassics: state.includeClassics } };
  }
  const stripAppendixFromQuestion = (raw: string) => parseQuestionContext(raw).cleanQuestion;

  function hydrateSupplementaryFromQuestion(raw: string): Partial<SupplementaryInfoValues> {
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
    const suppAppendix = formatSupplementaryAppendix(label === undefined
      ? state.supplementary : { ...state.supplementary, compatRelationshipLabel: label });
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
