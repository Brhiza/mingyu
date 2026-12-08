import { IconLabelButton } from '../components/shared/IconLabelButton';
import { FileText } from 'lucide-react';
import type { FortuneScope } from '../../systems/fortune/types';
import type { PersonalCase } from '../../web/workspace/cases-store';
import { type FortuneCacheResult, resolveLuckySwatchHex } from '../hooks/fortune-cache';
import { Badge } from '../../components/ui/index';
import { cn } from '../../lib/utils';


export function FortuneOverview({ scope, fortuneData, selectedCase: _selectedCase, onOpenDetails }: {
  scope: FortuneScope;
  fortuneData: FortuneCacheResult['data'];
  selectedCase: PersonalCase | null;
  onOpenDetails: () => void;
}) {
  const { overview: ov, calendar: cal } = fortuneData;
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
    const maxItems = compact ? 4 : 6;
    const suitableItems = ov.actionGuide.suitable.slice(0, maxItems);
    const cautionItems = ov.actionGuide.caution.slice(0, maxItems);
    return (
      <div
        className={cn(
          'grid grid-cols-1 divide-y divide-border border-t border-border',
          !compact && 'sm:grid-cols-2 sm:divide-x sm:divide-y-0',
        )}
      >
        <div className={cn('flex items-start gap-2.5', compact ? 'px-3.5 py-2.5' : 'px-4 py-3 sm:px-5')}>
          <span
            aria-label="最值当做"
            className="mt-0.5 inline-flex shrink-0 items-center justify-center rounded-[7px] border border-[color-mix(in_srgb,var(--success-text)_28%,transparent)] bg-[color-mix(in_srgb,var(--success-text)_9%,var(--surface-base))] px-1.5 py-0.5 text-[11px] font-semibold text-[var(--success-text)]"
          >
            最值当做
          </span>
          <div className="flex flex-wrap items-center gap-1.5">
            {suitableItems.map((item) => (
              <span
                key={item}
                className="inline-flex items-center rounded-[7px] border border-[color-mix(in_srgb,var(--success-text)_20%,transparent)] bg-[color-mix(in_srgb,var(--success-text)_5%,var(--surface-base))] px-2 py-0.5 text-xs font-medium leading-tight text-foreground"
              >
                {item}
              </span>
            ))}
          </div>
        </div>

        <div className={cn('flex items-start gap-2.5', compact ? 'px-3.5 py-2.5' : 'px-4 py-3 sm:px-5')}>
          <span
            aria-label="最该避开"
            className="mt-0.5 inline-flex shrink-0 items-center justify-center rounded-[7px] border border-[color-mix(in_srgb,var(--secondary)_30%,transparent)] bg-[color-mix(in_srgb,var(--secondary)_9%,var(--surface-base))] px-1.5 py-0.5 text-[11px] font-semibold text-[var(--secondary-strong)]"
          >
            最该避开
          </span>
          <div className="flex flex-wrap items-center gap-1.5">
            {cautionItems.map((item) => (
              <span
                key={item}
                className="inline-flex items-center rounded-[7px] border border-[color-mix(in_srgb,var(--secondary)_22%,transparent)] bg-[color-mix(in_srgb,var(--secondary)_5%,var(--surface-base))] px-2 py-0.5 text-xs font-medium leading-tight text-foreground"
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
    const detailsTrigger = (
      <IconLabelButton icon={FileText} iconClassName="size-3" decorative variant={null} size={null}
        onClick={onOpenDetails}
        className={cn(
          'inline-flex items-center gap-1 border-0 bg-transparent p-0 text-xs font-semibold text-primary-strong cursor-pointer hover:underline',
          bestHour ? 'justify-self-end sm:ml-auto' : 'ml-auto',
        )}>
        专业依据
      </IconLabelButton>
    );
    return (
      <div className={cn(
        'border-t border-border bg-muted px-3.5 py-2.5 text-xs sm:px-5',
        bestHour
          ? 'grid grid-cols-2 items-center gap-x-3 gap-y-1.5 sm:flex sm:flex-wrap sm:items-center sm:gap-x-4'
          : 'flex flex-wrap items-center gap-x-3 gap-y-1 sm:gap-x-4',
      )}>
        <span className="inline-flex items-center gap-1.5 text-content-secondary">
          <span
            className="size-2.5 shrink-0 rounded-full border border-border-contrast"
            style={{ backgroundColor: swatchHex }}
            aria-hidden="true"
          />
          幸运色 <strong className="font-semibold text-foreground">{ov.actionGuide.luckyElements.colors.slice(0, 2).join(' / ')}</strong>
        </span>
        <span className="text-content-secondary">
          顺手方向 <strong className="font-semibold text-foreground">{ov.actionGuide.luckyElements.directions.slice(0, 2).join(' / ')}</strong>
        </span>
        {bestHour ? (
          <span className="text-content-secondary">
            黄金时段 <strong className="font-mono font-semibold text-foreground">{bestHour}</strong>
          </span>
        ) : null}
        {detailsTrigger}
      </div>
    );
  };
  return (
    <section
      data-testid="fortune-almanac-folio"
      aria-label="运势总览"
      className="rounded-2xl border border-border bg-card overflow-hidden [box-shadow:var(--surface-highlight-inset),var(--shadow-card)]"
    >
      {/* 手机端紧凑首屏卡 (<= 679px) */}
      <div className="grid gap-2.5 px-3.5 py-3.5 min-[680px]:hidden" data-testid="fortune-mobile-hero">
        <div className="flex flex-wrap items-center justify-between gap-1.5 text-xs">
          <span className="font-medium text-muted-foreground">
            {renderCalendarMetaLine()}
          </span>
          {ov.archetype ? <Badge variant="accent">{ov.archetype}</Badge> : null}
        </div>

        <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3">
          <div
            data-testid="fortune-mobile-big-date"
            className={cn(
              'flex h-[52px] shrink-0 items-center justify-center font-semibold leading-none tracking-[-0.03em] tabular-nums text-primary-strong',
              scope === 'daily'
                ? 'min-w-[44px] text-[36px]'
                : scope === 'monthly'
                  ? 'min-w-[48px] text-[24px]'
                  : 'min-w-[56px] text-[22px]',
            )}
          >
            {scope === 'daily'
              ? cal.day
              : scope === 'monthly'
                ? `${cal.month}月`
                : cal.year}
          </div>

          <div className="grid min-w-0 content-center">
            <p className="m-0 text-pretty text-[14px] font-semibold leading-[1.45] text-foreground">
              {ov.headline}
            </p>
          </div>

          <div
            data-testid="fortune-mobile-score-badge"
            className="flex h-[56px] min-w-[58px] shrink-0 flex-col items-center justify-center rounded-xl border border-primary/20 bg-[var(--accent-surface)] px-2 text-center"
          >
            <span className="text-[11px] font-medium leading-none text-primary-deep">
              综合分
            </span>
            <strong className="my-0.5 font-mono text-[18px] font-semibold leading-none tabular-nums text-primary-strong">
              {ov.overallScore}
            </strong>
            <span className="text-[11px] font-semibold leading-none text-primary-deep">
              {ov.overallTier}
            </span>
          </div>
        </div>

        <div className="-mx-3.5 -mb-3.5">
          {renderFocusPair(true)}
          {renderQuickAnchorsBar()}
        </div>
      </div>

      {/* 桌面端与平板主判断卡 (>= 680px) */}
      <div className="hidden min-[680px]:block">
        <div className="flex items-center justify-between gap-6 px-5 py-4 lg:px-6 lg:py-5">
          <div className="flex min-w-0 items-center gap-5">
            <div className="shrink-0 text-[44px] lg:text-[48px] font-semibold leading-none tracking-[-0.03em] tabular-nums text-primary-strong">
              {scope === 'daily'
                ? cal.day
                : scope === 'monthly'
                  ? `${cal.month}月`
                  : cal.year}
            </div>
            <div className="grid min-w-0 gap-1.5">
              <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                {ov.archetype ? (
                  <Badge variant="accent" className="shrink-0">
                    {ov.archetype}
                  </Badge>
                ) : null}
                <span className="text-xs font-medium leading-snug text-muted-foreground">
                  {renderCalendarMetaLine()}
                </span>
              </div>
              <p className="m-0 text-[15px] lg:text-[16px] font-semibold leading-[1.45] tracking-[-0.01em] text-foreground">
                {ov.headline}
              </p>
            </div>
          </div>

          {/* 评分印 */}
          <div className="flex min-w-[74px] shrink-0 flex-col items-center justify-center rounded-xl border border-primary/20 bg-[var(--accent-surface)] px-3.5 py-2 text-center">
            <span className="text-[11px] font-medium text-primary-deep">
              综合分
            </span>
            <strong className="font-mono text-[22px] font-semibold leading-tight tabular-nums text-primary-strong">
              {ov.overallScore}
            </strong>
            <span className="text-[11px] font-semibold text-primary-deep">
              {ov.overallTier}
            </span>
          </div>
        </div>
        {renderFocusPair(false)}
        {renderQuickAnchorsBar()}
      </div>
    </section>
  );
}
