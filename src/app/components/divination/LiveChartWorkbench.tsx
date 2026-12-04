import { Button } from '../../../components/ui/index';
import * as React from 'react';
import { ChevronDown, ChevronUp, SlidersHorizontal } from 'lucide-react';
import { cn } from '../../../lib/utils';
import { hasVisualBoardForResult } from '../boards/shared/board-registry';
import { getDefaultPromptTier, type LiveChartMethod, type PromptTier } from './LivePromptAiDock';
import { LiveStudioDock, StudioBoardHost, StudioError } from './LiveStudioResult';
import { RitualStageHeading } from './RitualStageShell';
import { hideBoardForMobileAssistant } from './studio-classes';
import { useLiveDivinationCalc } from './useLiveDivinationCalc';

export type { LiveChartMethod };

export function LiveChartWorkbench({ method, title, subtitle, payload, controls, mobilePrimary, mobileSummary, question = '',
  onChangeQuestion, onOpenConnect, showSubmitButton = false,
}: {
  method: LiveChartMethod; title?: string; subtitle?: string; payload: Record<string, unknown>;
  controls: React.ReactNode; mobilePrimary?: React.ReactNode; mobileSummary?: string; question?: string;
  onChangeQuestion?: (next: string) => void;
  onOpenConnect?: () => void;
  showSubmitButton?: boolean;
}) {
  const [promptTier, setPromptTier] = React.useState<PromptTier>(() => getDefaultPromptTier());
  const [open, setOpen] = React.useState(false);
  React.useEffect(() => setOpen(false), [method]);
  const calc = useLiveDivinationCalc({ method, enabled: true, payload, question, promptTier, autoSaveMode: 'on-engage' });
  const { loading, error, result } = calc;
  const Chevron = open ? ChevronUp : ChevronDown;
  const hasBoard = hasVisualBoardForResult(method, result);

  return <div className="live-chart-workbench grid min-w-0 gap-3 max-[680px]:gap-2">
    <RitualStageHeading title={title} subtitle={subtitle} />
    <div className="live-chart-toolbar flex min-w-0 flex-wrap items-center gap-2 rounded-xl border border-border bg-card p-2.5 max-lg:flex-col max-lg:items-stretch">
      {mobilePrimary && <div className="live-chart-mobile-bar hidden min-w-0 items-center justify-between gap-1.5 max-[680px]:flex">
        <div className="live-chart-mobile-primary min-w-0 flex-1">{mobilePrimary}</div>
        <div className="live-chart-mobile-meta flex shrink-0 items-center gap-1">
          {mobileSummary && <span className="live-chart-mobile-tag rounded-full border border-border bg-muted px-1.5 py-0.5 text-[11px] font-semibold">{mobileSummary}</span>}
          <Button type="button" variant="secondary" size="xs" className="live-chart-mobile-toggle" aria-expanded={open} onClick={() => setOpen((current) => !current)}>
            <SlidersHorizontal className="size-3" aria-hidden="true" />
            <span>{open ? '收起' : '参数'}</span>
            <Chevron className="size-3" aria-hidden="true" />
          </Button>
        </div>
      </div>}
      <div className={cn('live-chart-controls flex min-w-0 flex-wrap items-center gap-2 max-lg:flex-col max-lg:items-stretch',
        mobilePrimary && !open && 'is-mobile-collapsed max-[680px]:hidden')}>
        {controls}
      </div>
    </div>
    <div className={cn('live-chart-split grid min-w-0 items-start gap-3 lg:grid-cols-[minmax(0,1.38fr)_minmax(380px,0.96fr)] lg:gap-4',
      hideBoardForMobileAssistant)}>
      <div className="live-chart-board-col grid min-w-0 gap-2.5">
        <StudioError error={error} retry={calc.retry} />
        <div className={cn('live-chart-board-stage relative min-h-55 min-w-0 transition-opacity', loading && 'is-loading opacity-80')}>
          {loading && !hasBoard && <div className="live-chart-loader grid grid-cols-3 gap-2 rounded-xl border border-border bg-card p-3.5"
            role="status" aria-live="polite" aria-label="排盘加载中">
            {Array.from({ length: 9 }, (_, index) => <span key={index} className="ws-skeleton-block h-19 rounded-lg" />)}
          </div>}
          {loading && hasBoard && <span className="live-chart-refresh-badge pointer-events-none absolute top-3 right-3 z-10 size-3.5 rounded-full border-2 border-primary-strong border-r-transparent motion-safe:animate-spin" aria-hidden="true" />}
          <StudioBoardHost method={method} result={result} />
        </div>
      </div>
      <LiveStudioDock calc={calc} method={method} question={question} onChangeQuestion={onChangeQuestion}
        promptTier={promptTier} onChangePromptTier={setPromptTier} isUpdatingPrompt={!error && (loading || calc.updatingPrompt)}
        showArchiveSubmit={showSubmitButton} onOpenConnect={onOpenConnect} />
    </div>
  </div>;
}
