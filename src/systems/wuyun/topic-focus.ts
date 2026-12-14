import { isGenericOverviewOnly, parseQuestionContext, stripNegatedClauses, stripQuestionBackground } from '../question-context';
import type { WuyunDepressionRevengeAnalysis } from './shengfu';
import { evaluateWuyunClimateProfile, matchConstitutionWithClimate } from './climate-profile';
import { findLiuqiStepAt } from './index';
import { beijingQuestionDates } from '../shared/question-dates';
import { civilDateTimeToUtcTimestamp, formatCivilDate, parseIsoTimestamp } from '../shared/fixed-offset-time';
import tables from './data/annual-model.json';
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

export function pickSeasonalOrders(question: string): number[] {
  question = question.replace(/春节|中秋节?|青春/gu, ' ');
  const orders = new Set<number>();
  // 先按节令定位。春分、夏至等不能再当宽泛的春、夏季重复匹配。
  for (const [index, terms] of tables.CANONICAL_QI_STEP_SOLAR_TERMS.entries()) {
    for (const term of terms) {
      if (!question.includes(term)) continue;
      question = question.replace(new RegExp('(?:节气)?' + term + '(?:节气|交节)?(前后|前夕|之前|以前|前|当天|当日|之后|后)?', 'gu'), (match, when: string | undefined) => {
        // “雨水多”“有小雪”等天气词不据此定位节令。
        if (!when && /^(雨水|小雪|大雪)$/u.test(match)) return match;
        const crossing = terms[0] === term && when && /前|当天|当日/u.test(when);
        if (crossing && index > 0) orders.add(index);
        // 大寒以前属于上一年度，不能套本年终之气。
        if (!crossing || /前后|当天|当日/u.test(when)) orders.add(index + 1);
        return '';
      });
    }
  }
  // 四季按四立起，运气年从大寒起。冬令在首尾各占一段，不能只取立冬以后。
  const sequence = tables.CANONICAL_QI_STEP_SOLAR_TERMS.flatMap((terms, i) =>
    terms.map(name => ({ name, order: i + 1 })));
  const seasonText = question.replaceAll('长夏', '');
  let season = '冬';
  for (const { name, order } of sequence) {
    if (/^立[春夏秋冬]$/u.test(name)) season = name.slice(1);
    if (seasonText.includes(season)) orders.add(order);
  }
  if (/长夏/u.test(question)) orders.add(4);
  if (/上半年/u.test(question)) { orders.add(1); orders.add(2); orders.add(3); }
  if (/下半年/u.test(question)) { orders.add(4); orders.add(5); orders.add(6); }
  const stepMap: Array<[RegExp, number]> = [
    [/初之气/u, 1], [/二之气/u, 2], [/三之气/u, 3], [/四之气/u, 4], [/五之气/u, 5], [/终之气/u, 6],
  ];
  for (const [re, order] of stepMap) if (re.test(question)) orders.add(order);
  return [...orders].sort((a, b) => a - b);
}

/** 问期只定位已排的六气，绝不以当下步位补另一个运气年。 */
export function wuyunStepFocus(result: WuyunLiuqiCalculation, question: string, now: string) {
  const ts = parseIsoTimestamp(now);
  const dates = Number.isFinite(ts) ? beijingQuestionDates(question, ts, result.input.year) : undefined;
  const text = dates?.text ?? stripNegatedClauses(stripQuestionBackground(question));
  // 明确公历半年时按公历日期交集。未指公历的上、下半年仍从司天/在泉分三步。
  if (dates && !dates.note) {
    const halves = text.matchAll(/(?:(\d{4}|去|今|明|后)年\s*)?公历\s*(?:(\d{4}|去|今|明|后)年)?\s*([上下])半年/gu);
    for (const [, before, after, half] of halves) {
      const label = after ?? before;
      const offsets = new Map([['去', -1], ['今', 0], ['明', 1], ['后', 2]]);
      const year = !label ? result.input.year : offsets.has(label)
        ? new Date(ts + 8 * 3_600_000).getUTCFullYear() + offsets.get(label)! : Number(label);
      if (!year || year < 1900 || year > 2199) return { text, orders: [], note: '公历半年缺少可定位的公历年，不能据干支推定。' };
      const upper = half === '上';
      const start = { year, month: upper ? 1 : 7, day: 1 }, end = { year, month: upper ? 6 : 12, day: upper ? 30 : 31 };
      dates.intervals.push({ start, end, from: civilDateTimeToUtcTimestamp(start, 8), until: civilDateTimeToUtcTimestamp(end, 8) + 86_400_000 });
    }
  }
  if (dates && (dates.note || dates.intervals.length)) {
    const first = result.qiSteps[0]?.boundaryTime;
    const last = result.qiSteps.at(-1)?.boundaryTime;
    const note = dates.note ?? '所问公历：' + dates.intervals.map(({ start, end }) =>
      formatCivilDate(start) + (start === end ? '' : '至' + formatCivilDate(end))).join('、') + '。';
    const orders = result.qiSteps.filter(({ boundaryTime }) => boundaryTime && dates.intervals.some(
      ({ from, until }) => boundaryTime.startTimestamp < until && boundaryTime.endTimestampExclusive > from,
    )).map(step => step.order);
    const limitation = !first || !last ? '本盘缺少完整年度交节时刻，仅列已有交集。'
      : !dates.intervals.length ? '未定位问期。'
        : !orders.length ? '问期未落入本运气年。'
          : dates.intervals.some(({ from, until }) => from < first.startTimestamp || until > last.endTimestampExclusive)
            ? '仅列本运气年内的交集。' : '';
    return { text, orders, note: note + limitation };
  }
  const orders = pickSeasonalOrders(text);
  const note = !orders.length && /大寒(?:节气|交节)?(?:前(?!后)|以前|之前)/u.test(text)
    ? '本年大寒交节前属上一运气年。' : '';
  return { text, orders, note };
}

