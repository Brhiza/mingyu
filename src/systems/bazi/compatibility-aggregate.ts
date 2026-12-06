import { buildBaziCompatibility } from './compatibility';
import type { BaziPillar, PillarName } from './pillars';
import { aggregateCandidateFacts } from '../shared/candidate-aggregate';

type Candidate = { index: number | null; pillars: Record<PillarName, BaziPillar> };
type Compatibility = ReturnType<typeof buildBaziCompatibility>;
type PairRelation = Compatibility['comparisons'][number]['relations'][number];
type Fact =
  | { kind: '日主关系'; value: Compatibility['dayMasterRelation'] }
  | ({ kind: '跨柱关系'; person1Pillar: PillarName; person2Pillar: PillarName; relationKind: PairRelation['kind'] } & Omit<PairRelation, 'kind'>)
  | { kind: '跨盘组合'; value: Compatibility['combinations'][number] }
  | { kind: '双向十神'; value: Compatibility['tenGodMappings'][number] };

/** 事实标识含完整柱位、取值和成员来源；组合数不是出生概率。 */
export function aggregateBaziCompatibility(first: Candidate[], second: Candidate[], page?: { offset?: number; limit?: number }) {
  return aggregateCandidateFacts<Candidate, Candidate, Fact>({
    first,
    second,
    maxTotal: 2048,
    zeroOrLimitError: '双盘候选组合须在 1 至 2048 组之间。',
    page,
    extractFacts: (a, b) => {
      const evidence = buildBaziCompatibility(a.pillars, b.pillars);
      return [
        { kind: '日主关系', value: evidence.dayMasterRelation },
        ...evidence.comparisons.flatMap((pair) => pair.relations.map(({ kind: relationKind, ...item }) => ({ kind: '跨柱关系' as const, person1Pillar: pair.person1Pillar, person2Pillar: pair.person2Pillar, relationKind, ...item }))),
        ...evidence.combinations.map((value) => ({ kind: '跨盘组合' as const, value })),
        ...evidence.tenGodMappings.map((value) => ({ kind: '双向十神' as const, value })),
      ];
    },
    limitation: '按候选时段组合计数，不按时段长度或出生概率加权；共同出现只表示所列结构在每组候选中存在，不证明现实结果。',
  });
}
