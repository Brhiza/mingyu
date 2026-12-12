import type { inferFortuneScope } from '../../router-model/fortune-scope';
import { getSolarTermBoundaries } from '../calendar';
import {
  createUtcTimestamp,
  daysInGregorianMonth,
  getCivilDateTimeAtFixedOffset,
  getHistoricalTimezoneOffsetAt,
  getUtcDateParts,
  parseIsoTimestamp,
} from '../shared/civil-time';
import type { ZiweiExactData } from '../ziwei';
import { locateScopeMutagens } from '../ziwei-flying';
import { solarToLunarInfo } from './calendar';
import { buildZiweiHoroscope } from './chart';
import { createZiweiFlowClock, readNatalAstrolabe, timeIndex } from './horoscope-range';

const lunarMonthStarts = new Map<string, readonly number[]>();

function getLunarMonthStarts(civilStart: number, civilEnd: number, splitLeapMonth: boolean) {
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
  months: ReturnType<typeof inferFortuneScope>['months'],
  refTs?: number,
  options?: { preserveWholeRefMonth?: boolean },
) {
  if (!months.length) return '';
  const { birth, gender } = data.input;
  const { rules, effectiveDate, effectiveTimeIndex, timezone, utcDateTime } = data.basis;
  const birthTimestamp = parseIsoTimestamp(utcDateTime);
  // At this point a candidate, if any, has already been pinned to its exact sample.
  if (birth.clock.kind !== 'exact') return '';
  const clock = createZiweiFlowClock({ ...birth, ...birth.clock }, timezone);
  const chart = readNatalAstrolabe(effectiveDate, effectiveTimeIndex, gender, rules, birthTimestamp);
  const birthCivilDate = (await clock.read(birthTimestamp, false)).wall;
  const tzAt = (ms: number) => (birth.timeZoneId ? getHistoricalTimezoneOffsetAt(new Date(ms), birth.timeZoneId) : timezone);
  const lastMonth = months.at(-1);
  const extendFromDec = Boolean(
    lastMonth
    && lastMonth.month === 12
    && !months.some((m) => m.year === lastMonth.year + 1 && m.month === 1),
  );
  const extendFromJan = Boolean(
    lastMonth
    && lastMonth.month === 1
    && solarToLunarInfo({ year: lastMonth.year, month: 1, day: 31 }).lunarMonth === 12
    && !months.some((m) => m.year === lastMonth.year && m.month === 2),
  );
  const lnyTargetYear = extendFromDec && lastMonth ? lastMonth.year + 1 : extendFromJan && lastMonth ? lastMonth.year : null;
  let effectiveMonths = months;
  if (extendFromDec && lastMonth) {
    const decEndLunar = solarToLunarInfo({ year: lastMonth.year, month: 12, day: 31 });
    if (decEndLunar.lunarMonth >= 11) {
      effectiveMonths = [...months, { year: lastMonth.year + 1, month: 1 }, { year: lastMonth.year + 1, month: 2 }];
    }
  } else if (extendFromJan && lastMonth) {
    effectiveMonths = [...months, { year: lastMonth.year, month: 2 }];
  }
  const rows = await Promise.all(effectiveMonths.map(async ({ year, month }) => {
    const civilStart = createUtcTimestamp(year, month - 1, 1);
    let civilEnd = createUtcTimestamp(year, month, 1);
    let stopAtLunarNewYear = false;
    if (lnyTargetYear !== null && year === lnyTargetYear && (month === 1 || month === 2)) {
      const janEnd = createUtcTimestamp(year, month, 1);
      let lnyDay: number | null = null;
      for (let day = civilStart; day < janEnd; day += 86_400_000) {
        const d = getUtcDateParts(new Date(day));
        if (d.year < 1 || d.year > 2500) continue;
        const lunar = solarToLunarInfo(d);
        if (!lunar.isLeap && lunar.lunarMonth === 1 && lunar.lunarDay === 1) {
          lnyDay = day;
          break;
        }
      }
      if (lnyDay !== null) {
        if (lnyDay <= civilStart) return [];
        civilEnd = lnyDay;
        stopAtLunarNewYear = true;
      } else {
        const firstLunar = solarToLunarInfo(getUtcDateParts(new Date(civilStart)));
        if (!firstLunar.isLeap && firstLunar.lunarMonth === 1) return [];
      }
    }
    const start = Math.max(birthTimestamp, await clock.boundary(civilStart, false));
    const end = await clock.boundary(civilEnd - (stopAtLunarNewYear && rules.dayDivide === 'forward' ? 3_600_000 : 0), stopAtLunarNewYear);
    if (start >= end) return [];
    const cuts = [start];
    if (rules.horoscopeDivide === 'exact') {
      for (let next = getSolarTermBoundaries(start, 'jie').next?.utcTimestamp; next !== undefined && next < end;
        next = getSolarTermBoundaries(next, 'jie').next?.utcTimestamp) cuts.push(next);
      if (rules.ageDivide !== 'birthday') {
        for (let day = civilStart - 2 * 86_400_000; day <= civilEnd + 2 * 86_400_000; day += 86_400_000) {
          const d = getUtcDateParts(new Date(day));
          if (d.year < 1 || d.year > 2500) continue;
          const lunar = solarToLunarInfo(d);
          if (!lunar.isLeap && lunar.lunarMonth === 1 && lunar.lunarDay === 1) {
            const boundary = await clock.boundary(day - (rules.dayDivide === 'forward' ? 3_600_000 : 0), true);
            if (start < boundary && boundary < end && !cuts.includes(boundary)) cuts.push(boundary);
          }
        }
      }
    } else {
      for (const day of getLunarMonthStarts(civilStart, civilEnd, rules.leapMonthMode === 'split-15')) {
        const boundary = await clock.boundary(day - (rules.dayDivide === 'forward' ? 3_600_000 : 0), true);
        if (start < boundary && boundary < end) cuts.push(boundary);
      }
    }
    if (rules.ageDivide === 'birthday') {
      const bMonth = birthCivilDate.month === 2 && birthCivilDate.day === 29 && daysInGregorianMonth(year, 2) !== 29 ? 3 : birthCivilDate.month;
      const bDay = birthCivilDate.month === 2 && birthCivilDate.day === 29 && daysInGregorianMonth(year, 2) !== 29 ? 1 : birthCivilDate.day;
      if (bMonth === month) {
        const bdayUtc = createUtcTimestamp(year, bMonth - 1, bDay);
        const boundary = await clock.boundary(bdayUtc, false);
        if (start < boundary && boundary < end && !cuts.includes(boundary)) cuts.push(boundary);
      }
    }
    cuts.sort((left, right) => left - right);
    cuts.push(end);
    return Promise.all(cuts.slice(0, -1).map(async (timestamp, i) => {
      const [{ wall }, { wall: referenceCivilDate }] = await Promise.all([clock.read(timestamp, true), clock.read(timestamp, false)]);
      const { decadal, yearly, monthly } = buildZiweiHoroscope(chart, wall, timeIndex(wall.hour), {
        solarTermTimestamp: timestamp,
        birthCivilDate,
        referenceCivilDate,
      });
      const decLabel = decadal.kind === 'childhood' ? '童限' : '大限';
      const decShort = decadal.kind === 'childhood' ? '童' : '大';
      const startCivil = getCivilDateTimeAtFixedOffset(new Date(timestamp), tzAt(timestamp));
      const endCivil = getCivilDateTimeAtFixedOffset(new Date(cuts[i + 1]!), tzAt(cuts[i + 1]!));
      const endInclusiveMidnight = endCivil.hour === 0 && endCivil.minute === 0 && endCivil.second === 0;
      const fmtLocal = (ms: number, refYear?: number, inclusiveMidnight = false) => {
        const targetMs = inclusiveMidnight ? ms - 1000 : ms;
        const c = getCivilDateTimeAtFixedOffset(new Date(targetMs), tzAt(targetMs));
        const mmdd = `${String(c.month).padStart(2, '0')}-${String(c.day).padStart(2, '0')}`;
        const datePart = refYear === c.year ? mmdd : `${c.year}-${mmdd}`;
        if (inclusiveMidnight) return datePart;
        return c.hour === 0 && c.minute === 0
          ? datePart
          : `${datePart} ${String(c.hour).padStart(2, '0')}:${String(c.minute).padStart(2, '0')}`;
      };
      const span = `${fmtLocal(timestamp)}–${fmtLocal(cuts[i + 1]!, startCivil.year, endInclusiveMidnight)}`;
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
      if (mJi && (yearly.mutagen[0] === mJi.star || decadal.mutagen[0] === mJi.star)) {
        mEvents.push(`⚠️流月${mJi.star}忌×${yearly.mutagen[0] === mJi.star ? '流年' : decLabel}${mJi.star}禄交战@${mJi.natalPalace}${mJi.targetBranch}`);
      }
      if (mLu && (yearly.mutagen[3] === mLu.star || decadal.mutagen[3] === mLu.star)) {
        mEvents.push(`⚠️流月${mLu.star}禄×${yearly.mutagen[3] === mLu.star ? '流年' : decLabel}${mLu.star}忌交战@${mLu.natalPalace}${mLu.targetBranch}`);
      }
      if (mJi) {
        const stackSources: string[] = [];
        const targetPal = data.natal.palaces[mJi.targetIndex];
        const oppPal = data.natal.palaces[(mJi.targetIndex + 6) % 12];
        const starIdxByName = new Map<string, number>();
        for (const pal of data.natal.palaces) {
          for (const s of [...pal.majorStars, ...pal.minorStars]) starIdxByName.set(s.name, pal.index);
        }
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
      return {
        year,
        month,
        start: timestamp,
        end: cuts[i + 1]!,
        startCivilYear: startCivil.year,
        endInclusiveMidnight,
        monthLabel: monthly.monthLabel,
        ganZhi: `${monthly.heavenlyStem}${monthly.earthlyBranch}`,
        natalPalaceName: `${data.natal.palaces[monthly.index].name}/${decShort}${decadal.palaceNames[monthly.index] ?? ''}/流${yearly.palaceNames[monthly.index] ?? ''}`,
        mutagenText,
        span,
        mergeKey: `${monthly.monthLabel}|${monthly.heavenlyStem}${monthly.earthlyBranch}|${monthly.index}|${mutagenText}`,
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
      prev.endInclusiveMidnight = item.endInclusiveMidnight;
      continue;
    }
    merged.push({ ...item, endYear: item.year, endMonth: item.month });
  }
  const fmtBound = (ms: number, refYear?: number, inclusiveMidnight = false) => {
    const targetMs = inclusiveMidnight ? ms - 1000 : ms;
    const c = getCivilDateTimeAtFixedOffset(new Date(targetMs), tzAt(targetMs));
    const mmdd = `${String(c.month).padStart(2, '0')}-${String(c.day).padStart(2, '0')}`;
    const datePart = refYear === c.year ? mmdd : `${c.year}-${mmdd}`;
    if (inclusiveMidnight) return datePart;
    return c.hour === 0 && c.minute === 0 ? datePart : `${datePart} ${String(c.hour).padStart(2, '0')}:${String(c.minute).padStart(2, '0')}`;
  };
  const refCutoff = Number.isFinite(refTs) ? refTs! : NaN;
  const activeCutoff = Number.isFinite(refCutoff)
    ? options?.preserveWholeRefMonth
      ? (() => {
          const rc = getCivilDateTimeAtFixedOffset(new Date(refCutoff), tzAt(refCutoff));
          return Date.UTC(rc.year, rc.month - 1, 1) - tzAt(refCutoff) * 3_600_000;
        })()
      : refCutoff
    : NaN;
  const hasCurrentOrFuture = Number.isFinite(activeCutoff) && merged.some((item) => item.end > activeCutoff);
  const visibleMerged = hasCurrentOrFuture
    ? merged.filter((item) => item.end > activeCutoff)
    : merged;
  if (!visibleMerged.length) return '';
  const firstStartCivil = getCivilDateTimeAtFixedOffset(new Date(visibleMerged[0]!.start), tzAt(visibleMerged[0]!.start));
  const clippedAtCivilMonthStart = hasCurrentOrFuture
    && visibleMerged[0]!.start === activeCutoff
    && firstStartCivil.day === 1
    && firstStartCivil.hour === 0
    && firstStartCivil.minute === 0;
  const monthRuleNote = rules.horoscopeDivide === 'exact'
    ? '（口径：节气月界·依流年干五虎遁取月建干起流月四化，非流月命宫落宫宫干）'
    : `（口径：农历初一换月界${clippedAtCivilMonthStart ? '，首段按公历月初截取' : ''}；依流年干五虎遁取农历月建干起流月四化，非流月命宫落宫宫干，宫干飞化另计）`;
  return `${monthRuleNote}\n${visibleMerged.map((item) => {
    const startCivil = getCivilDateTimeAtFixedOffset(new Date(item.start), tzAt(item.start));
    const span = item.year === item.endYear && item.month === item.endMonth
      ? item.span
      : `${fmtBound(item.start)}–${fmtBound(item.end, startCivil.year, item.endInclusiveMidnight)}`;
    const solarLabel = item.year === item.endYear && item.month === item.endMonth
      ? `公历${item.year}/${item.month}月`
      : item.year === item.endYear
        ? `公历${item.year}/${item.month}–${item.endMonth}月`
        : `公历${item.year}/${item.month}–${item.endYear}/${item.endMonth}月`;
    const curTag = Number.isFinite(refCutoff) && item.start <= refCutoff && refCutoff < item.end ? '〔当前流月〕' : '';
    return `${solarLabel}（${span}）${item.monthLabel}${item.ganZhi}${curTag}，流月命宫叠本命${item.natalPalaceName}；${item.mutagenText}`;
  }).join('\n')}`;
}
