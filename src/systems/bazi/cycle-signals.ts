import triggerRules from './data/fortune-trigger-rules.json';
import { getSanxingPairType, getStemWuxing, isKe, isLiuhe, isSheng, isStemChong, isStemHe } from '../ganzhi-foundation';
import { branchFormationGroups, branchesClash, comparePillars, halfGroups, seasonalState } from './natal-facts';
import { pillarPositions } from './pillar-labels';
import type { BaziPillar, PillarName } from './pillars';
import type { PatternConflictChain } from './pattern-relations';

type Pillars = Record<PillarName, BaziPillar>;

export interface FortuneSignal {
  ganZhi: string;
  tenGod?: string;
  wuxingTag: string;
  favorableScore: number;
  triggersRemedy: boolean;
  triggersPathogen: boolean;
  remedyTag: string;
  pathogenTag: string;
  clashTags: string[];
}

export const TRIPLE_PUNISH_GROUPS: ReadonlyArray<{ members: readonly string[]; label: string }> = [
  { members: ['寅', '巳', '申'], label: '寅巳申三刑' },
  { members: ['丑', '戌', '未'], label: '丑戌未三刑' },
];

export const STOREHOUSE_ELEMENTS: Readonly<Record<string, string>> = {
  辰: '水',
  戌: '火',
  丑: '金',
  未: '木',
};

export interface StemCompetitionHit {
  competingStem: string;
  targetStem: string;
  count: number;
  labels: string[];
  favored: boolean;
  text: string;
}

/** 检测两个及以上相同天干争合/妒合目标天干（含喜用被合绊标注）。 */
export function detectStemCompetition(
  pool: ReadonlyArray<{ label: string; stem: string }>,
  targetStem: string,
  targetLabel: string,
  fav?: ReadonlySet<string>,
): StemCompetitionHit[] {
  const byStem = new Map<string, string[]>();
  for (const item of pool) {
    if (!item.stem || !isStemHe(item.stem, targetStem)) continue;
    const labels = byStem.get(item.stem) ?? [];
    labels.push(item.label);
    byStem.set(item.stem, labels);
  }
  const hits: StemCompetitionHit[] = [];
  for (const [stem, labels] of byStem) {
    if (labels.length < 2) continue;
    const el = getStemWuxing(stem);
    const favored = Boolean(fav?.has(el));
    const countWord = labels.length === 2 ? '两' : `${labels.length}个`;
    hits.push({
      competingStem: stem,
      targetStem,
      count: labels.length,
      labels,
      favored,
      text: `${countWord}${stem}争合${targetLabel}${targetStem}${favored ? `(合绊喜${el})` : ''}`,
    });
  }
  return hits;
}

export interface StorehouseClashInfo {
  storehouse: string;
  storehouseElement: string;
  relation: '六冲' | '相刑';
  openMode: '六冲开库' | '相刑开库';
  natalOpened: boolean;
  natalClash: boolean;
  tombOrTreasury: '库' | '墓';
  clashSeverity: '相刑引动' | '过冲损根' | '墓逢冲受制' | '适度开库';
}

