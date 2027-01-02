import { getSeasonState, getVoidBranches } from '../calendar';
import { BRANCH_WUXING, LIUCHONG_MAP, tryGetElementRelation } from '../ganzhi-foundation';
import { findNearestGanzhiDates, formatNearestGanzhiMatches } from '../shared/ganzhi-date-scan';
import { parseQuestionContext, type QuestionTopic } from '../question-context';
import tables from '../data/xiaoliuren.json';

type FocusTopic = Exclude<QuestionTopic, 'general'>;
type PalaceName = '大安' | '留连' | '速喜' | '赤口' | '小吉' | '空亡';
type PalaceMetaEntry = {
  deity: string;
  element: string;
  direction: string;
  yinYang: string;
  numbers: readonly number[];
  nature: string;
};

export interface XiaoliurenTopicData {
  rule: 'common' | 'duoneng';
  timestamp?: number;
  timezoneOffsetMinutes?: number;
  ziHourMode?: '23:00' | '00:00';
  ganzhi: { month: string; day: string; hour: string };
  sequence: {
    month: { name: string; verse: string };
    day: { name: string; verse: string };
    hour: { name: string; verse: string };
  };
  primary: { name: string; verse: string };
}

const PALACE_META = tables.palaceMeta as Record<PalaceName, PalaceMetaEntry>;
const PALACE_VALENCE = tables.palaceValence as Record<PalaceName, '吉' | '迟滞' | '凶阻'>;
const PROGRESSION = tables.progression as Record<string, string>;

const TOPIC_TITLES: Record<FocusTopic, string> = {
  shiye: '事业',
  caifu: '求财',
  ganqing: '感情',
  guaishen: '健康',
  lost: '失物',
  litigation: '官非',
  academic: '学业',
  house: '家宅',
  travel: '出行',
  family: '家庭',
  social: '人际',
  decision: '抉择',
};

const WUXING_ORGAN: Record<string, { organ: string; nurture: string }> = {
  木: { organ: '肝胆筋脉', nurture: '疏泄条达、规律作息' },
  火: { organ: '心血目脉', nurture: '静心养阴、节制焦躁' },
  土: { organ: '脾胃消化', nurture: '温煦运化、清淡饮食' },
  金: { organ: '肺系呼吸皮毛', nurture: '润燥肃降、调匀呼吸' },
  水: { organ: '肾泌水液耳窍', nurture: '滋潜温养、避免过劳耗神' },
};

const LOST_HINTS: Record<PalaceName, string> = {
  大安: '大安青龙取静，先查常放处',
  留连: '留连玄武取滞，宜细查遮挡处',
  速喜: '速喜朱雀取消息，可询问经手人',
  赤口: '赤口白虎提示防急寻受损或牵扯争执',
  小吉: '小吉六合取和合，可请人协寻',
  空亡: '空亡勾陈主物落虚暗或已移位散失，寻回度偏低（宜复核日旬空与时支落点）',
};

const LITIGATION_HINTS: Record<PalaceName, string> = {
  大安: '大安青龙主公门安稳、理势端正，宜守法息争或稳步应诉',
  留连: '留连玄武主案情胶着拖延，官事凡宜缓忌急，防反复口舌',
  速喜: '速喜朱雀主官事有望明快出信、福德转机，惟防朱雀言辞过激',
  赤口: '赤口白虎主官非口舌与刑争交锋，切防硬碰破耗与文书疏漏',
  小吉: '小吉六合主利于协商和解、借中间人调停收束',
  空亡: '空亡勾陈主证据虚悬或易有刑伤空耗，宜补实凭据避锋芒',
};

const LOVE_HINTS: Record<PalaceName, string> = {
  大安: '大安青龙主关系稳安踏实，偏静守少主动突破',
  留连: '留连玄武主心结牵绊、沟通迟滞与反复拉锯',
  速喜: '速喜朱雀主音讯畅达、情感升温迅速有喜音',
  赤口: '赤口白虎主言语冲突、口舌隔阂与情绪刺伤',
  小吉: '小吉六合主最利和合融洽、媒约撮合与转畅',
  空亡: '空亡勾陈主缘分落空、承诺虚悬或彼此疏离阻隔',
};

