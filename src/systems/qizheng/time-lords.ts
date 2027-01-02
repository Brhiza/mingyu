import timeLordsData from './time-lords-tables.json';
import { EARTHLY_BRANCHES, getDivinationTime, getStemYinYang } from '../calendar';
import { getTwentyEightStarSevenStar, getYearSixtyCycle } from '../ganzhi-foundation';
import { createTimezoneOffsetReader, createUtcTimestamp, getCivilDateTimeAtFixedOffset, resolveWallClockWithDstPolicy } from '../shared/civil-time';
import { locateMansion, type QizhengMansionBoundary } from './mansions';
import { inputError } from '../../core/domain-error-base';

type Palace = { palace: string; signIndex: number; signBranch: string };
export type QizhengMajorLimit = Palace & { years: number; startAge: number; endAge: number; startNominalAge: number; endNominalAge: number };
const years: Record<string, number> = timeLordsData.years;
const standardMingGongYears = 15;

export function qizhengMinorLimit(palaces: readonly Palace[], birthBranch: string, flowBranch: string, nominalAge: number) {
  const delta = (EARTHLY_BRANCHES.indexOf(flowBranch) - EARTHLY_BRANCHES.indexOf(birthBranch) + 12) % 12;
  return { ...palaces[delta], nominalAge };
}

/** 年支对照采用该年立春后的年支，出生年以出生瞬时为锚点。 */
export function qizhengAnnualMinorLimit(palaces: readonly Palace[], birthYear: number, birthGanZhi: string, year: number) {
  const ganZhi = year === birthYear ? birthGanZhi : getYearSixtyCycle(year);
  return { ganZhi, ...qizhengMinorLimit(palaces, birthGanZhi[1], ganZhi[1], year - birthYear + 1) };
}

function birthdayAnniversaryUtc(
  birth: ReturnType<typeof getCivilDateTimeAtFixedOffset>,
  targetYear: number,
  birthCivilTimezone: number,
  offsetAt?: (timestamp: number) => number,
) {
  const lastDay = new Date(createUtcTimestamp(targetYear, birth.month, 0)).getUTCDate();
  const birthdayDay = Math.min(birth.day, lastDay);
  const birthday = createUtcTimestamp(targetYear, birth.month - 1, birthdayDay, birth.hour, birth.minute, birth.second);
  const hour = 3_600_000;
  if (offsetAt && targetYear > birth.year) {
    return resolveWallClockWithDstPolicy(birthday, offsetAt);
  }
  return birthday - birthCivilTimezone * hour;
}

/** 出生地民用生日与出生钟点到达后，洞微小限顺进一宫。 */
export function qizhengBirthdayMinorLimit(palaces: readonly Palace[], birthTimestamp: number, flowTimestamp: number, birthCivilTimezone: number, flowCivilTimezone: number, timeZoneId?: string) {
  const birth = getCivilDateTimeAtFixedOffset(new Date(birthTimestamp), birthCivilTimezone);
  const flow = getCivilDateTimeAtFixedOffset(new Date(flowTimestamp), flowCivilTimezone);
  const offsetAt = timeZoneId ? createTimezoneOffsetReader(timeZoneId) : undefined;
  const anniversary = birthdayAnniversaryUtc(birth, flow.year, birthCivilTimezone, offsetAt);
  const completedAge = Math.max(0, flow.year - birth.year - Number(flowTimestamp < anniversary));
  return { ...palaces[completedAge % 12], completedAge, nominalAge: completedAge + 1 };
}

