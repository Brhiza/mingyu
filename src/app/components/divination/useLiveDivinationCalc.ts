import { onStorageChange } from '../../../web/browser-storage';
import { ResultCache } from '../../../web/workspace/result-cache';
import * as React from 'react';
import { warnDev } from '../../../lib/dev-log';
import { createAsyncGeneration } from '../../../lib/async-generation';
import type { Method } from '../../../method-meta';
import { supportsPromptClassicsTier } from '../../../prompt/prompt-tiers';
import { NO_RESULT_QUESTION } from '../../../prompt/prompt-question';
import { applyGlobalRulesToPayload, GLOBAL_RULES_CHANGED_EVENT, GLOBAL_RULES_STORAGE_KEY, loadGlobalRules } from '../../../web/web-settings';
import { preloadVisualBoardAssets } from '../boards/shared/board-registry';
import { preloadCalculateEngine, runCalculateInBackground, runRepromptInBackground } from '../../../workers/calc-runner';
import { asRecord } from '../../../lib/record-coerce';
import { schoolGroups } from '../../../prompt/schools';
import type { PromptTier } from '../LivePromptAiDock';
import { currentLiveDivinationSnapshot, useAutoDivinationHistory, type LiveDivinationSnapshot } from './useAutoDivinationHistory';

type Payload = Record<string, unknown>;
type Rules = ReturnType<typeof loadGlobalRules>;
type CachedCalculation = Pick<LiveDivinationSnapshot, 'result' | 'payload'>;

