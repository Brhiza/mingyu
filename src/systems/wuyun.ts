import type { z } from 'zod';
import type { wuyunInput } from '../schemas/index';
import {
  calculateWuyunLiuqi,
  evaluateWuyunDepressionsAndRevenge,
  findLiuqiStepAt,
  formatWuyunLiuqiPromptFacts,
  WUYUN_CHILD_OF as CHILD_OF,
  WUYUN_OVERCOME_BY as OVERCOME_BY,
  WUYUN_OVERCOMES as OVERCOMES,
  type WuyunDepressionRevengeAnalysis,
} from './wuyun/index';
import { isKe } from './ganzhi-foundation';
import { stripNegatedClauses, stripQuestionBackground } from './question-context';
import { sameJsonValue } from '../core/json-value';
import { snapshotTampered } from '../core/snapshot-verify';
import type { PromptMeta } from '../prompt/prompt-meta';
import { formatSchoolGuidance, resolvePromptSelection } from '../prompt/prompt-selection';
import { evaluateWuyunSchoolAlgorithms, formatSchoolAlgorithmSection } from './school-algorithms';
import {
  formatClassicExcerpts,
  formatReferenceClassics,
  type ReferenceClassicEntry,
} from './classics/types';
import { selectWuyunClassics } from './classics/wuyun';
import reference from './wuyun-reference.json';
import { buildMethodSituationDigest } from './situation-digest';
import { buildWuyunTopicFocus } from './wuyun/topic-focus';

type Input = z.infer<typeof wuyunInput>;
type Result = ReturnType<typeof calculateWuyunLiuqi>;

