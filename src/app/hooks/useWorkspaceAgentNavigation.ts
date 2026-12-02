import { toast } from '../../components/ui/toast';
import { type AgentToolTrace } from '../../web-agent-storage';
import type { LocalAgentApplyPayload } from '../components/AgentChatPanel';
import type { useWorkspaceResultState } from './useWorkspaceResultState';
import type { useWorkspaceNavigation } from './useWorkspaceNavigation';
import type { useWorkspaceResults } from './useWorkspaceResults';
import type { useWorkspaceCaseSelection } from './useWorkspaceCaseSelection';
import type { useWorkspaceDialogs } from './useWorkspaceDialogs';
import type { useWorkspaceRouteState } from './useWorkspaceRouteState';
import type { useWorkspaceExecution } from './useWorkspaceExecution';

export function useWorkspaceAgentNavigation(
  resultState: Pick<ReturnType<typeof useWorkspaceResultState>,
    'resultOpenGeneration'
  >,
  navigation: Pick<ReturnType<typeof useWorkspaceNavigation>,
    'navigateToRoute' | 'openHomeTileWorkbench'
  >,
  results: Pick<ReturnType<typeof useWorkspaceResults>,
    'openResult'
  >,
  selection: Pick<ReturnType<typeof useWorkspaceCaseSelection>,
    'seededPerson'
  >,
  dialogs: Pick<ReturnType<typeof useWorkspaceDialogs>,
    'partnerSeed' | 'setPartnerSeed'
  >,
  route: Pick<ReturnType<typeof useWorkspaceRouteState>,
    | 'compatRelationship'
    | 'setCompatRelationship'
    | 'setCompatibilityMethod'
    | 'setPreferredPersonalChartTab'
  >,
  execution: Pick<ReturnType<typeof useWorkspaceExecution>,
    'pendingChartQuestionRef' | 'pendingDivinationQuestionRef' | 'executeDivination' | 'quickExecuteHomeTile'
  >,
) {
  const { resultOpenGeneration } = resultState;
  const { navigateToRoute, openHomeTileWorkbench } = navigation;
  const { openResult } = results;
  const { seededPerson } = selection;
  const { partnerSeed, setPartnerSeed } = dialogs;
  const { compatRelationship, setCompatRelationship, setCompatibilityMethod, setPreferredPersonalChartTab } = route;
  const { pendingChartQuestionRef, pendingDivinationQuestionRef, executeDivination, quickExecuteHomeTile } = execution;

  const beginAgentNavigation = () => {
    let generation = resultOpenGeneration.begin();
    const isCurrent = () => resultOpenGeneration.isCurrent(generation);
    return {
      isCurrent,
      navigateToRoute: (...args: Parameters<typeof navigateToRoute>) => {
        if (!isCurrent()) return;
        navigateToRoute(...args);
        generation = resultOpenGeneration.begin();
      },
      openResult: (ctx: Parameters<typeof openResult>[0]) => openResult(ctx, undefined, generation),
      openHomeTileWorkbench: (method: string) => {
        if (!isCurrent()) return;
        openHomeTileWorkbench(method);
        generation = resultOpenGeneration.begin();
      },
    };
  };
  const handleApplyLocalAgentRecommendation = async (payload: LocalAgentApplyPayload) => {
    const navigation = beginAgentNavigation();
    try {
      const { applyLocalAgentRecommendationAction } = await import('../workspace-agent-actions');
      await applyLocalAgentRecommendationAction(
        {
          seededPerson,
          partnerSeed,
          compatRelationship,
          pendingChartQuestionRef,
          pendingDivinationQuestionRef,
          setPartnerSeed,
          setCompatRelationship,
          setCompatibilityMethod,
          setPreferredPersonalChartTab,
          ...navigation,
          executeDivination,
          quickExecuteHomeTile,
        },
        payload,
      );
    } catch {
      if (navigation.isCurrent()) toast.error('无法应用这条建议，请稍后重试。');
    }
  };

  const handleOpenVisualResultFromAgent = async (trace: AgentToolTrace) => {
    const navigation = beginAgentNavigation();
    try {
      const { openVisualResultFromAgentAction } = await import('../workspace-agent-actions');
      await openVisualResultFromAgentAction(navigation, trace);
    } catch {
      if (navigation.isCurrent()) toast.error('无法打开盘面，请稍后重试。');
    }
  };

  return {
    handleOpenVisualResultFromAgent, handleApplyLocalAgentRecommendation,
  };
}
