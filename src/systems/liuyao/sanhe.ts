import { SANHE_GROUPS } from './relations';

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
    if (!members.includes(triggerBranch)) continue;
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
    if (!members.includes(triggerBranch)) continue;
    const requiredYaoBranches = members.filter((member) => member !== triggerBranch);
    const matchedEntries = entries.filter((entry) => requiredYaoBranches.includes(entry.branch));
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

/**
 * 检测不依赖日月的卦内自成三合局（《增删卜易·三合章》）：
 * 1) 卦中至少三爻（明动/暗动）原爻支合齐三合局三支；
 * 2) 初三两爻动（或四六两爻动）合其变出之爻共成三合局三支。
 */
export function getLiuyaoInHexagramSanhe(
  activeYaos: readonly {
    position: number;
    branch: string;
    changedBranch?: string;
    isChanging: boolean;
  }[],
): LiuyaoSanheResult | null {
  if (activeYaos.length < 2) return null;
  for (const [group, members] of Object.entries(SANHE_GROUPS)) {
    const byOwn = activeYaos.filter((y) => members.includes(y.branch));
    if (
      new Set(byOwn.map((y) => y.position)).size >= 3 &&
      members.every((m) => byOwn.some((y) => y.branch === m))
    ) {
      return {
        group,
        members: [...members],
        description: `卦内三动爻（${byOwn.map((y) => `第${y.position}爻${y.branch}`).join('、')}）自成三合${group}`,
      };
    }

    for (const [posA, posB] of [
      [1, 3],
      [4, 6],
    ] as const) {
      const yaoA = activeYaos.find((y) => y.position === posA && y.isChanging);
      const yaoB = activeYaos.find((y) => y.position === posB && y.isChanging);
      if (!yaoA || !yaoB) continue;
      const pool = [
        yaoA.branch,
        yaoB.branch,
        ...(yaoA.changedBranch ? [yaoA.changedBranch] : []),
        ...(yaoB.changedBranch ? [yaoB.changedBranch] : []),
      ];
      if (members.every((m) => pool.includes(m))) {
        return {
          group,
          members: [...members],
          description: `第${posA}、${posB}两爻动合变爻成三合${group}`,
        };
      }
    }
  }
  return null;
}
