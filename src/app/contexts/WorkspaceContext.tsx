import * as React from 'react';
import type { WorkspaceController } from '../hooks/useWorkspaceController';

const WorkspaceContext = React.createContext<WorkspaceController | null>(null);

export function WorkspaceProvider({
  value,
  children,
}: {
  value: WorkspaceController;
  children: React.ReactNode;
}) {
  const {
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
  } = value;
  const memoizedValue = React.useMemo<WorkspaceController>(() => ({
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
  return <WorkspaceContext.Provider value={memoizedValue}>{children}</WorkspaceContext.Provider>;
}

export function useWorkspace(): WorkspaceController {
  const context = React.useContext(WorkspaceContext);
  if (!context) {
    throw new Error('工作台视图必须在 WorkspaceProvider 上下文中使用。');
  }
  return context;
}

export function useOptionalWorkspace(): WorkspaceController | null {
  return React.useContext(WorkspaceContext);
}
