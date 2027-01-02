import { addCivilDays, addCivilMonths, daysInGregorianMonth, formatCivilDate, type CivilDateParts } from '../systems/shared/fixed-offset-time';

/** 日期窗含起点、不含终点。图表可提供窗外对照，不能把对照年份当成预测对象。 */
export interface RelativeWindow {
  label: string;
  start: string;
  endExclusive: string;
  rollingMonthCount?: number;
}

const ROLLING_FORWARD = /(?:未来|接下来|往后|今后)\s*([二两三四五六七八九十1-9一]\s*年|半年|(?:十[一二]?|[一二两三四五六七八九]|1[0-2]|[1-9])个?月)/gu;
const ROLLING_BACK = /(?:过去|此前|近)\s*([1一]\s*年|半年|(?:十[一二]?|[一二两三四五六七八九]|1[0-2]|[1-9])个?月)/gu;
const CALENDAR = /(今年|明年|后年|去年|前年|明后年|今明两?年)(上半年|下半年|(?:十[一二]?|[一二三四五六七八九]|1[0-2]|0?[1-9])月(?:\d{1,2}[日号])?)?/gu;
const YEAR_OFFSET: Record<string, number> = { 前年: -2, 去年: -1, 今年: 0, 明年: 1, 后年: 2, 明后年: 1, 今明年: 0, 今明两年: 0 };
const MONTHS: Record<string, number> = { 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10, 十一: 11, 十二: 12 };
const countNumber = (value: string) => {
  const clean = value.trim();
  if (Object.hasOwn(MONTHS, clean)) return MONTHS[clean]!;
  return Number(clean);
};

function resolveForwardRolling(label: string, durationRaw: string, day: CivilDateParts): RelativeWindow | undefined {
  const duration = durationRaw.replace(/\s+/g, '');
  const isYear = duration !== '半年' && duration.endsWith('年');
  const months = duration === '半年' ? 6 : isYear ? countNumber(duration.slice(0, -1)) * 12 : countNumber(duration.replace(/个?月$/, ''));
  if (!Number.isInteger(months) || months <= 0 || day.year + Math.floor((day.month - 1 + months) / 12) > 9999) return;
  const end = addCivilMonths(day, months);
  return {
    label,
    start: formatCivilDate(day),
    endExclusive: formatCivilDate(end),
    ...(!isYear && { rollingMonthCount: months + Number(end.day > 1) }),
  };
}

function resolveBackRolling(label: string, durationRaw: string, day: CivilDateParts): RelativeWindow | undefined {
  const duration = durationRaw.replace(/\s+/g, '');
  const months = duration === '半年' ? 6 : duration.endsWith('年') ? 12 : countNumber(duration.replace(/个?月$/, ''));
  if (!Number.isInteger(months) || months <= 0 || day.year - Math.ceil(months / 12) < 1) return;
  const start = addCivilMonths(day, -months);
  return { label, start: formatCivilDate(start), endExclusive: formatCivilDate(day) };
}

function resolveCalendarMatch(question: string, match: RegExpExecArray | RegExpMatchArray, day: CivilDateParts): RelativeWindow | undefined {
  const [label, term, part] = match;
  if (!Object.hasOwn(YEAR_OFFSET, term)) return;
  const year = day.year + YEAR_OFFSET[term];
  const paired = term === '明后年' || term.startsWith('今明');
  if (year < 1 || year + Number(paired) >= 9999 || (paired && part)) return;
  const singleMonth = part?.includes('月');
  const [monthText, dateText] = singleMonth ? part.split('月') : [];
  const month = monthText ? countNumber(monthText) : part === '下半年' ? 7 : 1;
  const date = dateText ? Number.parseInt(dateText, 10) : 1;
  if (date < 1 || date > daysInGregorianMonth(year, month)) return;
  const rest = question.slice((match.index ?? 0) + label.length);
  if (/^(?:[至到~～—-]|第?[一二三四1-4]季度|农历|春节|年初|年底|[一二三四五六七八九十\d]+[日号月])/u.test(rest)
    || (singleMonth && /^(?:\d+|[一二三四五六七八九十]+)月/u.test(rest))) return;
  const start = { year, month, day: date };
  const end = dateText ? addCivilDays(start, 1) : addCivilMonths(start, singleMonth ? 1 : part ? 6 : paired ? 24 : 12);
  return { label, start: formatCivilDate(start), endExclusive: formatCivilDate(end) };
}

/** 解析单个或多个相对时间窗（含未来多年、近一年/半年回看、多目标并列）。 */
export function resolveRelativeWindows(question: string, day: CivilDateParts): RelativeWindow[] {
  if (/(?:今年\s*(?:刚?满|已?经|才)?\s*\d+\s*周?岁|(?:19|20|21)\d{2}\s*(?:年|[-./]\s*\d{1,2}[-./]\d{1,2}))/u.test(question)) {
    return [];
  }
  const hits: Array<{ index: number; window: RelativeWindow }> = [];
  for (const m of question.matchAll(ROLLING_FORWARD)) {
    const w = resolveForwardRolling(m[0], m[1]!, day);
    if (w) hits.push({ index: m.index ?? 0, window: w });
  }
  for (const m of question.matchAll(ROLLING_BACK)) {
    const w = resolveBackRolling(m[0], m[1]!, day);
    if (w) hits.push({ index: m.index ?? 0, window: w });
  }
  for (const m of question.matchAll(CALENDAR)) {
    const w = resolveCalendarMatch(question, m, day);
    if (w) hits.push({ index: m.index ?? 0, window: w });
  }
  hits.sort((a, b) => a.index - b.index);
  const seen = new Set<string>();
  const out: RelativeWindow[] = [];
  for (const { window } of hits) {
    const key = `${window.start}|${window.endExclusive}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(window);
  }
  return out;
}

export function resolveRelativeWindow(question: string, day: CivilDateParts): RelativeWindow | undefined {
  // 保持既有单窗契约：仅唯一命中、且非多年/回顾时返回单窗，多目标与多年/回看请调用 resolveRelativeWindows。
  const rolling = [...question.matchAll(ROLLING_FORWARD)];
  const calendar = [...question.matchAll(CALENDAR)];
  if (rolling.length + calendar.length !== 1
    || /(?:过去|此前|上年|近[一1半]年|今年\s*(?:刚?满|已?经|才)?\s*\d+\s*周?岁|(?:未来|接下来|今后)[二两三四五六七八九十2-9]年|(?:19|20|21)\d{2}\s*(?:年|[-./]\s*\d{1,2}[-./]\d{1,2}))/u.test(question)) return;

  if (rolling.length) {
    return resolveForwardRolling(rolling[0]![0], rolling[0]![1]!, day);
  }
  return resolveCalendarMatch(question, calendar[0]!, day);
}
