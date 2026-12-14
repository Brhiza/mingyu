import { getElementRelation, isKe, STEM_WUXING, type HeavenlyStem } from '../ganzhi-foundation';
import { isGenericOverviewOnly, parseQuestionContext, stripNegatedClauses, type QuestionTopic } from '../question-context';
import { describeQimenStem, findDiPanByStem, getDunJiaStem } from './layout';
import { activeLabels, getActiveGanZhi, qimenHostScope } from './scope';
import {
  getQimenStemHarm, getTianPanStems, hasTianPanStem,
  findTianPanByStem, findQimenDoor as findDoor, findQimenStar as findStar,
  isQimenGateHarm, palaceStars, qimenPace, qimenSector, QIMEN_PUNISHMENTS, stemTombs,
} from './palace';
import type { QimenData, QimenJiuGongGe } from './types';

export type QimenFocusTopic = Exclude<QuestionTopic, 'general'>;

const ZANGFU_BY_ELEMENT: Record<string, string> = {
  木: '肝胆筋脉倾向', 火: '心血目神倾向', 土: '脾胃消化倾向', 金: '肺呼吸皮毛倾向', 水: '肾泌尿耳骨倾向',
};
const TOPIC_LABELS: Record<QimenFocusTopic, string> = {
  shiye: '事业职场', caifu: '财富投资', ganqing: '感情婚恋', academic: '学业考公',
  house: '置业阳宅', guaishen: '健康调养', travel: '出行差旅', lost: '失物寻觅',
  litigation: '官司维权', family: '家人六亲', social: '人际贵人', decision: '抉择动静',
};

const LITIGATION_RE = /(?:官司|诉讼|仲裁|打官司|维权|法院|律师)/u;
const HOUSE_RE = /(?:买房|卖房|租房|装修|风水|置业|住宅)/u;
const FAMILY_RE = /(?:父母|长辈|子女|家宅|亲戚)/u;
const SOCIAL_RE = /(?:人际|贵人|朋友|同事|人脉)/u;
const DECISION_RE = /(?:选择|二选一|决定|去留|是否|能不能)/u;

/** 解析奇门 12 类占事专轴；无具体事项或通用问句返回 null（零输出）。 */
export function resolveQimenFocusTopic(question: string): QimenFocusTopic | null {
  const parsed = parseQuestionContext(question);
  const clean = parsed.cleanQuestion;
  if (!clean || /^(?:问题|原问题|追问)$/u.test(clean)) return null;
  const semantic = stripNegatedClauses(clean);
  if (!semantic.trim() || isGenericOverviewOnly(semantic)) return null;
  if (LITIGATION_RE.test(semantic)) return 'litigation';
  if (parsed.inferredTopic !== 'general') {
    if (
      parsed.inferredTopic === 'shiye' && SOCIAL_RE.test(semantic)
      && /(?:人际|贵人|朋友|人脉|相处|关系|小人|是非|沟通)/u.test(semantic)
      && !/(?:升职|跳槽|求职|面试|创业|签单|晋升|裁员|转行|业绩|项目|签约|合同|工作|事业|业务|老板|offer)/u.test(semantic)
    ) {
      return 'social';
    }
    return parsed.inferredTopic;
  }
  if (HOUSE_RE.test(semantic)) return 'house';
  if (FAMILY_RE.test(semantic)) return 'family';
  if (SOCIAL_RE.test(semantic)) return 'social';
  const decisionCandidate = semantic.replace(/(?:是否|能不能)(?:帮我|帮忙|麻烦)?(?:看看|看一下|看下|分析|解读|算一下|测一下)/gu, ' ');
  if (DECISION_RE.test(decisionCandidate) && !/(?:整体|综合)(?:运势|形势|情况|状态)/u.test(semantic)) return 'decision';
  return null;
}

const findGod = (data: QimenData, god: string) => data.jiuGongGe.find((p) => (data.method === 'feipan' || p.gong !== 5) && p.shenPan.god === god);

