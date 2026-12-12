import { pillarPositions as positions } from './pillar-labels';
import tables from './data/direction-coverage-tables.json';
import { isKe, isSheng } from '../calendar';
import { comparePillars, halfGroups, stemElementOf } from './natal-facts';
import { collectTraditionalRoots } from './strength';
import type { BaziPillar, PillarName } from './pillars';
import type { buildUsefulStrategy } from './useful-strategy';
import type { determineUsefulGod } from './useful-god';

type Pillars = Record<PillarName, BaziPillar>;
type Strategy = ReturnType<typeof buildUsefulStrategy>;
type UsefulGod = ReturnType<typeof determineUsefulGod>;
const unique = (items: string[]) => [...new Set(items)];

/** 仅对已有条件候选做符号出现核对，不推断对方对本人产生作用。 */
export function buildDirectionCoverage(beneficiary: Strategy, provider: Pillars) {
  const sources = positions.flatMap((pillar) => {
    const value = provider[pillar];
    return [
      { pillar, layer: '天干' as const, value: value.gan, element: value.stemElement },
      { pillar, layer: '地支' as const, value: value.zhi, element: value.branchElement },
      ...value.hiddenStems.map((hidden) => ({ pillar, layer: '藏干' as const, value: hidden.stem, element: stemElementOf(hidden.stem) })),
    ];
  });
  const elements = (values: string[]) => unique(values).map((element) => ({ element, sources: sources.filter((source) => source.element === element) }));
  const stems = (values: string[]) => unique(values).map((stem) => ({ stem, sources: sources.filter((source) => source.layer !== '地支' && source.value === stem) }));
  const favorable = elements(beneficiary.favorable), unfavorable = elements(beneficiary.unfavorable);
  const favorableStems = stems(beneficiary.conditionalFavorableStems), unfavorableStems = stems(beneficiary.conditionalUnfavorableStems);
  return { status: favorable.length || unfavorable.length || favorableStems.length || unfavorableStems.length ? '条件候选' as const : '均衡无偏' as const,
    favorable, unfavorable, favorableStems, unfavorableStems,
    limitation: '仅核对对方四柱天干、地支和藏干中是否出现当前取用条件候选；不等同最终喜忌，不判断作用、强弱、互补或关系结果。' };
}

export function formatDirectionCoverage(value: ReturnType<typeof buildDirectionCoverage>) {
  const shortLayer: Record<string, string> = tables.shortLayer;
  const shortPillar: Record<PillarName, string> = tables.shortPillar;
  const sources = (items: Array<{ pillar: PillarName; layer: string; value: string }>) => items.map((item) => `${shortPillar[item.pillar]}${shortLayer[item.layer] ?? item.layer}${item.value}`).join('、') || '未出现';
  const elements = (items: typeof value.favorable) => items.map((item) => `${item.element}（${sources(item.sources)}）`).join('；') || '随运平衡';
  const stems = (items: typeof value.favorableStems) => items.map((item) => `${item.stem}（${sources(item.sources)}）`).join('；');
  const stemParts = [
    value.favorableStems.length ? `条件有利干：${stems(value.favorableStems)}` : '',
    value.unfavorableStems.length ? `条件不利干：${stems(value.unfavorableStems)}` : '',
  ].filter(Boolean);
  return `条件有利五行：${elements(value.favorable)}；条件不利五行：${elements(value.unfavorable)}${stemParts.length ? `；${stemParts.join('；')}` : ''}。${value.limitation}`;
}

