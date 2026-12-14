import {
  getElementSeasonState,
  getSanxingPairType,
  isLiuhai,
  isLiuhe,
} from '../ganzhi-foundation';
import { LU_SHEN, SANHE_SHENSHA } from '../shared/shensha-tables';
import { branchesClash, comparePillars, type NatalRelation } from './natal-facts';
import { pillarLabels, pillarPositions } from './pillar-labels';
import { buildPillarFact, type BaziPillar, type PillarName } from './pillars';
import type { calculateBaziFortune } from './fortune';
import { shenshaBasePillars, topicYearStarsAt, type BaziShenshaOptions, type calculateBaziShensha } from './shensha';
import { elementsFor } from './useful-god-catalog';
import type { UsefulGodResult } from './useful-god';
import { baziCycleWindows, baziYearWindow } from './flow-boundaries';
import { formatBeijingInterval as baziIntervalText } from '../shared/flow-window';
import { resolveAnchorYear, scanNextYearsWindow, type TopicAnchor } from './topic-timing-window';

export { resolveAnchorYear, scanNextYearsWindow };

export type TopicFocusChartSlice = {
  pillars: Record<PillarName, BaziPillar>;
  natalFacts: {
    relations: readonly NatalRelation[];
    tenGodDistribution: ReadonlyArray<{
      tenGod: string;
      visible: readonly PillarName[];
      hidden: ReadonlyArray<{ position: PillarName; stem: string }>;
    }>;
  };
  shensha: ReturnType<typeof calculateBaziShensha>;
  climate: { currentJieqi?: string | null; applicability: string; candidates: ReadonlyArray<{ label: string; status: string }> };
  climateDecision?: { decision?: string; conflicts: string[]; applied?: readonly string[] };
  usefulGod: UsefulGodResult;
  strength?: { status: string };
  gender?: 'male' | 'female';
  birthYear?: number;
};

export type TopicFocusFortuneSlice = ReturnType<typeof calculateBaziFortune>;
export type ExtendedTopic = 'travel' | 'litigation' | 'family' | 'social' | 'decision';

export interface ExtendedFocusContext {
  rules?: BaziShenshaOptions;
  chart: TopicFocusChartSlice;
  fortune?: TopicFocusFortuneSlice;
  referenceTime?: TopicAnchor;
  includeWin: boolean;
}

const FOUR_HORSE_BRANCHES = new Set(['寅', '申', '巳', '亥']);
const DIRECTION_BY_ELEMENT: Record<string, string> = { 木: '东', 火: '南', 金: '西', 水: '北', 土: '中西南东北' };
const FAMILY_PALACE_SHORT: Record<PillarName, string> = { year: '年父母', month: '月兄弟', day: '日配偶', hour: '时子女' };
const TRIPLE_XING_SETS: ReadonlyArray<{ members: readonly string[]; label: string }> = [
  { members: ['寅', '巳', '申'], label: '寅巳申三刑' },
  { members: ['丑', '戌', '未'], label: '丑戌未三刑' },
];

export const POS_SHORT = (p: PillarName) => pillarLabels[p].slice(0, 1);

export function isPillarVoid(pillars: Record<PillarName, BaziPillar>, shensha: TopicFocusChartSlice['shensha'], pos: PillarName): boolean {
  if (shensha.entries.some((e) => e.name === '空亡' && e.position === pos)) return true;
  return pos === 'day'
    ? pillars.year.voidBranches.includes(pillars.day.zhi)
    : pillars.day.voidBranches.includes(pillars[pos].zhi);
}

export function hasAnyTenGod(dist: TopicFocusChartSlice['natalFacts']['tenGodDistribution'], targets: readonly string[]): boolean {
  return targets.some((god) => {
    const item = dist.find((d) => d.tenGod === god);
    return Boolean(item && (item.visible.length > 0 || item.hidden.length > 0));
  });
}

export function isTenGodVisible(dist: TopicFocusChartSlice['natalFacts']['tenGodDistribution'], targets: readonly string[]): boolean {
  return targets.some((god) => {
    const item = dist.find((d) => d.tenGod === god);
    return Boolean(item && item.visible.length > 0);
  });
}

