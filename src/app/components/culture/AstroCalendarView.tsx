import calendarTabsData from './astronomy-calendar-tabs.json';
import { CalendarFacts, type CalendarFact } from './CalendarFacts';
import { normalizeCoordinate } from '../../../core/date-coord-normalize';
import { formatBeijingDateTime } from '../../../systems/shared/fixed-offset-time';
import { formatPhaseAngle, PHASE_TIME_NOTE } from '../../../systems/astronomy/moon-phase-constants';
import { CalendarClock } from 'lucide-react';
import { DateTimePickerModal } from '../../../components/ui/DateTimePickerModal';
import { formatUtcOffsetTag, isOverseasZone, resolveGlobalZoneOffset } from '../../../web/global-time';
import { openUnifiedPlacePicker } from '../divination/UnifiedDateTimeModal';
import { WorkspaceSkeleton } from '../WorkspaceSkeleton';
import type { CalendarToolTabId } from './culture-types';
import type { CalendarData, SolarIlluminationResult } from './astro-calendar-types';
import type { CalendarDraft, CalendarResult } from './astro-calendar-draft';
import { saveCalendarPlaceMemory } from './astro-calendar-place-store';
import { conversionDraft, type ObservationPlace } from './astro-calendar-payload';

const CALENDAR_TABS = calendarTabsData as readonly { id: CalendarToolTabId; label: string; desc: string }[];

function formatReadableIso(raw: unknown, mode: 'beijing' | 'utc' | 'local' = 'local'): string {
  const s = typeof raw === 'string' ? raw.trim() : '';
  if (!s) return '—';
  if (mode === 'beijing' || (mode === 'local' && s.endsWith('Z'))) {
    const ms = Date.parse(s);
    if (Number.isFinite(ms)) return formatBeijingDateTime(new Date(ms));
  }
  return s.replace('T', ' ').replace(/\.\d+Z$/, '').replace(/Z$/, '');
}

export function solarIlluminationFacts(result: SolarIlluminationResult) {
  const status = result.sunriseSunset.status === '全天高于阈值' ? '极昼'
    : result.sunriseSunset.status === '全天低于阈值' ? '极夜'
    : result.daylight ? '昼间' : '夜间';
  const localTime = (event: { localDateTime: string; timezone: number }) =>
    `${formatReadableIso(event.localDateTime)}（UTC${event.timezone >= 0 ? '+' : ''}${event.timezone}）`;
  const crossings = [
    [result.sunriseSunset, '日出', '日落'],
    [result.civilTwilight, '民用曙光', '民用暮光'],
    [result.nauticalTwilight, '航海曙光', '航海暮光'],
    [result.astronomicalTwilight, '天文曙光', '天文暮光'],
  ] as const;
  return [
    { label: '昼夜', values: [status] },
    { label: '太阳高度角 / 方位角', values: [
      `${result.sun.geometricAltitudeDegrees.toFixed(2)}° / ${result.sun.azimuthDegrees.toFixed(2)}°`,
    ] },
    ...crossings.map(([group, rise, set]) => ({
      label: group.name,
      values: group.crossings.length
        ? group.crossings.map((event) => `${event.direction === '上行' ? rise : set} ${localTime(event)}`)
        : [group.status],
    })),
    { label: '视太阳正午', values: result.apparentSolarNoons.length ? result.apparentSolarNoons.map(localTime) : ['无'] },
  ];
}

interface AstroCalendarViewProps {
  draft: CalendarDraft;
  status: CalendarResult;
  timePickerOpen: boolean;
  setTimePickerOpen: (open: boolean) => void;
  updateDraft: (patch: Partial<CalendarDraft>) => void;
  runCalculation: (input?: CalendarDraft) => Promise<void>;
}

