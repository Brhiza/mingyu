import rules from './field-rules.json';
import { arrayField, extractDigest } from './fields';
import type { DigestRecord } from './types';

export function digestMinglu(rec: DigestRecord): string[] {
  const chart = (rec.bazi as { chart?: { usefulGod?: { favorableWuxing?: string[] } } } | undefined)?.chart;
  const natal = (rec.ziwei as { natal?: { palaces?: Array<{ name?: string; majorStars?: Array<{ name?: string }> }> } } | undefined)?.natal;
  const astro = rec.astrolabe as { points?: Array<{ id?: string; sign?: string }>; angles?: Array<{ id?: string; sign?: string }> } | undefined;
  const favorite = chart?.usefulGod?.favorableWuxing?.join('、');
  const stars = natal?.palaces?.find((p) => p.name === '命宫')?.majorStars?.map((s) => s.name).join('、') || '借对宫';
  const position = (id: string) => astro?.points?.find((point) => point.id === id)?.sign ?? '';
  const linked = astro?.points ? `；星盘上升${astro.angles?.find((point) => point.id === 'asc')?.sign ?? ''}、太阳${position('sun')}、月亮${position('moon')}` : '';
  return extractDigest({ ...rec, stars, linked, favorite: favorite ? `，喜用[${favorite}]` : '' }, rules.minglu);
}

export function digestBaziReverse(rec: DigestRecord): string[] {
  const input = rec.input as { pillars?: Record<string, string> } | undefined;
  const pillars = ['year', 'month', 'day', 'hour'].map((key) => input?.pillars?.[key]).filter(Boolean).join(' ');
  const candidates = arrayField(rec.candidates);
  return extractDigest({ input, pillars, candidates, last: candidates.at(-1) }, rules.baziReverse);
}