/** 核对本人最终用神裁定（主用神、喜用五行、忌神五行及条件干）在对方四柱中的出现位置（去重地支与同柱本气藏干，避免重复计数）。 */
export function buildUsefulGodCoverage(beneficiary: UsefulGod, provider: Pillars) {
  const sources = positions.flatMap((pillar) => {
    const value = provider[pillar];
    return [
      { pillar, layer: '天干' as const, value: value.gan, element: value.stemElement },
      ...value.hiddenStems.map((hidden) => ({ pillar, layer: '藏干' as const, value: hidden.stem, element: stemElementOf(hidden.stem) })),
    ];
  });
  const elements = (values: string[]) => unique(values).map((element) => ({ element, sources: sources.filter((source) => source.element === element) }));
  const stems = (values: string[]) => unique(values).map((stem) => ({ stem, sources: sources.filter((source) => source.value === stem) }));
  return {
    status: beneficiary.incrementStatus,
    primaryReason: beneficiary.primaryReason,
    useful: beneficiary.useful,
    avoid: beneficiary.avoid,
    favorable: elements(beneficiary.favorableWuxing),
    unfavorable: elements(beneficiary.unfavorableWuxing),
    favorableStems: stems(beneficiary.conditionalFavorableStems ?? []),
    unfavorableStems: stems(beneficiary.conditionalUnfavorableStems ?? []),
  };
}

export function formatUsefulGodCoverage(value: ReturnType<typeof buildUsefulGodCoverage>) {
  const elements = (items: typeof value.favorable) => items.map((item) => `${item.element}（${item.sources.length}处）`).join('、') || '待定';
  return `裁定状态：${value.status}（${value.primaryReason}，主用${value.useful}，主忌${value.avoid}）；喜用五行在对方盘天干与藏干中：${elements(value.favorable)}；忌神五行在对方盘天干与藏干中：${elements(value.unfavorable)}。`;
}

function formatSpouseStemRelation(stemRelation: '五合' | '天干冲' | '相生' | '相克' | '比和'): string {
  return stemRelation === '天干冲' ? '相冲' : stemRelation;
}

/** 评估双方日柱夫妻宫天干五合/相冲与地支六合/六冲（含天地德合、天克地冲）。 */
export function evaluateSpousePalaceDeep(person1: Pillars, person2: Pillars) {
  const d1 = person1.day, d2 = person2.day;
  const relations = comparePillars(d1, d2);
  const kinds = new Set(relations.map((item) => item.kind));
  const stemOvercomes = isKe(d1.stemElement, d2.stemElement) || isKe(d2.stemElement, d1.stemElement);
  const stemConflict = kinds.has('tianchong') || (stemOvercomes && !kinds.has('tianhe'));
  let stemRelation: '五合' | '天干冲' | '相生' | '相克' | '比和' = '比和';
  if (kinds.has('tianhe')) stemRelation = '五合';
  else if (kinds.has('tianchong')) stemRelation = '天干冲';
  else if (isSheng(d1.stemElement, d2.stemElement) || isSheng(d2.stemElement, d1.stemElement)) stemRelation = '相生';
  else if (stemOvercomes) stemRelation = '相克';

  let branchRelation: '同支' | '六合' | '六冲' | '相刑' | '相害' | '相破' | '相生' | '相克' | '无明显刑冲合害' = '无明显刑冲合害';
  if (kinds.has('sameBranch') || kinds.has('fuyin')) branchRelation = '同支';
  else if (kinds.has('liuhe')) branchRelation = '六合';
  else if (kinds.has('liuchong')) branchRelation = '六冲';
  else if (kinds.has('xing')) branchRelation = '相刑';
  else if (kinds.has('liuhai')) branchRelation = '相害';
  else if (kinds.has('po')) branchRelation = '相破';
  else if (isSheng(d1.branchElement, d2.branchElement) || isSheng(d2.branchElement, d1.branchElement)) branchRelation = '相生';
  else if (isKe(d1.branchElement, d2.branchElement) || isKe(d2.branchElement, d1.branchElement)) branchRelation = '相克';

  const GONGHE_MAP: ReadonlyArray<{ a: string; b: string; element: string; mid: string }> = [
    { a: '申', b: '辰', element: '水', mid: '子' },
    { a: '寅', b: '戌', element: '火', mid: '午' },
    { a: '亥', b: '未', element: '木', mid: '卯' },
    { a: '巳', b: '丑', element: '金', mid: '酉' },
  ];
  const gonghe = (branchRelation === '无明显刑冲合害' || branchRelation === '相生' || branchRelation === '相克')
    ? GONGHE_MAP.find((item) => (item.a === d1.zhi && item.b === d2.zhi) || (item.b === d1.zhi && item.a === d2.zhi))
    : undefined;
  const gongheNote = gonghe ? `两日支${d1.zhi}${d2.zhi}暗拱${gonghe.element}局（待原局/岁运${gonghe.mid}填实引化）。` : '';
  const banhe = (branchRelation === '无明显刑冲合害' || branchRelation === '相生' || branchRelation === '相克')
    ? halfGroups.find((item) => (item.members[0] === d1.zhi && item.members[1] === d2.zhi) || (item.members[1] === d1.zhi && item.members[0] === d2.zhi))
    : undefined;
  const banheNote = banhe ? `两日支${d1.zhi}${d2.zhi}${banhe.name}（合${banhe.element}）。` : '';

  const isTianDeHe = kinds.has('tianhe') && kinds.has('liuhe');
  const isTianKeDiChong = stemConflict && kinds.has('liuchong');
  const coexistingPunishment = kinds.has('liuhe') && kinds.has('xing') ? '地支另见相刑，合刑并存。' : '';
  const judgment = isTianDeHe
    ? '日柱天干五合、地支六合，构成天地德合结构；具体合化与相处仍须结合双方原局及现实核验。'
    : isTianKeDiChong
      ? '日柱天干相冲或相克且地支六冲，构成天克地冲结构；须结合双方原局根气及现实磨合核验。'
      : `日柱天干${formatSpouseStemRelation(stemRelation)}、地支${branchRelation}；作用仍须结合双方原局月令及现实互动核验。`;
  return {
    person1DayGanZhi: d1.ganZhi,
    person2DayGanZhi: d2.ganZhi,
    stemRelation,
    stemConflict,
    branchRelation,
    relations,
    ...(banhe ? { banhe: { name: banhe.name, element: banhe.element } } : {}),
    ...(gonghe ? { gonghe: { element: gonghe.element, missingBranch: gonghe.mid } } : {}),
    isTianDeHe,
    isTianKeDiChong,
    judgment: judgment + gongheNote + banheNote + coexistingPunishment,
  };
}

