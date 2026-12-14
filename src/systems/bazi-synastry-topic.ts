import { getSanxingPairType, isLiuchong, isStemHe } from './ganzhi-foundation';
import { resolveBaziRules } from './defaults';
import { promptSynastryNames } from '../prompt/prompt-question';
import type { SynastryRelationship } from './focus-presets';
import { isGenericOverviewOnly, parseQuestionContext, stripNegatedClauses, stripQuestionBackground } from './question-context';
import { natalCivilDay, resolveNatalMinor } from './shared/natal-age';
import type { BaziSynastryData } from './bazi-synastry';
import { pillarPositions } from './bazi/pillar-labels';
import type { BaziPillar, PillarName } from './bazi/pillars';
import { calculateBaziShensha, type BaziShenshaOptions } from './bazi/shensha';
import { isPillarVoid, POS_SHORT, resolveStrengthTier, type TopicFocusChartSlice } from './bazi/topic-focus-ext';
import { elementsFor } from './bazi/useful-god-catalog';

import { WEALTH_TREASURY_BY_DAY_ELEMENT } from './bazi/topic-focus';
export { WEALTH_TREASURY_BY_DAY_ELEMENT };

const ALL_CROSS_SHENSHA = [
  '天乙贵人', '禄神', '驿马', '桃花', '红鸾', '天喜', '孤辰', '寡宿',
  '文昌贵人', '将星', '国印贵人', '华盖',
] as const;

const RELATIONSHIP_TITLES: Readonly<Record<Exclude<SynastryRelationship, 'general'>, string>> = {
  marriage: '婚恋合婚', career: '创业合伙', workplace: '职场上下级',
  children: '亲子教育', parents: '父母长辈', siblings: '兄弟姐妹',
  mentor: '师生导学', friendship: '友情知己', inlaws: '姻亲关系',
};

const MARRIAGE_INTENT_RE = /(?:男女朋友|男朋友|女朋友|合婚|婚恋|结婚|领证|夫妻|婚姻|未婚夫|未婚妻|老公|老婆|相亲对象|复合|复婚|离婚)/u;

export function isMinorSynastryCase(data: BaziSynastryData, question: string, currentTime?: string): boolean {
  const reference = data.input.referenceTime ?? currentTime
    ?? (data.input.syncYears ? `${data.input.syncYears.startYear}-06-15T12:00:00+08:00` : undefined);
  const births = (['person1', 'person2'] as const).map(id => {
    const person = data.input[id];
    const chart = data.charts[id];
    const instant = chart?.candidate?.startTimestamp ?? (chart && 'utcTimestamp' in chart.basis
      ? chart.basis.utcTimestamp : data.candidates?.[id]?.[0]?.startTimestamp);
    return instant === undefined ? person : { ...person, ...natalCivilDay(instant, person) };
  });
  return resolveNatalMinor(births, reference, question);
}

export function resolveSynastryRelationship(
  relationship: SynastryRelationship | undefined,
  question: string,
): SynastryRelationship {
  if (relationship && relationship !== 'general') return relationship;
  const cleaned = stripNegatedClauses(stripQuestionBackground(question));
  if (!cleaned.trim() || isGenericOverviewOnly(cleaned)) return 'general';
  const parsed = parseQuestionContext(question).synastryRelationship;
  if ((!parsed || parsed === 'friendship') && MARRIAGE_INTENT_RE.test(cleaned)) return 'marriage';
  return parsed ?? 'general';
}

type ExactChart = NonNullable<BaziSynastryData['charts']['person1']>;
type Compatibility = NonNullable<BaziSynastryData['compatibility']>;
type PersonId = 'person1' | 'person2';

export interface CrossShenshaHit {
  name: string;
  targetPillar: PillarName;
  targetBranch: string;
  basisPillars: PillarName[];
  isVoid: boolean;
}

export interface CrossWealthTreasuryItem {
  owner: PersonId;
  treasuryBranches: readonly string[];
  wealthElement: string;
  ownerStrengthLabel: string;
  partnerStrengthLabel: string;
  natalPillars: Array<{
    pillar: PillarName;
    branch: string;
    isVoid: boolean;
    natalOpenCount: number;
    partnerClashes: PillarName[];
    partnerXings: Array<{ pillar: PillarName; subtype: string }>;
  }>;
  summary: string;
}

const toChartSlice = (chart: ExactChart, gender?: 'male' | 'female'): TopicFocusChartSlice =>
  ({ ...chart, ...(gender ? { gender } : {}) });

