import * as React from 'react';
import { toast } from '../../components/ui/toast';
import { type AgentToolTrace } from '../../web/web-agent-storage';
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
    'pendingChartQuestionRef' | 'pendingChartAutoAiRef' | 'pendingDivinationQuestionRef' | 'executeDivination' | 'quickExecuteHomeTile'
  >,
) {
  const { resultOpenGeneration } = resultState;
  const { navigateToRoute, openHomeTileWorkbench } = navigation;
  const { openResult } = results;
  const { seededPerson } = selection;
  const { partnerSeed, setPartnerSeed } = dialogs;
  const { compatRelationship, setCompatRelationship, setCompatibilityMethod, setPreferredPersonalChartTab } = route;
  const {
    pendingChartQuestionRef, pendingChartAutoAiRef, pendingDivinationQuestionRef,
    executeDivination, quickExecuteHomeTile,
  } = execution;
  const [fortuneAutoAi, setFortuneAutoAi] = React.useState<{ token: number; question?: string } | null>(null);
  const fortuneAutoSeqRef = React.useRef(0);
  const consumeFortuneAutoAi = React.useCallback((token: number) => {
    setFortuneAutoAi((current) => (current?.token === token ? null : current));
  }, []);

  const beginAgentNavigation = () => {
    let generation = resultOpenGeneration.begin();
    const isCurrent = () => resultOpenGeneration.isCurrent(generation);
    function continueAfter<Args extends unknown[]>(navigate: (...args: Args) => void) {
      return (...args: Args) => {
        if (!isCurrent()) return;
        navigate(...args);
        generation = resultOpenGeneration.begin();
      };
    }
    return {
      isCurrent, navigateToRoute: continueAfter(navigateToRoute),
      openHomeTileWorkbench: continueAfter(openHomeTileWorkbench),
      openResult: (ctx: Parameters<typeof openResult>[0]) => openResult(ctx, undefined, generation),
    };
  };
  async function runAgentNavigation(
    failure: string,
    action: (actions: typeof import('../workspace-agent-actions'), navigation: ReturnType<typeof beginAgentNavigation>) => Promise<void>,
  ) {
    const navigation = beginAgentNavigation();
    try {
      await action(await import('../workspace-agent-actions'), navigation);
    } catch (error) {
      if (!navigation.isCurrent()) return;
      let recovery: string | undefined;
      try {
        const { repromptRecoveryMessage } = await import('../../core/reprompt-recovery');
        recovery = repromptRecoveryMessage(error);
      } catch {
        // 加载错误文案模块失败时回退到通用提示
      }
      if (navigation.isCurrent()) toast.error(recovery ?? failure);
    }
  }

  const handleApplyLocalAgentRecommendation = (payload: LocalAgentApplyPayload) =>
    runAgentNavigation('无法应用这条建议，请稍后重试。', ({ applyLocalAgentRecommendationAction }, navigation) =>
      applyLocalAgentRecommendationAction({
        ...navigation, seededPerson, partnerSeed, compatRelationship, pendingChartQuestionRef,
        pendingChartAutoAiRef, pendingDivinationQuestionRef, setPartnerSeed, setCompatRelationship,
        setCompatibilityMethod, setPreferredPersonalChartTab, executeDivination, quickExecuteHomeTile,
        onOpenFortuneAutoAi: ({ scope, question, autoStartAi }) => {
          navigateToRoute('fortune', { featureId: 'fortune', method: 'fortune', domain: 'fortune', fortuneScope: scope });
          if (autoStartAi) {
            setFortuneAutoAi({ token: ++fortuneAutoSeqRef.current, ...(question ? { question } : {}) });
          }
        },
      }, payload));

  const handleOpenVisualResultFromAgent = (trace: AgentToolTrace) =>
    runAgentNavigation('无法核验原盘，记录已保留。请核对原始资料后重新排盘。', ({ openVisualResultFromAgentAction }, navigation) =>
      openVisualResultFromAgentAction(navigation, trace));

  return {
    handleOpenVisualResultFromAgent,
    handleApplyLocalAgentRecommendation,
    fortuneAutoAi,
    consumeFortuneAutoAi,
  };
}
