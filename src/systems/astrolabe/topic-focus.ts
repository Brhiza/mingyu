import { formatOrb } from '../astronomy/circle-math';
import { formatZodiacDegree } from '../astronomy/circle-math';
import { parseQuestionContext, type QuestionTopic } from '../question-context';
import { resolveNatalMinor } from '../shared/natal-age';
import {
  astroDignityLabels as dignityLabels,
  WESTERN_PLANETS,
} from '../astrology/constants';
import { calculateClassicalReceptions } from '../astrology/dignities';
import type { AstrolabeClassicalDignities, AstrolabeIndependentData } from '../astrolabe';
import { classicalPlacements, MAJOR_ASPECT_TYPES } from './adjudication';
import { uniqueFlowAxisContacts } from './synastry-axes';
import { classicalRulers, formatPointDignityAndSolar } from './compact-fortune';

type Data = AstrolabeIndependentData & { classicalDignities?: AstrolabeClassicalDignities };
type NatalTopicKey = Exclude<QuestionTopic, 'general'>;

interface AstrolabeTopicSpec {
  label: string;
  houses: readonly number[];
  angles: readonly ('asc' | 'desc' | 'mc' | 'ic')[];
  significators: readonly string[];
  lot: 'fortune' | 'spirit' | 'marriage' | 'career';
  disclaimer?: string;
}

export const ASTROLABE_TOPIC_SPECS: Readonly<Record<NatalTopicKey, AstrolabeTopicSpec>> = {
  shiye: {
    label: '事业发展',
    houses: [10, 6, 1],
    angles: ['mc'],
    significators: ['saturn', 'sun', 'mars'],
    lot: 'career',
  },
  caifu: {
    label: '财富资源',
    houses: [2, 8, 11],
    angles: [],
    significators: ['jupiter', 'venus'],
    lot: 'fortune',
  },
  ganqing: {
    label: '感情婚恋',
    houses: [7, 5, 8],
    angles: ['desc'],
    significators: ['venus', 'mars', 'moon'],
    lot: 'marriage',
  },
  academic: {
    label: '学业考证',
    houses: [9, 3, 5],
    angles: [],
    significators: ['mercury', 'jupiter'],
    lot: 'spirit',
  },
  house: {
    label: '家宅置业',
    houses: [4, 2, 10],
    angles: ['ic'],
    significators: ['moon', 'saturn'],
    lot: 'fortune',
  },
  guaishen: {
    label: '身心健康',
    houses: [6, 1, 12],
    angles: ['asc'],
    significators: ['sun', 'mars', 'saturn'],
    lot: 'fortune',
    disclaimer: '[传统星象取象，不作医疗诊断]',
  },
  travel: {
    label: '出行迁移',
    houses: [9, 3, 12],
    angles: [],
    significators: ['jupiter', 'mercury', 'moon'],
    lot: 'spirit',
  },
  lost: {
    label: '失物寻觅',
    houses: [2, 4, 7],
    angles: [],
    significators: ['moon', 'mercury'],
    lot: 'fortune',
  },
  litigation: {
    label: '诉讼纠纷',
    houses: [7, 10, 9, 12],
    angles: ['mc', 'desc'],
    significators: ['jupiter', 'saturn', 'mars'],
    lot: 'spirit',
  },
  family: {
    label: '家庭亲缘',
    houses: [4, 5, 10],
    angles: ['ic'],
    significators: ['moon', 'venus', 'saturn'],
    lot: 'fortune',
  },
  social: {
    label: '社交贵人',
    houses: [11, 7, 3],
    angles: [],
    significators: ['venus', 'jupiter', 'mercury'],
    lot: 'spirit',
  },
  decision: {
    label: '抉择取舍',
    houses: [1, 10, 7],
    angles: ['asc', 'mc'],
    significators: ['sun', 'mercury', 'saturn'],
    lot: 'spirit',
  },
};

