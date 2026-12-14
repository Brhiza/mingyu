import { timestampToJulianDay } from '../astronomy/ephemeris';
import { embeddedEphemeris } from '../astrology/ephemeris';
import { resolveCivilDayWindow, type CivilDateParts, type CivilTimeZoneInput } from '../shared/civil-time';
import { formatCivilDateTime, formatCompactUtcOffset, getCivilDateTimeAtFixedOffset } from '../shared/fixed-offset-time';
import { resolveOffsetAtInstant } from '../shared/resolved-instant';
import type { SuyaoData } from '../suyao';
import { locateNakshatraPada } from '../vedic/nakshatra';
import { computeSanjiuRelation, siderealMansionIndex, SUYAO_27_MANSIONS } from './relations';

type Person = SuyaoData['person1'];
type Input = SuyaoData['input']['person1'];
type Evidence = { warning: string; indices: number[] };

function longitudeAt(utcMs: number) {
  return embeddedEphemeris.longitude('moon', timestampToJulianDay(utcMs), { zodiac: 'sidereal:lahiri' });
}

export function siderealMoonAt(utcMs: number) {
  const longitude = longitudeAt(utcMs);
  const { index, pada } = locateNakshatraPada(longitude);
  return { index, index27: siderealMansionIndex(index), pada, longitude };
}

// 地心月亮在一个民用日内顺行。用起宿是否已改变夹逼第一条边界，跨 360° 无需对黄经取差。
function firstChange(start: number, end: number, index: number) {
  if (siderealMoonAt(start).index !== index || siderealMoonAt(end).index === index) {
    throw new Error('未能在指定区间夹定恒星月亮换宿时刻。');
  }
  let lo = start, hi = end;
  while (hi - lo > 1) {
    const mid = Math.floor((hi + lo) / 2);
    if (siderealMoonAt(mid).index === index) lo = mid;
    else hi = mid;
  }
  return hi;
}

export function siderealBirthWindows(input: CivilDateParts & CivilTimeZoneInput) {
  const { intervals } = resolveCivilDayWindow({
    ...input, timezone: input.timeZoneId ? undefined : input.timezone ?? 8,
  });
  return intervals.flatMap(({ startUtcMs, endUtcMs }) => {
    const end = siderealMoonAt(endUtcMs - 1);
    let start = startUtcMs;
    let moon = siderealMoonAt(start);
    const windows = [];
    while (moon.index !== end.index) {
      const change = firstChange(start, endUtcMs - 1, moon.index);
      windows.push({ startUtcMs: start, endUtcMs: change, index27: moon.index27 });
      start = change;
      moon = siderealMoonAt(start);
    }
    windows.push({ startUtcMs: start, endUtcMs, index27: moon.index27 });
    return windows;
  });
}

export function siderealLocalLabel(utcMs: number, input: CivilTimeZoneInput) {
  const offset = resolveOffsetAtInstant(utcMs, input);
  const local = formatCivilDateTime(getCivilDateTimeAtFixedOffset(new Date(utcMs), offset)).slice(11);
  return local + (input.timeZoneId ? formatCompactUtcOffset(offset) : '');
}

export function siderealBirthEvidence(p: Person, input?: Input): Evidence {
  const { index27, moonSiderealLon } = p.siderealMansion;
  const indices = [index27];
  if (!p.clockProvided) {
    if (!input) return { warning: '\n  - 未提供出生时辰且未留出生地日期，不能反推日内真宿。', indices };
    const windows = siderealBirthWindows(input).filter(w => Math.ceil(w.startUtcMs / 1000) * 1000 < w.endUtcMs);
    // 输入最细到整秒，标注可落入新宿的第一个整秒，避免截断后的时刻仍属前宿。
    const sequence = windows.map(w => {
      const firstSecond = Math.ceil(w.startUtcMs / 1000) * 1000;
      const label = siderealLocalLabel(firstSecond, input) + '起';
      return label + SUYAO_27_MANSIONS[w.index27].fullName;
    });
    return {
      indices: [...new Set(windows.map(w => w.index27))],
      warning: '\n  - 未提供出生时辰：当地日内真宿（Lahiri 估算）' + sequence.join(' → ') +
        '。正午仅为示例，Pada、双轨比对及依赖出生真宿的关系均按实际时刻复核。',
    };
  }

  // 已知时刻只在临界附近复核未舍入星历，避免四位小数恰落界上而把邻宿方向判反。
  const position = moonSiderealLon % (40 / 3);
  if (Math.min(position, 40 / 3 - position) > 1.0001) return { warning: '', indices };
  const t = Date.parse(p.utcDateTime);
  if (!Number.isFinite(t)) return { warning: '\n  - 原盘缺少有效时刻，不能反推换宿时差。', indices };
  const moon = siderealMoonAt(t);
  if (moon.index27 !== index27) return { warning: '\n  - 原盘真宿与现行星历跨界，须先核实出生时刻并重新排盘。', indices };
  const toStart = moon.longitude - moon.index * 40 / 3;
  const toEnd = (moon.index + 1) * 40 / 3 - moon.longitude;
  const distance = Math.min(toStart, toEnd);
  if (distance >= 1) return { warning: '', indices };
  const forward = toEnd < toStart;
  const adjacent = (index27 + (forward ? 1 : 26)) % 27;
  const span = 4 * 3600_000;
  const change = forward ? firstChange(t, t + span, moon.index)
    : firstChange(t - span, t, (moon.index + 26) % 27);
  const deltaMs = Math.abs(change - t);
  const delta = deltaMs === 0 ? '正处换宿时刻' : `${deltaMs / 1000}秒${forward ? '后' : '前'}换宿`;
  const title = distance < 0.25 ? '极近换宿临界' : '临界换宿提示';
  return {
    indices, warning: '\n  - ' + title + '：月亮距' + SUYAO_27_MANSIONS[adjacent].fullName + '交界 ' +
      (distance < 0.005 ? '<0.005' : distance.toFixed(2)) + '°（星历求解，' + delta + '），出生时刻有误差时须并参双宿。',
  };
}

export function siderealRelationVariants(a: Evidence, b: Evidence) {
  if (a.indices.length * b.indices.length <= 1) return '';
  const rows = a.indices.flatMap(i => b.indices.map(j => {
    const r = computeSanjiuRelation(i, j);
    return SUYAO_27_MANSIONS[i].name + '×' + SUYAO_27_MANSIONS[j].name +
      '→' + (r.distance ?? '') + r.relationType + '（' + r.aSeesB + '/' + r.bSeesA + '）';
  }));
  return '- 出生真宿候选（甲宿×乙宿，甲看乙/乙看甲）：' + rows.join('、') + '。勿将正午示例当成唯一关系。';
}
