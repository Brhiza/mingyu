import tables from './data/chinese-naming.json';
import type { CharacterDetail, CharacterDictionary } from './characters';
import { baseNameReading, createSurnameStrokeScorer, firstNameReading, namingPreferences } from './naming-foundation';

const pools = tables.pools;
export type Gender = keyof typeof pools;
const poolSets = { male: new Set(pools.male), female: new Set(pools.female), general: new Set(pools.general) };
export const han = (text?: string) => [...new Set([...(text ?? '')].filter((char) => /\p{Script=Han}/u.test(char)))];

const UNSUITABLE_CHARS = new Set(tables.UNSUITABLE_CHARS);
const GOOD_STRUCTURES = new Set(tables.GOOD_STRUCTURES);
const COMPLEX_STRUCTURES = new Set(tables.COMPLEX_STRUCTURES);
const radicals = {
  male: new Set(tables.MALE_RADICALS), female: new Set(tables.FEMALE_RADICALS), general: new Set(tables.GENERAL_RADICALS),
};

export function namingReading(pinyin?: string) {
  const first = firstNameReading(pinyin);
  return { first, base: baseNameReading(first) };
}
export type NamingReading = ReturnType<typeof namingReading>;
const readingByCharacter = new WeakMap<CharacterDetail, NamingReading>();
export function characterReading(meta: CharacterDetail) {
  let reading = readingByCharacter.get(meta);
  if (!reading) { reading = namingReading(meta.pinyin); readingByCharacter.set(meta, reading); }
  return reading;
}
export function homophonePenalty(a: NamingReading, b: NamingReading) {
  if (a.first && a.first === b.first) return -50;
  return a.base && a.base === b.base ? -30 : 0;
}
export function evaluateNamingHomophonePenalty(aPinyin?: string, bPinyin?: string): number {
  return homophonePenalty(namingReading(aPinyin), namingReading(bPinyin));
}

function baseCharacterScore(meta: CharacterDetail, gender: Gender) {
  let score = poolSets[gender].has(meta.simplified) ? 40 : poolSets.general.has(meta.simplified) ? 20 : 0;
  const radical = meta.radical ?? '';
  if (radicals[gender].has(radical)) score += gender === 'general' ? 6 : 10;
  if (gender === 'male' && radical === '女') score -= 25;

  if (meta.structure && GOOD_STRUCTURES.has(meta.structure)) score += 6;
  else if (meta.structure && COMPLEX_STRUCTURES.has(meta.structure)) score -= 12;
  if (meta.kangxiStrokes >= 4 && meta.kangxiStrokes <= 16) score += 6;
  else if (meta.kangxiStrokes >= 3 && meta.kangxiStrokes <= 18) score += 2;
  return score;
}

export function elementScore(meta: CharacterDetail, preference: ReturnType<typeof namingPreferences>) {
  const element = meta.wuxing;
  return !element ? 0 : preference.stable.includes(element) ? 45 : preference.conditional.includes(element) ? 22 : 0;
}

const exactStrokeKey = (meta: CharacterDetail) => `${meta.simplified}:${meta.kangxiStrokes}`;
export const byScore = (a: { score: number }, b: { score: number }) => b.score - a.score;
export type NameSelection = { names: string[]; pool: string[]; candidateText?: string };

function createNamingDictionary(dict: CharacterDictionary) {
  const metadata = (char: string) => {
    const id = dict.recordId(char);
    return id === undefined ? undefined : dict.detailAt(id);
  };
  const eligible = new Set(dict.searchOrder.filter((id) => {
    const [, key, , strokes, , element, pinyin, , , structure, , , common] = dict.rows[id];
    return common && !!element && !!pinyin && !UNSUITABLE_CHARS.has(key) &&
      !COMPLEX_STRUCTURES.has(structure ?? '') && strokes >= 2 && strokes <= 22;
  }));
  function makeEntry(char: string, meta: CharacterDetail, gender: Gender) {
    return { char, meta, key: exactStrokeKey(meta), reading: characterReading(meta), score: baseCharacterScore(meta, gender) };
  }
  type Entry = ReturnType<typeof makeEntry>;
  function basePool(gender: Gender) {
    const entries = new Map<string, Entry>();
    const add = (rawChar: string, meta = metadata(rawChar)) => {
      if (!meta) return;
      const key = exactStrokeKey(meta);
      if (entries.has(key)) return;
      const simplified = metadata(meta.simplified);
      const char = simplified && exactStrokeKey(simplified) === key ? meta.simplified : rawChar;
      entries.set(key, makeEntry(char, metadata(char)!, gender));
    };
    for (const char of pools[gender] + pools.general) add(char);
    // Retain all indexed forms of curated characters, including forms with distinct strokes.
    for (const id of dict.searchOrder) {
      const [rawChar, simplified] = dict.rows[id];
      if (eligible.has(id) || poolSets[gender].has(simplified) || poolSets.general.has(simplified)) add(rawChar, dict.detailAt(id));
    }
    return [...entries.values()];
  }
  const basePools: Partial<Record<Gender, Entry[]>> = {};
  const rankings = new Map<string, Entry[]>();
  const selections = new Map<string, NameSelection>();
  return {
    metadata,
    makeEntry,
    selectNames(key: string, select: () => NameSelection) {
      const cached = selections.get(key);
      if (cached) return cached;
      const selection = select();
      if (selections.size >= 16) selections.delete(selections.keys().next().value!);
      selections.set(key, selection);
      return selection;
    },
    rankedPool(gender: Gender, preference: ReturnType<typeof namingPreferences>) {
      const key = `${gender}:${preference.stable.join(',')}:${preference.conditional.join(',')}`;
      let ranked = rankings.get(key);
      if (!ranked) {
        const pool = basePools[gender] ??= basePool(gender);
        ranked = pool.map((entry) => ({ ...entry, score: entry.score + elementScore(entry.meta, preference) })).sort(byScore);
        if (rankings.size >= 8) rankings.delete(rankings.keys().next().value!);
        rankings.set(key, ranked);
      }
      return ranked;
    },
  };
}

