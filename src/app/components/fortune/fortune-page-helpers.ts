import { resolveDailyHexagramGuidance } from '../../../systems/daily-hexagram-guidance';
import { isMovingYao } from '../../../systems/shared/hexagram-lines';
import { buildFortuneDecisionFlow } from '../../../systems/fortune/reading-flow';
import {
  buildDayPeriodRhythm,
  buildScenarioVerdicts,
  buildSevenDayBarPoints,
} from '../../../systems/fortune/scenarios';
import type { FortuneScope } from '../../../systems/fortune/types';
import type { PersonalCase } from '../../../web/workspace/cases-store';
import type { SavedDailyHexagramRecord } from '../../../web/workspace/fortune-storage';
import type { FortuneCalculatedData } from '../../hooks/fortune-cache';
import { appendPromptContext } from '../shared/PromptContextDrawer';

export interface TargetYmd {
  year: number;
  month: number;
  day: number;
}

export function resolveInitialFortuneCaseId(
  cases: readonly PersonalCase[],
  initialCaseId: string | null | undefined,
): string | null {
  if (initialCaseId !== undefined) {
    return initialCaseId && cases.some((c) => c.id === initialCaseId) ? initialCaseId : null;
  }
  return cases[0]?.id ?? null;
}

export function isFortuneCurrentTarget(
  target: TargetYmd,
  today: TargetYmd,
  scope: FortuneScope,
): boolean {
  return target.year === today.year &&
    (scope === 'yearly' || target.month === today.month) &&
    (scope !== 'daily' || target.day === today.day);
}

export function stepFortuneTargetDate(
  target: TargetYmd,
  scope: FortuneScope,
  delta: number,
): { year: number; month?: number; day?: number } | null {
  const next = new Date(Date.UTC(
    target.year + (scope === 'yearly' ? delta : 0),
    target.month - 1 + (scope === 'monthly' ? delta : 0),
    scope === 'daily' ? target.day + delta : 1,
  ));
  const year = next.getUTCFullYear();
  if (year < 1900 || year > 2100) return null;
  return {
    year,
    month: scope === 'yearly' ? undefined : next.getUTCMonth() + 1,
    day: scope === 'daily' ? next.getUTCDate() : undefined,
  };
}

export function buildDailyHexagramPrompt(
  promptText: string,
  scope: FortuneScope,
  isCurrentTarget: boolean,
  dailyHexagram: SavedDailyHexagramRecord | null,
): string {
  if (!promptText || scope !== 'daily' || !isCurrentTarget || !dailyHexagram) {
    return promptText;
  }
  const resolvedOriginal = resolveDailyHexagramGuidance(dailyHexagram.name);
  const resolvedChanged =
    dailyHexagram.changedName && dailyHexagram.changedName !== dailyHexagram.name
      ? resolveDailyHexagramGuidance(dailyHexagram.changedName)
      : null;
  const movingPositions: number[] = [];
  if (Array.isArray(dailyHexagram.yaoArray) && dailyHexagram.yaoArray.length === 6) {
    dailyHexagram.yaoArray.forEach((v, idx) => {
      if (isMovingYao(v)) movingPositions.push(idx + 1);
    });
  }
  const metaParts = [
    `本卦：${resolvedOriginal?.name || dailyHexagram.name}`,
    dailyHexagram.changedName ? `变卦：${dailyHexagram.changedName}` : '',
    dailyHexagram.interName ? `互卦：${dailyHexagram.interName}` : '',
    dailyHexagram.palaceName ? `卦宫：${dailyHexagram.palaceName}宫` : '',
    movingPositions.length > 0 ? `动爻：第${movingPositions.join('、')}爻` : '静卦',
  ].filter(Boolean);
  const lines = ['【今日一卦 · 定心签】', metaParts.join(' · ')];
  if (resolvedOriginal) {
    lines.push(
      `主题：${resolvedOriginal.guidance.theme}${resolvedChanged ? ` → 后续走向：${resolvedChanged.guidance.theme}` : ''}`,
    );
    lines.push(`今日心态：${resolvedOriginal.guidance.mindset}`);
    lines.push(`处世分寸：${resolvedOriginal.guidance.stance}`);
  }
  lines.push('请将此卦象与心态分寸融入今日运势整体建议中，不必另起独立六爻长文。');
  return appendPromptContext(promptText, lines.join('\n'));
}

export function computeFortuneDerivedViews(
  scope: FortuneScope,
  fortuneData: FortuneCalculatedData | null | undefined,
  isCurrentTarget: boolean,
) {
  if (!fortuneData) {
    return {
      scenarios: [],
      dayPeriods: [],
      sevenDayBars: [],
      weeklyRhythm: [],
    };
  }
  const calendar = fortuneData.calendar;
  return {
    scenarios: buildScenarioVerdicts(fortuneData),
    dayPeriods: scope === 'daily' && fortuneData.timeline.hours
      ? buildDayPeriodRhythm(fortuneData.timeline.hours)
      : [],
    sevenDayBars: scope === 'daily' && calendar
      ? buildSevenDayBarPoints(calendar.year, calendar.month, calendar.day, fortuneData.timelineNatal ?? fortuneData.baziSummary)
      : [],
    weeklyRhythm: scope === 'monthly'
      ? buildFortuneDecisionFlow(fortuneData, { isCurrentTarget }).rhythmCards
      : [],
  };
}