const PROMPT_TOPIC_MAP: Readonly<Record<string, NatalTopicKey | 'generic'>> = {
  life: 'generic',
  recent: 'generic',
  chat: 'generic',
  career: 'shiye',
  'job-change': 'shiye',
  'startup-partnership': 'shiye',
  wealth: 'caifu',
  'investment-partnership': 'caifu',
  relationship: 'ganqing',
  'relationship-push': 'ganqing',
  'relationship-decision': 'ganqing',
  'reconciliation-decision': 'ganqing',
  marriage: 'ganqing',
  study: 'academic',
  'study-advance': 'academic',
  'exam-landing': 'academic',
  'home-move': 'house',
  'settle-relocate': 'travel',
  health: 'guaishen',
  emotion: 'guaishen',
  family: 'family',
  children: 'family',
  social: 'social',
  growth: 'decision',
  talent: 'decision',
};

const MAIN_PLANETS = new Set<string>(WESTERN_PLANETS);
const CORE_DIGNITY_SET = new Set(['domicile', 'exaltation', 'detriment', 'fall', 'peregrine']);

export function resolveAstrolabeNatalTopics(
  question: string,
  promptTopic?: string,
): NatalTopicKey[] {
  const mapped = promptTopic ? PROMPT_TOPIC_MAP[promptTopic] : undefined;
  if (mapped && mapped !== 'generic') return [mapped];
  const ctx = parseQuestionContext(question);
  if (ctx.inferredTopic === 'general') return [];
  const rawList = ctx.allTopics?.length ? ctx.allTopics : [ctx.inferredTopic];
  const topics: NatalTopicKey[] = [];
  for (const t of rawList) {
    if (t === 'general' || topics.includes(t)) continue;
    topics.push(t);
  }
  return topics;
}

function summarizePointState(
  pt: Data['points'][number],
  sunLon: number,
  digMap: ReadonlyMap<string, NonNullable<AstrolabeClassicalDignities>['planets'][number]>,
): string {
  const base = formatPointDignityAndSolar(pt, sunLon).replace(/^[（(]|[）)]$/g, '');
  const dig = digMap.get(pt.id);
  const extra = dig && !base.includes('游走') && dig.peregrine ? '游走' : '';
  const tags = [base, extra].filter(Boolean).join('·');
  return tags ? `(${tags})` : '';
}

function buildFlowLinkageLine(
  data: Data,
  spec: AstrolabeTopicSpec,
  focusIds: ReadonlySet<string>,
): string {
  const flow = data.flow;
  if (!flow) return '';
  const houseSet = new Set(spec.houses);
  const parts: string[] = [];

  if (flow.profection?.status === 'calculated') {
    const ann = flow.profection.annual;
    const hit = houseSet.has(ann.house) || focusIds.has(ann.lordKey);
    parts.push(`年小限第${ann.house}宫(主${ann.lordZh}${hit ? '·直触专轴' : ''})`);
  }

  if (flow.firdaria) {
    const sub = flow.firdaria.subRuler ? `/${flow.firdaria.subRuler}` : '';
    parts.push(`法达${flow.firdaria.majorRuler}${sub}`);
  }

  if (flow.transit) {
    const inHouses = flow.transit.points
      .filter((p) => houseSet.has(p.natalHouse) && MAIN_PLANETS.has(p.id))
      .slice(0, 4)
      .map((p) => `${p.name}→${p.natalHouse}宫`);
    if (inHouses.length) parts.push(`过境落专轴[${inHouses.join('、')}]`);

    const profLordKey = flow.profection?.status === 'calculated' ? flow.profection.annual.lordKey : undefined;
    const tightHits = uniqueFlowAxisContacts(flow.transit.aspects)
      .filter((a) => a.deviation <= 3 && (focusIds.has(a.natal) || (profLordKey !== undefined && a.natal === profLordKey)))
      .sort((a, b) => a.deviation - b.deviation)
      .slice(0, 3)
      .map((a) => `${a.movingName}${a.label}本命${a.natalName}(${formatOrb(a.deviation, 1)}°)`);
    if (tightHits.length) parts.push(`紧触发[${tightHits.join('、')}]`);
  }

  if (flow.solarReturn?.status === 'calculated' && flow.solarReturn.charts.length) {
    const sr = flow.solarReturn.charts[flow.solarReturn.charts.length - 1]!;
    const srHits = uniqueFlowAxisContacts(sr.natalAspects)
      .filter((a) => a.moving !== 'sun' && a.deviation <= 2 && focusIds.has(a.natal))
      .sort((a, b) => a.deviation - b.deviation)
      .slice(0, 2)
      .map((a) => `返照${a.movingName}${a.label}本命${a.natalName}(${formatOrb(a.deviation, 1)}°)`);
    if (srHits.length) parts.push(srHits.join('、'));
  }

  return parts.length ? `推运联动：${parts.join('；')}。` : '';
}

