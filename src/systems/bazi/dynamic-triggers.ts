import { pillarPositions as positions, pillarLabels as natalLabels } from './pillar-labels';
import tables from './data/dynamic-triggers-tables.json';
import { getSanxingPairType, isKe } from '../ganzhi-foundation';
import { branchesClash, comparePillars, seasonalState } from './natal-facts';
import { findBaziFormationCompletions, type buildFortuneEvidence } from './fortune-evidence';
import type { BaziPillar, PillarName } from './pillars';

type Pillars = Record<PillarName, BaziPillar>;
type Layer = 'dayun' | 'year' | 'month';
type AnyFortuneLayer = 'dayun' | 'year' | 'month' | 'day' | 'hour';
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
const layers = ['dayun', 'year', 'month'] as const;
const layerLabels = tables.layerLabels;
const storehouseElements: Record<string, string> = tables.storehouseElements;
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

export function buildBaziDynamicTriggers(natal: Pillars, dynamic: DynamicPillars, directions?: BaziTriggerDirections, yangBlade?: () => boolean) {
  const pillarPairs = layers.flatMap((layer) => {
    const active = dynamic[layer];
    if (!active) return [];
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

  const active = layers.flatMap((layer) => {
    const pillar = dynamic[layer];
    return pillar ? [{ layer, branch: pillar.zhi, activeGanZhi: pillar.ganZhi }] : [];
  });
  const formations = findBaziFormationCompletions(new Set(positions.map((position) => natal[position].zhi)), active, (item) => item.branch)
    .filter(({ missingBranches }) => missingBranches.length < 3)
    .map(({ name, element, branches, missingBranches, contributions }) => {
      const season = seasonalState(natal.month.branchElement, element);
      const isClashed = active.some((a) => branches.some((b) => branchesClash(a.branch, b)))
        || positions.some((p) => branches.some((b) => branchesClash(natal[p].zhi, b)));
      const hasStemLead = positions.some((p) => natal[p].stemElement === element)
        || layers.some((layer) => dynamic[layer]?.stemElement === element);
      const transformationVerdict = missingBranches.length === 0
        ? (!isClashed && ['旺', '相'].includes(season)
            ? (hasStemLead ? '成化(得令引透)' : '半化待透(得令缺干)')
            : '合绊')
        : '半合';
      return {
        name, element, branches, missingBranches, missingBranch: missingBranches.length === 1 ? missingBranches[0] : undefined,
        transformationVerdict,
        stableKey: `${name}:${branches.join('')}`,
        layer: contributions[0].layer, activeGanZhi: contributions[0].activeGanZhi,
        layers: contributions.map((item) => item.layer), contributions,
        natalMembers: positions.filter((position) => branches.includes(natal[position].zhi))
          .map((position) => ({ position, ganZhi: natal[position].ganZhi, branch: natal[position].zhi })),
      };
    });

  const storehouseClashes = positions.flatMap((position) => {
    const original = natal[position];
    const element = storehouseElements[original.zhi];
    if (!element) return [];
    const contributions = active.filter((item) => {
      if (branchesClash(original.zhi, item.branch)) return true;
      const xing = getSanxingPairType(original.zhi, item.branch);
      return Boolean(xing && xing !== '自刑');
    });
    if (!contributions.length) return [];
    const [{ layer, activeGanZhi, branch: clashingBranch }] = contributions;
    const isClashOpen = contributions.some((item) => branchesClash(original.zhi, item.branch));
    const openMode = isClashOpen ? ('六冲开库' as const) : ('相刑开库' as const);
    const natalOpened = positions.some((other) => {
      if (other === position) return false;
      if (branchesClash(original.zhi, natal[other].zhi)) return true;
      const xing = getSanxingPairType(original.zhi, natal[other].zhi);
      return Boolean(xing && xing !== '自刑');
    });
    const season = seasonalState(natal.month.branchElement, element);
    const exposedInNatal = positions.some((p) => natal[p].stemElement === element);
    const tombOrTreasury: '库' | '墓' = ['旺', '相'].includes(season) || exposedInNatal ? '库' : '墓';
    const clashSeverity: '适度开库' | '过冲损根' | '墓逢冲受制' =
      (natalOpened || contributions.length >= 2) ? '过冲损根'
        : tombOrTreasury === '墓' ? '墓逢冲受制' : '适度开库';
    return [{
      stableKey: `墓库逢冲:${position}:${original.zhi}:${clashingBranch}`,
      layer, position, natalGanZhi: original.ganZhi, activeGanZhi, contributions,
      layers: contributions.map((item) => item.layer),
      name: '墓库逢冲' as const, storehouse: original.zhi, clashingBranch, storehouseElement: element,
      openMode, natalOpened, tombOrTreasury, clashSeverity,
      contents: original.hiddenStems.map((hidden) => ({ ...hidden, family: tenGodFamilies[hidden.tenGod] })),
    }];
  });

  return {
    pillarPairs, concurrence, cycleYearOpposition, formations, storehouseClashes,
    limitation: '三支齐备已按月令旺相与邻柱冲破初步区分成化与合绊；墓库逢冲仍须合参墓库衰旺、叠冲损根与喜忌。',
  };
}

export type BaziDynamicTriggers = ReturnType<typeof buildBaziDynamicTriggers>;

export function formatBaziDynamicTriggers(value: BaziDynamicTriggers, scope: number) {
  const allowed = (layer: Layer) => layers.indexOf(layer) <= scope;
  const storehouseByPair = new Map<string, (typeof value.storehouseClashes)[number]>(
    value.storehouseClashes
      .filter((item) => allowed(item.layer))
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
        coveredStorehouses.add(store.stableKey);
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
      return [`${contributors.map((entry) => `${layerLabels[entry.layer]}${entry.activeGanZhi}补${entry.branch}`).join('、')}，与${item.natalMembers.map((member) => natalLabels[member.position] + member.branch).join('、')}齐备${item.branches.join('')}${item.name}${item.element}（${item.transformationVerdict}）`];
    }),
    ...value.storehouseClashes.filter((item) => allowed(item.layer) && !coveredStorehouses.has(item.stableKey)).map((item) => {
      const verb = item.openMode === '相刑开库' ? '刑' : '冲';
      const relLabel = item.openMode === '相刑开库' ? '相刑' : '六冲';
      const stateTag = item.clashSeverity === '过冲损根' ? '，叠冲过冲损根' : item.clashSeverity === '墓逢冲受制' ? '，衰墓逢冲须防伤根' : '';
      return `${item.contributions.filter(({ layer }) => allowed(layer)).map((entry) => layerLabels[entry.layer] + entry.activeGanZhi).join('、')}${verb}本命${natalLabels[item.position]}${item.natalGanZhi}（${item.clashingBranch}${item.storehouse}${relLabel}，${item.storehouseElement}${item.tombOrTreasury}藏${item.contents.map((hidden) => hidden.stem + hidden.tenGod).join('、')}${stateTag}）`;
    }),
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
    const store = positions
      .filter((pos) => storehouseElements[natal[pos].zhi] && branchesClash(natal[pos].zhi, pillar.zhi))
      .map((pos) => `冲${natalLabels[pos]}${storehouseLabelMap[storehouseElements[natal[pos].zhi]] ?? '墓库'}`);
    const allHits = [...hits, ...store];
    return `${anyLayerLabels[id]}${pillar.ganZhi}［干${stemTag}/支${branchTag}·引动${activeFamilies}］：${allHits.length ? allHits.join('；') : '与原局无直接刑冲合害'}`;
  });
  const formLines = evidence.formations.map((item) =>
    `三合/三会补全：${item.branches.join('')}${item.name}${item.element}（由${item.triggers.map((t) => `${anyLayerLabels[t.layer as AnyFortuneLayer] ?? t.layer}${t.branch}`).join('、')}补齐）`);
  return [...layerLines, ...formLines].join('\n');
}