export function summarizeTenGodPositions(dist: TopicFocusChartSlice['natalFacts']['tenGodDistribution'], targets: readonly string[]): string {
  const parts = targets.flatMap((god) => {
    const item = dist.find((d) => d.tenGod === god);
    if (!item || (!item.visible.length && !item.hidden.length)) return [];
    const vis = item.visible.length ? `透${item.visible.map(POS_SHORT).join('')}` : '';
    const hid = item.hidden.length ? `藏${item.hidden.map((h) => POS_SHORT(h.position)).join('')}` : '';
    return [`${god}(${[vis, hid].filter(Boolean).join('·')})`];
  });
  return parts.length ? parts.join('、') : '四柱明暗皆缺';
}

export function collectShenshaHits(shensha: TopicFocusChartSlice['shensha'], names: readonly string[]): string {
  const nameSet = new Set(names);
  const grouped = new Map<string, string[]>();
  for (const entry of shensha.entries) {
    if (!nameSet.has(entry.name)) continue;
    const list = grouped.get(entry.name) ?? [];
    const pos = POS_SHORT(entry.position);
    if (!list.includes(pos)) list.push(pos);
    grouped.set(entry.name, list);
  }
  return grouped.size ? [...grouped.entries()].map(([name, pos]) => `${name}@${pos.join('')}`).join('、') : '无命中';
}

export function formatPillarRelations(relations: readonly NatalRelation[], targetPos: PillarName): string {
  const hits = relations
    .filter((r) => r.positions.includes(targetPos) && r.kind !== 'sameStem')
    .slice(0, 4)
    .map((r) => `${r.positions.map(POS_SHORT).join('')}${r.name}`);
  return hits.length ? hits.join('、') : '无显著合冲刑害';
}

export function resolveStrengthTier(chart: TopicFocusChartSlice): { tier: 'strong' | 'weak' | 'neutral'; label: string } {
  const status = chart.strength?.status;
  if (status) {
    if (status === '极强' || status === '身强' || status === '偏强') return { tier: 'strong', label: status };
    if (status === '极弱' || status === '身弱' || status === '偏弱') return { tier: 'weak', label: status };
    return { tier: 'neutral', label: status };
  }
  const el = elementsFor(chart.pillars.day.stemElement);
  const fav = new Set(chart.usefulGod.favorableWuxing);
  const unfav = new Set(chart.usefulGod.unfavorableWuxing);
  const supportFav = fav.has(el.companion) || fav.has(el.resource);
  const drainFav = fav.has(el.output) || fav.has(el.wealth) || fav.has(el.officer);
  if (drainFav && (unfav.has(el.companion) || unfav.has(el.resource))) return { tier: 'strong', label: '偏强' };
  if (supportFav && (unfav.has(el.wealth) || unfav.has(el.officer) || unfav.has(el.output))) return { tier: 'weak', label: '偏弱' };
  return { tier: 'neutral', label: '中和' };
}



export function formatTravelHorses(pillars: Pick<TopicFocusChartSlice['pillars'], 'year' | 'day'>, mode?: BaziShenshaOptions['shenshaBaseMode']) {
  return shenshaBasePillars(mode).map((key) =>
    `${key === 'year' ? '年' : '日'}马「${SANHE_SHENSHA[pillars[key].zhi]?.yima ?? ''}」`).join('/');
}

function renderTravelFocus({ chart, fortune, referenceTime, includeWin, rules }: ExtendedFocusContext): string {
  const { pillars, natalFacts, shensha, usefulGod } = chart;
  const horseStars = collectShenshaHits(shensha, ['驿马']);
  const fourHorses = pillarPositions.filter((p) => FOUR_HORSE_BRANCHES.has(pillars[p].zhi)).map((p) => `${POS_SHORT(p)}${pillars[p].zhi}`);
  const horseClashes = natalFacts.relations
    .filter((r) => r.kind === 'liuchong' && r.positions.some((p) => FOUR_HORSE_BRANCHES.has(pillars[p].zhi)))
    .slice(0, 3)
    .map((r) => `${r.positions.map(POS_SHORT).join('')}冲`);
  const fmtDirs = (els: readonly string[]) => els.map((w) => `${w}(${DIRECTION_BY_ELEMENT[w] ?? ''})`).join('、');
  const win = includeWin
    ? scanNextYearsWindow(pillars.day.gan, usefulGod, pillars.day.zhi, ['偏财', '七杀', '伤官'], fortune, referenceTime, undefined, pillars, ({ branch }) => {
        const out: string[] = [];
        if (FOUR_HORSE_BRANCHES.has(branch) && pillarPositions.some((p) => branchesClash(branch, pillars[p].zhi))) out.push('冲动四马');
        return out;
      }, 'travel')
    : '';
  return [
    '【问事专轴聚焦·出行迁移】',
    `驿马：${formatTravelHorses(pillars, rules?.shenshaBaseMode)}(${horseStars})｜四马地(寅申巳亥)：${fourHorses.join('、') || '原局无四马'}；马星冲动：${horseClashes.join('、') || '原局未冲'}。`,
    `方位喜忌：利${fmtDirs(usefulGod.favorableWuxing) || '随运调衡'}｜忌${fmtDirs(usefulGod.unfavorableWuxing) || '无定忌'}。${win}`,
  ].join('\n');
}

