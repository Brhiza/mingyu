import type { Method } from '../../method-meta';
import { NON_CLASSICS_METHODS } from '../../method-registry';
import { loadGlobalRules } from '../../web-settings';
import { getSynastryRelationshipOption, type SynastryRelationship } from '../../systems/focus-presets';
import { parseQuestionContext } from '../../systems/question-context';
import { type FortuneTimingMode } from '../../router-model/fortune-scope';
import { type PersonalCase } from '../cases-store';
import type { HistoryResultSnapshot } from '../history-codec';
import { ResultCache } from '../result-cache';
import { DEFAULT_SUPPLEMENTARY_VALUES, formatSupplementaryAppendix, type SupplementaryInfoValues } from '../supplementary-info';
import { readSavedCompatSystems, type CompatComputedEntry } from '../multi-compat';
import { type CompatibilityChartTabId, type SyncYearsPreset } from '../chart-payloads';
import {
  HECAN_SYSTEMS, readSavedHecanSystems, type HecanComputedEntry, type HecanOmittedEntry,
  type HecanSystemId,
} from '../multi-hecan-meta';

export interface ResultViewState {
  compatibilityView: 'overview' | 'single';
  flowYear: number | null;
  syncYearsPreset: SyncYearsPreset;
  referenceTime?: string;
  relationship?: SynastryRelationship;
  selectedCompatSystems?: CompatibilityChartTabId[];
}

export interface ResultPageContext {
  mode: 'personal' | 'compatibility' | 'divination';
  activeMethod: Method;
  person?: PersonalCase;
  partner?: PersonalCase;
  compatibilityRelationship?: SynastryRelationship;
  viewState?: ResultViewState;
  recordUpdatedAt?: string;
  question?: string;
  initialPayload?: Record<string, unknown>;
  initialResult?: HistoryResultSnapshot;
}

export interface ResultPageOptions {
  container: HTMLElement;
  sharedAiPane: HTMLElement | null;
  onBackToForm: (method: Method, mode?: ResultPageContext['mode'], view?: ResultViewState) => void;
  onOpenSwitchPerson?: () => void;
  onActiveMethodChange?: (method: Method, context?: ResultPageContext) => void;
  onResultInvalidated?: () => void;
  onActiveResultChange?: (
    method: Method,
    payload: Record<string, unknown>,
    result: HistoryResultSnapshot & {
      followUps?: Array<{ label: string; question: string; reason?: string }>;
    },
    viewState?: ResultViewState,
    context?: ResultPageContext,
  ) => void;
  onMobileAssistantToggle?: (isOpen: boolean) => void;
}

export interface ResultPageController {
  dispose: () => void;
  openWithContext: (ctx: ResultPageContext) => Promise<void>;
  prepareForTransition: (mode?: 'personal' | 'compatibility' | 'divination', method?: Method) => void;
  refreshForActiveCase: (person: PersonalCase) => Promise<void>;
  setMobileAssistantOpen: (open: boolean) => void;
  isMobileAssistantOpen: () => boolean;
  getResultViewState: () => ResultViewState | undefined;
}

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
  currentCtx: ResultPageContext | null;
  includeClassics: boolean;
  promptDensityTier: PromptDensityTier;
  selectedTimingMode: FortuneTimingMode;
  latestRawPromptText: string;
  latestFollowUps: Array<{ label: string; question: string; reason?: string }>;
  compatRelationship: SynastryRelationship;
  questionDraft: string;
  lastAppliedQuestion: string;
  computeToken: number;
  disposed: boolean;
  lifetime: AbortController;
  listenerOptions: { signal: AbortSignal; };
  latestPayload: Record<string, unknown>;
  latestResult: HistoryResultSnapshot | null;
  selectedHecanSystems: HecanSystemId[];
  hecanSystemCache: ResultCache<HecanComputedEntry>;
  latestHecanComputedMap: Partial<Record<HecanSystemId, HecanComputedEntry>>;
  latestHecanOmitted: HecanOmittedEntry[];
  latestHecanIncludeClassics: boolean;
  hecanComputing: boolean;
  compatViewMode: 'overview' | 'single';
  selectedCompatSystems: CompatibilityChartTabId[];
  compatToggleTimer: number | undefined;
  compatSystemCache: ResultCache<CompatComputedEntry>;
  resultCache: ResultCache<{ payload: Record<string, unknown>; result: NonNullable<ResultPageContext["initialResult"]>; }>;
  referenceTime: string;
  lastHasBoard: boolean;
  lastHasReport: boolean;
  latestReportContext: { result: unknown; method: Method; question: string; digestLines?: string[] } | null;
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

