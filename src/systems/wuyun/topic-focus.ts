import { isGenericOverviewOnly, parseQuestionContext, stripNegatedClauses, stripQuestionBackground } from '../question-context';
import type { WuyunDepressionRevengeAnalysis } from './shengfu';
import { evaluateWuyunClimateProfile, matchConstitutionWithClimate } from './climate-profile';
import { findLiuqiStepAt } from './index';
import type { LiuqiStep, WuyunElement, WuyunLiuqiCalculation } from './types';

type ThemeKey = 'shengfu' | 'bias' | 'farming' | 'emotion' | 'constitution';

const ELEMENT_CLIMATE: Record<WuyunElement, string> = {
  木: '风木升发',
  火: '暑热炎上',
  土: '湿土濡滞',
  金: '燥金清肃',
  水: '寒水凝藏',
};

const CONSTITUTION_RE = /(阳虚|阴虚|痰湿|湿热|气虚|血虚|偏寒|偏热|平和|气郁|血瘀|特禀)/u;

function pickSeasonalOrders(question: string): number[] {
  const orders = new Set<number>();
  if (/春/u.test(question)) { orders.add(1); orders.add(2); }
  if (/长夏/u.test(question)) orders.add(4);
  else if (/夏/u.test(question)) { orders.add(2); orders.add(3); orders.add(4); }
  if (/秋/u.test(question)) { orders.add(4); orders.add(5); }
  if (/冬/u.test(question)) { orders.add(5); orders.add(6); }
  if (/上半年/u.test(question)) { orders.add(1); orders.add(2); orders.add(3); }
  if (/下半年/u.test(question)) { orders.add(4); orders.add(5); orders.add(6); }
  const stepMap: Array<[RegExp, number]> = [
    [/初之气/u, 1], [/二之气/u, 2], [/三之气/u, 3], [/四之气/u, 4], [/五之气/u, 5], [/终之气/u, 6],
  ];
  for (const [re, order] of stepMap) if (re.test(question)) orders.add(order);
  return [...orders].sort((a, b) => a - b);
}

function formatQiBrief(step: LiuqiStep): string {
  const fire = step.hostGuestRelation.fireOrder ? `·${step.hostGuestRelation.fireOrder}` : '';
  const dates = step.boundaryTime ? `${step.boundaryTime.startBeijing.slice(5, 10)}~${step.boundaryTime.endBeijingExclusive.slice(5, 10)}` : '';
  return `${step.label}(${dates ? `${dates}·` : ''}主${step.hostQi.name}/客${step.guestQi.name}·${step.hostGuestRelation.kind}${fire})`;
}

function detectTheme(rawQuestion: string, semantic: string): ThemeKey | undefined {
  const ctx = parseQuestionContext(rawQuestion);
  if (/五郁|胜复|郁发|复气|来复|太过|不及|平气|交司|郁滞|胜气/u.test(semantic)) return 'shengfu';
  if (/寒热|燥湿|偏寒|偏热|偏燥|偏湿|外寒内热|寒包火|水火|二火|暑热|温燥|寒燥|气候偏性/u.test(semantic)) return 'bias';
  if (/情绪|心情|肝郁|焦虑|失眠|睡眠|作息|熬夜|精神|情志|疏肝|静心|脾气|心烦/u.test(semantic)) return 'emotion';
  if (
    ctx.inferredTopic === 'guaishen'
    || CONSTITUTION_RE.test(semantic)
    || /养生|调养|调理|保健|防病|体质|食养|脏腑|脾胃|肺|肝|心|肾|长夏|上半年|下半年|[春夏秋冬]|[初二三四五终]之气/u.test(semantic)
  ) {
    return 'constitution';
  }
  if (/气候|物候|农事|农业|种植|耕作|雨湿|风沙|干旱|高温|冷暖|天气|雨水/u.test(semantic)) return 'farming';
  return undefined;
}

