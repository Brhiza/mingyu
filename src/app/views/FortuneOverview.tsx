import { IconLabelButton } from '../components/shared/IconLabelButton';
import { FileText } from 'lucide-react';
import type { FortuneScope } from '../../systems/fortune/types';
import type { PersonalCase } from '../../web/workspace/cases-store';
import { type FortuneCacheResult, resolveLuckySwatchHex } from '../hooks/fortune-cache';
import { Badge } from '../../components/ui/index';
import { cn } from '../../lib/utils';


export function FortuneOverview({ scope, fortuneData, selectedCase, onOpenDetails }: {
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
    const detailsTrigger = (
      <IconLabelButton icon={FileText} iconClassName="h-3 w-3" decorative variant={null} size={null}
        onClick={onOpenDetails}
        className={cn(
          'inline-flex items-center gap-1 border-0 bg-transparent p-0 text-[11.5px] font-semibold text-[var(--accent-strong)] cursor-pointer hover:underline',
          bestHour ? 'justify-self-end sm:ml-auto' : 'ml-auto',
        )}>
        专业依据
      </IconLabelButton>
    );
    return (
      <div className={cn(
        'border-t border-[var(--border-soft)] bg-[var(--surface-soft)] px-3 py-2 text-[11.5px] sm:px-5',
        bestHour
          ? 'grid grid-cols-2 items-center gap-x-3 gap-y-1.5 sm:flex sm:flex-wrap sm:items-center sm:gap-x-4'
          : 'flex flex-wrap items-center gap-x-3 gap-y-1 sm:gap-x-4',
      )}>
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
        {detailsTrigger}
      </div>
    );
  };
  return (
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
  );
}
