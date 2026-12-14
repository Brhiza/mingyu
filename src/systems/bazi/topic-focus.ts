import { getSanxingPairType } from '../ganzhi-foundation';
import { parseQuestionContext, type QuestionTopic } from '../question-context';
import { civilYmdFromIso, resolveIsMinor } from '../minor-guard';
import { parseIsoTimestamp } from '../shared/civil-time';
import { branchesClash, stemElementOf } from './natal-facts';
import { pillarPositions } from './pillar-labels';
import { elementsFor } from './useful-god-catalog';
import {
  collectShenshaHits,
  formatPillarRelations,
  hasAnyTenGod,
  isPillarVoid,
  isTenGodVisible,
  POS_SHORT,
  renderExtendedBaziFocus,
  resolveStrengthTier,
  summarizeTenGodPositions,
  type ExtendedTopic,
  type TopicFocusChartSlice,
  type TopicFocusFortuneSlice,
} from './topic-focus-ext';
import { flowYearAtBeijingInstant, type BaziFlowRules } from './flow-boundaries';
import { scanNextYearsWindow } from './topic-timing-window';

export type BaziFocusTopic =
  | 'ganqing'
  | 'caifu'
  | 'shiye'
  | 'guaishen'
  | 'academic'
  | 'house'
  | ExtendedTopic;

const EXPLICIT_TOPIC_ALIASES: Record<string, BaziFocusTopic> = {
  ganqing: 'ganqing',
  love: 'ganqing',
  relationship: 'ganqing',
  relationships: 'ganqing',
  caifu: 'caifu',
  wealth: 'caifu',
  shiye: 'shiye',
  career: 'shiye',
  guaishen: 'guaishen',
  health: 'guaishen',
  wellbeing: 'guaishen',
  academic: 'academic',
  study: 'academic',
  house: 'house',
  home: 'house',
  travel: 'travel',
  mobility: 'travel',
  litigation: 'litigation',
  dispute: 'litigation',
  family: 'family',
  social: 'social',
  decision: 'decision',
};

const TOPIC_MAP: Partial<Record<QuestionTopic, BaziFocusTopic>> = {
  ganqing: 'ganqing',
  caifu: 'caifu',
  shiye: 'shiye',
  guaishen: 'guaishen',
  academic: 'academic',
  house: 'house',
  travel: 'travel',
  litigation: 'litigation',
  family: 'family',
  social: 'social',
  decision: 'decision',
};

// 我克者为财，财库取财星五行对应之墓库（火土同库戌、水库辰、金库丑、木库未）
export const WEALTH_TREASURY_BY_DAY_ELEMENT: Record<string, readonly string[]> = {
  木: ['戌'],
  火: ['丑'],
  土: ['辰'],
  金: ['未'],
  水: ['戌'],
};

const ORGAN_BY_ELEMENT: Record<string, string> = {
  木: '肝胆筋脉',
  火: '心血眼目',
  土: '脾胃消化',
  金: '肺系皮毛',
  水: '肾泌水液',
};

const MINOR_EXCLUDED_TOPICS = new Set<BaziFocusTopic>(['ganqing', 'caifu', 'shiye']);

export function resolveBaziFocusTopics(question: string, explicitTopic?: string, isMinor = false): BaziFocusTopic[] {
  if (explicitTopic && EXPLICIT_TOPIC_ALIASES[explicitTopic]) {
    const topic = EXPLICIT_TOPIC_ALIASES[explicitTopic];
    return isMinor && MINOR_EXCLUDED_TOPICS.has(topic) ? [] : [topic];
  }
  const ctx = parseQuestionContext(question);
  if (ctx.inferredTopic === 'general') return [];
  const candidates = ctx.allTopics?.length
    ? ctx.allTopics
    : [ctx.inferredTopic, ...(ctx.secondaryTopic ? [ctx.secondaryTopic] : [])];
  const topics: BaziFocusTopic[] = [];
  for (const cand of candidates) {
    const mapped = TOPIC_MAP[cand];
    if (!mapped || topics.includes(mapped)) continue;
    if (isMinor && MINOR_EXCLUDED_TOPICS.has(mapped)) continue;
    topics.push(mapped);
    if (topics.length >= 3) break;
  }
  return topics;
}