const namingDictionaries = new WeakMap<CharacterDictionary, ReturnType<typeof createNamingDictionary>>();
export function namingDictionary(dict: CharacterDictionary) {
  let value = namingDictionaries.get(dict);
  if (!value) namingDictionaries.set(dict, value = createNamingDictionary(dict));
  return value;
}

export type NamingEntry = ReturnType<ReturnType<typeof createNamingDictionary>['makeEntry']>;
type ScoredPair = { given: string; score: number; firstIndex: number; secondIndex: number };

/** Exact best two per first glyph, then global top limit. Entries are in stable descending score order. */
export function rankFreeDoubleNames(
  entries: readonly NamingEntry[],
  scoreStrokes: ReturnType<typeof createSurnameStrokeScorer>,
  surnameReading: NamingReading,
  limit: number,
  options?: { allSurnameReadings?: readonly NamingReading[] },
) {
  const allSurnameReadings = options?.allSurnameReadings;
  const nonAdjacentSurnameReadings = allSurnameReadings && allSurnameReadings.length > 1
    ? allSurnameReadings.slice(0, -1)
    : [];
  const buckets = new Map<number, number[]>();
  entries.forEach(({ meta }, index) => {
    const group = buckets.get(meta.kangxiStrokes);
    if (group) group.push(index);
    else buckets.set(meta.kangxiStrokes, [index]);
  });
  const byPairRank = (a: ScoredPair, b: ScoredPair) =>
    b.score - a.score || a.firstIndex - b.firstIndex || a.secondIndex - b.secondIndex;
  const bucketPlans = new Map<number, Array<{ indices: number[]; strokeScore: number; bound: number }>>();
  const bestByFirst = new Map<string, ScoredPair[]>();
  let winners: ScoredPair[] = [];
  for (const [firstIndex, first] of entries.entries()) {
    const strokes = first.meta.kangxiStrokes;
    let plan = bucketPlans.get(strokes);
    if (!plan) {
      plan = [...buckets].map(([secondStrokes, indices]) => {
        const strokeScore = scoreStrokes(strokes, secondStrokes) * 2;
        return { indices, strokeScore, bound: strokeScore + entries[indices[0]].score + 6 };
      }).sort((a, b) => b.bound - a.bound);
      bucketPlans.set(strokes, plan);
    }
    let firstCrossPenalty = 0;
    for (const r of nonAdjacentSurnameReadings) firstCrossPenalty += homophonePenalty(r, first.reading);
    const subtotal = first.score + homophonePenalty(surnameReading, first.reading) + firstCrossPenalty;
    const cutoff = winners[limit - 1]?.score ?? -Infinity;
    if (subtotal + plan[0].bound < cutoff) continue;
    const best = bestByFirst.get(first.meta.simplified) ?? [];
    for (const { indices, strokeScore, bound } of plan) {
      if (subtotal + bound < Math.max(cutoff, best[1]?.score ?? -Infinity)) break;
      for (const secondIndex of indices) {
        const second = entries[secondIndex];
        const ceiling = subtotal + strokeScore + second.score + 6;
        if (ceiling < Math.max(cutoff, best[1]?.score ?? -Infinity)) break;
        if (first.meta.simplified === second.meta.simplified) continue;
        const structureBonus = first.meta.structure && second.meta.structure && first.meta.structure !== second.meta.structure ? 6 : 0;
        const radicalPenalty = first.meta.radical && second.meta.radical && first.meta.radical === second.meta.radical ? -4 : 0;
        let secondCrossPenalty = 0;
        if (allSurnameReadings) {
          for (const r of allSurnameReadings) secondCrossPenalty += homophonePenalty(r, second.reading);
        }
        const score = ceiling - 6 + structureBonus + radicalPenalty + homophonePenalty(first.reading, second.reading) + secondCrossPenalty;
        if (score < cutoff) continue;
        const pair = { given: first.char + second.char, score, firstIndex, secondIndex };
        if (best.length === 2 && byPairRank(pair, best[1]) >= 0) continue;
        best.push(pair);
        best.sort(byPairRank);
        if (best.length > 2) best.pop();
      }
    }
    if (!best.length) continue;
    bestByFirst.set(first.meta.simplified, best);
    const additions = best.filter((pair) => pair.firstIndex === firstIndex);
    if (additions.length) {
      const retained = winners.filter((pair) => entries[pair.firstIndex].meta.simplified !== first.meta.simplified);
      winners = [...retained, ...best].sort(byPairRank).slice(0, limit);
    }
  }
  return winners;
}
