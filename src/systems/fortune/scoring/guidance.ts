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
import type { FortuneCalendarContext, FortuneQimenSummary, FortuneScope, PersonalBaziSummary } from '../types';
import type { ScoringInput } from './state';
import type { buildDimensions } from './dimensions';
import type { scoreQimen } from './qimen';
import type { scoreBazi } from './bazi';
import type { scoreCalendar } from './calendar';

const WUXING_COLORS: Record<string, string[]> = {
  木: ['翠绿', '青色', '墨绿', '竹青', '松柏绿', '青碧'],
  火: ['朱红', '暖橙', '绛紫', '绯红', '珊瑚红', '赤霞红'],
  土: ['米黄', '焦糖', '暖咖', '浅驼', '麦穗黄', '杏黄'],
  金: ['银白', '浅金', '珍珠白', '月光银', '香槟金', '米白'],
  水: ['海蓝', '玄黑', '烟青', '藏青', '雾蓝', '墨黑'],
};

const WUXING_DIRECTIONS: Record<string, string[]> = {
  木: ['正东', '东南'],
  火: ['正南'],
  土: ['西南', '东北'],
  金: ['正西', '西北'],
  水: ['正北'],
};

const DIR_NORM_MAP: Record<string, string> = {
  东: '正东',
  南: '正南',
  西: '正西',
  北: '正北',
  正东: '正东',
  正南: '正南',
  正西: '正西',
  正北: '正北',
  东南: '东南',
  西南: '西南',
  东北: '东北',
  西北: '西北',
  坎一宫: '正北',
  坤二宫: '西南',
  震三宫: '正东',
  巽四宫: '东南',
  乾六宫: '西北',
  兑七宫: '正西',
  艮八宫: '东北',
  离九宫: '正南',
};

function normalizeDirection(dir?: string): string | null {
  if (!dir) return null;
  const clean = dir.replace(/方$/u, '').trim();
  if (!clean || clean === '中' || clean === '中央' || clean === '中五宫') return null;
  return DIR_NORM_MAP[clean] ?? clean;
}

const YANG_STEMS = new Set(['甲', '丙', '戊', '庚', '壬']);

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
      const candidates = [
        ...WUXING.filter((w) => !pool.includes(w) && !unfav.has(w) && isSheng(pBranchEl, w) && isSheng(w, fav0)),
        ...WUXING.filter((w) => !pool.includes(w) && !unfav.has(w) && isSheng(w, fav0)),
        ...WUXING.filter((w) => !pool.includes(w) && !unfav.has(w) && isSheng(fav0, w)),
        ...WUXING.filter((w) => !pool.includes(w) && !unfav.has(w)),
      ];
      if (candidates[0]) pool.push(candidates[0]);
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

function buildDynamicLuckyColors(
  luckyWuxing: readonly string[],
  cycleIdx: number,
  month: number,
  day: number,
): string[] {
  const primaryPool = WUXING_COLORS[luckyWuxing[0] ?? '木'] ?? WUXING_COLORS['木']!;
  const secondaryPool = WUXING_COLORS[luckyWuxing[1] ?? luckyWuxing[0] ?? '木'] ?? primaryPool;
  const result: string[] = [];

  const first = primaryPool[(cycleIdx + month) % primaryPool.length]!;
  result.push(first);

  for (let step = 0; step < secondaryPool.length; step += 1) {
    const pick = secondaryPool[(cycleIdx + day + 2 + step) % secondaryPool.length]!;
    if (!result.includes(pick)) {
      result.push(pick);
      break;
    }
  }
  for (let step = 0; step < primaryPool.length; step += 1) {
    const pick = primaryPool[(cycleIdx + day + 4 + step) % primaryPool.length]!;
    if (!result.includes(pick)) {
      result.push(pick);
      break;
    }
  }
  return result.slice(0, 3);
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
    if (topDimId === 'wealth') {
      candidates.push(calendar.dailyDirections.wealth, qimen?.goodDirection, calendar.dailyDirections.mascot);
    } else if (topDimId === 'relationship') {
      candidates.push(calendar.dailyDirections.joy, qimen?.goodDirection, calendar.dailyDirections.yinGui);
    } else if (topDimId === 'health') {
      candidates.push(calendar.dailyDirections.mascot, qimen?.goodDirection, calendar.dailyDirections.joy);
    } else {
      candidates.push(calendar.dailyDirections.yangGui, qimen?.goodDirection, calendar.dailyDirections.wealth);
    }
  } else {
    candidates.push(qimen?.goodDirection);
    if (qimen?.zhiShi && ['开门', '生门', '休门', '景门'].includes(qimen.zhiShi)) {
      candidates.push(qimen.zhiShiDirection);
    }
    candidates.push(qimen?.horseDirection);
  }

  for (const wx of luckyWuxing) {
    const dirs = [...(WUXING_DIRECTIONS[wx] ?? [])];
    if (dirs.length > 1 && cycleIdx % 2 === 1) {
      dirs.reverse();
    }
    candidates.push(...dirs);
  }

  if (scope === 'daily') {
    candidates.push(
      calendar.dailyDirections.wealth,
      calendar.dailyDirections.joy,
      calendar.dailyDirections.mascot,
    );
  }

  const normalized = [
    ...new Set(
      candidates
        .map((d) => normalizeDirection(d))
        .filter((d): d is string => Boolean(d)),
    ),
  ];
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