/** 结合当前占时、所问季节与年度运气特征，前置标定所在「第X运·第X之气」、主客胜复及太过不及制衡定性（纯渲染期函数）。 */
export function buildWuyunKeyVerdict(
  result: Result,
  now: string,
  question = '',
  shengFu: WuyunDepressionRevengeAnalysis['shengFu'] = evaluateWuyunDepressionsAndRevenge(result).shengFu,
): string {
  const el = result.annualMovement.element;
  const revengeEl = shengFu.revengeElement;
  const revengeMove = result.movementSteps.find((s) => s.guestMovement.element === revengeEl);
  const revengeQi = result.qiSteps.find((s) => s.hostQi.element === revengeEl && s.guestQi.element === revengeEl)
    ?? result.qiSteps.find((s) => s.guestQi.element === revengeEl);
  const revengeAnchor = [
    revengeMove ? `${revengeMove.label}客${revengeMove.guestMovement.toneName}${revengeMove.guestMovement.element}` : '',
    revengeQi ? `${revengeQi.label}${revengeQi.hostQi.element === revengeQi.guestQi.element ? `主客${revengeQi.guestQi.name}同气` : `客${revengeQi.guestQi.name}`}` : '',
  ].filter(Boolean).join('与');
  const hasTwoFireThirdQi = Boolean(result.qiSteps[2]?.hostGuestRelation.fireOrder);
  const revengeDetail = revengeAnchor
    ? hasTwoFireThirdQi && revengeQi?.order === 4
      ? `（复气观察窗在${revengeAnchor}段；惟前段三之气二火并临偏热，须视实测是否先现寒胜伤火，若三之气暑热偏亢而非寒极，则四之气太阴湿土主常规暑湿困脾，不机械套作“寒极土复”）`
      : `（复气应期重点观察${revengeAnchor}段）`
    : '';
  const shengFuRule = result.annualMovement.strength === '太过'
    ? isKe(result.sitian.element, el)
      ? `${el}运太过易乘所胜「${OVERCOMES[el]}」，喜司天${result.sitian.name}(${result.sitian.element})克运制化`
      : isKe(el, result.sitian.element)
        ? `${el}运太过易乘所胜「${OVERCOMES[el]}」，且克司天${result.sitian.name}(${result.sitian.element})（运克司天为「${result.annualRelation.kind}」，相乘非「天刑」；太过原则上有胜无必复，惟${el === '水' ? '寒水' : `${el}气`}亢极乘${OVERCOMES[el]}过甚方感复气「${revengeEl}」来复${revengeDetail}）`
        : `${el}运太过易乘所胜「${OVERCOMES[el]}」，当辨司天${result.sitian.name}(${result.sitian.element})助运或泄耗之变`
    : `${el}运不及则胜气「${shengFu.victoryElement}」易乘虚而行，胜甚则子气「${revengeEl}」来复${revengeDetail}`;
  const conformText = result.annualConformities.names.length ? `，符会：${result.annualConformities.names.join('、')}` : '';
  const semanticQ = stripNegatedClauses(stripQuestionBackground(question));
  const ts = Date.parse(now);
  const hasSpecificTimeCue = /(?:今日|今天|目前|现在|\d{1,2}月|[春夏秋冬]|上半年|下半年|[初二三四五终]之气)/u.test(semanticQ);
  const isAnnualOverviewOnly = semanticQ.trim().length > 0 && !hasSpecificTimeCue;
  let timingText = '';
  if (Number.isFinite(ts)) {
    const bjDate = new Date(ts + 8 * 3_600_000).toISOString().slice(0, 10);
    const qiStep = findLiuqiStepAt(result.qiSteps, ts);
    const moveStep = result.movementSteps.find((s) => s.gregorianStart && s.gregorianEnd && bjDate >= s.gregorianStart && bjDate <= s.gregorianEnd);
    if (isAnnualOverviewOnly) {
      timingText = '问全年运气须综观五步六气全盘（勿偏执单一步位）；';
    } else if (qiStep || moveStep) {
      const mDesc = moveStep ? `${moveStep.label}（主${moveStep.hostMovement.toneName}/客${moveStep.guestMovement.toneName}·${moveStep.hostGuestRelation.kind}）` : '';
      const qDesc = qiStep ? `${qiStep.label}（主${qiStep.hostQi.name}/客${qiStep.guestQi.name}${qiStep.guestRole ? `·${qiStep.guestRole}` : ''}·${qiStep.hostGuestRelation.kind}）` : '';
      timingText = `当令坐标（${bjDate}）：${[mDesc, qDesc].filter(Boolean).join(' · ')}；`;
    } else if (result.qiSteps[0]?.boundaryTime) {
      timingText = `当前日期（${bjDate}）未落入本运气年度交节区间；`;
    }
  }
  const pickedOrders = new Set<number>();
  if (/春/u.test(semanticQ)) { pickedOrders.add(1); pickedOrders.add(2); }
  if (/长夏/u.test(semanticQ)) pickedOrders.add(4);
  else if (/夏/u.test(semanticQ)) { pickedOrders.add(2); pickedOrders.add(3); pickedOrders.add(4); }
  if (/秋/u.test(semanticQ)) { pickedOrders.add(4); pickedOrders.add(5); }
  if (/冬/u.test(semanticQ)) { pickedOrders.add(5); pickedOrders.add(6); }
  if (/上半年/u.test(semanticQ)) { pickedOrders.add(1); pickedOrders.add(2); pickedOrders.add(3); }
  if (/下半年/u.test(semanticQ)) { pickedOrders.add(4); pickedOrders.add(5); pickedOrders.add(6); }
  const formatStepFocus = (s: Result['qiSteps'][number]) => {
    const kind = s.hostGuestRelation.kind;
    const fireOrder = s.hostGuestRelation.fireOrder;
    const classicOrderTag = kind === '主克客'
      ? '·主胜逆'
      : kind === '客克主'
        ? '·客胜从(客气克主气·仍防受制)'
        : fireOrder
          ? (fireOrder.includes('顺') ? `·二火并临·${fireOrder}（暑热叠加防热淫）` : `·二火逆临·${fireOrder}`)
          : '';
    const role = s.guestRole ? `·${s.guestRole}` : '';
    return `${s.label}(主${s.hostQi.name}/客${s.guestQi.name}${role}·${kind}${classicOrderTag})`;
  };
  let focusText = '';
  if (pickedOrders.size) {
    const pickedSteps = result.qiSteps.filter((s) => pickedOrders.has(s.order));
    if (pickedSteps.length) focusText = `所问时段聚焦：${pickedSteps.map(formatStepFocus).join('｜')}；`;
  } else {
    const mismatchSteps = result.qiSteps.filter((s) =>
      s.hostGuestRelation.kind === '主克客'
      || s.hostGuestRelation.kind === '客克主'
      || Boolean(s.hostGuestRelation.fireOrder && !s.hostGuestRelation.fireOrder.includes('顺')));
    const hyperFireSteps = result.qiSteps.filter((s) => Boolean(s.hostGuestRelation.fireOrder?.includes('顺')));
    const parts: string[] = [];
    if (mismatchSteps.length) parts.push(`年度主客不相得步位：${mismatchSteps.map(formatStepFocus).join('｜')}`);
    if (hyperFireSteps.length) parts.push(`二火同气顺亢步位（非不相得，惟防暑热亢盛）：${hyperFireSteps.map(formatStepFocus).join('｜')}`);
    if (parts.length) focusText = `${parts.join('；')}；`;
  }
  const lines = [
    `核心定性：${timingText.replace(/；$/u, '')}${timingText ? '；' : ''}年度运势属${result.annualRelation.kind}${conformText}。`,
    ...(focusText ? [`- ${focusText.replace(/；$/u, '')}。`] : []),
    `- 胜复规律：${shengFuRule}。`,
  ];
  return lines.join('\n');
}

