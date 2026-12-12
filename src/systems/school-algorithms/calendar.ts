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
    qiSteps?: WuyunLiuqiCalculation['qiSteps'];
    annualConformities?: { names?: string[] };
  },
  schools: readonly ('yunqi' | 'sitian' | 'kezhu')[] | undefined,
) {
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
  const yunqiExtra = analysis
    ? signals(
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
  const mismatchSteps = result.qiSteps?.filter((q) =>
    q.hostGuestRelation.kind === '主克客' || q.hostGuestRelation.kind === '客克主',
  ).map((q) => `${q.label}(主${q.hostQi.name}/客${q.guestQi.name}·${q.hostGuestRelation.kind})`) ?? [];
  const kezhuExtra = result.qiSteps?.length
    ? [mismatchSteps.length ? `主客不相得步位：${mismatchSteps.join('、')}` : '六步主客气均呈顺化/平气，未见主客相克']
    : [];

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

function buildOrthodoxAlmanacData<
  T extends { recommendations: { preferredDays: Array<{ date: string }>; cautionDays: Array<{ date: string }> }; days: Array<{ date: string }> },
>(data: T): { filtered: T; folkHitDays: number; folkTabooNames: string[] } {
  if (!data.days.length || !data.days.every(isFullAlmanacDay)) {
    return { filtered: data, folkHitDays: 0, folkTabooNames: [] };
  }
  let folkHitDays = 0;
  const folkTabooNames = new Set<string>();
  const orthodoxDays: AlmanacDayWithSources[] = data.days.map((day) => {
    const folkGods = day.gods.filter((god) => god.source === 'tongshu-folk');
    const folkTaboos = day.taboos.filter((taboo) => taboo.basis === '通书民俗避忌');
    if (folkGods.length || folkTaboos.length) {
      folkHitDays += 1;
      for (const g of folkGods) folkTabooNames.add(g.name);
      for (const t of folkTaboos) folkTabooNames.add(t.name);
    }
    const gods = day.gods.filter((god) => god.source !== 'tongshu-folk');
    const taboos = day.taboos.filter((taboo) => taboo.basis !== '通书民俗避忌');
    const reasons = day.screening.reasons.filter((reason) => !reason.text.includes('（通书民俗避忌）'));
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
  return {
    filtered: { ...data, recommendations: buildAlmanacRecommendations(orthodoxDays) },
    folkHitDays,
    folkTabooNames: [...folkTabooNames],
  };
}

export function evaluateAlmanacSchoolAlgorithms(
  data: { recommendations: { preferredDays: Array<{ date: string }>; cautionDays: Array<{ date: string }> }; days: Array<{ date: string }> },
  schools: readonly ('xiejibianfang' | 'tongshu')[] | undefined,
) {
  const { filtered, folkHitDays, folkTabooNames } = buildOrthodoxAlmanacData(data);
  const folkTag = folkHitDays
    ? `剔除民俗忌日影响 ${folkHitDays} 天（${folkTabooNames.slice(0, 4).join('、')}）`
    : '本范围未命中三娘煞/杨公忌等民俗忌日';
  return evaluateSchoolRules('almanac', schools, 'tongshu', {
    xiejibianfang: () => ({ data: filtered, extra: [folkTag] }),
    tongshu: () => ({
      extra: [folkHitDays
        ? `民俗忌神命中 ${folkHitDays} 天（${folkTabooNames.slice(0, 5).join('、')}），共慎用 ${data.recommendations.cautionDays.length} 天`
        : '本范围未命中三娘煞/杨公忌等额外民俗忌日'],
    }),
  });
}

export function evaluateSuyaoSchoolAlgorithms(
  data: Pick<SuyaoData, 'person1' | 'person2' | 'synastry' | 'targetDay' | 'timing'>,
  schools: readonly ('lunar' | 'sidereal' | 'synastry')[] | undefined,
) {
  if (!schools?.length) return [];
  const p1 = data.person1;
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
      siderealSummary: `Lahiri 恒星真宿：${p1.siderealMansion.fullName}（${p1.siderealMansion.nakshatraSanskrit} Pada ${p1.siderealMansion.pada}，黄经 ${p1.siderealMansion.moonSiderealLon}°）`,
      consistencySummary: p1.mismatchReason ? `双口径差异：${p1.mismatchReason}` : '双口径重合：农历查表宿与天文月亮真宿完全一致',
      timingSummary,
    }),
    synastry: () => ({
      synastrySummary: data.synastry
        ? `三九双口径对照：${data.synastry.relationTypeMatch ? '关系定性一致' : '农历查表与恒星实测结论分化，须分轨参断'}`
        : '单人本命模式（未提供乙方，暂不触发双人三九对照）',
      lunarDir: data.synastry ? `农历查表：${data.synastry.lunarRelation.directionSummary}` : '无双人农历关系',
      siderealDir: data.synastry ? `恒星实测：${data.synastry.siderealRelation.directionSummary}` : '无双人恒星关系',
    }),
  });
}