export function renderAstroCalendarView({
  draft, status, timePickerOpen, setTimePickerOpen, updateDraft, runCalculation,
}: AstroCalendarViewProps) {
  const { kind, date, year, time, place, offset } = draft;
  const conversion = draft.conversion ?? conversionDraft(date);
  const { displayName: placeDisplay, longitude: placeLon, timeZoneId } = place;
  const activeZoneOffset = resolveGlobalZoneOffset(date, time, { timeZoneId, timezone: place.timezone }, offset ?? place.timezone).offsetHours;
  const overseasPlace = isOverseasZone({ timezone: activeZoneOffset, timeZoneId });
  const calculateButton = <button type="button" className="workspace-ui-button is-primary"
    onClick={() => void runCalculation()}>立即换算</button>;

  const renderResult = () => {
    const { loading, error, data: resultData } = status;
    if (loading) return <WorkspaceSkeleton variant="calendar" />;
    if (error) return <div role="alert" className="workspace-ui-form-error">{error}</div>;
    if (!resultData) return '暂无历法数据。';
    if (resultData.kind === 'solar-term') {
      return <div className="culture-grid-list is-solar-terms">
        {resultData.terms?.map(({ name, isJie, utcDateTime, targetLongitudeDegrees, calendarWarning }) => (
          <div key={`${name}-${utcDateTime}`}>
            <span>{isJie ? '十二节 · 换月令' : '十二中气'} · 黄经{targetLongitudeDegrees}°</span>
            <strong>{name}</strong>
            <p>{`北京时间 ${formatReadableIso(utcDateTime, 'beijing')}`}</p>
            {calendarWarning && <p>{calendarWarning}</p>}
          </div>
        ))}
      </div>;
    }
    return <CalendarFacts rows={astroFactRows(resultData, placeDisplay, placeLon)} />;
  };

  return <section className="almanac-astro-panel grid gap-[12px]">
    <div className="culture-tools-tabbar">
      <div className="workspace-ui-tabs">
        {CALENDAR_TABS.map((tab) => (
          <button key={tab.id} type="button" title={tab.desc}
            className={`workspace-ui-tab${kind === tab.id ? ' is-active' : ''}`}
            onClick={() => void runCalculation({ ...draft, kind: tab.id })}>
            {tab.label}
          </button>
        ))}
      </div>
    </div>

    {kind === 'lunar-conversion' ? (
      <div className="grid gap-2">
        <div className="flex flex-wrap items-end gap-2">
          <label className="workspace-ui-field">
            <span>输入历法</span>
            <select className="workspace-ui-control" value={conversion.from}
              onChange={event => {
                const from = event.target.value === 'lunar' ? 'lunar' : 'solar';
                const pair = status.data?.kind === 'lunar-conversion' && status.data.status === 'agree' ? status.data.model : null;
                const value = pair?.[from];
                updateDraft({ conversion: value && pair ? { from, year: String(value.year), month: String(value.month),
                  day: String(value.day), leapMonth: from === 'lunar' && pair.lunar.leapMonth } : { ...conversion, from, leapMonth: false } });
              }}>
              <option value="solar">公历</option>
              <option value="lunar">农历</option>
            </select>
          </label>
          {([['year', '年', 4], ['month', '月', 2], ['day', '日', 2]] as const).map(([key, label, length]) => (
            <label key={key} className={`workspace-ui-field ${key === 'year' ? 'w-20' : 'w-14'}`}>
              <span>{label}</span>
              <input type="text" inputMode="numeric" className="workspace-ui-control" value={conversion[key]}
                onChange={event => updateDraft({ conversion: { ...conversion, [key]: event.target.value.replace(/[^0-9]/g, '').slice(0, length) } })}
                onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); void runCalculation(); } }} />
            </label>
          ))}
          {conversion.from === 'lunar' && <label className="flex items-center gap-1 self-center text-sm">
            <input type="checkbox" checked={conversion.leapMonth}
              onChange={event => updateDraft({ conversion: { ...conversion, leapMonth: event.target.checked } })} />闰月
          </label>}
          {calculateButton}
        </div>
        <p className="text-xs text-muted-foreground">按东八区历日换算，范围为公历 1901 至 2100 年。</p>
      </div>
    ) : kind === 'solar-term' ? (
      <div className="almanac-astro-year-row flex flex-wrap items-end gap-[10px]">
        <label className="workspace-ui-field">
          <span>公历年份（1900–2199）</span>
          <input type="text" className="workspace-ui-control" placeholder="输入四位公历年份" value={year}
            onChange={(event) => updateDraft({ year: event.target.value.replace(/[^0-9]/g, '').slice(0, 4) })}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                void runCalculation();
              }
            }} />
        </label>
        {calculateButton}
      </div>
    ) : (
      <div className="almanac-astro-year-row flex flex-wrap items-end gap-[10px]">
        <div className="workspace-ui-field min-w-[260px] flex-1">
          <span>时刻与观测时区</span>
          <button
            type="button"
            className="workspace-ui-control address-trigger"
            onClick={() => setTimePickerOpen(true)}
          >
            <span className="inline-flex min-w-0 items-center gap-1.5 truncate tabular-nums">
              <CalendarClock className="size-3.5 shrink-0 text-primary-strong" aria-hidden="true" />
              <span className="truncate">{`${date} ${time} · ${placeDisplay} (${formatUtcOffsetTag(activeZoneOffset)})`}</span>
            </span>
            <span className="address-trigger-arrow">调整</span>
          </button>
        </div>
        {calculateButton}
        <DateTimePickerModal
          open={timePickerOpen}
          title={`选择历法时刻（${overseasPlace ? formatUtcOffsetTag(activeZoneOffset) : '北京时间'}）`}
          date={date}
          time={time}
          globalLocation={{
            region: overseasPlace ? 'overseas' : 'domestic',
            placeDisplayName: placeDisplay,
            placeLongitude: placeLon,
            placeLatitude: place.latitude,
            placeTimezone: activeZoneOffset,
            placeTimeZoneId: timeZoneId ?? '',
            useTrueSolar: false,
            showTrueSolarToggle: false,
            onChange: () => {},
            onOpenPlacePicker: (region, current, apply) => {
              openUnifiedPlacePicker(region, current.placeDisplayName, (picked) => {
                apply({
                  region: picked.isOverseas ? 'overseas' : 'domestic',
                  placeDisplayName: picked.displayName,
                  placeLongitude: picked.longitude,
                  placeLatitude: picked.latitude ?? current.placeLatitude,
                  placeTimezone: picked.timezone,
                  placeTimeZoneId: picked.timeZoneId,
                  useTrueSolar: false,
                });
              });
            },
          }}
          onCancel={() => setTimePickerOpen(false)}
          onConfirm={(nextDate, nextTime, nextLoc) => {
            setTimePickerOpen(false);
            if (!nextLoc) {
              void runCalculation({ ...draft, date: nextDate, time: nextTime });
              return;
            }
            const nextPlace: ObservationPlace = {
              displayName: nextLoc.placeDisplayName,
              longitude: normalizeCoordinate(nextLoc.placeLongitude, 'longitude') ?? placeLon,
              latitude: normalizeCoordinate(nextLoc.placeLatitude, 'latitude') ?? place.latitude,
              timezone: nextLoc.placeTimezone,
              ...(nextLoc.placeTimeZoneId ? { timeZoneId: nextLoc.placeTimeZoneId } : {}),
            };
            saveCalendarPlaceMemory(nextPlace);
            void runCalculation({
              ...draft,
              date: nextDate,
              time: nextTime,
              place: nextPlace,
              offset: nextLoc.placeTimezone,
            });
          }}
        />
      </div>
    )}

    <div>{renderResult()}</div>
  </section>;
}

