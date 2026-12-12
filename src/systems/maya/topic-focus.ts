import { parseQuestionContext, stripNegatedClauses, stripQuestionBackground, type QuestionTopic } from '../question-context';
import { civilYmdFromIso, resolveIsMinor, sanitizeMinorRomanceWording } from '../minor-guard';
import type { SynastryRelationship } from '../focus-presets';
import type { KinNode, MayaData } from '../maya';

type FocusTopic = Exclude<QuestionTopic, 'general'>;
type RelContext = 'parentChild' | 'workCollab' | 'romance' | 'general';

function detectMayaMinor(data: MayaData, question: string): boolean {
  const refCivil = data.input.targetDate ?? civilYmdFromIso(data.dailyTransit.date, true);
  return resolveIsMinor({ births: [data.input.person1, data.input.person2], ref: refCivil, question });
}

const TOPIC_TITLES: Record<FocusTopic, string> = {
  shiye: '事业',
  caifu: '财富',
  ganqing: '感情',
  guaishen: '健康',
  academic: '学业',
  house: '家宅',
  travel: '出行',
  lost: '失物',
  litigation: '官非',
  family: '家庭',
  social: '人际',
  decision: '抉择',
};

const analogId = (sealId: number) => ((18 - sealId) % 20 + 20) % 20 + 1;
const antipodeId = (sealId: number) => (sealId - 1 + 10) % 20 + 1;
const wavespellIdx = (kin: number) => Math.floor((kin - 1) / 13) + 1;

function resolveRelContext(topic: QuestionTopic, semantic: string, rel?: SynastryRelationship, isMinor = false): RelContext {
  if (rel === 'children' || rel === 'parents') return 'parentChild';
  if (topic === 'family' && rel !== 'marriage' && rel !== 'inlaws' && /(?:亲子|育儿|孩子|子女|儿子|女儿|父母|长辈|带娃)/.test(semantic)) {
    return 'parentChild';
  }
  if (rel === 'workplace' || rel === 'career' || rel === 'mentor' || topic === 'shiye' || topic === 'caifu' || topic === 'social') {
    return 'workCollab';
  }
  if (!isMinor && (rel === 'marriage' || topic === 'ganqing')) return 'romance';
  return 'general';
}

function describeResonance(data: MayaData, other: KinNode, fallbackComposite?: string): string {
  const tags: string[] = [];
  if (wavespellIdx(other.kin) === data.wavespell.index) tags.push('同波符');
  if (other.tone.id === data.tone.id) tags.push(`同${data.tone.nameZh}调性`);
  if (other.seal.id === data.seal.id) tags.push('同图腾');
  if (other.seal.id === analogId(data.seal.id)) tags.push('支持位共振');
  if (other.seal.id === antipodeId(data.seal.id)) tags.push('挑战位张力');
  if (other.kin + data.kin === 261) tags.push('隐藏推动共振');
  if (other.seal.id === data.oracle.guide.seal.id) tags.push('指引位呼应');
  return tags.length ? tags.join('、') : (fallbackComposite ? `跨能量共振(合成${fallbackComposite})` : '跨能量互动');
}

function formatTimingLine(data: MayaData): string {
  const { personalYear: yr, dailyTransit: tr } = data;
  const yrText = yr.status === 'active'
    ? `流年Kin ${yr.personalYearKin}${yr.node.fullName}（${yr.cycle.castleName}第${yr.cycle.yearInWavespell13}/13年·${yr.wavespellSeal.nameZh}波符，与本命${describeResonance(data, yr.node)}）`
    : '流年尚未启运（目标日早于出生日）';
  const trText = `当日Kin ${tr.dayKin}${tr.dayNode.fullName}（与本命${describeResonance(data, tr.dayNode, tr.compositeNode.fullName)}，合成Kin ${tr.compositeKin}${tr.compositeNode.fullName}）`;
  return `${yrText}；${trText}`;
}

