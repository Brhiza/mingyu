import tables from './data/chinese-naming.json';
import copy from './data/chinese-naming-interpretation.json';
import { formatSections } from './shared/declarative';
import { isSmoothNamingSancai } from './situation-digest/naming';
import type { z } from 'zod';
import type { chineseNamingInput } from '../schemas/index';
import type { CharacterIndexLoader, CharacterShardLoader } from '../data/loaders/character-data';
import type { StaticDatasetLoader } from '../data/loaders/static-data';
import { inputError } from '../core/domain-error-base';
import { sameJsonValue } from '../core/json-value';
import type { PromptMeta } from '../prompt/prompt-meta';
import { snapshotTampered } from '../core/snapshot-verify';
import { loadCharacterDictionary, type CharacterDetail, type CharacterDictionary } from './characters';
import { baseNameReading, birthFacts, birthForNaming, createSurnameStrokeScorer, detectToneCategory, firstNameReading, getSurnameReading, nameCharacterFacts, nameFacts, nameReading, nameStructure, namingDetails, namingPreferences, namingPromptSelection } from './naming-foundation';
import { buildMethodSituationDigest } from './situation-digest';

type Input = z.infer<typeof chineseNamingInput>;
type Source = Omit<Input, 'question' | 'currentTime'>;
const pools = tables.pools;
type Gender = keyof typeof pools;
const poolSets = { male: new Set(pools.male), female: new Set(pools.female), general: new Set(pools.general) };
const han = (text?: string) => [...new Set([...(text ?? '')].filter((char) => /\p{Script=Han}/u.test(char)))];

const UNSUITABLE_CHARS = new Set(tables.UNSUITABLE_CHARS);
const GOOD_STRUCTURES = new Set(tables.GOOD_STRUCTURES);
const COMPLEX_STRUCTURES = new Set(tables.COMPLEX_STRUCTURES);
const radicals = {
  male: new Set(tables.MALE_RADICALS), female: new Set(tables.FEMALE_RADICALS), general: new Set(tables.GENERAL_RADICALS),
};

