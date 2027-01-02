import type { FortuneScope } from '../../router-model/fortune-scope';
import { getSolarTermBoundaries } from '../calendar';
import {
  createUtcTimestamp,
  civilBirthdayInYear,
  getCivilDateTimeAtFixedOffset,
  getUtcDateParts,
} from '../shared/civil-time';
import type { ZiweiExactData } from '../ziwei';
import { locateScopeMutagens } from '../ziwei-flying';
import { solarToLunarInfo } from './calendar';
import { readZiweiHoroscope, restoreZiweiFlowChart } from './horoscope-sampler';
import { formatZiweiWindow } from './window';
import { flowSpans, lunarYearWallStart } from './flow-spans';

const lunarMonthStarts = new Map<string, readonly number[]>();

export function getLunarMonthStarts(civilStart: number, civilEnd: number, splitLeapMonth: boolean) {
  const key = `${civilStart}:${civilEnd}:${splitLeapMonth}`;
  const cached = lunarMonthStarts.get(key);
  if (cached) return cached;
  const dayMs = 86_400_000;
  const starts: number[] = [];
  // A local boundary can fall outside its civil day after offset or clock correction.
  for (let day = civilStart - 2 * dayMs; day <= civilEnd + 2 * dayMs; day += dayMs) {
    const date = getUtcDateParts(new Date(day));
    if (date.year < 1 || date.year > 2500) continue;
    const lunar = solarToLunarInfo(date);
    if (lunar.lunarDay === 1 || (splitLeapMonth && lunar.isLeap && lunar.lunarDay === 16)) starts.push(day);
  }
  if (lunarMonthStarts.size >= 64) lunarMonthStarts.delete(lunarMonthStarts.keys().next().value!);
  lunarMonthStarts.set(key, starts);
  return starts;
}

