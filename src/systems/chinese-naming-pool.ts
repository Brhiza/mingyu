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
const MAX_PAIR_SHAPE_SCORE = 6;
/** 固定辈分字只限制候选位置，双字之间的形体取分与自由组合一致。 */
export function namingPairShapeScore(a: CharacterDetail, b: CharacterDetail) {
  const structureBonus = a.structure && b.structure && a.structure !== b.structure ? MAX_PAIR_SHAPE_SCORE : 0;
  const radicalPenalty = a.radical && a.radical === b.radical ? -4 : 0;
  return structureBonus + radicalPenalty;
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

/** 全字池前 limit。字分已稳定降序，字形最多加 6 分，同音只扣分；同分仍须比较原索引。 */
export function rankFreeDoubleNames(
  entries: readonly NamingEntry[],
  scoreStrokes: ReturnType<typeof createSurnameStrokeScorer>,
  surnameReading: NamingReading,
  limit: number,
  options?: { allSurnameReadings?: readonly NamingReading[] },
) {
  if (limit < 1 || entries.length === 0) return [] as ScoredPair[];
  const count = entries.length;
  const allSurnameReadings = options?.allSurnameReadings;
  const hasAllSurname = Boolean(allSurnameReadings);
  const nonAdjacentSurnameReadings = allSurnameReadings && allSurnameReadings.length > 1
    ? allSurnameReadings.slice(0, -1)
    : [];

  const scores = new Float64Array(count);
  const strokes = new Int32Array(count);
  const firstReadings = new Array<string>(count);
  const baseReadings = new Array<string>(count);
  const simplifieds = new Array<string>(count);
  const structures = new Array<string | null>(count);
  const radicals = new Array<string | undefined>(count);
  const buckets = new Map<number, number[]>();
  let isDescending = true;
  let prevScore = Infinity;

  for (let i = 0; i < count; i++) {
    const entry = entries[i]!;
    const s = entry.score;
    const meta = entry.meta;
    const st = meta.kangxiStrokes;
    const r = entry.reading;
    scores[i] = s;
    strokes[i] = st;
    firstReadings[i] = r.first;
    baseReadings[i] = r.base;
    simplifieds[i] = meta.simplified;
    structures[i] = meta.structure;
    radicals[i] = meta.radical;
    if (s > prevScore) isDescending = false;
    prevScore = s;
    let group = buckets.get(st);
    if (group) group.push(i);
    else buckets.set(st, [i]);
  }

  const bucketEntries: Array<[number, Int32Array]> = [];
  for (const [stroke, list] of buckets) {
    if (!isDescending) list.sort((a, b) => scores[b]! - scores[a]!);
    bucketEntries.push([stroke, Int32Array.from(list)]);
  }

  const bucketPlans = new Map<number, Array<{ indices: Int32Array; strokeScore: number; bound: number }>>();
  const getPlan = (stroke: number) => {
    let plan = bucketPlans.get(stroke);
    if (!plan) {
      plan = bucketEntries.map(([secondStrokes, indices]) => {
        const strokeScore = scoreStrokes(stroke, secondStrokes) * 2;
        return { indices, strokeScore, bound: strokeScore + scores[indices[0]!]! + MAX_PAIR_SHAPE_SCORE };
      }).sort((a, b) => b.bound - a.bound);
      bucketPlans.set(stroke, plan);
    }
    return plan;
  };

  let globalMaxBound = -Infinity;
  if (isDescending) {
    for (let i = 0; i < bucketEntries.length; i++) {
      const top = getPlan(bucketEntries[i]![0])[0]!.bound;
      if (top > globalMaxBound) globalMaxBound = top;
    }
  }

  const surFirst = surnameReading.first;
  const surBase = surnameReading.base;
  const topWinners: Array<{ score: number; firstIndex: number; secondIndex: number }> = [];
  let cutoff = -Infinity;
  let full = false;

  const insertWinner = (score: number, firstIndex: number, secondIndex: number) => {
    let lo = 0;
    let hi = topWinners.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      const other = topWinners[mid]!;
      const cmp = other.score - score || firstIndex - other.firstIndex || secondIndex - other.secondIndex;
      if (cmp < 0) hi = mid;
      else lo = mid + 1;
    }
    topWinners.splice(lo, 0, { score, firstIndex, secondIndex });
    if (full) {
      topWinners.pop();
      cutoff = topWinners[limit - 1]!.score;
    } else if (topWinners.length === limit) {
      full = true;
      cutoff = topWinners[limit - 1]!.score;
    }
  };

  for (let firstIndex = 0; firstIndex < count; firstIndex++) {
    const firstScore = scores[firstIndex]!;
    if (isDescending && full && firstScore + globalMaxBound < cutoff) break;
    const fFirst = firstReadings[firstIndex]!;
    const fBase = baseReadings[firstIndex]!;
    let subtotal = firstScore;
    if (surFirst && surFirst === fFirst) subtotal -= 50;
    else if (surBase && surBase === fBase) subtotal -= 30;
    if (nonAdjacentSurnameReadings.length > 0) {
      for (let rIdx = 0; rIdx < nonAdjacentSurnameReadings.length; rIdx++) {
        const sr = nonAdjacentSurnameReadings[rIdx]!;
        if (sr.first && sr.first === fFirst) subtotal -= 50;
        else if (sr.base && sr.base === fBase) subtotal -= 30;
      }
    }
    const plan = getPlan(strokes[firstIndex]!);
    if (full && subtotal + plan[0]!.bound < cutoff) continue;

    const fSimp = simplifieds[firstIndex]!;
    const fStruct = structures[firstIndex];
    const fRad = radicals[firstIndex];

    for (let pIdx = 0; pIdx < plan.length; pIdx++) {
      const bucket = plan[pIdx]!;
      if (full && subtotal + bucket.bound < cutoff) break;
      const indices = bucket.indices;
      const subPlusStroke = subtotal + bucket.strokeScore;
      for (let j = 0; j < indices.length; j++) {
        const secondIndex = indices[j]!;
        const base = subPlusStroke + scores[secondIndex]!;
        if (full && base + MAX_PAIR_SHAPE_SCORE < cutoff) break;
        if (fSimp === simplifieds[secondIndex]) continue;
        let score = base;
        const sStruct = structures[secondIndex];
        if (fStruct && sStruct && fStruct !== sStruct) score += MAX_PAIR_SHAPE_SCORE;
        const sRad = radicals[secondIndex];
        if (fRad && fRad === sRad) score -= 4;
        const sFirst = firstReadings[secondIndex]!;
        const sBase = baseReadings[secondIndex]!;
        if (fFirst && fFirst === sFirst) score -= 50;
        else if (fBase && fBase === sBase) score -= 30;
        if (hasAllSurname) {
          for (let rIdx = 0; rIdx < allSurnameReadings!.length; rIdx++) {
            const sr = allSurnameReadings![rIdx]!;
            if (sr.first && sr.first === sFirst) score -= 50;
            else if (sr.base && sr.base === sBase) score -= 30;
          }
        }
        if (full) {
          if (score < cutoff) continue;
          const last = topWinners[limit - 1]!;
          if (score === cutoff && (firstIndex > last.firstIndex || (firstIndex === last.firstIndex && secondIndex >= last.secondIndex))) continue;
        }
        insertWinner(score, firstIndex, secondIndex);
      }
    }
  }
  return topWinners.map((item) => ({
    given: entries[item.firstIndex]!.char + entries[item.secondIndex]!.char,
    score: item.score,
    firstIndex: item.firstIndex,
    secondIndex: item.secondIndex,
  }));
}
