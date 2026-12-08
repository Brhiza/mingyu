import reference from './almanac/data/almanac-reference.json';
import { SolarDay, SolarTime } from 'tyme4ts';
import type { z } from 'zod';
import type { almanacInput } from '../schemas/index';
import type { RuntimeContext } from '../core/runtime-context';
import { formatSections, indexBy, fillTemplate } from './shared/declarative';
import { formatPromptInstant } from './shared/fixed-offset-time';

import { DomainError, inputError } from '../core/domain-error-base';
import { assertSavedSnapshotMatch } from '../core/snapshot-verify';
import type { PromptMeta } from '../prompt/prompt-meta';
import { formatSchoolGuidance, type SchoolGuidanceEntry } from '../prompt/prompt-selection';
import { evaluateAlmanacSchoolAlgorithms, formatSchoolAlgorithmSection } from './school-algorithms';
import { buildMethodSituationDigest } from './situation-digest';
import { formatClassicExcerpts, selectAlmanacClassics } from './classics/index';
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
import { createLunarDateReader } from './lunar-calendar';
import { getSolarTermTime, createActiveJieReader, getSolarYmdHmsPillars } from './calendar';
import { getNayin, getVoidBranches } from './ganzhi-foundation';
import { buildAlmanacRecommendations, evaluateBaziElementMatch, screenAlmanac, participantScreeningReasons } from './almanac/screening';
import { almanacTradition } from './almanac/tradition';
import { dailyShichenFacts, SHICHEN_BRANCHES } from './shichen-facts';
import { lunarDateDiscrepancy } from './birth-time';

type Input = z.infer<typeof almanacInput>;
type Source = Pick<Input, 'topic' | 'customKeyword' | 'startDate' | 'endDate' | 'page' | 'participants' | 'includeBaziMatch' | 'screeningMode' | 'includeMoonPhase' | 'weekendPreference' | 'timePreferences' | 'prompt'>;
const schoolGuidance: Record<'xiejibianfang' | 'tongshu', SchoolGuidanceEntry> = reference.schoolGuidance;

