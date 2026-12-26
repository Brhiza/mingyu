import { StudioButton } from './StudioButton';
import { useMemo, useState, type ComponentProps, type ReactNode } from 'react';
import { getDefaultPromptTier, LivePromptAiDock, type PromptTier } from '../LivePromptAiDock';
import { BoardDetailCollectorProvider, BoardDetailUnifiedTrigger } from '../boards/shared/BoardPrimitives';
import { VisualBoard } from '../boards/shared/VisualBoard';
import { cn } from '../../../lib/utils';
import { useLiveDivinationCalc, type UseLiveDivinationCalcResult } from './useLiveDivinationCalc';
import { ritualMiniBtnClass } from './studio-classes';

export interface RitualReadingProps {
  mode: import('./RitualStage').AltarMode; showSubmitButton?: boolean;
  buildPayload: () => Record<string, unknown>;
  question?: string;
  onChangeQuestion?: (next: string) => void;
  onOpenConnect?: () => void;
  onChangeMode: (next: RitualReadingProps['mode']) => void;
}

export function StudioError({ error, retry }: { error: unknown; retry: () => void }) {
  if (typeof error !== 'string' || !error) return null;
  return <div role="alert" className="workspace-ui-form-error live-chart-error flex flex-wrap items-center justify-between gap-2">
    <span>{error}</span>
    <StudioButton className={ritualMiniBtnClass} onClick={retry}>重试</StudioButton>
  </div>;
}

export function LiveStudioDock({ calc, onChangeQuestion, isUpdatingPrompt, ...props }: Omit<
  ComponentProps<typeof LivePromptAiDock>,
  'rawPromptText' | 'supportsClassics' | 'boardSignature' | 'recordId' | 'onUserEngage' | 'onChangeQuestion' | 'isUpdatingPrompt'
> & { calc: UseLiveDivinationCalcResult; onChangeQuestion?: (next: string) => void; isUpdatingPrompt?: boolean; }) {
  return <LivePromptAiDock {...props} rawPromptText={calc.rawPromptText} savedResult={calc.result}
    onChangeQuestion={(next) => onChangeQuestion?.(next)} supportsClassics={calc.supportsClassics}
    isUpdatingPrompt={isUpdatingPrompt ?? (calc.loading || calc.updatingPrompt)} boardSignature={calc.boardSignature}
    recordId={calc.recordId} onUserEngage={calc.saveHistoryNow} />;
}

export function StudioBoardHost({ method, result }: { method: string; result: unknown }) {
  return (
    <div className="live-chart-board-host min-w-0">
      <BoardDetailCollectorProvider key={method}>
        <VisualBoard method={method} result={result} />
        <BoardDetailUnifiedTrigger label="详细依据与典籍" dialogTitle="盘面依据与典籍参考" />
      </BoardDetailCollectorProvider>
    </div>
  );
}

export function AltarBoard({ method, calc, fallback }: {
  method: string; calc: UseLiveDivinationCalcResult; fallback?: ReactNode;
}) {
  return <>
    <StudioError error={calc.error} retry={calc.retry} />
    <div className={cn('ssgw-altar-board-stage relative w-full min-w-0', calc.loading && 'grid min-h-45 place-items-center')}>
      {calc.loading && !calc.result && fallback}
      <StudioBoardHost method={method} result={calc.result} />
    </div>
  </>;
}

export function useRitualResult(
  method: 'ssgw' | 'sanshan-shengbei',
  ready: boolean,
  buildPayload: () => Record<string, unknown>,
  question: string,
  manual: boolean,
) {
  const [promptTier, setPromptTier] = useState<PromptTier>(() => getDefaultPromptTier());
  const payload = useMemo(() => ready ? buildPayload() : {}, [ready, buildPayload]);
  const calc = useLiveDivinationCalc({
    method, enabled: ready, payload, question, promptTier, autoSaveMode: manual ? 'on-engage' : 'immediate',
  });
  return { calc, promptTier, onChangePromptTier: setPromptTier };
}
