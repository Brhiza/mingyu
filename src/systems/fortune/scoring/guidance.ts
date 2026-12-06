import reference from '../data/score-guidance-reference.json';
import {
  getBranchWuxing,
  getNayinWuxing,
  getSixtyCycleIndex,
  getStemWuxing,
  isSheng,
  SHENG_BY_MAP,
  SHENG_MAP,
  WUXING,
} from '../../ganzhi-foundation';
import { isValidTwoCharGanZhi, type DimId } from '../calibration';
import { buildModernActionGuide } from '../almanac-modern';
import { pickSeeded } from '../seed';
import { isAwakeHour } from '../reading-windows';
import { fillTemplate } from '../../shared/declarative';
import type { FortuneCalendarContext, FortuneQimenSummary, FortuneScope, PersonalBaziSummary } from '../types';
import { adaptScopeText, type ScoringInput } from './state';
import type { buildDimensions } from './dimensions';
import type { scoreQimen } from './qimen';
import type { scoreBazi } from './bazi';
import type { scoreCalendar } from './calendar';

const WUXING_COLORS: Record<string, string[]> = reference.WUXING_COLORS;

const WUXING_DIRECTIONS: Record<string, string[]> = reference.WUXING_DIRECTIONS;

const DIR_NORM_MAP: Record<string, string> = reference.DIR_NORM_MAP;

function normalizeDirection(dir?: string): string | null {
  if (!dir) return null;
  const clean = dir.replace(/方$/u, '').trim();
  if (!clean || clean === '中' || clean === '中央' || clean === '中五宫') return null;
  return DIR_NORM_MAP[clean] ?? clean;
}

const YANG_STEMS = new Set(reference.YANG_STEMS);

function resolveDynamicLuckyWuxing(
  activeGz: string,
  bazi?: PersonalBaziSummary | null,
): string[] {
  const pStem = activeGz[0] ?? '甲';
  const pBranch = activeGz[1] ?? '子';
  const pStemEl = getStemWuxing(pStem);
  const pBranchEl = getBranchWuxing(pBranch);
  const pNayinEl = isValidTwoCharGanZhi(activeGz) ? getNayinWuxing(activeGz) : pStemEl;
  const cycleIdx = isValidTwoCharGanZhi(activeGz) ? getSixtyCycleIndex(activeGz) : 0;

  if (bazi?.favorableWuxing.length) {
    const unfav = new Set(bazi.unfavorableWuxing);
    const pool = [...new Set(bazi.favorableWuxing)];
    if (pool.length < 2) {
      const fav0 = pool[0]!;
      const other = WUXING.filter((element) => element !== fav0 && !unfav.has(element));
      const best = other.find((w) => isSheng(pBranchEl, w) && isSheng(w, fav0))
        ?? other.find((w) => isSheng(w, fav0)) ?? other.find((w) => isSheng(fav0, w)) ?? other[0];
      if (best) pool.push(best);
    }

    const branchIsUnfav = unfav.has(pBranchEl);
    const stemIsUnfav = unfav.has(pStemEl);
    const scored = pool.map((w, idx) => {
      let weight = 0;
      if (branchIsUnfav && isSheng(pBranchEl, w)) weight += 5.0;
      if (stemIsUnfav && isSheng(pStemEl, w)) weight += 3.0;
      if (pBranchEl === w || isSheng(pBranchEl, w)) weight += 3.0;
      if (pStemEl === w || isSheng(pStemEl, w)) weight += 2.0;
      if (pNayinEl === w) weight += 1.5;
      // 当多个喜用当期得分相近时，随六十甲子序号自然轮换主辅位置
      const tieRotate = ((cycleIdx + idx) % pool.length) * 0.4;
      return { w, score: weight + tieRotate, idx };
    });

    scored.sort((a, b) => b.score - a.score || a.idx - b.idx);
    return scored.slice(0, 2).map((item) => item.w);
  }

  const secondary = pBranchEl !== pStemEl ? pBranchEl : SHENG_MAP[pStemEl] ?? SHENG_BY_MAP[pStemEl];
  return secondary && secondary !== pStemEl ? [pStemEl, secondary] : [pStemEl];
}

