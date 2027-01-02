import { comparisonText } from '../shared/comparison-text';
import { isGenericOverviewOnly, parseQuestionContext, stripNegatedClauses, type QuestionTopic } from '../question-context';
import { resolveNatalMinor } from '../shared/natal-age';
import type { LagnaFunctionalRoles } from './analysis';
import { GRAHA_DIGNITY_RULES, GRAHA_NAMES, RASHIS, type GrahaKey } from './constants';
import { evaluateD9DignityState } from './dasha-adjudication';
import { MANGALIK_SEVERITY_LABELS } from './dosha';
import type { VedicChartData } from './gochara-adjudication';

export type VedicFocusTopic = Exclude<QuestionTopic, 'general'>;

interface VedicTopicConfig {
  label: string;
  houses: readonly number[];
  karakas: readonly GrahaKey[];
  needD10?: boolean;
  needD9?: boolean;
  vargaKey?: 'd4' | 'd7' | 'd12' | 'd24';
}

const TOPIC_CONFIGS: Record<VedicFocusTopic, VedicTopicConfig> = {
  shiye: { label: '事业仕途', houses: [10, 6, 2], karakas: ['sun', 'saturn'], needD10: true },
  caifu: { label: '财运积蓄', houses: [2, 11, 5, 9], karakas: ['jupiter', 'mercury', 'venus'] },
  ganqing: { label: '感情婚恋', houses: [7, 5, 2], karakas: ['venus', 'jupiter'], needD9: true },
  academic: { label: '学业深造', houses: [4, 5, 9], karakas: ['mercury', 'jupiter'], needD9: true, vargaKey: 'd24' },
  house: { label: '置业田宅', houses: [4], karakas: ['mars', 'moon'], vargaKey: 'd4' },
  guaishen: { label: '体质参考', houses: [1, 6, 8], karakas: ['sun', 'moon', 'mars', 'saturn'] },
  travel: { label: '出行远途', houses: [3, 9, 12], karakas: ['moon', 'mars', 'mercury'] },
  lost: { label: '失物寻觅', houses: [2, 4, 11], karakas: ['moon', 'mercury'] },
  litigation: { label: '词讼博弈', houses: [6, 7, 8, 12], karakas: ['mars', 'saturn', 'rahu', 'ketu'] },
  family: { label: '家宅六亲', houses: [2, 4, 5, 9], karakas: ['sun', 'moon', 'jupiter', 'mars'], vargaKey: 'd12' },
  social: { label: '人际贵人', houses: [3, 7, 11], karakas: ['mercury', 'venus', 'jupiter'] },
  decision: { label: '抉择动向', houses: [1, 5, 9, 10], karakas: ['sun', 'moon', 'jupiter'] },
};

const ELEMENT_DIRECTION: Record<'火' | '土' | '风' | '水', string> = {
  火: '正东',
  土: '正南',
  风: '正西',
  水: '正北',
};

const LITIGATION_RE = /(?:官司|词讼|诉讼|仲裁|打官司|维权|法院|律师|起诉|传票|立案|合同违约|纠纷|赔偿)/u;
const LOST_RE = /(?:失物|遗失|寻物|丢了|弄丢|找回|找不到|走失)/u;
const HOUSE_RE = /(?:置业|买房|卖房|租房|装修|乔迁|搬家|房产|不动产|房子|住宅|家宅|购房|房屋)/u;
const TRAVEL_RE = /(?:出行|远行|出国|签证|航班|旅游|旅行|出差|外派)/u;
const FAMILY_RE = /(?:家人|家庭|父母|长辈|子女|孩子|亲子|育儿|备孕|怀孕|婆媳|孝养|亲戚)/u;
const SOCIAL_RE = /(?:人际|贵人|朋友|闺蜜|人脉|社交|口碑|小人|团队关系|是非)/u;
const DECISION_RE = /(?:抉择|取舍|二选一|去还是留|怎么选|选哪个|做决定|换赛道|要不要)/u;
const CAREER_ACTION_RE = /(?:升职|跳槽|求职|面试|创业|签单|晋升|裁员|转行|业绩|项目|签约|合同|offer|工作|事业|业务|老板|职位|调岗)/u;
const SYNASTRY_NEGATED_MARRIAGE_RE = /(?:不看|不算|别看|不要|不想看|不想算|不问|别问|非)[^，。；！？,\n]{0,16}(?:婚恋|合婚|婚姻|感情|伴侣|桃花)/u;

