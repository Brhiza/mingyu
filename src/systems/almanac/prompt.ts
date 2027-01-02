import reference from './data/almanac-reference.json';
import { promptInlineValue } from '../../prompt/prompt-question';
import type { z } from 'zod';
import type { almanacInput } from '../../schemas/index';
import { DomainError } from '../../core/domain-error-base';
import type { PromptMeta } from '../../prompt/prompt-meta';
import { formatSchoolGuidance, type SchoolGuidanceEntry } from '../../prompt/prompt-selection';
import { selectAlmanacClassics } from '../classics/almanac';
import { formatClassicExcerpts } from '../classics/types';
import { evaluateAlmanacSchoolAlgorithms } from '../school-algorithms/almanac';
import { formatSchoolAlgorithmSection } from '../school-algorithms/format';
import { fillTemplate, formatSections, indexBy } from '../shared/declarative';
import { formatCappedList } from '../shared/list-format';
import { getVoidBranches, isLiuchong } from '../ganzhi-foundation';
import { isHuangdaoStar } from '../shichen-facts';
import { formatPromptInstant } from '../shared/fixed-offset-time';
import { stripNegatedClauses, stripQuestionBackground } from '../question-context';
import { digestAlmanac } from '../situation-digest/almanac';
import type { DigestRecord } from '../situation-digest/types';
import { buildAlmanacTopicFocus } from './topic-focus';
import { classifyAlmanacHoliday } from './adjudication';
import { MAINLAND_HOLIDAY_MAX_YEAR } from './mainland-holiday';
import {
  buildAlmanacTopDigest,
  collectParticipantDayConflicts,
  preferredAlmanacHours,
  formatAlmanacParticipantAlerts,
  formatClashSafetyHint,
  JIE_LU_BY_STEM,
  partitionAlmanacSecondaryDays,
  resolveAlmanacFocusSearchTerms,
  resolveAlmanacQuestionFocus,
  type AlmanacData,
} from './adjudication';

type Input = z.infer<typeof almanacInput>;
export type { AlmanacData };
export type AlmanacPromptOptions = Input['prompt'];
export {
  buildAlmanacTopDigest,
  formatAlmanacParticipantAlerts,
  formatClashSafetyHint,
  resolveAlmanacQuestionFocus,
};

const schoolGuidance: Record<'xiejibianfang' | 'tongshu', SchoolGuidanceEntry> = reference.schoolGuidance;

function formatMoonPhase(phase: AlmanacData['days'][number]['moonPhase'], compactRepeat = false) {
  if (!phase) return '';
  if (compactRepeat) {
    return `；月相：${phase.eightPhaseName}（${phase.waxing ? '盈' : '亏'}·照明${(phase.illuminationFraction * 100).toFixed(1)}%）`;
  }
  const fmt = (utc: string) => formatPromptInstant(utc, { timezone: 8 });
  return `\n北京时间正午月相背景：${phase.eightPhaseName}（${phase.waxing ? '盈' : '亏'}），月相角${phase.phaseAngleDegrees.toFixed(2)}°，几何照明${(phase.illuminationFraction * 100).toFixed(1)}%；前一四正${phase.previous.name} ${fmt(phase.previous.utcDateTime)}，${phase.current ? `当前四正${phase.current.name} ${fmt(phase.current.utcDateTime)}，` : ''}下一四正${phase.next.name} ${fmt(phase.next.utcDateTime)}。`;
}

