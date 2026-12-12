import { parseQuestionContext, type QuestionTopic } from '../question-context';
import { getTaiyiPalaces, getTaiyiSixteenGods } from './fixed-data';
import type { TaiyiResult } from './types';

export type TaiyiData = TaiyiResult & { hourDirectGate?: { gate?: string } };
type FocusTopic = Exclude<QuestionTopic, 'general'>;

const PALACES = getTaiyiPalaces();
const GOD_BY_BRANCH = Object.fromEntries(getTaiyiSixteenGods().map((g) => [g.branch, g.name]));

const POINT_DIR: Record<string, string> = {
  子: '正北', 丑: '东北偏北', 艮: '东北', 寅: '东北偏东',
  卯: '正东', 辰: '东南偏东', 巽: '东南', 巳: '东南偏南',
  午: '正南', 未: '西南偏南', 坤: '西南', 申: '西南偏西',
  酉: '正西', 戌: '西北偏西', 乾: '西北', 亥: '西北偏北',
};

const WUXING_ORGAN: Record<string, { organ: string; nurture: string }> = {
  木: { organ: '肝胆筋脉', nurture: '舒畅作息、疏泄气机' },
  火: { organ: '心血目脉', nurture: '静心养神、戒躁少熬' },
  土: { organ: '脾胃运化', nurture: '节饮食、规律作息' },
  金: { organ: '肺系呼吸', nurture: '润燥调息、避寒燥' },
  水: { organ: '肾泌水液', nurture: '节劳养精、温润护元' },
};

const TOPIC_TITLES: Record<FocusTopic, string> = {
  decision: '抉择', litigation: '官非', shiye: '事业', caifu: '求财',
  travel: '出行', guaishen: '健康', house: '家宅', lost: '失物',
  ganqing: '感情', academic: '学业', family: '家庭', social: '人际',
};

function palaceDir(palace: number): string {
  return palace === 5 ? '中五宫' : (PALACES[palace]?.dir ?? `第${palace}宫`);
}

function posTag(label: string, pos: string, palace: number): string {
  const dir = POINT_DIR[pos] ?? palaceDir(palace);
  const god = GOD_BY_BRANCH[pos] ?? '';
  return `${label}${pos}(${dir}${god ? `·${god}` : ''})`;
}

