import * as React from 'react';
import { ChunkErrorBoundary } from '../components/WorkspaceSkeleton';
import { useWorkspace } from '../contexts/WorkspaceContext';

const CasesDrawer = React.lazy(() =>
  import('../components/CasesDrawer').then((m) => ({ default: m.CasesDrawer })),
);

export function WorkspaceCaseDrawer() {
  const { casesStore, dialogs, selection, execution, openNewCase, closeModalAndNavigate } = useWorkspace();
  const { personalCases } = casesStore;
  const { handleFillCase, closeCasesDrawer, setCaseEditorState, drawerTab, drawerFillTarget } = dialogs;
  const { handleToggleCasePin, handleDeleteCase } = selection;
  const { openChartForCase } = execution;
  return (
    <>
        {/* 5. 表单内「从档案调取」临时抽屉选择器（仅在请求填表时按需加载） */}
        {drawerTab === 'cases' ? (
          <ChunkErrorBoundary resetKey="cases-drawer" modal onReset={closeCasesDrawer}>
            <React.Suspense fallback={null}>
              <CasesDrawer
                open
                onOpenChange={(next) => { if (!next) closeCasesDrawer(); }}
                cases={personalCases}
                fillTarget={drawerFillTarget}
                onNewCase={openNewCase}
                onEditCase={(record) => setCaseEditorState({ open: true, editingCase: record })}
                onFillCase={handleFillCase}
                onOpenChart={(record) => closeModalAndNavigate(closeCasesDrawer, () => openChartForCase(record))}
                onTogglePin={handleToggleCasePin}
                onDeleteCase={handleDeleteCase}
              />
            </React.Suspense>
          </ChunkErrorBoundary>
        ) : null}
    </>
  );
}
