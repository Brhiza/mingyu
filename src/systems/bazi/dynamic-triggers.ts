import { pillarPositions as positions, pillarLabels as natalLabels } from './pillar-labels';
import tables from './data/dynamic-triggers-tables.json';
import { isKe } from '../ganzhi-foundation';
import { branchesClash, comparePillars, matchSanhePair, seasonalState } from './natal-facts';
import { findBaziFormationCompletions, type buildFortuneEvidence } from './fortune-evidence';
import { classifyStorehouseClash, detectStemCompetition, STOREHOUSE_ELEMENTS, TRIPLE_PUNISH_GROUPS } from './cycle-signals';
import type { BaziPillar, PillarName } from './pillars';

type Pillars = Record<PillarName, BaziPillar>;
type Layer = 'dayun' | 'year' | 'month' | 'day' | 'hour';
type AnyFortuneLayer = Layer;
const anyLayerLabels: Record<AnyFortuneLayer, string> = { dayun: '大运', year: '流年', month: '流月', day: '流日', hour: '流时' };
const storehouseLabelMap: Record<string, string> = { 木: '木库', 火: '火库', 土: '土库', 金: '金库', 水: '水库' };
const keyTenGodDomain = (tenGod: string) => {
  if (tenGod === '正财' || tenGod === '偏财') return '财星';
  if (tenGod === '正官' || tenGod === '七杀') return '官杀';
  if (tenGod === '正印' || tenGod === '偏印') return '印星';
  if (tenGod === '食神' || tenGod === '伤官') return '食伤';
  return '比劫';
};
export type BaziTriggerDirections = {
  favorableWuxing: readonly string[];
  unfavorableWuxing: readonly string[];
  conditionalFavorableWuxing?: readonly string[];
  conditionalFavorableStems?: readonly string[];
  conditionalUnfavorableStems?: readonly string[];
};
type DynamicPillars = Partial<Record<Layer, BaziPillar>>;
const layers: readonly Layer[] = ['dayun', 'year', 'month', 'day', 'hour'];
const layerLabels: Record<Layer, string> = { ...tables.layerLabels, day: '流日', hour: '流时' };
const storehouseElements: Readonly<Record<string, string>> = STOREHOUSE_ELEMENTS;
const tenGodFamilies: Record<string, string> = tables.tenGodFamilies;

const concurrenceClassic = tables.concurrenceClassic;

function elementCondition(element: string, directions?: BaziTriggerDirections, stem?: string) {
  if (stem && directions?.conditionalUnfavorableStems?.includes(stem)) return '条件忌';
  if (stem && directions?.conditionalFavorableStems?.includes(stem)) return '条件喜用';
  const favorable = directions?.favorableWuxing.includes(element);
  const unfavorable = directions?.unfavorableWuxing.includes(element);
  if (favorable && unfavorable) return '喜忌并见';
  if (favorable) return '喜用';
  if (unfavorable) return '忌';
  if (directions?.conditionalFavorableWuxing?.includes(element)) return '调候喜用';
  return '未定';
}

// missingBranches 指原局所缺。只有已被岁运补齐的组合才会进入这一步。
type FormationEvidence = {
  season: ReturnType<typeof seasonalState>;
  stemLeads: { layer: Layer | 'natal'; ganZhi: string }[];
  clashes: { layer: Layer | 'natal'; ganZhi: string; member: string }[];
};

function formationVerdict(evidence: FormationEvidence, scope: number) {
  const visible = ({ layer }: { layer: Layer | 'natal' }) => layer === 'natal' || layers.indexOf(layer) <= scope;
  if (evidence.clashes.some(visible)) return '齐局逢冲，合化待核';
  if (evidence.season !== '旺' && evidence.season !== '相') return '齐局失令，合化待核';
  return evidence.stemLeads.some(visible) ? '得令透干，成化候选' : '得令未透，待引化';
}

