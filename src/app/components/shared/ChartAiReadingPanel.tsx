import * as React from 'react';
import { Sparkles } from 'lucide-react';
import { BUILTIN_AI_BASE_URL, type AiMessage } from '../../../ai';
import { Button } from '../../../components/ui/index';
import { cn } from '../../../lib/utils';
import { isWebAiConfigured, isWebAiEnabled, readWebAiConfig } from '../../../web/web-ai';
import { useWorkspaceModals } from '../../contexts/WorkspaceModalContext';
import type { InspirationContextMode, InspirationMethod } from '../../../web/workspace/inspiration-library-data';
import {
  AiFollowupComposer, AiFollowUpSuggestions, AiMessageList,
  type AiChatMessage, type ChartFollowUp,
} from './AiReadingBlocks';
import { appendPromptContext } from './PromptContextDrawer';
import { chartPromptMessages, formatChartReadingError, mergeChartUserMessages, useStreamingChartReading } from './useStreamingChartReading';

export interface ChartReadingMemory {
  context: string;
  turns: AiChatMessage[];
}

interface ReadingPanelProps {
  variant: 'result' | 'dock';
  prompt: string;
  context?: string;
  boardSignature?: string;
  followUps?: readonly ChartFollowUp[];
  initialReading?: ChartReadingMemory;
  onSave?: (memory: ChartReadingMemory) => boolean | Promise<boolean>;
  onClear?: () => boolean | Promise<boolean>;
  onExport?: (turns: AiChatMessage[]) => void;
  onQuestion?: (question: string) => void;
  onEngage?: () => void;
  onConfigure?: () => void;
  inspiration?: { method: InspirationMethod; mode?: InspirationContextMode };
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

export function ChartAiReadingPanel({
  variant, prompt, context = '', boardSignature, followUps = [], initialReading,
  onSave, onClear, onExport, onQuestion, onEngage, onConfigure,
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
  const lastAttempt = React.useRef<{ question?: string; restart: boolean } | undefined>(undefined);
  const { isStreaming, isActive, run, stop, reset } = useStreamingChartReading(() => setConfig(readWebAiConfig()), true);
  const ready = Boolean(prompt.trim() && isWebAiEnabled() && isWebAiConfigured(config));
  const stale = signature !== undefined && signature !== boardSignature;
  const output = React.useRef<HTMLDivElement>(null);
  const nearBottom = React.useRef(true);
  const draftRef = React.useRef('');
  const draftVersion = React.useRef(0);
  const inspirationKey = React.useRef<number | undefined>(undefined);
  const mountedRef = React.useRef(true);
  const persistenceVersion = React.useRef(0);

  React.useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  function changeDraft(next: string) {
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

  function ask(question?: string, restart = false, fromComposer = false) {
    const currentConfig = readWebAiConfig();
    if (!ready || !isWebAiEnabled() || !isWebAiConfigured(currentConfig) || isActive() || (stale && !restart)) return;
    const base = restart ? [] : memory.turns;
    const nextContext = base.length ? memory.context : context;
    const nextPrompt = isResult && base.length && frozenPrompt ? frozenPrompt : prompt;
    const turns: AiChatMessage[] = question ? [...base, { role: 'user', content: question }] : base;
    const token = draftVersion.current;
    if (fromComposer && !isResult) {
      changeDraft('');
      if (question) onQuestion?.(question);
    }
    lastAttempt.current = { question, restart };
    onEngage?.();
    const model = currentConfig.baseUrl === BUILTIN_AI_BASE_URL ? '' : currentConfig.model.trim();
    void run(currentConfig, toMessages(nextPrompt, nextContext, turns), (frame) => {
      if (frame.phase === 'started') {
        setSignature(boardSignature);
        setStatus('正在等待模型回复…');
        setVisible([...turns, { role: 'assistant', content: '', status: 'streaming' }]);
        return;
      }
      const reply: AiChatMessage = {
        role: 'assistant', content: frame.content, reasoning: frame.reasoning, model,
        status: frame.phase === 'completed' ? undefined : frame.phase,
        restarted: restart && memory.turns.length > 0,
      };
      setVisible([...turns, reply]);
      switch (frame.phase) {
        case 'streaming':
          setStatus(frame.reasoning && !frame.content ? '模型正在深度思考…' : '正在生成…');
          break;
        case 'completed': {
          const next = { context: nextContext, turns: [...turns, reply] };
          setMemory(next);
          setFrozenPrompt(nextPrompt);
          lastAttempt.current = undefined;
          const saveToken = ++persistenceVersion.current;
          const saved = onSave?.(next);
          if (saved === false) {
            setStatus('解读未保存，请检查浏览器存储或清理旧解读。');
          } else {
            setStatus('');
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
          if (fromComposer && isResult && token === draftVersion.current) changeDraft('');
          break;
        }
        case 'stopped':
          setStatus(frame.content || frame.reasoning ? '已停止，已收到的内容保留在页面中。' : '已停止。');
          break;
        case 'incomplete':
          setStatus('回答未完整结束，已保留本次内容，可重试。');
          break;
        case 'failed':
          setStatus(formatChartReadingError(frame.error, isResult ? 'single' : 'live'));
          break;
      }
    });
  }

  function applyClearedState() {
    reset();
    setMemory({ context: '', turns: [] });
    setFrozenPrompt('');
    setVisible([]);
    setStatus('');
    setSignature(undefined);
    lastAttempt.current = undefined;
  }

  function clear() {
    const clearToken = ++persistenceVersion.current;
    const cleared = onClear?.();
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

  const start = (
    <button id={isResult ? 'ai-start' : undefined} type="button"
      className={isResult ? `ai-starter-pill inline-flex items-center gap-1.5 py-1.5 px-3.25 rounded-full border border-border-contrast bg-[var(--accent-soft)] text-primary-deep text-[12px] font-bold cursor-pointer [transition:border-color_0.15s_ease,_transform_0.15s_ease] enabled:hover:border-primary-strong enabled:hover:-translate-y-px disabled:opacity-50 disabled:cursor-not-allowed` : 'live-dock-starter-btn inline-flex items-center gap-1 whitespace-nowrap'}
      disabled={!ready || isStreaming}
      onClick={() => ask(isResult ? undefined : '请结合当前盘面做一次整体解读', true)}>
      <Sparkles size={14} aria-hidden="true" />
      {memory.turns.length ? '重新解读' : '整体解读当前盘面'}
    </button>
  );
  const retry = lastAttempt.current;
  const composer = (
    <>
      {memory.turns.length > 0 && !isStreaming && !stale ? (
        <AiFollowUpSuggestions items={followUps} onSelect={(question) => ask(question)} />
      ) : null}
      <AiFollowupComposer
        value={draft} onChange={changeDraft}
        onSend={() => { if (draftRef.current.trim()) ask(draftRef.current.trim(), false, true); }}
        onStop={stop} streaming={isStreaming} sendDisabled={!ready || stale || !draft.trim()}
        variant={variant} stopPropagationOnEnter
        showStop={!isResult} inputId={isResult ? 'ai-question' : undefined} sendId={isResult ? 'ai-ask' : undefined}
        leftAction={inspiration ? (
          <Button type="button" variant="ghost" size="xs" disabled={isStreaming || !ready}
            onClick={() => {
              inspirationKey.current = modals.openInspiration({
                ...inspiration, selectedQuestion: draft,
                onSelect: changeDraft,
              });
            }}>
            <Sparkles size={13} aria-hidden="true" /> 问题灵感
          </Button>
        ) : null}
      />
    </>
  );

  return (
    <div className={isResult ? 'workspace-pane-ai grid [gap:0.85rem] min-w-0' : 'contents'}>
      <section className={isResult ? cn('panel-card ai-panel grid min-h-0 min-w-0 gap-2.5 lg:flex lg:flex-col',
        isWebAiConfigured(config) ? 'is-model-configured' : 'is-model-unconfigured',
        visible.length > 0 && 'has-ai-messages', isStreaming && 'is-ai-streaming') : 'contents'}>
        <div className={isResult ? 'ai-chat-headbar flex pt-0 pr-0 [padding-bottom:9px] pl-0 border-0 [border-bottom:1px_solid_var(--border-soft)] bg-transparent items-center justify-between gap-2 rounded-none' : 'flex justify-end gap-2'}>
          {isResult ? <span className="ai-chat-model-badge truncate text-[12px] font-[750] text-foreground">{config.model || '尚未配置模型'}</span> : null}
          <div className="ai-headbar-actions inline-flex flex-nowrap items-center gap-2 shrink-0">
            {headerActions}
            {isResult && isStreaming ? <Button id="ai-stop" variant="destructive" size="xs" onClick={stop}>停止</Button> : null}
            {!isStreaming && visible.length > 0 ? (
              <>
                {isResult && onExport ? (
                  <button type="button" className="ai-headbar-link border-0 bg-transparent py-0.5 px-1 text-[11.5px] font-bold text-primary-strong whitespace-nowrap cursor-pointer enabled:hover:underline disabled:opacity-45 disabled:cursor-not-allowed" onClick={() => onExport(visible)}>导出</button>
                ) : null}
                <button type="button" className="ai-headbar-link border-0 bg-transparent py-0.5 px-1 text-[11.5px] font-bold text-primary-strong whitespace-nowrap cursor-pointer enabled:hover:underline disabled:opacity-45 disabled:cursor-not-allowed" onClick={clear}>清空</button>
              </>
            ) : null}
            {onConfigure ? <Button type="button" variant="ghost" size="sm" onClick={onConfigure}>配置 AI</Button> : null}
          </div>
        </div>
        {children}
        {stale && !isStreaming ? (
          <div className="live-dock-stale-bar" role="status">
            <span>盘面已更新</span>
            <button type="button" className="live-dock-inline-link" disabled={!ready}
              onClick={() => ask(memory.turns.find(({ role }) => role === 'user')?.content ?? '请结合新盘面重新解读', true)}>
              按新盘重解
            </button>
          </div>
        ) : null}
        {isResult ? <div className="ai-starter-bar flex flex-wrap items-center justify-start pt-1.5 pr-0 pb-0.5 pl-0">{start}</div> : null}
        <div role="status" id={isResult ? 'ai-status' : undefined} className={isResult ? 'rounded-lg border border-border bg-muted px-3 py-2 text-xs text-muted-foreground' : 'live-dock-status'} hidden={!status}>
          {status}
          {retry && !isStreaming && !stale ? (
            <Button type="button" variant="ghost" size="xs" disabled={!ready}
              onClick={() => ask(retry.question, retry.restart)}>重试</Button>
          ) : null}
        </div>
        <div id={isResult ? 'ai-output' : undefined} ref={output}
          className={isResult ? 'flex min-w-0 flex-col gap-3 wrap-anywhere lg:max-h-[50dvh] lg:overflow-y-auto empty:hidden' : 'live-dock-chat-thread'} aria-live="polite"
          onScroll={({ currentTarget: element }) => {
            nearBottom.current = element.scrollHeight - element.scrollTop - element.clientHeight <= 80;
          }}>
          {!isResult && visible.length === 0 ? <div className="live-dock-chat-empty">{start}</div> : null}
          <AiMessageList messages={visible} variant={variant} assistantLabel="AI 解读" />
        </div>
        {!memory.turns.length && !isStreaming ? contextControls : null}
        {composer}
      </section>
    </div>
  );
}