function countPillarMainElements(pillars: Pillars, targetElements: readonly string[]): number {
  if (!targetElements.length) return 0;
  const set = new Set(targetElements);
  let count = 0;
  for (const pos of positions) {
    if (set.has(pillars[pos].stemElement)) count++;
    if (set.has(pillars[pos].branchElement)) count++;
  }
  return count;
}

const SOLID_ROOT_KINDS = new Set(['本气', '生禄', '正库']);

function evaluateRootedUsefulSupply(beneficiary: UsefulGod, providerPillars: Pillars) {
  const fav = beneficiary.favorableWuxing ?? [];
  const avoid = beneficiary.unfavorableWuxing ?? [];
  const condUnfavStems = new Set(beneficiary.conditionalUnfavorableStems ?? []);
  const primaryFav = beneficiary.primaryFavorableWuxing || fav[0] || '';
  let score = 0;
  let rootedPrimaryHits = 0;
  let rootedSecondaryHits = 0;
  let floatingFavCount = 0;
  let rootedAvoidHits = 0;

  const rootCache = new Map<string, ReturnType<typeof collectTraditionalRoots>>();
  const rootsFor = (el: string) => {
    if (!rootCache.has(el)) rootCache.set(el, collectTraditionalRoots(providerPillars, el));
    return rootCache.get(el)!;
  };

  for (const el of fav) {
    const isPrimary = el === primaryFav;
    const roots = rootsFor(el);
    const hasSolidActionableRoot = roots.some((r) => r.actionable && SOLID_ROOT_KINDS.has(r.kind));
    const stemHits = positions.filter((pos) => providerPillars[pos].stemElement === el && !condUnfavStems.has(providerPillars[pos].gan));
    const solidBranchHits = roots.filter((r) => r.actionable && r.hiddenIndex === 0).length;
    const hiddenSolidHits = roots.filter((r) => r.actionable && r.hiddenIndex > 0 && SOLID_ROOT_KINDS.has(r.kind)).length;

    if (stemHits.length > 0) {
      if (hasSolidActionableRoot) {
        score += stemHits.length * (isPrimary ? 2.5 : 1.5);
        if (isPrimary) rootedPrimaryHits += stemHits.length;
        else rootedSecondaryHits += stemHits.length;
      } else {
        score += stemHits.length * (isPrimary ? 0.5 : 0.3);
        floatingFavCount += stemHits.length;
      }
    }
    if (solidBranchHits > 0) {
      score += solidBranchHits * (isPrimary ? 2.5 : 1.5);
      if (isPrimary) rootedPrimaryHits += solidBranchHits;
      else rootedSecondaryHits += solidBranchHits;
    }
    if (hiddenSolidHits > 0) {
      score += hiddenSolidHits * (isPrimary ? 0.8 : 0.5);
    }
  }

  for (const el of avoid) {
    const roots = rootsFor(el);
    const hasSolidRoot = roots.some((r) => r.actionable && SOLID_ROOT_KINDS.has(r.kind));
    const stemCount = positions.filter((pos) => providerPillars[pos].stemElement === el).length;
    const branchCount = roots.filter((r) => r.actionable && r.hiddenIndex === 0).length;
    if (hasSolidRoot || branchCount > 0) rootedAvoidHits += stemCount + branchCount;
    score -= stemCount * (hasSolidRoot ? 1.2 : 0.4) + branchCount * 1.2;
  }

  const qualityLabel = !fav.length ? '待定'
    : rootedPrimaryHits > 0 ? `主用${primaryFav}有实根补益(${rootedPrimaryHits}处)`
    : rootedSecondaryHits > 0 ? `次用有实根补益(${rootedSecondaryHits}处)`
    : floatingFavCount > 0 ? '仅见虚浮无根或受冲之气'
    : '未见实根补益';

  return {
    score: Math.round(score * 10) / 10,
    rootedPrimaryHits,
    rootedSecondaryHits,
    floatingFavCount,
    rootedAvoidHits,
    qualityLabel,
  };
}