export function buildBaziDynamicTriggers(natal: Pillars, dynamic: DynamicPillars, directions?: BaziTriggerDirections, yangBlade?: () => boolean) {
  const activeLayers: readonly Layer[] = layers.filter((layer) => Boolean(dynamic[layer]));
  const pillarPairs = activeLayers.flatMap((layer) => {
    const active = dynamic[layer]!;
    return positions.flatMap((position) => {
      const original = natal[position];
      const relations = comparePillars(active, original);
      const fuyin = relations.some((item) => item.kind === 'fuyin');
      const heavenlyControl = relations.some((item) => item.kind === 'tiankediChong');
      const stemClash = relations.some((item) => item.kind === 'tianchong');
      const branchClash = branchesClash(active.zhi, original.zhi);
      const fullClash = stemClash && branchClash;
      if (!fuyin && !heavenlyControl && !fullClash) return [];
      const controllingStem = heavenlyControl
        ? (isKe(active.stemElement, original.stemElement) ? active.gan : original.gan)
        : null;
      return [{
        layer, position, activeGanZhi: active.ganZhi, natalGanZhi: original.ganZhi,
        fuyin, heavenlyControlEarthlyClash: heavenlyControl, fanyin: heavenlyControl || fullClash,
        evidence: {
          stems: [active.gan, original.gan], branches: [active.zhi, original.zhi],
          stemClash, branchClash, fullClash, controllingStem,
          controlledStem: controllingStem ? (controllingStem === active.gan ? original.gan : active.gan) : null,
        },
      }];
    });
  });

  const { dayun, year } = dynamic;
  const concurrence = dayun && year && dayun.ganZhi === year.ganZhi ? {
    stableKey: `岁运并临:${year.ganZhi}`,
    layers: ['dayun', 'year'] as const,
    ganZhi: year.ganZhi,
    stem: { element: year.stemElement, tenGod: year.tenGod, condition: elementCondition(year.stemElement, directions, year.gan) },
    branch: { element: year.branchElement, tenGod: year.hiddenStems[0]?.tenGod, condition: elementCondition(year.branchElement, directions) },
    yangBlade: yangBlade?.() ?? null,
    classic: { ...concurrenceClassic },
  } : null;

  const cycleYearOpposition = dayun && year && dayun.ganZhi !== year.ganZhi ? (() => {
    const rels = comparePillars(year, dayun);
    const tkdc = rels.some((r) => r.kind === 'tiankediChong');
    const stemClash = rels.some((r) => r.kind === 'tianchong');
    const branchClash = rels.some((r) => r.kind === 'liuchong');
    if (!tkdc && !branchClash) return null;
    return {
      dayunGanZhi: dayun.ganZhi,
      yearGanZhi: year.ganZhi,
      heavenlyControlEarthlyClash: tkdc,
      fanyin: tkdc || (stemClash && branchClash),
      branchClash,
    };
  })() : null;

  const active = activeLayers.map((layer) => ({ layer, branch: dynamic[layer]!.zhi, activeGanZhi: dynamic[layer]!.ganZhi }));
  const natalBranches = new Set(positions.map((position) => natal[position].zhi));
  const sources = [
    ...positions.map((position) => ({ layer: 'natal' as const, position, pillar: natal[position] })),
    ...active.map(({ layer }) => ({ layer, pillar: dynamic[layer]! })),
  ];
  const formations = findBaziFormationCompletions(natalBranches, active, (item) => item.branch)
    .filter(({ missingBranches }) => missingBranches.length < 3)
    .map(({ name, element, branches, missingBranches, contributions }) => {
      const evidence = {
        season: seasonalState(natal.month.branchElement, element),
        stemLeads: sources.flatMap(({ pillar, ...source }) =>
          pillar.stemElement === element ? [{ ...source, ganZhi: pillar.ganZhi }] : []),
        clashes: sources.flatMap(({ pillar, ...source }) => {
          const member = branches.find((branch) => branchesClash(pillar.zhi, branch));
          return member ? [{ ...source, ganZhi: pillar.ganZhi, member }] : [];
        }),
      };
      return {
        name, element, branches, missingBranches, missingBranch: missingBranches.length === 1 ? missingBranches[0] : undefined,
        evidence, transformationVerdict: formationVerdict(evidence, layers.length - 1),
        stableKey: `${name}:${branches.join('')}`,
        layer: contributions[0].layer, activeGanZhi: contributions[0].activeGanZhi,
        layers: contributions.map((item) => item.layer), contributions,
        natalMembers: positions.filter((position) => branches.includes(natal[position].zhi))
          .map((position) => ({ position, ganZhi: natal[position].ganZhi, branch: natal[position].zhi })),
      };
    });

  const triplePunishments = TRIPLE_PUNISH_GROUPS.flatMap(({ members, label }) => {
    const missingBranches = members.filter((branch) => !natalBranches.has(branch));
    if (!missingBranches.length || missingBranches.length === members.length) return [];
    const contributions = active.filter(({ branch }) => missingBranches.includes(branch));
    if (!missingBranches.every((branch) => contributions.some((entry) => entry.branch === branch))) return [];
    return [{ label, missingBranches, contributions, natalMembers: positions.flatMap((position) =>
      members.includes(natal[position].zhi) ? [{ position, branch: natal[position].zhi }] : []) }];
  });

  const storehouseClashes = positions.flatMap((position) => {
    const original = natal[position];
    const element = storehouseElements[original.zhi];
    if (!element) return [];
    const contributions = active.flatMap((item) => {
      const info = classifyStorehouseClash(natal, position, item.branch);
      if (!info) return [];
      return [{ ...item, relation: info.relation }];
    });
    if (!contributions.length) return [];
    const primary = contributions.find((item) => item.relation === '六冲') ?? contributions[0]!;
    const { layer, activeGanZhi, branch: clashingBranch } = primary;
    const info = classifyStorehouseClash(
      natal,
      position,
      clashingBranch,
      contributions.filter((entry) => entry.relation === '六冲').length,
    )!;
    return [{
      stableKey: `墓库逢冲:${position}:${original.zhi}:${clashingBranch}`,
      layer, position, natalGanZhi: original.ganZhi, activeGanZhi, contributions,
      layers: contributions.map((item) => item.layer),
      name: '墓库逢冲' as const, storehouse: original.zhi, clashingBranch, storehouseElement: element,
      openMode: info.openMode, natalOpened: info.natalOpened, natalClash: info.natalClash,
      tombOrTreasury: info.tombOrTreasury, clashSeverity: info.clashSeverity,
      contents: original.hiddenStems.map((hidden) => ({ ...hidden, family: tenGodFamilies[hidden.tenGod] })),
    }];
  });

  const stemCompetitions = activeLayers.flatMap((layer) => {
    const target = dynamic[layer]!;
    const pool = [
      ...positions.map((pos) => ({ label: natalLabels[pos], stem: natal[pos].gan })),
      ...activeLayers.filter((other) => layers.indexOf(other) < layers.indexOf(layer)).map((other) => ({ label: layerLabels[other], stem: dynamic[other]!.gan })),
    ];
    return detectStemCompetition(pool, target.gan, layerLabels[layer], new Set(directions?.favorableWuxing ?? [])).map((hit) => ({
      layer,
      activeGanZhi: target.ganZhi,
      ...hit,
    }));
  });

  return {
    pillarPairs, concurrence, cycleYearOpposition, formations, triplePunishments, storehouseClashes, stemCompetitions,
    limitation: '三合三会补齐后按原局月令、透干及六冲列成化条件。三刑只记三支齐备，墓库刑冲须合参衰旺与喜忌。',
  };
}

