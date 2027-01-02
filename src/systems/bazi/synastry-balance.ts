import { pillarPositions as positions, pillarLabels as labels } from './pillar-labels';
import { fillTemplate } from '../shared/declarative';
import tables from './data/bazi-synastry-tables.json';
import { getBranchWuxing, getSanxingPairType } from '../ganzhi-foundation';
import { branchesClash, stemElementOf, type PillarRelationKind } from './natal-facts';
import { detectStemCompetition, STOREHOUSE_ELEMENTS } from './cycle-signals';
import type { BaziPillar, PillarName } from './pillars';
import type { buildBaziCompatibility } from './compatibility';
import type { evaluateSpousePalaceDeep, evaluateUsefulGodComplementarity } from './direction-coverage';
import type { determineUsefulGod } from './useful-god';

type BaseCompatibility = ReturnType<typeof buildBaziCompatibility>;
type SpousePalaceDeep = ReturnType<typeof evaluateSpousePalaceDeep>;
type UsefulGodComp = ReturnType<typeof evaluateUsefulGodComplementarity>;
type ChartLike = {
  pillars: Record<PillarName, Pick<BaziPillar, 'gan' | 'zhi' | 'ganZhi' | 'stemElement' | 'branchElement'>>;
  usefulGod: ReturnType<typeof determineUsefulGod>;
};

const isBranchClash = ({ kind }: { kind: PillarRelationKind }) => kind === 'liuchong' || kind === 'xing' || kind === 'liuhai';
const isClash = (relation: { kind: PillarRelationKind }) => relation.kind === 'tianchong' || isBranchClash(relation);
const isHarmony = ({ kind }: { kind: PillarRelationKind }) => kind === 'tianhe' || kind === 'liuhe';

export function classifyGanZhi(ganZhi: string, usefulGod: ReturnType<typeof determineUsefulGod>) {
  const stemElement = stemElementOf(ganZhi[0]);
  const branchElement = getBranchWuxing(ganZhi[1]);
  const scoreElement = (element: string) => usefulGod.favorableWuxing.includes(element) ? 1
    : usefulGod.unfavorableWuxing.includes(element) ? -1 : 0;
  const stemScore = scoreElement(stemElement);
  const branchScore = scoreElement(branchElement);
  const stemTendency = stemScore > 0 ? '喜用' : stemScore < 0 ? '忌神' : '中性';
  const branchTendency = branchScore > 0 ? '喜用' : branchScore < 0 ? '忌神' : '中性';
  const combinedScore = stemScore * 0.9 + branchScore * 1.1;
  const overallTendency = combinedScore >= 0.8 ? '喜用' : combinedScore <= -0.8 ? '忌神' : '中性';
  return { ganZhi, stemElement, stemTendency, branchElement, branchTendency, overallTendency } as const;
}

function collectElementCounts(pillars: ChartLike['pillars'], targets: readonly string[]): Array<{ element: string; count: number }> {
  const counts = new Map<string, number>();
  for (const el of targets) counts.set(el, 0);
  for (const pos of positions) {
    const p = pillars[pos];
    if (counts.has(p.stemElement)) counts.set(p.stemElement, (counts.get(p.stemElement) ?? 0) + 1);
    if (counts.has(p.branchElement)) counts.set(p.branchElement, (counts.get(p.branchElement) ?? 0) + 1);
  }
  return [...counts.entries()].map(([element, count]) => ({ element, count }));
}

export interface BaziSynastryBalanceResult {
  usefulDirection: '双向互补' | '单向补益（第一人补第二人）' | '单向补益（第二人补第一人）' | '未见有效互补' | '用神未完整裁定';
  usefulSummary: string;
  usefulTensions: string[];
  dayPillarPattern:
    | '天地德合'
    | '天克地冲'
    | '日柱合刑并见'
    | '干合支刑' | '干合支害' | '干合支刑害'
    | '克中有合（外克内合）'
    | '日柱合和'
    | '日干相冲（支平）'
    | '日柱冲刑害'
    | '日支相破'
    | '日柱平和';
  dayPillarDisplayPattern?: string;
  dayPillarRelations: string[];
  monthPillarRelations: string[];
  crossPillarModulations: string[];
  harmonyCount: number;
  clashHarmCount: number;
  netHarmonyCount: number;
  netClashHarmCount: number;
  dualColPairCount: number;
  overallBalanceTag: '净合多于冲刑害' | '冲刑害多于净合' | '净合与冲刑害相当' | '未见所计合与冲刑害';
}

