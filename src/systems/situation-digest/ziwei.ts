import { digestFields } from './fields';
import { analyzeZiweiPatternRelations, type ZiweiPattern, type ZiweiPatternPalace } from '../ziwei-patterns';
import { resolveOppositePalaceIndex } from '../ziwei/index';
import type { DigestRecord } from './types';

export function summarizeZiweiPatternBalanceLines(natal: Record<string, unknown> | undefined): string[] {
  if (!natal) return [];
  const palaces = natal.palaces as readonly ZiweiPatternPalace[] | undefined;
  const patterns = natal.patterns as readonly ZiweiPattern[] | undefined;
  if (!Array.isArray(palaces) || palaces.length !== 12 || !Array.isArray(patterns)) return [];
  if (!palaces.every((p) => typeof p?.earthlyBranch === 'string' && typeof p?.name === 'string')) return [];
  const rel = analyzeZiweiPatternRelations(palaces, patterns);
  const parts = digestFields([
    ['吉格受破', rel.damagedAuspicious.slice(0, 2).map((item) => `${item.patternName}（${item.breakers.slice(0, 2).join('、')}）`).join('；')],
    ['凶格/落陷救应', rel.inauspiciousRescues.slice(0, 2).map((item) => `${item.targetName}→${item.status}`).join('；')],
  ]);
  return parts.length ? parts : digestFields([['格局协同', rel.synergies[0]]]);
}

export function digestZiwei(rec: DigestRecord): string[] {
  const natal = rec.natal as {
    soulBranch?: string;
    bodyBranch?: string;
    fiveElementsClass?: string;
    palaces?: readonly ZiweiPatternPalace[];
    patterns?: readonly ZiweiPattern[];
  } | undefined;
  if (!natal) return [];
  const patNames = (natal.patterns ?? []).slice(0, 3).map((p) => p.name);
  const ming = natal.palaces?.find((p) => p.name === '命宫');
  const fmtPalaceStars = (p: ZiweiPatternPalace | undefined) => !p ? ''
    : p.majorStars?.length
      ? p.majorStars.map((s) => `${s.name}${s.mutagen ? `化${s.mutagen}` : ''}`).join('、')
      : `空宫借对宫${natal.palaces?.[resolveOppositePalaceIndex(p.index)]?.majorStars?.map((s) => s.name).join('、') || '无'}`;
  const mingStars = fmtPalaceStars(ming);
  const caiStars = fmtPalaceStars(natal.palaces?.find((p) => p.name === '财帛'));
  const guanStars = fmtPalaceStars(natal.palaces?.find((p) => p.name === '官禄'));
  const triSummary = [caiStars ? `财(${caiStars})` : '', guanStars ? `官(${guanStars})` : ''].filter(Boolean).join('·');
  const balance = summarizeZiweiPatternBalanceLines(natal as unknown as DigestRecord);
  type MutagenPlace = { mutagen?: string; star?: string; natalPalace?: string };
  type Layer = { name?: string; heavenlyStem?: string; earthlyBranch?: string; nominalAge?: number; mutagenPlacements?: readonly MutagenPlace[] };
  const layers = (rec.reference as { layers?: { decadal?: Layer; yearly?: Layer; age?: Layer } } | undefined)?.layers;
  const decadalLabel = layers?.decadal?.name || '大限';
  const nominalAge = layers?.age?.nominalAge ?? layers?.yearly?.nominalAge;
  const fmtLayerMut = (l: Layer | undefined) => (l?.mutagenPlacements ?? [])
    .filter((m) => (m.mutagen === '禄' || m.mutagen === '忌') && m.star && m.natalPalace)
    .map((m) => `${m.star}化${m.mutagen}入${m.natalPalace}`)
    .join('/');
  const flow = [[decadalLabel, layers?.decadal], ['流年', layers?.yearly]].flatMap(([label, layer]) => {
    if (typeof layer !== 'object' || !layer) return [];
    const mutText = fmtLayerMut(layer);
    return [`${label}${layer.heavenlyStem ?? ''}${layer.earthlyBranch ?? ''}${label === '流年' && nominalAge ? `(虚岁${nominalAge}岁)` : ''}${mutText ? `[${mutText}]` : ''}`];
  });
  return digestFields([
    ['命盘骨架', `命宫${natal.soulBranch ?? ''}${mingStars ? `（${mingStars}）` : ''}、身宫${natal.bodyBranch ?? ''}（${natal.fiveElementsClass ?? ''}）${triSummary ? `；三方${triSummary}` : ''}${patNames.length ? `；命中格局：${patNames.join('、')}` : ''}。`],
    ['格局制衡', balance.length > 0 && balance.join('｜') + '。'],
    ['当前运限', flow.join(' / ')],
  ]);
}
