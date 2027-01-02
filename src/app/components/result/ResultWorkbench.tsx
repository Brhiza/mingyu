import * as React from 'react';
import { Check, Copy } from 'lucide-react';
import { cn } from '../../../lib/utils';
import { methodLabels } from '../../../method-meta';
import { isCompatibilityChartMethod, isPersonalChartMethod } from '../../../web/workspace/chart-tabs';
import { evaluateCompatMethodReadiness, evaluatePersonalMethodReadiness } from '../../../web/workspace/birth-completeness';
import type { MultiHecanData } from '../../../web/workspace/multi-hecan-meta';
import { ChunkErrorBoundary, WorkspaceSkeleton } from '../WorkspaceSkeleton';
import { ResultBoardHost } from './ResultBoardHost';
import { ResultHecanConfigBar } from './ResultHecanConfigBar';
import { ResultMobileDock, resultDockCopyClass } from '../shared/ResultMobileDock';
import { ResultTabs } from './ResultTabs';
import { ResultReadingSchools } from './ResultReadingSchools';
import { ResultYearControls } from './ResultYearControls';
import { ResultExportMenu } from './export-chart-report';
import { preloadResultPageStyles } from './preload-result';
import { useResultCalculation, type ResultSession } from './useResultCalculation';
import { useResultPresentation } from './useResultPresentation';
import { useResultPromptShare } from './useResultPromptShare';
import type { ResultPageController, ResultPageOptions } from './result-state';

