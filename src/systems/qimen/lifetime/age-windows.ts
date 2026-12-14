import type { FortuneScope } from '../../../router-model/fortune-scope';
import { getCivilDateTimeAtFixedOffset } from '../../shared/civil-time';
import type { calculateLifetime } from './chart';
import { lifetimeCivilOffsetAt } from './civil-clock';
import { lifetimeYearRange, splitLifetimeFlowYears, type DynamicRange } from './dynamic';
import { buildStageBoundaryResolver } from './stages';

type Basis = Awaited<ReturnType<typeof calculateLifetime>>['basis'];

/** 未注明口径的岁数按分限标签查询。明示周岁/虚岁另取周年/正月，绝不改变原盘起限。 */
export function lifetimeAgeWindows(basis: Basis, scope: FortuneScope, range?: DynamicRange) {
  const intervals: ReturnType<typeof splitLifetimeFlowYears> = [];
  if (!scope.explicitAges?.length) return { intervals, note: '' };
  const policy = basis.stagePolicy, birthTimestamp = basis.birthTimestamp;
  const decadal = policy.model === 'decadalGanzhi';
  const zone = decadal ? { timezone: 8 } : basis;
  const nominal = (scope.explicitAgeSystem ?? policy.ageSystem) === 'nominalAge';
  const anchorRule = decadal || scope.explicitAgeSystem ? (nominal ? 'lunarNewYear' : 'birthInstant')
    : policy.anchorRule ?? 'birthInstant';
  const birthCivilDate = getCivilDateTimeAtFixedOffset(new Date(birthTimestamp), lifetimeCivilOffsetAt(birthTimestamp, zone));
  const resolve = buildStageBoundaryResolver({ ...zone, birthTimestamp, birthCivilDate, policy: { anchorRule } });
  const ageOffset = Number(nominal);
  const times = new Map<number, number>();
  const boundary = (age: number) => {
    if (!times.has(age)) times.set(age, Math.max(birthTimestamp, resolve(age - ageOffset)));
    return times.get(age)!;
  };
  const civilYears = new Map<number, typeof intervals>();
  const period = range && splitLifetimeFlowYears(range, basis);
  let clipped = false;
  for (const age of scope.explicitAges) {
    const from = boundary(age), until = boundary(age + 1);
    // 当地民用年可能与交界所在 UTC 年不同，也可能跨午夜回拨。只拿 UTC 年作搜索包络。
    const lower = new Date(from - 36 * 3_600_000).getUTCFullYear();
    const upper = new Date(until + 36 * 3_600_000).getUTCFullYear();
    let covered = 0;
    for (let year = Math.max(lower, lifetimeYearRange.minYear); year <= Math.min(upper, lifetimeYearRange.maxYear); year++) {
      if (!civilYears.has(year)) {
        civilYears.set(year, period ? period.filter(i => i.year === year)
          : splitLifetimeFlowYears({ startDate: year + '-01-01', endDate: year + '-12-31' }, basis));
      }
      for (const span of civilYears.get(year)!) {
        const startTimestamp = Math.max(from, span.startTimestamp), endTimestamp = Math.min(until, span.endTimestamp);
        if (startTimestamp >= endTimestamp) continue;
        covered += endTimestamp - startTimestamp;
        intervals.push({ ...span, startTimestamp, endTimestamp });
      }
    }
    if (covered < until - from) clipped = true;
  }
  const rule = anchorRule === 'solarTermBoundary' ? '立春交节瞬时'
    : (decadal ? '东八区' : '当地') + (anchorRule === 'lunarNewYear' ? '正月初一' : '出生周年时刻');
  const note = scope.reason + '。问龄按' + rule + (nominal ? '换岁，出生为一岁' : '换岁，出生为零岁') + '；分限仍按原盘。'
    + (clipped ? '部分或全部问龄超出流年支持范围或所选动态期，仅列交集。' : '');
  return { intervals, note };
}
