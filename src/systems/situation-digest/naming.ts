import { isSmoothNamingSancai, type NamingCandidate } from '../naming/sancai';
import rules from './field-rules.json';
import { arrayField, extractDigest } from './fields';
import type { DigestRecord } from './types';

export function digestChineseName(rec: DigestRecord): string[] {
  const relations = rec.relations as { manualOverride?: boolean; sancaiFlow?: string; toneSummary?: string; homophones?: string[]; missingReading?: boolean;
    tabooWarnings?: string[]; charConditionalHits?: string[]; charFavorableHits?: string[]; charAvoidHits?: string[]; charConditionalAvoidHits?: string[] } | undefined;
  const { sancaiFlow, toneSummary, homophones, tabooWarnings, charConditionalHits, charFavorableHits, charAvoidHits, charConditionalAvoidHits } = relations ?? {};
  const joined = (label: string, items?: string[]) => items?.length ? label + items.join('、') : '';
  const warnings = [...(homophones ?? []), ...(tabooWarnings ?? [])];
  return extractDigest({
    analysis: rec.analysis, relations, flow: sancaiFlow ? `（${sancaiFlow}）` : '', tone: toneSummary ? '；平仄：' + toneSummary : '',
    homophones: relations?.missingReading
      ? (joined('见', warnings) || '待核') + '（读音不全，仅核已知首读）'
      : joined('见', warnings) || '未检出冲突',
    fav: joined(relations?.manualOverride ? '；命中指定五行：' : '；补喜用：', charFavorableHits) + joined('；条件喜用：', charConditionalHits),
    avoid: joined('；涉忌神：', charAvoidHits) + joined('；条件涉忌：', charConditionalAvoidHits),
  }, rules.chineseName);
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
  const stats = count === undefined ? '' : `（三才无相克 ${count} 组）`;
  return [`起名速览：共生成 ${candidates.length} 组候选${stats}，前列推荐：${candidates.slice(0, 4).map((c) => c.fullName).join('、')}。`];
}

export function digestNumberEnergy(rec: DigestRecord): string[] {
  const pairs = arrayField(rec.energyPairs);
  const level = (rec.primaryNumerology as { level?: string } | undefined)?.level;
  if (!pairs.length && rec.primaryIndex) return [`八星未成对，仅取主数${rec.primaryIndex}${level ? '·' + level : ''}。`];
  const suffix = typeof rec.energySequence === 'string' ? rec.energySequence.match(/[05]+$/)?.[0] : undefined;
  const tail = suffix ? `，另有尾数${suffix}` : '';
  return extractDigest({ ...rec, pairs, tail, last: pairs.at(-1), level: level ? '·' + level : '' }, rules.numberEnergy);
}
