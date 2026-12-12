import { getSeasonState, isKe, isSheng } from '../calendar';
import { parseQuestionContext, type QuestionTopic } from '../question-context';
import type { generateMeihuaChart } from './chart';

export type MeihuaData = ReturnType<typeof generateMeihuaChart>;
type FocusTopic = Exclude<QuestionTopic, 'general'>;

interface TrigramAxis {
  dir: string;
  organ: string;
  item: string;
  doc: string;
  place: string;
  tone: string;
}

const TRIGRAM_AXIS: Record<string, TrigramAxis> = {
  乾: { dir: '西北', organ: '头首肺骨', item: '圆硬金玉贵重器', doc: '决断批文/上位指令', place: '高亢公门或金属器旁', tone: '刚健主导' },
  坎: { dir: '正北', organ: '耳肾水液', item: '暗袋车舟水液器', doc: '隐秘协议/流转凭证', place: '近水低洼或阴暗隐处', tone: '隐忧深藏' },
  艮: { dir: '东北', organ: '手背脾胃鼻', item: '土石匣盒桌柜物', doc: '界限留档/暂停条款', place: '墙角门阙或阶石储柜旁', tone: '阻隔观望' },
  震: { dir: '正东', organ: '足肝神经', item: '竹木声响车器', doc: '突发通知/快讯文书', place: '林木通道或喧动处', tone: '迅疾波动' },
  巽: { dir: '东南', organ: '股肱气道肝胆', item: '绳帛长直木纸件', doc: '契约书信/风闻消息', place: '花木通风处或廊道', tone: '委婉游移' },
  离: { dir: '正南', organ: '目心血脉', item: '证件电子发光物', doc: '文书考卷/证照牌匾', place: '向阳亮处或灯灶旁', tone: '明丽外显' },
  坤: { dir: '西南', organ: '腹脾胃肌肉', item: '布帛箱包方柔物', doc: '地产户籍/承托契据', place: '田土低平或软垫储物处', tone: '包容缓行' },
  兑: { dir: '正西', organ: '口齿肺咽', item: '金属带口器皿', doc: '口头说合/交涉条约', place: '水泽岸边或聚谈饮食处', tone: '言语交涉' },
};

const WUXING_ORGAN: Record<string, { organ: string; nurture: string }> = {
  木: { organ: '肝胆筋脉', nurture: '疏泄条达、舒缓作息' },
  火: { organ: '心血目脉', nurture: '静心养阴、节制焦躁' },
  土: { organ: '脾胃消化', nurture: '温煦运化、规律饮食' },
  金: { organ: '肺系呼吸皮毛', nurture: '润燥肃降、调匀呼吸' },
  水: { organ: '肾泌水液耳窍', nurture: '滋潜温养、避免过劳耗神' },
};

const SHENG_MOTHER: Record<string, string> = { 木: '水', 火: '木', 土: '火', 金: '土', 水: '金' };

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

function relLabel(otherElem: string, tiElem: string): '比和' | '生体' | '体克' | '克体' | '泄体' {
  if (otherElem === tiElem) return '比和';
  if (isSheng(otherElem, tiElem)) return '生体';
  if (isKe(tiElem, otherElem)) return '体克';
  if (isKe(otherElem, tiElem)) return '克体';
  return '泄体';
}

function isFavorableRel(rel: ReturnType<typeof relLabel>, tiStrong: boolean): boolean {
  return rel === '生体' || rel === '比和' || (rel === '体克' && tiStrong);
}

