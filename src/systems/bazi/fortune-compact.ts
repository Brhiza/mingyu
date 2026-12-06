import triggerRules from './data/fortune-trigger-rules.json';
import { kvLines } from '../shared/declarative';
import { type FortuneTimingMode } from '../../router-model/fortune-timing-provider';
import { resolveChinaDstCandidateClock } from '../birth-time';
import { getNoonGregorianDaySixtyCycle, getProlepticGregorianSolarDay, getSolarTermPillarsAt } from '../calendar';
import { getYearMonthGanZhi, getYearSixtyCycle, type EarthRule } from '../ganzhi-foundation';
import { BEIJING_TIMEZONE_HOURS, createTimezoneOffsetReader, HOUR_MS, parseIsoTimestamp } from '../shared/civil-time';
import { buildPillarFact, type BaziPillar, type PillarName } from './pillars';
import { branchesClash } from './natal-facts';
import type { calculateBaziFortune } from './fortune';
import type { PatternConflictChain, PatternRelationsResult } from './pattern-relations';
import type { UsefulGodResult } from './useful-god';
import { inferFortuneScope, type FortuneScope } from '../../router-model/fortune-scope';

type Pillars = Record<PillarName, BaziPillar>;
type Fortune = ReturnType<typeof calculateBaziFortune>;

export interface CompactFortuneDynamicsInput {
  chart: {
    pillars: Pillars;
    basis: { utcTimestamp: number; timezone?: number; timeZoneId?: string; earthRule?: EarthRule };
    input?: { applyChinaDst?: boolean };
    usefulGod: UsefulGodResult;
  };
  fortune: Fortune;
  patternRelations: PatternRelationsResult;
  question?: string;
  referenceTime?: string | number;
  referenceYear?: number;
  timingMode?: FortuneTimingMode;
}

interface FortuneSignal {
  ganZhi: string;
  wuxingTag: string;
  favorableScore: number;
  triggersRemedy: boolean;
  triggersPathogen: boolean;
  remedyTag: string;
  pathogenTag: string;
  clashTags: string[];
}

export interface CompactFortuneStep extends FortuneSignal {
  index: number;
  startAge: number;
  endAge: number;
  startYear: number;
  endYear: number;
  isCurrent: boolean;
}

export interface CompactFortuneYear extends FortuneSignal { year: number }
export interface CompactFortuneMonth extends CompactFortuneYear { month: number }
export interface CompactFortuneDay extends CompactFortuneMonth { day: number }

export interface CompactFortuneDynamics {
  scope: FortuneScope;
  favorableWuxing: string[];
  unfavorableWuxing: string[];
  dayun: CompactFortuneStep[];
  years: CompactFortuneYear[];
  months: CompactFortuneMonth[];
  days: CompactFortuneDay[];
  bestDayun: CompactFortuneStep[];
}

const BEIJING_OFFSET_MS = BEIJING_TIMEZONE_HOURS * HOUR_MS;

// January's 丑 month belongs to the preceding solar year.
const getGregorianMidMonthGanZhi = (year: number, month: number) =>
  month === 1 ? getYearMonthGanZhi(year - 1, 11) : getYearMonthGanZhi(year, month - 2);
const beijingYear = (timestamp: number) => new Date(timestamp + BEIJING_OFFSET_MS).getUTCFullYear();

/** Keep requested calendar dates fixed while anchoring the annual context to the active pillar year. */
export function annualYearsForCivilScope(scope: FortuneScope, annualYear: number, maxYear = 2100) {
  const targeted = scope.focus === 'explicit-years' || scope.focus === 'explicit-dates' || scope.focus === 'full-month-days';
  if (targeted || annualYear === scope.referenceYear || !scope.years.length) return [...new Set(scope.years)];
  const clamp = (year: number) => Math.min(maxYear, Math.max(1900, year));
  const monthYears = scope.months.map(({ year }) => year);
  // Automatic month scopes contain two contextual years and any target years.
  // The manual month scope can also have a third contextual year.
  const thirdYear = clamp(scope.referenceYear + 2);
  const context = scope.focus === 'month-term'
    ? [scope.referenceYear, clamp(scope.referenceYear + 1),
      ...(scope.years.includes(thirdYear) && !monthYears.includes(thirdYear) ? [thirdYear] : [])]
    : scope.years;
  const years = context.map((year) => clamp(annualYear + year - scope.referenceYear));
  return [...new Set([...years, ...monthYears, ...scope.dates.map(({ year }) => year)])].sort((a, b) => a - b);
}

function evaluateWuxingAlignment({ stemElement: stem, branchElement: branch }: BaziPillar, fav: Set<string>, unfav: Set<string>) {
  const pair = stem === branch ? stem : stem + branch;
  // A jointly favorable or unfavorable pair takes precedence over mixed labels.
  if (fav.has(stem) && fav.has(branch)) return { tag: `喜${pair}`, score: 2 };
  if (unfav.has(stem) && unfav.has(branch)) return { tag: `忌${pair}`, score: -2 };
  const classify = (element: string) => fav.has(element) ? 1 : unfav.has(element) ? -1 : 0;
  const senses = [classify(stem), classify(branch)];
  const tag = [stem, branch].map((element, index) => {
    const sense = senses[index];
    return sense ? `${sense > 0 ? '喜' : '忌'}${element}` : '';
  }).join('');
  return { tag: tag || `平${pair}`, score: senses[0] + senses[1] };
}

