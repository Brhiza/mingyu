import * as React from 'react';
import { cn } from '../../../lib/utils';
import type { ExtraSchoolField } from '../../../web/method-school-rules';
import { hasVisualBoardForResult } from '../boards/shared/board-registry';
import { DivinationSettingsButton } from './DivinationSettingsButton';
import { getDefaultPromptTier, type LiveChartMethod, type PromptTier } from '../LivePromptAiDock';
import { LiveStudioDock, StudioBoardHost, StudioError } from './LiveStudioResult';
import { RitualStageHeading } from './RitualStageShell';
import { hideBoardForMobileAssistant } from './studio-classes';
import { useLiveDivinationCalc } from './useLiveDivinationCalc';

export type { LiveChartMethod };

export function LiveChartWorkbench({ method, title, subtitle, payload, controls, mobileControls, mobilePrimary, question = '',
  onChangeQuestion, onOpenConnect, extraSchoolFields,
}: {
  method: LiveChartMethod; title?: string; subtitle?: string; payload: Record<string, unknown>;
  controls: React.ReactNode; mobileControls?: React.ReactNode; mobilePrimary?: React.ReactNode; question?: string;
  onChangeQuestion?: (next: string) => void;
  onOpenConnect?: () => void;
  showSubmitButton?: boolean;
  extraSchoolFields?: readonly ExtraSchoolField[];
}) {
  const [promptTier, setPromptTier] = React.useState<PromptTier>(() => getDefaultPromptTier());
  const calc = useLiveDivinationCalc({ method, enabled: true, payload, question, promptTier, autoSaveMode: 'on-engage' });
  const { loading, error, result } = calc;
  const hasBoard = hasVisualBoardForResult(method, result);

  return <div className="live-chart-workbench grid min-w-0 gap-3 max-[679px]:gap-1.5">
    <RitualStageHeading title={title} subtitle={subtitle} />
    <div className="live-chart-toolbar flex min-w-0 flex-wrap items-start justify-between gap-1.5 rounded-xl border border-border bg-popover px-2 py-1.5 lg:gap-2 lg:px-2.5 lg:py-2 max-[679px]:flex-col max-[679px]:items-stretch">
      {mobilePrimary && <div className="live-chart-mobile-bar hidden min-w-0 items-center justify-between gap-1.5 max-[679px]:flex">
        <div className="live-chart-mobile-primary min-w-0 flex-1 overflow-hidden">
          {mobilePrimary}
        </div>
        <DivinationSettingsButton method={method} extraFields={extraSchoolFields}>
          {mobileControls}
        </DivinationSettingsButton>
      </div>}
      <div className={cn('live-chart-controls flex min-w-0 flex-1 flex-wrap items-center gap-1.5 lg:gap-2 max-[679px]:flex-col max-[679px]:items-stretch',
        mobilePrimary && 'max-[679px]:hidden')}>
        {controls}
      </div>
      <DivinationSettingsButton
        method={method}
        extraFields={extraSchoolFields}
        className={cn('max-[679px]:self-end', mobilePrimary && 'max-[679px]:hidden')}
      />
    </div>
    <div className={cn('live-chart-split grid min-w-0 items-start gap-3 max-[679px]:gap-2 lg:gap-4',
      hideBoardForMobileAssistant)}>
      <div className="live-chart-board-col grid min-w-0 gap-2.5 max-[679px]:gap-1.5">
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
        onOpenConnect={onOpenConnect} />
    </div>
  </div>;
}
