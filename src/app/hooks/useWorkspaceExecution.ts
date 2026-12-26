import * as React from 'react';
import { onStorageChange } from '../../web/browser-storage';
import { toast } from '../../components/ui/toast';
import { type Method } from '../../method-meta';
import {
  getActiveCaseId,
  getPersonalCaseById,
  loadStoredTemporaryCase,
  setActiveCaseId,
  trySaveTemporaryCase,
  type PersonalCase,
} from '../../web/workspace/cases-store';
import { isPersonalChartMethod, type DivinationFormMethod, type PersonalChartTabId } from '../../web/workspace/chart-tabs';
import { type TimeReverseKnownInfo } from '../../web/workspace/time-reverse';
import { bindTimeReverseTarget, matchesTimeReverseTarget, type TimeReverseTarget } from '../../web/workspace/time-reverse-target';
import { GLOBAL_RULES_CHANGED_EVENT, GLOBAL_RULES_STORAGE_KEY, loadGlobalRules, type GlobalRulesSettings } from '../../web/web-settings';
import type { ChartInputViewProps } from '../views/ChartInputView';
import type { UtilitiesViewProps } from '../views/UtilitiesView';
import { BACKUP_SETTINGS_RESTORED_EVENT, isRangeChartMethod } from '../workspace-catalog';
import { runCurrentResultAction } from './runCurrentResultAction';
import type { useCasesStore } from './useCasesStore';
import type { useWorkspaceCaseSelection } from './useWorkspaceCaseSelection';
import type { useWorkspaceDialogs } from './useWorkspaceDialogs';
import type { useWorkspaceNavigation } from './useWorkspaceNavigation';
import type { useWorkspaceResults } from './useWorkspaceResults';
import type { useWorkspaceResultState } from './useWorkspaceResultState';
import type { useWorkspaceRouteState } from './useWorkspaceRouteState';
import { normalizeZhouyiResultPayload } from './zhouyi-result-payload';

export { applyShichenPatchWithPersistence, syncShichenReverseSelfState } from './time-reverse-persistence';

function homeInstantPlaceFromRules(time: GlobalRulesSettings['time']) {
  return {
    displayName: time.defaultPlaceDisplayName,
    longitude: time.defaultPlaceLongitude,
    latitude: time.defaultPlaceLatitude,
  };
}

