import * as React from 'react';
import { joinPromptQuestion, splitPromptQuestion } from '../../../prompt-question';
import {
  Bot,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Maximize2,
  Minimize2,
  Sparkles,
  UserRound,
} from 'lucide-react';
import type { AiMessage } from '../../../ai';
import { Button, CopyButton, copyTextToClipboard, DateField, toast } from '../../../components/ui';
import { cn } from '../../../lib/utils';
import type { Method } from '../../../method-meta';
import {
  distillPromptForBrief,
  distillPromptForUser,
  stripQuestionSectionFromPrompt,
} from '../../../prompt-profile';
import {
  closeQuestionInspirationModal,
  DEFAULT_SUPPLEMENTARY_VALUES,
  formatSupplementaryAppendix,
  inferInspirationMode,
  openQuestionInspirationModal,
  type SupplementaryInfoValues,
} from '../../../v2-ui/inspiration-modals';
import {
  getActiveCaseId,
  getPersonalCaseById,
  onCasesStoreChange,
  type PersonalCase,
} from '../../../v2-ui/cases-store';
import { isWebAiConfigured, isWebAiEnabled, readWebAiConfig } from '../../../web-ai';
import { loadGlobalRules } from '../../../web-settings';
import {
  AiFollowupComposer,
  AiMessageList,
  type AiChatMessage,
  useExpandableOverlay,
} from '../shared/AiReadingBlocks';
import { appendPromptContext, countPromptContextFields, PromptContextDrawer } from '../shared/PromptContextDrawer';
import { chartPromptMessages, formatChartReadingError, mergeChartUserMessages, useStreamingChartReading } from '../shared/useStreamingChartReading';
import { ExternalAiShareButtons } from '../shared/ExternalAiShareButtons';

export type LiveChartMethod =
  | 'qimen'
  | 'liuren'
  | 'taiyi'
  | 'huangji-jingshi'
  | 'wuyun-liuqi'
  | 'liuyao'
  | 'meihua'
  | 'jinkoujue'
  | 'xiaoliuren'
  | 'horary';
export type LiveDockMethod = Method | 'shiyue-oracle';
export type PromptTier = 'brief' | 'standard' | 'deep';

/** 读取全局“默认盘面详略”作为占卜工坊提示词初始档位（不支持典籍的方法会自动退回 standard）。 */
export function getDefaultPromptTier(supportsClassics = true): PromptTier {
  const tier = loadGlobalRules().prompt.defaultTier;
  return tier === 'deep' && !supportsClassics ? 'standard' : tier;
}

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
  onUserEngage?: () => void;
  onOpenConnect?: () => void;
}

const HEAVENLY_STEMS = ['甲', '乙', '丙', '丁', '戊', '己', '庚', '辛', '壬', '癸'] as const;
const EARTHLY_BRANCHES = ['子', '丑', '寅', '卯', '辰', '巳', '午', '未', '申', '酉', '戌', '亥'] as const;

function formatGanZhiYear(year: number): string {
  const stem = HEAVENLY_STEMS[((year - 4) % 10 + 10) % 10] ?? '甲';
  const branch = EARTHLY_BRANCHES[((year - 4) % 12 + 12) % 12] ?? '子';
  return `${stem}${branch}`;
}