const triggerRulesInOrder = Object.entries(triggerRules);

function evaluateConflictChainTriggers(pillar: BaziPillar, conflictChains: PatternConflictChain[]) {
  const gods = [pillar.tenGod, pillar.hiddenStems[0]?.tenGod];
  let remedyTag = '';
  let pathogenTag = '';
  for (const { conflict } of conflictChains) {
    const rule = triggerRulesInOrder.find(([name]) => conflict.includes(name))?.[1];
    for (const [kind, label, ...matchingGods] of rule ?? []) {
      if (!matchingGods.some((god) => gods.includes(god))) continue;
      if (kind === 'remedy') remedyTag ||= label;
      else pathogenTag ||= label;
    }
  }
  return { triggersRemedy: Boolean(remedyTag), triggersPathogen: Boolean(pathogenTag), remedyTag, pathogenTag };
}

function evaluateBranchClashes(pillar: BaziPillar, natal: Pillars, includeYearHour = true): string[] {
  const year = includeYearHour && branchesClash(pillar.zhi, natal.year.zhi);
  const month = branchesClash(pillar.zhi, natal.month.zhi);
  const day = branchesClash(pillar.zhi, natal.day.zhi);
  const hour = includeYearHour && branchesClash(pillar.zhi, natal.hour.zhi);
  const tags: string[] = [];
  if (year) tags.push('冲年支');
  if (day && month) tags.push('冲月日支');
  else if (day) tags.push('冲日支');
  else if (month) tags.push('冲月支');
  if (hour) tags.push('冲时支');
  return tags;
}

export function buildCompactFortuneDynamics(input: CompactFortuneDynamicsInput): CompactFortuneDynamics {
  const { chart, fortune, patternRelations, question = '', referenceTime } = input;
  const fav = new Set(chart.usefulGod.favorableWuxing);
  const unfav = new Set(chart.usefulGod.unfavorableWuxing);
  const parsed = typeof referenceTime === 'string' ? parseIsoTimestamp(referenceTime) : NaN;
  const refTimestamp = typeof referenceTime === 'number' ? referenceTime : Number.isFinite(parsed) ? parsed : Date.now();
  const refYear = input.referenceYear ?? getSolarTermPillarsAt(refTimestamp).solarTermYear;
  const { timeZoneId, timezone = BEIJING_TIMEZONE_HOURS } = chart.basis;
  const offsetAt = timeZoneId ? createTimezoneOffsetReader(timeZoneId) : (timestamp: number) =>
    chart.input?.applyChinaDst && resolveChinaDstCandidateClock(timestamp).usedChinaDstCorrection ? 9 : timezone;
  // The scope parser reads its timestamp in UTC+8. Encode the native civil date in that clock.
  const civilAnchor = refTimestamp + (offsetAt(refTimestamp) - BEIJING_TIMEZONE_HOURS) * HOUR_MS;
  const civilYear = beijingYear(civilAnchor);
  const civilBirthYear = new Date(fortune.birthTimestamp + offsetAt(fortune.birthTimestamp) * HOUR_MS).getUTCFullYear();
  const civilScope = inferFortuneScope(question, civilYear, civilAnchor, civilBirthYear, input.timingMode);
  const scope = { ...civilScope, years: annualYearsForCivilScope(civilScope, refYear) };

  const dayMaster = chart.pillars.day.gan;
  const evaluate = (
    ganZhi: string,
    pillar = buildPillarFact(ganZhi, dayMaster, false, chart.basis.earthRule),
    includeYearHour = true,
  ): FortuneSignal => {
    const { tag, score } = evaluateWuxingAlignment(pillar, fav, unfav);
    const chain = evaluateConflictChainTriggers(pillar, patternRelations.conflictChains);
    return {
      ganZhi, wuxingTag: tag,
      favorableScore: score + (chain.triggersRemedy ? 1.5 : 0) - (chain.triggersPathogen ? 1.5 : 0),
      ...chain, clashTags: evaluateBranchClashes(pillar, chart.pillars, includeYearHour),
    };
  };
  const currentIdx = fortune.cycles.findIndex((cycle) => cycle.startTimestamp <= refTimestamp && refTimestamp < cycle.endTimestamp);
  const dayunLimit = currentIdx >= 8 ? Math.min(fortune.cycles.length, currentIdx + 2) : 8;
  const dayun = fortune.cycles.slice(0, dayunLimit).map((cycle): CompactFortuneStep => {
    const startYear = beijingYear(cycle.startTimestamp);
    const endYear = beijingYear(cycle.endTimestamp);
    const startAge = fortune.startAge.years + cycle.index * 10;
    const { ganZhi, ...signal } = evaluate(cycle.ganZhi, cycle.pillar);
    return {
      index: cycle.index, ganZhi, startAge, endAge: startAge + 9,
      startYear, endYear, isCurrent: cycle.startTimestamp <= refTimestamp && refTimestamp < cycle.endTimestamp,
      ...signal,
    };
  });
  const years = scope.years.map((year) => ({ year, ...evaluate(getYearSixtyCycle(year)) }));
  const months = scope.months.map(({ year, month }) =>
    ({ year, month, ...evaluate(getGregorianMidMonthGanZhi(year, month)) }));
  const days = scope.dates.map(({ year, month, day }) =>
    ({ year, month, day, ...evaluate(getNoonGregorianDaySixtyCycle(year, month, day), undefined, false) }));

  const bestDayun = dayun.filter((step) => step.favorableScore > 0)
    .sort((a, b) => b.favorableScore - a.favorableScore || a.index - b.index).slice(0, 2);
  return { scope, favorableWuxing: [...chart.usefulGod.favorableWuxing],
    unfavorableWuxing: [...chart.usefulGod.unfavorableWuxing], dayun, years, months, days, bestDayun };
}

