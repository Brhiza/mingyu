// Both relations are ordered left to right (天→人、 人→地).
type Link = { relation?: string };
export type NamingCandidate = { fullName?: string; analysis?: { sancaiEvidence?: { relations?: readonly Link[] } } };

export function classifySancai(relations: readonly Link[]) {
  const [a, b] = relations.map(r => r.relation);
  if (![a, b].every(r => r && ['同', '生', '被生', '克', '被克'].includes(r))) return;
  const conflict = (r?: string) => r === '克' || r === '被克';
  const count = Number(conflict(a)) + Number(conflict(b));
  const flow = count === 2 ? '天人、人地两段相克（流通受阻）'
    : count === 1 ? `半通半克（${conflict(a) ? '天人相克、人地可通' : '天人可通、人地相克'}）`
    : a === b && a === '同' ? '三才同气比和'
    : a === b && a === '生' ? '天格生人格、人格生地格（顺生）'
    : a === b && a === '被生' ? '地格生人格、人格生天格（由地向天）'
    : a === '生' && b === '被生' ? '天、地同生人格'
    : a === '被生' && b === '生' ? '人格生天、地两格'
    : '一段相生、一段比和';
  return { flow, smooth: count === 0 };
}

export function isSmoothNamingSancai(candidate: NamingCandidate) {
  return classifySancai(candidate.analysis?.sancaiEvidence?.relations ?? [])?.smooth;
}