function buildDynamicLuckyColors(wuxing: readonly string[], index: number, month: number, day: number) {
  const primary = WUXING_COLORS[wuxing[0] ?? '木'] ?? WUXING_COLORS.木;
  const secondary = WUXING_COLORS[wuxing[1] ?? wuxing[0] ?? '木'] ?? primary;
  const colors = [primary[(index + month) % primary.length]];
  for (const [pool, offset] of [[secondary, 2], [primary, 4]] as const) {
    for (let step = 0; step < pool.length; step++) {
      const color = pool[(index + day + offset + step) % pool.length];
      if (colors.includes(color)) continue;
      colors.push(color);
      break;
    }
  }
  return colors;
}

function buildDynamicLuckyDirections(params: {
  scope: FortuneScope;
  luckyWuxing: readonly string[];
  cycleIdx: number;
  topDimId?: DimId;
  calendar: FortuneCalendarContext;
  qimen?: FortuneQimenSummary | null;
}): string[] {
  const { scope, luckyWuxing, cycleIdx, topDimId, calendar, qimen } = params;
  const avoidDir = normalizeDirection(qimen?.avoidDirection);
  const candidates: Array<string | undefined> = [];

  if (scope === 'daily') {
    const profiles = reference.directions as Record<string, Array<keyof FortuneCalendarContext['dailyDirections']>>;
    const [first, second] = profiles[topDimId ?? 'default'] ?? profiles.default;
    candidates.push(calendar.dailyDirections[first], qimen?.goodDirection, calendar.dailyDirections[second]);
  } else {
    candidates.push(qimen?.goodDirection);
    if (qimen?.zhiShi && reference.helpfulDoors.includes(qimen.zhiShi)) candidates.push(qimen.zhiShiDirection);
    candidates.push(qimen?.horseDirection);
  }
  for (const wx of luckyWuxing) {
    const dirs = WUXING_DIRECTIONS[wx] ?? [];
    candidates.push(...(cycleIdx % 2 === 1 ? [...dirs].reverse() : dirs));
  }
  if (scope === 'daily') {
    const { wealth, joy, mascot } = calendar.dailyDirections;
    candidates.push(wealth, joy, mascot);
  }
  const normalized = [...new Set(candidates.map(normalizeDirection).filter((dir): dir is string => Boolean(dir)))];
  const safe = avoidDir ? normalized.filter((d) => d !== avoidDir) : normalized;
  return (safe.length >= 2 ? safe : normalized).slice(0, 3);
}

function buildDynamicLuckyNums(luckyWuxing: readonly string[], activeGz: string): number[] {
  const isYang = YANG_STEMS.has(activeGz[0] ?? '甲');
  const pool = [...new Set(luckyWuxing.flatMap((w) => WUXING_NUMBERS[w] ?? []))];
  const sorted = [...pool].sort((a, b) => {
    const aOdd = a % 2 === 1;
    const bOdd = b % 2 === 1;
    if (aOdd !== bOdd) return (isYang ? aOdd : !aOdd) ? -1 : 1;
    return 0;
  });
  return sorted.slice(0, 4);
}

const WUXING_NUMBERS: Record<string, number[]> = reference.WUXING_NUMBERS;

