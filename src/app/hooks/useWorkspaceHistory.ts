import { toast } from '../../components/ui/toast';
import {
  deleteCompatibilityRecord, deleteDivinationRecord, type CompatibilityRecord,
  type DivinationRecord,
} from '../../v2-ui/cases-store';
import { type AgentChatSession } from '../../web-agent-storage';
import type { useWorkspaceResultState } from './useWorkspaceResultState';
import type { useWorkspaceDialogs } from './useWorkspaceDialogs';
import type { useWorkspaceNavigation } from './useWorkspaceNavigation';
import type { useWorkspaceRouteState } from './useWorkspaceRouteState';
import type { useWorkspaceResults } from './useWorkspaceResults';
import type { useWorkspaceChat } from './useWorkspaceChat';
import type { useCasesStore } from './useCasesStore';

export function useWorkspaceHistory(
  resultState: Pick<ReturnType<typeof useWorkspaceResultState>,
    'resultOpenGeneration'
  >,
  dialogs: Pick<ReturnType<typeof useWorkspaceDialogs>,
    'setShiyueRestorePayload'
  >,
  navigation: Pick<ReturnType<typeof useWorkspaceNavigation>,
    'selectDivinationMethod' | 'navigateToRoute'
  >,
  route: Pick<ReturnType<typeof useWorkspaceRouteState>,
    'activeDomainHint' | 'setCompatibilityMethod' | 'activeRoute'
  >,
  results: Pick<ReturnType<typeof useWorkspaceResults>,
    'openResult'
  >,
  chat: Pick<ReturnType<typeof useWorkspaceChat>,
    'handleAgentDeleteSession' | 'setActiveAgentSessionId'
  >,
  casesStore: Pick<ReturnType<typeof useCasesStore>,
    'setStoreRevision'
  >,
) {
  const { resultOpenGeneration } = resultState;
  const { navigateToRoute } = navigation;
  const { activeRoute } = route;
  const { handleAgentDeleteSession, setActiveAgentSessionId } = chat;
  const { setStoreRevision } = casesStore;

  const restoreContext = { route, navigation, dialogs, results, resultOpenGeneration };
  const handleSelectHistoryDivination = async (record: DivinationRecord) => {
    const generation = resultOpenGeneration.begin();
    try {
      const { restoreWorkspaceDivination } = await import('./useWorkspaceResultActions');
      await restoreWorkspaceDivination(restoreContext, record, generation);
    } catch {
      if (resultOpenGeneration.isCurrent(generation)) toast.error('恢复占卜历史失败，请稍后重试。');
    }
  };
  const handleSelectHistoryCompatibility = async (record: CompatibilityRecord) => {
    const generation = resultOpenGeneration.begin();
    try {
      const { restoreWorkspaceCompatibility } = await import('./useWorkspaceResultActions');
      await restoreWorkspaceCompatibility(restoreContext, record, generation);
    } catch {
      if (resultOpenGeneration.isCurrent(generation)) toast.error('恢复合盘历史失败，请稍后重试。');
    }
  };

  const handleDeleteHistoryRecord = async (
    kind: 'divination' | 'instant' | 'compatibility' | 'chat',
    id: string,
  ) => {
    try {
      if (kind === 'chat') {
        await handleAgentDeleteSession(id);
        return;
      }
      if (kind === 'compatibility') deleteCompatibilityRecord(id);
      else await deleteDivinationRecord(id);
      setStoreRevision((n) => n + 1);
    } catch {
      toast.error('删除历史记录失败，请稍后重试。');
    }
  };
  const handleSelectHistoryChat = (session: AgentChatSession) => {
    setActiveAgentSessionId(session.id);
    navigateToRoute('chat', {
      domain: activeRoute === 'history' ? 'history' : 'home',
      chatSessionId: session.id,
    });
  };

  return {
    handleSelectHistoryDivination, handleSelectHistoryCompatibility, handleSelectHistoryChat,
    handleDeleteHistoryRecord,
  };
}
