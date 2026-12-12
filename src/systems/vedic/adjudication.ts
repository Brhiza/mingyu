import { parseQuestionContext, type QuestionTopic } from '../question-context';
import { civilYmdFromIso, resolveIsMinor } from '../minor-guard';
import { fillTemplate } from '../shared/declarative';
import { parseIsoTimestamp } from '../shared/fixed-offset-time';
import { normalizeDegrees, shortestArcDegrees as angularDistance } from '../astronomy/circle-math';
import { ascendantLongitude } from '../qizheng/positions';
import { GRAHA_DIGNITY_RULES, GRAHA_NAMES, RASHIS, type GrahaKey } from './constants';
import { evaluateLagnaFunctionalRoles } from './analysis';
import { MANGALIK_SEVERITY_LABELS, evaluateManglik } from './dosha';
import { evaluateD9DignityState, describeVedicGrahaRuleRole, buildVedicDashaAdjudication } from './dasha-adjudication';
import { buildVedicGocharaSection, type VedicChartData } from './gochara-adjudication';
import copy from './data/vedic-interpretation.json';

export {
  buildVedicDashaAdjudication,
  buildVedicGocharaSection,
  describeVedicGrahaRuleRole,
  evaluateD9DignityState,
  type VedicChartData,
};

export const DEEP_COMBUSTION_DEG = 3;
export const MILD_COMBUSTION_DEG = 5;

export interface VedicCombustionClassification {
  sep: number;
  isDeep: boolean;
  isMild: boolean;
  level: 'deep' | 'mild' | 'normal';
}

/** 统一判定行星相对太阳的燃烧角度与深/常/轻三档口径。 */
export function classifyVedicCombustion(planetLon: number, sunLon: number): VedicCombustionClassification {
  const sep = angularDistance(planetLon, sunLon);
  const isDeep = sep <= DEEP_COMBUSTION_DEG;
  const isMild = !isDeep && sep > MILD_COMBUSTION_DEG;
  return {
    sep,
    isDeep,
    isMild,
    level: isDeep ? 'deep' : isMild ? 'mild' : 'normal',
  };
}

const VEDIC_TOPIC_FOCUS: Record<string, { label: string; houses: readonly number[]; needD10: boolean }> = {
  relationship: { label: '感情婚恋', houses: [1, 5, 7, 11, 4, 8], needD10: false },
  marriage: { label: '感情婚恋', houses: [1, 5, 7, 11, 4, 8], needD10: false },
  wealth: { label: '财运积蓄', houses: [1, 2, 5, 9, 10, 11], needD10: false },
  career: { label: '事业仕途', houses: [1, 2, 6, 9, 10, 11], needD10: true },
  health: { label: '健康体质', houses: [1, 4, 6, 8, 12], needD10: false },
  academic: { label: '学业深造', houses: [1, 4, 5, 9, 10], needD10: true },
  study: { label: '学业深造', houses: [1, 4, 5, 9, 10], needD10: true },
  house: { label: '置业田宅', houses: [1, 4, 2, 10], needD10: false },
  travel: { label: '出行远途', houses: [1, 3, 9, 12], needD10: false },
  lost: { label: '失物寻觅', houses: [1, 2, 4, 11], needD10: false },
  litigation: { label: '词讼博弈', houses: [1, 6, 7, 8, 12], needD10: false },
  family: { label: '家宅六亲', houses: [1, 2, 4, 5, 9], needD10: false },
  social: { label: '人际贵人', houses: [1, 3, 7, 11], needD10: false },
  decision: { label: '抉择动向', houses: [1, 5, 9, 10], needD10: false },
  life: { label: '全盘综合', houses: [1, 4, 5, 7, 9, 10, 11], needD10: false },
};

