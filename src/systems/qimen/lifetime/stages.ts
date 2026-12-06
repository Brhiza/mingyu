import { inputError } from '../../../core/domain-error-base';
import config from '../data/lifetime-stages.json';
import { fillText } from '../rule-text';
import { evaluateQimenStagePalaceFacts } from './palace-facts';
import { LunarYear, SolarDay, SolarTerm } from 'tyme4ts';
import { createUtcTimestamp, getCivilDateTimeAtFixedOffset, getHistoricalTimezoneOffsetAt, resolveCivilTime, type CivilDateTimeParts } from '../../shared/civil-time';
import { parseIsoTimestamp } from '../../shared/resolved-instant';
import { getDunJiaStem } from '../layout';
import { branchPalaces, hasTianPanStar } from '../palace';
import type { QimenData } from '../types';

export type StageModel = 'pillarFourLimits' | 'palaceWalk' | 'fushiAlternating';
export interface StagePolicy {
  model: StageModel;
  anchorRule?: 'birthInstant' | 'solarTermBoundary' | 'lunarNewYear';
  ageSystem?: 'fullYears' | 'nominalAge';
  yearsPerStage?: number;
}
export interface LifetimeStage {
  stageIndex: number;
  title: string;
  ageStart: number;
  ageEnd: number;
  calendarStart: string;
  calendarEnd: string;
  dominantPalaces: Array<{ palace: number; name: string }>;
  associatedMarkers: string[];
  stageTheme: string;
  supportFacts: string[];
  constraintFacts: string[];
  limitations: string[];
}

export function getQimenLifetimeStageInterval(stage: LifetimeStage) {
  if ('startDateTime' in stage && typeof stage.startDateTime === 'string' &&
      'endDateTimeExclusive' in stage && typeof stage.endDateTimeExclusive === 'string') {
    return { start: parseIsoTimestamp(stage.startDateTime), end: parseIsoTimestamp(stage.endDateTimeExclusive) };
  }
}

export function isQimenLifetimeStageActive(stage: LifetimeStage, instant: number, date: string): boolean {
  const interval = getQimenLifetimeStageInterval(stage);
  return interval
    ? interval.start <= instant && instant < interval.end
    : stage.calendarStart <= date && date <= stage.calendarEnd;
}

export function locateQimenLifetimeStage<T extends LifetimeStage>(
  data: { stages: readonly T[]; basis: { birthTimestamp: number; timezone: number; timeZoneId?: string } },
  timestamp: number,
) {
  if (!Number.isFinite(timestamp) || timestamp < data.basis.birthTimestamp) return undefined;
  const offset = data.basis.timeZoneId
    ? getHistoricalTimezoneOffsetAt(new Date(timestamp), data.basis.timeZoneId)
    : data.basis.timezone;
  const date = new Date(timestamp + offset * 3_600_000).toISOString().slice(0, 10);
  return data.stages.find((stage) => isQimenLifetimeStageActive(stage, timestamp, date));
}

export interface StageInput {
  birthCivilDate: CivilDateTimeParts;
  clockStandard?: 'civil' | 'true-solar';
  timezone?: number;
  timeZoneId?: string;
  gender?: 'male' | 'female';
  policy: StagePolicy;
}

