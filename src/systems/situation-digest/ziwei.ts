import { analyzeZiweiPatternRelations, type ZiweiPattern, type ZiweiPatternPalace } from '../ziwei-patterns';
import type { DigestRecord } from './types';

export function normalizeDigestPalaceName(name: string): string {
  const bare = name.endsWith('宫') ? name.slice(0, -1) : name;
  return bare === '仆役' ? '交友' : bare;
}

export function summarizeZiweiPatternBalanceLines(natal: Record<string, unknown> | undefined): string[] {
  if (!natal) return [];
  const palaces = natal.palaces as readonly ZiweiPatternPalace[] | undefined;
  const patterns = natal.patterns as readonly ZiweiPattern[] | undefined;
  if (!Array.isArray(palaces) || palaces.length !== 12 || !Array.isArray(patterns)) return [];
  if (!palaces.every((p) => typeof p?.earthlyBranch === 'string' && typeof p?.name === 'string')) return [];
  const rel = analyzeZiweiPatternRelations(palaces, patterns);
  const parts: string[] = [];
  if (rel.damagedAuspicious.length) {
    parts.push(
      `吉格受破：${rel.damagedAuspicious.slice(0, 2).map((d) => `${d.patternName}（${d.breakers.slice(0, 2).join('、')}）`).join('；')}`,
    );
  }
  if (rel.inauspiciousRescues.length) {
    parts.push(
      `凶格/落陷救应：${rel.inauspiciousRescues.slice(0, 2).map((r) => `${r.targetName}→${r.status}`).join('；')}`,
    );
  }
  if (!parts.length && rel.synergies.length) {
    parts.push(`格局协同：${rel.synergies[0]}`);
  }
  return parts;
}

export function digestZiwei(rec: DigestRecord): string[] {
  const lines: string[] = [];
  const natal = rec.natal as {
    soulBranch?: string;
    bodyBranch?: string;
    fiveElementsClass?: string;
    palaces?: readonly (ZiweiPatternPalace & {
      flyingTransformations?: readonly { mutagen: string; star: string; targetName: string; relation: string }[];
    })[];
    patterns?: readonly ZiweiPattern[];
  } | undefined;
  if (!natal) return lines;
  const patNames = (natal.patterns ?? []).slice(0, 3).map((p) => p.name);
  const ming = natal.palaces?.find((p) => p.name === '命宫');
  const mingStars = ming?.majorStars?.length
    ? ming.majorStars.map((s) => `${s.name}${s.mutagen ? `化${s.mutagen}` : ''}`).join('、')
    : ming
      ? `空宫借对宫${natal.palaces?.[(ming.index + 6) % 12]?.majorStars?.map((s) => s.name).join('、') || '无'}`
      : '';
  lines.push(
    `命盘骨架：命宫${natal.soulBranch ?? ''}${mingStars ? `（${mingStars}）` : ''}、身宫${natal.bodyBranch ?? ''}（${natal.fiveElementsClass ?? ''}）${patNames.length ? `；命中格局：${patNames.join('、')}` : ''}。`,
  );
  const zwParts = summarizeZiweiPatternBalanceLines(natal as unknown as Record<string, unknown>);
  if (zwParts.length) {
    lines.push(`格局制衡：${zwParts.join('｜')}。`);
  }
  const refLayers = (rec.reference as { layers?: { decadal?: { heavenlyStem?: string; earthlyBranch?: string; nominalAge?: number }; yearly?: { heavenlyStem?: string; earthlyBranch?: string; nominalAge?: number } } } | undefined)?.layers;
  if (refLayers?.decadal || refLayers?.yearly) {
    const flowParts = [
      refLayers.decadal ? `大限${refLayers.decadal.heavenlyStem ?? ''}${refLayers.decadal.earthlyBranch ?? ''}` : '',
      refLayers.yearly ? `流年${refLayers.yearly.heavenlyStem ?? ''}${refLayers.yearly.earthlyBranch ?? ''}${refLayers.yearly.nominalAge ? `(${refLayers.yearly.nominalAge}虚岁)` : ''}` : '',
    ].filter(Boolean);
    if (flowParts.length) lines.push(`当前运限：${flowParts.join(' / ')}。`);
  }
  return lines;
}
