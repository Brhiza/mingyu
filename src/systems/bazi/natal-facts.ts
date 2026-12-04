import { pillarPositions as positions } from './pillar-labels';
import tables from './data/natal-facts-tables.json';
import { getTenStar, STEM_WUXING } from '../ganzhi-foundation';
import type { BaziPillar, PillarName } from './pillars';

const stemElements: Record<string, string> = STEM_WUXING;
const pairs = (values: string[]) => new Set(values.flatMap(([a, b]) => [a + b, b + a]));
function pairSets<K extends string>(definitions: Record<K, string[]>): Record<K, Set<string>> {
  return Object.fromEntries(Object.entries<string[]>(definitions).map(([kind, values]) => [kind, pairs(values)])) as Record<K, Set<string>>;
}
const branchPairs = pairSets(tables.branchPairs);
const stemPairs = pairSets(tables.stemPairs);
const pairLabels = tables.pairLabels;
export type PillarRelationKind = keyof typeof pairLabels;
type PillarRelation = { kind: PillarRelationKind; name: string; values: string[]; subtype?: string };
const pairTables = {
  stems: Object.entries(stemPairs) as Array<[keyof typeof stemPairs, Set<string>]>,
  branches: Object.entries(branchPairs) as Array<[keyof typeof branchPairs, Set<string>]>,
};

export const branchFormationGroups = tables.branchFormationGroups;
const halfGroups = tables.halfGroups;
const halfPairs = halfGroups.map((group) => ({ ...group, pairs: pairs([group.members]) }));
const tenGods = ['比肩', '劫财', '正印', '偏印', '食神', '伤官', '正财', '偏财', '正官', '七杀'] as const;
const familyMembers = tables.familyMembers;
const seasonStates: Record<string, Record<string, string>> = tables.seasonStates;
export function stemElementOf(stem: string) {
  const element = stemElements[stem];
  if (!element) throw new Error(`未知天干：${stem}`);
  return element;
}
export function seasonalState(monthElement: string, element: string) {
  const state = seasonStates[monthElement]?.[element];
  if (!state) throw new Error(`无法确定月令五行状态：${monthElement}/${element}`);
  return state;
}
export function branchesClash(first: string, second: string) { return branchPairs.liuchong.has(first + second); }
const overcome = pairs(tables.overcome);

function punishment(a: string, b: string) {
  if ((a === '子' && b === '卯') || (a === '卯' && b === '子')) return '无礼之刑';
  if (a !== b && '寅巳申'.includes(a) && '寅巳申'.includes(b)) return '无恩之刑';
  if (a !== b && '丑戌未'.includes(a) && '丑戌未'.includes(b)) return '恃势之刑';
  if (a === b && '辰午酉亥'.includes(a)) return '自刑';
  return undefined;
}

type Pillars = Record<PillarName, BaziPillar>;
export interface NatalRelation {
  name: string; positions: PillarName[]; values: string[]; element?: string; subtype?: string; kind?: PillarRelationKind;
}

/** 两柱之间只返回固定干支配对；同柱伏吟不重复计同干、同支。 */
export function comparePillars(a: BaziPillar, b: BaziPillar) {
  const stems = a.gan + b.gan, branches = a.zhi + b.zhi;
  const result: PillarRelation[] = [];
  if (a.ganZhi === b.ganZhi) result.push({ kind: 'fuyin', name: pairLabels.fuyin, values: [a.ganZhi, b.ganZhi] });
  else {
    if (a.gan === b.gan) result.push({ kind: 'sameStem', name: pairLabels.sameStem, values: [...stems] });
    if (a.zhi === b.zhi) result.push({ kind: 'sameBranch', name: pairLabels.sameBranch, values: [...branches] });
  }
  if (overcome.has(a.stemElement + b.stemElement) && branchPairs.liuchong.has(branches)) {
    result.push({ kind: 'tiankediChong', name: pairLabels.tiankediChong, values: [a.ganZhi, b.ganZhi] });
  }
  for (const [kind, table] of pairTables.stems) if (table.has(stems)) result.push({ kind, name: pairLabels[kind], values: [...stems] });
  for (const [kind, table] of pairTables.branches) if (table.has(branches)) result.push({ kind, name: pairLabels[kind], values: [...branches] });
  const subtype = punishment(a.zhi, b.zhi);
  if (subtype) result.push({ kind: 'xing', name: pairLabels.xing, values: [...branches], subtype });
  return result;
}

