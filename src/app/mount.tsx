import * as React from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { WorkspaceApp } from './WorkspaceApp';
import { WorkspaceErrorBoundary } from './components/WorkspaceErrorBoundary';
import { WorkspaceModalProvider } from './contexts/WorkspaceModalContext';

let mountedRoot: Root | null = null;

export function mountWorkspaceReactApp(): void {
  const mountRoot = document.querySelector<HTMLElement>('#v2-workspace-root');
  if (!mountRoot) return;

  mountedRoot?.unmount();
  mountedRoot = createRoot(mountRoot);
  mountedRoot.render(
    <React.StrictMode>
      <WorkspaceErrorBoundary>
        <WorkspaceModalProvider>
          <WorkspaceApp />
        </WorkspaceModalProvider>
      </WorkspaceErrorBoundary>
    </React.StrictMode>,
  );
}
