import type { z } from 'zod';
import type { calendarInput } from '../schemas/index';
import { assertSavedSnapshotMatch } from '../core/snapshot-verify';
import { formatPhaseAngle, PHASE_TIME_NOTE } from './astronomy/moon-phase-constants';
import type { PromptMeta } from '../prompt/prompt-meta';
import { correctBirthClock, resolveBirthClock } from './birth-time';
import { civilDateTimeToUtcTimestamp, formatCivilDateTime, formatCompactUtcOffset, getCivilDateTimeAtFixedOffset } from './shared/civil-time';
import { formatBeijingDateTime, parseIsoTimestamp } from './shared/fixed-offset-time';
import { SHICHEN_BRANCHES } from './shichen-facts';
import { civilShichenIndex, civilShichenName } from './shared/shichen';

type Input = z.infer<typeof calendarInput>;
type Request = Input['calendar'];

function lunarPhase(event: { name: string; utcTimestamp: number; utcDateTime: string; residualDegrees: number }) {
  return { name: event.name, utcTimestamp: event.utcTimestamp, utcDateTime: event.utcDateTime, residualDegrees: event.residualDegrees };
}

async function compute(request: Request) {
  if (request.kind === 'lunar-conversion') {
    const { convertLunarDate } = await import('./lunar-conversion');
    const result = { kind: request.kind, ...convertLunarDate(request) };
    return { input: { calendar: request }, result, limitations: [
      '公农历按东八区民用日对照，公历范围为 1901–2100 年。排盘采用原历表，香港天文台日期供核对。', result.note,
    ] };
  }
  if (request.kind === 'solar-term') {
    const { solarTermCalendarWarning } = await import('./hko-calendar');
    const { calculateSolarTermEvidence, calculateSolarTermsForYear } = await import('./astronomy/solar-term-evidence');
    const entries = request.index === undefined ? calculateSolarTermsForYear(request.year) : [calculateSolarTermEvidence(request.year, request.index)];
    const terms = entries.map((term) => {
      const calendarWarning = solarTermCalendarWarning(term);
      return { ...(calendarWarning ? { calendarWarning } : {}), name: term.name, index: term.index, isJie: term.isJie, targetLongitudeDegrees: term.targetLongitudeDegrees,
        utcTimestamp: term.utcTimestamp, utcDateTime: term.utcDateTime, modelRootUtcDateTime: term.modelRootUtcDateTime,
        modelDifferenceSeconds: term.seedDifferenceSeconds, adoptedLongitudeResidualDegrees: term.residualDegrees };
    });
    return { input: { calendar: request }, result: { kind: request.kind, terms }, limitations: [
      '排盘采用精密节气历表；Astronomy Engine 太阳视黄经星历仅作交叉核验，不覆盖历表。',
      '数值求根到秒不等于观测级精度；单项索引 0 为序列起点冬至，通常位于上一公历年。',
    ] };
  }
  if (request.kind === 'moon-phase') {
    const { calculateCivilMoonPhaseEvidence, calculateLunation } = await import('./astronomy/moon-phase-evidence');
    const moon = calculateCivilMoonPhaseEvidence(parseIsoTimestamp(request.at));
    return { input: { calendar: request }, result: { kind: request.kind, utcDateTime: moon.utcDateTime, julianDayUtc: moon.julianDayUtc,
      sunLongitudeDegrees: moon.sunLongitudeDegrees, moonLongitudeDegrees: moon.moonLongitudeDegrees, phaseAngleDegrees: moon.phaseAngleDegrees,
      elongationDegrees: moon.elongationDegrees, illuminationFraction: moon.illuminationFraction, waxing: moon.waxing, eightPhaseName: moon.eightPhaseName,
      approximateMoonAgeDays: moon.approximateMoonAgeDays,
      lunation: calculateLunation(moon),
      ...(moon.trueMoonAgeDays !== undefined ? { trueMoonAgeDays: moon.trueMoonAgeDays } : {}),
      ...(moon.previousNewMoonUtcDateTime ? { previousNewMoonUtcDateTime: moon.previousNewMoonUtcDateTime } : {}),
      previousPrincipalPhase: lunarPhase(moon.previousPrincipalPhase),
      nextPrincipalPhase: lunarPhase(moon.nextPrincipalPhase), ...(moon.currentPrincipalPhase ? { currentPrincipalPhase: lunarPhase(moon.currentPrincipalPhase) } : {}) },
      limitations: ['日月地心位置来自 Astronomy Engine 星历；真实月龄起算自上一真实朔日瞬时，平均朔望月近似月龄仅作相位角参考。', '前后四正月相为数值求根结果，不表示当地可见性或月食。'] };
  }
  if (request.kind === 'true-solar') {
    const birth = { ...request.birth, second: request.birth.second ?? 0, timeStandard: 'true-solar' as const, longitude: request.longitude };
    const resolved = resolveBirthClock(birth), corrected = await correctBirthClock(birth, resolved);
    const solar = getCivilDateTimeAtFixedOffset(new Date(corrected.timestamp), resolved.timezone);
    const civilTimezone = 'civilTimezone' in resolved ? resolved.civilTimezone : resolved.timezone;
    const civil = getCivilDateTimeAtFixedOffset(new Date(resolved.utcTimestamp), civilTimezone);
    const dayChange = Math.round((civilDateTimeToUtcTimestamp({ year: solar.year, month: solar.month, day: solar.day }, 0) - civilDateTimeToUtcTimestamp({ year: civil.year, month: civil.month, day: civil.day }, 0)) / 86_400_000);
    const dstOffsetMinutes = (resolved.timezone - civilTimezone) * 60;
    const correction = dstOffsetMinutes === 0 || !corrected.correction ? corrected.correction : {
      ...corrected.correction,
      longitudeCorrectionMinutes: corrected.correction.longitudeCorrectionMinutes + dstOffsetMinutes,
      totalCorrectionMinutes: corrected.correction.totalCorrectionMinutes + dstOffsetMinutes,
    };
    const shichenIndex = civilShichenIndex(solar.hour);
    const shichenName = civilShichenName(shichenIndex, SHICHEN_BRANCHES[shichenIndex]);
    const dayChangeLabel = dayChange === 0 ? '同日' : `${dayChange > 0 ? '进' : '退'}${Math.abs(dayChange) === 1 ? '一' : Math.abs(dayChange)}日`;
    return { input: { calendar: request }, result: { kind: request.kind, utcDateTime: resolved.utcDateTime, localDateTime: formatCivilDateTime(civil),
      timezone: civilTimezone, timeZoneId: birth.timeZoneId ?? null, trueSolarDateTime: formatCivilDateTime(solar), dayChange,
      shichenIndex, shichenName, dayChangeLabel, correction },
      limitations: ['真太阳时由经度与均时差修正民用钟表，不改变实际 UTC 瞬时。', '固定时区不自动套用历史夏令时；IANA 重复时刻须用固定偏移消歧。', '没有提供真实经度时不能以所在地名称猜测。'] };
  }
  const clock = { ...request.time, second: request.time.second ?? 0 };
  const resolved = resolveBirthClock(clock), timestamp = resolved.utcTimestamp;
  if (request.kind === 'time-scales') {
    const { calculateTimeScales } = await import('./astronomy/time-scales');
    const timezone = 'civilTimezone' in resolved ? resolved.civilTimezone : resolved.timezone;
    const civil = getCivilDateTimeAtFixedOffset(new Date(timestamp), timezone);
    const scales = calculateTimeScales(timestamp);
    return { input: { calendar: request }, result: { kind: request.kind, localDateTime: formatCivilDateTime(civil), timezone,
      timeZoneId: clock.timeZoneId ?? null, utcDateTime: resolved.utcDateTime, utcTimestamp: timestamp, ...scales },
      limitations: [scales.timeBasis, '按每个民用日 86400 秒编码 JD_UTC，不接受闰秒本身的 23:59:60 标签。'] };
  }
  const { solarIllumination } = await import('./astronomy/solar-illumination');
  const timezone = 'civilTimezone' in resolved ? resolved.civilTimezone : resolved.timezone;
  const civil = getCivilDateTimeAtFixedOffset(new Date(timestamp), timezone);
  const solarInput = { timestamp, year: civil.year, month: civil.month, day: civil.day,
    latitude: request.latitude, longitude: request.longitude, timezone, timeZoneId: clock.timeZoneId };
  const illumination = solarIllumination(solarInput);
  const atPole = Math.abs(request.latitude) === 90;
  const apparentSolarNoons = atPole ? [] : (await import('./astronomy/solar-noon')).solarNoons(
    illumination.window.startUtcMs,
    illumination.window.endUtcMs,
    request.latitude,
    request.longitude,
    timezone,
    clock.timeZoneId,
    illumination.window.intervals,
  );
  return { input: { calendar: request }, result: { kind: request.kind, utcDateTime: resolved.utcDateTime, localDateTime: formatCivilDateTime(civil),
    timezone, latitude: request.latitude, longitude: request.longitude, ...illumination, apparentSolarNoons },
    limitations: [illumination.limitation, '视太阳正午为太阳上中天，极夜时不表示太阳可见。曙暮光、日出日落和太阳正午按当地民用日列出全部交点。',
      ...(atPole ? ['地理极点（纬度 ±90°）不支持视太阳正午计算。'] : [])] };
}
type Data = Awaited<ReturnType<typeof compute>>;
function shortUtc(iso: string): string {
  return iso.replace('T', ' ').replace(/\.\d{3}Z$/u, ' UTC').replace(/Z$/u, ' UTC');
}

