import { inputError } from '../../core/domain-error-base';
import { getCivilDateTimeAtFixedOffset } from '../shared/civil-time';
import { LunarDay } from 'tyme4ts';
import { getYearSixtyCycle, stepSixtyCycle } from '../ganzhi-foundation';
import { getDivinationTime, getSolarTermBoundary } from '../calendar';
import { calculateDecadalTimeline, chinaParts, chinaTimestamp } from '../luck';
import { buildPillarFact, resolveBaziDayHour, resolveBaziTermTimestamp, resolveBaziYearGanZhi, type BaziRules, type calculateBaziPillars } from './pillars';
import { getMonthCommanderAt, type BaziCommanderMode } from './season';
import { buildFortuneEvidence } from './fortune-evidence';
import { buildBaziDynamicTriggers, type BaziTriggerDirections } from './dynamic-triggers';
import { calculateFortuneShensha } from './fortune-shensha';
import type { BaziShenshaOptions } from './shensha';

type Chart = Awaited<ReturnType<typeof calculateBaziPillars>>;

/** 已确定出生秒的大运、童限及各运十神等基础事实。 */
export function calculateBaziFortune(
  chart: Chart,
  gender: 'male' | 'female',
  options?: Pick<BaziRules, 'fortuneRule' | 'solarTermMode'>,
) {
  if (chart.basis.precision !== 'exact') throw inputError('计算精确起运需要明确出生时分秒，不能使用时辰中点。');
  const fortuneRule = options?.fortuneRule;
  const solarTermMode = options?.solarTermMode;
  const birthTimestamp = chart.basis.utcTimestamp;
  const timeline = calculateDecadalTimeline(birthTimestamp, gender, {
    yearStem: chart.pillars.year.gan,
    monthPillar: chart.pillars.month.ganZhi,
    fortuneRule,
    solarTermMode,
    timezoneOffset: chart.basis.civilTimezone ?? chart.basis.timezone,
  });
  const master = chart.pillars.day.gan;
  const { startAge, firstTimestamp, cycles } = timeline;
  const rule = fortuneRule === 'round-day'
    ? '按出生真实瞬时与节气时差四舍五入取整日，阳男阴女顺行、阴男阳女逆行；三日折一年，不计余时，大运十年一交。'
    : '按出生真实瞬时与节气计算，阳男阴女顺行、阴男阳女逆行；三日折一年，大运十年一交。';
  return { birthTimestamp, gender, direction: timeline.direction, term: timeline.term, startAge, firstTimestamp,
    childhood: firstTimestamp > birthTimestamp ? { startTimestamp: birthTimestamp, endTimestamp: firstTimestamp, endExclusive: true as const } : null,
    cycles: cycles.map((cycle) => ({ ...cycle, pillar: buildPillarFact(cycle.ganZhi, master, false, chart.basis.earthRule) })),
    rule,
    limitation: '起运依赖具体出生秒；不得把时辰中点或未知时辰的候选当成确定起运。' };
}

type Fortune = ReturnType<typeof calculateBaziFortune>;

export function baziChinaCivilMidnight(timestamp: number) {
  const { year, month, day } = chinaParts(timestamp);
  return chinaTimestamp({ year, month, day, hour: 0, minute: 0, second: 0 });
}

export function getBaziFortuneYearStart(
  year: number,
  yearBoundary: BaziRules['yearBoundary'] = 'lichun',
  solarTermMode: BaziRules['solarTermMode'] = 'exact-instant',
): number {
  if (yearBoundary === 'lunar-new-year') {
    const day = LunarDay.fromYmd(year, 1, 1).getSolarDay();
    return chinaTimestamp({ year: day.getYear(), month: day.getMonth(), day: day.getDay(), hour: 0, minute: 0, second: 0 });
  }
  // 节气年索引 0 是公历上一年的冬至。
  const { utcTimestamp } = getSolarTermBoundary(year, yearBoundary === 'dongzhi' ? 0 : 3);
  return solarTermMode === 'civil-day' ? baziChinaCivilMidnight(utcTimestamp) : utcTimestamp;
}

/** 按年界口径（立春 / 冬至 / 正月初一）求流年与所列命盘有效岁运的共同半开区间。 */
export function intersectBaziFortuneYear(
  year: number,
  fortunes: readonly Fortune[],
  yearBoundary: BaziRules['yearBoundary'] = 'lichun',
  solarTermMode: BaziRules['solarTermMode'] = 'exact-instant',
) {
  const rawStart = getBaziFortuneYearStart(year, yearBoundary, solarTermMode);
  const rawEnd = getBaziFortuneYearStart(year + 1, yearBoundary, solarTermMode);
  const startTimestamp = Math.max(rawStart, ...fortunes.map((fortune) => fortune.birthTimestamp));
  const endTimestamp = Math.min(rawEnd, ...fortunes.map((fortune) => fortune.cycles.at(-1)!.endTimestamp));
  return startTimestamp < endTimestamp ? { startTimestamp, endTimestamp } : null;
}

function resolveFlowYearAndGanZhi(
  timestamp: number,
  yearBoundary?: BaziRules['yearBoundary'],
  solarTermMode?: BaziRules['solarTermMode'],
  timezoneOffset = 8,
) {
  const termTs = resolveBaziTermTimestamp(timestamp, solarTermMode, timezoneOffset);
  const p = getDivinationTime(new Date(termTs));
  const yearGanZhi = resolveBaziYearGanZhi(termTs, p.ganzhi.year, yearBoundary, timezoneOffset);
  const civilYear = getCivilDateTimeAtFixedOffset(new Date(timestamp), timezoneOffset).year;
  const flowYear = yearGanZhi === getYearSixtyCycle(civilYear)
    ? civilYear
    : yearGanZhi === getYearSixtyCycle(civilYear + 1)
      ? civilYear + 1
      : civilYear - 1;
  return { flowYear, yearGanZhi };
}

