import type { Method } from '../../../method-meta';
import type { SynastryRelationship } from '../../../systems/focus-presets';
import type { PersonalCase } from '../../../web/workspace/cases-store';
import type { CompatibilityChartTabId, SyncYearsPreset } from '../../../web/workspace/chart-payloads';
import type { HistoryResultSnapshot } from '../../../web/workspace/divination-codec';

export type ResultFollowUp = { label: string; question: string; reason?: string };

export interface ResultViewState {
  compatibilityView: 'overview' | 'single';
  flowYear: number | null;
  syncYearsPreset: SyncYearsPreset;
  referenceTime?: string;
  relationship?: SynastryRelationship;
  selectedCompatSystems?: CompatibilityChartTabId[];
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
