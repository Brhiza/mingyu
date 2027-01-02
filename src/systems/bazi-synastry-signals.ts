import { comparePillars, getSpouseTenGods } from './bazi/natal-facts';
import type { BaziPillar, BaziRules } from './bazi/pillars';
import { intersectBaziFortuneYear, type calculateBaziFortune } from './bazi/fortune';
import { baziCycleCuts } from './bazi/flow-boundaries';
import { formatBeijingInterval, splitTimeWindow } from './shared/flow-window';
import { classifyGanZhi } from './bazi/synastry-balance';

type Fortune = ReturnType<typeof calculateBaziFortune>;

export function synastryYearIntervals(year: number, first: Fortune, second: Fortune, rules: BaziRules) {
  const overlap = intersectBaziFortuneYear(year, [first, second], rules.yearBoundary, rules.solarTermMode);
  if (!overlap) return [];
  return splitTimeWindow(overlap, [...baziCycleCuts(first.cycles), ...baziCycleCuts(second.cycles)])
    .map(part => ({ year, ...part, span: formatBeijingInterval(part) }));
}

function detectSpouseResonanceSignals(
  year: BaziPillar,
  cycle: BaziPillar | undefined,
  natalDay: BaziPillar,
  gender: 'male' | 'female' | undefined,
  relations: ReturnType<typeof comparePillars>,
) {
  const spouseGods = getSpouseTenGods(gender);
  const yearHasSpouseStar = spouseGods.includes(year.tenGod)
    || spouseGods.includes(year.hiddenStems[0]?.tenGod ?? '');
  const yearHasHiddenSpouseStar = !yearHasSpouseStar
    && year.hiddenStems.slice(1).some((h) => spouseGods.includes(h.tenGod));
  const cycleHasSpouseStar = Boolean(cycle && (
    spouseGods.includes(cycle.tenGod)
    || spouseGods.includes(cycle.hiddenStems[0]?.tenGod ?? '')
  ));
  const cycleHasHiddenSpouseStar = Boolean(cycle && !cycleHasSpouseStar
    && cycle.hiddenStems.slice(1).some((h) => spouseGods.includes(h.tenGod)));
  const dayPalaceHarmony = relations.some(({ kind }) => kind === 'liuhe' || kind === 'tianhe' || kind === 'fuyin');
  const dayPalaceClash = relations.some(({ kind }) => ['tiankediChong', 'tianchong', 'liuchong', 'xing'].includes(kind));
  const isTreasuryDayBranch = '辰戌丑未'.includes(natalDay.zhi);
  const opensTreasury = isTreasuryDayBranch && relations.some(({ kind }) => kind === 'liuchong' || kind === 'xing');
  const marriageTrigger = (yearHasSpouseStar && (dayPalaceHarmony || opensTreasury || cycleHasSpouseStar))
    || (dayPalaceHarmony && !dayPalaceClash);
  return { marriageTrigger, dayPalaceClash, hiddenSpouseStar: yearHasHiddenSpouseStar || cycleHasHiddenSpouseStar };
}

export function synastryYearSignals(
  year: BaziPillar, cycle: Fortune['cycles'][number] | null | undefined,
  natal: { pillars: { day: BaziPillar }; usefulGod: Parameters<typeof classifyGanZhi>[1] },
  gender: 'male' | 'female' | undefined,
) {
  const relations = comparePillars(year, natal.pillars.day);
  const { overallTendency } = classifyGanZhi(year.ganZhi, natal.usefulGod);
  const signals = detectSpouseResonanceSignals(year, cycle?.pillar, natal.pillars.day, gender, relations);
  return {
    clash: signals.dayPalaceClash,
    underPressure: signals.dayPalaceClash || overallTendency === '忌神',
    marriageTrigger: signals.marriageTrigger,
    evidence: {
      dayun: cycle?.ganZhi ?? '童限',
      yearTendency: overallTendency,
      spousePalaceRelations: relations.map(({ name }) => name),
      ...(signals.hiddenSpouseStar ? { hiddenSpouseNote: '藏中/余气见配偶星' } : {}),
    },
  };
}

export function synastryYearWindow(p1: ReturnType<typeof synastryYearSignals>, p2: ReturnType<typeof synastryYearSignals>) {
  const underPressure = [p1, p2].filter(({ underPressure }) => underPressure).length;
  const syncAssessment = underPressure === 2 ? '同步承压' as const : underPressure === 1 ? '一方承压' as const
    : p1.evidence.yearTendency === '喜用' && p2.evidence.yearTendency === '喜用' ? '同向顺遂' as const : '中性并行' as const;
  const resonanceWindow = p1.marriageTrigger && p2.marriageTrigger && underPressure < 2
    ? '同步动婚引动' as const
    : (p1.clash && p2.clash) || underPressure === 2
      ? '同步冲克高压' as const
      : (p1.marriageTrigger || p2.marriageTrigger)
        ? '单边婚动引动' as const
        : undefined;
  return { syncAssessment, resonanceWindow };
}