export function detectVedicMinor(data: VedicChartData, rawQuestion: string): boolean {
  const refIso = data.gochara?.referenceTime ?? data.dashas?.active?.targetUtcDateTime;
  const parsedQ = parseQuestionContext(rawQuestion);
  const b1 = data.input?.birth ?? ((data as { birthYear?: number }).birthYear !== undefined
    ? { year: (data as { birthYear?: number }).birthYear! }
    : parsedQ.birthYear !== undefined ? { year: parsedQ.birthYear } : undefined);
  const b2 = data.input?.birth2;
  return resolveNatalMinor([b1, b2], refIso, rawQuestion);
}

function resolvePrimaryVedicTopic(
  parsed: ReturnType<typeof parseQuestionContext>,
  semantic: string,
): VedicFocusTopic | null {
  if (LITIGATION_RE.test(semantic)) return 'litigation';
  if (LOST_RE.test(semantic)) return 'lost';
  if (parsed.inferredTopic !== 'general') {
    if (parsed.inferredTopic === 'shiye') {
      if (SOCIAL_RE.test(semantic) && !CAREER_ACTION_RE.test(semantic)) {
        return 'social';
      }
      if (HOUSE_RE.test(semantic) && !CAREER_ACTION_RE.test(semantic)) {
        return 'house';
      }
    }
    return parsed.inferredTopic;
  }
  if (HOUSE_RE.test(semantic)) return 'house';
  if (TRAVEL_RE.test(semantic)) return 'travel';
  if (FAMILY_RE.test(semantic)) return 'family';
  if (SOCIAL_RE.test(semantic)) return 'social';
  if (DECISION_RE.test(semantic)) return 'decision';
  return null;
}

export function resolveVedicTopicKeys(question: string): VedicFocusTopic[] {
  const parsed = parseQuestionContext(question);
  const clean = parsed.cleanQuestion;
  if (!clean || isGenericOverviewOnly(clean)) return [];
  const semantic = stripNegatedClauses(clean);
  if (!semantic.trim()) return [];
  const primary = resolvePrimaryVedicTopic(parsed, semantic);
  if (!primary) return [];
  const topics: VedicFocusTopic[] = [primary];
  for (const cand of parsed.allTopics ?? []) {
    if (cand === 'general') continue;
    let mapped: VedicFocusTopic = cand;
    if (mapped === 'shiye') {
      if (SOCIAL_RE.test(semantic) && !CAREER_ACTION_RE.test(semantic)) mapped = 'social';
      else if (HOUSE_RE.test(semantic) && !CAREER_ACTION_RE.test(semantic)) mapped = 'house';
    }
    if (!topics.includes(mapped)) topics.push(mapped);
  }
  return topics;
}

function describeFunctionalRole(key: GrahaKey, roles: LagnaFunctionalRoles): string {
  if (key === 'rahu' || key === 'ketu') return '影星';
  const tags: string[] = [];
  if (roles.yogakarakas.includes(key)) tags.push('瑜伽吉星(Yogakaraka)');
  if (roles.lagnaLord === key) tags.push('命主');
  if (roles.functionalBenefics.includes(key) && !roles.yogakarakas.includes(key)) tags.push('功能吉星');
  if (roles.dusthanaLords.includes(key)) tags.push('6/8/12凶宫主');
  if (roles.marakaLords.includes(key)) tags.push('死穴主(Maraka)');
  if (roles.badhakaLord === key) tags.push('障碍主(Badhakesh)');
  if (roles.kendradhipatiLords.includes(key)) tags.push('四正吉主煞');
  if (roles.functionalMalefics.includes(key)) tags.push('功能凶星');
  return tags.length ? [...new Set(tags)].join('·') : '中平宫主';
}

