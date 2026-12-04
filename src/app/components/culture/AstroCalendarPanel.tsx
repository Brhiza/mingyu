import calendarTabsData from './astronomy-calendar-tabs.json';
import { listRepeatedCivilTimeOffsets } from '../../../web/workspace/case-birth';
import { CalendarFacts, type CalendarFact } from './CalendarFacts';
import { createAsyncGeneration } from '../../../lib/async-generation';
import { normalizeCivilClock, normalizeCoordinate, normalizeTimeZone, normalizeYear } from '../../../core/date-coord-normalize';
import { formatFixedTimezoneOffset } from '../../../systems/shared/civil-time';
import { formatBeijingDateTime } from '../../../systems/shared/fixed-offset-time';
import * as React from 'react';
import type { Method } from '../../../core';
import { DateField, TimeField } from '../../../components/ui/index';
import { loadGlobalRules } from '../../../web/web-settings';
import { runCalculateInBackground } from '../../../workers/calc-runner';
import { openPlacePickerModal } from '../../contexts/WorkspaceModalContext';
import { WorkspaceSkeleton } from '../WorkspaceSkeleton';
import type { CalendarToolTabId } from './culture-types';
import { getBeijingNowParts } from './GanzhiCalendarPanel';

const CALENDAR_TABS = calendarTabsData as readonly { id: CalendarToolTabId; label: string; desc: string }[];

export interface AstroCalendarPanelProps {
  initialDate?: string;
  onChange?: (method: Method, payload: Record<string, unknown>) => void;
  onResult?: (method: Method, payload: Record<string, unknown>, result: unknown) => void;
}

function formatReadableIso(raw: unknown, mode: 'beijing' | 'utc' | 'local' = 'local'): string {
  const s = typeof raw === 'string' ? raw.trim() : '';
  if (!s) return '—';
  if (mode === 'beijing' || (mode === 'local' && s.endsWith('Z'))) {
    const ms = Date.parse(s);
    if (Number.isFinite(ms)) return formatBeijingDateTime(new Date(ms));
  }
  return s.replace('T', ' ').replace(/\.\d+Z$/, '').replace(/Z$/, '');
}

type CalendarData = Awaited<ReturnType<typeof import('../../../systems/calendar-tool').calendarTool>>['data'];
type SolarIlluminationResult = Extract<CalendarData['result'], { kind: 'solar-illumination' }>;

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

interface ObservationPlace {
  displayName: string; longitude: number; latitude: number;
  timeZoneId?: string; timezone?: number;
}

export function getRepeatedCivilTimeOffsets(
  date: string, time: string, timeZoneId?: string,
): number[] {
  const zoneId = timeZoneId?.trim();
  const clock = normalizeCivilClock(date, time);
  return clock && zoneId ? listRepeatedCivilTimeOffsets(clock, zoneId) : [];
}

function matchRepeatedOffset(offsets: readonly number[], preferred?: number): number | undefined {
  if (typeof preferred !== 'number' || !Number.isFinite(preferred)) return undefined;
  return offsets.find((offset) => Math.abs(offset - preferred) <= 1 / 3600);
}

function resolveObservationPlace(
  date: string, time: string, basePlace: ObservationPlace, preferredOffset?: number,
): { place: ObservationPlace; selectedOffset?: number } {
  const zoneId = basePlace.timeZoneId?.trim();
  const offsets = getRepeatedCivilTimeOffsets(date, time, zoneId);
  if (offsets.length > 1) {
    const selectedOffset = matchRepeatedOffset(offsets, preferredOffset ?? basePlace.timezone) ?? offsets[0];
    return { selectedOffset, place: { ...basePlace, timeZoneId: zoneId, timezone: selectedOffset } };
  }
  if (zoneId) {
    const { timezone: _staleTimezone, ...zonePlace } = basePlace;
    return { place: { ...zonePlace, timeZoneId: zoneId } };
  }
  return { place: basePlace };
}

