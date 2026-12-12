import { toast } from '../../components/ui/toast';
import type { AsyncGenerationToken, createAsyncGeneration } from '../../lib/async-generation';
import type { CompatibilityChartTabId, PersonalChartTabId } from '../../web/workspace/chart-tabs';
import type { PersonalCase } from '../../web/workspace/cases-store';
import { isPersonalChartMethod } from '../../web/workspace/chart-tabs';
import type {
  ResultPageController,
  ResultPageOptions,
  ResultPublicationContext,
  ResultViewState,
} from '../components/result/result-state';
import { preloadChartExecution } from '../preload-scheduler';
import type { ActiveResultMeta } from '../workspace-result-restore';
import type { ParsedWorkspaceLocation } from '../workspace-router';
import {
  attachPersonalCasePublishGuard,
  enrichCompatibilityOpenContext,
  resolveCompatibilityRestoreOpenContext,
  verifyPendingPersonalCaseForPublish,
  type PendingCaseOpen,
} from './workspace-result-guards';
import type { useWorkspaceDialogs } from './useWorkspaceDialogs';
import type { useWorkspaceNavigation } from './useWorkspaceNavigation';
import type { useWorkspaceResultState } from './useWorkspaceResultState';
import type { useWorkspaceRouteState } from './useWorkspaceRouteState';

export type ResultActionsModule = typeof import('./useWorkspaceResultActions');

export async function executeOpenWorkspaceResult(
  params: {
    resultOpenGeneration: ReturnType<typeof createAsyncGeneration>;
    lastResultContextRef: { current: { person?: PersonalCase; partner?: PersonalCase; viewState?: ResultViewState } };
    activeResultMetaRef: { current: ActiveResultMeta };
    pendingCaseOpenRef: { current: PendingCaseOpen | null };
    loadResultActions: () => Promise<ResultActionsModule> | ResultActionsModule;
    setResultActions: (actions: ResultActionsModule) => void;
    ensureResultController: () => Promise<ResultPageController | null>;
    showResultOpenFailure: () => void;
  },
  ctx: ResultPublicationContext,
  commit?: () => void,
  expectedGeneration?: AsyncGenerationToken,
  commitOnResult = false,
): Promise<void> {
  const {
    resultOpenGeneration, lastResultContextRef, activeResultMetaRef, pendingCaseOpenRef,
    loadResultActions, setResultActions, ensureResultController, showResultOpenFailure,
  } = params;
  if (expectedGeneration !== undefined && !resultOpenGeneration.isCurrent(expectedGeneration)) return;
  let generation = expectedGeneration ?? resultOpenGeneration.begin();
  const isCurrent = () => resultOpenGeneration.isCurrent(generation);
  const showFailure = () => {
    if (commitOnResult) toast.error('盘面加载失败，请稍后重试。');
    else showResultOpenFailure();
  };
  try {
    preloadChartExecution(ctx.activeMethod);
    const [actions, ctrl] = await Promise.all([loadResultActions(), ensureResultController()]);
    if (!isCurrent()) return;
    setResultActions(actions);
    if (!ctrl) {
      showFailure();
      return;
    }
    if (!commitOnResult) {
      commit?.();
      if (!isCurrent()) generation = resultOpenGeneration.begin();
      lastResultContextRef.current = { person: ctx.person, partner: ctx.partner };
      ctx = enrichCompatibilityOpenContext(ctx, activeResultMetaRef.current);
    }
    const guardSavedCase = ctx.mode === 'personal' && ctx.person && !ctx.person.isTemporary &&
      ctx.person.id !== 'temporary' && ctx.person.id === activeResultMetaRef.current.caseId &&
      !ctx.initialResult && !ctx.canPublishResult;
    const pending: PendingCaseOpen | null = commitOnResult || guardSavedCase
      ? { generation, context: ctx, finish: commitOnResult ? commit : undefined }
      : null;
    pendingCaseOpenRef.current = pending;
    while (true) {
      if (pending) attachPersonalCasePublishGuard(pending, isCurrent, () => pendingCaseOpenRef.current);
      await ctrl.openWithContext(pending?.context ?? ctx);
      if (!isCurrent() || pendingCaseOpenRef.current !== pending || !pending?.replacementPerson) break;
      // Birth edits replace the result context within the same case switch.
      pending.context = { ...pending.context, person: pending.replacementPerson };
      pending.replacementPerson = undefined;
    }
  } catch {
    if (isCurrent()) showFailure();
  }
}

