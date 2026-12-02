import type { BaziPillar, PillarName } from './pillars';
import { branchFormationGroups, comparePillars } from './natal-facts';

type ActiveName = 'dayun' | 'year' | 'month' | 'day' | 'hour';
type Layer = { id: string; ganZhi: string; pillar: BaziPillar };
type ActiveLayer = Layer & { id: ActiveName };
const positions: PillarName[] = ['year', 'month', 'day', 'hour'];

export function findBaziFormationCompletions<T>(natalBranches: ReadonlySet<string>, active: readonly T[], branchOf: (layer: T) => string) {
  return branchFormationGroups.flatMap(({ name, element, members }) => {
    const branches = [...members];
    const missingBranches = branches.filter((branch) => !natalBranches.has(branch));
    const contributions = active.filter((layer) => missingBranches.includes(branchOf(layer)));
    if (!missingBranches.length || missingBranches.some((branch) => !contributions.some((layer) => branchOf(layer) === branch))) return [];
    return [{ name, element, branches, missingBranches, contributions }];
  });
}

/** 对原局与指定瞬时的岁运逐层比对；没有命中的层级对也保留。 */
export function buildFortuneEvidence(pillars: Record<PillarName, BaziPillar>, active: ActiveLayer[]) {
  const natal: Layer[] = positions.map((position) => ({ id: `natal-${position}`, ganZhi: pillars[position].ganZhi, pillar: pillars[position] }));
  const comparisons = active.flatMap((source, index) => [...natal, ...active.slice(0, index)].map((target) => {
    const relations: Array<ReturnType<typeof comparePillars>[number] | { kind: 'suiyun'; name: string; values: string[]; subtype?: never }> = comparePillars(source.pillar, target.pillar);
    if (((source.id === 'year' && target.id === 'dayun') || (source.id === 'dayun' && target.id === 'year')) && source.ganZhi === target.ganZhi) {
      relations.push({ kind: 'suiyun', name: '岁运并临', values: [source.ganZhi, target.ganZhi] });
    }
    return { source: source.id, sourceGanZhi: source.ganZhi, target: target.id, targetGanZhi: target.ganZhi, relations };
  }));
  const natalBranches = new Set(natal.map((layer) => layer.pillar.zhi));
  const all = [...natal, ...active];
  const formations = findBaziFormationCompletions(natalBranches, active, (layer) => layer.pillar.zhi)
    .map(({ name, element, branches, contributions }) => ({
      name, element, branches,
      participants: all.filter((layer) => branches.includes(layer.pillar.zhi)).map((layer) => ({ layer: layer.id, branch: layer.pillar.zhi })),
      triggers: contributions.map((layer) => ({ layer: layer.id, branch: layer.pillar.zhi })),
    }));
  return { comparisons, formations,
    limitation: '只比较所列原局及岁运层级的固定干支关系；三支齐全不等于成化，关系成立也不单独决定事件、吉凶或应期。' };
}
