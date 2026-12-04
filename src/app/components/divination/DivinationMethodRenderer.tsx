import * as React from 'react';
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
  return <div role="status" className="px-4 py-3 text-sm text-muted-foreground">
    正在加载占卜工作台…
    {question && <p>{question}</p>}
  </div>;
}
