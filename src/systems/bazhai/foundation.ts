import { inputError } from '../../core/domain-error-base';
import tables from './foundation-data.json';
import { createUtcTimestamp, shiftUtcTimestampByTimezone } from '../shared/civil-time';
import { birthTimezoneMinutes, civilShichenHours, resolveBirthCivilDay, resolveBirthClock } from '../birth-time';
import { mountainTrigram, trigrams } from '../compass';
import { getSolarTermBoundary, isKe, isSheng } from '../calendar';
import { bazhaiPalaces } from './palaces';
export { bazhaiPalaces } from './palaces';

const guaNumbers: Record<number, string> = tables.guaNumbers;
export const guaGroup = (gua: string) => {
  if (!trigrams.includes(gua)) throw inputError('命卦须为八卦之一。', 'person');
  return '坎离震巽'.includes(gua) ? '东四' as const : '西四' as const;
};
export function mingGuaForYear(year: number, gender: 'male' | 'female') {
  if (!Number.isSafeInteger(year) || year < 0 || year > 9999 || !['male', 'female'].includes(gender)) throw inputError('命卦需要有效年份和性别。', 'person');
  const raw = ((gender === 'male' ? 11 - year % 9 : 4 + year % 9) - 1 + 9) % 9 + 1;
  const number = raw === 5 ? gender === 'male' ? 2 : 8 : raw;
  const gua = guaNumbers[number];
  return { year, gender, number, gua, group: guaGroup(gua) };
}
const starElements: Record<string, readonly string[]> = tables.starElements;
const palaceElements: Record<string, string> = tables.palaceElements;
export const trigramProfiles: Record<string, { familyRole: string; houseBranch: string; bodyParts: string; element: string }> = tables.trigramProfiles;
export const bazhaiStarGuidance: Record<string, { rank: string; domain: string; layoutAdvice: string }> = tables.bazhaiStarGuidance;
export function starPalaceRelations(gua: string) {
  return bazhaiPalaces(gua).map((palace) => {
    const [star, starElement] = starElements[palace.label], palaceElement = palaceElements[palace.gua];
    const relation = starElement === palaceElement ? '星与宫比和' : isSheng(starElement, palaceElement) ? '星生宫'
      : isSheng(palaceElement, starElement) ? '宫生星' : isKe(starElement, palaceElement) ? '星克宫' : '宫克星';
    return { gua: palace.gua, direction: palace.direction, label: palace.label, star, starElement, palaceElement, relation };
  });
}
export function compareMingHouse(mingGua: string, sitMountain: string) {
  const houseGua = mountainTrigram(sitMountain), mingGroup = guaGroup(mingGua), houseGroup = guaGroup(houseGua);
  const ming = bazhaiPalaces(mingGua), house = bazhaiPalaces(houseGua);
  return { mingGua, mingGroup, sitMountain, houseGua, houseGroup, match: mingGroup === houseGroup ? '同组' as const : '异组' as const,
    directions: ming.map((item, index) => ({ gua: item.gua, direction: item.direction, ming: item.label, house: house[index].label, mingLuck: item.luck, houseLuck: house[index].luck })) };
}

