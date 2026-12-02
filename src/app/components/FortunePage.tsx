import * as React from 'react';
import { FileText } from 'lucide-react';
import { createStreamFrame } from '../../lib/stream-frame';
import { AiMessageList, type AiChatMessage } from './shared/AiReadingBlocks';
import { streamChat, type AiMessage } from '../../ai';
import type { FortuneScope } from '../../systems/fortune/types';
import { buildFortuneDecisionFlow } from '../../systems/fortune/reading-flow';
import {
  buildDayPeriodRhythm,
  buildScenarioVerdicts,
  buildSevenDayBarPoints,
} from '../../systems/fortune/scenarios';
import type { PersonalCase } from '../../v2-ui/cases-store';
import { joinPromptQuestion, splitPromptQuestion } from '../../prompt-question';
import { splitPromptIntoSystemAndUser } from '../../prompt-profile';
import { resolveDailyHexagramGuidance } from '../../systems/daily-hexagram-guidance';
import { isWebAiConfigured, isWebAiEnabled, readWebAiConfig } from '../../web-ai';
import {
  buildFortuneCacheKey,
  hashFortuneInput,
  type FortuneCacheResult,
  ensureFortunePrompt,
  getCachedFortuneResult,
  resolveLuckySwatchHex,
} from '../hooks/fortune-cache';
import {
  Badge,
  PageHeader,
} from '../../components/ui';
import { cn } from '../../lib/utils';
import type { CaseFillTarget } from './CasesDrawer';
import { WorkspaceSkeleton } from './WorkspaceSkeleton';
import { DailyHexagramCard } from './fortune/DailyHexagramCard';
import { FortuneAiReportSection } from './fortune/FortuneAiReportSection';
import { FortuneDetailsDialog } from './fortune/FortuneDetailsDialog';
import { FortuneQuickNav } from './fortune/FortuneQuickNav';
import { FortuneScenarioConsole } from './fortune/FortuneScenarioConsole';
import { FortuneTimelineSection } from './fortune/FortuneTimelineSection';
import {
  buildFortuneReportKey,
  getTodayYmd,
  pad2,
  readSavedFortuneReports,
  readTodayDailyHexagram,
  removeSavedFortuneReport,
  type SavedDailyHexagramRecord,
  writeSavedFortuneReport,
} from './fortune/fortune-storage';

export interface FortunePageProps {
  cases: readonly PersonalCase[];
  initialCaseId?: string | null;
  scope?: FortuneScope;
  onScopeChange?: (scope: FortuneScope) => void;
  onSelectCase?: (caseId: string | null) => void;
  onNewCase?: () => void;
  onEditCase?: (record: PersonalCase) => void;
  onOpenConnect?: () => void;
  onBackHome: () => void;
}

type FortuneMobileSection = 'overview' | 'timeline';

