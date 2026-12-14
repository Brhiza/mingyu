import { addCivilDays } from '../systems/shared/fixed-offset-time';
import { CALENDAR_MENTION, LUNAR_PERIOD_RE, resolveLunarTarget, WEEKDAY_RE, weekWindow, type TargetDate, type YearRange } from './date-range-parser';
import { relativeDayMentions } from './relative-day';

type Mention = { index: number; end: number; days?: TargetDate[]; weekday?: boolean };
const continuous = /^\s*(?:到|至|[-–—~～])\s*$/u;
const parallel = /^\s*(?:[、，,]|再?和|与|及|以及|对比|比较|跟)\s*(?:公历|阳历)?\s*$/u;
const dateLabel = ({ year, month, day }: TargetDate) => [year, month, day].join('-');

/** 只还原与另一日期紧邻并列或相连的词，不把“今天咨询某日”当作两天。 */
export function resolveJoinedDays(text: string, now: TargetDate, bounds: YearRange) {
  const mentions: Mention[] = [...relativeDayMentions(text)].map(({ index, end, offset }) =>
    ({ index, end, days: [addCivilDays(now, offset)] }));
  for (const hit of text.matchAll(new RegExp(WEEKDAY_RE.source, 'gu'))) {
    const week = weekWindow(hit[0], now, (count, offset = 0) =>
      Array.from({ length: count }, (_, i) => addCivilDays(now, offset + i)));
    if (week) mentions.push({ index: hit.index, end: hit.index + hit[0].length,
      weekday: true, days: week.anchorDate ? [week.anchorDate] : week.dates });
  }
  if (!mentions.length) return text;
  for (const hit of text.matchAll(CALENDAR_MENTION)) {
    mentions.push({ index: hit.index, end: hit.index + hit[0].length });
  }
  mentions.sort((a, b) => a.index - b.index);
  const between = (i: number) => text.slice(mentions[i].end, mentions[i + 1].index);
  const linked = (i: number) => {
    const connector = between(i);
    // 逗号后的复核安排不是另一个推运目标，如“比较甲日与乙日，本周三再评估”。
    if (/^\s*[,，]\s*$/u.test(connector) &&
        /^\s*(?:再|另行|届时|重新|回头)\s*(?:来|作|做|去)?\s*(?:问|看|核|查|复|评|讨论|分析|决定|确认|比较|判断|联系)/u.test(text.slice(mentions[i + 1].end))) return false;
    return continuous.test(connector) || parallel.test(connector);
  };
  let result = text;
  // 从末尾替换，不改变尚待处理词组的原始下标。纯相对日仍走原有的多日窗口。
  for (let end = mentions.length - 1; end > 0;) {
    let start = end;
    while (start > 0 && linked(start - 1)) start--;
    if (start < end && mentions.slice(start, end + 1).some(m => !m.days || m.weekday)) {
      for (let i = end; i >= start; i--) {
        const item = mentions[i];
        const left = i > start && continuous.test(between(i - 1));
        const right = i < end && continuous.test(between(i));
        if (!item.days) {
          // 农历日与相对日互为区间端点时，先把两端都定位为公历日。独立农历、整月和闰月区间仍走历表。
          const raw = text.slice(item.index, item.end).trim();
          if (((left && mentions[i - 1].days) || (right && mentions[i + 1].days)) &&
            !raw.endsWith('月') && raw.match(LUNAR_PERIOD_RE)) {
            const day = resolveLunarTarget(raw, now, bounds);
            if (day) result = result.slice(0, item.index) + dateLabel(day) + result.slice(item.end);
          }
          continue;
        }
        // “到周末”含周日，“从周末到…”始于周六。
        const days = left ? item.days.slice(-1) : right ? item.days.slice(0, 1) : item.days;
        // 显式无年月份仍按各入口的参考年推定，不能继承插入的相对日年份。
        const separator = i < end && !right && !mentions[i + 1].days &&
          !/^\s*\d{1,2}\s*[日号]/u.test(text.slice(mentions[i + 1].index)) ? '；' : '';
        result = result.slice(0, item.index) + days.map(dateLabel).join('、') + separator + result.slice(item.end);
      }
    }
    end = start - 1;
  }
  return result;
}
