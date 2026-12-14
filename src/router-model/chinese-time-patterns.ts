export const CALENDAR_KEYWORD_BODY = '公历|阳历|农历|阴历';
export const CALENDAR_KEYWORD_SRC = `(?:${CALENDAR_KEYWORD_BODY})`;
export const LUNAR_CALENDAR_SRC = '(?:农历|阴历)';
export const LUNAR_MARKER_RE = /农历|阴历|旧历/;

export const RELATIVE_YEAR: Record<string, number> = {
  前年: -2, 去年: -1, 今年: 0, 明年: 1, 后年: 2,
};

export const FULL_DAY_PERIOD_SRC = '(?:凌晨|清晨|早上|早晨|上午|中午|下午|傍晚|晚上|夜里|深夜)';
export const SPOKEN_DAY_PERIOD_SRC = '(?:凌晨|早上|早晨|上午|中午|下午|傍晚|晚上|夜里)';
export const NUMERIC_DATE_SRC = String.raw`[12]\d{3}\s*[-/.]\s*\d{1,2}\s*[-/.]\s*\d{1,2}(?!\d)`;
export const CHINESE_WEEKDAYS = '一二三四五六日';

export const DATE_QUERY_VERB_SRC = String.raw`(?:回顾|复盘|回看|回溯|重温|查看|查询|对比|比较|看看|看|查|问)(?:一下)?[\s，,、：:]*`;
export const DATE_QUERY_PREFIX_SRC = String.raw`${DATE_QUERY_VERB_SRC}(?:${CALENDAR_KEYWORD_SRC}\s*)?`;
export const DATE_QUERY_JOIN_TOKENS_SRC = String.raw`(?:和|与|跟|及|以及|对比|比较|至|到|[-–—~～]|vs\.?)`;
export const DATE_QUERY_SUFFIX = /^\s*(?:这[两二]天|当[天日]|那[天日])?的?\s*(?:运势|流[日月年]|(?:财|事业|学业|桃花|健康|感情)运|(?:会|曾经|曾)?(?:怎么样|如何|发生了?什么|有(?:过|哪些|什么)(?:变化|转折|机会)))/;

/** 问期可由前置动词或末尾的运势词引出，明确生辰是并列传播的边界。 */
export function linkDateQueries(evidence: { birth: boolean; query: boolean; joined: boolean }[]): void {
  for (let index = 1; index < evidence.length; index++) {
    const item = evidence[index]!;
    if (item.joined && !item.birth && evidence[index - 1]!.query) item.query = true;
  }
  for (let index = evidence.length - 2; index >= 0; index--) {
    const item = evidence[index]!;
    const next = evidence[index + 1]!;
    if (!item.birth && next.joined && next.query) item.query = true;
  }
}
export const BIRTH_DATE_PREFIX_TOKENS_SRC = String.raw`(?:出生(?:年月日|日期|时间|年月|于|在)?|生[于日]|生日)`;
