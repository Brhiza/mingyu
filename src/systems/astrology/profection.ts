import { type Engine, type Zodiac } from 'caelus';
import { julianDayToRoundedTimestamp } from '../shared/julian-day';
import { WESTERN_SIGNS_ZH, WESTERN_PLANET_NAMES_ZH as PLANET_NAMES_ZH, TRADITIONAL_RULER_BY_SIGN } from './constants';
import { embeddedEphemeris } from './ephemeris';
import { canonicalMeridian, normalizeDegrees, wholeSignHouse, zodiacSignIndex as getSignIndex } from '../astronomy/circle-math';
import type { CivilTimeZoneInput } from '../shared/civil-time';
import { anniversaryAt, astroCivilClock as profectionCivilClock } from '../astronomy/target-windows';
export { anniversaryAt, profectionCivilClock };

// 年/月小限（Annual & Monthly Profections）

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

/** 步数可来自年限，或年限叠加已过的月限。均自上升所在整宫起算。 */
export function profectionPlacement(ascSignIndex: number, steps: number) {
  const house = normalizeDegrees(steps, 12) + 1;
  const signIndex = normalizeDegrees(ascSignIndex + steps, 12);
  return { house, signIndex, signZh: WESTERN_SIGNS_ZH[signIndex] };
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
  const natalChart = natalPlacements ?? engine.chartAt(natalJd, latitude, canonicalMeridian(longitude), {
    houseSystem: 'whole_sign', zodiac, aspects: {},
  });
  const ascSignIndex = getSignIndex(natalChart.angles.asc);

  const { years: ageYears, month } = calendarProfectionAge(
    julianDayToRoundedTimestamp(natalJd), julianDayToRoundedTimestamp(targetJd), zone);
  const placement = (steps: number) => {
    const position = profectionPlacement(ascSignIndex, steps);
    const { signIndex } = position;
    const lordKey = TRADITIONAL_RULER_BY_SIGN[signIndex].toLowerCase();
    const lordZh = PLANET_NAMES_ZH[lordKey] ?? lordKey;
    const body = natalChart.bodies[lordKey];
    const natalSignIndex = body ? getSignIndex(body.lon) : 0;
    const lordNatalState = {
      lordKey, lordZh, natalSignIndex, natalSignZh: body ? WESTERN_SIGNS_ZH[natalSignIndex] : '未知',
      natalDegreeInSign: body ? normalizeDegrees(body.lon, 30) : 0,
      natalWholeSignHouse: body ? wholeSignHouse(natalSignIndex, ascSignIndex) : 1,
      retrograde: body?.retrograde ?? false,
    };
    return { ...position, lordKey, lordZh, lordNatalState };
  };
  const annual = placement(ageYears), monthly = placement(ageYears + month);
  return {
    ageYears, monthIndex: month + 1, annual, monthly,
    summaryText: `按生日周年计龄 ${ageYears} 岁：年小限激活第 ${annual.house} 宫（${annual.signZh}），` +
      `年主星【${annual.lordZh}】本命落整宫第 ${annual.lordNatalState.natalWholeSignHouse} 宫 ${annual.lordNatalState.natalSignZh}${annual.lordNatalState.retrograde ? '（逆行）' : ''}；` +
      `月小限（第 ${month + 1} 月）激活第 ${monthly.house} 宫（${monthly.signZh}），月主星【${monthly.lordZh}】本命落第 ${monthly.lordNatalState.natalWholeSignHouse} 宫。`,
  };
}
