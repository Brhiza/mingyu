import tables from './data/annual-model.json';
import { isKe, isSheng } from '../ganzhi-foundation';
import { evaluateWuyunClimateProfile } from './climate-profile';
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
  concise = false,
): string {
  const first = `${firstName}（${firstElement}）`;
  const second = `${secondName}（${secondElement}）`;
  if (firstElement === secondElement) return `${first}与${second}同气`;
  if (isSheng(firstElement, secondElement)) return concise ? `${first}生${second}` : `${first}生${second}，${second}泄${first}`;
  if (isSheng(secondElement, firstElement)) return concise ? `${second}生${first}` : `${second}生${first}，${first}泄${second}`;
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

/** 保持原有完整格式输出，供 fortune 结构化数据等既有消费者复用，确保 result.data 不变。 */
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
    `年度五行作用：${formatElementDirection('中运', result.annualMovement.element, `司天${result.sitian.name}`, result.sitian.element)}${result.annualRelation.kind === '同气' ? '' : `（${result.annualRelation.kind}）`}；${formatElementDirection('中运', result.annualMovement.element, `在泉${result.zaiquan.name}`, result.zaiquan.element)}；司天主岁半前、在泉主岁半后（分司上下半年，各自与岁运论生克，互不直接论生克）`,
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
      return `${step.order}. ${step.label}（${step.periodRule}${dates}）：主运${step.hostMovement.toneName}(${step.hostMovement.element})、客运${step.guestMovement.toneName}(${step.guestMovement.element})${step.guestRole ? `（${step.guestRole}）` : ''}；主客关系：${step.hostGuestRelation.kind}`;
    }),
    '六步主客气（现代节气按北京时间交节参考）：',
    ...result.qiSteps.map((step, index) => {
      const boundary = step.boundaryTime;
      const dates = boundary ? `，${boundary.startBeijing}至${boundary.endBeijingExclusive}前` : '';
      const roleText = step.guestRole ?? interQiLabels[index];
      return `${step.order}. ${step.label}（${step.solarTerms.join('、')}${dates}）：主气${step.hostQi.name}(${step.hostQi.element})、客气${step.guestQi.name}(${step.guestQi.element})${roleText ? `（${roleText}）` : ''}；主客关系：${step.hostGuestRelation.kind}${step.hostGuestRelation.fireOrder ? `；二火加临：${step.hostGuestRelation.fireOrder}` : ''}`;
    }),
  ].join('\n');
}

