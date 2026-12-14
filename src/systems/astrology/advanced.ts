import { lotPair } from './lot-pair';
import copy from './data/advanced-interpretation.json';
import { type Engine, isDayChart, ZR_PERIODS as ZR_L1_YEARS_BY_SIGN, LEVEL_UNIT, type Zodiac, } from 'caelus';
import { jdToUtcIso as jdToIsoUtc } from '../astronomy/ephemeris';
import { WESTERN_SIGNS_ZH, WESTERN_PLANET_NAMES_ZH as PLANET_NAMES_ZH, TRADITIONAL_RULER_BY_SIGN } from './constants';
import { embeddedEphemeris } from './ephemeris';
import { canonicalMeridian, normalizeDegrees, signedDegreesDifference } from '../astronomy/circle-math';
import { monotoneJulianRoot } from '../astronomy/root-finder';

export { DEFAULT_ACG_CITIES, calculateAstrocartographySummary } from './astrocartography';
export {
  buildDerivedChartSummary,
  calculateDavisonChart,
  calculateMarksCharts,
  sphericalGeoMidpoint,
  type GeoMidpointResult,
} from './derived-charts';

/** Most recent geocentric conjunction or opposition strictly before birth. */
export function findPrenatalSyzygy(jd: number, engine: Pick<Engine, 'longitude'> = embeddedEphemeris) {
  const phaseAt = (t: number) => normalizeDegrees(engine.longitude('moon', t) - engine.longitude('sun', t));
  let right = jd, phase = phaseAt(right);
  let after = phase % 180 || 180;
  const kind = phase > 180 || phase === 0 ? 'full' : 'new';
  for (let days = 2; days <= 20; days += 2) {
    const left = jd - days, leftPhase = phaseAt(left);
    const before = after + signedDegreesDifference(leftPhase, phase);
    if (before <= 0) {
      const root = monotoneJulianRoot((t) => before + signedDegreesDifference(phaseAt(t), leftPhase),
        left, right, before, after);
      if (root === null) throw new Error('生前朔望未能收敛。');
      return {
        kind, julianDay: root,
        utcDateTime: jdToIsoUtc(root),
        // Use the Moon's zodiacal place at both kinds of lunation.
        longitude: engine.longitude('moon', root),
      };
    }
    right = left;
    phase = leftPhase;
    after = before;
  }
  throw new Error('出生前 20 日内未能求得朔望。');
}

export { anniversaryAt, calculateAstroProfection, calendarProfectionAge, profectionCivilClock } from './profection';

// 黄道释放（Zodiacal Releasing）

export function isAngularRelativeTo(signIdx: number, baseSignIdx: number): boolean {
  const diff = (signIdx - baseSignIdx + 12) % 12;
  return diff === 0 || diff === 3 || diff === 6 || diff === 9;
}

type ReleasingLevel = keyof typeof LEVEL_UNIT;
const FULL_ZR_CYCLE = ZR_L1_YEARS_BY_SIGN.reduce((sum, years) => sum + years, 0);

function* releasingPeriods(level: ReleasingLevel, initialSign: number, start: number, end: number) {
  let signIndex = initialSign;
  let jumped = false, isLoosingOfBond = false;
  while (start < end) {
    const stop = Math.min(end, start + ZR_L1_YEARS_BY_SIGN[signIndex] * LEVEL_UNIT[level]);
    yield { level, signIndex, start, end: stop, isLoosingOfBond };
    start = stop;
    signIndex = (signIndex + 1) % 12;
    isLoosingOfBond = level > 1 && !jumped && signIndex === initialSign;
    if (isLoosingOfBond) {
      signIndex = (initialSign + 6) % 12;
      jumped = true;
    }
  }
}