function collectDirectionShensha(
  ownerPillars: Record<PillarName, BaziPillar>,
  partnerChart: ExactChart,
  shenshaOptions: BaziShenshaOptions,
): CrossShenshaHit[] {
  const starSet = new Set<string>(ALL_CROSS_SHENSHA);
  const hits: CrossShenshaHit[] = [];
  for (const pos of pillarPositions) {
    const res = calculateBaziShensha(ownerPillars, undefined, partnerChart.pillars[pos], shenshaOptions);
    const isVoid = isPillarVoid(partnerChart.pillars, partnerChart.shensha, pos);
    for (const entry of res.entries) {
      if (!starSet.has(entry.name)) continue;
      hits.push({
        name: entry.name,
        targetPillar: pos,
        targetBranch: partnerChart.pillars[pos].zhi,
        basisPillars: [...new Set(entry.basis.map((b) => b.pillar))],
        isVoid,
      });
    }
  }
  return hits;
}

export function analyzeCrossChartShensha(
  person1: ExactChart,
  person2: ExactChart,
  rules?: BaziSynastryData['input']['rules'],
) {
  const resolved = rules ? resolveBaziRules(rules) : undefined;
  return {
    p1InP2: collectDirectionShensha(person1.pillars, person2, { ...(resolved ?? {}), earthRule: person1.pillars.day.earthRule }),
    p2InP1: collectDirectionShensha(person2.pillars, person1, { ...(resolved ?? {}), earthRule: person2.pillars.day.earthRule }),
  };
}

function formatShenshaHits(
  hits: readonly CrossShenshaHit[],
  ownerName: string,
  partnerName: string,
  starNames: readonly string[],
): string {
  const parts = starNames.flatMap((star) => {
    const matched = hits.filter((h) => h.name === star);
    if (!matched.length) return [];
    const locs = matched.map((h) => `${POS_SHORT(h.targetPillar)}支${h.targetBranch}${h.isVoid ? '(空)' : ''}`);
    return [`${star}落${locs.join('、')}`];
  });
  return `${ownerName}入${partnerName}盘：${parts.join('；') || '所核神煞未见直落'}`;
}

