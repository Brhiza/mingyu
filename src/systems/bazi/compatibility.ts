import { pillarPositions as positions } from './pillar-labels';
import { getTenStar } from '../ganzhi-foundation';
import { isKe, isSheng } from '../calendar';
import { branchFormationGroups, comparePillars, matchSanhePair } from './natal-facts';
import { detectStemCompetition } from './cycle-signals';
import type { buildUsefulGodCoverage } from './direction-coverage';
import type { BaziPillar, PillarName } from './pillars';

type Pillars = Record<PillarName, BaziPillar>;
export const pendingUsefulGodCoverage = { status: '待计算', reason: '独立八字尚未完成双方喜用与忌神分析。' } as const;
const personIds = ['person1', 'person2'] as const;
const relation = (source: string, target: string) => source === target ? '同类' : isSheng(source, target) ? '生对方' : isSheng(target, source) ? '受对方生' : isKe(source, target) ? '克对方' : '受对方克';
const tenGod = (master: string, target: string) => getTenStar(master, target);

/** 双方四柱全部交叉比较；关系是盘面事实，不直接推导现实关系结果。 */
export function buildBaziCompatibility(person1: Pillars, person2: Pillars) {
  const charts = { person1, person2 };
  const day1 = person1.day, day2 = person2.day;
  const dayMasterRelation = { person1Stem: day1.gan, person1Element: day1.stemElement, person2Stem: day2.gan, person2Element: day2.stemElement,
    person1ToPerson2: relation(day1.stemElement, day2.stemElement), person2ToPerson1: relation(day2.stemElement, day1.stemElement),
    person2AsPerson1TenGod: tenGod(day1.gan, day2.gan), person1AsPerson2TenGod: tenGod(day2.gan, day1.gan) };
  const comparisons = positions.flatMap((left) => positions.map((right) => {
    const a = person1[left], b = person2[right], relations = comparePillars(a, b);
    // 同柱伏吟已包含同支；另列同支以保留地支单独覆盖事实。
    if (a.zhi === b.zhi && !relations.some((item) => item.kind === 'sameBranch')) relations.push({ kind: 'sameBranch', name: '地支同支', values: [a.zhi, b.zhi] });
    const pair = matchSanhePair(a.zhi, b.zhi);
    if (pair) {
      const name = pair.kind === 'banhe' ? `${pair.name}(合${pair.element})` : `拱合(暗拱${pair.element})`;
      relations.push({ kind: pair.kind, name, element: pair.element, values: [a.zhi, b.zhi] });
    }
    return { person1Pillar: left, person2Pillar: right, person1GanZhi: a.ganZhi, person2GanZhi: b.ganZhi, relations };
  }));
  const sourcesByBranch = new Map<string, { person: typeof personIds[number]; pillar: PillarName }[]>();
  for (const person of personIds) for (const pillar of positions) {
    const branch = charts[person][pillar].zhi;
    const sources = sourcesByBranch.get(branch);
    if (sources) sources.push({ person, pillar });
    else sourcesByBranch.set(branch, [{ person, pillar }]);
  }
  const p1Branches = new Set(positions.map((pillar) => person1[pillar].zhi));
  const p2Branches = new Set(positions.map((pillar) => person2[pillar].zhi));
  const combinations = branchFormationGroups.flatMap((group) => {
    const members = [...group.members].map((branch) => ({ branch, sources: sourcesByBranch.get(branch) ?? [] }));
    if (members.some((member) => !member.sources.length)) return [];
    if (members.every((member) => p1Branches.has(member.branch)) || members.every((member) => p2Branches.has(member.branch))) return [];
    if (new Set(members.flatMap((member) => member.sources.map((source) => source.person))).size < 2) return [];
    return [{ name: group.name, element: group.element,
      members: members.map(({ branch, sources }) => ({ branch, sources: sources.map((source) => ({ ...source })) })) }];
  });
  const tenGodMappings = personIds.flatMap((observer) => {
    const source = observer === 'person1' ? 'person2' as const : 'person1' as const;
    const master = charts[observer].day.gan;
    return positions.map((pillar) => {
      const p = charts[source][pillar], main = p.hiddenStems[0].stem;
      const secondaryHidden = p.hiddenStems.slice(1).map((h) => ({ stem: h.stem, tenGod: tenGod(master, h.stem) }));
      return {
        observer, source, pillar, stem: p.gan, stemTenGod: tenGod(master, p.gan),
        branch: p.zhi, mainStem: main, branchMainTenGod: tenGod(master, main),
        ...(secondaryHidden.length ? { secondaryHidden } : {}),
      };
    });
  });
  const stemCompetitions = [
    ...positions.flatMap((pos) => detectStemCompetition(
      positions.map((otherPos) => ({ label: `乙方${otherPos}`, stem: person2[otherPos].gan })),
      person1[pos].gan,
      `甲方${pos}`,
    ).map((hit) => ({ targetPerson: 'person1' as const, targetPillar: pos, ...hit }))),
    ...positions.flatMap((pos) => detectStemCompetition(
      positions.map((otherPos) => ({ label: `甲方${otherPos}`, stem: person1[otherPos].gan })),
      person2[pos].gan,
      `乙方${pos}`,
    ).map((hit) => ({ targetPerson: 'person2' as const, targetPillar: pos, ...hit }))),
  ];
  return { dayMasterRelation, comparisons, combinations, tenGodMappings, stemCompetitions,
    usefulGodCoverage: pendingUsefulGodCoverage,
    limitation: '双方干支配对、十神映射及三支齐备仅为结构事实；不证明成化、双方感情、相处行为、合作收益或事件结果。' };
}

export function summarizeUsefulGodCoverage(final: Record<'person1FromPerson2' | 'person2FromPerson1', ReturnType<typeof buildUsefulGodCoverage>>) {
  return {
    status: Object.values(final).every(({ status }) => status === '已判定')
      ? '已判定' as const : '部分判定' as const,
  };
}
