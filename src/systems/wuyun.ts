import type { z } from 'zod';
import type { wuyunInput } from '../schemas/index';
import {
  calculateWuyunLiuqi,
  evaluateWuyunDepressionsAndRevenge,
  findLiuqiStepAt,
  formatWuyunLiuqiPromptFacts,
  WUYUN_OVERCOMES as OVERCOMES,
  type WuyunDepressionRevengeAnalysis,
} from './wuyun/index';
import { isKe } from './ganzhi-foundation';
import { stripNegatedClauses, stripQuestionBackground } from './question-context';
import { assertSavedSnapshotMatch } from '../core/snapshot-verify';
import type { PromptMeta } from '../prompt/prompt-meta';
import { formatSchoolGuidance, resolvePromptSelection } from '../prompt/prompt-selection';
import { formatSchoolAlgorithmSection } from './school-algorithms/format';
import { evaluateWuyunSchoolAlgorithms } from './school-algorithms/wuyun';
import {
  formatClassicExcerpts,
  formatReferenceClassics,
  type ReferenceClassicEntry,
} from './classics/types';
import { selectWuyunClassics } from './classics/wuyun';
import reference from './wuyun-reference.json';
import { digestWuyunLiuqi } from './situation-digest/wuyun';
import type { DigestRecord } from './situation-digest/types';
import { buildWuyunTopicFocus, wuyunStepFocus } from './wuyun/topic-focus';
import { parseIsoTimestamp } from './shared/fixed-offset-time';

type Input = z.infer<typeof wuyunInput>;
type Result = ReturnType<typeof calculateWuyunLiuqi>;