export function analyzeCrossWealthTreasury(
  person1: ExactChart,
  person2: ExactChart,
  persons: { person1: string; person2: string },
  genders?: { person1?: 'male' | 'female'; person2?: 'male' | 'female' },
): { person1: CrossWealthTreasuryItem; person2: CrossWealthTreasuryItem } {
  const evaluateSide = (ownerId: PersonId, owner: ExactChart, partner: ExactChart): CrossWealthTreasuryItem => {
    const partnerId: PersonId = ownerId === 'person1' ? 'person2' : 'person1';
    const dayEl = owner.pillars.day.stemElement;
    const treasuryBranches = WEALTH_TREASURY_BY_DAY_ELEMENT[dayEl] ?? [];
    const wealthEl = elementsFor(dayEl).wealth;
    const ownerStrength = resolveStrengthTier(toChartSlice(owner, genders?.[ownerId]));
    const partnerStrength = resolveStrengthTier(toChartSlice(partner, genders?.[partnerId]));
    const ownerFav = new Set(owner.usefulGod.favorableWuxing);
    const ownerUnfav = new Set(owner.usefulGod.unfavorableWuxing);
    const partnerFav = new Set(partner.usefulGod.favorableWuxing);
    const partnerUnfav = new Set(partner.usefulGod.unfavorableWuxing);
    const wealthFav = ownerFav.has(wealthEl);
    const wealthUnfav = ownerUnfav.has(wealthEl);

    const natalPillars = pillarPositions
      .filter((pos) => treasuryBranches.includes(owner.pillars[pos].zhi))
      .map((pos) => {
        const zhi = owner.pillars[pos].zhi;
        const natalOpenCount = pillarPositions.filter((other) => {
          if (other === pos) return false;
          if (isLiuchong(zhi, owner.pillars[other].zhi)) return true;
          const xt = getSanxingPairType(zhi, owner.pillars[other].zhi);
          return Boolean(xt && xt !== '自刑');
        }).length;
        const partnerClashes = pillarPositions.filter((p) => isLiuchong(zhi, partner.pillars[p].zhi));
        const partnerXings = pillarPositions
          .filter((p) => !partnerClashes.includes(p))
          .map((p) => ({ pillar: p, subtype: getSanxingPairType(zhi, partner.pillars[p].zhi) ?? '' }))
          .filter((x) => Boolean(x.subtype));
        return { pillar: pos, branch: zhi, isVoid: isPillarVoid(owner.pillars, owner.shensha, pos), natalOpenCount, partnerClashes, partnerXings };
      });

    if (!natalPillars.length) {
      const partnerSupply = pillarPositions.filter((p) => treasuryBranches.includes(partner.pillars[p].zhi))
        .map((p) => `${POS_SHORT(p)}支${partner.pillars[p].zhi}`);
      const supplyNote = partnerSupply.length ? `，借${persons[partnerId]}${partnerSupply.join('、')}补库位` : '';
      return {
        owner: ownerId, treasuryBranches, wealthElement: wealthEl,
        ownerStrengthLabel: ownerStrength.label, partnerStrengthLabel: partnerStrength.label, natalPillars,
        summary: `${persons[ownerId]}(${ownerStrength.label}·财${wealthEl})原局无财库[${treasuryBranches.join('')}]${supplyNote}`,
      };
    }

    const details = natalPillars.map((item) => {
      const natalTag = item.natalOpenCount >= 1 ? '原局已开' : '原局闭库';
      const actions = [
        item.partnerClashes.length ? `${item.partnerClashes.map((p) => `${POS_SHORT(p)}支${partner.pillars[p].zhi}`).join('、')}冲开` : '',
        item.partnerXings.length ? `${item.partnerXings.map((x) => `${POS_SHORT(x.pillar)}支${partner.pillars[x.pillar].zhi}(${x.subtype})`).join('、')}刑动` : '',
      ].filter(Boolean);
      const crossText = actions.length ? `·${persons[partnerId]}${actions.join('/')}` : '';
      const totalClashes = item.natalOpenCount + item.partnerClashes.length;
      let tone: string;
      if (!actions.length) {
        tone = `未受对方冲刑(${natalTag}，待岁运引动)`;
      } else if (totalClashes >= 2 && item.partnerClashes.length > 0) {
        tone = ownerStrength.tier === 'weak' || wealthUnfav
          ? `叠冲损库且${ownerStrength.label}忌重，防财耗波动`
          : '多冲防库动过频，宜稳控现金流';
      } else if (ownerStrength.tier === 'strong' && (wealthFav || !wealthUnfav)) {
        const partnerAligned = partnerFav.has('土') || partnerFav.has(wealthEl);
        const partnerStrained = partnerStrength.tier === 'weak' && partnerUnfav.has('土');
        tone = partnerAligned ? '身强任财且库开合双方喜用，利协同聚财'
          : partnerStrained ? `己方身强得库开之利，但${persons[partnerId]}${partnerStrength.label}忌土宜防担压`
          : '身强任财，库开引动利进取蓄财';
      } else if (ownerStrength.tier === 'weak' || wealthUnfav) {
        tone = `${ownerStrength.label}${wealthUnfav ? `且忌${wealthEl}` : ''}，库动反防耗泄/守财承压，须印比${ownerFav.has('土') ? '兼土' : ''}护盘`;
      } else {
        tone = `${ownerStrength.label}逢库动，视岁运${wealthFav ? '助财' : '扶抑'}节制用财`;
      }
      return `${POS_SHORT(item.pillar)}支${item.branch}(${item.isVoid ? '空' : '实'}·${natalTag}${crossText})：${tone}`;
    });

    return {
      owner: ownerId, treasuryBranches, wealthElement: wealthEl,
      ownerStrengthLabel: ownerStrength.label, partnerStrengthLabel: partnerStrength.label, natalPillars,
      summary: `${persons[ownerId]}(${ownerStrength.label}·财${wealthEl})财库：${details.join('；')}`,
    };
  };
  return { person1: evaluateSide('person1', person1, person2), person2: evaluateSide('person2', person2, person1) };
}

function summarizePartnerTenGods(compat: Compatibility, observer: PersonId, targetGods: readonly string[]): string {
  const hits = compat.tenGodMappings
    .filter((m) => m.observer === observer && (targetGods.includes(m.stemTenGod) || targetGods.includes(m.branchMainTenGod)))
    .map((m) => `${POS_SHORT(m.pillar)}${[
      targetGods.includes(m.stemTenGod) ? `${m.stem}(${m.stemTenGod})` : '',
      targetGods.includes(m.branchMainTenGod) ? `${m.branch}(${m.branchMainTenGod})` : '',
    ].filter(Boolean).join('/')}`);
  return hits.join('、') || '四柱明面未见';
}