export function createResultState(getFallbackQuestion: ResultFallbackQuestion) {
  const lifetime = new AbortController();
  const promptRules = loadGlobalRules().prompt;
  const state: ResultStateData = {
    currentCtx: null,
    includeClassics: promptRules.includeClassics,
    promptDensityTier: promptRules.defaultTier,
    selectedTimingMode: promptRules.timingMode,
    latestRawPromptText: '',
    latestFollowUps: [],
    compatRelationship: 'general',
    questionDraft: '',
    lastAppliedQuestion: '',
    computeToken: 0,
    disposed: false,
    lifetime,
    listenerOptions: { signal: lifetime.signal },
    latestPayload: {},
    latestResult: null,
    selectedHecanSystems: readSavedHecanSystems(),
    hecanSystemCache: new ResultCache<HecanComputedEntry>(),
    latestHecanComputedMap: {},
    latestHecanOmitted: [],
    latestHecanIncludeClassics: promptRules.includeClassics,
    hecanComputing: false,
    compatViewMode: 'overview',
    selectedCompatSystems: readSavedCompatSystems(),
    compatToggleTimer: undefined,
    compatSystemCache: new ResultCache<CompatComputedEntry>(),
    resultCache: new ResultCache<{
      payload: Record<string, unknown>;
      result: NonNullable<ResultPageContext['initialResult']>;
    }>(),
    referenceTime: '',
    lastHasBoard: false,
    lastHasReport: false,
    latestReportContext: null,
    selectedFlowYear: null,
    selectedSyncYearsPreset: 'none',
    flowCurrentYear: new Date().getFullYear(),
    supplementary: { ...DEFAULT_SUPPLEMENTARY_VALUES },
  };

  function cancelCompatToggle() {
    if (state.compatToggleTimer !== undefined) window.clearTimeout(state.compatToggleTimer);
    state.compatToggleTimer = undefined;
  }

  function isCompatOverviewMode(): boolean {
    return state.currentCtx?.mode === 'compatibility' && state.compatViewMode === 'overview';
  }
  function isPersonalHecanMode(method = state.currentCtx?.activeMethod): boolean {
    return state.currentCtx?.mode === 'personal' && method === 'bazi-ziwei';
  }
  function getHecanDisplayLabel(): string {
    const names = state.selectedHecanSystems
      .map((id) => HECAN_SYSTEMS.find((s) => s.id === id)?.shortLabel)
      .filter((x): x is string => Boolean(x));
    if (names.length > 0 && names.length <= 3) {
      return `${names.join('·')}合参`;
    }
    return names.length > 3 ? `多术数合参（${names.length}项）` : '多术数合参';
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
    const existingPrompt =
      payload.prompt && typeof payload.prompt === 'object' && !Array.isArray(payload.prompt)
        ? (payload.prompt as Record<string, unknown>)
        : {};
    return {
      ...payload,
      prompt: {
        ...existingPrompt,
        includeClassics: state.includeClassics,
      },
    };
  }
  function stripAppendixFromQuestion(raw: string): string {
    return parseQuestionContext(raw).cleanQuestion;
  }
  function hydrateSupplementaryFromQuestion(raw: string): Partial<SupplementaryInfoValues> {
    const parsed = parseQuestionContext(raw);
    const out: Partial<SupplementaryInfoValues> = {};
    if (parsed.gender === '男' || parsed.gender === '女') out.gender = parsed.gender;
    if (parsed.birthYear) out.birthYear = String(parsed.birthYear);
    if (
      parsed.subjectRole &&
      ['自己', '伴侣对象', '家人长辈', '子女晚辈', '职场合作方'].includes(parsed.subjectRole)
    ) {
      out.subjectRole = parsed.subjectRole as SupplementaryInfoValues['subjectRole'];
    }
    if (parsed.lifeStageContext) {
      out.lifeStageContext = parsed.lifeStageContext;
    }
    if (
      parsed.timeHorizon &&
      ['近期几天', '一三个月', '半年一年', '长期走向'].includes(parsed.timeHorizon)
    ) {
      out.timeHorizon = parsed.timeHorizon as SupplementaryInfoValues['timeHorizon'];
    }
    return out;
  }
  function buildComposedQuestion(method: Method): string {
    const draft = getResultQuestionDraft(state);
    if (draft === '') return '';
    const base = draft ?? (
      stripAppendixFromQuestion(state.currentCtx?.question ?? '') ||
      getFallbackQuestion(method, isPersonalHecanMode, isCompatOverviewMode)
    );
    const suppValues =
      state.currentCtx?.mode === 'compatibility'
        ? {
            ...state.supplementary,
            compatRelationshipLabel: getSynastryRelationshipOption(state.compatRelationship).tagLabel,
          }
        : state.supplementary;
    const suppAppendix = formatSupplementaryAppendix(suppValues);
    return suppAppendix ? `${base}\n\n${suppAppendix}` : base;
  }

  return Object.assign(state, {
    cancelCompatToggle,
    isCompatOverviewMode,
    isPersonalHecanMode,
    getHecanDisplayLabel,
    getResultViewState,
    applyExplicitClassicsOption,
    stripAppendixFromQuestion,
    hydrateSupplementaryFromQuestion,
    buildComposedQuestion,
  });
}

export type ResultState = ReturnType<typeof createResultState>;