const pad = (n: number) => String(n).padStart(2, '0');
const dateString = (year: number, month: number, day: number) => `${String(year).padStart(4, '0')}-${pad(month)}-${pad(day)}`;
function anniversary(date: CivilDateTimeParts, years: number) {
  const year = date.year + years;
  if (year < 1 || year > 9999) throw new RangeError('阶段日期超出支持的公历年份。');
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const last = date.month === 2 ? (leap ? 29 : 28) : [4, 6, 9, 11].includes(date.month) ? 30 : 31;
  return dateString(year, date.month, Math.min(date.day, last));
}
function dayBefore(date: string) {
  const [year, month, day] = date.split('-').map(Number);
  const prior = new Date(createUtcTimestamp(year, month - 1, day) - 86_400_000);
  return dateString(prior.getUTCFullYear(), prior.getUTCMonth() + 1, prior.getUTCDate());
}
function lunarNewYearDate(year: number): string {
  if (year < 1 || year > 9999) throw new RangeError('阶段日期超出支持的公历年份。');
  const first = LunarYear.fromYear(year).getFirstMonth().getFirstDay().getSolarDay();
  return dateString(first.getYear(), first.getMonth(), first.getDay());
}
function lichunInstant(year: number): Date {
  if (year < 1 || year > 9999) throw new RangeError('阶段日期超出支持的公历年份。');
  const term = SolarTerm.fromName(year, '立春').getJulianDay().getSolarTime();
  return new Date(createUtcTimestamp(term.getYear(), term.getMonth() - 1, term.getDay(), term.getHour() - 8, term.getMinute(), term.getSecond()));
}
function lichunDate(year: number, input: StageInput): string {
  const instant = lichunInstant(year);
  const offset = input.timeZoneId ? getHistoricalTimezoneOffsetAt(instant, input.timeZoneId) : input.timezone ?? 8;
  const local = getCivilDateTimeAtFixedOffset(instant, offset);
  return dateString(local.year, local.month, local.day);
}
function buildStageBoundaryResolver(input: StageInput): (years: number) => string {
  const birth = input.birthCivilDate;
  // Validate the civil time and disambiguate IANA transitions even when only the date is used.
  const resolved = resolveCivilTime({ ...birth, timeZoneId: input.clockStandard === 'true-solar' ? undefined : input.timeZoneId, timezone: input.timezone ?? (input.timeZoneId && input.clockStandard !== 'true-solar' ? undefined : 8) });
  if (input.policy.anchorRule === 'lunarNewYear') {
    const baseLunarYear = SolarDay.fromYmd(birth.year, birth.month, birth.day).getLunarDay().getYear();
    return (years) => lunarNewYearDate(baseLunarYear + years);
  }
  if (input.policy.anchorRule === 'solarTermBoundary') {
    const birthLichunInstant = lichunInstant(birth.year);
    const baseLichunYear = resolved.utcTimestamp < birthLichunInstant.getTime() ? birth.year - 1 : birth.year;
    return (years) => lichunDate(baseLichunYear + years, input);
  }
  return (years) => anniversary(birth, years);
}
/** 根据出生日期与选定口径生成阶段卡，日期范围两端均包含。 */
export function buildLifetimeStages(chart: QimenData, input: StageInput): LifetimeStage[] {
  const { policy } = input;
  if (!['pillarFourLimits', 'palaceWalk', 'fushiAlternating'].includes(policy.model)) throw inputError('未知终身局分运模型。', 'stagePolicy.model');
  if (policy.anchorRule && !['birthInstant', 'solarTermBoundary', 'lunarNewYear'].includes(policy.anchorRule)) throw inputError('未知阶段日期锚点。', 'stagePolicy.anchorRule');
  if (policy.ageSystem && !['fullYears', 'nominalAge'].includes(policy.ageSystem)) throw inputError('未知年龄口径。', 'stagePolicy.ageSystem');
  if (policy.yearsPerStage !== undefined && policy.model !== 'palaceWalk') throw inputError('仅九宫巡行支持设置每阶段年数。', 'stagePolicy.yearsPerStage');
  if (policy.model === 'palaceWalk' && !input.gender) throw inputError('九宫巡行顺逆须指定性别取法。', 'gender');
  const span = policy.yearsPerStage ?? 10;
  if (policy.model === 'palaceWalk' && (!Number.isInteger(span) || span < 1 || span > 100)) throw inputError('九宫巡行每阶段年数须为 1 至 100 的整数。', 'stagePolicy.yearsPerStage');
  const resolveBoundary = buildStageBoundaryResolver(input), offset = policy.ageSystem === 'nominalAge' ? 1 : 0;
  const name = (n: number) => chart.jiuGongGe.find((p) => p.gong === n)?.name ?? `${n}宫`;
  const definitions = [];
  if (policy.model === 'pillarFourLimits') {
    for (const { pillar, start, end, title, label, useBranch, useDoor, theme } of config.pillarLimits) {
      const ganzhi = chart.ganzhi[pillar as keyof QimenData['ganzhi']];
      const [stem, branch] = ganzhi;
      const lookup = stem === '甲' ? getDunJiaStem(ganzhi) : stem;
      const palaces = chart.jiuGongGe.filter(({ tianPan, diPan }) =>
        tianPan.stem === lookup || tianPan.companionStem === lookup || diPan.stem === lookup).map(({ gong }) => gong);
      const markers = [label + '干' + stem];
      const extraPalace = useBranch ? branchPalaces[branch]
        : useDoor ? chart.jiuGongGe.find((palace) => palace.renPan.door === chart.zhiShi)?.gong : undefined;
      if (extraPalace && !palaces.includes(extraPalace)) palaces.push(extraPalace);
      if (useBranch) markers.push(label + '支' + branch);
      if (useDoor) markers.push('值使' + chart.zhiShi);
      definitions.push({ title, start, end, palaces, markers, theme });
    }
  } else {
    const isWalk = policy.model === 'palaceWalk';
    const walk = config.palaceWalk;
    const yang = ['甲', '丙', '戊', '庚', '壬'].includes(chart.ganzhi.year[0]);
    const direction = input.gender === 'female' ? !yang : yang;
    const ring = direction ? walk.clockwise : walk.counterclockwise;
    const first = ring.indexOf(branchPalaces[chart.ganzhi.year[1]]);
    const fu = isWalk ? undefined : chart.jiuGongGe.find((p) => hasTianPanStar(p, chart.zhiFu))?.gong;
    const shi = isWalk ? undefined : chart.jiuGongGe.find((p) => p.renPan.door === chart.zhiShi)?.gong;
    if (isWalk && first < 0) throw new Error('无法定位年支的九宫巡行起点。');
    if (!isWalk && (!fu || !shi)) throw new Error('终身局无法定位值符星或值使门。');
    for (let i = 0; i < (isWalk ? 9 : 8); i++) {
      const isFu = i % 2 === 0;
      const role = isFu ? '值符星' : '值使门';
      const palace = isWalk ? ring[(first + i) % ring.length] : (isFu ? fu! : shi!);
      const palaceName = name(palace);
      definitions.push({
        title: fillText(isWalk ? walk.title : config.fushiAlternating.title, [i + 1, palaceName]),
        start: i * span, end: (i + 1) * span - 1,
        palaces: [palace],
        markers: [isWalk ? `行限临${palaceName}` : role + (isFu ? chart.zhiFu : chart.zhiShi)],
        theme: isWalk ? fillText(walk.theme, [palaceName])
          : fillText(config.fushiAlternating.theme, [i + 1, palaceName, role]),
      });
    }
  }
  return definitions.map((definition, stageIndex) => {
    const facts = evaluateQimenStagePalaceFacts(chart, definition.palaces);
    return { stageIndex, title: definition.title, ageStart: definition.start + offset, ageEnd: definition.end + offset,
      calendarStart: resolveBoundary(definition.start), calendarEnd: dayBefore(resolveBoundary(definition.end + 1)),
      dominantPalaces: definition.palaces.map((p) => ({ palace: p, name: name(p) })), associatedMarkers: definition.markers, stageTheme: definition.theme,
      ...facts, limitations: [config.limitations[policy.model]] };
  });
}