/** 结合主题选项与提问关键词解析印占焦点宫位与分盘展开层级。 */
export function resolveVedicFocus(data: VedicChartData, question: string, topic?: string, isDetailed = false) {
  const refIso = data.gochara?.referenceTime ?? data.dashas?.active?.targetUtcDateTime;
  const isMinor = resolveIsMinor({
    births: [data.input?.birth, (data.input as { birth2?: typeof data.input.birth } | undefined)?.birth2],
    ref: civilYmdFromIso(refIso, true),
    question,
  });
  const parsedQ = parseQuestionContext(question);
  const rawFocusTopic: string = topic && topic !== 'life'
    ? topic
    : ({
        ganqing: 'relationship',
        caifu: 'wealth',
        shiye: 'career',
        guaishen: 'health',
        academic: 'academic',
        house: 'house',
        travel: 'travel',
        lost: 'lost',
        litigation: 'litigation',
        family: 'family',
        social: 'social',
        decision: 'decision',
      } as Partial<Record<QuestionTopic, string>>)[parsedQ.inferredTopic] ?? 'life';
  const effectiveFocusTopic = isMinor && (rawFocusTopic === 'relationship' || rawFocusTopic === 'marriage')
    ? 'social'
    : rawFocusTopic;
  const hasRelCue = !isMinor && /(?:合作|合伙|伴侣|配偶|婚恋|婚姻|亲密|感情)/u.test(question);
  const hasWealthCue = /(?:财务|资金|财|收益|分红|营收|资产|投入|回报)/u.test(question);
  const hasExplicitCareerWords = /(?:升职|求职|职称|仕途|考公|换工作|跳槽|晋升|官禄|职位|职业)/u.test(question);
  const isPartnershipWealthRel = hasRelCue && hasWealthCue && !hasExplicitCareerWords && effectiveFocusTopic === 'career';
  const MINOR_SOCIAL_CFG = { label: '同伴人际', houses: [1, 4, 5, 9, 11] as const, needD10: false };
  const focusCfg = isPartnershipWealthRel
    ? { label: '合作财务与亲密关系', houses: [1, 2, 5, 7, 8, 9, 10, 11] as const, needD10: false }
    : isMinor && (rawFocusTopic === 'relationship' || rawFocusTopic === 'marriage')
      ? MINOR_SOCIAL_CFG
      : (VEDIC_TOPIC_FOCUS[effectiveFocusTopic] ?? VEDIC_TOPIC_FOCUS.life);
  const needD10 = isDetailed || focusCfg.needD10;
  const focusHouseSet = new Set([
    ...focusCfg.houses,
    ...(!isMinor && (data.synastry || hasRelCue) ? [1, 7, 8, 11] : isMinor && data.synastry ? [1, 4, 5, 11] : []),
    ...(hasWealthCue ? [2, 8, 11] : []),
    ...(data.synastry ? [12] : []),
  ]);
  const focusDisplayLabel = isPartnershipWealthRel
    ? '合作财务与亲密关系'
    : hasRelCue && hasWealthCue ? `${focusCfg.label}+合作财务/亲密` : focusCfg.label;
  return { effectiveFocusTopic, hasRelCue, focusCfg, needD10, focusHouseSet, focusDisplayLabel, isMinor };
}

/** 评估上升点处于 Rashi Sandhi 交界时的换座风险与火星煞变化。 */
export function evaluateVedicSandhiNotice(data: VedicChartData): string {
  if (data.lagna.signDeg >= 1 && data.lagna.signDeg <= 29) return '';
  const isStart = data.lagna.signDeg < 1;
  const marginDeg = isStart ? data.lagna.signDeg : 30 - data.lagna.signDeg;
  const birthTs = parseIsoTimestamp(data.basis.utcDateTime);
  let approxMins = Math.max(1, Math.round(marginDeg * 4));
  if (Number.isFinite(birthTs)) {
    const { latitude: lat, longitude: lon } = data.basis.coordinates;
    const asc0 = ascendantLongitude(birthTs, lat, lon);
    const asc10 = ascendantLongitude(birthTs + 600_000, lat, lon);
    const dAsc10 = ((asc10 - asc0 + 360) % 360);
    if (dAsc10 > 0.1 && dAsc10 < 20) {
      approxMins = Math.max(1, Math.round(marginDeg / (dAsc10 / 10)));
    }
  }
  const adjIdx = (data.lagna.signIndex + (isStart ? 11 : 1)) % 12;
  const adjSign = RASHIS[adjIdx].zhCN;
  const adjManglik = evaluateManglik(data.grahas, adjIdx, true);
  let manglikShift = '';
  if (adjManglik.effectiveSeverity !== data.doshas.manglik.effectiveSeverity) {
    if (data.doshas.manglik.effectiveSeverity === 'none' && adjManglik.hits.length) {
      const lagnaHit = adjManglik.hits.find((h) => h.from === 'lagna') ?? adjManglik.hits[0]!;
      manglikShift = `（换座后由无转为触发：火星落上升第${lagnaHit.house}宫，原始${MANGALIK_SEVERITY_LABELS[adjManglik.rawSeverity]}、经解救为${MANGALIK_SEVERITY_LABELS[adjManglik.effectiveSeverity]}）`;
    } else if (adjManglik.effectiveSeverity === 'none') {
      manglikShift = '（换座后火星煞解除）';
    } else {
      manglikShift = `（换座后火星煞变为${MANGALIK_SEVERITY_LABELS[adjManglik.effectiveSeverity]}）`;
    }
  }
  const h1Planets = Object.values(data.grahas).filter((g) => g.houseD1 === 1).map((g) => g.zhName);
  const d9AdjIdx = (data.lagna.d9SignIndex + (isStart ? 11 : 1)) % 12;
  const shiftText = h1Planets.length
    ? `；原1宫(${h1Planets.join('/')})将退入${isStart ? '2' : '12'}宫、既有格局及D9上升(${data.lagna.d9SignZh}→${RASHIS[d9AdjIdx].zhCN})均须重算`
    : '';
  return `（⚠️上升处${isStart ? '初度' : '末度'}Rashi Sandhi，距${adjSign}界仅${marginDeg.toFixed(2)}°/约${approxMins}分钟；若跨座换上升将改换${adjSign}盘及全盘宫主${manglikShift}${shiftText}）`;
}

