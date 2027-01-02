import type { z } from 'zod';
import type { chineseNamingInput } from '../schemas/index';
import type { CharacterIndexLoader, CharacterShardLoader } from '../data/loaders/character-data';
import type { StaticDatasetLoader } from '../data/loaders/static-data';
import { inputError } from '../core/domain-error-base';
import type { PromptMeta } from '../prompt/prompt-meta';
import { assertSavedSnapshotMatch } from '../core/snapshot-verify';
import { loadCharacterDictionary, type CharacterDictionary } from './characters';
import {
  byScore,
  characterReading,
  elementScore,
  evaluateNamingHomophonePenalty,
  han,
  homophonePenalty,
  namingDictionary,
  namingPairShapeScore,
  namingReading,
  rankFreeDoubleNames,
} from './chinese-naming-pool';
import {
  analyzeChineseNamingRelations,
  formatCandidateText,
  HOMOPHONE_TABOO_HINTS,
  renderChineseNamingPrompt,
  type NamingDataPayload,
} from './chinese-naming-relations';
import {
  birthForNaming,
  createSurnameStrokeScorer,
  getSurnameReading,
  nameStructure,
  namingDetails,
  namingPreferences,
} from './naming-foundation';

export { evaluateNamingHomophonePenalty, HOMOPHONE_TABOO_HINTS, rankFreeDoubleNames };

type Input = z.infer<typeof chineseNamingInput>;
type Source = Omit<Input, 'question' | 'currentTime'>;

