import reference from './almanac/data/almanac-reference.json';
import { SolarDay, SolarTime } from 'tyme4ts';
import type { z } from 'zod';
import type { almanacInput } from '../schemas/index';
import type { RuntimeContext } from '../core/runtime-context';
import { inputError } from '../core/domain-error-base';
import { assertSavedSnapshotMatch } from '../core/snapshot-verify';
import { createLunarDateReader } from './lunar-calendar';
import { JIE_TERM_MONTH_INDEX } from './ganzhi-foundation';
import { getSolarTermTime, createActiveJieReader, getSolarYmdHmsPillars } from './calendar';
import { getNayin, getVoidBranches } from './ganzhi-foundation';
import { participantProfile } from './almanac/participants';
import { assessAlmanacTaboos, classifyAlmanacGodSource, collectFolkTabooGods, getAlmanacSolarDayGods } from './almanac/gods';
import {
  getDailyDirections,
  getDayBranchRelations,
  getDayDuty,
  getDayTaboos,
  getDayTwelveStar,
  getDayTwentyEightStar,
  getFetusDayName,
  getHourTaboos,
  createSolarDayNineStarReader,
} from './almanac/rules';
import { buildAlmanacRecommendations, evaluateBaziElementMatch, screenAlmanac, participantScreeningReasons } from './almanac/screening';
import { almanacTradition } from './almanac/tradition';
import { dailyShichenFacts, SHICHEN_BRANCHES } from './shichen-facts';
import { lunarDateDiscrepancy } from './birth-time';
import {
  buildAlmanacPromptMeta,
  buildAlmanacTopDigest,
  formatAlmanacParticipantAlerts,
  renderAlmanacPrompt,
  resolveAlmanacQuestionFocus,
} from './almanac/prompt';

export { buildAlmanacPromptMeta, buildAlmanacTopDigest, formatAlmanacParticipantAlerts, resolveAlmanacQuestionFocus };

type Input = z.infer<typeof almanacInput>;
type Source = Pick<Input, 'topic' | 'customKeyword' | 'startDate' | 'endDate' | 'page' | 'participants' | 'includeBaziMatch' | 'screeningMode' | 'includeMoonPhase' | 'weekendPreference' | 'timePreferences' | 'prompt'>;