export type BaziDynamicTriggers = ReturnType<typeof buildBaziDynamicTriggers>;

export function formatBaziDynamicTriggers(value: BaziDynamicTriggers, scope: number) {
  const allowed = (layer: Layer) => layers.indexOf(layer) <= scope;
  const storehouseByPair = new Map<string, (typeof value.storehouseClashes)[number]>(
    value.storehouseClashes
      .flatMap((item) => item.contributions.filter(({ layer }) => allowed(layer)).map((entry) => [`${entry.layer}:${item.position}`, item] as const)),
  );
  const coveredStorehouses = new Set<string>();
  const lines = [
    ...value.pillarPairs.filter((item) => allowed(item.layer)).map((item) => {
      const { fuyin, heavenlyControlEarthlyClash, fanyin, evidence } = item;
      const tags = [fuyin ? '伏吟' : '', heavenlyControlEarthlyClash ? '天克地冲' : '', fanyin ? '反吟' : ''].filter(Boolean);
      const basis = fuyin ? '干支完全相同'
        : [evidence.controllingStem ? `${evidence.controllingStem}克${evidence.controlledStem}` : '',
          evidence.stemClash ? `${evidence.stems.join('')}干冲` : '', `${evidence.branches.join('')}六冲`].filter(Boolean).join('、');
      const pairKey = `${item.layer}:${item.position}`;
      const store = storehouseByPair.get(pairKey);
      let storeSuffix = '';
      if (store) {
        coveredStorehouses.add(pairKey);
        storeSuffix = `，冲${store.storehouseElement}库藏${store.contents.map((hidden) => hidden.stem + hidden.tenGod).join('、')}`;
      }
      return `${layerLabels[item.layer]}${item.activeGanZhi}与本命${natalLabels[item.position]}${item.natalGanZhi}${tags.join('、')}（${basis}${storeSuffix}）`;
    }),
    ...(value.concurrence && scope >= 1 ? [(() => {
      const { ganZhi, stem, branch, classic, yangBlade } = value.concurrence;
      return `大运、流年同为${ganZhi}，岁运并临。干${stem.element}${stem.tenGod}（${stem.condition}）、支${branch.element}${branch.tenGod ?? ''}（${branch.condition}）${yangBlade ? '，支见羊刃' : ''}。${classic.source}${classic.favorable}${classic.unfavorable}`;
    })()] : []),
    ...(value.cycleYearOpposition && scope >= 1 ? [(() => {
      const { dayunGanZhi, yearGanZhi, heavenlyControlEarthlyClash, fanyin } = value.cycleYearOpposition;
      const label = heavenlyControlEarthlyClash ? '岁运天克地冲（反吟）' : fanyin ? '岁运反吟' : '岁运相冲';
      return `流年${yearGanZhi}与大运${dayunGanZhi}${label}`;
    })()] : []),
    ...value.formations.flatMap((item) => {
      const contributors = item.contributions.filter(({ layer }) => allowed(layer));
      if (item.missingBranches.some((branch) => !contributors.some((entry) => entry.branch === branch))) return [];
      return [`${contributors.map((entry) => `${layerLabels[entry.layer]}${entry.activeGanZhi}补${entry.branch}`).join('、')}，与${item.natalMembers.map((member) => natalLabels[member.position] + member.branch).join('、')}齐备${item.branches.join('')}${item.name}${item.element}（${formationVerdict(item.evidence, scope)}）`];
    }),
    ...value.triplePunishments.flatMap((item) => {
      const contributors = item.contributions.filter(({ layer }) => allowed(layer));
      if (item.missingBranches.some((branch) => !contributors.some((entry) => entry.branch === branch))) return [];
      return [`${contributors.map((entry) => layerLabels[entry.layer] + entry.activeGanZhi).join('、')}与本命${item.natalMembers.map((member) => natalLabels[member.position] + member.branch).join('、')}补齐${item.label}`];
    }),
    ...value.storehouseClashes.flatMap((item) => {
      const visible = item.contributions.filter(({ layer }) => allowed(layer));
      const remaining = visible.filter(({ layer }) => !coveredStorehouses.has(`${layer}:${item.position}`));
      return remaining.map(({ layer, activeGanZhi, branch, relation }) => {
        const repeated = item.natalClash || visible.filter((entry) => entry.relation === '六冲').length > 1;
        const stateTag = relation === '相刑' ? '' : repeated ? '，叠冲过冲损根' : item.tombOrTreasury === '墓' ? '，衰墓逢冲须防伤根' : '';
        return `${layerLabels[layer]}${activeGanZhi}${relation === '相刑' ? '刑' : '冲'}本命${natalLabels[item.position]}${item.natalGanZhi}（${branch}${item.storehouse}${relation}，${item.storehouseElement}${item.tombOrTreasury}藏${item.contents.map((hidden) => hidden.stem + hidden.tenGod).join('、')}${stateTag}）`;
      });
    }),
    ...(value.stemCompetitions ?? []).filter((item) => allowed(item.layer)).map((item) => item.text),
  ];
  return lines.join('；');
}

