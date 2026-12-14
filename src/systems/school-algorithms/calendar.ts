import { siderealDisplayLongitude } from '../vedic/nakshatra';
import { evaluateSchoolRules, signals } from './shared';
import { buildAlmanacRecommendations, type DayForRecommendation } from '../almanac/screening';
import type { SuyaoData } from '../suyao';
import { evaluateWuyunDepressionsAndRevenge } from '../wuyun/shengfu';
import type { WuyunLiuqiCalculation } from '../wuyun/types';

export function evaluateWuyunSchoolAlgorithms(
  result: {
    input?: { yearGanZhi?: string };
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
  const kezhuExtra = signals(
    timing?.length && (result.qiSteps?.some(step => step.boundaryTime)
      ? '相对本次提问时刻：' + timing.join('、')
      : '本盘无公历交节时刻，不推当前步位'),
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

type AlmanacDayWithSources = Omit<DayForRecommendation, 'gods'> & {
  gods: Array<{ name: string; luck: string; source?: string }>;
};

function isFullAlmanacDay(day: { date: string }): day is AlmanacDayWithSources {
  const candidate = day as Partial<AlmanacDayWithSources>;
  return Array.isArray(candidate.gods) && Array.isArray(candidate.taboos) && Boolean(candidate.screening && candidate.traditionalFacts && candidate.hours);
}

type SchoolAlmanacRecommendations = {
  preferredDays: Array<{ date: string }>;
  cautionDays: Array<{ date: string }>;
  ranked?: Array<{ date: string; tier: string; rankScore: number }>;
};

function buildOrthodoxAlmanacData<
  T extends { recommendations: SchoolAlmanacRecommendations; days: Array<{ date: string }> },
>(data: T, calendar?: readonly AlmanacDayWithSources[]) {
  if (!data.days.length || !data.days.every(isFullAlmanacDay)) {
    return { filtered: data, folkEvidence: null };
  }
  const hits: Array<{ date: string; names: string }> = [];
  const selected = new Set(data.days.map(day => day.date));
  // 先在连续日历（含末日次日）重算，后投影选中日期。不可将隔日选项当作相邻日。
  const source = calendar ?? data.days;
  const allDays: AlmanacDayWithSources[] = source.map((day) => {
    const folkGods = day.gods.filter((god) => god.source === 'tongshu-folk');
    const folkTaboos = day.taboos.filter((taboo) => taboo.basis === '通书民俗避忌');
    if (selected.has(day.date) && (folkGods.length || folkTaboos.length)) {
      hits.push({ date: day.date, names: [...new Set([...folkGods, ...folkTaboos].map(g => g.name))].join('、') });
    }
    const gods = day.gods.filter((god) => god.source !== 'tongshu-folk');
    const taboos = day.taboos.filter((taboo) => taboo.basis !== '通书民俗避忌');
    const reasons = day.screening.reasons.filter((reason) => reason.source !== '主要大煞' || !reason.text.includes('（通书民俗避忌）'));
    const status = reasons.some((reason) => reason.strength === '明确限制')
      ? ('有明确限制' as const)
      : reasons.length
        ? ('需要核对' as const)
        : ('未见已列限制' as const);
    return {
      ...day,
      gods,
      taboos,
      screening: { ...day.screening, reasons, status },
    };
  });
  const orthodoxDays = allDays.filter(day => selected.has(day.date));
  const allRecommendations = buildAlmanacRecommendations(allDays);
  const inView = (day: { date: string }) => selected.has(day.date);
  const recommendations = {
    ...allRecommendations,
    preferredDays: allRecommendations.preferredDays.filter(inView),
    secondaryDays: allRecommendations.secondaryDays.filter(inView),
    cautionDays: allRecommendations.cautionDays.filter(inView),
    ranked: allRecommendations.ranked.filter(inView),
  };
  const before = new Map(data.recommendations.ranked?.map(row => [row.date, row]));
  const after = new Map(recommendations.ranked.map(row => [row.date, row]));
  const folkEvidence = hits.map(({ date, names }) => {
    const a = before.get(date), b = after.get(date);
    return { label: date + names, original: a && `${a.tier}(${a.rankScore})`, revised: b && `${b.tier}(${b.rankScore})` };
  });
  return { filtered: { ...data, days: orthodoxDays, recommendations }, folkEvidence };
}

export function evaluateAlmanacSchoolAlgorithms(
  data: { recommendations: SchoolAlmanacRecommendations; days: Array<{ date: string }> },
  schools: readonly ('xiejibianfang' | 'tongshu')[] | undefined,
  calendar?: readonly AlmanacDayWithSources[],
) {
  if (!schools?.length) return [];
  const { filtered, folkEvidence } = buildOrthodoxAlmanacData(data, calendar);
  const evidence = (excludeFolk: boolean) => {
    if (!folkEvidence) return ['缺逐日神煞来源或初筛资料，无法分辨民俗项，不据原表宣称已剔除'];
    const total = folkEvidence.length;
    if (!total) return ['本范围未命中三娘煞/杨公忌等民俗忌日'];
    const head = excludeFolk ? `剔除民俗忌日影响 ${total} 天（通书→剔除后）` : `民俗忌神命中 ${total} 天，共慎用 ${data.recommendations.cautionDays.length} 天`;
    const details = folkEvidence.slice(0, 8).map(row => row.label + (row.original ? ' ' + row.original : '')
      + (excludeFolk && row.revised ? '→' + row.revised : ''));
    return [head + (total > details.length ? `，按日期列前${details.length}天` : '') + '：' + details.join('；')];
  };
  return evaluateSchoolRules('almanac', schools, 'tongshu', {
    xiejibianfang: () => ({ data: filtered, extra: evidence(true) }),
    tongshu: () => ({ extra: evidence(false) }),
  });
}

export function evaluateSuyaoSchoolAlgorithms(
  data: Pick<SuyaoData, 'person1' | 'person2' | 'synastry' | 'targetDay' | 'timing'> & Partial<Pick<SuyaoData, 'mansions28'>>,
  schools: readonly ('lunar' | 'sidereal' | 'synastry' | 'yanqin')[] | undefined,
  siderealDay?: { summary: string } | null,
) {
  if (!schools?.length) return [];
  const p1 = data.person1;
  const hasNoonEstimate = !p1.clockProvided || data.person2?.clockProvided === false;
  const tags = p1.specialDayTags.length ? p1.specialDayTags.join('、') : '常规日';
  const timingSummary = data.timing
    ? `流年${data.timing.year.mansion.fullName}(${data.timing.year.relation.relation})／流月${data.timing.month.mansion.fullName}(${data.timing.month.relation.relation})／流日${data.timing.day.mansion.fullName}(${data.timing.day.relation.relation})${data.timing.day.isRyohan ? '·处凌犯期内' : ''}`
    : '未指定流日参考';
  return evaluateSchoolRules('suyao', schools, 'lunar', {
    lunar: () => ({
      lunarSummary: `农历查表宿：${p1.lunarMansion.fullName}（${p1.lunarMansion.category7} · 象${p1.lunarMansion.imageMetaphor}）`,
      dutySummary: `出生值日二十八宿「${p1.dutyMansion.name28}」（归并27宿：${p1.dutyMansion.mergedName27}）`,
      specialTagsSummary: `七曜合宿日象：${tags}`,
      timingSummary,
    }),
    sidereal: () => ({
      siderealSummary: `Lahiri 恒星真宿：${p1.siderealMansion.fullName}（${p1.siderealMansion.nakshatraSanskrit} Pada ${p1.siderealMansion.pada}，黄经 ${siderealDisplayLongitude(p1.siderealMansion.moonSiderealLon)}°）${p1.clockProvided ? '' : '，出生时刻未知，正午估算'}`,
      consistencySummary: `${p1.clockProvided ? '' : '正午示例下'}${p1.mismatchReason ? `双口径差异：${p1.mismatchReason}` : '双口径重合：农历查表宿与天文月亮真宿同宿'}`,
      timingSummary: siderealDay?.summary ?? '本次未提供独立真宿流日，不能以农历查表流日代替',
    }),
    yanqin: () => {
      const mansions = data.mansions28;
      if (!mansions) return { findings: ['原盘未留演禽资料，不用二十七宿替代'] };
      const duty = (item: typeof mansions.targetDuty) => `${item.fullName}（${item.animal}·${item.animalElement}）`;
      return { findings: [
        `出生值日：甲${duty(mansions.person1.duty)}${mansions.person2 ? '，乙' + duty(mansions.person2.duty) : ''}`,
        `参考日值日：${duty(mansions.targetDuty)}`,
        ...(mansions.pair ? [mansions.pair.summary] : []),
      ] };
    },
    synastry: () => ({
      synastrySummary: data.synastry
        ? `三九双口径对照${hasNoonEstimate ? '（缺时方按正午示例，须核日内候选）' : ''}：${data.synastry.relationTypeMatch ? '关系定性一致' : '农历查表与恒星真宿结论分化，须分轨参断'}`
        : '单人本命模式（未提供乙方，暂不触发双人三九对照）',
      lunarDir: data.synastry ? `农历查表：${data.synastry.lunarRelation.directionSummary}` : '无双人农历关系',
      siderealDir: data.synastry ? `恒星${hasNoonEstimate ? '正午示例' : '真宿'}：${data.synastry.siderealRelation.directionSummary}` : '无双人恒星关系',
    }),
  });
}