export function useWorkspaceExecution(
  resultState: Pick<ReturnType<typeof useWorkspaceResultState>, 'resultOpenGeneration'>,
  casesStore: Pick<ReturnType<typeof useCasesStore>, 'personalCases' | 'setStoreRevision'>,
  navigation: Pick<ReturnType<typeof useWorkspaceNavigation>,
    'openHomeTileWorkbench' | 'navigateToRoute' | 'routeStateRef' | 'rangeNavigationGeneration' | 'rangeRequestContext'>,
  route: Pick<ReturnType<typeof useWorkspaceRouteState>, 'setPreferredPersonalChartTab' | 'setCurrentDivinationMethod'
    | 'preferredPersonalChartTab' | 'activeDomain' | 'isCompatibilityMode' | 'compatibilityMethod' | 'compatRelationship' | 'setCompatibilityEditSelf'>,
  results: Pick<ReturnType<typeof useWorkspaceResults>, 'openResult'>,
  dialogs: Pick<ReturnType<typeof useWorkspaceDialogs>, 'personWorkspaceRef' | 'setChartError'
    | 'timeReverseContext' | 'setPartnerSeed' | 'setTimeReverseContext' | 'setRangeScanContext'>,
  selection: Pick<ReturnType<typeof useWorkspaceCaseSelection>, 'seededPerson' | 'setEphemeralSelfSeed'>,
) {
  const { resultOpenGeneration } = resultState;
  const { personalCases, setStoreRevision } = casesStore;
  const { openHomeTileWorkbench, navigateToRoute, routeStateRef, rangeNavigationGeneration, rangeRequestContext } = navigation;
  const {
    setPreferredPersonalChartTab, setCurrentDivinationMethod, preferredPersonalChartTab, activeDomain,
    isCompatibilityMode, compatibilityMethod, compatRelationship, setCompatibilityEditSelf,
  } = route;
  const { openResult } = results;
  const { personWorkspaceRef, setChartError, timeReverseContext, setPartnerSeed, setTimeReverseContext, setRangeScanContext } = dialogs;
  const { seededPerson, setEphemeralSelfSeed } = selection;

  const useReverseContext = timeReverseContext && (isCompatibilityMode ||
    matchesTimeReverseTarget(bindTimeReverseTarget(seededPerson), bindTimeReverseTarget(timeReverseContext.person)));
  const reversePerson = useReverseContext ? timeReverseContext.person : seededPerson;
  const timeReverseTarget = {
    person: reversePerson,
    role: isCompatibilityMode ? timeReverseContext?.role ?? 'self' : 'self' as const,
    binding: bindTimeReverseTarget(reversePerson),
  };
  const { targetCaseId, targetCaseUpdatedAt } = timeReverseTarget.binding;
  const isTimeReverseRoute = routeStateRef.current.activeRoute === 'time-reverse';
  const checksSavedTarget = isTimeReverseRoute && !isCompatibilityMode;
  const reverseTargetRevision = React.useMemo(() => ({
    activeCaseId: checksSavedTarget ? getActiveCaseId() : null,
    temporaryUpdatedAt: checksSavedTarget && targetCaseId === null ? loadStoredTemporaryCase()?.updatedAt ?? null : null,
  }), [targetCaseId, targetCaseUpdatedAt, timeReverseTarget.role, checksSavedTarget, isTimeReverseRoute]);
  const committedReverseTarget = React.useRef<typeof reverseTargetRevision | null>(null);
  React.useLayoutEffect(() => {
    committedReverseTarget.current = reverseTargetRevision;
    return () => { committedReverseTarget.current = null; };
  }, [reverseTargetRevision]);
  React.useLayoutEffect(() => {
    if (isTimeReverseRoute && !isCompatibilityMode &&
        timeReverseContext && timeReverseTarget.person !== timeReverseContext.person) {
      setTimeReverseContext(null);
    }
  }, [isTimeReverseRoute, isCompatibilityMode, timeReverseContext, timeReverseTarget.person, setTimeReverseContext]);

  const [homeTime, setHomeTime] = React.useState(() => loadGlobalRules().time);
  React.useEffect(() => onStorageChange([GLOBAL_RULES_STORAGE_KEY],
    [GLOBAL_RULES_CHANGED_EVENT, BACKUP_SETTINGS_RESTORED_EVENT], () => setHomeTime(loadGlobalRules().time)), []);

  const quickExecuteHomeTile = (itemId: string, question?: string, castNumbers?: number[], options?: { autoStartAi?: boolean }) =>
    runCurrentResultAction(resultOpenGeneration, '推演失败，请稍后重试。', async (_token, isCurrent) => {
      const { time } = loadGlobalRules();
      const { quickExecuteHomeTileAction } = await import('../workspace-home-actions');
      await quickExecuteHomeTileAction({
        personalCases, isCurrent, openHomeTileWorkbench, setPreferredPersonalChartTab,
        setCurrentDivinationMethod, navigateToRoute, openResult,
        homeInstantTimeStandard: time.defaultTimeStandard,
        homeInstantPlace: homeInstantPlaceFromRules(time),
      }, itemId, question, castNumbers, options);
    });

  const pendingChartQuestionRef = React.useRef<string>('');
  const pendingChartAutoAiRef = React.useRef<boolean>(false);
  const pendingDivinationQuestionRef = React.useRef<{ method: DivinationFormMethod; text: string } | null>(null);

  const openPersonalRoute = (method: PersonalChartTabId, caseId?: string) =>
    navigateToRoute('result', { featureId: method, method, domain: 'personal-chart', resultRef: { mode: 'personal', caseId } });

  function openPersonalResult(person: PersonalCase, method: PersonalChartTabId, caseId?: string) {
    openPersonalRoute(method, caseId);
    return openResult({ mode: 'personal', activeMethod: method, person });
  }

  const openChartForCase = (record: PersonalCase) => {
    setEphemeralSelfSeed(null);
    let person = record;
    try {
      person = setActiveCaseId(record.id);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '切换档案失败，已按当前记录直接排盘。');
    }
    setStoreRevision((revision) => revision + 1);
    const method = person.workspaceSource && isPersonalChartMethod(person.workspaceSource) ? person.workspaceSource : preferredPersonalChartTab;
    setPreferredPersonalChartTab(method);
    return openPersonalResult(person, method, person.id);
  };

  const executeDivination = (method: Method, rawPayload: Record<string, unknown>, options?: { autoStartAi?: boolean }) =>
    runCurrentResultAction(resultOpenGeneration, '推演失败，请稍后重试。', async (token) => {
      const { executeWorkspaceDivination } = await import('./useWorkspaceDivinationAction');
      await executeWorkspaceDivination(
        { activeDomain, resultOpenGeneration, navigateToRoute, openResult }, token, method, rawPayload, options,
      );
    });

  function validatePersonWorkspace() {
    const workspace = personWorkspaceRef.current;
    if (!workspace) return undefined;
    const validation = workspace.validate();
    if (validation.ok) return workspace;
    setChartError(validation.message);
    return undefined;
  }

  const matchesStoredTarget = (binding: TimeReverseTarget) => {
    if (getActiveCaseId() !== reverseTargetRevision.activeCaseId) return false;
    if (binding.targetCaseId === null) {
      return (loadStoredTemporaryCase()?.updatedAt ?? null) === reverseTargetRevision.temporaryUpdatedAt;
    }
    const savedCase = getPersonalCaseById(binding.targetCaseId);
    return Boolean(savedCase && matchesTimeReverseTarget(binding, bindTimeReverseTarget(savedCase)));
  };

  const handleChartSubmit = async () => {
    const generation = resultOpenGeneration.begin();
    const isCurrent = () => resultOpenGeneration.isCurrent(generation);
    let submitWorkspaceChartAction: typeof import('./workspace-execution-actions')['submitWorkspaceChartAction'];
    try {
      if (!validatePersonWorkspace()) return;
      ({ submitWorkspaceChartAction } = await import('./workspace-execution-actions'));
    } catch {
      if (isCurrent()) toast.error('排盘失败，请检查输入后重试。');
      return;
    }
    if (!isCurrent()) return;
    await submitWorkspaceChartAction({
      expectedGeneration: generation,
      resultOpenGeneration, validatePersonWorkspace, isCompatibilityMode, compatibilityMethod,
      compatRelationship, preferredPersonalChartTab, pendingChartQuestionRef, pendingChartAutoAiRef,
      setChartError, navigateToRoute, openResult, openPersonalResult,
    });
  };

  const handleApplyShichenFromReverse = async (
    shichenIndex: number,
    known: TimeReverseKnownInfo,
    openResultDirectly: boolean,
  ) => {
    const { binding } = timeReverseTarget;
    const matches = routeStateRef.current.activeRoute === 'time-reverse' &&
      committedReverseTarget.current === reverseTargetRevision &&
      matchesTimeReverseTarget(known, binding) &&
      (!known.selectedCandidate || matchesTimeReverseTarget(known.selectedCandidate, binding)) &&
      (isCompatibilityMode || matchesStoredTarget(binding));
    if (!matches) {
      toast.error('命主或档案版本已变更，请重新生成候选时辰后再回填。');
      return;
    }
    const request = resultOpenGeneration.begin();
    let applyTimeReverseShichenAction: typeof import('./workspace-execution-actions')['applyTimeReverseShichenAction'];
    try {
      ({ applyTimeReverseShichenAction } = await import('./workspace-execution-actions'));
    } catch {
      if (resultOpenGeneration.isCurrent(request)) toast.error('回填时辰失败，请重试。');
      return;
    }
    if (!resultOpenGeneration.isCurrent(request)) return;
    await applyTimeReverseShichenAction({
      expectedGeneration: request,
      shichenIndex, known, openResultDirectly, timeReverseTarget, reverseTargetRevision,
      committedReverseTarget, routeStateRef, isCompatibilityMode, compatibilityMethod,
      preferredPersonalChartTab, resultOpenGeneration, setPartnerSeed, setCompatibilityEditSelf,
      setEphemeralSelfSeed, setStoreRevision, navigateToRoute, openPersonalResult,
    });
  };

  function openCalculation(method: Method, featureId: string, domain: 'utilities' | 'personal-chart',
    payload: Record<string, unknown>, result: Parameters<typeof openResult>[0]['initialResult']) {
    navigateToRoute('result', { featureId, method, domain });
    void openResult({
      mode: 'divination', activeMethod: method,
      question: typeof payload.question === 'string' ? payload.question : undefined,
      initialPayload: payload, initialResult: result,
    });
  }

  const handleRangeScanComplete: ChartInputViewProps['onRangeScanComplete'] = (rangeMethod, payload, res) => {
    const location = routeStateRef.current;
    const inRange = location.activeFeatureId === 'range' || isRangeChartMethod(location.activeMethod);
    if (rangeRequestContext !== rangeNavigationGeneration.current ||
        location.activeRoute !== 'chart-input' || !inRange) return;
    openCalculation(rangeMethod, 'range', 'personal-chart', payload, res as Parameters<typeof openResult>[0]['initialResult']);
  };

  function persistTemporarySelf(person: PersonalCase, role: 'self' | 'partner', preserveActiveCase = false) {
    if (role !== 'self' || !person.isTemporary) return person;
    const { person: saved, persisted } = trySaveTemporaryCase(person);
    setEphemeralSelfSeed(persisted && !(preserveActiveCase && getActiveCaseId()) ? null : saved);
    return saved;
  }

  const handleOpenTimeReverse: ChartInputViewProps['onOpenTimeReverse'] = (person, role) => {
    const workspace = personWorkspaceRef.current;
    if (isCompatibilityMode && workspace?.selfCard && workspace.partnerCard) {
      const { self, partner } = workspace.getState();
      setCompatibilityEditSelf(self);
      setPartnerSeed(partner);
      setTimeReverseContext({
        person, role,
        compatibilitySaveChoices: {
          self: workspace.selfCard.shouldSaveToCase(),
          partner: workspace.partnerCard.shouldSaveToCase(),
        },
      });
    } else {
      setTimeReverseContext({ person: persistTemporarySelf(person, role, true), role });
    }
    navigateToRoute('time-reverse', { domain: 'personal-chart' });
  };

  const handleOpenRangeScan: ChartInputViewProps['onOpenRangeScan'] = (person, role) => {
    persistTemporarySelf(person, role);
    const targetRangeMethod = preferredPersonalChartTab === 'qizheng' ? 'qizheng-range' : 'astrolabe-range';
    setRangeScanContext({ person, method: targetRangeMethod });
    navigateToRoute('chart-input', { featureId: 'range', method: targetRangeMethod, domain: 'personal-chart' });
  };

  const handleOpenZhouyiResult: UtilitiesViewProps['onOpenZhouyiResult'] = (payload, res) => {
    const submitted = normalizeZhouyiResultPayload(payload);
    if (!submitted) {
      toast.error('周易查询输入有误，请重新查询经文。');
      return;
    }
    openCalculation('zhouyi', 'zhouyi', 'utilities', submitted, res);
  };

  return {
    handleRangeScanComplete,
    handleOpenTimeReverse,
    timeReverseTarget,
    handleOpenRangeScan,
    handleOpenZhouyiResult,
    pendingChartQuestionRef,
    pendingChartAutoAiRef,
    pendingDivinationQuestionRef,
    executeDivination,
    quickExecuteHomeTile,
    openChartForCase,
    handleChartSubmit,
    handleApplyShichenFromReverse,
    homeInstantTimeStandard: homeTime.defaultTimeStandard,
    homeInstantPlace: homeInstantPlaceFromRules(homeTime),
  };
}