/** 统一判定墓库地支受冲/相刑（剔除自刑）后的开库模式、衰旺库墓与过冲损根等级。 */
export function classifyStorehouseClash(
  natal: Pillars,
  position: PillarName,
  clashingBranch: string,
  extraClashCount = 0,
): StorehouseClashInfo | null {
  const original = natal[position];
  const element = STOREHOUSE_ELEMENTS[original.zhi];
  if (!element) return null;
  const isClash = branchesClash(original.zhi, clashingBranch);
  const xing = getSanxingPairType(original.zhi, clashingBranch);
  if (!isClash && (!xing || xing === '自刑')) return null;
  const relation = isClash ? '六冲' as const : '相刑' as const;
  const openMode = isClash ? '六冲开库' as const : '相刑开库' as const;
  const natalClash = pillarPositions.some((other) => other !== position && branchesClash(original.zhi, natal[other].zhi));
  const natalOpened = natalClash || pillarPositions.some((other) => {
    const otherXing = getSanxingPairType(original.zhi, natal[other].zhi);
    return other !== position && Boolean(otherXing && otherXing !== '自刑');
  });
  const season = seasonalState(natal.month.branchElement, element);
  const exposedInNatal = pillarPositions.some((p) => natal[p].stemElement === element);
  const tombOrTreasury: '库' | '墓' = ['旺', '相'].includes(season) || exposedInNatal ? '库' : '墓';
  const clashSeverity = openMode === '相刑开库'
    ? '相刑引动'
    : (natalClash || extraClashCount >= 2)
      ? '过冲损根'
      : tombOrTreasury === '墓'
        ? '墓逢冲受制'
        : '适度开库';
  return { storehouse: original.zhi, storehouseElement: element, relation, openMode, natalOpened, natalClash, tombOrTreasury, clashSeverity };
}

const SHORT_POS: Record<PillarName, string> = { year: '年', month: '月', day: '日', hour: '时' };
const POS_CODE_MAP: Record<string, PillarName> = { 年: 'year', 月: 'month', 日: 'day', 时: 'hour' };
const STOREHOUSE_BRANCHES = new Set(['辰', '戌', '丑', '未']);
const triggerRulesInOrder = Object.entries(triggerRules);

export interface BoundStemInfo {
  stem: string;
  partner: string;
  isWealthResource: boolean;
}

export function collectNatalBoundStems(pillars: Pillars): Map<string, BoundStemInfo> {
  const bound = new Map<string, BoundStemInfo>();
  const vis = pillarPositions.map((p) => pillars[p]);
  for (let i = 0; i < vis.length - 1; i++) {
    const a = vis[i]!;
    const b = vis[i + 1]!;
    if (!isStemHe(a.gan, b.gan)) continue;
    const clashed = vis.some((other) => other !== a && other !== b && (isStemChong(other.gan, a.gan) || isStemChong(other.gan, b.gan)));
    if (clashed) continue;
    const isWealthResource = (a.tenGod.includes('财') && b.tenGod.includes('印'))
      || (a.tenGod.includes('印') && b.tenGod.includes('财'));
    bound.set(a.gan, { stem: a.gan, partner: b.gan, isWealthResource });
    bound.set(b.gan, { stem: b.gan, partner: a.gan, isWealthResource });
  }
  return bound;
}

export function evaluateWuxingAlignment({ stemElement: stem, branchElement: branch }: BaziPillar, fav: Set<string>, unfav: Set<string>) {
  const pair = stem === branch ? stem : stem + branch;
  if (fav.has(stem) && fav.has(branch)) return { tag: `喜${pair}`, score: 2 };
  if (unfav.has(stem) && unfav.has(branch)) return { tag: `忌${pair}`, score: -2 };
  const classify = (element: string) => fav.has(element) ? 1 : unfav.has(element) ? -1 : 0;
  const senses = [classify(stem), classify(branch)];
  const tag = [stem, branch].map((element, index) => {
    const sense = senses[index];
    return sense ? `${sense > 0 ? '喜' : '忌'}${element}` : '';
  }).join('');
  return { tag: tag || `平${pair}`, score: senses[0]! + senses[1]! };
}