export function computeLoosingOfBondTimeline(lotSignIndex: number, natalJd: number, horizonYears = 90) {
  const horizon = natalJd + horizonYears * LEVEL_UNIT[1];
  const events = [];
  for (const l1 of releasingPeriods(1, lotSignIndex, natalJd, natalJd + FULL_ZR_CYCLE * LEVEL_UNIT[1])) {
    if (l1.start >= horizon) break;
    let previousSign = l1.signIndex;
    for (const l2 of releasingPeriods(2, l1.signIndex, l1.start, l1.end)) {
      if (l2.start > horizon) break;
      if (l2.isLoosingOfBond) events.push({
        l1SignZh: WESTERN_SIGNS_ZH[l1.signIndex],
        l1StartDate: jdToIsoUtc(l1.start).slice(0, 10),
        lbJumpDate: jdToIsoUtc(l2.start).slice(0, 10),
        jumpFromSignZh: WESTERN_SIGNS_ZH[previousSign],
        jumpToSignZh: WESTERN_SIGNS_ZH[l2.signIndex],
      });
      previousSign = l2.signIndex;
    }
  }
  return events;
}

export interface ZodiacalReleasingSubPeriod {
  level: 1 | 2;
  signIndex: number;
  signZh: string;
  rulerZh: string;
  startJd: number;
  endJd: number;
  startDate: string;
  endDate: string;
  isLoosingOfBond: boolean;
  isPostBond: boolean;
  isPeakFromFortune: boolean;
  isPeakFromSpirit: boolean;
}

export interface ZodiacalReleasingL1Period extends ZodiacalReleasingSubPeriod {
  l2Periods: ZodiacalReleasingSubPeriod[];
}

/**
 * 纯算希腊化黄道释放法（Zodiacal Releasing）L1/L2 完整周期与解绑跃迁（Loosing of the Bond）。
 * 仅依据福点/精神点星座索引与儒略日计算，零星历开销。
 */