const WUXING_NUMBERS: Record<string, number[]> = {
  木: [3, 8],
  火: [2, 7],
  土: [5, 0],
  金: [4, 9],
  水: [1, 6],
};

export function buildGuidance(
  input: ScoringInput,
  overallScore: number,
  { dimensions, topDimItem, watchId }: ReturnType<typeof buildDimensions>,
  { qimenArchetype, qimenHeadlines }: ReturnType<typeof scoreQimen>,
  { personalHeadline, activeTenGodTone }: ReturnType<typeof scoreBazi>,
  { officerClean, dutyProfile }: ReturnType<typeof scoreCalendar>,
) {
  const { scope, calendar, qimen, bazi, ziwei, astrolabe, wuyunRelation, wuyunMonthStepKind, hours, monthlyDays, yearlyMonths } = input;
  // 9. 现代宜忌与开运锚点
  const activeGz = scope === 'daily' ? calendar.ganzhi.day : scope === 'monthly' ? calendar.ganzhi.month : calendar.ganzhi.year;
  const activeTenGod = bazi
    ? scope === 'daily'
      ? bazi.flowTenGods.day
      : scope === 'monthly'
        ? bazi.flowTenGods.month
        : bazi.flowTenGods.year
    : null;
  const luckyWuxing = resolveDynamicLuckyWuxing(activeGz, bazi);
  const luckyCycleIdx = isValidTwoCharGanZhi(activeGz) ? getSixtyCycleIndex(activeGz) : 0;
  const luckyColors = buildDynamicLuckyColors(luckyWuxing, luckyCycleIdx, calendar.month, calendar.day);
  const luckyDirs = buildDynamicLuckyDirections({
    scope,
    luckyWuxing,
    cycleIdx: luckyCycleIdx,
    topDimId: topDimItem?.id,
    calendar,
    qimen,
  });
  const luckyNums = buildDynamicLuckyNums(luckyWuxing, activeGz);
  const luckyHours = hours
    ? hours
        .filter((h) => h.rating === '吉')
        .sort((a, b) => {
          const aAwake = !a.range.startsWith('00:') && !a.range.startsWith('01:') && !a.range.startsWith('03:') && !a.range.startsWith('05:') && !a.range.startsWith('23:');
          const bAwake = !b.range.startsWith('00:') && !b.range.startsWith('01:') && !b.range.startsWith('03:') && !b.range.startsWith('05:') && !b.range.startsWith('23:');
          if (aAwake !== bAwake) return aAwake ? -1 : 1;
          return (b.score ?? 78) - (a.score ?? 78);
        })
        .slice(0, 3)
        .map((h) => h.range.replace('-', '–'))
    : undefined;

  const seedKey = [
    scope,
    calendar.targetDate,
    activeGz,
    qimen?.zhiShi ?? '',
    qimen?.topGoodPattern ?? qimen?.topBadPattern ?? '',
    bazi?.dayMaster ?? '',
    activeTenGod ?? '',
  ].join(':');

  const { suitable, caution } = buildModernActionGuide({
    scope,
    overallScore,
    calendar,
    qimen,
    bazi,
    ziwei,
    astrolabe,
    activeTenGod,
    tenGodTone: activeTenGodTone,
    wuyunRelation,
    wuyunMonthStepKind,
    monthlyDays,
    yearlyMonths,
    seedKey,
  });

  // 10. 首屏 100% 去黑话（Jargon-Free）生成 archetype 与 headline

  const archetype =
    qimenArchetype ??
    (overallScore >= 80
      ? '顺势推进'
      : overallScore < 62
        ? '守稳避耗'
        : dutyProfile?.keyword ?? '稳步向前');

  let headline: string;
  if (bazi) {
    const clashBrief = bazi.pillarHits?.find((h) => h.kind === 'clash');
    const harmonyBrief = bazi.pillarHits?.find((h) => h.kind === 'harmony' || h.kind === 'stem-he');
    const bestName = topDimItem?.label ?? '主线事项';
    const watchName = watchId ? dimensions.find((d) => d.id === watchId)?.label : undefined;

    if (personalHeadline) {
      const prefix = harmonyBrief
        ? '人际与协作有意外接应，'
        : clashBrief
          ? '今天容易有临时变数，'
          : '';
      const suffix =
        overallScore >= 78
          ? `重点发力「${bestName}」`
          : watchName
            ? `留意保护「${watchName}」`
            : '';
      headline = suffix && !personalHeadline.includes(bestName) && !personalHeadline.includes(watchName ?? 'NONE')
        ? `${prefix}${personalHeadline}；${suffix}`
        : `${prefix}${personalHeadline}`;
    } else {
      headline = qimenHeadlines
        ? pickSeeded(qimenHeadlines, seedKey)
        : `今天「${bestName}」较顺，按节奏稳步推进即可`;
    }
  } else if (scope === 'daily') {
    const baseLine = qimenHeadlines
      ? pickSeeded(qimenHeadlines, seedKey)
      : pickSeeded(
          [
            `${dutyProfile?.plainNote ?? '节奏平顺'}，把精力集中在最确定的一件事`,
            '适合按节奏处理手头交付，重要约定多确认一道',
          ],
          seedKey,
        );
    const pickNonOverlappingDailyTail = (
      base: string,
      candidateTail: string,
      fallbackTail = '',
    ): string => {
      const semanticGroups: ReadonlyArray<readonly string[]> = [
        ['口头', '承诺', '字据', '书面', '落纸', '约定'],
        ['合作', '约人', '谈条件', '约谈', '商量'],
        ['火气', '急躁', '摩擦', '冲突', '硬碰'],
        ['钱', '账', '款', '条款', '预算'],
      ];
      const hasOverlap = (tailStr: string) =>
        !tailStr ||
        semanticGroups.some(
          (group) => group.some((kw) => base.includes(kw)) && group.some((kw) => tailStr.includes(kw)),
        );
      if (candidateTail && !base.includes(candidateTail.slice(1, 5)) && !hasOverlap(candidateTail)) {
        return candidateTail;
      }
      if (fallbackTail && !base.includes(fallbackTail.slice(1, 5)) && !hasOverlap(fallbackTail)) {
        return fallbackTail;
      }
      return '';
    };
    const [candidateTail, fallbackTail] =
      officerClean === '破' || officerClean === '闭'
        ? [dutyProfile?.plainNote ? `；${dutyProfile.plainNote}` : '', '']
        : qimen?.zhiShiVoid
          ? ['；落纸留痕更稳', '；关键约定留后手']
          : qimen?.zhiShiGod === '六合'
            ? ['；宜约谈合作', '']
            : qimen?.zhiShiGod === '白虎'
              ? ['；少急躁留余量', '']
              : qimen?.zhiShiGod === '玄武'
                ? ['；钱款条款多复核', '']
                : qimen?.topGoodPattern
                  ? [`；优先抓「${topDimItem?.label ?? '主线'}」`, '']
                  : ['', ''];
    const resolvedTail = pickNonOverlappingDailyTail(baseLine, candidateTail, fallbackTail);
    headline = `${baseLine}${resolvedTail}`;
  } else if (scope === 'monthly') {
    const goodCount = monthlyDays?.filter((d) => d.rating === '优选').length ?? 0;
    headline = `本月共有 ${goodCount} 个优选日，关键签约或重要安排挑好日子集中落定`;
  } else {
    const strongCount = yearlyMonths?.filter((m) => m.trend === '旺').length ?? 0;
    const wuyunHint =
      wuyunRelation === '顺化' || wuyunRelation === '同气'
        ? '（大势顺畅）'
        : wuyunRelation === '天刑' || wuyunRelation === '不和'
          ? '（外部波动偏多）'
          : wuyunRelation === '小逆'
            ? '（节奏略反复）'
            : '';
    headline = `全年有 ${strongCount} 个发力旺月${wuyunHint}，旺月推进、淡月沉淀最省力`;
  }

  return {
    archetype,
    headline,
    actionGuide: {
      suitable: suitable.length ? suitable : ['按部就班推进日常事项'],
      caution: caution.length ? caution : ['忌急躁冒进、忌熬夜透支'],
      luckyElements: {
        wuxing: luckyWuxing,
        colors: luckyColors,
        directions: luckyDirs,
        numbers: luckyNums,
        ...(luckyHours?.length ? { hours: luckyHours } : {}),
        focusTip: bazi
          ? `穿戴或桌面可点缀${luckyColors.join('/')}，工位或重要约谈可优先选${luckyDirs.join('/')}方。`
          : `今日利方在${luckyDirs.join('/')}，穿搭点缀${luckyColors.join('/')}有助于提升专注度。`,
      },
    },
  };
}