/** 评估双方喜用神与忌神在对方四柱主气及通根实气中的互补覆盖等级。 */
export function evaluateUsefulGodComplementarity(
  person1Useful: UsefulGod,
  person1Pillars: Pillars,
  person2Useful: UsefulGod,
  person2Pillars: Pillars,
) {
  const p1Fav = person1Useful.favorableWuxing ?? [];
  const p2Fav = person2Useful.favorableWuxing ?? [];
  const p1Avoid = person1Useful.unfavorableWuxing ?? [];
  const p2Avoid = person2Useful.unfavorableWuxing ?? [];
  const p1Partial = person1Useful.incrementStatus === '部分判定';
  const p2Partial = person2Useful.incrementStatus === '部分判定';
  const p1CoveredByPerson2Count = countPillarMainElements(person2Pillars, p1Fav);
  const p2CoveredByPerson1Count = countPillarMainElements(person1Pillars, p2Fav);
  const person1AvoidCountInPerson2 = countPillarMainElements(person2Pillars, p1Avoid);
  const person2AvoidCountInPerson1 = countPillarMainElements(person1Pillars, p2Avoid);

  const p1Supply = evaluateRootedUsefulSupply(person1Useful, person2Pillars);
  const p2Supply = evaluateRootedUsefulSupply(person2Useful, person1Pillars);

  const dataStatus = !p1Fav.length && !p2Fav.length ? '双方缺失' as const
    : !p1Fav.length || !p2Fav.length ? '一方缺失' as const
    : p1Partial && p2Partial ? '双方部分判定' as const
    : p1Partial || p2Partial ? '一方部分判定' as const
    : '完整' as const;

  const p1PrimaryHit = p1Fav.length ? countPillarMainElements(person2Pillars, [p1Fav[0]!]) : 0;
  const p2PrimaryHit = p2Fav.length ? countPillarMainElements(person1Pillars, [p2Fav[0]!]) : 0;
  const p1AllClashed = p1Fav.length > 0 && p1Fav.every((el) => p2Avoid.includes(el));
  const p2AllClashed = p2Fav.length > 0 && p2Fav.every((el) => p1Avoid.includes(el));
  const p1OnlyRootlessVsAvoid = p1Supply.rootedPrimaryHits === 0 && p1Supply.rootedSecondaryHits === 0 && p1Supply.rootedAvoidHits > 0;
  const p2OnlyRootlessVsAvoid = p2Supply.rootedPrimaryHits === 0 && p2Supply.rootedSecondaryHits === 0 && p2Supply.rootedAvoidHits > 0;
  const p1Fake = p1CoveredByPerson2Count > 0 && ((p1AllClashed && person1AvoidCountInPerson2 >= p1CoveredByPerson2Count) || (p1PrimaryHit === 0 && person1AvoidCountInPerson2 > p1CoveredByPerson2Count) || (p1OnlyRootlessVsAvoid && person1AvoidCountInPerson2 >= p1CoveredByPerson2Count));
  const p2Fake = p2CoveredByPerson1Count > 0 && ((p2AllClashed && person2AvoidCountInPerson1 >= p2CoveredByPerson1Count) || (p2PrimaryHit === 0 && person2AvoidCountInPerson1 > p2CoveredByPerson1Count) || (p2OnlyRootlessVsAvoid && person2AvoidCountInPerson1 >= p2CoveredByPerson1Count));
  const effectiveP1Covered = p1Fake ? 0 : p1CoveredByPerson2Count;
  const effectiveP2Covered = p2Fake ? 0 : p2CoveredByPerson1Count;

  let level: '双向喜用覆盖' | '单向喜用覆盖' | '未见喜用覆盖' | '资料不足';
  let judgment: string;
  if (dataStatus === '双方缺失' || dataStatus === '一方缺失') {
    level = '资料不足';
    judgment = `${dataStatus}，暂不直接定性双方喜用互补等级；可参照各自已列喜用与忌神五行对照。`;
  } else {
    level = effectiveP1Covered > 0 && effectiveP2Covered > 0
      ? '双向喜用覆盖'
      : effectiveP1Covered > 0 || effectiveP2Covered > 0
        ? '单向喜用覆盖'
        : '未见喜用覆盖';
    const partialNote = dataStatus !== '完整' ? '（其中中和/部分裁定盘按已定喜用计，中性五行不硬归喜忌）' : '';
    const anyClashed = p1AllClashed || p2AllClashed;
    const conflictSubjects = [p1Fake ? '第一人' : '', p2Fake ? '第二人' : ''].filter(Boolean).join('、');
    const conflictNote = (p1Fake || p2Fake)
      ? (anyClashed
        ? `；${conflictSubjects}喜忌对冲或主用虚浮无根且对方忌神偏重，未计为有效互补`
        : `；${conflictSubjects}主用缺位或仅见虚浮且对方忌神偏重，未计为有效互补`)
      : '';
    judgment = `第一人喜用（${p1Fav.join('、')}）在第二人四柱主气出现 ${p1CoveredByPerson2Count} 处［${p1Supply.qualityLabel}］（忌神 ${p1Avoid.join('、') || '无'} 出现 ${person1AvoidCountInPerson2} 处）；第二人喜用（${p2Fav.join('、')}）在第一人四柱主气出现 ${p2CoveredByPerson1Count} 处［${p2Supply.qualityLabel}］（忌神 ${p2Avoid.join('、') || '无'} 出现 ${person2AvoidCountInPerson1} 处）${partialNote}${conflictNote}。`;
  }
  return {
    person1Useful: [...p1Fav],
    person2Useful: [...p2Fav],
    person1CoveredByPerson2Count: effectiveP1Covered,
    person2CoveredByPerson1Count: effectiveP2Covered,
    person1RawCoveredByPerson2Count: p1CoveredByPerson2Count,
    person2RawCoveredByPerson1Count: p2CoveredByPerson1Count,
    person1Downgraded: p1Fake,
    person2Downgraded: p2Fake,
    person1AvoidCountInPerson2,
    person2AvoidCountInPerson1,
    person1RootedSupplyScore: p1Supply.score,
    person2RootedSupplyScore: p2Supply.score,
    person1SupplyQuality: p1Supply.qualityLabel,
    person2SupplyQuality: p2Supply.qualityLabel,
    dataStatus,
    level,
    judgment,
  };
}