/** 同一民用年内生日换宫的另一侧。年首零点即换岁时，本年没有生日前段。 */
export function qizhengBirthdayCounterpart(
  palaces: readonly Palace[], birthTimestamp: number, year: number, completedAge: number,
  birthCivilTimezone: number, timeZoneId?: string,
) {
  const birth = getCivilDateTimeAtFixedOffset(new Date(birthTimestamp), birthCivilTimezone);
  if (year <= birth.year) return;
  const offsetAt = timeZoneId ? createTimezoneOffsetReader(timeZoneId) : undefined;
  const change = birthdayAnniversaryUtc(birth, year, birthCivilTimezone, offsetAt);
  const before = completedAge === year - birth.year;
  const instant = before ? change - 1 : change;
  const offset = offsetAt?.(instant) ?? birthCivilTimezone;
  if (instant < birthTimestamp || getCivilDateTimeAtFixedOffset(new Date(instant), offset).year !== year) return;
  const minor = qizhengBirthdayMinorLimit(palaces, birthTimestamp, instant, birthCivilTimezone, offset, timeZoneId);
  if (minor.completedAge === completedAge) return;
  return { ...minor, side: before ? '生日前' : '生日后' };
}

function exactBirthdayElapsedAge(
  birthTimestamp: number,
  flowTimestamp: number,
  birthCivilTimezone: number,
  flowCivilTimezone: number,
  timeZoneId?: string,
) {
  if (flowTimestamp <= birthTimestamp) return 0;
  const birth = getCivilDateTimeAtFixedOffset(new Date(birthTimestamp), birthCivilTimezone);
  const flow = getCivilDateTimeAtFixedOffset(new Date(flowTimestamp), flowCivilTimezone);
  const offsetAt = timeZoneId ? createTimezoneOffsetReader(timeZoneId) : undefined;
  const thisYear = birthdayAnniversaryUtc(birth, flow.year, birthCivilTimezone, offsetAt);
  const completedAge = Math.max(0, flow.year - birth.year - Number(flowTimestamp < thisYear));
  const lastAnniversary = completedAge === 0
    ? birthTimestamp
    : birthdayAnniversaryUtc(birth, birth.year + completedAge, birthCivilTimezone, offsetAt);
  const nextAnniversary = birthdayAnniversaryUtc(birth, birth.year + completedAge + 1, birthCivilTimezone, offsetAt);
  const span = nextAnniversary - lastAnniversary;
  const fraction = span > 0 ? Math.max(0, Math.min(1 - 1e-12, (flowTimestamp - lastAnniversary) / span)) : 0;
  return completedAge + fraction;
}

export function resolveDongweiMajorLimit(
  limits: readonly QizhengMajorLimit[],
  mingDegree: number,
  boundaries: readonly QizhengMansionBoundary[],
  age: number,
  isNominalAge = true,
) {
  const totalCycleYears = limits.at(-1)?.endAge;
  if (totalCycleYears === undefined || !Number.isFinite(totalCycleYears) || totalCycleYears <= 0 ||
    !Number.isFinite(age) || !Number.isFinite(mingDegree)) throw new Error('洞微限度需要有效年龄、命度及年分。');
  const ageOffset = isNominalAge ? 1 : 0;
  const referenceAge = Math.max(ageOffset, age);
  let cycleIndex = Math.floor((referenceAge - ageOffset) / totalCycleYears);
  // 用调用者的年龄刻度比较交限，避免虚岁减一后跨过浮点边界。
  if (referenceAge >= (cycleIndex + 1) * totalCycleYears + ageOffset) cycleIndex += 1;
  else if (referenceAge < cycleIndex * totalCycleYears + ageOffset) cycleIndex -= 1;
  const cycleStartAge = cycleIndex * totalCycleYears;
  const effectiveAge = referenceAge - (cycleStartAge + ageOffset);
  const active = limits.find((item) => referenceAge < cycleStartAge + (isNominalAge ? item.endNominalAge : item.endAge)) ?? limits.at(-1)!;
  const progress = Math.max(0, Math.min(1, (referenceAge - (cycleStartAge + active.startAge + ageOffset)) / active.years));
  const degreeInPalace = (active.startAge === 0 ? mingDegree : 30) * (1 - progress);
  const limitLongitude = (active.signIndex * 30 + degreeInPalace) % 360;
  const { xiu, xiuDegree } = locateMansion(limitLongitude, boundaries);
  return {
    ...active,
    startAge: cycleStartAge + active.startAge, endAge: cycleStartAge + active.endAge,
    startNominalAge: cycleStartAge + active.startAge + 1, endNominalAge: cycleStartAge + active.endAge + 1,
    effectiveAge, cycleNumber: cycleIndex + 1, isPostCycle: cycleIndex > 0,
    progress, degreeInPalace, limitLongitude, limitXiu: xiu, limitXiuDegree: xiuDegree, limitDuZhu: getTwentyEightStarSevenStar(xiu),
  };
}