const fixed = (number: unknown, digits: number) => typeof number === 'number' ? number.toFixed(digits) : '—';

function astroFactRows(result: Exclude<CalendarData['result'], { kind: 'solar-term' }>, place: string, longitude: number): CalendarFact[] {
  switch (result.kind) {
    case 'lunar-conversion':
      return [['排盘历表', result.modelText], ['香港天文台', result.observatoryText], ['核对说明', result.note]];
    case 'moon-phase': {
      const fraction = typeof result.illuminationFraction === 'number' ? result.illuminationFraction * 100 : undefined;
      return [
        ['当前八相月相', `${result.eightPhaseName ?? ''}（照明率 ${fixed(fraction, 1)}%）`],
        ['真实月龄', `${fixed(result.trueMoonAgeDays, 4)} 天（从上一朔起算）`],
        ['日月黄经差 / 球面角距', `${formatPhaseAngle(result.phaseAngleDegrees)}° / ${fixed(result.elongationDegrees, 2)}°`],
        ['本次朔望月', `${fixed(result.lunation?.lengthDays, 4)} 天 · 下一朔为北京时间 ${formatReadableIso(result.lunation?.nextNewMoonUtcDateTime, 'beijing')}`],
        ['时间精度', PHASE_TIME_NOTE],
        ...(result.currentPrincipalPhase ? [['当前交界', result.currentPrincipalPhase.name] as CalendarFact] : []),
        ...([['上一朔望弦', result.previousPrincipalPhase], ['下一朔望弦', result.nextPrincipalPhase]] as const).map(([label, phase]): CalendarFact => [
          label, `${phase?.name ?? '—'} · 北京时间 ${formatReadableIso(phase?.utcDateTime, 'beijing')}`,
        ]),
      ];
    }
    case 'true-solar': {
      const zone = [result.timeZoneId, formatUtcOffsetTag(result.timezone)].filter(Boolean).join(' · ');
      const { longitudeCorrectionMinutes = 0, equationOfTimeMinutes = 0, totalCorrectionMinutes = 0 } = result.correction ?? {};
      return [
        ['当地民用时间', `${formatReadableIso(result.localDateTime)}（${zone}）`],
        ['同一瞬时（UTC）', formatReadableIso(result.utcDateTime, 'utc')],
        ['真太阳时结果', `${formatReadableIso(result.trueSolarDateTime)}（${place} · ${result.dayChangeLabel} · ${result.shichenName}）`],
        ['经度平太阳时差', `${longitudeCorrectionMinutes.toFixed(3)} 分钟（${result.correction?.longitude ?? longitude}°）`],
        ['均时差与总修正', `总修正 ${totalCorrectionMinutes.toFixed(3)} 分钟（均时差 ${equationOfTimeMinutes.toFixed(3)} 分钟）`],
      ];
    }
    case 'time-scales': {
      const tzLabel = 'timeZoneId' in result && result.timeZoneId
        ? result.timeZoneId
        : 'timezone' in result && typeof result.timezone === 'number'
          ? formatUtcOffsetTag(result.timezone)
          : '东八区';
      return [
        ['当地民用时刻', `${formatReadableIso(result.localDateTime)}（${tzLabel}）`],
        ['世界标准时（UTC）', formatReadableIso(result.utcDateTime, 'utc')],
        ['JD_UTC', fixed(result.julianDayUtc, 8)],
        ['近似 JD_UT1', fixed(result.approximateJulianDayUt1, 8)],
        ['地球时 JD_TT', fixed(result.approximateJulianDayTt, 8)],
        ['ΔT（TT−UT1）', `${fixed(result.deltaTSeconds, result.deltaTDisplayDigits)} 秒`],
        ...(result.ttMinusUtcSeconds == null ? [] : [
          ['TT−UTC', `${result.ttMinusUtcSeconds} 秒`] as CalendarFact,
          ['UT1−UTC 估计', `${fixed(result.estimatedDut1Seconds, 4)} 秒`] as CalendarFact,
        ]),
        ['换算依据', result.timeBasis],
      ];
    }
    case 'solar-illumination':
      return solarIlluminationFacts(result).map(({ label, values }) => [label, values]);
    default:
      return [];
  }
}
