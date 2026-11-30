import * as React from 'react';
import { ChevronDown, ChevronUp, SlidersHorizontal } from 'lucide-react';
import { cn } from '../../../lib/utils';
import type { Method } from '../../../method-meta';
import { NON_CLASSICS_METHODS } from '../../../method-registry';
import { preloadCalculateEngine, runCalculateInBackground } from '../../../workers/calc-runner';
import { applyGlobalRulesToPayload, GLOBAL_RULES_CHANGED_EVENT, GLOBAL_RULES_STORAGE_KEY, loadGlobalRules } from '../../../web-settings';
import { clearVisualBoard, preloadVisualBoardAssets, renderVisualBoard } from '../../../web-boards';
import { getDefaultPromptTier, LivePromptAiDock, type LiveChartMethod, type PromptTier } from './LivePromptAiDock';
import { currentLiveDivinationSnapshot, useAutoDivinationHistory, type LiveDivinationSnapshot } from './useAutoDivinationHistory';

export type { LiveChartMethod };

const MAX_LIVE_CACHE_ENTRIES = 24;
const liveChartResultCache = new Map<
  string,
  { result: unknown; payload: Record<string, unknown> }
>();

function readLiveChartCache(
  key: string,
): { result: unknown; payload: Record<string, unknown> } | undefined {
  if (!liveChartResultCache.has(key)) return undefined;
  const hit = liveChartResultCache.get(key);
  liveChartResultCache.delete(key);
  if (hit) liveChartResultCache.set(key, hit);
  return hit;
}

function writeLiveChartCache(
  key: string,
  result: unknown,
  payload: Record<string, unknown>,
): void {
  if (liveChartResultCache.has(key)) {
    liveChartResultCache.delete(key);
  }
  liveChartResultCache.set(key, { result, payload });
  if (liveChartResultCache.size > MAX_LIVE_CACHE_ENTRIES) {
    const oldest = liveChartResultCache.keys().next().value;
    if (oldest !== undefined) liveChartResultCache.delete(oldest);
  }
}