/** 结合当前占时、所问季节与年度运气特征，前置标定所在「第X运·第X之气」、主客胜复及太过不及制衡定性（纯渲染期函数）。 */
export function buildWuyunKeyVerdict(
  result: Result,
  now: string,
  question = '',
  shengFu: WuyunDepressionRevengeAnalysis['shengFu'] = evaluateWuyunDepressionsAndRevenge(result).shengFu,
  requested = wuyunStepFocus(result, question, now),
): string {
  const el = result.annualMovement.element;
  const revengeEl = shengFu.revengeElement;
  const revengeMoves = result.movementSteps.filter((s) => shengFu.revengeMovementSteps.includes(s.order));
  const revengeQi = result.qiSteps.filter((s) => shengFu.revengeQiSteps.includes(s.order));
  const revengeAnchor = [
    revengeMoves.map((m) => `${m.label}客${m.guestMovement.toneName}${m.guestMovement.element}`).join('、'),
    revengeQi.map(step => {
      const { hostQi, guestQi, label, hostGuestRelation } = step;
      if (hostQi.name === guestQi.name) return `${label}主客${guestQi.name}同气`;
      if (hostGuestRelation.fireOrder) return `${label}主${hostQi.name}/客${guestQi.name}（${hostGuestRelation.fireOrder}）`;
      return `${label}客${guestQi.name}`;
    }).join('、'),
  ].filter(Boolean).join('与');
  const hasTwoFireThirdQi = Boolean(result.qiSteps[2]?.hostGuestRelation.fireOrder);
  const revengeDetail = revengeAnchor
    ? hasTwoFireThirdQi && revengeQi.length === 1 && revengeQi[0]?.order === 4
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
  const semanticQ = requested.text;
  const ts = parseIsoTimestamp(now);
  const pickedOrders = new Set(requested.orders);
  const hasSpecificTimeCue = pickedOrders.size > 0 || /(?:今日|今天|目前|现在|\d{1,2}月|大寒)/u.test(semanticQ);
  const isAnnualOverviewOnly = semanticQ.trim().length > 0 && !hasSpecificTimeCue;
  let timingText = requested.note;
  if ((!timingText || /今天|今日/.test(semanticQ)) && Number.isFinite(ts)) {
    const bjDate = new Date(ts + 8 * 3_600_000).toISOString().slice(0, 10);
    const qiStep = findLiuqiStepAt(result.qiSteps, ts);
    const moveStep = result.movementSteps.find((s) => s.gregorianStart && s.gregorianEnd && bjDate >= s.gregorianStart && bjDate <= s.gregorianEnd);
    if (isAnnualOverviewOnly) {
      timingText = '问全年运气须综观五步六气全盘（勿偏执单一步位）；';
    } else if (qiStep || moveStep) {
      const moveProgress = (() => {
        if (!moveStep?.gregorianStart || !moveStep.gregorianEnd) return '';
        const bjMid = Date.parse(`${bjDate}T00:00:00Z`);
        const startMid = Date.parse(`${moveStep.gregorianStart}T00:00:00Z`);
        const endMid = Date.parse(`${moveStep.gregorianEnd}T00:00:00Z`);
        if (!Number.isFinite(bjMid) || !Number.isFinite(startMid) || !Number.isFinite(endMid)) return '';
        return `·已过${Math.max(0, Math.round((bjMid - startMid) / 86_400_000))}天/距交运约${Math.max(0, Math.round((endMid - bjMid) / 86_400_000))}天`;
      })();
      const qiProgress = qiStep?.boundaryTime
        ? `·已过${Math.max(0, Math.floor((ts - qiStep.boundaryTime.startTimestamp) / 86_400_000))}天/距下步交节约${Math.max(0, Math.ceil((qiStep.boundaryTime.endTimestampExclusive - ts) / 86_400_000))}天`
        : '';
      const mDesc = moveStep ? `${moveStep.label}（主${moveStep.hostMovement.toneName}/客${moveStep.guestMovement.toneName}·${moveStep.hostGuestRelation.kind}${moveProgress}）` : '';
      const qDesc = qiStep ? `${qiStep.label}（主${qiStep.hostQi.name}/客${qiStep.guestQi.name}${qiStep.guestRole ? `·${qiStep.guestRole}` : ''}·${qiStep.hostGuestRelation.kind}${qiProgress}）` : '';
      timingText += `当令坐标（${bjDate}）：${[mDesc, qDesc].filter(Boolean).join(' · ')}；`;
    } else if (result.qiSteps[0]?.boundaryTime) {
      timingText += `当前日期（${bjDate}）未落入本运气年度交节区间；`;
    }
  }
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
    `核心定性：${timingText}年度运势属${result.annualRelation.kind}${conformText}。`,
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
  const digestLines = digestWuyunLiuqi(result as unknown as DigestRecord);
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
  const requested = wuyunStepFocus(result, question, now);
  const keyVerdict = buildWuyunKeyVerdict(result, now, question, depressionRevenge.shengFu, requested);
  const { shengFu, depression } = depressionRevenge;
  const triggerText = depression.depressionTriggers.length
    ? `；郁发触发：${depression.depressionTriggers.join('；')}`
    : '';
  const revengeParts = [
    shengFu.revengeMovementSteps.length ? `复气客运见第${shengFu.revengeMovementSteps.join('、')}运` : '',
    shengFu.revengeQiSteps.length ? `复气客气见第${shengFu.revengeQiSteps.join('、')}之气` : '',
  ].filter(Boolean);
  const revengeStepText = revengeParts.length ? `（${revengeParts.join('；')}）` : '';
  const depressionLine = `- 五郁与胜复机制：${shengFu.summary}${revengeStepText}；当运五郁治则「${depression.rule.treatmentPrinciple}」（${depression.rule.clinicalGuidance}）${triggerText}。`;
  const topicFocus = buildWuyunTopicFocus(result, depressionRevenge, now, question, options, requested);
  const nowMs = parseIsoTimestamp(now);
  const user = [
    digestLines.length ? `【局势要点】\n${digestLines.join('\n')}` : '',
    `【年度运气资料】\n${keyVerdict}\n${depressionLine}\n${formatWuyunLiuqiPromptFacts(result, question, Number.isFinite(nowMs) ? nowMs : undefined)}${yearSwitchNote ? `\n${yearSwitchNote}` : ''}${constitutionLine ? `\n${constitutionLine}` : ''}${divergenceNote ? `\n${divergenceNote}` : ''}`,
    topicFocus,
    selection ? `【解读选择】\n${selection.section}` : '',
    formatSchoolAlgorithmSection(evaluateWuyunSchoolAlgorithms(result, options?.schools, parseIsoTimestamp(now))),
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
  const depressionRevenge = evaluateWuyunDepressionsAndRevenge(result);
  return {
    data: { input: input.wuyun, chart: result, depressionRevenge },
    summary: { title: '五运六气', tags: [result.input.yearGanZhi, `${result.annualMovement.name}${result.annualMovement.strength}`, `司天：${result.sitian.name}`, `在泉：${result.zaiquan.name}`], lines: [result.calendarDateStatus, result.annualRelation.basis] },
    prompt: buildPrompt(result, input.question, input.prompt, now, depressionRevenge),
    promptMeta: buildWuyunPromptMeta(),
  };
}

export function promptForWuyun(data: Record<string, unknown>, input: Input, now: string) {
  const result = calculateWuyunLiuqi(input.wuyun);
  const depressionRevenge = evaluateWuyunDepressionsAndRevenge(result);
  assertSavedSnapshotMatch(data, { input: input.wuyun, chart: result, depressionRevenge }, '五运六气盘面或五郁胜复与起盘资料不一致。');
  return buildPrompt(result, input.question, input.prompt, now, depressionRevenge);
}
