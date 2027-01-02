import { addCivilDays, addCivilMonths, daysInGregorianMonth, formatCivilDate, type CivilDateParts } from '../systems/shared/fixed-offset-time';

/** 日期窗含起点、不含终点。图表可提供窗外对照，不能把对照年份当成预测对象。 */
export interface RelativeWindow {
  label: string;
  start: string;
  endExclusive: string;
  rollingMonthCount?: number;
}

const ROLLING = /(?:未来|接下来|往后|今后)\s*([1一]年|半年|(?:十[一二]?|[一二两三四五六七八九]|1[0-2]|[1-9])个?月)/gu;
const CALENDAR = /(今年|明年|后年|去年|前年|明后年|今明两?年)(上半年|下半年|(?:十[一二]?|[一二三四五六七八九]|1[0-2]|0?[1-9])月(?:\d{1,2}[日号])?)?/gu;
const YEAR_OFFSET: Record<string, number> = { 前年: -2, 去年: -1, 今年: 0, 明年: 1, 后年: 2, 明后年: 1, 今明年: 0, 今明两年: 0 };
const MONTHS: Record<string, number> = { 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10, 十一: 11, 十二: 12 };
const monthNumber = (value: string) => Object.hasOwn(MONTHS, value) ? MONTHS[value] : Number(value);

export function resolveRelativeWindow(question: string, day: CivilDateParts): RelativeWindow | undefined {
  // 多个独立时间目标、年龄自述、回顾与展望混问或方向不明时不强制锁窗。
  const rolling = [...question.matchAll(ROLLING)];
  const calendar = [...question.matchAll(CALENDAR)];
  if (rolling.length + calendar.length !== 1
    || /(?:过去|此前|上年|近[一1半]年|今年\s*(?:刚?满|已?经|才)?\s*\d+\s*周?岁|(?:未来|接下来|今后)[二两三四五六七八九十2-9]年|(?:19|20|21)\d{2}\s*(?:年|[-./]\s*\d{1,2}[-./]\d{1,2}))/u.test(question)) return;

  if (rolling.length) {
    const [label, duration] = rolling[0];
    const months = duration === '半年' ? 6 : duration.endsWith('年') ? 12 : monthNumber(duration.replace(/个?月$/, ''));
    if (day.year === 9999 && day.month + months > 12) return;
    const end = addCivilMonths(day, months);
    return { label, start: formatCivilDate(day), endExclusive: formatCivilDate(end),
      ...(!/[1一]年$/.test(duration) && { rollingMonthCount: months + Number(end.day > 1) }) };
  }

  const [label, term, part] = calendar[0];
  if (!Object.hasOwn(YEAR_OFFSET, term)) return;
  const year = day.year + YEAR_OFFSET[term];
  const paired = term === '明后年' || term.startsWith('今明');
  if (year < 1 || year + Number(paired) >= 9999 || (paired && part)) return;
  const singleMonth = part?.includes('月');
  const [monthText, dateText] = singleMonth ? part.split('月') : [];
  const month = monthText ? monthNumber(monthText) : part === '下半年' ? 7 : 1;
  const date = dateText ? Number.parseInt(dateText, 10) : 1;
  if (date < 1 || date > daysInGregorianMonth(year, month)) return;
  // 还有日期、季度或月范围修饰时，交给已有的显式范围解析器，不误缩窄成第一个月。
  const rest = question.slice(calendar[0].index! + label.length);
  if (/^(?:[至到~～—-]|第?[一二三四1-4]季度|农历|春节|年初|年底|[一二三四五六七八九十\d]+[日号月])/u.test(rest)
    || (singleMonth && /(?:\d+|[一二三四五六七八九十]+)月/u.test(rest))) return;
  const start = { year, month, day: date };
  const end = dateText ? addCivilDays(start, 1) : addCivilMonths(start, singleMonth ? 1 : part ? 6 : paired ? 24 : 12);
  return { label, start: formatCivilDate(start), endExclusive: formatCivilDate(end) };
}
