import config from '../data/lifetime-stages.json';
import { fillText } from '../rule-text';
import { evaluateQimenStagePalaceFacts } from './palace-facts';
import { LunarYear, SolarTerm } from 'tyme4ts';
import { createUtcTimestamp, getCivilDateTimeAtFixedOffset, getHistoricalTimezoneOffsetAt, resolveCivilTime, type CivilDateTimeParts } from '../../shared/civil-time';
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
export function isQimenLifetimeStageActive(stage: LifetimeStage, instant: number, date: string): boolean {
  return 'startDateTime' in stage && typeof stage.startDateTime === 'string' &&
    'endDateTimeExclusive' in stage && typeof stage.endDateTimeExclusive === 'string'
    ? Date.parse(stage.startDateTime) <= instant && instant < Date.parse(stage.endDateTimeExclusive)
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
function anchor(input: StageInput): CivilDateTimeParts {
  const birth = input.birthCivilDate;
  // Validate the civil time and disambiguate IANA transitions even when only the date is used.
  resolveCivilTime({ ...birth, timeZoneId: input.clockStandard === 'true-solar' ? undefined : input.timeZoneId, timezone: input.timezone ?? (input.timeZoneId && input.clockStandard !== 'true-solar' ? undefined : 8) });
  if (input.policy.anchorRule === 'lunarNewYear') {
    const first = LunarYear.fromYear(birth.year).getFirstMonth().getFirstDay().getSolarDay();
    return { ...birth, year: first.getYear(), month: first.getMonth(), day: first.getDay() };
  }
  if (input.policy.anchorRule === 'solarTermBoundary') {
    const term = SolarTerm.fromName(birth.year, '立春').getJulianDay().getSolarTime();
    const instant = new Date(createUtcTimestamp(term.getYear(), term.getMonth() - 1, term.getDay(), term.getHour() - 8, term.getMinute(), term.getSecond()));
    const offset = input.timeZoneId ? getHistoricalTimezoneOffsetAt(instant, input.timeZoneId) : input.timezone ?? 8;
    const local = getCivilDateTimeAtFixedOffset(instant, offset);
    return { ...birth, year: local.year, month: local.month, day: local.day };
  }
  return birth;
}
/** 根据出生日期与选定口径生成阶段卡，日期范围两端均包含。 */
export function buildLifetimeStages(chart: QimenData, input: StageInput): LifetimeStage[] {
  const { policy } = input;
  if (!['pillarFourLimits', 'palaceWalk', 'fushiAlternating'].includes(policy.model)) throw new Error('未知终身局分运模型。');
  if (policy.anchorRule && !['birthInstant', 'solarTermBoundary', 'lunarNewYear'].includes(policy.anchorRule)) throw new Error('未知阶段日期锚点。');
  if (policy.ageSystem && !['fullYears', 'nominalAge'].includes(policy.ageSystem)) throw new Error('未知年龄口径。');
  if (policy.yearsPerStage !== undefined && policy.model !== 'palaceWalk') throw new Error('仅九宫巡行支持设置每阶段年数。');
  if (policy.model === 'palaceWalk' && !input.gender) throw new Error('九宫巡行顺逆须指定性别取法。');
  const span = policy.yearsPerStage ?? 10;
  if (policy.model === 'palaceWalk' && (!Number.isInteger(span) || span < 1 || span > 100)) throw new Error('九宫巡行每阶段年数须为 1 至 100 的整数。');
  const base = anchor(input), offset = policy.ageSystem === 'nominalAge' ? 1 : 0;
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
      calendarStart: anniversary(base, definition.start), calendarEnd: dayBefore(anniversary(base, definition.end + 1)),
      dominantPalaces: definition.palaces.map((p) => ({ palace: p, name: name(p) })), associatedMarkers: definition.markers, stageTheme: definition.theme,
      ...facts, limitations: [config.limitations[policy.model]] };
  });
}