export function buildGuidance(
  input: ScoringInput,
  overallScore: number,
  { dimensions, topDimItem, watchId }: ReturnType<typeof buildDimensions>,
  { qimenArchetype, qimenHeadlines }: ReturnType<typeof scoreQimen>,
  { personalHeadline, activeTenGodTone }: ReturnType<typeof scoreBazi>,
  { officerClean, dutyProfile }: ReturnType<typeof scoreCalendar>,
) {
  const { scope, calendar, qimen, bazi, wuyunRelation, hours, monthlyDays, yearlyMonths } = input;
  const layer = scope === 'daily' ? 'day' : scope === 'monthly' ? 'month' : 'year';
  const activeGz = calendar.ganzhi[layer], activeTenGod = bazi?.flowTenGods[layer] ?? null;
  const luckyWuxing = resolveDynamicLuckyWuxing(activeGz, bazi);
  const index = isValidTwoCharGanZhi(activeGz) ? getSixtyCycleIndex(activeGz) : 0;
  const colors = buildDynamicLuckyColors(luckyWuxing, index, calendar.month, calendar.day);
  const directions = buildDynamicLuckyDirections({ scope, luckyWuxing, cycleIdx: index, topDimId: topDimItem?.id, calendar, qimen });
  const numbers = buildDynamicLuckyNums(luckyWuxing, activeGz);
  const luckyHours = hours?.filter((hour) => hour.rating === '吉').sort((a, b) =>
    Number(isAwakeHour(b.range)) - Number(isAwakeHour(a.range)) || (b.score ?? 78) - (a.score ?? 78))
    .slice(0, 3).map(({ range }) => range.replace('-', '–'));
  const seedKey = [scope, calendar.targetDate, activeGz, qimen?.zhiShi ?? '',
    qimen?.topGoodPattern ?? qimen?.topBadPattern ?? '', bazi?.dayMaster ?? '', activeTenGod ?? ''].join(':');
  const { suitable, caution } = buildModernActionGuide({ ...input, overallScore, activeTenGod, tenGodTone: activeTenGodTone, seedKey });

  const archetype = qimenArchetype ?? (overallScore >= 80 ? '顺势推进' : overallScore < 62 ? '守稳避耗' : dutyProfile?.keyword ?? '稳步向前');
  const pickQimen = () => qimenHeadlines ? pickSeeded(qimenHeadlines, seedKey) : undefined;
  const copy = reference.headlines;
  let headline: string;
  if (bazi) {
    const bestName = topDimItem?.label ?? '主线事项';
    const watchName = dimensions.find((d) => d.id === watchId)?.label;
    if (!personalHeadline) {
      headline = pickQimen() ?? fillTemplate(copy.personal, { label: bestName });
    } else {
      const harmony = bazi.pillarHits?.some(({ kind }) => kind === 'harmony' || kind === 'stem-he');
      const clash = bazi.pillarHits?.some(({ kind }) => kind === 'clash');
      const periodWord = scope === 'daily' ? '今天' : scope === 'monthly' ? '本月' : '今年';
      const prefix = harmony ? '人际与协作有意外接应，' : clash ? `${periodWord}容易有临时变数，` : '';
      const suffix = overallScore >= 78 ? `重点发力「${bestName}」` : watchName ? `留意保护「${watchName}」` : '';
      const useSuffix = suffix && !personalHeadline.includes(bestName) && !personalHeadline.includes(watchName ?? 'NONE');
      headline = prefix + personalHeadline + (useSuffix ? `；${suffix}` : '');
    }
  } else if (scope === 'daily') {
    const base = pickQimen() ?? pickSeeded(copy.daily.map((line) => fillTemplate(line, { duty: dutyProfile?.plainNote ?? '节奏平顺' })), seedKey);
    const tails: Record<string, string> = reference.dailyTails;
    const godTail = qimen?.zhiShiGod && tails[qimen.zhiShiGod];
    const candidates = officerClean === '破' || officerClean === '闭'
      ? [dutyProfile?.plainNote ? `；${dutyProfile.plainNote}` : '']
      : qimen?.zhiShiVoid ? ['；落纸留痕更稳', '；关键约定留后手']
      : [godTail || (qimen?.topGoodPattern ? `；优先抓「${topDimItem?.label ?? '主线'}」` : '')];
    const tail = candidates.find((line) => line && !base.includes(line.slice(1, 5)) &&
      !reference.semanticGroups.some((group) => group.some((term) => base.includes(term)) && group.some((term) => line.includes(term))));
    headline = base + (tail ?? '');
  } else if (scope === 'monthly') {
    headline = fillTemplate(copy.monthly, { count: monthlyDays?.filter(({ rating }) => rating === '优选').length ?? 0 });
  } else {
    const hints: Record<string, string> = reference.movementHints;
    headline = fillTemplate(copy.yearly, { count: yearlyMonths?.filter(({ trend }) => trend === '旺').length ?? 0, hint: hints[wuyunRelation ?? ''] ?? '' });
  }

  return {
    archetype,
    headline: adaptScopeText(headline, scope),
    actionGuide: {
      suitable: suitable.length ? suitable : [reference.actions.suitable],
      caution: caution.length ? caution : [reference.actions.caution],
      luckyElements: {
        wuxing: luckyWuxing,
        colors, directions, numbers,
        ...(luckyHours?.length ? { hours: luckyHours } : {}),
        focusTip: adaptScopeText(fillTemplate(bazi ? reference.focus.personal : reference.focus.general, {
          colors: colors.join('/'), directions: directions.join('/'),
        }), scope),
      },
    },
  };
}
