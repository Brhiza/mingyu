import { getYearSixtyCycle } from '../../../../systems/ganzhi-foundation';
import { findBaziFormationCompletions } from '../../../../systems/bazi/fortune-evidence';
import { baziSmallFortuneGanZhi } from '../../../../systems/bazi/flow-boundaries';
import { formatFortuneLayerLabel } from './bazi-data';
import type { BaziFortune } from './BaziFortuneFlow';

type Selection = Pick<BaziFortune, 'located' | 'chart' | 'activeCycle' | 'inChildhood' | 'year' | 'month' | 'months'
  | 'activeDay' | 'activeHour' | 'birthFlowYear' | 'fortune'>;

/** 原盘定位只作初选。切换日、时后，即使流年相同，三支齐全的条件也可能已经变化。 */
export function selectedFortuneFormations(flow: Selection, hideHour: boolean): string[] {
  if (!flow.located || flow.chart.basis?.precision !== 'exact') return [];
  const natal = new Set(Object.entries(flow.chart.pillars)
    .filter(([name]) => !(hideHour && name === 'hour'))
    .map(([, pillar]) => pillar.zhi));
  const active = [
    { layer: 'dayun', gz: flow.inChildhood ? undefined : flow.activeCycle?.ganZhi },
    { layer: 'year', gz: getYearSixtyCycle(flow.year) },
    { layer: 'month', gz: flow.months[flow.month]?.ganZhi },
    { layer: 'day', gz: flow.activeHour?.dayGanZhi ?? flow.activeDay?.ganZhi },
    { layer: 'hour', gz: flow.activeHour?.ganZhi },
  ];
  return findBaziFormationCompletions(natal, active, item => item.gz?.[1] ?? '').map(formation => {
    const triggers = formation.contributions.map(item => formatFortuneLayerLabel(item.layer)).join('/');
    return `${formation.name}(${formation.element}) ${formation.branches.join('')} · ${triggers}引动`;
  });
}

export function selectedSmallFortune(flow: Selection) {
  const direction = flow.fortune?.direction;
  const natalHour = flow.chart.pillars.hour?.ganZhi;
  if (!flow.located?.smallFortune || !natalHour || !direction || flow.birthFlowYear === undefined) return '';
  const age = Math.max(1, flow.year - flow.birthFlowYear + 1);
  return `小运 ${baziSmallFortuneGanZhi(natalHour, age, direction)}(${age}岁)`;
}
