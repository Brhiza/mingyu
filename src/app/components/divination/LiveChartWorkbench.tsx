import * as React from 'react';
import { ChevronDown, ChevronUp, SlidersHorizontal } from 'lucide-react';
import { cn } from '../../../lib/utils';
import { clearVisualBoard, renderVisualBoard } from '../../../web-boards';
import { getDefaultPromptTier, LivePromptAiDock, type LiveChartMethod, type PromptTier } from './LivePromptAiDock';
import { useLiveDivinationCalc } from './useLiveDivinationCalc';

export type { LiveChartMethod };

export function LiveChartWorkbench({
  method,
  title,
  subtitle,
  payload,
  controls,
  mobilePrimary,
  mobileSummary,
  question = '',
  onChangeQuestion,
  onOpenConnect,
  showSubmitButton = false,
}: {
  method: LiveChartMethod;
  title?: string;
  subtitle?: string;
  payload: Record<string, unknown>;
  controls: React.ReactNode;
  mobilePrimary?: React.ReactNode;
  mobileSummary?: string;
  question?: string;
  onChangeQuestion?: (next: string) => void;
  onOpenConnect?: () => void;
  showSubmitButton?: boolean;
}) {
  const hostRef = React.useRef<HTMLDivElement | null>(null);
  const [hasBoard, setHasBoard] = React.useState(false);
  const [promptTier, setPromptTier] = React.useState<PromptTier>(() => getDefaultPromptTier());
  const [mobileControlsOpen, setMobileControlsOpen] = React.useState(false);

  React.useEffect(() => {
    setMobileControlsOpen(false);
  }, [method]);

  React.useEffect(() => {
    const container = hostRef.current;
    return () => {
      if (container) clearVisualBoard(container);
    };
  }, []);

  const renderBoard = React.useCallback(async (
    result: unknown,
    isCurrent: () => boolean,
    signal?: AbortSignal,
  ) => {
    const host = hostRef.current;
    if (!host) return false;
    const ok = await renderVisualBoard(host, method, result, isCurrent, signal);
    if (isCurrent()) setHasBoard(ok);
    return ok;
  }, [method]);

  const calc = useLiveDivinationCalc({
    method, enabled: true, payload, question, promptTier, renderBoard, autoSaveMode: 'on-engage',
  });
  const { loading, error } = calc;

  return (
    <div className="live-chart-workbench">
      {title ? (
        <div className="ritual-sanctuary-head">
          <div className="ritual-brand-text">
            <strong>{title}</strong>
            {subtitle ? <span>{subtitle}</span> : null}
          </div>
        </div>
      ) : null}

      <div className="live-chart-toolbar">
        {mobilePrimary ? (
          <div className="live-chart-mobile-bar">
            <div className="live-chart-mobile-primary">{mobilePrimary}</div>
            <div className="live-chart-mobile-meta">
              {mobileSummary ? <span className="live-chart-mobile-tag">{mobileSummary}</span> : null}
              <button
                type="button"
                className="live-chart-mobile-toggle"
                aria-expanded={mobileControlsOpen}
                onClick={() => setMobileControlsOpen((v) => !v)}
              >
                <SlidersHorizontal className="h-3 w-3 shrink-0" aria-hidden="true" />
                <span>{mobileControlsOpen ? '收起' : '参数'}</span>
                {mobileControlsOpen ? (
                  <ChevronUp className="h-3 w-3 shrink-0" aria-hidden="true" />
                ) : (
                  <ChevronDown className="h-3 w-3 shrink-0" aria-hidden="true" />
                )}
              </button>
            </div>
          </div>
        ) : null}
        <div
          className={cn(
            'live-chart-controls',
            mobilePrimary && !mobileControlsOpen && 'is-mobile-collapsed',
          )}
        >
          {controls}
        </div>
      </div>

      <div className="live-chart-split">
        <div className="live-chart-board-col">
          {error ? (
            <div className="workspace-ui-form-error live-chart-error">
              <span>{error}</span>
              <button
                type="button"
                className="ritual-mini-btn"
                onClick={calc.retry}
              >
                重试
              </button>
            </div>
          ) : null}

          <div className={`live-chart-board-stage${loading ? ' is-loading' : ''}`}>
            {loading && !hasBoard ? (
              <div
                className="live-chart-loader"
                role="status"
                aria-live="polite"
                aria-label="排盘加载中"
              >
                <div className="live-chart-skeleton" aria-hidden="true">
                  <div className="live-chart-skeleton-head">
                    <span className="ws-skeleton-block is-title" />
                    <div className="live-chart-skeleton-pills">
                      <span className="ws-skeleton-block is-pill" />
                      <span className="ws-skeleton-block is-pill" />
                      <span className="ws-skeleton-block is-pill" />
                    </div>
                  </div>
                  <div className="live-chart-skeleton-grid">
                    {Array.from({ length: 9 }, (_, i) => (
                      <span key={i} className="ws-skeleton-block is-cell" />
                    ))}
                  </div>
                  <div className="live-chart-skeleton-lines">
                    <span className="ws-skeleton-block is-line" />
                    <span className="ws-skeleton-block is-line is-short" />
                  </div>
                </div>
              </div>
            ) : null}
            {loading && hasBoard ? (
              <span className="live-chart-refresh-badge" aria-hidden="true" />
            ) : null}
            <div ref={hostRef} className="live-chart-board-host" />
          </div>
        </div>

        <LivePromptAiDock
          method={method}
          rawPromptText={calc.rawPromptText}
          question={question}
          onChangeQuestion={(next) => onChangeQuestion?.(next)}
          promptTier={promptTier}
          onChangePromptTier={setPromptTier}
          supportsClassics={calc.supportsClassics}
          isUpdatingPrompt={!error && (loading || calc.updatingPrompt)}
          boardSignature={calc.boardSignature}
          showArchiveSubmit={showSubmitButton}
          onUserEngage={calc.saveHistoryNow}
          onOpenConnect={onOpenConnect}
        />
      </div>
    </div>
  );
}