export function computeVedicLunarPhase(data: VedicChartData) {
  const sunLonAbs = data.grahas.sun.signIndex * 30 + data.grahas.sun.signDeg;
  const moonLonAbs = data.grahas.moon.signIndex * 30 + data.grahas.moon.signDeg;
  const moonSunElong = normalizeDegrees(moonLonAbs - sunLonAbs);
  const lunarWaxing = moonSunElong > 0 && moonSunElong <= 180;
  const tithiNum = Math.floor(moonSunElong / 12) + 1;
  const pakshaDay = ((tithiNum - 1) % 15) + 1;
  const pakshaLabel = lunarWaxing ? '白半月(盈月·Shukla)' : '黑半月(亏月·Krishna)';
  return { sunLonAbs, moonSunElong, lunarWaxing, tithiNum, pakshaDay, pakshaLabel };
}

export function buildVedicD9ShiftTags(grahas: VedicChartData['grahas']): string[] {
  return Object.values(grahas).flatMap((g) => {
    if (g.key === 'rahu' || g.key === 'ketu') return [];
    const d9State = evaluateD9DignityState(g);
    if (g.dignityState === 'debilitated' && (d9State === '入庙' || d9State === '曜升')) {
      return [`${g.zhName}（D1落陷→D9${d9State}解救）`];
    }
    if (g.dignityState === 'debilitated' && d9State === '友') {
      return [`${g.zhName}（D1落陷→D9${g.d9SignZh}友宫脱陷回温）`];
    }
    if (g.dignityState === 'debilitated' && d9State === '平') {
      return [`${g.zhName}（D1落陷→D9${g.d9SignZh}脱陷恢复）`];
    }
    if ((g.dignityState === 'neutral' || !g.dignityState) && (d9State === '入庙' || d9State === '曜升')) {
      return [`${g.zhName}（D1${g.dignityZh || '平'}→D9${d9State}增势）`];
    }
    if ((g.dignityState === 'own' || g.dignityState === 'moolatrikona' || g.dignityState === 'exalted') && d9State === '落陷') {
      return [`${g.zhName}（D1庙旺→D9落陷减力）`];
    }
    if ((g.dignityState === 'neutral' || !g.dignityState) && d9State === '落陷') {
      return [`${g.zhName}（D1${g.dignityZh || '平'}→D9落陷减力）`];
    }
    if ((g.dignityState === 'neutral' || g.dignityState === 'own' || g.dignityState === 'moolatrikona' || g.dignityState === 'exalted' || !g.dignityState) && d9State === '敌') {
      return [`${g.zhName}（D1${g.dignityZh || '平'}→D9${g.d9SignZh}敌宫转弱）`];
    }
    return [];
  });
}

/** 统一计算本盘障碍主星(Badhakesh)与四正吉星主煞(Kendradhipati Dosha)。 */
export function findVedicAxisDoshas(lagnaSignIndex: number, _houses?: VedicChartData['houses'], roles = evaluateLagnaFunctionalRoles(lagnaSignIndex)) {
  const badhakaHouse = roles.badhakaHouse;
  const badhakaLord = GRAHA_NAMES[roles.badhakaLord].zh;
  const kendradhipatiLords = roles.kendradhipatiLords.map((k) => GRAHA_NAMES[k].zh);
  return { badhakaHouse, badhakaLord, kendradhipatiLords, kendradhipatiSet: new Set(kendradhipatiLords), roles };
}

