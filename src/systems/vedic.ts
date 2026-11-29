import {
  Engine,
  ashtottariAt,
  dhanaYogasAt,
  kemadrumaAt,
  nakshatra,
  nakshatraAt,
  rajaYogasAt,
  varga,
  vargaChart,
  vimshottariActive,
  vimshottariAt,
  vimshottariDashas,
  yogasAt,
  yoginiAt,
  type Zodiac,
} from 'caelus';
import { embeddedData } from 'caelus/data-embedded';
import type { z } from 'zod';
import { sameJsonValue } from '../json-value';
import { formatSchoolGuidance } from '../prompt-selection';
import type { vedicInput } from '../schema';
import { correctBirthClock, resolveBirthClock } from './birth-time';
import { formatClassicExcerpts, type ClassicExcerpt } from './classics';
import { buildMethodSituationDigest } from './situation-digest';
import {
  GRAHA_DIGNITY_RULES,
  GRAHA_NAMES,
  NAKSHATRAS_27,
  RASHIS,
  VEDIC_AYANAMSA_LABELS,
  VEDIC_SCHOOL_LABELS,
  VIMSHOTTARI_ORDER,
  VIMSHOTTARI_YEARS,
  YOGAKARAKA_BY_LAGNA,
  type AyanamsaSchool,
  type GrahaKey,
  type NodeModel,
} from './vedic/constants';

const VEDIC_CLASSICS: readonly ClassicExcerpt[] = [
  {
    book: '波罗奢罗根本占星（Brihat Parashara Hora Shastra）',
    chapter: '命格格局与尊贵篇',
    title: '行星尊贵、庙旺与四正三方联动',
    textType: 'paraphrase',
    edition: '印度古典根本宗义释义（非原文）',
    quote: '四正宫（一、四、七、十）主立身之根基，三方宫（一、五、九）主福德与贵气；二者主星同宫、互望或互容，方成王者之格。',
    explanation: '印占论命首重上升点（Lagna）与九曜在恒星黄道的庙旺陷状态，并以整宫制考察四正主与三方主的联结及 D9 九分盘根基。',
    condition: '印度占星本命 D1、D9 互证与 Raja / Dhana Yoga 格局核对',
  },
  {
    book: '波罗奢罗根本占星（Brihat Parashara Hora Shastra）',
    chapter: '月宿大运篇（Vimshottari Dasha）',
    title: '二十七宿起运与大中运引动',
    textType: 'paraphrase',
    edition: '印度古典根本宗义释义（非原文）',
    quote: '月居二十七宿，随其宿度余分定初运之年数；大运主定时期基调，中运与小运依主星落宫与强弱显应吉凶。',
    explanation: 'Vimshottari 120 年大运以出生时刻月亮所在的恒星宿度剩余比例起算，不可只看流年而忽略当前 Maha/Antar 大中运主星的命局定位。',
    condition: '印度占星 120 年大运与参考瞬时推运核对',
  },
];

export function formatVedicClassics(include?: boolean): string {
  return include
    ? formatClassicExcerpts(VEDIC_CLASSICS, '典籍片段', {
        showEmptyNote: true,
        emptyNote: '当前印度占星暂未收录已核实底本的可公开原典引文；请仅依据恒星黄道实算星历与大运事实解读。',
      })
    : '';
}

type Input = z.infer<typeof vedicInput>;
type Source = Pick<Input, 'birth' | 'referenceTime' | 'options' | 'prompt'>;

const UNIX_EPOCH_JD = 2_440_587.5;
const MS_PER_DAY = 86_400_000;
const DAY_PER_DASHA_YEAR = 365.25;

let sharedEngine: Engine | null = null;
function getEngine(): Engine {
  if (!sharedEngine) {
    sharedEngine = new Engine(embeddedData);
  }
  return sharedEngine;
}

function normalizeDeg(deg: number): number {
  return ((deg % 360) + 360) % 360;
}

function angularDistanceDeg(a: number, b: number): number {
  const diff = Math.abs(normalizeDeg(a) - normalizeDeg(b));
  return diff > 180 ? 360 - diff : diff;
}

function getSignIndex(lon: number): number {
  return Math.floor(normalizeDeg(lon) / 30) % 12;
}

function wholeSignHouse(signIndex: number, lagnaSignIndex: number): number {
  return ((signIndex - lagnaSignIndex + 12) % 12) + 1;
}

function jdToIsoUtc(jd: number): string {
  return new Date(Math.round((jd - UNIX_EPOCH_JD) * MS_PER_DAY)).toISOString();
}

function normalizeGrahaName(raw: unknown): GrahaKey {
  const s = String(raw ?? '').toLowerCase().trim();
  if (s === 'true_node' || s === 'mean_node' || s === 'rahu') return 'rahu';
  if (s === 'south_node' || s === 'ketu') return 'ketu';
  if (s in GRAHA_NAMES) return s as GrahaKey;
  return 'sun';
}

export interface VedicPlacement {
  key: GrahaKey | 'lagna';
  zhName: string;
  sanskritName: string;
  lon: number;
  signIndex: number;
  signZh: string;
  signSanskrit: string;
  signDeg: number;
  houseD1: number;
  retrograde: boolean;
  speed: number;
  nakshatra: {
    index: number;
    sanskrit: string;
    zhCN: string;
    suyaoZh: string;
    pada: number;
    lord: GrahaKey;
    lordZh: string;
  };
  dignityState: 'exalted' | 'moolatrikona' | 'own' | 'debilitated' | 'neutral';
  dignityZh: string;
  isCombust: boolean;
  isVargottama: boolean;
  d9SignIndex: number;
  d9SignZh: string;
  d9House: number;
  d10SignIndex: number;
  d10SignZh: string;
  d10House: number;
}

