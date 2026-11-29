import * as React from 'react';
import {
  Bot,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Loader2,
  Maximize2,
  Minimize2,
  Send,
  Sparkles,
  Square,
  UserRound,
} from 'lucide-react';
import { streamChat, type AiMessage } from '../../../ai';
import { Button, DateField, Input } from '../../../components/ui';
import { copyPromptText } from '../../../external-ai-share';
import { cn } from '../../../lib/utils';
import type { Method } from '../../../method-meta';
import {
  distillPromptForBrief,
  distillPromptForUser,
  splitPromptIntoSystemAndUser,
} from '../../../prompt-profile';
import {
  getActiveCaseId,
  getPersonalCaseById,
  onCasesStoreChange,
  type PersonalCase,
} from '../../../v2-ui/cases-store';
import { isWebAiConfigured, isWebAiEnabled, readWebAiConfig } from '../../../web-ai';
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

const HEAVENLY_STEMS = ['甲', '乙', '丙', '丁', '戊', '己', '庚', '辛', '壬', '癸'] as const;
const EARTHLY_BRANCHES = ['子', '丑', '寅', '卯', '辰', '巳', '午', '未', '申', '酉', '戌', '亥'] as const;

function formatGanZhiYear(year: number): string {
  const stem = HEAVENLY_STEMS[((year - 4) % 10 + 10) % 10] ?? '甲';
  const branch = EARTHLY_BRANCHES[((year - 4) % 12 + 12) % 12] ?? '子';
  return `${stem}${branch}`;
}

function appendQuerentBackground(
  prompt: string,
  gender: '' | '男' | '女',
  birthDate: string,
): string {
  if (!prompt || (!gender && !birthDate)) return prompt;
  const parts: string[] = [];
  if (gender) parts.push(`性别：${gender}`);
  if (birthDate) {
    const m = /^(\d{4})/.exec(birthDate);
    const y = m ? Number.parseInt(m[1]!, 10) : NaN;
    const gz =
      Number.isInteger(y) && y >= 1800 && y <= 2200
        ? `（${y}${formatGanZhiYear(y)}年生）`
        : '';
    parts.push(`出生日期：${birthDate}${gz}`);
  }
  if (parts.length === 0) return prompt;
  const block = `【问测人背景】\n${parts.join('；')}`;
  const anchor = '【解读与交付契约】';
  const idx = prompt.indexOf(anchor);
  if (idx >= 0) {
    const before = prompt.slice(0, idx).trimEnd();
    const after = prompt.slice(idx);
    return `${before}\n\n${block}\n\n${after}`;
  }
  return `${prompt.trimEnd()}\n\n${block}`;
}