function compactParticipantHourReason(text: string): string {
  const m = /^([^：:\[]+)(?:\[时段未定\]|（时段未定）)?[：:](?:候选)?[日时]支[子丑寅卯辰巳午未申酉戌亥](?:与|可能涉|涉)(.+)$/u.exec(text);
  if (!m) return text;
  const [, name, rawBody] = m;
  const parts = rawBody.split('、').map((item) => item
    .replace(/(年|日)支([子丑寅卯辰巳午未申酉戌亥])(冲|刑|害|破)/gu, '$1$2$3')
    .replace(/:[^[\]、]+?两支半刑·缺[子丑寅卯辰巳午未申酉戌亥]/gu, '·半刑')
    .replace(/:[^[\]、]+?·轻级自刑/gu, '·自刑')
    .replace(/:寅亥六合带破，以合为主、轻留意/gu, '·六合带破')
    .replace(/:[^[\]、]+/gu, '')
    .replace(/\[约(\d+)%时段\]/gu, '~$1%时段'));
  return `${name}:${parts.join('/')}`;
}

function wrapAlmanacHourLine(entries: string[], maxChars = 260): string {
  if (!entries.length) return '时辰：无';
  const lines: string[] = [];
  let current = `时辰：${entries[0]}`;
  for (let i = 1; i < entries.length; i++) {
    const candidate = `${current}；${entries[i]}`;
    if (candidate.length > maxChars) {
      lines.push(current);
      current = `  ${entries[i]}`;
    } else {
      current = candidate;
    }
  }
  lines.push(current);
  return lines.join('\n');
}

function formatHourMatchText(fact: AlmanacData['days'][number]['hours'][number]['match']) {
  if (fact.restriction && /诸事不宜|余事勿取/.test(fact.restriction)) {
    return [
      `${fact.restriction}${fact.support.length ? `（通书虽见宜:${fact.support.join('、')}，仍以${fact.restriction}为主，慎用）` : ''}`,
      fact.caution.length ? `忌:${fact.caution.join('、')}` : '',
    ].filter(Boolean).join('，');
  }
  const parts = [
    fact.support.length ? `宜:${fact.support.join('、')}` : '',
    fact.caution.length ? `忌:${fact.caution.join('、')}` : '',
    fact.restriction ?? '',
  ].filter(Boolean);
  return parts.length ? parts.join('，') : '宜忌无命中';
}

function formatFullHours(
  hours: AlmanacData['days'][number]['hours'],
  dayExplicitlyRestricted: boolean,
  dayGanzhi = '',
  dayKongWang: readonly string[] = [],
) {
  const civilDayBranch = dayGanzhi[1] ?? '';
  const jieLuBranches = JIE_LU_BY_STEM[dayGanzhi[0] ?? ''] ?? [];
  const renderEntry = (hour: AlmanacData['days'][number]['hours'][number], keepTimeRange = false) => {
    const rangeStr = keepTimeRange || hour.name === '早子时' || hour.name === '晚子时' ? hour.range : '';
    const hasMatch = hour.match.support.length > 0 || hour.match.caution.length > 0 || Boolean(hour.match.restriction);
    const hasRestriction = hour.screening.status !== '未见已列限制';
    const lateZiTag = hour.name === '晚子时'
      ? `属次日干支日界${civilDayBranch && isLiuchong('子', civilDayBranch) ? `·冲当日${civilDayBranch}日` : ''}`
      : '';
    const hourBranch = hour.ganzhi[1] ?? '';
    const effDayGz = hour.effectiveDayGanZhi;
    const effKongWang = effDayGz && effDayGz !== dayGanzhi ? getVoidBranches(effDayGz) : dayKongWang;
    const effJieLu = effDayGz && effDayGz !== dayGanzhi ? (JIE_LU_BY_STEM[effDayGz[0] ?? ''] ?? []) : jieLuBranches;
    const isDayKongWang = effKongWang.includes(hourBranch);
    const isJieLu = effJieLu.includes(hourBranch);
    const cautionList = [...(hour.hourCautions ?? [])];
    if (isDayKongWang && !cautionList.includes('日旬空')) cautionList.push('日旬空');
    if (isJieLu && !cautionList.includes('截路空亡')) cautionList.push('截路空亡');
    const cautionSet = new Set(cautionList);
    const filterDuplicateReason = (txt: string) =>
      !(hour.match.restriction && txt === hour.match.restriction)
      && !(cautionSet.has('日破时') && /日破时/.test(txt))
      && !(cautionSet.has('五不遇时') && /五不遇时/.test(txt));
    const formatReasonList = (strengthFilter: (s: string) => boolean) => hour.screening.reasons
      .filter((r) => strengthFilter(r.strength))
      .map((r) => promptInlineValue(r.source === '参与人关系' ? compactParticipantHourReason(r.text) : r.text))
      .filter(filterDuplicateReason);
    const hardReasons = formatReasonList((s) => s === '明确限制');
    const condReasons = formatReasonList((s) => s !== '明确限制');
    const tags = [
      lateZiTag,
      hasMatch ? formatHourMatchText(hour.match) : '',
      hasRestriction ? `${hour.screening.status}${hardReasons.length ? `:${hardReasons.join('、')}` : ''}` : '',
      condReasons.length ? `条件:${condReasons.join('、')}` : '',
      cautionList.length ? cautionList.join('、') : '',
      !hour.preference.withinWorkHours ? '工作时间外' : '',
      !hour.preference.preferredTime ? '非优先' : '',
    ].filter(Boolean);
    return `${hour.name}${rangeStr} ${hour.ganzhi}${tags.length ? `［${tags.join('｜')}］` : ''}`;
  };
  if (dayExplicitlyRestricted) {
    const keyHours = hours.filter((h) => h.name === '早子时' || Boolean(h.hourCautions?.length) || h.match.support.length > 0 || h.preference.withinWorkHours);
    const rendered = keyHours.map((h) => renderEntry(h));
    if (rendered.length < hours.length) rendered.push('其余非工作/有明确限制时辰略');
    return wrapAlmanacHourLine(rendered);
  }
  const entries = hours.map((hour) => {
    const hasMatch = hour.match.support.length > 0 || hour.match.caution.length > 0 || Boolean(hour.match.restriction);
    const hasRestriction = hour.screening.status !== '未见已列限制';
    const hourBranch = hour.ganzhi[1] ?? '';
    const effDayGz = hour.effectiveDayGanZhi;
    const effKongWang = effDayGz && effDayGz !== dayGanzhi ? getVoidBranches(effDayGz) : dayKongWang;
    const effJieLu = effDayGz && effDayGz !== dayGanzhi ? (JIE_LU_BY_STEM[effDayGz[0] ?? ''] ?? []) : jieLuBranches;
    const isDayKongWang = effKongWang.includes(hourBranch);
    const isJieLu = effJieLu.includes(hourBranch);
    const isDarkHour = Boolean(hour.twelveStar && !isHuangdaoStar(hour.twelveStar));
    const isPlain = !hasMatch && !hasRestriction && !isDarkHour && !isDayKongWang && !isJieLu && !(hour.hourCautions?.length) && hour.preference.withinWorkHours && hour.preference.preferredTime && hour.name !== '早子时' && hour.name !== '晚子时';
    if (isDarkHour && !hasMatch && !hasRestriction && !isDayKongWang && !isJieLu && !(hour.hourCautions?.length)) {
      return `${hour.name} ${hour.ganzhi}［${hour.twelveStar}黑道］`;
    }
    return isPlain ? `${hour.name} ${hour.ganzhi}(平可用)` : renderEntry(hour);
  });
  return wrapAlmanacHourLine(entries);
}

export function renderAlmanacPrompt(
  data: AlmanacData,
  question: string,
  options: AlmanacPromptOptions,
  trailingNextDay: AlmanacData['days'][number],
) {
  const matchText = (fact: AlmanacData['days'][number]['match']) => `宜项命中${fact.support.join('、') || '无'}；忌项命中${fact.caution.join('、') || '无'}${fact.restriction ? `；${fact.restriction}` : ''}`;
  const requested = options?.dates;
  if (requested) {
    const dates = indexBy(data.days, ({ date }) => date);
    if (requested.some((date) => !dates.has(date))) throw new DomainError('INPUT_VALIDATION_ERROR', data.page ? '提示词日期须在当前结果页内。' : '提示词日期须在原始结果范围内。', { path: 'prompt' });
  }
  const selected = requested ? data.days.filter((day) => requested.includes(day.date)) : data.days;
  const requestedSet = requested ? new Set(requested) : undefined;
  const recommendations = requestedSet
    ? {
            ...data.recommendations,
            preferredDays: data.recommendations.preferredDays.filter((item) => requestedSet.has(item.date)),
            secondaryDays: data.recommendations.secondaryDays.filter((item) => requestedSet.has(item.date)),
            cautionDays: data.recommendations.cautionDays.filter((item) => requestedSet.has(item.date)),
            ranked: data.recommendations.ranked.filter((item) => requestedSet.has(item.date)),
          }
    : data.recommendations;
  const view = requested ? {
    ...data,
    days: selected,
    recommendations,
    limitations: data.limitations.filter((note) =>
      !data.days.some((day) => day.lunarDateWarning === note) || selected.some((day) => day.lunarDateWarning === note)),
  } : data;
  const mode = options?.detailMode ?? (selected.length > 7 ? 'compact' : 'full');
  const rec = view.recommendations;
  const expandedDates = new Set([
    ...rec.preferredDays.slice(0, 5),
    ...rec.secondaryDays.slice(0, 5),
  ].map((d) => d.date));
  if (expandedDates.size === 0 && rec.cautionDays.length > 0) {
    expandedDates.add(rec.cautionDays[0]!.date);
  }
  const semanticQ = stripNegatedClauses(stripQuestionBackground(question));
  const { extraSearchTerms: promptExtraTerms } = resolveAlmanacFocusSearchTerms('', question);
  const wantWorkClockNotice = /(?:签约|合同|立券|领证|办理|公证|登记|审批|开业|开市|启用|启幕|入驻|进驻|工作室|公司|办公|工作日)/u.test(semanticQ);
  const days = selected.map((day, idx) => {
    const participantDayConflicts = collectParticipantDayConflicts(day, data.participants);
    const filteredDayReasons = day.screening.reasons
      .map((reason) => promptInlineValue(reason.text).replace(/（协纪择日神煞）：条件提示/gu, '(条件提示)').replace(/%时段\]/gu, '%时段·按真实候选时段毫秒占比]'))
      .filter((txt) => !(!day.match.support.length && /^原始宜项未/.test(txt)))
      .sort((a, b) => (/(?:岁破|月破)/u.test(a) ? 0 : 1) - (/(?:岁破|月破)/u.test(b) ? 0 : 1));
    const allDayReasons = [...filteredDayReasons];
    for (const pc of participantDayConflicts) {
      const pName = pc.match(/^([^年日(（]+)/u)?.[1] ?? pc.slice(0, 2);
      if (!allDayReasons.some((r) => r.includes(pName))) allDayReasons.push(pc);
    }
    const screeningReasonText = allDayReasons.length ? `（${allDayReasons.join('；')}）` : '';
    const baziDayText = day.baziMatch ? `八字喜忌：${promptInlineValue(day.baziMatch.summary)}。` : '';
    const weekendNote = data.preferences.weekendPreference === 'any' ? '' : `${day.preference.matchesWeekend ? '符合' : '不符合'}周末偏好。`;
    const extraRec = promptExtraTerms.filter((t) => day.recommends.some((r) => r.includes(t)));
    const extraAvd = promptExtraTerms.filter((t) => day.avoids.some((a) => a.includes(t)));
    const compoundNote = extraRec.length || extraAvd.length
      ? `兼问事项（${[extraRec.length ? `宜:${extraRec.join('、')}` : '', extraAvd.length ? `忌:${extraAvd.join('、')}` : ''].filter(Boolean).join('；')}）。`
      : '';
    const holidayWarning = (() => {
      if (day.mainlandHoliday) {
        const { region, name, status } = day.mainlandHoliday;
        return `⚠️ 节期提示：${name}（${region}${status}）。地方和机构安排另核。`;
      }
      const holiday = classifyAlmanacHoliday(day);
      const dayYear = Number(day.date.slice(0, 4));
      if (holiday) return `⚠️ 节期提示：${holiday}。未计当年调休${dayYear > MAINLAND_HOLIDAY_MAX_YEAR ? '（该年官方调休安排尚未收录）' : ''}，办事前核对机构安排。`;
      if (dayYear > MAINLAND_HOLIDAY_MAX_YEAR && (day.weekday === '星期六' || day.weekday === '星期日')) return '⚠️ 节期提示：该年官方调休安排尚未收录，办事前核对机构安排。';
      if (wantWorkClockNotice && (day.weekday === '星期六' || day.weekday === '星期日')) return '⚠️ 周末提示：办事前核对机构安排。';
      return '';
    })();
    const isExpanded = expandedDates.has(day.date);
    const safetyLine = isExpanded ? `红线核对：${formatClashSafetyHint(day.clash)}。` : '';
    const compactClash = !isExpanded && mode === 'compact' ? formatClashSafetyHint(day.clash).replace(/\(.*?\)/gu, '') : day.clash;
    const overview = `${day.date} ${day.weekday} ${day.lunarDate} ${day.ganzhi.day}日（${day.traditionalFacts.nayin}，旬空${day.traditionalFacts.kongWang.join('')}） ${day.dayOfficer}日 ${day.twelveStar} ${compactClash}：${matchText(day.match)}。初筛${day.screening.status}${screeningReasonText}。${compoundNote}${holidayWarning}${baziDayText}${weekendNote}${day.jieBoundary ? `${day.jieBoundary.name}于北京时间${day.jieBoundary.time}交节；前为${day.jieBoundary.before.year}年${day.jieBoundary.before.month}月，后为${day.jieBoundary.after.year}年${day.jieBoundary.after.month}月，正午事实需按具体时刻核对。` : ''}`;
    const showAnnualDirs = idx === 0 || day.ganzhi.year !== selected[idx - 1].ganzhi.year;
    const dirs = day.traditionalFacts.dailyDirections;
    const dailyDirText = `吉神方：喜神${dirs.joy}、财神${dirs.wealth}、福神${dirs.mascot}、阳贵${dirs.yangGui}、阴贵${dirs.yinGui}；胎神：${day.traditionalFacts.fetusGod}`;
    const coreAnnualDirs = day.traditionalFacts.annualDirections.filter((god) => god.name === '太岁' || god.name === '岁破');
    const annualDirText = showAnnualDirs ? `。年岁忌方（${day.ganzhi.year}年）：${coreAnnualDirs.map((god) => `${god.name}${god.branch}${god.direction}`).join('、')}` : '';
    const isIrrelevantRangeDay = selected.length > 1 && idx > 0 && !expandedDates.has(day.date) && (day.screening.status === '有明确限制' || day.match.support.length === 0);
    const isFuneralQuery = data.input.topic === 'burial' || /(?:葬|丧|迁坟|破土|安葬|立碑|修坟)/u.test(semanticQ);
    const isEarthworkQuery = data.input.topic === 'renovation' || isFuneralQuery || /(?:动土|修造|起基|竖柱|上梁|盖屋|装修)/u.test(semanticQ);
    const tuWangWarn = isEarthworkQuery && day.gods.some((g) => g.name === '土王用事')
      ? '⚠️ 命中土王用事（四立前十八日土旺，动土/修造宜避或从简）。'
      : '';
    const visibleGods = isFuneralQuery ? day.gods : day.gods.filter((g) => g.name !== '鸣吠' && g.name !== '鸣吠对');

    const compactPhase = Boolean(idx > 0 && day.moonPhase && selected[idx - 1]?.moonPhase?.eightPhaseName === day.moonPhase.eightPhaseName);
    const moonPhaseText = formatMoonPhase(day.moonPhase, compactPhase);
    if (mode === 'compact') {
      if (!isExpanded) return `${overview}${moonPhaseText}`;
      const guiJiWarn = day.gods.some((g) => g.name === '归忌') && /搬|入宅|移徙|乔迁|出行/u.test(semanticQ)
        ? '⚠️ 命中归忌（忌入宅/移徙/远行归来）。'
        : '';
      const zhiWarn = day.dayOfficer === '执' ? '⚠️ 执日（宜固守签约、大兴移徙开张慎用）。' : '';
      const godsLine = `\n值日神煞：${visibleGods.map((god) => `${god.name}（${god.luck}${god.source === 'tongshu-folk' ? '·民间俗神' : ''}）`).join('、') || '未列'}。${tuWangWarn}${guiJiWarn}${zhiWarn}${safetyLine}`;
      const hoursLine = formatFullHours(day.hours, false, day.ganzhi.day, day.traditionalFacts.kongWang);
      return `${overview}${godsLine}${moonPhaseText}\n${hoursLine}`;
    }

    const tradition = isIrrelevantRangeDay
      ? `\n值日神煞：${visibleGods.map((god) => `${god.name}（${god.luck}${god.source === 'tongshu-folk' ? '·民间俗神' : ''}）`).join('、') || '未列'}。${tuWangWarn}二十八宿：${day.traditionalFacts.twentyEightStar.name}（${day.traditionalFacts.twentyEightStar.luck}）；九星：${day.traditionalFacts.nineStar.fullName}。`
      : `\n值日神煞：${visibleGods.map((god) => `${god.name}（${god.luck}${god.source === 'tongshu-folk' ? '·民间俗神' : ''}）`).join('、') || '未列'}。${tuWangWarn}生肖：${day.traditionalFacts.zodiac}年；二十八宿：${day.traditionalFacts.twentyEightStar.name}${day.traditionalFacts.twentyEightStar.element}${day.traditionalFacts.twentyEightStar.animal}、${day.traditionalFacts.twentyEightStar.direction}方（${day.traditionalFacts.twentyEightStar.luck}）；九星：${day.traditionalFacts.nineStar.fullName}（${day.traditionalFacts.nineStar.color}${day.traditionalFacts.nineStar.wuxing}、${day.traditionalFacts.nineStar.dipper}、${day.traditionalFacts.nineStar.direction}）。${dailyDirText}。彭祖传统避忌：${day.traditionalFacts.pengzu.stem}，${day.traditionalFacts.pengzu.branch}${annualDirText}。${safetyLine ? `\n${safetyLine}` : ''}`;
    const hoursLine = formatFullHours(day.hours, day.screening.status === '有明确限制' && !isExpanded, day.ganzhi.day, day.traditionalFacts.kongWang);
    return `${overview}${tradition}${moonPhaseText}\n${hoursLine}`;
  });
  const participantText = formatAlmanacParticipantAlerts(data.participants, selected);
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
  const sliceWithTotal = <T,>(items: readonly T[], fmt: (item: T) => string, sep: string) =>
    formatCappedList(items, 14, { sep, unit: '天', render: fmt, suffix: (total, shown) => `…（共${total}天，列前${shown}天）` });
  const monthlyPreferredSummary = (() => {
    const months = new Map<string, { pref: number; sec: number; weekendPref: number }>();
    for (const d of selected) {
      const ym = d.date.slice(0, 7);
      if (!months.has(ym)) months.set(ym, { pref: 0, sec: 0, weekendPref: 0 });
    }
    if (selected.length <= 14 && months.size < 2) return '';
    for (const d of rec.preferredDays) {
      const bucket = months.get(d.date.slice(0, 7));
      if (!bucket) continue;
      bucket.pref++;
      if (d.weekday === '星期六' || d.weekday === '星期日') bucket.weekendPref++;
    }
    for (const d of rec.secondaryDays) {
      const bucket = months.get(d.date.slice(0, 7));
      if (bucket) bucket.sec++;
    }
    return `分月可用统计：${[...months.entries()].map(([ym, v]) => `${ym} 优选${v.pref}(周末${v.weekendPref})/次选${v.sec}`).join('；')}。`;
  })();
  const sortedCaution = [...rec.cautionDays].sort((a, b) => a.date.localeCompare(b.date));
  const recDayByDate = indexBy(selected, (d) => d.date);
  const cautionReasonOf = (d: AlmanacData['recommendations']['ranked'][number]) => {
    const day = recDayByDate.get(d.date);
    const reasons: string[] = [];
    if (day?.participation) reasons.push(promptInlineValue(day.participation.note));
    if (d.majorTabooGods.length) {
      const orderedGods = [...d.majorTabooGods].sort((a, b) => (/破/.test(a) ? 0 : 1) - (/破/.test(b) ? 0 : 1));
      reasons.push(`犯${orderedGods.join('、')}`);
    }
    if (day?.match.restriction) reasons.push(day.match.restriction.split('，')[0]!);
    const extraAv = day && promptExtraTerms.length ? promptExtraTerms.filter((t) => day.avoids.some((a) => a.includes(t))) : [];
    if (extraAv.length) reasons.push(`忌${extraAv.slice(0, 2).join('、')}`);
    for (const pc of collectParticipantDayConflicts(day, data.participants)) {
      if (!reasons.includes(pc)) reasons.push(pc);
    }
    if (!reasons.length && day?.screening.status === '有明确限制') reasons.push('初筛有明确限制');
    if (!reasons.length) reasons.push(`${d.dayOfficer}日慎用`);
    return `（${reasons.join('；')}）`;
  };
  const { normalSecondary: normalSecondaryList, emergencySecondary: emergencySecondaryList } = partitionAlmanacSecondaryDays(
    rec.secondaryDays,
    recDayByDate,
    promptExtraTerms,
  );
  const emergencySet = new Set(emergencySecondaryList.map((d) => d.date));
  const fmtSecondaryItem = (d: AlmanacData['recommendations']['ranked'][number]) => {
    const clean = preferredAlmanacHours(d.bestHours, wantWorkClockNotice);
    return `${d.date}（${d.weekday}，${d.dayOfficer}日${emergencySet.has(d.date) ? '·应急候补' : ''}；可用时辰：${clean.map((h) => h.name).join('、') || d.bestHoursReason || '无合规吉时'}）`;
  };
  const topExcludedZodiacs = !data.participants.length
    ? (() => {
        const pool = [...rec.preferredDays, ...rec.secondaryDays].slice(0, 3);
        const hints = [...new Set(pool.map((item) => {
          const day = recDayByDate.get(item.date);
          return day ? `${item.date.slice(5)} ${formatClashSafetyHint(day.clash).replace(/\(.*?\)/gu, '')}` : '';
        }).filter(Boolean))];
        return hints.length ? `Top候选冲煞速查：${hints.join('、')}。` : '';
      })()
    : '';
  const recommendationLines = [
    buildAlmanacTopDigest(rec, selected, data.topicLabel, question, data.participants),
    ...(monthlyPreferredSummary ? [monthlyPreferredSummary] : []),
    `优选日期（${rec.preferredDays.length}天）：${rec.preferredDays.length ? sliceWithTotal(rec.preferredDays, (d) => {
      const clean = preferredAlmanacHours(d.bestHours, wantWorkClockNotice);
      return `${d.date}（${d.weekday}，${d.dayOfficer}日，${d.huangdao ? '黄道' : '黑道'}${d.keyAuspiciousGods.length ? `，吉神${d.keyAuspiciousGods.join('、')}` : ''}；推荐时辰：${clean.map((h) => `${h.name}〔黄道〕`).join('、') || d.bestHoursReason || '无合规吉时'}）`;
    }, '；') : '无'}`,
    `次选日期（${normalSecondaryList.length}天）：${normalSecondaryList.length ? sliceWithTotal(normalSecondaryList, fmtSecondaryItem, '；') : '无'}${emergencySecondaryList.length ? `；应急兜底（${emergencySecondaryList.length}天，节期兼犯忌非推荐次选）：${sliceWithTotal(emergencySecondaryList, fmtSecondaryItem, '；')}` : ''}`,
    `慎用日期（${rec.cautionDays.length}天）：${sortedCaution.length ? sliceWithTotal(sortedCaution, (d) => `${d.date}${cautionReasonOf(d)}`, '、') : '无'}`,
    ...(!data.participants.length ? [`安全核对：未提供参与人生肖与房屋坐向，落地前须核对主事人生肖避日冲、新宅坐向避日煞方。${topExcludedZodiacs}`] : []),
  ];
  const custom = data.input.customKeyword;
  const rawBasis = fillTemplate(reference.basis, {
    topic: data.topicLabel + (custom ? `（${promptInlineValue(custom)}）` : ''), keywords: data.keywords.map(promptInlineValue).join('、'),
    start: data.input.startDate, end: data.input.endDate, page: pageText, count: selected.length,
    selection: requested ? `，其余${data.days.length - selected.length}天未列入` : data.page ? '（本页全部日期）' : '（全部日期）',
    weekend: reference.weekendPreferences[data.preferences.weekendPreference],
    time: data.preferences.timePreferences.map((value) => reference.timePreferences[value]).join('、') || '不限',
  });
  const basis = data.preferences.weekendPreference === 'any' && data.preferences.timePreferences.length === 0
    ? rawBasis.replace('周末偏好：不限；时段偏好：不限。', '').trim()
    : rawBasis;
  const calendarWarnings = view.limitations.filter((line) => /香港天文台|历表|相差一天/u.test(line));
  const text = formatSections([
    { title: '黄历择日基础资料', lines: [basis] },
    { title: '局势要点', lines: digestAlmanac(view as unknown as DigestRecord, question) },
    { title: '历法差异', lines: calendarWarnings },
    { title: '综合择日分级与吉时推荐', lines: recommendationLines },
    { lines: [buildAlmanacTopicFocus(view, question)] },
    { title: '逐日及时辰', lines: days },
    { title: '参与人地支关系', lines: participantText.length ? ['说明：下列轻度害/破或两支半刑均作条件提示，请视大事紧要度酌情留意。', ...participantText] : [] },
    { lines: [formatSchoolAlgorithmSection(evaluateAlmanacSchoolAlgorithms(view, options?.schools, [...data.days, trailingNextDay]))] },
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
