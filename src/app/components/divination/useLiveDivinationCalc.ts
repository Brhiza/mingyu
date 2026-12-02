import * as React from 'react';
import { createAsyncGeneration } from '../../../lib/async-generation';
import type { Method } from '../../../method-meta';
import { NON_CLASSICS_METHODS } from '../../../method-registry';
import { applyGlobalRulesToPayload, GLOBAL_RULES_CHANGED_EVENT, GLOBAL_RULES_STORAGE_KEY, loadGlobalRules } from '../../../web-settings';
import { preloadVisualBoardAssets } from '../../../web-boards';
import { preloadCalculateEngine, runCalculateInBackground } from '../../../workers/calc-runner';
import type { PromptTier } from './LivePromptAiDock';
import { currentLiveDivinationSnapshot, useAutoDivinationHistory, type LiveDivinationSnapshot } from './useAutoDivinationHistory';

type Payload = Record<string, unknown>;
type Rules = ReturnType<typeof loadGlobalRules>;
type CachedCalculation = Pick<LiveDivinationSnapshot, 'result' | 'payload'>;

export function createDivinationCalcCache(maxEntries = 24) {
  const entries = new Map<string, CachedCalculation>();
  return {
    read(key: string) {
      const hit = entries.get(key);
      if (hit) {
        entries.delete(key);
        entries.set(key, hit);
      }
      return hit;
    },
    write(key: string, value: CachedCalculation) {
      entries.delete(key);
      entries.set(key, value);
      if (entries.size > maxEntries) {
        const oldest = entries.keys().next();
        if (!oldest.done) entries.delete(oldest.value);
      }
    },
  };
}

export function scheduleLiveDivinationCalculation(
  generation: ReturnType<typeof createAsyncGeneration>,
  delay: number | undefined,
  calculate: (isCurrent: () => boolean, signal?: AbortSignal) => Promise<void>,
): () => void {
  const token = generation.begin(new AbortController());
  const isCurrent = () => generation.isCurrent(token);
  const start = () => {
    if (isCurrent()) void calculate(isCurrent, token.signal);
  };
  const timer = delay === undefined ? undefined : setTimeout(start, delay);
  if (delay === undefined) start();
  return () => {
    generation.invalidate(token);
    clearTimeout(timer);
  };
}

const calcCache = createDivinationCalcCache();

export function extractDivinationPromptText(res: unknown): string {
  if (!res || typeof res !== 'object') return '';
  const p = (res as { prompt?: { text?: unknown } }).prompt;
  return typeof p?.text === 'string' ? p.text : '';
}

function asFields(value: unknown): Payload {
  return value && typeof value === 'object' ? value as Payload : {};
}

export function prepareLiveDivinationPayload(
  method: Method,
  payload: Payload,
  rules: Rules,
  tier?: PromptTier,
): Payload {
  const allowClassics = tier !== undefined && !NON_CLASSICS_METHODS.has(method)
    && !(method === 'huangji-jingshi' && asFields(payload.huangji).mode === 'reference');
  const withRules = applyGlobalRulesToPayload(method, payload, allowClassics, rules) as Payload;
  if (tier === undefined) return withRules;
  const prompt = {
    ...asFields(withRules.prompt),
    ...asFields(payload.prompt),
    ...(allowClassics ? { includeClassics: tier === 'deep' } : {}),
  };
  return Object.keys(prompt).length ? { ...withRules, prompt } : withRules;
}

export function liveDivinationCacheKey(boardSignature: string, guidance: Rules['prompt'], tier?: PromptTier, question?: string) {
  return JSON.stringify([boardSignature, guidance, tier, question]);
}

interface BaseOptions {
  method: Method;
  enabled: boolean;
  payload: Payload;
}

interface PreviewOptions extends BaseOptions {
  preview: 'folk' | 'liuyao';
}

interface ReadingOptions extends BaseOptions {
  preview?: never;
  question: string;
  promptTier: PromptTier;
  autoSaveMode?: 'immediate' | 'on-engage' | 'off';
  preloadBoard?: boolean;
  renderBoard?: (result: unknown, isCurrent: () => boolean, signal?: AbortSignal) => Promise<boolean>;
}

export type UseLiveDivinationCalcOptions = PreviewOptions | ReadingOptions;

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

