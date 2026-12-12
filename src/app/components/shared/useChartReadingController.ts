import * as React from 'react';
import { BUILTIN_AI_BASE_URL } from '../../../ai';
import { subscribePageHideRescue } from '../../../lib/page-lifecycle';
import { isWebAiConfigured, isWebAiEnabled, readWebAiConfig } from '../../../web/web-ai';
import { useWorkspaceModals } from '../../contexts/WorkspaceModalContext';
import { useBuiltinAiModel } from '../../hooks/useBuiltinAiModel';
import type { AiChatMessage } from './AiReadingBlocks';
import type { ChartReadingMemory } from './chart-reading-persistence';
import { type ChartReadingRuntime, createChartReadingRuntime, flushPartialStreamSnapshot, resolveComposerSubmission, resolveStreamTerminalStatus, runVersionedPersistence, toChartReadingMessages } from './chart-reading-session';
import { useStreamingChartReading } from './useStreamingChartReading';
import type { ReadingPanelProps } from './chart-reading-panel-types';

export function useChartReadingController({
  variant, prompt, readingKey, context = '', boardSignature, initialReading,
  onSave, onClear, onQuestion, onEngage, inspiration,
  autoStartToken = 0, autoStartPending = false, onAutoStartConsumed,
}: ReadingPanelProps) {
  const isResult = variant === 'result';
  const modals = useWorkspaceModals();
  const [memory, setMemory] = React.useState<ChartReadingMemory>(() => initialReading ?? { turns: [], context: '' });
  const [frozenPrompt, setFrozenPrompt] = React.useState('');
  const [visible, setVisible] = React.useState<AiChatMessage[]>(memory.turns);
  const [draft, setDraft] = React.useState('');
  const [status, setStatus] = React.useState('');
  const [signature, setSignature] = React.useState<string | undefined>(() =>
    initialReading?.turns.length && boardSignature ? boardSignature : undefined,
  );
  const needsInitialSignatureRef = React.useRef(Boolean(initialReading?.turns.length && !boardSignature));
  const [config, setConfig] = React.useState(readWebAiConfig);
  const builtinModel = useBuiltinAiModel(config);

  const { isStreaming, isActive, peekText, run, stop, reset } = useStreamingChartReading(() => setConfig(readWebAiConfig), true);
  const ready = Boolean(prompt.trim() && isWebAiEnabled() && isWebAiConfigured(config));
  const stale = Boolean(boardSignature) && signature !== undefined && signature !== boardSignature;

  React.useEffect(() => {
    if (needsInitialSignatureRef.current && boardSignature) {
      needsInitialSignatureRef.current = false;
      setSignature((prev) => prev ?? boardSignature);
    }
  }, [boardSignature]);

  const outputRef = React.useRef<HTMLDivElement>(null);
  const runtimeRef = React.useRef<ChartReadingRuntime | null>(null);
  if (!runtimeRef.current) {
    runtimeRef.current = createChartReadingRuntime(readingKey, memory.turns.length);
  }
  const runtime = runtimeRef.current;
  runtime.memoryTurnsLen = memory.turns.length;

  const latestRef = React.useRef({ onSave, onClear, initialReading, peekText });
  latestRef.current = { onSave, onClear, initialReading, peekText };

  const flushPartialStream = React.useCallback((reason: 'checkpoint' | 'rescue') => {
    flushPartialStreamSnapshot(runtime, reason, latestRef.current.peekText, latestRef.current.onSave);
  }, [runtime]);

  React.useEffect(() => {
    runtime.mounted = true;
    const unsubscribe = subscribePageHideRescue(() => flushPartialStream('rescue'));
    return () => {
      runtime.mounted = false;
      unsubscribe();
      flushPartialStream('rescue');
    };
  }, [flushPartialStream, runtime]);

  React.useEffect(() => {
    if (readingKey === runtime.lastReadingKey) return;
    runtime.lastReadingKey = readingKey;
    if (isActive()) return;
    const nextReading = latestRef.current.initialReading;
    if (nextReading && nextReading.turns.length > 0) {
      runtime.activeKey = readingKey;
      runtime.memoryTurnsLen = nextReading.turns.length;
      setMemory(nextReading);
      setVisible(nextReading.turns);
      setFrozenPrompt(prompt);
      setSignature(boardSignature || undefined);
      needsInitialSignatureRef.current = Boolean(!boardSignature);
      setStatus('');
      runtime.lastAttempt = undefined;
      return;
    }
    if (runtime.memoryTurnsLen === 0) runtime.activeKey = readingKey;
  }, [boardSignature, isActive, prompt, readingKey, runtime]);

  function changeDraft(next: string) {
    if (runtime.boundInspiration && !next.trim().startsWith(runtime.boundInspiration.label)) {
      runtime.boundInspiration = undefined;
    }
    runtime.draft = next;
    runtime.draftVersion++;
    setDraft(next);
  }

  React.useLayoutEffect(() => () => {
    if (runtime.inspirationKey !== undefined) modals.close('inspiration', runtime.inspirationKey);
  }, [modals, inspiration?.method, boardSignature, runtime]);

  React.useEffect(() => {
    const frame = requestAnimationFrame(() => {
      if (outputRef.current && runtime.nearBottom) outputRef.current.scrollTop = outputRef.current.scrollHeight;
    });
    return () => cancelAnimationFrame(frame);
  }, [visible, runtime]);

  function persistMemory(next: ChartReadingMemory, targetKey?: string, keepStatus?: string) {
    runVersionedPersistence(runtime, () => latestRef.current.onSave?.(next, targetKey), {
      onSyncSuccess: () => { if (!keepStatus) setStatus(''); },
      onFailure: () => setStatus('解读未保存，请检查浏览器存储或清理旧解读。'),
    });
  }

  function ask(
    question?: string,
    restart = false,
    fromComposer = false,
    displayContent?: string,
    baseOverride?: AiChatMessage[],
  ) {
    const currentConfig = readWebAiConfig();
    if (!ready || !isWebAiEnabled() || !isWebAiConfigured(currentConfig) || isActive() || (stale && !restart)) return;
    const base = baseOverride ?? (restart ? [] : memory.turns);
    if (restart || base.length === 0) runtime.activeKey = readingKey;
    const targetKey = runtime.activeKey ?? readingKey;
    const nextContext = base.length ? memory.context : context;
    const nextPrompt = isResult && base.length && frozenPrompt ? frozenPrompt : prompt;
    const userTurn: AiChatMessage | undefined = question
      ? { role: 'user', content: question, ...(displayContent && displayContent !== question ? { displayContent } : {}) }
      : undefined;
    const turns: AiChatMessage[] = userTurn ? [...base, userTurn] : base;
    const token = runtime.draftVersion;
    if (fromComposer && !isResult) {
      runtime.boundInspiration = undefined;
      changeDraft('');
      if (question) onQuestion?.(question);
    }
    runtime.lastAttempt = { question, displayContent, restart, baseTurns: base };
    onEngage?.();
    const model = currentConfig.baseUrl === BUILTIN_AI_BASE_URL ? '' : currentConfig.model.trim();
    void run(currentConfig, toChartReadingMessages(nextPrompt, nextContext, turns), (frame) => {
      if (frame.phase === 'started') {
        runtime.activeStream = {
          turns, context: nextContext, model, restart, targetKey,
          content: '', reasoning: '', lastSavedFingerprint: '', lastSavedAt: 0,
        };
        setSignature(boardSignature);
        setStatus('正在等待模型回复…');
        setVisible([...turns, { role: 'assistant', content: '', status: 'streaming' }]);
        return;
      }
      const reply: AiChatMessage = {
        role: 'assistant', content: frame.content, reasoning: frame.reasoning, model,
        status: frame.phase === 'completed' ? undefined : frame.phase,
        restarted: restart && runtime.memoryTurnsLen > 0,
      };
      setVisible([...turns, reply]);
      if (frame.phase === 'streaming') {
        if (runtime.activeStream) {
          runtime.activeStream.content = frame.content;
          runtime.activeStream.reasoning = frame.reasoning;
          flushPartialStream('checkpoint');
        }
        setStatus(frame.reasoning && !frame.content ? '模型正在深度思考…' : '正在生成…');
        return;
      }
      runtime.activeStream = null;
      const clearComposerDraft = () => {
        if (fromComposer && isResult && token === runtime.draftVersion) {
          runtime.boundInspiration = undefined;
          changeDraft('');
        }
      };
      if (frame.phase === 'completed') {
        const next = { context: nextContext, turns: [...turns, reply] };
        setMemory(next);
        setFrozenPrompt(nextPrompt);
        runtime.lastAttempt = undefined;
        persistMemory(next, targetKey);
        clearComposerDraft();
        return;
      }
      const hasPartial = Boolean(frame.content.trim() || frame.reasoning.trim());
      const nextStatus = resolveStreamTerminalStatus(
        frame.phase,
        frame.phase === 'failed' ? frame.error : undefined,
        hasPartial,
        isResult,
      );
      setStatus(nextStatus);
      if (hasPartial) {
        const next = { context: nextContext, turns: [...turns, reply] };
        setMemory(next);
        setFrozenPrompt(nextPrompt);
        persistMemory(next, targetKey, nextStatus);
        clearComposerDraft();
      }
    });
  }

  function applyClearedState() {
    runtime.activeStream = null;
    reset();
    setMemory({ context: '', turns: [] });
    setFrozenPrompt('');
    setVisible([]);
    setStatus('');
    setSignature(undefined);
    runtime.lastAttempt = undefined;
    runtime.boundInspiration = undefined;
  }

  function clear() {
    runVersionedPersistence(runtime, () => latestRef.current.onClear?.(runtime.activeKey ?? readingKey), {
      onSyncSuccess: applyClearedState,
      onAsyncSuccess: applyClearedState,
      onFailure: () => setStatus('解读移除失败，请检查浏览器存储。'),
    });
  }

  const askRef = React.useRef(ask);
  askRef.current = ask;
  React.useEffect(() => {
    if (!autoStartToken || runtime.consumedAutoStart === autoStartToken || !ready || stale) return;
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled || isActive() || runtime.consumedAutoStart === autoStartToken) return;
      runtime.consumedAutoStart = autoStartToken;
      onAutoStartConsumed?.(autoStartToken);
      if (runtime.memoryTurnsLen === 0) {
        askRef.current(isResult ? undefined : '请结合当前盘面做一次整体解读', true);
      }
    });
    return () => { cancelled = true; };
  }, [autoStartToken, isActive, isResult, onAutoStartConsumed, ready, runtime, stale]);

  const hasAiConfig = isWebAiEnabled() && isWebAiConfigured(config);
  const restartReading = () => ask(isResult ? undefined : '请结合当前盘面做一次整体解读', true);
  function retryReading() {
    const retry = runtime.lastAttempt;
    if (retry) ask(retry.question, retry.restart, false, retry.displayContent, retry.baseTurns);
  }

  function rereadCurrentBoard() {
    const firstUserTurn = memory.turns.find(({ role }) => role === 'user');
    ask(firstUserTurn?.content ?? '请结合新盘面重新解读', true, false, firstUserTurn?.displayContent);
  }

  function submitDraft() {
    const { content, displayContent } = resolveComposerSubmission(runtime.draft, runtime.boundInspiration);
    if (content) ask(content, false, true, displayContent);
  }

  function openInspiration() {
    if (!inspiration) return;
    runtime.inspirationKey = modals.openInspiration({
      ...inspiration, selectedQuestion: draft,
      onSelect: (selected, item) => {
        const label = item?.label?.trim();
        const fullPrompt = (item?.prompt ?? selected).trim();
        if (label && fullPrompt && label !== fullPrompt) {
          runtime.boundInspiration = { label, prompt: fullPrompt };
          changeDraft(label);
        } else {
          runtime.boundInspiration = undefined;
          changeDraft(selected);
        }
      },
    });
  }
  const displayStatus = status || (autoStartPending && !prompt.trim() ? '正在排盘并准备 AI 对话…' : '');

  return {
    visible, draft, changeDraft, config, builtinModel, isStreaming, ready, stale, hasAiConfig, displayStatus, outputRef,
    hasReading: memory.turns.length > 0,
    canRetry: Boolean(runtime.lastAttempt),
    onOutputScroll: ({ currentTarget }: React.UIEvent<HTMLDivElement>) => {
      runtime.nearBottom = currentTarget.scrollHeight - currentTarget.scrollTop - currentTarget.clientHeight <= 80;
    },
    restartReading, retryReading, rereadCurrentBoard, ask, clear, stop, submitDraft, openInspiration,
  };
}
