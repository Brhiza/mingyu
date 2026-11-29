import * as React from 'react';
import { ArrowRight, CalendarClock, CalendarRange, ChevronRight, Sparkles } from 'lucide-react';
import type { FortuneScope } from '../../../systems/fortune/types';
import {
  findBestDaysForScenario,
  type FortuneScenarioVerdict,
  type ScenarioKey,
} from '../../../systems/fortune/scenarios';
import type { MinimalBaziDayContext } from '../../../systems/fortune/timeline';
import { Badge, Button, Card } from '../../../components/ui';
import { cn } from '../../../lib/utils';

const SCENARIO_SHORT_LABELS: Record<ScenarioKey, string> = {
  career: '工作',
  wealth: '钱财',
  relationship: '社交',
  decision: '决策',
  health: '身心',
};

export interface FortuneScenarioConsoleProps {
  scope: FortuneScope;
  mode: 'general' | 'personalized';
  calendar: { year: number; month: number; day: number };
  baziSummary?: MinimalBaziDayContext | null;
  scenarios: readonly FortuneScenarioVerdict[];
  factorCount: number;
  hiddenOnMobile: boolean;
  onJumpDate: (target: { scope: 'daily' | 'monthly'; year: number; month: number; day?: number }) => void;
  onOpenDetails: () => void;
}