function resolvePillars(data: QimenData) {
  const hostScope = qimenHostScope(data.scope);
  const hostCycle = data.ganzhi[hostScope];
  const yStem = getDunJiaStem(data.ganzhi.year);
  const mStem = hostScope === 'day' ? getDunJiaStem(data.ganzhi.month) : undefined;
  const hostStem = getDunJiaStem(hostCycle);
  const hStem = (data.scope ?? 'hour') === 'hour' ? getDunJiaStem(data.ganzhi.hour) : undefined;
  return {
    yStem, mStem, hostStem, hStem, hostCycle, hostLabel: activeLabels[hostScope],
    yP: findTianPanByStem(data, yStem),
    mP: findTianPanByStem(data, mStem),
    host: findTianPanByStem(data, hostStem),
    hP: findTianPanByStem(data, hStem),
  };
}

function collectHarms(data: QimenData, palace: QimenJiuGongGe, focusStems?: string[]): string[] {
  const harms: string[] = [];
  if (isQimenGateHarm(palace.renPan.door, palace.gong)) harms.push(`${palace.renPan.door}迫`);
  const stems = focusStems?.length ? focusStems.filter((s) => hasTianPanStem(palace, s)) : getTianPanStems(palace);
  for (const s of stems) {
    const h = getQimenStemHarm(s, palace.gong);
    if (h) harms.push(`${s}${h}`);
  }
  if ((data.voidPalaces ?? []).some((v) => v.palace === palace.gong)) harms.push('空亡');
  return harms;
}

function tagPalace(
  data: QimenData, label: string, palace: QimenJiuGongGe | undefined,
  opts?: { compact?: boolean; stems?: string[]; withDir?: boolean; extra?: string },
): string {
  if (!palace) return `${label}[未落外盘]`;
  const name = opts?.compact ? palace.name.replace(/宫$/u, '') : palace.name;
  const dir = opts?.withDir && palace.direction ? `·${palace.direction}` : '';
  const parts = [`${name}(${palace.element}${dir})`, qimenPace(data.isYangDun, palace.gong), opts?.extra, ...collectHarms(data, palace, opts?.stems)].filter(Boolean);
  return `${label}[${parts.join('·')}]`;
}

function elementRel(aName: string, aEl: string, bName: string, bEl: string, short = false): string {
  const relation = getElementRelation(aEl, bEl);
  if (relation === '比和') return short ? `${aName}${bName}比和` : `${aName}与${bName}比和(${aEl})`;
  const left = short ? aName : `${aName}(${aEl})`, right = short ? bName : `${bName}(${bEl})`;
  return relation === '生' || relation === '克' ? left + relation + right : right + relation.slice(1) + left;
}

function relPair(aName: string, a: QimenJiuGongGe | undefined, bName: string, b: QimenJiuGongGe | undefined): string {
  if (!a || !b) return '';
  return a.gong === b.gong ? `${aName}与${bName}同落${a.name}(联动)` : elementRel(aName, a.element, bName, b.element);
}

const stemRel = (aLabel: string, aStem: string, bLabel: string, bStem: string) => {
  const aEl = STEM_WUXING[aStem as HeavenlyStem], bEl = STEM_WUXING[bStem as HeavenlyStem];
  return aEl && bEl ? elementRel(`${aLabel}${aStem}`, aEl, `${bLabel}${bStem}`, bEl) : '';
};