/** 生成玛雅 13 月亮历 12 类占事专轴与双人合盘转译区块；通用或空问题返回空串（合盘模式含泛问兜底）。 */
export function buildMayaTopicFocusBlock(data: MayaData, question: string): string {
  const trimmed = question.trim();
  if (!trimmed) return '';
  const ctx = parseQuestionContext(trimmed);
  const isSynastry = data.mode === 'synastry' && Boolean(data.composite);
  if (ctx.inferredTopic === 'general' && !isSynastry) return '';
  const semantic = stripNegatedClauses(stripQuestionBackground(trimmed));
  const isMinor = detectMayaMinor(data, trimmed);

  const { seal, tone, wavespell, castle, oracle } = data;
  const family = data.earthFamilyZh.replace(/（[A-Za-z][^）]*）/g, '');
  const natalCore = `本命${tone.nameZh}${seal.nameZh}(Kin ${data.kin}${data.isGap ? '·GAP激活门' : ''})居${wavespell.nameZh}第${wavespell.day}/13天，隶属${castle.nameZh}(${castle.themeZh})与${family}`;
  const oraclePair = `指引「${oracle.guide.fullName}」/支持「${oracle.analog.fullName}」/挑战「${oracle.antipode.fullName}」/隐藏推动「${oracle.occult.fullName}」`;
  const timingLine = formatTimingLine(data);
  const titleLabel = ctx.inferredTopic === 'general'
    ? '双人合盘'
    : (isMinor && ctx.inferredTopic === 'ganqing' ? '同伴人际' : TOPIC_TITLES[ctx.inferredTopic as FocusTopic]);

  if (isSynastry && data.composite) {
    const c = data.composite;
    const relCtx = resolveRelContext(ctx.inferredTopic, semantic, ctx.synastryRelationship, isMinor);
    const relCue = relCtx === 'parentChild'
      ? '亲子共时解读（严守长幼界限）：依各自图腾天性与调性节奏分工引导，挑战位张力宜化作耐心试错空间而非强求一致'
      : relCtx === 'workCollab'
        ? '职场共创分工：以合盘印记定共同目标，支持位接手日常协同、挑战位互补风控盲区、指引位把控节奏方向'
        : relCtx === 'romance'
          ? '亲密关系共时：支持位滋养情感默契，挑战位与隐藏推动提示在磨合张力中保持各自调性呼吸感'
          : '双人共时重在依循合盘印记与各自波符节拍互相补位';
    const healthDisclaimer = ctx.inferredTopic === 'guaishen' ? '（共时节律参考，非医疗诊断）' : '';
    const line2 = `${data.person1Name}(${tone.nameZh}${seal.nameZh}) × ${c.partnerName}(${c.partnerFullName}) → 合盘Kin ${c.compositeKin}「${c.compositeNode.fullName}」（${c.relationshipHints.join('；')}）。`;
    const line3 = `${relCue}；${timingLine}。${healthDisclaimer}`;
    const block = [`【玛雅占事专轴·${titleLabel}】`, line2, line3].join('\n');
    return isMinor ? sanitizeMinorRomanceWording(block) : block;
  }

  const topic = ctx.inferredTopic as FocusTopic;

  let line2 = '';
  let line3 = '';

  switch (topic) {
    case 'shiye':
      line2 = `${natalCore}；事业驱动核心为「${seal.powerZh}·${seal.actionZh}」与${tone.nameZh}「${tone.powerZh}」，借${oracle.guide.fullName}指引定方向、凭${oracle.analog.fullName}汇拢助力。`;
      line3 = `事业破局留意挑战位${oracle.antipode.fullName}与隐藏推动${oracle.occult.fullName}；${timingLine}。`;
      break;
    case 'caifu':
      line2 = `${natalCore}；财富与价值显化依托「${seal.keywords.slice(0, 2).join('、')}」及${tone.nameZh}调性「${tone.actionZh}」，以${oracle.analog.fullName}稳固资源互换。`;
      line3 = `防耗损需留心挑战位${oracle.antipode.fullName}带来的盲区试炼，发掘${oracle.occult.fullName}隐性潜能；${timingLine}。`;
      break;
    case 'ganqing':
      line2 = isMinor
        ? `${natalCore}；同伴人际互动呈现${tone.nameZh}「${tone.essenceZh}」与${seal.nameZh}「${seal.essenceZh}」，${oracle.analog.fullName}主友善共鸣、${oracle.antipode.fullName}反映相处磨合课题。`
        : `${natalCore}；情感互动呈现${tone.nameZh}「${tone.essenceZh}」与${seal.nameZh}「${seal.essenceZh}」，${oracle.analog.fullName}提供温暖共鸣、${oracle.antipode.fullName}反映相处张力课题。`;
      line3 = `五方启示（${oraclePair}）提示以「${seal.actionZh}」取代控制；${timingLine}。`;
      break;
    case 'guaishen':
      line2 = `玛雅共时节律参考（非医疗诊断）：${natalCore}；身心舒展重在顺应${tone.nameZh}「${tone.keywords[0] ?? tone.essenceZh}」节律与${seal.nameZh}「${seal.essenceZh}」释放压力。`;
      line3 = `以支持位${oracle.analog.fullName}温和蓄能，忌在挑战位${oracle.antipode.fullName}或GAP高能日强行超载透支；${timingLine}。`;
      break;
    case 'academic':
      line2 = `${natalCore}；治学抓手在${wavespell.nameZh}（${wavespell.seal.powerZh}）第${wavespell.day}天课题与${tone.nameZh}「${tone.actionZh}」梳理力，参${oracle.guide.fullName}导学定重点。`;
      line3 = `卡点拆解借${oracle.antipode.fullName}倒逼查漏、${oracle.occult.fullName}激发顿悟；${timingLine}。`;
      break;
    case 'house':
      line2 = `${natalCore}；居处空间宜呼应${seal.directionZh}方位与「${seal.essenceZh}」氛围，依${family}特质营造安顿感。`;
      line3 = `以${oracle.analog.fullName}为居室收纳布置参考，顺${wavespell.nameZh}节奏安排搬迁或整修；${timingLine}。`;
      break;
    case 'travel':
      line2 = `${natalCore}；出行方位参本命${seal.directionZh}（${seal.nameZh}·${seal.actionZh}）与${wavespell.nameZh}阶段意图，顺${tone.nameZh}步调安排行止。`;
      line3 = `沿途应变借${oracle.guide.fullName}指引与${oracle.occult.fullName}隐性顺风，挑战位${oracle.antipode.fullName}方位留足余量；${timingLine}。`;
      break;
    case 'lost':
      line2 = `${natalCore}；寻物线索参本命${seal.directionZh}方位及「${seal.keywords.slice(0, 2).join('、')}」场景意象，结合${oracle.occult.fullName}（隐蔽角落/反方向）回溯动线。`;
      line3 = `五方神谕（${oraclePair}）提示静心降躁后再搜寻；${timingLine}。`;
      break;
    case 'litigation':
      line2 = `${natalCore}；争议交涉以${tone.nameZh}「${tone.powerZh}」定调、凭${seal.nameZh}「${seal.powerZh}」理清事实，借${oracle.guide.fullName}校准立场。`;
      line3 = `对手压力来自挑战位${oracle.antipode.fullName}，破局暗手在隐藏推动${oracle.occult.fullName}；${timingLine}。`;
      break;
    case 'family':
      line2 = `${natalCore}；家庭沟通（严守长幼界限）顺应${seal.nameZh}「${seal.actionZh}」与${oracle.analog.fullName}体谅，以${tone.nameZh}节奏安顿各自立场。`;
      line3 = `遇代际分歧宜借${oracle.guide.fullName}柔化表达、避开挑战位${oracle.antipode.fullName}硬顶；${timingLine}。`;
      break;
    case 'social':
      line2 = `${natalCore}；人际协作依托${family}定位与${seal.nameZh}「${seal.keywords[0] ?? seal.powerZh}」，${oracle.analog.fullName}主天然契合伙伴。`;
      line3 = `交际磨合参${oracle.antipode.fullName}拓展不同视角、${oracle.occult.fullName}促成跨界连结；${timingLine}。`;
      break;
    case 'decision':
      line2 = `${natalCore}；抉择准绳紧扣${wavespell.nameZh}第${wavespell.day}天目标与「${seal.powerZh}」本心，由${oracle.guide.fullName}指引拍板方向。`;
      line3 = `权衡${oracle.analog.fullName}（顺势省力面）与${oracle.antipode.fullName}（破框挑战面），参${oracle.occult.fullName}暗线启发；${timingLine}。`;
      break;
  }

  const secTopic = (ctx.allTopics ?? []).find((t) => {
    if (t === 'general' || t === topic) return false;
    const tLabel = isMinor && t === 'ganqing' ? '同伴人际' : TOPIC_TITLES[t as FocusTopic];
    return tLabel !== titleLabel;
  }) as FocusTopic | undefined;
  const secTitle = secTopic ? (isMinor && secTopic === 'ganqing' ? '同伴人际' : TOPIC_TITLES[secTopic]) : '';
  const secHint = secTitle
    ? `｜兼看·${secTitle}${secTopic === 'guaishen' ? '(非医疗)' : ''}：同参指引${oracle.guide.fullName}/支持${oracle.analog.fullName}/挑战${oracle.antipode.fullName}`
    : '';
  const block = [`【玛雅占事专轴·${titleLabel}】`, line2, `${line3}${secHint}`].join('\n');
  return isMinor ? sanitizeMinorRomanceWording(block) : block;
}
