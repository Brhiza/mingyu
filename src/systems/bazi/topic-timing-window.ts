import {
  EARTHLY_BRANCHES,
  getBranchWuxing,
  getHiddenMainStem,
  getLifeStage,
  getSanxingPairType,
  getTenStar,
  getYearSixtyCycle,
  isKe,
  isLiuhai,
  isLiuhe,
  type EarthlyBranch,
} from '../ganzhi-foundation';
import { BEIJING_TIMEZONE_HOURS, HOUR_MS, parseIsoTimestamp } from '../shared/civil-time';
import { hongluanBranch, SANHE_SHENSHA, tianxiBranch, wenchangBranch, YANG_REN } from '../shared/shensha-tables';
import type { calculateBaziFortune } from './fortune';
import { branchFormationGroups, branchesClash, stemElementOf } from './natal-facts';
import { pillarPositions } from './pillar-labels';
import type { BaziPillar, PillarName } from './pillars';
import type { UsefulGodResult } from './useful-god';

export type TopicTimingFortuneSlice = ReturnType<typeof calculateBaziFortune>;

export interface TopicTimingYearContext {
  year: number;
  gz: string;
  stem: string;
  branch: string;
  coveringCycle?: TopicTimingFortuneSlice['cycles'][number];
}

const POS_SHORT = (p: PillarName) => (p === 'year' ? '年' : p === 'month' ? '月' : p === 'day' ? '日' : '时');

const TRIPLE_XING_SETS: ReadonlyArray<{ members: readonly string[]; label: string }> = [
  { members: ['寅', '巳', '申'], label: '寅巳申三刑' },
  { members: ['丑', '戌', '未'], label: '丑戌未三刑' },
];

export function resolveAnchorYear(
  fortune: TopicTimingFortuneSlice | undefined,
  referenceTime: string | number | undefined,
): number | undefined {
  if (referenceTime !== undefined) {
    const ts = typeof referenceTime === 'number' ? referenceTime : parseIsoTimestamp(referenceTime);
    if (Number.isFinite(ts)) return new Date(ts + BEIJING_TIMEZONE_HOURS * HOUR_MS).getUTCFullYear();
  } else if (fortune?.cycles.length) {
    return new Date(fortune.cycles[0].startTimestamp + BEIJING_TIMEZONE_HOURS * HOUR_MS).getUTCFullYear();
  }
  return undefined;
}