export function buildVedicYogasAndCounterevidence(data: VedicChartData, lunarWaxing: boolean, sunLonAbs: number) {
  const { badhakaHouse, badhakaLord, kendradhipatiLords, kendradhipatiSet, roles } = findVedicAxisDoshas(
    data.lagna.signIndex,
    data.houses,
    data.lagnaFunctionalRoles,
  );
  const activeYogas = data.yogas.verifiedList
    .filter((y) => y.present || y.status === 'suppressed' || y.status === 'weakened'
      || (y.id === 'gajakesari' && y.counterevidence.some((c) => c.code === 'no_benefic_support')))
    .map((y) => {
      const extraNotes: string[] = [];
      if (y.id.startsWith('mahapurusha_') && y.present) {
        const yogaPlanets = [...new Set(y.triggers.flatMap((t) => t.planets))];
        for (const pk of yogaPlanets) {
          const pz = GRAHA_NAMES[pk].zh;
          if (badhakaLord === pz) extraNotes.push(`${pz}兼任本盘障碍主(Badhakesh)`);
          if (kendradhipatiSet.has(pz)) extraNotes.push(`${pz}兼犯四正吉星主煞(Kendradhipati Dosha)`);
        }
      }
      const notes = [...y.counterevidence.map((item) => item.text), ...extraNotes].join('、');
      const cleanName = y.cancelled ? y.zhName.replace(/（已破格）$/u, '') : y.zhName;
      if (y.id === 'gajakesari' && !y.present && y.counterevidence.some((c) => c.code === 'no_benefic_support')) {
        const waningMoonNote = !lunarWaxing && (data.grahas.moon.dignityState === 'own' || data.grahas.moon.dignityState === 'exalted')
          ? '；注：月亮虽居庙旺位惟黑半月亏月失自然吉性'
          : '';
        return `- ${cleanName}〔条件性象狮格〕：${y.evidence}（宽口径月木同宫/四正成象狮格；严口径因${notes || (lunarWaxing ? '月虽盈满但木星缺吉曜照援' : '亏月且木星缺吉曜照援')}${waningMoonNote}仅作条件参考）`;
      }
      const hasMajorAffliction = !y.cancelled && y.counterevidence.some((c) =>
        c.code === 'combustion'
        || c.code === 'deep_combustion'
        || c.code === 'debilitation'
        || c.code === 'node_conjunction'
        || /深度日灼|受日灼|轻度日光|落陷|逆行|罗睺|计都/u.test(c.text));
      const baseTag = y.cancelled ? '已破格' : !y.present && y.status === 'weakened' ? '条件性证据' : y.type + (y.status === 'suppressed' ? '格受压制' : '');
      return `- ${cleanName}〔${baseTag}${hasMajorAffliction ? '·受克减力' : ''}〕：${y.evidence}${notes ? `｜反证 ${notes}` : ''}`;
    })
    .join('\n');

  const funcBeneficsZh = roles.functionalBenefics.map((k) => GRAHA_NAMES[k].zh).join('、');
  const marakaZh = roles.marakaLords.map((k) => GRAHA_NAMES[k].zh).join('、');
  const axisDoshaNote = `功能吉星：${funcBeneficsZh}；死穴主(Maraka)：${marakaZh}；障碍主星(Badhakesh)：第${badhakaHouse}宫主${badhakaLord ?? '—'}${kendradhipatiLords.length ? `；四正吉星主煞(Kendradhipati Dosha)：${kendradhipatiLords.join('、')}` : ''}`;
  const yogakarakaPrompt = `${fillTemplate(
    data.yogakarakas.planetsZh.length ? copy.yogakarakaPrompt : copy.noYogakaraka,
    { sign: data.lagna.signZh, planets: data.yogakarakas.planetsZh.join('、') },
  )} ${axisDoshaNote}。`;

  const combustFindings = Object.values(data.grahas)
    .filter((g) => g.isCombust && g.key !== 'sun')
    .map((g) => {
      const { sep, isDeep, isMild } = classifyVedicCombustion(g.signIndex * 30 + g.signDeg, sunLonAbs);
      const cLabel = isDeep ? '深度日灼' : isMild ? '轻度日光(>5°·不按严重灼伤论)' : '日灼';
      return `${g.zhName}(D1第${g.houseD1}宫·距日${sep.toFixed(1)}°${cLabel})`;
    });
  const rahuHouseD1 = data.grahas.rahu.houseD1;
  const ketuHouseD1 = data.grahas.ketu.houseD1;
  const rahuPartners = Object.values(data.grahas).filter((g) => g.key !== 'rahu' && g.key !== 'ketu' && g.houseD1 === rahuHouseD1).map((g) => g.zhName);
  const ketuPartners = Object.values(data.grahas).filter((g) => g.key !== 'rahu' && g.key !== 'ketu' && g.houseD1 === ketuHouseD1).map((g) => g.zhName);
  const nodeConjFindings = [
    ...(rahuPartners.length ? [`${rahuPartners.join('/')}(D1第${rahuHouseD1}宫合罗睺)`] : []),
    ...(ketuPartners.length ? [`${ketuPartners.join('/')}(D1第${ketuHouseD1}宫合计都)`] : []),
  ];
  const maleficDrishtiFindings = data.drishtiNetwork
    .flatMap((edge) => {
      if (!['saturn', 'mars', 'rahu', 'ketu'].includes(edge.from)) return [];
      const meaningfulTargets = edge.targetsInHouse.filter((k) =>
        !((edge.from === 'rahu' && k === 'ketu') || (edge.from === 'ketu' && k === 'rahu')));
      if (!meaningfulTargets.length || !(edge.toHouse === 1 || meaningfulTargets.length >= 2)) return [];
      const extTag = (edge.from === 'rahu' || edge.from === 'ketu') && (edge.aspectOrder === 5 || edge.aspectOrder === 9)
        ? '·罗计5/9眼属拓展派'
        : '';
      return [`${edge.fromZh}(第${edge.fromHouse}宫${edge.aspectOrder}位眼照第${edge.toHouse}宫${meaningfulTargets.map((k) => GRAHA_NAMES[k]?.zh ?? k).join('/')}${extTag})`];
    });
  const afflictionCounterLine = combustFindings.length || nodeConjFindings.length || maleficDrishtiFindings.length
    ? `- 关键受克反证：${[...combustFindings, ...nodeConjFindings, ...maleficDrishtiFindings].join('；')}。`
    : '';

  return { activeYogas, afflictionCounterLine, yogakarakaPrompt };
}

