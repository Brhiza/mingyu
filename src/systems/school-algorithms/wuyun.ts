import { evaluateSchoolRules, signals } from './shared';
import { evaluateWuyunDepressionsAndRevenge } from '../wuyun/shengfu';
import type { WuyunLiuqiCalculation } from '../wuyun/types';

export function evaluateWuyunSchoolAlgorithms(
  result: {
    input?: { yearGanZhi?: string; calendarYear?: number };
    yearGanZhi?: string;
    annualMovement: { name: string; element: string; strength?: string; excess?: string };
    sitian: { name: string; element?: string };
    zaiquan: { name: string; element?: string };
    annualRelation?: WuyunLiuqiCalculation['annualRelation'];
    movementSteps?: WuyunLiuqiCalculation['movementSteps'];
    guestMovementDivergentSteps?: WuyunLiuqiCalculation['guestMovementDivergentSteps'];
    qiSteps?: WuyunLiuqiCalculation['qiSteps'];
    annualConformities?: { names?: string[] };
  },
  schools: readonly ('yunqi' | 'sitian' | 'kezhu')[] | undefined,
  referenceTimestamp?: number,
) {
  if (!schools?.length) return [];
  const yearGanZhi = result.input?.yearGanZhi ?? result.yearGanZhi;
  const { annualMovement } = result;
  const movementStrength = annualMovement.strength ?? annualMovement.excess;
  const canEvalShengFu = Boolean(
    result.annualRelation && result.movementSteps && result.qiSteps
    && result.sitian.element && result.zaiquan.element
    && (annualMovement.strength === '太过' || annualMovement.strength === '不及'),
  );
  const analysis = canEvalShengFu
    ? evaluateWuyunDepressionsAndRevenge(result as Pick<WuyunLiuqiCalculation, 'annualMovement' | 'sitian' | 'zaiquan' | 'annualRelation' | 'movementSteps' | 'qiSteps'>)
    : undefined;
  const dep = analysis?.depression;
  const sf = analysis?.shengFu;
  const movementLine = result.movementSteps?.length
    ? '五运主客：' + result.movementSteps.map(({ label, hostMovement, guestMovement, hostGuestRelation }) =>
        `${label}主${hostMovement.toneName}客${guestMovement.toneName}（${hostGuestRelation.kind}）`).join('、')
    : '';
  const yunqiExtra = analysis
    ? signals(
        movementLine,
        result.guestMovementDivergentSteps && (result.guestMovementDivergentSteps.length
          ? `重角羽与太少直替的客运分歧在第${result.guestMovementDivergentSteps.join('、')}步，主表按重角羽`
          : '重角羽与太少直替的五步客运相同'),
        `五郁治则「${dep!.rule.treatmentPrinciple}」：${dep!.rule.clinicalGuidance}`,
        dep!.depressionTriggers.length ? `郁发触发：${dep!.depressionTriggers.join('；')}` : '',
        `胜复规律：${sf!.summary}${sf!.revengeQiSteps.length ? `（潜在复气客气见第${sf!.revengeQiSteps.join('、')}之气，须胜甚方动）` : ''}`,
      )
    : [];
  const sitianExtra = analysis
    ? signals(
        `岁运司天关系：${result.annualRelation?.kind ?? '未定'}${result.annualConformities?.names?.length ? `（符会：${result.annualConformities.names.join('、')}）` : ''}`,
        dep!.isSuppressedBySitian ? `上半年司天${result.sitian.name}克制中运，易成${dep!.targetElement}郁` : '',
        dep!.isSuppressedByZaiquan ? `下半年在泉${result.zaiquan.name}克制中运，防${dep!.targetElement}郁发` : '',
      )
    : [];
  const timing = referenceTimestamp !== undefined && Number.isFinite(referenceTimestamp)
    ? result.qiSteps?.map(({ label, boundaryTime }) => {
        if (!boundaryTime) return label + '未换算';
        const phase = referenceTimestamp < boundaryTime.startTimestamp ? '未交'
          : referenceTimestamp < boundaryTime.endTimestampExclusive ? '当令' : '已过';
        return label + phase;
      }) : undefined;
  const missingBoundaryNote = result.input?.calendarYear === undefined
    ? '本盘为纯干支输入未定公历年，不推当前步位'
    : '本盘缺公历交节时刻边界，不推当前步位';
  const kezhuExtra = signals(
    timing?.length && (result.qiSteps?.some(step => step.boundaryTime)
      ? '相对本次提问时刻：' + timing.join('、')
      : missingBoundaryNote),
    !schools?.includes('yunqi') && movementLine,
    result.qiSteps?.length && '六步加临：' + result.qiSteps.map(({ label, hostQi, guestQi, hostGuestRelation: relation }) =>
      `${label}(主${hostQi.name}/客${guestQi.name}·${relation.kind}${relation.fireOrder ? '·' + relation.fireOrder : ''})`).join('、'),
  );

  return evaluateSchoolRules('wuyun', schools, 'kezhu', {
    yunqi: () => ({
      result,
      findings: yearGanZhi ? `${yearGanZhi}年` : '当年',
      findings2: movementStrength ? `·${movementStrength}` : '',
      extra: yunqiExtra,
    }),
    sitian: () => ({ result, extra: sitianExtra }),
    kezhu: () => ({ extra: kezhuExtra }),
  });
}
