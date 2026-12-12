import calendarTabsData from './astronomy-calendar-tabs.json';
import { CalendarFacts, type CalendarFact } from './CalendarFacts';
import { normalizeCoordinate } from '../../../core/date-coord-normalize';
import { formatBeijingDateTime } from '../../../systems/shared/fixed-offset-time';
import { CalendarClock } from 'lucide-react';
import { DateTimePickerModal } from '../../../components/ui/DateTimePickerModal';
import { formatUtcOffsetTag, isOverseasZone, resolveGlobalZoneOffset } from '../../../web/global-time';
import { openUnifiedPlacePicker } from '../divination/UnifiedDateTimeModal';
import { WorkspaceSkeleton } from '../WorkspaceSkeleton';
import type { CalendarToolTabId } from './culture-types';
import type { CalendarData, SolarIlluminationResult } from './astro-calendar-types';
import type { CalendarDraft, CalendarResult } from './astro-calendar-draft';
import { saveCalendarPlaceMemory } from './astro-calendar-place-store';
import type { ObservationPlace } from './astro-calendar-payload';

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
  const { displayName: placeDisplay, longitude: placeLon, timeZoneId } = place;
  const activeZoneOffset = resolveGlobalZoneOffset(date, time, { timeZoneId, timezone: place.timezone }, offset ?? place.timezone).offsetHours;
  const overseasPlace = isOverseasZone({ timezone: activeZoneOffset, timeZoneId });
  const calculateButton = <button type="button" className="workspace-ui-button is-primary"
    onClick={() => void runCalculation()}>立即换算</button>;

  const renderResult = () => {
    const { loading, error, data: resultData } = status;
    if (loading) return <WorkspaceSkeleton variant="calendar" />;
    if (error) return <div className="workspace-ui-form-error">{error}</div>;
    if (!resultData) return '暂无历法数据。';
    if (resultData.kind === 'solar-term') {
      return <div className="culture-grid-list is-solar-terms">
        {resultData.terms?.map(({ name, isJie, utcDateTime, targetLongitudeDegrees }) => (
          <div key={`${name}-${utcDateTime}`}>
            <span>{isJie ? '十二节 · 换月令' : '十二中气'} · 黄经{targetLongitudeDegrees}°</span>
            <strong>{name}</strong>
            <p>{`北京时间 ${formatReadableIso(utcDateTime, 'beijing')}`}</p>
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

    {kind === 'solar-term' ? (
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
    case 'moon-phase': {
      const fraction = typeof result.illuminationFraction === 'number' ? result.illuminationFraction * 100 : undefined;
      return [
        ['当前八相月相', `${result.eightPhaseName ?? ''}（照明率 ${fixed(fraction, 1)}%）`],
        ['近似月龄', `${fixed(result.approximateMoonAgeDays, 2)} 天（距朔角 ${Number(result.elongationDegrees ?? 0).toFixed(1)}°）`],
        ...([['上一朔望弦', result.previousPrincipalPhase], ['下一朔望弦', result.nextPrincipalPhase]] as const).map(([label, phase]): CalendarFact => [
          label, `${phase?.name ?? '—'} · 北京时间 ${formatReadableIso(phase?.utcDateTime, 'beijing')}`,
        ]),
      ];
    }
    case 'true-solar': {
      const zone = result.timeZoneId ?? `UTC${result.timezone >= 0 ? '+' : ''}${result.timezone}`;
      const { longitudeCorrectionMinutes = 0, equationOfTimeMinutes = 0, totalCorrectionMinutes = 0 } = result.correction ?? {};
      return [
        ['钟表平太阳时间', `${formatReadableIso(result.localDateTime)}（${zone}）`],
        ['真太阳时结果', `${formatReadableIso(result.trueSolarDateTime)}（${place}）`],
        ['经度平太阳时差', `${longitudeCorrectionMinutes.toFixed(2)} 分钟（${longitude.toFixed(2)}°）`],
        ['均时差与总修正', `总修正 ${totalCorrectionMinutes.toFixed(2)} 分钟（均时差 ${equationOfTimeMinutes.toFixed(2)} 分钟）`],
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
        ['儒略日（世界时）', fixed(result.julianDayUtc, 6)],
        ['地球自转估算 ΔT', typeof result.deltaTSeconds === 'number' ? `${fixed(result.deltaTSeconds, 3)} 秒` : '—'],
        ['近似地球力学时', fixed(result.approximateJulianDayTt, 6)],
      ];
    }
    case 'solar-illumination':
      return solarIlluminationFacts(result).map(({ label, values }) => [label, values]);
    default:
      return [];
  }
}
