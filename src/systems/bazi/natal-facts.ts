import { pillarPositions as positions } from './pillar-labels';
import tables from './data/natal-facts-tables.json';
import {
  BRANCH_WUXING,
  getBranchWuxing,
  getElementSeasonState,
  getSanxingPairType,
  getTenStar,
  isKe,
  isLiuchong,
  isLiuhai,
  isLiuhe,
  isLiupo,
  isStemChong,
  isStemHe,
  SANHE_GROUPS,
  SANHE_WUXING,
  SANHUI_GROUPS,
  STEM_WUXING,
} from '../ganzhi-foundation';
import type { BaziPillar, PillarName } from './pillars';

const stemElements: Record<string, string> = STEM_WUXING;
const pairs = (values: string[]) => new Set(values.flatMap(([a, b]) => [a + b, b + a]));
const pairLabels = tables.pairLabels;
export type PillarRelationKind = keyof typeof pairLabels;
type PillarRelation = { kind: PillarRelationKind; name: string; values: string[]; subtype?: string; element?: string };

export const branchFormationGroups = [
  ...Object.entries(SANHE_GROUPS).map(([name, members]) => ({ name: '三合局' as const, element: SANHE_WUXING[name], members: members.join('') })),
  ...Object.entries(SANHUI_GROUPS).map(([, members]) => ({ name: '三会局' as const, element: getBranchWuxing(members[1]), members: members.join('') })),
];
export const halfGroups = tables.halfGroups;
const halfPairs = halfGroups.map((group) => ({ ...group, pairs: pairs([group.members]) }));
const archPairs = Object.entries(SANHE_GROUPS).map(([name, [first, mid, last]]) => ({
  element: SANHE_WUXING[name], mid, pairs: pairs([first + last]),
}));

/** 三合中的生旺、旺墓为半合，生墓两端只拱缺失的中神。 */
export function matchSanhePair(a: string, b: string) {
  const pair = a + b;
  const half = halfPairs.find(item => item.pairs.has(pair));
  if (half) return { kind: 'banhe' as const, name: half.name, element: half.element };
  const arch = archPairs.find(item => item.pairs.has(pair));
  if (arch) return { kind: 'gonghe' as const, element: arch.element, mid: arch.mid };
  return undefined;
}
const tenGods = ['比肩', '劫财', '正印', '偏印', '食神', '伤官', '正财', '偏财', '正官', '七杀'] as const;
const familyMembers = tables.familyMembers;
export function stemElementOf(stem: string) {
  const element = stemElements[stem];
  if (!element) throw new Error(`未知天干：${stem}`);
  return element;
}
export function seasonalState(monthElement: string, element: string) {
  return getElementSeasonState(monthElement, element);
}
export function branchesClash(first: string, second: string) {
  return Object.hasOwn(BRANCH_WUXING, first) && Object.hasOwn(BRANCH_WUXING, second) && isLiuchong(first, second);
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
  if ((isKe(a.stemElement, b.stemElement) || isKe(b.stemElement, a.stemElement)) && isLiuchong(a.zhi, b.zhi)) {
    result.push({ kind: 'tiankediChong', name: pairLabels.tiankediChong, values: [a.ganZhi, b.ganZhi] });
  }
  if (isStemHe(a.gan, b.gan)) result.push({ kind: 'tianhe', name: pairLabels.tianhe, values: [...stems] });
  if (isStemChong(a.gan, b.gan)) result.push({ kind: 'tianchong', name: pairLabels.tianchong, values: [...stems] });
  if (isLiuhe(a.zhi, b.zhi)) result.push({ kind: 'liuhe', name: pairLabels.liuhe, values: [...branches] });
  if (isLiuchong(a.zhi, b.zhi)) result.push({ kind: 'liuchong', name: pairLabels.liuchong, values: [...branches] });
  if (isLiuhai(a.zhi, b.zhi)) result.push({ kind: 'liuhai', name: pairLabels.liuhai, values: [...branches] });
  if (isLiupo(a.zhi, b.zhi)) result.push({ kind: 'po', name: pairLabels.po, values: [...branches] });
  const subtype = getSanxingPairType(a.zhi, b.zhi);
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
      const clashSources = positions.filter((other) => other !== rootPosition && isLiuchong(root.zhi, pillars[other].zhi))
        .map((other) => ({ position: other, branch: pillars[other].zhi }));
      return root.hiddenStems.flatMap((hidden, index) => stemElements[hidden.stem] === stemElement ? [{
        position: rootPosition, branch: root.zhi, stem: hidden.stem, hiddenIndex: index,
        hiddenRole: (['本气', '中气', '余气'] as const)[index], kind: index === 0 && hidden.stem === stem ? '本根' as const : '同气根' as const, clashSources,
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
    seasonStatus: seasonalState(month.branchElement, pillars[position].stemElement),
    rootStatus: roots.find((root) => root.position === position)!.status,
  }));
  return { relations, roots, tenGodDistribution, tenGodFamilies, exposedStems,
    limitation: '配对和透藏只反映原局结构；是否合化、冲根、作用成立或身强身弱，须另行分析。' };
}

/** 根据性别统一返回配偶星十神名称；性别未知时按入参决定返回全集或空。 */
export function getSpouseTenGods(gender?: 'male' | 'female', includeAllIfUnknown = false): readonly string[] {
  if (gender === 'male') return ['正财', '偏财'];
  if (gender === 'female') return ['正官', '七杀'];
  return includeAllIfUnknown ? ['正财', '偏财', '正官', '七杀'] : [];
}

/** 统一性别对应的八字乾坤造称谓。 */
export function formatBaziGenderLabel(gender?: 'male' | 'female'): string {
  return gender === 'male' ? '乾造（男）' : gender === 'female' ? '坤造（女）' : '';
}

