import rules from './field-rules.json';
import { digestFields, extractDigest } from './fields';
import type { DigestRecord } from './types';
import {
  evaluateWuyunDepressionsAndRevenge,
  type WuyunDepressionRevengeAnalysis,
} from '../wuyun/shengfu';

export function digestWuyunLiuqi(rec: DigestRecord): string[] {
  const chart = (rec.chart as DigestRecord | undefined) ?? rec;
  const base = extractDigest(chart, rules.wuyun);
  let analysis = rec.depressionRevenge as WuyunDepressionRevengeAnalysis | undefined;
  if (!analysis && chart.annualMovement && chart.sitian && chart.zaiquan && chart.annualRelation && chart.movementSteps && chart.qiSteps) {
    try {
      analysis = evaluateWuyunDepressionsAndRevenge(
        chart as unknown as Parameters<typeof evaluateWuyunDepressionsAndRevenge>[0],
      );
    } catch {
      analysis = undefined;
    }
  }
  if (!analysis) return base;
  const { shengFu, depression } = analysis;
  const sfDesc = shengFu.strength === '太过'
    ? `乘所胜${shengFu.excessOvercomesElement}，极亢防子气${shengFu.revengeElement}复`
    : `胜气${shengFu.victoryElement}易来乘，胜甚则子气${shengFu.revengeElement}来复`;
  const steps = shengFu.revengeQiSteps.length ? `（潜在复气客气见第${shengFu.revengeQiSteps.join('、')}之气，须胜甚方动）` : '';
  const triggers = depression.depressionTriggers.length ? `；触发：${depression.depressionTriggers.join('；')}` : '';
  return [
    ...base,
    ...digestFields([
      ['五郁胜复', `${sfDesc}${steps}；治则「${depression.rule.treatmentPrinciple}」${triggers}。`],
    ]),
  ];
}