export function evaluateConflictChainTriggers(pillar: BaziPillar, conflictChains: PatternConflictChain[]) {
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

export function findMissingTriplePunishBranch(branchA: string, branchB: string, availableBranches: ReadonlySet<string>): string | undefined {
  for (const tp of TRIPLE_PUNISH_GROUPS) {
    if (branchA !== branchB && tp.members.includes(branchA) && tp.members.includes(branchB)) {
      const missing = tp.members.find((m) => !availableBranches.has(m));
      if (missing) return missing;
    }
  }
  return undefined;
}

export function evaluateNatalInteractions(
  targetPillar: BaziPillar,
  natal: Pillars,
  fav: Set<string>,
  unfav: Set<string>,
  includeYearHour = true,
  isAnnualOrCycle = false,
  isCycle = false,
): string[] {
  const tags: string[] = [];
  const clashTargets = (['month', 'day', ...(includeYearHour ? ['year', 'hour'] as const : [])] as PillarName[])
    .filter((pos) => branchesClash(targetPillar.zhi, natal[pos].zhi));
  if (clashTargets.length >= 2) {
    const order: PillarName[] = ['month', 'day', 'year', 'hour'];
    tags.push(`冲${order.filter((p) => clashTargets.includes(p)).map((p) => SHORT_POS[p]).join('')}支`);
  } else if (clashTargets.length === 1) {
    const p = clashTargets[0]!;
    tags.push(`冲${SHORT_POS[p]}支`);
  }
  if (!isAnnualOrCycle) return tags;

  const activePositions = includeYearHour ? pillarPositions : (['month', 'day'] as const);
  const natalBranches = new Set(activePositions.map((pos) => natal[pos].zhi));
  const combinedBranches = new Set([...natalBranches, targetPillar.zhi]);

  const completedTriplePunishes = TRIPLE_PUNISH_GROUPS.filter((tp) =>
    tp.members.includes(targetPillar.zhi)
    && !tp.members.every((b) => natalBranches.has(b))
    && tp.members.every((b) => combinedBranches.has(b)));
  const completedPunishBranches = new Set(completedTriplePunishes.flatMap((tp) => tp.members));

  const priorityOrder: readonly PillarName[] = ['day', 'month', 'hour', 'year'];
  const collected: Array<{ weight: number; tag: string }> = [];
  let hasLiuheWithNatal = false;
  let hasFormationWithNatal = false;

  for (const pos of priorityOrder) {
    const posRels = comparePillars(targetPillar, natal[pos]);
    const hasTKDC = posRels.some((r) => r.kind === 'tiankediChong');
    for (const rel of posRels) {
      let tag = '';
      let weight = 0;
      if (rel.kind === 'tiankediChong') { tag = `天克地冲${SHORT_POS[pos]}`; weight = 10; }
      else if (rel.kind === 'fuyin') { tag = `伏吟${SHORT_POS[pos]}`; weight = 8; }
      else if (rel.kind === 'liuhe') { tag = `合${SHORT_POS[pos]}`; weight = 7; hasLiuheWithNatal = true; }
      else if (rel.kind === 'xing') {
        if (completedPunishBranches.has(targetPillar.zhi) && completedPunishBranches.has(natal[pos].zhi)) continue;
        if (rel.subtype === '自刑') tag = `刑${SHORT_POS[pos]}·自刑`;
        else {
          const missing = findMissingTriplePunishBranch(targetPillar.zhi, natal[pos].zhi, combinedBranches);
          tag = missing ? `刑${SHORT_POS[pos]}·缺${missing}待刑` : `刑${SHORT_POS[pos]}`;
        }
        weight = 6;
      } else if (rel.kind === 'liuhai') { tag = `害${SHORT_POS[pos]}`; weight = 5; }
      else if (rel.kind === 'tianchong' && !hasTKDC) { tag = `干冲${SHORT_POS[pos]}`; weight = 4; }
      else if (rel.kind === 'tianhe') { tag = `干合${SHORT_POS[pos]}`; weight = 3; }
      else if (rel.kind === 'sameBranch' && !isCycle) { tag = `同支${SHORT_POS[pos]}`; weight = 2; }
      if (tag) collected.push({ weight, tag });
    }
  }

  const formedCycleElements = new Set<string>();
  for (const group of branchFormationGroups) {
    const members = [...group.members];
    if (members.includes(targetPillar.zhi) && !members.every((b) => natalBranches.has(b)) && members.every((b) => combinedBranches.has(b))) {
      const sense = fav.has(group.element) ? '喜' : unfav.has(group.element) ? '忌' : '';
      collected.push({ weight: 9, tag: `${group.members}${group.name}${sense}${group.element}` });
      formedCycleElements.add(group.element);
      hasFormationWithNatal = true;
    }
  }
  for (const half of halfGroups) {
    if (formedCycleElements.has(half.element) || !half.members.includes(targetPillar.zhi)) continue;
    const other = half.members[0] === targetPillar.zhi ? half.members[1] : half.members[0];
    const matchedPos = activePositions.filter((pos) => natal[pos].zhi === other);
    if (!matchedPos.length) continue;
    const sense = fav.has(half.element) ? '喜' : unfav.has(half.element) ? '忌' : '';
    const prefix = matchedPos.length >= 2 ? `双${other}${targetPillar.zhi}` : `${other}${targetPillar.zhi}`;
    const posNote = matchedPos.length === 1 ? `(合${SHORT_POS[matchedPos[0]!]!}支)` : '';
    collected.push({ weight: 8, tag: `${prefix}半合${sense}${half.element}${posNote}` });
    hasFormationWithNatal = true;
  }
  for (const tp of completedTriplePunishes) {
    collected.push({ weight: 9, tag: tp.label });
  }

  if (clashTargets.length > 0 && (hasLiuheWithNatal || hasFormationWithNatal)) {
    collected.push({ weight: 7, tag: '合冲并发·贪合减冲' });
  }
  for (const pos of clashTargets) {
    const targetBranch = natal[pos].zhi;
    const natalBoundInLiuhe = pillarPositions.some((other) => other !== pos && isLiuhe(targetBranch, natal[other].zhi)
      && !pillarPositions.some((c) => c !== pos && c !== other && branchesClash(natal[c].zhi, targetBranch)));
    if (natalBoundInLiuhe) {
      collected.push({ weight: 6, tag: `冲开${SHORT_POS[pos]}支原局合` });
      break;
    }
  }
  for (const pos of clashTargets) {
    const zhi = natal[pos].zhi;
    if (!STOREHOUSE_BRANCHES.has(zhi)) continue;
    const natalOpened = pillarPositions.some((other) =>
      other !== pos && (branchesClash(zhi, natal[other].zhi) || Boolean(getSanxingPairType(zhi, natal[other].zhi) && getSanxingPairType(zhi, natal[other].zhi) !== '自刑')));
    const storedEl = zhi === '辰' ? '水' : zhi === '戌' ? '火' : zhi === '丑' ? '金' : '木';
    const isTreasury = ['旺', '相'].includes(seasonalState(natal.month.branchElement, storedEl))
      || pillarPositions.some((p) => natal[p].stemElement === storedEl);
    const tag = natalOpened
      ? (isTreasury ? `叠冲${SHORT_POS[pos]}库(过冲损根)` : `叠冲${SHORT_POS[pos]}墓(损根)`)
      : (isTreasury ? `冲开${SHORT_POS[pos]}库` : `冲${SHORT_POS[pos]}墓(待扶)`);
    collected.push({ weight: 6, tag });
    break;
  }

  const maxTags = isCycle ? 7 : 6;
  collected.sort((a, b) => b.weight - a.weight);
  let omittedCount = 0;
  for (const { tag } of collected) {
    if (tags.includes(tag)) continue;
    if (tags.length >= maxTags) {
      omittedCount += 1;
      continue;
    }
    tags.push(tag);
  }
  if (omittedCount > 0) tags.push(`+${omittedCount}项`);
  return tags;
}

export function applyBranchFormationAvoidPenalty(
  signal: FortuneSignal,
  pillar: BaziPillar,
  fav: Set<string>,
  unfav: Set<string>,
  addStemSuppressHint = false,
): void {
  if (signal.wuxingTag.includes('(合忌') || signal.wuxingTag.includes('(合喜')) return;
  const stemPart = fav.has(pillar.stemElement)
    ? `喜${pillar.stemElement}`
    : unfav.has(pillar.stemElement) ? `忌${pillar.stemElement}` : pillar.stemElement;
  const avoidMatch = signal.clashTags
    .find((t) => /(?:三合|三会|半合)局?忌([木火土金水])/u.test(t))
    ?.match(/(?:三合|三会|半合)局?忌([木火土金水])/u);
  if (avoidMatch && fav.has(pillar.branchElement)) {
    signal.wuxingTag = `${stemPart}·支${pillar.branchElement}(合忌${avoidMatch[1]})`;
    signal.favorableScore -= 2;
    if (addStemSuppressHint && fav.has(pillar.stemElement)) {
      const stemControlTag = isKe(pillar.stemElement, avoidMatch[1]!)
        ? '以干喜制忌'
        : isSheng(avoidMatch[1]!, pillar.stemElement)
          ? '以干喜泄忌'
          : '喜忌并见';
      signal.clashTags.push(`天干透喜·地支合忌(${stemControlTag})`);
    }
    return;
  }
  const favMatch = signal.clashTags
    .find((t) => /(?:三合|三会)局?喜([木火土金水])/u.test(t))
    ?.match(/(?:三合|三会)局?喜([木火土金水])/u);
  if (favMatch && !fav.has(pillar.branchElement)) {
    signal.wuxingTag = `${stemPart}·支${pillar.branchElement}(合喜${favMatch[1]})`;
    signal.favorableScore += unfav.has(pillar.branchElement) ? 2 : 1;
    if (addStemSuppressHint && unfav.has(pillar.branchElement)) {
      signal.clashTags.push(`忌支合化喜局(化${favMatch[1]}增吉)`);
    }
  }
}

export function annotateBoundStemClashTags(
  pillar: BaziPillar,
  natal: Pillars,
  boundStems: ReadonlyMap<string, BoundStemInfo>,
  fav: Set<string>,
  unfav: Set<string>,
  clashTags: readonly string[],
): string[] {
  return clashTags.map((t) => {
    const m = /^(?:干冲|天克地冲)([年月日时])$/u.exec(t);
    const pos = m?.[1] ? POS_CODE_MAP[m[1]] : undefined;
    if (!pos) return t;
    const natP = natal[pos];
    const info = boundStems.get(natP.gan);
    if (!info || !isStemChong(pillar.gan, natP.gan)) return t;
    if (!info.isWealthResource) {
      return `${t}(冲开原局${natP.gan}${info.partner}合绊)`;
    }
    if (isKe(pillar.stemElement, natP.stemElement)) {
      if (fav.has(pillar.stemElement) && unfav.has(natP.stemElement)) {
        return `${t}(牵动原局合绊，喜干制忌兼辨冲开)`;
      }
      if (unfav.has(pillar.stemElement)) {
        return `${t}(牵动原局合绊，忌干克制合干，须防冲开生变)`;
      }
      return `${t}(牵动原局合绊，${pillar.gan}${pillar.stemElement}克${natP.gan}${natP.stemElement}，须辨冲开解绊)`;
    }
    return `${t}(牵动原局合绊，${natP.gan}${natP.stemElement}克${pillar.gan}${pillar.stemElement}，须辨冲激解绊)`;
  });
}

export function applyYearCycleInteractions(
  base: FortuneSignal,
  yearPillar: BaziPillar,
  cyclePillar: BaziPillar,
  cycleGanZhi: string,
  natal: Pillars,
  fav: Set<string>,
  unfav: Set<string>,
): void {
  if (yearPillar.ganZhi === cycleGanZhi) {
    const stemSense = fav.has(yearPillar.stemElement) ? 1 : unfav.has(yearPillar.stemElement) ? -1 : 0;
    const branchSense = fav.has(yearPillar.branchElement) ? 1 : unfav.has(yearPillar.branchElement) ? -1 : 0;
    const senseNote = stemSense > 0 && branchSense > 0 ? '(喜用)'
      : stemSense < 0 && branchSense < 0 ? '(忌神重压)'
      : stemSense !== 0 || branchSense !== 0 ? '(喜忌并见)' : '';
    base.clashTags.push(`岁运并临${cycleGanZhi}${senseNote}`);
  } else if (branchesClash(yearPillar.zhi, cyclePillar.zhi)) {
    const stemControls = isKe(yearPillar.stemElement, cyclePillar.stemElement)
      || isKe(cyclePillar.stemElement, yearPillar.stemElement);
    base.clashTags.push(stemControls ? `天克地冲大运${cycleGanZhi}` : `冲大运${cycleGanZhi}`);
    if (isStemHe(yearPillar.gan, cyclePillar.gan)) base.clashTags.push(`干合大运${cycleGanZhi}`);
  } else {
    if (isStemChong(yearPillar.gan, cyclePillar.gan)) base.clashTags.push(`干冲大运${cycleGanZhi}`);
    if (isStemHe(yearPillar.gan, cyclePillar.gan)) base.clashTags.push(`干合大运${cycleGanZhi}`);
  }

  const natalBranches = new Set(pillarPositions.map((p) => natal[p].zhi));
  const allThreeBranches = new Set([...natalBranches, cyclePillar.zhi, yearPillar.zhi]);
  const formedYearCycleEls = new Set<string>();
  let yearCycleHarmonizes = false;
  for (const group of branchFormationGroups) {
    const members = [...group.members];
    if (members.includes(yearPillar.zhi) && !members.every((b) => natalBranches.has(b)) && members.every((b) => allThreeBranches.has(b))) {
      const sense = fav.has(group.element) ? '喜' : unfav.has(group.element) ? '忌' : '';
      const formTag = `${group.members}${group.name}${sense}${group.element}`;
      base.clashTags = base.clashTags.filter((tag) =>
        !(tag.includes(`半合${group.element}`) || tag.includes(`半合喜${group.element}`) || tag.includes(`半合忌${group.element}`)));
      formedYearCycleEls.add(group.element);
      if (!base.clashTags.includes(formTag)) base.clashTags.push(formTag);
      yearCycleHarmonizes = true;
    }
  }
  for (const half of halfGroups) {
    if (formedYearCycleEls.has(half.element)) continue;
    if (yearPillar.zhi !== cyclePillar.zhi && half.members.includes(yearPillar.zhi) && half.members.includes(cyclePillar.zhi)) {
      const sense = fav.has(half.element) ? '喜' : unfav.has(half.element) ? '忌' : '';
      const halfTag = `${half.members}半合${sense}${half.element}(合大运)`;
      if (!base.clashTags.some((t) => t.startsWith(`${half.members}半合`))) base.clashTags.push(halfTag);
      yearCycleHarmonizes = true;
    }
  }
  if (isLiuhe(yearPillar.zhi, cyclePillar.zhi)) yearCycleHarmonizes = true;

  let completedTriplePunish = false;
  for (const tp of TRIPLE_PUNISH_GROUPS) {
    if (tp.members.includes(yearPillar.zhi) && !tp.members.every((b) => natalBranches.has(b)) && tp.members.every((b) => allThreeBranches.has(b))) {
      if (!base.clashTags.includes(tp.label)) base.clashTags.push(tp.label);
      completedTriplePunish = true;
    }
  }
  if (completedTriplePunish) {
    base.clashTags = base.clashTags.filter((t) => !/^刑[年月日时](?:·缺.+)?$/u.test(t));
  } else if (yearPillar.zhi !== cyclePillar.zhi) {
    const missing = findMissingTriplePunishBranch(yearPillar.zhi, cyclePillar.zhi, allThreeBranches);
    if (missing) base.clashTags.push(`刑运·缺${missing}待刑`);
  }
  if (yearCycleHarmonizes && (branchesClash(yearPillar.zhi, cyclePillar.zhi) || base.clashTags.some((t) => /^冲[年月日时]/.test(t)))) {
    if (!base.clashTags.includes('合冲并发·贪合减冲')) base.clashTags.push('合冲并发·贪合减冲');
  }
  applyBranchFormationAvoidPenalty(base, yearPillar, fav, unfav, true);
}