function shadbalaTag(data: VedicChartData, key: GrahaKey): string {
  if (key === 'rahu' || key === 'ketu') return '影星';
  const entry = data.shadbala.ranking.find((r) => r.key === key);
  if (!entry) return '六力未详';
  return `六力${comparisonText(entry.totalVirupas, 0, entry.minimumVirupas)}/${entry.minimumVirupas}${entry.meetsMinimum ? '达标' : '未达标'}`;
}

function grahaAspectOffsets(key: GrahaKey): readonly number[] {
  return [1, 7, ...GRAHA_DIGNITY_RULES[key].specialAspects];
}

function grahaTouchesHouses(fromHouse: number, key: GrahaKey, targetHouses: readonly number[]): number[] {
  const hit = new Set<number>();
  for (const offset of grahaAspectOffsets(key)) {
    const h = ((fromHouse + offset - 2) % 12) + 1;
    if (targetHouses.includes(h)) hit.add(h);
  }
  return [...hit].sort((a, b) => a - b);
}

function formatLordEntry(data: VedicChartData, houseNum: number, cfg: VedicTopicConfig): string {
  const house = data.houses[houseNum - 1];
  if (!house) return '';
  const lord = data.grahas[house.lord];
  const role = describeFunctionalRole(house.lord, data.lagnaFunctionalRoles);
  const vargTag = lord.isVargottama ? '·Vargottama' : '';
  const combTag = lord.isCombust ? '·日灼' : '';
  const retroTag = lord.retrograde ? '·逆行' : '';
  const vargaChart = cfg.vargaKey && houseNum === cfg.houses[0] ? data.vargas?.[cfg.vargaKey] : undefined;
  const vargaExtra = vargaChart ? `·${cfg.vargaKey!.toUpperCase()}第${vargaChart.grahas[house.lord].house}宫${vargaChart.grahas[house.lord].signZh}` : '';
  const vargaTag = cfg.needD10 && houseNum === cfg.houses[0]
    ? `·D10第${lord.d10House}宫${lord.d10SignZh}`
    : cfg.needD9 && houseNum === cfg.houses[0]
      ? `·D9第${lord.d9House}宫${lord.d9SignZh}(${evaluateD9DignityState(lord)})${vargaExtra}`
      : vargaExtra;
  return `${houseNum}宫(${house.signZh})主${house.lordZh}[${role}]飞第${house.lordHouseD1}宫${lord.signZh}(${lord.dignityZh}${retroTag}${combTag}${vargTag}${vargaTag}·${shadbalaTag(data, house.lord)})`;
}

