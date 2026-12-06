import type { z } from 'zod';
import type { wuyunInput } from '../schemas/index';
import { calculateWuyunLiuqi, formatWuyunLiuqiFacts } from './wuyun/index';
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

type Input = z.infer<typeof wuyunInput>;
type Result = ReturnType<typeof calculateWuyunLiuqi>;

function buildPrompt(result: Result, question: string, options: Input['prompt'], now: string) {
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
        selectWuyunClassics([movementFactor, `${result.sitian.name}司天`, `${result.zaiquan.name}在泉`]),
        '典籍片段',
        { showEmptyNote: true },
      )
    : '';
  const digestLines = buildMethodSituationDigest('wuyun-liuqi', result, question);
  const prevYearLabel = result.input.year === 1 ? '公元前1年' : `${(result.input.year ?? 0) - 1}年`;
  const yearSwitchHint = result.input.year !== undefined
    ? `若所问事项发生在该公历年（${result.input.year}年）大寒节令（约1月20日）之前，仍属上一干支年度（${prevYearLabel}运气盘）之终之气，不可误用次年岁运。`
    : '五运六气年度以大寒节令为界，不按公历元旦或正月初一换年。';
  const user = [
    `【传统依据】\n按年干支定岁运、司天在泉及五步主客运、六步主客气；区分传统交司日期与现代节气参考时刻。${yearSwitchHint}`,
    digestLines.length ? `【局势要点】\n${digestLines.join('\n')}` : '',
    `【时间】\n提示词时间：${now}。`,
    `【年度运气资料】\n${formatWuyunLiuqiFacts(result)}`,
    `【适用边界】\n${result.limitations.join('\n')}`,
    selection ? `【解读选择】\n${selection.section}` : '',
    formatSchoolAlgorithmSection(evaluateWuyunSchoolAlgorithms(result, options?.schools)),
    schoolText,
    classics,
    classicExcerpts,
    `【任务】\n结合所问事项说明岁运、司天在泉与各阶段主客关系，标明传统口径、交司条件与适用边界。${selection ? `\n${selection.task}` : ''}\n年度传统模型不能推断个人诊断、疾病风险或治疗方案；病候与治则材料仅作传统文献背景。`,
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
  return {
    data: { input: input.wuyun, chart },
    summary: { title: '五运六气', tags: [result.input.yearGanZhi, `${result.annualMovement.name}${result.annualMovement.strength}`, `司天：${result.sitian.name}`, `在泉：${result.zaiquan.name}`], lines: [result.calendarDateStatus, result.annualRelation.basis] },
    prompt: buildPrompt(result, input.question, input.prompt, now),
    promptMeta: buildWuyunPromptMeta(),
  };
}

export function promptForWuyun(data: Record<string, unknown>, input: Input, now: string) {
  const result = calculateWuyunLiuqi(input.wuyun);
  const expected = result;
  const { guestMovementDivergentSteps: _steps, ...historical } = expected;
  const limitations = [...historical.limitations];
  limitations[2] = '客运五步太少依《素问·六元正纪大论》及吴谦《运气要诀》“重角羽”口径推演（部分后世注本如《类经图翼》另依十干太少直替，除丁壬年外四五运不同）。';
  if (!sameJsonValue(data.chart, expected) && !sameJsonValue(data.chart, { ...historical, limitations })) throw snapshotTampered('五运六气盘面与年份或年干支不一致。');
  return buildPrompt(result, input.question, input.prompt, now);
}