function appendQuerentContext(
  prompt: string,
  gender: '' | '男' | '女',
  birthDate: string,
  suppValues: Partial<SupplementaryInfoValues>,
): string {
  if (!prompt) return prompt;
  const blocks: string[] = [];
  const bgParts: string[] = [];
  if (gender) bgParts.push(`性别：${gender}`);
  if (birthDate) {
    const m = /^(\d{4})/.exec(birthDate);
    const y = m ? Number.parseInt(m[1]!, 10) : NaN;
    const gz =
      Number.isInteger(y) && y >= 1800 && y <= 2200
        ? `（${y}${formatGanZhiYear(y)}年生）`
        : '';
    bgParts.push(`出生日期：${birthDate}${gz}`);
  }
  if (bgParts.length > 0) blocks.push(`【问测人背景】\n${bgParts.join('；')}`);
  const suppBlock = formatSupplementaryAppendix(suppValues);
  if (suppBlock) blocks.push(suppBlock);
  if (blocks.length) return appendPromptContext(prompt, blocks.join('\n\n'));
  const { body, questionSection } = splitPromptQuestion(prompt);
  return joinPromptQuestion(body, questionSection);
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

function extractCaseBackground(c: PersonalCase | null): {
  gender: '' | '男' | '女';
  birthDate: string;
} {
  if (!c) return { gender: '', birthDate: '' };
  return {
    gender: c.gender === 'male' ? '男' : c.gender === 'female' ? '女' : '',
    birthDate: formatCaseBirthDate(c),
  };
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
  { id: 'deep', label: '典籍', hint: '附带经典古籍原文依据' },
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
  showArchiveSubmit: _showArchiveSubmit = false,
  hideTierSelector = false,
  onUserEngage,
}: LivePromptAiDockProps) {
  const [aiReady, setAiReady] = React.useState<boolean>(
    () => isWebAiEnabled() && isWebAiConfigured(readWebAiConfig()),
  );
  const [activeCase, setActiveCase] = React.useState<PersonalCase | null>(() => {
    const id = getActiveCaseId();
    return id ? getPersonalCaseById(id) : null;
  });
  const initialCaseBg = React.useMemo(() => extractCaseBackground(activeCase), []);
  const [bgGender, setBgGender] = React.useState<'' | '男' | '女'>(initialCaseBg.gender);
  const [bgBirthDate, setBgBirthDate] = React.useState(initialCaseBg.birthDate);
  const [bgSource, setBgSource] = React.useState<'case' | 'manual'>(() =>
    initialCaseBg.gender || initialCaseBg.birthDate ? 'case' : 'manual',
  );
  const lastActiveCaseIdRef = React.useRef<string | null>(activeCase?.id ?? null);
  const [bgDrawerOpen, setBgDrawerOpen] = React.useState(false);
  const [suppValues, setSuppValues] = React.useState<SupplementaryInfoValues>(
    () => ({ ...DEFAULT_SUPPLEMENTARY_VALUES }),
  );
  const [guideOpen, setGuideOpen] = React.useState(false);

  const [previewOpen, setPreviewOpen] = React.useState(false);
  const [aiMessages, setAiMessages] = React.useState<AiChatMessage[]>([]);
  const [aiStatus, setAiStatus] = React.useState('');
  const [chatDraft, setChatDraft] = React.useState('');
  const [chatExpanded, setChatExpanded] = React.useState(false);
  const [interpretedSignature, setInterpretedSignature] = React.useState<string | null>(null);
  const [mobileView, setMobileView] = React.useState<'board' | 'assistant'>('board');
  const [dockCopied, setDockCopied] = React.useState(false);

  const chatThreadRef = React.useRef<HTMLDivElement | null>(null);
  const dockCopyTimerRef = React.useRef<number | null>(null);

  const { isStreaming: aiStreaming, isActive, run, stop, reset } = useStreamingChartReading(
    () => setAiReady(isWebAiEnabled() && isWebAiConfigured(readWebAiConfig())),
    true,
  );

  React.useEffect(() => onCasesStoreChange(() => {
    const id = getActiveCaseId();
    setActiveCase(id ? getPersonalCaseById(id) : null);
  }), []);

  React.useEffect(() => {
    return () => {
      if (dockCopyTimerRef.current !== null) {
        window.clearTimeout(dockCopyTimerRef.current);
      }
    };
  }, []);

  React.useEffect(() => {
    setMobileView('board');
    setChatExpanded(false);
  }, [method]);

  React.useEffect(() => {
    const prevId = lastActiveCaseIdRef.current;
    const nextId = activeCase?.id ?? null;
    const nextBg = extractCaseBackground(activeCase);
    if (nextId !== prevId) {
      lastActiveCaseIdRef.current = nextId;
      setBgGender(nextBg.gender);
      setBgBirthDate(nextBg.birthDate);
      setBgSource(nextBg.gender || nextBg.birthDate ? 'case' : 'manual');
      return;
    }
    if (bgSource === 'case') {
      setBgGender(nextBg.gender);
      setBgBirthDate(nextBg.birthDate);
    }
  }, [activeCase, bgSource]);

  React.useEffect(() => {
    if (!supportsClassics && promptTier === 'deep') {
      onChangePromptTier('standard');
    }
  }, [onChangePromptTier, promptTier, supportsClassics]);

  const nearThreadBottom = React.useRef(true);
  React.useEffect(() => {
    const frame = requestAnimationFrame(() => {
      const el = chatThreadRef.current;
      if (el && nearThreadBottom.current) el.scrollTop = el.scrollHeight;
    });
    return () => cancelAnimationFrame(frame);
  }, [aiMessages]);

  React.useEffect(() => {
    if (!aiReady && chatExpanded) setChatExpanded(false);
  }, [aiReady, chatExpanded]);

  const inspirationKeyRef = React.useRef<number | undefined>(undefined);
  const latestMethodRef = React.useRef(method);
  latestMethodRef.current = method;
  React.useEffect(() => () => {
    if (inspirationKeyRef.current !== undefined) {
      closeQuestionInspirationModal(inspirationKeyRef.current);
      inspirationKeyRef.current = undefined;
    }
  }, [method]);

  useExpandableOverlay(chatExpanded, () => setChatExpanded(false));

  const effectiveTier: PromptTier = !supportsClassics && promptTier === 'deep' ? 'standard' : promptTier;
  const hasExplicitUserQuestion = Boolean(question.trim());

  const formattedPrompt = React.useMemo(() => {
    if (isUpdatingPrompt || !rawPromptText) return '';
    const distilled =
      effectiveTier === 'brief'
        ? distillPromptForBrief(rawPromptText)
        : distillPromptForUser(rawPromptText, {
            includeClassics: effectiveTier === 'deep' && supportsClassics,
          });
    const base = hasExplicitUserQuestion ? distilled : stripQuestionSectionFromPrompt(distilled);
    return appendQuerentContext(base, bgGender, bgBirthDate, suppValues);
  }, [
    bgBirthDate,
    bgGender,
    effectiveTier,
    hasExplicitUserQuestion,
    isUpdatingPrompt,
    rawPromptText,
    suppValues,
    supportsClassics,
  ]);

  const estimatedTokens = React.useMemo(
    () => estimatePromptTokens(formattedPrompt),
    [formattedPrompt],
  );

  const canApplyCase = Boolean(activeCase && (activeCase.gender || formatCaseBirthDate(activeCase)));

  const handleSelectMobileView = React.useCallback((next: 'board' | 'assistant') => {
    setMobileView(next);
    if (next === 'board') {
      setChatExpanded(false);
    }
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
    }
  }, []);

  const handleDockCopy = React.useCallback(async () => {
    if (!formattedPrompt) return;
    const ok = await copyTextToClipboard(formattedPrompt);
    if (!ok) {
      toast.error('复制失败，请切换到提示词页展开预览复制');
      return;
    }
    onUserEngage?.();
    setDockCopied(true);
    toast.success('已复制专属提示词');
    if (dockCopyTimerRef.current !== null) {
      window.clearTimeout(dockCopyTimerRef.current);
    }
    dockCopyTimerRef.current = window.setTimeout(() => {
      setDockCopied(false);
      dockCopyTimerRef.current = null;
    }, 1800);
  }, [formattedPrompt, onUserEngage]);

  const handleApplyActiveCase = () => {
    if (!activeCase) return;
    const nextBg = extractCaseBackground(activeCase);
    setBgGender(nextBg.gender);
    setBgBirthDate(nextBg.birthDate);
    setBgSource('case');
  };

  const buildChatApiMessages = (
    turns: ReadonlyArray<{ role: 'user' | 'assistant'; content: string }>,
    submittedAtIso: string,
  ): AiMessage[] => {
    const apiMessages = chartPromptMessages(formattedPrompt);
    const stamped = turns.map((turn, index) => ({
      ...turn,
      ...(index === turns.length - 1 && turn.role === 'user' ? { submittedAt: submittedAtIso } : {}),
    }));
    const first = stamped[0];
    if (!first) apiMessages[apiMessages.length - 1]!.submittedAt = submittedAtIso;
    if (first?.role === 'user') {
      apiMessages[apiMessages.length - 1] = mergeChartUserMessages(apiMessages[apiMessages.length - 1]!, first);
      return [...apiMessages, ...stamped.slice(1)];
    }
    return [...apiMessages, ...stamped];
  };

  const runAiStream = (
    messagesForApi: AiMessage[],
    visibleHistory: Array<{ role: 'user' | 'assistant'; content: string }>,
    sigSnapshot: string,
  ) => {
    const cfg = readWebAiConfig();
    if (!isWebAiEnabled() || !isWebAiConfigured(cfg)) {
      setAiStatus('请先配置并启用内置 AI 接口');
      return;
    }
    const showReply = (content: string, status?: AiChatMessage['status']) => {
      setAiMessages(content || status === 'streaming'
        ? [...visibleHistory, { role: 'assistant', content, status }]
        : visibleHistory);
    };
    void run(cfg, messagesForApi, (frame) => {
      switch (frame.phase) {
        case 'started':
          setAiStatus('');
          setInterpretedSignature(sigSnapshot);
          showReply('', 'streaming');
          break;
        case 'streaming':
          if (frame.channel === 'content') showReply(frame.content, 'streaming');
          break;
        case 'completed':
        case 'incomplete':
          showReply(frame.content);
          setAiStatus(frame.phase === 'completed' ? '' : `生成未完整结束（${frame.finishReason}）`);
          break;
        case 'stopped':
          showReply(frame.content);
          setAiStatus('已停止生成');
          break;
        case 'failed':
          showReply(frame.content);
          setAiStatus(formatChartReadingError(frame.error, 'live'));
          break;
      }
    });
  };

  const sendChatMessage = (starterText?: string) => {
    const text = (starterText ?? chatDraft).trim();
    if (!text || !formattedPrompt || isActive() || isUpdatingPrompt ||
      (interpretedSignature && interpretedSignature !== boardSignature)) return;
    onUserEngage?.();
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

  const handleStopStreaming = stop;

  const handleClearAi = () => {
    reset();
    setAiMessages([]);
    setAiStatus('');
    setInterpretedSignature(null);
  };

  const handleReinterpretNewBoard = () => {
    if (!formattedPrompt || isActive() || isUpdatingPrompt) return;
    onUserEngage?.();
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
  const filledGuideCount = countPromptContextFields(suppValues);
  if (filledGuideCount > 0) bgSummaryParts.push(`背景+${filledGuideCount}`);
  const bgSummary = bgSummaryParts.join(' · ');

  const renderGuidedSupplement = (compactInAi = false) => (
    <PromptContextDrawer
      values={suppValues}
      onChange={setSuppValues}
      open={guideOpen}
      onToggle={() => setGuideOpen((v) => !v)}
      compactInAi={compactInAi}
      action={!compactInAi ? (
        <button
          type="button"
          className="live-dock-inspiration-btn"
          onClick={() => {
            const targetMethod = method;
            inspirationKeyRef.current = openQuestionInspirationModal({
              method: targetMethod,
              mode: inferInspirationMode(targetMethod),
              selectedQuestion: question.trim(),
              onSelect: (selected) => {
                if (latestMethodRef.current !== targetMethod) return;
                onChangeQuestion(selected);
                onUserEngage?.();
              },
            });
          }}
        >
          <Sparkles size={13} aria-hidden="true" />
          <span>问题灵感</span>
        </button>
      ) : null}
    />
  );

  const renderBackgroundBar = (includeGuide = false) => (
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
                onClick={() => {
                  setBgSource('manual');
                  setBgGender(active ? '' : g);
                }}
              >
                {g}
              </button>
            );
          })}
        </div>

        <DateField
          value={bgBirthDate}
          onChange={(nextDate) => {
            setBgSource('manual');
            setBgBirthDate(nextDate);
          }}
          placeholder="出生日期（选填）"
          title="选择问测人出生日期"
          defaultPickerValue="1995-01-01"
          clearable
          compact
          ariaLabel="出生日期（选填）"
          className="live-dock-date-input"
        />

        {canApplyCase && activeCase && bgSource === 'case' && (bgGender || bgBirthDate) ? (
          <span
            className="inline-flex items-center gap-1 rounded-full bg-[var(--accent-soft)] px-2 py-0.5 text-[11px] font-semibold text-[var(--accent-deep)]"
            title="已自动带入当前案例，手动修改后优先使用你的输入"
          >
            <UserRound className="h-3 w-3 shrink-0" aria-hidden="true" />
            <span>{`案例·${activeCase.name}`}</span>
          </span>
        ) : canApplyCase && activeCase ? (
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
              setBgSource('manual');
              setBgGender('');
              setBgBirthDate('');
            }}
          >
            清除
          </button>
        ) : null}
      </div>
      {includeGuide ? renderGuidedSupplement(true) : null}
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
        className={cn(
          'live-prompt-dock',
          'is-mobile-dock-managed',
          mobileView === 'assistant' ? 'is-mobile-active' : 'is-mobile-hidden',
          aiReady && 'is-chat-mode',
          aiReady && chatExpanded && 'is-expanded',
        )}
        data-mobile-view={mobileView}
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
            {bgDrawerOpen ? renderBackgroundBar(true) : null}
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

          <div
            ref={chatThreadRef}
            className="live-dock-chat-thread"
            onScroll={(event) => {
              const { scrollHeight, scrollTop, clientHeight } = event.currentTarget;
              nearThreadBottom.current = scrollHeight - scrollTop - clientHeight <= 80;
            }}
          >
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
              <AiMessageList messages={aiMessages} variant="dock" />
            )}
          </div>

          <AiFollowupComposer
            value={chatDraft}
            onChange={setChatDraft}
            onSend={() => sendChatMessage()}
            onStop={handleStopStreaming}
            streaming={aiStreaming}
            sendDisabled={!chatDraft.trim() || !formattedPrompt || isUpdatingPrompt || isBoardStale}
            variant="dock"
            stopPropagationOnEnter
          />
        </>
      ) : (
        <>
          <div className="live-dock-actions">
            <CopyButton
              variant="primary"
              size="sm"
              className="w-full"
              text={formattedPrompt}
              label="复制专属提示词"
              copiedLabel="已复制提示词"
              disabled={!formattedPrompt}
              onCopied={() => onUserEngage?.()}
            />
          </div>

          <ExternalAiShareButtons
            promptText={formattedPrompt}
            disabled={!formattedPrompt}
            size="xs"
            onShare={() => onUserEngage?.()}
          />

          {renderBackgroundBar(false)}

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
          </div>

          {previewOpen && formattedPrompt ? (
            <pre className="live-dock-prompt-pre">{formattedPrompt}</pre>
          ) : null}

          <div className="live-dock-question-box">
            <textarea
              rows={3}
              value={question}
              aria-label="输入所问之事（选填）"
              placeholder="选填：直接复制可不填问题，也可在此写清想问的事…"
              className="workspace-ui-control live-dock-question-textarea"
              onChange={(e) => onChangeQuestion(e.target.value)}
            />
          </div>

          {renderGuidedSupplement(false)}
        </>
      )}
    </aside>

      <div
        className="workspace-result-mobile-dock live-divination-mobile-dock"
        data-testid="divination-mobile-dock"
      >
        <div
          className="workspace-result-mobile-dock-seg"
          role="tablist"
          aria-label="盘面与提示词切换"
        >
          <button
            type="button"
            role="tab"
            aria-selected={mobileView === 'board'}
            className={cn(
              'workspace-result-mobile-dock-tab',
              mobileView === 'board' && 'is-active',
            )}
            onClick={() => handleSelectMobileView('board')}
          >
            盘面
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mobileView === 'assistant'}
            className={cn(
              'workspace-result-mobile-dock-tab',
              mobileView === 'assistant' && 'is-active',
            )}
            onClick={() => handleSelectMobileView('assistant')}
          >
            {aiReady ? 'AI 解读' : '提示词'}
          </button>
        </div>

        <button
          type="button"
          className="workspace-result-mobile-dock-copy"
          disabled={!formattedPrompt}
          onClick={() => {
            void handleDockCopy();
          }}
        >
          {dockCopied ? (
            <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          ) : (
            <Copy className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          )}
          <span>{dockCopied ? '已复制' : '复制提示词'}</span>
        </button>
      </div>
    </>
  );
}