function formatQiBrief(step: LiuqiStep): string {
  const fire = step.hostGuestRelation.fireOrder ? `·${step.hostGuestRelation.fireOrder}` : '';
  const dates = step.boundaryTime ? `北京时间[${step.boundaryTime.startBeijing}, ${step.boundaryTime.endBeijingExclusive})` : '';
  return `${step.label}(${dates ? `${dates}·` : ''}主${step.hostQi.name}/客${step.guestQi.name}·${step.hostGuestRelation.kind}${fire})`;
}

function detectTheme(rawQuestion: string, semantic: string): ThemeKey | undefined {
  const ctx = parseQuestionContext(rawQuestion);
  if (/五郁|胜复|郁发|复气|来复|太过|不及|平气|交司|郁滞|胜气/u.test(semantic)) return 'shengfu';
  if (/寒热|燥湿|偏寒|偏热|偏燥|偏湿|外寒内热|寒包火|水火|二火|暑热|温燥|寒燥|气候偏性/u.test(semantic)) return 'bias';
  if (/情绪|心情|肝郁|焦虑|失眠|睡眠|作息|熬夜|精神|情志|疏肝|静心|脾气|心烦/u.test(semantic)) return 'emotion';
  // 明确提问优先于天气和季节背景。「春季农事」与「雨水多，脾胃怎么调养」不可互换。
  if (CONSTITUTION_RE.test(semantic) || /养生|调养|调理|保健|防病|体质|食养|脏腑|脾胃|健康/u.test(semantic)) return 'constitution';
  if (/气候|物候|农事|农业|种植|耕作|雨湿|风沙|干旱|高温|冷暖|天气|雨水/u.test(semantic)) return 'farming';
  if (ctx.inferredTopic === 'guaishen' || /肺|肝|心|肾|长夏|上半年|下半年|[春夏秋冬]|[初二三四五终]之气/u.test(semantic)) return 'constitution';
  return undefined;
}

/** 明选身心或时机按运气盘自身口径取证，未选才从当次题意分流。 */
export function buildWuyunTopicFocus(
  result: WuyunLiuqiCalculation,
  depressionRevenge: WuyunDepressionRevengeAnalysis,
  now: string,
  question: string,
  selection?: { topicId?: string; subtopicId?: string },
  requested = wuyunStepFocus(result, question, now),
): string {
  const q = question.trim();
  if (selection?.topicId === 'general') return '';
  const baseQ = stripQuestionBackground(q);
  const semantic = stripNegatedClauses(baseQ);
  if (!selection?.topicId && (!semantic.trim() || isGenericOverviewOnly(semantic))) return '';
  const theme = selection?.topicId === 'timing' ? 'timing'
    : selection?.topicId === 'health'
      ? selection.subtopicId === 'emotion' || selection.subtopicId === 'routine' ? 'emotion' : 'constitution'
      : detectTheme(q, semantic);
  if (!theme) return '';
  if (requested.note && !requested.orders.length) {
    return '【运气占事专轴·问期限制】\n本年盘仅作背景，不以当前步位代替所问时段。';
  }

  const { annualMovement, sitian, zaiquan, annualRelation, qiSteps } = result;
  const { shengFu, depression } = depressionRevenge;

  const mismatchSteps = qiSteps.filter((s) =>
    s.hostGuestRelation.kind === '主克客'
    || s.hostGuestRelation.kind === '客克主'
    || Boolean(s.hostGuestRelation.fireOrder && !s.hostGuestRelation.fireOrder.includes('顺')));
  const hyperFireSteps = qiSteps.filter((s) => Boolean(s.hostGuestRelation.fireOrder?.includes('顺')));
  const seasonOrders = requested.orders;
  const seasonSteps = seasonOrders.length ? qiSteps.filter((s) => seasonOrders.includes(s.order)) : [];
  const ts = parseIsoTimestamp(now);
  const currentStep = Number.isFinite(ts) ? findLiuqiStepAt(qiSteps, ts) : undefined;

  if (theme === 'timing') {
    const phase = currentStep ? `参考时刻当令：${formatQiBrief(currentStep)}`
      : qiSteps.some(step => step.boundaryTime) ? '参考时刻未落在本运气年内' : '仅有干支年，不定位公历当令步位';
    const steps = seasonSteps.length ? seasonSteps : qiSteps;
    return [
      '【运气占事专轴·交节步位】',
      `${phase}。交接区间含起不含止，按盘面交节时刻为准。`,
      `${seasonSteps.length ? '所问时段' : '全年'}：${steps.map(formatQiBrief).join('、')}。仅作节律对照，不据步气推定唯一应期。`,
    ].join('\n');
  }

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
      ? `；上半年水寒外束兼${sitian.name}呈“寒包火（外寒内热）”复合偏性，下半年结合${zaiquan.name}在泉分步看`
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
    const focus = seasonSteps.length ? seasonSteps : currentStep ? [currentStep] : [];
    const stepText = focus.length ? `当前/所问步位：${focus.map(formatQiBrief).join('、')}；` : '';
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
