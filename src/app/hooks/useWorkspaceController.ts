import * as React from 'react';
import { useCasesStore } from './useCasesStore';
import { useWorkspacePreferences } from './useWorkspacePreferences';
import { useWorkspaceRouteState } from './useWorkspaceRouteState';
import { useWorkspaceDialogs } from './useWorkspaceDialogs';
import { useWorkspaceChat } from './useWorkspaceChat';
import { useWorkspaceResultState } from './useWorkspaceResultState';
import { useWorkspaceCaseSelection } from './useWorkspaceCaseSelection';
import { useWorkspaceNavigation } from './useWorkspaceNavigation';
import { useWorkspaceResults } from './useWorkspaceResults';
import { useWorkspaceBrowserNavigation } from './useWorkspaceBrowserNavigation';
import { useWorkspaceExecution } from './useWorkspaceExecution';
import { useWorkspaceHistory } from './useWorkspaceHistory';
import { useWorkspaceAgentNavigation } from './useWorkspaceAgentNavigation';

/**
 * 组装工作台全部全局状态与动作切片，通过 `WorkspaceProvider` 向壳层视图分发，避免顶层 props 链透传。
 */
export function useWorkspaceController() {
  const appearance = useWorkspacePreferences();
  const { preferences } = appearance;
  const route = useWorkspaceRouteState(preferences);
  const casesStore = useCasesStore();
  const dialogs = useWorkspaceDialogs();
  const chat = useWorkspaceChat(route, casesStore);
  const resultState = useWorkspaceResultState(route);
  const selection = useWorkspaceCaseSelection(casesStore, chat, dialogs, route, resultState);
  const navigation = useWorkspaceNavigation(route, chat, resultState, dialogs, casesStore);
  const results = useWorkspaceResults(resultState, preferences, route, navigation, dialogs, selection.seedPersonalForm);
  const browser = useWorkspaceBrowserNavigation(route, resultState, dialogs, preferences, chat, navigation, results);
  const execution = useWorkspaceExecution(resultState, casesStore, navigation, route, results, dialogs, selection);
  const history = useWorkspaceHistory(resultState, dialogs, navigation, route, results, chat);
  const agent = useWorkspaceAgentNavigation(resultState, navigation, results, selection, dialogs, route, execution);

  const openNewCase = React.useCallback(
    () => dialogs.setCaseEditorState({ open: true, editingCase: null }),
    [dialogs.setCaseEditorState],
  );
  const closeModalAndNavigate = React.useCallback((close: () => void, navigate: () => void) => {
    dialogs.parkModalHistoryGuard();
    close();
    navigate();
  }, [dialogs.parkModalHistoryGuard]);

  return React.useMemo(() => ({
    appearance,
    route,
    casesStore,
    dialogs,
    chat,
    resultState,
    selection,
    navigation,
    results,
    browser,
    execution,
    history,
    agent,
    openNewCase,
    closeModalAndNavigate,
  }), [
    appearance,
    route,
    casesStore,
    dialogs,
    chat,
    resultState,
    selection,
    navigation,
    results,
    browser,
    execution,
    history,
    agent,
    openNewCase,
    closeModalAndNavigate,
  ]);
}

export type WorkspaceController = ReturnType<typeof useWorkspaceController>;
