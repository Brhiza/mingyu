import { IconLabelButton } from '../shared/IconLabelButton';
import * as React from 'react';
import { ArrowRight, CalendarClock, CalendarRange, Sparkles } from 'lucide-react';
import type { FortuneScope } from '../../../systems/fortune/types';
import {
  findBestDaysForScenario,
  type FortuneScenarioVerdict,
  type ScenarioKey,
} from '../../../systems/fortune/scenarios';
import type { MinimalBaziDayContext } from '../../../systems/fortune/timeline';
import { Badge, Button, Card } from '../../../components/ui/index';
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
  calendar: { year: number; month: number; day: number };
  baziSummary?: MinimalBaziDayContext | null;
  scenarios: readonly FortuneScenarioVerdict[];
  hiddenOnMobile: boolean;
  className?: string;
  onJumpDate: (target: { scope: 'daily' | 'monthly'; year: number; month: number; day?: number }) => void;
}

export function FortuneScenarioConsole({
  scope,
  calendar,
  baziSummary,
  scenarios,
  hiddenOnMobile,
  className,
  onJumpDate,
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

  const toneColors = { good: 'bg-(--success-text)', caution: 'bg-(--secondary-strong)', neutral: 'bg-primary-strong' };
  const badge = active.tone === 'good' ? 'good' : active.tone === 'caution' ? 'outline' : 'default';
  const reschedule = active.rescheduleTip;
  const timing = active.bestTiming;
  const jump = reschedule ? { scope: 'daily' as const, year: reschedule.year, month: reschedule.month, day: reschedule.day } : timing?.jumpDate;
  const jumpLabel = reschedule ? '切到那天' : jump?.scope === 'daily' ? '看那天' : '看该月';
  const jumpToDay = ({ year, month, day }: { year: number; month: number; day: number }) => onJumpDate({ scope: 'daily', year, month, day });
  const tips = [
    { label: '做', text: active.doTip, background: 'border-(--success-text)/25 bg-(--success-text)/5', accent: 'bg-(--success-text)/15 text-(--success-text)' },
    { label: '避', text: active.avoidTip, background: 'border-secondary/30 bg-secondary/5', accent: 'bg-secondary/15 text-(--secondary-strong)' },
    { label: '核', text: active.checkTip, background: 'border-border bg-muted', accent: 'bg-ring-soft text-primary-deep' },
  ];

  return <Card data-testid="fortune-scenario-console"
    className={cn('@container grid gap-3.5 p-4 sm:gap-4 sm:p-5', hiddenOnMobile && 'hidden min-[680px]:grid', className)}>
    <h2 className="m-0 text-[16px] font-semibold tracking-[-0.015em] text-foreground">分场景建议</h2>
    <div role="tablist" aria-label="生活场景切换" className="grid grid-cols-5 gap-1.5">
      {scenarios.map((item) => {
        const selected = item.key === active.key;
        const dot = item.tone === 'good' || item.tone === 'caution' ? toneColors[item.tone] : toneColors.neutral;
        return <button key={item.key} type="button" role="tab" aria-selected={selected} onClick={() => setSelectedKey(item.key)}
          className={cn(
            'flex cursor-pointer flex-col items-center justify-center gap-0.5 rounded-[10px] border px-1.5 py-1.5 text-center transition-colors @[480px]:flex-row @[480px]:justify-between @[480px]:gap-1.5 @[480px]:px-2.5 @[480px]:py-2',
            selected ? 'border-primary/45 bg-accent shadow-xs' : 'border-border bg-popover hover:border-border-contrast',
          )}>
          <span className="flex min-w-0 items-center gap-1 @[480px]:gap-1.5">
            <span className={cn('size-1.5 shrink-0 rounded-full @[480px]:size-2', dot)} aria-hidden="true" />
            <strong className={cn('truncate text-xs font-medium', selected ? 'font-semibold text-accent-foreground' : 'text-foreground')}>
              <span className="@[480px]:hidden">{SCENARIO_SHORT_LABELS[item.key] ?? item.label}</span>
              <span className="hidden @[480px]:inline">{item.label}</span>
            </strong>
          </span>
          <span className={cn('font-mono text-[11px] font-semibold tabular-nums', selected ? 'text-primary-strong' : 'text-muted-foreground')}>
            {item.score}
          </span>
        </button>;
      })}
    </div>
    <div className="grid gap-3 rounded-xl border border-border bg-popover p-3.5 sm:p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <strong className="text-[15px] font-semibold text-foreground">{active.label}</strong>
          <Badge variant={badge}>{active.verdict}</Badge>
          {active.isPrimary && <span className="inline-flex items-center gap-0.5 rounded-full bg-ring-soft px-2 py-0.5 text-[11px] font-semibold text-primary-deep">
            <Sparkles className="size-2.5" aria-hidden="true" />
            <span>{{ daily: '今日主打', monthly: '本月主打', yearly: '全年主打' }[scope]}</span>
          </span>}
        </div>
        <span className="font-mono text-[13px] font-semibold text-primary-strong tabular-nums">{active.score} 分</span>
      </div>
      <p className="m-0 text-[13px] leading-[1.6] text-card-foreground">{active.reason}</p>
      <div className="grid grid-cols-1 gap-2 @[520px]:grid-cols-3">
        {tips.map(({ label, text, background, accent }) => <div key={label}
          className={cn('flex items-start gap-2 rounded-[10px] border px-3 py-2.5', background)}>
          <span className={cn('mt-0.5 shrink-0 rounded-[6px] px-1.5 py-0.5 text-[11px] font-semibold', accent)}>{label}</span>
          <span className="text-pretty text-xs leading-[1.5] font-medium text-foreground">{text}</span>
        </div>)}
      </div>
      {(reschedule || timing) && <div className={cn('flex flex-wrap items-center justify-between gap-2 rounded-[10px] border px-3 py-2.5 text-xs',
        reschedule ? 'border-secondary/35 bg-secondary/10' : 'border-border bg-muted')}>
        <div className="flex min-w-0 items-center gap-2">
          <CalendarClock className={cn('size-4 shrink-0', reschedule ? 'text-(--secondary-strong)' : 'text-primary-strong')} aria-hidden="true" />
          <div className="grid min-w-0 gap-0.5">
            <strong className="leading-snug font-semibold text-foreground">{reschedule ? `建议改期：${reschedule.label} · ${reschedule.score}分` : timing?.label}</strong>
            <span className="text-pretty text-[11px] leading-snug text-content-secondary">{reschedule?.reason ?? timing?.subLabel}</span>
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          {scope === 'daily' && <IconLabelButton icon={CalendarRange} iconClassName="size-3" decorative variant="ghost" size="xs"
            onClick={() => setPickerOpen((value) => !value)}>{pickerOpen ? '收起' : '近14天挑好日'}</IconLabelButton>}
          {jump && <Button type="button" variant="secondary" size="xs" onClick={() => onJumpDate(jump)}>
            <span>{jumpLabel}</span><ArrowRight className="size-3" aria-hidden="true" />
          </Button>}
        </div>
      </div>}
      {fourteenDayPicks && <div className="grid gap-2 rounded-[10px] border border-border bg-card p-3 text-xs">
        <div className="flex items-center justify-between">
          <strong className="font-semibold text-foreground">未来 14 天「{active.label}」可选日（最多 3 天）</strong>
          {fourteenDayPicks.avoidDay && <button type="button" onClick={() => jumpToDay(fourteenDayPicks.avoidDay!)}
            className="cursor-pointer text-[11px] text-(--secondary-strong) hover:underline">
            避开 {fourteenDayPicks.avoidDay.label}（{fourteenDayPicks.avoidDay.score}分）
          </button>}
        </div>
        {!fourteenDayPicks.bestDays.length && <span>可计算范围内暂无合适日期。</span>}
        <div className="grid grid-cols-1 gap-1.5 @[460px]:grid-cols-3">
          {fourteenDayPicks.bestDays.map((pick) => <button key={pick.dateKey} type="button" onClick={() => jumpToDay(pick)}
            className="flex cursor-pointer items-center justify-between gap-2 rounded-[8px] border border-(--success-text)/25 bg-(--success-text)/5 px-2.5 py-2 text-left transition-colors hover:border-primary-strong">
            <div className="grid min-w-0 gap-0.5">
              <strong className="truncate font-semibold text-foreground">{pick.label}</strong>
              <span className="text-[11px] leading-snug text-pretty text-muted-foreground">{pick.tag}</span>
            </div>
            <span className="shrink-0 font-mono text-xs font-semibold text-(--success-text) tabular-nums">{pick.score}分</span>
          </button>)}
        </div>
      </div>}
    </div>
  </Card>;
}