function collectTopicYearShenshaTags(params: {
  topic: string | undefined;
  dayStem: string;
  branch: string;
  pillars: Record<PillarName, BaziPillar> | undefined;
  coveringCycle: TopicTimingFortuneSlice['cycles'][number] | undefined;
}): string[] {
  const { topic, dayStem, branch, pillars, coveringCycle } = params;
  if (!topic) return [];
  const tags: string[] = [];

  if (topic === 'ganqing' && pillars) {
    if (branch === hongluanBranch(pillars.year.zhi)) tags.push('值红鸾');
    if (branch === tianxiBranch(pillars.year.zhi)) tags.push('值天喜');
    if (branch === SANHE_SHENSHA[pillars.year.zhi]?.taohua || branch === SANHE_SHENSHA[pillars.day.zhi]?.taohua) {
      tags.push('值桃花');
    }
  } else if (topic === 'travel' && pillars) {
    if (branch === SANHE_SHENSHA[pillars.year.zhi]?.yima || branch === SANHE_SHENSHA[pillars.day.zhi]?.yima) {
      tags.push('值驿马');
    }
  } else if (topic === 'academic') {
    const wcBranches = [wenchangBranch(dayStem), ...(pillars ? [wenchangBranch(pillars.year.gan)] : [])];
    if (wcBranches.includes(branch)) tags.push('值文昌');
  } else if ((topic === 'litigation' || topic === 'guaishen') && pillars) {
    const natalBranches = new Set(pillarPositions.map((p) => pillars[p].zhi));
    const allBranches = new Set([...natalBranches, ...(coveringCycle ? [coveringCycle.pillar.zhi] : []), branch]);
    for (const grp of TRIPLE_XING_SETS) {
      if (
        grp.members.includes(branch)
        && !grp.members.every((b) => natalBranches.has(b))
        && grp.members.every((b) => allBranches.has(b))
      ) {
        tags.push(`构${grp.label}`);
      }
    }
    if ((branch === '子' && natalBranches.has('卯')) || (branch === '卯' && natalBranches.has('子'))) {
      tags.push('构子卯刑');
    }
    if (topic === 'guaishen' && !tags.some((t) => t.startsWith('构'))) {
      const pairHit = pillarPositions.find((p) => {
        const xt = getSanxingPairType(branch, pillars[p].zhi);
        return Boolean(xt && (xt !== '自刑' || branch === pillars[p].zhi));
      });
      if (pairHit) {
        const xt = getSanxingPairType(branch, pillars[pairHit].zhi);
        tags.push(xt === '自刑' ? '值自刑' : `刑${POS_SHORT(pairHit)}支`);
      } else if (pillarPositions.some((p) => isLiuhai(branch, pillars[p].zhi))) {
        const haiPos = pillarPositions.find((p) => isLiuhai(branch, pillars[p].zhi))!;
        tags.push(`害${POS_SHORT(haiPos)}支`);
      }
    }
    const yangRenBranch = EARTHLY_BRANCHES.find((b) => getLifeStage(dayStem, b, { earthRule: pillars.day.earthRule }) === '帝旺')
      ?? YANG_REN[dayStem];
    if (yangRenBranch) {
      if (natalBranches.has(yangRenBranch) && branchesClash(branch, yangRenBranch)) {
        tags.push(`羊刃冲(${yangRenBranch})`);
      } else if (branch === yangRenBranch) {
        const clashPos = pillarPositions.find((p) => branchesClash(branch, pillars[p].zhi));
        if (clashPos) tags.push(`羊刃冲${POS_SHORT(clashPos)}`);
      }
    }
  }

  return tags;
}

