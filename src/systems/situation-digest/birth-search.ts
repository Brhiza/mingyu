import rules from './field-rules.json';
import { arrayField, extractDigest } from './fields';
import type { DigestRecord } from './types';

export function digestMinglu(rec: DigestRecord): string[] {
  const baziChart = (rec.bazi as { chart?: { usefulGod?: { favorableWuxing?: string[]; unfavorableWuxing?: string[] }; basis?: { chinaDstWarning?: string } } } | undefined)?.chart;
  const chart = baziChart;
  const natal = (rec.ziwei as { natal?: { palaces?: Array<{ name?: string; majorStars?: Array<{ name?: string }> }> } } | undefined)?.natal;
  const astro = rec.astrolabe as { points?: Array<{ id?: string; sign?: string }>; angles?: Array<{ id?: string; sign?: string }> } | undefined;
  const fav = chart?.usefulGod?.favorableWuxing?.join('、');
  const unfav = chart?.usefulGod?.unfavorableWuxing?.join('、');
  const favorite = [fav ? `喜用[${fav}]` : '', unfav ? `忌避[${unfav}]` : ''].filter(Boolean).join('、');
  const stars = natal?.palaces?.find((p) => p.name === '命宫')?.majorStars?.map((s) => s.name).join('、') || '借对宫';
  const position = (id: string) => astro?.points?.find((point) => point.id === id)?.sign ?? '';
  const dstWarn = baziChart?.basis?.chinaDstWarning ? '[⚠️未校夏令时·上升与宫位或偏移]' : '';
  const linked = astro?.points ? `；星盘上升${astro.angles?.find((point) => point.id === 'asc')?.sign ?? ''}、太阳${position('sun')}、月亮${position('moon')}${dstWarn}` : '';
  return extractDigest({ ...rec, stars, linked, favorite: favorite ? `，${favorite}` : '' }, rules.minglu);
}

export function digestBaziReverse(rec: DigestRecord): string[] {
  const input = rec.input as { pillars?: Record<string, string> } | undefined;
  const pillars = ['year', 'month', 'day', 'hour'].map((key) => input?.pillars?.[key]).filter(Boolean).join(' ');
  const candidates = arrayField(rec.candidates);
  return extractDigest({ input, pillars, candidates, last: candidates.at(-1) }, rules.baziReverse);
}
