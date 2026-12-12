import type { BaziPillar, PillarName } from './pillars';
import { buildFortuneEvidence } from './fortune-evidence';
import { halfGroups } from './natal-facts';
import { buildPillarFact } from './pillars';
import { getYearSixtyCycle, type EarthRule } from '../ganzhi-foundation';
import { BEIJING_TIMEZONE_HOURS, HOUR_MS, parseIsoTimestamp } from '../shared/civil-time';
export function resolveBaziAnchorYear(referenceTime?: string | number, fallbackTimestamp?: number): number {
  const ts = typeof referenceTime === 'number'
    ? referenceTime
    : typeof referenceTime === 'string'
      ? parseIsoTimestamp(referenceTime)
      : NaN;
  const effective = Number.isFinite(ts) ? ts : (fallbackTimestamp ?? Date.now());
  return new Date(effective + BEIJING_TIMEZONE_HOURS * HOUR_MS).getUTCFullYear();
}

/** 计算未来连续若干流年与指定（四柱或固定三柱）原局干支的确定性引动，避免牵涉未知柱位。 */
export function formatRecentAnnualTriggersOnPillars(
  pillars: Record<PillarName, BaziPillar>,
  positionsToCheck: readonly PillarName[],
  earthRule: EarthRule | undefined,
  baseYear: number,
  count = 3,
  activeCycles?: ReadonlyArray<{ startTimestamp: number; endTimestamp: number; ganZhi: string; pillar?: BaziPillar }>,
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
    const cycleHitTags: string[] = [];
    if (activeCycles?.length) {
      const midTs = Date.UTC(year, 5, 15);
      const cov = activeCycles.find((c) => c.startTimestamp <= midTs && midTs < c.endTimestamp);
      if (cov) {
        const cPillar = cov.pillar ?? buildPillarFact(cov.ganZhi, dayGan, false, earthRule);
        const cEvidence = buildFortuneEvidence(
          { year: cPillar, month: cPillar, day: cPillar, hour: cPillar },
          [{ id: 'year', ganZhi, pillar }],
        );
        const dayPair = cEvidence.comparisons.find((pair) => pair.target === 'natal-day');
        for (const rel of dayPair?.relations ?? []) {
          cycleHitTags.push(`${rel.name}大运${cov.ganZhi}`);
        }
        for (const half of halfGroups) {
          if (pillar.zhi !== cPillar.zhi && half.members.includes(pillar.zhi) && half.members.includes(cPillar.zhi)) {
            cycleHitTags.push(`${half.members}半合${half.element}(合大运${cov.ganZhi})`);
          }
        }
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
