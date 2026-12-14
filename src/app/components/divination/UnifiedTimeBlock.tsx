import * as React from 'react';
import { CalendarClock, ChevronLeft, ChevronRight, RefreshCw } from 'lucide-react';
import { cn } from '../../../lib/utils';
import {
  formatUtcOffsetTag,
  isOverseasZone,
  resolveGlobalZoneOffset,
} from '../../../web/global-time';
import { StudioButton } from './StudioButton';
import { UnifiedDateTimeModal, type UnifiedTimeProps } from './UnifiedDateTimeModal';
import { studioStepButton } from './studio-classes';

export { UnifiedDateTimeModal, type UnifiedTimeProps } from './UnifiedDateTimeModal';

const clockChip = 'utb-now-chip inline-flex h-8 shrink-0 items-center gap-1 rounded-lg border border-border bg-muted px-2 text-xs font-semibold whitespace-nowrap text-content-secondary tabular-nums';

const UNIFIED_STEP_LABELS: Record<'shichen' | 'day' | 'month' | 'year', readonly [string, string]> = {
  shichen: ['上一时辰', '下一时辰'],
  day: ['上一日', '下一日'],
  month: ['上一月', '下一月'],
  year: ['上一年', '下一年'],
};

function parseZonePickerMs(dateStr: string, timeStr: string, offsetHours: number): number {
  const [y, m, d] = dateStr.split('-').map(Number);
  const [hh, mm] = timeStr.split(':').map(Number);
  if (!y || !m || !d) return Number.NaN;
  return Date.UTC(y, m - 1, d, hh || 0, mm || 0) - Math.round(offsetHours * 3_600_000);
}

