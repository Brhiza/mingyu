import { evaluateSchoolRules } from './shared';
import { buildAlmanacRecommendations, type DayForRecommendation } from '../almanac/screening';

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
