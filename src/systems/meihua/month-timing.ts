import { beijingQuestionDates } from '../shared/question-dates';
import { getSolarTermBoundaries, getSolarTermPillarsAt, isKe, isSheng } from '../calendar';
import { getBranchWuxing, getStemWuxing } from '../ganzhi-foundation';
import { formatCivilDateTime, getCivilDateTimeAtFixedOffset } from '../shared/fixed-offset-time';

/** 只读题内明确问期。月界随实际交节，不能把整段农历月当成同号公历月。 */
export function meihuaMonthTiming(question: string, timestamp: number, ti: string) {
  const { intervals, note } = beijingQuestionDates(question, timestamp);
  const elements = new Set<string>();
  const describe = (element: string) => element === ti ? '比助体' : isSheng(element, ti) ? '生体得助'
    : isKe(element, ti) ? '克体承压' : isSheng(ti, element) ? '体生泄气' : '体克耗力';
  const pillar = (instant: number) => {
    const gz = getSolarTermPillarsAt(instant).month;
    const stem = getStemWuxing(gz[0]), branch = getBranchWuxing(gz[1]);
    elements.add(branch);
    return `${gz}[${stem}/${branch}·干${describe(stem)}·支${describe(branch)}]`;
  };
  const cues = intervals.map(({ start, end, from, until }) => {
    const segments = [pillar(from)];
    let next = getSolarTermBoundaries(from, 'jie').next;
    while (next && next.utcTimestamp < until) {
      const at = next.utcTimestamp;
      segments.push(`${formatCivilDateTime(getCivilDateTimeAtFixedOffset(new Date(at), 8))}${next.term.getName()}起${pillar(at)}`);
      next = getSolarTermBoundaries(at, 'jie').next;
    }
    return `${start.year}/${start.month}/${start.day}至${end.year}/${end.month}/${end.day}：${segments.join('；')}`;
  });
  const cue = cues.length ? `目标月干支（北京时间，起止日期均含）：${cues.join('｜')}` : '';
  return { text: [note, cue].filter(Boolean).join(''), elements };
}