function renderLitigationFocus({ chart, fortune, referenceTime, includeWin }: ExtendedFocusContext): string {
  const { pillars, natalFacts, shensha, usefulGod } = chart;
  const dist = natalFacts.tenGodDistribution;
  const officialSummary = summarizeTenGodPositions(dist, ['正官', '七杀']);
  const hurtSummary = summarizeTenGodPositions(dist, ['伤官']);
  const patterns: string[] = [];
  if (hasAnyTenGod(dist, ['伤官']) && hasAnyTenGod(dist, ['正官'])) {
    patterns.push(isTenGodVisible(dist, ['伤官']) && isTenGodVisible(dist, ['正官']) ? '伤官见官(明透)' : '伤官见官(透藏)');
  }
  if (hasAnyTenGod(dist, ['偏印']) && hasAnyTenGod(dist, ['食神'])) {
    patterns.push(hasAnyTenGod(dist, ['偏财']) ? '枭神夺食(有偏财解)' : '枭神夺食');
  }
  const relHits: string[] = [];
  const natalBranchSet = new Set(pillarPositions.map((p) => pillars[p].zhi));
  for (const grp of TRIPLE_XING_SETS) if (grp.members.every((b) => natalBranchSet.has(b))) relHits.push(grp.label);
  for (const r of natalFacts.relations) {
    if (r.kind === 'xing' || r.kind === 'liuchong' || r.kind === 'liuhai' || r.kind === 'tiankediChong') {
      relHits.push(`${r.positions.map(POS_SHORT).join('')}${r.subtype ? `${r.name}(${r.subtype})` : r.name}`);
    }
  }
  const stars = collectShenshaHits(shensha, ['白虎', '灾煞', '劫煞', '亡神', '羊刃']);
  const win = includeWin
    ? scanNextYearsWindow(pillars.day.gan, usefulGod, undefined, ['正官', '七杀', '伤官', '偏印'], fortune, referenceTime, undefined, pillars, ({ branch }) => {
        const out: string[] = [];
        const clashPos = pillarPositions.find((p) => branchesClash(branch, pillars[p].zhi));
        if (clashPos) out.push(`冲${POS_SHORT(clashPos)}支`);
        const xingPos = pillarPositions.find((p) => {
          const xt = getSanxingPairType(branch, pillars[p].zhi);
          return Boolean(xt && (xt !== '自刑' || branch === pillars[p].zhi));
        });
        if (xingPos) out.push(`刑${POS_SHORT(xingPos)}支`);
        const haiPos = pillarPositions.find((p) => isLiuhai(branch, pillars[p].zhi));
        if (haiPos) out.push(`害${POS_SHORT(haiPos)}支`);
        return out.slice(0, 2);
      }, 'litigation')
    : '';
  return [
    '【问事专轴聚焦·官非是非】',
    `官杀：${officialSummary}｜伤官：${hurtSummary}｜交战/刑冲害：${[...patterns, ...relHits.slice(0, 6)].join('、') || '原局无明显刑冲害交战'}。`,
    `警示神煞：${stars}。${win}`,
  ].join('\n');
}

