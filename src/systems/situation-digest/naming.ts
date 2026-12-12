import rules from './field-rules.json';
import { arrayField, extractDigest } from './fields';
import type { DigestRecord } from './types';

export function digestChineseName(rec: DigestRecord): string[] {
  const relations = rec.relations as { sancaiFlow?: string; toneSummary?: string; homophones?: string[];
    charFavorableHits?: string[]; charAvoidHits?: string[]; charConditionalAvoidHits?: string[] } | undefined;
  const { sancaiFlow, toneSummary, homophones, charFavorableHits, charAvoidHits, charConditionalAvoidHits } = relations ?? {};
  const joined = (label: string, items?: string[]) => items?.length ? label + items.join('、') : '';
  const avoidAll = charAvoidHits?.length ? charAvoidHits : charConditionalAvoidHits;
  return extractDigest({
    analysis: rec.analysis, relations, flow: sancaiFlow ? `（${sancaiFlow}）` : '', tone: toneSummary ? '；平仄：' + toneSummary : '',
    homophones: joined('见', homophones) || '无冲突', fav: joined('；补喜用：', charFavorableHits), avoid: joined('；涉忌神：', avoidAll),
  }, rules.chineseName);
}

type NamingCandidate = { fullName?: string; analysis?: { sancaiEvidence?: { relations?: readonly { relation?: string }[] } } };

export function isSmoothNamingSancai(candidate: NamingCandidate): boolean | undefined {
  const [first, second] = candidate.analysis?.sancaiEvidence?.relations ?? [];
  if (!first?.relation || !second?.relation) return undefined;
  return [first.relation, second.relation].every((relation) => relation !== '克' && relation !== '被克');
}

export function digestChineseNaming(rec: DigestRecord): string[] {
  const candidates = arrayField<NamingCandidate>(rec.candidates);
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
  const pairs = arrayField(rec.energyPairs);
  const level = (rec.primaryNumerology as { level?: string } | undefined)?.level;
  return extractDigest({ ...rec, pairs, last: pairs.at(-1), level: level ? '·' + level : '' }, rules.numberEnergy);
}
