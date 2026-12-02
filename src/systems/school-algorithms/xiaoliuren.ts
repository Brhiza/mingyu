import type { SchoolAlgorithmEvaluation } from './shared';

export function evaluateXiaoliurenSchoolAlgorithms(
  data: {
    ruleLabel: string;
    sequence: { month: { name: string }; day: { name: string }; hour: { name: string } };
    primary: { name: string };
    ganzhi: { hour: string };
    evidenceAnalysis: {
      sanGongAnalysis: { combinationSummary: string; tiYongRelation: string };
    };
  },
  schools: readonly ('shunshu' | 'gongjue' | 'daoliu')[] | undefined,
): SchoolAlgorithmEvaluation[] {
  const unique = [...new Set(schools ?? [])];
  return unique.map((school) => {
    if (school === 'shunshu') {
      return {
        school,
        label: '顺数三宫传口径',
        ruleFocus: '重月宫（起因）→日宫（过程）→时宫（结果）三段递进演变',
        findings: [
          `三宫路径：${data.sequence.month.name} → ${data.sequence.day.name} → ${data.sequence.hour.name}（${data.ruleLabel}）`,
        ],
      };
    }
    if (school === 'gongjue') {
      return {
        school,
        label: '宫诀体用口径',
        ruleFocus: '重主占时宫歌诀、五行生克及六神方位取象',
        findings: [
          `主占「${data.primary.name}」；${data.evidenceAnalysis.sanGongAnalysis.tiYongRelation}`,
        ],
      };
    }
    return {
      school,
      label: '道家小六壬口径',
      ruleFocus: '兼重三宫五行生克链与起课时干支（${data.ganzhi.hour}时）地支引动',
      findings: [
        `起课时柱「${data.ganzhi.hour}」；${data.evidenceAnalysis.sanGongAnalysis.combinationSummary}`,
      ],
    };
  });
}
