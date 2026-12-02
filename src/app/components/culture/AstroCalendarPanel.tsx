import { createAsyncGeneration } from '../../../lib/async-generation';
import { normalizeCivilClock, normalizeCoordinate, normalizeTimeZone, normalizeYear } from '../../../shared/date-coord-normalize';
import { formatFixedTimezoneOffset, listCivilTimeCandidates } from '../../../systems/shared/civil-time';
import * as React from 'react';
import type { Method } from '../../../core';
import { DateField, TimeField } from '../../../components/ui';
import { loadGlobalRules } from '../../../web-settings';
import { runCalculateInBackground } from '../../../workers/calc-runner';
import { openPlacePickerModal } from '../../../v2-ui/birth-place-modal';
import { WorkspaceSkeleton } from '../WorkspaceSkeleton';
import type { CalendarToolTabId } from './culture-types';
import { getBeijingNowParts } from './GanzhiCalendarPanel';

const CALENDAR_TABS: ReadonlyArray<{
  id: CalendarToolTabId;
  label: string;
  desc: string;
}> = [
  { id: 'solar-term', label: '节气交节', desc: '二十四节气精确交节时刻' },
  { id: 'moon-phase', label: '月相朔望', desc: '月龄、照明率与朔望弦月' },
  { id: 'true-solar', label: '真太阳时换算', desc: '经度与均时差太阳时修正' },
  { id: 'time-scales', label: '天文时间尺度', desc: '儒略日与地球力学时换算' },
  { id: 'solar-illumination', label: '太阳光照', desc: '日出日落、正午与曙暮光' },
];

export interface AstroCalendarPanelProps {
  initialDate?: string;
  onChange?: (method: Method, payload: Record<string, unknown>) => void;
  onResult?: (method: Method, payload: Record<string, unknown>, result: unknown) => void;
}