const topics: Record<Input['topic'], { label: string; keywords: readonly string[] }> = reference.topics;
const weekdays = reference.weekdays;
function match(recommends: string[], avoids: string[], keywords: readonly string[]) {
  const support = recommends.filter((item) => keywords.some((keyword) => item.includes(keyword)));
  const caution = avoids.filter((item) => keywords.some((keyword) => item.includes(keyword)));
  const general = [...recommends, ...avoids];
  const restriction = general.includes('诸事不宜') ? '诸事不宜' : general.some((item) => /[余馀]事勿取/.test(item)) && support.length === 0 ? '余事勿取，事项未列明宜项' : null;
  return { support, caution, restriction };
}
export async function calculateAlmanacData(source: Source, context?: RuntimeContext) {
  const input = { topic: source.topic, ...(source.customKeyword !== undefined ? { customKeyword: source.customKeyword } : {}), startDate: source.startDate, endDate: source.endDate, ...(source.page ? { page: source.page } : {}), ...(source.participants ? { participants: source.participants } : {}), ...(source.includeBaziMatch !== undefined ? { includeBaziMatch: source.includeBaziMatch } : {}), ...(source.screeningMode ? { screeningMode: source.screeningMode } : {}), ...(source.includeMoonPhase !== undefined ? { includeMoonPhase: source.includeMoonPhase } : {}), ...(source.weekendPreference ? { weekendPreference: source.weekendPreference } : {}), ...(source.timePreferences ? { timePreferences: source.timePreferences } : {}), ...(source.prompt ? { prompt: source.prompt } : {}) };
  const strictScreening = input.screeningMode === 'strict';
  const start = Date.parse(`${input.startDate}T00:00:00Z`), end = Date.parse(`${input.endDate}T00:00:00Z`);
  const startYear = Number(input.startDate.slice(0, 4)), endYear = Number(input.endDate.slice(0, 4));
  if (!Number.isFinite(start) || !Number.isFinite(end) || startYear < 1900 || endYear > 2100) throw inputError('日期须在 1900 至 2100 年之间。', 'startDate');
  const diff = (end - start) / 86_400_000;
  if (diff < 0 || diff > 179) throw inputError('结束日期不得早于开始日期，一次最多比较 180 天。', 'endDate');
  const total = diff + 1, offset = input.page?.offset ?? 0, limit = input.page ? input.page.limit ?? 7 : total;
  if (offset >= total) throw inputError('黄历分页偏移超出原始日期范围。', 'page.offset');
  const count = Math.min(limit, total - offset);
  const page = input.page ? { offset, limit, total, nextOffset: offset + count < total ? offset + count : null } : undefined;
  const participants = await Promise.all((input.participants ?? []).map((person, index) => participantProfile(person, index, { includeBaziMatch: input.includeBaziMatch, staticDataset: context?.staticDataset })));
  const topic = topics[input.topic], keywords = input.topic === 'custom' ? [input.customKeyword!] : [...topic.keywords];
  const timePreferences = input.timePreferences ?? [], weekendPreference = input.weekendPreference ?? 'any';
  const moonPhaseAt = input.includeMoonPhase ? (await import('./astronomy/moon-phase-evidence')).createAlmanacMoonPhaseReader() : undefined;
  const lunarAt = createLunarDateReader(), jieAt = createActiveJieReader(), nineStarAt = createSolarDayNineStarReader();
  const hourPreferences = SHICHEN_BRANCHES.map((branch) => ({
    withinWorkHours: !timePreferences.includes('work-hours') || reference.preferenceBranches['work-hours'].includes(branch),
    preferredTime: (!timePreferences.includes('morning') && !timePreferences.includes('afternoon'))
      || (timePreferences.includes('morning') && reference.preferenceBranches.morning.includes(branch)) || (timePreferences.includes('afternoon') && reference.preferenceBranches.afternoon.includes(branch)),
  }));
  const hourReasons = new Map(SHICHEN_BRANCHES.slice(0, 12).map((branch) => [branch, participantScreeningReasons(branch, participants, 'hour')]));
  const dayReasons = new Map<string, ReturnType<typeof participantScreeningReasons>>();
  const hourMatchCache = new Map<string, ReturnType<typeof match>>();
  const elementMatches = new Map<string, ReturnType<typeof evaluateBaziElementMatch>>();
  const baziMatchAt = (ganzhi: string) => {
    if (!input.includeBaziMatch) return undefined;
    if (!elementMatches.has(ganzhi)) elementMatches.set(ganzhi, evaluateBaziElementMatch(ganzhi, participants));
    return elementMatches.get(ganzhi);
  };
  const buildDay = (dayOffset: number) => {
    const date = new Date(start + dayOffset * 86_400_000), year = date.getUTCFullYear(), month = date.getUTCMonth() + 1, day = date.getUTCDate();
    const solarDay = SolarDay.fromYmd(year, month, day), lunar = lunarAt(solarDay);
    const noon = SolarTime.fromYmdHms(year, month, day, 12, 0, 0), noonPillars = getSolarYmdHmsPillars(year, month, day, 12, 0, 0, jieAt);
    const term = solarDay.getTerm(), termTime = getSolarTermTime(term);
    let jieBoundary: null | { name: string; time: string; before: { year: string; month: string }; after: { year: string; month: string } } = null;
    if (Object.hasOwn(JIE_TERM_MONTH_INDEX, term.getName()) && termTime.getSolarDay().toString() === solarDay.toString()) {
      const before = getSolarYmdHmsPillars(year, month, day, 0, 0, 0, jieAt);
      const after = getSolarYmdHmsPillars(year, month, day, 23, 59, 59, jieAt);
      if (before.month !== after.month) jieBoundary = { name: term.getName(), time: [termTime.getHour(), termTime.getMinute(), termTime.getSecond()].map((part) => String(part).padStart(2, '0')).join(':'), before: { year: before.year, month: before.month }, after: { year: after.year, month: after.month } };
    }
    const monthGanZhi = noonPillars.month;
    const monthBranch = monthGanZhi[1];
    const dayGanZhi = noonPillars.day;
    const dayStem = dayGanZhi[0];
    const dayBranch = dayGanZhi[1];
    const { recommends, avoids } = getDayTaboos(monthBranch, dayGanZhi);
    const gods = getAlmanacSolarDayGods(solarDay, noon).map((g) => ({
      ...g,
      source: classifyAlmanacGodSource(g.name),
    }));
    for (const folkGod of collectFolkTabooGods(lunar.signedMonth, lunar.day, dayGanZhi)) {
      if (!gods.some((g) => g.name === folkGod.name)) {
        gods.push({ name: folkGod.name, luck: '凶', source: classifyAlmanacGodSource(folkGod.name) });
      }
    }
    const hours = dailyShichenFacts(dayGanZhi).map(({ name, range, branch: expected, effectiveDayGanZhi, ganzhi, twelveStar, dayBreak, wuBuYu, nayin }, i) => {
      const { recommends: hourRecommends, avoids: hourAvoids } = getHourTaboos(effectiveDayGanZhi, expected);
      const matchKey = `${effectiveDayGanZhi}:${expected}`;
      let hourMatch = hourMatchCache.get(matchKey);
      if (!hourMatch) {
        hourMatch = match(hourRecommends, hourAvoids, keywords);
        hourMatchCache.set(matchKey, hourMatch);
      }
      const hourBaziMatch = baziMatchAt(ganzhi);
      const hourCautions = [...(dayBreak ? ['日破时'] : []), ...(wuBuYu ? ['五不遇时'] : [])];
      return { name, range, ganzhi, effectiveDayGanZhi, twelveStar, nayin, recommends: hourRecommends, avoids: hourAvoids, match: hourMatch,
        ...(hourCautions.length ? { hourCautions } : {}), screening: screenAlmanac(hourMatch, expected, participants, { scope: 'hour', strict: strictScreening, hourRestrictions: { dayBreak, wuBuYu }, participantReasons: hourReasons.get(expected) }), ...(hourBaziMatch ? { baziMatch: hourBaziMatch } : {}), preference: hourPreferences[i] };
    });
    const dateKey = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    const fourTermination = gods.find((god) => god.name === '四绝')?.adjacentTerm ?? null;
    const moonPhase = moonPhaseAt?.(date.getTime() + 4 * 3_600_000);
    const dayMatch = match(recommends, avoids, keywords);
    const taboos = assessAlmanacTaboos(gods, strictScreening);
    const eligibleHours = hours.filter((hour) => hour.preference.withinWorkHours);
    const noUsableHours = !eligibleHours.some((hour) => hour.screening.status !== '有明确限制');
    if (!dayReasons.has(dayBranch)) dayReasons.set(dayBranch, participantScreeningReasons(dayBranch, participants, 'day'));
    const screening = screenAlmanac(dayMatch, dayBranch, participants, { scope: 'day', strict: strictScreening, taboos, participantReasons: dayReasons.get(dayBranch), noUsableHours, ...(jieBoundary ? { boundary: `${jieBoundary.name} ${jieBoundary.time}交节，需核对具体时刻` } : {}) });
    const isWeekend = date.getUTCDay() === 0 || date.getUTCDay() === 6;
    const twentyEightStar = getDayTwentyEightStar(date.getUTCDay(), dayBranch);
    const nineStar = nineStarAt(solarDay);
    const branchRel = getDayBranchRelations(dayBranch);
    const tradition = almanacTradition(noonPillars.year[1], dayGanZhi);
    const lunarDateWarning = lunarDateDiscrepancy({ year, month, day });
    const dayBaziMatch = baziMatchAt(dayGanZhi);
    return { date: dateKey, weekday: weekdays[date.getUTCDay()], lunarDate: lunar.label, ...(lunarDateWarning ? { lunarDateWarning } : {}), jieBoundary, fourTermination, ...(moonPhase ? { moonPhase } : {}),
      ganzhi: { year: noonPillars.year, month: noonPillars.month, day: noonPillars.day },
      dayOfficer: getDayDuty(monthBranch, dayBranch), twelveStar: getDayTwelveStar(monthBranch, dayBranch), twentyEightStar: twentyEightStar.name, nineStar: nineStar.name,
      traditionalFacts: {
        nayin: getNayin(dayGanZhi),
        kongWang: getVoidBranches(dayGanZhi),
        fetusGod: getFetusDayName(dayGanZhi),
        dailyDirections: getDailyDirections(dayStem),
        twentyEightStar,
        nineStar, ...tradition },
      clash: `冲${branchRel.oppositeBranch}，煞${branchRel.ominous}`, recommends, avoids, match: dayMatch, gods, taboos, screening, ...(dayBaziMatch ? { baziMatch: dayBaziMatch } : {}),
      preference: { isWeekend, matchesWeekend: weekendPreference === 'any' || (weekendPreference === 'prefer' ? isWeekend : !isWeekend) }, hours };
  };
  const days = Array.from({ length: count }, (_, index) => buildDay(offset + index));
  const trailingNextDay = offset + count < total ? buildDay(offset + count) : undefined;
  const recommendations = buildAlmanacRecommendations(days, trailingNextDay);
  const lunarWarnings = [...new Set(days.map((day) => day.lunarDateWarning).filter((w): w is string => Boolean(w)))];
  return { input, ...(page ? { page } : {}), topicLabel: topic.label, keywords, preferences: { weekendPreference, timePreferences }, days, participants, recommendations, limitations: ['日期按北京时间正午历法取日；时辰按北京时间，早晚子时分别列出。交节日的正午日历事实不适用于全部时刻，须按交节前后核对。', '初筛与综合分级结合原始宜忌、四离四绝、岁破月破等核心神煞、建除黄黑道及参与人年支日支关系；逐时状态须与当日状态一并核对。', ...(moonPhaseAt ? ['月相仅为北京时间正午的天文背景，不参与初筛；几何照明不代表实际可见性，四正事件求根分辨率不等于观测精度。'] : []), ...(strictScreening ? ['当前为严格模式，事项未明确列宜、交节或命中主要大煞的日期列为明确限制。'] : []), ...lunarWarnings, '事项关键词及地支关系不代表现实结果；就医应以医嘱和病情为先。'] };
}
export async function almanac(input: Input, context?: RuntimeContext) {
  const data = await calculateAlmanacData(input, context);
  const lunarWarnings = [...new Set(data.days.map((day) => day.lunarDateWarning).filter((w): w is string => Boolean(w)))];
  return { data, summary: { title: '黄历择日', lines: [`事项：${data.topicLabel}`, data.page ? `本页：${data.days.length} / ${data.page.total} 天；${data.page.nextOffset === null ? '最后一页' : `下一页偏移 ${data.page.nextOffset}`}` : `日期：${data.days.length} 天`, `参与人：${data.participants.length} 位`, ...lunarWarnings] }, prompt: renderAlmanacPrompt(data, input.question, input.prompt, buildAlmanacRecommendations), promptMeta: buildAlmanacPromptMeta(data, input.prompt) };
}
export async function promptForSavedAlmanac(data: unknown, source: Source, question: string, options?: Input['prompt'], context?: RuntimeContext) {
  const expected = await calculateAlmanacData(source, context);
  assertSavedSnapshotMatch(data, expected, '黄历结果与原始资料不一致。');
  const fallback = source.prompt ? { ...source.prompt, includeClassics: false } : undefined;
  return renderAlmanacPrompt(expected, question, options ?? fallback, buildAlmanacRecommendations);
}