function extractPromptText(res: unknown): string {
  if (!res || typeof res !== 'object') return '';
  const p = (res as { prompt?: { text?: unknown } }).prompt;
  return typeof p?.text === 'string' ? p.text : '';
}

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
  const reqIdRef = React.useRef(0);
  const hasRenderedRef = React.useRef(false);
  const lastBoardSigRef = React.useRef('');
  const [loading, setLoading] = React.useState(true);
  const [updatingPrompt, setUpdatingPrompt] = React.useState(false);
  const [hasBoard, setHasBoard] = React.useState(false);
  const [snapshot, setSnapshot] = React.useState<LiveDivinationSnapshot | null>(null);
  const [promptTier, setPromptTier] = React.useState<PromptTier>(() => getDefaultPromptTier());
  const [debouncedQuestion, setDebouncedQuestion] = React.useState(question);
  const [error, setError] = React.useState<string | null>(null);
  const [retryCount, setRetryCount] = React.useState(0);
  const [rulesEpoch, setRulesEpoch] = React.useState(0);
  const [mobileControlsOpen, setMobileControlsOpen] = React.useState(false);

  React.useEffect(() => {
    setMobileControlsOpen(false);
  }, [method]);

  React.useEffect(() => {
    const onRulesChanged = () => setRulesEpoch((n) => n + 1);
    const onStorage = (event: StorageEvent) => {
      if (event.key === GLOBAL_RULES_STORAGE_KEY || event.key === null) onRulesChanged();
    };
    window.addEventListener(GLOBAL_RULES_CHANGED_EVENT, onRulesChanged);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(GLOBAL_RULES_CHANGED_EVENT, onRulesChanged);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  React.useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQuestion(question), 220);
    return () => window.clearTimeout(timer);
  }, [question]);

  const { question: defaultQuestion, ...boardRest } = payload;
  const boardPayloadKey = React.useMemo(() => JSON.stringify(boardRest), [boardRest]);
  const questionFor = (value: string) => value.trim() || (typeof defaultQuestion === 'string' ? defaultQuestion : '');
  const effectiveQuestion = questionFor(debouncedQuestion);

  const rules = React.useMemo(() => loadGlobalRules(), [rulesEpoch]);
  const rulesSig = React.useMemo(() => JSON.stringify({ ...rules, prompt: undefined }), [rules]);

  const supportsClassics = !NON_CLASSICS_METHODS.has(method as Method);
  const effectiveTier: PromptTier =
    !supportsClassics && promptTier === 'deep' ? 'standard' : promptTier;
  const boardSignature = `${method}:${rulesSig}:${boardPayloadKey}`;
  const keyFor = (value: string) => JSON.stringify([boardSignature, effectiveTier, value, rules.prompt]);
  const cacheKey = keyFor(effectiveQuestion);
  const currentKey = keyFor(questionFor(question));
  const calculationKey = `${cacheKey}:${retryCount}`;

  React.useEffect(() => {
    const container = hostRef.current;
    return () => {
      if (container) clearVisualBoard(container);
    };
  }, []);

  React.useEffect(() => {
    preloadCalculateEngine(method as Method);
    preloadVisualBoardAssets(method);
  }, [method]);

  React.useEffect(() => {
    const reqId = ++reqIdRef.current;
    let cancelled = false;
    const isCurrent = () => !cancelled && reqId === reqIdRef.current;
    const commit = (result: unknown, payload: Record<string, unknown>) => {
      setSnapshot({
        boardSignature, calculationKey, payload, result,
        prompt: extractPromptText(result),
        question: effectiveQuestion,
      });
    };
    const boardChanged =
      lastBoardSigRef.current !== boardSignature || !hasRenderedRef.current || retryCount > 0;

    const cached = retryCount === 0 ? readLiveChartCache(cacheKey) : undefined;
    if (cached !== undefined && hostRef.current) {
      const host = hostRef.current;
      setError(null);
      setLoading(boardChanged);
      setUpdatingPrompt(false);
      void (async () => {
        try {
          const ok = !boardChanged || await renderVisualBoard(host, method, cached.result);
          if (!isCurrent()) return;
          hasRenderedRef.current = ok;
          setHasBoard(ok);
          if (ok) {
            lastBoardSigRef.current = boardSignature;
            commit(cached.result, cached.payload);
          } else {
            setError('盘面渲染失败，请点击重试');
          }
        } catch {
          if (isCurrent()) setError('盘面渲染失败，请点击重试');
        } finally {
          if (isCurrent()) setLoading(false);
        }
      })();
      return () => { cancelled = true; };
    }

    if (boardChanged) {
      setLoading(true);
    } else {
      setUpdatingPrompt(true);
    }
    setError(null);
    preloadVisualBoardAssets(method);

    const delayMs = hasRenderedRef.current && boardChanged ? 36 : 0;
    const timer = window.setTimeout(async () => {
      try {
        const parsedBoard = JSON.parse(boardPayloadKey) as Record<string, unknown>;
        const existingPrompt =
          parsedBoard.prompt && typeof parsedBoard.prompt === 'object'
            ? (parsedBoard.prompt as Record<string, unknown>)
            : {};
        const withRules = applyGlobalRulesToPayload(
          method as Method,
          { ...parsedBoard, question: effectiveQuestion },
          supportsClassics,
          rules,
        ) as Record<string, unknown>;
        const rulesPrompt =
          withRules.prompt && typeof withRules.prompt === 'object'
            ? (withRules.prompt as Record<string, unknown>)
            : {};
        const finalPayload = {
          ...withRules,
          prompt: {
            ...rulesPrompt,
            ...existingPrompt,
            includeClassics: effectiveTier === 'deep' && supportsClassics,
          },
        };
        const result = await runCalculateInBackground(method as Method, finalPayload, {
          promptGuidance: rules.prompt,
        });
        if (!isCurrent() || !hostRef.current) return;

        if (boardChanged || !hasRenderedRef.current) {
          const ok = await renderVisualBoard(hostRef.current, method, result);
          if (!isCurrent()) return;
          hasRenderedRef.current = ok;
          setHasBoard(ok);
          setLoading(false);
          if (ok) {
            lastBoardSigRef.current = boardSignature;
          } else {
            setError('盘面渲染失败，请点击重试');
            setUpdatingPrompt(false);
            return;
          }
        }
        writeLiveChartCache(cacheKey, result, finalPayload);
        commit(result, finalPayload);
        setLoading(false);
        setUpdatingPrompt(false);
      } catch (err) {
        if (!isCurrent()) return;
        setLoading(false);
        setUpdatingPrompt(false);
        setError(err instanceof Error ? err.message : '排盘计算失败，请稍后重试');
      }
    }, delayMs);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [
    boardPayloadKey,
    boardSignature,
    cacheKey,
    calculationKey,
    effectiveQuestion,
    effectiveTier,
    method,
    retryCount,
    rules,
    supportsClassics,
  ]);

  const current = currentLiveDivinationSnapshot(
    snapshot, boardSignature, `${currentKey}:${retryCount}`, hasBoard && !error,
  );
  const { saveNow } = useAutoDivinationHistory({
    enabled: Boolean(current),
    method,
    boardSignature,
    question: current?.question ?? '',
    payload: current?.payload ?? null,
    result: current?.result ?? null,
    mode: 'on-engage',
  });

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
                onClick={() => setRetryCount((c) => c + 1)}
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
          rawPromptText={current?.prompt ?? ''}
          question={question}
          onChangeQuestion={(next) => onChangeQuestion?.(next)}
          promptTier={promptTier}
          onChangePromptTier={setPromptTier}
          supportsClassics={supportsClassics}
          isUpdatingPrompt={!error && (!current || loading || updatingPrompt)}
          boardSignature={boardSignature}
          showArchiveSubmit={showSubmitButton}
          onUserEngage={saveNow}
          onOpenConnect={onOpenConnect}
        />
      </div>
    </div>
  );
}