export function UnifiedTimeBlock(props: UnifiedTimeProps) {
  const {
    fieldLabel = '起卦时间', actionLabel = '起卦', supportRange = false, timeMode, customDate,
    customTime, rangeEndDate, rangeEndTime, nowDateStr, nowTimeStr, useTrueSolar, placeDisplayName,
    placeTimezone = 8, placeTimeZoneId = '', placeRegion,
    stepUnit = 'shichen', layout = 'inline', onChangeTimeMode, onRefreshCurrent, onStepTime,
  } = props;
  const [pickerOpen, setPickerOpen] = React.useState(false);
  const [pickerTarget, setPickerTarget] = React.useState<'start' | 'end'>('start');

  const isRange = supportRange && timeMode === 'range';
  const isCurrent = timeMode === 'current';
  const activeDate = isCurrent ? nowDateStr : customDate;
  const activeTime = isCurrent ? nowTimeStr : customTime;
  const endDate = rangeEndDate || activeDate;
  const endTime = rangeEndTime || activeTime;

  const zoneMeta = resolveGlobalZoneOffset(activeDate, activeTime, { timeZoneId: placeTimeZoneId, timezone: placeTimezone }, placeTimezone);
  const endZoneMeta = resolveGlobalZoneOffset(endDate, endTime, { timeZoneId: placeTimeZoneId, timezone: placeTimezone }, props.rangeEndOffset ?? placeTimezone);
  const isOverseas = placeRegion === 'overseas' || isOverseasZone({ timezone: zoneMeta.offsetHours, timeZoneId: placeTimeZoneId });
  const offsetTag = isOverseas ? formatUtcOffsetTag(zoneMeta.offsetHours) : '';
  const rangeTag = isRange && endZoneMeta.offsetHours !== zoneMeta.offsetHours
    ? `${formatUtcOffsetTag(zoneMeta.offsetHours)} → ${formatUtcOffsetTag(endZoneMeta.offsetHours)}` : offsetTag;
  const modeTags = [rangeTag, useTrueSolar ? '真太阳' : ''].filter(Boolean);
  const modeBadge = modeTags.length > 0 ? modeTags.join(' · ') : '';

  const sameYear = activeDate.slice(0, 4) === nowDateStr.slice(0, 4);
  const endSameYear = endDate.slice(0, 4) === nowDateStr.slice(0, 4);
  const inlineMoment = sameYear ? `${activeDate.slice(5)} ${activeTime}` : `${activeDate} ${activeTime}`;
  const endInlineMoment = endSameYear ? `${endDate.slice(5)} ${endTime}` : `${endDate} ${endTime}`;
  const fullMoment = `${activeDate} ${activeTime}`;
  const fullEndMoment = `${endDate} ${endTime}`;
  const rangeStartMs = parseZonePickerMs(activeDate, activeTime, zoneMeta.offsetHours);
  const rangeEndMs = parseZonePickerMs(endDate, endTime, endZoneMeta.offsetHours);
  const rangeDiffMs = rangeEndMs - rangeStartMs;
  const rangeInvalid = isRange && (Boolean(zoneMeta.error || endZoneMeta.error) || !Number.isFinite(rangeDiffMs) || rangeDiffMs <= 0 || rangeDiffMs > 7_200_000);
  const rangeSpanMinutes = Number.isFinite(rangeDiffMs) && rangeDiffMs > 0 ? Math.round(rangeDiffMs / 60_000) : null;
  const [prevStepLabel, nextStepLabel] = UNIFIED_STEP_LABELS[stepUnit];

  const handleResetToNow = () => {
    onChangeTimeMode('current');
    onRefreshCurrent?.();
  };

  const openPickerFor = (target: 'start' | 'end') => {
    setPickerTarget(target);
    setPickerOpen(true);
  };

  const triggerTitle = `点击调整时间、时区与口径（当前：${placeDisplayName}${offsetTag ? ` ${offsetTag}` : ''}${useTrueSolar ? ' · 真太阳时' : ''}）`;
  const summaryLine = useTrueSolar
    ? `真太阳时 · ${placeDisplayName}${rangeTag ? ` (${rangeTag})` : ''}`
    : isOverseas
      ? `当地时间 · ${placeDisplayName} (${rangeTag})`
      : '北京时间';

  const pickerModal = (
    <UnifiedDateTimeModal
      open={pickerOpen}
      onClose={() => setPickerOpen(false)}
      actionLabel={actionLabel}
      isRange={isRange}
      supportRange={supportRange}
      pickerTarget={pickerTarget}
      activeDate={activeDate}
      activeTime={activeTime}
      endDate={endDate}
      endTime={endTime}
      props={props}
    />
  );

  const step = (delta: -1 | 1, label: string, Icon: typeof ChevronLeft, sheet = false) => onStepTime && (
    <StudioButton
      className={sheet
        ? 'inline-grid h-9 w-9 shrink-0 cursor-pointer place-items-center rounded-lg border border-border bg-card text-foreground hover:border-primary'
        : studioStepButton}
      title={label} aria-label={label} onClick={() => onStepTime(delta)}>
      <Icon className="size-3.5" aria-hidden="true" />
    </StudioButton>
  );

  if (layout === 'sheet') {
    return <div className="unified-time-sheet grid w-full justify-items-stretch gap-2 text-left" aria-label={fieldLabel}>
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-content-secondary">{isRange ? '起始与结束时刻' : fieldLabel}</span>
        {onRefreshCurrent ? (
          <StudioButton
            className="inline-flex h-6 cursor-pointer items-center gap-1 rounded-md border border-border bg-muted px-2 text-[11px] font-semibold text-primary-strong hover:border-primary"
            onClick={handleResetToNow}
          >
            <RefreshCw className="size-3" aria-hidden="true" />
            <span>{isCurrent ? '刷新此刻' : '回到此刻'}</span>
          </StudioButton>
        ) : null}
      </div>
      {isRange ? (
        <div className="grid gap-1.5">
          <StudioButton
            className="inline-flex h-9 w-full min-w-0 cursor-pointer items-center justify-between gap-1.5 rounded-lg border border-primary/45 bg-accent/60 px-3 text-xs font-semibold text-foreground tabular-nums hover:border-primary"
            title={triggerTitle}
            onClick={() => openPickerFor('start')}
          >
            <span className="text-[11px] text-content-secondary">起</span>
            <span className="truncate">{fullMoment}</span>
          </StudioButton>
          <StudioButton
            className="inline-flex h-9 w-full min-w-0 cursor-pointer items-center justify-between gap-1.5 rounded-lg border border-primary/45 bg-accent/60 px-3 text-xs font-semibold text-foreground tabular-nums hover:border-primary"
            title="点击修改结束时间"
            onClick={() => openPickerFor('end')}
          >
            <span className="text-[11px] text-content-secondary">止</span>
            <span className="truncate">{fullEndMoment}</span>
          </StudioButton>
          {rangeInvalid && (
            <p className="m-0 text-[11px] font-medium text-destructive">{zoneMeta.error ?? endZoneMeta.error ?? '结束时刻须晚于起始时刻，且区间不超过 2 小时'}</p>
          )}
        </div>
      ) : (
        <div className={onStepTime ? 'grid grid-cols-[36px_minmax(0,1fr)_36px] items-center gap-2' : 'grid'}>
          {step(-1, prevStepLabel, ChevronLeft, true)}
          <StudioButton
            className={cn(
              'inline-flex h-9 w-full min-w-0 cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-border bg-card px-3 text-xs font-semibold text-foreground tabular-nums hover:border-primary',
              !isCurrent && 'border-primary/45 bg-accent/60',
            )}
            title={triggerTitle}
            aria-label="点击修改日期时间与口径"
            onClick={() => openPickerFor('start')}
          >
            <CalendarClock className="size-3.5 shrink-0 text-primary-strong" aria-hidden="true" />
            <span className="truncate">{fullMoment}</span>
          </StudioButton>
          {step(1, nextStepLabel, ChevronRight, true)}
        </div>
      )}
      <p className="m-0 text-[11px] text-content-secondary tabular-nums">{summaryLine}</p>
      {pickerModal}
    </div>;
  }

  return <div className="unified-time-block" aria-label={fieldLabel}>
    <div className="unified-time-controls flex min-w-0 flex-wrap items-center justify-center gap-1.5">
      <div className="utb-clock-group inline-flex flex-wrap items-center gap-1">
        {isRange ? (
          <>
            <StudioButton
              data-testid="unified-range-start-trigger"
              className={cn(clockChip, 'cursor-pointer border-primary/45 bg-accent/60 text-foreground hover:border-primary')}
              title={triggerTitle}
              aria-label="点击修改起始时间与口径"
              onClick={() => openPickerFor('start')}
            >
              <CalendarClock className="size-3.5 shrink-0 text-primary-strong" aria-hidden="true" />
              <span>{inlineMoment}</span>
              {modeBadge ? <span className="text-[10.5px] opacity-80">{modeBadge}</span> : null}
            </StudioButton>
            <span className="text-xs text-content-secondary">~</span>
            <StudioButton
              data-testid="unified-range-end-trigger"
              className={cn(clockChip, rangeInvalid ? 'border-destructive text-destructive' : 'border-primary/45 bg-accent/60 text-foreground', 'cursor-pointer hover:border-primary')}
              title="点击修改结束时间"
              aria-label="点击修改结束时间"
              onClick={() => openPickerFor('end')}
            >
              <span>{endInlineMoment}</span>
              {rangeSpanMinutes !== null && !rangeInvalid && <span className="text-[11px] text-content-secondary">({rangeSpanMinutes}分)</span>}
            </StudioButton>
          </>
        ) : (
          <>
            {step(-1, prevStepLabel, ChevronLeft)}
            <StudioButton
              data-testid="unified-time-picker-trigger"
              className={cn(
                clockChip,
                'cursor-pointer hover:border-primary hover:text-foreground',
                (!isCurrent || useTrueSolar || isOverseas) && 'border-primary/45 bg-accent/60 text-foreground',
              )}
              title={triggerTitle}
              aria-label="点击调整时间与口径"
              onClick={() => openPickerFor('start')}
            >
              <CalendarClock className="size-3.5 shrink-0 text-primary-strong" aria-hidden="true" />
              <span>{inlineMoment}</span>
              {modeBadge ? <span className="text-[10.5px] text-primary-strong">{modeBadge}</span> : null}
            </StudioButton>
            {step(1, nextStepLabel, ChevronRight)}
          </>
        )}
        {onRefreshCurrent ? (
          <StudioButton
            data-testid="unified-time-now-btn"
            className={cn(studioStepButton, !isCurrent && 'border-primary/45 bg-accent/60 text-primary-strong')}
            title={isCurrent ? '刷新此刻时间' : '回到此刻'}
            aria-label={isCurrent ? '刷新此刻时间' : '回到此刻'}
            onClick={handleResetToNow}
          >
            <RefreshCw className="size-3 shrink-0" aria-hidden="true" />
          </StudioButton>
        ) : null}
      </div>
    </div>
    {rangeInvalid && (
      <p className="mt-1 text-center text-[11px] font-medium text-destructive">{zoneMeta.error ?? endZoneMeta.error ?? '时段范围的结束时刻须晚于起始时刻，且区间不超过 2 小时'}</p>
    )}
    {pickerModal}
  </div>;
}
