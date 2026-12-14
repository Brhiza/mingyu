import { kvLines } from '../shared/declarative';
import { formatBeijingInterval } from '../shared/flow-window';
import { formatCivilDateTime, getCivilDateTimeAtFixedOffset } from '../shared/fixed-offset-time';
import type { calculateBaziFortune } from './fortune';
import {
  annualYearsForCivilScope,
  buildCompactFortuneDynamics,
  type CompactFortuneDay,
  type CompactFortuneDynamics,
  type CompactFortuneDynamicsInput,
  type CompactFortuneMonth,
  type CompactFortuneStep,
  type CompactFortuneYear,
  type FortuneSignal,
} from './cycle-interactions';

export {
  annualYearsForCivilScope,
  buildCompactFortuneDynamics,
  type CompactFortuneDay,
  type CompactFortuneDynamics,
  type CompactFortuneDynamicsInput,
  type CompactFortuneMonth,
  type CompactFortuneStep,
  type CompactFortuneYear,
};

export function requestedCivilMonthsNote(scope: CompactFortuneDynamics['scope']) {
  const months = scope.explicitMonths;
  return months?.length ? `所问公历月：${months.map(m => `${m.year}/${m.month}`).join('、')}，其余月份仅作背景。` : '';
}

export function formatCompactFortuneDynamics(dynamics: CompactFortuneDynamics): string {
  const { scope, favorableWuxing, unfavorableWuxing, dayun, years, months, days, bestDayun, cycleTransitions } = dynamics;
  if (scope.calendarPeriods && !scope.calendarPeriods.ranges.length) return scope.calendarPeriods.note;
  if (scope.granularity === 'natal') return '';

  const favText = favorableWuxing.join('') || '平衡';
  const unfavText = unfavorableWuxing.join('') || '无定';
  const uniqueYears = [...new Set(years.map(y => y.year))];
  const rangeText = uniqueYears.length <= 1 ? String(uniqueYears[0] ?? '无有效流年')
    : uniqueYears.every((year, index) => index === 0 || year === uniqueYears[index - 1]! + 1)
      ? `${uniqueYears[0]}-${uniqueYears.at(-1)}`
      : uniqueYears.join('、');
  const bestText = scope.focus === 'lifetime' && bestDayun.length
    ? `｜佳运前二:${bestDayun.map(({ ganZhi, startAge, endAge }) => `${ganZhi}(虚岁${startAge}-${endAge})`).join('、')}` : '';
  const transitionText = cycleTransitions.length
    ? `｜交脱（北京）:${cycleTransitions.map((t) => `${formatCivilDateTime(getCivilDateTimeAtFixedOffset(new Date(t.timestamp), 8)).replace('T', ' ')} ${t.fromGanZhi}→${t.toGanZhi}`).join('、')}`
    : '';

  const scopeLabel = scope.reason.replace(/^常规默认近期流年（3年窗）$/u, '近期流年');
  const headerLine = `喜忌：喜${favText}/忌${unfavText}｜窗：${scopeLabel}(${rangeText})${bestText}${transitionText}`;

  const notes = (item: FortuneSignal, labels: [string, string], prefixTags: Array<string | undefined> = []) => [
    ...prefixTags.filter((x): x is string => Boolean(x)),
    item.tenGod,
    item.wuxingTag,
    ...(item.triggersRemedy ? [item.remedyTag || labels[0]] : []),
    ...(item.triggersPathogen ? [item.pathogenTag || labels[1]] : []),
    ...item.clashTags,
  ].filter(Boolean).join('·');
  const currentStepIdx = dayun.findIndex((s) => s.isCurrent);
  const steps = dayun.map((step) => {
    const ages = `${step.startAge}-${step.endAge}${step.isCurrent ? '·当前' : ''}`;
    const showStepInteractions = step.isCurrent || (currentStepIdx >= 0 && step.index === currentStepIdx + 1);
    const tags = notes({ ...step, remedyTag: '', pathogenTag: '', clashTags: showStepInteractions ? step.clashTags : [] },
      ['补药救格', '引动病灶']);
    return `${step.ganZhi}(${ages}):${tags}`;
  });
  const annual = years.map((year) => `${year.year}${year.ganZhi}${year.span ?? ''}(${notes(year, ['补药救格', '引动病灶'], [year.cycleLabel])})`);
  const monthly = months.map((month) =>
    `${month.span}${month.ganZhi}(${notes(month, ['补药', '引病'], [month.termStartNote, month.annualLabel, month.cycleLabel])})`);
  const monthLabel = '流月(按节、岁界和交运分段)';
  const monthRaw = monthly.join('｜');
  const monthLines = monthLabel.length + 1 + monthRaw.length > 376 && monthly.length > 1
    ? (() => {
        const out: string[] = [];
        let current: string[] = [];
        for (const item of monthly) {
          const candidate = [...current, item].join('｜');
          const limit = out.length === 0 ? 340 - monthLabel.length - 1 : 340;
          if (current.length > 0 && candidate.length > limit) {
            out.push(out.length === 0 ? `${monthLabel}：${current.join('｜')}` : `  ${current.join('｜')}`);
            current = [item];
          } else {
            current.push(item);
          }
        }
        if (current.length) {
          out.push(out.length === 0 ? `${monthLabel}：${current.join('｜')}` : `  ${current.join('｜')}`);
        }
        return out;
      })()
    : kvLines([[monthLabel, monthRaw]]);
  const lines = [headerLine, `大运（所涉虚岁，交运年可同岁跨两步）：${steps.join('｜')}`];
  const requestedMonths = requestedCivilMonthsNote(scope);
  if (requestedMonths) lines.push(requestedMonths);
  if (monthly.length || days.length || years.some(y => y.span)) lines.push('各段用北京时间，含起不含止。流年及交脱供年背景，月、日按实际分段。');
  if (dynamics.omittedPeriods) lines.push('只列自出生起且在已排岁运范围内的时段，缺项不作个人推断。');
  if (annual.length) lines.push(`流年：${annual.join('｜')}`);
  lines.push(...monthLines);

  const tokens = days.map(({ year, month, day, span, ganZhi, clashTags }) =>
    `${span || `${year}/${month}/${day}`}${ganZhi}${clashTags.length ? `(${clashTags.join('·')})` : ''}`);
  if (tokens.length > 8) {
    lines.push(`流日（共${tokens.length}段）：`);
    for (let offset = 0; offset < tokens.length; offset += 8) lines.push(tokens.slice(offset, offset + 8).join('｜'));
  } else if (tokens.length) lines.push(`流日：${tokens.join('｜')}`);

  return lines.join('\n');
}

/** Shared by the natal prompt and by Minglu when restoring its full decadal list. */
export function formatDecadalCycleLines(cycles: ReturnType<typeof calculateBaziFortune>['cycles'], full = false) {
  const lines = cycles.map(({ index, ganZhi, pillar, startTimestamp, endTimestamp }) => {
    const { tenGod, hiddenStems, naYin, lifeStage } = pillar;
    const details = `${tenGod}/${hiddenStems[0]?.tenGod ?? ''}，${naYin}，${lifeStage}`;
    const period = full
      ? `${new Date(startTimestamp).toISOString()} 至 ${new Date(endTimestamp).toISOString()}（终点不含）`
      : formatBeijingInterval({ startTimestamp, endTimestamp });
    return `${index + 1}：${ganZhi}（${details}），${period}`;
  });
  return full ? lines : Array.from({ length: Math.ceil(lines.length / 4) }, (_, i) => lines.slice(i * 4, i * 4 + 4).join('；'));
}