function renderFamilyFocus({ chart, fortune, referenceTime, includeWin }: ExtendedFocusContext): string {
  const { pillars, natalFacts, shensha, usefulGod, gender } = chart;
  const dist = natalFacts.tenGodDistribution;
  const monthEl = pillars.month.branchElement;
  const els = elementsFor(pillars.day.stemElement);
  const starSeason = (el: string) => getElementSeasonState(monthEl, el);
  const childGods = gender === 'male' ? ['正官', '七杀'] : gender === 'female' ? ['食神', '伤官'] : ['食神', '伤官', '正官', '七杀'];
  const childEl = gender === 'male' ? els.officer : els.output;
  const childLabel = gender === 'male' ? '子女星(官杀)' : gender === 'female' ? '子女星(食伤)' : '子女星(男官杀/女食伤)';
  const fatherText = `父(偏财·${starSeason(els.wealth)})${summarizeTenGodPositions(dist, ['偏财'])}`;
  const motherText = `母(正印·${starSeason(els.resource)})${summarizeTenGodPositions(dist, ['正印'])}`;
  const siblingText = `手足(比劫·${starSeason(els.companion)})${summarizeTenGodPositions(dist, ['比肩', '劫财'])}`;
  const childText = `${childLabel}·${starSeason(childEl)}:${summarizeTenGodPositions(dist, childGods)}`;
  const hourVoid = isPillarVoid(pillars, shensha, 'hour') ? `时支「${pillars.hour.zhi}」落空亡` : `时支「${pillars.hour.zhi}」不空`;
  const hourRel = formatPillarRelations(natalFacts.relations, 'hour');
  const win = includeWin
    ? scanNextYearsWindow(pillars.day.gan, usefulGod, undefined, ['偏财', '正印', ...childGods], fortune, referenceTime, undefined, pillars, ({ branch }) => {
        const tags: string[] = [];
        for (const pos of pillarPositions) {
          if (branchesClash(branch, pillars[pos].zhi)) tags.push(`冲${FAMILY_PALACE_SHORT[pos]}宫`);
          else if (isLiuhe(branch, pillars[pos].zhi)) tags.push(`合${FAMILY_PALACE_SHORT[pos]}宫`);
        }
        return tags.slice(0, 2);
      }, 'family')
    : '';
  return [
    '【问事专轴聚焦·家庭亲子】',
    `六亲星旺衰：${fatherText}｜${motherText}｜${siblingText}｜${childText}。`,
    `宫位(年父母/月门户/日夫妻/时子女)：${hourVoid}，时支${hourRel}。${win}`,
  ].join('\n');
}

function renderSocialFocus({ chart, fortune, referenceTime, includeWin, rules }: ExtendedFocusContext): string {
  const { pillars, natalFacts, shensha, usefulGod } = chart;
  const dm = pillars.day.gan;
  const dmEl = pillars.day.stemElement;
  const strength = resolveStrengthTier(chart);
  const favSet = new Set(usefulGod.favorableWuxing);
  const unfavSet = new Set(usefulGod.unfavorableWuxing);
  const peerRole = favSet.has(dmEl) || (strength.tier === 'weak' && !unfavSet.has(dmEl))
    ? `比劫(${dmEl})为喜帮扶（同侪助力、合作得人）`
    : unfavSet.has(dmEl) || strength.tier === 'strong'
      ? `比劫(${dmEl})偏忌竞争（防夺财分利、同辈掣肘）`
      : `比劫(${dmEl})中性（视原局透藏与岁运引动）`;
  const targetStars = new Set(['天乙贵人', '太极贵人', '天德贵人', '月德贵人', '禄神']);
  const starDetails = shensha.entries
    .filter((e) => targetStars.has(e.name))
    .map((e) => {
      const states: string[] = [];
      if (isPillarVoid(pillars, shensha, e.position)) states.push('空亡');
      if (pillarPositions.some((other) => other !== e.position && branchesClash(e.branch, pillars[other].zhi))) states.push('受冲');
      return `${e.name}@${POS_SHORT(e.position)}${e.branch}(${states.join('·') || '坐实'})`;
    });
  const harmonies = natalFacts.relations
    .filter((r) => r.kind === 'liuhe' || r.name === '三合局')
    .slice(0, 4)
    .map((r) => `${r.positions.map(POS_SHORT).join('')}${r.name}`);
  const luBranch = LU_SHEN[dm] ?? '';
  const win = includeWin
    ? scanNextYearsWindow(dm, usefulGod, pillars.day.zhi, ['比肩', '劫财'], fortune, referenceTime, undefined, pillars, ({ branch }) => {
        const out: string[] = [];
        if (topicYearStarsAt(pillars, branch, rules).tianyi) out.push('逢天乙');
        if (luBranch === branch) out.push('逢禄神');
        return out;
      }, 'social')
    : '';
  return [
    '【问事专轴聚焦·人际贵人】',
    `${peerRole}｜原局三合六合：${harmonies.join('、') || '无显著三合六合'}。`,
    `贵人禄神：${starDetails.slice(0, 8).join('、') || '未见天乙/太极/二德/禄神命中'}。${win}`,
  ].join('\n');
}

