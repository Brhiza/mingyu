import { evaluateSchoolRules } from './shared';

type Palace = { name: string };
export function evaluateXiaoliurenSchoolAlgorithms(
  data: { ruleLabel: string; sequence: Record<'month' | 'day' | 'hour', Palace>; primary: Palace;
    ganzhi: { hour: string }; evidenceAnalysis: { sanGongAnalysis: { combinationSummary: string; tiYongRelation: string } } },
  schools: readonly ('shunshu' | 'gongjue' | 'daoliu')[] | undefined,
) {
  const facts = () => ({ data });
  return evaluateSchoolRules('xiaoliuren', schools, 'daoliu', { shunshu: facts, gongjue: facts, daoliu: facts });
}
