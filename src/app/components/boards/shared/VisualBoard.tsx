import * as React from 'react';
import { ChunkErrorBoundary, WorkspaceSkeleton } from '../../WorkspaceSkeleton';
import { getReactBoardRegistration } from './board-registry';
import { resolveBoardPayload } from './types';

export interface VisualBoardProps {
  method: string;
  result: unknown;
  personName?: string;
  className?: string;
  fallback?: React.ReactNode;
}

export function VisualBoard({ method, result, personName, className, fallback }: VisualBoardProps) {
  if (!result) return null;
  const { effectiveMethod, data, result: resolvedResult } = resolveBoardPayload(method, result);
  const reg = getReactBoardRegistration(effectiveMethod);
  if (!reg) return null;

  const BoardComponent = reg.component;
  const content = (
    <ChunkErrorBoundary resetKey={`board-${effectiveMethod}`}>
      <React.Suspense fallback={fallback ?? <WorkspaceSkeleton variant="studio" />}>
        <BoardComponent method={effectiveMethod} data={data} result={resolvedResult} personName={personName} />
      </React.Suspense>
    </ChunkErrorBoundary>
  );

  return className ? <div className={className}>{content}</div> : content;
}