function analyzeAstrolabeTopicSlice(
  data: Data,
  spec: AstrolabeTopicSpec,
  byId: ReadonlyMap<string, Data['points'][number]>,
  names: Readonly<Record<string, string>>,
  sunLon: number,
  digMap: ReadonlyMap<string, NonNullable<AstrolabeClassicalDignities>['planets'][number]>,
  receptions: ReturnType<typeof calculateClassicalReceptions>,
  isMinor: boolean,
) {
  const labelMap = dignityLabels as Record<string, string>;
  const focusIds = new Set<string>(spec.significators);
  const rulerLines: string[] = [];
  for (const hNum of spec.houses) {
    const h = data.houses.find((item) => item.house === hNum);
    if (!h) continue;
    const rule = classicalRulers[h.signIndex];
    focusIds.add(rule.id);
    const pt = byId.get(rule.id);
    const state = pt ? summarizePointState(pt, sunLon, digMap) : '';
    const digDetails = digMap.get(rule.id)?.details
      .filter((d) => CORE_DIGNITY_SET.has(d.kind))
      .map((d) => labelMap[d.kind] ?? d.kind) ?? [];
    const tagText = state || (digDetails.length ? `(${digDetails.join('·')})` : '');
    rulerLines.push(`第${hNum}宫${h.sign}(主${rule.name}→${pt ? `${pt.house}宫${pt.sign}` : ''}${tagText})`);
  }

  const focusReceptions = receptions
    .filter((r) => focusIds.has(r.first) || focusIds.has(r.second))
    .slice(0, 2)
    .map((r) => r.mutual
      ? `${names[r.first]}与${names[r.second]}互容`
      : r.directions.map((d) => `${names[d.host]}接纳${names[d.guest]}`).join('/'));

  const houseSet = new Set(spec.houses);
  const occupants = data.points.filter((p) => houseSet.has(p.house) && (MAIN_PLANETS.has(p.id) || p.id === 'true_node'));
  const occupantIds = new Set(occupants.map((p) => p.id));
  const occText = occupants.length
    ? occupants.slice(0, 5).map((p) => `${p.name}(${p.house}宫${p.sign}${p.retrograde ? '·逆' : ''})`).join('、')
    : `${spec.houses.slice(0, 2).join('/')}宫无主星落入`;

  const sigParts = spec.significators.flatMap((id) => {
    const pt = byId.get(id);
    return pt ? [`${pt.name}${pt.house}宫${pt.sign}${summarizePointState(pt, sunLon, digMap)}`] : [];
  });
  for (const angId of spec.angles) {
    const ang = data.angles.find((a) => a.id === angId);
    if (ang) sigParts.push(`${ang.name}${ang.sign}${formatZodiacDegree(ang.degreeInSign, 1)}°`);
  }

  const parts = data.classicalDignities?.arabicParts;
  const lotKey = isMinor && spec.lot === 'marriage' ? 'spirit' : spec.lot;
  const primaryLot = parts?.[lotKey];
  const lotNote = primaryLot
    ? `${primaryLot.name}${primaryLot.sign}${formatZodiacDegree(primaryLot.degreeInSign, 1)}°${primaryLot.house ? `(${primaryLot.house}宫)` : ''}`
    : '';

  return { focusIds, rulerLines, focusReceptions, occText, occupantIds, sigParts, lotNote };
}