function namingReading(pinyin?: string) {
  const first = firstNameReading(pinyin);
  return { first, base: baseNameReading(first) };
}
type NamingReading = ReturnType<typeof namingReading>;
const readingByCharacter = new WeakMap<CharacterDetail, NamingReading>();
function characterReading(meta: CharacterDetail) {
  let reading = readingByCharacter.get(meta);
  if (!reading) { reading = namingReading(meta.pinyin); readingByCharacter.set(meta, reading); }
  return reading;
}
function homophonePenalty(a: NamingReading, b: NamingReading) {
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

const exactStrokeKey = (meta: CharacterDetail) => `${meta.simplified}:${meta.kangxiStrokes}`;
const byScore = (a: { score: number }, b: { score: number }) => b.score - a.score;
type NameSelection = { names: string[]; pool: string[]; candidateText?: string };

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

function elementScore(meta: CharacterDetail, preference: ReturnType<typeof namingPreferences>) {
  const element = meta.wuxing;
  return !element ? 0 : preference.stable.includes(element) ? 45 : preference.conditional.includes(element) ? 22 : 0;
}

const namingDictionaries = new WeakMap<CharacterDictionary, ReturnType<typeof createNamingDictionary>>();
function namingDictionary(dict: CharacterDictionary) {
  let value = namingDictionaries.get(dict);
  if (!value) namingDictionaries.set(dict, value = createNamingDictionary(dict));
  return value;
}

type NamingEntry = ReturnType<ReturnType<typeof createNamingDictionary>['makeEntry']>;
type ScoredPair = { given: string; score: number; firstIndex: number; secondIndex: number };

/** Exact best two per first glyph, then global top limit. Entries are in stable descending score order. */
export function rankFreeDoubleNames(
  entries: readonly NamingEntry[],
  scoreStrokes: ReturnType<typeof createSurnameStrokeScorer>,
  surnameReading: NamingReading,
  limit: number,
) {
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
    const subtotal = first.score + homophonePenalty(surnameReading, first.reading);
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
        const score = ceiling - 6 + structureBonus + homophonePenalty(first.reading, second.reading);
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

async function dataFor(input: Source, dict: CharacterDictionary, loadShard?: CharacterShardLoader, loadIndex?: CharacterIndexLoader, staticDataset?: StaticDatasetLoader) {
  const cache = namingDictionary(dict);
  const { metadata } = cache;
  const canonical = (char: string) => metadata(char)?.simplified ?? char;
  const surname = input.surname.trim(), surnameChars = [...surname], length = input.givenNameLength ?? 2, gender = input.gender ?? 'general', limit = input.limit ?? 20;
  if (surnameChars.length < 1 || surnameChars.length > 2 || surnameChars.some((char) => !/\p{Script=Han}/u.test(char))) throw inputError('姓氏需为一至二个汉字。', 'surname');
  const missing = surnameChars.filter((char) => !metadata(char));
  if (missing.length) throw inputError(`姓氏用字暂未收录在字典中：${[...new Set(missing)].join('、')}。`, 'surname');
  const generation = input.generationCharacter?.trim() || undefined;
  if (generation && ([...generation].length !== 1 || !/\p{Script=Han}/u.test(generation))) throw inputError('辈分字只能填写一个汉字。', 'generationCharacter');
  if (!generation && input.generationPosition) throw inputError('指定辈分字位置时须提供辈分字。', 'generationPosition');
  if (generation && length === 1 && input.generationPosition === 'second') throw inputError('单字名不能指定辈分字为第二字。', 'generationPosition');
  if (generation && !metadata(generation)) throw inputError('辈分字暂未收录在字典中。', 'generationCharacter');
  const forbidden = new Set(han(input.forbiddenCharacters).map(canonical));
  if (generation && forbidden.has(canonical(generation))) throw inputError('辈分字不能同时设为忌用字。', 'generationCharacter');
  const preferred = han(input.preferredCharacters).filter((char) => !forbidden.has(canonical(char))), preferredSet = new Set(preferred);
  const unavailablePreferredCharacters = preferred.filter((char) => !metadata(char));
  const surnameMetas = surnameChars.map((char) => metadata(char)!);
  const surnameStrokes = surnameMetas.map((item) => item.kangxiStrokes);
  const lastSurnameMeta = surnameMetas.at(-1)!;
  const lastSurnameReading = getSurnameReading(surnameChars, surnameChars.length - 1, lastSurnameMeta.simplified);
  const surnameReading = lastSurnameReading === undefined ? characterReading(lastSurnameMeta) : namingReading(lastSurnameReading);
  const scoreStrokes = createSurnameStrokeScorer(surnameStrokes);
  const birthContext = await birthForNaming(input.birth, input.birthRange, staticDataset), preference = namingPreferences(input.preferredElements, birthContext);
  const selectionKey = JSON.stringify([surname, surnameStrokes, surnameReading.first, gender, length, limit, generation,
    input.generationPosition, preferred, [...forbidden].sort(), preference.stable, preference.conditional]);
  const selection = cache.selectNames(selectionKey, () => {
    const ranked = cache.rankedPool(gender, preference);
    const preferredKeys = new Set<string>();
    const preferredEntries = preferred.flatMap((char) => {
      const meta = metadata(char);
      if (!meta) return [];
      const entry = cache.makeEntry(char, meta, gender);
      if (preferredKeys.has(entry.key)) return [];
      preferredKeys.add(entry.key);
      entry.score += 200 + elementScore(meta, preference);
      return [entry];
    }).sort(byScore);

    const selectedEntries = [];
    let preferredIndex = 0;
    let baseIndex = 0;
    while (length === 2 || !generation || selectedEntries.length < 80) {
      while (baseIndex < ranked.length && (preferredKeys.has(ranked[baseIndex].key) || forbidden.has(ranked[baseIndex].meta.simplified))) baseIndex++;
      const base = ranked[baseIndex], favored = preferredEntries[preferredIndex];
      if (favored && (!base || favored.score >= base.score)) {
        selectedEntries.push(favored);
        preferredIndex++;
      } else if (base) {
        selectedEntries.push(base);
        baseIndex++;
      } else break;
    }
    if (!selectedEntries.length) throw inputError('当前用字条件没有可用候选字。', 'input');

    const genMeta = generation ? metadata(generation)! : null;
    const scoredNames: Array<{ given: string; score: number }> = [];

    if (length === 1) {
      if (generation) scoredNames.push({ given: generation, score: 0 });
      else for (const { char, meta, reading, score } of selectedEntries) {
        scoredNames.push({ given: char, score: scoreStrokes(meta.kangxiStrokes) * 3 + score + homophonePenalty(surnameReading, reading) });
      }
    } else if (generation && genMeta) {
      const isSecond = input.generationPosition === 'second';
      const fixed = cache.makeEntry(generation, genMeta, gender);
      for (const entry of selectedEntries) {
        if (entry.meta.simplified === genMeta.simplified) continue;
        const [first, second] = isSecond ? [entry, fixed] : [fixed, entry];
        const a = first.meta, b = second.meta;
        const structureBonus = a.structure && b.structure && a.structure !== b.structure ? 6 : 0;
        const score = scoreStrokes(a.kangxiStrokes, b.kangxiStrokes) * 2 + entry.score + structureBonus
          + homophonePenalty(first.reading, second.reading) + homophonePenalty(surnameReading, first.reading);
        scoredNames.push({ given: first.char + second.char, score });
      }
    } else {
      scoredNames.push(...rankFreeDoubleNames(selectedEntries, scoreStrokes, surnameReading, limit));
    }

    scoredNames.sort(byScore);
    const names = scoredNames.slice(0, limit).map((item) => item.given);
    if (length === 2) {
      const pool = [...new Set([...selectedEntries.slice(0, 48).map((entry) => entry.char), ...names.flatMap((given) => [...given])])];
      return { names, pool };
    }
    // 保留候选字池的偏好顺序，并给按最终分入选的字预留位置。
    const finalists = new Set(generation ? [] : names);
    let remaining = 80 - finalists.size;
    const pool: string[] = [];
    for (const { char } of selectedEntries) {
      if (finalists.has(char)) pool.push(char);
      else if (remaining > 0) {
        pool.push(char);
        remaining--;
      }
      if (pool.length === 80) break;
    }
    return { names, pool };
  });
  const { names, pool } = selection;
  const details = await namingDetails([...new Set([...surname, ...names.join('')])], loadShard, loadIndex);
  const spellingsByGlyph = new Map<string, string[]>();
  const equalStrokeForms = (char: string) => {
    let spellings = spellingsByGlyph.get(char);
    if (!spellings) {
      const entry = details[char];
      const forms = new Set([char, entry.simplified, entry.traditional]);
      for (const preferredChar of preferred) if (canonical(preferredChar) === entry.simplified) forms.add(preferredChar);
      spellings = [...forms].filter((form) => metadata(form)?.kangxiStrokes === entry.kangxiStrokes);
      spellingsByGlyph.set(char, spellings);
    }
    return spellings;
  };
  const candidates = names.map((given) => {
    const analysis = nameStructure(surname, given, details, preference.stable, preference.conditional);
    const spellings = [...given].reduce((prefixes, char) => {
      const forms = equalStrokeForms(char);
      return prefixes.flatMap((prefix) => forms.map((form) => prefix + form));
    }, [surname]).filter((name) => name !== surname + given);
    return { fullName: surname + given, givenName: given, ...(spellings.length ? { alternateSpellings: spellings } : {}), analysis, selectionEvidence: { preferredCharacters: [...given].filter((char) => preferredSet.has(char)), generationCharacter: generation ?? null,
      generationPosition: generation ? input.generationPosition ?? 'first' : null, favorableElementCharacters: [...analysis.elementMatches], conditionalFavorableElementCharacters: [...analysis.conditionalElementMatches] } };
  });
  // 逐名摘要只用索引元数据与评分条件。释义分片仍按请求读取。
  const candidateText = selection.candidateText ??= formatCandidateText(candidates);
  return { data: { input, birthContext, preference, unavailablePreferredCharacters, selectedCharacters: [...pool], candidates }, candidateText };
}
type Data = Awaited<ReturnType<typeof dataFor>>['data'];

function formatCandidateText(candidates: Array<{ fullName: string; alternateSpellings?: string[]; analysis: ReturnType<typeof nameStructure> }>) {
  return candidates.map((candidate, index) =>
    `${index + 1}. ${candidate.fullName}${candidate.alternateSpellings ? `（可选写法：${candidate.alternateSpellings.join('、')}）` : ''}\n${nameFacts(candidate.analysis, false)}`
  ).join('\n\n');
}

export function analyzeChineseNamingRelations(data: Data) {
  const total = data.candidates.length;
  const counts = { ...copy.relationCounts };
  if (!total) return { ...counts, text: copy.noRelations };

  const segments = data.birthContext?.segments ?? [];
  const commonElements = <T,>(select: (segment: typeof segments[number]) => readonly T[]) =>
    segments.length ? select(segments[0]).filter((el) => segments.every((segment) => select(segment).includes(el))) : [];
  const stableUnfavorable = commonElements(({ unfavorable }) => unfavorable);
  const usefulAvoid = commonElements(({ usefulGod }) => usefulGod.unfavorable);
  const hasExplicitPref = data.preference.source === '用户指定' || data.preference.source.includes('手动');
  const preferredOverride = new Set(hasExplicitPref ? data.preference.stable : []);
  const favorableAll = hasExplicitPref
    ? [...new Set(data.preference.stable)]
    : [...new Set([...data.preference.stable, ...(data.birthContext?.stableUsefulGod ?? [])])]
        .filter((el) => !usefulAvoid.includes(el));
  const rawAvoid = usefulAvoid.length ? usefulAvoid : stableUnfavorable;
  const avoidElements = [...new Set(rawAvoid)].filter((el) => !preferredOverride.has(el) && !favorableAll.includes(el));

  const topLines: string[] = [];
  const readingsCache = new Map<string, NamingReading>();
  const read = (pinyin: string) => {
    const cached = readingsCache.get(pinyin);
    if (cached) return cached;
    const reading = namingReading(pinyin);
    readingsCache.set(pinyin, reading);
    return reading;
  };

  for (const [index, candidate] of data.candidates.entries()) {
    const { analysis } = candidate;
    const isSmooth = isSmoothNamingSancai(candidate);

    const readings = analysis.chars.map((c) => nameReading(c) ?? '');
    const tones = readings.map(detectToneCategory);
    const toneBalanced = tones.includes('平') && tones.includes('仄');
    const hasHomophone = readings.some((reading, i) => i > 0 && homophonePenalty(read(readings[i - 1]), read(reading)) < 0);
    const structures = new Set(analysis.chars.map((c) => c.structure).filter(Boolean));

    const givenChars = analysis.chars.filter((c) => !c.isSurname);
    const favHits = givenChars.filter((c) => c.wuxing && favorableAll.includes(c.wuxing)).map((c) => `${c.char}(${c.wuxing})`);
    const avoidHits = givenChars.filter((c) => c.wuxing && avoidElements.includes(c.wuxing)).map((c) => `${c.char}(${c.wuxing})`);
    counts.smoothSancaiCount += Number(isSmooth);
    counts.balancedToneCount += Number(toneBalanced);
    counts.homophoneConflictCount += Number(hasHomophone);
    counts.variedStructureCount += Number(structures.size > 1);
    counts.favorableHitCount += Number(favHits.length > 0);
    counts.avoidConflictCount += Number(avoidHits.length > 0);

    if (index < 3) {
      const sancaiTag = isSmooth ? `${analysis.sancaiEvidence.combo}顺通` : `${analysis.sancaiEvidence.combo}含克`;
      const soundTag = `${toneBalanced ? '平仄错落' : '平仄单一'}/${hasHomophone ? '含近同音' : '无谐音冲突'}`;
      const wxTag =
        favorableAll.length || avoidElements.length
          ? `补喜:${favHits.join('、') || '无'}｜涉忌:${avoidHits.join('、') || '无'}`
          : `名五行:${givenChars.map((c) => c.wuxing ?? '待考').join('/')}`;
      topLines.push(`${candidate.fullName}：${sancaiTag}｜${soundTag}｜${wxTag}`);
    }
  }

  const { smoothSancaiCount, balancedToneCount, variedStructureCount, homophoneConflictCount, favorableHitCount, avoidConflictCount } = counts;
  const lines = [
    `三才流通统计：共 ${total} 个候选，三才顺生/比和无克 ${smoothSancaiCount}/${total} 个，含相克 ${total - smoothSancaiCount}/${total} 个。`,
    `音形义与谐音检查：平仄错落 ${balancedToneCount}/${total} 个；字形结构错落 ${variedStructureCount}/${total} 个；相邻同音/近音冲突 ${homophoneConflictCount}/${total} 个${homophoneConflictCount === 0 ? '（均无相邻同音/近音冲突）' : ''}。`,
    favorableAll.length || avoidElements.length
      ? `喜忌五行制衡：命中喜用（${favorableAll.join('、') || '无'}）候选 ${favorableHitCount}/${total} 个；涉共同忌神（${avoidElements.join('、') || '无'}）候选 ${avoidConflictCount}/${total} 个。`
      : `喜忌五行制衡：未指定喜用或出生资料，按三才五格与音形义排序。`,
    `前列候选制衡速览：${topLines.join('；')}。`,
  ];

  return { ...counts, text: lines.join('\n') };
}

function render(data: Data, question: string, options: Input['prompt'], dict: CharacterDictionary, candidateText: string, relations = analyzeChineseNamingRelations(data)) {
  const forbiddenForms = [...new Set(han(data.input.forbiddenCharacters).flatMap((char) => {
    const item = dict.metadata(char);
    return item ? [item.simplified, item.traditional] : [char];
  }))];
  const gender = copy.gender[data.input.gender ?? 'general'];
  const position = data.input.generationPosition === 'second' ? '名字末字' : '名字首字';
  const characters = new Map<string, Parameters<typeof nameCharacterFacts>[0]>();
  for (const candidate of data.candidates) for (const item of candidate.analysis.chars) characters.set(`${item.isSurname}:${item.char}`, item);
  const digestLines = buildMethodSituationDigest('chinese-naming', { ...data, relations }, question);
  const text = formatSections([
    { title: '局势要点', lines: digestLines },
    { title: '起名条件', lines: [
      [
        `姓氏${data.input.surname}`,
        `字数${data.input.givenNameLength ?? 2}`,
        `取向${gender}`,
        data.input.preferredCharacters ? `偏好字${data.input.preferredCharacters}` : '',
        data.input.forbiddenCharacters ? `忌用字${data.input.forbiddenCharacters}` : '',
        data.input.generationCharacter ? `辈分字${data.input.generationCharacter}（${position}）` : '',
      ].filter(Boolean).join('；') + '。',
      `候选字池：${data.selectedCharacters.join('、')}。`,
    ] },
    { title: '未收录偏好字', lines: [data.unavailablePreferredCharacters.length > 0 && `${data.unavailablePreferredCharacters.join('、')}未收录，未参与候选生成。`] },
    { title: '避讳字形', lines: [forbiddenForms.length > 0 && `对应简繁字形均回避：${forbiddenForms.join('、')}。`] },
    { title: '出生与五行参考', lines: [`五行方向来源：${data.preference.source}。\n${birthFacts(data.birthContext)}`] },
    { title: '音形义与三才喜忌制衡关系', lines: [relations.text] },
    { title: '候选用字', lines: [[...characters.values()].map((item) => nameCharacterFacts(item, { concise: true })).join('\n') || '当前没有候选用字。'] },
    { title: '候选姓名', lines: [candidateText || '当前约束下没有形成候选。'] },
    { lines: [namingPromptSelection(options, 'naming')] },
    { lines: [`【问题】\n${question}`] },
  ]);
  return { text };
}
export function buildChineseNamingPromptMeta(data: { birthContext?: { precision?: string } | null }): PromptMeta {
  return {
    uncertainTime: data.birthContext?.precision === 'range',
    isPaginated: false,
    hasExactCrossBalance: false,
  };
}
export async function chineseNaming(input: Input, loadShard?: CharacterShardLoader, loadIndex?: CharacterIndexLoader, staticDataset?: StaticDatasetLoader) {
  const { question, currentTime: _time, ...source } = input;
  const dict = await loadCharacterDictionary(loadIndex);
  const { data, candidateText } = await dataFor(source, dict, loadShard, loadIndex, staticDataset);
  const analysis = analyzeChineseNamingRelations(data);
  const { text: _text, ...relations } = analysis;
  return { data: { ...data, relations }, summary: { title: '中文起名', lines: [`姓氏：${source.surname}`, `${data.candidates.length} 个候选`] },
    prompt: render(data, question, input.prompt, dict, candidateText, analysis), promptMeta: buildChineseNamingPromptMeta(data) };
}
export async function promptForSavedChineseNaming(
  data: unknown,
  source: Source,
  question: string,
  options: Input['prompt'],
  loadShard?: CharacterShardLoader,
  loadIndex?: CharacterIndexLoader,
  staticDataset?: StaticDatasetLoader,
) {
  const dict = await loadCharacterDictionary(loadIndex);
  const { data: expected, candidateText } = await dataFor(source, dict, loadShard, loadIndex, staticDataset);
  const analysis = analyzeChineseNamingRelations(expected);
  const { text: _text, ...relations } = analysis;
  if (sameJsonValue(data, { ...expected, relations }) || sameJsonValue(data, expected)) {
    return render(expected, question, options ?? source.prompt, dict, candidateText, analysis);
  }
  throw snapshotTampered('起名结果与输入不一致。');
}
