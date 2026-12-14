import { asRecord, records, candidateWindows, unwrapBoardData } from '../shared/types';

import type { calculateZiweiCandidateData } from '../../../../systems/ziwei';
import type { ZiweiHoroscopeScopeItem, ZiweiStar as EngineStar } from '../../../../systems/ziwei/types';

type Candidate = Awaited<ReturnType<typeof calculateZiweiCandidateData>>;
type EngineNatal = Candidate['natal'];
type EnginePalace = EngineNatal['palaces'][number];
type EngineLayer = NonNullable<Candidate['reference']>['layers']['decadal'];
type DecadalPeriod = NonNullable<Candidate['reference']>['decadalPeriod'];

export type ZiweiStar = Pick<EngineStar, 'name' | 'brightness' | 'mutagen'>;
export type ZiweiPalace = Pick<EnginePalace, 'index' | 'name' | 'heavenlyStem' | 'earthlyBranch'> &
  Partial<Omit<EnginePalace, 'index' | 'name' | 'heavenlyStem' | 'earthlyBranch' | 'decadal'>> &
  { decadal?: Partial<EnginePalace['decadal']> };
export type ZiweiScopeLayer = Partial<Pick<ZiweiHoroscopeScopeItem, 'heavenlyStem' | 'earthlyBranch' | 'palaceNames' | 'stars'>> &
  Partial<Pick<EngineLayer, 'mutagenPlacements' | 'nominalAge'>>;
type ZiweiNatal = Partial<Omit<EngineNatal, 'palaces'>> & { palaces: ZiweiPalace[] };

export type LayerKey = 'natal' | 'decadal' | 'yearly' | 'age' | 'monthly';

export const LAYER_LABELS: Record<LayerKey, { title: string; prefix: string }> = {
  natal: { title: '本命盘', prefix: '本' },
  decadal: { title: '大限盘', prefix: '限' },
  yearly: { title: '流年盘', prefix: '年' },
  age: { title: '小限盘', prefix: '岁' },
  monthly: { title: '流月盘', prefix: '月' },
};

const PALACE_ROWS = [
  [3, 4, 5, 6], [2, null, null, 7], [1, null, null, 8], [0, 11, 10, 9],
] as const;
export const ZIWEI_GRID_ORDER = PALACE_ROWS.flat().filter((index) => index !== null);
export const ZIWEI_PALACE_CENTER: Record<number, readonly [number, number]> = Object.fromEntries(
  PALACE_ROWS.flatMap((row, y) => row.flatMap((index, x) => index === null ? [] : [[index, [x * 25 + 12.5, y * 25 + 12.5]]])),
);

type ZiweiBoardRules = Partial<import('../../../../systems/ziwei/types').ZiweiEngineRules>;

export type ZiweiBundle = {
  dailyLabel?: string;
  dailyRows?: { title: string; description: string }[];
  natal: ZiweiNatal;
  layers?: Partial<Record<Exclude<LayerKey, 'natal'>, ZiweiScopeLayer>>;
  decadalPeriod?: DecadalPeriod;
  referenceLunar?: string;
  rules?: ZiweiBoardRules;
};

export function extractZiweiUnknownCandidates(value: unknown) {
  const data = unwrapBoardData(value);
  const unknown = asRecord(data?.unknown);
  if (data?.natal || !unknown) return undefined;
  const rows = records(unknown.candidates);
  const windows = candidateWindows(rows);
  const candidates = rows.flatMap((candidate, index) => {
    const bundle = extractZiweiBundle(candidate.chart);
    return bundle ? [{ bundle, ...windows[index] }] : [];
  });
  return candidates.length ? { isShichen: Boolean(asRecord(unknown.source)?.shichen), candidates } : undefined;
}

export function extractZiweiBundle(value: unknown): ZiweiBundle | undefined {
  const data = unwrapBoardData(value);
  if (!data) return undefined;
  const natal = asRecord(data.natal) ?? data;
  if (!Array.isArray(natal.palaces) || natal.palaces.length < 12) return undefined;
  const reference = asRecord(data.reference);
  const range = asRecord(data.dailyRange);
  const dates = range?.dates;
  const segments = data.dailySegments;
  return {
    dailyLabel: typeof range?.label === 'string' ? range.label : undefined,
    dailyRows: Array.isArray(dates) && Array.isArray(segments) ? dates.flatMap((date, index) => {
      const d = asRecord(date);
      const rows = segments[index];
      const civil = d ? `${d.year}-${String(d.month).padStart(2, '0')}-${String(d.day).padStart(2, '0')}` : '';
      if (!Array.isArray(rows) || !rows.length) return [{ title: civil, description: '当日未确认已出生或该日期不存在。' }];
      return rows.map(row => {
        const part = asRecord(row);
        return {
          title: `${civil} · ${String(part?.ganZhi ?? '—')}`,
          description: `${part?.span || '当地全天'} · 流日本宫：${String(part?.natalPalaceName ?? '—')}${part?.jiStar ? ` · 流日化忌：${String(part.jiStar)}` : ''}`,
        };
      });
    }) : undefined,
    natal: natal as unknown as ZiweiNatal,
    layers: asRecord(reference?.layers) as ZiweiBundle['layers'],
    decadalPeriod: asRecord(reference?.decadalPeriod) as ZiweiBundle['decadalPeriod'],
    referenceLunar: typeof reference?.lunarDate === 'string' ? reference.lunarDate : undefined,
    rules: asRecord(asRecord(data.basis)?.rules) ?? asRecord(data.rules),
  };
}

export function formatZiweiAgeRange(palace: ZiweiPalace, period?: DecadalPeriod) {
  const range = period?.range ?? palace.decadal?.range;
  if (!Array.isArray(range) || range.length !== 2) return undefined;
  return `${period?.kind === 'childhood' ? '童限' : '大限'} ${range.join('–')}岁`;
}

export function getSanfangIndices(index: number) {
  const opposite = (index + 6) % 12;
  const trine1 = (index + 4) % 12;
  const trine2 = (index + 8) % 12;
  return { opposite, trines: [trine1, trine2] as const };
}

export function collectSelfMutagens(palace: ZiweiPalace): Map<string, string> {
  const map = new Map<string, string>();
  for (const ft of palace.flyingTransformations ?? []) {
    if (ft.targetIndex === palace.index || ft.relation === 'self') {
      map.set(ft.star, ft.mutagen);
    }
  }
  return map;
}

export function getBrightnessClass(b?: string): string {
  if (!b) return '';
  if (b === '庙' || b === '旺') return 'is-high';
  if (b === '得' || b === '利') return 'is-mid';
  if (b === '陷' || b === '不') return 'is-low';
  return '';
}