export function scanNextYearsWindow(
  dayStem: string,
  usefulGod: UsefulGodResult,
  targetBranch: string | undefined,
  targetTenGods: readonly string[],
  fortune: TopicTimingFortuneSlice | undefined,
  referenceTime: string | number | undefined,
  treasuryBranches?: readonly string[],
  pillars?: Record<PillarName, BaziPillar>,
  extraYearTags?: (ctx: TopicTimingYearContext) => string[],
  topic?: string,
): string {
  const fav = new Set(usefulGod.favorableWuxing);
  const unfav = new Set(usefulGod.unfavorableWuxing);
  const anchorYear = resolveAnchorYear(fortune, referenceTime);
  if (!anchorYear) return '';

  const elementRole = (el: string) => (fav.has(el) ? '喜' : unfav.has(el) ? '忌' : '平');
  const formatCycleBase = (cycle: TopicTimingFortuneSlice['cycles'][number]) =>
    `${cycle.pillar.ganZhi}(干${elementRole(cycle.pillar.stemElement)}支${elementRole(cycle.pillar.branchElement)})`;

  const anchorMidTs = Date.UTC(anchorYear, 5, 15);
  const anchorCycle = fortune?.cycles.find((c) => c.startTimestamp <= anchorMidTs && anchorMidTs < c.endTimestamp);
  const cyclePrefix = anchorCycle ? `大运${formatCycleBase(anchorCycle)}·` : '';

  const notes: string[] = [];
  for (let offset = 0; offset < 3; offset++) {
    const year = anchorYear + offset;
    const gz = getYearSixtyCycle(year);
    const stem = gz.slice(0, 1);
    const branch = gz.slice(1, 2);
    const stemEl = stemElementOf(stem);
    const branchEl = getBranchWuxing(branch);
    const midTs = Date.UTC(year, 5, 15);
    const coveringCycle = fortune?.cycles.find((c) => c.startTimestamp <= midTs && midTs < c.endTimestamp);
    const formedUnfav: string[] = [];
    if (pillars) {
      const natalBranches = new Set(pillarPositions.map((p) => pillars[p].zhi));
      const allBranches = new Set([...natalBranches, ...(coveringCycle ? [coveringCycle.pillar.zhi] : []), branch]);
      for (const group of branchFormationGroups) {
        const members = [...group.members];
        if (members.includes(branch) && !members.every((b) => natalBranches.has(b)) && members.every((b) => allBranches.has(b)) && unfav.has(group.element)) {
          formedUnfav.push(`${group.members}${group.name}忌${group.element}`);
        }
      }
    }

    const tags: string[] = [];
    const stemFav = fav.has(stemEl), stemUnfav = unfav.has(stemEl);
    const branchFav = fav.has(branchEl), branchUnfav = unfav.has(branchEl);
    if ((stemFav && branchUnfav) || (stemUnfav && branchFav)) tags.push('喜忌兼见');
    else if (stemFav || branchFav) tags.push(formedUnfav.length ? '喜忌兼见' : '用神助');
    else if (stemUnfav && branchUnfav) tags.push('忌神偏重');
    else if (stemUnfav || branchUnfav) tags.push('忌神承压');

    if (formedUnfav.length) {
      tags.push(formedUnfav[0]!);
      if (stemFav && !stemUnfav) tags.push('干喜为用·防支局暗耗');
      else if (branchFav && !branchUnfav) tags.push('支助仍防合局暗耗');
    }

    if (coveringCycle && gz === coveringCycle.pillar.ganZhi) {
      tags.push('岁运并临');
    } else if (coveringCycle && anchorCycle && coveringCycle.pillar.ganZhi !== anchorCycle.pillar.ganZhi) {
      tags.push(`入${formatCycleBase(coveringCycle)}`);
    }

    if (pillars) {
      for (const pos of ['day', 'month'] as const) {
        const target = pillars[pos];
        if (gz === target.ganZhi) {
          tags.push(`伏吟${POS_SHORT(pos)}柱`);
        } else if ((isKe(stemEl, target.stemElement) || isKe(target.stemElement, stemEl)) && branchesClash(branch, target.zhi)) {
          tags.push(`天克地冲${POS_SHORT(pos)}柱`);
        }
      }
    }

    const stemGod = getTenStar(dayStem, stem);
    if (targetTenGods.includes(stemGod)) tags.push(`透${stemGod}`);
    const branchMainGod = getTenStar(dayStem, getHiddenMainStem(branch));
    if (targetTenGods.includes(branchMainGod)) tags.push(`支藏${branchMainGod}`);

    if (targetBranch) {
      if (branchesClash(branch, targetBranch)) tags.push(`冲${targetBranch}`);
      else if (isLiuhe(branch, targetBranch)) tags.push(`合${targetBranch}`);
    }
    if (treasuryBranches?.some((tb) => branchesClash(branch, tb))) tags.push('冲开财库');

    for (const st of collectTopicYearShenshaTags({ topic, dayStem, branch, pillars, coveringCycle })) {
      if (!tags.includes(st)) tags.push(st);
    }

    const extra = extraYearTags?.({ year, gz, stem, branch, coveringCycle }) ?? [];
    for (const item of extra) if (!tags.includes(item)) tags.push(item);

    const maxCap = Math.max(formedUnfav.length ? 6 : 5, extra.length ? 5 : 4);
    const selected = tags.length > maxCap && extra.length
      ? [...tags.slice(0, maxCap - 1), extra[extra.length - 1]!]
      : tags.slice(0, maxCap);
    const deduped = [...new Set(selected)];
    if (deduped.length) notes.push(`${year}${gz}(${deduped.join('·')})`);
  }
  return notes.length ? `${cyclePrefix}近3年：${notes.join('；')}` : '';
}
