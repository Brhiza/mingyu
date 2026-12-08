import { pillarPositions as positions, pillarLabels as natalLabels } from './pillar-labels';
import tables from './data/dynamic-triggers-tables.json';
import { isKe } from '../ganzhi-foundation';
import { branchesClash, comparePillars } from './natal-facts';
import { findBaziFormationCompletions } from './fortune-evidence';
import type { BaziPillar, PillarName } from './pillars';

type Pillars = Record<PillarName, BaziPillar>;
type Layer = 'dayun' | 'year' | 'month';
export type BaziTriggerDirections = { favorableWuxing: readonly string[]; unfavorableWuxing: readonly string[] };
type DynamicPillars = Partial<Record<Layer, BaziPillar>>;
const layers = ['dayun', 'year', 'month'] as const;
const layerLabels = tables.layerLabels;
const storehouseElements: Record<string, string> = tables.storehouseElements;
const tenGodFamilies: Record<string, string> = tables.tenGodFamilies;

const concurrenceClassic = tables.concurrenceClassic;

function elementCondition(element: string, directions?: BaziTriggerDirections) {
  const favorable = directions?.favorableWuxing.includes(element);
  const unfavorable = directions?.unfavorableWuxing.includes(element);
  if (favorable && unfavorable) return '喜忌并见';
  if (favorable) return '喜用';
  if (unfavorable) return '忌';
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
    stem: { element: year.stemElement, tenGod: year.tenGod, condition: elementCondition(year.stemElement, directions) },
    branch: { element: year.branchElement, tenGod: year.hiddenStems[0]?.tenGod, condition: elementCondition(year.branchElement, directions) },
    yangBlade: yangBlade?.() ?? null,
    classic: { ...concurrenceClassic },
  } : null;

  const active = layers.flatMap((layer) => {
    const pillar = dynamic[layer];
    return pillar ? [{ layer, branch: pillar.zhi, activeGanZhi: pillar.ganZhi }] : [];
  });
  const formations = findBaziFormationCompletions(new Set(positions.map((position) => natal[position].zhi)), active, (item) => item.branch)
    .filter(({ missingBranches }) => missingBranches.length < 3)
    .map(({ name, element, branches, missingBranches, contributions }) => ({
      name, element, branches, missingBranches, missingBranch: missingBranches.length === 1 ? missingBranches[0] : undefined,
      stableKey: `${name}:${branches.join('')}`,
      layer: contributions[0].layer, activeGanZhi: contributions[0].activeGanZhi,
      layers: contributions.map((item) => item.layer), contributions,
      natalMembers: positions.filter((position) => branches.includes(natal[position].zhi))
        .map((position) => ({ position, ganZhi: natal[position].ganZhi, branch: natal[position].zhi })),
    }));

  const storehouseClashes = positions.flatMap((position) => {
    const original = natal[position];
    const element = storehouseElements[original.zhi];
    if (!element) return [];
    const contributions = active.filter((item) => branchesClash(original.zhi, item.branch));
    if (!contributions.length) return [];
    const [{ layer, activeGanZhi, branch: clashingBranch }] = contributions;
    return [{
      stableKey: `墓库逢冲:${position}:${original.zhi}:${clashingBranch}`,
      layer, position, natalGanZhi: original.ganZhi, activeGanZhi, contributions,
      layers: contributions.map((item) => item.layer),
      name: '墓库逢冲' as const, storehouse: original.zhi, clashingBranch, storehouseElement: element,
      contents: original.hiddenStems.map((hidden) => ({ ...hidden, family: tenGodFamilies[hidden.tenGod] })),
    }];
  });

  return {
    pillarPairs, concurrence, formations, storehouseClashes,
    limitation: '三支齐备只核三合、三会的支位条件，成化仍须核月令与制化。墓库逢冲只核对库支被引动，能否按冲开取用所藏，须合参根气与喜忌。',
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
    ...value.formations.flatMap((item) => {
      const contributors = item.contributions.filter(({ layer }) => allowed(layer));
      if (item.missingBranches.some((branch) => !contributors.some((entry) => entry.branch === branch))) return [];
      return [`${contributors.map((entry) => `${layerLabels[entry.layer]}${entry.activeGanZhi}补${entry.branch}`).join('、')}，与${item.natalMembers.map((member) => natalLabels[member.position] + member.branch).join('、')}齐备${item.branches.join('')}${item.name}${item.element}`];
    }),
    ...value.storehouseClashes.filter((item) => allowed(item.layer) && !coveredStorehouses.has(item.stableKey)).map((item) =>
      `${item.contributions.filter(({ layer }) => allowed(layer)).map((entry) => layerLabels[entry.layer] + entry.activeGanZhi).join('、')}冲本命${natalLabels[item.position]}${item.natalGanZhi}（${item.clashingBranch}${item.storehouse}六冲，${item.storehouseElement}库藏${item.contents.map((hidden) => hidden.stem + hidden.tenGod).join('、')}）`),
  ];
  return lines.join('；');
}