export function FortunePage({
  cases,
  initialCaseId,
  scope: controlledScope,
  onScopeChange,
  onSelectCase,
  onOpenConnect,
  onBackHome,
}: FortunePageProps) {
  const [mobileSection, setMobileSection] = React.useState<FortuneMobileSection>('overview');
  const today = React.useMemo(() => getTodayYmd(), []);
  const [localScope, setLocalScope] = React.useState<FortuneScope>(controlledScope ?? 'daily');
  React.useEffect(() => {
    if (controlledScope) {
      setLocalScope(controlledScope);
    }
  }, [controlledScope]);
  const scope = controlledScope ?? localScope;
  const setScope = React.useCallback(
    (next: FortuneScope) => {
      setLocalScope(next);
      onScopeChange?.(next);
    },
    [onScopeChange],
  );
  const [targetYear, setTargetYear] = React.useState(today.year);
  const [targetMonth, setTargetMonth] = React.useState(today.month);
  const [targetDay, setTargetDay] = React.useState(today.day);

  const [selectedCaseId, setSelectedCaseId] = React.useState<string | null>(() => {
    if (initialCaseId !== undefined) {
      return initialCaseId && cases.some((c) => c.id === initialCaseId) ? initialCaseId : null;
    }
    return cases[0]?.id ?? null;
  });
  const prevInitialCaseIdRef = React.useRef(initialCaseId);
  React.useEffect(() => {
    if (initialCaseId !== prevInitialCaseIdRef.current) {
      prevInitialCaseIdRef.current = initialCaseId;
      setSelectedCaseId(
        initialCaseId && cases.some((c) => c.id === initialCaseId) ? initialCaseId : null,
      );
    }
  }, [initialCaseId, cases]);
  const [detailsModalOpen, setDetailsModalOpen] = React.useState(false);
  const [monthDayFilter, setMonthDayFilter] = React.useState<'all' | '优选' | '慎用'>('all');

  const selectedCase = React.useMemo(
    () => (selectedCaseId ? cases.find((c) => c.id === selectedCaseId) ?? null : null),
    [cases, selectedCaseId],
  );

  // Sync when a new case is added or deleted
  React.useEffect(() => {
    if (selectedCaseId && !cases.some((c) => c.id === selectedCaseId)) {
      setSelectedCaseId(cases[0]?.id ?? null);
    }
  }, [cases, selectedCaseId]);

  const computeParams = React.useMemo(() => ({
    scope, year: targetYear, month: targetMonth, day: targetDay, selectedCase,
  }), [scope, targetYear, targetMonth, targetDay, selectedCase]);
  const [, setRulesRevision] = React.useState(0);
  React.useEffect(() => {
    const refresh = () => setRulesRevision((revision) => revision + 1);
    window.addEventListener('mingyu:global-rules-changed', refresh);
    window.addEventListener('storage', refresh);
    return () => {
      window.removeEventListener('mingyu:global-rules-changed', refresh);
      window.removeEventListener('storage', refresh);
    };
  }, []);
  const cacheKey = buildFortuneCacheKey(computeParams);
  const [computing, setComputing] = React.useState(false);
  const [calcError, setCalcError] = React.useState<string | null>(null);
  const [calculation, setCalculation] = React.useState<{ key: string; result: FortuneCacheResult | null }>(() => ({
    key: cacheKey, result: getCachedFortuneResult(cacheKey),
  }));
  const currentResult = calculation.key === cacheKey ? calculation.result : null;
  const fortuneData = currentResult?.data ?? null;
  const promptText = currentResult?.promptText ?? '';
  const todayStr = `${today.year}-${pad2(today.month)}-${pad2(today.day)}`;
  const [dailyHexagram, setDailyHexagram] = React.useState<SavedDailyHexagramRecord | null>(
    () => readTodayDailyHexagram(todayStr),
  );
  React.useEffect(() => {
    setDailyHexagram(readTodayDailyHexagram(todayStr));
  }, [todayStr]);

  // AI Report state
  const [aiReady, setAiReady] = React.useState(() => isWebAiEnabled() && isWebAiConfigured());
  React.useEffect(() => {
    const sync = () => setAiReady(isWebAiEnabled() && isWebAiConfigured());
    window.addEventListener('mingyu:web-ai-changed', sync);
    window.addEventListener('storage', sync);
  return () => {
      window.removeEventListener('mingyu:web-ai-changed', sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  const [aiMessages, setAiMessages] = React.useState<AiChatMessage[]>([]);
  const [aiStreaming, setAiStreaming] = React.useState(false);
  const [aiStatus, setAiStatus] = React.useState('');
  const [followupDraft, setFollowupDraft] = React.useState('');
  const aiAbortRef = React.useRef<AbortController | null>(null);
  const [archiveReports, setArchiveReports] = React.useState(() => readSavedFortuneReports());
  React.useEffect(() => {
    const refresh = () => setArchiveReports(readSavedFortuneReports());
    window.addEventListener('storage', refresh);
    window.addEventListener('mingyu:v2:cases-store', refresh);
    return () => {
      window.removeEventListener('storage', refresh);
      window.removeEventListener('mingyu:v2:cases-store', refresh);
    };
  }, []);

  const calcTokenRef = React.useRef(0);

  const runCompute = React.useCallback(async () => {
    const token = ++calcTokenRef.current;
    const cached = getCachedFortuneResult(cacheKey);
    if (cached) {
      setCalcError(null);
      setComputing(false);
      setCalculation({ key: cacheKey, result: cached });
      return;
    }

    setComputing(true);
    setCalcError(null);
    setCalculation({ key: cacheKey, result: null });
    try {
      const entry = await ensureFortunePrompt(computeParams);
      if (token !== calcTokenRef.current) return;
      setCalculation({ key: cacheKey, result: entry });
    } catch (err) {
      if (token !== calcTokenRef.current) return;
      setCalcError(err instanceof Error && /[\u3400-\u9fff]/.test(err.message)
        ? err.message : '运势计算失败，请检查日期或档案信息后重试。');
    } finally {
      if (token === calcTokenRef.current) {
        setComputing(false);
      }
    }
  }, [cacheKey, computeParams]);

  const handleOpenCasePicker = () => {
    window.dispatchEvent(
      new CustomEvent<CaseFillTarget>('mingyu:open-case-picker', {
        detail: {
          role: 'self',
          applyCase: (person) => {
            const nextId = person?.id || null;
            setSelectedCaseId(nextId);
            onSelectCase?.(nextId);
          },
        },
      }),
    );
  };

  React.useEffect(() => {
    void runCompute();
    return () => { calcTokenRef.current++; };
  }, [runCompute]);

  const isCurrentTarget =
    scope === 'daily'
      ? targetYear === today.year && targetMonth === today.month && targetDay === today.day
      : scope === 'monthly'
        ? targetYear === today.year && targetMonth === today.month
        : targetYear === today.year;

  const effectivePromptText = React.useMemo(() => {
    if (!promptText || scope !== 'daily' || !isCurrentTarget || !dailyHexagram) {
      return promptText;
    }
    const resolvedOriginal = resolveDailyHexagramGuidance(dailyHexagram.name);
    const resolvedChanged =
      dailyHexagram.changedName && dailyHexagram.changedName !== dailyHexagram.name
        ? resolveDailyHexagramGuidance(dailyHexagram.changedName)
        : null;
    const movingPositions: number[] = [];
    if (Array.isArray(dailyHexagram.yaoArray) && dailyHexagram.yaoArray.length === 6) {
      dailyHexagram.yaoArray.forEach((v, idx) => {
        if (v === 6 || v === 9) movingPositions.push(idx + 1);
      });
    }
    const metaParts = [
      `本卦：${resolvedOriginal?.name || dailyHexagram.name}`,
      dailyHexagram.changedName ? `变卦：${dailyHexagram.changedName}` : '',
      dailyHexagram.interName ? `互卦：${dailyHexagram.interName}` : '',
      dailyHexagram.palaceName ? `卦宫：${dailyHexagram.palaceName}宫` : '',
      movingPositions.length > 0 ? `动爻：第${movingPositions.join('、')}爻` : '静卦',
    ].filter(Boolean);
    const lines = ['【今日一卦 · 定心签】', metaParts.join(' · ')];
    if (resolvedOriginal) {
      lines.push(
        `主题：${resolvedOriginal.guidance.theme}${resolvedChanged ? ` → 后续走向：${resolvedChanged.guidance.theme}` : ''}`,
      );
      lines.push(`今日心态：${resolvedOriginal.guidance.mindset}`);
      lines.push(`处世分寸：${resolvedOriginal.guidance.stance}`);
    }
    lines.push('请将此卦象与心态分寸融入今日运势整体建议中，不必另起独立六爻长文。');
    const block = lines.join('\n');
    const anchor = '【解读与交付契约】';
    const { body, questionSection } = splitPromptQuestion(promptText);
    const anchorIdx = body.indexOf(anchor);
    if (anchorIdx >= 0) {
      return joinPromptQuestion(`${body.slice(0, anchorIdx).trimEnd()}\n\n${block}\n\n${body.slice(anchorIdx)}`, questionSection);
    }
    return joinPromptQuestion(`${body.trimEnd()}\n\n${block}`, questionSection);
  }, [promptText, scope, isCurrentTarget, dailyHexagram]);

  const archiveKey = buildFortuneReportKey(scope, targetYear, targetMonth, targetDay, selectedCase?.id ?? null);
  const archivedReport = Object.hasOwn(archiveReports, archiveKey) ? archiveReports[archiveKey] : undefined;
  const reportKey = effectivePromptText
    ? buildFortuneReportKey(scope, targetYear, targetMonth, targetDay, selectedCase?.id ?? null,
        hashFortuneInput(JSON.stringify([cacheKey, effectivePromptText])))
    : null;
  const reportKeyRef = React.useRef<string | null>(null);

  React.useLayoutEffect(() => {
    reportKeyRef.current = reportKey;
    setAiStreaming(false);
    setFollowupDraft('');
    const saved = reportKey ? readSavedFortuneReports()[reportKey] : undefined;
    setAiMessages(saved?.messages ?? []);
    setAiStatus(saved
      ? saved.status.includes('停止') ? `已恢复上次部分报告（${saved.status}）` : '已恢复上次保存的报告'
      : '');
    return () => {
      // The abort listener saves buffered text while this stream still owns the report.
      aiAbortRef.current?.abort();
      reportKeyRef.current = null;
      aiAbortRef.current = null;
    };
  }, [reportKey]);

  React.useEffect(() => setMonthDayFilter('all'), [cacheKey]);

  const runAiStream = async (messagesForApi: AiMessage[], visibleHistory: Array<{ role: 'user' | 'assistant'; content: string }>) => {
    if (!reportKey || reportKeyRef.current !== reportKey || aiAbortRef.current) return;
    const cfg = readWebAiConfig();
    if (!isWebAiEnabled() || !isWebAiConfigured(cfg)) {
      onOpenConnect?.();
      return;
    }

    const targetReportKey = reportKey;
    const controller = new AbortController();
    aiAbortRef.current = controller;
    const isOwned = () => aiAbortRef.current === controller && reportKeyRef.current === targetReportKey;
    setAiStreaming(true);
    setAiStatus('正在生成定制运势报告…');

    setAiMessages([...visibleHistory, { role: 'assistant', content: '', status: 'streaming' }]);
    let collected = '';
    const partialMessages = (): AiChatMessage[] => collected ? [...visibleHistory, { role: 'assistant', content: collected }] : visibleHistory;
    const frame = createStreamFrame(() => {
      if (isOwned() && !controller.signal.aborted) {
        setAiMessages([...visibleHistory, { role: 'assistant', content: collected, status: 'streaming' }]);
      }
    });
    const handleAbort = () => {
      frame.cancel();
      if (!isOwned()) return;
      const messages = partialMessages();
      const hasPartial = Boolean(collected.trim());
      const status = hasPartial ? '已停止生成，已收到内容保留在页面中。' : '已停止生成';
      if (hasPartial) writeSavedFortuneReport(targetReportKey, messages, status);
      setAiMessages(messages);
      setAiStatus(status);
    };
    controller.signal.addEventListener('abort', handleAbort, { once: true });

    try {
      const result = await streamChat(
        cfg,
        messagesForApi,
        (chunk) => {
          if (!isOwned() || controller.signal.aborted) return;
          collected += chunk;
          frame.schedule();
        },
        controller.signal,
      );
      if (!isOwned() || controller.signal.aborted) return;
      const finalMessages = [...visibleHistory, { role: 'assistant' as const, content: result.content }];
      const doneStatus = result.finishReason === 'stop' ? '报告生成完成' : '报告未完整生成，可重试。';
      setAiMessages(finalMessages);
      setAiStatus(doneStatus);
      writeSavedFortuneReport(targetReportKey, finalMessages, doneStatus);
    } catch (err) {
      if (!isOwned() || controller.signal.aborted) return;
      setAiMessages(partialMessages());
      setAiStatus(
        err instanceof TypeError
          ? '无法连接 AI 服务，请检查接口地址或网络。'
          : '报告生成失败，请稍后重试。',
      );
    } finally {
      frame.cancel();
      controller.signal.removeEventListener('abort', handleAbort);
      if (isOwned()) {
        aiAbortRef.current = null;
        setAiStreaming(false);
      }
    }
  };

  const handleClearAiReport = () => {
    const previous = aiAbortRef.current;
    aiAbortRef.current = null;
    previous?.abort();
    setAiStreaming(false);
    setAiMessages([]);
    setAiStatus('');
    if (reportKey) removeSavedFortuneReport(reportKey);
  };

  const buildFortuneChatApiMessages = (
    turns: ReadonlyArray<{ role: 'user' | 'assistant'; content: string }>,
    submittedAtIso: string,
  ): AiMessage[] => {
    const split = splitPromptIntoSystemAndUser(effectivePromptText);
    const msgs: AiMessage[] = [];
    if (split.system) msgs.push({ role: 'system', content: split.system });
    if (turns.length === 0) {
      msgs.push({ role: 'user', content: split.user, submittedAt: submittedAtIso });
      return msgs;
    }
    const first = turns[0]!;
    if (first.role === 'user') {
      msgs.push({
        role: 'user',
        content: `${split.user}\n\n【用户提问】\n${first.content}`,
        ...(turns.length === 1 ? { submittedAt: submittedAtIso } : {}),
      });
      for (let i = 1; i < turns.length; i += 1) {
        const m = turns[i]!;
        const isLast = i === turns.length - 1;
        msgs.push({
          role: m.role,
          content: m.content,
          ...(isLast && m.role === 'user' ? { submittedAt: submittedAtIso } : {}),
        });
      }
      return msgs;
    }
    msgs.push({ role: 'user', content: split.user });
    turns.forEach((m, i) => {
      const isLast = i === turns.length - 1;
      msgs.push({
        role: m.role,
        content: m.content,
        ...(isLast && m.role === 'user' ? { submittedAt: submittedAtIso } : {}),
      });
    });
    return msgs;
  };

  const handleGenerateAiReport = () => {
    if (!effectivePromptText || aiStreaming) return;
    const starter = '请结合当前运势盘面做一次整体解读';
    const nextVisible = [...aiMessages, { role: 'user' as const, content: starter }];
    void runAiStream(buildFortuneChatApiMessages(nextVisible, new Date().toISOString()), nextVisible);
  };

  const handleSendFollowup = () => {
    const q = followupDraft.trim();
    if (!q || !effectivePromptText || aiStreaming) return;
    setFollowupDraft('');
    const nextVisible = [...aiMessages, { role: 'user' as const, content: q }];
    void runAiStream(buildFortuneChatApiMessages(nextVisible, new Date().toISOString()), nextVisible);
  };

  const stepTarget = (delta: number) => {
    if (scope === 'daily') {
      const dt = new Date(Date.UTC(targetYear, targetMonth - 1, targetDay + delta));
      const y = dt.getUTCFullYear();
      if (y < 1900 || y > 2100) return;
      setTargetYear(y);
      setTargetMonth(dt.getUTCMonth() + 1);
      setTargetDay(dt.getUTCDate());
    } else if (scope === 'monthly') {
      const raw = targetYear * 12 + (targetMonth - 1) + delta;
      const y = Math.floor(raw / 12);
      if (y < 1900 || y > 2100) return;
      setTargetYear(y);
      setTargetMonth((raw % 12) + 1);
    } else {
      const y = targetYear + delta;
      if (y < 1900 || y > 2100) return;
      setTargetYear(y);
    }
  };

  const jumpToToday = () => {
    const t = getTodayYmd();
    setTargetYear(t.year);
    setTargetMonth(t.month);
    setTargetDay(t.day);
  };

  const ov = fortuneData?.overview;
  const cal = fortuneData?.calendar;
  const scenarios = React.useMemo(() => {
    if (!fortuneData) return [];
    return buildScenarioVerdicts(fortuneData);
  }, [fortuneData]);

  const dayPeriods = React.useMemo(() => {
    if (scope !== 'daily' || !fortuneData?.timeline.hours) return [];
    return buildDayPeriodRhythm(fortuneData.timeline.hours);
  }, [scope, fortuneData]);

  const sevenDayBars = React.useMemo(() => {
    if (scope !== 'daily' || !fortuneData?.calendar) return [];
    return buildSevenDayBarPoints(
      fortuneData.calendar.year,
      fortuneData.calendar.month,
      fortuneData.calendar.day,
      fortuneData.baziSummary,
    );
  }, [scope, fortuneData]);

  const weeklyRhythm = React.useMemo(() => {
    if (scope !== 'monthly' || !fortuneData) return [];
    return buildFortuneDecisionFlow(fortuneData, { isCurrentTarget }).rhythmCards;
  }, [scope, fortuneData, isCurrentTarget]);

  const mobileTabs: Array<{ id: FortuneMobileSection; label: string }> = [
    { id: 'overview', label: '场景决策' },
    { id: 'timeline', label: '时间节律' },
  ];

  const renderCalendarMetaLine = () => {
    if (!fortuneData || !cal) return '';
    if (scope === 'daily') {
      return `${cal.month}月${cal.day}日 ${cal.weekday} · ${cal.lunarDate} · ${cal.solarTerm}`;
    }
    if (scope === 'monthly') {
      const terms = fortuneData.timeline.solarTerms?.length
        ? fortuneData.timeline.solarTerms.map((s) => `${s.name} ${s.date.slice(5)}`).join(' · ')
        : cal.solarTerm;
      return `${cal.year}年${cal.month}月 · 节气：${terms}`;
    }
    return `${cal.year}年全年总览`;
  };

  const renderFocusPair = (compact = false) => {
    if (!ov) return null;
    const maxItems = compact ? 5 : 6;
    const suitableItems = ov.actionGuide.suitable.slice(0, maxItems);
    const cautionItems = ov.actionGuide.caution.slice(0, maxItems);
    return (
      <div
        className={cn(
          'grid grid-cols-1 divide-y divide-[var(--border-soft)] border-t border-[var(--border-soft)]',
          !compact && 'sm:grid-cols-2 sm:divide-x sm:divide-y-0',
        )}
      >
        <div className={cn('flex items-start gap-2', compact ? 'px-3 py-2' : 'px-4 py-2.5 sm:px-5')}>
          <span
            aria-label="最值当做"
            className="mt-0.5 inline-flex shrink-0 items-center justify-center rounded-md border border-[color-mix(in_srgb,var(--success-text)_30%,transparent)] bg-[color-mix(in_srgb,var(--success-text)_10%,var(--surface-base))] px-1.5 py-0.5 text-[10.5px] font-black text-[var(--success-text)]"
          >
            最值当做
          </span>
          <div className="flex flex-wrap items-center gap-1.5">
            {suitableItems.map((item) => (
              <span
                key={item}
                className="inline-flex items-center rounded-md border border-[color-mix(in_srgb,var(--success-text)_22%,transparent)] bg-[color-mix(in_srgb,var(--success-text)_6%,var(--surface-base))] px-2 py-0.5 text-[11.5px] font-semibold leading-tight text-[var(--text-strong)]"
              >
                {item}
              </span>
            ))}
          </div>
        </div>

        <div className={cn('flex items-start gap-2', compact ? 'px-3 py-2' : 'px-4 py-2.5 sm:px-5')}>
          <span
            aria-label="最该避开"
            className="mt-0.5 inline-flex shrink-0 items-center justify-center rounded-md border border-[color-mix(in_srgb,var(--secondary)_34%,transparent)] bg-[color-mix(in_srgb,var(--secondary)_10%,var(--surface-base))] px-1.5 py-0.5 text-[10.5px] font-black text-[var(--secondary-strong)]"
          >
            最该避开
          </span>
          <div className="flex flex-wrap items-center gap-1.5">
            {cautionItems.map((item) => (
              <span
                key={item}
                className="inline-flex items-center rounded-md border border-[color-mix(in_srgb,var(--secondary)_24%,transparent)] bg-[color-mix(in_srgb,var(--secondary)_6%,var(--surface-base))] px-2 py-0.5 text-[11.5px] font-semibold leading-tight text-[var(--text-strong)]"
              >
                {item}
              </span>
            ))}
          </div>
        </div>
      </div>
    );
  };

  const renderQuickAnchorsBar = () => {
    if (!fortuneData || !ov) return null;
    const primaryColor = ov.actionGuide.luckyElements.colors[0];
    const swatchHex = resolveLuckySwatchHex(primaryColor, ov.actionGuide.luckyElements.wuxing[0]);
    const bestHour = scope === 'daily' ? ov.actionGuide.luckyElements.hours?.[0] : undefined;
    return (
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 border-t border-[var(--border-soft)] bg-[var(--surface-soft)] px-3 py-2 text-[11.5px] sm:px-5">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <span className="inline-flex items-center gap-1.5 text-[var(--text-secondary)]">
            <span
              className="size-2.5 shrink-0 rounded-full border border-[var(--border-contrast)]"
              style={{ backgroundColor: swatchHex }}
              aria-hidden="true"
            />
            幸运色 <strong className="text-[var(--text-strong)]">{ov.actionGuide.luckyElements.colors.slice(0, 2).join(' / ')}</strong>
          </span>
          <span className="text-[var(--text-secondary)]">
            顺手方向 <strong className="text-[var(--text-strong)]">{ov.actionGuide.luckyElements.directions.slice(0, 2).join(' / ')}</strong>
          </span>
          {bestHour ? (
            <span className="text-[var(--text-secondary)]">
              黄金时段 <strong className="font-mono text-[var(--text-strong)]">{bestHour}</strong>
            </span>
          ) : null}
        </div>
        <button
          type="button"
          onClick={() => setDetailsModalOpen(true)}
          className="inline-flex items-center gap-1 border-0 bg-transparent p-0 text-[11.5px] font-semibold text-[var(--accent-strong)] cursor-pointer hover:underline"
        >
          <FileText className="h-3 w-3" aria-hidden="true" />
          <span>专业依据</span>
        </button>
      </div>
    );
  };

  return (
    <div className="workspace-ui-screen workspace-focused-page mx-auto w-full max-w-[880px] grid gap-2.5 sm:gap-3.5 pb-6 sm:pb-10">
      <PageHeader
        title="每日运势"
        className="mb-0 min-[680px]:mb-0"
        activeTab={scope}
        tabs={[
          { id: 'daily', label: '今日' },
          { id: 'monthly', label: '本月' },
          { id: 'yearly', label: '今年' },
        ]}
        tabsAriaLabel="运势周期切换"
        onTabChange={setScope}
      />

      <FortuneQuickNav
        scope={scope}
        targetYear={targetYear}
        targetMonth={targetMonth}
        targetDay={targetDay}
        today={today}
        isCurrentTarget={isCurrentTarget}
        computing={computing}
        baziSummary={fortuneData?.baziSummary}
        selectedCase={selectedCase}
        hasDetails={Boolean(ov)}
        onSelectDate={(y, m, d) => {
          setTargetYear(y);
          setTargetMonth(m);
          setTargetDay(d);
        }}
        onSelectMonth={(y, m) => {
          setTargetYear(y);
          setTargetMonth(m);
        }}
        onSelectYear={setTargetYear}
        onStepTarget={stepTarget}
        onJumpToday={jumpToToday}
        onOpenCasePicker={handleOpenCasePicker}
        onClearCase={() => {
          setSelectedCaseId(null);
          onSelectCase?.(null);
        }}
        onOpenDetails={() => setDetailsModalOpen(true)}
      />

      {calcError ? (
        <div className="rounded-[12px] border border-[color-mix(in_srgb,var(--danger-text)_28%,transparent)] bg-[color-mix(in_srgb,var(--danger-text)_8%,var(--surface-base))] px-4 py-3 text-xs font-medium text-[var(--danger-text)]">
          {calcError}
        </div>
      ) : null}

      {computing && !fortuneData ? (
        <WorkspaceSkeleton variant="almanac" />
      ) : (
        <>
          {/* 1. 一句话核心定调卡 */}
          {fortuneData && ov && cal ? (
            <section
              data-testid="fortune-almanac-folio"
              aria-label="运势总览"
              className="rounded-2xl border border-[var(--border-soft)] bg-[var(--surface-base)] overflow-hidden shadow-xs"
            >
              {/* 手机端紧凑首屏卡 (<= 679px) */}
              <div className="grid gap-2 px-3 py-3 min-[680px]:hidden" data-testid="fortune-mobile-hero">
                <div className="flex flex-wrap items-center justify-between gap-1.5 text-[11.5px]">
                  <span className="font-semibold text-[var(--text-secondary)]">
                    {renderCalendarMetaLine()}
                  </span>
                  {ov.archetype ? <Badge variant="accent">{ov.archetype}</Badge> : null}
                </div>

                <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2.5">
                  <div
                    data-testid="fortune-mobile-big-date"
                    className={cn(
                      'flex h-[52px] shrink-0 items-center justify-center font-black leading-none tracking-tight tabular-nums text-[var(--accent-strong)]',
                      scope === 'daily'
                        ? 'min-w-[44px] text-[40px]'
                        : scope === 'monthly'
                          ? 'min-w-[50px] text-[25px]'
                          : 'min-w-[58px] text-[23px]',
                    )}
                  >
                    {scope === 'daily'
                      ? cal.day
                      : scope === 'monthly'
                        ? `${cal.month}月`
                        : cal.year}
                  </div>

                  <div className="grid min-w-0 content-center gap-0.5">
                    <span className="truncate text-[11px] font-semibold text-[var(--text-muted)]">
                      {fortuneData.mode === 'personalized' && selectedCase?.name
                        ? `${selectedCase.name} · 个人定制`
                        : scope === 'daily'
                          ? '今日核心判断'
                          : scope === 'monthly'
                            ? '本月核心判断'
                            : '今年核心判断'}
                    </span>
                    <p className="m-0 line-clamp-2 text-[13.5px] font-bold leading-snug text-[var(--text-strong)]">
                      {ov.headline}
                    </p>
                  </div>

                  <div
                    data-testid="fortune-mobile-score-badge"
                    className="flex h-[52px] min-w-[52px] shrink-0 flex-col items-center justify-center rounded-xl border-[1.5px] border-[var(--accent-strong)] bg-[var(--accent-surface)] px-2 text-center"
                  >
                    <span className="text-[9px] font-bold leading-none tracking-widest text-[var(--accent-deep)]">
                      综合分
                    </span>
                    <strong className="my-0.5 font-mono text-[19px] font-black leading-none text-[var(--accent-strong)]">
                      {ov.overallScore}
                    </strong>
                    <span className="text-[10px] font-bold leading-none tracking-wider text-[var(--accent-deep)]">
                      {ov.overallTier}
                    </span>
                  </div>
                </div>

                <div className="-mx-3 -mb-3">
                  {renderFocusPair(true)}
                  {renderQuickAnchorsBar()}
                </div>
              </div>

              {/* 桌面端与平板主判断卡 (>= 680px) */}
              <div className="hidden min-[680px]:block">
                <div className="flex items-center justify-between gap-6 px-5 py-4 lg:px-6 lg:py-5">
                  <div className="flex min-w-0 items-center gap-5">
                    <div className="shrink-0 text-[52px] lg:text-[60px] font-black leading-none tracking-tight tabular-nums text-[var(--accent-strong)]">
                      {scope === 'daily'
                        ? cal.day
                        : scope === 'monthly'
                          ? `${cal.month}月`
                          : cal.year}
                    </div>
                    <div className="grid min-w-0 gap-1.5">
                      <div className="flex items-center gap-2 min-w-0">
                        {ov.archetype ? (
                          <Badge variant="accent" className="shrink-0">
                            {ov.archetype}
                          </Badge>
                        ) : null}
                        <span className="truncate text-[12px] font-semibold text-[var(--text-secondary)]">
                          {renderCalendarMetaLine()}
                        </span>
                      </div>
                      <p className="m-0 text-[15.5px] lg:text-[16.5px] font-bold leading-snug text-[var(--text-strong)]">
                        {ov.headline}
                      </p>
                    </div>
                  </div>

                  {/* 评分印 */}
                  <div className="flex shrink-0 flex-col items-center justify-center rounded-xl border-2 border-[var(--accent-strong)] bg-[var(--accent-surface)] px-3.5 py-1.5 text-center">
                    <span className="text-[9.5px] font-bold tracking-widest text-[var(--accent-deep)]">
                      综合分
                    </span>
                    <strong className="font-mono text-[22px] font-black leading-tight text-[var(--accent-strong)]">
                      {ov.overallScore}
                    </strong>
                    <span className="text-[11px] font-bold tracking-wider text-[var(--accent-deep)]">
                      {ov.overallTier}
                    </span>
                  </div>
                </div>
                {renderFocusPair(false)}
                {renderQuickAnchorsBar()}
              </div>
            </section>
          ) : null}

          {/* 手机端 2 分区切换栏：仅 <= 679px */}
          {fortuneData && ov && cal ? (
            <div
              role="tablist"
              aria-label="运势详情切换"
              data-testid="fortune-mobile-tabs"
              className="grid grid-cols-2 gap-1 rounded-xl border border-[var(--border-soft)] bg-[var(--surface-soft)] p-1 min-[680px]:hidden"
            >
              {mobileTabs.map((tab) => {
                const active = mobileSection === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setMobileSection(tab.id)}
                    className={cn(
                      'min-h-[36px] rounded-lg border px-1 text-[12px] whitespace-nowrap transition-colors cursor-pointer',
                      active
                        ? 'border-[var(--border-contrast)] bg-[var(--surface-elevated-strong)] font-bold text-[var(--accent-strong)] shadow-xs'
                        : 'border-transparent bg-transparent font-medium text-[var(--text-secondary)]',
                    )}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>
          ) : null}

          {/* 2. 场景决策台（核心杀手锏：单聚焦判定 + 择时改期） */}
          {fortuneData && scenarios.length > 0 ? (
            <FortuneScenarioConsole
              scope={scope}
              mode={fortuneData.mode}
              calendar={{
                year: fortuneData.calendar.year,
                month: fortuneData.calendar.month,
                day: fortuneData.calendar.day,
              }}
              baziSummary={fortuneData.baziSummary}
              scenarios={scenarios}
              factorCount={ov?.scoreFactors.length ?? 0}
              hiddenOnMobile={mobileSection !== 'overview'}
              onJumpDate={(target) => {
                setScope(target.scope);
                setTargetYear(target.year);
                setTargetMonth(target.month);
                if (target.day !== undefined) setTargetDay(target.day);
              }}
              onOpenDetails={() => setDetailsModalOpen(true)}
            />
          ) : null}

          {/* 3. 可视化时间节律 */}
          {fortuneData ? (
            <FortuneTimelineSection
              scope={scope}
              fortuneData={fortuneData}
              dayPeriods={dayPeriods}
              sevenDayBars={sevenDayBars}
              weeklyRhythm={weeklyRhythm}
              todayStr={todayStr}
              hiddenOnMobile={mobileSection !== 'timeline'}
              monthDayFilter={monthDayFilter}
              onChangeMonthDayFilter={setMonthDayFilter}
              onSelectDay={(y, m, d) => {
                setScope('daily');
                setTargetYear(y);
                setTargetMonth(m);
                setTargetDay(d);
              }}
              onSelectMonth={(y, m) => {
                setTargetYear(y);
                setTargetMonth(m);
                setScope('monthly');
              }}
            />
          ) : null}
        </>
      )}

      {/* 4. 每日一卦定心签（仅「今日」当天显示） */}
      {scope === 'daily' && isCurrentTarget ? (
        <div className={cn(mobileSection !== 'overview' && 'hidden min-[680px]:block')}>
          <DailyHexagramCard
            todayStr={todayStr}
            todayLabel={`${today.month}月${today.day}日`}
            onHexagramChange={setDailyHexagram}
          />
        </div>
      ) : null}

      {/* 5. 底部操作区：未启用 AI 时仅显示复制提示词；启用 AI 后再显示 AI 报告 */}
      <FortuneAiReportSection
        aiReady={aiReady}
        promptText={effectivePromptText}
        computing={computing}
        aiStatus={aiStatus}
        aiStreaming={aiStreaming}
        aiMessages={aiMessages}
        followupDraft={followupDraft}
        onChangeFollowupDraft={setFollowupDraft}
        onGenerateReport={handleGenerateAiReport}
        onStopStreaming={() => aiAbortRef.current?.abort()}
        onClearReport={handleClearAiReport}
        onSendFollowup={handleSendFollowup}
      />
      {archivedReport?.messages.length ? (
        <details key={archiveKey} className="rounded-2xl border border-[var(--border-soft)] bg-[var(--surface-base)] p-3 sm:p-5">
          <summary className="cursor-pointer text-sm font-bold">旧版 AI 运势报告（只读快照）</summary>
          <div className="mt-3">
            <AiMessageList messages={archivedReport.messages} />
          </div>
        </details>
      ) : null}

      {/* 详细原文与推演路径弹窗 */}
      <FortuneDetailsDialog
        open={detailsModalOpen}
        onOpenChange={setDetailsModalOpen}
        fortuneData={fortuneData}
        promptText={effectivePromptText}
      />
    </div>
  );
}
