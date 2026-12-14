import featureRules from './feature-rules.json';
import { futureDayReferences } from './relative-day';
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

const QUESTION_BACKGROUND_RE = /\n*【(?:求测背景|求测人|现状与已知前提|期望目标与现实限制|补充背景|当前情况|当前状态|已知事实|期望结果|现实限制)】[\s\S]*$/u;
const CONTRAST_PIVOT_NEGATED_RE = new RegExp(
  `(?:(?<!看)不看|(?<!算)不算|不要看|不要算|别看|别算|不是给我|不是问|不是关于|并非|无关|根本不想|不问|不想看|不想算|不想问|不想排|不要问|别问|别拿|别跟我(?:扯|提|谈|说)|(?<!要)不要|(?<!用)不用|不需要|无需看|不用看|别提|排除|而非)(?:(?!(?:${CONTRAST_PIVOT_SRC}|[，。；！？,\\n])).){0,32}`,
  'gu',
);

/** 剥离前端附加的【求测背景】等结构体，提取纯粹提问原文。 */
export function stripQuestionBackground(text: string): string {
  return text.trim().replace(QUESTION_BACKGROUND_RE, '').trim();
}

/** 统一剥离否定子句，遭遇转折枢纽（如“只看/但/改看”）或标点时立即截断，供全局与各体系共用。 */
export function stripNegatedClauses(text: string): string {
  if (!/[不别非无排]/u.test(text)) return text;
  return text
    .replace(CONTRAST_PIVOT_NEGATED_RE, ' ')
    .replace(NEGATED_CLAUSE_RE, ' ');
}

/** 时间取样与提示词使用同一段正文，原文另行保留。 */
export function timingQuestion(text: string) {
  return stripNegatedClauses(stripQuestionBackground(text))
    .replace(/今明(?:两|二|2)[天日]/gu, '今天和明天')
    .replace(/今明后(?:三|3)?[天日](?!八卦)/gu, '今天到后天')
    .replace(/昨今明(?:三|3)?[天日]/gu, '昨天到明天')
    .replace(/旧历|夏历(?!史)/gu, '农历')
    .replace(/【(?:流派算法口径核验|流派选择|指定解读框架[^】]*|解读选择)】[\s\S]*?(?=【|$)/gu, ' ')
    .replace(/(?:年界|换年|命宫|闰月|流年分界|岁数分界)(?:口径|规则)?\s*(?:按|用|取|以|采用|[：:]|\s)\s*(?:春节|(?:农历|阴历|旧历)?(?:正|一|1)月(?:初一|一日|1日)?)/gu, ' ')
    .replace(/(?:按|用|依|取|以)?(?:春节|(?:农历|阴历|旧历)?(?:正|一|(?<!\d)1)月(?:初一|一日|1日)?)\s*(?:零点)?(?:换年|定年|为年界|为界|起算虚岁|分岁|换岁)/gu, ' ')
    .replace(/(?:修正|校正|纠正|更正|矫正)月(?=令|柱|建|支|份|干|数|运|界|历)/gu, ' ');
}

export function futureDaysForQuestion(text: string) {
  return futureDayReferences(timingQuestion(text));
}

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
