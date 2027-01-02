import type { MethodFields } from './divination-fields';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CalendarClock, ChevronLeft, ChevronRight, RefreshCw } from 'lucide-react';
import { Input } from '../../../components/ui/index';
import { divinationTimeError, validateDivinationRangeWindow } from './divination-form-validation';
import { cn } from '../../../lib/utils';
import { toast } from '../../../components/ui/toast';
import { normalizeCoordinate } from '../../../core/date-coord-normalize';
import {
  formatUtcOffsetTag, shiftZonedClock,
  isOverseasZone,
  resolveGlobalZoneOffset,
  resolveGlobalZoneOffsetAtDate,
  toWallClockPartsFromDate,
} from '../../../web/global-time';
import { loadGlobalRules, patchGlobalTimeRules } from '../../../web/web-settings';
import {
  OPEN_STUDIO_METHODS, buildDivinationPayload, validateDivinationFormInput,
  type DivinationMethodState,
} from './divination-form-helpers';
import { UnifiedDateTimeModal, UnifiedTimeBlock, type UnifiedTimeProps } from './divination-shared';
import type { TrueSolarPlaceChangeMeta } from './UnifiedDateTimeModal';
import type { DivinationFormPanelProps } from './DivinationFormPanel';
import { StudioButton } from './StudioButton';
import { ritualMiniBtnClass } from './studio-classes';

export type DivinationFormOptions = Omit<DivinationFormPanelProps, 'method'>;
type TimeStep = NonNullable<UnifiedTimeProps['stepUnit']>;
type TimeMode = UnifiedTimeProps['timeMode'];

export function useMethodFields<Method extends keyof MethodFields>(method: Method, initial: () => MethodFields[Method]) {
  const [state, setState] = useState(() => ({ method, ...initial() }));
  const patch = useCallback((values: Partial<MethodFields[Method]>) => setState((previous) => ({ ...previous, ...values })), []);
  function field<Key extends keyof MethodFields[Method]>(key: Key) {
    return (value: MethodFields[Method][Key]) => setState((previous) =>
      Object.is(previous[key], value) ? previous : { ...previous, [key]: value });
  }
  return { state, patch, field };
}

async function saveTimeRules(patch: Parameters<typeof patchGlobalTimeRules>[0]) {
  try { await patchGlobalTimeRules(patch); }
  catch { toast.error('排盘时间设置未保存，请检查浏览器存储。'); }
}

const adjustTime: Record<TimeStep, (date: Date, delta: number) => number> = {
  shichen: (date, delta) => date.setUTCHours(date.getUTCHours() + delta * 2),
  day: (date, delta) => date.setUTCDate(date.getUTCDate() + delta),
  month: (date, delta) => date.setUTCMonth(date.getUTCMonth() + delta),
  year: (date, delta) => date.setUTCFullYear(date.getUTCFullYear() + delta),
};