/** 面向五运六气独立提示词的精简事实输出，去除重复起止、自白与正反生泄复读（不改动 formatWuyunLiuqiFacts）。 */
export function formatWuyunLiuqiPromptFacts(result: WuyunLiuqiCalculation, question = '', nowTimestamp?: number): string {
  const bjDate = nowTimestamp !== undefined && Number.isFinite(nowTimestamp)
    ? new Date(nowTimestamp + 8 * 3_600_000).toISOString().slice(0, 10)
    : undefined;
  const bjMid = bjDate ? Date.parse(`${bjDate}T00:00:00Z`) : Number.NaN;
  const interQiLabels = ['在泉左间', '司天右间', undefined, '司天左间', '在泉右间', undefined] as const;
  const conciseRegime = result.pathomechanism.summary
    .replace('（按年干太过不及推得的基准）', '')
    .replace('；平气核定：', '；')
    .replace('，待结合交气日时与气候应期核定；平气成立时称', '，平气称');
  const showGovernance = /脉|寸口|尺脉|南北政|诊脉/u.test(question);
  return [
    `年干支：${result.input.yearGanZhi}${result.input.year === undefined ? '' : `（公历 ${result.input.year} 年运气年度，大寒节令起至次年大寒前）`}`,
    `岁运：${result.annualMovement.name}（${result.annualMovement.toneName}），${result.annualMovement.strength}（${result.annualMovement.yinYang}干）`,
    `司天：${result.sitian.name}；在泉：${result.zaiquan.name}；司天化令：${result.annualClassification.sitianTransformation}${showGovernance ? `；南北政：${result.annualClassification.governance}` : ''}`,
    `年度五行作用：${formatElementDirection('中运', result.annualMovement.element, `司天${result.sitian.name}`, result.sitian.element, true)}${result.annualRelation.kind === '同气' ? '' : `（${result.annualRelation.kind}）`}；${formatElementDirection('中运', result.annualMovement.element, `在泉${result.zaiquan.name}`, result.zaiquan.element, true)}；司天主岁半前、在泉主岁半后（分司上下半年，各自与岁运论生克，互不直接论生克）`,
    ...(result.annualConformities.names.length
      ? [`年度符会：${result.annualConformities.names.join('、')}`]
      : []),
    conciseRegime,
    `司天病机参考：［《素问》古典气候病候文献］${result.pathomechanism.affectedZangFu} ${result.pathomechanism.climaticPathology}`,
    (() => {
      const MOVEMENT_PATHOLOGY: Record<string, Record<string, string>> = {
        木: { 太过: '岁运木太过风气流行，脾土受邪，兼防肝木升发过亢', 不及: '岁运木不及燥气来乘，肝木条达失势，见胁痛吐泻偏性' },
        火: { 太过: '岁运火太过炎暑流行，肺金受邪，宜护阴液清心润肺', 不及: '岁运火不及寒气乃行，心阳不足而见胸痛清冷偏性' },
        土: { 太过: '岁运土太过雨湿流行，肾水受邪，重健脾化湿、顾护肾阳', 不及: '岁运土不及风气大行，脾运薄弱而防木乘土滞' },
        金: { 太过: '岁运金太过燥气流行，肝木受邪，重柔肝润燥、防咽干喘咳', 不及: '岁运金不及炎火乃行，肺气易弱而见火烁津耗' },
        水: { 太过: '岁运水太过寒气流行，寒邪伤及心火（《素问》称“邪害心火”），宜顾护心阳兼防寒湿，具体调养仍须依个体体质辨证', 不及: '岁运水不及湿气大行，肾气亏虚而兼寒湿留滞偏性' },
      };
      const ZAIQUAN_PATHOLOGY: Record<string, string> = {
        厥阴风木: '下半年厥阴风木在泉，防风湿相搏与肝脾失调',
        少阴君火: '下半年少阴君火在泉，防热淫心肺与冬令反温耗阴',
        太阴湿土: '下半年太阴湿土在泉，防湿浊困脾与关节沉重',
        少阳相火: '下半年少阳相火在泉，防相火浮越与冬藏耗散',
        阳明燥金: '下半年阳明燥金在泉，主燥淫肺肠（咽干鼻燥便结）并燥金乘克肝木（见胁痛、善太息、口苦喜呕偏性）',
        太阳寒水: '下半年太阳寒水在泉，主寒淫肾膀与阳气蛰藏受遏',
      };
      const mLine = MOVEMENT_PATHOLOGY[result.annualMovement.element]?.[result.annualMovement.strength] ?? '';
      const zLine = ZAIQUAN_PATHOLOGY[result.zaiquan.name] ?? '';
      const jointLine = (() => {
        const el = result.annualMovement.element;
        const sitEl = result.sitian.element;
        const zaiName = result.zaiquan.name;
        const profile = evaluateWuyunClimateProfile(el, result.annualMovement.strength, result.sitian.name, zaiName);
        if (el === '水' && result.annualMovement.strength === '太过' && sitEl === '火') {
          const zaiAdd = zaiName === '阳明燥金' ? '；下半年阳明燥金在泉主总趋势，其中四之气湿土偏重、五之气相火温燥、至终之气（小雪后）寒水叠燥金方构“寒燥叠加”（须分步防咽干咳喘、寒遏津燥）' : '';
          const stepPhaseQual = result.qiSteps[0]?.guestQi.name === '太阳寒水' && Boolean(result.qiSteps[2]?.hostGuestRelation.fireOrder)
            ? '（初之气双寒偏重、三之气二火并临暑热极亢，须分气辨寒热）'
            : '';
          return `气交合参：上半年水寒外束兼${result.sitian.name}/热淫于内，成“水火相争·寒包火（外寒内热）”复合病机${stepPhaseQual}，非单纯纯寒${zaiAdd}`;
        }
        return `气交合参：${profile.summary}`;
      })();
      return `${jointLine}。\n岁运与在泉病机参考：${[mLine, zLine].filter(Boolean).join('；')}。`;
    })(),
    '五步主客运（精要·依定气交节按古典步距推算，公历日期含首尾日。依《素问》/《运气要诀》以主定客推演，初运客运取中运，后续按五行相生顺推，太少依同五行主运）：',
    ...result.movementSteps.map((step) => {
      const span = step.gregorianStart && step.gregorianEnd
        ? `${step.gregorianStart}~${step.gregorianEnd}`
        : step.periodRule;
      const activeTag = bjDate && step.gregorianStart && step.gregorianEnd && bjDate >= step.gregorianStart && bjDate <= step.gregorianEnd && Number.isFinite(bjMid)
        ? `（当令·已过${Math.max(0, Math.round((bjMid - Date.parse(`${step.gregorianStart}T00:00:00Z`)) / 86_400_000))}天/距交运约${Math.max(0, Math.round((Date.parse(`${step.gregorianEnd}T00:00:00Z`) - bjMid) / 86_400_000))}天）`
        : '';
      return `${step.order}.${step.label}(${span}) 主${step.hostMovement.toneName}${step.hostMovement.element}/客${step.guestMovement.toneName}${step.guestMovement.element}${step.guestRole ? `[${step.guestRole}]` : ''}；主客关系：${step.hostGuestRelation.kind}${activeTag}`;
    }),
    '六步主客气（精要·北京时间，起含止不含）：本步从交节时刻起，至下一步交节前。',
    ...result.qiSteps.map((step, index) => {
      const boundary = step.boundaryTime;
      const dates = boundary ? `${boundary.startBeijing}~${boundary.endBeijingExclusive}` : '';
      const roleText = step.guestRole ?? interQiLabels[index];
      const activeTag = nowTimestamp !== undefined && Number.isFinite(nowTimestamp) && boundary && nowTimestamp >= boundary.startTimestamp && nowTimestamp < boundary.endTimestampExclusive
        ? `（当令·已过${Math.max(0, Math.floor((nowTimestamp - boundary.startTimestamp) / 86_400_000))}天/距下步交节约${Math.max(0, Math.ceil((boundary.endTimestampExclusive - nowTimestamp) / 86_400_000))}天）`
        : '';
      return `${step.order}.${step.label}(${step.solarTerms.join('·')}${dates ? ` ${dates}` : ''}) 主${step.hostQi.name}/客${step.guestQi.name}${roleText ? `[${roleText}]` : ''}；主客关系：${step.hostGuestRelation.kind}${step.hostGuestRelation.fireOrder ? `(二火并临·${step.hostGuestRelation.fireOrder}，防暑热亢盛)` : ''}${activeTag}`;
    }),
  ].join('\n');
}
