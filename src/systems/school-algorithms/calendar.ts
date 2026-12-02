import type { SchoolAlgorithmEvaluation } from './shared';

export function evaluateWuyunSchoolAlgorithms(
  result: {
    yearGanZhi?: string;
    annualMovement: { name: string; element: string; excess?: string };
    sitian: { name: string };
    zaiquan: { name: string };
  },
  schools: readonly ('yunqi' | 'sitian' | 'kezhu')[] | undefined,
): SchoolAlgorithmEvaluation[] {
  const unique = [...new Set(schools ?? [])];
  return unique.map((school) => {
    if (school === 'yunqi') {
      return {
        school,
        label: '岁运太过不及口径',
        ruleFocus: '重岁干定大运（太过/不及/平气）与五行胜复规律',
        findings: [
          `${result.yearGanZhi ? `${result.yearGanZhi}年` : '当年'}岁运：${result.annualMovement.name}（${result.annualMovement.element}${result.annualMovement.excess ? `·${result.annualMovement.excess}` : ''}）`,
        ],
      };
    }
    if (school === 'sitian') {
      return {
        school,
        label: '司天在泉口径',
        ruleFocus: '重上半年司天之气与下半年在泉之气的气候病候主调',
        findings: [
          `司天「${result.sitian.name}」／在泉「${result.zaiquan.name}」`,
        ],
      };
    }
    return {
      school,
      label: '主客加临口径',
      ruleFocus: '重五步主客运与六步主客气的顺逆相得、相临相制',
      findings: [
        `以年度六步主客气逐段核对当令客气对主气之加临生克`,
      ],
    };
  });
}

export function evaluateAlmanacSchoolAlgorithms(
  data: {
    recommendations: { preferredDays: Array<{ date: string }>; cautionDays: Array<{ date: string }> };
    days: Array<{ date: string }>;
  },
  schools: readonly ('xiejibianfang' | 'tongshu')[] | undefined,
): SchoolAlgorithmEvaluation[] {
  const unique = [...new Set(schools ?? [])];
  return unique.map((school) => {
    if (school === 'xiejibianfang') {
      return {
        school,
        label: '《协纪辨方书》正统口径',
        ruleFocus: '严格区分正统建除、黄黑道与值日神煞，剔除无典据民间忌日干扰',
        findings: [
          `范围共 ${data.days.length} 天：正统初筛优选 ${data.recommendations.preferredDays.length} 天、慎用 ${data.recommendations.cautionDays.length} 天`,
        ],
      };
    }
    return {
      school,
      label: '民间通书民俗口径',
      ruleFocus: '在正统神煞外兼顾三娘煞、杨公忌、十恶大败等民间通书忌日',
      findings: [
        `已一并标出民俗忌神命中日期，供长辈或传统习俗场景避让参考`,
      ],
    };
  });
}
