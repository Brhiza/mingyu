import { stripNegatedClauses, stripQuestionBackground } from '../question-context';
import type { XuankongData } from './flow-alerts';

/** 仅控制当前问题的引用层级。完整排盘始终保留用户给出的流日及流时。 */
export function xuankongFlowScope(flow: XuankongData['flow'], question: string) {
  const text = stripNegatedClauses(stripQuestionBackground(question.replace(/（补充：建于\d{4}年[^）]*）$/u, '')));
  const annual = /(?:\d{4}\s*年|今年|明年|流年|九运|全年)/u.test(text);
  const monthly = /(?:流月|[一二三四五六七八九十\d]+\s*月|本月|下月|上月)/u.test(text);
  const daily = /(?:流日|今日|今天|当日|当天|[一二三四五六七八九十廿卅\d]+\s*[日号]|\d{4}-\d{1,2}-\d{1,2})/u.test(text);
  const hourly = /(?:流时|时盘|时星|时辰|[子丑寅卯辰巳午未申酉戌亥]时|(?:[零〇一二两三四五六七八九十]{1,3}|[01]?\d|2[0-3])\s*(?:[点时]|[:：][0-5]\d))/u.test(text);
  const includeDay = daily || hourly || (!monthly && !annual);
  return {
    showMonthFlow: Boolean(flow?.month) && (includeDay || monthly),
    showDayFlow: Boolean(flow?.day) && includeDay,
  };
}
