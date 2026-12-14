import { useFortuneCalculation } from '../views/useFortuneCalculation';
import * as React from 'react';
import { OPEN_CASE_PICKER_EVENT } from '../workspace-events';
import { AiMessageList } from './shared/AiReadingBlocks';
import type { FortuneScope } from '../../systems/fortune/types';
import type { PersonalCase } from '../../web/workspace/cases-store';
import {
  buildDailyHexagramPrompt,
  computeFortuneDerivedViews,
  isFortuneCurrentTarget,
  resolveInitialFortuneCaseId,
  stepFortuneTargetDate,
} from './fortune/fortune-page-helpers';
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

  const [selectedCaseId, setSelectedCaseId] = React.useState<string | null>(
    () => resolveInitialFortuneCaseId(cases, initialCaseId),
  );
  const prevInitialCaseIdRef = React.useRef(initialCaseId);
  React.useEffect(() => {
    if (initialCaseId !== prevInitialCaseIdRef.current) {
      prevInitialCaseIdRef.current = initialCaseId;
      setSelectedCaseId(resolveInitialFortuneCaseId(cases, initialCaseId));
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

  const isCurrentTarget = isFortuneCurrentTarget(targetDate, today, scope);

  const effectivePromptText = React.useMemo(
    () => buildDailyHexagramPrompt(promptText, scope, isCurrentTarget, dailyHexagram),
    [promptText, scope, isCurrentTarget, dailyHexagram],
  );

  const {
    aiReady, aiMessages, aiStreaming, aiStatus, followupDraft, setFollowupDraft, aiAbortRef, archiveKey, archivedReport, handleGenerateAiReport, handleClearAiReport, handleSendFollowup,
  } = useFortuneAiReport({ computeParams, cacheKey, effectivePromptText, onOpenConnect });
  const aiSectionRef = React.useRef<HTMLDivElement>(null);
  const consumedAutoAiRef = React.useRef(0);
  const autoAiRuntimeRef = React.useRef({
    generate: handleGenerateAiReport,
    messagesLen: aiMessages.length,
  });
  autoAiRuntimeRef.current.generate = handleGenerateAiReport;
  autoAiRuntimeRef.current.messagesLen = aiMessages.length;
  React.useEffect(() => {
    if (!autoStartAi || consumedAutoAiRef.current === autoStartAi.token || !aiReady || computing || !effectivePromptText) return;
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled || consumedAutoAiRef.current === autoStartAi.token) return;
      consumedAutoAiRef.current = autoStartAi.token;
      onAutoStartAiConsumed?.(autoStartAi.token);
      aiSectionRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
      if (autoAiRuntimeRef.current.messagesLen === 0) {
        autoAiRuntimeRef.current.generate(autoStartAi.question);
      }
    });
    return () => { cancelled = true; };
  }, [aiReady, autoStartAi, computing, effectivePromptText, onAutoStartAiConsumed]);
  React.useEffect(() => setMonthDayFilter('all'), [cacheKey]);

  const stepTarget = (delta: number) => {
    const stepped = stepFortuneTargetDate(targetDate, scope, delta);
    if (stepped) selectDate(stepped.year, stepped.month, stepped.day);
  };
  const jumpToToday = () => setTargetDate(getTodayYmd());
  const openDetails = () => setDetailsModalOpen(true);

  const { overview, calendar } = fortuneData ?? {};
  const { scenarios, dayPeriods, sevenDayBars, weeklyRhythm } = React.useMemo(
    () => computeFortuneDerivedViews(scope, fortuneData, isCurrentTarget),
    [scope, fortuneData, isCurrentTarget],
  );

  return (
    <div className="workspace-ui-screen workspace-focused-page mx-auto grid w-full min-w-0 max-w-[var(--workspace-canvas-form,760px)] gap-3.5 pb-6 sm:gap-4 sm:pb-10 min-[760px]:max-lg:max-w-(--ws-canvas)">
      <PageHeader title="每日运势" activeTab={scope}
        tabs={[{ id: 'daily', label: '今日' }, { id: 'monthly', label: '本月' }, { id: 'yearly', label: '今年' }]}
        tabsAriaLabel="运势周期切换" onTabChange={setScope} />

      <FortuneQuickNav {...{ scope, targetYear, targetMonth, targetDay, today, isCurrentTarget, computing, selectedCase }}
        baziSummary={fortuneData?.timelineNatal ?? fortuneData?.baziSummary}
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
      <div className="grid grid-cols-1 gap-3.5 sm:gap-4 min-[760px]:max-lg:grid-cols-[minmax(0,1.02fr)_minmax(0,0.98fr)] min-[760px]:max-lg:items-start">
        {fortuneData && scenarios.length > 0 && (
          <FortuneScenarioConsole scope={scope} calendar={fortuneData.calendar}
            baziSummary={fortuneData.timelineNatal ?? fortuneData.baziSummary} scenarios={scenarios}
            hiddenOnMobile={mobileSection !== 'overview'}
            className="min-[760px]:max-lg:col-start-1 min-[760px]:max-lg:row-start-1"
            onJumpDate={target => { setScope(target.scope); selectDate(target.year, target.month, target.day); }} />
        )}
        {fortuneData && (
          <FortuneTimelineSection scope={scope} fortuneData={fortuneData} dayPeriods={dayPeriods} sevenDayBars={sevenDayBars}
            weeklyRhythm={weeklyRhythm} todayStr={todayStr} hiddenOnMobile={mobileSection !== 'timeline'}
            className={scope === 'monthly' || scope === 'yearly'
              ? 'min-[760px]:max-lg:col-span-full min-[760px]:max-lg:row-start-2'
              : 'min-[760px]:max-lg:col-start-2 min-[760px]:max-lg:row-start-1 min-[760px]:max-lg:row-span-2'}
            monthDayFilter={monthDayFilter} onChangeMonthDayFilter={setMonthDayFilter}
            onSelectDay={(year, month, day) => { setScope('daily'); selectDate(year, month, day); }}
            onSelectMonth={(year, month) => { selectDate(year, month); setScope('monthly'); }} />
        )}

        {/* 4. 每日一卦定心签（仅「今日」当天显示） */}
        {scope === 'daily' && isCurrentTarget ? (
          <div className={cn(
            'min-[760px]:max-lg:col-start-1 min-[760px]:max-lg:row-start-2',
            mobileSection !== 'overview' && 'hidden min-[680px]:block',
          )}>
            <DailyHexagramCard
              todayStr={todayStr}
              todayLabel={`${today.month}月${today.day}日`}
              onHexagramChange={setDailyHexagram}
            />
          </div>
        ) : null}

        {/* 5. 底部操作区：未启用 AI 时仅显示复制提示词；启用 AI 后再显示 AI 报告 */}
        <div
          ref={aiSectionRef}
          className={cn(
            'grid gap-3.5 sm:gap-4',
            scope === 'monthly' || scope === 'yearly'
              ? 'min-[760px]:max-lg:col-start-2 min-[760px]:max-lg:row-start-1'
              : 'min-[760px]:max-lg:col-span-full',
          )}
        >
          <FortuneAiReportSection {...{ aiReady, computing, aiStatus, aiStreaming, aiMessages, followupDraft }}
            promptText={effectivePromptText} onChangeFollowupDraft={setFollowupDraft} onGenerateReport={handleGenerateAiReport}
            onStopStreaming={() => aiAbortRef.current?.abort()} onClearReport={handleClearAiReport} onSendFollowup={handleSendFollowup}
            onConfigure={onOpenConnect} />
          {archivedReport?.messages.length ? (
            <details key={archiveKey} className="rounded-2xl border border-border bg-card p-4 sm:p-5 [box-shadow:var(--surface-highlight-inset),var(--shadow-card)]">
              <summary className="cursor-pointer text-sm font-semibold text-foreground">旧版 AI 运势报告（只读快照）</summary>
              <div className="mt-3">
                <AiMessageList messages={archivedReport.messages} />
              </div>
            </details>
          ) : null}
        </div>
      </div>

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
