import * as React from 'react';
import {
  Bot,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Loader2,
  Send,
  Sparkles,
  Square,
} from 'lucide-react';
import { streamChat, type AiMessage } from '../../../ai';
import { Button, Input } from '../../../components/ui';
import { copyPromptText } from '../../../external-ai-share';
import { cn } from '../../../lib/utils';
import {
  distillPromptForBrief,
  distillPromptForUser,
  splitPromptIntoSystemAndUser,
} from '../../../prompt-profile';
import { resolveFocusPresetsForContext } from '../../../systems/focus-presets';
import { isWebAiConfigured, isWebAiEnabled, readWebAiConfig } from '../../../web-ai';
import type { Method } from '../../../method-meta';
import { AgentMarkdown } from '../AgentMarkdown';
import { ExternalAiShareButtons } from '../shared/ExternalAiShareButtons';

export type LiveChartMethod = 'qimen' | 'liuren' | 'taiyi' | 'huangji-jingshi' | 'wuyun-liuqi';
export type LiveDockMethod = Method | 'shiyue-oracle';
export type PromptTier = 'brief' | 'standard' | 'deep';

export interface LivePromptAiDockProps {
  method: LiveDockMethod;
  rawPromptText: string;
  question: string;
  onChangeQuestion: (next: string) => void;
  promptTier: PromptTier;
  onChangePromptTier: (next: PromptTier) => void;
  supportsClassics: boolean;
  isUpdatingPrompt: boolean;
  boardSignature: string;
  showArchiveSubmit?: boolean;
  hideTierSelector?: boolean;
  onOpenConnect?: () => void;
}

function estimatePromptTokens(text: string): number {
  if (!text) return 0;
  let cjk = 0;
  let other = 0;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (code >= 0x4e00 && code <= 0x9fff) cjk += 1;
    else other += 1;
  }
  return Math.max(10, Math.round((cjk * 0.68 + other * 0.32) / 10) * 10);
}

const PROMPT_TIER_ITEMS: ReadonlyArray<{ id: PromptTier; label: string; hint: string }> = [
  { id: 'brief', label: '精简', hint: '仅保留核心盘面事实，约省 45%~60% 字数' },
  { id: 'standard', label: '标准', hint: '平衡完整盘面与字数' },
  { id: 'deep', label: '含古籍', hint: '附带经典古籍原文依据' },
];