export interface GrahaDrishtiEdge {
  from: GrahaKey;
  fromZh: string;
  fromHouse: number;
  toHouse: number;
  aspectOrder: number;
  targetsInHouse: GrahaKey[];
  note: string;
}

export interface VimshottariMahaPeriod {
  lord: GrahaKey;
  lordZh: string;
  years: number;
  startJd: number;
  endJd: number;
  startIso: string;
  endIso: string;
  startYearMonth: string;
  endYearMonth: string;
  isActive: boolean;
}

export interface VedicYogaItem {
  id: string;
  zhName: string;
  sanskritName: string;
  present: boolean;
  category: 'mahapurusha' | 'lunar' | 'solar' | 'raja' | 'dhana' | 'yogakaraka';
  evidence: string;
  interpretation: string;
}

function evaluateDignity(
  key: GrahaKey,
  signIndex: number,
  signDeg: number,
): { state: VedicPlacement['dignityState']; zh: string } {
  const rule = GRAHA_DIGNITY_RULES[key];
  if (signIndex === rule.exaltation.sign) {
    const peak = rule.exaltation.peakDeg;
    const peakHint = peak !== undefined && Math.abs(signDeg - peak) <= 1.5 ? '（近旺极点）' : '';
    return { state: 'exalted', zh: `曜升入旺${peakHint}` };
  }
  if (signIndex === rule.debilitation.sign) {
    const deep = rule.debilitation.deepDeg;
    const deepHint = deep !== undefined && Math.abs(signDeg - deep) <= 1.5 ? '（近深陷点）' : '';
    return { state: 'debilitated', zh: `落陷${deepHint}` };
  }
  if (
    rule.moolatrikona &&
    signIndex === rule.moolatrikona.sign &&
    signDeg >= rule.moolatrikona.minDeg &&
    signDeg <= rule.moolatrikona.maxDeg
  ) {
    return { state: 'moolatrikona', zh: '根本三方' };
  }
  if (rule.ownSigns.includes(signIndex)) {
    return { state: 'own', zh: '入庙本垣' };
  }
  return { state: 'neutral', zh: '平常落座' };
}

function isCombustToSun(
  key: GrahaKey,
  lon: number,
  sunLon: number,
  retrograde: boolean,
): boolean {
  if (key === 'sun' || key === 'rahu' || key === 'ketu') return false;
  const dist = angularDistanceDeg(lon, sunLon);
  const orbMap: Record<Exclude<GrahaKey, 'sun' | 'rahu' | 'ketu'>, number> = {
    moon: 12,
    mars: 17,
    mercury: retrograde ? 12 : 14,
    jupiter: 11,
    venus: retrograde ? 8 : 10,
    saturn: 15,
  };
  return dist <= orbMap[key];
}

function buildGrahaDrishtiNetwork(grahas: Record<GrahaKey, VedicPlacement>): GrahaDrishtiEdge[] {
  const edges: GrahaDrishtiEdge[] = [];
  const allKeys = Object.keys(grahas) as GrahaKey[];
  for (const from of allKeys) {
    const g = grahas[from];
    const aspects = [7, ...GRAHA_DIGNITY_RULES[from].specialAspects];
    for (const asp of aspects) {
      const toHouse = ((g.houseD1 + asp - 2) % 12) + 1;
      const targets = allKeys.filter((k) => k !== from && grahas[k].houseD1 === toHouse);
      edges.push({
        from,
        fromZh: g.zhName,
        fromHouse: g.houseD1,
        toHouse,
        aspectOrder: asp,
        targetsInHouse: targets,
        note: `${g.zhName}(第${g.houseD1}宫)以第${asp}宫相位照第${toHouse}宫${
          targets.length > 0 ? `（宫内星：${targets.map((t) => GRAHA_NAMES[t].zh).join('、')}）` : ''
        }`,
      });
    }
  }
  return edges;
}

