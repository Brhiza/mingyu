import * as React from 'react';
import { useWorkspaceModals, useWorkspaceModalSnapshot } from '../contexts/WorkspaceModalContext';
import { ChunkErrorBoundary } from './WorkspaceSkeleton';

const BirthPlaceModal = React.lazy(() =>
  import('./BirthPlaceModal').then((module) => ({ default: module.BirthPlaceModal })),
);
const QuestionInspirationModal = React.lazy(() =>
  import('./QuestionInspirationModal').then((module) => ({ default: module.QuestionInspirationModal })),
);
const TermDetailModal = React.lazy(() =>
  import('./TermDetailModal').then((module) => ({ default: module.TermDetailModal })),
);

export function PortalModalsHost() {
  const { place, inspiration, term } = useWorkspaceModalSnapshot();
  const modals = useWorkspaceModals();

  return (
    <div
      className="contents"
      onFocus={(event) => {
        // Keep the fallback's focus inside its layer so Radix doesn't dismiss the underlying dialog.
        if (event.target.closest('[role="dialog"][aria-modal="true"]')) event.stopPropagation();
      }}
    >
      {place && (
        <ChunkErrorBoundary key={place.key} resetKey={`place-${place.key}`} modal onReset={() => modals.close('place', place.key)}>
          <React.Suspense fallback={null}>
            <BirthPlaceModal session={place} />
          </React.Suspense>
        </ChunkErrorBoundary>
      )}
      {inspiration && (
        <ChunkErrorBoundary key={inspiration.key} resetKey={`inspiration-${inspiration.key}`} modal onReset={() => modals.close('inspiration', inspiration.key)}>
          <React.Suspense fallback={null}>
            <QuestionInspirationModal session={inspiration} />
          </React.Suspense>
        </ChunkErrorBoundary>
      )}
      {term && (
        <ChunkErrorBoundary key={term.key} resetKey={`term-${term.key}`} modal onReset={() => modals.close('term', term.key)}>
          <React.Suspense fallback={null}>
            <TermDetailModal session={term} />
          </React.Suspense>
        </ChunkErrorBoundary>
      )}
    </div>
  );
}