export function calculateZodiacalReleasingSchedule(input: {
  fortuneSignIndex: number;
  spiritSignIndex: number;
  natalJd: number;
  targetJd?: number;
  maxYears?: number;
}) {
  const fortuneSign = normalizeDegrees(input.fortuneSignIndex, 12);
  const spiritSign = normalizeDegrees(input.spiritSignIndex, 12);
  const maxYears = Math.max(1, input.maxYears ?? 90);
  const horizonJd = input.natalJd + maxYears * LEVEL_UNIT[1];
  const cycleEndJd = input.natalJd + FULL_ZR_CYCLE * LEVEL_UNIT[1];
  const targetJd = input.targetJd ?? input.natalJd;

  const buildLotSchedule = (lot: 'fortune' | 'spirit', lotSignIndex: number, startSignIndex: number) => {
    const l1Periods: ZodiacalReleasingL1Period[] = [];
    const loosingOfBondEvents: Array<{
      l1SignZh: string;
      l1StartDate: string;
      lbJumpDate: string;
      jumpFromSignZh: string;
      jumpToSignZh: string;
    }> = [];
    for (const l1 of releasingPeriods(1, startSignIndex, input.natalJd, cycleEndJd)) {
      if (l1.start >= horizonJd) break;
      const l2Periods: ZodiacalReleasingSubPeriod[] = [];
      let postBond = false;
      let previousL2Sign = l1.signIndex;
      const l1StartDate = jdToIsoUtc(l1.start).slice(0, 10);
      for (const l2 of releasingPeriods(2, l1.signIndex, l1.start, l1.end)) {
        if (l2.isLoosingOfBond) {
          postBond = true;
          if (l2.start <= horizonJd) {
            loosingOfBondEvents.push({
              l1SignZh: WESTERN_SIGNS_ZH[l1.signIndex],
              l1StartDate,
              lbJumpDate: jdToIsoUtc(l2.start).slice(0, 10),
              jumpFromSignZh: WESTERN_SIGNS_ZH[previousL2Sign],
              jumpToSignZh: WESTERN_SIGNS_ZH[l2.signIndex],
            });
          }
        }
        const rKey = TRADITIONAL_RULER_BY_SIGN[l2.signIndex];
        l2Periods.push({
          level: 2,
          signIndex: l2.signIndex,
          signZh: WESTERN_SIGNS_ZH[l2.signIndex],
          rulerZh: PLANET_NAMES_ZH[rKey] ?? rKey,
          startJd: l2.start,
          endJd: l2.end,
          startDate: jdToIsoUtc(l2.start).slice(0, 10),
          endDate: jdToIsoUtc(l2.end).slice(0, 10),
          isLoosingOfBond: l2.isLoosingOfBond,
          isPostBond: postBond,
          isPeakFromFortune: isAngularRelativeTo(l2.signIndex, fortuneSign),
          isPeakFromSpirit: isAngularRelativeTo(l2.signIndex, spiritSign),
        });
        previousL2Sign = l2.signIndex;
      }
      const l1RulerKey = TRADITIONAL_RULER_BY_SIGN[l1.signIndex];
      l1Periods.push({
        level: 1,
        signIndex: l1.signIndex,
        signZh: WESTERN_SIGNS_ZH[l1.signIndex],
        rulerZh: PLANET_NAMES_ZH[l1RulerKey] ?? l1RulerKey,
        startJd: l1.start,
        endJd: l1.end,
        startDate: l1StartDate,
        endDate: jdToIsoUtc(l1.end).slice(0, 10),
        isLoosingOfBond: false,
        isPostBond: false,
        isPeakFromFortune: isAngularRelativeTo(l1.signIndex, fortuneSign),
        isPeakFromSpirit: isAngularRelativeTo(l1.signIndex, spiritSign),
        l2Periods,
      });
    }
    const activeL1 = l1Periods.find((p) => p.startJd <= targetJd && targetJd < p.endJd) ?? null;
    const activeL2 = activeL1?.l2Periods.find((p) => p.startJd <= targetJd && targetJd < p.endJd) ?? null;
    return {
      lot,
      lotSignIndex,
      lotSignZh: WESTERN_SIGNS_ZH[lotSignIndex],
      releasingStartSignIndex: startSignIndex,
      releasingStartSignZh: WESTERN_SIGNS_ZH[startSignIndex],
      l1Periods,
      activeL1,
      activeL2,
      loosingOfBondEvents,
    };
  };

  const spiritStart = spiritSign === fortuneSign ? (spiritSign + 1) % 12 : spiritSign;
  return {
    unitDays: { l1: LEVEL_UNIT[1], l2: LEVEL_UNIT[2], fullCycleYears: FULL_ZR_CYCLE },
    fortune: buildLotSchedule('fortune', fortuneSign, fortuneSign),
    spirit: buildLotSchedule('spirit', spiritSign, spiritStart),
  };
}