function renderDecisionFocus({ chart, fortune, referenceTime, includeWin }: ExtendedFocusContext): string {
  const { pillars, usefulGod, climate, climateDecision } = chart;
  const dm = pillars.day.gan;
  const strength = resolveStrengthTier(chart);
  const clarity = usefulGod.clarityProfile ? `·${usefulGod.clarityProfile.truthStatus}/${usefulGod.clarityProfile.clarityStatus}` : '';
  const fav = usefulGod.favorableWuxing.join('、') || '调衡';
  const avoid = usefulGod.unfavorableWuxing.join('、') || '偏颇';
  let climateNote = `调候平缓(${climate.currentJieqi ?? '当季'}，主从扶抑)`;
  if (usefulGod.primaryReason === '调候' || usefulGod.primaryReason === '中和调候') {
    climateNote = `调候急迫(${climate.currentJieqi ?? '极候'}，先顾${fav})`;
  } else if ('亥子丑巳午未'.includes(pillars.month.zhi) || (climateDecision?.applied?.length ?? 0) > 0) {
    climateNote = `调候中高(${climate.currentJieqi ?? '偏候'}，兼顾寒暖护持)`;
  } else if (climateDecision?.conflicts.length) {
    climateNote = '调候中等(候有分歧，主从扶抑)';
  }

  const anchorYear = resolveAnchorYear(fortune, referenceTime);
  let transitionNote = '大运未供(仅计流年承压)';
  if (fortune?.cycles.length && anchorYear) {
    const rules = typeof referenceTime === 'object' ? referenceTime.rules : undefined;
    const window = baziYearWindow(anchorYear, anchorYear + 3, rules);
    const parts = baziCycleWindows(window, fortune.cycles);
    transitionNote = parts.length === 1 && parts[0]?.cycle ? `近3年大运稳居${parts[0].cycle.ganZhi}`
      : `近3年大运：${parts.map(p => baziIntervalText(p) + (p.cycle?.ganZhi ?? (p.startTimestamp < fortune.firstTimestamp ? '未起运' : '超出排运范围'))).join('→')}`;
  }

  const win = includeWin
    ? scanNextYearsWindow(dm, usefulGod, undefined, [], fortune, referenceTime, undefined, pillars, ({ gz, coveringCycle }) => {
        const yearPillar = buildPillarFact(gz, dm, false, pillars.day.earthRule);
        const tags: string[] = [];
        let highRisk = false;
        const checkPair = (target: BaziPillar, label: string, cycleMode: boolean) => {
          const rels = comparePillars(yearPillar, target);
          if (rels.some((r) => r.kind === 'tiankediChong')) { tags.push(cycleMode ? '岁运天克地冲' : `岁冲克${label}`); highRisk = true; }
          else if (rels.some((r) => r.kind === 'fuyin')) { tags.push(cycleMode ? '岁运并临伏吟' : `伏吟${label}`); highRisk = true; }
          else if (rels.some((r) => r.kind === 'tianchong') && rels.some((r) => r.kind === 'liuchong')) {
            tags.push(cycleMode ? '岁运反吟' : `反吟${label}`); highRisk = true;
          }
        };
        for (const pos of pillarPositions) checkPair(pillars[pos], `${POS_SHORT(pos)}柱`, false);
        if (coveringCycle) checkPair(coveringCycle.pillar, '', true);
        tags.push(highRisk ? '承压高' : '承压平');
        return tags.slice(0, 3);
      }, 'decision')
    : '';

  return [
    '【问事专轴聚焦·抉择取舍】',
    `日主${strength.label}·用神${usefulGod.useful}(喜${fav}/忌${avoid}${clarity})｜${climateNote}。`,
    includeWin ? `${transitionNote}。${win}` : '',
  ].join('\n');
}

export function renderExtendedBaziFocus(focus: ExtendedTopic, ctx: ExtendedFocusContext): string {
  switch (focus) {
    case 'travel': return renderTravelFocus(ctx);
    case 'litigation': return renderLitigationFocus(ctx);
    case 'family': return renderFamilyFocus(ctx);
    case 'social': return renderSocialFocus(ctx);
    case 'decision': return renderDecisionFocus(ctx);
  }
}
