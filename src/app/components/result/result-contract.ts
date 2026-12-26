import type { Method } from '../../../method-meta';
import type { PromptTier as PromptDensityTier } from '../../../prompt/prompt-tiers';
import type { FortuneTimingMode } from '../../../router-model/fortune-scope';
import type { SynastryRelationship } from '../../../systems/focus-presets';
import type { PersonalCase } from '../../../web/workspace/cases-store';
import type { CompatibilityChartTabId, SyncYearsPreset } from '../../../web/workspace/chart-payloads';
import type { HistoryResultSnapshot } from '../../../web/workspace/divination-codec';
import { ALL_DEFAULT_DIVINATION_QUESTIONS } from '../divination/divination-default-questions';

import { NO_RESULT_QUESTION } from '../../../prompt/prompt-question';
export { NO_RESULT_QUESTION };

export const DEFAULT_RESULT_QUESTIONS = new Set([
  NO_RESULT_QUESTION,
  '请综合解析当前盘面重点与应对建议。',
  '请解析当前时刻的即时盘象与重点提示。',
  '请分析这组号码的八星磁场分布与数理吉凶。',
  ...ALL_DEFAULT_DIVINATION_QUESTIONS,
]);

export type ResultFollowUp = { label: string; question: string; reason?: string };

export interface ResultViewState {
  compatibilityView: 'overview' | 'single';
  flowYear: number | null;
  syncYearsPreset: SyncYearsPreset;
  referenceTime?: string;
  relationship?: SynastryRelationship;
  selectedCompatSystems?: CompatibilityChartTabId[];
  timingMode?: FortuneTimingMode;
  promptDensityTier?: PromptDensityTier;
  outputLanguage?: string;
}

export interface ResultPublicationContext extends ResultPageContext {
  canPublishResult?: () => boolean | undefined;
  selectRestoringTab?: (method: Method) => boolean;
}

export const calculatedPersonalCase = Symbol('calculatedPersonalCase');
export type PersonalResultPayload = Record<string, unknown> & { [calculatedPersonalCase]?: PersonalCase };

export interface ResultPageContext {
  mode: 'personal' | 'compatibility' | 'divination';
  activeMethod: Method;
  person?: PersonalCase;
  partner?: PersonalCase;
  compatibilityRelationship?: SynastryRelationship;
  viewState?: ResultViewState;
  recordId?: string;
  recordUpdatedAt?: string;
  restoredFromHistory?: boolean;
  caseId?: string | null;
  supplementaryInfo?: string;
  question?: string;
  autoStartAi?: boolean;
  initialPayload?: Record<string, unknown>;
  initialResult?: HistoryResultSnapshot;
}

export interface ResultPageOptions {
  onBackToForm: (method: Method, mode?: ResultPageContext['mode'], view?: ResultViewState) => void;
  onOpenSwitchPerson?: () => void;
  onActiveMethodChange?: (method: Method, context?: ResultPageContext) => void;
  onResultInvalidated?: (owner?: ResultPageContext) => void;
  onActiveResultChange?: (
    method: Method,
    payload: Record<string, unknown>,
    result: HistoryResultSnapshot & { followUps?: ResultFollowUp[] },
    viewState?: ResultViewState,
    context?: ResultPageContext,
  ) => boolean | void;
  onMobileAssistantToggle?: (isOpen: boolean) => void;
}

export interface ResultPageController {
  dispose: () => void;
  openWithContext: (ctx: ResultPublicationContext) => Promise<void>;
  prepareForTransition: (mode?: 'personal' | 'compatibility' | 'divination', method?: Method) => void;
  refreshForActiveCase: (person: PersonalCase) => Promise<void>;
  setMobileAssistantOpen: (open: boolean) => void;
  isMobileAssistantOpen: () => boolean;
  getResultViewState: () => ResultViewState | undefined;
}
