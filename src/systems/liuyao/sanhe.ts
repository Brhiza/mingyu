import tables from './data/sanhe-data.json';
import { SANHE_GROUPS, type EarthlyBranch } from '../ganzhi-foundation';
import { indexBy } from '../shared/declarative';

const groups = Object.entries(SANHE_GROUPS).map(([group, members]) => ({ group, members }));
const groupByTrigger = new Map(groups.flatMap((entry) => entry.members.map((branch) => [
  branch, { ...entry, required: entry.members.filter((member) => member !== branch) },
] as const)));

export interface LiuyaoSanheEntry {
  position: number;
  branch: string;
}

export interface LiuyaoSanheResult {
  group: string;
  members: string[];
  description: string;
}

/** 按动爻、暗动爻及其变爻，复算月建或日辰参与的三合三支。 */
export function getLiuyaoSanheWithTrigger(
  activeBranches: readonly string[],
  triggerBranch: string,
  triggerLabel: '日辰' | '月建',
): LiuyaoSanheResult | null {
  const match = groupByTrigger.get(triggerBranch as EarthlyBranch);
  if (!match) return null;
  const branches = new Set(activeBranches);
  const { group, members, required } = match;
  if (!required.every((branch) => branches.has(branch))) return null;
  return { group, members: [...members], description: `${triggerLabel}${triggerBranch}与动变爻同见三合${group}三支` };
}

/** 三合须来自至少两个动爻或暗动爻位。 */
export function getLiuyaoSanheWithTriggerFromEntries(
  entries: readonly LiuyaoSanheEntry[],
  triggerBranch: string,
  triggerLabel: '日辰' | '月建',
): LiuyaoSanheResult | null {
  const match = groupByTrigger.get(triggerBranch as EarthlyBranch);
  if (!match) return null;
  const { group, members, required } = match;
  const matched = entries.filter(({ branch }) => required.includes(branch as EarthlyBranch));
  const positions = [...new Set(matched.map((entry) => entry.position))].sort((a, b) => a - b);
  if (positions.length < 2 || !required.every((branch) => matched.some((entry) => entry.branch === branch))) {
    return null;
  }
  const positionText = positions.map((position) => `第${position}爻`).join('、');
  return { group, members: [...members], description: `${triggerLabel}${triggerBranch}与${positionText}同见三合${group}三支` };
}

type ActiveYao = LiuyaoSanheEntry & {
  changedBranch?: string;
  isChanging: boolean;
};

export interface LiuyaoInHexagramSanheResult extends LiuyaoSanheResult {
  trigram: '内卦' | '外卦' | '跨内外卦';
  positions: number[];
}

const trigrams = tables.trigrams as ReadonlyArray<{
  first: number;
  last: number;
  label: '内卦' | '外卦';
}>;

/**
 * 检测不依赖日月的卦内自成三合局（《增删卜易·三合章》）：
 * 1) 卦中至少三爻（明动/暗动）原爻支合齐三合局三支；
 * 2) 初三两爻动（或四六两爻动）合其变出之爻共成三合局三支。
 */
export function collectLiuyaoInHexagramSanhe(activeYaos: readonly ActiveYao[]): LiuyaoInHexagramSanheResult[] {
  const results: LiuyaoInHexagramSanheResult[] = [];
  const movingByPosition = indexBy(activeYaos.filter((yao) => yao.isChanging).reverse(), (yao) => yao.position);
  for (const { group, members } of groups) {
    const byOwn = activeYaos.filter((yao) => members.includes(yao.branch as EarthlyBranch));
    const hasThreeBranches = (yaos: readonly ActiveYao[]) => new Set(yaos.map((yao) => yao.position)).size >= 3
      && members.every((member) => yaos.some((yao) => yao.branch === member));
    const addOwn = (yaos: readonly ActiveYao[], trigram: LiuyaoInHexagramSanheResult['trigram']) => {
      results.push({
        group, members: [...members], trigram,
        positions: [...new Set(yaos.map((yao) => yao.position))].sort((a, b) => a - b),
        description: `卦内三动爻（${yaos.map((yao) => `第${yao.position}爻${yao.branch}`).join('、')}）自成三合${group}`,
      });
    };
    const localMatches = trigrams.map(({ first, last, label }) => ({
      label, yaos: byOwn.filter(({ position }) => position >= first && position <= last),
    })).filter(({ yaos }) => hasThreeBranches(yaos));
    for (const { yaos, label } of localMatches) addOwn(yaos, label);
    if (!localMatches.length && hasThreeBranches(byOwn)) addOwn(byOwn, '跨内外卦');

    for (const { first, last, label } of trigrams) {
      if (localMatches.some((match) => match.label === label)) continue;
      const firstYao = movingByPosition.get(first);
      const lastYao = movingByPosition.get(last);
      if (!firstYao || !lastYao) continue;
      const branches = [firstYao.branch, lastYao.branch, firstYao.changedBranch, lastYao.changedBranch];
      if (members.every((member) => branches.includes(member))) {
        results.push({
          group, members: [...members], trigram: label, positions: [first, last],
          description: `第${first}、${last}两爻动合变爻成三合${group}`,
        });
      }
    }
  }
  return results;
}

/** 保留只消费首局的调用方式。 */
export function getLiuyaoInHexagramSanhe(activeYaos: readonly ActiveYao[]): LiuyaoSanheResult | null {
  const first = collectLiuyaoInHexagramSanhe(activeYaos)[0];
  return first ? { group: first.group, members: first.members, description: first.description } : null;
}
