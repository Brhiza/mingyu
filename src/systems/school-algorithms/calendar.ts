import { evaluateSchoolRules } from './shared';

export function evaluateWuyunSchoolAlgorithms(
  result: { yearGanZhi?: string; annualMovement: { name: string; element: string; excess?: string };
    sitian: { name: string }; zaiquan: { name: string } },
  schools: readonly ('yunqi' | 'sitian' | 'kezhu')[] | undefined,
) {
  const { yearGanZhi, annualMovement } = result;
  return evaluateSchoolRules('wuyun', schools, 'kezhu', {
    yunqi: () => ({ result, findings: yearGanZhi ? `${yearGanZhi}年` : '当年',
      findings2: annualMovement.excess ? `·${annualMovement.excess}` : '' }),
    sitian: () => ({ result }), kezhu: () => ({}),
  });
}

export function evaluateAlmanacSchoolAlgorithms(
  data: { recommendations: { preferredDays: Array<{ date: string }>; cautionDays: Array<{ date: string }> }; days: Array<{ date: string }> },
  schools: readonly ('xiejibianfang' | 'tongshu')[] | undefined,
) {
  return evaluateSchoolRules('almanac', schools, 'tongshu', { xiejibianfang: () => ({ data }), tongshu: () => ({}) });
}
