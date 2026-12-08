import * as React from 'react';
import { WorkspaceSkeleton } from '../WorkspaceSkeleton';
import type { useInteractiveLiuyaoParts } from './ManualCastStudio';
import type { generateRandomSanshanCast, SanshanShengbeiStudioProps } from './SanshanShengbeiStudio';

type LiuyaoCastOptions = Parameters<typeof useInteractiveLiuyaoParts>[0];
type LiuyaoParts = ReturnType<typeof useInteractiveLiuyaoParts>;

export const CardDrawStudio = React.lazy(() =>
  import('./CardDrawStudio').then((module) => ({ default: module.CardDrawStudio })),
);
export const LiveChartWorkbench = React.lazy(() =>
  import('./LiveChartWorkbench').then((module) => ({ default: module.LiveChartWorkbench })),
);

export const ManualCastStudio = React.lazy(async () => {
  const { useInteractiveLiuyaoParts } = await import('./ManualCastStudio');
  return {
    default: function ManualCastStudio({ cast, children }: {
      cast: LiuyaoCastOptions;
      children: (parts: LiuyaoParts) => React.ReactNode;
    }) {
      const parts = useInteractiveLiuyaoParts(cast);
      return children(parts);
    },
  };
});

export const SanshanShengbeiStudio = React.lazy(async () => {
  const module = await import('./SanshanShengbeiStudio');
  return {
    default: function SanshanShengbeiStudio({ onRandomizeAll, ...props }: Omit<SanshanShengbeiStudioProps, 'onRandomizeAll'> & {
      onRandomizeAll: (generate: typeof generateRandomSanshanCast) => void;
    }) {
      return <module.SanshanShengbeiStudio {...props}
        onRandomizeAll={() => onRandomizeAll(module.generateRandomSanshanCast)} />;
    },
  };
});

export function DivinationStudioFallback({ question }: { question?: string }) {
  return (
    <>
      {question ? <span className="sr-only">{question}</span> : null}
      <WorkspaceSkeleton variant="studio" className="mx-auto w-full max-w-[860px]" />
    </>
  );
}
