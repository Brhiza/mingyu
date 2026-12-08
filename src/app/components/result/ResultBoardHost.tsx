import * as React from 'react';
import { flushSync } from 'react-dom';
import type { MultiCompatData } from '../../../web/workspace/multi-compat';
import { ChunkErrorBoundary, WorkspaceSkeleton } from '../WorkspaceSkeleton';
import { BoardDetailCollectorProvider } from '../boards/shared/BoardPrimitives';
import { hasVisualBoardForResult } from '../boards/shared/board-registry';
import { VisualBoard } from '../boards/shared/VisualBoard';
import { ResultReport } from './ResultReport';
import type { ResultSession } from './useResultCalculation';

const LazyCompatOverviewBoard = React.lazy(() =>
  import('../boards/natal-east/CompatOverviewBoard').then(({ CompatOverviewBoard }) => ({
    default: CompatOverviewBoard,
  })),
);

export function ResultBoardHost({ session }: { session: ResultSession }) {
  const { board, loading, latestPayload, mode, currentCtx } = session.state;
  const overview = board?.result.data as MultiCompatData | undefined;
  const isOverview = overview?.kind === 'multi-compat';
  const hasVisual = Boolean(board && (isOverview || hasVisualBoardForResult(board.method, board.result)));
  const question = typeof latestPayload.question === 'string' ? latestPayload.question : '';
  const person = mode === 'personal' ? currentCtx?.person : undefined;
  const personName = person && !person.generatedName && person.name?.trim() ? person.name.trim() : undefined;

  if (!board) return null;

  if (isOverview && overview) {
    return (
      <div className="board-view result-board-frame w-full min-w-0" aria-busy={loading ? true : undefined}>
        <ChunkErrorBoundary resetKey="compat-overview">
          <React.Suspense fallback={<WorkspaceSkeleton variant="studio" />}>
            <LazyCompatOverviewBoard
              data={overview}
              selectedSystems={session.state.selectedCompatSystems}
              onToggleSystems={(systems) => session.setCompatSystems(systems)}
              onRetrySystem={(id) => session.retryCompatSystem(id, overview)}
              onOpenSystemTab={(method) => flushSync(() => session.selectTab(method))}
            />
          </React.Suspense>
        </ChunkErrorBoundary>
      </div>
    );
  }

  const inner = (
    <>
      {hasVisual ? (
        <div className="board-view result-board-frame w-full min-w-0" aria-busy={loading ? true : undefined}>
          <VisualBoard method={board.method} result={board.result} personName={personName} />
        </div>
      ) : null}
      {board.method !== 'minglu' ? (
        <ResultReport board={board} inDialog={hasVisual} question={question} />
      ) : null}
    </>
  );

  return hasVisual && board.method !== 'minglu' ? (
    <BoardDetailCollectorProvider key={board.method}>{inner}</BoardDetailCollectorProvider>
  ) : inner;
}
