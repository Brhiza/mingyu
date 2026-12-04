import { createClientId } from '../../lib/client-id';
import {
  compatibilityRecordRevision, getCompatibilityRecordById, getPersonalCaseById, isSamePersonalCaseRevision, type PersonalCase,
} from '../../web/workspace/cases-store';
import type { ActiveResultMeta } from '../workspace-result-restore';
import { toast } from '../../components/ui/toast';
import { type AsyncGenerationToken } from '../../lib/async-generation';
import * as React from 'react';
import { isPersonalChartMethod } from '../../web/workspace/chart-tabs';
import type { ResultPageContext, ResultPageController, ResultPageOptions, ResultPublicationContext, ResultViewState } from '../components/result/result-state';
import { preloadChartExecution, schedulePostMountIdlePrefetch } from '../preload-scheduler';
import { loadResultSnapshot, parseWorkspaceLocation, type ParsedWorkspaceLocation } from '../workspace-router';
import type { CompatibilityResultContext, CompatibilityResultSnapshot } from './useWorkspaceResultActions';
import type { useWorkspaceResultState } from './useWorkspaceResultState';
import type { WorkspacePreferences } from '../workspace-catalog';
import type { useWorkspaceRouteState } from './useWorkspaceRouteState';
import type { useWorkspaceNavigation } from './useWorkspaceNavigation';
import type { useWorkspaceDialogs } from './useWorkspaceDialogs';

const ResultWorkbench = React.lazy(() =>
  import('../components/result/ResultWorkbench').then(({ ResultWorkbench }) => ({ default: ResultWorkbench })),
);

type ReopenResultForCase = (person: PersonalCase, onOpened?: () => void) => Promise<AsyncGenerationToken | undefined>;
interface PendingCaseOpen {
  generation: AsyncGenerationToken;
  context: ResultPageContext;
  finish?: () => void;
  replacementPerson?: PersonalCase;
}

export const workspaceCaseReopeners = new WeakMap<{ current: ActiveResultMeta }, ReopenResultForCase>();

