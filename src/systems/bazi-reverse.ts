import type { z } from 'zod';
import type { baziReverseInput } from '../schemas/index';
import { inputError } from '../core/domain-error-base';
import type { PromptMeta } from '../prompt/prompt-meta';
import { resolveBaziRules } from './defaults';
import { assertSavedSnapshotMatch } from '../core/snapshot-verify';
import {
  getDivinationTime, getHistoricalBeijingDateTimeParts,
  historicalBeijingLabelToUtcTimestamp, isPreGregorianReformUtc,
} from './calendar';
import { formatCappedList } from './shared/list-format';
import { getSixtyCycleIndex, getYearSixtyCycle } from './ganzhi-foundation';
import { baziDayHourFromCivilDay } from './bazi/day-hour';
import { baziChinaCivilMidnight } from './bazi/flow-boundaries';
import { civilShichenHours } from './shared/shichen';
import { civilDayGanZhi } from './shared/day-cycle';
import { chinaDstTransitions, isBaziBirthRangeDuration } from './birth-time';
import { trueSolarTime } from './astronomy/true-solar';
import { buildPillarFacts, resolveBaziDayHour, resolveBaziTermTimestamp, resolveBaziYearGanZhi } from './bazi/pillars';
import { historicalReverseYearMonth, reverseMonthWindow, reverseTermYearOffset } from './bazi/reverse-month';
import { buildBaziReverseCluesBlock } from './bazi/reverse-clues';
import { buildNatalFacts } from './bazi/natal-facts';
import { digestBaziReverse } from './situation-digest/birth-search';
import type { DigestRecord } from './situation-digest/types';
import { BEIJING_TIMEZONE_HOURS, HOUR_MS as HOUR, civilDateTimeToUtcTimestamp, formatCivilDateTime, parseIsoTimestamp, shiftUtcTimestampByTimezone, getCivilDateTimeAtFixedOffset } from './shared/civil-time';

type Input = z.infer<typeof baziReverseInput>;
type ZiHourRules = NonNullable<Input['rules']>;
type Source = Pick<Input, 'pillars' | 'startYear' | 'endYear' | 'longitude' | 'applyChinaDst' | 'rules'>;
type Pillars = Source['pillars'];
const DAY = 24 * HOUR;
const MODERN_START_TS = civilDateTimeToUtcTimestamp({ year: 1900, month: 1, day: 1 }, BEIJING_TIMEZONE_HOURS);
const keys = ['year', 'month', 'day', 'hour'] as const;
const labels = { year: '年柱', month: '月柱', day: '日柱', hour: '时柱' } as const;

function yearStartTimestamp(year: number) {
  return historicalBeijingLabelToUtcTimestamp(civilDateTimeToUtcTimestamp({ year, month: 1, day: 1 }, BEIJING_TIMEZONE_HOURS));
}

function validatePillars(pillars: Pillars, rules: ZiHourRules) {
  const parsed = Object.fromEntries(keys.map((key) => {
    try { return [key, getSixtyCycleIndex(pillars[key])]; }
    catch { throw inputError(`${labels[key]}不是有效的六十甲子。`); }
  })) as Record<keyof Pillars, number>;
  const monthBranch = parsed.month % 12;
  const monthIndex = (monthBranch + 10) % 12;
  const yearOffset = reverseTermYearOffset(parsed.year, monthIndex, parsed.month % 10, rules);
  const hourBranch = parsed.hour % 12;
  const splitZi = hourBranch === 0 && rules.ziHourMode === 'split-zi';
  const windows = (splitZi ? [0, 12] : [hourBranch]).flatMap(index => {
    const { startHour, endHour } = civilShichenHours(index);
    if (baziDayHourFromCivilDay(pillars.day, startHour, rules).hour !== pillars.hour) return [];
    // 子初换日，前一天的晚子与早子同在目标日柱内。
    return [[index === 0 && !splitZi ? -1 : startHour, endHour]];
  });
  if (!windows.length) throw inputError('日柱与时柱不符合五鼠遁排时规则。');
  return { yearIndex: (parsed.year + yearOffset + 60) % 60, yearOffset, dayIndex: parsed.day, monthIndex, windows };
}

