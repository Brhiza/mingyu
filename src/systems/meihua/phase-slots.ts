import type { generateMeihuaChart } from './chart';

export function phaseEffective(relation: { tone: 'support' | 'drain' | 'control' }, canControl: boolean) {
  return relation.tone === 'support' || (relation.tone === 'control' && canControl);
}

/** 五行关系用于计数，能否制用另依各阶段的月令、助体与克泄判据。 */
export function meihuaPhaseSlots(data: ReturnType<typeof generateMeihuaChart>) {
  const b = data.analysis.timelineTrend.balance;
  return [
    { role: '主用', gua: data.yongGua, rel: b.startRel, effective: b.startOk },
    { role: '体互', gua: data.interTiGua, rel: b.interTiRel, effective: phaseEffective(b.interTiRel, b.tiStrong) },
    { role: '用互', gua: data.interYongGua, rel: b.interYongRel, effective: phaseEffective(b.interYongRel, b.tiStrong) },
    { role: '变用', gua: data.changedYongGua, rel: b.endRel, effective: b.endEffectiveOk },
  ];
}