export function useDivinationFormFields({ initialPayload = {} }: DivinationFormOptions) {
  const [globalPrefs] = useState(loadGlobalRules);
  const [liveNowDate, setLiveNowDate] = useState(() => new Date());
  const [timeMode, setTimeMode] = useState<TimeMode>(globalPrefs.time.defaultDivinationTimeMode);
  const [place, setPlace] = useState(() => ({
    name: globalPrefs.time.defaultPlaceDisplayName || '北京市 东城区',
    latitude: normalizeCoordinate(globalPrefs.time.defaultPlaceLatitude, 'latitude') ?? 39.9042,
    longitude: normalizeCoordinate(globalPrefs.time.defaultPlaceLongitude, 'longitude') ?? 116.416,
    timezone: globalPrefs.time.defaultPlaceTimezone ?? 8,
    timeZoneId: globalPrefs.time.defaultPlaceTimeZoneId ?? '',
    region: globalPrefs.time.defaultTimeRegion ?? 'domestic',
  }));
  const liveOffset = useMemo(
    () => resolveGlobalZoneOffsetAtDate(liveNowDate, { timeZoneId: place.timeZoneId, timezone: place.timezone }),
    [liveNowDate, place.timeZoneId, place.timezone],
  );
  const nowParts = useMemo(() => toWallClockPartsFromDate(liveNowDate, liveOffset), [liveNowDate, liveOffset]);
  const [customDate, setCustomDate] = useState(nowParts.dateStr);
  const [customTime, setCustomTime] = useState(nowParts.timeStr);
  const [initialEnd] = useState(() => shiftZonedClock(nowParts.dateStr, nowParts.timeStr, 60, { ...place, timezone: liveOffset }));
  const [rangeEndDate, setRangeEndDate] = useState(initialEnd.date);
  const [rangeEndTime, setRangeEndTime] = useState(initialEnd.time);
  const [rangeEndOffset, setRangeEndOffset] = useState<number | undefined>(initialEnd.offset);
  const [useTrueSolar, setUseTrueSolar] = useState(globalPrefs.time.defaultTimeStandard === 'true-solar');
  const initialQuestion = typeof initialPayload.question === 'string' ? initialPayload.question : '';
  const [liveQuestion, setLiveQuestion] = useState(initialQuestion);
  const [formError, setFormError] = useState<string | null>(null);
  const [mobilePickerOpen, setMobilePickerOpen] = useState(false);
  useEffect(() => {
    if (initialQuestion) setLiveQuestion((prev) => prev.trim() ? prev : initialQuestion);
  }, [initialQuestion]);

  const current = timeMode === 'current';
  const shownDate = current ? nowParts.dateStr : customDate;
  const shownTime = current ? nowParts.timeStr : customTime;
  const refresh = () => setLiveNowDate(new Date());
  const handleChangeTimeMode = useCallback((nextMode: TimeMode) => {
    setFormError(null);
    if (nextMode === 'range') {
      const startD = timeMode === 'current' ? nowParts.dateStr : customDate;
      const startT = timeMode === 'current' ? nowParts.timeStr : customTime;
      if (timeMode === 'current') {
        setCustomDate(startD);
        setCustomTime(startT);
      }
      const zone = { ...place, timezone: current ? liveOffset : place.timezone, rangeEndOffset };
      if (validateDivinationRangeWindow(startD, startT, rangeEndDate, rangeEndTime, zone)) {
        const nextEnd = shiftZonedClock(startD, startT, 60, zone);
        setRangeEndDate(nextEnd.date);
        setRangeEndTime(nextEnd.time);
        setRangeEndOffset(nextEnd.offset);
      }
    }
    setTimeMode(nextMode);
  }, [timeMode, nowParts.dateStr, nowParts.timeStr, customDate, customTime, rangeEndDate, rangeEndTime, rangeEndOffset, place, current, liveOffset]);

  const handleSelectCustomMoment = useCallback((nextDate: string, nextTime: string) => {
    setFormError(null);
    setCustomDate(nextDate);
    setCustomTime(nextTime);
    setTimeMode('custom');
  }, []);

  const handleSelectRangeWindow = useCallback((startDate: string, startTime: string, endDate: string, endTime: string) => {
    setFormError(null);
    setCustomDate(startDate);
    setCustomTime(startTime);
    setRangeEndDate(endDate);
    setRangeEndTime(endTime);
    setTimeMode('range');
  }, []);

  const handleChangePlace = useCallback((
    name: string,
    longitude: number,
    latitude?: number,
    zone?: TrueSolarPlaceChangeMeta,
  ) => {
    setPlace((previous) => {
      const nextTimezone = zone?.timezone ?? previous.timezone;
      const nextTimeZoneId = zone?.timeZoneId !== undefined ? zone.timeZoneId : previous.timeZoneId;
      const nextOverseas = zone?.isOverseas ?? isOverseasZone({ timezone: nextTimezone, timeZoneId: nextTimeZoneId });
      void saveTimeRules({
        defaultPlaceDisplayName: name,
        defaultPlaceLongitude: longitude,
        ...(typeof latitude === 'number' && { defaultPlaceLatitude: latitude }),
        defaultPlaceTimezone: nextTimezone,
        defaultPlaceTimeZoneId: nextTimeZoneId,
        defaultTimeRegion: nextOverseas ? 'overseas' : 'domestic',
      });
      return {
        name,
        longitude,
        latitude: typeof latitude === 'number' ? latitude : previous.latitude,
        timezone: nextTimezone,
        timeZoneId: nextTimeZoneId,
        region: nextOverseas ? 'overseas' : 'domestic',
      };
    });
  }, []);

  const handleChangeUseTrueSolar = useCallback((checked: boolean) => {
    setUseTrueSolar(checked);
    void saveTimeRules({ defaultTimeStandard: checked ? 'true-solar' : 'beijing' });
  }, []);

  function stepTime(delta: -1 | 1, unit: TimeStep) {
    const [year, month, day] = shownDate.split('-').map(Number);
    const [hour, minute] = shownTime.split(':').map(Number);
    const date = new Date(Date.UTC(year || nowParts.year, (month || nowParts.month) - 1,
      day || nowParts.day, hour || 0, minute || 0));
    adjustTime[unit](date, delta);
    const p2 = (value: number) => String(value).padStart(2, '0');
    setTimeMode('custom');
    setCustomDate(`${date.getUTCFullYear()}-${p2(date.getUTCMonth() + 1)}-${p2(date.getUTCDate())}`);
    setCustomTime(`${p2(date.getUTCHours())}:${p2(date.getUTCMinutes())}`);
  }

  const sharedModalProps = {
    useTrueSolar,
    rangeEndOffset, onChangeRangeEndOffset: setRangeEndOffset,
    placeDisplayName: place.name,
    placeLongitude: place.longitude,
    placeLatitude: place.latitude,
    placeTimezone: place.timezone,
    placeTimeZoneId: place.timeZoneId,
    placeRegion: place.region,
    onRefreshCurrent: refresh,
    onChangeTimeMode: handleChangeTimeMode,
    onChangeRangeEndDate: (next: string) => { setFormError(null); setRangeEndDate(next); },
    onChangeRangeEndTime: (next: string) => { setFormError(null); setRangeEndTime(next); },
    onSelectCustomMoment: handleSelectCustomMoment,
    onSelectRangeWindow: handleSelectRangeWindow,
    onChangeUseTrueSolar: handleChangeUseTrueSolar,
    onChangePlace: handleChangePlace,
  };

  function renderUnifiedTime(fieldLabel = '起卦时间', actionLabel = '起卦', wrapped = true, stepUnit?: TimeStep, layout: 'inline' | 'sheet' = 'inline', supportRange = false) {
    const control = <UnifiedTimeBlock
      {...{ fieldLabel, actionLabel, supportRange, timeMode, customDate, customTime, rangeEndDate, rangeEndTime, stepUnit, layout }}
      nowDateStr={nowParts.dateStr} nowTimeStr={nowParts.timeStr}
      onStepTime={stepUnit && ((delta) => stepTime(delta, stepUnit))}
      {...sharedModalProps} />;
    return wrapped ? <div className="ritual-time-wrap w-full">{control}</div> : control;
  }

  function renderCompactTimeStepper(unit: TimeStep = 'shichen', supportRange = false) {
    const isRange = supportRange && timeMode === 'range';
    const sameYear = shownDate.slice(0, 4) === nowParts.dateStr.slice(0, 4);
    const activeZoneMeta = resolveGlobalZoneOffset(shownDate, shownTime, { timeZoneId: place.timeZoneId, timezone: place.timezone }, place.timezone);
    const overseas = place.region === 'overseas' || isOverseasZone({ timezone: activeZoneMeta.offsetHours, timeZoneId: place.timeZoneId });
    const compactMoment = isRange
      ? `${shownTime}~${rangeEndTime}`
      : (sameYear ? `${shownDate.slice(5)} ${shownTime}` : `${shownDate} ${shownTime}`);
    const arrow = (delta: -1 | 1) => {
      const Icon = delta < 0 ? ChevronLeft : ChevronRight;
      return <StudioButton className="size-8 shrink-0 rounded-full border border-border bg-card p-0 text-content-secondary hover:border-primary-strong hover:text-primary-strong" aria-label={delta < 0 ? '上一档时间' : '下一档时间'}
        onClick={() => stepTime(delta, unit)}><Icon className="size-3.5" aria-hidden="true" /></StudioButton>;
    };
    return <>
      <div className="live-chart-compact-stepper inline-flex min-w-0 items-center gap-1">
        {arrow(-1)}
        <StudioButton
          data-testid="mobile-time-picker-trigger"
          className={cn(
            'inline-flex h-8 min-h-8 min-w-0 cursor-pointer items-center gap-1 truncate rounded-[8px] border border-border bg-muted px-2 text-xs font-medium text-content-secondary tabular-nums hover:border-primary-strong hover:text-foreground',
            !current && 'border-primary/45 bg-accent/60 text-foreground',
          )}
          title="点击修改日期时间与时区"
          aria-label="点击修改日期时间"
          onClick={() => setMobilePickerOpen(true)}
        >
          <CalendarClock className="size-3 shrink-0 text-primary-strong" aria-hidden="true" />
          <span className="truncate">{compactMoment}</span>
          {overseas ? <span className="shrink-0 text-[10px] opacity-80">{formatUtcOffsetTag(activeZoneMeta.offsetHours)}</span> : null}
        </StudioButton>
        {arrow(1)}
        {!current ? (
          <StudioButton
            data-testid="mobile-time-now-btn"
            className="size-8 shrink-0 rounded-full border border-primary/45 bg-accent/60 p-0 text-primary-strong hover:border-primary-strong"
            title="回到此刻"
            aria-label="回到此刻"
            onClick={() => { setTimeMode('current'); refresh(); }}
          >
            <RefreshCw className="size-3" aria-hidden="true" />
          </StudioButton>
        ) : null}
      </div>
      <UnifiedDateTimeModal
        open={mobilePickerOpen}
        onClose={() => setMobilePickerOpen(false)}
        actionLabel="排盘"
        isRange={isRange}
        supportRange={supportRange}
        pickerTarget="start"
        activeDate={shownDate}
        activeTime={shownTime}
        endDate={rangeEndDate}
        endTime={rangeEndTime}
        props={sharedModalProps}
      />
    </>;
  }

  function renderInlineYearStepper(value: string, min: number, max: number, onChangeYear: (next: string) => void, variant: 'inline' | 'sheet' = 'inline') {
    const parsed = Number.parseInt(value, 10);
    const year = Number.isFinite(parsed) ? parsed : nowParts.year;
    if (variant === 'sheet') {
      const stepBtn = (next: number, label: string) =>
        <StudioButton className="inline-grid h-9 min-h-9 w-10 place-items-center rounded-lg border border-border bg-card text-xs font-semibold text-foreground hover:border-primary-strong"
          onClick={() => onChangeYear(String(next))}>{label}</StudioButton>;
      return <div className="live-chart-year-sheet grid grid-cols-[40px_minmax(0,1fr)_40px_auto] items-center gap-1.5">
        {stepBtn(Math.max(min, year - 1), '-1')}
        <Input type="text" inputMode="numeric" aria-label="起局年份" className="workspace-ui-control h-9 min-h-9 w-full text-center font-bold tabular-nums"
          value={value} placeholder={String(nowParts.year)}
          onChange={(event) => onChangeYear(event.target.value.replace(/[^\d-]/g, '').slice(0, 5))} />
        {stepBtn(Math.min(max, year + 1), '+1')}
        <StudioButton className="inline-flex h-9 min-h-9 items-center justify-center rounded-lg border border-border bg-card px-3 text-xs font-semibold whitespace-nowrap text-content-secondary hover:border-primary-strong hover:text-primary-strong"
          onClick={() => onChangeYear(String(nowParts.year))}>今年</StudioButton>
      </div>;
    }
    const button = (next: number, label: React.ReactNode) =>
      <StudioButton className={`${ritualMiniBtnClass} h-9 min-h-9 px-2.5`} onClick={() => onChangeYear(String(next))}>{label}</StudioButton>;
    return <div className="live-chart-year-inline inline-flex flex-wrap items-center gap-1.5">
      {button(Math.max(min, year - 1), '-1')}
      <Input type="text" inputMode="numeric" aria-label="起局年份" className="workspace-ui-control w-20 text-center font-bold tabular-nums"
        value={value} placeholder={String(nowParts.year)}
        onChange={(event) => onChangeYear(event.target.value.replace(/[^\d-]/g, '').slice(0, 5))} />
      {button(Math.min(max, year + 1), '+1')}
      {button(nowParts.year, <span>今年<span className="max-[679px]:hidden">({nowParts.year})</span></span>)}
    </div>;
  }

  const { latitude: placeLatitude, longitude: placeLongitude, timezone: placeTimezone, timeZoneId: placeTimeZoneId } = place;
  const time = useMemo(() => ({
    nowYear: nowParts.year, timeMode, customDate, customTime, rangeEndDate, rangeEndTime, rangeEndOffset, liveNowDate, useTrueSolar, placeLatitude, placeLongitude, placeTimezone, placeTimeZoneId,
  }), [nowParts.year, timeMode, customDate, customTime, rangeEndDate, rangeEndTime, rangeEndOffset, liveNowDate, useTrueSolar, placeLatitude, placeLongitude, placeTimezone, placeTimeZoneId]);
  return {
    globalPrefs, nowParts, liveQuestion, setLiveQuestion, formError, setFormError,
    renderUnifiedTime, renderCompactTimeStepper, renderInlineYearStepper, time,
  };
}