/** 根据所问事项与太乙主客定算、五将三门、迫击关格及十六神方位生成 2-3 行占事专轴；通用或空问题返回空串。 */
export function buildTaiyiTopicFocusBlock(data: TaiyiData, question: string): string {
  const trimmed = question.trim();
  if (!trimmed) return '';
  const ctx = parseQuestionContext(trimmed);
  if (ctx.inferredTopic === 'general') return '';
  const topic = ctx.inferredTopic as FocusTopic;

  const { host, guest, set, formations, outcome, initiative } = data.adjudication;
  const { threeGates, fiveGenerals } = data.conditions;
  const patternList = formations.map((f) => `${f.left}${f.classification}${f.right}`);
  const hasSevere = formations.some((f) => f.kind === '掩' || f.kind === '囚' || f.kind === '关');

  const stance = outcome === '主占优'
    ? '利主守（主算及主目格局占先，宜稳守既定根基、循章推进）'
    : outcome === '客占优'
      ? '利客攻（客算及客目势强，宜主动发起变更、破局或外拓）'
      : initiative === '俱恶取后' || hasSevere
        ? '主客俱受牵制，宜守正后发、慎防冒进'
        : '主客势均待审，宜先试小步再定攻守';

  const blockedDirs = [...new Set([
    ...formations.flatMap((f) => [
      f.eyePosition ? (POINT_DIR[f.eyePosition] ?? '') : palaceDir(f.leftPalace),
      f.targetPosition ? (POINT_DIR[f.targetPosition] ?? '') : palaceDir(f.rightPalace),
    ]),
    ...(fiveGenerals.blockedInCenterPalace?.length ? ['中五宫杜塞'] : []),
  ].filter(Boolean))];
  const avoidDirText = blockedDirs.length ? `避阻方位：${blockedDirs.join('、')}` : '八宫未见掩囚迫击关格塞阻';

  const countTag = (side: string, profile: typeof host) => {
    const missing = profile.missingThreePowers.join('/');
    const shortWarn = profile.count === 0 ? '无算/绝算' : profile.missingThreePowers.length >= 2 ? `短缺(${missing})` : missing || '三才俱';
    return `${side}算${profile.count}(${profile.length}·${profile.harmonized ? '和算' : '不和'}·${shortWarn})`;
  };
  const countsSummary = `${countTag('主', host)}，${countTag('客', guest)}，定算${data.setCount}(${set.length})`;
  const gateGeneralNote = `${threeGates.status}(直门${threeGates.directGate})·五将${fiveGenerals.launched ? '发' : '不发'}`;
  const godsCue = `${posTag('太乙', data.taiyiPosition, data.taiyiPalace)}、${posTag('文昌', data.wenChangPosition, data.wenChangPalace)}、${posTag('始击', data.shiJiPosition, data.shiJiPalace)}`;

  let line2 = '';
  let line3 = '';

  switch (topic) {
    case 'decision':
      line2 = `攻守定势：${stance}；${countsSummary}；${gateGeneralNote}${patternList.length ? `，格象见${patternList.slice(0, 3).join('、')}` : ''}。`;
      line3 = `${avoidDirText}；十六神提示：${godsCue}。`;
      break;
    case 'litigation':
      line2 = `讼局主客：${outcome === '主占优' ? '利主守应诉、稳握实证' : outcome === '客占优' ? '利客攻举证或主动提请交涉' : '主客拉锯待审，宜留调解余地'}；${countsSummary}。`;
      line3 = `制衡与避阻：${gateGeneralNote}${patternList.length ? `，防${patternList.slice(0, 2).join('、')}拖累` : ''}；${avoidDirText}；${godsCue}。`;
      break;
    case 'shiye': {
      const hostPace = host.length === '长算' ? '主长算利深耕守成' : '主短算宜快调稳守';
      const guestPace = guest.length === '长算' ? '客长算宜循序谋外' : '客短算利快进试探';
      line2 = `事势推演：${stance}；${countsSummary}（${hostPace}，${guestPace}）。`;
      line3 = `神目与门将：${gateGeneralNote}；${godsCue}；${avoidDirText}。`;
      break;
    }
    case 'caifu':
      line2 = `财局博弈：${countsSummary}，${outcome === '客占优' ? '利主动拓源或外求新财（利客攻）' : outcome === '主占优' ? '利守稳主业现金流与存量回款（利主守）' : '主客平衡，重在控风险敞口'}；${gateGeneralNote}。`;
      line3 = `${avoidDirText}；财目方位参${posTag('文昌', data.wenChangPosition, data.wenChangPalace)}与${posTag('始击', data.shiJiPosition, data.shiJiPalace)}。`;
      break;
    case 'travel':
      line2 = `行止态势：${threeGates.complete && fiveGenerals.launched ? '门具将发，利出行启程' : `${gateGeneralNote}，行程宜留缓冲防改期`}；${stance}。`;
      line3 = `${avoidDirText}（慎往受迫击格之方）；十六神方位：${godsCue}。`;
      break;
    case 'guaishen': {
      const taiyiWu = PALACES[data.taiyiPalace]?.wu ?? '土';
      const organ = WUXING_ORGAN[taiyiWu] ?? WUXING_ORGAN['土'];
      line2 = `传统太乙五行脏腑倾向参考（非医疗诊断）：太乙落${data.taiyiPalace}宫(${data.taiyiDir}·${taiyiWu})主${organ.organ}；${countsSummary}，${patternList.length ? `格象见${patternList.slice(0, 2).join('、')}提示留意气机偏耗` : '未见掩囚迫击重扰'}。`;
      line3 = `起居调理象：宜${organ.nurture}；${avoidDirText}；方位静养宜避${posTag('始击', data.shiJiPosition, data.shiJiPalace)}之扰。`;
      break;
    }
    case 'house':
      line2 = `宅运定局：太乙坐${data.taiyiPosition}(${data.taiyiDir}·${PALACES[data.taiyiPalace]?.gua ?? ''}卦)，${outcome === '主占优' ? '主方根基稳固（利主守居处安养）' : outcome === '客占优' ? '外气牵动较显（宜主动整修或焕新）' : '宅人相安宜微调'}；${gateGeneralNote}。`;
      line3 = `${avoidDirText}（动土置业避受阻宫位）；神位参考：${godsCue}。`;
      break;
    case 'lost':
      line2 = `寻物大势：${fiveGenerals.launched ? '五将已发、线索可循' : '五将未发或入中宫杜塞，防物件被遮蔽压住'}；${countsSummary}。`;
      line3 = `方位指向：先查${posTag('文昌', data.wenChangPosition, data.wenChangPalace)}与${posTag('太乙', data.taiyiPosition, data.taiyiPalace)}，外移线索参${posTag('始击', data.shiJiPosition, data.shiJiPalace)}。`;
      break;
    case 'ganqing':
      line2 = `关系主客：${countsSummary}；${host.harmonized && guest.harmonized ? '主客皆和算，情感步调易对齐' : !host.harmonized && !guest.harmonized ? '主客俱见不和，防固执或冷场误会' : `${host.harmonized ? '主方' : '客方'}和算更稳，宜由稳定方定沟通节奏`}。`;
      line3 = `${stance}；避开${blockedDirs.join('、') || '情绪对撞'}；十六神：${godsCue}。`;
      break;
    case 'academic':
      line2 = `文昌学业轴：${posTag('文昌', data.wenChangPosition, data.wenChangPalace)}与${posTag('太乙', data.taiyiPosition, data.taiyiPalace)}；${host.harmonized && fiveGenerals.launched ? '主算和畅且五将发，利考场发挥与文书呈报' : `${gateGeneralNote}，防审题卡壳，宜按长短算节奏稳扎稳打`}。`;
      line3 = `${avoidDirText}；主算${host.count}(${host.length})提示${host.count >= 11 ? '宜长线积累深耕' : '宜短平快抓重点提分'}。`;
      break;
    case 'family':
      line2 = `家室气势：${countsSummary}；${threeGates.complete ? '三门具、家宅门路顺畅' : `${threeGates.status}，防家内事务沟通卡顿`}；${stance}。`;
      line3 = `${avoidDirText}；十六神参考：${godsCue}。`;
      break;
    case 'social':
      line2 = `交际博弈：${stance}；${countsSummary}；${patternList.length ? `格象见${patternList.slice(0, 2).join('、')}（需防合作条件暗耗）` : '二目与四将无严重格击'}。`;
      line3 = `${avoidDirText}；往来对接方位参${godsCue}。`;
      break;
  }

  return [`【太乙占事专轴·${TOPIC_TITLES[topic]}】`, line2, line3].join('\n');
}