/** 依给定瞬时定位大运和北京时间流年、流月、流日、流时；不合成年份级事件结论。 */
export function locateBaziFortune(
  chart: Chart,
  fortune: Fortune,
  timestamp: number,
  shenshaOptions?: BaziShenshaOptions & {
    commanderMode?: BaziCommanderMode;
    yearBoundary?: BaziRules['yearBoundary'];
    solarTermMode?: BaziRules['solarTermMode'];
    ziHourMode?: BaziRules['ziHourMode'];
    nightZiStemMode?: BaziRules['nightZiStemMode'];
  },
) {
  if (!Number.isSafeInteger(timestamp) || timestamp % 1000 !== 0 || !Number.isFinite(new Date(timestamp).getTime())) throw inputError('岁运参考时刻须为整秒有效瞬时。');
  if (chart.basis.precision !== 'exact' || chart.basis.utcTimestamp !== fortune.birthTimestamp) throw new Error('岁运与本命出生瞬时不一致。');
  if (timestamp < fortune.birthTimestamp) throw inputError('岁运参考时刻不能早于出生。');
  const cycle = fortune.cycles.find((item) => item.startTimestamp <= timestamp && timestamp < item.endTimestamp);
  const inChildhood = fortune.childhood && fortune.childhood.startTimestamp <= timestamp && timestamp < fortune.childhood.endTimestamp;
  if (!cycle && !inChildhood) throw inputError('岁运参考时刻超出已计算的大运范围。');
  const { yearBoundary, solarTermMode, ziHourMode, nightZiStemMode } = shenshaOptions ?? {};
  const termTs = resolveBaziTermTimestamp(timestamp, solarTermMode);
  const termP = getDivinationTime(new Date(termTs));
  const clockP = termTs === timestamp ? termP : getDivinationTime(new Date(timestamp));
  const master = chart.pillars.day.gan;
  const { flowYear, yearGanZhi } = resolveFlowYearAndGanZhi(timestamp, yearBoundary, solarTermMode);
  const { flowYear: birthAgeYear } = resolveFlowYearAndGanZhi(fortune.birthTimestamp, yearBoundary, solarTermMode, chart.basis.civilTimezone ?? chart.basis.timezone);
  const nominalAge = Math.max(1, flowYear - birthAgeYear + 1);
  const smallCycle = stepSixtyCycle(chart.pillars.hour.ganZhi, fortune.direction === 'forward' ? nominalAge : -nominalAge);
  const earthRule = chart.basis.earthRule;
  const flowDayHour = ziHourMode === 'split-zi'
    ? resolveBaziDayHour(chinaParts(timestamp), { ziHourMode, nightZiStemMode: nightZiStemMode ?? 'next-day' })
    : { day: clockP.ganzhi.day, hour: clockP.ganzhi.hour };
  const year = buildPillarFact(yearGanZhi, master, false, earthRule);
  const month = buildPillarFact(termP.ganzhi.month, master, false, earthRule);
  const day = buildPillarFact(flowDayHour.day, master, false, earthRule);
  const hour = buildPillarFact(flowDayHour.hour, master, false, earthRule);
  const active = [
    ...(cycle ? [{ id: 'dayun' as const, ganZhi: cycle.pillar.ganZhi, pillar: cycle.pillar }] : []),
    ...([{ id: 'year' as const, pillar: year }, { id: 'month' as const, pillar: month }, { id: 'day' as const, pillar: day }, { id: 'hour' as const, pillar: hour }].map((layer) => ({ ...layer, ganZhi: layer.pillar.ganZhi }))),
  ];
  const yearBoundaryLabel = yearBoundary === 'dongzhi' ? '冬至' : yearBoundary === 'lunar-new-year' ? '农历正月初一' : '立春';
  const monthBoundaryLabel = solarTermMode === 'civil-day' ? '交节当日整日' : '交节';
  const ziHourLabel = ziHourMode === 'split-zi'
    ? `分早晚子时（晚子时干依${nightZiStemMode === 'current-day' ? '当日干' : '次日干'}）`
    : '';
  return { timestamp, timezone: 'UTC+08:00' as const, cycle: cycle ?? null, inChildhood: Boolean(inChildhood), flowYear,
    year, month, day, hour, evidence: buildFortuneEvidence(chart.pillars, active), shensha: calculateFortuneShensha(chart.pillars, active, fortune.gender, shenshaOptions),
    smallFortune: { nominalAge, pillar: buildPillarFact(smallCycle, master, false, earthRule) },
    monthCommander: getMonthCommanderAt(termTs, shenshaOptions?.commanderMode),
    limitation: `流年按${yearBoundaryLabel}、流月按${monthBoundaryLabel}定位；流日与流时按北京时间${ziHourLabel}计算。小运按本命时柱与所列虚岁顺逆推算。` };
}

/** 独立盘的指定时刻证据。共享定位函数继续供合盘等调用方使用。 */
export function buildLocatedBaziDynamicTriggers(
  chart: Chart & { usefulGod: BaziTriggerDirections },
  located: ReturnType<typeof locateBaziFortune>,
) {
  return buildBaziDynamicTriggers(chart.pillars, {
    dayun: located.cycle?.pillar, year: located.year, month: located.month,
  }, chart.usefulGod, () => located.shensha.layers.some((layer) =>
    layer.id === 'year' && layer.entries.some((entry) => entry.name === '羊刃')));
}