export function formatCompactFortuneDynamics(dynamics: CompactFortuneDynamics): string {
  const { scope, favorableWuxing, unfavorableWuxing, dayun, years, months, days, bestDayun } = dynamics;
  if (scope.granularity === 'natal') return '';

  const favText = favorableWuxing.join('') || '平衡';
  const unfavText = unfavorableWuxing.join('') || '无定';
  const firstYear = years[0]?.year ?? scope.referenceYear;
  const rangeText = years.length > 1 ? `${firstYear}-${years.at(-1)!.year}` : String(firstYear);
  const bestText = scope.focus === 'lifetime' && bestDayun.length
    ? `｜佳运:${bestDayun.map(({ ganZhi, startAge, endAge }) => `${ganZhi}(${startAge}-${endAge})`).join('、')}` : '';

  const headerLine = `喜忌：喜${favText}/忌${unfavText}｜窗：${scope.reason}(${rangeText})${bestText}`;

  const notes = (item: FortuneSignal, labels: [string, string]) => [
    item.wuxingTag,
    ...(item.triggersRemedy ? [item.remedyTag || labels[0]] : []),
    ...(item.triggersPathogen ? [item.pathogenTag || labels[1]] : []),
    ...item.clashTags,
  ].join('·');
  const steps = dayun.map((step) => {
    const ages = `${step.startAge}-${step.endAge}${step.isCurrent ? '·当前' : ''}`;
    const tags = notes({ ...step, remedyTag: '', pathogenTag: '', clashTags: step.isCurrent ? step.clashTags : [] },
      ['补药救格', '引动病灶']);
    return `${step.ganZhi}(${ages}):${tags}`;
  });
  const annual = years.map((year) => `${year.year}${year.ganZhi}(${notes(year, ['补药救格', '引动病灶'])})`);
  const monthly = months.map((month) =>
    `${month.year}/${month.month}月${month.ganZhi}(${notes(month, ['补药', '引病'])})`);
  const lines = [headerLine, `大运：${steps.join('｜')}`, `流年：${annual.join('｜')}`,
    ...kvLines([['流月(按月中节气月建，月初未交节属上月)', monthly.join('｜')]]),
  ];

  const tokens = days.map(({ month, day, ganZhi, clashTags }) =>
    `${month}/${day}${ganZhi}${clashTags.length ? `(${clashTags.join('·')})` : ''}`);
  if (tokens.length > 8) {
    lines.push(`流日（共${tokens.length}天）：`);
    for (let offset = 0; offset < tokens.length; offset += 8) lines.push(tokens.slice(offset, offset + 8).join('｜'));
  } else if (tokens.length) lines.push(`流日：${tokens.join('｜')}`);

  return lines.join('\n');
}

/** Shared by the natal prompt and by Minglu when restoring its full decadal list. */
export function formatDecadalCycleLines(cycles: ReturnType<typeof calculateBaziFortune>['cycles'], full = false) {
  const beijingYear = (timestamp: number) => new Date(timestamp + BEIJING_TIMEZONE_HOURS * HOUR_MS).getUTCFullYear();
  const lines = cycles.map(({ index, ganZhi, pillar, startTimestamp, endTimestamp }) => {
    const { tenGod, hiddenStems, naYin, lifeStage } = pillar;
    const details = `${tenGod}/${hiddenStems[0]?.tenGod ?? ''}，${naYin}，${lifeStage}`;
    const period = full
      ? `${new Date(startTimestamp).toISOString()} 至 ${new Date(endTimestamp).toISOString()}（终点不含）`
      : `${beijingYear(startTimestamp)}–${beijingYear(endTimestamp)}年`;
    return `${index + 1}：${ganZhi}（${details}），${period}`;
  });
  return full ? lines : [0, 4, 8].map((offset) => lines.slice(offset, offset + 4).join('；')).filter(Boolean);
}