function formatReadableIso(raw: unknown, mode: 'beijing' | 'utc' | 'local' = 'local'): string {
  const s = typeof raw === 'string' ? raw.trim() : '';
  if (!s) return '—';
  if (mode === 'beijing' || s.endsWith('Z')) {
    const ms = Date.parse(s);
    if (Number.isFinite(ms)) {
      const shifted = mode === 'utc' ? new Date(ms) : new Date(ms + 8 * 3_600_000);
      const y = shifted.getUTCFullYear();
      const m = String(shifted.getUTCMonth() + 1).padStart(2, '0');
      const d = String(shifted.getUTCDate()).padStart(2, '0');
      const hh = String(shifted.getUTCHours()).padStart(2, '0');
      const mm = String(shifted.getUTCMinutes()).padStart(2, '0');
      const ss = String(shifted.getUTCSeconds()).padStart(2, '0');
      return `${y}-${m}-${d} ${hh}:${mm}:${ss}`;
    }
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
  displayName: string;
  longitude: number;
  latitude: number;
  timeZoneId?: string;
  timezone?: number;
}

export function getRepeatedCivilTimeOffsets(
  date: string,
  time: string,
  timeZoneId?: string,
): number[] {
  const zoneId = timeZoneId?.trim();
  if (!zoneId) return [];
  const clock = normalizeCivilClock(date, time);
  if (!clock) return [];
  try {
    const matches = listCivilTimeCandidates({ ...clock, timeZoneId: zoneId });
    return matches.length > 1 ? matches.map((item) => item.offset) : [];
  } catch {
    return [];
  }
}

function matchRepeatedOffset(offsets: readonly number[], preferred?: number): number | undefined {
  if (typeof preferred !== 'number' || !Number.isFinite(preferred)) return undefined;
  return offsets.find((offset) => Math.abs(offset - preferred) <= 1 / 3600);
}

function resolveObservationPlace(
  date: string,
  time: string,
  basePlace: ObservationPlace,
  preferredOffset?: number,
): { place: ObservationPlace; offsets: number[]; selectedOffset?: number } {
  const zoneId = basePlace.timeZoneId?.trim();
  const offsets = getRepeatedCivilTimeOffsets(date, time, zoneId);
  if (offsets.length > 1) {
    const selectedOffset = matchRepeatedOffset(offsets, preferredOffset ?? basePlace.timezone) ?? offsets[0];
    return {
      offsets,
      selectedOffset,
      place: { ...basePlace, ...(zoneId ? { timeZoneId: zoneId } : {}), timezone: selectedOffset },
    };
  }
  if (zoneId) {
    const { timezone: _staleTimezone, ...zonePlace } = basePlace;
    return { offsets: [], selectedOffset: undefined, place: { ...zonePlace, timeZoneId: zoneId } };
  }
  return { offsets: [], selectedOffset: undefined, place: basePlace };
}

export function buildAstroCalendarPayload(
  kind: CalendarToolTabId,
  date: string,
  yearText: string,
  time: string,
  place: ObservationPlace,
): Record<string, unknown> | undefined {
  if (kind === 'solar-term') {
    const year = normalizeYear(yearText, 'solar-term');
    if (year === undefined) return undefined;
    return {
      question: `请列出 ${year} 年二十四节气精确交节时刻。`,
      calendar: { kind, year },
    };
  }
  const clock = normalizeCivilClock(date, time);
  if (!clock) return undefined;
  if (kind === 'moon-phase') {
    return {
      question: '请解释该时刻的月相、月龄与前后朔望交点。',
      calendar: { kind, at: `${date}T${time}:00+08:00` },
    };
  }
  if (kind === 'time-scales') {
    return {
      question: '请换算该时刻的儒略日 JD_UTC、ΔT 估算与近似地球力学时 JD_TT。',
      calendar: { kind, time: { ...clock, timezone: 8 } },
    };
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

export function AstroCalendarPanel({ initialDate, onChange, onResult }: AstroCalendarPanelProps) {
  const nowParts = React.useMemo(() => getBeijingNowParts(), []);

  const [activeKind, setActiveKind] = React.useState<CalendarToolTabId>('solar-term');
  const [selectedDate, setSelectedDate] = React.useState<string>(() =>
    initialDate && /^\d{4}-\d{2}-\d{2}$/.test(initialDate) ? initialDate : nowParts.dateStr,
  );
  const [termYear, setTermYear] = React.useState<string>(() =>
    (initialDate && /^\d{4}-\d{2}-\d{2}$/.test(initialDate)
      ? initialDate
      : nowParts.dateStr
    ).slice(0, 4),
  );
  const [selectedTime, setSelectedTime] = React.useState<string>(nowParts.timeStr);
  const [place, setPlace] = React.useState<ObservationPlace>({
    displayName: '北京市 东城区', longitude: 116.416, latitude: 39.928, timezone: 8,
  });
  const [repeatOffset, setRepeatOffset] = React.useState<number | undefined>(undefined);
  const { displayName: placeDisplay, longitude: placeLon, latitude: placeLat, timeZoneId: placeTimeZoneId } = place;
  const usesObservationPlace = activeKind === 'true-solar' || activeKind === 'solar-illumination';
  const clockLabel = usesObservationPlace ? '钟表时刻（观测地）' : '钟表时刻（北京时间）';
  const repeatedOffsets = React.useMemo(
    () => (usesObservationPlace ? getRepeatedCivilTimeOffsets(selectedDate, selectedTime, placeTimeZoneId) : []),
    [usesObservationPlace, selectedDate, selectedTime, placeTimeZoneId],
  );
  const activeRepeatOffset = repeatedOffsets.length > 1
    ? matchRepeatedOffset(repeatedOffsets, repeatOffset ?? place.timezone) ?? repeatedOffsets[0]
    : undefined;

  const [loading, setLoading] = React.useState(false);
  const [errorText, setErrorText] = React.useState<string | null>(null);
  const [resultData, setResultData] = React.useState<CalendarData['result']>();

  const [calculation] = React.useState(createAsyncGeneration);
  const [placePicker] = React.useState(createAsyncGeneration);
  const invalidateCalculation = () => {
    calculation.invalidate();
    placePicker.invalidate();
    setLoading(false);
    setErrorText(null);
    setResultData(undefined);
  };

  const publishDraft = (
    date: string,
    year: string,
    time: string,
    observationPlace: ObservationPlace = place,
  ) => {
    const payload = buildAstroCalendarPayload(activeKind, date, year, time, observationPlace);
    if (payload) onChange?.('calendar', payload);
  };

  const runCalculation = React.useCallback(
    async (
      kind: CalendarToolTabId = activeKind,
      date = selectedDate,
      yearText = termYear,
      time = selectedTime,
      observationPlace = place,
      preferredOffset: number | undefined = repeatOffset,
    ) => {
      const token = calculation.begin();
      placePicker.invalidate();
      const usesPlace = kind === 'true-solar' || kind === 'solar-illumination';
      const resolvedObservation = usesPlace
        ? resolveObservationPlace(date, time, observationPlace, preferredOffset)
        : undefined;
      const effectivePlace = resolvedObservation?.place ?? observationPlace;
      if (resolvedObservation && resolvedObservation.selectedOffset !== repeatOffset) {
        setRepeatOffset(resolvedObservation.selectedOffset);
      }
      const payload = buildAstroCalendarPayload(kind, date, yearText, time, effectivePlace);
      if (!payload) {
        setResultData(undefined);
        setLoading(false);
        setErrorText(kind === 'solar-term' ? '请输入 1900–2199 年。' : '请检查日期、时刻与观测地点。');
        return;
      }
      onChange?.('calendar', payload);
      setResultData(undefined);
      setLoading(true);
      setErrorText(null);
      try {
        const res = await runCalculateInBackground<{ data?: CalendarData }>('calendar', payload, {
          promptGuidance: loadGlobalRules().prompt,
        });
        if (!calculation.isCurrent(token)) return;
        onResult?.('calendar', payload, res);
        setResultData(res.data?.result);
      } catch (err) {
        if (!calculation.isCurrent(token)) return;
        const rawMsg = err instanceof Error ? err.message.trim() : '';
        setErrorText(rawMsg && !rawMsg.startsWith('[') ? rawMsg : '历法推算失败，请检查输入年份与地点。');
      } finally {
        if (calculation.isCurrent(token)) setLoading(false);
      }
    },
    [
      activeKind,
      calculation,
      onChange,
      onResult,
      place,
      placePicker,
      repeatOffset,
      selectedDate,
      selectedTime,
      termYear,
    ],
  );

  React.useLayoutEffect(() => {
    const date = initialDate && /^\d{4}-\d{2}-\d{2}$/.test(initialDate) ? initialDate : selectedDate;
    const year = initialDate && date === initialDate ? date.slice(0, 4) : termYear;
    setSelectedDate(date);
    setTermYear(year);
    void runCalculation(activeKind, date, year);
    return () => { calculation.invalidate(); placePicker.invalidate(); };
    // Only re-run automatically when the external date changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialDate]);

  const renderResult = () => {
    if (loading) return <WorkspaceSkeleton variant="calendar" />;
    if (errorText) return <div className="workspace-ui-form-error">{errorText}</div>;
    if (!resultData) return '暂无历法数据。';

    if (resultData.kind === 'solar-term' && Array.isArray(resultData.terms)) {
      return (
        <div className="culture-grid-list is-solar-terms">
          {(
            resultData.terms as Array<{
              name: string;
              isJie: boolean;
              utcDateTime: string;
              targetLongitudeDegrees: number;
            }>
          ).map((term) => {
            const bjTime = new Date(term.utcDateTime).toLocaleString('zh-CN', {
              timeZone: 'Asia/Shanghai',
              month: '2-digit',
              day: '2-digit',
              hour: '2-digit',
              minute: '2-digit',
              second: '2-digit',
            });
            return (
              <div key={`${term.name}-${term.utcDateTime}`}>
                <span>
                  {term.isJie ? '十二节 · 换月令' : '十二中气'} · 黄经{term.targetLongitudeDegrees}°
                </span>
                <strong>{term.name}</strong>
                <p>{`北京时间 ${bjTime}`}</p>
              </div>
            );
          })}
        </div>
      );
    }

    if (resultData.kind === 'moon-phase') {
      const frac =
        typeof resultData.illuminationFraction === 'number'
          ? (resultData.illuminationFraction * 100).toFixed(1)
          : '—';
      const age =
        typeof resultData.approximateMoonAgeDays === 'number'
          ? resultData.approximateMoonAgeDays.toFixed(2)
          : '—';
      const prev = resultData.previousPrincipalPhase as
        | { name?: string; utcDateTime?: string }
        | undefined;
      const next = resultData.nextPrincipalPhase as
        | { name?: string; utcDateTime?: string }
        | undefined;
      return (
        <div className="ganzhi-detail-facts">
          <div>
            <span>当前八相月相</span>
            <strong>{`${String(resultData.eightPhaseName ?? '')}（照明率 ${frac}%）`}</strong>
          </div>
          <div>
            <span>近似月龄</span>
            <strong>
              {`${age} 天（距朔角 ${Number(resultData.elongationDegrees ?? 0).toFixed(1)}°）`}
            </strong>
          </div>
          <div>
            <span>上一朔望弦</span>
            <strong>{`${prev?.name ?? '—'} · 北京时间 ${formatReadableIso(prev?.utcDateTime, 'beijing')}`}</strong>
          </div>
          <div>
            <span>下一朔望弦</span>
            <strong>{`${next?.name ?? '—'} · 北京时间 ${formatReadableIso(next?.utcDateTime, 'beijing')}`}</strong>
          </div>
        </div>
      );
    }

    if (resultData.kind === 'true-solar') {
      const corr = resultData.correction as
        | {
            longitudeCorrectionMinutes?: number;
            equationOfTimeMinutes?: number;
            totalCorrectionMinutes?: number;
          }
        | undefined;
      return (
        <div className="ganzhi-detail-facts">
          <div>
            <span>钟表平太阳时间</span>
            <strong>{`${formatReadableIso(resultData.localDateTime)}（${resultData.timeZoneId ?? `UTC${resultData.timezone >= 0 ? '+' : ''}${resultData.timezone}`}）`}</strong>
          </div>
          <div>
            <span>真太阳时结果</span>
            <strong>{`${formatReadableIso(resultData.trueSolarDateTime)}（${placeDisplay}）`}</strong>
          </div>
          <div>
            <span>经度平太阳时差</span>
            <strong>
              {`${(corr?.longitudeCorrectionMinutes ?? 0).toFixed(2)} 分钟（${placeLon.toFixed(2)}°）`}
            </strong>
          </div>
          <div>
            <span>均时差与总修正</span>
            <strong>
              {`总修正 ${(corr?.totalCorrectionMinutes ?? 0).toFixed(2)} 分钟（均时差 ${(
                corr?.equationOfTimeMinutes ?? 0
              ).toFixed(2)} 分钟）`}
            </strong>
          </div>
        </div>
      );
    }

    if (resultData.kind === 'time-scales') {
      const jdUtc =
        typeof resultData.julianDayUtc === 'number' ? resultData.julianDayUtc.toFixed(6) : '—';
      const jdTt =
        typeof resultData.approximateJulianDayTt === 'number'
          ? resultData.approximateJulianDayTt.toFixed(6)
          : '—';
      const deltaT =
        typeof resultData.deltaTSeconds === 'number'
          ? `${resultData.deltaTSeconds.toFixed(3)} 秒`
          : '—';
      return (
        <div className="ganzhi-detail-facts">
          <div>
            <span>当地民用时刻</span>
            <strong>{`${formatReadableIso(resultData.localDateTime)}（东八区）`}</strong>
          </div>
          <div>
            <span>世界标准时（UTC）</span>
            <strong>{formatReadableIso(resultData.utcDateTime, 'utc')}</strong>
          </div>
          <div>
            <span>儒略日（世界时）</span>
            <strong>{jdUtc}</strong>
          </div>
          <div>
            <span>地球自转估算 ΔT</span>
            <strong>{deltaT}</strong>
          </div>
          <div>
            <span>近似地球力学时</span>
            <strong>{jdTt}</strong>
          </div>
        </div>
      );
    }

    if (resultData.kind === 'solar-illumination') {
      return (
        <div className="ganzhi-detail-facts">
          {solarIlluminationFacts(resultData).map(({ label, values }) => (
            <div key={label}>
              <span>{label}</span>
              {values.map((value, index) => <strong key={index}>{value}</strong>)}
            </div>
          ))}
        </div>
      );
    }

    return null;
  };

  return (
    <section className="almanac-astro-panel">
      <div className="culture-tools-tabbar">
        <div className="workspace-ui-tabs">
          {CALENDAR_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              title={tab.desc}
              className={`workspace-ui-tab${activeKind === tab.id ? ' is-active' : ''}`}
              onClick={() => {
                setActiveKind(tab.id);
                void runCalculation(tab.id);
              }}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {activeKind === 'solar-term' ? (
        <div className="almanac-astro-year-row">
          <label className="workspace-ui-field">
            <span>公历年份（1900–2199）</span>
            <input
              type="text"
              className="workspace-ui-control"
              placeholder="输入四位公历年份"
              value={termYear}
              onChange={(e) => {
                const nextYear = e.target.value.replace(/[^\d]/g, '').slice(0, 4);
                invalidateCalculation();
                setTermYear(nextYear);
                publishDraft(selectedDate, nextYear, selectedTime);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void runCalculation();
                }
              }}
            />
          </label>
          <button
            type="button"
            className="workspace-ui-button is-primary"
            onClick={() => void runCalculation()}
          >
            立即换算
          </button>
        </div>
      ) : (
        <>
          <div className="workspace-ui-form-row is-two-column">
            <div className="workspace-ui-field">
              <span>公历日期</span>
              <DateField
                title="选择公历日期"
                ariaLabel="公历日期"
                showTodayAction
                value={selectedDate}
                onChange={(next) => {
                  const nextDate = next || nowParts.dateStr;
                  const nextObservation = resolveObservationPlace(nextDate, selectedTime, place, repeatOffset);
                  invalidateCalculation();
                  setSelectedDate(nextDate);
                  setRepeatOffset(nextObservation.selectedOffset);
                  setPlace(nextObservation.place);
                  publishDraft(nextDate, termYear, selectedTime, nextObservation.place);
                }}
              />
            </div>
            <div className="workspace-ui-field">
              <span>{clockLabel}</span>
              <TimeField
                title={`选择${clockLabel}`}
                ariaLabel={clockLabel}
                showNowAction={!usesObservationPlace}
                value={selectedTime}
                onChange={(next) => {
                  const nextTime = next || nowParts.timeStr;
                  const nextObservation = resolveObservationPlace(selectedDate, nextTime, place, repeatOffset);
                  invalidateCalculation();
                  setSelectedTime(nextTime);
                  setRepeatOffset(nextObservation.selectedOffset);
                  setPlace(nextObservation.place);
                  publishDraft(selectedDate, termYear, nextTime, nextObservation.place);
                }}
              />
            </div>
          </div>

          {usesObservationPlace ? (
            <div className="workspace-ui-form-row">
              <div className="workspace-ui-field">
                <label>观测地区</label>
                <button
                  type="button"
                  className="workspace-ui-control address-trigger"
                  onClick={() => {
                    const token = placePicker.begin();
                    openPlacePickerModal({
                      title: '选择真太阳时 / 光照观测地区',
                      currentDisplayName: placeDisplay,
                      onSelect: (entry) => {
                        if (!placePicker.isCurrent(token)) return;
                        const longitude = normalizeCoordinate(entry.longitude, 'longitude');
                        const latitude = normalizeCoordinate(entry.latitude, 'latitude');
                        if (longitude === undefined || latitude === undefined) return;
                        const pickedPlace = { displayName: entry.displayName, longitude, latitude, ...normalizeTimeZone(entry) };
                        const resolvedObservation = resolveObservationPlace(selectedDate, selectedTime, pickedPlace);
                        setRepeatOffset(resolvedObservation.selectedOffset);
                        setPlace(resolvedObservation.place);
                        void runCalculation(
                          activeKind,
                          selectedDate,
                          termYear,
                          selectedTime,
                          resolvedObservation.place,
                          resolvedObservation.selectedOffset,
                        );
                      },
                    });
                  }}
                >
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
                      return (
                        <button
                          key={offset}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          className={`workspace-ui-tab${active ? ' is-active' : ''}`}
                          onClick={() => {
                            const nextObservation = resolveObservationPlace(selectedDate, selectedTime, place, offset);
                            setRepeatOffset(nextObservation.selectedOffset);
                            setPlace(nextObservation.place);
                            void runCalculation(
                              activeKind,
                              selectedDate,
                              termYear,
                              selectedTime,
                              nextObservation.place,
                              nextObservation.selectedOffset,
                            );
                          }}
                        >
                          {label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}

          <div className="workspace-ui-form-actions">
            <button
              type="button"
              className="workspace-ui-button is-primary"
              onClick={() => void runCalculation()}
            >
              立即换算
            </button>
          </div>
        </>
      )}

      <div>{renderResult()}</div>
    </section>
  );
}