function summarizeCrossPillars(
  compat: Compatibility,
  persons: { person1: string; person2: string },
  pairs: ReadonlyArray<readonly [PillarName, PillarName]>,
): string {
  const items = pairs.flatMap(([p1, p2]) => {
    const match = compat.comparisons.find((c) => c.person1Pillar === p1 && c.person2Pillar === p2);
    return match?.relations.length
      ? [`${persons.person1}${POS_SHORT(p1)}${match.person1GanZhi}×${persons.person2}${POS_SHORT(p2)}${match.person2GanZhi}(${match.relations.map((r) => r.name).join('、')})`]
      : [];
  });
  return items.join('；') || '所核柱位无直接刑冲合害';
}

const countChartTenGods = (chart: ExactChart, targets: readonly string[]): number =>
  chart.natalFacts.tenGodDistribution.filter((d) => targets.includes(d.tenGod))
    .reduce((sum, d) => sum + d.visible.length + d.hidden.length, 0);

function formatPeerRisk(chart: ExactChart, name: string, gender?: 'male' | 'female'): string {
  const tier = resolveStrengthTier(toChartSlice(chart, gender));
  const peerCount = countChartTenGods(chart, ['比肩', '劫财']);
  if (peerCount === 0) return `${name}原局无明暗比劫(${tier.label})`;
  const dmEl = chart.pillars.day.stemElement;
  const tag = chart.usefulGod.favorableWuxing.includes(dmEl) ? '比劫为喜助势'
    : chart.usefulGod.unfavorableWuxing.includes(dmEl) ? '比劫为忌防分夺' : '比劫中性';
  return `${name}比劫${peerCount}处(${tier.label}·${tag})`;
}

