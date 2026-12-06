import tables from './data/annual-model.json';
import { isKe, isSheng } from '../ganzhi-foundation';
import type {
  AnnualConformities,
  AnnualMovement,
  AnnualQiMovementRelation,
  LiuqiProfile,
  WuyunElement,
  WuyunLiuqiCalculation,
} from './types';

function formatElementDirection(
  firstName: string,
  firstElement: WuyunElement,
  secondName: string,
  secondElement: WuyunElement,
): string {
  const first = `${firstName}（${firstElement}）`;
  const second = `${secondName}（${secondElement}）`;
  if (firstElement === secondElement) return `${first}与${second}同气`;
  if (isSheng(firstElement, secondElement)) return `${first}生${second}，${second}泄${first}`;
  if (isSheng(secondElement, firstElement)) return `${second}生${first}，${first}泄${second}`;
  return isKe(firstElement, secondElement) ? `${first}克${second}` : `${second}克${first}`;
}

export function buildWuyunNarrative(params: {
  yearGanZhi: string;
  stem: string;
  branch: string;
  annualMovement: AnnualMovement;
  sitian: LiuqiProfile;
  zaiquan: LiuqiProfile;
  annualRelation: AnnualQiMovementRelation;
  annualConformities: AnnualConformities;
  guestMovementDivergentSteps: readonly number[];
  sourceReconciliationHandling: string;
}): Pick<WuyunLiuqiCalculation, 'calculationChain' | 'sources' | 'limitations'> {
  const {
    yearGanZhi,
    stem,
    branch,
    annualMovement,
    sitian,
    zaiquan,
    annualRelation,
    annualConformities,
    guestMovementDivergentSteps,
    sourceReconciliationHandling,
  } = params;
  return {
    calculationChain: [
      `${yearGanZhi}取年干${stem}、年支${branch}`,
      annualMovement.basis,
      `${branch}支对应${sitian.name}司天、${zaiquan.name}在泉`,
      annualRelation.basis,
      `年度符会逐项核验：${annualConformities.names.length ? annualConformities.names.join('、') : '五项均未形成'}`,
      `主运按木火土金水五步固定顺行，以中运${annualMovement.toneName}推定各音太少`,
      `客运以中运${annualMovement.toneName}为初运，按《素问·六元正纪大论》与《运气要诀》“以主定客重角羽”取主运各音太少`,
      '五步交司依次为大寒、春分后第13日、芒种后第10日、处暑后第7日、立冬后第4日',
      `客气以${sitian.name}落三之气，依客气次序前后轮转，${zaiquan.name}落终之气`,
      '二十四节气自大寒起按每四气一组分为六步，并逐步核验主客气五行关系',
    ],
    sources: tables.sources.map((source) => ({ ...source })),
    limitations: [
      ...tables.limitations.slice(0, 2),
      `客运五步太少采用“重角羽”口径。与《类经图翼》十干太少直替法相比，${guestMovementDivergentSteps.length ? `第${guestMovementDivergentSteps.join('、')}运太少不同` : '五步太少一致'}。`,
      ...tables.limitations.slice(2),
      sourceReconciliationHandling,
    ],
  };
}

export function formatWuyunLiuqiFacts(result: WuyunLiuqiCalculation): string {
  const firstQiBoundary = result.qiSteps[0]?.boundaryTime;
  const lastQiBoundary = result.qiSteps.at(-1)?.boundaryTime;
  const annualPeriod =
    firstQiBoundary && lastQiBoundary
      ? `${firstQiBoundary.startBeijing}大寒节令起，至${lastQiBoundary.endBeijingExclusive}次年大寒节令前（北京时间，按现代节气交节时刻标示）`
      : '大寒节令起，至次年大寒节令前';
  const interQiLabels = ['在泉左间', '司天右间', undefined, '司天左间', '在泉右间', undefined] as const;
  return [
    `年干支：${result.input.yearGanZhi}${result.input.year === undefined ? '' : `（公历 ${result.input.year} 年对应的运气年度）`}`,
    `运气年度：${annualPeriod}`,
    `岁运：${result.annualMovement.name}（${result.annualMovement.toneName}），${result.annualMovement.strength}（${result.annualMovement.yinYang}干）`,
    `司天：${result.sitian.name}`,
    `在泉：${result.zaiquan.name}`,
    `司天化令：${result.annualClassification.sitianTransformation}；南北政：${result.annualClassification.governance}`,
    `年度五行作用：${formatElementDirection('中运', result.annualMovement.element, `司天${result.sitian.name}`, result.sitian.element)}${result.annualRelation.kind === '同气' ? '' : `（${result.annualRelation.kind}）`}；${formatElementDirection('中运', result.annualMovement.element, `在泉${result.zaiquan.name}`, result.zaiquan.element)}；${formatElementDirection(`司天${result.sitian.name}`, result.sitian.element, `在泉${result.zaiquan.name}`, result.zaiquan.element)}`,
    ...(result.annualConformities.names.length
      ? [`年度符会：${result.annualConformities.names.join('、')}`]
      : []),
    result.pathomechanism.summary,
    '五步主客运：',
    ...result.movementSteps.map((step) => {
      const dates =
        step.gregorianStart && step.gregorianEnd
          ? `；公历${step.gregorianStart}至${step.gregorianEnd}`
          : '';
      return `${step.order}. ${step.label}（${step.periodRule}${dates}）：主运${step.hostMovement.toneName}（${step.hostMovement.element}）；客运${step.guestMovement.toneName}（${step.guestMovement.element}）${step.guestRole ? `（${step.guestRole}）` : ''}；主客关系${step.hostGuestRelation.kind}${step.hostGuestRelation.kind === '同气' ? '' : `（${formatElementDirection(`主运${step.hostMovement.toneName}`, step.hostMovement.element, `客运${step.guestMovement.toneName}`, step.guestMovement.element)}）`}`;
    }),
    '六步主客气：',
    ...result.qiSteps.map((step, index) => {
      const boundary = step.boundaryTime;
      const dates = boundary
        ? `；现代节气交节参考（北京时间）${boundary.startBeijing}至${boundary.endBeijingExclusive}前`
        : '';
      const roleText = step.guestRole ?? interQiLabels[index];
      return `${step.order}. ${step.label}（${step.solarTerms.join('、')}${dates}）：主气${step.hostQi.name}；客气${step.guestQi.name}${roleText ? `（${roleText}）` : ''}；主客关系${step.hostGuestRelation.kind}${step.hostGuestRelation.kind === '同气' ? '' : `（${formatElementDirection(`主气${step.hostQi.name}`, step.hostQi.element, `客气${step.guestQi.name}`, step.guestQi.element)}）`}${step.hostGuestRelation.fireOrder ? `；二火加临：${step.hostGuestRelation.fireOrder}` : ''}`;
    }),
  ].join('\n');
}