export function buildVedicD9SeventhLine(data: VedicChartData): string {
  const d9SeventhSignIdx = (data.lagna.d9SignIndex + 6) % 12;
  const d9SeventhSignZh = RASHIS[d9SeventhSignIdx].zhCN;
  const d9SeventhLordKey = RASHIS[d9SeventhSignIdx].lord;
  const d9SeventhLord = data.grahas[d9SeventhLordKey];
  const d9SeventhOccupants = Object.values(data.grahas)
    .filter((g) => g.d9House === 7)
    .map((g) => `${g.zhName}(${evaluateD9DignityState(g)})`);
  const d9SeventhConj = Object.values(data.grahas)
    .filter((g) => g.key !== d9SeventhLord.key && g.d9SignIndex === d9SeventhLord.d9SignIndex)
    .map((g) => g.zhName);
  const D9_DRISHTI: Partial<Record<GrahaKey, number[]>> = { mars: [4, 7, 8], jupiter: [5, 7, 9], saturn: [3, 7, 10] };
  const d9AspToSeventh = (Object.values(data.grahas) as Array<(typeof data.grahas)[GrahaKey]>).flatMap((g) => {
    if (g.d9House === 7 || g.key === 'rahu' || g.key === 'ketu') return [];
    const offsets = D9_DRISHTI[g.key as GrahaKey] ?? [7];
    const hitOffset = offsets.find((off) => ((g.d9SignIndex + off - 1) % 12) === d9SeventhSignIdx);
    if (!hitOffset) return [];
    const roleTag = g.key === d9SeventhLordKey ? '·主回护' : '';
    return [`${g.zhName}(D9第${g.d9House}宫${hitOffset}位眼${roleTag})`];
  });
  return `- 九分盘第7宫（${d9SeventhSignZh}）：宫内星 ${d9SeventhOccupants.join('、') || '空宫'}；第7宫主${d9SeventhLord.zhName}落D9第${d9SeventhLord.d9House}宫${d9SeventhLord.d9SignZh}（${evaluateD9DignityState(d9SeventhLord)}${d9SeventhConj.length ? `·兼D9同宫会${d9SeventhConj.join('、')}` : ''}）${d9AspToSeventh.length ? `；D9照临：${d9AspToSeventh.join('、')}` : ''}。`;
}
