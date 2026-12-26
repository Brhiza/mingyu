import { inputError } from '../../core/domain-error-base';
import tables from './data/pillars-tables.json';
import { pillarPositions as keys } from './pillar-labels';
import { SolarDay, SolarTime } from 'tyme4ts';
import { createTimezoneOffsetReader, getCivilDateTimeAtFixedOffset, resolveCivilDayWindow } from '../shared/civil-time';
import { getDivinationTime, getMonthLeaderByZhongqi, getSolarTermName } from '../calendar';
import { chinaDstAdvisory, correctBirthClock, resolveBirthClock } from '../birth-time';
import {
  type EarthRule,
  type EarthlyBranch,
  LIUHE_MAP,
  getBranchIndex,
  getBranchWuxing,
  getBranchYinYang,
  getHiddenStems,
  getLifeStage,
  getNayin,
  getSixtyCycleIndex,
  getSixtyCycleName,
  getStemIndex,
  getStemWuxing,
  getStemYinYang,
  getTenStar,
  getVoidBranches,
  getYearSixtyCycle,
  getYinOffsetGanZhi,
  stepSixtyCycle,
} from '../ganzhi-foundation';
import type { StaticDatasetLoader } from '../../data/loaders/static-data';
import { resolveBaziRules } from '../defaults';
import { resolveBaziDayHour } from './day-hour';
import { adjustedLunarMonthIndex, ziweiSoulBodyOffsets } from '../ziwei/birth-offsets';
import { getMonthCommanderAt, type BaziCommanderMode } from './season';
import { buildNatalFacts } from './natal-facts';
import type { BaziPatternMode } from './pattern';
import { ensureClimateRulesLoaded } from './climate';
import { buildNatalDirections, buildNatalPatterns } from './natal-analysis';
import { buildPatternEvidence } from './pattern-evidence';
import {
  calculateBaziShensha,
  type BaziDeXiuMode,
  type BaziGuChenMode,
  type BaziHongYanMode,
  type BaziKongWangMode,
  type BaziSanQiMode,
  type BaziShenshaBaseMode,
  type BaziTianGuanMode,
  type BaziTianLuoMode,
  type BaziTianYiMode,
  type BaziTongZiMode,
  type BaziXueTangMode,
  type BaziYangRenMode,
} from './shensha';

export interface BaziBirth {
  year: number; month: number; day: number;
  calendar?: 'solar' | 'lunar';
  leapMonth?: boolean;
  clock: { kind: 'exact'; hour: number; minute: number; second: number } | { kind: 'shichen'; index: number };
  timezone?: number;
  timeZoneId?: string;
  applyChinaDst?: boolean;
  timeStandard?: 'civil' | 'true-solar';
  longitude?: number;
}
export interface BaziPillar {
  ganZhi: string; gan: string; zhi: string;
  stemElement: string; branchElement: string;
  stemYinYang: string; branchYinYang: string;
  tenGod: string; hiddenStems: Array<{ stem: string; tenGod: string }>;
  naYin: string; voidBranches: string[]; lifeStage: string; selfLifeStage: string;
  earthRule?: EarthRule;
}
export type PillarName = 'year' | 'month' | 'day' | 'hour';
export type PillarNames = Record<PillarName, string>;
export interface BaziRules {
  yearBoundary?: 'lichun' | 'lunar-new-year' | 'dongzhi';
  ziHourMode?: '23:00' | 'split-zi';
  nightZiStemMode?: 'next-day' | 'current-day';
  solarTermMode?: 'exact-instant' | 'civil-day';
  patternMode?: BaziPatternMode;
  includeExtraPalaces?: boolean;
  mingGongMethod?: 'traditional' | 'solar-position' | 'ziwei-sync';
  kongWangMode?: BaziKongWangMode;
  fortuneRule?: 'exact-3days' | 'round-day';
  yangRenMode?: BaziYangRenMode;
  shenshaBaseMode?: BaziShenshaBaseMode;
  xueTangMode?: BaziXueTangMode;
  tianYiMode?: BaziTianYiMode;
  tianGuanMode?: BaziTianGuanMode;
  hongYanMode?: BaziHongYanMode;
  tongZiMode?: BaziTongZiMode;
  deXiuMode?: BaziDeXiuMode;
  tianLuoMode?: BaziTianLuoMode;
  sanQiMode?: BaziSanQiMode;
  guChenMode?: BaziGuChenMode;
  commanderMode?: BaziCommanderMode;
  earthRule?: EarthRule;
}
export interface BaziExtraPalaces {
  mingGong: BaziPillar;
  shenGong: BaziPillar;
  taiYuan: BaziPillar;
  taiXi: BaziPillar;
  mingGongCalibers: {
    method: NonNullable<BaziRules['mingGongMethod']>;
    traditional: BaziPillar;
    solarPosition: BaziPillar;
    ziweiSync: BaziPillar;
    ziweiSyncShenGong: BaziPillar;
  };
}
const { timePeriods } = tables;