/** 根据问句主题生成【运气占事专轴】；空问句或纯通用泛问返回空串。 */
export function buildWuyunTopicFocus(
  result: WuyunLiuqiCalculation,
  depressionRevenge: WuyunDepressionRevengeAnalysis,
  now: string,
  question: string,
): string {
  const q = question.trim();
  if (!q) return '';
  const baseQ = stripQuestionBackground(q);
  const semantic = stripNegatedClauses(baseQ);
  if (!semantic.trim() || isGenericOverviewOnly(semantic)) return '';
  const theme = detectTheme(q, semantic);
  if (!theme) return '';

  const { annualMovement, sitian, zaiquan, annualRelation, qiSteps } = result;
  const { shengFu, depression } = depressionRevenge;

  const mismatchSteps = qiSteps.filter((s) =>
    s.hostGuestRelation.kind === '主克客'
    || s.hostGuestRelation.kind === '客克主'
    || Boolean(s.hostGuestRelation.fireOrder && !s.hostGuestRelation.fireOrder.includes('顺')));
  const hyperFireSteps = qiSteps.filter((s) => Boolean(s.hostGuestRelation.fireOrder?.includes('顺')));
  const seasonOrders = pickSeasonalOrders(semantic);
  const seasonSteps = seasonOrders.length ? qiSteps.filter((s) => seasonOrders.includes(s.order)) : [];
  const ts = Date.parse(now);
  const currentStep = Number.isFinite(ts) ? findLiuqiStepAt(qiSteps, ts) : undefined;

  const revengeStepsText = shengFu.revengeQiSteps.length
    ? shengFu.revengeQiSteps.map((o) => qiSteps[o - 1]).filter(Boolean).map(formatQiBrief).join('、')
    : '无同气客气单步';
  const mismatchText = mismatchSteps.length
    ? mismatchSteps.map(formatQiBrief).join('、')
    : '六步未见主客相克失和';
  const fireText = hyperFireSteps.length
    ? `；二火顺亢步位：${hyperFireSteps.map(formatQiBrief).join('、')}`
    : '';
  const constMatch = CONSTITUTION_RE.exec(semantic)?.[1];
  const climateProfile = evaluateWuyunClimateProfile(annualMovement.element, annualMovement.strength, sitian.name, zaiquan.name);
  const constNote = constMatch
    ? `问及「${constMatch}」体质：${matchConstitutionWithClimate(constMatch, climateProfile)}`
    : `未提供个体体质，${climateProfile.summary}，须按偏寒/偏热及当下虚实分型参看（切忌套用统一温补或寒凉方案）`;
  const nonMedical = '（非医疗边界：本专轴仅作传统运气节律与生活调摄参考，严禁作医疗诊断或开具药方）';

  const baseCoord = `岁运${annualMovement.name}(${annualMovement.element}·${annualMovement.strength})，司天${sitian.name}(${sitian.element})、在泉${zaiquan.name}(${zaiquan.element})，年运${annualRelation.kind}`;

  if (theme === 'shengfu') {
    const triggers = depression.depressionTriggers.length ? depression.depressionTriggers.join('；') : '岁运未受司天在泉直接克制';
    return [
      '【运气占事专轴·五郁胜复关键观测期】',
      `${baseCoord}；胜复机制：${shengFu.summary}`,
      `五郁治则「${depression.rule.treatmentPrinciple}」（${depression.rule.clinicalGuidance}）；触发条件：${triggers}；复气观测窗：${revengeStepsText}；失和步位：${mismatchText}${fireText}。${nonMedical}`,
    ].join('\n');
  }

  if (theme === 'bias') {
    const stepScope = seasonSteps.length ? `所问时段聚焦：${seasonSteps.map(formatQiBrief).join('、')}` : `失和与二火重点步位：${mismatchText}${fireText}`;
    const waterFireNote = annualMovement.element === '水' && annualMovement.strength === '太过' && sitian.element === '火'
      ? '；上半年水寒外束兼君火内淫呈“寒包火（外寒内热）”复合偏性，下半年需兼防在泉偏燥/寒叠加'
      : '';
    return [
      '【运气占事专轴·寒热燥湿偏性判断】',
      `${baseCoord}：中运主${ELEMENT_CLIMATE[annualMovement.element]}（${annualMovement.strength}），上半年司天偏${ELEMENT_CLIMATE[sitian.element]}，下半年在泉偏${ELEMENT_CLIMATE[zaiquan.element]}${waterFireNote}。`,
      `${stepScope}；${constNote}。${nonMedical}`,
    ].join('\n');
  }

  if (theme === 'farming') {
    const stepFocus = seasonSteps.length
      ? `所问农事时段：${seasonSteps.map(formatQiBrief).join('、')}`
      : currentStep
        ? `当前交节坐标：${formatQiBrief(currentStep)}；全年失和异常点：${mismatchText}${fireText}`
        : `全年失和波动步位：${mismatchText}${fireText}`;
    return [
      '【运气占事专轴·气候物候农事节奏】',
      `${baseCoord}：全年大候中运主${ELEMENT_CLIMATE[annualMovement.element]}，上半年偏${ELEMENT_CLIMATE[sitian.element]}、下半年偏${ELEMENT_CLIMATE[zaiquan.element]}。`,
      `${stepFocus}；复气气候转折窗重点留意${revengeStepsText}（防非时寒热湿燥骤变影响物候节奏）。`,
    ].join('\n');
  }

  if (theme === 'emotion') {
    const focusStep = seasonSteps[0] ?? currentStep;
    const stepText = focusStep ? `当前/所问步位：${formatQiBrief(focusStep)}；` : '';
    return [
      '【运气占事专轴·情绪作息调摄】',
      `${baseCoord}；${stepText}五郁对应「${depression.rule.treatmentPrinciple}」（${depression.rule.clinicalGuidance}）。`,
      `重点防护失和及二火亢盛步位（${mismatchText}${fireText}）引发作息节律起伏与烦躁郁滞；${constNote}。${nonMedical}`,
    ].join('\n');
  }

  const targetStepText = seasonSteps.length
    ? `所问季节步位：${seasonSteps.map(formatQiBrief).join('、')}`
    : currentStep
      ? `当前节气步位：${formatQiBrief(currentStep)}`
      : `全年失和步位：${mismatchText}${fireText}`;
  return [
    '【运气占事专轴·体质与季节调养防病】',
    `${baseCoord}；${targetStepText}；五郁治则「${depression.rule.treatmentPrinciple}」，复气重点观测${revengeStepsText}。`,
    `失和与亢盛提示：${mismatchText}${fireText}；${constNote}。${nonMedical}`,
  ].join('\n');
}
