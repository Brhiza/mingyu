import { SANHE_GROUPS, type EarthlyBranch } from '../ganzhi-foundation';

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
  const activeBranchSet = new Set(activeBranches);
  for (const [group, members] of Object.entries(SANHE_GROUPS)) {
    if (!members.includes(triggerBranch as EarthlyBranch)) continue;
    const requiredYaoBranches = members.filter((member) => member !== triggerBranch);
    if (requiredYaoBranches.every((member) => activeBranchSet.has(member))) {
      return {
        group,
        members: [...members],
        description: `${triggerLabel}${triggerBranch}与动变爻同见三合${group}三支`,
      };
    }
  }
  return null;
}

/**
 * 带爻位去重校验的三合局触发判定：须至少来自两个不同动爻/暗动爻位（禁止单动爻+自身变爻+日月误凑成局）。
 */
export function getLiuyaoSanheWithTriggerFromEntries(
  entries: readonly LiuyaoSanheEntry[],
  triggerBranch: string,
  triggerLabel: '日辰' | '月建',
): LiuyaoSanheResult | null {
  for (const [group, members] of Object.entries(SANHE_GROUPS)) {
    if (!members.includes(triggerBranch as EarthlyBranch)) continue;
    const requiredYaoBranches = members.filter((member) => member !== triggerBranch);
    const matchedEntries = entries.filter((entry) => requiredYaoBranches.includes(entry.branch as EarthlyBranch));
    const hasAllBranches = requiredYaoBranches.every((b) =>
      matchedEntries.some((entry) => entry.branch === b),
    );
    if (!hasAllBranches) continue;
    const distinctPositions = new Set(matchedEntries.map((entry) => entry.position));
    if (distinctPositions.size >= 2) {
      return {
        group,
        members: [...members],
        description: `${triggerLabel}${triggerBranch}与${[...distinctPositions].sort((a, b) => a - b).map((p) => `第${p}爻`).join('、')}同见三合${group}三支`,
      };
    }
  }
  return null;
}

type ActiveYao = LiuyaoSanheEntry & {
  changedBranch?: string;
  isChanging: boolean;
};

export interface LiuyaoInHexagramSanheResult extends LiuyaoSanheResult {
  trigram: '内卦' | '外卦' | '跨内外卦';
  positions: number[];
}

/**
 * 检测不依赖日月的卦内自成三合局（《增删卜易·三合章》）：
 * 1) 卦中至少三爻（明动/暗动）原爻支合齐三合局三支；
 * 2) 初三两爻动（或四六两爻动）合其变出之爻共成三合局三支。
 */
export function collectLiuyaoInHexagramSanhe(activeYaos: readonly ActiveYao[]): LiuyaoInHexagramSanheResult[] {
  const results: LiuyaoInHexagramSanheResult[] = [];
  const trigrams = [
    { label: '内卦', first: 1, last: 3 },
    { label: '外卦', first: 4, last: 6 },
  ] as const;
  for (const [group, members] of Object.entries(SANHE_GROUPS)) {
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
      const firstYao = activeYaos.find((yao) => yao.position === first && yao.isChanging);
      const lastYao = activeYaos.find((yao) => yao.position === last && yao.isChanging);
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
