import { futureDayReferences } from './relative-day';
import { EARTHLY_BRANCHES, HEAVENLY_STEMS } from '../systems/shared/ganzhi-constants';

export const PILLAR_RE = new RegExp(`[${HEAVENLY_STEMS.join('')}][${EARTHLY_BRANCHES.join('')}]`, 'g');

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