/**
 * 渲染期纯函数：把当前激活的大运/流年/流月等与原局四柱的「十神到位+财官印食引动+刑冲合害/天克地冲/伏吟反吟/三合/墓库逢冲」
 * 收拢为逐层单一确定性裁定行，减少 LLM 跨段拼接错误。
 */
export function formatBaziLayerMatrix(
  natal: Pillars,
  activeLayers: ReadonlyArray<{ id: AnyFortuneLayer; pillar: BaziPillar }>,
  evidence: ReturnType<typeof buildFortuneEvidence>,
  directions?: BaziTriggerDirections,
): string {
  const natalTargetLabel = (id: string) => {
    if (id.startsWith('natal-')) {
      const pos = id.slice(6) as PillarName;
      return `原局${natalLabels[pos]}${natal[pos].ganZhi}`;
    }
    return anyLayerLabels[id as AnyFortuneLayer] ?? id;
  };
  const layerLines = activeLayers.map(({ id, pillar }) => {
    const stemTag = `${pillar.gan}${pillar.tenGod}(${elementCondition(pillar.stemElement, directions, pillar.gan)})`;
    const mainHidden = pillar.hiddenStems[0];
    const branchTag = `${pillar.zhi}${mainHidden ? `${mainHidden.tenGod}` : ''}(${elementCondition(pillar.branchElement, directions)})`;
    const activeFamilies = [...new Set([
      keyTenGodDomain(pillar.tenGod),
      ...(mainHidden ? [keyTenGodDomain(mainHidden.tenGod)] : []),
    ])].join('/');
    const hits = evidence.comparisons
      .filter((pair) => pair.source === id && pair.relations.length > 0)
      .map((pair) => `${natalTargetLabel(pair.target)}[${pair.relations.map((r) => r.name).join('、')}]`);
    const favSet = new Set(directions?.favorableWuxing ?? []);
    const store = positions.flatMap((pos) => {
      const info = classifyStorehouseClash(natal, pos, pillar.zhi);
      if (!info) return [];
      const action = info.relation === '六冲' ? '冲' : '刑';
      const label = storehouseLabelMap[info.storehouseElement] ?? '墓库';
      const state = info.clashSeverity === '过冲损根' ? '(过冲损根)' : info.tombOrTreasury === '墓' && info.relation === '六冲' ? '(衰墓)' : info.relation === '相刑' ? '(刑动)' : '';
      return [`${action}${natalLabels[pos]}${label}${state}`];
    });
    const stemPool = [
      ...positions.map((pos) => ({ label: natalLabels[pos], stem: natal[pos].gan })),
      ...activeLayers.filter((other) => other.id !== id).map((other) => ({ label: anyLayerLabels[other.id], stem: other.pillar.gan })),
    ];
    const compTags = detectStemCompetition(stemPool, pillar.gan, anyLayerLabels[id], favSet).map((c) => c.text);
    const gongheTags = positions.flatMap((pos) => {
      const pair = matchSanhePair(natal[pos].zhi, pillar.zhi);
      return pair?.kind === 'gonghe' ? [`与${natalLabels[pos]}拱${pair.element}(待${pair.mid}填)`] : [];
    });
    const allHits = [...hits, ...store, ...compTags, ...gongheTags];
    return `${anyLayerLabels[id]}${pillar.ganZhi}［干${stemTag}/支${branchTag}·引动${activeFamilies}］：${allHits.length ? allHits.join('；') : '与原局无直接刑冲合害'}`;
  });
  const formLines = evidence.formations.map((item) =>
    `三合/三会补全：${item.branches.join('')}${item.name}${item.element}（由${item.triggers.map((t) => `${anyLayerLabels[t.layer as AnyFortuneLayer] ?? t.layer}${t.branch}`).join('、')}补齐）`);
  return [...layerLines, ...formLines].join('\n');
}