function buildKarakasAndVargaSummary(data: VedicChartData, topic: VedicFocusTopic, cfg: VedicTopicConfig): string {
  const karakaSummary = cfg.karakas.map((k) => {
    const g = data.grahas[k];
    const vTag = g.isVargottama ? '·Vargottama' : '';
    const d9s = cfg.needD9 ? `·D9${g.d9SignZh}(${evaluateD9DignityState(g)})` : '';
    const d10s = cfg.needD10 ? `·D10第${g.d10House}宫${g.d10SignZh}` : '';
    const vChart = cfg.vargaKey ? data.vargas?.[cfg.vargaKey] : undefined;
    const higherV = vChart ? `·${cfg.vargaKey!.toUpperCase()}第${vChart.grahas[k].house}宫${vChart.grahas[k].signZh}` : '';
    return `${g.zhName}第${g.houseD1}宫(${g.dignityZh}${vTag}·${shadbalaTag(data, k)}${d9s}${d10s}${higherV})`;
  }).join('；');

  if (topic === 'shiye') {
    const tl = data.dashamsha.tenthLord;
    return `主征星：${karakaSummary}；D10第十宫主${tl.nameZh}落D10第${tl.d10House}宫${tl.d10SignZh}。`;
  }
  if (topic === 'ganqing') {
    const d9SeventhIdx = (data.lagna.d9SignIndex + 6) % 12;
    const d9SeventhLordKey = RASHIS[d9SeventhIdx].lord;
    const d9Lord = data.grahas[d9SeventhLordKey];
    const manglikLabel = MANGALIK_SEVERITY_LABELS[data.doshas.manglik.effectiveSeverity];
    return `主征星：${karakaSummary}；D9第7宫(${RASHIS[d9SeventhIdx].zhCN})主${d9Lord.zhName}落D9第${d9Lord.d9House}宫${d9Lord.d9SignZh}(${evaluateD9DignityState(d9Lord)})；火星煞：${manglikLabel}。`;
  }
  if (topic === 'caifu') {
    const dhanaHits = data.yogas.verifiedList
      .filter((y) => y.present && (/dhana|财/iu.test(y.id) || /财/u.test(y.zhName)))
      .map((y) => y.zhName);
    const wealthHouses = new Set([2, 11, 5, 9]);
    const linked = ([2, 11, 5, 9] as const)
      .filter((h) => wealthHouses.has(data.houses[h - 1]!.lordHouseD1))
      .map((h) => `${h}宫主→${data.houses[h - 1]!.lordHouseD1}宫`);
    const dhanaText = dhanaHits.length
      ? `Dhana关联：已成${dhanaHits.join('、')}`
      : linked.length
        ? `Dhana关联：财富宫主互落(${linked.join('·')})`
        : 'Dhana关联：2/11/5/9宫主各自落宫待运引动';
    return `主征星：${karakaSummary}；${dhanaText}。`;
  }
  if (topic === 'guaishen') {
    return `主征星（传统体质倾向参考·非医疗诊断）：${karakaSummary}。`;
  }
  if (topic === 'lost') {
    const h2 = data.houses[1]!;
    const h2Lord = data.grahas[h2.lord];
    const dir = ELEMENT_DIRECTION[RASHIS[h2Lord.signIndex].element];
    return `主征星：${karakaSummary}；2宫主${h2.lordZh}落${h2Lord.signZh}第${h2.lordHouseD1}宫（方位参考${dir}·${shadbalaTag(data, h2.lord)}）。`;
  }
  if (topic === 'litigation') {
    const sixth = data.houses[5]!;
    const lagnaLordKey = data.lagnaFunctionalRoles.lagnaLord;
    const h6Rank = data.shadbala.ranking.find((r) => r.key === sixth.lord)?.totalVirupas ?? 0;
    const h1Rank = data.shadbala.ranking.find((r) => r.key === lagnaLordKey)?.totalVirupas ?? 0;
    const self = `命主${GRAHA_NAMES[lagnaLordKey].zh}(${comparisonText(h1Rank, 0, h6Rank)}v)`;
    const opponent = `6宫主${sixth.lordZh}(${comparisonText(h6Rank, 0, h1Rank)}v)`;
    const balance = h1Rank >= h6Rank ? `${self}≥${opponent}` : `${opponent}>${self}`;
    const checkTargets = [1, 10, 11];
    const pressures = (['mars', 'saturn', 'rahu', 'ketu'] as const)
      .map((k) => {
        const hits = grahaTouchesHouses(data.grahas[k].houseD1, k, checkTargets);
        return hits.length ? `${GRAHA_NAMES[k].zh}照${hits.join('/')}宫` : '';
      })
      .filter(Boolean);
    return `主征星：${karakaSummary}；制衡：${balance}${pressures.length ? `（${pressures.join('、')}）` : ''}。`;
  }
  if (topic === 'decision') {
    const lagnaKey = data.lagnaFunctionalRoles.lagnaLord;
    const lagnaG = data.grahas[lagnaKey];
    const active = data.dashas.active;
    if (active) {
      const mKey = active.vimshottari.mahaKey;
      const aKey = active.vimshottari.antarKey;
      const mRel = ((data.grahas[mKey].houseD1 - lagnaG.houseD1 + 12) % 12) + 1;
      const aRel = ((data.grahas[aKey].houseD1 - lagnaG.houseD1 + 12) % 12) + 1;
      return `命主${lagnaG.zhName}(第${lagnaG.houseD1}宫·${shadbalaTag(data, lagnaKey)})相对时令运主：大运${active.vimshottari.maha}(距命主${mRel}位)、小运${active.vimshottari.antar}(距命主${aRel}位)；主征星：${karakaSummary}。`;
    }
  }
  return `主征星：${karakaSummary}。`;
}