function evaluateClassicalYogas(
  lagna: VedicPlacement,
  grahas: Record<GrahaKey, VedicPlacement>,
  yogakarakaPlanets: GrahaKey[],
): VedicYogaItem[] {
  const items: VedicYogaItem[] = [];
  const kendras = new Set([1, 4, 7, 10]);

  const mahapurushaMeta: Record<'mars' | 'mercury' | 'jupiter' | 'venus' | 'saturn', { zh: string; sa: string; desc: string }> = {
    mars: { zh: '勇武伟人格', sa: 'Ruchaka Yoga', desc: '行动力、魄力、统率与抗压能力突出。' },
    mercury: { zh: '智贤伟人格', sa: 'Bhadra Yoga', desc: '逻辑分析、语言表达、商贸与专业技艺卓越。' },
    jupiter: { zh: '天鹅伟人格', sa: 'Hamsa Yoga', desc: '德行声望、学识智慧、贵人缘与道德感强。' },
    venus: { zh: '美慧伟人格', sa: 'Malavya Yoga', desc: '审美艺术、人际魅力、享乐与物质丰裕。' },
    saturn: { zh: '统御伟人格', sa: 'Sasa Yoga', desc: '组织管理、持久耐力、纪律与世俗权责。' },
  };
  for (const p of ['mars', 'mercury', 'jupiter', 'venus', 'saturn'] as const) {
    const pl = grahas[p];
    const strongDignity = pl.dignityState === 'own' || pl.dignityState === 'moolatrikona' || pl.dignityState === 'exalted';
    const inKendra = kendras.has(pl.houseD1);
    items.push({
      id: `mahapurusha_${p}`,
      zhName: mahapurushaMeta[p].zh,
      sanskritName: mahapurushaMeta[p].sa,
      present: strongDignity && inKendra,
      category: 'mahapurusha',
      evidence: `${pl.zhName}落第${pl.houseD1}宫${pl.signZh}（${pl.dignityZh}）`,
      interpretation: mahapurushaMeta[p].desc,
    });
  }

  const moonToJup = ((grahas.jupiter.signIndex - grahas.moon.signIndex + 12) % 12) + 1;
  items.push({
    id: 'gajakesari',
    zhName: '象王格',
    sanskritName: 'Gajakesari Yoga',
    present: kendras.has(moonToJup),
    category: 'lunar',
    evidence: `木星(${grahas.jupiter.signZh})位于月亮(${grahas.moon.signZh})起第${moonToJup}宫`,
    interpretation: '主智慧通达、声誉提升与逢凶化吉；若木星入庙旺且无灼伤克害则尤佳。',
  });

  const budhaAditya = grahas.sun.signIndex === grahas.mercury.signIndex;
  const combustNote = grahas.mercury.isCombust ? '（水星受日光灼伤，效力须折半看）' : '';
  items.push({
    id: 'budha_aditya',
    zhName: '日水合（智慧合璧格）',
    sanskritName: 'Budha-Aditya Yoga',
    present: budhaAditya,
    category: 'solar',
    evidence: `太阳(${grahas.sun.signZh})与水星(${grahas.mercury.signZh})${budhaAditya ? '同宫' : '不同宫'}${combustNote}`,
    interpretation: '主才思敏捷、文书策划与学业考运有利。',
  });

  const moonMarsDist = ((grahas.mars.signIndex - grahas.moon.signIndex + 12) % 12) + 1;
  items.push({
    id: 'chandra_mangala',
    zhName: '月火合（财勇格）',
    sanskritName: 'Chandra-Mangala Yoga',
    present: moonMarsDist === 1 || moonMarsDist === 7,
    category: 'lunar',
    evidence: `月亮(${grahas.moon.signZh})与火星(${grahas.mars.signZh})呈第${moonMarsDist}宫关系`,
    interpretation: '主勇毅果断、行动力驱动财务转化，亦须留心情绪急躁与沟通摩擦。',
  });

  const taraGrahas: GrahaKey[] = ['mars', 'mercury', 'jupiter', 'venus', 'saturn'];
  const moonSign = grahas.moon.signIndex;
  const prevSign = (moonSign + 11) % 12;
  const nextSign = (moonSign + 1) % 12;
  const hasCompanionOrFlank = taraGrahas.some((k) => {
    const s = grahas[k].signIndex;
    return s === moonSign || s === prevSign || s === nextSign;
  });
  const kemadrumaRawPresent = !hasCompanionOrFlank;
  const moonInKendraFromLagna = kendras.has(grahas.moon.houseD1);
  const beneficInMoonKendra = (['jupiter', 'venus'] as GrahaKey[]).some((k) =>
    kendras.has(((grahas[k].signIndex - moonSign + 12) % 12) + 1),
  );
  const isCancelled = kemadrumaRawPresent && (moonInKendraFromLagna || beneficInMoonKendra);
  items.push({
    id: 'kemadruma',
    zhName: isCancelled ? '月亮孤立格（已破格）' : '月亮孤立格',
    sanskritName: 'Kemadruma Yoga',
    present: kemadrumaRawPresent,
    category: 'lunar',
    evidence: kemadrumaRawPresent
      ? `月亮同宫及前后邻宫均无火木土金水五曜${isCancelled ? '；但满足四正或吉星破格条件(Kemadruma Bhanga)' : ''}`
      : '月亮同宫或前后邻宫有星曜护持，不构成孤立格',
    interpretation: isCancelled
      ? '先抑后扬，独立自强中仍能获得外部支撑与转折。'
      : '主内在孤独感与白手起家课题，宜建立稳定支持系统。',
  });

  const houseLord = (h: number): Exclude<GrahaKey, 'rahu' | 'ketu'> => {
    const s = (lagna.signIndex + h - 1) % 12;
    return RASHIS[s].lord;
  };
  const drishtiSet = new Set(buildGrahaDrishtiNetwork(grahas).map((e) => `${e.from}->${e.toHouse}`));
  const areAssociated = (a: GrahaKey, b: GrahaKey): string | null => {
    if (a === b) return null;
    const ga = grahas[a];
    const gb = grahas[b];
    if (ga.signIndex === gb.signIndex) return `${ga.zhName}与${gb.zhName}同宫于${ga.signZh}`;
    if (drishtiSet.has(`${a}->${gb.houseD1}`) && drishtiSet.has(`${b}->${ga.houseD1}`)) {
      return `${ga.zhName}(${ga.houseD1}宫)与${gb.zhName}(${gb.houseD1}宫)互望`;
    }
    if (
      GRAHA_DIGNITY_RULES[a].ownSigns.includes(gb.signIndex) &&
      GRAHA_DIGNITY_RULES[b].ownSigns.includes(ga.signIndex)
    ) {
      return `${ga.zhName}与${gb.zhName}星座互容（Parivartana）`;
    }
    return null;
  };

  const rajaEvidences: string[] = [];
  for (const kh of [1, 4, 7, 10]) {
    for (const th of [5, 9]) {
      const kl = houseLord(kh);
      const tl = houseLord(th);
      if (kl === tl) {
        rajaEvidences.push(`${kl === yogakarakaPlanets[0] ? 'Yogakaraka ' : ''}${GRAHA_NAMES[kl].zh}兼管第${kh}宫与第${th}宫`);
      } else {
        const assoc = areAssociated(kl, tl);
        if (assoc) rajaEvidences.push(`${kh}宫主与${th}宫主关联（${assoc}）`);
      }
    }
  }
  items.push({
    id: 'raja_yoga',
    zhName: '王者格',
    sanskritName: 'Raja Yoga',
    present: rajaEvidences.length > 0,
    category: 'raja',
    evidence: rajaEvidences.length > 0 ? rajaEvidences.join('；') : '未见四正宫主与三方宫主直接关联',
    interpretation: '四正（行动根基）与三方（福德贵气）交汇，利声望、职务晋升与资源整合。',
  });

  const dhanaEvidences: string[] = [];
  const wealthHouses = [2, 5, 9, 11];
  for (let i = 0; i < wealthHouses.length; i++) {
    for (let j = i + 1; j < wealthHouses.length; j++) {
      const h1 = wealthHouses[i];
      const h2 = wealthHouses[j];
      const l1 = houseLord(h1);
      const l2 = houseLord(h2);
      if (l1 === l2) {
        dhanaEvidences.push(`${GRAHA_NAMES[l1].zh}兼管第${h1}与第${h2}财宫`);
      } else {
        const assoc = areAssociated(l1, l2);
        if (assoc) dhanaEvidences.push(`${h1}宫主与${h2}宫主关联（${assoc}）`);
      }
    }
  }
  items.push({
    id: 'dhana_yoga',
    zhName: '财富格',
    sanskritName: 'Dhana Yoga',
    present: dhanaEvidences.length > 0,
    category: 'dhana',
    evidence: dhanaEvidences.length > 0 ? dhanaEvidences.join('；') : '财宫主星间未形成同宫/互望/互容',
    interpretation: '主资源汇聚与财富成长潜力，具体兑现度看相关主星强弱及大运引动。',
  });

  items.push({
    id: 'yogakaraka',
    zhName: '全吉主星',
    sanskritName: 'Yogakaraka',
    present: yogakarakaPlanets.length > 0,
    category: 'yogakaraka',
    evidence:
      yogakarakaPlanets.length > 0
        ? yogakarakaPlanets
            .map((p) => `${GRAHA_NAMES[p].zh}落第${grahas[p].houseD1}宫${grahas[p].signZh}（${grahas[p].dignityZh}）`)
            .join('；')
        : `${lagna.signZh}上升无单一全吉主星`,
    interpretation: '同时掌管四正与三方宫的核心吉星，其落宫与大运是看盘关键枢纽。',
  });

  return items;
}

