import data from './data/timeline.json';
import { almanacDayFacts } from '../almanac/day-facts';
import { HUANGDAO_STARS } from '../shichen-facts';
import { getSolarTermTime } from '../calendar';
import { daysInGregorianMonth, formatCivilDate, pad2 } from '../shared/fixed-offset-time';
export { daysInGregorianMonth, pad2 };
import {
  classifySanheRelation,
  getBranchWuxing,
  getLifeStage,
  getTenStar,
  isLiuchong,
  isLiupo,
  isLiuhe,
  isSanxing,
  isStemHe,
} from '../ganzhi-foundation';
import { remember } from './cache';
import {
  CHANGSHENG_ZERO_SCORE,
  clampRange,
  isValidTwoCharGanZhi,
  normalizeDayOfficer,
  scoreBaziWuxingDebiased,
  scoreCalendarDay,
  scoreTenGodWithTone,
} from './calibration';
import type { PersonalBaziSummary } from './types';

export interface MinimalBaziDayContext {
  earthRule?: PersonalBaziSummary['earthRule'];
  flowRules?: PersonalBaziSummary['flowRules'];
  validFromTimestamp?: number;
  dayMaster?: string | null;
  favorableWuxing?: readonly string[];
  unfavorableWuxing?: readonly string[];
  natalPillars?: Partial<PersonalBaziSummary['natalPillars']>;
  flowYearGanZhi?: string;
}

export function formatDateYmd(year: number, month: number, day: number): string {
  return formatCivilDate({ year, month, day });
}

export function evaluatePillarMatch(
  ganzhi: string,
  bazi?: MinimalBaziDayContext | null,
  monthGanZhi?: string,
): {
  scoreDelta: number;
  tenGod?: string;
  clashNotes: string[];
  harmonyNotes: string[];
  favHit: boolean;
  unfavHit: boolean;
  hasUnfavCombo: boolean;
  natalClashCount: number;
  selfXingCount: number;
  poCount: number;
} {
  if (!bazi) {
    return { scoreDelta: 0, clashNotes: [], harmonyNotes: [], favHit: false, unfavHit: false, hasUnfavCombo: false, natalClashCount: 0, selfXingCount: 0, poCount: 0 };
  }
  const stem = ganzhi[0] ?? '甲';
  const branch = ganzhi[1] ?? '子';
  const tenGod = bazi.dayMaster ? getTenStar(bazi.dayMaster, stem) : undefined;
  const favorable = bazi.favorableWuxing ?? [];
  const unfavorable = bazi.unfavorableWuxing ?? [];

  const wx = scoreBaziWuxingDebiased(ganzhi, favorable, unfavorable);
  const favHit = wx.stemTone === 'fav' || wx.branchTone === 'fav';
  const unfavHit = wx.stemTone === 'unfav' || wx.branchTone === 'unfav';

  const toneForTenGod = wx.stemTone !== 'neutral' ? wx.stemTone : wx.overallTone;
  let delta = wx.delta + scoreTenGodWithTone(tenGod, toneForTenGod);

  if (bazi.dayMaster) {
    const stage = getLifeStage(bazi.dayMaster, branch, { earthRule: bazi.earthRule });
    delta += (CHANGSHENG_ZERO_SCORE[stage] ?? 0) * 0.45;
  }

  const clashNotes: string[] = [];
  const harmonyNotes: string[] = [];
  const natal = bazi.natalPillars;
  const layers = ['day', 'year', 'month', 'hour'] as const;
  const labelMap: Record<(typeof layers)[number], string> = { day: '日', year: '年', month: '月', hour: '时' };
  const poTargets: string[] = [];
  const selfXingTargets: string[] = [];
  let natalClashCount = 0;
  let hasUnfavCombo = false;
  for (const layer of layers) {
    const gz = natal?.[layer];
    if (!isValidTwoCharGanZhi(gz)) continue;
    const clash = isLiuchong(branch, gz[1]);
    if (clash) {
      natalClashCount++;
      if (layer !== 'hour') {
        const rule = data.natalClash[layer];
        const natalBranchEl = getBranchWuxing(gz[1]!);
        const natalBranchTone = favorable.includes(natalBranchEl) ? 'fav' : unfavorable.includes(natalBranchEl) ? 'unfav' : 'neutral';
        delta += natalBranchTone === 'unfav'
          ? rule.score * 0.55
          : natalBranchTone === 'fav'
            ? rule.score - 0.4
            : rule.score;
        clashNotes.push(rule.tag);
      } else {
        delta -= 1.6;
        clashNotes.push('冲时支');
      }
    } else if (layer === 'day' && isLiuhe(branch, gz[1])) {
      delta += 2.6;
      harmonyNotes.push('合日支');
    } else if (!isLiuhe(branch, gz[1]) && isLiupo(branch, gz[1])) {
      poTargets.push(labelMap[layer]);
      delta -= layer === 'day' ? 2.2 : 1.0;
    } else if (layer !== 'hour') {
      const sanhe = classifySanheRelation([branch, gz[1]!]);
      if ((sanhe?.kind === '生旺半合' || sanhe?.kind === '旺墓半合') && unfavorable.includes(sanhe.element)) {
        hasUnfavCombo = true;
        delta -= 2.2;
        if (!clashNotes.includes(`半合忌${sanhe.element}`)) clashNotes.push(`半合忌${sanhe.element}`);
      }
    }
    if (isSanxing(branch, gz[1]) && branch === gz[1]) {
      selfXingTargets.push(labelMap[layer] + '支');
      delta -= 1.2;
    }
    if (layer === 'day' && isStemHe(stem, gz[0])) {
      delta += 1.8;
      harmonyNotes.push('合日干');
    }
  }
  if (isValidTwoCharGanZhi(bazi.flowYearGanZhi)) {
    const fyB = bazi.flowYearGanZhi[1]!;
    if (isSanxing(branch, fyB) && branch === fyB) {
      delta -= 0.8;
      selfXingTargets.push('流年');
    }
    if (isLiupo(branch, fyB)) { poTargets.push('流年'); delta -= 0.8; }
  }
  const poCount = poTargets.length;
  if (poCount > 0) clashNotes.push(poCount >= 2 ? `${poCount}重相破` : `相破${poTargets[0]}`);
  const selfXingCount = selfXingTargets.length;
  if (selfXingCount) clashNotes.push(`${branch}${branch}自刑（${selfXingTargets.join('、')}）`);
  if (!clashNotes.length && !harmonyNotes.length && layers.every((layer) => !natal?.[layer] || isValidTwoCharGanZhi(natal[layer]))) {
    delta += 0.25;
  }

  if (monthGanZhi && isValidTwoCharGanZhi(monthGanZhi)) {
    const monthWx = scoreBaziWuxingDebiased(monthGanZhi, favorable, unfavorable);
    delta += clampRange(monthWx.delta * 0.35, -2.0, 2.0);
  }

  return { scoreDelta: delta, tenGod, clashNotes, harmonyNotes, favHit, unfavHit, hasUnfavCombo, natalClashCount, selfXingCount, poCount };
}