export function useWorkspaceResults(
  resultState: Pick<ReturnType<typeof useWorkspaceResultState>,
    | 'resultOpenGeneration'
    | 'resultControllerRef'
    | 'setResultControllerReady'
    | 'lastResultContextRef'
    | 'activeResultMetaRef'
    | 'setMobileResultAssistantOpen'
  >,
  preferences: WorkspacePreferences,
  route: Pick<ReturnType<typeof useWorkspaceRouteState>,
    | 'setCompatibilityMethod'
    | 'setPreferredPersonalChartTab'
    | 'setCompatibilityEditSelf'
    | 'setCompatRelationship'
    | 'activeDomainHint'
    | 'setCurrentDivinationMethod'
    | 'setActiveMethod'
    | 'activeRoute'
    | 'activeMethod'
    | 'initialLocation'
  >,
  navigation: Pick<ReturnType<typeof useWorkspaceNavigation>,
    'navigateToRoute' | 'navigateToUtilities'
  >,
  dialogs: Pick<ReturnType<typeof useWorkspaceDialogs>,
    'setPartnerSeed' | 'openSettings'
  >,
) {
  const {
    resultOpenGeneration, resultControllerRef, setResultControllerReady,
    lastResultContextRef, activeResultMetaRef, setMobileResultAssistantOpen,
  } = resultState;
  const { setCompatibilityMethod, setPreferredPersonalChartTab, setActiveMethod, activeRoute, initialLocation } = route;
  const { navigateToRoute } = navigation;

  React.useEffect(
    () =>
      schedulePostMountIdlePrefetch({
        defaultChart: preferences.defaultChartFeature,
        defaultDivination: preferences.defaultDivinationFeature,
      }),
    [preferences.defaultChartFeature, preferences.defaultDivinationFeature],
  );

  const resultActionsRef = React.useRef<typeof import('./useWorkspaceResultActions') | null>(null);
  const didInitialRouteSyncRef = React.useRef(false);
  const callbacksRef = React.useRef<ResultPageOptions>({ onBackToForm: () => {} });
  const [workbenchEnabled, setWorkbenchEnabled] = React.useState(activeRoute === 'result');
  const [resultMainClassName, setResultMainClassName] = React.useState('');
  const controllerWaiter = React.useRef<{
    promise: Promise<ResultPageController | null>;
    resolve: (controller: ResultPageController | null) => void;
  } | null>(null);

  React.useEffect(() => {
    if (activeRoute === 'result') setWorkbenchEnabled(true);
  }, [activeRoute]);

  function resolveController(controller: ResultPageController | null) {
    const pending = controllerWaiter.current;
    controllerWaiter.current = null;
    pending?.resolve(controller);
  }

  const handleControllerReady = React.useCallback((controller: ResultPageController | null) => {
    resultControllerRef.current = controller;
    setResultControllerReady(Boolean(controller));
    if (controller) resolveController(controller);
  }, [resultControllerRef, setResultControllerReady]);

  const ensureResultController = React.useCallback(() => {
    if (resultControllerRef.current) return Promise.resolve(resultControllerRef.current);
    setWorkbenchEnabled(true);
    if (controllerWaiter.current) return controllerWaiter.current.promise;
    let resolve!: (controller: ResultPageController | null) => void;
    const promise = new Promise<ResultPageController | null>((complete) => { resolve = complete; });
    controllerWaiter.current = { promise, resolve };
    return promise;
  }, [resultControllerRef]);

  React.useLayoutEffect(() => () => {
    didInitialRouteSyncRef.current = false;
    resultOpenGeneration.invalidate();
    resultActionsRef.current = null;
    resultControllerRef.current = null;
    resolveController(null);
  }, [resultControllerRef, resultOpenGeneration]);

  const loadResultActions = () => resultActionsRef.current ?? import('./useWorkspaceResultActions');

  const showResultOpenFailure = React.useCallback(() => {
    toast.error('盘面加载失败，请稍后重试。');
    if (typeof window !== 'undefined' && window.location.pathname.startsWith('/result')) {
      navigateToRoute('home', { domain: 'home', historyMode: 'replace' });
    }
  }, [navigateToRoute]);
  // The context can be recalculated after the initial promise settles, including after an error.
  const pendingCaseOpen = React.useRef<PendingCaseOpen | null>(null);
  React.useLayoutEffect(() => () => { pendingCaseOpen.current = null; }, []);

  const openResult = React.useCallback(
    async (
      ctx: ResultPublicationContext,
      commit?: () => void,
      expectedGeneration?: AsyncGenerationToken,
      commitOnResult = false,
    ) => {
      if (expectedGeneration !== undefined && !resultOpenGeneration.isCurrent(expectedGeneration)) return;
      let generation = expectedGeneration ?? resultOpenGeneration.begin();
      const isCurrent = () => resultOpenGeneration.isCurrent(generation);
      const showFailure = () => {
        if (commitOnResult) toast.error('盘面加载失败，请稍后重试。');
        else showResultOpenFailure();
      };
      const setContext = () => {
        lastResultContextRef.current = { person: ctx.person, partner: ctx.partner };
      };
      try {
        preloadChartExecution(ctx.activeMethod);
        const [actions, ctrl] = await Promise.all([loadResultActions(), ensureResultController()]);
        if (!isCurrent()) return;
        resultActionsRef.current = actions;
        if (!ctrl) {
          showFailure();
          return;
        }
        if (!commitOnResult) {
          commit?.();
          if (!isCurrent()) generation = resultOpenGeneration.begin();
          setContext();
          const record = ctx.mode === 'compatibility' && activeResultMetaRef.current.mode === 'compatibility'
            ? getCompatibilityRecordById(activeResultMetaRef.current.recordId) : undefined;
          if (record && (ctx as CompatibilityResultContext).compatibilityRecordRevision === undefined) {
            const compatibilityContext: CompatibilityResultContext = {
              ...ctx, compatibilityRecordRevision: compatibilityRecordRevision(record),
            };
            ctx = compatibilityContext;
          }
        }
        const guardSavedCase = ctx.mode === 'personal' && ctx.person && !ctx.person.isTemporary &&
          ctx.person.id !== 'temporary' && ctx.person.id === activeResultMetaRef.current.caseId &&
          !ctx.initialResult && !ctx.canPublishResult;
        const pending: PendingCaseOpen | null = commitOnResult || guardSavedCase
          ? { generation, context: ctx, finish: commitOnResult ? commit : undefined }
          : null;
        pendingCaseOpen.current = pending;
        while (true) {
          const person = pending?.context.person;
          if (pending && person && !person.isTemporary && person.id !== 'temporary') {
            const context: ResultPublicationContext = {
              ...pending.context,
              canPublishResult: () => {
                if (pendingCaseOpen.current !== pending) return undefined;
                if (!isCurrent()) return false;
                const latest = getPersonalCaseById(person.id);
                if (!latest) return undefined;
                if (isSamePersonalCaseRevision(latest, person)) return true;
                pending.replacementPerson = latest;
                return false;
              },
            };
            pending.context = context;
          }
          await ctrl.openWithContext(pending?.context ?? ctx);
          if (!isCurrent() || pendingCaseOpen.current !== pending || !pending?.replacementPerson) break;
          // Birth edits replace the result context within the same case switch.
          pending.context = { ...pending.context, person: pending.replacementPerson };
          pending.replacementPerson = undefined;
        }
      } catch {
        if (isCurrent()) showFailure();
      }
    },
    [resultControllerRef, showResultOpenFailure],
  );
  React.useLayoutEffect(() => {
    const reopen: ReopenResultForCase = async (person, onOpened) => {
      const meta = activeResultMetaRef.current;
      const method = route.activeMethod;
      if (activeRoute !== 'result' || meta.mode !== 'personal' || meta.recordId || !isPersonalChartMethod(method)) {
        return;
      }
      const generation = resultOpenGeneration.begin();
      await openResult({ mode: 'personal', activeMethod: method, person }, () => {
        activeResultMetaRef.current = {
          ...meta,
          caseId: person.isTemporary || person.id === 'temporary' ? undefined : person.id,
        };
        if (!activeResultMetaRef.current.caseId) {
          window.history.replaceState({ ...window.history.state, mingyuResultEntryId: createClientId() }, '');
        }
        onOpened?.();
      }, generation, true);
      return generation;
    };
    workspaceCaseReopeners.set(activeResultMetaRef, reopen);
    return () => { workspaceCaseReopeners.delete(activeResultMetaRef); };
  }, [activeResultMetaRef, activeRoute, openResult, resultOpenGeneration, route.activeMethod]);

  const restoreResultFromLocation = React.useCallback(
    async (parsed: ParsedWorkspaceLocation, viewState?: ResultViewState, refreshCompatibility = false) => {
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
              if (ctx.mode !== 'compatibility') return openResult(ctx, commit, generation);
              const record = getCompatibilityRecordById(parsed.resultRef?.recordId);
              const saved = ctx.initialResult && typeof window !== 'undefined'
                ? loadResultSnapshot(window.history.state?.mingyuResultEntryId) as CompatibilityResultSnapshot | null
                : null;
              if (record) {
                const revision = compatibilityRecordRevision(record);
                if (refreshCompatibility || (ctx.initialResult && saved?.compatibilityRecordRevision !== revision)) {
                  const current = buildCompatibilityRestoreContext(record);
                  ctx = { ...current, activeMethod: ctx.activeMethod, viewState: ctx.viewState };
                }
                const compatibilityContext: CompatibilityResultContext = { ...ctx, compatibilityRecordRevision: revision };
                ctx = compatibilityContext;
              }
              const view = viewState ?? ctx.viewState;
              return openResult(view && !ctx.initialResult
                ? { ...ctx, viewState: { ...view, relationship: ctx.compatibilityRelationship } }
                : ctx, commit, generation);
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
    },
    [navigateToRoute, openResult, showResultOpenFailure],
  );
  const restoreCurrentResult = (method?: ResultPublicationContext['activeMethod'], viewState?: ResultViewState) => {
    const { pathname, search } = window.location;
    const parsed = parseWorkspaceLocation(pathname, search, preferences);
    return method === undefined
      ? restoreResultFromLocation(parsed)
      : restoreResultFromLocation({ ...parsed, method }, viewState, true);
  };
  const ownsPendingCase = (pending: PendingCaseOpen, owner?: ResultPublicationContext) =>
    (!owner || owner === pending.context) && resultOpenGeneration.isCurrent(pending.generation);

  callbacksRef.current = {
    onBackToForm: (...target) => {
      const actions = resultActionsRef.current;
      const context = { route, resultState, navigation, dialogs };
      if (actions) {
        actions.backToWorkspaceForm(context, ...target);
        return;
      }
      const generation = resultOpenGeneration.begin();
      void import('./useWorkspaceResultActions').then(({ backToWorkspaceForm }) => {
        if (resultOpenGeneration.isCurrent(generation)) backToWorkspaceForm(context, ...target);
      });
    },
    onOpenSwitchPerson: () => {
      navigateToRoute('cases', { domain: 'cases' });
    },
    onActiveMethodChange: (method, owner) => {
      const pending = pendingCaseOpen.current;
      if (pending) {
        if (!ownsPendingCase(pending, owner)) return;
        if (isPersonalChartMethod(method)) {
          pending.context.activeMethod = method;
        }
        return;
      }
      // Tab calculations replace the work within an in-flight saved-case restoration.
      if (!(owner as ResultPublicationContext | undefined)?.selectRestoringTab?.(method)) {
        resultOpenGeneration.invalidate();
      }
      setActiveMethod(method);
    },
    onResultInvalidated: (owner) => {
      const pending = pendingCaseOpen.current;
      // Recalculation clears the display while the same context still owns the case switch.
      if (pending && !owner) pendingCaseOpen.current = null;
    },
    onActiveResultChange: (...change) => {
      const pending = pendingCaseOpen.current;
      const [method, , , viewState, owner] = change;
      if (pending) {
        if (!ownsPendingCase(pending, owner) || method !== pending.context.activeMethod) return false;
        const person = pending.context.person;
        const savedPerson = owner && person && !person.isTemporary && person.id !== 'temporary';
        const latest = savedPerson ? getPersonalCaseById(person.id) : null;
        if (savedPerson && (!latest || !isSamePersonalCaseRevision(latest, person))) {
          if (latest) {
            pending.replacementPerson = latest;
          } else {
            toast.error('此档案已删除，请重新选择命主。');
            void restoreCurrentResult();
          }
          return false;
        }
        pendingCaseOpen.current = null;
        lastResultContextRef.current = { person: pending.context.person, partner: pending.context.partner };
        pending.finish?.();
      }
      const actions = resultActionsRef.current;
      if (actions?.isCompatibilityResultStale?.(activeResultMetaRef.current, owner)) {
        void restoreCurrentResult(method, viewState);
        return false;
      }
      return actions?.commitWorkspaceResult({ route, resultState }, ...change);
    },
    onMobileAssistantToggle: (open) => setMobileResultAssistantOpen(open),
  };
  React.useEffect(() => {
    if (!didInitialRouteSyncRef.current) {
      didInitialRouteSyncRef.current = true;
      if (typeof window !== 'undefined') {
        const currentUrl = window.location.pathname + window.location.search;
        if (currentUrl !== initialLocation.canonicalPath) {
          window.history.replaceState(window.history.state, '', initialLocation.canonicalPath);
        }
      }
      if (initialLocation.route === 'result') {
        void restoreResultFromLocation(initialLocation);
      }
    }
  }, [initialLocation, restoreResultFromLocation]);

  const active = activeRoute === 'result';
  const resultWorkbenchElement = workbenchEnabled ? React.createElement(ResultWorkbench, {
    callbacksRef, active, hidden: !active, onControllerReady: handleControllerReady, onMainClassNameChange: setResultMainClassName,
    onBack: ({ state, controller }) => callbacksRef.current.onBackToForm(state.activeMethod, state.mode, controller.getResultViewState()),
    onSwitchPerson: () => callbacksRef.current.onOpenSwitchPerson?.(),
    onConfigureAi: () => dialogs.openSettings('ai'),
  }) : null;

  return { restoreResultFromLocation, callbacksRef, openResult, resultWorkbenchElement, resultMainClassName };
}