function buildDashaAndGocharaLine(data: VedicChartData, cfg: VedicTopicConfig): string {
  const active = data.dashas.active;
  const targetSet = new Set(cfg.houses);
  const describeLordLink = (key: GrahaKey, label: string) => {
    const g = data.grahas[key];
    const ruled = data.houses.filter((h) => h.lord === key && targetSet.has(h.house)).map((h) => h.house);
    const touches = grahaTouchesHouses(g.houseD1, key, cfg.houses);
    const links = [
      ruled.length ? `掌${ruled.join('/')}宫` : '',
      touches.length ? `涉照${touches.join('/')}宫` : '',
    ].filter(Boolean);
    return `${label}${g.zhName}(${shadbalaTag(data, key)}${links.length ? `·${links.join('·')}` : '·未直入焦点宫'})`;
  };
  const dashaPart = active
    ? `${describeLordLink(active.vimshottari.mahaKey, '大运主')}/${describeLordLink(active.vimshottari.antarKey, '小运主')}`
    : '无活跃大运';

  const { jupiter, saturn } = data.gochara;
  const jupHits = grahaTouchesHouses(jupiter.houseFromLagna, 'jupiter', cfg.houses);
  const satHits = grahaTouchesHouses(saturn.houseFromLagna, 'saturn', cfg.houses);
  const doubleHits = jupHits.filter((h) => satHits.includes(h));
  const jupVedha = jupiter.vedhaActive
    ? `第${jupiter.vedhaHouse}宫${jupiter.vedhaPlanets.map((p) => GRAHA_NAMES[p].zh).join('/')}Vedha遮蔽`
    : '无Vedha遮蔽';
  const jupText = `木星月${jupiter.houseFromMoon}宫(BAV${jupiter.bavBindus ?? 0}·${jupVedha}${jupHits.length ? `·照焦点${jupHits.join('/')}宫` : ''})`;
  const satStage = saturn.sadeSatiPhase ? '·SadeSati' : saturn.dhaiyaType ? '·Dhaiya' : '';
  const satText = `土星月${saturn.houseFromMoon}宫(BAV${saturn.bavBindus ?? 0}${satStage}${satHits.length ? `·照焦点${satHits.join('/')}宫` : ''})`;
  const doubleText = doubleHits.length ? `；木土双重过境引动第${doubleHits.join('/')}宫` : '';
  const extraTransits: string[] = [];
  if (data.gochara.nodes) {
    const rHits = grahaTouchesHouses(data.gochara.nodes.rahu.houseFromLagna, 'rahu', cfg.houses);
    const kHits = grahaTouchesHouses(data.gochara.nodes.ketu.houseFromLagna, 'ketu', cfg.houses);
    if (rHits.length) extraTransits.push(`罗睺命${data.gochara.nodes.rahu.houseFromLagna}宫照${rHits.join('/')}宫`);
    if (kHits.length) extraTransits.push(`计都命${data.gochara.nodes.ketu.houseFromLagna}宫照${kHits.join('/')}宫`);
  }
  if (data.gochara.planets?.mars) {
    const mHits = grahaTouchesHouses(data.gochara.planets.mars.houseFromLagna, 'mars', cfg.houses);
    if (mHits.length) extraTransits.push(`火星命${data.gochara.planets.mars.houseFromLagna}宫照${mHits.join('/')}宫`);
  }
  const extraText = extraTransits.length ? `；${extraTransits.join('、')}` : '';
  return `- 时运与过境引动：${dashaPart}；${jupText}；${satText}${doubleText}${extraText}。`;
}