function elHintByMovement(annualMovement: Result['annualMovement']): string {
  return `未提供个体体质，须按偏寒/偏热及当下主症分型参看上文年度运气偏性（当年岁运呈「${annualMovement.name}」·${annualMovement.element}运${annualMovement.strength}），勿套用统一食养方案`;
}

function buildPrompt(
  result: Result,
  question: string,
  options: Input['prompt'],
  now: string,
  depressionRevenge = evaluateWuyunDepressionsAndRevenge(result),
) {
  const selection = resolvePromptSelection('wuyun-liuqi', options, 'yearly');
  const schoolText = formatSchoolGuidance(options?.schools, reference.schools);
  const classics = options?.includeClassics
    ? formatReferenceClassics(
        reference.classics as readonly ReferenceClassicEntry[],
        (entry) => {
          if (entry.id === 'wuyun-year-stem-and-six-qi') {
            const matched = Boolean(
              result.input.yearGanZhi
                && result.annualMovement?.name
                && result.sitian?.name
                && result.zaiquan?.name,
            );
            return {
              matched,
              matchedCondition: `年度运气盘岁干支 ${result.input.yearGanZhi}，岁运${result.annualMovement.name}${result.annualMovement.strength}、司天${result.sitian.name}、在泉${result.zaiquan.name}`,
            };
          }
          return false;
        },
        '经典依据',
      )
    : '';
  const movementFactor = { 土: '甲己化土', 金: '乙庚化金', 水: '丙辛化水', 木: '丁壬化木', 火: '戊癸化火' }[result.annualMovement.element];
  const classicExcerpts = options?.includeClassics
    ? formatClassicExcerpts(
        selectWuyunClassics([
          movementFactor,
          `${result.sitian.name}司天`,
          `${result.zaiquan.name}在泉`,
          ...(result.pathomechanism.pingQiConditions.length ? ['五运平气'] : []),
        ]),
        '典籍片段',
        { showEmptyNote: true },
      )
    : '';
  const digestLines = buildMethodSituationDigest('wuyun-liuqi', result, question);
  const prevYearLabel = result.input.year === 1 ? '公元前1年' : `${(result.input.year ?? 0) - 1}年`;
  const yearSwitchNote = result.input.year !== undefined ? `大寒前属${prevYearLabel}运气盘。` : '';
  const semanticPromptQ = stripNegatedClauses(stripQuestionBackground(question));
  const showMethodFootnotes = Boolean(options?.schools?.length || /重角羽|类经图翼|直替|流派|口径|算法/u.test(semanticPromptQ));
  const divergenceNote = showMethodFootnotes
    ? `客运按“重角羽”口径（较直替法${result.guestMovementDivergentSteps.length ? `第${result.guestMovementDivergentSteps.join('、')}运太少不同` : '五步太少一致'}）。`
    : '';
  const constitutionLine = semanticPromptQ && !/(?:阳虚|阴虚|痰湿|湿热|气虚|血虚|偏寒|偏热|平和|气郁|血瘀|特禀)/u.test(semanticPromptQ)
    ? `未指明个体体质：${elHintByMovement(result.annualMovement)}。`
    : '';
  const keyVerdict = buildWuyunKeyVerdict(result, now, question, depressionRevenge.shengFu);
  const { shengFu, depression } = depressionRevenge;
  const triggerText = depression.depressionTriggers.length
    ? `；郁发触发：${depression.depressionTriggers.join('；')}`
    : '';
  const revengeStepText = shengFu.revengeQiSteps.length
    ? `（复气客气见第${shengFu.revengeQiSteps.join('、')}之气）`
    : '';
  const depressionLine = `- 五郁与胜复机制：${shengFu.summary}${revengeStepText}；当运五郁治则「${depression.rule.treatmentPrinciple}」（${depression.rule.clinicalGuidance}）${triggerText}。`;
  const topicFocus = buildWuyunTopicFocus(result, depressionRevenge, now, question);
  const user = [
    digestLines.length ? `【局势要点】\n${digestLines.join('\n')}` : '',
    `【年度运气资料】\n${keyVerdict}\n${depressionLine}\n${formatWuyunLiuqiPromptFacts(result, question)}${yearSwitchNote ? `\n${yearSwitchNote}` : ''}${constitutionLine ? `\n${constitutionLine}` : ''}${divergenceNote ? `\n${divergenceNote}` : ''}`,
    topicFocus,
    selection ? `【解读选择】\n${selection.section}` : '',
    formatSchoolAlgorithmSection(evaluateWuyunSchoolAlgorithms(result, options?.schools)),
    schoolText,
    classics,
    classicExcerpts,
    `【问题】\n${question}`,
  ].filter(Boolean).join('\n\n');
  return { text: user };
}