const topics: Record<Input['topic'], { label: string; keywords: readonly string[] }> = reference.topics;
const weekdays = reference.weekdays;
function match(recommends: string[], avoids: string[], keywords: readonly string[]) {
  const support = recommends.filter((item) => keywords.some((keyword) => item.includes(keyword)));
  const caution = avoids.filter((item) => keywords.some((keyword) => item.includes(keyword)));
  const general = [...recommends, ...avoids];
  const restriction = general.includes('诸事不宜') ? '诸事不宜' : general.some((item) => /[余馀]事勿取/.test(item)) && support.length === 0 ? '余事勿取，事项未列明宜项' : null;
  return { support, caution, restriction };
}
async function calculateData(source: Source, context?: RuntimeContext) {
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
  const days = Array.from({ length: count }, (_, index) => {
    const date = new Date(start + (offset + index) * 86_400_000), year = date.getUTCFullYear(), month = date.getUTCMonth() + 1, day = date.getUTCDate();
    const solarDay = SolarDay.fromYmd(year, month, day), lunar = lunarAt(solarDay);
    const noon = SolarTime.fromYmdHms(year, month, day, 12, 0, 0), noonPillars = getSolarYmdHmsPillars(year, month, day, 12, 0, 0, jieAt);
    const term = solarDay.getTerm(), termTime = getSolarTermTime(term);
    let jieBoundary: null | { name: string; time: string; before: { year: string; month: string }; after: { year: string; month: string } } = null;
    if (['立春', '惊蛰', '清明', '立夏', '芒种', '小暑', '立秋', '白露', '寒露', '立冬', '大雪', '小寒'].includes(term.getName()) && termTime.getSolarDay().toString() === solarDay.toString()) {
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
    const dateKey = date.toISOString().slice(0, 10);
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
  });
  const recommendations = buildAlmanacRecommendations(days);
  const lunarWarnings = [...new Set(days.map((day) => day.lunarDateWarning).filter((w): w is string => Boolean(w)))];
  return { input, ...(page ? { page } : {}), topicLabel: topic.label, keywords, preferences: { weekendPreference, timePreferences }, days, participants, recommendations, limitations: ['日期按北京时间正午历法取日；时辰按北京时间，早晚子时分别列出。交节日的正午日历事实不适用于全部时刻，须按交节前后核对。', '初筛与综合分级结合原始宜忌、四离四绝、岁破月破等核心神煞、建除黄黑道及参与人年支日支关系；逐时状态须与当日状态一并核对。', ...(moonPhaseAt ? ['月相仅为北京时间正午的天文背景，不参与初筛；几何照明不代表实际可见性，四正事件求根分辨率不等于观测精度。'] : []), ...(strictScreening ? ['当前为严格模式，事项未明确列宜、交节或命中主要大煞的日期列为明确限制。'] : []), ...lunarWarnings, '事项关键词及地支关系不代表现实结果；就医应以医嘱和病情为先。'] };
}
type Data = Awaited<ReturnType<typeof calculateData>>;
function render(data: Data, question: string, options: Input['prompt']) {
  const matchText = (fact: Data['days'][number]['match']) => `宜项命中${fact.support.join('、') || '无'}；忌项命中${fact.caution.join('、') || '无'}${fact.restriction ? `；${fact.restriction}` : ''}`;
  const requested = options?.dates;
  if (requested) {
    const dates = indexBy(data.days, ({ date }) => date);
    if (requested.some((date) => !dates.has(date))) throw new DomainError('INPUT_VALIDATION_ERROR', data.page ? '提示词日期须在当前结果页内。' : '提示词日期须在原始结果范围内。', { path: 'prompt' });
  }
  const selected = requested ? data.days.filter((day) => requested.includes(day.date)) : data.days;
  const view = requested ? {
    ...data,
    days: selected,
    recommendations: buildAlmanacRecommendations(selected),
    limitations: data.limitations.filter((note) =>
      !data.days.some((day) => day.lunarDateWarning === note) || selected.some((day) => day.lunarDateWarning === note)),
  } : data;
  const formatMoonPhase = (phase: Data['days'][number]['moonPhase']) => {
    if (!phase) return '';
    const fmt = (utc: string) => formatPromptInstant(utc, { timezone: 8 });
    return `\n北京时间正午月相背景：${phase.eightPhaseName}（${phase.waxing ? '盈' : '亏'}），月相角${phase.phaseAngleDegrees.toFixed(2)}°，几何照明${(phase.illuminationFraction * 100).toFixed(1)}%；前一四正${phase.previous.name} ${fmt(phase.previous.utcDateTime)}，${phase.current ? `当前四正${phase.current.name} ${fmt(phase.current.utcDateTime)}，` : ''}下一四正${phase.next.name} ${fmt(phase.next.utcDateTime)}。`;
  };
  const mode = options?.detailMode ?? (selected.length > 7 ? 'compact' : 'full');
  const hourMatchText = (fact: Data['days'][number]['hours'][number]['match']) => {
    const parts = [
      fact.support.length ? `宜:${fact.support.join('、')}` : '',
      fact.caution.length ? `忌:${fact.caution.join('、')}` : '',
      fact.restriction ?? '',
    ].filter(Boolean);
    return parts.length ? parts.join('，') : '宜忌无命中';
  };
  const formatHours = (hours: Data['days'][number]['hours']) => {
    if (mode === 'full') {
      return hours.map((hour) => {
        const rangeStr = hour.name === '早子时' || hour.name === '晚子时' ? hour.range : '';
        const screenStr = hour.screening.status === '未见已列限制'
          ? '无限制'
          : `${hour.screening.status}${hour.screening.reasons.length ? `(${hour.screening.reasons.map((r) => r.text).join('、')})` : ''}`;
        return `${hour.name}${rangeStr} ${hour.ganzhi}［${hourMatchText(hour.match)}｜${screenStr}${hour.hourCautions?.length ? `｜${hour.hourCautions.join('、')}` : ''}${!hour.preference.withinWorkHours ? '｜工作时间外' : ''}${!hour.preference.preferredTime ? '｜非优先' : ''}］`;
      }).join('；');
    }
    return (['未见已列限制', '需要核对', '有明确限制'] as const).flatMap((status) => {
      const items = hours.filter((hour) => hour.screening.status === status).map((hour) =>
        `${hour.name}${!hour.preference.withinWorkHours ? '〔工作时间外〕' : ''}${!hour.preference.preferredTime ? '〔非优先〕' : ''}`);
      return items.length ? [`${status}：${items.join('、')}`] : [];
    }).join('；');
  };
  const days = selected.map((day, idx) => {
    const screeningReasonText = day.screening.reasons.length ? `（${day.screening.reasons.map((reason) => reason.text).join('；')}）` : '';
    const baziDayText = day.baziMatch ? `八字喜忌：${day.baziMatch.summary}。` : '';
    const overview = `${day.date} ${day.weekday} ${day.lunarDate} ${day.ganzhi.day}日（${day.traditionalFacts.nayin}，旬空${day.traditionalFacts.kongWang.join('')}） ${day.dayOfficer}日 ${day.twelveStar} ${day.clash}：${matchText(day.match)}。初筛${day.screening.status}${screeningReasonText}；${baziDayText}${data.preferences.weekendPreference === 'any' ? '周末不限' : `${day.preference.matchesWeekend ? '符合' : '不符合'}周末偏好`}。${day.jieBoundary ? `${day.jieBoundary.name}于北京时间${day.jieBoundary.time}交节；前为${day.jieBoundary.before.year}年${day.jieBoundary.before.month}月，后为${day.jieBoundary.after.year}年${day.jieBoundary.after.month}月，正午事实需按具体时刻核对。` : ''}`;
    const showAnnualDirs = idx === 0 || day.ganzhi.year !== selected[idx - 1].ganzhi.year;
    const dirs = day.traditionalFacts.dailyDirections;
    const dailyDirText = `吉神方：喜神${dirs.joy}、财神${dirs.wealth}、福神${dirs.mascot}、阳贵${dirs.yangGui}、阴贵${dirs.yinGui}；胎神：${day.traditionalFacts.fetusGod}`;
    const annualDirText = showAnnualDirs ? `。年方位（${day.ganzhi.year}年）：${day.traditionalFacts.annualDirections.map((god) => `${god.name}${god.branch}${god.direction}`).join('、')}` : '';
    const tradition = mode === 'full' ? `\n值日神煞：${day.gods.map((god) => `${god.name}（${god.luck}${god.source === 'tongshu-folk' ? '·通书' : ''}）`).join('、') || '未列'}。生肖：${day.traditionalFacts.zodiac}年；二十八宿：${day.traditionalFacts.twentyEightStar.name}${day.traditionalFacts.twentyEightStar.element}${day.traditionalFacts.twentyEightStar.animal}、${day.traditionalFacts.twentyEightStar.direction}方（${day.traditionalFacts.twentyEightStar.luck}）；九星：${day.traditionalFacts.nineStar.fullName}（${day.traditionalFacts.nineStar.color}${day.traditionalFacts.nineStar.wuxing}、${day.traditionalFacts.nineStar.dipper}、${day.traditionalFacts.nineStar.direction}）。${dailyDirText}。彭祖传统避忌：${day.traditionalFacts.pengzu.stem}，${day.traditionalFacts.pengzu.branch}${annualDirText}。` : '';
    return `${overview}${tradition}${formatMoonPhase(day.moonPhase)}\n时辰${mode === 'compact' ? '初筛' : ''}：${formatHours(day.hours)}`;
  });
  const participantText = data.participants.map((participant) => {
    const variants = participant.variants.map((variant, i) => `候选${i + 1}：年支${variant.yearBranch}、日支${variant.dayBranch}${variant.intervals.length ? `；${variant.intervals.map((interval) => `${new Date(interval.startTimestamp).toISOString()}至${new Date(interval.endTimestamp).toISOString()}（不含终点）`).join('、')}` : ''}`).join('；');
    const relations = participant.relationsByBranch.map((item) => `${item.candidateBranch}支（${item.stability}）：${item.outcomes.map((outcome, i) => `候选${i + 1}${outcome.conflicts.map((conflict) => `${conflict.scope === 'year' ? '年' : '日'}支${conflict.targetBranch}${conflict.type}${'detail' in conflict ? `（${conflict.detail}）` : ''}`).join('、') || '未见直接刑冲破害'}`).join(' / ')}`).join('；');
    const baziText = participant.baziUsefulGod
      ? `\n八字喜忌（日主${participant.baziUsefulGod.dayMaster}${participant.baziUsefulGod.dayMasterElement}）：喜用${participant.baziUsefulGod.favorable.join('、') || '无'}；避忌${participant.baziUsefulGod.unfavorable.join('、') || '无'}。`
      : participant.baziUsefulGodNote
        ? `\n八字喜忌：${participant.baziUsefulGodNote}`
        : '';
    return `${participant.name}（${participant.basis.precision}${participant.basis.excludedSeconds ? `；排除${participant.basis.excludedSeconds}秒` : ''}）：${variants}。${baziText}\n${relations}。${participant.limitation}`;
  });
  const pageText = data.page ? `本页为第${data.page.offset + 1}至${data.page.offset + data.days.length}天，共${data.page.total}天；${data.page.nextOffset === null ? '已到最后一页' : `下一页 page.offset=${data.page.nextOffset}，page.limit=${data.page.limit}`}。` : '';
  const schools = formatSchoolGuidance(options?.schools, schoolGuidance);
  const classicsScopeNote = requested
    ? `所选局部日期（${selected.length}天）`
    : data.page
      ? `本页范围（第${data.page.offset + 1}–${data.page.offset + data.days.length}天）`
      : '所选日期范围';
  const classics = options?.includeClassics
    ? formatClassicExcerpts(
        selectAlmanacClassics(
          selected.map((day) => day.dayOfficer),
          {
            schools: options?.schools,
            scopeNote: classicsScopeNote,
            gods: [...new Set(selected.flatMap((day) => day.gods.map((g) => g.name)))],
          },
        ),
        '典籍片段',
        { showEmptyNote: true, emptyNote: reference.classicFallback },
      )
    : '';
  const rec = view.recommendations;
  const recommendationLines = [
    `优选日期（${rec.preferredDays.length}天）：${rec.preferredDays.slice(0, 5).map((d) => `${d.date}（${d.weekday}，${d.dayOfficer}日，${d.huangdao ? '黄道' : '黑道'}${d.keyAuspiciousGods.length ? `，吉神${d.keyAuspiciousGods.join('、')}` : ''}；推荐时辰：${d.bestHours.map((h) => `${h.name}${h.huangdao ? '〔黄道〕' : ''}`).join('、') || '无'}）`).join('；') || '无'}`,
    `次选日期（${rec.secondaryDays.length}天）：${rec.secondaryDays.slice(0, 5).map((d) => `${d.date}（${d.weekday}，${d.dayOfficer}日；可用时辰：${d.bestHours.map((h) => h.name).join('、') || '无'}）`).join('；') || '无'}`,
    `慎用日期（${rec.cautionDays.length}天）：${rec.cautionDays.slice(0, 5).map((d) => `${d.date}${d.majorTabooGods.length ? `（犯${d.majorTabooGods.join('、')}）` : ''}`).join('、') || '无'}`,
    rec.rule,
  ];
  const custom = data.input.customKeyword;
  const basis = fillTemplate(reference.basis, {
    topic: data.topicLabel + (custom ? `（${custom}）` : ''), keywords: data.keywords.join('、'),
    start: data.input.startDate, end: data.input.endDate, page: pageText, count: selected.length,
    selection: requested ? `，其余${data.days.length - selected.length}天未列入` : data.page ? '（本页全部日期）' : '（全部日期）',
    weekend: reference.weekendPreferences[data.preferences.weekendPreference],
    time: data.preferences.timePreferences.map((value) => reference.timePreferences[value]).join('、') || '不限',
  });
  const calendarWarnings = view.limitations.filter((line) => /香港天文台|历表|相差一天/u.test(line));
  const text = formatSections([
    { title: '黄历择日基础资料', lines: [basis] },
    { title: '局势要点', lines: buildMethodSituationDigest('almanac', view, question) },
    { title: '历法差异', lines: calendarWarnings },
    { title: '综合择日分级与吉时推荐', lines: recommendationLines },
    { title: '简版说明', lines: [mode === 'compact' && fillTemplate(reference.compact, {
      hours: selected[0].hours.map(({ name, range }) => name + range).join('、'),
    })] },
    { title: '逐日及时辰', lines: days },
    { title: '参与人地支关系', lines: [
      participantText.join('\n') || '未提供参与人，不作个人化关系判断。',
      '将各候选日支或时支与上表同名地支对应，保留不同时段的条件。',
    ] },
    { lines: [formatSchoolAlgorithmSection(evaluateAlmanacSchoolAlgorithms(view, options?.schools))] },
    { lines: [schools] }, { lines: [classics] },
    { title: '分页提示', lines: [data.page && '只比较本页所列日期，其他日期需继续获取。'] },
    { lines: [`【问题】\n${question}`] },
  ]);
  return { text };
}
export function buildAlmanacPromptMeta(
  data: { page?: { offset?: number; nextOffset?: number | null } | null },
  promptOptions?: { dates?: readonly string[] },
): PromptMeta {
  const page = data.page;
  const pageIsPartial = Boolean(page && ((page.offset ?? 0) > 0 || page.nextOffset !== null));
  return {
    uncertainTime: false,
    hasTiming: true,
    isPaginated: Boolean(pageIsPartial || (promptOptions?.dates && promptOptions.dates.length > 0)),
    hasExactCrossBalance: false,
  };
}
export async function almanac(input: Input, context?: RuntimeContext) {
  const data = await calculateData(input, context);
  const lunarWarnings = [...new Set(data.days.map((day) => day.lunarDateWarning).filter((w): w is string => Boolean(w)))];
  return { data, summary: { title: '黄历择日', lines: [`事项：${data.topicLabel}`, data.page ? `本页：${data.days.length} / ${data.page.total} 天；${data.page.nextOffset === null ? '最后一页' : `下一页偏移 ${data.page.nextOffset}`}` : `日期：${data.days.length} 天`, `参与人：${data.participants.length} 位`, ...lunarWarnings] }, prompt: render(data, input.question, input.prompt), promptMeta: buildAlmanacPromptMeta(data, input.prompt) };
}
export async function promptForSavedAlmanac(data: unknown, source: Source, question: string, options?: Input['prompt'], context?: RuntimeContext) {
  const expected = await calculateData(source, context);
  assertSavedSnapshotMatch(data, expected, '黄历结果与原始资料不一致。');
  const fallback = source.prompt ? { ...source.prompt, includeClassics: false } : undefined;
  return render(expected, question, options ?? fallback);
}

