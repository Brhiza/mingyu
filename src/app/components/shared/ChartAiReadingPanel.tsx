import { Sparkles } from 'lucide-react';
import { Button } from '../../../components/ui/index';
import { cn } from '../../../lib/utils';
import { isWebAiConfigured } from '../../../web/web-ai';
import { AiFollowupComposer, AiFollowUpSuggestions, AiMessageList } from './AiReadingBlocks';
import { renderChartReadingHeader } from './chart-reading-header';
import type { ReadingPanelProps } from './chart-reading-panel-types';
import { useChartReadingController } from './useChartReadingController';

export type { ChartReadingMemory } from './chart-reading-persistence';
export { resolveComposerSubmission, type BoundInspiration } from './chart-reading-session';
export type { ChartReadingCopyAction, ChartReadingExpandAction } from './chart-reading-panel-types';

export function ChartAiReadingPanel(props: ReadingPanelProps) {
  const {
    variant, followUps = [], onExport, onConfigure, onBackToBoard, copyPrompt, expandControl,
    initialQuestion, autoStartPending = false, inspiration, headerActions, children,
  } = props;
  const isResult = variant === 'result';
  const {
    visible, draft, changeDraft, config, builtinModel, isStreaming, ready, stale, hasAiConfig, displayStatus, outputRef,
    hasReading, canRetry, onOutputScroll, restartReading, retryReading, rereadCurrentBoard, ask, clear, stop,
    submitDraft, openInspiration,
  } = useChartReadingController(props);

  return (
    <div className={isResult ? 'workspace-pane-ai flex h-full min-h-0 flex-1 flex-col min-w-0' : 'contents'}>
      <section className={isResult ? cn('panel-card ai-panel flex h-full min-h-0 flex-1 flex-col gap-2 min-w-0',
        isWebAiConfigured(config) ? 'is-model-configured' : 'is-model-unconfigured',
        visible.length > 0 && 'has-ai-messages', isStreaming && 'is-ai-streaming') : 'contents'}>
        {renderChartReadingHeader({
          isResult, isStreaming, ready, visible, config, builtinModel, headerActions, copyPrompt, expandControl,
          onBackToBoard, onRestart: restartReading, onExport, onClear: clear, onConfigure,
        })}
        <div className="ai-chat-body flex min-h-0 flex-1 flex-col gap-2">
          {children}
          {stale && !isStreaming ? (
            <div className="live-dock-stale-bar shrink-0 rounded-lg border border-border/70 bg-muted/60 px-2.5 py-1.5 text-xs" role="status">
              <span>盘面已更新</span>
              <button type="button" className="live-dock-inline-link" disabled={!ready}
                onClick={rereadCurrentBoard}>
                按新盘重解
              </button>
            </div>
          ) : null}
          <div role="status" id={isResult ? 'ai-status' : undefined} className={isResult ? 'shrink-0 rounded-lg border border-border bg-muted px-3 py-1.5 text-xs text-muted-foreground' : 'live-dock-status shrink-0'} hidden={!displayStatus}>
            {displayStatus}
            {canRetry && !isStreaming && !stale ? (
              <Button type="button" variant="ghost" size="xs" disabled={!ready}
                onClick={retryReading}>重试</Button>
            ) : null}
          </div>
          <div id={isResult ? 'ai-output' : undefined} ref={outputRef}
            className={isResult ? 'ws-scroll-fade-y ws-scroll-fade-sm flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto overscroll-contain pt-0 pb-2 wrap-anywhere' : 'live-dock-chat-thread pt-0 pb-1'} aria-live="polite"
            onScroll={onOutputScroll}>
            {isResult && initialQuestion?.trim() && (visible.length > 0 || isStreaming || autoStartPending) ? (
              <article className="ai-message grid min-w-0 gap-1.5 rounded-xl ai-message-user">
                <p className="m-0 whitespace-pre-wrap text-[13.5px] leading-relaxed">{initialQuestion.trim()}</p>
              </article>
            ) : null}
            <AiMessageList messages={visible} variant={variant} assistantLabel="AI 解读" />
          </div>
          {visible.length === 0 && !autoStartPending ? (
            <div className="ai-starter-bar flex shrink-0 flex-wrap items-center gap-2">
              <button
                id={isResult ? 'ai-start' : undefined}
                type="button"
                className={isResult
                  ? 'ai-starter-pill inline-flex items-center gap-1.5 rounded-full border border-border-contrast bg-[var(--accent-soft)] px-4 py-2 text-[13px] font-bold text-primary-deep shadow-xs transition enabled:hover:border-primary-strong enabled:hover:-translate-y-px disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer'
                  : 'live-dock-starter-btn inline-flex items-center gap-1.5 rounded-full border border-border-contrast px-4 py-2 text-[13px] font-bold whitespace-nowrap disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer'}
                disabled={!ready || isStreaming}
                onClick={restartReading}
              >
                <Sparkles size={14} aria-hidden="true" />
                <span>{hasReading ? '重新解读' : '整体解读当前盘面'}</span>
              </button>
              {!hasAiConfig ? <p className="m-0 text-xs text-muted-foreground">请先点击右上角设置图标配置 AI 模型</p> : null}
            </div>
          ) : null}
          {hasReading && !isStreaming && !stale ? (
            <AiFollowUpSuggestions items={followUps} onSelect={(question) => ask(question)} />
          ) : null}
          <AiFollowupComposer
            value={draft} onChange={changeDraft}
            placeholder={hasReading ? '继续追问…' : '输入想问的事…'}
            onSend={submitDraft}
            onStop={stop} streaming={isStreaming} sendDisabled={!ready || stale || !draft.trim()}
            variant={variant} stopPropagationOnEnter
            inputId={isResult ? 'ai-question' : undefined} sendId={isResult ? 'ai-ask' : undefined}
            stopId={isResult ? 'ai-stop' : undefined}
            leftAction={inspiration ? (
              <Button
                type="button" variant="ghost" size="xs" aria-label="问题灵感" title="问题灵感"
                className="h-7.5 rounded-full px-2.5 text-xs font-semibold text-primary-strong hover:bg-accent"
                disabled={isStreaming || !ready}
                onClick={openInspiration}
              >
                <Sparkles size={14} aria-hidden="true" />
                <span>问题灵感</span>
              </Button>
            ) : null}
          />
        </div>
      </section>
    </div>
  );
}
