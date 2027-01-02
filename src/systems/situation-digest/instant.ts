import rules from './field-rules.json';
import { extractDigest } from './fields';
import type { DigestRecord } from './types';

export function digestInstant(rec: DigestRecord): string[] {
  const basis = rec.basis as { localDateTime?: string } | undefined;
  const bazi = rec.bazi as {
    pillars?: Record<string, { ganZhi?: string }>;
    patternOverview?: { pattern?: string };
    strength?: { status?: string };
    usefulStrategy?: { favorable?: string[] };
  } | undefined;
  const ziwei = rec.ziwei as {
    soulBranch?: string;
    fiveElementsClass?: string;
    palaces?: Array<{
      name?: string;
      majorStars?: Array<{ name?: string; mutagen?: string }>;
      minorStars?: Array<{ name?: string; mutagen?: string }>;
    }>;
  } | undefined;
  const astro = rec.astrolabe as {
    basis?: { dayChart?: boolean };
    points?: Array<{ id?: string; name?: string; sign?: string }>;
    angles?: Array<{ id?: string; sign?: string }>;
    aspects?: Array<{ first?: string; second?: string; name?: string; deviation?: number }>;
  } | undefined;
  const qz = rec.qizheng as {
    mingGong?: number | string;
    mingZhu?: string;
    enNan?: { sect?: string };
    twelvePalaces?: Array<{ signIndex?: number; signBranch?: string }>;
    aspects?: Array<{ star1?: string; star2?: string; type?: string; orb?: number }>;
  } | undefined;
  const mingBranch = typeof qz?.mingGong === 'number'
    ? qz.twelvePalaces?.find((palace) => palace.signIndex === qz.mingGong)?.signBranch
    : qz?.mingGong;
  const ziweiMingStars = ziwei?.palaces?.find((p) => p.name === '命宫')?.majorStars?.map((s) => s.name).filter(Boolean).join('、');
  const ziweiMutagens = ziwei?.palaces?.flatMap((p) =>
    [...(p.majorStars ?? []), ...(p.minorStars ?? [])]
      .filter((s) => s.mutagen && s.name)
      .map((s) => `${s.name}化${s.mutagen}@${p.name ?? ''}`),
  ) ?? [];
  const ascSign = astro?.angles?.find((a) => a.id === 'asc')?.sign;
  const astroNames = Object.fromEntries((astro?.points ?? []).flatMap((p) => p.id && p.name ? [[p.id, p.name]] : []));
  const tightAstroAspect = (astro?.aspects ?? [])
    .filter((a) => Number.isFinite(a.deviation))
    .sort((a, b) => (a.deviation ?? 99) - (b.deviation ?? 99))[0];
  const tightQzAspect = (qz?.aspects ?? [])
    .filter((a) => Number.isFinite(a.orb))
    .sort((a, b) => (a.orb ?? 99) - (b.orb ?? 99))[0];
  const baziMeta = [bazi?.strength?.status, bazi?.patternOverview?.pattern, bazi?.usefulStrategy?.favorable?.length ? `喜${bazi.usefulStrategy.favorable.join('/')}` : ''].filter(Boolean).join('·');
  const parts = [
    bazi?.pillars && `即时四柱 ${['year', 'month', 'day', 'hour'].map((key) => bazi.pillars?.[key]?.ganZhi ?? '').join(' ')}${baziMeta ? `（${baziMeta}）` : ''}`,
    ziwei?.soulBranch && `即时紫微命宫${ziwei.soulBranch}${ziweiMingStars ? `[${ziweiMingStars}]` : ''}（${ziwei.fiveElementsClass ?? ''}${ziweiMutagens.length ? `；四化：${ziweiMutagens.join('、')}` : ''}）`,
    astro?.points && `即时星盘${ascSign ? `上升${ascSign}、` : ''}太阳${astro.points.find((p) => p.id === 'sun')?.sign ?? ''}、月亮${astro.points.find((p) => p.id === 'moon')?.sign ?? ''}${tightAstroAspect ? `（最紧：${astroNames[tightAstroAspect.first ?? ''] ?? tightAstroAspect.first}${tightAstroAspect.name ?? ''}${astroNames[tightAstroAspect.second ?? ''] ?? tightAstroAspect.second} ${(tightAstroAspect.deviation ?? 0).toFixed(1)}°）` : ''}`,
    mingBranch && `即时七政${qz?.enNan?.sect ? `${qz.enNan.sect}·` : ''}命宫${mingBranch}宫（命主${qz?.mingZhu ?? ''}${tightQzAspect ? `；最紧：${tightQzAspect.star1}${tightQzAspect.type}${tightQzAspect.star2} ${(tightQzAspect.orb ?? 0).toFixed(1)}°` : ''}）`,
  ].filter(Boolean);
  const normalizedBasis = basis?.localDateTime ? { ...basis, localDateTime: basis.localDateTime.replace('T', ' ') } : basis;
  return extractDigest({ basis: normalizedBasis, summary: parts.join('；') || undefined }, rules.instant);
}