/** 列出洞微大限各宫交限精确年龄边界（含周岁与虚岁），用于交限衔接校验。 */
export function listDongweiHandovers(limits: readonly QizhengMajorLimit[], cycle = 1) {
  const total = limits.at(-1)?.endAge ?? 0;
  const offset = Math.max(0, cycle - 1) * total;
  return limits.map((item) => ({
    palace: item.palace,
    signBranch: item.signBranch,
    years: item.years,
    handoverElapsedAge: offset + item.startAge,
    endElapsedAge: offset + item.endAge,
    handoverNominalAge: offset + item.startNominalAge,
    endNominalAge: offset + item.endNominalAge,
  }));
}

/** 实测命度与宿界成对提供时起洞微大限，缺省保留命宫十五年的定式参考。 */
export function timeLords(input: {
  gender?: 'male' | 'female'; birthYear: number; flowYear: number; birthTimestamp: number; flowTimestamp: number; palaces: readonly Palace[];
  mingDu?: { degreeInSign: number }; mansionBoundaries?: readonly QizhengMansionBoundary[];
  birthTimezone?: number; flowTimezone?: number; timeZoneId?: string;
  referenceNominalAge?: number; isNominalAge?: boolean;
}) {
  if (input.palaces.length !== 12) throw new Error('行限需要完整十二宫。');
  if (input.flowTimestamp < input.birthTimestamp || input.flowYear < input.birthYear) throw inputError('行限的流曜时刻不得早于出生时刻。', 'flow');
  const birthYear = getDivinationTime(new Date(input.birthTimestamp)).ganzhi.year;
  const flowYear = getDivinationTime(new Date(input.flowTimestamp)).ganzhi.year;
  const birthBranch = birthYear[1], flowBranch = flowYear[1], civilNominalAge = input.flowYear - input.birthYear + 1;
  const isNominalAge = input.isNominalAge ?? true;
  const birthTz = input.birthTimezone ?? 0;
  const flowTz = input.flowTimezone ?? birthTz;
  const elapsedAgeYears = exactBirthdayElapsedAge(input.birthTimestamp, input.flowTimestamp, birthTz, flowTz, input.timeZoneId);
  const referenceAge = input.referenceNominalAge ?? civilNominalAge - (isNominalAge ? 0 : 1);
  if (!Number.isFinite(referenceAge)) throw new Error('行限年龄无效。');
  const age = Math.max(1, referenceAge + (isNominalAge ? 0 : 1));
  const currentMinorLimit = qizhengBirthdayMinorLimit(input.palaces, input.birthTimestamp, input.flowTimestamp, birthTz, flowTz, input.timeZoneId);
  const lichunMinorLimit = qizhengMinorLimit(input.palaces, birthBranch, flowBranch, age);
  const annualPalace = input.palaces.find((palace) => palace.signBranch === flowBranch);
  if (!annualPalace) throw new Error('流年地支无法对应本命十二宫。');
  const majorPalaceYears = Array.from({ length: 12 }, (_, step) => {
    const palace = input.palaces[(12 - step) % 12], value = step === 0 ? null : years[palace.palace];
    if (value === undefined) throw new Error('洞微年分宫名无效。');
    return { ...palace, years: value };
  });
  let cursorAge = 1;
  const standardLimits = majorPalaceYears.map((item, step) => {
    const span = step === 0 ? standardMingGongYears : item.years!;
    const startAge = cursorAge;
    const endAge = cursorAge + span;
    cursorAge = endAge;
    return { palace: item.palace, signIndex: item.signIndex, signBranch: item.signBranch, years: span, startAge, endAge };
  });
  const totalSpan = cursorAge - 1;
  const cycleAge = ((age - 1) % totalSpan) + 1;
  const activeStandardLimit = standardLimits.find((item) => cycleAge >= item.startAge && cycleAge < item.endAge) ?? standardLimits.at(-1)!;
  let measured = null;
  if (input.mingDu && input.mansionBoundaries) {
    if (!Number.isFinite(input.mingDu.degreeInSign)) throw new Error('洞微命度无效。');
    const mingDegree = Math.max(0, Math.min(30, input.mingDu.degreeInSign));
    const mingYears = 10 + mingDegree / 3;
    let startAge = 0;
    const majorLimits = majorPalaceYears.map((item) => {
      const years = item.years ?? mingYears;
      const endAge = startAge + years;
      const limit = { ...item, years, startAge, endAge, startNominalAge: startAge + 1, endNominalAge: endAge + 1 };
      startAge = endAge;
      return limit;
    });
    const majorLimitAge = input.referenceNominalAge === undefined ? elapsedAgeYears : referenceAge;
    const majorLimitIsNominal = input.referenceNominalAge === undefined ? false : isNominalAge;
    const currentMajorLimit = resolveDongweiMajorLimit(majorLimits, mingDegree, input.mansionBoundaries, majorLimitAge, majorLimitIsNominal);
    const dongweiHandovers = listDongweiHandovers(majorLimits, currentMajorLimit.cycleNumber);
    measured = {
      mingDegree,
      mingYears,
      childLimitEndNominalAge: Math.round(mingYears + 1),
      childLimit: {
        status: '约数' as const,
        startNominalAge: 1,
        endAgeYears: mingYears,
        endNominalAge: Math.round(mingYears + 1),
        basis: '命宫近似式 10 + 宫内命度 / 3（约数，不等同于各派精确出童限岁数）' as const,
      },
      mingGongMajorLimit: majorLimits[0] ?? null,
      totalCycleYears: startAge,
      majorLimits,
      dongweiHandovers,
      currentMajorLimit,
      cycleNumber: currentMajorLimit.cycleNumber,
      isPostCycle: currentMajorLimit.isPostCycle,
    };
  }
  return { yearStem: birthYear[0], yearStemYinYang: getStemYinYang(birthYear[0]), birthBranch, ...(input.gender ? { gender: input.gender } : {}), direction: '顺行' as const, nominalAge: age,
    elapsedAgeYears,
    model: '洞微年分' as const, mingDegree: null, mingYears: null, childLimitEndNominalAge: null, childLimit: null, mingGongMajorLimit: null, totalCycleYears: null,
    currentMajorLimit: null, majorLimits: [], dongweiHandovers: [], cycleNumber: null, isPostCycle: false, ...measured, majorPalaceYears,
    majorLimitStatus: measured ? '按实测命度起洞微大限' as const : '按洞微百岁定式推算' as const,
    dongweiStandard: { role: '参考' as const, mingGongYears: standardMingGongYears, totalCycleYears: totalSpan, limits: standardLimits, activeLimit: activeStandardLimit },
    currentMinorLimit, lichunMinorLimit, annualGanZhi: flowYear, annualBranch: flowBranch, annualPalace,
    minorLimitBasis: '洞微小限按出生地民用生日及钟点换岁，出生起命宫，每满一周岁顺进一宫。闰日生日在平年按二月末。太岁与年支对照按立春。',
    ageNote: input.referenceNominalAge === undefined
      ? `实足年龄${elapsedAgeYears.toFixed(2)}周岁（生日换岁小限第${currentMinorLimit.nominalAge}岁，民用公元年差虚岁${age}岁）；实测洞微大限按实足年龄连续推进，百岁定式参考与立春小限按民用年差虚岁${age}岁对照。`
      : `行限取指定参考虚岁${age}岁。`,
    limitation: measured
      ? '命宫年分采用近似式 10 + 宫内命度 / 3，各宫内等速退行，以本命实测距星定限宿。交限以年龄区间表示，童限整数虚岁为约数。'
      : '命宫宿度与出童限岁数未核定，不能推断当前大限或交限时间；所附洞微定式按命宫十五年常法折算，仅供流派参考。' };
}
