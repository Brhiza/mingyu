import { kvLines } from '../shared/declarative';
import { BEIJING_TIMEZONE_HOURS, HOUR_MS } from '../shared/civil-time';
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

export function formatCompactFortuneDynamics(dynamics: CompactFortuneDynamics): string {
  const { scope, favorableWuxing, unfavorableWuxing, dayun, years, months, days, bestDayun, cycleTransitions } = dynamics;
  if (scope.granularity === 'natal') return '';

  const favText = favorableWuxing.join('') || '平衡';
  const unfavText = unfavorableWuxing.join('') || '无定';
  const firstYear = years[0]?.year ?? scope.referenceYear;
  const rangeText = years.length > 1 ? `${firstYear}-${years.at(-1)!.year}` : String(firstYear);
  const bestText = scope.focus === 'lifetime' && bestDayun.length
    ? `｜佳运:${bestDayun.map(({ ganZhi, startAge, endAge }) => `${ganZhi}(${startAge}-${endAge})`).join('、')}` : '';
  const transitionText = cycleTransitions.length
    ? `｜交脱:${cycleTransitions.map((t) => `${t.year}/${t.month}月${t.fromGanZhi}→${t.toGanZhi}`).join('、')}`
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
  const annual = years.map((year) => `${year.year}${year.ganZhi}(${notes(year, ['补药救格', '引动病灶'])})`);
  const monthly = months.map((month) =>
    `${month.year}/${month.month}月${month.ganZhi}(${notes(month, ['补药', '引病'], [month.termStartNote])})`);
  const monthLabel = '流月(按月初节气交节换柱，月初未交节属上月)';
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
  const lines = [headerLine, `大运：${steps.join('｜')}`, `流年：${annual.join('｜')}`, ...monthLines];

  const tokens = days.map(({ month, day, ganZhi, clashTags }) =>
    `${month}/${day}${ganZhi}${clashTags.length ? `(${clashTags.join('·')})` : ''}`);
  if (tokens.length > 8) {
    lines.push(`流日（共${tokens.length}天）：`);
    for (let offset = 0; offset < tokens.length; offset += 8) lines.push(tokens.slice(offset, offset + 8).join('｜'));
  } else if (tokens.length) lines.push(`流日：${tokens.join('｜')}`);

  return lines.join('\n');
}

/** Shared by the natal prompt and by Minglu when restoring its full decadal list. */
export function formatDecadalCycleLines(cycles: ReturnType<typeof calculateBaziFortune>['cycles'], full = false) {
  const beijingYear = (timestamp: number) => new Date(timestamp + BEIJING_TIMEZONE_HOURS * HOUR_MS).getUTCFullYear();
  const lines = cycles.map(({ index, ganZhi, pillar, startTimestamp, endTimestamp }) => {
    const { tenGod, hiddenStems, naYin, lifeStage } = pillar;
    const details = `${tenGod}/${hiddenStems[0]?.tenGod ?? ''}，${naYin}，${lifeStage}`;
    const period = full
      ? `${new Date(startTimestamp).toISOString()} 至 ${new Date(endTimestamp).toISOString()}（终点不含）`
      : `${beijingYear(startTimestamp)}–${beijingYear(endTimestamp)}年`;
    return `${index + 1}：${ganZhi}（${details}），${period}`;
  });
  return full ? lines : [0, 4, 8].map((offset) => lines.slice(offset, offset + 4).join('；')).filter(Boolean);
}
