import {
  Button,
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../../components/ui/index';
import * as React from 'react';
import { RotateCcw, SlidersHorizontal } from 'lucide-react';
import { cn } from '../../../lib/utils';
import type { ExtraSchoolField } from '../../../web/method-school-rules';
import { useWorkspaceDetailDismiss } from '../../contexts/WorkspaceModalContext';
import {
  MethodSchoolSettingsSections,
  PageSchoolSettingsButton,
  useMethodSchoolSettings,
} from '../shared/PageSchoolSettingsButton';
import { hasVisualBoardForResult } from '../boards/shared/board-registry';
import { getDefaultPromptTier, type LiveChartMethod, type PromptTier } from './LivePromptAiDock';
import { LiveStudioDock, StudioBoardHost, StudioError } from './LiveStudioResult';
import { RitualStageHeading } from './RitualStageShell';
import { hideBoardForMobileAssistant } from './studio-classes';
import { useLiveDivinationCalc } from './useLiveDivinationCalc';

export type { LiveChartMethod };

export function LiveChartWorkbench({ method, title, subtitle, payload, controls, mobileControls, mobilePrimary, question = '',
  onChangeQuestion, onOpenConnect, showSubmitButton = false, extraSchoolFields, hasExtraControls = true,
}: {
  method: LiveChartMethod; title?: string; subtitle?: string; payload: Record<string, unknown>;
  controls: React.ReactNode; mobileControls?: React.ReactNode; mobilePrimary?: React.ReactNode; question?: string;
  onChangeQuestion?: (next: string) => void;
  onOpenConnect?: () => void;
  showSubmitButton?: boolean;
  extraSchoolFields?: readonly ExtraSchoolField[];
  hasExtraControls?: boolean;
}) {
  const [promptTier, setPromptTier] = React.useState<PromptTier>(() => getDefaultPromptTier());
  const [open, setOpen] = React.useState(false);
  React.useEffect(() => setOpen(false), [method]);
  useWorkspaceDetailDismiss(open, setOpen);
  const { rules, sections, customCount, hasSchoolSettings, pageTitle, updateRule, resetCurrentPage } =
    useMethodSchoolSettings(method, undefined, extraSchoolFields);
  const calc = useLiveDivinationCalc({ method, enabled: true, payload, question, promptTier, autoSaveMode: 'on-engage' });
  const { loading, error, result } = calc;
  const hasBoard = hasVisualBoardForResult(method, result);
  const showMobileSettings = hasExtraControls || hasSchoolSettings;
  const mobileButtonLabel = hasExtraControls && hasSchoolSettings ? '参数设置'
    : hasExtraControls ? '参数'
    : '流派';
  const sheetTitle = hasExtraControls && hasSchoolSettings ? `${pageTitle} · 参数与流派`
    : hasExtraControls ? `${pageTitle} · 排盘参数`
    : `${pageTitle} · 流派设置`;

  return <div className="live-chart-workbench grid min-w-0 gap-3 max-[680px]:gap-1.5">
    <RitualStageHeading title={title} subtitle={subtitle} />
    <div className="live-chart-toolbar flex min-w-0 flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-popover p-2 max-[680px]:px-2 max-[680px]:py-1.5 max-lg:flex-col max-lg:items-stretch">
      {mobilePrimary && <div className="live-chart-mobile-bar hidden min-w-0 items-center justify-between gap-1.5 max-[680px]:flex">
        <div className="live-chart-mobile-primary min-w-0 flex-1 overflow-hidden">
          {mobilePrimary}
        </div>
        {showMobileSettings ? (
          <Button
            type="button"
            variant="secondary"
            size="xs"
            className="live-chart-mobile-toggle h-8 min-h-8 shrink-0 gap-1.5 px-2.5"
            aria-expanded={open}
            onClick={() => setOpen(true)}
          >
            <SlidersHorizontal className="size-3.5" aria-hidden="true" />
            <span>{mobileButtonLabel}</span>
            {customCount > 0 ? (
              <span className="rounded-full bg-primary/14 px-1.5 text-[10.5px] font-bold text-primary-strong tabular-nums">
                {customCount}
              </span>
            ) : null}
          </Button>
        ) : null}
      </div>}
      <div className={cn('live-chart-controls flex min-w-0 flex-1 flex-wrap items-center gap-2 max-lg:flex-col max-lg:items-stretch',
        mobilePrimary && 'max-[680px]:hidden')}>
        {controls}
      </div>
      <PageSchoolSettingsButton method={method} extraFields={extraSchoolFields} className="shrink-0 max-lg:self-end max-[680px]:hidden" />
    </div>
    {open && showMobileSettings ? (
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-[560px]" aria-label={sheetTitle}>
          <DialogHeader>
            <DialogTitle>{sheetTitle}</DialogTitle>
          </DialogHeader>
          <DialogBody className="flex flex-col gap-3.5">
            {hasExtraControls ? (mobileControls ?? controls) : null}
            {hasSchoolSettings ? (
              <MethodSchoolSettingsSections
                sections={sections}
                rules={rules}
                extraFields={extraSchoolFields}
                updateRule={updateRule}
              />
            ) : null}
          </DialogBody>
          <DialogFooter className="flex items-center justify-between gap-2">
            {hasSchoolSettings ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={customCount === 0}
                onClick={() => void resetCurrentPage()}
              >
                <RotateCcw className="size-3.5" aria-hidden="true" />
                <span>恢复本页默认</span>
              </Button>
            ) : <span />}
            <Button type="button" variant="primary" size="sm" onClick={() => setOpen(false)}>
              完成
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    ) : null}
    <div className={cn('live-chart-split grid min-w-0 items-start gap-3 max-[680px]:gap-2 lg:gap-4',
      hideBoardForMobileAssistant)}>
      <div className="live-chart-board-col grid min-w-0 gap-2.5 max-[680px]:gap-1.5">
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
