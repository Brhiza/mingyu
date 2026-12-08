import { useFortuneCalculation } from '../views/useFortuneCalculation';
import * as React from 'react';
import { OPEN_CASE_PICKER_EVENT } from '../workspace-events';
import { AiMessageList } from './shared/AiReadingBlocks';
import type { FortuneScope } from '../../systems/fortune/types';
import { buildFortuneDecisionFlow } from '../../systems/fortune/reading-flow';
import { buildDayPeriodRhythm, buildScenarioVerdicts, buildSevenDayBarPoints } from '../../systems/fortune/scenarios';
import type { PersonalCase } from '../../web/workspace/cases-store';
import { appendPromptContext } from './shared/PromptContextDrawer';
import { resolveDailyHexagramGuidance } from '../../systems/daily-hexagram-guidance';
import { PageHeader, SegmentedTabs } from '../../components/ui/index';
import { cn } from '../../lib/utils';
import type { CaseFillTarget } from './CasesDrawer';
import { WorkspaceSkeleton } from './WorkspaceSkeleton';
import { DailyHexagramCard } from './fortune/DailyHexagramCard';
import { FortuneAiReportSection } from './fortune/FortuneAiReportSection';
import { FortuneDetailsDialog } from './fortune/FortuneDetailsDialog';
import { FortuneQuickNav } from './fortune/FortuneQuickNav';
import { FortuneScenarioConsole } from './fortune/FortuneScenarioConsole';
import { FortuneTimelineSection } from './fortune/FortuneTimelineSection';
import { getTodayYmd, pad2, readTodayDailyHexagram, type SavedDailyHexagramRecord } from '../../web/workspace/fortune-storage';
import { FortuneOverview } from '../views/FortuneOverview';
import { useFortuneAiReport } from '../views/useFortuneAiReport';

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
  autoStartAi?: { token: number; question?: string } | null;
  onAutoStartAiConsumed?: (token: number) => void;
}

type FortuneMobileSection = 'overview' | 'timeline';

