import * as React from 'react';
import { Check, Copy } from 'lucide-react';
import { cn } from '../../../lib/utils';
import { methodLabels } from '../../../method-meta';
import { isCompatibilityChartMethod, isPersonalChartMethod } from '../../../web/workspace/chart-tabs';
import { evaluateCompatMethodReadiness, evaluatePersonalMethodReadiness } from '../../../web/workspace/birth-completeness';
import { inferInspirationMode } from '../../../web/workspace/supplementary-info';
import type { MultiHecanData } from '../../../web/workspace/multi-hecan-meta';
import { ChunkErrorBoundary, WorkspaceSkeleton } from '../WorkspaceSkeleton';
import { ResultBoardHost } from './ResultBoardHost';
import { ResultHecanConfigBar } from './ResultHecanConfigBar';
import { ResultPromptContext, ResultPromptDrawer } from './ResultPromptDrawer';
import { ResultMobileDock, resultDockCopyClass } from '../shared/ResultMobileDock';
import { ResultTabs } from './ResultTabs';
import { ResultYearControls } from './ResultYearControls';
import { preloadResultPageStyles } from './preload-result';
import { useResultCalculation, type ResultSession } from './useResultCalculation';
import { useResultPresentation } from './useResultPresentation';
import { useResultPromptShare } from './useResultPromptShare';
import type { ResultPageController, ResultPageOptions } from './result-state';

const SingleChartAiPanel = React.lazy(() =>
  import('../SingleChartAiPanel').then(({ SingleChartAiPanel }) => ({ default: SingleChartAiPanel })),
);

function BirthCompleteness({ session, onEdit }: { session: ResultSession; onEdit: () => void }) {
  const { currentCtx, activeMethod } = session.state;
  const { person, partner } = currentCtx ?? {};
  const warning = person && currentCtx?.mode === 'personal' && isPersonalChartMethod(activeMethod)
    ? evaluatePersonalMethodReadiness(person, activeMethod).bannerText
    : person && partner && currentCtx?.mode === 'compatibility'
      ? evaluateCompatMethodReadiness(person, partner, session.state.compatViewMode === 'overview' ? 'overview'
        : isCompatibilityChartMethod(activeMethod) ? activeMethod : 'bazi-synastry').bannerText : '';
  return warning ? (
    <div className="mb-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border-soft)] bg-[var(--surface-soft)] px-3 py-2 text-xs">
      <span>{warning}</span>
      <button type="button" className="workspace-ui-button is-secondary is-small" onClick={onEdit}>补齐资料</button>
    </div>
  ) : null;
}

function ResultLoading({ label, error }: { label: string; error: string }) {
  return error ? (
    <p role="status" className="rounded-lg border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">
      排盘计算失败：{error}
    </p>
  ) : <div aria-label={label}><WorkspaceSkeleton /></div>;
}

const resultShellClass = 'page-shell workspace-result-page-shell mx-auto w-full min-w-0 max-w-[var(--workspace-canvas-wide)] min-[680px]:flex min-[680px]:h-full min-[680px]:min-h-0 min-[680px]:flex-auto min-[680px]:flex-col min-[680px]:overflow-hidden';
const immersiveClass = 'is-mobile-ai-immersive max-[679px]:-mx-3 max-[679px]:w-[calc(100%+24px)]';

export interface ResultWorkbenchProps {
  callbacksRef: React.MutableRefObject<ResultPageOptions>;
  active: boolean;
  hidden: boolean;
  onControllerReady: (controller: ResultPageController | null) => void;
  onMainClassNameChange: (mainClassName: string) => void;
  onBack: (session: ResultSession) => void;
  onSwitchPerson: () => void;
  onConfigureAi: () => void;
}

