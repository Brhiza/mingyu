import rules from './field-rules.json';
import { extractDigest } from './fields';
import type { DigestRecord } from './types';

export function digestInstant(rec: DigestRecord): string[] {
  const basis = rec.basis as { localDateTime?: string } | undefined;
  const bazi = rec.bazi as { pillars?: Record<string, { ganZhi?: string }>; patternOverview?: { pattern?: string } } | undefined;
  const ziwei = rec.ziwei as { soulBranch?: string; fiveElementsClass?: string } | undefined;
  const astro = rec.astrolabe as { points?: Array<{ id?: string; sign?: string }> } | undefined;
  const qz = rec.qizheng as { mingGong?: number | string; mingZhu?: string;
    twelvePalaces?: Array<{ signIndex?: number; signBranch?: string }> } | undefined;
  const mingBranch = typeof qz?.mingGong === 'number'
    ? qz.twelvePalaces?.find((palace) => palace.signIndex === qz.mingGong)?.signBranch
    : qz?.mingGong;
  const parts = [
    bazi?.pillars && `即时四柱 ${['year', 'month', 'day', 'hour'].map((key) => bazi.pillars?.[key]?.ganZhi ?? '').join(' ')}（${bazi.patternOverview?.pattern ?? ''}）`,
    ziwei?.soulBranch && `即时紫微命宫${ziwei.soulBranch}（${ziwei.fiveElementsClass ?? ''}）`,
    astro?.points && `即时星盘太阳${astro.points.find((p) => p.id === 'sun')?.sign ?? ''}、月亮${astro.points.find((p) => p.id === 'moon')?.sign ?? ''}`,
    mingBranch && `即时七政命宫${mingBranch}宫（命主${qz?.mingZhu ?? ''}）`,
  ].filter(Boolean);
  const normalizedBasis = basis?.localDateTime ? { ...basis, localDateTime: basis.localDateTime.replace('T', ' ') } : basis;
  return extractDigest({ basis: normalizedBasis, summary: parts.join('；') || undefined }, rules.instant);
}
