import { inputError } from '../../../core/domain-error-base';
import config from '../data/lifetime-stages.json';
import { fillText } from '../rule-text';
import { evaluateQimenStagePalaceFacts } from './palace-facts';
import { LunarYear, SolarDay } from 'tyme4ts';
import { getSolarTermBoundary } from '../../calendar';
import { createUtcTimestamp, daysInGregorianMonth, shiftUtcTimestampByTimezone, type CivilDateTimeParts } from '../../shared/civil-time';
import { firstLifetimeWallBoundary, lifetimeCivilOffsetAt, lifetimeStageTime, type LifetimeZone } from './civil-clock';
import { getDunJiaStem } from '../layout';
import { branchPalaces, findQimenDoor, findQimenStar } from '../palace';
import { CLOCKWISE_GONGS as ring } from '../../compass';
import { getStemYinYang } from '../../ganzhi-foundation';
import { mod } from '../../shared/declarative';
import type { QimenData } from '../types';

export type StageModel = 'pillarFourLimits' | 'palaceWalk' | 'fushiAlternating';
export interface StagePolicy {
  model: StageModel;
  anchorRule?: 'birthInstant' | 'solarTermBoundary' | 'lunarNewYear';
  ageSystem?: 'fullYears' | 'nominalAge';
  yearsPerStage?: number;
}
export interface LifetimeStage extends ReturnType<typeof lifetimeStageTime> {
  stageIndex: number;
  title: string;
  ageStart: number;
  ageEnd: number;
  dominantPalaces: Array<{ palace: number; name: string }>;
  associatedMarkers: string[];
  stageTheme: string;
  supportFacts: string[];
  constraintFacts: string[];
  limitations: string[];
}

export function isQimenLifetimeStageActive(stage: LifetimeStage, instant: number): boolean {
  return stage.startTimestamp <= instant && instant < stage.endTimestamp;
}

type LifetimeStageData<T extends LifetimeStage> = {
  stages: readonly T[]; basis: LifetimeZone & { birthTimestamp: number; timezone: number };
};

/** 当前阶段按出生瞬时截断。历段本身可始于当年正月或立春，保留原日期供历法查询。 */
export function qimenLifetimeReference<T extends LifetimeStage>(data: LifetimeStageData<T>, timestamp: number) {
  const offset = lifetimeCivilOffsetAt(timestamp, data.basis);
  const refDate = new Date(shiftUtcTimestampByTimezone(timestamp, offset));
  const refDateStr = refDate.toISOString().slice(0, 10);
  const beforeBirth = timestamp < data.basis.birthTimestamp;
  const current = beforeBirth ? undefined : data.stages.find(stage => isQimenLifetimeStageActive(stage, timestamp));
  return { refDate, refDateStr, beforeBirth, current };
}

export function locateQimenLifetimeStage<T extends LifetimeStage>(data: LifetimeStageData<T>, timestamp: number) {
  return Number.isFinite(timestamp) ? qimenLifetimeReference(data, timestamp).current : undefined;
}

export function compactLifetimeStages<T extends LifetimeStage>(stages: T[], currentIndex: number | undefined, limit: number) {
  if (stages.length <= limit) return stages;
  const position = stages.findIndex((stage) => stage.stageIndex === currentIndex);
  const start = position < limit ? 0 : Math.min(stages.length - limit, position - limit + 2);
  return stages.slice(start, start + limit);
}

export interface StageInput extends LifetimeZone {
  birthCivilDate: CivilDateTimeParts;
  birthTimestamp: number;
  gender?: 'male' | 'female';
  policy: StagePolicy;
}

export function lunarNewYearDay(year: number) {
  const day = LunarYear.fromYear(year).getFirstMonth().getFirstDay().getSolarDay();
  return { year: day.getYear(), month: day.getMonth(), day: day.getDay() };
}

export function dayBefore(date: string) {
  const [year, month, day] = date.split('-').map(Number);
  return new Date(createUtcTimestamp(year, month - 1, day - 1)).toISOString().slice(0, 10);
}

type BoundaryInput = Omit<StageInput, 'policy' | 'gender'> & { policy: Pick<StagePolicy, 'anchorRule'> };
export function buildStageBoundaryResolver(input: BoundaryInput): (years: number) => number {
  const birth = input.birthCivilDate;
  if (input.policy.anchorRule === 'lunarNewYear') {
    const baseLunarYear = SolarDay.fromYmd(birth.year, birth.month, birth.day).getLunarDay().getYear();
    return (years) => firstLifetimeWallBoundary({ ...lunarNewYearDay(baseLunarYear + years), hour: 0, minute: 0, second: 0 }, input);
  }
  if (input.policy.anchorRule === 'solarTermBoundary') {
    const baseYear = input.birthTimestamp < getSolarTermBoundary(birth.year, 3).utcTimestamp ? birth.year - 1 : birth.year;
    return (years) => getSolarTermBoundary(baseYear + years, 3).utcTimestamp;
  }
  return (years) => {
    if (!years) return input.birthTimestamp;
    const year = birth.year + years;
    return firstLifetimeWallBoundary({ ...birth, year, day: Math.min(birth.day, daysInGregorianMonth(year, birth.month)) }, input);
  };
}
/** 每个分界只求一次，相邻两限共用同一交接瞬时。 */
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
        : useDoor ? findQimenDoor(chart, chart.zhiShi)?.gong : undefined;
      if (extraPalace && !palaces.includes(extraPalace)) palaces.push(extraPalace);
      if (useBranch) markers.push(label + '支' + branch);
      if (useDoor) markers.push('值使' + chart.zhiShi);
      definitions.push({ title, start, end, palaces, markers, theme });
    }
  } else {
    const isWalk = policy.model === 'palaceWalk';
    const walk = config.palaceWalk;
    const forward = isWalk && (input.gender === 'male') === (getStemYinYang(chart.ganzhi.year[0]) === '阳');
    const first = isWalk ? ring.indexOf(branchPalaces[chart.ganzhi.year[1]]) : -1;
    const fu = isWalk ? undefined : findQimenStar(chart, chart.zhiFu)?.gong;
    const shi = isWalk ? undefined : findQimenDoor(chart, chart.zhiShi)?.gong;
    if (isWalk && first < 0) throw new Error('无法定位年支的九宫巡行起点。');
    if (!isWalk && (!fu || !shi)) throw new Error('终身局无法定位值符星或值使门。');
    for (let i = 0; i < (isWalk ? 9 : 8); i++) {
      const isFu = i % 2 === 0;
      const role = isFu ? '值符星' : '值使门';
      const palace = isWalk ? ring[mod(first + (forward ? i : -i), ring.length)] : (isFu ? fu! : shi!);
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
  const boundaries = new Map<number, number>();
  const boundary = (years: number) => {
    if (!boundaries.has(years)) boundaries.set(years, resolveBoundary(years));
    return boundaries.get(years)!;
  };
  return definitions.map((definition, stageIndex) => {
    const facts = evaluateQimenStagePalaceFacts(chart, definition.palaces);
    return { stageIndex, title: definition.title, ageStart: definition.start + offset, ageEnd: definition.end + offset,
      ...lifetimeStageTime(boundary(definition.start), boundary(definition.end + 1), input),
      dominantPalaces: definition.palaces.map((p) => ({ palace: p, name: name(p) })), associatedMarkers: definition.markers, stageTheme: definition.theme,
      ...facts, limitations: [config.limitations[policy.model]] };
  });
}