function calculateDailyCalendarFacts(year: number, month: number, day: number) {
  const { solarDay, lunarDate, weekdayIndex: utcDay, pillars, gods, dayOfficer, twelveStar, twentyEightStar }
    = almanacDayFacts(year, month, day);
  const { month: monthGanZhi, day: dayGanZhi } = pillars;

  let solarTermInfo: { name: string; date: string; time: string } | undefined;
  const term = solarDay.getTerm();
  const termTime = getSolarTermTime(term);
  if (termTime.getYear() === year && termTime.getMonth() === month && termTime.getDay() === day) {
    solarTermInfo = {
      name: term.getName(),
      date: formatDateYmd(year, month, day),
      time: `${pad2(termTime.getHour())}:${pad2(termTime.getMinute())}:${pad2(termTime.getSecond())}`,
    };
  }

  // 月历和七日节律保留原来的日间比较权重，不加日运详情独有的高权吉神净分。
  const { calDelta, tabooNames } = scoreCalendarDay(normalizeDayOfficer(dayOfficer), twelveStar,
    twentyEightStar.luck, dayGanZhi, monthGanZhi, gods);
  return { utcDay, lunarDate, dayGanZhi, monthGanZhi, dayOfficer, twelveStar, calDelta, tabooNames, solarTermInfo };
}

const dailyFacts = new Map<number, ReturnType<typeof calculateDailyCalendarFacts>>();
export function dailyCalendarFacts(year: number, month: number, day: number) {
  const key = year * 512 + month * 32 + day;
  return remember(dailyFacts, key, 384, () => calculateDailyCalendarFacts(year, month, day));
}

export const HUANGDAO_TWELVE = new Set(HUANGDAO_STARS);
