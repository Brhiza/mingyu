import type { BaziPillar, PillarName } from './pillars';
import { buildFortuneEvidence } from './fortune-evidence';
import { baziCycleWindows, baziYearWindow, type BaziFlowRules } from './flow-boundaries';
import { formatBeijingInterval as baziIntervalText } from '../shared/flow-window';
import { halfGroups, matchSanhePair } from './natal-facts';
import { classifyStorehouseClash, detectStemCompetition, TRIPLE_PUNISH_GROUPS } from './cycle-signals';
import { buildPillarFact } from './pillars';
import { getYearSixtyCycle, type EarthRule } from '../ganzhi-foundation';

/** 计算未来连续若干流年与指定（四柱或固定三柱）原局干支的确定性引动，避免牵涉未知柱位。 */
export function formatRecentAnnualTriggersOnPillars(
  pillars: Record<PillarName, BaziPillar>,
  positionsToCheck: readonly PillarName[],
  earthRule: EarthRule | undefined,
  baseYear: number,
  count = 3,
  activeCycles?: ReadonlyArray<{ startTimestamp: number; endTimestamp: number; ganZhi: string; pillar?: BaziPillar }>,
  rules?: BaziFlowRules,
): string {
  const dayGan = pillars.day.gan;
  const targetIds = new Set(positionsToCheck.map((pos) => `natal-${pos}`));
  const shortLabels: Record<PillarName, string> = { year: '年', month: '月', day: '日', hour: '时' };
  const items: string[] = [];
  for (let offset = 0; offset < count; offset++) {
    const year = baseYear + offset;
    if (year < 1900 || year > 2100) continue;
    const ganZhi = getYearSixtyCycle(year);
    const pillar = buildPillarFact(ganZhi, dayGan, false, earthRule);
    const evidence = buildFortuneEvidence(pillars, [{ id: 'year', ganZhi, pillar }]);
    const allowedTargets = new Set([...targetIds, 'year']);
    const hits = evidence.comparisons
      .filter((pair) => targetIds.has(pair.target) && pair.relations.length > 0)
      .map((pair) => {
        const pos = pair.target.slice(6) as PillarName;
        return `${pair.relations.map((r) => r.name).join('·')}${shortLabels[pos]}${pillars[pos].ganZhi}`;
      });
    const formedElements = new Set<string>();
    for (const form of evidence.formations) {
      if (form.participants.every((p) => allowedTargets.has(p.layer))) {
        hits.push(`${form.branches.join('')}${form.name}${form.element}`);
        formedElements.add(form.element);
      }
    }
    for (const half of halfGroups) {
      if (formedElements.has(half.element) || !half.members.includes(pillar.zhi)) continue;
      const other = half.members[0] === pillar.zhi ? half.members[1] : half.members[0];
      const matched = positionsToCheck.filter((pos) => pillars[pos].zhi === other);
      if (!matched.length) continue;
      hits.push(`${other}${pillar.zhi}半合${half.element}(合${matched.map((p) => shortLabels[p]).join('')}支)`);
    }
    const checkedBranches = new Set(positionsToCheck.map((pos) => pillars[pos].zhi));
    const combinedBranches = new Set([...checkedBranches, pillar.zhi]);
    for (const tp of TRIPLE_PUNISH_GROUPS) {
      if (tp.members.includes(pillar.zhi) && !tp.members.every((b) => checkedBranches.has(b)) && tp.members.every((b) => combinedBranches.has(b))) {
        hits.push(tp.label);
      }
    }
    for (const pos of positionsToCheck) {
      const store = classifyStorehouseClash(pillars, pos, pillar.zhi);
      if (store) {
        hits.push(`${store.relation === '六冲' ? '冲' : '刑'}${shortLabels[pos]}${store.storehouse}${store.storehouseElement}${store.tombOrTreasury}`);
      }
      const pair = matchSanhePair(pillars[pos].zhi, pillar.zhi);
      if (pair?.kind === 'gonghe') hits.push(`${pillars[pos].zhi}${pillar.zhi}拱${pair.element}(待${pair.mid})`);
    }
    const stemPool = positionsToCheck.map((pos) => ({ label: shortLabels[pos], stem: pillars[pos].gan }));
    for (const comp of detectStemCompetition(stemPool, pillar.gan, '流年')) {
      hits.push(comp.text);
    }
    const cycleHitTags: string[] = [];
    if (activeCycles?.length) {
      const parts = baziCycleWindows(baziYearWindow(year, year + 1, rules), activeCycles);
      for (const part of parts) {
        const cov = part.cycle;
        const prefix = parts.length > 1 ? baziIntervalText(part) : '';
        if (!cov) {
          if (part.uncertain || prefix) cycleHitTags.push(prefix + (part.uncertain ? '交运未定' : '无大运'));
          continue;
        }
        const cPillar = cov.pillar ?? buildPillarFact(cov.ganZhi, dayGan, false, earthRule);
        const cEvidence = buildFortuneEvidence(
          { year: cPillar, month: cPillar, day: cPillar, hour: cPillar },
          [{ id: 'year', ganZhi, pillar }],
        );
        const dayPair = cEvidence.comparisons.find((pair) => pair.target === 'natal-day');
        const relations: string[] = (dayPair?.relations ?? []).map(rel => rel.name);
        for (const half of halfGroups) {
          if (pillar.zhi !== cPillar.zhi && half.members.includes(pillar.zhi) && half.members.includes(cPillar.zhi)) {
            relations.push(`${half.members}半合${half.element}`);
          }
        }
        cycleHitTags.push(`${prefix}大运${cov.ganZhi}${relations.length ? '·' + relations.join('·') : ''}`);
      }
    }
    const allHits = [...new Set([...hits, ...cycleHitTags])];
    const mainHiddenGod = pillar.hiddenStems[0]?.tenGod;
    const godLabel = mainHiddenGod && mainHiddenGod !== pillar.tenGod
      ? `${pillar.tenGod}/${mainHiddenGod}`
      : pillar.tenGod;
    items.push(`${year}${ganZhi}(${godLabel}${allHits.length ? `｜${allHits.join('、')}` : ''})`);
  }
  return items.join('；');
}