export function buildWuyunPromptMeta(): PromptMeta {
  return {
    uncertainTime: false,
    hasTiming: true,
    isPaginated: false,
    hasExactCrossBalance: false,
  };
}

export function wuyun(input: Input, now: string) {
  const result = calculateWuyunLiuqi(input.wuyun);
  const chart = result;
  const depressionRevenge = evaluateWuyunDepressionsAndRevenge(result);
  return {
    data: { input: input.wuyun, chart, depressionRevenge },
    summary: { title: '五运六气', tags: [result.input.yearGanZhi, `${result.annualMovement.name}${result.annualMovement.strength}`, `司天：${result.sitian.name}`, `在泉：${result.zaiquan.name}`], lines: [result.calendarDateStatus, result.annualRelation.basis] },
    prompt: buildPrompt(result, input.question, input.prompt, now, depressionRevenge),
    promptMeta: buildWuyunPromptMeta(),
  };
}

export function promptForWuyun(data: Record<string, unknown>, input: Input, now: string) {
  const result = calculateWuyunLiuqi(input.wuyun);
  const expected = result;
  const expectedDepressionRevenge = evaluateWuyunDepressionsAndRevenge(result);
  const { guestMovementDivergentSteps: _steps, ...historical } = expected;
  const limitations = [...historical.limitations];
  limitations[2] = '客运五步太少依《素问·六元正纪大论》及吴谦《运气要诀》“重角羽”口径推演（部分后世注本如《类经图翼》另依十干太少直替，除丁壬年外四五运不同）。';
  if (!sameJsonValue(data.chart, expected) && !sameJsonValue(data.chart, { ...historical, limitations })) throw snapshotTampered('五运六气盘面与年份或年干支不一致。');
  if (data.depressionRevenge !== undefined && !sameJsonValue(data.depressionRevenge, expectedDepressionRevenge)) {
    throw snapshotTampered('五运六气五郁胜复分析与盘面不一致。');
  }
  return buildPrompt(result, input.question, input.prompt, now, expectedDepressionRevenge);
}
