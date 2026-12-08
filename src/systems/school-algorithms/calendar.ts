import { evaluateSchoolRules } from './shared';
import { buildAlmanacRecommendations, type DayForRecommendation } from '../almanac/screening';
import type { SuyaoData } from '../suyao';

export function evaluateWuyunSchoolAlgorithms(
  result: {
    input?: { yearGanZhi?: string };
    yearGanZhi?: string;
    annualMovement: { name: string; element: string; strength?: string; excess?: string };
    sitian: { name: string };
    zaiquan: { name: string };
  },
  schools: readonly ('yunqi' | 'sitian' | 'kezhu')[] | undefined,
) {
  const yearGanZhi = result.input?.yearGanZhi ?? result.yearGanZhi;
  const { annualMovement } = result;
  const movementStrength = annualMovement.strength ?? annualMovement.excess;
  return evaluateSchoolRules('wuyun', schools, 'kezhu', {
    yunqi: () => ({
      result,
      findings: yearGanZhi ? `${yearGanZhi}年` : '当年',
      findings2: movementStrength ? `·${movementStrength}` : '',
    }),
    sitian: () => ({ result }),
    kezhu: () => ({}),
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
>(data: T): T {
  if (!data.days.length || !data.days.every(isFullAlmanacDay)) return data;
  const orthodoxDays: AlmanacDayWithSources[] = data.days.map((day) => {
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
    ...data,
    recommendations: buildAlmanacRecommendations(orthodoxDays),
  };
}

export function evaluateAlmanacSchoolAlgorithms(
  data: { recommendations: { preferredDays: Array<{ date: string }>; cautionDays: Array<{ date: string }> }; days: Array<{ date: string }> },
  schools: readonly ('xiejibianfang' | 'tongshu')[] | undefined,
) {
  return evaluateSchoolRules('almanac', schools, 'tongshu', {
    xiejibianfang: () => ({ data: buildOrthodoxAlmanacData(data) }),
    tongshu: () => ({}),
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
    ? `流日${data.timing.day.mansion.fullName}(${data.timing.day.relation.relation})${data.timing.day.isRyohan ? '·处凌犯期内' : ''}`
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