export function LivePromptAiDock({
  method,
  rawPromptText,
  question,
  onChangeQuestion,
  promptTier,
  onChangePromptTier,
  supportsClassics,
  isUpdatingPrompt,
  boardSignature,
  showArchiveSubmit = false,
  hideTierSelector = false,
}: LivePromptAiDockProps) {
  const [aiReady, setAiReady] = React.useState<boolean>(
    () => isWebAiEnabled() && isWebAiConfigured(readWebAiConfig()),
  );
  const [copiedPrompt, setCopiedPrompt] = React.useState(false);
  const [copiedReplyIdx, setCopiedReplyIdx] = React.useState<number | null>(null);
  const [previewOpen, setPreviewOpen] = React.useState(false);
  const [aiMessages, setAiMessages] = React.useState<
    Array<{ role: 'user' | 'assistant'; content: string }>
  >([]);
  const [aiStatus, setAiStatus] = React.useState('');
  const [aiStreaming, setAiStreaming] = React.useState(false);
  const [followupDraft, setFollowupDraft] = React.useState('');
  const [interpretedSignature, setInterpretedSignature] = React.useState<string | null>(null);

  const aiAbortRef = React.useRef<AbortController | null>(null);
  const copyTimerRef = React.useRef<number | null>(null);
  const replyCopyTimerRef = React.useRef<number | null>(null);

  React.useEffect(() => {
    const sync = () => setAiReady(isWebAiEnabled() && isWebAiConfigured(readWebAiConfig()));
    window.addEventListener('mingyu:web-ai-changed', sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener('mingyu:web-ai-changed', sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  React.useEffect(() => {
    return () => {
      aiAbortRef.current?.abort();
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      if (replyCopyTimerRef.current !== null) window.clearTimeout(replyCopyTimerRef.current);
    };
  }, []);

  React.useEffect(() => {
    if (!supportsClassics && promptTier === 'deep') {
      onChangePromptTier('standard');
    }
  }, [onChangePromptTier, promptTier, supportsClassics]);

  const effectiveTier: PromptTier = !supportsClassics && promptTier === 'deep' ? 'standard' : promptTier;

  const formattedPrompt = React.useMemo(() => {
    if (!rawPromptText) return '';
    if (effectiveTier === 'brief') return distillPromptForBrief(rawPromptText);
    return distillPromptForUser(rawPromptText, {
      includeClassics: effectiveTier === 'deep' && supportsClassics,
    });
  }, [effectiveTier, rawPromptText, supportsClassics]);

  const estimatedTokens = React.useMemo(
    () => estimatePromptTokens(formattedPrompt),
    [formattedPrompt],
  );

  const focusPresets = React.useMemo(
    () => resolveFocusPresetsForContext('divination', method === 'shiyue-oracle' ? 'tarot' : method),
    [method],
  );

  const handleCopyPrompt = async () => {
    if (!formattedPrompt) return;
    if (await copyPromptText(formattedPrompt)) {
      setCopiedPrompt(true);
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => setCopiedPrompt(false), 1800);
    }
  };

  const handleCopyReply = async (text: string, idx: number) => {
    if (!text) return;
    if (await copyPromptText(text)) {
      setCopiedReplyIdx(idx);
      if (replyCopyTimerRef.current !== null) window.clearTimeout(replyCopyTimerRef.current);
      replyCopyTimerRef.current = window.setTimeout(() => setCopiedReplyIdx(null), 1800);
    }
  };

  const buildInitialMessages = (withTimestamp: boolean): AiMessage[] => {
    const split = splitPromptIntoSystemAndUser(formattedPrompt);
    const msgs: AiMessage[] = [];
    if (split.system) msgs.push({ role: 'system', content: split.system });
    msgs.push({
      role: 'user',
      content: split.user,
      ...(withTimestamp ? { submittedAt: new Date().toISOString() } : {}),
    });
    return msgs;
  };

  const runAiStream = async (
    messagesForApi: AiMessage[],
    visibleHistory: Array<{ role: 'user' | 'assistant'; content: string }>,
    sigSnapshot: string,
  ) => {
    const cfg = readWebAiConfig();
    if (!isWebAiEnabled() || !isWebAiConfigured(cfg)) {
      setAiStatus('请先配置并启用内置 AI 接口');
      return;
    }
    aiAbortRef.current?.abort();
    const controller = new AbortController();
    aiAbortRef.current = controller;
    setAiStreaming(true);
    setAiStatus('正在解读…');
    setInterpretedSignature(sigSnapshot);
    setAiMessages([...visibleHistory, { role: 'assistant', content: '' }]);
    let collected = '';

    try {
      const res = await streamChat(
        cfg,
        messagesForApi,
        (chunk) => {
          if (controller.signal.aborted) return;
          collected += chunk;
          setAiMessages([...visibleHistory, { role: 'assistant', content: collected }]);
        },
        controller.signal,
      );
      if (controller.signal.aborted) {
        setAiStatus('已停止生成');
        return;
      }
      setAiMessages([...visibleHistory, { role: 'assistant', content: res.content }]);
      setAiStatus(res.finishReason === 'stop' ? '' : `生成未完整结束（${res.finishReason}）`);
    } catch (err) {
      if (controller.signal.aborted) {
        setAiStatus('已停止生成');
      } else {
        setAiStatus(
          err instanceof TypeError
            ? '无法连接 AI 服务，请检查接口地址或网络。'
            : err instanceof Error
              ? err.message
              : 'AI 解读失败',
        );
      }
    } finally {
      if (aiAbortRef.current === controller) {
        aiAbortRef.current = null;
        setAiStreaming(false);
      }
    }
  };

  const handleStartInterpret = () => {
    if (!formattedPrompt || aiStreaming) return;
    void runAiStream(buildInitialMessages(true), [], boardSignature);
  };

  const handleStopStreaming = () => {
    aiAbortRef.current?.abort();
    aiAbortRef.current = null;
    setAiStreaming(false);
  };

  const handleClearAi = () => {
    handleStopStreaming();
    setAiMessages([]);
    setAiStatus('');
    setInterpretedSignature(null);
  };

  const handleSendFollowup = () => {
    const q = followupDraft.trim();
    if (!q || !formattedPrompt || aiMessages.length === 0 || aiStreaming) return;
    setFollowupDraft('');
    const nextVisible = [...aiMessages, { role: 'user' as const, content: q }];
    const apiMessages: AiMessage[] = [
      ...buildInitialMessages(false),
      ...aiMessages.map((m) => ({ role: m.role, content: m.content })),
      { role: 'user', content: q, submittedAt: new Date().toISOString() },
    ];
    void runAiStream(apiMessages, nextVisible, boardSignature);
  };

  const isBoardStale =
    Boolean(interpretedSignature) &&
    interpretedSignature !== boardSignature &&
    aiMessages.length > 0 &&
    !aiStreaming;

  return (
    <aside className="live-prompt-dock" aria-label={aiReady ? 'AI 解读工作舱' : '专属提示词工作舱'}>
      <div className="live-dock-head">
        <div className="live-dock-title-group">
          {aiReady ? (
            <>
              <Bot className="h-3.5 w-3.5 shrink-0 text-[var(--accent-strong)]" aria-hidden="true" />
              <strong className="text-[13.5px] font-extrabold text-[var(--text-strong)]">
                AI 解读
              </strong>
            </>
          ) : (
            <>
              <Sparkles
                className="h-3.5 w-3.5 shrink-0 text-[var(--accent-strong)]"
                aria-hidden="true"
              />
              <strong className="text-[13.5px] font-extrabold text-[var(--text-strong)]">
                专属提示词
              </strong>
              <span className="live-dock-tok-pill">
                {isUpdatingPrompt ? '更新中…' : formattedPrompt ? `~${estimatedTokens} tok` : '待生成'}
              </span>
            </>
          )}
        </div>

        {!hideTierSelector ? (
          <div className="live-dock-tier-pills" role="group" aria-label="提示词详略">
            {PROMPT_TIER_ITEMS.map((item) => {
              if (item.id === 'deep' && !supportsClassics) return null;
              const active = effectiveTier === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  title={item.hint}
                  aria-pressed={active}
                  className={cn('live-dock-tier-pill', active && 'is-active')}
                  onClick={() => onChangePromptTier(item.id)}
                >
                  {item.label}
                </button>
              );
            })}
          </div>
        ) : null}
      </div>

      <div className="live-dock-question-box">
        <Input
          type="text"
          value={question}
          aria-label="输入所问之事"
          placeholder={aiReady ? '输入所问之事，点击即可解读' : '输入所问之事，实时同步提示词'}
          className="h-9 text-[12.5px]"
          onChange={(e) => onChangeQuestion(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
            }
          }}
        />
        <div className="live-dock-focus-strip" aria-label="快捷聚焦主题">
          {focusPresets.map((preset) => {
            const active = question.trim() === preset.prompt.trim();
            return (
              <button
                key={preset.label}
                type="button"
                aria-pressed={active}
                className={cn('live-dock-focus-chip', active && 'is-active')}
                onClick={() => onChangeQuestion(preset.prompt)}
              >
                {preset.label}
              </button>
            );
          })}
        </div>
      </div>

      {aiReady ? (
        <>
          <div className="live-dock-actions">
            {aiStreaming ? (
              <Button
                type="button"
                variant="destructive"
                size="sm"
                className="w-full"
                onClick={handleStopStreaming}
              >
                <Square className="h-3.5 w-3.5" aria-hidden="true" />
                <span>停止</span>
              </Button>
            ) : (
              <Button
                type="button"
                variant="primary"
                size="sm"
                className="w-full"
                disabled={!formattedPrompt || isUpdatingPrompt}
                onClick={handleStartInterpret}
              >
                <Bot className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{aiMessages.length > 0 ? '重新解读' : 'AI 原地解读'}</span>
              </Button>
            )}
          </div>

          {isBoardStale ? (
            <div className="live-dock-stale-bar" role="status">
              <span>盘面已更新</span>
              <button
                type="button"
                className="live-dock-inline-link"
                disabled={!formattedPrompt || isUpdatingPrompt}
                onClick={handleStartInterpret}
              >
                按新盘重解
              </button>
            </div>
          ) : null}

          {aiStatus ? <div className="live-dock-status">{aiStatus}</div> : null}

          {aiMessages.length > 0 ? (
            <div className="live-dock-ai-stream">
              <div className="live-dock-ai-messages">
                {aiMessages.map((msg, idx) => (
                  <div
                    key={idx}
                    className={cn(
                      'live-dock-ai-msg',
                      msg.role === 'user' ? 'is-user' : 'is-assistant',
                    )}
                  >
                    <div className="live-dock-ai-msg-head">
                      <span>{msg.role === 'user' ? '追问' : 'AI 解读'}</span>
                      {msg.role === 'assistant' && msg.content ? (
                        <button
                          type="button"
                          className="live-dock-inline-link"
                          onClick={() => void handleCopyReply(msg.content, idx)}
                        >
                          {copiedReplyIdx === idx ? '已复制' : '复制回复'}
                        </button>
                      ) : null}
                    </div>
                    {msg.role === 'assistant' ? (
                      msg.content ? (
                        <AgentMarkdown content={msg.content} />
                      ) : (
                        <div className="flex items-center gap-1.5 text-xs text-[var(--text-muted)]">
                          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                          <span>正在推演解读…</span>
                        </div>
                      )
                    ) : (
                      <p className="m-0 whitespace-pre-wrap text-xs">{msg.content}</p>
                    )}
                  </div>
                ))}
              </div>

              <div className="live-dock-followup-row">
                <Input
                  type="text"
                  value={followupDraft}
                  placeholder="针对此盘继续追问…"
                  className="h-8 flex-1 text-xs"
                  disabled={aiStreaming}
                  onChange={(e) => setFollowupDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      e.stopPropagation();
                      handleSendFollowup();
                    }
                  }}
                />
                <Button
                  type="button"
                  variant="primary"
                  size="xs"
                  disabled={!followupDraft.trim() || aiStreaming}
                  onClick={handleSendFollowup}
                >
                  <Send className="h-3 w-3" aria-hidden="true" />
                  <span>发送</span>
                </Button>
                <Button type="button" variant="ghost" size="xs" onClick={handleClearAi}>
                  清空
                </Button>
              </div>
            </div>
          ) : null}

          {showArchiveSubmit ? (
            <div className="live-dock-footer is-archive-only">
              <button
                type="submit"
                className="workspace-ui-button is-secondary live-dock-archive-btn"
              >
                存为记录
              </button>
            </div>
          ) : null}
        </>
      ) : (
        <>
          <div className="live-dock-actions">
            <Button
              type="button"
              variant="primary"
              size="sm"
              className="w-full"
              disabled={!formattedPrompt}
              onClick={() => void handleCopyPrompt()}
            >
              {copiedPrompt ? (
                <Check className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>{copiedPrompt ? '已复制提示词' : '复制专属提示词'}</span>
            </Button>
          </div>

          <ExternalAiShareButtons promptText={formattedPrompt} disabled={!formattedPrompt} size="xs" />

          <div className="live-dock-footer">
            <button
              type="button"
              className="live-dock-preview-toggle"
              disabled={!formattedPrompt}
              onClick={() => setPreviewOpen((v) => !v)}
            >
              {previewOpen ? (
                <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>{previewOpen ? '收起提示词' : '预览提示词'}</span>
            </button>

            {showArchiveSubmit ? (
              <button
                type="submit"
                className="workspace-ui-button is-secondary live-dock-archive-btn"
              >
                存为记录
              </button>
            ) : null}
          </div>

          {previewOpen && formattedPrompt ? (
            <pre className="live-dock-prompt-pre">{formattedPrompt}</pre>
          ) : null}
        </>
      )}
    </aside>
  );
}