export function FortunePage({
  cases,
  initialCaseId,
  scope: controlledScope,
  onScopeChange,
  onSelectCase,
  onOpenConnect,
  autoStartAi,
  onAutoStartAiConsumed,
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
  const [targetDate, setTargetDate] = React.useState(today);
  const { year: targetYear, month: targetMonth, day: targetDay } = targetDate;
  const selectDate = (year: number, month?: number, day?: number) => {
    setTargetDate((previous) => ({ year, month: month ?? previous.month, day: day ?? previous.day }));
  };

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
  const { cacheKey, computing, calcError, fortuneData, promptText } = useFortuneCalculation(computeParams);
  const todayStr = `${today.year}-${pad2(today.month)}-${pad2(today.day)}`;
  const [dailyHexagram, setDailyHexagram] = React.useState<SavedDailyHexagramRecord | null>(
    () => readTodayDailyHexagram(todayStr),
  );
  React.useEffect(() => {
    setDailyHexagram(readTodayDailyHexagram(todayStr));
  }, [todayStr]);

  function selectCase(id: string | null) {
    setSelectedCaseId(id);
    onSelectCase?.(id);
  }
  function handleOpenCasePicker() {
    window.dispatchEvent(new CustomEvent<CaseFillTarget>(OPEN_CASE_PICKER_EVENT, {
      detail: { role: 'self', applyCase: (person) => selectCase(person?.id || null) },
    }));
  }

  const isCurrentTarget = targetYear === today.year
    && (scope === 'yearly' || targetMonth === today.month)
    && (scope !== 'daily' || targetDay === today.day);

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
    return appendPromptContext(promptText, lines.join('\n'));
  }, [promptText, scope, isCurrentTarget, dailyHexagram]);

  const {
    aiReady, aiMessages, aiStreaming, aiStatus, followupDraft, setFollowupDraft, aiAbortRef, archiveKey, archivedReport, handleGenerateAiReport, handleClearAiReport, handleSendFollowup,
  } = useFortuneAiReport({ computeParams, cacheKey, effectivePromptText, onOpenConnect });
  const aiSectionRef = React.useRef<HTMLDivElement>(null);
  const consumedAutoAiRef = React.useRef(0);
  const generateReportRef = React.useRef(handleGenerateAiReport);
  generateReportRef.current = handleGenerateAiReport;
  const aiMessagesLenRef = React.useRef(aiMessages.length);
  aiMessagesLenRef.current = aiMessages.length;
  React.useEffect(() => {
    if (!autoStartAi || consumedAutoAiRef.current === autoStartAi.token || !aiReady || computing || !effectivePromptText) return;
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled || consumedAutoAiRef.current === autoStartAi.token) return;
      consumedAutoAiRef.current = autoStartAi.token;
      onAutoStartAiConsumed?.(autoStartAi.token);
      aiSectionRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
      if (aiMessagesLenRef.current === 0) {
        generateReportRef.current(autoStartAi.question);
      }
    });
    return () => { cancelled = true; };
  }, [aiReady, autoStartAi, computing, effectivePromptText, onAutoStartAiConsumed]);
  React.useEffect(() => setMonthDayFilter('all'), [cacheKey]);

  const stepTarget = (delta: number) => {
    const target = new Date(Date.UTC(
      targetYear + (scope === 'yearly' ? delta : 0),
      targetMonth - 1 + (scope === 'monthly' ? delta : 0),
      scope === 'daily' ? targetDay + delta : 1,
    ));
    const year = target.getUTCFullYear();
    if (year >= 1900 && year <= 2100) {
      selectDate(year, scope === 'yearly' ? undefined : target.getUTCMonth() + 1,
        scope === 'daily' ? target.getUTCDate() : undefined);
    }
  };
  const jumpToToday = () => setTargetDate(getTodayYmd());
  const openDetails = () => setDetailsModalOpen(true);

  const { overview, calendar } = fortuneData ?? {};
  const scenarios = React.useMemo(() => fortuneData ? buildScenarioVerdicts(fortuneData) : [], [fortuneData]);
  const dayPeriods = React.useMemo(() => scope === 'daily' && fortuneData?.timeline.hours
    ? buildDayPeriodRhythm(fortuneData.timeline.hours) : [], [scope, fortuneData]);
  const sevenDayBars = React.useMemo(() => scope === 'daily' && calendar
    ? buildSevenDayBarPoints(calendar.year, calendar.month, calendar.day, fortuneData?.baziSummary) : [], [scope, calendar, fortuneData]);
  const weeklyRhythm = React.useMemo(() => scope === 'monthly' && fortuneData
    ? buildFortuneDecisionFlow(fortuneData, { isCurrentTarget }).rhythmCards : [], [scope, fortuneData, isCurrentTarget]);

  return (
    <div className="workspace-ui-screen workspace-focused-page mx-auto grid w-full min-w-0 max-w-[var(--workspace-canvas-form,760px)] gap-3.5 pb-6 sm:gap-4 sm:pb-10">
      <PageHeader title="每日运势" activeTab={scope}
        tabs={[{ id: 'daily', label: '今日' }, { id: 'monthly', label: '本月' }, { id: 'yearly', label: '今年' }]}
        tabsAriaLabel="运势周期切换" onTabChange={setScope} />

      <FortuneQuickNav {...{ scope, targetYear, targetMonth, targetDay, today, isCurrentTarget, computing, selectedCase }}
        baziSummary={fortuneData?.baziSummary}
        onSelectDate={selectDate} onSelectMonth={selectDate} onSelectYear={selectDate} onStepTarget={stepTarget}
        onJumpToday={jumpToToday} onOpenCasePicker={handleOpenCasePicker} onClearCase={() => selectCase(null)} />

      {calcError && <p role="alert" className="rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">{calcError}</p>}
      {computing && !fortuneData && <WorkspaceSkeleton variant="almanac" />}
      {fortuneData && overview && calendar && (
        <>
          <FortuneOverview scope={scope} fortuneData={fortuneData} selectedCase={selectedCase} onOpenDetails={openDetails} />
          <div data-testid="fortune-mobile-tabs" className="min-[680px]:hidden">
            <SegmentedTabs value={mobileSection} onValueChange={setMobileSection} ariaLabel="运势详情切换"
              options={[{ id: 'overview', label: '场景决策' }, { id: 'timeline', label: '时间节律' }]} fullWidthOnMobile />
          </div>
        </>
      )}
      {fortuneData && scenarios.length > 0 && (
        <FortuneScenarioConsole scope={scope} calendar={fortuneData.calendar}
          baziSummary={fortuneData.baziSummary} scenarios={scenarios}
          hiddenOnMobile={mobileSection !== 'overview'}
          onJumpDate={target => { setScope(target.scope); selectDate(target.year, target.month, target.day); }} />
      )}
      {fortuneData && (
        <FortuneTimelineSection scope={scope} fortuneData={fortuneData} dayPeriods={dayPeriods} sevenDayBars={sevenDayBars}
          weeklyRhythm={weeklyRhythm} todayStr={todayStr} hiddenOnMobile={mobileSection !== 'timeline'}
          monthDayFilter={monthDayFilter} onChangeMonthDayFilter={setMonthDayFilter}
          onSelectDay={(year, month, day) => { setScope('daily'); selectDate(year, month, day); }}
          onSelectMonth={(year, month) => { selectDate(year, month); setScope('monthly'); }} />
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
      <div ref={aiSectionRef}>
        <FortuneAiReportSection {...{ aiReady, computing, aiStatus, aiStreaming, aiMessages, followupDraft }}
          promptText={effectivePromptText} onChangeFollowupDraft={setFollowupDraft} onGenerateReport={handleGenerateAiReport}
          onStopStreaming={() => aiAbortRef.current?.abort()} onClearReport={handleClearAiReport} onSendFollowup={handleSendFollowup} />
      </div>
      {archivedReport?.messages.length ? (
        <details key={archiveKey} className="rounded-2xl border border-border bg-card p-4 sm:p-5 [box-shadow:var(--surface-highlight-inset),var(--shadow-card)]">
          <summary className="cursor-pointer text-sm font-semibold text-foreground">旧版 AI 运势报告（只读快照）</summary>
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