const TOPIC_BUILDERS: Record<QimenFocusTopic, (data: QimenData, compact: boolean) => string[]> = {
  shiye(data, compact) {
    const kai = findDoor(data, '开门'), fu = findStar(data, data.zhiFu);
    const { mP, hostStem, host, hostCycle, hostLabel } = resolvePillars(data);
    if (compact) {
      const brief = (label: string, p: QimenJiuGongGe | undefined, stems?: string[]) => {
        if (!p) return `${label}未外`;
        const h = collectHarms(data, p, stems);
        return `${label}${p.name.slice(0, 2)}${qimenSector(data.isYangDun, p.gong)}${h.join('')}`;
      };
      const shortRel = (aName: string, a: QimenJiuGongGe | undefined, bName: string, b: QimenJiuGongGe | undefined) => {
        if (!a || !b) return '';
        if (a.gong === b.gong) return `${aName}${bName}同宫`;
        return elementRel(aName, a.element, bName, b.element, true);
      };
      const sameKf = Boolean(kai && fu && kai.gong === fu.gong);
      const shortHost = hostLabel[0];
      const posPart = [sameKf ? brief('开符', kai) : `${brief('开', kai)}/${brief('符', fu)}`,
        brief(shortHost + describeQimenStem(hostCycle), host, [hostStem])].join('/');
      const tri = [
        !sameKf ? shortRel('开', kai, '符', fu) : '',
        !sameKf ? shortRel('符', fu, shortHost, host) : '',
        shortRel(sameKf ? '开符' : '开', kai, shortHost, host),
        shortRel('月', mP, shortHost, host),
      ].filter(Boolean);
      return [`- 专轴[${TOPIC_LABELS.shiye}]：${posPart}｜${tri.join('·')}`];
    }
    const tri = [relPair('开门', kai, '值符', fu), relPair('值符', fu, hostLabel, host), relPair('开门', kai, hostLabel, host), relPair('月干同辈', mP, hostLabel, host)].filter(Boolean);
    return [
      `- 专轴[${TOPIC_LABELS.shiye}]：${tagPalace(data, '开门', kai, { compact })}；${tagPalace(data, '值符', fu, { compact })}；${tagPalace(data, hostLabel + describeQimenStem(hostCycle), host, { compact, stems: [hostStem] })}。`,
      `- 三角生克：${tri.join('；')}。`,
    ];
  },
  caifu(data, compact) {
    const sheng = findDoor(data, '生门'), wu = findTianPanByStem(data, '戊'), { hostStem, host, hostLabel } = resolvePillars(data);
    const tri = [relPair('生门', sheng, '甲子戊', wu), relPair('生门', sheng, hostLabel, host), relPair('甲子戊', wu, hostLabel, host)].filter(Boolean);
    const wuFlags = wu ? [
      QIMEN_PUNISHMENTS['戊'] === wu.gong ? '戊击刑(震3)' : '',
      stemTombs['戊']?.palace === wu.gong ? '戊入墓(乾6)' : '',
      (data.voidPalaces ?? []).some((v) => v.palace === wu.gong) ? '戊宫空亡' : '',
    ].filter(Boolean) : [];
    return [
      `- 专轴[${TOPIC_LABELS.caifu}]：${tagPalace(data, '生门(利润)', sheng, { compact })}；${tagPalace(data, '戊(本金)', wu, { compact, stems: ['戊'] })}；${tagPalace(data, hostLabel, host, { compact, stems: [hostStem] })}。`,
      `- 三角生克与戊险：${tri.join('；')}｜${wuFlags.length ? `戊宫核查：${wuFlags.join('·')}` : '戊宫未见刑墓空'}。`,
    ];
  },
  ganqing(data, compact) {
    const yi = findTianPanByStem(data, '乙'), geng = findTianPanByStem(data, '庚'), he = findGod(data, '六合');
    const ding = findTianPanByStem(data, '丁'), bing = findTianPanByStem(data, '丙');
    const { hStem, host, hP } = resolvePillars(data);
    const keyGongs = new Set([yi?.gong, geng?.gong, he?.gong].filter((g): g is number => Boolean(g)));
    const interventions = [
      ding && keyGongs.has(ding.gong) ? `丁奇同入${ding.name}(留意女性/情绪介入)` : '',
      bing && keyGongs.has(bing.gong) ? `丙奇同入${bing.name}(留意男性/外情干扰)` : '',
    ].filter(Boolean);
    const rels = [relPair('乙奇', yi, '庚金', geng), relPair('六合', he, '乙奇', yi), hStem ? relPair(`日干${describeQimenStem(data.ganzhi.day)}`, host, `时干${describeQimenStem(data.ganzhi.hour)}`, hP) : ''].filter(Boolean);
    return [
      `- 专轴[${TOPIC_LABELS.ganqing}]：${tagPalace(data, '乙奇', yi, { compact, stems: ['乙'] })}；${tagPalace(data, '庚金', geng, { compact, stems: ['庚'] })}；${tagPalace(data, '六合', he, { compact })}。`,
      `- 生克与介入：${rels.join('；')}｜${interventions.length ? interventions.join('；') : `丁(${ding?.name ?? '—'})、丙(${bing?.name ?? '—'})未与乙庚六合同宫`}。`,
    ];
  },
  academic(data, compact) {
    const fuxing = findStar(data, '天辅'), jing = findDoor(data, '景门'), fu = findStar(data, data.zhiFu), { hostStem, host, hostLabel } = resolvePillars(data);
    const rels = [relPair('天辅', fuxing, hostLabel, host), relPair('景门', jing, hostLabel, host), relPair('值符', fu, hostLabel, host)].filter(Boolean);
    return [
      `- 专轴[${TOPIC_LABELS.academic}]：${tagPalace(data, '天辅', fuxing, { compact })}；${tagPalace(data, '景门', jing, { compact })}；${tagPalace(data, hostLabel, host, { compact, stems: [hostStem] })}。`,
      `- 生克与节奏：${rels.join('；')}；值符${fu?.name ?? '—'}(${fu ? qimenPace(data.isYangDun, fu.gong) : '—'})。`,
    ];
  },
  house(data, compact) {
    const sheng = findDoor(data, '生门'), fu = findStar(data, data.zhiFu), si = findDoor(data, '死门'), { host, hostLabel } = resolvePillars(data);
    const rels = [relPair('生门(阳宅)', sheng, '值符(人)', fu), relPair('生门', sheng, hostLabel, host), relPair('死门(地基)', si, '生门(阳宅)', sheng)].filter(Boolean);
    return [
      `- 专轴[${TOPIC_LABELS.house}]：${tagPalace(data, '生门(阳宅)', sheng, { compact, withDir: true })}；${tagPalace(data, '值符(人)', fu, { compact })}；${tagPalace(data, '死门(地基)', si, { compact })}。`,
      `- 宅人地基生克：${rels.join('；')}。`,
    ];
  },
  guaishen(data, compact) {
    const rui = findStar(data, '天芮'), xin = findStar(data, '天心'), yi = findTianPanByStem(data, '乙');
    const si = findDoor(data, '死门'), shang = findDoor(data, '伤门');
    const rels = [relPair('天心(医)', xin, '天芮(病)', rui), relPair('乙奇(药)', yi, '天芮(病)', rui), relPair('死门', si, '伤门', shang)].filter(Boolean);
    return [
      `- 专轴[${TOPIC_LABELS.guaishen}]：${tagPalace(data, '天芮(病)', rui, { compact, extra: rui ? ZANGFU_BY_ELEMENT[rui.element] ?? '' : '' })}；${tagPalace(data, '天心(医)', xin, { compact })}；${tagPalace(data, '乙奇(药)', yi, { compact, stems: ['乙'] })}。`,
      `- 医病生克：${rels.join('；')}｜死门(${si?.name ?? '—'})/伤门(${shang?.name ?? '—'})（仅作传统术数象意参考，不做医疗诊断）。`,
    ];
  },
  travel(data, compact) {
    const kai = findDoor(data, '开门'), jing = findDoor(data, '景门'), { host, hostStem, hostLabel } = resolvePillars(data);
    const ma = data.horseStar?.palace ? data.jiuGongGe.find((p) => p.gong === data.horseStar!.palace) : undefined;
    const blockers = [kai, ma, jing, host].filter((p): p is QimenJiuGongGe => Boolean(p)).flatMap((p) => {
      const hits = [p.shenPan.god === '白虎' ? '白虎' : '', p.shenPan.god === '玄武' ? '玄武' : '', p.renPan.door === '伤门' ? '伤门' : '', hasTianPanStem(p, '庚') ? '庚金' : ''].filter(Boolean);
      return hits.length ? [`${p.name}见${hits.join('/')}`] : [];
    });
    const rels = [relPair('开门', kai, hostLabel, host), relPair('马星', ma, hostLabel, host), relPair('景门', jing, hostLabel, host)].filter(Boolean);
    return [
      `- 专轴[${TOPIC_LABELS.travel}]：${tagPalace(data, '开门', kai, { compact, withDir: true })}；${tagPalace(data, '马星', ma, { compact })}；${tagPalace(data, '景门', jing, { compact })}；${tagPalace(data, hostLabel, host, { compact, stems: [hostStem] })}。`,
      `- 动途与阻隔：${rels.join('；')}｜${blockers.length ? `行程防阻：${[...new Set(blockers)].join('、')}` : '焦点宫未见白虎/玄武/伤门/庚金同宫直阻'}。`,
    ];
  },
  lost(data, compact) {
    const cycle = getActiveGanZhi(data);
    const tStem = getDunJiaStem(cycle), label = activeLabels[data.scope ?? 'hour'] + describeQimenStem(cycle);
    const tP = findTianPanByStem(data, tStem), xuan = findGod(data, '玄武'), he = findGod(data, '六合'), peng = findStar(data, '天蓬');
    const tags = data.patternTags ?? [];
    const notes = [
      tags.some((t) => t.includes('伏吟')) ? '伏吟(原地未远/难动)' : '',
      tags.some((t) => t.includes('反吟')) ? '反吟(移位往返)' : '',
      relPair(label, tP, '玄武', xuan),
      relPair('六合', he, '天蓬', peng),
    ].filter(Boolean);
    return [
      `- 专轴[${TOPIC_LABELS.lost}]：${tagPalace(data, label, tP, { compact, withDir: true, stems: tStem ? [tStem] : undefined })}；${tagPalace(data, '玄武', xuan, { compact, withDir: true })}；${tagPalace(data, '六合', he, { compact })}；${tagPalace(data, '天蓬', peng, { compact })}。`,
      `- 方位与动静：${notes.join('；')}。`,
    ];
  },
  litigation(data, compact) {
    const fu = findStar(data, data.zhiFu), homeStar = fu ? palaceStars[fu.gong - 1] : undefined;
    const tianYi = homeStar ? findStar(data, homeStar) : undefined;
    const kai = findDoor(data, '开门'), jing = findDoor(data, '惊门'), jingDoc = findDoor(data, '景门'), baiHu = findGod(data, '白虎');
    const bias = [relPair('值符(原告)', fu, `天乙(被告·${homeStar ?? ''})`, tianYi), relPair('开门(法官)', kai, '值符(原告)', fu), relPair('开门(法官)', kai, '天乙(被告)', tianYi)].filter(Boolean);
    return [
      `- 专轴[${TOPIC_LABELS.litigation}]：${tagPalace(data, '值符(原告)', fu, { compact })}；${tagPalace(data, `天乙(被告·${homeStar ?? '—'}·值符落宫地盘原星今临天盘)`, tianYi, { compact })}；${tagPalace(data, '开门(法官)', kai, { compact })}。`,
      `- 裁判偏向与煞曜：${bias.join('；')}｜惊(${jing?.name ?? '—'})/景(${jingDoc?.name ?? '—'})/白虎(${baiHu?.name ?? '—'})。`,
    ];
  },
  family(data, compact) {
    const { yStem, mStem, hostStem, hStem, yP, mP, host, hP, hostCycle, hostLabel } = resolvePillars(data);
    const anchor = `${hostLabel}(${describeQimenStem(hostCycle)})`;
    const showYear = data.scope !== 'year';
    const rels = [
      showYear && relPair(`年干长辈(${describeQimenStem(data.ganzhi.year)})`, yP, anchor, host),
      mStem && relPair(`月干同辈(${describeQimenStem(data.ganzhi.month)})`, mP, anchor, host),
      hStem && relPair(`时干晚辈(${describeQimenStem(data.ganzhi.hour)})`, hP, anchor, host),
    ].filter(Boolean);
    const nodes = [
      ...(showYear ? [tagPalace(data, `年干(${describeQimenStem(data.ganzhi.year)})`, yP, { compact, stems: [yStem] })] : []),
      ...(mStem ? [tagPalace(data, `月干(${describeQimenStem(data.ganzhi.month)})`, mP, { compact, stems: [mStem] })] : []),
      tagPalace(data, anchor, host, { compact, stems: [hostStem] }),
      ...(hStem ? [tagPalace(data, `时干(${describeQimenStem(data.ganzhi.hour)})`, hP, { compact, stems: [hStem] })] : []),
    ];
    return [`- 专轴[${TOPIC_LABELS.family}]：${nodes.join('；')}。`, rels.length ? `- 六亲生克：${rels.join('；')}。` : '- 年家仅取年干主宫，不据日时干分断六亲。'];
  },
  social(data, compact) {
    const fu = findStar(data, data.zhiFu), he = findGod(data, '六合'), { mStem, hostStem, mP, host, hostLabel } = resolvePillars(data);
    const rels = [relPair('值符(贵人)', fu, hostLabel, host), relPair('六合(盟友)', he, hostLabel, host), mStem && relPair(`月干同辈(${describeQimenStem(data.ganzhi.month)})`, mP, hostLabel, host)].filter(Boolean);
    const guards = [
      ['庚', findTianPanByStem(data, '庚')] as const,
      ['玄武', findGod(data, '玄武')] as const,
      ['螣蛇', findGod(data, '螣蛇')] as const,
    ].flatMap(([name, p]) => p && host && (p.gong === host.gong || isKe(p.element, host.element)) ? [`${name}(${p.name})${p.gong === host.gong ? '同宫' : '克' + hostLabel}`] : []);
    const nodes = [tagPalace(data, '值符(贵人)', fu, { compact }), tagPalace(data, '六合(盟友)', he, { compact }),
      mStem && tagPalace(data, `月干(${describeQimenStem(data.ganzhi.month)})`, mP, { compact, stems: [mStem] }),
      tagPalace(data, hostLabel, host, { compact, stems: [hostStem] })].filter(Boolean);
    return [
      `- 专轴[${TOPIC_LABELS.social}]：${nodes.join('；')}。`,
      `- 助力与暗防：${rels.join('；')}｜${guards.length ? `防阻：${guards.join('、')}` : '庚/玄武/螣蛇未直冲克' + hostLabel}。`,
    ];
  },
  decision(data, compact) {
    const { hostStem, hostLabel, hStem, host, hP } = resolvePillars(data), hostDi = findDiPanByStem(data, hostStem);
    const fu = findStar(data, data.zhiFu), shi = findDoor(data, data.zhiShi);
    const diStem = host?.diPan.stem;
    const guestHostStem = diStem ? stemRel('天盘(客)', hostStem, '地盘(主)', diStem) : '';
    const guestHostGong = relPair(`天盘${hostLabel}(客动)`, host, `地盘${hostLabel}(主守)`, hostDi);
    const dayHourRel = hStem ? relPair(`日干(${describeQimenStem(data.ganzhi.day)})`, host, `时干(${describeQimenStem(data.ganzhi.hour)})`, hP) : '';
    const fuShiRel = relPair('值符', fu, '值使', shi);
    const fuyin = (data.patternTags ?? []).some((t) => t.includes('伏吟'));
    const fuSide = fu && qimenSector(data.isYangDun, fu.gong), shiSide = shi && qimenSector(data.isYangDun, shi.gong);
    const harms = host ? collectHarms(data, host, [hostStem]) : [];
    const posture = fuyin || harms.includes('空亡') || (fuSide === '外' && shiSide === '外')
      ? '先缓后动/利主守（伏吟、逢空或外盘偏缓，待填实明朗再动）'
      : fuSide === '内' && shiSide === '内' && host && !harms.length ? `利客动（符使俱内且${hostLabel}无四害，宜主动推进）` : '审势择动（兼顾主客生克与条件落定再行）';
    return [
      `- 专轴[${TOPIC_LABELS.decision}]：${[guestHostStem, guestHostGong].filter(Boolean).join('；')}｜${[dayHourRel, fuShiRel].filter(Boolean).join('；')}。`,
      `- 节奏研判：符(${fu ? qimenPace(data.isYangDun, fu.gong) : '—'})/使(${shi ? qimenPace(data.isYangDun, shi.gong) : '—'})；${tagPalace(data, hostLabel, host, { compact, stems: [hostStem] })}→${posture}。`,
    ];
  },
};

/** 生成奇门遁甲 12 类占事专轴用神生克与四害紧凑区段（仅具象占事触发，通用问句返回空串）。 */
export function buildQimenTopicFocusBlock(data: QimenData, question: string, options?: { compact?: boolean; focusTopic?: QuestionTopic }): string {
  if (!data?.jiuGongGe?.length) return '';
  const topic = options?.focusTopic ?? resolveQimenFocusTopic(question);
  if (!topic || topic === 'general') return '';
  const lines = [...TOPIC_BUILDERS[topic](data, Boolean(options?.compact))];
  if (topic !== 'guaishen' && parseQuestionContext(question).allTopics?.includes('guaishen')) {
    lines.push('- 医疗边界：奇门仅作传统象意参考，非医疗诊断，身体不适请及时就医。');
  }
  return lines.length ? `【奇门专轴用神生克】\n${lines.join('\n')}` : '';
}