function shortLocal(iso: string): string {
  return iso.replace('T', ' ');
}

function formatCalendarResult(res: Data['result']): string {
  if (res.kind === 'lunar-conversion') {
    return ['公农历对照（东八区）', '排盘历表　' + res.modelText, '香港天文台　' + res.observatoryText, res.note].join('\n');
  }
  if (res.kind === 'solar-term') {
    const lines = res.terms.map((t) => {
      const bj = formatBeijingDateTime(new Date(t.utcTimestamp));
      const num = t.index === 0 && res.terms.length > 1 ? 24 : t.index;
      return `${num}. ${t.name}（${t.isJie ? '节' : '中气'}·${t.targetLongitudeDegrees}°）：${bj}${t.calendarWarning ? '。' + t.calendarWarning : ''}`;
    });
    return [`二十四节气时刻（北京时间 UTC+08:00）：`, ...(res.terms.length === 1 && res.terms[0].index === 0 ? ['索引 0 为上一公历年的冬至。'] : []), ...lines].join('\n');
  }
  if (res.kind === 'moon-phase') {
    const percent = 100 * res.lunation.elapsedFraction;
    const progress = percent > 99.99 ? '超过 99.99%' : percent > 0 && percent < 0.01 ? '不足 0.01%' : percent.toFixed(2) + '%';
    const trueAgePart = res.trueMoonAgeDays !== undefined
      ? `，真实月龄 ${res.trueMoonAgeDays.toFixed(2)} 日${res.previousNewMoonUtcDateTime ? `（起算自朔时 ${shortUtc(res.previousNewMoonUtcDateTime)}）` : ''}`
      : '';
    return [
      `观测瞬时：${shortUtc(res.utcDateTime)}（儒略日 ${res.julianDayUtc.toFixed(6)}）`,
      `月相状态：${res.eightPhaseName}（${res.waxing ? '盈' : '亏'}），日月黄经差 ${formatPhaseAngle(res.phaseAngleDegrees)}°，日月球面角距 ${res.elongationDegrees.toFixed(2)}°，月面照明 ${(res.illuminationFraction * 100).toFixed(2)}%${trueAgePart}，平均朔望月近似月龄 ${res.approximateMoonAgeDays.toFixed(2)} 日`,
      `本次朔望月共 ${res.lunation.lengthDays.toFixed(4)} 日，已过 ${progress}，下一朔为 ${shortUtc(res.lunation.nextNewMoonUtcDateTime)}。${PHASE_TIME_NOTE}`,
      `黄经位置：太阳 ${res.sunLongitudeDegrees.toFixed(4)}°，太阴 ${res.moonLongitudeDegrees.toFixed(4)}°`,
      `前后四正：前一四正 ${res.previousPrincipalPhase.name}（${shortUtc(res.previousPrincipalPhase.utcDateTime)}）${res.currentPrincipalPhase ? `；当前四正 ${res.currentPrincipalPhase.name}（${shortUtc(res.currentPrincipalPhase.utcDateTime)}）` : ''}；下一四正 ${res.nextPrincipalPhase.name}（${shortUtc(res.nextPrincipalPhase.utcDateTime)}）`,
    ].join('\n');
  }
  if (res.kind === 'true-solar') {
    return [
      `当地民用时间：${shortLocal(res.localDateTime)}（${formatCompactUtcOffset(res.timezone)}${res.timeZoneId ? `，${res.timeZoneId}` : ''}）；真实瞬时 ${shortUtc(res.utcDateTime)}`,
      `真太阳时钟表：${shortLocal(res.trueSolarDateTime)}（跨日偏移：${res.dayChangeLabel}；对应时辰：${res.shichenName}）`,
      res.correction ? `修正明细：经度 ${res.correction.longitude}°，经度修正 ${res.correction.longitudeCorrectionMinutes.toFixed(3)} 分钟，均时差 ${res.correction.equationOfTimeMinutes.toFixed(3)} 分钟，合计修正 ${res.correction.totalCorrectionMinutes.toFixed(3)} 分钟` : '',
    ].filter(Boolean).join('\n');
  }
  if (res.kind === 'time-scales') {
    return [
      `当地民用时间：${shortLocal(res.localDateTime)}（${formatCompactUtcOffset(res.timezone)}${res.timeZoneId ? `，${res.timeZoneId}` : ''}）；${shortUtc(res.utcDateTime)}`,
      `JD_UTC ${res.julianDayUtc.toFixed(8)}，近似 JD_UT1 ${res.approximateJulianDayUt1.toFixed(8)}，JD_TT ${res.approximateJulianDayTt.toFixed(8)}`,
      res.ttMinusUtcSeconds === null ? '' : `TAI−UTC 为 ${res.taiMinusUtcSeconds} 秒，TT−UTC 为 ${res.ttMinusUtcSeconds} 秒，UT1−UTC 约为 ${res.estimatedDut1Seconds?.toFixed(4)} 秒。`,
      `ΔT（TT−UT1）约为 ${res.deltaTSeconds.toFixed(res.deltaTDisplayDigits)} 秒。${res.timeBasis}`,
    ].filter(Boolean).join('\n');
  }
  const events = [res.sunriseSunset, res.civilTwilight, res.nauticalTwilight, res.astronomicalTwilight].map(
    (item) => `${item.name}（阈值 ${item.threshold}°）：${item.crossings.length ? item.crossings.map((c) => `${c.direction} ${shortLocal(c.localDateTime)}${c.timezone !== res.timezone ? `（${formatCompactUtcOffset(c.timezone)}）` : ''}`).join('、') : item.status}`,
  );
  return [
    `观测地时间：${shortLocal(res.localDateTime)}（${formatCompactUtcOffset(res.timezone)}），纬度 ${res.latitude}°，经度 ${res.longitude}°；昼夜状态：${res.daylight ? '白昼' : '夜晚'}`,
    `太阳几何高度角：${res.sun.geometricAltitudeDegrees.toFixed(3)}°，方位角：${res.sun.azimuthDegrees.toFixed(3)}°`,
    `视太阳正午（上中天）：${res.apparentSolarNoons.map((n) => `${shortLocal(n.localDateTime)}（${shortUtc(n.utcDateTime)}）`).join('、') || '无'}`,
    ...events,
    ...(Math.abs(res.latitude) === 90 ? ['地理极点不支持视太阳正午计算。'] : []),
  ].join('\n');
}
function render(data: Data, question: string) {
  const text = [`【历法与天文资料】\n${formatCalendarResult(data.result)}`, `【问题】\n${question}`].join('\n\n');
  return { text };
}
export function buildCalendarToolPromptMeta(): PromptMeta {
  return {
    uncertainTime: false,
    hasTiming: true,
    isPaginated: false,
    hasExactCrossBalance: false,
  };
}
export async function calendarTool(input: Input) {
  const data = await compute(input.calendar), question = input.question?.trim() || '请解释这些历法与天文资料。';
  const labels = { 'lunar-conversion': '公农历互查', 'solar-term': '节气', 'moon-phase': '月相', 'time-scales': '天文时间尺度', 'true-solar': '真太阳时', 'solar-illumination': '太阳光照' };
  return { data, summary: { title: '历法与天文资料', lines: [labels[data.result.kind]] }, prompt: render(data, question), promptMeta: buildCalendarToolPromptMeta() };
}
export async function promptForCalendar(data: unknown, input: Input, question: string) {
  const expected = await compute(input.calendar);
  assertSavedSnapshotMatch(data, expected, '历法结果与保存的输入不一致，请重新排盘。', 1e-9);
  return render(expected, question);
}
