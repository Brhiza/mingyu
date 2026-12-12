import almanacModernData from './data/almanac-modern.json';
import { normalizeDayOfficer } from './calibration';
import { classifyAstrolabeAspect } from './scoring/astrolabe';
import { normalizeZiweiPalaceName } from '../ziwei/palace-utils';
import { pickSeeded } from './seed';
import type {
  FortuneCalendarContext,
  FortuneQimenSummary,
  FortuneScope,
  MonthlyDaySlice,
  PersonalAstrolabeSummary,
  PersonalBaziSummary,
  PersonalZiweiSummary,
  YearlyMonthSlice,
} from './types';

export type ActionGroup =
  | 'sign' | 'wealth_in' | 'wealth_spend' | 'new_start' | 'career' | 'learn' | 'social'
  | 'romance' | 'cleanup' | 'digital' | 'grooming' | 'diet_rest' | 'exercise' | 'travel'
  | 'conflict' | 'overwork' | 'mindset' | 'safety';

type ActionCandidate = Readonly<{ text: string; group: ActionGroup; weight: number }>;
type ActionPair = { suitable?: readonly ActionCandidate[]; caution?: readonly ActionCandidate[] };
type TenGodTone = 'fav' | 'unfav' | 'neutral';

const tables = almanacModernData as typeof almanacModernData & {
  almanacSuitableMap: Record<string, ActionCandidate>;
  almanacCautionMap: Record<string, ActionCandidate>;
  dutyActionMap: Record<string, ActionPair>;
  twelveStarActions: Record<string, ActionPair>;
  qimenDoorActions: Record<string, ActionPair>;
  qimenGodActions: Record<string, { suitable?: ActionCandidate; caution?: ActionCandidate }>;
  tenGodActions: Record<string, Record<TenGodTone, ActionPair>>;
};
const seasons = tables.seasons.map(({ terms, ...actions }) => ({ terms: new RegExp(terms), actions }));
const shensha = tables.shensha.map(({ pattern, ...actions }) => ({ pattern: new RegExp(pattern), actions }));
const starActions = new Map(tables.starActions.flatMap(({ stars, suitable }) =>
  stars.map((star) => [star, { suitable }] as const)));
const CAUTION_PENALTIES = new Set(tables.CAUTION_PENALTIES);
const CAUTION_BOOSTS = new Set(tables.CAUTION_BOOSTS);
const HIGH_SCORE_BOOSTS = new Set(tables.HIGH_SCORE_BOOSTS);

type ActionGroups = Map<ActionGroup, { weight: number; texts: Set<string> }>;

function groupBestActions(
  candidates: readonly ActionCandidate[],
  adjustWeight: (candidate: ActionCandidate) => number = (candidate) => candidate.weight,
): ActionGroups {
  const groups: ActionGroups = new Map();
  for (const item of candidates) {
    const weight = adjustWeight(item);
    const best = groups.get(item.group);
    if (!best) {
      groups.set(item.group, { weight, texts: new Set([item.text]) });
    } else if (weight > best.weight) {
      best.weight = weight;
      best.texts.clear();
      best.texts.add(item.text);
    } else if (weight === best.weight) {
      best.texts.add(item.text);
    }
  }
  return groups;
}

function selectDiversePool(
  groups: ActionGroups,
  blockedGroups: ReadonlySet<ActionGroup>,
  seedKey: string,
  fallbacks: readonly ActionCandidate[],
): string[] {
  const groupWinners: ActionCandidate[] = [];
  for (const [group, { weight, texts }] of groups) {
    if (blockedGroups.has(group)) continue;
    const index = groupWinners.length;
    const text = pickSeeded([...texts], `${seedKey}:g${index}`, index);
    groupWinners.push({ text, group, weight });
  }

  groupWinners.sort((a, b) => b.weight - a.weight || a.text.localeCompare(b.text));

  const picked: string[] = [];
  const usedGroups = new Set<ActionGroup>();
  for (const w of groupWinners) {
    if (!picked.includes(w.text)) {
      picked.push(w.text);
      usedGroups.add(w.group);
    }
    if (picked.length >= 6) break;
  }

  if (picked.length < 5) {
    for (const fb of fallbacks) {
      if (blockedGroups.has(fb.group) || usedGroups.has(fb.group) || picked.includes(fb.text)) continue;
      picked.push(fb.text);
      usedGroups.add(fb.group);
      if (picked.length >= 5) break;
    }
  }
  return picked;
}