function beijing(timestamp: number) {
  return `${formatCivilDateTime(getHistoricalBeijingDateTimeParts(timestamp))}+08:00`;
}
function pillarsAt(timestamp: number, { longitude, rules = {} }: Pick<Source, 'longitude' | 'rules'>): Pillars {
  if (timestamp >= MODERN_START_TS) {
    const term = resolveBaziTermTimestamp(timestamp, rules.solarTermMode);
    const actual = getDivinationTime(new Date(term)).ganzhi;
    const year = resolveBaziYearGanZhi(term, actual.year, rules.yearBoundary);
    if (term === timestamp && longitude === undefined && rules.ziHourMode !== 'split-zi') return { ...actual, year };
    const effective = longitude === undefined ? timestamp : trueSolarTime(new Date(timestamp), longitude).effectiveTimestamp;
    const wall = getCivilDateTimeAtFixedOffset(new Date(effective), 8);
    const apparent = resolveBaziDayHour(wall, rules);
    return { year, month: actual.month, day: apparent.day, hour: apparent.hour };
  }
  const { year, month } = historicalReverseYearMonth(timestamp, rules);
  const effective = longitude !== undefined ? trueSolarTime(new Date(timestamp), longitude).effectiveTimestamp : timestamp;
  // 年月已按混合历表确定。日时只读连续瞬时投影，不把儒略历标签当作 ISO 输入。
  const wall = getCivilDateTimeAtFixedOffset(new Date(effective), BEIJING_TIMEZONE_HOURS);
  return { year, month, ...resolveBaziDayHour(wall, rules) };
}
function matches(timestamp: number, source: Source) {
  const actual = pillarsAt(timestamp, source);
  return keys.every((key) => actual[key] === source.pillars[key]);
}
function boundaryReason(timestamp: number, source: Source) {
  const before = pillarsAt(timestamp - 1000, source), after = pillarsAt(timestamp, source);
  if (before.year !== after.year && source.rules?.yearBoundary === 'lunar-new-year') return '正月初一年界';
  if (before.year !== after.year && source.rules?.yearBoundary === 'dongzhi') return '冬至年界';
  return before.year !== after.year || before.month !== after.month ? '节气交接' : before.day !== after.day ? '子时换日' : '时辰交接';
}
function invertTrueSolarBoundary(targetEffectiveMs: number, longitude: number): number {
  // 经度只用于给搜索定位；须实际夹住真太阳钟表上的目标刻度。
  const roughShift = Math.round(shiftUtcTimestampByTimezone(0, longitude / 15 - BEIJING_TIMEZONE_HOURS));
  const center = Math.round((targetEffectiveMs - roughShift) / 1000) * 1000;
  const apparent = (at: number) => trueSolarTime(new Date(at), longitude).effectiveTimestamp;
  let radius = HOUR;
  while (!(apparent(center - radius) < targetEffectiveMs && apparent(center + radius) >= targetEffectiveMs)) {
    if (radius >= 2 * DAY) throw inputError('无法定位真太阳时时辰边界，请核对经度与年代。', 'longitude');
    radius = Math.min(radius * 2, 2 * DAY);
  }
  let left = center - radius, right = center + radius;
  while (right - left > 1000) {
    const mid = left + Math.floor((right - left) / 2000) * 1000;
    if (apparent(mid) < targetEffectiveMs) left = mid;
    else right = mid;
  }
  return right;
}
function chinaDstAnnotation(startTimestamp: number, endTimestamp: number) {
  const local = getCivilDateTimeAtFixedOffset(new Date(startTimestamp), 8);
  const range = chinaDstTransitions.get(local.year);
  if (!range) return undefined;
  const { start: dstStartUtc, end: dstEndUtc } = range;
  const inDst = startTimestamp < dstEndUtc && endTimestamp > dstStartUtc;
  // 两个不同的 UTC 小时均对应回拨日 01:00–02:00 的同一钟表读数。
  const overlapsFallbackHour = startTimestamp < dstEndUtc + HOUR && endTimestamp > dstEndUtc - HOUR;
  if (!inDst) {
    if (!overlapsFallbackHour) return { inDst: false as const };
    const fallbackStart = `${formatCivilDateTime(getCivilDateTimeAtFixedOffset(new Date(Math.max(startTimestamp, dstEndUtc)), 8))}+08:00`;
    const fallbackEnd = `${formatCivilDateTime(getCivilDateTimeAtFixedOffset(new Date(Math.min(endTimestamp, dstEndUtc + HOUR)), 8))}+08:00`;
    return {
      inDst: false as const,
      ambiguousFallback: true as const,
      note: `包含 1986–1991 中国夏令时结束回拨重复时段（${fallbackStart} 至 ${fallbackEnd} 的钟表读数与前一小时夏令时 +09:00 重复，须核对是否已回拨）。`,
    };
  }
  const clippedStart = Math.max(startTimestamp, dstStartUtc);
  const clippedEnd = Math.min(endTimestamp, dstEndUtc);
  const dstWallStart = `${formatCivilDateTime(getCivilDateTimeAtFixedOffset(new Date(clippedStart), 9))}+09:00`;
  const dstWallEnd = `${formatCivilDateTime(getCivilDateTimeAtFixedOffset(new Date(clippedEnd), 9))}+09:00`;
  return {
    inDst: true as const,
    partial: clippedStart > startTimestamp || clippedEnd < endTimestamp,
    ...(overlapsFallbackHour ? { ambiguousFallback: true as const } : {}),
    dstWallStart,
    dstWallEnd,
    note: (clippedStart > startTimestamp || clippedEnd < endTimestamp
      ? `部分区间处于 1986–1991 中国夏令时期间；重叠段当时拨快 1 小时的夏令时钟表记录对应 ${dstWallStart} 至 ${dstWallEnd}（未重叠段仍为 +08:00）。`
      : `处于 1986–1991 中国夏令时期间；当时拨快 1 小时的夏令时钟表记录对应 ${dstWallStart} 至 ${dstWallEnd}。`)
      + (overlapsFallbackHour ? '含回拨前的重复钟表时段，须核对所记时间在回拨前还是回拨后。' : ''),
  };
}

