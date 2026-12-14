import type { SchoolAlgorithmEvaluation } from '../school-algorithms/shared';

type Subject<T> = { name: string; chart: T | null | undefined };

/** 只引用各自选定的盘。所附运限单列，避免被本命摘录条数截去或混入双方本命。 */
export function natalSchoolEvidence<T, Id extends string>(
  schools: readonly Id[] | undefined,
  subjects: Subject<T>[],
  evaluate: (chart: T, ids: readonly Id[], shareOverlap: (summary: string) => void) => SchoolAlgorithmEvaluation[],
) {
  if (!schools?.length) return [];
  const overlaps: string[] = [];
  const rows = subjects.map(({ name, chart }) => ({
    name,
    findings: chart ? evaluate(chart, schools, summary => overlaps.push(`${name}各派共用运限叠宫：${summary}`)) : [],
  }));
  return [...new Set(schools)].map(id => {
    const entries = rows.map(({ name, findings }) => ({ name, item: findings.find(item => item.school === id) }));
    const label = entries.find(entry => entry.item)?.item?.label;
    if (!label) return '';
    const lines = entries.map(({ name, item }) => {
      // 宾主、格局、旬空和宫干取证在定位事实之后，不能只截到身份或柱位。
      const count = id === 'mangpai' ? 4 : ['geju', 'xinpai', 'feixing'].includes(id) ? 3 : 2;
      const facts = item?.findings.filter(Boolean).slice(0, count).join('；').replace(/\s*\n\s*/g, '；');
      return `${name}：${facts || '未选定出生时段，不代定本命'}`;
    });
    return `${label}本命取证｜${lines.join('｜')}`;
  }).filter(Boolean).concat(overlaps);
}