/** 根据所问事项与梅花主互变体用、月令及八卦方位生成 2-3 行占事专轴；通用或空问题返回空串。 */
export function buildMeihuaTopicFocusBlock(data: MeihuaData, question: string): string {
  const trimmed = question.trim();
  if (!trimmed) return '';
  const ctx = parseQuestionContext(trimmed);
  if (ctx.inferredTopic === 'general') return '';
  const topic = ctx.inferredTopic as FocusTopic;

  const { tiGua: ti, yongGua: yong, interTiGua: iTi, interYongGua: iYong, changedTiGua: cTi, changedYongGua: cYong } = data;
  const tiSeason = data.analysis.tiSeasonState;
  const yongSeason = data.analysis.yongSeasonState;
  const tiStrong = tiSeason === '旺' || tiSeason === '相';
  const cYongStrong = ['旺', '相'].includes(getSeasonState(cYong.element, data.analysis.monthBranch));
  const mainRel = relLabel(yong.element, ti.element);
  const iTiRel = relLabel(iTi.element, ti.element);
  const iYongRel = relLabel(iYong.element, ti.element);
  const chgRel = relLabel(cYong.element, cTi.element);

  const yongMeta = TRIGRAM_AXIS[yong.name];
  const chgMeta = TRIGRAM_AXIS[cYong.name];
  const motherElem = SHENG_MOTHER[ti.element] ?? ti.element;
  const movingUpper = data.movingYao.position >= 4;
  const yaoLayerCue = movingUpper ? '四至上爻动（外位/高处/远端）' : '初至三爻动（内位/低处/近身）';

  const drainSlots = [
    { role: '主用', gua: yong, rel: mainRel },
    { role: '体互', gua: iTi, rel: iTiRel },
    { role: '用互', gua: iYong, rel: iYongRel },
    { role: '变用', gua: cYong, rel: chgRel },
  ].filter((s) => s.rel === '克体' || s.rel === '泄体');

  const midTone = iTiRel === '克体' || iTiRel === '泄体' || iYongRel === '克体' || iYongRel === '泄体'
    ? `互卦${iTi.name}(${iTiRel})/${iYong.name}(${iYongRel})中段有折耗`
    : `互卦${iTi.name}(${iTiRel})/${iYong.name}(${iYongRel})承接顺畅`;
  const endTone = isFavorableRel(chgRel, tiStrong)
    ? `终局变用${cYong.name}${cYong.element}(${chgRel})收束有利`
    : `终局变用${cYong.name}${cYong.element}(${chgRel}${cYongStrong ? '·旺相' : ''})需防后期耗压`;

  let line2 = '';
  let line3 = '';

  switch (topic) {
    case 'shiye':
      line2 = `体${ti.name}(${ti.element}·${tiSeason})对主用${yong.name}(${yong.element}·${mainRel})：${isFavorableRel(mainRel, tiStrong) ? '体气胜用或得生助，事权与推进抓手在己方' : '用卦克泄或体衰耗力，外部考核与事务压身偏重'}；用象指向「${yongMeta?.doc ?? ''}」。`;
      line3 = `${midTone}，${endTone}；方位利${yongMeta?.dir ?? ''}与变用${chgMeta?.dir ?? ''}，${tiStrong ? '宜主动担责定拍' : `宜先借${motherElem}气贵人/文书资质蓄势再进`}。`;
      break;
    case 'caifu': {
      const wealthState = mainRel === '体克'
        ? tiStrong ? '体旺克用为我能胜财，有主动获利之象' : '主卦体克用但体衰，防贪多反耗、勉强垫资'
        : mainRel === '生体' || mainRel === '比和'
          ? '用生体或比和，财源易于聚拢或顺势入账'
          : '用克体或体生用，防开支暗漏、回款迟滞';
      const lossCue = drainSlots.length
        ? `折耗点见${drainSlots.map((s) => `${s.role}${s.gua.name}(${s.rel})`).join('、')}`
        : '主互变未见明显破耗克泄';
      line2 = `体胜财判：体${ti.name}(${ti.element}·${tiSeason})与财用${yong.name}(${yong.element}·${yongSeason}·${mainRel})，${wealthState}。`;
      line3 = `${lossCue}，${endTone}；求财方位与象意看${yongMeta?.dir ?? ''}（${yongMeta?.place ?? ''}），慎防后期${cYong.name}${cYong.element}端额外耗费。`;
      break;
    }
    case 'ganqing':
      line2 = `主互变互动：体${ti.name}(${ti.element})与用${yong.name}(${yong.element}·${mainRel}·${yongMeta?.tone ?? ''})，${mainRel === '生体' || mainRel === '比和' ? '对方回应贴近、情感易呼应' : mainRel === '泄体' ? '己方主动倾注偏多' : mainRel === '克体' ? '易有态度压迫或冷暖摩擦' : '己方偏主导但需顾对方感受'}。`;
      line3 = `${midTone}，${endTone}；留意${yong.name}（${yongMeta?.tone ?? ''}）与变用${cYong.name}（${chgMeta?.tone ?? ''}）相处节奏变化。`;
      break;
    case 'guaishen': {
      const tiOrgan = WUXING_ORGAN[ti.element];
      const drainOrgans = [...new Set(drainSlots.map((s) => `${s.gua.element}(${WUXING_ORGAN[s.gua.element]?.organ ?? ''}·${s.rel})`))];
      const motherOrgan = WUXING_ORGAN[motherElem];
      line2 = `传统易象脏腑倾向参考（非医疗诊断）：体卦${ti.name}${ti.element}(${tiSeason})主${tiOrgan?.organ ?? ''}；${drainOrgans.length ? `卦中克泄之气在${drainOrgans.join('、')}，提示对应部位易受牵动消耗` : '主互变未见强克泄，整体气机偏平缓'}。`;
      line3 = `生体调理象：宜取${motherElem}气（${motherOrgan?.nurture ?? ''}）扶助体元，兼顺${tiOrgan?.nurture ?? ''}；第${data.movingYao.position}爻动主关注${yongMeta?.organ ?? ''}作息负荷。`;
      break;
    }
    case 'lost': {
      const easyFind = mainRel === '生体' || mainRel === '比和' || chgRel === '生体' || chgRel === '比和';
      line2 = `寻物难易：主用${yong.name}(${mainRel})、变用${cYong.name}(${chgRel})，${easyFind ? '生体或比和入卦，多主未远、尚有寻回线索' : '克泄体气偏重且无回生，防移位散失或寻觅周折'}；${yaoLayerCue}。`;
      line3 = `方位与物象：先查用卦${yongMeta?.dir ?? ''}方（${yongMeta?.place ?? ''}，物象${yongMeta?.item ?? ''}），次参变用${chgMeta?.dir ?? ''}方（${chgMeta?.place ?? ''}）。`;
      break;
    }
    case 'litigation':
      line2 = `主客胜负轴：体${ti.name}(我方·${tiSeason})对用${yong.name}(对方/讼端·${yongSeason}·${mainRel})，${mainRel === '生体' || mainRel === '比和' ? '对方理势顾己或易促成调解' : mainRel === '体克' && tiStrong ? '我方占主动但仍须备齐凭据' : '用克泄或体衰受掣，慎防流程拖累'}。`;
      line3 = `${midTone}，${endTone}；文书/对方方位线索看${yongMeta?.dir ?? ''}（${yongMeta?.doc ?? ''}）与变用${chgMeta?.dir ?? ''}。`;
      break;
    case 'academic':
      line2 = `学业考评轴：体${ti.name}(${ti.element}·${tiSeason})受用${yong.name}(${yong.element}·${mainRel})，${isFavorableRel(mainRel, tiStrong) ? '审题思路与临场承压较稳' : '防科目薄弱环克泄分神'}；${[ti, yong, iTi, iYong, cYong].some((g) => g.name === '离' || g.name === '巽') ? '卦带离/巽文书条理之象，利文字梳理与复盘' : `宜补${motherElem}气印绶基础`}。`;
      line3 = `${midTone}，${endTone}；备考宜守${motherElem}气静定之方，防考前临时改弦耗神。`;
      break;
    case 'house':
      line2 = `人宅相生轴：体${ti.name}(居者·${tiSeason})对用${yong.name}(宅象·${mainRel})，${mainRel === '生体' || mainRel === '比和' ? '宅气养人、格局安稳' : mainRel === '体克' ? '宅可用但需亲力打理整修' : '居处气场对居者有损耗压迫'}。`;
      line3 = `方位察看：用卦${yong.name}${yongMeta?.dir ?? ''}与变用${cYong.name}${chgMeta?.dir ?? ''}对应${yongMeta?.place ?? ''}（兼顾${chgMeta?.place ?? ''}）；${endTone}。`;
      break;
    case 'travel':
      line2 = `出行顺阻轴：体${ti.name}(${tiSeason})往用${yong.name}(${yongMeta?.dir ?? ''}·${mainRel})，${isFavorableRel(mainRel, tiStrong) ? '途程助力足、行程可控' : '外途克泄较重，防行程变更或水土劳顿'}；${yaoLayerCue}。`;
      line3 = `方位与变数：主看${yongMeta?.dir ?? ''}、变向${chgMeta?.dir ?? ''}（变用${cYong.name}呈${chgRel}），${midTone}，留足缓冲余量。`;
      break;
    case 'family':
      line2 = `家室伦理轴：体${ti.name}(${ti.element}·${tiSeason})与用${yong.name}(${yong.element}·${mainRel})，${mainRel === '生体' || mainRel === '比和' ? '家人气场相应、重在互相托举' : '沟通易现立场错位或劳心牵挂'}；互卦呈${iTi.name}/${iYong.name}之象。`;
      line3 = `${midTone}，${endTone}；沟通宜顺${yong.name}(${yongMeta?.tone ?? ''})特质疏导，避免硬碰。`;
      break;
    case 'social':
      line2 = `合作交际轴：体${ti.name}(我方·${tiSeason})对用${yong.name}(彼方·${mainRel})，${mainRel === '生体' || mainRel === '比和' ? '合作意愿合拍、易借外力' : mainRel === '体克' ? '宜由我方定规矩把控节奏' : '防单向付出或议价受压'}。`;
      line3 = `${midTone}，${endTone}；对接重在「${yongMeta?.doc ?? ''}」，方位参${yongMeta?.dir ?? ''}。`;
      break;
    case 'decision':
      line2 = `进退取舍轴：体${ti.name}(${ti.element}·${tiSeason})对用${yong.name}(${yong.element}·${mainRel})，${isFavorableRel(mainRel, tiStrong) && isFavorableRel(chgRel, tiStrong) ? '主变俱护体元，可顺势拍板推进' : !tiStrong && drainSlots.length >= 2 ? '体衰且克泄多见，宜缓动蓄势待生体之期' : '主互变强弱互见，宜先试小步再定全局'}。`;
      line3 = `${midTone}，${endTone}；备选方向参用卦${yongMeta?.dir ?? ''}与变用${chgMeta?.dir ?? ''}。`;
      break;
  }

  return [`【梅花占事专轴·${TOPIC_TITLES[topic]}】`, line2, line3].join('\n');
}
