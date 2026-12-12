import featureRules from './feature-rules.json';
import { EARTHLY_BRANCHES, HEAVENLY_STEMS } from '../systems/shared/ganzhi-constants';
import { compilePattern, PHONE_NUMBER, PLATE_SRC } from './text-patterns';
import type { WildInputKind } from './feature-methods';

// Each cell is a traditional character followed by its simplified form.

const CHARACTERS = new Map(featureRules.characterPairs.map(([traditional, simplified]) => [traditional, simplified]));
const TRADITIONAL_PATTERN = new RegExp(`[${[...CHARACTERS.keys()].join('')}]`, 'g');
const simplify = (text: string) => text.replace(TRADITIONAL_PATTERN, (character) => CHARACTERS.get(character)!);

const NORMALIZE_REPLACEMENTS = featureRules.normalizeReplacements.map(([pattern, text]) =>
  [compilePattern(pattern as string[]), text as string] as const);

function replaceQueryAliases(text: string): string {
  let normalized = text.replace(/\s+/g, ' ').trim();
  for (const [pattern, replacement] of NORMALIZE_REPLACEMENTS) normalized = normalized.replace(pattern, replacement);
  return normalized;
}

const foldQuery = (text: string) => simplify((text || '').normalize('NFKC').toLowerCase());
export const normalizeQuery = (raw: string) => replaceQueryAliases(foldQuery(raw));

const NON_CHAR_QUERY_SHORT_WORDS = new Set(featureRules.shortWords);

export const PILLAR_RE = new RegExp(`[${HEAVENLY_STEMS.join('')}][${EARTHLY_BRANCHES.join('')}]`, 'g');
const ISO_DATE_RE = /(?:19|20)\d{2}[-/.年]\d{1,2}[-/.月]\d{1,2}[日号]?|(?:19|20)\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])/g;
export const PHONE_GLOBAL = new RegExp(PHONE_NUMBER, 'g');
const PLATE_GLOBAL = new RegExp(PLATE_SRC, 'gi');
const PHONE_OR_PLATE = new RegExp(`${PHONE_NUMBER}|${PLATE_SRC}`, 'i');
const STRUCTURED_PUNCTUATION = /[\s,，、.;；:：\-/()（）【】\[\]?？!！]+/g;
const PILLAR_FILLER = /(乾造|坤造|四柱|干支|八字|男|女|反推|公历|出生|日期|查一下)/g;
const NUMBER_FILLER = /(手机号|手机|号码|尾号|车牌号|车牌|门牌号|门牌|看看|测一下|测测|好不好|怎么样|数字|能量|磁场|和|与|对比|哪个好)/g;
const DATE_FILLER = /(公历|阳历|农历|阴历|早上|上午|中午|下午|晚上|凌晨|半夜|左右|男|女|生|出生|和|与|合|配|北京|上海|广州|深圳|成都|杭州|南京|武汉|西安|重庆|长沙|青岛|苏州|天津|郑州)/g;
const DATE_CLOCK = /\d{1,2}[:点时]\d{0,2}分?半?/g;

function matchStructuredInput(text: string): WildInputKind {
  if (!text) return null;
  if (text.match(PILLAR_RE)?.length === 4 && !/(?:19|20)\d{2}/.test(text) &&
    text.replace(PILLAR_RE, '').replace(PILLAR_FILLER, '').replace(/[\s,，、.;；:：\-/()（）【】\[\]]+/g, '').length <= 6) {
    return 'pure_four_pillars';
  }
  if (PHONE_OR_PLATE.test(text) &&
    text.replace(PHONE_GLOBAL, '').replace(PLATE_GLOBAL, '').replace(NUMBER_FILLER, '')
      .replace(STRUCTURED_PUNCTUATION, '').length <= 6) return 'pure_phone_or_plate';

  const dates = text.match(ISO_DATE_RE)?.length ?? 0;
  if (dates) {
    const rest = text.replace(ISO_DATE_RE, '').replace(DATE_CLOCK, '').replace(DATE_FILLER, '')
      .replace(STRUCTURED_PUNCTUATION, '');
    if (rest.length <= (dates > 1 ? 8 : 6) && !/(?:运势|复盘|日运|月运|年运|流年|黄历|择日|吉日|宜忌)/.test(rest)) {
      return dates > 1 ? 'pure_two_birthdates' : 'pure_birthdate';
    }
  }
  const numbers = /^\d{1,3}\s*[,，、\s/\-]+\s*\d{1,3}(?:\s*[,，、\s/\-]+\s*(\d{1,3}))?$/.exec(text);
  if (numbers) return numbers[1] ? 'pure_numbers_3' : 'pure_numbers_2';
  const han = text.replace(/[\s,，、.;；:："'“”‘’「」『』()（）【】\[\]?？!！]+/g, '');
  return /^[\u4e00-\u9fff]{1,2}$/.test(han) && !NON_CHAR_QUERY_SHORT_WORDS.has(han) ? 'pure_single_chars' : null;
}

const LONG_TERM_PATTERN = compilePattern(featureRules.LONG_TERM_PATTERN);
const detectLongTermNatalIntent = (query: string): boolean => LONG_TERM_PATTERN.test(query);

const SHORT_TERM_PATTERN = compilePattern(featureRules.SHORT_TERM_PATTERN);
const detectShortTermEventIntent = (query: string): boolean => SHORT_TERM_PATTERN.test(query);

const TWO_PERSON_PATTERN = compilePattern(featureRules.TWO_PERSON_PATTERN);
const detectTwoPersonIntent = (query: string): boolean => TWO_PERSON_PATTERN.test(query);

export const CONTRAST_PIVOT_SRC = '只看|只算|只问|但看|但是|改看|改问|而是|主要看|重点看|顺便看';
export const NEGATED_CLAUSE_RE = new RegExp(
  `(?:不问|不是问|不是关于|不是给我|别提|别看|别算|别拿|别扯|别跟我(?:扯|提|谈|说)|(?<!要)不要|(?<!用)不用|不想看|不想排|并非|无关|根本不想)(?:(?!(?:${CONTRAST_PIVOT_SRC}|[，。；！？,\\n])).){0,14}`,
  'gu',
);

export function prepareQuery(original: string) {
  const simplified = foldQuery(original).trim();
  const text = replaceQueryAliases(simplified);
  const positiveText = text.replace(NEGATED_CLAUSE_RE, ' ');
  return {
    text, positiveText, wideLength: Array.from(original.replace(/\s+/g, '')).length,
    wild: matchStructuredInput(simplified),
    longTerm: detectLongTermNatalIntent(positiveText),
    shortTerm: detectShortTermEventIntent(positiveText),
    twoPerson: detectTwoPersonIntent(positiveText),
  };
}