function buildSynastryFocusLine(data: VedicChartData): string {
  const { synastry } = data;
  if (!synastry) return '';
  const strong = synastry.kootas
    .filter((k) => k.maxScore > 0 && k.score / k.maxScore >= 0.75)
    .map((k) => `${k.label}(${k.score}/${k.maxScore})`);
  const weak = synastry.kootas
    .filter((k) => k.maxScore > 0 && k.score / k.maxScore < 0.5)
    .map((k) => `${k.label}(${k.score}/${k.maxScore})`);
  const cancelNote = synastry.cancellationReasons.length
    ? `；豁免/抵消：${synastry.cancellationReasons.slice(0, 3).join('、')}`
    : '';
  const manglikConclusion = (synastry.mutual_manglik_cancellation
    ? '双方火星煞双向抵消成立'
    : synastry.manglikSummary).replace(/。$/u, '');
  return `- 双盘合婚要点：Ashtakoota ${synastry.totalScore}/${synastry.maxScore}分(${synastry.grade})，优势${strong.join('、') || '暂无突出满分项'}，短板${weak.join('、') || '无明显零分短板'}${cancelNote}；${manglikConclusion}。`;
}

function resolveEffectiveVedicCfg(rawTopic: VedicFocusTopic, isMinor: boolean): { topic: VedicFocusTopic; cfg: VedicTopicConfig } {
  const topic: VedicFocusTopic = isMinor && rawTopic === 'ganqing' ? 'social' : rawTopic;
  const baseCfg = TOPIC_CONFIGS[topic];
  const cfg: VedicTopicConfig = isMinor
    ? {
        ...baseCfg,
        label: topic === 'social' ? '同伴人际' : baseCfg.label,
        houses: baseCfg.houses.filter((h) => h !== 7),
        karakas: topic === 'social' ? ['mercury', 'jupiter', 'moon'] : baseCfg.karakas,
        needD9: topic === 'social' ? false : baseCfg.needD9,
      }
    : baseCfg;
  return { topic, cfg };
}

export function buildVedicTopicFocusBlock(data: VedicChartData, question: string): string {
  const resolvedTopics = resolveVedicTopicKeys(question);
  const resolved = resolvedTopics[0] ?? null;
  const hasSynastry = Boolean(data.synastry);
  const cleanQ = parseQuestionContext(question).cleanQuestion;
  if (!resolved && (!hasSynastry || SYNASTRY_NEGATED_MARRIAGE_RE.test(cleanQ))) return '';

  const strippedQuestion = stripNegatedClauses(cleanQ);
  const isMinor = detectVedicMinor(data, question);
  const hasMarriageSynastryCue = /合婚|婚恋|婚姻|伴侣|磨合/u.test(strippedQuestion);
  const isSynastryMode = hasSynastry && !isMinor && (resolved === null || resolved === 'ganqing' || hasMarriageSynastryCue);

  const rawTopic: VedicFocusTopic = resolved ?? (isMinor ? 'social' : 'ganqing');
  const { topic, cfg } = resolveEffectiveVedicCfg(rawTopic, isMinor);
  const headerTitle = isSynastryMode ? '双盘合参' : cfg.label;

  const houseEntries = cfg.houses.map((h) => formatLordEntry(data, h, cfg)).filter(Boolean).join('；');
  const line1 = `- 焦点宫主：${houseEntries}。`;
  const line2 = `- ${buildKarakasAndVargaSummary(data, topic, cfg)}`;
  const line3 = buildDashaAndGocharaLine(data, cfg);

  let secondaryLine = '';
  if (!isSynastryMode && resolvedTopics.length > 1) {
    for (const rawSec of resolvedTopics.slice(1)) {
      const sec = resolveEffectiveVedicCfg(rawSec, isMinor);
      if (sec.topic !== topic && sec.cfg.label !== cfg.label) {
        const secHouses = sec.cfg.houses.map((h) => formatLordEntry(data, h, sec.cfg)).filter(Boolean).join('；');
        secondaryLine = `- 兼看专轴·${sec.cfg.label}：焦点宫主[${secHouses}]；${buildKarakasAndVargaSummary(data, sec.topic, sec.cfg)}`;
        break;
      }
    }
  }
  const line4 = isSynastryMode ? buildSynastryFocusLine(data) : '';

  return [`【印占占事专轴·${headerTitle}】`, line1, line2, line3, secondaryLine, line4].filter(Boolean).join('\n');
}
