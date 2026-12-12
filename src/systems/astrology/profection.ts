import { type Engine, type Zodiac } from 'caelus';
import { julianDayToTimestamp } from '../astronomy/ephemeris';
import { WESTERN_SIGNS_ZH, WESTERN_PLANET_NAMES_ZH as PLANET_NAMES_ZH, TRADITIONAL_RULER_BY_SIGN } from './constants';
import { embeddedEphemeris } from './ephemeris';
import { normalizeDegrees, zodiacSignIndex as getSignIndex } from '../astronomy/circle-math';
import { createTimezoneOffsetReader, HOUR_MS, type CivilTimeZoneInput } from '../shared/civil-time';

// 年/月小限（Annual & Monthly Profections）

export function anniversaryAt(natalMs: number, year: number) {
  const birthday = new Date(natalMs);
  const month = birthday.getUTCMonth();
  birthday.setUTCFullYear(year);
  if (birthday.getUTCMonth() !== month) birthday.setUTCDate(0);
  return birthday.getTime();
}

export function profectionCivilClock(zone: CivilTimeZoneInput = {}) {
  const offsetAt = zone.timeZoneId ? createTimezoneOffsetReader(zone.timeZoneId) : () => zone.timezone ?? 0;
  const toWall = (instant: number) => instant + offsetAt(instant) * HOUR_MS;
  const fromWall = (wall: number) => {
    if (!zone.timeZoneId) return wall - offsetAt(wall) * HOUR_MS;
    const candidates = [-36, 36].map((hours) => wall - offsetAt(wall + hours * HOUR_MS) * HOUR_MS);
    // At a repeated clock time use the earlier occurrence. At a gap move forward by the offset change.
    const exact = candidates.filter((instant) => toWall(instant) === wall);
    return exact.length ? Math.min(...exact) : Math.max(...candidates);
  };
  return { toWall, fromWall };
}

export function calendarProfectionAge(natalMs: number, referenceMs: number, zone?: CivilTimeZoneInput) {
  if (referenceMs <= natalMs) {
    return { years: 0, month: 0 };
  }
  const { toWall, fromWall } = profectionCivilClock(zone);
  const natalWall = toWall(natalMs);
  const year = new Date(toWall(referenceMs)).getUTCFullYear();
  const birthYear = new Date(natalWall).getUTCFullYear();
  const birthday = (y: number) => y === birthYear ? natalMs : fromWall(anniversaryAt(natalWall, y));
  const thisBirthday = birthday(year);
  const completed = referenceMs >= thisBirthday;
  const start = completed ? thisBirthday : birthday(year - 1);
  const end = completed ? birthday(year + 1) : thisBirthday;
  return { years: year - birthYear - Number(!completed), month: Math.max(0, Math.min(11, Math.floor(12 * (referenceMs - start) / (end - start)))) };
}

export function calculateAstroProfection(
  natalJd: number,
  targetJd: number,
  latitude: number,
  longitude: number,
  zodiac: Zodiac = 'tropical',
  engine: Engine = embeddedEphemeris,
  natalPlacements?: Pick<ReturnType<Engine['chartAt']>, 'angles' | 'bodies'>,
  zone?: CivilTimeZoneInput,
) {
  const natalChart = natalPlacements ?? engine.chartAt(natalJd, latitude, longitude, {
    houseSystem: 'whole_sign', zodiac, aspects: {},
  });
  const ascSignIndex = getSignIndex(natalChart.angles.asc);

  const { years: ageYears, month } = calendarProfectionAge(
    Math.round(julianDayToTimestamp(natalJd)), Math.round(julianDayToTimestamp(targetJd)), zone);
  const placement = (steps: number) => {
    const signIndex = normalizeDegrees(ascSignIndex + steps, 12);
    const lordKey = TRADITIONAL_RULER_BY_SIGN[signIndex].toLowerCase();
    const lordZh = PLANET_NAMES_ZH[lordKey] ?? lordKey;
    const body = natalChart.bodies[lordKey];
    const natalSignIndex = body ? getSignIndex(body.lon) : 0;
    const lordNatalState = {
      lordKey, lordZh, natalSignIndex, natalSignZh: body ? WESTERN_SIGNS_ZH[natalSignIndex] : '未知',
      natalDegreeInSign: body ? Number((body.lon % 30).toFixed(2)) : 0,
      natalWholeSignHouse: body ? ((natalSignIndex - ascSignIndex + 12) % 12) + 1 : 1,
      retrograde: body?.retrograde ?? false,
    };
    return { house: normalizeDegrees(steps, 12) + 1, signIndex, signZh: WESTERN_SIGNS_ZH[signIndex], lordKey, lordZh, lordNatalState };
  };
  const annual = placement(ageYears), monthly = placement(ageYears + month);
  return {
    ageYears, monthIndex: month + 1, annual, monthly,
    summaryText: `按生日周年计龄 ${ageYears} 岁：年小限激活第 ${annual.house} 宫（${annual.signZh}），` +
      `年主星【${annual.lordZh}】本命落整宫第 ${annual.lordNatalState.natalWholeSignHouse} 宫 ${annual.lordNatalState.natalSignZh}${annual.lordNatalState.retrograde ? '（逆行）' : ''}；` +
      `月小限（第 ${month + 1} 月）激活第 ${monthly.house} 宫（${monthly.signZh}），月主星【${monthly.lordZh}】本命落第 ${monthly.lordNatalState.natalWholeSignHouse} 宫。`,
  };
}