const topicLabels: Record<string, string> = {
  life: '人生全貌',
  career: '事业',
  'job-change': '工作变动',
  'startup-partnership': '创业合作',
  'investment-partnership': '投资合作',
  wealth: '财务',
  relationship: '感情',
  'relationship-push': '关系推进',
  'relationship-decision': '关系决策',
  'reconciliation-decision': '复合决策',
  marriage: '婚姻',
  children: '子女',
  family: '家庭',
  'home-move': '搬家',
  'settle-relocate': '定居迁移',
  social: '社交',
  emotion: '情绪',
  growth: '成长',
  talent: '天赋',
  health: '身心健康',
  study: '学习',
  'study-advance': '升学',
  'exam-landing': '考试与落地',
  recent: '近期关注',
  chat: '自由提问',
};

function computeActiveDashas(
  engine: Engine,
  natalJdUt: number,
  moonLon: number,
  targetIso: string,
  zodiacId: Zodiac,
) {
  const targetMs = Date.parse(targetIso);
  const targetJdUt = targetMs / MS_PER_DAY + UNIX_EPOCH_JD;
  const activeDirect = vimshottariActive(moonLon, natalJdUt, targetJdUt, DAY_PER_DASHA_YEAR);
  const vimAt = vimshottariAt(engine, natalJdUt, targetJdUt, zodiacId, DAY_PER_DASHA_YEAR);
  const yoginiRaw = yoginiAt(engine, natalJdUt, targetJdUt, zodiacId);
  const ashtottariRaw = ashtottariAt(engine, natalJdUt, targetJdUt, zodiacId);

  const mahaKey = normalizeGrahaName(activeDirect?.maha ?? vimAt.maha);
  const antarKey = activeDirect?.antar ? normalizeGrahaName(activeDirect.antar) : null;
  const pratyantarKey = activeDirect?.pratyantar ? normalizeGrahaName(activeDirect.pratyantar) : null;

  return {
    targetUtcDateTime: new Date(targetMs).toISOString(),
    targetJdUt,
    vimshottari: {
      maha: GRAHA_NAMES[mahaKey].zh,
      mahaKey,
      antar: antarKey ? GRAHA_NAMES[antarKey].zh : '未知',
      antarKey,
      pratyantar: pratyantarKey ? GRAHA_NAMES[pratyantarKey].zh : '未知',
      pratyantarKey,
    },
    yogini: {
      startYogini: yoginiRaw.start_yogini,
      maha: yoginiRaw.maha ?? null,
      antar: yoginiRaw.antar ?? null,
    },
    ashtottari: {
      startLord: ashtottariRaw.start_lord,
      maha: ashtottariRaw.maha ? GRAHA_NAMES[normalizeGrahaName(ashtottariRaw.maha)].zh : null,
      antar: ashtottariRaw.antar ? GRAHA_NAMES[normalizeGrahaName(ashtottariRaw.antar)].zh : null,
    },
  };
}