export function buildAstroCalendarPayload(
  kind: CalendarToolTabId, date: string, yearText: string, time: string, place: ObservationPlace,
): Record<string, unknown> | undefined {
  if (kind === 'solar-term') {
    const year = normalizeYear(yearText, 'solar-term');
    if (year === undefined) return undefined;
    return { question: `请列出 ${year} 年二十四节气精确交节时刻。`, calendar: { kind, year } };
  }
  const clock = normalizeCivilClock(date, time);
  if (!clock) return undefined;
  if (kind === 'moon-phase') return { question: '请解释该时刻的月相、月龄与前后朔望交点。', calendar: { kind, at: `${date}T${time}:00+08:00` } };
  if (kind === 'time-scales') {
    return { question: '请换算该时刻的儒略日 JD_UTC、ΔT 估算与近似地球力学时 JD_TT。', calendar: { kind, time: { ...clock, timezone: 8 } } };
  }

  const { displayName, longitude, latitude } = place;
  const zoneId = place.timeZoneId?.trim();
  const repeatedOffsets = getRepeatedCivilTimeOffsets(date, time, zoneId);
  const disambiguatedOffset = repeatedOffsets.length > 1 ? matchRepeatedOffset(repeatedOffsets, place.timezone) : undefined;
  const localClock = {
    ...clock,
    ...(zoneId && disambiguatedOffset !== undefined
      ? { timeZoneId: zoneId, timezone: disambiguatedOffset }
      : normalizeTimeZone(place)),
  };
  return kind === 'true-solar' ? {
    question: `请计算 ${displayName}（经度 ${longitude}°）在该钟表时刻的真太阳时修正。`,
    calendar: { kind, birth: { ...localClock, calendar: 'solar' }, longitude },
  } : {
    question: `请计算 ${displayName} 当日的日出日落、视太阳正午与光照高度。`,
    calendar: { kind, time: localClock, latitude, longitude },
  };
}

const observesPlace = (kind: CalendarToolTabId) => kind === 'true-solar' || kind === 'solar-illumination';
type CalendarDraft = { kind: CalendarToolTabId; date: string; year: string; time: string; place: ObservationPlace; offset?: number };
type CalendarResult = { loading?: boolean; data?: CalendarData['result']; error?: string };