export function calculateAstroZodiacalReleasing(
  natalJd: number,
  targetJd: number,
  latitude: number,
  longitude: number,
  zodiac: Zodiac = 'tropical',
  engine: Engine = embeddedEphemeris,
  lotOfFortuneMode: 'sect-reversed' | 'ptolemy-constant' = 'sect-reversed',
  precomputedLots?: { dayChart: boolean; fortuneSignIndex: number; spiritSignIndex: number },
) {
  let dayChart: boolean;
  let spiritSignIndex: number;
  let fortuneSignIndex: number;
  if (precomputedLots) {
    dayChart = precomputedLots.dayChart;
    fortuneSignIndex = normalizeDegrees(precomputedLots.fortuneSignIndex, 12);
    spiritSignIndex = normalizeDegrees(precomputedLots.spiritSignIndex, 12);
  } else {
    const { asc } = engine.chartAt(natalJd, latitude, canonicalMeridian(longitude), { zodiac }).angles;
    dayChart = isDayChart(engine, natalJd, latitude, canonicalMeridian(longitude));
    const sun = engine.longitude('sun', natalJd, { zodiac });
    const moon = engine.longitude('moon', natalJd, { zodiac });
    const lots = lotPair(asc, sun, moon, dayChart, lotOfFortuneMode);
    spiritSignIndex = Math.floor(normalizeDegrees(lots.spirit) / 30);
    fortuneSignIndex = Math.floor(normalizeDegrees(lots.fortune) / 30);
  }

  const maxYears = Math.max(90, (targetJd - natalJd) / LEVEL_UNIT[1]);
  const schedule = calculateZodiacalReleasingSchedule({
    fortuneSignIndex,
    spiritSignIndex,
    natalJd,
    targetJd,
    maxYears,
  });

  const buildLot = (
    lot: 'spirit' | 'fortune',
    lotSchedule: typeof schedule.spirit,
  ) => {
    const { lotSignIndex, releasingStartSignIndex, loosingOfBondEvents } = lotSchedule;
    const levelEntries = [];
    let span = { signIndex: releasingStartSignIndex, start: natalJd, end: natalJd + FULL_ZR_CYCLE * LEVEL_UNIT[1] };
    for (const level of [1, 2, 3, 4] as const) {
      const active = [...releasingPeriods(level, span.signIndex, span.start, span.end)]
        .find((period) => period.start <= targetJd && targetJd < period.end);
      if (!active) break;
      span = active;
      const { signIndex } = active;
      const rulerKey = TRADITIONAL_RULER_BY_SIGN[signIndex];
      levelEntries.push({
        level,
        signIndex,
        signZh: WESTERN_SIGNS_ZH[signIndex],
        rulerZh: PLANET_NAMES_ZH[rulerKey] ?? rulerKey,
        isPeakFromFortune: isAngularRelativeTo(signIndex, fortuneSignIndex),
        isPeakFromSpirit: isAngularRelativeTo(signIndex, spiritSignIndex),
        startJd: active.start,
        endJd: active.end,
        startDate: jdToIsoUtc(active.start).slice(0, 10),
        endDate: jdToIsoUtc(active.end).slice(0, 10),
        isLoosingOfBond: active.isLoosingOfBond,
      });
    }

    const peakSummary = levelEntries
      .filter((lv) => lv.isPeakFromFortune || lv.isPeakFromSpirit)
      .map(
        (lv) =>
          `L${lv.level} ${lv.signZh}（${[
            lv.isPeakFromFortune ? '福点四正巅峰' : '',
            lv.isPeakFromSpirit ? '精神点四正活跃' : '',
          ]
            .filter(Boolean)
            .join('+')}）`,
      );

    return {
      lot,
      lotZh: copy.lotNames[lot],
      lotSignIndex,
      lotSignZh: WESTERN_SIGNS_ZH[lotSignIndex],
      releasingStartSignIndex,
      releasingStartSignZh: WESTERN_SIGNS_ZH[releasingStartSignIndex],
      activeLevels: levelEntries,
      loosingOfBondEvents,
      peakSummary,
    };
  };

  const spirit = buildLot('spirit', schedule.spirit);
  const fortune = buildLot('fortune', schedule.fortune);

  return {
    isDayChart: dayChart,
    sectZh: dayChart ? ('日生盘' as const) : ('夜生盘' as const),
    spirit,
    fortune,
    schedule,
    summaryText:
      `${dayChart ? '日生盘' : '夜生盘'}｜精神点（${spirit.lotSignZh}${spirit.releasingStartSignIndex === spirit.lotSignIndex ? '' : `，与福点同座，自${spirit.releasingStartSignZh}释放`}）当前：${spirit.activeLevels.map((l) => `L${l.level}:${l.signZh}`).join(' > ') || '超出周期'}；` +
      `福点（${fortune.lotSignZh}）当前：${fortune.activeLevels.map((l) => `L${l.level}:${l.signZh}`).join(' > ') || '超出周期'}。`,
  };
}