export async function calculateVedicData(source: Source) {
  const input = {
    birth: source.birth,
    ...(source.referenceTime ? { referenceTime: source.referenceTime } : {}),
    ...(source.options ? { options: source.options } : {}),
    ...(source.prompt ? { prompt: source.prompt } : {}),
  };
  const birth = input.birth;
  if (Math.abs(birth.latitude) === 90) throw new Error('地理极点无法确定完整印占命宫。');

  const ayanamsa: AyanamsaSchool = input.options?.ayanamsa ?? 'lahiri';
  const zodiacId: Zodiac = `sidereal:${ayanamsa}`;
  const nodeModel: NodeModel = input.options?.nodeModel ?? 'true';
  const nodeBodyKey = nodeModel === 'true' ? 'true_node' : 'mean_node';

  const clock = {
    year: birth.year,
    month: birth.month,
    day: birth.day,
    hour: birth.hour,
    minute: birth.minute,
    second: birth.second ?? 0,
    timezone: birth.timezone,
    timeZoneId: birth.timeZoneId,
    ...(birth.useTrueSolarTime ? { timeStandard: 'true-solar' as const, longitude: birth.longitude } : {}),
  };
  const resolved = resolveBirthClock(clock);
  const corrected = await correctBirthClock(clock, resolved);
  const natalJdUt = resolved.utcTimestamp / MS_PER_DAY + UNIX_EPOCH_JD;

  const engine = getEngine();
  const d1Chart = engine.chartAt(natalJdUt, birth.latitude, birth.longitude, {
    houseSystem: 'whole_sign',
    zodiac: zodiacId,
  });

  const lagnaLon = normalizeDeg(d1Chart.angles.asc);
  const lagnaSignIndex = getSignIndex(lagnaLon);

  const classicalBodies = ['sun', 'moon', 'mars', 'mercury', 'jupiter', 'venus', 'saturn', nodeBodyKey];
  const d9ChartRaw = vargaChart(engine, natalJdUt, 9, classicalBodies, zodiacId);
  const d10ChartRaw = vargaChart(engine, natalJdUt, 10, classicalBodies, zodiacId);

  const lagnaD9SignIndex = ((varga(lagnaLon, 9).sign_index % 12) + 12) % 12;
  const lagnaD10SignIndex = ((varga(lagnaLon, 10).sign_index % 12) + 12) % 12;

  const buildNakInfo = (lon: number, bodyName?: string) => {
    const raw = bodyName ? nakshatraAt(engine, natalJdUt, bodyName, zodiacId) : nakshatra(lon);
    const idx = ((raw.index % 27) + 27) % 27;
    const meta = NAKSHATRAS_27[idx];
    return {
      index: idx,
      sanskrit: meta.sanskrit,
      zhCN: meta.zhCN,
      suyaoZh: meta.suyaoZh,
      pada: raw.pada,
      lord: meta.lord,
      lordZh: GRAHA_NAMES[meta.lord].zh,
    };
  };

  const lagna: VedicPlacement = {
    key: 'lagna',
    zhName: '上升点（命宫）',
    sanskritName: 'Lagna',
    lon: Number(lagnaLon.toFixed(4)),
    signIndex: lagnaSignIndex,
    signZh: RASHIS[lagnaSignIndex].zhCN,
    signSanskrit: RASHIS[lagnaSignIndex].sanskrit,
    signDeg: Number((lagnaLon % 30).toFixed(4)),
    houseD1: 1,
    retrograde: false,
    speed: 0,
    nakshatra: buildNakInfo(lagnaLon),
    dignityState: 'neutral',
    dignityZh: '命宫基准点',
    isCombust: false,
    isVargottama: lagnaSignIndex === lagnaD9SignIndex,
    d9SignIndex: lagnaD9SignIndex,
    d9SignZh: RASHIS[lagnaD9SignIndex].zhCN,
    d9House: 1,
    d10SignIndex: lagnaD10SignIndex,
    d10SignZh: RASHIS[lagnaD10SignIndex].zhCN,
    d10House: 1,
  };

  const sunLon = normalizeDeg(d1Chart.bodies.sun.lon);
  const grahaOrder: GrahaKey[] = ['sun', 'moon', 'mars', 'mercury', 'jupiter', 'venus', 'saturn', 'rahu', 'ketu'];
  const grahas = {} as Record<GrahaKey, VedicPlacement>;

  for (const key of grahaOrder) {
    let lon: number;
    let speed: number;
    let retrograde: boolean;
    let caelusKey: string | undefined;

    if (key === 'rahu') {
      const nodeBody = d1Chart.bodies[nodeBodyKey];
      if (!nodeBody) throw new Error(`印占盘面缺少交点：${nodeBodyKey}`);
      lon = normalizeDeg(nodeBody.lon);
      speed = nodeBody.speed;
      retrograde = nodeBody.retrograde;
      caelusKey = nodeBodyKey;
    } else if (key === 'ketu') {
      const nodeBody = d1Chart.bodies[nodeBodyKey];
      if (!nodeBody) throw new Error(`印占盘面缺少交点：${nodeBodyKey}`);
      lon = normalizeDeg(nodeBody.lon + 180);
      speed = nodeBody.speed;
      retrograde = nodeBody.retrograde;
    } else {
      const body = d1Chart.bodies[key];
      lon = normalizeDeg(body.lon);
      speed = body.speed;
      retrograde = body.retrograde;
      caelusKey = key;
    }

    const signIndex = getSignIndex(lon);
    const signDeg = Number((lon % 30).toFixed(4));
    const houseD1 = wholeSignHouse(signIndex, lagnaSignIndex);
    const lookupKey = key === 'rahu' ? nodeBodyKey : key;
    const d9SignIndex =
      key === 'ketu'
        ? ((varga(lon, 9).sign_index % 12) + 12) % 12
        : ((d9ChartRaw[lookupKey]?.sign_index ?? varga(lon, 9).sign_index) % 12 + 12) % 12;
    const d10SignIndex =
      key === 'ketu'
        ? ((varga(lon, 10).sign_index % 12) + 12) % 12
        : ((d10ChartRaw[lookupKey]?.sign_index ?? varga(lon, 10).sign_index) % 12 + 12) % 12;
    const dignity = evaluateDignity(key, signIndex, signDeg);

    grahas[key] = {
      key,
      zhName: GRAHA_NAMES[key].zh,
      sanskritName: GRAHA_NAMES[key].sanskrit,
      lon: Number(lon.toFixed(4)),
      signIndex,
      signZh: RASHIS[signIndex].zhCN,
      signSanskrit: RASHIS[signIndex].sanskrit,
      signDeg,
      houseD1,
      retrograde,
      speed: Number(speed.toFixed(4)),
      nakshatra: buildNakInfo(lon, caelusKey),
      dignityState: dignity.state,
      dignityZh: dignity.zh,
      isCombust: isCombustToSun(key, lon, sunLon, retrograde),
      isVargottama: signIndex === d9SignIndex,
      d9SignIndex,
      d9SignZh: RASHIS[d9SignIndex].zhCN,
      d9House: wholeSignHouse(d9SignIndex, lagnaD9SignIndex),
      d10SignIndex,
      d10SignZh: RASHIS[d10SignIndex].zhCN,
      d10House: wholeSignHouse(d10SignIndex, lagnaD10SignIndex),
    };
  }

  // 120 年 Vimshottari 大运时间线（严格从出生时刻确定性生成）
  const moonLon = grahas.moon.lon;
  const vimTimelineRaw = vimshottariDashas(moonLon, natalJdUt, 1, DAY_PER_DASHA_YEAR, 9);
  const activeSnapshot = source.referenceTime
    ? computeActiveDashas(engine, natalJdUt, moonLon, source.referenceTime, zodiacId)
    : null;

  const vimshottariTimeline: VimshottariMahaPeriod[] = vimTimelineRaw.dashas.map((d, idx) => {
    const lord = normalizeGrahaName(d.lord);
    const startJd = idx === 0 ? natalJdUt : d.start;
    const endJd = d.end;
    const years = (endJd - startJd) / DAY_PER_DASHA_YEAR;
    const isActive = activeSnapshot
      ? activeSnapshot.targetJdUt >= startJd && activeSnapshot.targetJdUt < endJd
      : false;
    return {
      lord,
      lordZh: GRAHA_NAMES[lord].zh,
      years: Number(years.toFixed(2)),
      startJd: Number(startJd.toFixed(6)),
      endJd: Number(endJd.toFixed(6)),
      startIso: jdToIsoUtc(startJd),
      endIso: jdToIsoUtc(endJd),
      startYearMonth: jdToIsoUtc(startJd).slice(0, 7),
      endYearMonth: jdToIsoUtc(endJd).slice(0, 7),
      isActive,
    };
  });

  const drishtiNetwork = buildGrahaDrishtiNetwork(grahas);
  const engineYogasRaw = yogasAt(engine, natalJdUt, birth.latitude, birth.longitude, zodiacId);
  const engineKemadrumaRaw = kemadrumaAt(engine, natalJdUt, birth.latitude, birth.longitude, false, false, zodiacId);
  const engineRajaYogasRaw = rajaYogasAt(engine, natalJdUt, birth.latitude, birth.longitude, zodiacId);
  const engineDhanaYogasRaw = dhanaYogasAt(engine, natalJdUt, birth.latitude, birth.longitude, zodiacId);

  const yogakarakaPlanets = YOGAKARAKA_BY_LAGNA[lagnaSignIndex] ?? [];
  const verifiedYogas = evaluateClassicalYogas(lagna, grahas, yogakarakaPlanets);

  // Jaimini 灵魂星（Atmakaraka）：七曜中星座内度数最高者
  const sevenKeys: Exclude<GrahaKey, 'rahu' | 'ketu'>[] = ['sun', 'moon', 'mars', 'mercury', 'jupiter', 'venus', 'saturn'];
  const atmakaraka = sevenKeys
    .map((k) => grahas[k])
    .sort((a, b) => b.signDeg - a.signDeg)[0];

  const houses = Array.from({ length: 12 }, (_, idx) => {
    const signIndex = (lagnaSignIndex + idx) % 12;
    const lord = RASHIS[signIndex].lord;
    return {
      house: idx + 1,
      signIndex,
      signZh: RASHIS[signIndex].zhCN,
      signSanskrit: RASHIS[signIndex].sanskrit,
      lord,
      lordZh: GRAHA_NAMES[lord].zh,
      lordHouseD1: grahas[lord].houseD1,
    };
  });

  const limitations = [
    ...(source.referenceTime ? [] : ['未指定 referenceTime，当前大运时间线仅列九段起止，未锁定单一参考时刻的三限明细。']),
    '默认采用整宫制（Whole Sign）与恒星黄道，与西洋回归黄道约有二十四度岁差，请勿混淆两者星座。',
    '罗睺/计都采用主流 BPHS 视角；不同印占派别对交点旺陷及相位存在差异。',
    ...(!birth.coordinateAccuracy || birth.coordinateAccuracy !== 'user-provided'
      ? ['出生地坐标精度未经确认或为近似值，上升点及分盘落宫可能随时间/坐标微调而变化。']
      : []),
  ];

  return {
    input,
    basis: {
      utcDateTime: new Date(resolved.utcTimestamp).toISOString(),
      timezone: resolved.timezone,
      julianDay: natalJdUt,
      coordinates: {
        latitude: birth.latitude,
        longitude: birth.longitude,
        accuracy: birth.coordinateAccuracy ?? 'unspecified',
      },
      ayanamsa,
      ayanamsaLabel: VEDIC_AYANAMSA_LABELS[ayanamsa],
      zodiacId,
      nodeModel,
      houseSystem: 'whole_sign' as const,
      trueSolarTimeCorrection: corrected.correction ?? null,
      engine: 'caelus 0.24.1',
    },
    lagna,
    grahas,
    houses,
    atmakaraka: {
      key: atmakaraka.key,
      zhName: atmakaraka.zhName,
      signZh: atmakaraka.signZh,
      signDeg: atmakaraka.signDeg,
      houseD1: atmakaraka.houseD1,
      d9SignZh: atmakaraka.d9SignZh,
    },
    yogakarakas: {
      planets: yogakarakaPlanets,
      planetsZh: yogakarakaPlanets.map((p) => GRAHA_NAMES[p].zh),
      explanation:
        yogakarakaPlanets.length > 0
          ? `${lagna.signZh}上升的全吉主星（Yogakaraka）为【${yogakarakaPlanets.map((p) => GRAHA_NAMES[p].zh).join('、')}】，兼管纯四正宫与纯三方宫。`
          : `${lagna.signZh}上升无单一全吉主星，须看四正宫主与三方宫主联结成格。`,
    },
    dashas: {
      birthMoonNakshatra: {
        index: grahas.moon.nakshatra.index,
        sanskrit: grahas.moon.nakshatra.sanskrit,
        zhCN: grahas.moon.nakshatra.zhCN,
        suyaoZh: grahas.moon.nakshatra.suyaoZh,
        pada: grahas.moon.nakshatra.pada,
        lord: grahas.moon.nakshatra.lord,
        lordZh: grahas.moon.nakshatra.lordZh,
        balanceYears: Number(vimTimelineRaw.balance_years.toFixed(2)),
      },
      vimshottariTimeline,
      active: activeSnapshot,
    },
    drishtiNetwork,
    yogas: {
      verifiedList: verifiedYogas,
      engineRaw: {
        yogas: engineYogasRaw,
        kemadruma: engineKemadrumaRaw,
        rajaYogas: engineRajaYogasRaw,
        dhanaYogas: engineDhanaYogasRaw,
      },
    },
    warnings: d1Chart.warnings,
    limitations,
  };
}