export function buildBaziSynastryBalance(input: {
  person1: ChartLike;
  person2: ChartLike;
  comparisons: BaseCompatibility['comparisons'];
  combinations: BaseCompatibility['combinations'];
  spousePalaceDeep: SpousePalaceDeep;
  usefulGodComplementarity: UsefulGodComp;
}): BaziSynastryBalanceResult {
  const { person1, person2, comparisons, combinations, spousePalaceDeep, usefulGodComplementarity } = input;
  const person1Useful = usefulGodComplementarity.person1Useful ?? person1.usefulGod.favorableWuxing ?? [];
  const person2Useful = usefulGodComplementarity.person2Useful ?? person2.usefulGod.favorableWuxing ?? [];
  const complete = (usefulGodComplementarity.dataStatus === '完整'
    || usefulGodComplementarity.dataStatus === '一方部分判定'
    || usefulGodComplementarity.dataStatus === '双方部分判定')
    && person1Useful.length > 0
    && person2Useful.length > 0;
  const partialUseful = complete && usefulGodComplementarity.dataStatus !== '完整';
  const sides = [
    { owner: '第一人', other: '第二人', natal: person1, partner: person2,
      covered: usefulGodComplementarity.person1CoveredByPerson2Count,
      rawCovered: usefulGodComplementarity.person1RawCoveredByPerson2Count ?? usefulGodComplementarity.person1CoveredByPerson2Count,
      downgraded: usefulGodComplementarity.person1Downgraded ?? false,
      supplyQuality: usefulGodComplementarity.person1SupplyQuality,
      avoidCount: usefulGodComplementarity.person1AvoidCountInPerson2 },
    { owner: '第二人', other: '第一人', natal: person2, partner: person1,
      covered: usefulGodComplementarity.person2CoveredByPerson1Count,
      rawCovered: usefulGodComplementarity.person2RawCoveredByPerson1Count ?? usefulGodComplementarity.person2CoveredByPerson1Count,
      downgraded: usefulGodComplementarity.person2Downgraded ?? false,
      supplyQuality: usefulGodComplementarity.person2SupplyQuality,
      avoidCount: usefulGodComplementarity.person2AvoidCountInPerson1 },
  ].map((side) => ({
    ...side,
    favorable: side.natal.usefulGod.favorableWuxing ?? [],
    partnerAvoid: side.partner.usefulGod.unfavorableWuxing ?? [],
  }));
  const [first, second] = sides;
  const usefulDirection: BaziSynastryBalanceResult['usefulDirection'] = !complete ? '用神未完整裁定'
    : first.covered > 0 && second.covered > 0 ? '双向互补'
    : second.covered > 0 && first.covered === 0 ? '单向补益（第一人补第二人）'
    : first.covered > 0 && second.covered === 0 ? '单向补益（第二人补第一人）'
    : '未见有效互补';
  const sideDiscountNotes = new Map<string, string>();
  const discountTensionNotes: string[] = [];
  if (complete) {
    for (const side of sides) {
      if (side.covered <= 0 || !side.favorable.length) continue;
      const primaryEl = side.favorable[0]!;
      const isSecondProvider = side.other === '第二人';
      const slots: Array<{ pos: PillarName; part: 'stem' | 'branch' }> = [];
      for (const pos of positions) {
        const p = side.partner.pillars[pos];
        if (p.stemElement === primaryEl) slots.push({ pos, part: 'stem' });
        if (p.branchElement === primaryEl) slots.push({ pos, part: 'branch' });
      }
      if (!slots.length) continue;
      const hinderedSlots = slots.filter(({ pos, part }) => comparisons.some((pair) => {
        const partnerPos = isSecondProvider ? pair.person2Pillar : pair.person1Pillar;
        if (partnerPos !== pos) return false;
        return pair.relations.some((r) => {
          if (part === 'stem') return r.kind === 'tianhe' || r.kind === 'tianchong';
          if (r.kind === 'liuhe' || isBranchClash(r)) return true;
          if (r.kind === 'banhe') {
            const resEl = r.element;
            return Boolean(resEl && resEl !== primaryEl && ((side.natal.usefulGod.unfavorableWuxing ?? []).includes(resEl) || side.partnerAvoid.includes(resEl)));
          }
          return false;
        });
      }));
      if (hinderedSlots.length === slots.length) {
        sideDiscountNotes.set(side.owner, primaryEl);
        discountTensionNotes.push(`喜用打折：${side.other}虽见${side.owner}主用「${primaryEl}」（${slots.length}处），但该五行在跨盘中悉受合绊、冲刑害或半合转忌牵制，实际补益大幅打折`);
      }
    }
  }
  const usefulSummary = !complete
    ? `用神数据状态「${usefulGodComplementarity.dataStatus}」，待补齐后核定单向/双向互补`
    : `${usefulDirection}${partialUseful ? `（${usefulGodComplementarity.dataStatus}）` : ''}：${sides.map(({ owner, other, favorable, partner, avoidCount, supplyQuality }) => {
        const hits = collectElementCounts(partner.pillars, favorable).filter(({ count }) => count > 0)
          .map(({ element, count }) => `${element}${count}处`).join('、') || '无主气命中';
        const discEl = sideDiscountNotes.get(owner);
        const qual = supplyQuality ? `，${supplyQuality}` : '';
        return `${owner}喜用（${favorable.join('、')}）得${other}主气补益［${hits}${qual}］（兼带${owner}忌神${avoidCount}处${discEl ? `；主用${discEl}受跨盘合刑牵制而打折` : ''}）`;
      }).join('；')}`;
  const usefulTensions = [
    ...discountTensionNotes,
    ...sides.flatMap(({ owner, other, favorable, partnerAvoid }) => {
      const clash = favorable.filter((element) => partnerAvoid.includes(element)).join('、');
      return clash ? [`喜忌对冲：${owner}喜用「${clash}」为${other}忌神（同环境/流年旺${clash}时一顺一压）`] : [];
    }),
    ...sides.filter(({ rawCovered, downgraded, avoidCount }) => complete && (downgraded || avoidCount > rawCovered)).map(
      ({ owner, other, rawCovered, downgraded, avoidCount, favorable, partnerAvoid }) => rawCovered === 0
        ? `忌多无补：${other}主气零命中${owner}喜用，而见${owner}忌神（${avoidCount}处），压力为主`
        : downgraded
          ? `喜忌抵消：${other}主气虽见${owner}喜用（${rawCovered}处），但忌神（${avoidCount}处）偏重且${favorable.some((el) => partnerAvoid.includes(el)) ? '存在对冲' : '主用缺位/虚浮'}，不计有效补益`
          : `补喜兼带忌：${other}盘中${owner}忌神（${avoidCount}处）多于主气喜用（${rawCovered}处），助力与压力并存`),
  ];

  const dayPair = comparisons.find((pair) => pair.person1Pillar === 'day' && pair.person2Pillar === 'day');
  const monthPair = comparisons.find((pair) => pair.person1Pillar === 'month' && pair.person2Pillar === 'month');
  const dayRels = dayPair?.relations ?? [];
  const monthRels = (monthPair?.relations ?? []).map((r) => (r.subtype ? `${r.name}（${r.subtype}）` : r.name));

  const dayHasStemHe = dayRels.some((r) => r.kind === 'tianhe');
  const dayHasStemChong = dayRels.some((r) => r.kind === 'tianchong');
  const dayHasBranchHe = dayRels.some((r) => r.kind === 'liuhe');
  const dayHasBranchClash = dayRels.some(isBranchClash);
  const dayHasBranchBreak = dayRels.some((r) => r.kind === 'po');
  const stemConflict = spousePalaceDeep.stemConflict;

  const pattern = dayHasBranchHe && dayHasBranchClash ? 'combinedAndClashing'
    : spousePalaceDeep.isTianDeHe ? 'tianDe' : spousePalaceDeep.isTianKeDiChong ? 'tianKeDiChong'
    : dayHasStemHe && dayHasBranchClash ? 'stemHeBranchClash' : stemConflict && dayHasBranchHe ? 'stemClashBranchHe'
    : dayHasBranchBreak ? 'branchBreak'
    : dayHasStemHe || dayHasBranchHe ? 'harmonious' : !dayHasBranchClash && dayHasStemChong ? 'stemClash'
    : dayHasBranchClash ? 'branchClash' : 'neutral';
  // 五合两干阴阳相异，支必亦异阴阳，不能同时六冲。
  const dayPillarPattern = pattern === 'stemHeBranchClash'
    ? dayRels.some(r => r.kind === 'xing')
      ? dayRels.some(r => r.kind === 'liuhai') ? '干合支刑害' : '干合支刑'
      : '干合支害'
    : tables.dayPatterns[pattern] as BaziSynastryBalanceResult['dayPillarPattern'];

  const crossPillarModulations: string[] = [];
  const d1Zhi = person1.pillars.day.zhi;
  const d2Zhi = person2.pillars.day.zhi;

  if (dayHasBranchHe && dayHasBranchClash) {
    crossPillarModulations.push(`日支${d1Zhi}/${d2Zhi}同见六合与${dayRels.filter(isBranchClash).map(r => r.name).join('、')}：吸引力与摩擦张力同源并存`);
  } else if (!dayHasBranchClash && !dayHasBranchBreak && dayHasStemChong) {
    crossPillarModulations.push('日柱天干相冲而地支平和：外在观念或表层互动易有直面碰撞');
  }
  const gongHe = spousePalaceDeep.gonghe;
  let dayPillarDisplayPattern: string | undefined;
  if (gongHe) {
    const gEl = gongHe.element;
    const gMid = gongHe.missingBranch;
    const p1Avoid = (person1.usefulGod.unfavorableWuxing ?? []).includes(gEl);
    const p2Avoid = (person2.usefulGod.unfavorableWuxing ?? []).includes(gEl);
    if (p1Avoid || p2Avoid) {
      const owners = [p1Avoid ? '第一人' : '', p2Avoid ? '第二人' : ''].filter(Boolean).join('/');
      if (pattern === 'neutral') dayPillarDisplayPattern = `日柱表平暗拱（待${gMid}填实引忌${gEl}）`;
      crossPillarModulations.push(`日支${d1Zhi}${d2Zhi}暗拱忌${gEl}：虽无明冲，待岁运逢${gMid}填实即引动${owners}忌神${gEl}局，不可视作纯平和`);
    }
  }
  if (spousePalaceDeep.banhe) {
    const bEl = spousePalaceDeep.banhe.element;
    const p1Fav = (person1.usefulGod.favorableWuxing ?? []).includes(bEl);
    const p2Fav = (person2.usefulGod.favorableWuxing ?? []).includes(bEl);
    const tone = p1Fav && p2Fav ? '同助双方喜用' : (p1Fav || p2Fav) ? '助益一方喜用' : '须防合化偏旺';
    crossPillarModulations.push(`日支${d1Zhi}${d2Zhi}${spousePalaceDeep.banhe.name}（合${bEl}，${tone}）`);
  }

  const otherDayPairs = comparisons.filter(({ person1Pillar, person2Pillar }) =>
    (person1Pillar === 'day') !== (person2Pillar === 'day'));
  if (dayHasBranchClash) {
    const relievingPairs = otherDayPairs.filter((pair) => pair.relations.some(({ kind }) => kind === 'liuhe'));
    const relievingGroups = combinations.filter((group) =>
      group.members.some((m) => m.sources.some((s) => s.pillar === 'day')));
    const buffers: string[] = [
      ...relievingPairs.map((pair) => `第一人${labels[pair.person1Pillar]}${pair.person1GanZhi}与第二人${labels[pair.person2Pillar]}${pair.person2GanZhi}地支六合`),
      ...relievingGroups.map((g) => `跨盘${g.members.map((m) => m.branch).join('')}${g.name}${g.element}`),
    ];
    crossPillarModulations.push(buffers.length
      ? `别柱缓冲：日支${d1Zhi}/${d2Zhi}虽见${dayRels.filter(isBranchClash).map(r => r.name).join('、')}，但别柱见${buffers.slice(0, 2).join('、')}，形成合解缓冲条件`
      : `日支${d1Zhi}/${d2Zhi}${dayRels.filter(isBranchClash).map(r => r.name).join('、')}，未见别柱六合或跨盘合局直接缓冲`);
  }
  if (dayHasBranchHe || dayHasStemHe) {
    const disruptingPairs = otherDayPairs.filter((pair) => pair.relations.some(isBranchClash));
    if (disruptingPairs.length) {
      const items = disruptingPairs.slice(0, 2)
        .map((pair) => `第一人${labels[pair.person1Pillar]}${pair.person1GanZhi}与第二人${labels[pair.person2Pillar]}${pair.person2GanZhi}（${pair.relations.filter(isBranchClash).map((r) => r.name).join('、')}）`);
      crossPillarModulations.push(`别柱牵制：日柱虽见${dayRels.filter(isHarmony).map(r => r.name).join('、')}，但别柱${items.join('；')}对日支构成牵制`);
    }
  }

  const monthHasHe = monthPair?.relations.some(isHarmony);
  const monthHasClash = monthPair?.relations.some(isClash);
  const monthBalance = monthHasHe && monthHasClash ? 'mixed' : monthHasHe && dayHasBranchClash ? 'relieves'
    : monthHasClash && (dayHasBranchHe || dayHasStemHe) ? 'disrupts'
    : monthHasClash ? 'clashes' : monthHasHe ? 'harmonizes' : undefined;
  if (monthBalance) crossPillarModulations.push(fillTemplate(tables.monthBalance[monthBalance], {
    relations: monthRels.join('、'), dayClashes: dayRels.filter(isBranchClash).map(r => r.name).join('、'),
  }));

  let harmonyCount = combinations.length;
  let stemClashCount = 0;
  let branchClashHarmCount = 0;
  let clashHarmCount = 0;
  const dualColPairs: string[] = [];
  for (const pair of comparisons) {
    const hasH = pair.relations.some(isHarmony);
    const branchClashes = pair.relations.filter(isBranchClash);
    const hasC = branchClashes.length > 0;
    if (hasH && hasC) {
      const names = pair.relations.filter(r => isHarmony(r) || isBranchClash(r)).map(r => r.name);
      dualColPairs.push(`${labels[pair.person1Pillar]}${pair.person1GanZhi}×${labels[pair.person2Pillar]}${pair.person2GanZhi}（${names.join('、')}）`);
    }
    if (hasH) harmonyCount++;
    if (pair.relations.some((r) => r.kind === 'tianchong')) stemClashCount++;
    if (hasC) branchClashHarmCount++;
    if (pair.relations.some(isClash)) clashHarmCount++;
  }
  if (dualColPairs.length) {
    crossPillarModulations.push(`合与刑害同柱：${dualColPairs.join('、')}，冲刑害不作相消归零`);
  }
  for (const group of combinations) {
    const p1Unfav = (person1.usefulGod.unfavorableWuxing ?? []).includes(group.element);
    const p2Unfav = (person2.usefulGod.unfavorableWuxing ?? []).includes(group.element);
    if (p1Unfav || p2Unfav) {
      const targetOwners = [p1Unfav ? '第一人' : '', p2Unfav ? '第二人' : ''].filter(Boolean).join('/');
      crossPillarModulations.push(`合局忌神提示：跨盘${group.members.map((m) => m.branch).join('')}${group.name}${group.element}恰助${targetOwners}忌神（${group.element}），须防同频过旺失衡`);
    }
  }
  const seenBanheWarn = new Set<string>();
  for (const pair of comparisons) {
    for (const r of pair.relations) {
      if (r.kind !== 'banhe' || !r.element) continue;
      const resEl = r.element;
      const p1P = person1.pillars[pair.person1Pillar];
      const p2P = person2.pillars[pair.person2Pillar];
      const p1FavHarm = (person1.usefulGod.favorableWuxing ?? []).includes(p1P.branchElement) && p1P.branchElement !== resEl;
      const p2FavHarm = (person2.usefulGod.favorableWuxing ?? []).includes(p2P.branchElement) && p2P.branchElement !== resEl;
      const p1AvoidRes = (person1.usefulGod.unfavorableWuxing ?? []).includes(resEl);
      const p2AvoidRes = (person2.usefulGod.unfavorableWuxing ?? []).includes(resEl);
      const hasLead = p1P.stemElement === resEl || p2P.stemElement === resEl;
      if ((p1AvoidRes || p2AvoidRes) && (p1FavHarm || p2FavHarm || hasLead)) {
        const warnKey = `${[p1P.zhi, p2P.zhi].sort().join('')}:${resEl}`;
        if (seenBanheWarn.has(warnKey)) continue;
        seenBanheWarn.add(warnKey);
        const favLost = [p1FavHarm ? `第一人喜用${p1P.branchElement}` : '', p2FavHarm ? `第二人喜用${p2P.branchElement}` : ''].filter(Boolean).join('/');
        const avoidWho = p1AvoidRes && p2AvoidRes ? '双方' : p1AvoidRes ? '第一人' : '第二人';
        const leadStem = p1P.stemElement === resEl ? p1P.gan : p2P.stemElement === resEl ? p2P.gan : '';
        crossPillarModulations.push(`半合转忌提示：跨盘${p1P.zhi}${p2P.zhi}半合${resEl}${leadStem ? `（${leadStem}引化）` : ''}将${favLost || '原支五行'}转合为${avoidWho}忌神${resEl}，须防合作中喜用被合绊耗泄`);
      }
    }
  }
  if (stemClashCount > 0 && branchClashHarmCount === 0) {
    crossPillarModulations.push(`注：${stemClashCount}处冲克皆属天干相冲，地支零六冲零六害`);
  } else if (stemClashCount > 0 && branchClashHarmCount > 0) {
    crossPillarModulations.push(`冲刑细分：天干相冲${stemClashCount}处、地支冲刑害${branchClashHarmCount}处`);
  }
  const crossCompetitions = [
    ...positions.flatMap((pos) => detectStemCompetition(
      positions.map((other) => ({ label: `第二人${labels[other]}`, stem: person2.pillars[other].gan })),
      person1.pillars[pos].gan,
      `第一人${labels[pos]}`,
      new Set(person2.usefulGod.favorableWuxing ?? []),
    ).map((h) => h.text)),
    ...positions.flatMap((pos) => detectStemCompetition(
      positions.map((other) => ({ label: `第一人${labels[other]}`, stem: person1.pillars[other].gan })),
      person2.pillars[pos].gan,
      `第二人${labels[pos]}`,
      new Set(person1.usefulGod.favorableWuxing ?? []),
    ).map((h) => h.text)),
  ];
  if (crossCompetitions.length) {
    crossPillarModulations.push(`跨盘争合：${[...new Set(crossCompetitions)].slice(0, 4).join('、')}`);
  }
  const crossStorehouseHits: string[] = [];
  for (const pos1 of positions) {
    const z1 = person1.pillars[pos1].zhi;
    const el1 = STOREHOUSE_ELEMENTS[z1];
    if (!el1) continue;
    for (const pos2 of positions) {
      const z2 = person2.pillars[pos2].zhi;
      const isClash = branchesClash(z1, z2);
      const xing = getSanxingPairType(z1, z2);
      if (isClash || (xing && xing !== '自刑')) {
        crossStorehouseHits.push(`第一人${labels[pos1]}${z1}(${el1}库)受第二人${labels[pos2]}${z2}${isClash ? '冲' : '刑'}`);
      }
    }
  }
  for (const pos2 of positions) {
    const z2 = person2.pillars[pos2].zhi;
    const el2 = STOREHOUSE_ELEMENTS[z2];
    if (!el2) continue;
    for (const pos1 of positions) {
      const z1 = person1.pillars[pos1].zhi;
      if (STOREHOUSE_ELEMENTS[z1]) continue;
      const isClash = branchesClash(z2, z1);
      const xing = getSanxingPairType(z2, z1);
      if (isClash || (xing && xing !== '自刑')) {
        crossStorehouseHits.push(`第二人${labels[pos2]}${z2}(${el2}库)受第一人${labels[pos1]}${z1}${isClash ? '冲' : '刑'}`);
      }
    }
  }
  if (crossStorehouseHits.length) {
    crossPillarModulations.push(`跨盘墓库互开：${[...new Set(crossStorehouseHits)].slice(0, 4).join('、')}`);
  }

  const netHarmony = Math.max(0, harmonyCount - dualColPairs.length);
  const netClash = clashHarmCount;
  const overallBalanceTag: BaziSynastryBalanceResult['overallBalanceTag'] =
    harmonyCount === 0 && clashHarmCount === 0 ? '未见所计合与冲刑害'
    : netHarmony > netClash ? '净合多于冲刑害'
    : netClash > netHarmony ? '冲刑害多于净合' : '净合与冲刑害相当';

  return {
    usefulDirection, usefulSummary, usefulTensions, dayPillarPattern,
    ...(dayPillarDisplayPattern ? { dayPillarDisplayPattern } : {}),
    dayPillarRelations: dayRels.map((r) => r.subtype ? `${r.name}（${r.subtype}）` : r.name),
    monthPillarRelations: monthRels, crossPillarModulations,
    harmonyCount, clashHarmCount, netHarmonyCount: netHarmony, netClashHarmCount: netClash,
    dualColPairCount: dualColPairs.length, overallBalanceTag,
  };
}
