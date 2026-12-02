import * as React from 'react';
import {
  closePlaceModalSession, closeQuestionInspirationSession, closeTermModalSession,
  getModalBusSnapshot, subscribeModalBus,
} from '../modal-bus';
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
  const { place, inspiration, term } = React.useSyncExternalStore(
    subscribeModalBus,
    getModalBusSnapshot,
    getModalBusSnapshot,
  );

  return (
    <div
      className="contents"
      onFocus={(event) => {
        // Keep the fallback's focus inside its layer so Radix doesn't dismiss the underlying dialog.
        if (event.target.closest('[role="dialog"][aria-modal="true"]')) event.stopPropagation();
      }}
    >
      {place && (
        <ChunkErrorBoundary key={place.key} resetKey={`place-${place.key}`} modal onReset={() => closePlaceModalSession(place.key)}>
          <React.Suspense fallback={null}>
            <BirthPlaceModal session={place} />
          </React.Suspense>
        </ChunkErrorBoundary>
      )}
      {inspiration && (
        <ChunkErrorBoundary key={inspiration.key} resetKey={`inspiration-${inspiration.key}`} modal onReset={() => closeQuestionInspirationSession(inspiration.key)}>
          <React.Suspense fallback={null}>
            <QuestionInspirationModal session={inspiration} />
          </React.Suspense>
        </ChunkErrorBoundary>
      )}
      {term && (
        <ChunkErrorBoundary key={term.key} resetKey={`term-${term.key}`} modal onReset={() => {
          if (getModalBusSnapshot().term?.key === term.key) closeTermModalSession();
        }}>
          <React.Suspense fallback={null}>
            <TermDetailModal session={term} />
          </React.Suspense>
        </ChunkErrorBoundary>
      )}
    </div>
  );
}
