import type { DigestRecord } from './types';

export function digestChineseName(rec: DigestRecord): string[] {
  const lines: string[] = [];
  const analysis = rec.analysis as { surname?: string; given?: string; sancaiEvidence?: { combo?: string } } | undefined;
  const relations = rec.relations as { sancaiFlow?: string; toneSummary?: string; homophones?: string[]; charFavorableHits?: string[]; charAvoidHits?: string[] } | undefined;
  if (analysis) {
    lines.push(
      `姓名骨架：「${analysis.surname ?? ''}${analysis.given ?? ''}」三才${analysis.sancaiEvidence?.combo ?? ''}${relations?.sancaiFlow ? `（${relations.sancaiFlow}）` : ''}${relations?.toneSummary ? `；平仄：${relations.toneSummary}` : ''}。`,
    );
    if (relations) {
      lines.push(
        `核查要点：谐音${relations.homophones?.length ? `见${relations.homophones.join('、')}` : '无冲突'}${relations.charFavorableHits?.length ? `；补喜用：${relations.charFavorableHits.join('、')}` : ''}${relations.charAvoidHits?.length ? `；涉忌神：${relations.charAvoidHits.join('、')}` : ''}。`,
      );
    }
  }
  return lines;
}

type NamingCandidate = { fullName?: string; analysis?: { sancaiEvidence?: { relations?: readonly { relation?: string }[] } } };

export function isSmoothNamingSancai(candidate: NamingCandidate): boolean | undefined {
  const [first, second] = candidate.analysis?.sancaiEvidence?.relations ?? [];
  if (!first?.relation || !second?.relation) return undefined;
  return [first.relation, second.relation].every((relation) => relation !== '克' && relation !== '被克');
}

export function digestChineseNaming(rec: DigestRecord): string[] {
  const candidates = Array.isArray(rec.candidates) ? rec.candidates as NamingCandidate[] : [];
  if (!candidates.length) return [];
  const rel = rec.relations as { smoothSancaiCount?: number } | undefined;
  let count = rel?.smoothSancaiCount;
  if (count === undefined) {
    const smooth = candidates.map(isSmoothNamingSancai);
    if (!smooth.includes(undefined)) count = smooth.filter(Boolean).length;
  }
  const stats = count === undefined ? '' : `（三才顺生 ${count} 组）`;
  return [`起名速览：共生成 ${candidates.length} 组候选${stats}，前列推荐：${candidates.slice(0, 4).map((c) => c.fullName).join('、')}。`];
}

export function digestNumberEnergy(rec: DigestRecord): string[] {
  const lines: string[] = [];
  const summary = rec.magneticSummary as { supportiveCount?: number; steadyCount?: number; challengingCount?: number } | undefined;
  const pairs = Array.isArray(rec.energyPairs)
    ? (rec.energyPairs as Array<{ span?: string; name?: string; nature?: string }>)
    : [];
  const prim = rec.primaryNumerology as { level?: string } | undefined;
  if (pairs.length) {
    const first = pairs[0];
    const last = pairs.at(-1);
    lines.push(
      `磁场主线：起首「${first?.span ?? ''}」${first?.name ?? ''} → 收口「${last?.span ?? ''}」${last?.name ?? ''}（助益${summary?.supportiveCount ?? 0}/守成${summary?.steadyCount ?? 0}/考验${summary?.challengingCount ?? 0}；主数${String(rec.primaryIndex ?? '')}${prim?.level ? `·${prim.level}` : ''}）。`,
    );
  }
  return lines;
}