export function useDivinationSubmission(fields: ReturnType<typeof useDivinationFormFields>,
  { onChange, onSubmit, showSubmitButton, onOpenConnect }: DivinationFormOptions, methodState: DivinationMethodState) {
  const { liveQuestion, time, setFormError } = fields;
  const question = OPEN_STUDIO_METHODS.has(methodState.method) ? liveQuestion : undefined;
  const snapshot = useMemo(() => ({ ...time, ...methodState, question }), [time, methodState, question]);
  const clockError = useMemo(() => divinationTimeError(snapshot), [snapshot]);
  const buildPayload = useCallback(() => clockError ? { clockError } : buildDivinationPayload(snapshot), [snapshot, clockError]);
  useEffect(() => {
    if (!clockError) {
      onChange?.(buildPayload());
      return;
    }
    setFormError(clockError);
    return () => setFormError(previous => previous === clockError ? null : previous);
  }, [buildPayload, onChange, clockError, setFormError]);
  const submittingRef = useRef(false);
  const submitCooldownRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clearSubmitCooldown = useCallback(() => {
    if (submitCooldownRef.current !== null) {
      clearTimeout(submitCooldownRef.current);
      submitCooldownRef.current = null;
    }
    submittingRef.current = false;
  }, []);
  useEffect(() => clearSubmitCooldown, [clearSubmitCooldown, snapshot]);
  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (submittingRef.current) return;
    const error = validateDivinationFormInput(snapshot);
    setFormError(error);
    if (error || !onSubmit) return;
    submittingRef.current = true;
    try {
      const outcome = onSubmit(buildPayload()) as unknown;
      if (outcome && typeof (outcome as PromiseLike<unknown>).then === 'function') {
        void Promise.resolve(outcome).finally(clearSubmitCooldown);
      } else {
        submitCooldownRef.current = setTimeout(clearSubmitCooldown, 400);
      }
    } catch (submitError) {
      clearSubmitCooldown();
      throw submitError;
    }
  };
  return { buildPayload, handleSubmit, onOpenConnect, showSubmit: Boolean(showSubmitButton && onSubmit) };
}