export interface ModernActionGuideInput {
  scope: FortuneScope;
  overallScore: number;
  calendar: FortuneCalendarContext;
  qimen?: FortuneQimenSummary | null;
  bazi?: PersonalBaziSummary | null;
  ziwei?: PersonalZiweiSummary | null;
  astrolabe?: PersonalAstrolabeSummary | null;
  activeTenGod?: string | null;
  tenGodTone?: TenGodTone;
  wuyunRelation?: string | null;
  wuyunMonthStepKind?: string | null;
  monthlyDays?: readonly MonthlyDaySlice[];
  yearlyMonths?: readonly YearlyMonthSlice[];
  dimensions?: readonly import('./types').FortuneDimension[];
  seedKey: string;
}

export function buildModernActionGuide(input: ModernActionGuideInput) {
  const { scope, overallScore, calendar, qimen, bazi, ziwei, astrolabe, activeTenGod, tenGodTone = 'neutral',
    wuyunRelation, wuyunMonthStepKind, monthlyDays, yearlyMonths, dimensions, seedKey } = input;
  const suitablePool: ActionCandidate[] = [];
  const cautionPool: ActionCandidate[] = [];
  const add = (actions?: ActionPair, scale = 1) => {
    if (!actions) return;
    for (const [pool, items] of [[suitablePool, actions.suitable], [cautionPool, actions.caution]] as const) {
      for (const item of items ?? []) pool.push(scale === 1 ? item : { ...item, weight: item.weight * scale });
    }
  };
  const rule = (actions: unknown, when = true) => { if (when) add(actions as ActionPair); };
  const season = () => seasons.find(({ terms }) => terms.test(calendar.solarTerm))?.actions ?? tables.winter;

  if (scope === 'daily') {
    for (const name of calendar.recommends) if (tables.almanacSuitableMap[name]) suitablePool.push(tables.almanacSuitableMap[name]);
    for (const name of calendar.avoids) if (tables.almanacCautionMap[name]) cautionPool.push(tables.almanacCautionMap[name]);
    add(tables.dutyActionMap[normalizeDayOfficer(calendar.dayOfficer)]);
    add(tables.twelveStarActions[calendar.twelveStar]);
    rule(starActions.get(calendar.twentyEightStar));
    rule(tables.unluckyStar, calendar.twentyEightStarLuck === '凶');
    rule(season());
  }
  if (qimen) {
    add(tables.qimenDoorActions[qimen.zhiShi], scope === 'daily' ? 1 : 0.85);
    const god = tables.qimenGodActions[qimen.zhiShiGod];
    if (god?.suitable) suitablePool.push(god.suitable);
    if (god?.caution) cautionPool.push(god.caution);
    rule(tables.qimenVoid, Boolean(qimen.zhiShiVoid));
  }
  if (bazi) {
    if (activeTenGod) add(tables.tenGodActions[activeTenGod]?.[tenGodTone]);
    for (const { kind, layer } of bazi.pillarHits ?? []) {
      const key = layer === 'day' || layer === 'month' ? layer : 'other';
      if (kind === 'clash') rule(tables.clash[key]);
      if (kind === 'harmony' || kind === 'stem-he') rule(tables.harmony[key]);
    }
    const stages: Record<string, unknown> = tables.lifeStages;
    if (bazi.activeChangSheng) rule(stages[bazi.activeChangSheng]);
    for (const { pattern, actions } of shensha) rule(actions, bazi.shenshaHits.some((name) => pattern.test(name)));
    rule(tables.baziVoid, Boolean(bazi.isKongWang));
  }
  if (ziwei) {
    const placements = scope === 'daily' ? ziwei.dailyMutagens : scope === 'monthly' ? ziwei.monthlyMutagens : ziwei.yearlyMutagens;
    const mutagens: Record<string, unknown> = tables.mutagens;
    for (const { mutagen, targetPalace } of placements) rule(mutagens[mutagen + normalizeZiweiPalaceName(targetPalace)]);
  }
  for (const { aspectLabel, movingName } of astrolabe?.topAspects.slice(0, 3) ?? []) {
    const kind = classifyAstrolabeAspect(aspectLabel, movingName);
    const good = kind === 'good';
    const tense = kind === 'tense';
    const planet = tables.planets.find(({ name, aspect }) =>
      movingName.includes(name) && (aspect === 'any' || (aspect === 'good' ? good : tense)));
    rule({ suitable: good ? planet?.suitable : [], caution: tense ? planet?.caution : [] });
  }
  if (scope === 'monthly') {
    rule(tables.monthGood, (monthlyDays?.filter(({ rating }) => rating === '优选').length ?? 0) >= 7);
    rule(tables.monthCaution, (monthlyDays?.filter(({ rating }) => rating === '慎用').length ?? 0) >= 6);
    rule(season());
    rule(tables.monthly);
    rule(tables.monthConflict, wuyunMonthStepKind === '客克主' || wuyunMonthStepKind === '主克客');
  } else if (scope === 'yearly') {
    rule(tables.yearGood, (yearlyMonths?.filter(({ trend }) => trend === '旺').length ?? 0) >= 4);
    rule(tables.yearCaution, (yearlyMonths?.filter(({ trend }) => trend === '谨').length ?? 0) >= 3);
    rule(tables.yearly);
    rule(tables.yearConflict, wuyunRelation === '天刑' || wuyunRelation === '不和');
    rule(tables.yearHarmony, wuyunRelation === '顺化' || wuyunRelation === '同气');
  }

  const isHighTone = overallScore >= 78;
  const isCautionTone = overallScore < 62;
  const suitableGroups = groupBestActions(suitablePool, ({ group, weight }) => {
    if (isCautionTone && CAUTION_PENALTIES.has(group)) return weight - 3.5;
    if (isCautionTone && CAUTION_BOOSTS.has(group)) return weight + 2;
    if (isHighTone && HIGH_SCORE_BOOSTS.has(group)) return weight + 1.5;
    return weight;
  });
  const cautionGroups = groupBestActions(cautionPool);
  const blockInSuitable = new Set<ActionGroup>();
  const blockInCaution = new Set<ActionGroup>();
  const bias = isCautionTone ? -1.5 : isHighTone ? 1.5 : 0;
  for (const group of tables.CONFLICT_GROUPS as ActionGroup[]) {
    const suitable = suitableGroups.get(group);
    const caution = cautionGroups.get(group);
    if (!suitable || !caution) continue;
    if (Math.max(0, suitable.weight) + bias >= Math.max(0, caution.weight)) blockInCaution.add(group);
    else blockInSuitable.add(group);
  }

  const dailySuitFallbacks: ActionCandidate[] = tables.dailySuitFallbacks as ActionCandidate[];
  const dailyCautFallbacks: ActionCandidate[] = tables.dailyCautFallbacks as ActionCandidate[];

  const suitable = selectDiversePool(suitableGroups, blockInSuitable, `${seedKey}:suit`, dailySuitFallbacks);
  const caution = selectDiversePool(cautionGroups, blockInCaution, `${seedKey}:caut`, dailyCautFallbacks);

  const decisionScore = dimensions?.find((d) => d.id === 'decision')?.score;
  const shouldSoftenDecisiveActions = isCautionTone
    || (decisionScore !== undefined && decisionScore < 52)
    || calendar.dayOfficer === '破'
    || (calendar.dayOfficer === '闭' && cautionGroups.has('sign'));
  const sanitizedSuitable = shouldSoftenDecisiveActions
    ? [...new Set(suitable.map((item) => {
        if (/立刻动手/u.test(item)) return '先复盘核对、暂缓开启新局';
        if (!/敲定|拍板|签约|成交|立约|大额转账/u.test(item)) return item;
        if (/协作/u.test(item)) return '跨组摸底核对条款';
        if (/报价|催款|资产/u.test(item)) return '梳理账目核对明细';
        return '整理书面备忘清单';
      }))]
    : suitable;
  const sanitizedCaution = shouldSoftenDecisiveActions
    ? [...new Set(caution.map((item) =>
        (/等万事俱备拖延错过/u.test(item) ? '仓促拍板签约与盲目开启新局' : item)))]
    : caution;

  return { suitable: sanitizedSuitable, caution: sanitizedCaution };
}