async function dataFor(
  input: Source,
  dict: CharacterDictionary,
  loadShard?: CharacterShardLoader,
  loadIndex?: CharacterIndexLoader,
  staticDataset?: StaticDatasetLoader,
) {
  const cache = namingDictionary(dict);
  const { metadata } = cache;
  const canonical = (char: string) => metadata(char)?.simplified ?? char;
  const surname = input.surname.trim();
  const surnameChars = [...surname];
  const length = input.givenNameLength ?? 2;
  const gender = input.gender ?? 'general';
  const limit = input.limit ?? 20;
  if (surnameChars.length < 1 || surnameChars.length > 2 || surnameChars.some((char) => !/\p{Script=Han}/u.test(char))) {
    throw inputError('姓氏需为一至二个汉字。', 'surname');
  }
  const missing = surnameChars.filter((char) => !metadata(char));
  if (missing.length) throw inputError(`姓氏用字暂未收录在字典中：${[...new Set(missing)].join('、')}。`, 'surname');

  const generation = input.generationCharacter?.trim() || undefined;
  if (generation && ([...generation].length !== 1 || !/\p{Script=Han}/u.test(generation))) {
    throw inputError('辈分字只能填写一个汉字。', 'generationCharacter');
  }
  if (!generation && input.generationPosition) throw inputError('指定辈分字位置时须提供辈分字。', 'generationPosition');
  if (generation && length === 1 && input.generationPosition === 'second') {
    throw inputError('单字名不能指定辈分字为第二字。', 'generationPosition');
  }
  if (generation && !metadata(generation)) throw inputError('辈分字暂未收录在字典中。', 'generationCharacter');

  const forbidden = new Set(han(input.forbiddenCharacters).map(canonical));
  if (generation && forbidden.has(canonical(generation))) {
    throw inputError('辈分字不能同时设为忌用字。', 'generationCharacter');
  }
  const preferred = han(input.preferredCharacters).filter((char) => !forbidden.has(canonical(char)));
  const preferredSet = new Set(preferred);
  const unavailablePreferredCharacters = preferred.filter((char) => !metadata(char));

  const surnameMetas = surnameChars.map((char) => metadata(char)!);
  const surnameStrokes = surnameMetas.map((item) => item.kangxiStrokes);
  const lastSurnameMeta = surnameMetas.at(-1)!;
  // 默认只计相邻同音，名字首字与复姓末字相邻。
  const lastReading = getSurnameReading(surnameChars, surnameChars.length - 1, lastSurnameMeta.simplified);
  const surnameReading = lastReading === undefined ? characterReading(lastSurnameMeta) : namingReading(lastReading);
  const scoreStrokes = createSurnameStrokeScorer(surnameStrokes);
  const birthContext = await birthForNaming(input.birth, input.birthRange, staticDataset, input.baziRules);
  const preference = namingPreferences(input.preferredElements, birthContext);
  const selectionKey = JSON.stringify([
    surname, surnameStrokes, surnameReading.first, gender, length, limit, generation,
    input.generationPosition, preferred, [...forbidden].sort(), preference.stable, preference.conditional,
  ]);

  const selection = cache.selectNames(selectionKey, () => {
    // 单字辈分名已唯一确定，不再从通用字池虚列无关候选字。
    if (length === 1 && generation) return { names: [generation], pool: [generation] };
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

    const selectedEntries = preferredEntries.length === 0 && forbidden.size === 0 ? ranked : (() => {
      const merged = [];
      let preferredIndex = 0;
      let baseIndex = 0;
      while (preferredIndex < preferredEntries.length || baseIndex < ranked.length) {
        while (baseIndex < ranked.length && (preferredKeys.has(ranked[baseIndex].key) || forbidden.has(ranked[baseIndex].meta.simplified))) {
          baseIndex++;
        }
        const base = ranked[baseIndex];
        const favored = preferredEntries[preferredIndex];
        if (favored && (!base || favored.score >= base.score)) {
          merged.push(favored);
          preferredIndex++;
        } else if (base) {
          merged.push(base);
          baseIndex++;
        } else {
          break;
        }
      }
      return merged;
    })();
    if (!selectedEntries.length) throw inputError('当前用字条件没有可用候选字。', 'input');

    const genMeta = generation ? metadata(generation)! : null;
    const scoredNames: Array<{ given: string; score: number }> = [];

    if (length === 1) {
      for (const { char, meta, reading, score } of selectedEntries) {
        scoredNames.push({ given: char, score: scoreStrokes(meta.kangxiStrokes) * 3 + score + homophonePenalty(surnameReading, reading) });
      }
    } else if (generation && genMeta) {
      const isSecond = input.generationPosition === 'second';
      const fixed = cache.makeEntry(generation, genMeta, gender);
      for (const entry of selectedEntries) {
        if (entry.meta.simplified === genMeta.simplified) continue;
        const [first, second] = isSecond ? [entry, fixed] : [fixed, entry];
        const a = first.meta;
        const b = second.meta;
        const score = scoreStrokes(a.kangxiStrokes, b.kangxiStrokes) * 2 + entry.score + namingPairShapeScore(a, b)
          + homophonePenalty(first.reading, second.reading) + homophonePenalty(surnameReading, first.reading);
        scoredNames.push({ given: first.char + second.char, score });
      }
    } else {
      const allSurnameReadings = surnameChars.length > 1
        ? surnameChars.map((_, idx) => {
            const r = getSurnameReading(surnameChars, idx, surnameMetas[idx]!.simplified);
            return r === undefined ? characterReading(surnameMetas[idx]!) : namingReading(r);
          })
        : undefined;
      scoredNames.push(...rankFreeDoubleNames(
        selectedEntries,
        scoreStrokes,
        surnameReading,
        limit,
        allSurnameReadings ? { allSurnameReadings } : undefined,
      ));
    }

    scoredNames.sort(byScore);
    const names = scoredNames.slice(0, limit).map((item) => item.given);
    if (length === 2) {
      const pool = [...new Set([...selectedEntries.slice(0, 48).map((entry) => entry.char), ...names.flatMap((given) => [...given])])];
      return { names, pool };
    }
    // 保留候选字池的偏好顺序，并给按最终分入选的字预留位置。
    const finalists = new Set(names);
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
    return {
      fullName: surname + given,
      givenName: given,
      ...(spellings.length ? { alternateSpellings: spellings } : {}),
      analysis,
      selectionEvidence: {
        preferredCharacters: [...given].filter((char) => preferredSet.has(char)),
        generationCharacter: generation ?? null,
        generationPosition: generation ? input.generationPosition ?? 'first' : null,
        favorableElementCharacters: [...analysis.elementMatches],
        conditionalFavorableElementCharacters: [...analysis.conditionalElementMatches],
      },
    };
  });
  // 逐名摘要只用索引元数据与评分条件。释义分片仍按请求读取。
  const candidateText = selection.candidateText ??= formatCandidateText(candidates);
  const selectionScope = length === 1 && generation
    ? '单字辈分名已指定，仅分析该名。'
    : `按本库起名用字、已收录偏好字及本次限制筛选，取综合分前${names.length}名。${length === 2 && !generation ? '同首字不限名额。' : ''}展示字池仅为节选。`;
  const data: NamingDataPayload = { input, birthContext, preference, unavailablePreferredCharacters, selectedCharacters: [...pool], selectionScope, candidates };
  return { data, candidateText };
}

export function buildChineseNamingPromptMeta(data: { birthContext?: { precision?: string } | null }): PromptMeta {
  return {
    uncertainTime: data.birthContext?.precision === 'range',
    isPaginated: false,
    hasExactCrossBalance: false,
  };
}

export async function chineseNaming(
  input: Input,
  loadShard?: CharacterShardLoader,
  loadIndex?: CharacterIndexLoader,
  staticDataset?: StaticDatasetLoader,
) {
  const { question, currentTime: _time, ...source } = input;
  const dict = await loadCharacterDictionary(loadIndex);
  const { data, candidateText } = await dataFor(source, dict, loadShard, loadIndex, staticDataset);
  const analysis = analyzeChineseNamingRelations(data);
  const { text: _text, ...relations } = analysis;
  return {
    data: { ...data, relations },
    summary: { title: '中文起名', lines: [`姓氏：${source.surname}`, `${data.candidates.length} 个候选`] },
    prompt: renderChineseNamingPrompt(data, question, input.prompt, dict, candidateText, analysis),
    promptMeta: buildChineseNamingPromptMeta(data),
  };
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
  assertSavedSnapshotMatch(data, { ...expected, relations }, '起名结果与输入不一致，请重新排盘。');
  return renderChineseNamingPrompt(expected, question, options ?? source.prompt, dict, candidateText, analysis);
}
