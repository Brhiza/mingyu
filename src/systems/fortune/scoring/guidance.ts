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

const BLOCKED_QIMEN_DOORS = new Set(['惊门', '死门', '伤门', '杜门']);

function buildDynamicLuckyDirections(params: {
  scope: FortuneScope;
  luckyWuxing: readonly string[];
  bazi?: import('../types').PersonalBaziSummary | null;
  cycleIdx: number;
  topDimId?: DimId;
  calendar: FortuneCalendarContext;
  qimen?: FortuneQimenSummary | null;
}): string[] {
  const { scope, luckyWuxing, bazi, cycleIdx, topDimId, calendar, qimen } = params;
  const strictHardBlockedDirs = new Set<string>();
  const qimenSoftBlockedDirs = new Set<string>();
  const softBlockedDirs = new Set<string>();
  const addBlocked = (target: Set<string>, raw?: string | null) => {
    const d = normalizeDirection(raw ?? undefined);
    if (d) target.add(d);
  };
  const TRIGRAM_DIR: Record<string, string> = {
    坎: '正北', 艮: '东北', 震: '正东', 巽: '东南', 离: '正南', 坤: '西南', 兑: '正西', 乾: '西北',
  };
  addBlocked(strictHardBlockedDirs, qimen?.avoidDirection);
  for (const d of qimen?.criticalAvoidDirections ?? []) addBlocked(strictHardBlockedDirs, d);
  for (const part of qimen?.topBadPatternPalace?.split(/[、,，\s]+/) ?? []) {
    const tri = part.trim().charAt(0);
    if (TRIGRAM_DIR[tri]) addBlocked(strictHardBlockedDirs, TRIGRAM_DIR[tri]);
  }
  for (const d of qimen?.avoidDirections ?? []) addBlocked(qimenSoftBlockedDirs, d);
  if (qimen?.zhiShiDirection && (qimen.zhiShiVoid || BLOCKED_QIMEN_DOORS.has(qimen.zhiShi))) {
    addBlocked(strictHardBlockedDirs, qimen.zhiShiDirection);
  }
  const clashSha = calendar.clash.match(/煞([东南西北]+)/u)?.[1];
  if (clashSha) addBlocked(strictHardBlockedDirs, clashSha);
  for (const wx of bazi?.unfavorableWuxing ?? []) {
    for (const d of WUXING_DIRECTIONS[wx] ?? []) addBlocked(softBlockedDirs, d);
  }
  const hardBlockedDirs = new Set([...strictHardBlockedDirs, ...qimenSoftBlockedDirs]);
  const blockedDirs = new Set([...hardBlockedDirs, ...softBlockedDirs]);

  const candidates: Array<string | undefined> = [];
  const dailyDirPool: Array<string | undefined> = [];
  if (bazi) {
    for (const wx of luckyWuxing) {
      const dirs = WUXING_DIRECTIONS[wx] ?? [];
      candidates.push(...(cycleIdx % 2 === 1 ? [...dirs].reverse() : dirs));
    }
    const profiles = reference.directions as Record<string, Array<keyof FortuneCalendarContext['dailyDirections']>>;
    const [first, second] = profiles[topDimId ?? 'default'] ?? profiles.default;
    dailyDirPool.push(calendar.dailyDirections[first], calendar.dailyDirections[second], qimen?.goodDirection);
  } else if (scope === 'daily') {
    const profiles = reference.directions as Record<string, Array<keyof FortuneCalendarContext['dailyDirections']>>;
    const [first, second] = profiles[topDimId ?? 'default'] ?? profiles.default;
    candidates.push(calendar.dailyDirections[first], qimen?.goodDirection, calendar.dailyDirections[second]);
    for (const wx of luckyWuxing) {
      const dirs = WUXING_DIRECTIONS[wx] ?? [];
      candidates.push(...(cycleIdx % 2 === 1 ? [...dirs].reverse() : dirs));
    }
  } else {
    candidates.push(qimen?.goodDirection);
    if (qimen?.zhiShi && reference.helpfulDoors.includes(qimen.zhiShi)) candidates.push(qimen.zhiShiDirection);
    candidates.push(qimen?.horseDirection);
    for (const wx of luckyWuxing) {
      const dirs = WUXING_DIRECTIONS[wx] ?? [];
      candidates.push(...(cycleIdx % 2 === 1 ? [...dirs].reverse() : dirs));
    }
  }
  if (!bazi && scope === 'daily') {
    const { wealth, joy, mascot } = calendar.dailyDirections;
    candidates.push(wealth, joy, mascot);
  }
  // 兜底补足未受克犯的安全方位，确保不退回忌神或惊门空亡位，同时保持八方枚举严格合法
  const fallbackPool = [
    ...dailyDirPool,
    '正东', '正西', '东南', '西北', '正南', '东北', '西南', '正北',
  ];
  const primarySafe = [...new Set(candidates.map(normalizeDirection).filter((dir): dir is string => Boolean(dir)))]
    .filter((d) => !blockedDirs.has(d));
  if (bazi && primarySafe.length > 0) {
    return primarySafe.slice(0, 3);
  }
  const normalized = [...new Set([...candidates, ...fallbackPool].map(normalizeDirection).filter((dir): dir is string => Boolean(dir)))];
  const safe = normalized.filter((d) => !blockedDirs.has(d));
  if (safe.length > 0) return safe.slice(0, 3);
  const strictPlusBaziSafe = normalized.filter((d) => !strictHardBlockedDirs.has(d) && !softBlockedDirs.has(d));
  if (strictPlusBaziSafe.length > 0) return strictPlusBaziSafe.slice(0, 3);
  const hardSafe = normalized.filter((d) => !hardBlockedDirs.has(d));
  if (hardSafe.length > 0) return hardSafe.slice(0, 3);
  const strictSafe = normalized.filter((d) => !strictHardBlockedDirs.has(d));
  return (strictSafe.length > 0 ? strictSafe : normalized).slice(0, 3);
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
  const rawLuckyWuxing = resolveDynamicLuckyWuxing(activeGz, bazi);
  const index = isValidTwoCharGanZhi(activeGz) ? getSixtyCycleIndex(activeGz) : 0;
  const directions = buildDynamicLuckyDirections({ scope, luckyWuxing: rawLuckyWuxing, bazi, cycleIdx: index, topDimId: topDimItem?.id, calendar, qimen });
  const dirToElement = (dir: string): string | undefined => WUXING.find((wx) => (WUXING_DIRECTIONS[wx] ?? []).includes(dir));
  const alignedElements = [...new Set(directions.map(dirToElement).filter((wx): wx is string => Boolean(wx)).filter((wx) => !bazi?.favorableWuxing.length || bazi.favorableWuxing.includes(wx)))];
  const luckyWuxing = bazi?.favorableWuxing.length && alignedElements.length
    ? [...new Set([...alignedElements, ...rawLuckyWuxing.filter((wx) => directions.some((d) => dirToElement(d) === wx))])].slice(0, 3)
    : rawLuckyWuxing;
  const colors = buildDynamicLuckyColors(luckyWuxing, index, calendar.month, calendar.day);
  const numbers = buildDynamicLuckyNums(luckyWuxing, activeGz);
  const luckyHours = hours?.filter((hour) => hour.rating === '吉').sort((a, b) =>
    Number(isAwakeHour(b.range)) - Number(isAwakeHour(a.range)) || b.score - a.score)
    .slice(0, 3).map(({ range }) => range.replace('-', '–'));
  const seedKey = [scope, calendar.targetDate, activeGz, qimen?.zhiShi ?? '',
    qimen?.topGoodPattern ?? qimen?.topBadPattern ?? '', bazi?.dayMaster ?? '', activeTenGod ?? ''].join(':');
  const { suitable: rawSuitable, caution: rawCaution } = buildModernActionGuide({ ...input, dimensions, overallScore, activeTenGod, tenGodTone: activeTenGodTone, seedKey });
  const isConflictDay = officerClean === '破' || qimen?.zhiShi === '惊门'
    || Boolean(bazi?.pillarHits?.some((h) => h.kind === 'clash' || h.kind === 'stem-chong'));
  const sanitizeMinorAction = (item: string) =>
    item.replace(/伴侣搭档/g, '同伴长辈').replace(/重要大合同/g, '重要承诺');
  const suitable = rawSuitable
    .map((item) => (/复诊调理/.test(item) ? '规律作息调整节律' : item))
    .map((item) => (input.isMinor ? sanitizeMinorAction(item) : item))
    .filter((item) => !(isConflictDay && /约谈聚会|约会逛街|签重要大合同|大额消费/.test(item)))
    .filter((item) => !(input.isMinor && /订婚|亲密关系|约会|相亲|签约/.test(item)));
  const caution = input.isMinor
    ? rawCaution.map(sanitizeMinorAction).filter((item) => !/订婚|亲密关系|婚恋/.test(item))
    : rawCaution;

  const archetype = qimenArchetype ?? (overallScore >= 80 ? '顺势推进' : overallScore < 62 ? '守稳避耗' : dutyProfile?.keyword ?? '稳步向前');
  const pickQimen = () => qimenHeadlines ? pickSeeded(qimenHeadlines, seedKey) : undefined;
  const copy = reference.headlines;
  let headline: string;
  if (input.mixed) {
    headline = '总览仅供通用参考，个人节律见出生后的分段';
  } else if (bazi) {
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

  const clashShaDir = calendar.clash.match(/煞([东南西北]+)/u)?.[1];
  const SHA_ELEMENT_MAP: Record<string, string> = { 东: '木', 南: '火', 西: '金', 北: '水' };
  const shaElement = clashShaDir ? SHA_ELEMENT_MAP[clashShaDir] : undefined;
  const shaColorClarify = clashShaDir && shaElement && luckyWuxing.includes(shaElement)
    ? `（注：日煞${clashShaDir}方仅指出行/坐向避忌，与个人服饰色系五行「${shaElement}」分属不同维度，互不冲突）`
    : '';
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
        }), scope) + shaColorClarify,
      },
    },
  };
}