/** 命卦以立春为界；仅知道出生年或当地日期时保留所有年界候选。 */
export function birthYearCandidates(input: { year: number; month?: number; day?: number; clock?: { hour: number; minute: number; second: number } | { kind: 'shichen'; index: number }; timezone?: number; timeZoneId?: string; applyChinaDst?: boolean }) {
  if (!Number.isInteger(input.year) || input.year < 1900 || input.year > 2100) throw inputError('出生年份须在 1900 至 2100 之间。', 'person.birth.year');
  if ((input.month === undefined) !== (input.day === undefined) || (input.clock && input.month === undefined)) throw inputError('出生月日须同时提供，出生时刻须提供完整日期。', 'person.birth');
  if (input.month === undefined || input.day === undefined) {
    if (input.timezone !== undefined || input.timeZoneId !== undefined || input.applyChinaDst) throw inputError('仅有年份时不接受时区设置。', 'person.birth');
    return { years: [input.year - 1, input.year], status: '交界双候选' as const, rule: '未提供出生月日，列出立春前后年份候选。' };
  }
  const { utcTimestamp: boundary } = getSolarTermBoundary(input.year, 3);
  const { year, month, day, clock, timezone, timeZoneId, applyChinaDst } = input;
  if (clock && 'hour' in clock) {
    const birth = resolveBirthClock({ year, month, day, ...clock, timezone, timeZoneId, applyChinaDst });
    return { years: [birth.utcTimestamp < boundary ? year - 1 : year], status: '已核定' as const, boundary, rule: '按实际出生瞬时与立春瞬时比较。' };
  }
  if (!clock && timeZoneId && timezone !== undefined) throw inputError('仅提供出生日期时不能同时按固定偏移筛选 IANA 时区，请提供精确时刻。', 'person.birth');
  const { startUtcMs, endUtcMs, civilOffsetAt } = resolveBirthCivilDay({ year, month, day }, input);
  const { startHour, endHour } = civilShichenHours(clock?.index);
  const wallStart = createUtcTimestamp(year, month - 1, day, startHour);
  const wallEnd = createUtcTimestamp(year, month - 1, day, endHour);
  const requiredOffset = timeZoneId && timezone !== undefined ? birthTimezoneMinutes(timezone) / 60 : undefined;
  const years = new Set<number>();
  const include = (start: number, end: number, offset: number) => {
    if (requiredOffset !== undefined && offset !== requiredOffset) return;
    const from = Math.max(start, shiftUtcTimestampByTimezone(wallStart, -offset));
    const to = Math.min(end, shiftUtcTimestampByTimezone(wallEnd, -offset));
    if (from >= to) return;
    if (from < boundary) years.add(year - 1);
    if (to > boundary) years.add(year);
  };
  if (!clock) {
    if (startUtcMs < boundary) years.add(year - 1);
    if (endUtcMs > boundary) years.add(year);
  } else {
    for (let start = startUtcMs; start < endUtcMs;) {
      let end = Math.min(start + 60_000, endUtcMs);
      const offset = civilOffsetAt(start);
      if (civilOffsetAt(end - 1000) !== offset) {
        let left = start / 1000, right = (end - 1000) / 1000;
        while (right - left > 1) {
          const mid = Math.floor((left + right) / 2);
          if (civilOffsetAt(mid * 1000) === offset) left = mid; else right = mid;
        }
        end = right * 1000;
      }
      include(start, end, offset);
      start = end;
    }
  }
  if (!years.size) throw inputError('指定当地日、时辰或时区偏移没有有效候选时刻。', 'person.birth');
  return { years: [...years], status: years.size > 1 ? '交界双候选' as const : '已核定' as const, boundary,
    rule: `按当地公历${clock ? '时辰' : '日'}与立春瞬时比较；跨立春时保留两种候选。` };
}

/** 提取命宅八方对照中的核心吉凶星（优先进生气/绝命），供经典择取复用。 */
export function selectBazhaiFocusStars(
  comparisons: ReadonlyArray<{
    match?: string;
    directions: ReadonlyArray<{ ming: string; house: string; mingLuck?: string; houseLuck?: string }>;
  }>,
  options: { includeMismatchPair?: boolean; limit: number; fallback: readonly string[] },
): string[] {
  const out: string[] = [];
  for (const comp of comparisons) {
    for (const dir of comp.directions) {
      if (dir.ming === '生气' || dir.house === '生气' || dir.ming === '绝命' || dir.house === '绝命') {
        out.push(dir.ming, dir.house);
      } else if (options.includeMismatchPair && comp.match !== '同组' && dir.mingLuck !== dir.houseLuck && out.length < 6) {
        out.push(dir.ming, dir.house);
      }
    }
  }
  if (!out.length) out.push(...options.fallback);
  return [...new Set(out)].slice(0, options.limit);
}