export async function executeRestoreResultFromLocation(
  params: {
    resultOpenGeneration: ReturnType<typeof createAsyncGeneration>;
    activeResultMetaRef: { current: ActiveResultMeta };
    setCompatibilityMethod: (method: CompatibilityChartTabId) => void;
    setPreferredPersonalChartTab: (method: PersonalChartTabId) => void;
    openResult: (
      ctx: ResultPublicationContext,
      commit?: () => void,
      expectedGeneration?: AsyncGenerationToken,
    ) => Promise<void>;
    navigateToRoute: ReturnType<typeof useWorkspaceNavigation>['navigateToRoute'];
    showResultOpenFailure: () => void;
  },
  parsed: ParsedWorkspaceLocation,
  viewState?: ResultViewState,
  refreshCompatibility = false,
): Promise<void> {
  const {
    resultOpenGeneration, activeResultMetaRef, setCompatibilityMethod,
    setPreferredPersonalChartTab, openResult, navigateToRoute, showResultOpenFailure,
  } = params;
  const generation = resultOpenGeneration.begin();
  try {
    const { buildCompatibilityRestoreContext, restoreResultFromLocationAction } = await import('../workspace-result-restore');
    if (!resultOpenGeneration.isCurrent(generation)) return;
    await restoreResultFromLocationAction(
      {
        activeResultMetaRef,
        setCompatibilityMethod,
        setPreferredPersonalChartTab,
        isCurrent: () => resultOpenGeneration.isCurrent(generation),
        openResult: (ctx, commit) => {
          const target = ctx.mode === 'compatibility'
            ? resolveCompatibilityRestoreOpenContext(ctx, parsed, viewState, refreshCompatibility, buildCompatibilityRestoreContext)
            : ctx;
          return openResult(target, commit, generation);
        },
        navigateToRoute: (...args) => {
          if (resultOpenGeneration.isCurrent(generation)) navigateToRoute(...args);
        },
      },
      parsed,
    );
  } catch {
    if (resultOpenGeneration.isCurrent(generation)) showResultOpenFailure();
  }
}

export function createWorkspaceResultCallbacks(params: {
  route: Pick<ReturnType<typeof useWorkspaceRouteState>,
    | 'setCompatibilityMethod' | 'setPreferredPersonalChartTab' | 'setCompatibilityEditSelf'
    | 'setCompatRelationship' | 'activeDomainHint' | 'setCurrentDivinationMethod'
    | 'setActiveMethod' | 'activeRoute' | 'activeMethod' | 'initialLocation'
  >;
  resultState: Pick<ReturnType<typeof useWorkspaceResultState>,
    'resultOpenGeneration' | 'lastResultContextRef' | 'activeResultMetaRef' | 'setMobileResultAssistantOpen'
  >;
  navigation: Pick<ReturnType<typeof useWorkspaceNavigation>, 'navigateToRoute' | 'navigateToUtilities'>;
  dialogs: Pick<ReturnType<typeof useWorkspaceDialogs>, 'setPartnerSeed' | 'openSettings'>;
  seedPersonalForm?: (person: PersonalCase | null) => void;
  getResultActions: () => ResultActionsModule | null;
  getPendingCaseOpen: () => PendingCaseOpen | null;
  clearPendingCaseOpen: () => void;
  restoreCurrentResult: (method?: ResultPublicationContext['activeMethod'], viewState?: ResultViewState) => Promise<void>;
}): ResultPageOptions {
  const {
    route, resultState, navigation, dialogs, seedPersonalForm,
    getResultActions, getPendingCaseOpen, clearPendingCaseOpen, restoreCurrentResult,
  } = params;
  const { resultOpenGeneration, lastResultContextRef, activeResultMetaRef, setMobileResultAssistantOpen } = resultState;
  const { setActiveMethod } = route;
  const { navigateToRoute } = navigation;

  const ownsPendingCase = (pending: PendingCaseOpen, owner?: ResultPublicationContext) =>
    (!owner || owner === pending.context) && resultOpenGeneration.isCurrent(pending.generation);

  return {
    onBackToForm: (...target) => {
      const actions = getResultActions();
      const context = { route, resultState, navigation, dialogs, seedPersonalForm };
      if (actions) {
        actions.backToWorkspaceForm(context, ...target);
        return;
      }
      const generation = resultOpenGeneration.begin();
      void import('./useWorkspaceResultActions').then(({ backToWorkspaceForm }) => {
        if (resultOpenGeneration.isCurrent(generation)) backToWorkspaceForm(context, ...target);
      });
    },
    onOpenSwitchPerson: () => navigateToRoute('cases', { domain: 'cases' }),
    onActiveMethodChange: (method, owner) => {
      const pending = getPendingCaseOpen();
      if (pending) {
        if (!ownsPendingCase(pending, owner)) return;
        if (isPersonalChartMethod(method)) pending.context.activeMethod = method;
        return;
      }
      // Tab calculations replace the work within an in-flight saved-case restoration.
      if (!(owner as ResultPublicationContext | undefined)?.selectRestoringTab?.(method)) {
        resultOpenGeneration.invalidate();
      }
      setActiveMethod(method);
    },
    onResultInvalidated: (owner) => {
      const pending = getPendingCaseOpen();
      // Recalculation clears the display while the same context still owns the case switch.
      if (pending && !owner) clearPendingCaseOpen();
    },
    onActiveResultChange: (...change) => {
      const pending = getPendingCaseOpen();
      const [method, , , viewState, owner] = change;
      if (pending) {
        if (!ownsPendingCase(pending, owner) || method !== pending.context.activeMethod) return false;
        const verified = verifyPendingPersonalCaseForPublish(pending, owner);
        if (!verified.ok) {
          if (verified.deleted) {
            toast.error('此档案已删除，请重新选择命主。');
            void restoreCurrentResult();
          }
          return false;
        }
        clearPendingCaseOpen();
        lastResultContextRef.current = { person: pending.context.person, partner: pending.context.partner };
        pending.finish?.();
      }
      const actions = getResultActions();
      if (actions?.isCompatibilityResultStale?.(activeResultMetaRef.current, owner)) {
        void restoreCurrentResult(method, viewState);
        return false;
      }
      return actions?.commitWorkspaceResult({ route, resultState }, ...change);
    },
    onMobileAssistantToggle: (open) => setMobileResultAssistantOpen(open),
  };
}