export function useLiveDivinationCalc(options: UseLiveDivinationCalcOptions): UseLiveDivinationCalcResult {
  const { method, enabled, payload, preview } = options;
  const { question = '', promptTier, autoSaveMode = 'immediate', preloadBoard = true, renderBoard } = options.preview ? {} : options;
  const [generation] = React.useState(createAsyncGeneration);
  const lastBoardSigRef = React.useRef('');
  const [snapshot, setSnapshot] = React.useState<LiveDivinationSnapshot | null>(null);
  const [loading, setLoading] = React.useState(Boolean(renderBoard));
  const [updatingPrompt, setUpdatingPrompt] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [retryCount, setRetryCount] = React.useState(0);
  const [rules, setRules] = React.useState(loadGlobalRules);
  const [debouncedQuestion, setDebouncedQuestion] = React.useState(question);

  React.useLayoutEffect(() => {
    const syncRules = () => {
      generation.invalidate();
      setRules(loadGlobalRules());
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key === GLOBAL_RULES_STORAGE_KEY || event.key === null) syncRules();
    };
    window.addEventListener(GLOBAL_RULES_CHANGED_EVENT, syncRules);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(GLOBAL_RULES_CHANGED_EVENT, syncRules);
      window.removeEventListener('storage', onStorage);
    };
  }, [generation]);

  React.useEffect(() => {
    if (preview) return;
    const timer = window.setTimeout(() => setDebouncedQuestion(question), 220);
    return () => window.clearTimeout(timer);
  }, [preview, question]);

  React.useEffect(() => {
    if (preview) return;
    preloadCalculateEngine(method);
    if (preloadBoard) preloadVisualBoardAssets(method);
  }, [method, preloadBoard, preview]);

  const { question: defaultQuestion, ...boardRest } = payload;
  const boardPayloadKey = JSON.stringify(preview ? payload : boardRest);
  const questionFor = (value: string) => value.trim() || (typeof defaultQuestion === 'string' ? defaultQuestion : '');
  const effectiveQuestion = questionFor(debouncedQuestion);
  const supportsClassics = !NON_CLASSICS_METHODS.has(method);
  const effectiveTier = !supportsClassics && promptTier === 'deep' ? 'standard' : promptTier;
  const boardSignature = `${method}:${JSON.stringify({ ...rules, prompt: undefined })}:${boardPayloadKey}`;
  const cacheKey = liveDivinationCacheKey(boardSignature, rules.prompt, effectiveTier, preview ? undefined : effectiveQuestion);
  const currentKey = liveDivinationCacheKey(boardSignature, rules.prompt, effectiveTier, preview ? undefined : questionFor(question));
  const calculationKey = `${cacheKey}:${retryCount}`;

  React.useLayoutEffect(() => {
    if (!enabled) {
      lastBoardSigRef.current = '';
      setSnapshot(null);
      setLoading(false);
      setUpdatingPrompt(false);
      setError(null);
      return;
    }

    const retrying = retryCount > 0;
    const boardChanged = lastBoardSigRef.current !== boardSignature || retrying;
    const cached = retrying ? undefined : calcCache.read(cacheKey);
    setLoading((boardChanged && (!cached || Boolean(renderBoard))) || Boolean(preview && !cached));
    setUpdatingPrompt(!preview && !boardChanged && !cached);
    setError(null);

    const delay = preview === 'folk' ? 90 : preview === 'liuyao' ? 60
      : renderBoard ? (lastBoardSigRef.current && boardChanged ? 36 : 0) : 16;
    return scheduleLiveDivinationCalculation(generation, cached ? undefined : delay, async (isCurrent, signal) => {
      try {
        let value = cached;
        if (!value) {
          const parsed = JSON.parse(boardPayloadKey) as Payload;
          const finalPayload = prepareLiveDivinationPayload(
            method, preview ? parsed : { ...parsed, question: effectiveQuestion }, rules, effectiveTier,
          );
          const result = await runCalculateInBackground(method, finalPayload, { promptGuidance: rules.prompt });
          value = { result, payload: finalPayload };
        }
        if (!isCurrent()) return;
        if (renderBoard && boardChanged) {
          let rendered = false;
          try {
            rendered = await renderBoard(value.result, isCurrent, signal);
          } catch {
            // Renderer failures are retried through the same request lifecycle.
          }
          if (!isCurrent()) return;
          if (!rendered) {
            lastBoardSigRef.current = '';
            setError('盘面渲染失败，请点击重试');
            return;
          }
        }
        if (!cached) calcCache.write(cacheKey, value);
        lastBoardSigRef.current = boardSignature;
        setSnapshot({
          ...value, boardSignature, calculationKey,
          prompt: extractDivinationPromptText(value.result),
          question: effectiveQuestion,
        });
      } catch (err) {
        if (!isCurrent()) return;
        const fallback = renderBoard ? '排盘计算失败，请稍后重试' : '测算失败，请稍后重试';
        setError(err instanceof Error ? err.message : fallback);
        if (preview === 'liuyao') setSnapshot(null);
      } finally {
        if (isCurrent()) {
          setLoading(false);
          setUpdatingPrompt(false);
        }
      }
    });
  }, [
    boardPayloadKey, boardSignature, cacheKey, calculationKey, effectiveQuestion, effectiveTier,
    enabled, generation, method, preview, renderBoard, retryCount, rules,
  ]);

  const retry = React.useCallback(() => setRetryCount((count) => count + 1), []);
  const current = currentLiveDivinationSnapshot(snapshot, boardSignature, `${currentKey}:${retryCount}`, enabled && !error);
  const { saveNow: saveHistoryNow } = useAutoDivinationHistory({
    enabled: Boolean(current) && !preview && autoSaveMode !== 'off',
    method,
    boardSignature,
    question: current?.question ?? '',
    payload: current?.payload ?? null,
    result: current?.result ?? null,
    mode: autoSaveMode === 'on-engage' ? 'on-engage' : 'immediate',
  });

  return {
    result: (preview && enabled ? snapshot : current)?.result ?? null,
    rawPromptText: current?.prompt ?? '',
    loading,
    updatingPrompt: updatingPrompt || (!preview && enabled && !error && !current),
    error,
    supportsClassics,
    boardSignature,
    retry,
    saveHistoryNow,
  };
}
