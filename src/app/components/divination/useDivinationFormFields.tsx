import type { MethodFields } from './divination-fields';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, RefreshCw } from 'lucide-react';
import { Input } from '../../../components/ui/index';
import { toast } from '../../../components/ui/toast';
import { normalizeCoordinate } from '../../../core/date-coord-normalize';
import { loadGlobalRules, patchGlobalTimeRules } from '../../../web/web-settings';
import {
  OPEN_STUDIO_METHODS, buildDivinationPayload, toBeijingPartsFromDate, validateDivinationFormInput,
  type DivinationMethodState,
} from './divination-form-helpers';
import { UnifiedTimeBlock, type UnifiedTimeProps } from './divination-shared';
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
  const nowParts = useMemo(() => toBeijingPartsFromDate(liveNowDate), [liveNowDate]);
  const [timeMode, setTimeMode] = useState<TimeMode>(globalPrefs.time.defaultDivinationTimeMode);
  const [customDate, setCustomDate] = useState(nowParts.dateStr);
  const [customTime, setCustomTime] = useState(nowParts.timeStr);
  const [useTrueSolar, setUseTrueSolar] = useState(globalPrefs.time.defaultTimeStandard === 'true-solar');
  const [place, setPlace] = useState(() => ({
    name: globalPrefs.time.defaultPlaceDisplayName || '北京市 东城区',
    latitude: normalizeCoordinate(globalPrefs.time.defaultPlaceLatitude, 'latitude') ?? 39.9042,
    longitude: normalizeCoordinate(globalPrefs.time.defaultPlaceLongitude, 'longitude') ?? 116.416,
  }));
  const initialQuestion = typeof initialPayload.question === 'string' ? initialPayload.question : '';
  const [liveQuestion, setLiveQuestion] = useState(initialQuestion);
  const [formError, setFormError] = useState<string | null>(null);
  useEffect(() => {
    if (initialQuestion) setLiveQuestion((prev) => prev.trim() ? prev : initialQuestion);
  }, [initialQuestion]);

  const current = timeMode === 'current';
  const shownDate = current ? nowParts.dateStr : customDate;
  const shownTime = current ? nowParts.timeStr : customTime;
  const refresh = () => setLiveNowDate(new Date());
  function stepTime(delta: -1 | 1, unit: TimeStep) {
    const [year, month, day] = shownDate.split('-').map(Number);
    const [hour, minute] = shownTime.split(':').map(Number);
    const date = new Date(Date.UTC(year || nowParts.year, (month || nowParts.month) - 1,
      day || nowParts.day, hour || 0, minute || 0));
    adjustTime[unit](date, delta);
    const pad = (value: number) => String(value).padStart(2, '0');
    setTimeMode('custom');
    setCustomDate(`${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`);
    setCustomTime(`${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}`);
  }

  function renderUnifiedTime(fieldLabel = '起卦时间', actionLabel = '起卦', wrapped = true, stepUnit?: TimeStep, layout: 'inline' | 'sheet' = 'inline') {
    const control = <UnifiedTimeBlock
      {...{ fieldLabel, actionLabel, timeMode, customDate, customTime, useTrueSolar, stepUnit, layout }}
      nowDateStr={nowParts.dateStr} nowTimeStr={nowParts.timeStr} placeDisplayName={place.name}
      placeLongitude={place.longitude} onRefreshCurrent={refresh}
      onStepTime={stepUnit && ((delta) => stepTime(delta, stepUnit))} onChangeTimeMode={setTimeMode} onChangeCustomDate={setCustomDate} onChangeCustomTime={setCustomTime}
      onChangeUseTrueSolar={(checked) => {
        setUseTrueSolar(checked);
        void saveTimeRules({ defaultTimeStandard: checked ? 'true-solar' : 'beijing' });
      }}
      onChangePlace={(name, longitude, latitude) => {
        setPlace((previous) => ({ name, longitude, latitude: typeof latitude === 'number' ? latitude : previous.latitude }));
        void saveTimeRules({
          defaultPlaceDisplayName: name, defaultPlaceLongitude: longitude,
          ...(typeof latitude === 'number' && { defaultPlaceLatitude: latitude }),
        });
      }} />;
    return wrapped ? <div className="ritual-time-wrap w-full">{control}</div> : control;
  }

  function renderCompactTimeStepper(unit: TimeStep = 'shichen') {
    const arrow = (delta: -1 | 1) => {
      const Icon = delta < 0 ? ChevronLeft : ChevronRight;
      return <StudioButton className="size-8 shrink-0 rounded-full border border-border bg-card p-0 text-content-secondary hover:border-primary-strong hover:text-primary-strong" aria-label={delta < 0 ? '上一档时间' : '下一档时间'}
        onClick={() => stepTime(delta, unit)}><Icon className="size-3.5" aria-hidden="true" /></StudioButton>;
    };
    return <div className="live-chart-compact-stepper inline-flex min-w-0 items-center gap-1">
      {arrow(-1)}
      <StudioButton className="inline-flex h-8 min-h-8 min-w-0 items-center gap-1 truncate rounded-[8px] border border-border bg-muted px-2 text-xs font-medium text-content-secondary tabular-nums hover:border-primary-strong hover:text-primary-strong" title={current ? '刷新此刻' : '切回此刻'}
        onClick={() => { setTimeMode('current'); refresh(); }}>
        <span className="truncate">{shownDate.slice(5)} {shownTime}</span>
        <RefreshCw className="size-2.5 shrink-0 opacity-70" aria-hidden="true" />
      </StudioButton>
      {arrow(1)}
    </div>;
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
      {button(nowParts.year, <span>今年<span className="max-[680px]:hidden">({nowParts.year})</span></span>)}
    </div>;
  }

  const { latitude: placeLatitude, longitude: placeLongitude } = place;
  const time = useMemo(() => ({
    nowYear: nowParts.year, timeMode, customDate, customTime, liveNowDate, useTrueSolar, placeLatitude, placeLongitude,
  }), [nowParts.year, timeMode, customDate, customTime, liveNowDate, useTrueSolar, placeLatitude, placeLongitude]);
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
  const buildPayload = useCallback(() => buildDivinationPayload(snapshot), [snapshot]);
  useEffect(() => { onChange?.(buildPayload()); }, [buildPayload, onChange]);
  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    const error = validateDivinationFormInput(snapshot);
    setFormError(error);
    if (!error) onSubmit?.(buildPayload());
  };
  return { buildPayload, handleSubmit, onOpenConnect, showSubmit: Boolean(showSubmitButton && onSubmit) };
}