function toSolarTimeAtOffset(timestamp: number, timezoneOffset = 8) {
  const d = new Date(timestamp + timezoneOffset * 3_600_000);
  return SolarTime.fromYmdHms(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate(), d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds());
}

export function resolveBaziTermTimestamp(
  utcTimestamp: number,
  solarTermMode?: BaziRules['solarTermMode'],
  timezoneOffset = 8,
  timeZoneId?: string,
) {
  if (solarTermMode !== 'civil-day') return utcTimestamp;
  const zone = timeZoneId?.trim();
  const offset = zone ? createTimezoneOffsetReader(zone)(utcTimestamp) : timezoneOffset;
  const { year, month, day } = getCivilDateTimeAtFixedOffset(new Date(utcTimestamp), offset);
  return resolveCivilDayWindow({ year, month, day, timezone: offset, timeZoneId: zone || undefined }).endUtcMs - 1000;
}

export function resolveBaziYearGanZhi(termTimestamp: number, defaultYear: string, yearBoundary?: BaziRules['yearBoundary'], timezoneOffset = 8, civilTimestamp = termTimestamp) {
  if (!yearBoundary || yearBoundary === 'lichun') return defaultYear;
  if (yearBoundary === 'lunar-new-year') {
    // 跨时区回拨时，当地日末与出生刻的 UTC 偏移可能不同。正月初一只认出生当地日期。
    return getYearSixtyCycle(toSolarTimeAtOffset(civilTimestamp, timezoneOffset).getSolarDay().getLunarDay().getYear());
  }
  // tyme4ts 的 SolarTime.getTerm() 以北京时间标定，此处传入已按当地时区折算过 civil-day 的 termTimestamp 并投影到 +8 查当前节气。
  const termName = toSolarTimeAtOffset(termTimestamp, 8).getTerm().getName();
  return termName === '冬至' || termName === '小寒' || termName === '大寒' ? stepSixtyCycle(defaultYear, 1) : defaultYear;
}

export { resolveBaziDayHour };

const lunarDayByYmdCache = new Map<number, { signedMonth: number; day: number }>();

function cachedLunarMonthDay(year: number, month: number, day: number) {
  const key = year * 512 + month * 32 + day;
  let cached = lunarDayByYmdCache.get(key);
  if (!cached) {
    const lunarDay = SolarDay.fromYmd(year, month, day).getLunarDay();
    cached = { signedMonth: lunarDay.getMonth(), day: lunarDay.getDay() };
    if (lunarDayByYmdCache.size >= 256) lunarDayByYmdCache.delete(lunarDayByYmdCache.keys().next().value!);
    lunarDayByYmdCache.set(key, cached);
  }
  return cached;
}