type Data = Awaited<ReturnType<typeof calculateVedicData>>;

function renderVedicData(data: Data, question: string, options?: Input['prompt'], fallbackTargetIso?: string) {
  const birthMeta = [
    data.input.birth.name?.trim() ? `称谓：${data.input.birth.name.trim()}` : '',
    data.input.birth.gender === 'male' ? '性别：男' : data.input.birth.gender === 'female' ? '性别：女' : '',
    data.input.birth.locationName?.trim() ? `出生地：${data.input.birth.locationName.trim()}` : '',
  ].filter(Boolean);

  const placementLines = [
    `- 上升 Lagna：${data.lagna.signZh}（${data.lagna.signSanskrit}）${data.lagna.signDeg.toFixed(2)}°｜${data.lagna.nakshatra.zhCN}/${data.lagna.nakshatra.suyaoZh} Pada ${data.lagna.nakshatra.pada}（宿主：${data.lagna.nakshatra.lordZh}）｜D9:${data.lagna.d9SignZh}｜D10:${data.lagna.d10SignZh}${data.lagna.isVargottama ? '【Vargottama】' : ''}`,
    ...(Object.values(data.grahas) as VedicPlacement[]).map(
      (g) =>
        `- ${g.zhName}(${g.sanskritName})：D1第${g.houseD1}宫 ${g.signZh} ${g.signDeg.toFixed(2)}°${g.retrograde ? '[逆]' : ''}${g.isCombust ? '[灼]' : ''}（${g.dignityZh}）｜${g.nakshatra.zhCN}/${g.nakshatra.suyaoZh} Pada ${g.nakshatra.pada}(宿主:${g.nakshatra.lordZh})｜D9第${g.d9House}宫${g.d9SignZh}｜D10第${g.d10House}宫${g.d10SignZh}${g.isVargottama ? '【Vargottama】' : ''}`,
    ),
  ].join('\n');

  const houseLines = data.houses
    .map((h) => `第${h.house}宫(${h.signZh})：宫主${h.lordZh}飞第${h.lordHouseD1}宫`)
    .join('；');

  const activeYogas = data.yogas.verifiedList
    .filter((y) => y.present)
    .map((y) => `- **${y.zhName}（${y.sanskritName}）**：${y.evidence} — ${y.interpretation}`)
    .join('\n');

  const keyDrishti = data.drishtiNetwork
    .filter((e) => e.targetsInHouse.length > 0)
    .map((e) => `- ${e.note}`)
    .join('\n');

  const active =
    data.dashas.active ??
    (fallbackTargetIso
      ? computeActiveDashas(getEngine(), data.basis.julianDay, data.grahas.moon.lon, fallbackTargetIso, data.basis.zodiacId as Zodiac)
      : null);

  const activeJd = active?.targetJdUt;
  const vimLines = data.dashas.vimshottariTimeline
    .map((d) => {
      const isNow = activeJd !== undefined ? activeJd >= d.startJd && activeJd < d.endJd : d.isActive;
      return `- ${d.startYearMonth} ~ ${d.endYearMonth}：${d.lordZh}大运（${d.years}年）${isNow ? ' ◀【当前大运】' : ''}`;
    })
    .join('\n');

  const activeDashaLine = active
    ? `- **推运参考（UTC ${active.targetUtcDateTime}）**：Vimshottari 大运(Maha) = ${active.vimshottari.maha} ｜ 中运(Antar) = ${active.vimshottari.antar} ｜ 小运(Pratyantar) = ${active.vimshottari.pratyantar}\n- 辅运摘要：Yogini(36年制) ${active.yogini.maha ?? '—'}/${active.yogini.antar ?? '—'}；Ashtottari(108年制) ${active.ashtottari.maha ?? '—'}/${active.ashtottari.antar ?? '—'}`
    : '';

  const schoolSection = formatSchoolGuidance(options?.schools, VEDIC_SCHOOL_LABELS, {
    heading: '解读流派',
    basisLabel: '经典依据',
  });
  const digestLines = buildMethodSituationDigest('vedic', data, question);

  const text = [
    `【印度占星（Jyotish）命盘】\n${birthMeta.length ? `${birthMeta.join('；')}；` : ''}出生 UTC ${data.basis.utcDateTime}；岁差：${data.basis.ayanamsaLabel}；交点：${data.basis.nodeModel === 'true' ? '真交点' : '平交点'}；整宫制（Whole Sign）。`,
    digestLines.length ? `【局势要点】\n${digestLines.join('\n')}` : '',
    `【本命 D1 / 九分盘 D9 / 十分盘 D10 与 27 宿】\n${placementLines}`,
    `【十二整宫与宫主飞宫】\n${houseLines}`,
    `【命格枢纽与 Jaimini 灵魂星】\n- ${data.yogakarakas.explanation}\n- 灵魂星（Atmakaraka）：${data.atmakaraka.zhName}（${data.atmakaraka.signZh} ${data.atmakaraka.signDeg.toFixed(2)}°，D1 第${data.atmakaraka.houseD1}宫，D9 落${data.atmakaraka.d9SignZh}）\n${keyDrishti || '- 本命暂未见跨宫对星照耀（仅投射空宫）。'}`,
    `【古典格局（Yoga）实证】\n${activeYogas || '- 暂未触发重点古典大格，宜回归命主星与月亮强弱评估。'}`,
    `【Vimshottari 120年大运时间线】\n- 出生月宿：${data.dashas.birthMoonNakshatra.zhCN}（${data.dashas.birthMoonNakshatra.suyaoZh}）Pada ${data.dashas.birthMoonNakshatra.pada}，首运主星${data.dashas.birthMoonNakshatra.lordZh}（余运 ${data.dashas.birthMoonNakshatra.balanceYears} 年）\n${activeDashaLine ? `${activeDashaLine}\n` : ''}${vimLines}`,
    schoolSection,
    options?.topic ? `【关注主题】\n${topicLabels[options.topic] ?? options.topic}` : '',
    formatVedicClassics(options?.includeClassics),
    `【任务】\n严格依据恒星黄道 D1/D9/D10、27 宿与大运实证数据回答问题；区分算盘事实与占星推演，不混淆西洋回归星座，不对医疗/法律/投资做宿命式断言。`,
    `【限制】\n${data.limitations.join('\n')}`,
    `【问题】\n${question}`,
  ]
    .filter(Boolean)
    .join('\n\n');

  return { text };
}

export async function vedic(input: Input, currentTime?: string) {
  const data = await calculateVedicData(input);
  const activeCount = data.yogas.verifiedList.filter((y) => y.present).length;
  return {
    data,
    summary: {
      title: '印度占星（Jyotish）',
      lines: [
        `上升 ${data.lagna.signZh} · 月宿 ${data.dashas.birthMoonNakshatra.suyaoZh}(${data.dashas.birthMoonNakshatra.sanskrit})`,
        `命格已命中 ${activeCount} 项古典格局 · ${data.basis.ayanamsaLabel.split('（')[0]}`,
      ],
    },
    prompt: renderVedicData(data, input.question, input.prompt, currentTime),
  };
}

export async function promptForSavedVedic(
  data: unknown,
  source: Source,
  question: string,
  options?: Input['prompt'],
  currentTime?: string,
) {
  const expected = await calculateVedicData(source);
  if (!sameJsonValue(data, expected, 1e-9)) throw new Error('印占盘面与保存的出生资料不一致。');
  const fallback = source.prompt ? { ...source.prompt, includeClassics: false } : undefined;
  return renderVedicData(expected, question, options ?? fallback, currentTime);
}