export function resolveBaziFocusTopic(question: string, explicitTopic?: string, isMinor = false): BaziFocusTopic | undefined {
  return resolveBaziFocusTopics(question, explicitTopic, isMinor)[0];
}

/**
 * 为八字（及合参精确盘）生成问事专轴聚焦块（纯函数、无副作用）。
 * 仅命中明确领域问题（11 类专项）时输出，多意图支持并列渲染，通用盘保持空白。
 */
export function buildBaziTopicFocusBlock(params: {
  chart: TopicFocusChartSlice;
  question: string;
  explicitTopic?: string;
  fortune?: TopicFocusFortuneSlice;
  referenceTime?: string | number;
  flowRules?: BaziFlowRules & import('./shensha').BaziShenshaOptions;
  isMinor?: boolean;
  natalOnly?: boolean;
}): string {
  const { chart, question, explicitTopic, fortune, referenceTime } = params;
  const refIso = typeof referenceTime === 'number' && Number.isFinite(referenceTime)
    ? new Date(referenceTime).toISOString()
    : typeof referenceTime === 'string'
      ? referenceTime
      : undefined;
  const ts = typeof referenceTime === 'number' ? referenceTime : (refIso ? parseIsoTimestamp(refIso) : NaN);
  const refCivil = civilYmdFromIso(Number.isFinite(ts) ? new Date(ts).toISOString() : refIso, true);
  const isMinor = params.isMinor ?? resolveIsMinor({
    birth: chart.birthYear ? { year: chart.birthYear } : undefined,
    ref: refCivil,
    question,
  });
  const topics = resolveBaziFocusTopics(question, explicitTopic, isMinor);
  if (!topics.length) return '';

  // 年龄按民用日期，岁运窗口按指定的换年与交节口径。
  const anchor = Number.isFinite(ts) ? ts : fortune?.cycles[0]?.startTimestamp;
  const timing = anchor !== undefined
    ? { year: flowYearAtBeijingInstant(anchor, params.flowRules), rules: params.flowRules }
    : referenceTime;
  const { pillars, natalFacts, shensha, usefulGod, gender } = chart;
  const dayStem = pillars.day.gan;
  const dayBranch = pillars.day.zhi;
  const dayElement = pillars.day.stemElement;
  const dist = natalFacts.tenGodDistribution;

  const renderSingle = (focus: BaziFocusTopic, includeWin: boolean): string => {
    if (focus === 'ganqing') {
      const spouseGods = gender === 'female'
        ? ['正官', '七杀']
        : gender === 'male'
          ? ['正财', '偏财']
          : ['正财', '偏财', '正官', '七杀'];
      const spouseLabel = gender === 'female' ? '官杀夫星' : gender === 'male' ? '财星妻星' : '配偶星';
      const voidSpouseHits = pillarPositions
        .filter((pos) => {
          const p = pillars[pos];
          const hasSpouse = (pos !== 'day' && spouseGods.includes(p.tenGod))
            || p.hiddenStems.some((h) => spouseGods.includes(h.tenGod));
          return hasSpouse && isPillarVoid(pillars, shensha, pos);
        })
        .map((pos) => `${POS_SHORT(pos)}${pillars[pos].zhi}`);
      const spouseVoidNote = voidSpouseHits.length
        ? `配偶星落空亡(${voidSpouseHits.join('、')})`
        : hasAnyTenGod(dist, spouseGods) ? '配偶星坐实不空' : '配偶星未透藏';

      const genderNotes: string[] = [];
      if (gender === 'female') {
        const hasOfficer = hasAnyTenGod(dist, ['正官']);
        const hasKiller = hasAnyTenGod(dist, ['七杀']);
        if (hasOfficer && hasKiller) {
          const bothVis = isTenGodVisible(dist, ['正官']) && isTenGodVisible(dist, ['七杀']);
          genderNotes.push(`女命官杀混杂(${bothVis ? '明透' : '透藏并见'})`);
        }
      } else if (gender === 'male') {
        const strength = resolveStrengthTier(chart);
        const hasPeerVis = isTenGodVisible(dist, ['比肩', '劫财']);
        const hasWealth = hasAnyTenGod(dist, ['正财', '偏财']);
        if (hasPeerVis && (strength.tier === 'strong' || hasWealth || usefulGod.unfavorableWuxing.includes(dayElement))) {
          genderNotes.push(strength.tier === 'weak' ? '男命比劫助身仍防比劫夺财' : '男命比劫夺财风险');
        }
      }

      const palaceDiag: string[] = [];
      if (isPillarVoid(pillars, shensha, 'day')) palaceDiag.push(`夫妻宫「${dayBranch}」落空亡`);
      const hasDaySelfXing = natalFacts.relations.some((r) => r.positions.includes('day') && r.kind === 'xing' && r.subtype === '自刑')
        || pillarPositions.some((p) => p !== 'day' && getSanxingPairType(dayBranch, pillars[p].zhi) === '自刑');
      if (hasDaySelfXing) palaceDiag.push(`夫妻宫「${dayBranch}」见自刑`);

      const dayMainGod = pillars.day.hiddenStems[0]?.tenGod ?? '待核';
      const palaceRel = formatPillarRelations(natalFacts.relations, 'day');
      const stars = collectShenshaHits(shensha, ['桃花', '红鸾', '天喜', '孤辰', '寡宿']);
      const win = includeWin ? scanNextYearsWindow(dayStem, usefulGod, dayBranch, spouseGods, fortune, timing, undefined, pillars, undefined, 'ganqing') : '';
      const diagJoined = [spouseVoidNote, ...genderNotes, ...palaceDiag].join('｜');
      return [
        '【问事专轴聚焦·感情婚恋】',
        `${spouseLabel}：${summarizeTenGodPositions(dist, spouseGods)}；妻/夫宫(${dayBranch})${dayMainGod}·坐${pillars.day.selfLifeStage}(${palaceRel})｜${diagJoined}。`,
        `神煞：${stars}。${win}`,
      ].join('\n');
    }

    if (focus === 'caifu') {
      const wealthSummary = summarizeTenGodPositions(dist, ['正财', '偏财']);
      const outputSummary = summarizeTenGodPositions(dist, ['食神', '伤官']);
      const peerSummary = summarizeTenGodPositions(dist, ['比肩', '劫财']);
      const strength = resolveStrengthTier(chart);
      const hasWealth = hasAnyTenGod(dist, ['正财', '偏财']);
      const peerVis = isTenGodVisible(dist, ['比肩', '劫财']);
      const peerUnfav = usefulGod.unfavorableWuxing.includes(dayElement);
      const wealthCue = strength.tier === 'strong'
        ? (peerVis && (peerUnfav || isTenGodVisible(dist, ['劫财'])) ? '身强任财但比劫旺防夺财' : '身强任财')
        : strength.tier === 'weak'
          ? (hasWealth ? '身弱财多须印比助身' : '身弱待印比扶助方任财')
          : (peerVis && peerUnfav ? '比劫夺财宜防分利' : '身财趋衡顺用神取财');

      const expectedTreasury = WEALTH_TREASURY_BY_DAY_ELEMENT[dayElement] ?? [];
      const hitTreasuryPairs = pillarPositions
        .filter((p) => expectedTreasury.includes(pillars[p].zhi))
        .map((p) => {
          const zhi = pillars[p].zhi;
          const voidTag = isPillarVoid(pillars, shensha, p) ? '空亡' : '不空';
          const clashCnt = pillarPositions.filter((other) => {
            if (other === p) return false;
            if (branchesClash(zhi, pillars[other].zhi)) return true;
            const xt = getSanxingPairType(zhi, pillars[other].zhi);
            return Boolean(xt && xt !== '自刑');
          }).length;
          const openTag = clashCnt >= 2 ? '过冲损库' : clashCnt === 1 ? '原局已冲开' : '原局闭库';
          return { zhi, label: `${POS_SHORT(p)}${zhi}(${voidTag}·${openTag})` };
        });
      const treasuryNote = hitTreasuryPairs.length ? `财库${hitTreasuryPairs.map((x) => x.label).join('、')}` : '原局无财库';
      const win = includeWin
        ? scanNextYearsWindow(dayStem, usefulGod, pillars.month.zhi, ['正财', '偏财', '食神', '伤官'], fortune, timing, hitTreasuryPairs.map((x) => x.zhi), pillars, undefined, 'caifu')
        : '';
      return [
        '【问事专轴聚焦·财运积蓄】',
        `财星${wealthSummary}｜食伤${outputSummary}｜比劫${peerSummary}｜${wealthCue}｜${treasuryNote}。`,
        `用神${usefulGod.useful}(喜${usefulGod.favorableWuxing.join('、') || '调衡'})。${win}`,
      ].join('\n');
    }

    if (focus === 'shiye') {
      const officialSummary = summarizeTenGodPositions(dist, ['正官', '七杀']);
      const sealSummary = summarizeTenGodPositions(dist, ['正印', '偏印']);
      const hasOfficer = hasAnyTenGod(dist, ['正官']);
      const hasKiller = hasAnyTenGod(dist, ['七杀']);
      const hasSeal = hasAnyTenGod(dist, ['正印', '偏印']);
      const hasFood = hasAnyTenGod(dist, ['食神']);
      const hasHurt = hasAnyTenGod(dist, ['伤官']);
      const combos: string[] = [];
      if (hasOfficer && hasSeal) combos.push('官印相生');
      if (hasKiller && hasSeal) combos.push('杀印相生');
      if ((hasFood || hasHurt) && hasSeal) combos.push('食伤配印');
      if (hasHurt && hasOfficer) combos.push(hasSeal ? '伤官见官(有印化)' : '伤官见官');
      if (hasFood && hasKiller) combos.push('食神制杀');

      const officerEl = elementsFor(dayElement).officer;
      const officerTone = usefulGod.favorableWuxing.includes(officerEl)
        ? `官杀(${officerEl})属喜用五行`
        : usefulGod.unfavorableWuxing.includes(officerEl)
          ? `官杀(${officerEl})属忌神五行`
          : `官杀(${officerEl})属中性调衡`;
      const monthRel = formatPillarRelations(natalFacts.relations, 'month');
      const stars = collectShenshaHits(shensha, ['天乙贵人', '驿马', '将星', '国印贵人', '禄神']);
      const win = includeWin ? scanNextYearsWindow(dayStem, usefulGod, pillars.month.zhi, ['正官', '七杀', '正印'], fortune, timing, undefined, pillars, undefined, 'shiye') : '';
      return [
        '【问事专轴聚焦·事业仕途】',
        `官杀${officialSummary}｜印绶${sealSummary}｜月令(${pillars.month.zhi})${monthRel}｜组合：${combos.join('、') || '无显格配'}；${officerTone}。`,
        `神煞：${stars}。${win}`,
      ].join('\n');
    }

    if (focus === 'guaishen') {
      const counts = { 木: 0, 火: 0, 土: 0, 金: 0, 水: 0 } as Record<string, number>;
      for (const pos of pillarPositions) {
        const p = pillars[pos];
        counts[p.stemElement] = (counts[p.stemElement] ?? 0) + 1;
        counts[p.branchElement] = (counts[p.branchElement] ?? 0) + 1;
        for (const h of p.hiddenStems) {
          const el = stemElementOf(h.stem);
          counts[el] = (counts[el] ?? 0) + 0.5;
        }
      }
      const sorted = Object.entries(counts).sort((a, b) => b[1] - a[1]);
      const excess = sorted.filter(([, v]) => v >= 3.5).map(([el]) => `${el}(${ORGAN_BY_ELEMENT[el]})`);
      const weak = sorted.filter(([, v]) => v <= 0.5).map(([el]) => `${el}(${ORGAN_BY_ELEMENT[el]})`);
      const clashes = natalFacts.relations
        .filter((r) => r.kind === 'liuchong' || r.kind === 'xing' || r.kind === 'tiankediChong' || r.kind === 'fuyin' || r.kind === 'sameBranch')
        .slice(0, 4)
        .map((r) => `${r.positions.map(POS_SHORT).join('')}${r.name}`);
      const stars = collectShenshaHits(shensha, ['白虎', '羊刃', '血刃', '灾煞', '病符', '天医', '亡神', '劫煞']);
      const win = includeWin ? scanNextYearsWindow(dayStem, usefulGod, dayBranch, [], fortune, timing, undefined, pillars, undefined, 'guaishen') : '';
      return [
        '【问事专轴聚焦·健康调养】',
        `[传统五行取象参考，非医疗诊断] 偏旺：${excess.join('、') || '无明显过亢'}；偏弱/缺：${weak.join('、') || '五气皆备'}；冲刑：${clashes.join('、') || '无明显冲刑'}；神煞：${stars}。`,
        win || `调养主用${usefulGod.useful}，忌${usefulGod.unfavorableWuxing.join('、') || '偏颇'}过亢。`,
      ].join('\n');
    }

    if (focus === 'house') {
      const sealSummary = summarizeTenGodPositions(dist, ['正印', '偏印']);
      const expectedTreasury = WEALTH_TREASURY_BY_DAY_ELEMENT[dayElement] ?? [];
      const natalTreasuryPairs = pillarPositions
        .filter((p) => expectedTreasury.includes(pillars[p].zhi))
        .map((p) => ({ zhi: pillars[p].zhi, label: `${POS_SHORT(p)}${pillars[p].zhi}` }));
      const dayRel = formatPillarRelations(natalFacts.relations, 'day');
      const win = includeWin
        ? scanNextYearsWindow(dayStem, usefulGod, dayBranch, ['正印', '偏印', '正财', '偏财'], fortune, timing, natalTreasuryPairs.map((x) => x.zhi), pillars, undefined, 'house')
        : '';
      return [
        '【问事专轴聚焦·家宅置业】',
        `印星(证契房产)：${sealSummary}｜门户(${dayBranch}/${pillars.hour.zhi})日支${dayRel}｜财库：${natalTreasuryPairs.length ? natalTreasuryPairs.map((x) => x.label).join('、') : '原局无财库'}。`,
        `用神${usefulGod.useful}(喜${usefulGod.favorableWuxing.join('、') || '调衡'})。${win}`,
      ].join('\n');
    }

    if (focus === 'academic') {
      const sealSummary = summarizeTenGodPositions(dist, ['正印', '偏印']);
      const outputSummary = summarizeTenGodPositions(dist, ['食神', '伤官']);
      const stars = collectShenshaHits(shensha, ['文昌贵人', '学堂', '词馆', '华盖', '太极贵人']);
      const win = includeWin ? scanNextYearsWindow(dayStem, usefulGod, pillars.month.zhi, ['正印', '偏印', '食神', '正官'], fortune, timing, undefined, pillars, undefined, 'academic') : '';
      return [
        '【问事专轴聚焦·学业考运】',
        `印星(吸收)：${sealSummary}；食伤(输出)：${outputSummary}；考学神煞：${stars}。`,
        win || `主用${usefulGod.useful}（喜${usefulGod.favorableWuxing.join('、') || '调衡'}）。`,
      ].join('\n');
    }

    return renderExtendedBaziFocus(focus, { chart, fortune, referenceTime: timing, includeWin, rules: params.flowRules });
  };

  return topics.map((t, idx) => renderSingle(t, !params.natalOnly && idx === 0)).join('\n');
}