export function AstroCalendarPanel({ initialDate, onChange, onResult }: AstroCalendarPanelProps) {
  const [now] = React.useState(getBeijingNowParts);
  const initialDay = initialDate && /^\d{4}-\d{2}-\d{2}$/.test(initialDate) ? initialDate : undefined;
  const [draft, setDraft] = React.useState<CalendarDraft>(() => ({
    kind: 'solar-term', date: initialDay ?? now.dateStr, year: (initialDay ?? now.dateStr).slice(0, 4),
    time: now.timeStr, place: { displayName: '北京市 东城区', longitude: 116.416, latitude: 39.928, timezone: 8 },
  }));
  const { kind, date, year, time, place, offset } = draft;
  const { displayName: placeDisplay, longitude: placeLon, latitude: placeLat, timeZoneId } = place;
  const usesObservationPlace = observesPlace(kind);
  const clockLabel = usesObservationPlace ? '钟表时刻（观测地）' : '钟表时刻（北京时间）';
  const repeatedOffsets = React.useMemo(
    () => usesObservationPlace ? getRepeatedCivilTimeOffsets(date, time, timeZoneId) : [],
    [usesObservationPlace, date, time, timeZoneId],
  );
  const activeRepeatOffset = matchRepeatedOffset(repeatedOffsets, offset ?? place.timezone) ?? repeatedOffsets[0];
  const [status, setStatus] = React.useState<CalendarResult>({});
  const [calculation] = React.useState(createAsyncGeneration);
  const [placePicker] = React.useState(createAsyncGeneration);

  const payloadFor = ({ kind, date, year, time, place }: CalendarDraft) =>
    buildAstroCalendarPayload(kind, date, year, time, place);

  function resolveDraft(next: CalendarDraft): CalendarDraft {
    const observation = resolveObservationPlace(next.date, next.time, next.place, next.offset);
    return { ...next, place: observation.place, offset: observation.selectedOffset };
  }

  function updateDraft(patch: Partial<CalendarDraft>) {
    const updated = { ...draft, ...patch };
    const next = patch.year === undefined ? resolveDraft(updated) : updated;
    calculation.invalidate();
    placePicker.invalidate();
    setStatus({});
    setDraft(next);
    const payload = payloadFor(next);
    if (payload) onChange?.('calendar', payload);
  }

  async function runCalculation(input = draft) {
    const token = calculation.begin();
    placePicker.invalidate();
    const next = observesPlace(input.kind) ? resolveDraft(input) : input;
    if (next !== draft) setDraft(next);
    const payload = payloadFor(next);
    if (!payload) {
      setStatus({ error: next.kind === 'solar-term' ? '请输入 1900–2199 年。' : '请检查日期、时刻与观测地点。' });
      return;
    }
    onChange?.('calendar', payload);
    setStatus({ loading: true });
    try {
      const result = await runCalculateInBackground<{ data?: CalendarData }>('calendar', payload,
        { promptGuidance: loadGlobalRules().prompt });
      if (!calculation.isCurrent(token)) return;
      onResult?.('calendar', payload, result);
      setStatus({ data: result.data?.result });
    } catch (error) {
      if (!calculation.isCurrent(token)) return;
      const message = error instanceof Error ? error.message.trim() : '';
      setStatus({ error: message && !message.startsWith('[') ? message : '历法推算失败，请检查输入年份与地点。' });
    }
  }

  React.useLayoutEffect(() => {
    void runCalculation(initialDay ? { ...draft, date: initialDay, year: initialDay.slice(0, 4) } : draft);
    return () => { calculation.invalidate(); placePicker.invalidate(); };
    // Recalculate automatically only when the external date changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialDate]);

  function pickObservationPlace() {
    const token = placePicker.begin();
    openPlacePickerModal({
      title: '选择真太阳时 / 光照观测地区', currentDisplayName: placeDisplay,
      onSelect: (entry) => {
        if (!placePicker.isCurrent(token)) return;
        const longitude = normalizeCoordinate(entry.longitude, 'longitude');
        const latitude = normalizeCoordinate(entry.latitude, 'latitude');
        if (longitude === undefined || latitude === undefined) return;
        const nextPlace = { displayName: entry.displayName, longitude, latitude, ...normalizeTimeZone(entry) };
        void runCalculation({ ...draft, place: nextPlace, offset: undefined });
      },
    });
  }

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
      <>
        <div className="workspace-ui-form-row is-two-column">
          <div className="workspace-ui-field">
            <span>公历日期</span>
            <DateField title="选择公历日期" ariaLabel="公历日期" showTodayAction value={date}
              onChange={(next) => updateDraft({ date: next || now.dateStr })} />
          </div>
          <div className="workspace-ui-field">
            <span>{clockLabel}</span>
            <TimeField title={`选择${clockLabel}`} ariaLabel={clockLabel} showNowAction={!usesObservationPlace}
              value={time} onChange={(next) => updateDraft({ time: next || now.timeStr })} />
          </div>
        </div>

        {usesObservationPlace ? (
          <div className="workspace-ui-form-row">
            <div className="workspace-ui-field">
              <label>观测地区</label>
              <button type="button" className="workspace-ui-control address-trigger" onClick={pickObservationPlace}>
                <span>{`${placeDisplay}（${placeLon.toFixed(2)}°，${placeLat.toFixed(2)}°）`}</span>
                <span className="address-trigger-arrow">更换</span>
              </button>
            </div>
            {repeatedOffsets.length > 1 ? (
              <div className="workspace-ui-field">
                <label>重复时刻偏移</label>
                <div className="workspace-ui-tabs" role="radiogroup" aria-label="重复时刻偏移">
                  {repeatedOffsets.map((offset, index) => {
                    const active = activeRepeatOffset !== undefined && Math.abs(offset - activeRepeatOffset) <= 1 / 3600;
                    const label = repeatedOffsets.length === 2
                      ? `${index === 0 ? '回拨前' : '回拨后'}（UTC${formatFixedTimezoneOffset(offset)}）`
                      : `第 ${index + 1} 次（UTC${formatFixedTimezoneOffset(offset)}）`;
                    return <button key={offset} type="button" role="radio" aria-checked={active}
                      className={`workspace-ui-tab${active ? ' is-active' : ''}`}
                      onClick={() => void runCalculation({ ...draft, offset })}>
                      {label}
                    </button>;
                  })}
                </div>
              </div>
            ) : null}
          </div>
        ) : null}

        <div className="workspace-ui-form-actions">{calculateButton}</div>
      </>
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
    case 'time-scales':
      return [
        ['当地民用时刻', `${formatReadableIso(result.localDateTime)}（东八区）`],
        ['世界标准时（UTC）', formatReadableIso(result.utcDateTime, 'utc')],
        ['儒略日（世界时）', fixed(result.julianDayUtc, 6)],
        ['地球自转估算 ΔT', typeof result.deltaTSeconds === 'number' ? `${fixed(result.deltaTSeconds, 3)} 秒` : '—'],
        ['近似地球力学时', fixed(result.approximateJulianDayTt, 6)],
      ];
    case 'solar-illumination':
      return solarIlluminationFacts(result).map(({ label, values }) => [label, values]);
    default:
      return [];
  }
}
