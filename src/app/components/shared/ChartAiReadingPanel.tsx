import * as React from 'react';
import { Check, ChevronLeft, Copy, Maximize2, Minimize2, RotateCcw, Settings2, Sparkles } from 'lucide-react';
import { BUILTIN_AI_BASE_URL, type AiMessage } from '../../../ai';
import { Button, CopyButton } from '../../../components/ui/index';
import { cn } from '../../../lib/utils';
import { isWebAiConfigured, isWebAiEnabled, readWebAiConfig, fetchBuiltinAiStatus, formatWebAiModelLabel, getCachedBuiltinAiModel } from '../../../web/web-ai';
import { useWorkspaceModals } from '../../contexts/WorkspaceModalContext';
import type { SynastryRelationship } from '../../../systems/focus-presets';
import type { InspirationContextMode, InspirationMethod } from '../../../web/workspace/inspiration-library-data';
import {
  AiFollowupComposer, AiFollowUpSuggestions, AiMessageList,
  type AiChatMessage, type ChartFollowUp,
} from './AiReadingBlocks';
import { appendPromptContext } from './PromptContextDrawer';
import type { ChartReadingMemory } from './chart-reading-persistence';
import { chartPromptMessages, formatChartReadingError, mergeChartUserMessages, useStreamingChartReading } from './useStreamingChartReading';

export type { ChartReadingMemory };

export interface ChartReadingCopyAction {
  text: string;
  disabled?: boolean;
  copied?: boolean;
  onCopy?: () => void;
  onCopied?: () => void;
}

export interface ChartReadingExpandAction {
  expanded: boolean;
  onToggle: () => void;
}

interface ReadingPanelProps {
  variant: 'result' | 'dock';
  prompt: string;
  readingKey?: string;
  context?: string;
  boardSignature?: string;
  followUps?: readonly ChartFollowUp[];
  initialReading?: ChartReadingMemory;
  onSave?: (memory: ChartReadingMemory, key?: string) => boolean | Promise<boolean>;
  onClear?: (key?: string) => boolean | Promise<boolean>;
  onExport?: (turns: AiChatMessage[]) => void;
  onQuestion?: (question: string) => void;
  onEngage?: () => void;
  onConfigure?: () => void;
  onBackToBoard?: () => void;
  copyPrompt?: ChartReadingCopyAction;
  expandControl?: ChartReadingExpandAction;
  initialQuestion?: string;
  autoStartToken?: number;
  autoStartPending?: boolean;
  onAutoStartConsumed?: (token: number) => void;
  inspiration?: { method: InspirationMethod; mode?: InspirationContextMode; compatRelationship?: SynastryRelationship };
  headerActions?: React.ReactNode;
  contextControls?: React.ReactNode;
  children?: React.ReactNode;
}

function toMessages(prompt: string, context: string, turns: AiChatMessage[]) {
  const messages = chartPromptMessages(appendPromptContext(prompt, context));
  for (const { role, content } of turns) {
    const last = messages.at(-1);
    if (role === 'user' && last?.role === 'user') {
      messages[messages.length - 1] = mergeChartUserMessages(last, { role, content });
    } else {
      messages.push({ role, content });
    }
  }
  const last: AiMessage | undefined = messages.at(-1);
  if (last?.role === 'user') last.submittedAt = new Date().toISOString();
  return messages;
}

export interface BoundInspiration {
  label: string;
  prompt: string;
}

export function resolveComposerSubmission(
  rawText: string,
  bound?: BoundInspiration,
): { content: string; displayContent?: string } {
  const trimmed = rawText.trim();
  if (!trimmed) return { content: '' };
  if (!bound || !trimmed.startsWith(bound.label)) {
    return { content: trimmed };
  }
  if (trimmed === bound.label) {
    return { content: bound.prompt, displayContent: bound.label };
  }
  const extra = trimmed
    .slice(bound.label.length)
    .trim()
    .replace(/^[，,：:；;、。.\-\s]+/, '')
    .trim();
  if (!extra) {
    return { content: bound.prompt, displayContent: bound.label };
  }
  return {
    content: `${bound.prompt}\n用户补充：${extra}`,
    displayContent: trimmed,
  };
}