function formatCaseBirthDate(c: PersonalCase): string {
  const y = Number.parseInt(c.year, 10);
  const m = Number.parseInt(c.month, 10);
  const d = Number.parseInt(c.day, 10);
  if (!Number.isInteger(y) || y < 1800 || y > 2200) return '';
  if (!Number.isInteger(m) || m < 1 || m > 12) return '';
  if (!Number.isInteger(d) || d < 1 || d > 31) return '';
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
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
  method: _method,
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
  const [activeCase, setActiveCase] = React.useState<PersonalCase | null>(() => {
    const id = getActiveCaseId();
    return id ? getPersonalCaseById(id) : null;
  });
  const [bgGender, setBgGender] = React.useState<'' | '男' | '女'>('');
  const [bgBirthDate, setBgBirthDate] = React.useState('');
  const [bgDrawerOpen, setBgDrawerOpen] = React.useState(false);

  const [copiedPrompt, setCopiedPrompt] = React.useState(false);
  const [copiedReplyIdx, setCopiedReplyIdx] = React.useState<number | null>(null);
  const [previewOpen, setPreviewOpen] = React.useState(false);
  const [aiMessages, setAiMessages] = React.useState<
    Array<{ role: 'user' | 'assistant'; content: string }>
  >([]);
  const [aiStatus, setAiStatus] = React.useState('');
  const [aiStreaming, setAiStreaming] = React.useState(false);
  const [chatDraft, setChatDraft] = React.useState('');
  const [chatExpanded, setChatExpanded] = React.useState(false);
  const [interpretedSignature, setInterpretedSignature] = React.useState<string | null>(null);

  const aiAbortRef = React.useRef<AbortController | null>(null);
  const copyTimerRef = React.useRef<number | null>(null);
  const replyCopyTimerRef = React.useRef<number | null>(null);
  const chatThreadRef = React.useRef<HTMLDivElement | null>(null);

  React.useEffect(() => {
    const syncAi = () => setAiReady(isWebAiEnabled() && isWebAiConfigured(readWebAiConfig()));
    window.addEventListener('mingyu:web-ai-changed', syncAi);
    window.addEventListener('storage', syncAi);
    const unsubCases = onCasesStoreChange(() => {
      const id = getActiveCaseId();
      setActiveCase(id ? getPersonalCaseById(id) : null);
    });
    return () => {
      window.removeEventListener('mingyu:web-ai-changed', syncAi);
      window.removeEventListener('storage', syncAi);
      unsubCases();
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

  React.useEffect(() => {
    const el = chatThreadRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [aiMessages]);

  React.useEffect(() => {
    if (!aiReady && chatExpanded) setChatExpanded(false);
  }, [aiReady, chatExpanded]);

  React.useEffect(() => {
    if (!chatExpanded) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setChatExpanded(false);
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [chatExpanded]);

  const effectiveTier: PromptTier = !supportsClassics && promptTier === 'deep' ? 'standard' : promptTier;

  const formattedPrompt = React.useMemo(() => {
    if (!rawPromptText) return '';
    const base =
      effectiveTier === 'brief'
        ? distillPromptForBrief(rawPromptText)
        : distillPromptForUser(rawPromptText, {
            includeClassics: effectiveTier === 'deep' && supportsClassics,
          });
    return appendQuerentBackground(base, bgGender, bgBirthDate);
  }, [bgBirthDate, bgGender, effectiveTier, rawPromptText, supportsClassics]);

  const estimatedTokens = React.useMemo(
    () => estimatePromptTokens(formattedPrompt),
    [formattedPrompt],
  );

  const canApplyCase = Boolean(activeCase && (activeCase.gender || formatCaseBirthDate(activeCase)));

  const handleApplyActiveCase = () => {
    if (!activeCase) return;
    setBgGender(activeCase.gender === 'male' ? '男' : activeCase.gender === 'female' ? '女' : '');
    const d = formatCaseBirthDate(activeCase);
    if (d) setBgBirthDate(d);
  };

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

  const buildChatApiMessages = (
    turns: ReadonlyArray<{ role: 'user' | 'assistant'; content: string }>,
    submittedAtIso: string,
  ): AiMessage[] => {
    const split = splitPromptIntoSystemAndUser(formattedPrompt);
    const apiMsgs: AiMessage[] = [];
    if (split.system) apiMsgs.push({ role: 'system', content: split.system });
    if (turns.length === 0) {
      apiMsgs.push({ role: 'user', content: split.user, submittedAt: submittedAtIso });
      return apiMsgs;
    }
    const first = turns[0]!;
    if (first.role === 'user') {
      const mergedContent = `${split.user}\n\n【用户提问】\n${first.content}`;
      apiMsgs.push({
        role: 'user',
        content: mergedContent,
        ...(turns.length === 1 ? { submittedAt: submittedAtIso } : {}),
      });
      for (let i = 1; i < turns.length; i += 1) {
        const m = turns[i]!;
        const isLast = i === turns.length - 1;
        apiMsgs.push({
          role: m.role,
          content: m.content,
          ...(isLast && m.role === 'user' ? { submittedAt: submittedAtIso } : {}),
        });
      }
      return apiMsgs;
    }
    apiMsgs.push({ role: 'user', content: split.user });
    turns.forEach((m, i) => {
      const isLast = i === turns.length - 1;
      apiMsgs.push({
        role: m.role,
        content: m.content,
        ...(isLast && m.role === 'user' ? { submittedAt: submittedAtIso } : {}),
      });
    });
    return apiMsgs;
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
    setAiStatus('');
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

  const sendChatMessage = (starterText?: string) => {
    const text = (starterText ?? chatDraft).trim();
    if (!text || !formattedPrompt || aiStreaming || isUpdatingPrompt) return;
    if (starterText === undefined) {
      setChatDraft('');
      if (!question.trim()) {
        onChangeQuestion(text);
      }
    }
    const nowIso = new Date().toISOString();
    const nextVisible = [...aiMessages, { role: 'user' as const, content: text }];
    const apiMessages = buildChatApiMessages(nextVisible, nowIso);
    void runAiStream(apiMessages, nextVisible, boardSignature);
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

  const handleReinterpretNewBoard = () => {
    if (!formattedPrompt || aiStreaming || isUpdatingPrompt) return;
    const firstUser = aiMessages.find((m) => m.role === 'user')?.content || '请结合新盘面重新解读';
    const nextVisible = [{ role: 'user' as const, content: firstUser }];
    const apiMessages = buildChatApiMessages(nextVisible, new Date().toISOString());
    void runAiStream(apiMessages, nextVisible, boardSignature);
  };

  const isBoardStale =
    Boolean(interpretedSignature) &&
    interpretedSignature !== boardSignature &&
    aiMessages.length > 0 &&
    !aiStreaming;

  const bgSummaryParts: string[] = [];
  if (bgGender) bgSummaryParts.push(bgGender);
  if (bgBirthDate) bgSummaryParts.push(bgBirthDate);
  const bgSummary = bgSummaryParts.join(' · ');

  const renderBackgroundBar = () => (
    <div className="live-dock-bg-bar">
      <div className="live-dock-bg-row">
        <div className="live-dock-gender-group" role="group" aria-label="问测人性别（选填）">
          {(['男', '女'] as const).map((g) => {
            const active = bgGender === g;
            return (
              <button
                key={g}
                type="button"
                aria-pressed={active}
                className={cn('live-dock-gender-pill', active && 'is-active')}
                onClick={() => setBgGender(active ? '' : g)}
              >
                {g}
              </button>
            );
          })}
        </div>

        <DateField
          value={bgBirthDate}
          onChange={setBgBirthDate}
          placeholder="出生日期（选填）"
          title="选择问测人出生日期"
          defaultPickerValue="1995-01-01"
          clearable
          compact
          ariaLabel="出生日期（选填）"
          className="live-dock-date-input"
        />

        {canApplyCase && activeCase ? (
          <button
            type="button"
            className="live-dock-case-btn"
            onClick={handleApplyActiveCase}
          >
            <UserRound className="h-3 w-3 shrink-0" aria-hidden="true" />
            <span>{`用${activeCase.name}`}</span>
          </button>
        ) : null}

        {bgGender || bgBirthDate ? (
          <button
            type="button"
            className="live-dock-bg-clear"
            onClick={() => {
              setBgGender('');
              setBgBirthDate('');
            }}
          >
            清除
          </button>
        ) : null}
      </div>
    </div>
  );

  return (
    <>
      {aiReady && chatExpanded ? (
        <div
          className="live-dock-backdrop"
          aria-hidden="true"
          onClick={() => setChatExpanded(false)}
        />
      ) : null}
      <aside
        className={cn('live-prompt-dock', aiReady && 'is-chat-mode', aiReady && chatExpanded && 'is-expanded')}
        aria-label={aiReady ? 'AI 对话解读' : '专属提示词工作舱'}
      >
      <div className="live-dock-head">
        <div className="live-dock-title-group">
          {aiReady ? (
            <>
              <Bot className="h-3.5 w-3.5 shrink-0 text-[var(--accent-strong)]" aria-hidden="true" />
              <strong className="text-[13.5px] font-extrabold text-[var(--text-strong)]">
                AI 对话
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

        <div className="live-dock-head-right">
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

          {aiReady && aiMessages.length > 0 && !aiStreaming ? (
            <button type="button" className="live-dock-inline-link" onClick={handleClearAi}>
              清空
            </button>
          ) : null}

          {aiReady ? (
            <button
              type="button"
              className="live-dock-expand-btn"
              aria-label={chatExpanded ? '还原分栏' : '放大对话'}
              aria-pressed={chatExpanded}
              onClick={() => setChatExpanded((v) => !v)}
            >
              {chatExpanded ? (
                <Minimize2 className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>{chatExpanded ? '还原' : '放大'}</span>
            </button>
          ) : null}
        </div>
      </div>

      {aiReady ? (
        <>
          <div className="live-dock-bg-collapse">
            <button
              type="button"
              className="live-dock-bg-toggle"
              aria-expanded={bgDrawerOpen}
              onClick={() => setBgDrawerOpen((v) => !v)}
            >
              <UserRound className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{bgSummary ? `问测人背景：${bgSummary}` : '补充性别 / 出生日期（选填）'}</span>
              {bgDrawerOpen ? (
                <ChevronUp className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              )}
            </button>
            {bgDrawerOpen ? renderBackgroundBar() : null}
          </div>

          {isBoardStale ? (
            <div className="live-dock-stale-bar" role="status">
              <span>盘面已更新</span>
              <button
                type="button"
                className="live-dock-inline-link"
                disabled={!formattedPrompt || isUpdatingPrompt}
                onClick={handleReinterpretNewBoard}
              >
                按新盘重解
              </button>
            </div>
          ) : null}

          {aiStatus ? <div className="live-dock-status">{aiStatus}</div> : null}

          <div ref={chatThreadRef} className="live-dock-chat-thread">
            {aiMessages.length === 0 ? (
              <div className="live-dock-chat-empty">
                <button
                  type="button"
                  className="live-dock-starter-btn"
                  disabled={!formattedPrompt || isUpdatingPrompt}
                  onClick={() => sendChatMessage('请结合当前盘面做一次整体解读')}
                >
                  <Sparkles className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>整体解读当前盘面</span>
                </button>
              </div>
            ) : (
              aiMessages.map((msg, idx) => (
                <div
                  key={idx}
                  className={cn(
                    'live-dock-ai-msg',
                    msg.role === 'user' ? 'is-user' : 'is-assistant',
                  )}
                >
                  {msg.role === 'assistant' ? (
                    <>
                      <div className="live-dock-ai-msg-head">
                        <span>AI</span>
                        {msg.content ? (
                          <button
                            type="button"
                            className="live-dock-inline-link"
                            onClick={() => void handleCopyReply(msg.content, idx)}
                          >
                            {copiedReplyIdx === idx ? '已复制' : '复制回复'}
                          </button>
                        ) : null}
                      </div>
                      {msg.content ? (
                        <AgentMarkdown content={msg.content} />
                      ) : (
                        <div className="flex items-center gap-1.5 text-xs text-[var(--text-muted)]">
                          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                          <span>正在思考回复…</span>
                        </div>
                      )}
                    </>
                  ) : (
                    <p className="m-0 whitespace-pre-wrap text-[12.5px] leading-relaxed">
                      {msg.content}
                    </p>
                  )}
                </div>
              ))
            )}
          </div>

          <div className="live-dock-chat-composer">
            <textarea
              rows={2}
              value={chatDraft}
              aria-label="向 AI 提问"
              placeholder="直接向 AI 提问，Enter 发送 / Shift+Enter 换行…"
              className="workspace-ui-control live-dock-chat-input"
              disabled={aiStreaming}
              onChange={(e) => setChatDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  e.stopPropagation();
                  sendChatMessage();
                }
              }}
            />
            <div className="live-dock-chat-send">
              {aiStreaming ? (
                <Button type="button" variant="destructive" size="sm" onClick={handleStopStreaming}>
                  <Square className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>停止</span>
                </Button>
              ) : (
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  disabled={!chatDraft.trim() || !formattedPrompt || isUpdatingPrompt}
                  onClick={() => sendChatMessage()}
                >
                  <Send className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>发送</span>
                </Button>
              )}
            </div>
          </div>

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
          <div className="live-dock-question-box">
            <Input
              type="text"
              value={question}
              aria-label="输入所问之事"
              placeholder="输入想问的事，自动识别解读方向…"
              className="h-9 text-[12.5px]"
              onChange={(e) => onChangeQuestion(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                }
              }}
            />
            {renderBackgroundBar()}
          </div>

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
    </>
  );
}
