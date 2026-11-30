import * as React from 'react';
import type { Method } from '../../../method-meta';
import { NON_CLASSICS_METHODS } from '../../../method-registry';
import { applyGlobalRulesToPayload, GLOBAL_RULES_CHANGED_EVENT, GLOBAL_RULES_STORAGE_KEY, loadGlobalRules } from '../../../web-settings';
import { preloadVisualBoardAssets } from '../../../web-boards';
import { preloadCalculateEngine, runCalculateInBackground } from '../../../workers/calc-runner';
import type { PromptTier } from './LivePromptAiDock';
import { currentLiveDivinationSnapshot, useAutoDivinationHistory, type LiveDivinationSnapshot } from './useAutoDivinationHistory';

const MAX_CACHE_ENTRIES = 24;
const calcResultCache = new Map<string, { result: unknown; payload: Record<string, unknown> }>();

function readCalcCache(key: string): { result: unknown; payload: Record<string, unknown> } | undefined {
  if (!calcResultCache.has(key)) return undefined;
  const hit = calcResultCache.get(key);
  calcResultCache.delete(key);
  if (hit) calcResultCache.set(key, hit);
  return hit;
}

function writeCalcCache(key: string, result: unknown, payload: Record<string, unknown>): void {
  if (calcResultCache.has(key)) {
    calcResultCache.delete(key);
  }
  calcResultCache.set(key, { result, payload });
  if (calcResultCache.size > MAX_CACHE_ENTRIES) {
    const oldest = calcResultCache.keys().next().value;
    if (oldest !== undefined) calcResultCache.delete(oldest);
  }
}

export function extractDivinationPromptText(res: unknown): string {
  if (!res || typeof res !== 'object') return '';
  const p = (res as { prompt?: { text?: unknown } }).prompt;
  return typeof p?.text === 'string' ? p.text : '';
}

export interface UseLiveDivinationCalcOptions {
  method: Method;
  enabled: boolean;
  payload: Record<string, unknown>;
  question: string;
  promptTier: PromptTier;
  autoSaveMode?: 'immediate' | 'on-engage' | 'off';
}

export interface UseLiveDivinationCalcResult {
  result: unknown | null;
  rawPromptText: string;
  loading: boolean;
  updatingPrompt: boolean;
  error: string | null;
  supportsClassics: boolean;
  boardSignature: string;
  retry: () => void;
  saveHistoryNow: () => void;
}

/**
 * 复用统一后台算子队列与全局规则计算当前占卜结果与提示词，适用于直出盘、牌桌与灵签坛的原地计算与刷新。
 */
export function useLiveDivinationCalc({
  method,
  enabled,
  payload,
  question,
  promptTier,
  autoSaveMode = 'immediate',
}: UseLiveDivinationCalcOptions): UseLiveDivinationCalcResult {
  const reqIdRef = React.useRef(0);
  const lastBoardSigRef = React.useRef('');
  const [snapshot, setSnapshot] = React.useState<LiveDivinationSnapshot | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [updatingPrompt, setUpdatingPrompt] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [retryCount, setRetryCount] = React.useState(0);
  const [rulesEpoch, setRulesEpoch] = React.useState(0);
  const [debouncedQuestion, setDebouncedQuestion] = React.useState(question);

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

  React.useEffect(() => {
    preloadCalculateEngine(method);
    preloadVisualBoardAssets(method);
  }, [method]);

  const { question: defaultQuestion, ...boardRest } = payload;
  const boardPayloadKey = React.useMemo(() => JSON.stringify(boardRest), [boardRest]);
  const questionFor = (value: string) => value.trim() || (typeof defaultQuestion === 'string' ? defaultQuestion : '');
  const effectiveQuestion = questionFor(debouncedQuestion);

  const rules = React.useMemo(() => loadGlobalRules(), [rulesEpoch]);
  const rulesSig = React.useMemo(() => JSON.stringify({ ...rules, prompt: undefined }), [rules]);

  const supportsClassics = !NON_CLASSICS_METHODS.has(method);
  const effectiveTier: PromptTier =
    !supportsClassics && promptTier === 'deep' ? 'standard' : promptTier;
  const boardSignature = `${method}:${rulesSig}:${boardPayloadKey}`;
  const keyFor = (value: string) => JSON.stringify([boardSignature, effectiveTier, value, rules.prompt]);
  const cacheKey = keyFor(effectiveQuestion);
  const currentKey = keyFor(questionFor(question));
  const calculationKey = `${cacheKey}:${retryCount}`;

  React.useEffect(() => {
    const reqId = ++reqIdRef.current;
    let cancelled = false;
    const isCurrent = () => !cancelled && reqId === reqIdRef.current;
    const commit = (result: unknown, payload: Record<string, unknown>) => {
      setSnapshot({
        boardSignature, calculationKey, payload, result,
        prompt: extractDivinationPromptText(result),
        question: effectiveQuestion,
      });
    };

    if (!enabled) {
      lastBoardSigRef.current = '';
      setSnapshot(null);
      setLoading(false);
      setUpdatingPrompt(false);
      setError(null);
      return () => {
        cancelled = true;
      };
    }

    const boardChanged =
      lastBoardSigRef.current !== boardSignature || retryCount > 0;
    const cached = retryCount === 0 ? readCalcCache(cacheKey) : undefined;

    if (cached !== undefined) {
      lastBoardSigRef.current = boardSignature;
      commit(cached.result, cached.payload);
      setLoading(false);
      setUpdatingPrompt(false);
      setError(null);
      return () => {
        cancelled = true;
      };
    }

    if (boardChanged) {
      setLoading(true);
    } else {
      setUpdatingPrompt(true);
    }
    setError(null);

    const timer = window.setTimeout(async () => {
      try {
        const parsedBoard = JSON.parse(boardPayloadKey) as Record<string, unknown>;
        const existingPrompt =
          parsedBoard.prompt && typeof parsedBoard.prompt === 'object'
            ? (parsedBoard.prompt as Record<string, unknown>)
            : {};
        const withRules = applyGlobalRulesToPayload(
          method,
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
        const calculated = await runCalculateInBackground(method, finalPayload, {
          promptGuidance: rules.prompt,
        });
        if (!isCurrent()) return;
        writeCalcCache(cacheKey, calculated, finalPayload);
        lastBoardSigRef.current = boardSignature;
        commit(calculated, finalPayload);
        setLoading(false);
        setUpdatingPrompt(false);
      } catch (err) {
        if (!isCurrent()) return;
        setLoading(false);
        setUpdatingPrompt(false);
        setError(err instanceof Error ? err.message : '测算失败，请稍后重试');
      }
    }, 16);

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
    enabled,
    method,
    retryCount,
    rules,
    supportsClassics,
  ]);

  const retry = React.useCallback(() => {
    setRetryCount((c) => c + 1);
  }, []);

  const current = currentLiveDivinationSnapshot(
    snapshot, boardSignature, `${currentKey}:${retryCount}`, enabled && !error,
  );
  const { saveNow: saveHistoryNow } = useAutoDivinationHistory({
    enabled: Boolean(current) && autoSaveMode !== 'off',
    method,
    boardSignature,
    question: current?.question ?? '',
    payload: current?.payload ?? null,
    result: current?.result ?? null,
    mode: autoSaveMode === 'on-engage' ? 'on-engage' : 'immediate',
  });

  return {
    result: current?.result ?? null,
    rawPromptText: current?.prompt ?? '',
    loading,
    updatingPrompt: updatingPrompt || (enabled && !error && !current),
    error,
    supportsClassics,
    boardSignature,
    retry,
    saveHistoryNow,
  };
}