export function ResultWorkbench({
  callbacksRef,
  active,
  hidden,
  onControllerReady,
  onMainClassNameChange,
  onBack,
  onSwitchPerson,
  onConfigureAi,
}: ResultWorkbenchProps) {
  const session = useResultCalculation(callbacksRef, active);
  const presentation = useResultPresentation(session, active);
  const { controller, state } = session;

  React.useLayoutEffect(() => {
    onControllerReady(controller);
    return () => onControllerReady(null);
  }, [controller, onControllerReady]);

  React.useLayoutEffect(() => {
    onMainClassNameChange(presentation.mainClassName);
    return () => onMainClassNameChange('');
  }, [onMainClassNameChange, presentation.mainClassName]);

  const { currentCtx, activeMethod, mode, contextKey, board, loading, error } = state;
  const [collapsed, setCollapsed] = React.useState(false);
  const [expanded, setExpanded] = React.useState(false);
  const { phone, ai, hecan, minglu, dock, immersive } = presentation;
  const share = useResultPromptShare(loading || (state.promptError && !state.latestRawPromptText)
    ? '' : state.latestResult?.prompt?.text ?? '');
  const divination = mode === 'divination';
  const canSplit = !phone && !minglu && !hecan;
  const showExpanded = canSplit && ai && expanded;
  const showCollapsed = canSplit && collapsed;
  const hideAssistant = showCollapsed || (dock && !immersive);
  const hideChart = immersive || showExpanded;
  const touch = React.useRef<{ x: number; y: number } | undefined>(undefined);

  React.useEffect(preloadResultPageStyles, []);
  React.useEffect(() => {
    if (!ai) setExpanded(false);
  }, [ai]);
  React.useEffect(() => {
    if (!showExpanded) return;
    const handle = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented) setExpanded(false);
    };
    window.addEventListener('keydown', handle);
    return () => window.removeEventListener('keydown', handle);
  }, [showExpanded]);

  function selectMobileAssistant(open: boolean) {
    session.controller.setMobileAssistantOpen(open);
    window.scrollTo({ top: 0, behavior: 'instant' });
  }

  const title = activeMethod === 'tarot' &&
    (currentCtx?.initialPayload?.tarot as { deckScope?: string } | undefined)?.deckScope === 'major'
    ? '大阿卡纳' : (methodLabels[activeMethod] ?? activeMethod);
  const splitButton = canSplit ? (
    <button type="button" className={cn('workspace-ui-button is-secondary is-small workspace-result-split-toggle-btn', showCollapsed && 'is-active')}
      aria-pressed={!showCollapsed} onClick={() => { setExpanded(false); setCollapsed((value) => !value); }}>
      {showCollapsed ? (ai ? '展开 AI 解读' : '展开提示词') : '收起侧栏'}
    </button>
  ) : null;
  const hecanData = board?.result.data as MultiHecanData | undefined;
  const chart = (
    <div className="v2-result-board-stack is-view-all" data-chart-view="all">
      <ResultYearControls session={session} />
      <div className="v2-board-stack-body">
        <BirthCompleteness session={session} onEdit={() => onBack(session)} />
        {error || (!mode || (loading && !hecan)) ? <ResultLoading label={`正在排盘「${title}」`} error={error} /> : null}
        {hecan && currentCtx?.person ? (
          <div className="board-view result-board-frame w-full min-w-0">
            <ResultHecanConfigBar key={contextKey} person={currentCtx.person} selected={state.selectedHecanSystems}
              onChange={session.setHecanSystems} loading={loading} data={hecanData?.kind === 'multi-hecan' ? hecanData : undefined} />
          </div>
        ) : <ResultBoardHost key={contextKey} session={session} />}
      </div>
    </div>
  );

  const assistant = (
    <>
      <ResultPromptDrawer session={session} share={share} hidden={ai} />
      {ai ? (
        <div className={divination ? 'divination-ai-card mx-auto flex w-full flex-col gap-3.5' : undefined}>
          <div className="workspace-ai-layout is-answer-workbench mx-auto grid min-h-0 w-full max-w-[900px]">
            <section className={cn('workspace-ui-surface panel-ai-chat is-workspace-chat flex min-w-0 flex-col gap-3 rounded-xl border border-border bg-popover p-3.5',
              divination && 'min-h-105 h-[min(calc(100dvh-260px),640px)]')}>
              <div className="ai-workbench-header flex flex-wrap items-center justify-between gap-2.5">
                <div className="ai-workbench-heading min-w-0 flex items-center gap-2"><h3 className="m-0 text-[15.5px] font-extrabold text-foreground">AI 对话解读</h3></div>
                <div className="ai-workbench-header-actions flex flex-wrap items-center gap-1.5 max-w-full">
                  {canSplit ? (
                    <button type="button" className={`inline-flex items-center gap-1 min-h-6.5 py-0 px-2.25 rounded-lg border border-border bg-muted
                      text-content-secondary text-[11px] font-bold whitespace-nowrap cursor-pointer hover:border-primary-strong
                      hover:text-primary-strong workspace-ui-button is-secondary is-small workspace-ai-expand-btn`}
                      aria-label={showExpanded ? '还原分栏' : '放大对话'} aria-pressed={showExpanded}
                      onClick={() => setExpanded((value) => !value)}>{showExpanded ? '还原' : '放大'}</button>
                  ) : null}
                </div>
              </div>
              <ChunkErrorBoundary resetKey="result-ai-reading">
                <React.Suspense fallback={null}>
                  <SingleChartAiPanel key={state.readingRevision} method={activeMethod}
                    mode={inferInspirationMode(activeMethod, mode === 'personal' ? undefined : mode)}
                    prompt={share.text} followUps={state.latestFollowUps} onConfigure={onConfigureAi}
                    contextControls={<ResultPromptContext session={session} />} />
                </React.Suspense>
              </ChunkErrorBoundary>
            </section>
          </div>
        </div>
      ) : null}
    </>
  );

  const stageFlags = cn(
    immersive && 'workspace-result-assistant-stage',
    immersive && (ai ? 'is-ai-stage' : 'is-prompt-stage'),
    minglu && 'is-minglu-stage', hecan && 'is-hecan-stage',
    ai && !minglu && !hecan && 'is-ai-split',
    showExpanded && 'is-assistant-expanded', showCollapsed && 'is-assistant-collapsed',
  );
  const assistantFlags = cn('workspace-result-assistant-pane ws-scroll-fade-y ws-scroll-fade-sm ws-scrollbar-subtle', ai ? 'is-ai-mode' : 'is-prompt-mode',
    hideAssistant ? 'is-inactive' : 'is-active');

  return (
    <div className={cn("min-h-0 w-full min-w-0 flex-1 flex-col", hidden ? "hidden" : "flex")} hidden={hidden}
      onTouchStart={(event) => {
        const point = event.touches[0];
        touch.current = undefined;
        if (!dock || !point || event.touches.length !== 1 || point.clientX <= 26 ||
          (event.target as Element).closest('input, textarea, [data-ui-select-menu], .table-scroll, .workspace-ui-tabs, .wb-detail-sheet, .bazi-table-wrap, .compat-overview-toggles')) return;
        touch.current = { x: point.clientX, y: point.clientY };
      }}
      onTouchEnd={(event) => {
        const start = touch.current;
        touch.current = undefined;
        const end = event.changedTouches[0];
        if (!start || !end || !dock) return;
        const dx = end.clientX - start.x;
        const dy = Math.abs(end.clientY - start.y);
        if (Math.abs(dx) >= 64 && Math.abs(dx) >= dy * 1.5) selectMobileAssistant(dx < 0);
      }}>
      <div className={cn(resultShellClass, immersive && ai && !divination && immersiveClass)}
        hidden={hidden || divination}>
        {!hidden && !divination ? (
          <>
            <ResultTabs session={session} actions={splitButton} hidden={immersive} onBack={() => onBack(session)} onSwitchPerson={onSwitchPerson} />
            <div className={cn('result-tab-stage workspace-result-split mx-auto flex w-full min-w-0 flex-col gap-2 min-[680px]:grid min-[680px]:h-full min-[680px]:min-h-0 min-[680px]:flex-auto min-[680px]:items-stretch min-[680px]:overflow-hidden', stageFlags)}>
              <div className={cn('result-tab-pane workspace-result-chart-pane ws-scroll-fade-y ws-scroll-fade-sm ws-scrollbar-subtle w-full min-w-0', immersive ? 'is-inactive' : 'is-active')}
                hidden={hideChart} aria-hidden={hideChart}>
                <div className="single-panel-shell mx-auto w-full min-w-0">
                  <section className="w-full min-w-0 p-0 bg-transparent border-0 shadow-none workspace-ui-surface is-plain v2-result-chart-surface">{chart}</section>
                </div>
              </div>
              <div className={cn(`result-tab-pane result-assistant-layer col-start-1 row-start-1 w-full min-w-0 transition-opacity`, assistantFlags)} hidden={minglu || hideAssistant}
                aria-label="解读与提示词工作台">
                {assistant}
              </div>
            </div>
          </>
        ) : null}
      </div>
      <div className={cn(resultShellClass, 'workspace-divination-result-page', immersive && ai && immersiveClass)}
        hidden={hidden || !divination}>
        {!hidden && divination ? (
          <div className="divination-panel-shell">
            <div className={"divination-result-workspace is-split flex min-h-0 w-full flex-col gap-3 min-[680px]:h-full min-[680px]:overflow-hidden"}>
              <div className={cn('divination-result-stage min-w-0 grid gap-3 max-[679.01px]:flex max-[679.01px]:flex-col max-[679.01px]:gap-2', stageFlags, showExpanded && 'min-[680px]:grid-cols-1!')}>
                <div className={cn('divination-result-board-pane ws-scroll-fade-y ws-scroll-fade-sm ws-scrollbar-subtle min-w-0', immersive && 'is-inactive')} hidden={hideChart} aria-hidden={hideChart}>
                  <section className="workspace-ui-surface is-plain divination-result-panel rounded-none border-0 bg-transparent p-0 shadow-none max-[679.01px]:m-0 max-[679.01px]:rounded-none max-[679.01px]:border-0 max-[679.01px]:bg-transparent max-[679.01px]:p-0 max-[679.01px]:shadow-none max-[679.01px]:w-full max-[679.01px]:max-w-full">
                    <div hidden={phone} className={`workspace-ui-panel-head min-w-0 flex items-start justify-between gap-3.5 mb-3.5 divination-result-panel-head`}>
                      <h2 className="m-0 text-foreground text-[18px]">{title}</h2>
                      <div className="divination-result-actions flex items-center justify-end gap-2">{splitButton}
                        <button className="workspace-ui-button is-secondary is-small max-[679.01px]:min-h-9" type="button" onClick={() => onBack(session)}>重新起卦</button>
                      </div>
                    </div>
                    {chart}
                  </section>
                </div>
                <div className={cn('divination-result-assistant-pane w-full min-w-0', assistantFlags)} hidden={hideAssistant}>
                  {assistant}
                </div>
              </div>
            </div>
          </div>
        ) : null}
      </div>
      {!hidden && dock && <ResultMobileDock assistantOpen={immersive} assistantLabel={ai ? 'AI 解读' : '提示词'}
        onSelect={selectMobileAssistant} action={!ai && <button type="button" className={resultDockCopyClass}
          disabled={share.disabled} onClick={() => void share.copy()}>
          {share.copied ? <Check size={15} aria-hidden="true" /> : <Copy size={15} aria-hidden="true" />}
          {share.copied ? '已复制' : '复制提示词'}
        </button>} />}

    </div>
  );
}