export function buildBaziSynastryRelationshipBlock(data: BaziSynastryData, question: string, currentTime?: string): string {
  let rel = resolveSynastryRelationship(data.input.relationship, question);
  if (rel === 'general' || !data.compatibility || !data.charts.person1 || !data.charts.person2) return '';
  const isMinorCase = isMinorSynastryCase(data, question, currentTime);
  if (isMinorCase && (rel === 'marriage' || rel === 'inlaws')) rel = 'children';

  const { person1: c1, person2: c2 } = data.charts;
  const compat = data.compatibility;
  const persons = promptSynastryNames(data.input);
  const genders = { person1: data.input.person1.gender, person2: data.input.person2.gender };
  const crossShensha = analyzeCrossChartShensha(c1, c2, data.input.rules);
  const treasury = analyzeCrossWealthTreasury(c1, c2, persons, genders);

  const shenshaLine = (stars: readonly string[]) =>
    `${formatShenshaHits(crossShensha.p1InP2, persons.person1, persons.person2, stars)}；${formatShenshaHits(crossShensha.p2InP1, persons.person2, persons.person1, stars)}`;
  const treasuryLine = `财库制衡：${treasury.person1.summary}；${treasury.person2.summary}。`;
  const tenGodLine = (label: string, gods: readonly string[]) =>
    `${label}：${persons.person1}见${persons.person2}[${summarizePartnerTenGods(compat, 'person1', gods)}]；${persons.person2}见${persons.person1}[${summarizePartnerTenGods(compat, 'person2', gods)}]。`;
  const pillarsLine = (pairs: ReadonlyArray<readonly [PillarName, PillarName]>) => summarizeCrossPillars(compat, persons, pairs);

  const lines: string[] = [];
  if (rel === 'marriage') {
    const stemBond = isStemHe(c1.pillars.day.gan, c2.pillars.day.gan) ? `日干${c1.pillars.day.gan}${c2.pillars.day.gan}五合` : `日干${compat.dayMasterRelation.person1ToPerson2}`;
    lines.push(
      `情缘与宫位根基：${stemBond}｜月柱/日柱互动：${pillarsLine([['day', 'day'], ['month', 'month']])}。`,
      `跨盘贵禄情缘神煞：${shenshaLine(['天乙贵人', '禄神', '驿马', '桃花', '红鸾', '天喜', '孤辰', '寡宿'])}。`,
      treasuryLine,
    );
  } else if (rel === 'career') {
    lines.push(
      `分工结构(食伤生财 vs 印比稳盘)：${persons.person1}(食伤${countChartTenGods(c1, ['食神', '伤官'])}/印比${countChartTenGods(c1, ['正印', '偏印', '比肩', '劫财'])}) × ${persons.person2}(食伤${countChartTenGods(c2, ['食神', '伤官'])}/印比${countChartTenGods(c2, ['正印', '偏印', '比肩', '劫财'])})；${tenGodLine('财星食伤互照', ['正财', '偏财', '食神', '伤官'])}`,
      `比劫与权责边界：${formatPeerRisk(c1, persons.person1, genders.person1)}；${formatPeerRisk(c2, persons.person2, genders.person2)}；提纲交涉：${pillarsLine([['month', 'month'], ['day', 'day']])}。`,
      treasuryLine,
      `跨盘贵禄助力：${shenshaLine(['天乙贵人', '禄神', '驿马', '将星'])}。`,
    );
  } else if (rel === 'workplace') {
    lines.push(
      tenGodLine('上下级权责(官杀/印星)', ['正官', '七杀', '正印', '偏印']),
      tenGodLine('执行与同侪(食伤/比劫)', ['食神', '伤官', '比肩', '劫财']),
      `提纲与协作节奏：${pillarsLine([['month', 'month'], ['month', 'day'], ['day', 'month']])}；跨盘贵禄：${shenshaLine(['天乙贵人', '禄神', '驿马', '国印贵人', '将星'])}。`,
    );
  } else if (rel === 'children') {
    lines.push(
      tenGodLine('教养吸收与表达(印枭/食伤)', ['正印', '偏印', '食神', '伤官']),
      tenGodLine('主见与规则约束(比劫/官杀)', ['比肩', '劫财', '正官', '七杀']),
      `时柱门户与日柱交互：${pillarsLine([['hour', 'hour'], ['hour', 'day'], ['day', 'hour'], ['day', 'day']])}；学业贵禄：${shenshaLine(['天乙贵人', '禄神', '驿马', '文昌贵人'])}。`,
    );
  } else if (rel === 'parents') {
    lines.push(
      tenGodLine('长幼印财回馈(印枭/财星)', ['正印', '偏印', '正财', '偏财']),
      `年柱根基与月日交互：${pillarsLine([['year', 'year'], ['year', 'month'], ['year', 'day'], ['day', 'year']])}。`,
      `跨盘贵禄：${shenshaLine(['天乙贵人', '禄神', '驿马'])}；${treasuryLine}`,
    );
  } else if (rel === 'siblings') {
    lines.push(
      `手足比劫底盘：${formatPeerRisk(c1, persons.person1, genders.person1)}；${formatPeerRisk(c2, persons.person2, genders.person2)}；${tenGodLine('跨盘比劫食伤', ['比肩', '劫财', '食神', '伤官'])}`,
      `月柱(手足提纲)互动：${pillarsLine([['month', 'month'], ['month', 'day'], ['day', 'month']])}。`,
      `跨盘贵禄：${shenshaLine(['天乙贵人', '禄神', '驿马'])}；${treasuryLine}`,
    );
  } else if (rel === 'mentor') {
    lines.push(
      tenGodLine('受教与启迪(印枭/食伤)', ['正印', '偏印', '食神', '伤官']),
      tenGodLine('治学规范(官杀)', ['正官', '七杀']),
      `文昌贵禄与步调：${shenshaLine(['天乙贵人', '禄神', '驿马', '文昌贵人', '华盖'])}；月时交涉：${pillarsLine([['month', 'month'], ['hour', 'hour'], ['month', 'day']])}。`,
    );
  } else if (rel === 'friendship') {
    const comboNames = compat.combinations.map((g) => `${g.members.map((m) => m.branch).join('')}${g.name}${g.element}`).join('、') || '无跨盘三合三会';
    const friendStars = isMinorCase ? ['天乙贵人', '禄神', '驿马'] : ['天乙贵人', '禄神', '驿马', '桃花'];
    lines.push(
      `同频与志趣(比劫/食伤)：${tenGodLine('互照', ['比肩', '劫财', '食神', '伤官'])} 跨盘合局：${comboNames}。`,
      `相处节奏：${pillarsLine([['day', 'day'], ['month', 'month']])}；跨盘贵禄驿马：${shenshaLine(friendStars)}。`,
    );
  } else if (rel === 'inlaws') {
    lines.push(
      tenGodLine('两代介入与边界(印枭/财官)', ['正印', '偏印', '正财', '偏财', '正官', '七杀']),
      `年日与月日交锋：${pillarsLine([['year', 'day'], ['day', 'year'], ['month', 'day'], ['day', 'month']])}。`,
      `跨盘贵禄与孤寡提示：${shenshaLine(['天乙贵人', '禄神', '驿马', '孤辰', '寡宿'])}；${treasuryLine}`,
    );
  }

  const block = `【关系专轴计算·${RELATIONSHIP_TITLES[rel]}】\n${lines.join('\n')}`;
  if (isMinorCase || rel === 'children') {
    return block.replace(/婚恋|配偶星|夫妻宫|妻星|夫星|配偶|婚姻|合婚|夫妻|恋爱|桃花|红鸾|天喜/gu, rel === 'children' ? '亲子互动' : '成长互动');
  }
  return block;
}