export function createDivinationCalcCache(maxEntries = 24) {
  const entries = new ResultCache<CachedCalculation>(maxEntries);
  return {
    read: (key: string) => entries.get(key),
    write: (key: string, value: CachedCalculation) => { entries.set(key, value); },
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
  const allowClassics = tier !== undefined && supportsPromptClassicsTier(method)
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

/** 已成局后变更解读选项，只更新提示词。复盘核验失败时不可静默重抽。 */
export async function refreshLiveReading(
  method: Method, saved: unknown, payload: Payload, guidance: Rules['prompt'], signal?: AbortSignal,
) {
  const previous = asRecord(saved);
  if (!previous?.data || previous.method !== method) throw new Error('原盘资料缺失或与本次术数不一致，请核对后重新排盘。');
  const promptOptions = asRecord(payload.prompt) ?? {};
  const { currentTime, timeBasis, pointTimeInput, data, outputLanguage } = previous;
  const next = await runRepromptInBackground<{ prompt: { text: string }; outputLanguage?: string }>({
    method, currentTime, question: payload.question || NO_RESULT_QUESTION,
    result: { method, currentTime, timeBasis, pointTimeInput, data, outputLanguage, promptOptions: previous.promptOptions },
    prompt: promptOptions, outputLanguage: payload.outputLanguage ?? 'zh-CN',
  }, { promptGuidance: guidance, signal });
  return { ...previous, readingOptions: promptOptions, prompt: next.prompt, outputLanguage: next.outputLanguage };
}

interface BaseOptions {
  method: Method; enabled: boolean; payload: Payload;
}

interface PreviewOptions extends BaseOptions {
  preview: 'folk' | 'liuyao';
}

interface ReadingOptions extends BaseOptions {
  preview?: never; question: string; promptTier: PromptTier; drawRevision?: number;
  autoSaveMode?: 'immediate' | 'on-engage' | 'off'; preloadBoard?: boolean;
}

export type UseLiveDivinationCalcOptions = PreviewOptions | ReadingOptions;

export interface UseLiveDivinationCalcResult {
  result: unknown | null; rawPromptText: string; loading: boolean; updatingPrompt: boolean;
  error: string | null; supportsClassics: boolean; boardSignature: string; recordId?: string;
  retry: () => void;
  saveHistoryNow: () => void;
}

export function useLiveDivinationCalc(options: UseLiveDivinationCalcOptions): UseLiveDivinationCalcResult {
  const { method, payload, preview } = options;
  const clockError = typeof payload.clockError === 'string' ? payload.clockError : null;
  const enabled = options.enabled && !clockError;
  const { question = '', promptTier, drawRevision = 0, autoSaveMode = 'immediate', preloadBoard = true } = options.preview ? {} : options;
  const [generation] = React.useState(createAsyncGeneration);
  const lastBoardSigRef = React.useRef('');
  const [snapshot, setSnapshot] = React.useState<LiveDivinationSnapshot | null>(null);
  const snapshotRef = React.useRef<LiveDivinationSnapshot | null>(null);
  snapshotRef.current = snapshot;
  const [progress, setProgress] = React.useState<'idle' | 'board' | 'prompt'>('idle');
  const [error, setError] = React.useState<string | null>(null);
  const [retryCount, setRetryCount] = React.useState(0);
  const [rules, setRules] = React.useState(loadGlobalRules);
  const [debouncedQuestion, setDebouncedQuestion] = React.useState(question);

  React.useLayoutEffect(() => {
    const syncRules = () => {
      generation.invalidate();
      setRules(loadGlobalRules());
    };
    return onStorageChange([GLOBAL_RULES_STORAGE_KEY], [GLOBAL_RULES_CHANGED_EVENT], syncRules);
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

  const defaultQuestion = typeof payload.question === 'string' ? payload.question : '';
  const boardPayloadKey = React.useMemo(() => {
    if (preview) return JSON.stringify(payload);
    const { question: _defaultQuestion, ...boardRest } = payload;
    return JSON.stringify(boardRest);
  }, [preview, payload]);
  const rulesBoardKey = React.useMemo(
    () => JSON.stringify({ ...rules, prompt: undefined }),
    [rules],
  );
  const questionFor = (value: string) => value.trim() || defaultQuestion;
  const effectiveQuestion = questionFor(debouncedQuestion);
  const supportsClassics = supportsPromptClassicsTier(method);
  const effectiveTier = !supportsClassics && promptTier === 'deep' ? 'standard' : promptTier;
  const boardSignature = `${method}:${rulesBoardKey}:${boardPayloadKey}${drawRevision ? `:${drawRevision}` : ''}`;
  const cacheKey = React.useMemo(
    () => liveDivinationCacheKey(boardSignature, rules.prompt, effectiveTier, preview ? undefined : effectiveQuestion),
    [boardSignature, rules.prompt, effectiveTier, preview, effectiveQuestion],
  );
  const instantQuestion = questionFor(question);
  const currentKey = React.useMemo(
    () => preview ? cacheKey : liveDivinationCacheKey(boardSignature, rules.prompt, effectiveTier, instantQuestion),
    [preview, cacheKey, boardSignature, rules.prompt, effectiveTier, instantQuestion],
  );
  const calculationKey = `${cacheKey}:${retryCount}`;

  const skipCacheNonceRef = React.useRef(0);
  const consumedSkipNonceRef = React.useRef(0);

  React.useLayoutEffect(() => {
    if (!enabled) {
      lastBoardSigRef.current = '';
      snapshotRef.current = null;
      setSnapshot(null);
      setProgress('idle');
      setError(null);
      return;
    }

    const retrying = skipCacheNonceRef.current !== consumedSkipNonceRef.current;
    if (retrying) consumedSkipNonceRef.current = skipCacheNonceRef.current;
    const boardChanged = lastBoardSigRef.current !== boardSignature || retrying;
    const prevSnapshot = snapshotRef.current;
    const reuse = !preview && !boardChanged && prevSnapshot?.boardSignature === boardSignature
      && prevSnapshot.question === effectiveQuestion && schoolGroups(method).length ? prevSnapshot : undefined;
    const cached = retrying || (reuse && reuse.calculationKey !== calculationKey) ? undefined : calcCache.read(cacheKey);
    setProgress(cached ? 'idle' : (boardChanged || preview) ? 'board' : 'prompt');
    setError(null);

    const delay = preview === 'folk' ? 90 : preview === 'liuyao' ? 60
      : lastBoardSigRef.current && boardChanged ? 36 : 16;
    return scheduleLiveDivinationCalculation(generation, cached ? undefined : delay, async (isCurrent, signal) => {
      try {
        let value = cached;
        if (!value) {
          const parsed = JSON.parse(boardPayloadKey) as Payload;
          const finalPayload = prepareLiveDivinationPayload(
            method, preview ? parsed : { ...parsed, question: effectiveQuestion }, rules, effectiveTier,
          );
          const result = reuse
            ? await refreshLiveReading(method, reuse.result, finalPayload, rules.prompt, signal)
            : await runCalculateInBackground(method, finalPayload, { promptGuidance: rules.prompt, signal });
          value = { result, payload: finalPayload };
        }
        if (!isCurrent()) return;
        if (!cached) calcCache.write(cacheKey, value);
        lastBoardSigRef.current = boardSignature;
        const nextSnapshot: LiveDivinationSnapshot = {
          ...value, boardSignature, calculationKey,
          prompt: extractDivinationPromptText(value.result),
          question: effectiveQuestion,
        };
        snapshotRef.current = nextSnapshot;
        setSnapshot(nextSnapshot);
      } catch (err) {
        if (!isCurrent()) return;
        warnDev('useLiveDivinationCalc', `计算盘面失败（${method}）`, err);
        const fallback = preview ? '测算失败，请稍后重试' : '排盘计算失败，请稍后重试';
        setError(err instanceof Error ? err.message : fallback);
        if (preview) {
          snapshotRef.current = null;
          setSnapshot(null);
        }
      } finally {
        if (isCurrent()) setProgress('idle');
      }
    });
  }, [
    boardPayloadKey, boardSignature, cacheKey, calculationKey, effectiveQuestion, effectiveTier,
    enabled, generation, method, preview, retryCount, rules,
  ]);

  const retry = React.useCallback(() => {
    skipCacheNonceRef.current += 1;
    setRetryCount((count) => count + 1);
  }, []);
  const current = currentLiveDivinationSnapshot(snapshot, boardSignature, `${currentKey}:${retryCount}`, enabled && !error);
  const { saveNow: saveHistoryNow, recordId } = useAutoDivinationHistory({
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
    loading: progress === 'board',
    updatingPrompt: progress === 'prompt' || (!preview && enabled && !error && !current),
    error: clockError ?? error,
    supportsClassics,
    boardSignature,
    recordId,
    retry,
    saveHistoryNow,
  };
}