const ResultAiAssistant = React.lazy(() =>
  import('./ResultAiAssistant').then(({ ResultAiAssistant }) => ({ default: ResultAiAssistant })),
);
const ResultPromptDrawer = React.lazy(() =>
  import('./ResultPromptDrawer').then(({ ResultPromptDrawer }) => ({ default: ResultPromptDrawer })),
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
const immersiveClass = 'is-mobile-ai-immersive';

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

export const ResultWorkbench = React.memo(function ResultWorkbench({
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
  const [openedAssistant, setOpenedAssistant] = React.useState('');
  const { phone, ai, hecan, minglu, dock, immersive } = presentation;
  const share = useResultPromptShare(loading || (state.promptError && !state.latestRawPromptText)
    ? '' : state.latestResult?.prompt?.text ?? '');
  const assistantKey = `${contextKey}:${ai ? 'ai' : 'prompt'}`;
  const autoStart = ai && (state.autoStartAiToken > 0 || state.autoStartAiPending);
  const assistantOpen = immersive || autoStart || openedAssistant === assistantKey;
  const divination = mode === 'divination';
  const canSplit = !phone && !minglu && !hecan;
  const showExpanded = canSplit && ai && expanded;
  const showCollapsed = canSplit && collapsed;
  const hideAssistant = showCollapsed || (dock && !immersive);
  const hideChart = immersive || showExpanded;
  const boardScrollYRef = React.useRef(0);
  const restoreScrollRafRef = React.useRef<number | null>(null);
  const touch = React.useRef<{ x: number; y: number } | undefined>(undefined);

  React.useEffect(() => () => {
    if (restoreScrollRafRef.current !== null) window.cancelAnimationFrame(restoreScrollRafRef.current);
  }, []);

  React.useEffect(preloadResultPageStyles, []);
  React.useEffect(() => {
    if (!ai) setExpanded(false);
  }, [ai]);
  React.useEffect(() => {
    if (!autoStart) return;
    setCollapsed(false);
    setOpenedAssistant(assistantKey);
  }, [assistantKey, autoStart]);
  React.useEffect(() => {
    if (!showExpanded) return;
    const handle = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented) setExpanded(false);
    };
    window.addEventListener('keydown', handle);
    return () => window.removeEventListener('keydown', handle);
  }, [showExpanded]);

  function selectMobileAssistant(open: boolean) {
    if (restoreScrollRafRef.current !== null) {
      window.cancelAnimationFrame(restoreScrollRafRef.current);
      restoreScrollRafRef.current = null;
    }
    if (open && !immersive) {
      setOpenedAssistant(assistantKey);
      boardScrollYRef.current = window.scrollY;
      session.controller.setMobileAssistantOpen(true);
      window.scrollTo({ top: 0, behavior: 'instant' });
      return;
    }
    session.controller.setMobileAssistantOpen(open);
    if (!open) {
      const restoreY = boardScrollYRef.current;
      restoreScrollRafRef.current = window.requestAnimationFrame(() => {
        restoreScrollRafRef.current = null;
        window.scrollTo({ top: restoreY, behavior: 'instant' });
      });
    }
  }

  const title = activeMethod === 'tarot' &&
    (currentCtx?.initialPayload?.tarot as { deckScope?: string } | undefined)?.deckScope === 'major'
    ? '大阿卡纳' : (methodLabels[activeMethod] ?? activeMethod);
  const splitButton = (
    <>
      <ResultExportMenu state={state} promptText={share.text} title={title} />
      {canSplit ? (
        <button type="button" className={cn('workspace-ui-button is-secondary is-small workspace-result-split-toggle-btn', showCollapsed && 'is-active')}
          aria-pressed={!showCollapsed} onClick={() => { setExpanded(false); setCollapsed((value) => !value); }}>
          {showCollapsed ? '展开侧栏' : '收起侧栏'}
        </button>
      ) : null}
    </>
  );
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

  const copyPrompt = {
    text: share.text, disabled: share.disabled, copied: share.copied, onCopy: () => void share.copy(),
  };
  const assistant = minglu ? null : assistantOpen ? (
    <ChunkErrorBoundary resetKey={assistantKey}>
      <React.Suspense fallback={<WorkspaceSkeleton variant={ai ? 'chat' : 'form'} />}>
        {ai ? <ResultAiAssistant session={session} copyPrompt={copyPrompt} onConfigure={onConfigureAi}
          expanded={showExpanded} onExpandToggle={canSplit ? () => setExpanded((value) => !value) : undefined}
          onBackToBoard={immersive ? () => selectMobileAssistant(false) : undefined} />
          : <ResultPromptDrawer session={session} share={share} hidden={hideAssistant} />}
      </React.Suspense>
    </ChunkErrorBoundary>
  ) : !hideAssistant && currentCtx ? (
    <div className="flex flex-wrap items-center justify-end gap-2 py-2">
      <button type="button" className="workspace-ui-button is-secondary is-small is-hero-copy" disabled={share.disabled} onClick={copyPrompt.onCopy}>
        {share.copied ? '已复制' : '复制提示词'}
      </button>
      <button type="button" className="workspace-ui-button is-primary is-small" onClick={() => setOpenedAssistant(assistantKey)}>
        {ai ? '打开 AI 解读' : '预览与编辑提示词'}
      </button>
    </div>
  ) : null;

  const stageFlags = cn(
    immersive && 'workspace-result-assistant-stage',
    immersive && (ai ? 'is-ai-stage' : 'is-prompt-stage'),
    minglu && 'is-minglu-stage', hecan && 'is-hecan-stage',
    ai && !minglu && !hecan && 'is-ai-split',
    showExpanded && 'is-assistant-expanded', showCollapsed && 'is-assistant-collapsed',
  );
  const assistantFlags = cn('workspace-result-assistant-pane ws-scroll-fade-y ws-scroll-fade-sm', ai ? 'is-ai-mode' : 'is-prompt-mode',
    hideAssistant ? 'is-inactive' : 'is-active');

  return (
    <div className={cn("min-h-0 w-full min-w-0 flex-1 flex-col", hidden ? "hidden" : "flex")} hidden={hidden}
      onTouchStart={(event) => {
        const point = event.touches[0];
        touch.current = undefined;
        if (!dock || !point || event.touches.length !== 1 || point.clientX <= 26 ||
          (event.target instanceof Element && event.target.closest('input, textarea, [data-ui-select-menu], .table-scroll, .workspace-ui-tabs, .wb-detail-sheet, .bazi-table-wrap, .compat-overview-toggles'))) return;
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
            <div className={cn('result-tab-stage workspace-result-split mx-auto flex min-w-0 flex-col min-[680px]:grid min-[680px]:h-full min-[680px]:min-h-0 min-[680px]:flex-auto min-[680px]:items-stretch min-[680px]:overflow-hidden', stageFlags)}>
              <div className={cn('result-tab-pane workspace-result-chart-pane ws-scroll-fade-y ws-scroll-fade-sm w-full min-w-0', immersive ? 'is-inactive' : 'is-active')}
                hidden={hideChart} aria-hidden={hideChart}>
                <div className="single-panel-shell mx-auto w-full min-w-0">
                  <section className="w-full min-w-0 p-0 bg-transparent border-0 shadow-none workspace-ui-surface is-plain v2-result-chart-surface">{chart}</section>
                </div>
              </div>
              <div className={cn(`result-tab-pane result-assistant-layer w-full min-w-0 transition-opacity`, assistantFlags)} hidden={minglu || hideAssistant}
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
              <div className={cn('divination-result-stage min-w-0 grid max-[679.01px]:flex max-[679.01px]:flex-col max-[679.01px]:gap-2', stageFlags, showExpanded && 'min-[680px]:grid-cols-1!')}>
                <div className={cn('divination-result-board-pane ws-scroll-fade-y ws-scroll-fade-sm min-w-0', immersive && 'is-inactive')} hidden={hideChart} aria-hidden={hideChart}>
                  <section className="workspace-ui-surface is-plain divination-result-panel rounded-none border-0 bg-transparent p-0 shadow-none max-[679.01px]:m-0 max-[679.01px]:rounded-none max-[679.01px]:border-0 max-[679.01px]:bg-transparent max-[679.01px]:p-0 max-[679.01px]:shadow-none max-[679.01px]:w-full max-[679.01px]:max-w-full">
                    <div className="mb-2 flex items-center justify-end gap-2 empty:hidden">
                      <ResultReadingSchools session={session} />
                      {!phone && <>{splitButton}
                      <button className="workspace-ui-button is-secondary is-small max-[679px]:min-h-9" type="button" onClick={() => onBack(session)}>{activeMethod === 'instant' ? '重新起盘' : '重新起卦'}</button></>}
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
      {!hidden && dock && !(immersive && ai) && <ResultMobileDock assistantOpen={immersive} assistantLabel={ai ? 'AI 解读' : '提示词'}
        onSelect={selectMobileAssistant} action={<button type="button" className={resultDockCopyClass}
          disabled={share.disabled} onClick={() => void share.copy()}>
          {share.copied ? <Check size={15} aria-hidden="true" /> : <Copy size={15} aria-hidden="true" />}
          {share.copied ? '已复制' : '复制提示词'}
        </button>} />}

    </div>
  );
});