export function FortuneScenarioConsole({
  scope,
  mode,
  calendar,
  baziSummary,
  scenarios,
  factorCount,
  hiddenOnMobile,
  onJumpDate,
  onOpenDetails,
}: FortuneScenarioConsoleProps) {
  const defaultKey = React.useMemo<ScenarioKey>(
    () => scenarios.find((s) => s.isPrimary)?.key ?? scenarios[0]?.key ?? 'career',
    [scenarios],
  );
  const [selectedKey, setSelectedKey] = React.useState<ScenarioKey>(defaultKey);
  const [pickerOpen, setPickerOpen] = React.useState(false);

  React.useEffect(() => {
    setSelectedKey(defaultKey);
    setPickerOpen(false);
  }, [defaultKey, calendar.year, calendar.month, calendar.day]);

  const active = scenarios.find((s) => s.key === selectedKey) ?? scenarios[0];

  const fourteenDayPicks = React.useMemo(() => {
    if (!pickerOpen || scope !== 'daily' || !active) return null;
    return findBestDaysForScenario(active.key, calendar.year, calendar.month, calendar.day, baziSummary, 14);
  }, [pickerOpen, scope, active, calendar.year, calendar.month, calendar.day, baziSummary]);

  if (!active) return null;

  const badgeVariant =
    active.tone === 'good' ? 'good' : active.tone === 'caution' ? 'outline' : 'default';

  return (
    <Card
      data-testid="fortune-scenario-console"
      className={cn(
        'grid gap-3 bg-[var(--surface-base)] p-3 sm:gap-3.5 sm:p-5',
        hiddenOnMobile && 'hidden min-[680px]:grid',
      )}
    >
      {/* 顶部标题 + 5 场景胶囊切换条 */}
      <div className="flex items-center justify-between gap-2">
        <h2 className="m-0 text-[15px] font-black text-[var(--text-strong)]">
          分场景建议
        </h2>
        <span className="text-[11px] text-[var(--text-muted)]">
          {mode === 'personalized' ? '已结合个人生辰' : '通用参考'}
        </span>
      </div>

      <div
        role="tablist"
        aria-label="生活场景切换"
        className="grid grid-cols-5 gap-1 sm:gap-1.5"
      >
        {scenarios.map((item) => {
          const isSelected = item.key === active.key;
          const dotCls =
            item.tone === 'good'
              ? 'bg-[var(--success-text)]'
              : item.tone === 'caution'
                ? 'bg-[var(--secondary-strong)]'
                : 'bg-[var(--accent-strong)]';
          const shortLabel = SCENARIO_SHORT_LABELS[item.key] ?? item.label;
          return (
            <button
              key={item.key}
              type="button"
              role="tab"
              aria-selected={isSelected}
              onClick={() => setSelectedKey(item.key)}
              className={cn(
                'flex flex-col items-center justify-center gap-0.5 rounded-xl border px-1 py-1.5 text-center transition-all cursor-pointer sm:flex-row sm:justify-between sm:gap-1.5 sm:px-2.5 sm:py-2 sm:text-left',
                isSelected
                  ? 'border-[var(--accent-strong)] bg-[var(--state-selected-surface)] shadow-xs'
                  : 'border-[var(--border-soft)] bg-[var(--surface-elevated-strong)] hover:border-[var(--border-contrast)]',
              )}
            >
              <span className="flex min-w-0 items-center gap-1 sm:gap-1.5">
                <span className={cn('size-1.5 shrink-0 rounded-full sm:size-2', dotCls)} aria-hidden="true" />
                <strong
                  className={cn(
                    'truncate text-[11.5px] font-bold sm:text-[12px]',
                    isSelected ? 'text-[var(--state-selected-text)]' : 'text-[var(--text-strong)]',
                  )}
                >
                  <span className="sm:hidden">{shortLabel}</span>
                  <span className="hidden sm:inline">{item.label}</span>
                </strong>
              </span>
              <span
                className={cn(
                  'font-mono text-[10.5px] font-extrabold tabular-nums sm:text-[11px]',
                  isSelected ? 'text-[var(--accent-strong)]' : 'text-[var(--text-muted)]',
                )}
              >
                {item.score}
              </span>
            </button>
          );
        })}
      </div>

      {/* 单一聚焦场景判定区 */}
      <div className="grid gap-2.5 rounded-2xl border border-[var(--border-soft)] bg-[var(--surface-elevated-strong)] p-3 sm:p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <strong className="text-[15px] font-black text-[var(--text-strong)]">
              {active.label}
            </strong>
            <Badge variant={badgeVariant}>{active.verdict}</Badge>
            {active.isPrimary ? (
              <span className="inline-flex items-center gap-0.5 rounded-full bg-[var(--accent-soft)] px-2 py-0.5 text-[10px] font-bold text-[var(--accent-deep)]">
                <Sparkles className="h-2.5 w-2.5" aria-hidden="true" />
                <span>{scope === 'daily' ? '今日主打' : scope === 'monthly' ? '本月主打' : '全年主打'}</span>
              </span>
            ) : null}
          </div>
          <span className="font-mono text-[13px] font-black text-[var(--accent-strong)]">
            {active.score} 分
          </span>
        </div>

        <p className="m-0 text-[12.5px] leading-relaxed text-[var(--text-primary)]">
          {active.reason}
        </p>

        {/* 做 / 避 / 核 三格极简行动指引 */}
        <div className="grid grid-cols-1 gap-2 lg:grid-cols-3">
          <div className="flex items-start gap-2 rounded-xl border border-[color-mix(in_srgb,var(--success-text)_22%,transparent)] bg-[color-mix(in_srgb,var(--success-text)_6%,var(--surface-base))] px-3 py-2">
            <span className="mt-0.5 inline-flex shrink-0 rounded bg-[color-mix(in_srgb,var(--success-text)_15%,transparent)] px-1.5 py-0.5 text-[10px] font-extrabold text-[var(--success-text)]">
              做
            </span>
            <span className="text-[12px] leading-snug font-medium text-[var(--text-strong)] [text-wrap:pretty]">
              {active.doTip}
            </span>
          </div>
          <div className="flex items-start gap-2 rounded-xl border border-[color-mix(in_srgb,var(--secondary)_28%,transparent)] bg-[color-mix(in_srgb,var(--secondary)_6%,var(--surface-base))] px-3 py-2">
            <span className="mt-0.5 inline-flex shrink-0 rounded bg-[color-mix(in_srgb,var(--secondary)_18%,transparent)] px-1.5 py-0.5 text-[10px] font-extrabold text-[var(--secondary-strong)]">
              避
            </span>
            <span className="text-[12px] leading-snug font-medium text-[var(--text-strong)] [text-wrap:pretty]">
              {active.avoidTip}
            </span>
          </div>
          <div className="flex items-start gap-2 rounded-xl border border-[var(--border-soft)] bg-[var(--surface-soft)] px-3 py-2">
            <span className="mt-0.5 inline-flex shrink-0 rounded bg-[var(--accent-soft)] px-1.5 py-0.5 text-[10px] font-extrabold text-[var(--accent-deep)]">
              核
            </span>
            <span className="text-[12px] leading-snug font-medium text-[var(--text-primary)] [text-wrap:pretty]">
              {active.checkTip}
            </span>
          </div>
        </div>

        {/* 场景专属择时 / 智能改期行动栏 + 近14天挑好日 */}
        {active.rescheduleTip ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[color-mix(in_srgb,var(--secondary)_34%,var(--border-soft))] bg-[color-mix(in_srgb,var(--secondary)_8%,var(--surface-base))] px-3 py-2 text-[12px]">
            <div className="flex min-w-0 items-center gap-2">
              <CalendarClock className="h-4 w-4 shrink-0 text-[var(--secondary-strong)]" aria-hidden="true" />
              <div className="grid min-w-0 gap-0.5">
                <strong className="leading-snug text-[var(--text-strong)]">
                  建议改期：{active.rescheduleTip.label} · {active.rescheduleTip.score}分
                </strong>
                <span className="text-[11px] leading-snug text-[var(--text-secondary)] [text-wrap:pretty]">
                  {active.rescheduleTip.reason}
                </span>
              </div>
            </div>
            <div className="flex items-center gap-1.5">
              {scope === 'daily' ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  onClick={() => setPickerOpen((v) => !v)}
                >
                  <CalendarRange className="h-3 w-3" aria-hidden="true" />
                  <span>{pickerOpen ? '收起' : '近14天挑好日'}</span>
                </Button>
              ) : null}
              <Button
                type="button"
                variant="secondary"
                size="xs"
                onClick={() =>
                  onJumpDate({
                    scope: 'daily',
                    year: active.rescheduleTip!.year,
                    month: active.rescheduleTip!.month,
                    day: active.rescheduleTip!.day,
                  })
                }
              >
                <span>切到那天</span>
                <ArrowRight className="h-3 w-3" aria-hidden="true" />
              </Button>
            </div>
          </div>
        ) : active.bestTiming ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border-soft)] bg-[var(--surface-soft)] px-3 py-2 text-[12px]">
            <div className="flex min-w-0 items-center gap-2">
              <CalendarClock className="h-4 w-4 shrink-0 text-[var(--accent-strong)]" aria-hidden="true" />
              <div className="grid min-w-0 gap-0.5">
                <strong className="leading-snug text-[var(--text-strong)]">{active.bestTiming.label}</strong>
                <span className="text-[11px] leading-snug text-[var(--text-secondary)] [text-wrap:pretty]">
                  {active.bestTiming.subLabel}
                </span>
              </div>
            </div>
            <div className="flex items-center gap-1.5">
              {scope === 'daily' ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  onClick={() => setPickerOpen((v) => !v)}
                >
                  <CalendarRange className="h-3 w-3" aria-hidden="true" />
                  <span>{pickerOpen ? '收起' : '近14天挑好日'}</span>
                </Button>
              ) : null}
              {active.bestTiming.jumpDate ? (
                <Button
                  type="button"
                  variant="secondary"
                  size="xs"
                  onClick={() => onJumpDate(active.bestTiming!.jumpDate!)}
                >
                  <span>{active.bestTiming.jumpDate.scope === 'daily' ? '看那天' : '看该月'}</span>
                  <ArrowRight className="h-3 w-3" aria-hidden="true" />
                </Button>
              ) : null}
            </div>
          </div>
        ) : null}

        {/* 近 14 天该场景择日推荐面板 */}
        {fourteenDayPicks ? (
          <div className="grid gap-2 rounded-xl border border-[var(--border-soft)] bg-[var(--surface-base)] p-2.5 text-[11.5px]">
            <div className="flex items-center justify-between">
              <strong className="text-[var(--text-strong)]">
                未来 14 天最适合「{active.label}」的 3 天
              </strong>
              {fourteenDayPicks.avoidDay ? (
                <button
                  type="button"
                  onClick={() =>
                    onJumpDate({
                      scope: 'daily',
                      year: fourteenDayPicks.avoidDay!.year,
                      month: fourteenDayPicks.avoidDay!.month,
                      day: fourteenDayPicks.avoidDay!.day,
                    })
                  }
                  className="border-0 bg-transparent p-0 text-[11px] text-[var(--secondary-strong)] cursor-pointer hover:underline"
                >
                  避开 {fourteenDayPicks.avoidDay.label}（{fourteenDayPicks.avoidDay.score}分）
                </button>
              ) : null}
            </div>
            <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-3">
              {fourteenDayPicks.bestDays.map((pick) => (
                <button
                  key={pick.dateKey}
                  type="button"
                  onClick={() =>
                    onJumpDate({ scope: 'daily', year: pick.year, month: pick.month, day: pick.day })
                  }
                  className="flex items-center justify-between gap-2 rounded-lg border border-[color-mix(in_srgb,var(--success-text)_24%,var(--border-soft))] bg-[color-mix(in_srgb,var(--success-text)_5%,var(--surface-elevated-strong))] px-2.5 py-2 text-left transition-colors cursor-pointer hover:border-[var(--accent-strong)]"
                >
                  <div className="grid gap-0.5 min-w-0">
                    <strong className="truncate text-[var(--text-strong)]">{pick.label}</strong>
                    <span className="truncate text-[10.5px] text-[var(--text-muted)]">{pick.tag}</span>
                  </div>
                  <span className="shrink-0 font-mono text-[11.5px] font-black text-[var(--success-text)]">
                    {pick.score}分
                  </span>
                </button>
              ))}
            </div>
          </div>
        ) : null}
      </div>

      {/* 底部极简推演依据入口 */}
      <div className="flex items-center justify-between text-[11.5px]">
        <span className="text-[var(--text-muted)]">
          综合 {factorCount} 项底层依据生成
        </span>
        <button
          type="button"
          onClick={onOpenDetails}
          className="inline-flex items-center gap-0.5 border-0 bg-transparent p-0 font-semibold text-[var(--accent-strong)] cursor-pointer hover:underline"
        >
          <span>查看专业依据</span>
          <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>
    </Card>
  );
}