interface ActiveStreamSnapshot {
  turns: AiChatMessage[];
  context: string;
  model: string;
  restart: boolean;
  targetKey?: string;
  content: string;
  reasoning: string;
  lastSavedFingerprint: string;
  lastSavedAt: number;
}

const STREAM_CHECKPOINT_INTERVAL_MS = 1500;

export function ChartAiReadingPanel({
  variant, prompt, readingKey, context = '', boardSignature, followUps = [], initialReading,
  onSave, onClear, onExport, onQuestion, onEngage, onConfigure,
  onBackToBoard, copyPrompt, expandControl,
  initialQuestion, autoStartToken = 0, autoStartPending = false, onAutoStartConsumed,
  inspiration, headerActions, contextControls, children,
}: ReadingPanelProps) {
  const isResult = variant === 'result';
  const modals = useWorkspaceModals();
  const [memory, setMemory] = React.useState<ChartReadingMemory>(() => initialReading ?? { turns: [], context: '' });
  const [frozenPrompt, setFrozenPrompt] = React.useState('');
  const [visible, setVisible] = React.useState<AiChatMessage[]>(memory.turns);
  const [draft, setDraft] = React.useState('');
  const [status, setStatus] = React.useState('');
  const [signature, setSignature] = React.useState<string>();
  const [config, setConfig] = React.useState(readWebAiConfig);
  const isBuiltinConfig = config.baseUrl.trim() === BUILTIN_AI_BASE_URL || config.model.trim() === 'builtin';
  const [builtinModel, setBuiltinModel] = React.useState<string | undefined>(() => getCachedBuiltinAiModel());

  React.useEffect(() => {
    if (!isBuiltinConfig) {
      setBuiltinModel(undefined);
      return;
    }
    const controller = new AbortController();
    void fetchBuiltinAiStatus(fetch, config.builtinToken ?? '', controller.signal).then((next) => {
      if (!controller.signal.aborted) setBuiltinModel(next.model);
    });
    return () => controller.abort();
  }, [isBuiltinConfig, config.builtinToken]);
  const lastAttempt = React.useRef<{
    question?: string;
    displayContent?: string;
    restart: boolean;
    baseTurns: AiChatMessage[];
  } | undefined>(undefined);
  const boundInspirationRef = React.useRef<BoundInspiration | undefined>(undefined);
  const { isStreaming, isActive, peekText, run, stop, reset } = useStreamingChartReading(() => setConfig(readWebAiConfig()), true);
  const ready = Boolean(prompt.trim() && isWebAiEnabled() && isWebAiConfigured(config));
  const stale = signature !== undefined && signature !== boardSignature;
  const output = React.useRef<HTMLDivElement>(null);
  const nearBottom = React.useRef(true);
  const draftRef = React.useRef('');
  const draftVersion = React.useRef(0);
  const inspirationKey = React.useRef<number | undefined>(undefined);
  const mountedRef = React.useRef(true);
  const persistenceVersion = React.useRef(0);
  const consumedAutoStartRef = React.useRef(0);
  const memoryTurnsLenRef = React.useRef(memory.turns.length);
  memoryTurnsLenRef.current = memory.turns.length;
  const activeKeyRef = React.useRef(readingKey);
  const lastReadingKeyRef = React.useRef(readingKey);
  const activeStreamRef = React.useRef<ActiveStreamSnapshot | null>(null);
  const onSaveRef = React.useRef(onSave);
  onSaveRef.current = onSave;
  const onClearRef = React.useRef(onClear);
  onClearRef.current = onClear;
  const latestInitialReadingRef = React.useRef(initialReading);
  latestInitialReadingRef.current = initialReading;
  const peekTextRef = React.useRef(peekText);
  peekTextRef.current = peekText;

  const flushPartialStream = React.useCallback((reason: 'checkpoint' | 'rescue') => {
    const snap = activeStreamRef.current;
    if (!snap) return;
    const buffered = reason === 'rescue' ? peekTextRef.current?.() : null;
    const content = buffered && buffered.content.length > snap.content.length ? buffered.content : snap.content;
    const reasoning = buffered && buffered.reasoning.length > snap.reasoning.length ? buffered.reasoning : snap.reasoning;
    if (!content.trim() && !reasoning.trim()) return;
    const fingerprint = `${content.length}:${reasoning.length}`;
    if (fingerprint === snap.lastSavedFingerprint) return;
    const now = Date.now();
    if (reason === 'checkpoint' && now - snap.lastSavedAt < STREAM_CHECKPOINT_INTERVAL_MS) return;
    snap.content = content;
    snap.reasoning = reasoning;
    const partialReply: AiChatMessage = {
      role: 'assistant',
      content,
      reasoning,
      model: snap.model,
      status: 'stopped',
      restarted: snap.restart && memoryTurnsLenRef.current > 0,
    };
    snap.lastSavedFingerprint = fingerprint;
    snap.lastSavedAt = now;
    void onSaveRef.current?.({ context: snap.context, turns: [...snap.turns, partialReply] }, snap.targetKey);
  }, []);

  React.useEffect(() => {
    mountedRef.current = true;
    const handleHide = () => flushPartialStream('rescue');
    const handleVisibility = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
        flushPartialStream('rescue');
      }
    };
    const canListenWindow = typeof window !== 'undefined' && typeof window.addEventListener === 'function';
    const canListenDocument = typeof document !== 'undefined' && typeof document.addEventListener === 'function';
    if (canListenWindow) window.addEventListener('pagehide', handleHide);
    if (canListenDocument) document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      mountedRef.current = false;
      if (canListenWindow && typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
        window.removeEventListener('pagehide', handleHide);
      }
      if (canListenDocument && typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
        document.removeEventListener('visibilitychange', handleVisibility);
      }
      flushPartialStream('rescue');
    };
  }, [flushPartialStream]);

  React.useEffect(() => {
    if (readingKey === lastReadingKeyRef.current) return;
    lastReadingKeyRef.current = readingKey;
    if (isActive()) return;
    const nextReading = latestInitialReadingRef.current;
    if (nextReading && nextReading.turns.length > 0) {
      activeKeyRef.current = readingKey;
      memoryTurnsLenRef.current = nextReading.turns.length;
      setMemory(nextReading);
      setVisible(nextReading.turns);
      setFrozenPrompt(prompt);
      setSignature(boardSignature);
      setStatus('');
      lastAttempt.current = undefined;
      return;
    }
    if (memoryTurnsLenRef.current === 0) {
      activeKeyRef.current = readingKey;
    }
  }, [boardSignature, isActive, prompt, readingKey]);

  function changeDraft(next: string) {
    if (boundInspirationRef.current && !next.trim().startsWith(boundInspirationRef.current.label)) {
      boundInspirationRef.current = undefined;
    }
    draftRef.current = next;
    draftVersion.current++;
    setDraft(next);
  }

  React.useLayoutEffect(() => () => {
    if (inspirationKey.current !== undefined) modals.close('inspiration', inspirationKey.current);
  }, [modals, inspiration?.method, boardSignature]);

  React.useEffect(() => {
    const frame = requestAnimationFrame(() => {
      if (output.current && nearBottom.current) output.current.scrollTop = output.current.scrollHeight;
    });
    return () => cancelAnimationFrame(frame);
  }, [visible]);

  function persistMemory(next: ChartReadingMemory, targetKey?: string, keepStatus?: string) {
    const saveToken = ++persistenceVersion.current;
    const saved = onSaveRef.current?.(next, targetKey);
    if (saved === false) {
      setStatus('解读未保存，请检查浏览器存储或清理旧解读。');
      return;
    }
    if (!keepStatus) setStatus('');
    if (saved && typeof saved !== 'boolean') {
      void saved.then(
        (ok) => {
          if (!ok && mountedRef.current && persistenceVersion.current === saveToken) {
            setStatus('解读未保存，请检查浏览器存储或清理旧解读。');
          }
        },
        () => {
          if (mountedRef.current && persistenceVersion.current === saveToken) {
            setStatus('解读未保存，请检查浏览器存储或清理旧解读。');
          }
        },
      );
    }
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
    if (restart || base.length === 0) {
      activeKeyRef.current = readingKey;
    }
    const targetKey = activeKeyRef.current ?? readingKey;
    const nextContext = base.length ? memory.context : context;
    const nextPrompt = isResult && base.length && frozenPrompt ? frozenPrompt : prompt;
    const userTurn: AiChatMessage | undefined = question
      ? {
        role: 'user',
        content: question,
        ...(displayContent && displayContent !== question ? { displayContent } : {}),
      }
      : undefined;
    const turns: AiChatMessage[] = userTurn ? [...base, userTurn] : base;
    const token = draftVersion.current;
    if (fromComposer && !isResult) {
      boundInspirationRef.current = undefined;
      changeDraft('');
      if (question) onQuestion?.(question);
    }
    lastAttempt.current = { question, displayContent, restart, baseTurns: base };
    onEngage?.();
    const model = currentConfig.baseUrl === BUILTIN_AI_BASE_URL ? '' : currentConfig.model.trim();
    void run(currentConfig, toMessages(nextPrompt, nextContext, turns), (frame) => {
      if (frame.phase === 'started') {
        activeStreamRef.current = {
          turns,
          context: nextContext,
          model,
          restart,
          targetKey,
          content: '',
          reasoning: '',
          lastSavedFingerprint: '',
          lastSavedAt: 0,
        };
        setSignature(boardSignature);
        setStatus('正在等待模型回复…');
        setVisible([...turns, { role: 'assistant', content: '', status: 'streaming' }]);
        return;
      }
      const reply: AiChatMessage = {
        role: 'assistant', content: frame.content, reasoning: frame.reasoning, model,
        status: frame.phase === 'completed' ? undefined : frame.phase,
        restarted: restart && memoryTurnsLenRef.current > 0,
      };
      setVisible([...turns, reply]);
      switch (frame.phase) {
        case 'streaming':
          if (activeStreamRef.current) {
            activeStreamRef.current.content = frame.content;
            activeStreamRef.current.reasoning = frame.reasoning;
            flushPartialStream('checkpoint');
          }
          setStatus(frame.reasoning && !frame.content ? '模型正在深度思考…' : '正在生成…');
          break;
        case 'completed': {
          activeStreamRef.current = null;
          const next = { context: nextContext, turns: [...turns, reply] };
          setMemory(next);
          setFrozenPrompt(nextPrompt);
          lastAttempt.current = undefined;
          persistMemory(next, targetKey);
          if (fromComposer && isResult && token === draftVersion.current) {
            boundInspirationRef.current = undefined;
            changeDraft('');
          }
          break;
        }
        case 'stopped':
        case 'incomplete':
        case 'failed': {
          activeStreamRef.current = null;
          const hasPartial = Boolean(frame.content.trim() || frame.reasoning.trim());
          const nextStatus = frame.phase === 'failed'
            ? formatChartReadingError(frame.error, isResult ? 'single' : 'live')
            : frame.phase === 'stopped'
              ? (hasPartial ? '已停止，已收到的内容已保存。' : '已停止。')
              : (hasPartial ? '回答未完整结束，已保留并保存本次内容，可重试或继续追问。' : '回答未完整结束，请重试。');
          setStatus(nextStatus);
          if (hasPartial) {
            const next = { context: nextContext, turns: [...turns, reply] };
            setMemory(next);
            setFrozenPrompt(nextPrompt);
            persistMemory(next, targetKey, nextStatus);
            if (fromComposer && isResult && token === draftVersion.current) {
              boundInspirationRef.current = undefined;
              changeDraft('');
            }
          }
          break;
        }
      }
    });
  }

  function applyClearedState() {
    activeStreamRef.current = null;
    reset();
    setMemory({ context: '', turns: [] });
    setFrozenPrompt('');
    setVisible([]);
    setStatus('');
    setSignature(undefined);
    lastAttempt.current = undefined;
    boundInspirationRef.current = undefined;
  }

  function clear() {
    const clearToken = ++persistenceVersion.current;
    const cleared = onClearRef.current?.(activeKeyRef.current ?? readingKey);
    if (cleared === false) {
      setStatus('解读移除失败，请检查浏览器存储。');
      return;
    }
    if (cleared && typeof cleared !== 'boolean') {
      void cleared.then(
        (ok) => {
          if (!mountedRef.current || persistenceVersion.current !== clearToken) return;
          if (!ok) {
            setStatus('解读移除失败，请检查浏览器存储。');
            return;
          }
          applyClearedState();
        },
        () => {
          if (mountedRef.current && persistenceVersion.current === clearToken) {
            setStatus('解读移除失败，请检查浏览器存储。');
          }
        },
      );
      return;
    }
    applyClearedState();
  }

  const hasAiConfig = isWebAiEnabled() && isWebAiConfigured(config);
  const startLabel = memory.turns.length ? '重新解读' : '整体解读当前盘面';
  const startTrigger = (
    <button
      id={isResult ? 'ai-start' : undefined}
      type="button"
      className={isResult
        ? 'ai-starter-pill inline-flex items-center gap-1.5 rounded-full border border-border-contrast bg-[var(--accent-soft)] px-4 py-2 text-[13px] font-bold text-primary-deep shadow-xs transition enabled:hover:border-primary-strong enabled:hover:-translate-y-px disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer'
        : 'live-dock-starter-btn inline-flex items-center gap-1.5 rounded-full border border-border-contrast px-4 py-2 text-[13px] font-bold whitespace-nowrap disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer'}
      disabled={!ready || isStreaming}
      onClick={() => ask(isResult ? undefined : '请结合当前盘面做一次整体解读', true)}
    >
      <Sparkles size={14} aria-hidden="true" />
      <span>{startLabel}</span>
    </button>
  );
  const retry = lastAttempt.current;
  const askRef = React.useRef(ask);
  askRef.current = ask;
  React.useEffect(() => {
    if (!autoStartToken || consumedAutoStartRef.current === autoStartToken || !ready || stale) return;
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled || isActive() || consumedAutoStartRef.current === autoStartToken) return;
      consumedAutoStartRef.current = autoStartToken;
      onAutoStartConsumed?.(autoStartToken);
      if (memoryTurnsLenRef.current === 0) {
        askRef.current(isResult ? undefined : '请结合当前盘面做一次整体解读', true);
      }
    });
    return () => { cancelled = true; };
  }, [autoStartToken, isActive, isResult, onAutoStartConsumed, ready, stale]);
  const displayStatus = status || (autoStartPending && !prompt.trim() ? '正在排盘并准备 AI 对话…' : '');
  const composer = (
    <>
      {memory.turns.length > 0 && !isStreaming && !stale ? (
        <AiFollowUpSuggestions items={followUps} onSelect={(question) => ask(question)} />
      ) : null}
      <AiFollowupComposer
        value={draft} onChange={changeDraft}
        onSend={() => {
          const { content, displayContent } = resolveComposerSubmission(draftRef.current, boundInspirationRef.current);
          if (content) ask(content, false, true, displayContent);
        }}
        onStop={stop} streaming={isStreaming} sendDisabled={!ready || stale || !draft.trim()}
        variant={variant} stopPropagationOnEnter
        showStop={!isResult} inputId={isResult ? 'ai-question' : undefined} sendId={isResult ? 'ai-ask' : undefined}
        leftAction={inspiration ? (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label="问题灵感"
            title="问题灵感"
            className="size-8 rounded-full text-primary-strong hover:bg-accent"
            disabled={isStreaming || !ready}
            onClick={() => {
              inspirationKey.current = modals.openInspiration({
                ...inspiration, selectedQuestion: draft,
                onSelect: (selected, item) => {
                  const label = item?.label?.trim();
                  const fullPrompt = (item?.prompt ?? selected).trim();
                  if (label && fullPrompt && label !== fullPrompt) {
                    boundInspirationRef.current = { label, prompt: fullPrompt };
                    changeDraft(label);
                  } else {
                    boundInspirationRef.current = undefined;
                    changeDraft(selected);
                  }
                },
              });
            }}
          >
            <Sparkles size={15} aria-hidden="true" />
          </Button>
        ) : null}
      />
    </>
  );

  return (
    <div className={isResult ? 'workspace-pane-ai flex h-full min-h-0 flex-1 flex-col min-w-0' : 'contents'}>
      <section className={isResult ? cn('panel-card ai-panel flex h-full min-h-0 flex-1 flex-col gap-2 min-w-0',
        isWebAiConfigured(config) ? 'is-model-configured' : 'is-model-unconfigured',
        visible.length > 0 && 'has-ai-messages', isStreaming && 'is-ai-streaming') : 'contents'}>
        <div className="ai-chat-headbar flex min-h-9 shrink-0 items-center justify-between gap-2 border-b border-border/70 pb-1.5">
          <div className="flex min-w-0 items-center gap-1.5">
            {onBackToBoard ? (
              <Button
                type="button"
                variant="ghost"
                size="xs"
                className="-ml-1.5 h-8 gap-0.5 px-2 text-xs font-semibold text-foreground min-[680px]:hidden"
                onClick={onBackToBoard}
              >
                <ChevronLeft className="size-4" aria-hidden="true" />
                <span>盘面</span>
              </Button>
            ) : null}
            <span className={cn(
              'ai-chat-model-badge truncate text-xs font-bold text-foreground',
              onBackToBoard && 'max-[679px]:hidden',
            )}>
              {formatWebAiModelLabel(config, builtinModel)}
            </span>
            {headerActions}
          </div>
          <div className="ai-headbar-actions inline-flex shrink-0 flex-nowrap items-center gap-1">
            {isResult && isStreaming ? <Button id="ai-stop" variant="destructive" size="xs" onClick={stop}>停止</Button> : null}
            {!isStreaming && visible.length > 0 ? (
              <>
                <Button
                  id={isResult ? 'ai-start' : undefined}
                  type="button"
                  variant="ghost"
                  size="xs"
                  disabled={!ready}
                  title="重新解读"
                  onClick={() => ask(isResult ? undefined : '请结合当前盘面做一次整体解读', true)}
                >
                  <RotateCcw className="size-3.5" aria-hidden="true" />
                  <span>重解</span>
                </Button>
                {isResult && onExport ? (
                  <Button type="button" variant="ghost" size="xs" onClick={() => onExport(visible)}>导出</Button>
                ) : null}
                <Button type="button" variant="ghost" size="xs" onClick={clear}>清空</Button>
              </>
            ) : null}
            {copyPrompt ? (
              copyPrompt.onCopy ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  aria-label="复制提示词"
                  title="复制提示词"
                  disabled={copyPrompt.disabled}
                  onClick={copyPrompt.onCopy}
                >
                  {copyPrompt.copied ? <Check className="size-3.5" aria-hidden="true" /> : <Copy className="size-3.5" aria-hidden="true" />}
                  <span className="max-[679px]:hidden">{copyPrompt.copied ? '已复制' : '提示词'}</span>
                </Button>
              ) : (
                <CopyButton
                  variant="ghost"
                  size="xs"
                  text={copyPrompt.text}
                  label="提示词"
                  copiedLabel="已复制"
                  toastSuccess="已复制提示词"
                  aria-label="复制提示词"
                  disabled={copyPrompt.disabled}
                  onCopied={copyPrompt.onCopied}
                  className="[&_span]:max-[679px]:hidden"
                />
              )
            ) : null}
            {onConfigure ? (
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="size-7"
                aria-label="配置 AI"
                title="配置 AI"
                onClick={onConfigure}
              >
                <Settings2 className="size-3.5" aria-hidden="true" />
              </Button>
            ) : null}
            {expandControl ? (
              <Button
                type="button"
                variant="ghost"
                size="xs"
                className="live-dock-expand-btn max-[679px]:hidden"
                aria-label={expandControl.expanded ? '还原分栏' : '放大对话'}
                aria-pressed={expandControl.expanded}
                onClick={expandControl.onToggle}
              >
                {expandControl.expanded ? <Minimize2 className="size-3.5" aria-hidden="true" /> : <Maximize2 className="size-3.5" aria-hidden="true" />}
                <span>{expandControl.expanded ? '还原' : '放大'}</span>
              </Button>
            ) : null}
          </div>
        </div>
        {children}
        {stale && !isStreaming ? (
          <div className="live-dock-stale-bar shrink-0 rounded-lg border border-border/70 bg-muted/60 px-2.5 py-1.5 text-xs" role="status">
            <span>盘面已更新</span>
            <button type="button" className="live-dock-inline-link" disabled={!ready}
              onClick={() => {
                const firstUserTurn = memory.turns.find(({ role }) => role === 'user');
                ask(firstUserTurn?.content ?? '请结合新盘面重新解读', true, false, firstUserTurn?.displayContent);
              }}>
              按新盘重解
            </button>
          </div>
        ) : null}
        <div role="status" id={isResult ? 'ai-status' : undefined} className={isResult ? 'shrink-0 rounded-lg border border-border bg-muted px-3 py-1.5 text-xs text-muted-foreground' : 'live-dock-status shrink-0'} hidden={!displayStatus}>
          {displayStatus}
          {retry && !isStreaming && !stale ? (
            <Button type="button" variant="ghost" size="xs" disabled={!ready}
              onClick={() => ask(retry.question, retry.restart, false, retry.displayContent, retry.baseTurns)}>重试</Button>
          ) : null}
        </div>
        <div id={isResult ? 'ai-output' : undefined} ref={output}
          className={isResult ? 'ws-scroll-fade-y ws-scroll-fade-sm flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto overscroll-contain pt-0 pb-2 wrap-anywhere' : 'live-dock-chat-thread pt-0 pb-1'} aria-live="polite"
          onScroll={({ currentTarget: element }) => {
            nearBottom.current = element.scrollHeight - element.scrollTop - element.clientHeight <= 80;
          }}>
          {isResult && initialQuestion?.trim() && (visible.length > 0 || isStreaming || autoStartPending) ? (
            <article className="ai-message grid min-w-0 gap-1.5 rounded-xl ai-message-user">
              <p className="m-0 whitespace-pre-wrap text-[13.5px] leading-relaxed">{initialQuestion.trim()}</p>
            </article>
          ) : null}
          {visible.length === 0 && !autoStartPending ? (
            <div className={cn('flex flex-1 flex-col items-center justify-center gap-2 py-8 text-center', !isResult && 'live-dock-chat-empty')}>
              {startTrigger}
              {!hasAiConfig ? <p className="m-0 text-xs text-muted-foreground">请先点击右上角设置图标配置 AI 模型</p> : null}
            </div>
          ) : null}
          <AiMessageList messages={visible} variant={variant} assistantLabel="AI 解读" />
        </div>
        {!memory.turns.length && !isStreaming ? contextControls : null}
        {composer}
      </section>
    </div>
  );
}
