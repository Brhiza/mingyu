import { createContext, useContext, useMemo, type ReactNode } from 'react';
import type { WorkspaceController } from '../hooks/useWorkspaceController';

export type WorkspaceShellSlice = Omit<WorkspaceController, 'resultState' | 'results' | 'chat' | 'agent'>;
export type WorkspaceResultSlice = Pick<WorkspaceController, 'resultState' | 'results'>;
export type WorkspaceChatSlice = Pick<WorkspaceController, 'chat' | 'agent'>;

const ShellCtx = createContext<WorkspaceShellSlice | null>(null);
const ResultCtx = createContext<WorkspaceResultSlice | null>(null);
const ChatCtx = createContext<WorkspaceChatSlice | null>(null);

function req<T>(value: T | null): T {
  if (!value) throw new Error('工作台视图必须在 WorkspaceProvider 上下文中使用。');
  return value;
}

export function WorkspaceProvider({ value, children }: { value: WorkspaceController; children: ReactNode }) {
  const {
    appearance, route, navigation, browser, casesStore, selection,
    execution, history, dialogs, openNewCase, closeModalAndNavigate,
    resultState, results, chat, agent,
  } = value;
  const shell = useMemo<WorkspaceShellSlice>(() => ({
    appearance, route, navigation, browser, casesStore, selection,
    execution, history, dialogs, openNewCase, closeModalAndNavigate,
  }), [appearance, route, navigation, browser, casesStore, selection, execution, history, dialogs, openNewCase, closeModalAndNavigate]);
  const result = useMemo<WorkspaceResultSlice>(() => ({ resultState, results }), [resultState, results]);
  const chatSlice = useMemo<WorkspaceChatSlice>(() => ({ chat, agent }), [chat, agent]);

  return (
    <ShellCtx.Provider value={shell}>
      <ResultCtx.Provider value={result}>
        <ChatCtx.Provider value={chatSlice}>{children}</ChatCtx.Provider>
      </ResultCtx.Provider>
    </ShellCtx.Provider>
  );
}

export const useWorkspaceShell = () => req(useContext(ShellCtx));
export const useOptionalWorkspaceShell = () => useContext(ShellCtx);
export const useWorkspaceResult = () => req(useContext(ResultCtx));
export const useWorkspaceChatState = () => req(useContext(ChatCtx));

export function useOptionalWorkspace(): WorkspaceController | null {
  const shell = useContext(ShellCtx);
  const result = useContext(ResultCtx);
  const chat = useContext(ChatCtx);
  return useMemo(() => (shell && result && chat ? { ...shell, ...result, ...chat } : null), [shell, result, chat]);
}

export const useWorkspace = (): WorkspaceController => req(useOptionalWorkspace());