function describeTiYong(tiEl: string, yongEl: string, hName: PalaceName, hourBranch: string): string {
  const rel = tryGetElementRelation(tiEl, yongEl) ?? '比和';
  if (rel === '比和') return `体用比和(${hName}${tiEl}同气相扶)`;
  if (rel === '被生') return `用生体(时支${hourBranch}${yongEl}生${hName}${tiEl})`;
  if (rel === '生') return `体生用(${hName}${tiEl}泄气生时支${hourBranch}${yongEl})`;
  if (rel === '克') return `体克用(${hName}${tiEl}制时支${hourBranch}${yongEl})`;
  return `用克体(时支${hourBranch}${yongEl}克制${hName}${tiEl})`;
}

/** 根据所问事项与小六壬三宫递进、六神、体用生克、方位成数及月令旬空生成 3 行占事专轴；通用或空问题返回空串。 */
export function buildXiaoliurenTopicFocusBlock(data: XiaoliurenTopicData, question: string, selected?: QuestionTopic): string {
  const topic = selected ?? parseQuestionContext(question.trim()).inferredTopic;
  if (topic === 'general') return '';

  const mName = data.sequence.month.name as PalaceName;
  const dName = data.sequence.day.name as PalaceName;
  const hName = data.primary.name as PalaceName;
  const mMeta = PALACE_META[mName];
  const dMeta = PALACE_META[dName];
  const hMeta = PALACE_META[hName];
  if (!mMeta || !dMeta || !hMeta) return '';

  const [mVal, dVal, hVal] = [PALACE_VALENCE[mName], PALACE_VALENCE[dName], PALACE_VALENCE[hName]];
  const bits = [mVal, dVal, hVal].map((v) => (v === '吉' ? '1' : '0')).join('');
  const trend = PROGRESSION[bits] ?? '平推';

  const monthBranch = data.ganzhi.month.slice(-1);
  const hourBranch = data.ganzhi.hour.slice(-1);
  const hourBranchEl = (BRANCH_WUXING as Record<string, string>)[hourBranch] ?? '水';
  const monthSeason = getSeasonState(mMeta.element, monthBranch);
  const daySeason = getSeasonState(dMeta.element, monthBranch);
  const hourSeason = getSeasonState(hMeta.element, monthBranch);
  const strong = hourSeason === '旺' || hourSeason === '相';
  const tiYongRel = tryGetElementRelation(hMeta.element, hourBranchEl) ?? '比和';
  const tiYongDesc = describeTiYong(hMeta.element, hourBranchEl, hName, hourBranch);
  const dayVoids = getVoidBranches(data.ganzhi.day);
  const hourBranchVoid = dayVoids.includes(hourBranch);
  const voidNearNote = (() => {
    if (!hourBranchVoid || data.timestamp === undefined || !Number.isFinite(data.timestamp)) return '';
    const tz = data.timezoneOffsetMinutes ?? 480;
    const ziHourMode = data.ziHourMode ?? '00:00';
    const fill = formatNearestGanzhiMatches(findNearestGanzhiDates(data.timestamp, {
      branches: [hourBranch], requireNextXun: true, dayGanZhi: data.ganzhi.day, timezoneOffsetMinutes: tz, ziHourMode, maxDays: 30, limit: 1,
    }));
    const clashBr = LIUCHONG_MAP[hourBranch as keyof typeof LIUCHONG_MAP];
    const clash = clashBr ? formatNearestGanzhiMatches(findNearestGanzhiDates(data.timestamp, {
      branches: [clashBr], timezoneOffsetMinutes: tz, ziHourMode, maxDays: 30, limit: 1,
    })) : '';
    const items = [fill && `填实${fill}`, clash && `冲实${clash}`].filter(Boolean);
    return items.length ? `；最近${items.join('、')}` : '';
  })();
  const voidTag = hourBranchVoid
    ? `用支${hourBranch}落日旬空(${dayVoids.join('')}空${voidNearNote})`
    : `用支${hourBranch}不空(日旬空${dayVoids.join('') || '无'})`;
  const dirNum = `${hMeta.direction}(成数${hMeta.numbers.join('/')})`;
  const sanGong = `月${mName}(${mMeta.deity}·${mVal}·${monthSeason})→日${dName}(${dMeta.deity}·${dVal}·${daySeason})→时${hName}(${hMeta.deity}·${hVal}·${hourSeason})，走势「${trend}」`;
  const mToH = tryGetElementRelation(mMeta.element, hMeta.element);
  const crossRestrainNote = mToH === '克' ? `；初宫${mName}(${mMeta.element})克制末宫${hName}(${hMeta.element})，开头有阻` : '';
  const jiDampenNote = hVal === '吉' && (hourBranchVoid || (!strong && tiYongRel === '被克'))
    ? `（吉宫遇${[hourBranchVoid && '用支旬空', !strong && tiYongRel === '被克' && '失令受克'].filter(Boolean).join('、')}减力，名顺实缓）`
    : '';
  const baseCond = `时宫${hName}${hMeta.element}(${monthBranch}月${hourSeason})，${tiYongDesc}${jiDampenNote}${crossRestrainNote}`;
  const favorable = tiYongRel === '比和' || tiYongRel === '被生' || (tiYongRel === '克' && strong);

  let line2 = '';
  let line3 = '';

  switch (topic) {
    case 'shiye':
      line2 = `三宫递进：${sanGong}；${baseCond}。`;
      line3 = `事业专象：${hName}${hMeta.deity}主${hVal === '吉' ? (hName === '大安' ? '安稳守业、根基渐固' : hName === '速喜' ? '喜讯快速落地、推进见效' : '和合协同、借力贵人') : hName === '留连' ? '审批延宕、事宜磨合待时' : hName === '赤口' ? '职场口舌交锋与急变摩擦' : '空耗落虚、忌贸然押注'}；${voidTag}，方位成数看${dirNum}。`;
      break;
    case 'caifu':
      line2 = `三宫财势：${sanGong}；${baseCond}。`;
      line3 = `求财专象：${hName === '大安' ? '大安青龙守财稳进（利正财守成）' : hName === '速喜' ? '速喜朱雀主进账快讯（求财宜向南/明处）' : hName === '小吉' ? '小吉六合利交易合作分润' : hName === '留连' ? '留连玄武主回款偏慢、资金压滞忌急' : hName === '赤口' ? '赤口白虎防财帛争执或破耗' : '空亡勾陈主求财无利、严防虚耗垫资'}；${favorable ? '体用得助可顺势取财' : '体用耗克宜收紧预算'}，${voidTag}，取${dirNum}。`;
      break;
    case 'ganqing':
      line2 = `情感递进：${sanGong}；${baseCond}。`;
      line3 = `感情专象：${LOVE_HINTS[hName]}；${tiYongRel === '被生' ? '对方或时势来就我方' : tiYongRel === '生' ? '己方主动倾注较多' : tiYongRel === '比和' ? '双方步调相近' : '需防态度相制摩擦'}，${voidTag}，方位参${dirNum}。`;
      break;
    case 'guaishen': {
      const organ = WUXING_ORGAN[hMeta.element] ?? WUXING_ORGAN['土']!;
      const restrainers = [
        { label: `月宫${mName}`, el: mMeta.element },
        { label: `日宫${dName}`, el: dMeta.element },
        { label: `时支${hourBranch}`, el: hourBranchEl },
      ]
        .filter(({ el }) => tryGetElementRelation(el, hMeta.element) === '克')
        .map(({ label, el }) => `${label}(${el}克${hMeta.element})`);
      line2 = `传统象意脏腑倾向参考（非医疗诊断）：时宫${hName}${hMeta.element}(${monthBranch}月${hourSeason})对应${organ.organ}，${tiYongDesc}；三宫${sanGong}。`;
      line3 = `调养要点：${hVal === '吉' ? `${hName}${hMeta.deity}偏安和` : `${hName}${hMeta.deity}防${hName === '赤口' ? '急躁外伤' : hName === '留连' ? '湿滞迁延' : '气虚劳耗'}`}；${restrainers.length ? `受${restrainers.join('、')}牵动，宜` : '未见强克，宜'}${organ.nurture}（${voidTag}；参${dirNum}）。`;
      break;
    }
    case 'lost': {
      const verse = data.primary.verse.split(/[，。；]/u).find(line => line.includes('失物'));
      line2 = `寻物递进：${sanGong}；${baseCond}，${voidTag}。`;
      line3 = `寻回度与线索：${verse ? `本课歌诀「${verse}」；` : ''}${LOST_HINTS[hName]}；另列宫位方数：时宫${dirNum}，过程日宫${dName}(${dMeta.direction}·成数${dMeta.numbers.join('/')})，与歌诀分读。`;
      break;
    }
    case 'litigation':
      line2 = `讼势递进：${sanGong}；${baseCond}。`;
      line3 = `官非专象：${LITIGATION_HINTS[hName]}；${favorable ? '己方气势尚可据理守持' : '外势压制宜先稳证避锐'}，${voidTag}，文书方位看${dirNum}。`;
      break;
    case 'academic':
      line2 = `学业递进：${sanGong}；${baseCond}。`;
      line3 = `考学专象：${hVal === '吉' ? `${hName}${hMeta.deity}利${hName === '速喜' ? '文书发榜与临场灵光' : hName === '大安' ? '功底沉稳发挥' : '考运和合顺畅'}` : `${hName}${hMeta.deity}提示防${hName === '留连' ? '拖延分心' : hName === '赤口' ? '粗心失分' : '基础挂空'}`}；${voidTag}，温习利${dirNum}。`;
      break;
    case 'house':
      line2 = `宅运递进：${sanGong}；${baseCond}。`;
      line3 = `家宅专象：${hName === '大安' ? '大安青龙主宅舍安康稳固' : hName === '速喜' ? '速喜朱雀利田宅明朗置业喜事' : hName === '小吉' ? '小吉六合主家宅和睦顺畅' : hName === '留连' ? '留连玄武防装修/交接拖延或阴湿小扰' : hName === '赤口' ? '赤口白虎防邻里口舌或门户修造冲突' : '空亡勾陈防产权/居处落空折耗'}；${voidTag}，察${dirNum}。`;
      break;
    case 'travel':
      line2 = `行程递进：${sanGong}；${baseCond}。`;
      line3 = `出行专象：${hName === '大安' ? '大安青龙主身未动或稳守缓行' : hName === '速喜' ? '速喜朱雀主行程明快、音信先至' : hName === '小吉' ? '小吉六合主启程顺畅、路上好商量' : hName === '留连' ? '留连玄武主延误滞留、去者未速归' : hName === '赤口' ? '赤口白虎防惊慌波折与沿途口舌' : '空亡勾陈防行程失约或虚行'}；${voidTag}，向参${dirNum}。`;
      break;
    case 'family':
      line2 = `家室递进：${sanGong}；${baseCond}。`;
      line3 = `家庭专象：${hVal === '吉' ? `${hName}${hMeta.deity}主家风安顺、长幼易于体谅` : `${hName}${hMeta.deity}防${hName === '赤口' ? '言辞冲撞伤和' : hName === '留连' ? '旧事积压迁延' : '照应疏漏落空'}`}；${tiYongDesc}，${voidTag}，方位参${dirNum}。`;
      break;
    case 'social':
      line2 = `交际递进：${sanGong}；${baseCond}。`;
      line3 = `人际专象：${hName === '小吉' ? '小吉六合最利人际合意与中间人撮合' : hName === '速喜' ? '速喜朱雀利信息互通、名声外扬' : hName === '大安' ? '大安青龙利诚恳守信稳交' : hName === '留连' ? '留连玄武防暗中拖延与是非试探' : hName === '赤口' ? '赤口白虎严防口舌摩擦与翻脸' : '空亡勾陈防托付失实与人情虚耗'}；${voidTag}，方参${dirNum}。`;
      break;
    case 'decision':
      line2 = `抉择递进：${sanGong}；${baseCond}。`;
      line3 = `进退取舍：${hVal === '吉' && favorable && strong && !hourBranchVoid ? `${hName}${hMeta.deity}得令护体，可顺势定夺推进` : hVal === '凶阻' || hourBranchVoid ? `${hName}${hMeta.deity}伴${hourBranchVoid ? '旬空' : '凶阻'}，宜暂缓大动先补实条件` : `走势${trend}、体用${tiYongRel}，宜小步试行再定全局`}；${voidTag}，方位成数参${dirNum}。`;
      break;
  }

  return [`【小六壬占事专轴·${TOPIC_TITLES[topic]}】`, line2, line3].join('\n');
}