/** 逐柱记录固定配对及根的直接来源，不裁定合化、冲根程度、旺衰或格局。 */
export function buildNatalFacts(pillars: Pillars, commanderStem?: string) {
  const relations: NatalRelation[] = [];
  for (let i = 0; i < positions.length; i++) for (let j = i + 1; j < positions.length; j++) {
    const a = positions[i], b = positions[j], branches = pillars[a].zhi + pillars[b].zhi;
    for (const fact of comparePillars(pillars[a], pillars[b])) relations.push({ ...fact, positions: [a, b] });
    for (const half of halfPairs) if (half.pairs.has(branches)) relations.push({ name: half.name, element: half.element, positions: [a, b], values: [...branches] });
    for (let k = j + 1; k < positions.length; k++) {
      const c = positions[k], values = [pillars[a].zhi, pillars[b].zhi, pillars[c].zhi], members = new Set(values);
      for (const group of branchFormationGroups) if (members.size === 3 && [...group.members].every((value) => members.has(value))) {
        relations.push({ name: group.name, element: group.element, positions: [a, b, c], values });
      }
    }
  }
  const roots = positions.map((position) => {
    const { gan: stem, stemElement, tenGod } = pillars[position];
    const sources = positions.flatMap((rootPosition) => {
      const root = pillars[rootPosition];
      const clashSources = positions.filter((other) => other !== rootPosition && branchPairs.liuchong.has(root.zhi + pillars[other].zhi))
        .map((other) => ({ position: other, branch: pillars[other].zhi }));
      return root.hiddenStems.flatMap((hidden, index) => stemElements[hidden.stem] === stemElement ? [{
        position: rootPosition, branch: root.zhi, stem: hidden.stem, hiddenIndex: index,
        hiddenRole: (['本气', '中气', '余气'] as const)[index], kind: hidden.stem === stem ? '本根' as const : '同气根' as const, clashSources,
      }] : []);
    });
    return { position, stem, tenGod: position === 'day' ? getTenStar(stem, stem) : tenGod,
      status: sources.some((source) => source.kind === '本根') ? '有本根' : sources.length ? '有同气根' : '无根', sources };
  });
  const tenGodDistribution = tenGods.map((tenGod) => ({ tenGod,
    visible: positions.filter((position) => position !== 'day' && pillars[position].tenGod === tenGod),
    hidden: positions.flatMap((position) => pillars[position].hiddenStems.flatMap((hidden, index) => hidden.tenGod === tenGod ? [{ position, stem: hidden.stem, hiddenIndex: index }] : [])),
  }));
  const tenGodFamilies = Object.entries(familyMembers).map(([family, members]) => ({ family,
    members: tenGodDistribution.filter((item) => (members as readonly string[]).includes(item.tenGod)).map((item) => item.tenGod),
    visibleCount: tenGodDistribution.filter((item) => (members as readonly string[]).includes(item.tenGod)).reduce((sum, item) => sum + item.visible.length, 0),
    hiddenCount: tenGodDistribution.filter((item) => (members as readonly string[]).includes(item.tenGod)).reduce((sum, item) => sum + item.hidden.length, 0),
  }));
  const month = pillars.month;
  const exposedStems = positions.map((position) => ({ position, stem: pillars[position].gan,
    matchesCommander: commanderStem === undefined ? null : pillars[position].gan === commanderStem,
    monthHiddenIndex: month.hiddenStems.findIndex((hidden) => hidden.stem === pillars[position].gan),
    sameElementAsMonthBranch: pillars[position].stemElement === month.branchElement,
    seasonStatus: seasonStates[month.branchElement][pillars[position].stemElement],
    rootStatus: roots.find((root) => root.position === position)!.status,
  }));
  return { relations, roots, tenGodDistribution, tenGodFamilies, exposedStems,
    limitation: '配对和透藏只反映原局结构；是否合化、冲根、作用成立或身强身弱，须另行分析。' };
}