export function buildExtraPalaces(
  names: PillarNames,
  termTimestamp: number,
  dayMaster: string,
  mingGongMethod: BaziRules['mingGongMethod'] = 'traditional',
  earthRule?: EarthRule,
  ziweiClock?: { year: number; month: number; day: number; hour: number; minute: number; second: number; ziHourMode?: BaziRules['ziHourMode'] },
): BaziExtraPalaces {
  const yearStemIdx = getStemIndex(names.year[0]);
  const monthIdx = getSixtyCycleIndex(names.month);
  const monthStemIdx = monthIdx % 10;
  const monthBranchIdx = monthIdx % 12;
  const dayIdx = getSixtyCycleIndex(names.day);
  const dayStemIdx = dayIdx % 10;
  const dayBranchIdx = dayIdx % 12;
  const hourBranchIdx = getBranchIndex(names.hour[1]);

  const solarPosBranch = getBranchIndex(LIUHE_MAP[getMonthLeaderByZhongqi(termTimestamp) as EarthlyBranch]);
  const traditionalOffset = (27 - monthBranchIdx - hourBranchIdx) % 12;
  const solarPosOffset = (27 - solarPosBranch - hourBranchIdx) % 12;
  const traditionalShenOffset = (11 + monthBranchIdx + hourBranchIdx) % 12;

  const lunarDay = ziweiClock
    ? (() => {
        if (ziweiClock.ziHourMode !== 'split-zi' && ziweiClock.hour === 23) {
          const next = new Date(Date.UTC(ziweiClock.year, ziweiClock.month - 1, ziweiClock.day + 1));
          return cachedLunarMonthDay(next.getUTCFullYear(), next.getUTCMonth() + 1, next.getUTCDate());
        }
        return cachedLunarMonthDay(ziweiClock.year, ziweiClock.month, ziweiClock.day);
      })()
    : (() => {
        const d = new Date(termTimestamp + 8 * 3_600_000);
        return cachedLunarMonthDay(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
      })();
  const rawLunarMonth = lunarDay.signedMonth;
  // 八字的紫微同步法固定闰月十六日起算下月，不继承其他盘的闰月选项。
  const ziweiMonthOffset = adjustedLunarMonthIndex({
    lunarMonth: Math.abs(rawLunarMonth), lunarDay: lunarDay.day, isLeap: rawLunarMonth < 0,
  }, hourBranchIdx, 'split-15');
  const { soulIndex: ziweiSoulOffset, bodyIndex: ziweiBodyOffset } = ziweiSoulBodyOffsets(ziweiMonthOffset, hourBranchIdx);

  const pillarFromYinOffset = (offset: number) =>
    buildPillarFact(getYinOffsetGanZhi(yearStemIdx, offset), dayMaster, false, earthRule);

  const traditionalMing = pillarFromYinOffset(traditionalOffset);
  const solarPosMing = pillarFromYinOffset(solarPosOffset);
  const ziweiSyncMing = pillarFromYinOffset(ziweiSoulOffset);
  const traditionalShen = pillarFromYinOffset(traditionalShenOffset);
  const ziweiSyncShen = pillarFromYinOffset(ziweiBodyOffset);

  const mingGong = mingGongMethod === 'solar-position'
    ? solarPosMing
    : mingGongMethod === 'ziwei-sync'
      ? ziweiSyncMing
      : traditionalMing;
  const shenGong = mingGongMethod === 'ziwei-sync' ? ziweiSyncShen : traditionalShen;
  const taiYuanName = getSixtyCycleName(((monthStemIdx + 1) % 10) * 6 - ((monthBranchIdx + 3) % 12) * 5);
  const taiXiName = getSixtyCycleName(((dayStemIdx + 5) % 10) * 6 + dayBranchIdx * 5 - 65);

  return {
    mingGong,
    shenGong,
    taiYuan: buildPillarFact(taiYuanName, dayMaster, false, earthRule),
    taiXi: buildPillarFact(taiXiName, dayMaster, false, earthRule),
    mingGongCalibers: {
      method: mingGongMethod,
      traditional: traditionalMing,
      solarPosition: solarPosMing,
      ziweiSync: ziweiSyncMing,
      ziweiSyncShenGong: ziweiSyncShen,
    },
  };
}

const pillarFacts = new Map<string, BaziPillar>();

/** 从四柱计算藏干、十神、纳音、旬空及十二长生；不包含旺衰或格局判断。 */
export function buildPillarFact(name: string, dayMasterName: string, isDayMaster = false, earthRule?: EarthRule): BaziPillar {
  const key = `${name}/${dayMasterName}/${isDayMaster}/${earthRule ?? ''}`;
  let fact = pillarFacts.get(key);
  if (!fact) {
    fact = computePillarFact(name, dayMasterName, isDayMaster, earthRule);
    if (pillarFacts.size >= 2048) pillarFacts.delete(pillarFacts.keys().next().value!);
    pillarFacts.set(key, fact);
  }
  return { ...fact, hiddenStems: fact.hiddenStems.map((item) => ({ ...item })), voidBranches: [...fact.voidBranches] };
}

function computePillarFact(name: string, dayMasterName: string, isDayMaster: boolean, earthRule?: EarthRule): BaziPillar {
  getSixtyCycleIndex(name);
  const stem = name[0];
  const branch = name[1];
  return {
    ganZhi: name,
    gan: stem,
    zhi: branch,
    stemElement: getStemWuxing(stem),
    branchElement: getBranchWuxing(branch),
    stemYinYang: getStemYinYang(stem),
    branchYinYang: getBranchYinYang(branch),
    tenGod: isDayMaster ? '日主' : getTenStar(dayMasterName, stem),
    hiddenStems: getHiddenStems(branch).map((hidden) => ({ stem: hidden, tenGod: getTenStar(dayMasterName, hidden) })),
    naYin: getNayin(name),
    voidBranches: getVoidBranches(name),
    lifeStage: getLifeStage(dayMasterName, branch, earthRule ? { earthRule } : undefined),
    selfLifeStage: getLifeStage(stem, branch, earthRule ? { earthRule } : undefined),
    ...(isDayMaster && earthRule && earthRule !== 'follow-fire' ? { earthRule } : {}),
  };
}

export function buildPillarFacts(names: PillarNames, earthRule?: EarthRule): Record<PillarName, BaziPillar> {
  getSixtyCycleIndex(names.day);
  const dayMaster = names.day[0];
  return Object.fromEntries(keys.map((key) => [key, buildPillarFact(names[key], dayMaster, key === 'day', earthRule)])) as Record<PillarName, BaziPillar>;
}

/** 解析出生钟表和四柱边界，可用于只需要干支的计算。 */
export async function resolveBaziPillarClock(birth: BaziBirth, rules?: BaziRules) {
  if (!Number.isInteger(birth.year) || birth.year < 1900 || birth.year > 2100) throw inputError('出生年份须在 1900 至 2100 之间。');
  if (!birth.clock || !['exact', 'shichen'].includes(birth.clock.kind)) throw inputError('须提供明确时分秒或时辰。');
  if (birth.clock.kind === 'shichen' && birth.timeStandard === 'true-solar') throw inputError('真太阳时须提供精确出生时分秒。');
  let hour: number, minute: number, second: number;
  if (birth.clock.kind === 'exact') ({ hour, minute, second } = birth.clock);
  else {
    if (!Number.isInteger(birth.clock.index) || !timePeriods[birth.clock.index]) throw inputError('出生时辰索引须在 0 至 12 之间。');
    [hour, minute] = timePeriods[birth.clock.index]; second = 0;
  }
  const clock = { year: birth.year, month: birth.month, day: birth.day, hour, minute, second, calendar: birth.calendar, leapMonth: birth.leapMonth, timezone: birth.timezone, timeZoneId: birth.timeZoneId, applyChinaDst: birth.applyChinaDst, timeStandard: birth.timeStandard, longitude: birth.longitude };
  const resolved = resolveBirthClock(clock);
  const chinaDstWarning = chinaDstAdvisory(clock);
  const { timestamp: corrected, correction: trueSolar } = await correctBirthClock(clock, resolved);
  const resolvedRules = resolveBaziRules(rules);
  const civilTimezone = 'civilTimezone' in resolved ? resolved.civilTimezone : resolved.timezone;
  const termTimestamp = resolveBaziTermTimestamp(resolved.utcTimestamp, resolvedRules.solarTermMode, civilTimezone, birth.timeZoneId);
  const actual = getDivinationTime(new Date(termTimestamp));
  const calculationClock = getCivilDateTimeAtFixedOffset(new Date(corrected), resolved.timezone);
  const dayHour = resolveBaziDayHour(calculationClock, resolvedRules);
  const names: PillarNames = {
    year: resolveBaziYearGanZhi(termTimestamp, actual.ganzhi.year, resolvedRules.yearBoundary, civilTimezone, resolved.utcTimestamp),
    month: actual.ganzhi.month,
    day: dayHour.day,
    hour: dayHour.hour,
  };
  return { names, resolved, civilTimezone, chinaDstWarning, trueSolar, resolvedRules, termTimestamp, calculationClock };
}

export async function calculateBaziPillars(birth: BaziBirth, gender?: 'male' | 'female', rules?: BaziRules, staticDataset?: StaticDatasetLoader) {
  const { names, resolved, civilTimezone, chinaDstWarning, trueSolar, resolvedRules, termTimestamp, calculationClock } = await resolveBaziPillarClock(birth, rules);
  const pillars = buildPillarFacts(names, resolvedRules.earthRule);
  const monthCommander = getMonthCommanderAt(termTimestamp, resolvedRules.commanderMode);
  const { patternOverview, usefulBaseline, ...patterns } = buildNatalPatterns(pillars, monthCommander.stem, resolvedRules.patternMode);
  const climateRules = await ensureClimateRulesLoaded(staticDataset);
  const directions = buildNatalDirections(pillars, { ...patterns, patternOverview, usefulBaseline },
    monthCommander.stem, getSolarTermName(termTimestamp), climateRules);
  const extraPalaces = !resolvedRules.includeExtraPalaces
    ? undefined
    : buildExtraPalaces(names, termTimestamp, pillars.day.gan, resolvedRules.mingGongMethod, resolvedRules.earthRule, { ...calculationClock, ziHourMode: resolvedRules.ziHourMode });
  return {
    input: birth,
    basis: { precision: birth.clock.kind, localDateTime: resolved.localDateTime, utcTimestamp: resolved.utcTimestamp, timezone: resolved.timezone,
      ...(civilTimezone !== resolved.timezone ? { civilTimezone } : {}),
      ...(birth.timeZoneId ? { timeZoneId: birth.timeZoneId } : {}),
      ...('usedChinaDstCorrection' in resolved && resolved.usedChinaDstCorrection ? { usedChinaDstCorrection: true } : {}),
      ...(chinaDstWarning ? { chinaDstWarning } : {}),
      timeStandard: birth.timeStandard ?? 'civil',
      calculationClock, ...(resolvedRules.earthRule !== 'follow-fire' ? { earthRule: resolvedRules.earthRule } : {}), ...(trueSolar ? { trueSolar } : {}),
      ...(birth.clock.kind === 'shichen' ? { limitation: '时辰按区间中点作为示例；区间内可能跨节气、司权或换日，不能据此断言全部时刻相同。' } : {}) },
    pillars,
    ...(extraPalaces ? { extraPalaces } : {}),
    natalFacts: buildNatalFacts(pillars, monthCommander.stem),
    shensha: calculateBaziShensha(pillars, gender, undefined, resolvedRules),
    ...patterns,
    patternEvidence: buildPatternEvidence(pillars, patternOverview, monthCommander.stem, patterns.strength.status),
    patternOverview,
    usefulBaseline,
    ...directions,
    monthCommander,
  };
}