/** 生成西洋星盘单盘 12 类占事专轴计算块；通用/空问题返回空串。 */
export function buildAstrolabeTopicFocusBlock(
  data: Data,
  question: string,
  options?: { topic?: string },
  renderOptions?: { referenceTime?: string },
): string {
  const rawTopics = resolveAstrolabeNatalTopics(question, options?.topic);
  if (!rawTopics.length) return '';

  const isMinor = resolveNatalMinor([data.input.birth], renderOptions?.referenceTime ?? data.flow?.reference.utcDateTime, question);
  const normalizedTopics = [...new Set(rawTopics.map((t): NatalTopicKey => (isMinor && t === 'ganqing' ? 'social' : t)))].slice(0, 2);
  const effectiveTopic = normalizedTopics[0]!;
  const secondaryTopic = normalizedTopics[1];
  const spec = ASTROLABE_TOPIC_SPECS[effectiveTopic];

  const byId = new Map(data.points.map((p) => [p.id, p]));
  const names = Object.fromEntries(data.points.map((p) => [p.id, p.name]));
  const sunLon = byId.get('sun')?.longitude ?? 0;
  const digMap = new Map((data.classicalDignities?.planets ?? []).map((p) => [p.planet, p]));
  const receptions = data.classicalDignities?.receptions
    ?? calculateClassicalReceptions(classicalPlacements(data), data.aspects, { dayChart: data.basis.dayChart });

  const { focusIds, rulerLines, focusReceptions, occText, occupantIds, sigParts, lotNote } = analyzeAstrolabeTopicSlice(
    data, spec, byId, names, sunLon, digMap, receptions, isMinor,
  );

  const tightAspects = [...data.aspects]
    .filter((a) => focusIds.has(a.first) || focusIds.has(a.second) || occupantIds.has(a.first) || occupantIds.has(a.second))
    .sort((a, b) => Number(!MAJOR_ASPECT_TYPES.has(a.type)) - Number(!MAJOR_ASPECT_TYPES.has(b.type)) || a.deviation - b.deviation)
    .slice(0, 3)
    .map((a) => `${names[a.first] ?? a.first}${a.name}${names[a.second] ?? a.second}(${formatOrb(a.deviation, 1)}°${a.applying === true ? '·入相' : a.applying === false ? '·出相' : ''})`);

  const flowLine = buildFlowLinkageLine(data, spec, focusIds);
  const line1 = `${spec.disclaimer ? `${spec.disclaimer} ` : ''}宫主：${rulerLines.join('；')}${focusReceptions.length ? `；接纳：${focusReceptions.join('、')}` : ''}。`;
  const line2 = `落星与征象：${occText}；征象星[${sigParts.join('、')}${lotNote ? `｜${lotNote}` : ''}]${tightAspects.length ? `；紧相位：${tightAspects.join('、')}` : ''}。`;

  let secondaryLine = '';
  if (secondaryTopic) {
    const secSpec = ASTROLABE_TOPIC_SPECS[secondaryTopic];
    const sec = analyzeAstrolabeTopicSlice(data, secSpec, byId, names, sunLon, digMap, receptions, isMinor);
    secondaryLine = `兼看专轴·${secSpec.label}：${secSpec.disclaimer ? `${secSpec.disclaimer} ` : ''}宫主[${sec.rulerLines.join('；')}]；落星[${sec.occText}]；征象[${sec.sigParts.join('、')}${sec.lotNote ? `｜${sec.lotNote}` : ''}]。`;
  }

  return [
    `【星盘占事专轴·${spec.label}】`,
    line1,
    line2,
    ...(flowLine ? [flowLine] : []),
    ...(secondaryLine ? [secondaryLine] : []),
  ].join('\n');
}