export async function formatRequestedFlowMonths(
  data: ZiweiExactData,
  months: FortuneScope['months'],
  refTs?: number,
  options?: { validFrom?: number; prepared?: ReturnType<typeof restoreZiweiFlowChart> } & Pick<FortuneScope, 'springFestival' | 'calendarPeriods'>,
) {
  if (!months.length) return '';
  const restored = options?.prepared ?? restoreZiweiFlowChart(data);
  if (!restored) return '';
  const { rules } = data.basis;
  const { chart, clock, birthTimestamp } = restored;
  const birthCivilDate = (await clock.read(birthTimestamp, false)).wall;
  const tzAt = clock.readCivilOffset;
  const starIdxByName = new Map<string, number>();
  for (const pal of data.natal.palaces) {
    for (const s of [...pal.majorStars, ...pal.minorStars]) starIdxByName.set(s.name, pal.index);
  }
  // 春节按排盘钟表正月初一起点裁界。晚子进日与真太阳时可能令该瞬时落在民用相邻月。
  const festival = options?.springFestival;
  const effectiveMonths = [...months];
  let limits: ReturnType<typeof flowSpans> | undefined;
  if (options?.calendarPeriods) {
    // 题中农历已换算成公历日期。以民用首日、末日次日零时为界，不能套真太阳钟或提前到晚子时。
    limits = (await Promise.all(options.calendarPeriods.ranges.map(async ({ start, end }) => flowSpans(
      await clock.thresholds(createUtcTimestamp(start.year, start.month - 1, start.day), false),
      await clock.thresholds(createUtcTimestamp(end.year, end.month - 1, end.day + 1), false),
    )))).flat();
  } else if (festival && festival.side !== 'around') {
    const boundaries = await clock.thresholds(lunarYearWallStart(festival.year, rules.dayDivide), true);
    limits = festival.side === 'before' ? flowSpans(-Infinity, boundaries) : flowSpans(boundaries, Infinity);
    if (!festival.explicitMonths) for (const boundary of boundaries) {
      const { year, month } = getCivilDateTimeAtFixedOffset(new Date(boundary), tzAt(boundary));
      if (!effectiveMonths.some(m => m.year === year && m.month === month)) effectiveMonths.push({ year, month });
    }
  }
  const monthSpans = (await Promise.all(effectiveMonths.map(async ({ year, month }) => {
    const civilStart = createUtcTimestamp(year, month - 1, 1);
    const civilEnd = createUtcTimestamp(year, month, 1);
    const intervals = flowSpans(await clock.thresholds(civilStart, false), await clock.thresholds(civilEnd, false));
    return intervals.flatMap(interval => (limits ?? [interval]).flatMap(limit => {
      const start = Math.max(options?.validFrom ?? birthTimestamp, birthTimestamp, interval.startTimestamp, limit.startTimestamp);
      const end = Math.min(interval.endTimestamp, limit.endTimestamp);
      return start < end ? [{ year, month, civilStart, civilEnd, start, end }] : [];
    }));
  }))).flat().sort((a, b) => a.start - b.start);
  const rows = await Promise.all(monthSpans.map(async ({ year, month, civilStart, civilEnd, start, end }) => {
    const cuts = [start];
    const addCuts = async (wall: number, chartClock: boolean) => {
      for (const boundary of await clock.thresholds(wall, chartClock)) {
        if (start < boundary && boundary < end && !cuts.includes(boundary)) cuts.push(boundary);
      }
    };
    if (rules.horoscopeDivide === 'exact') {
      for (let next = getSolarTermBoundaries(start, 'jie').next?.utcTimestamp; next !== undefined && next < end;
        next = getSolarTermBoundaries(next, 'jie').next?.utcTimestamp) cuts.push(next);
      if (rules.ageDivide !== 'birthday') {
        for (let day = civilStart - 2 * 86_400_000; day <= civilEnd + 2 * 86_400_000; day += 86_400_000) {
          const d = getUtcDateParts(new Date(day));
          if (d.year < 1 || d.year > 2500) continue;
          const lunar = solarToLunarInfo(d);
          if (!lunar.isLeap && lunar.lunarMonth === 1 && lunar.lunarDay === 1) {
            await addCuts(day - (rules.dayDivide === 'forward' ? 3_600_000 : 0), true);
          }
        }
      }
    } else {
      for (const day of getLunarMonthStarts(civilStart, civilEnd, rules.leapMonthMode === 'split-15')) {
        await addCuts(day - (rules.dayDivide === 'forward' ? 3_600_000 : 0), true);
      }
    }
    if (rules.ageDivide === 'birthday') {
      const { month: bMonth, day: bDay } = civilBirthdayInYear(birthCivilDate, year);
      if (bMonth === month) {
        const bdayUtc = createUtcTimestamp(year, bMonth - 1, bDay);
        await addCuts(bdayUtc, false);
      }
    }
    cuts.sort((left, right) => left - right);
    cuts.push(end);
    return Promise.all(cuts.slice(0, -1).map(async (timestamp, i) => {
      const { horoscope: { decadal, yearly, monthly } } = await readZiweiHoroscope(chart, clock, timestamp, birthCivilDate);
      const decLabel = decadal.kind === 'childhood' ? '童限' : '大限';
      const decShort = decadal.kind === 'childhood' ? '童' : '大';
      const monthlyMutagens = locateScopeMutagens(data.natal.palaces, monthly);
      const monthlyMutagenBase = monthlyMutagens.map((item) => {
        const dRole = decadal.palaceNames[item.targetIndex];
        const yRole = yearly.palaceNames[item.targetIndex];
        const overlayRole = (item.mutagen === '禄' || item.mutagen === '忌') && dRole && yRole
          ? `（${decShort}${dRole}/流${yRole}）`
          : '';
        return `化${item.mutagen}${item.star}→本命${item.natalPalace}（${item.targetBranch}），流月${item.scopePalace}${overlayRole}`;
      }).join('；');
      const mJi = monthlyMutagens.find((x) => x.mutagen === '忌');
      const mLu = monthlyMutagens.find((x) => x.mutagen === '禄');
      const mEvents: string[] = [];
      for (const [label, layer] of [['流年', yearly], [decLabel, decadal]] as const) {
        if (mJi && layer.mutagen[0] === mJi.star) {
          mEvents.push(`⚠️流月${mJi.star}忌×${label}${mJi.star}禄交战@${mJi.natalPalace}${mJi.targetBranch}`);
        }
        if (mLu && layer.mutagen[3] === mLu.star) {
          mEvents.push(`⚠️流月${mLu.star}禄×${label}${mLu.star}忌交战@${mLu.natalPalace}${mLu.targetBranch}`);
        }
      }
      if (mJi) {
        const stackSources: string[] = [];
        const targetPal = data.natal.palaces[mJi.targetIndex];
        const oppPal = data.natal.palaces[(mJi.targetIndex + 6) % 12];
        const hitsTargetLine = (idx?: number) => idx !== undefined && (idx === mJi.targetIndex || idx === (mJi.targetIndex + 6) % 12);
        if (targetPal && [...targetPal.majorStars, ...targetPal.minorStars].some((s) => s.mutagen === '忌')) {
          stackSources.push('生年同宫');
        } else if (oppPal && [...oppPal.majorStars, ...oppPal.minorStars].some((s) => s.mutagen === '忌')) {
          stackSources.push('生年对冲');
        }
        const dJiIdx = decadal.mutagen[3] ? starIdxByName.get(decadal.mutagen[3]) : undefined;
        if (hitsTargetLine(dJiIdx)) stackSources.push(`${decLabel}${decadal.mutagen[3]}`);
        const yJiIdx = yearly.mutagen[3] ? starIdxByName.get(yearly.mutagen[3]) : undefined;
        if (hitsTargetLine(yJiIdx)) stackSources.push(`流年${yearly.mutagen[3]}`);
        if (stackSources.length) {
          mEvents.push(`⚠️流月${mJi.star}忌叠${stackSources.join('/')}忌@${mJi.natalPalace}${mJi.targetBranch}`);
        }
      }
      const mutagenText = `${monthlyMutagenBase}${mEvents.length ? `；${mEvents.join('；')}` : ''}`;
      const monthlyGanZhi = monthly.calendarGanZhi ?? `${monthly.heavenlyStem}${monthly.earthlyBranch}`;
      return {
        year,
        month,
        start: timestamp,
        end: cuts[i + 1]!,
        monthLabel: monthly.monthLabel,
        ganZhi: monthlyGanZhi,
        natalPalaceName: `${data.natal.palaces[monthly.index].name}/${decShort}${decadal.palaceNames[monthly.index] ?? ''}/流${yearly.palaceNames[monthly.index] ?? ''}`,
        mutagenText,
        mergeKey: `${monthly.monthLabel}|${monthlyGanZhi}|${monthly.index}|${decadal.kind}|${decadal.index}|${yearly.index}|${mutagenText}`,
      };
    }));
  }));
  const merged: Array<(typeof rows)[number][number] & { endYear: number; endMonth: number }> = [];
  for (const item of rows.flat()) {
    const prev = merged.at(-1);
    if (prev && prev.mergeKey === item.mergeKey && prev.end === item.start) {
      prev.end = item.end;
      prev.endYear = item.year;
      prev.endMonth = item.month;
      continue;
    }
    merged.push({ ...item, endYear: item.year, endMonth: item.month });
  }
  const refCutoff = Number.isFinite(refTs) ? refTs! : NaN;
  // 月窗已由题目筛选，参考时刻只标当前段，不能在跨过去与未来的比较中再丢弃过去的月份。
  if (!merged.length) return '';
  const firstStartCivil = getCivilDateTimeAtFixedOffset(new Date(merged[0]!.start), tzAt(merged[0]!.start));
  const clippedAtCivilMonthStart = firstStartCivil.day === 1
    && firstStartCivil.hour === 0
    && firstStartCivil.minute === 0 && firstStartCivil.second === 0;
  const monthRuleNote = rules.horoscopeDivide === 'exact'
    ? '（口径：节气月界·依流年干五虎遁取月建干起流月四化，非流月命宫落宫宫干）'
    : `（口径：农历初一换月界${clippedAtCivilMonthStart ? '，首段按公历月初截取' : ''}；依流年干五虎遁取农历月建干起流月四化，非流月命宫落宫宫干，宫干飞化另计）`;
  return `${monthRuleNote}\n${merged.map((item) => {
    const span = formatZiweiWindow(item.start, item.end, tzAt);
    const solarLabel = item.year === item.endYear && item.month === item.endMonth
      ? `公历${item.year}/${item.month}月`
      : item.year === item.endYear
        ? `公历${item.year}/${item.month}–${item.endMonth}月`
        : `公历${item.year}/${item.month}–${item.endYear}/${item.endMonth}月`;
    const curTag = Number.isFinite(refCutoff) && item.start <= refCutoff && refCutoff < item.end ? '〔当前流月〕' : '';
    return `${solarLabel}（${span}）${item.monthLabel}${item.ganZhi}${curTag}，流月命宫叠本命${item.natalPalaceName}；${item.mutagenText}`;
  }).join('\n')}`;
}