export function searchBaziDates(source: Source) {
  if (!Number.isInteger(source.startYear) || !Number.isInteger(source.endYear) || source.startYear < 1 || source.endYear > 2100 || source.startYear > source.endYear) throw inputError('查询年份须在 1 至 2100 之间，且起始年不晚于结束年。');
  if (source.longitude !== undefined && (!Number.isFinite(source.longitude) || source.longitude < -180 || source.longitude > 180)) throw inputError('经度须在 -180 至 180 度之间。');
  const { rules } = source;
  if (rules?.ziHourMode !== undefined && !['23:00', 'split-zi'].includes(rules.ziHourMode)) throw inputError('未知子时换日口径。');
  if (rules?.nightZiStemMode !== undefined && !['next-day', 'current-day'].includes(rules.nightZiStemMode)) throw inputError('未知晚子时起时干口径。');
  const { yearIndex, yearOffset, dayIndex, monthIndex, windows } = validatePillars(source.pillars, rules ?? {});
  const { yearBoundary, solarTermMode, ziHourMode, nightZiStemMode } = resolveBaziRules(rules);
  const dayChange = rules?.ziHourMode === 'split-zi'
    ? `分早晚子时、零点换日，晚子按${rules.nightZiStemMode === 'current-day' ? '当日' : '次日'}日干起时`
    : '23点换日';
  const rangeStart = yearStartTimestamp(source.startYear), rangeEnd = yearStartTimestamp(source.endYear + 1);
  const candidates: Array<{ start: string; end: string; startTimestamp: number; endTimestamp: number; endExclusive: true;
    startBoundary: string; endBoundary: string;
    chinaDst?: ReturnType<typeof chinaDstAnnotation>;
    calendarLabels?: { start: 'julian' | 'gregorian'; end: 'julian' | 'gregorian' };
    transferLimitation?: string;
    birthRange?: { start: string; end: string; timezone: 8; timeStandard?: 'true-solar'; longitude?: number; pillars?: Pillars; rules: ZiHourRules } }> = [];
  // 目标年柱每 60 年重复；每个目标节气月只需检查对应日柱的日期。
  const firstYear = source.startYear - 1, firstIndex = getSixtyCycleIndex(getYearSixtyCycle(firstYear));
  for (let year = firstYear + (yearIndex - firstIndex + 60) % 60; year <= source.endYear; year += 60) {
    const window = reverseMonthWindow(year, yearOffset, monthIndex, rules ?? {});
    const from = Math.max(window.start, rangeStart), to = Math.min(window.end, rangeEnd);
    if (from >= to) continue;
    const firstDay = baziChinaCivilMidnight(from) - DAY;
    const firstIndex = getSixtyCycleIndex(civilDayGanZhi(getCivilDateTimeAtFixedOffset(new Date(firstDay), BEIJING_TIMEZONE_HOURS)));
    for (let day = firstDay + ((dayIndex - firstIndex + 60) % 60) * DAY; day < to + DAY; day += 60 * DAY) {
      for (const [fromHour, toHour] of windows) {
        const nominalHourStart = day + fromHour! * HOUR;
        const nominalHourEnd = day + toHour! * HOUR;
        const hourStart = source.longitude !== undefined ? invertTrueSolarBoundary(nominalHourStart, source.longitude) : nominalHourStart;
        const hourEnd = source.longitude !== undefined ? invertTrueSolarBoundary(nominalHourEnd, source.longitude) : nominalHourEnd;
        const startTimestamp = Math.max(from, hourStart), endTimestamp = Math.min(to, hourEnd);
        if (startTimestamp >= endTimestamp) continue;
        if (!isBaziBirthRangeDuration(endTimestamp - startTimestamp, source.longitude === undefined ? 'civil' : 'true-solar')) throw new Error('反推出生范围超过正排支持的时长。');
        if (!matches(startTimestamp, source) || !matches(endTimestamp - 1000, source)) throw new Error('反推候选的边界与正向排盘不一致。');
        const start = beijing(startTimestamp), end = beijing(endTimestamp);
        const chinaDst = source.applyChinaDst ? chinaDstAnnotation(startTimestamp, endTimestamp) : undefined;
        // 半开范围的上限看最后一个有效秒，2101-01-01 零点作为排除端点仍可转排。
        const canTransfer = startTimestamp >= MODERN_START_TS && endTimestamp <= yearStartTimestamp(2101)
          && parseIsoTimestamp(start) === startTimestamp && parseIsoTimestamp(end) === endTimestamp;
        candidates.push({ start, end, startTimestamp, endTimestamp, endExclusive: true,
          startBoundary: startTimestamp === rangeStart ? '查询范围开始' : boundaryReason(startTimestamp, source),
          endBoundary: endTimestamp === rangeEnd ? '查询范围结束' : boundaryReason(endTimestamp, source),
          ...(chinaDst ? { chinaDst } : {}),
          ...(canTransfer ? {
            birthRange: {
              start, end, timezone: 8,
              ...(source.longitude !== undefined
                ? { timeStandard: 'true-solar' as const, longitude: source.longitude }
                : { pillars: { ...source.pillars } }),
              rules: { yearBoundary, solarTermMode, ziHourMode, nightZiStemMode },
            },
          } : {
            calendarLabels: {
              start: isPreGregorianReformUtc(startTimestamp) ? 'julian' : 'gregorian',
              end: isPreGregorianReformUtc(endTimestamp) ? 'julian' : 'gregorian',
            },
            transferLimitation: '候选出生秒超出公历 1900–2100 年正排范围或历史历法标签与 ISO 瞬时不同，不可直接转排。',
          }) });
      }
    }
  }
  candidates.sort((a, b) => a.startTimestamp - b.startTimestamp);
  const inputRecord = {
    pillars: { ...source.pillars },
    ...(rules ? { rules } : {}),
    startYear: source.startYear,
    endYear: source.endYear,
    ...(source.longitude !== undefined ? { longitude: source.longitude } : {}),
    ...(source.applyChinaDst !== undefined ? { applyChinaDst: source.applyChinaDst } : {}),
  };
  const policy = {
    timezone: '标准北京时间 UTC+8',
    month: rules?.solarTermMode === 'civil-day' ? '节气月（交节日零时切换）' : '节气月',
    ...(rules?.yearBoundary && rules.yearBoundary !== 'lichun'
      ? { year: `${rules.yearBoundary === 'dongzhi' ? '冬至' : '正月初一'}换年，月干仍以立春年干起寅` } : {}),
    dayChange,
    interval: '起点含、终点不含',
    ...(source.longitude !== undefined ? { timeStandard: `真太阳时（经度 ${source.longitude}°）` } : {}),
    ...(source.applyChinaDst ? { chinaDst: '已标注 1986–1991 中国历史夏令时钟表范围' } : {}),
  };
  const limitation = source.longitude !== undefined
    ? '候选已按所给经度的真太阳时换算为标准北京时间（UTC+8）范围，不代表已经确定具体出生秒。'
    : source.applyChinaDst
      ? '候选按标准北京时间（UTC+8）列出时间范围并另附 1986–1991 中国历史夏令时钟表标注，不代表已经确定实际出生时间；不使用真太阳时。'
      : '候选只是满足四柱的时间范围，不代表已经确定实际出生时间；不使用地方历史夏令时或真太阳时。';
  return { input: inputRecord, candidates, candidateCount: candidates.length, policy, limitation };
}
type Data = ReturnType<typeof searchBaziDates>;
function render(data: Data, question: string) {
  const pillarFacts = buildPillarFacts(data.input.pillars);
  const natalFacts = buildNatalFacts(pillarFacts);
  const pillarLines = keys.map((key) => {
    const p = pillarFacts[key];
    return `${labels[key]}：${p.ganZhi}（${p.tenGod}）；藏干 ${p.hiddenStems.map((x) => `${x.stem}${x.tenGod}`).join('、')}；纳音 ${p.naYin}；旬空 ${p.voidBranches.join('、')}；十二长生 ${p.lifeStage}`;
  }).join('\n');
  const sameStemGroups = new Map<string, Set<(typeof keys)[number]>>();
  const relationParts: string[] = [];
  for (const r of natalFacts.relations) {
    if (r.kind === 'sameStem') {
      const stem = r.values[0] ?? '';
      const set = sameStemGroups.get(stem) ?? new Set<(typeof keys)[number]>();
      for (const pos of r.positions) set.add(pos);
      sameStemGroups.set(stem, set);
      continue;
    }
    relationParts.push(`${r.positions.map((pos) => labels[pos]).join('、')}${r.values.join('')}：${r.name}${r.element ? `（${r.element}）` : ''}`);
  }
  for (const [stem, posSet] of sameStemGroups) {
    const ordered = keys.filter((k) => posSet.has(k));
    relationParts.push(`${ordered.map((pos) => labels[pos]).join('、')}${stem}：天干同干`);
  }
  const relationLine = relationParts.join('；') || '未见明显干支合冲刑害';
  const digestLines = digestBaziReverse(data as unknown as DigestRecord);
  const isZiHour = getSixtyCycleIndex(data.input.pillars.hour) % 12 === 0;
  const ziNote = isZiHour && data.input.rules?.ziHourMode !== 'split-zi'
    ? (() => {
        try {
          const alt = searchBaziDates({
            ...data.input,
            rules: { ...data.input.rules, ziHourMode: 'split-zi' },
          });
          const altSummary = alt.candidates.length
            ? `同柱按早晚子分日（00:00 换日）得 ${alt.candidates.length} 段：${formatCappedList(alt.candidates, 2, {
                sep: '；',
                unit: '段',
                render: (item) => `${item.start.slice(0, 16).replace('T', ' ')}–${item.end.slice(11, 16)}`,
              })}`
            : '同柱按早晚子分日（00:00 换日）无匹配段（须改取次日日柱再查）';
          return `（当前按 23:00 换日；${altSummary}。）`;
        } catch {
          return '（当前按 23:00 换日口径；晚子 23:00–24:00 属五鼠遁口径冲突，按 00:00 换日须改核次日日柱。）';
        }
      })()
    : '';
  const yearSpan = data.input.startYear === data.input.endYear ? `${data.input.startYear}年` : `${data.input.startYear}–${data.input.endYear}年`;
  const cluesBlock = buildBaziReverseCluesBlock(data, question, pillarFacts);
  const text = [`【四柱反推】\n四柱：${keys.map((key) => data.input.pillars[key]).join(' ')}；年份 ${yearSpan}；北京时间 UTC+8，${data.policy.year ? `${data.policy.year}，` : ''}${data.policy.month}，${data.policy.dayChange}${data.input.longitude !== undefined ? `，经度 ${data.input.longitude}° 真太阳时` : ''}${data.input.applyChinaDst ? '（含中国历史夏令时标注）' : ''}。${ziNote}`,
    digestLines.length ? `【局势要点】\n${digestLines.join('\n')}` : '',
    `【四柱盘面结构】\n${pillarLines}\n原局干支关系：${relationLine}。`,
    `【候选范围】\n${data.candidates.length ? `共 ${data.candidates.length} 段（东八区，起点含、终点不含）：\n${data.candidates.map((item, index) => {
      const dstNote = item.chinaDst?.inDst
        ? `\n夏令时民用钟表：${item.chinaDst.dstWallStart} 至 ${item.chinaDst.dstWallEnd}（${item.chinaDst.note}）`
        : item.chinaDst && 'ambiguousFallback' in item.chinaDst && item.chinaDst.ambiguousFallback
          ? `\n夏令时回拨提示：${item.chinaDst.note}`
          : '';
      const transferNote = item.birthRange ? `（重排沿用 ${data.policy.dayChange}）` : `（${item.transferLimitation}）`;
      return `${index + 1}. ${item.start.replace('T', ' ')} 至 ${item.end.replace('T', ' ')}（边界：${item.startBoundary} ～ ${item.endBoundary}）${transferNote}${dstNote}`;
    }).join('\n')}` : '所查年份没有符合四柱的候选。'}`,
    cluesBlock,
    `【问题】\n${question}`].filter(Boolean).join('\n\n');
  return { text };
}
export function buildBaziReversePromptMeta(data: Data): PromptMeta {
  return {
    uncertainTime: data.candidates.length >= 2,
    hasTiming: false,
    isPaginated: false,
    hasExactCrossBalance: false,
  };
}

export function baziReverse(input: Input) {
  const data = searchBaziDates(input), question = input.question?.trim() || '请列出符合四柱的候选时间范围。';
  return { data, summary: { title: '四柱反推', lines: [`${data.candidateCount} 个候选范围`] }, prompt: render(data, question), promptMeta: buildBaziReversePromptMeta(data) };
}
export function promptForBaziReverse(data: unknown, source: Source, question: string) {
  const expected = searchBaziDates(source);
  assertSavedSnapshotMatch(data, expected, '四柱反推结果与输入或候选边界口径不一致，请重新排盘。');
  return { ...render(expected, question), promptMeta: buildBaziReversePromptMeta(expected) };
}
