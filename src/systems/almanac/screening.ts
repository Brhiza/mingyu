import reference from './data/screening-reference.json';
import type { participantProfile } from './participants';
import { getBranchWuxing, getStemWuxing, isLiuchong } from '../ganzhi-foundation';
import { getVoidBranches } from '../calendar';
import { isHuangdaoStar, shichenCautions } from '../shichen-facts';
import type { assessAlmanacTaboos } from './gods';
import { JIE_LU_BY_STEM, lunarFestival } from './adjudication';
import { conflictCoverage, coverageText } from './participant-evidence';

type Participant = Awaited<ReturnType<typeof participantProfile>>;
type Match = { support: string[]; caution: string[]; restriction: string | null };
type Reason = { source: '事项忌项' | '通用限制' | '参与人关系' | '四离四绝' | '交节' | '事项未明确列宜' | '时段限制' | '主要大煞'; text: string; strength: '明确限制' | '条件提示' };

// 新盘及重放都由原始资料生成原因对象。两派筛选仅过滤原因数组，复用同一证据，不从含姓名的文案倒推计分。
const relationSignals = new WeakMap<Reason, { hasPo: boolean; dominant: boolean }>();

export function participantScreeningReasons(branch: string, participants: Participant[], scope: 'day' | 'hour') {
  const reasons: Reason[] = [];
  for (const person of participants) {
    const record = person.relationsByBranch.find((item) => item.candidateBranch === branch);
    if (!record) throw new Error('参与人关系缺少候选地支。');
    const conflictItems = record.outcomes.map((outcome) => outcome.conflicts.map((conflict) => {
      const detailText = 'detail' in conflict && typeof conflict.detail === 'string' ? conflict.detail : '';
      const isLightXing = conflict.type === '刑' && (detailText.includes('两支半刑') || detailText.includes('自刑'));
      return {
        label: `${conflict.scope === 'year' ? '年支' : '日支'}${conflict.targetBranch}${conflict.type}${detailText ? `:${detailText}` : ''}`,
        heavy: conflict.type === '冲' || (conflict.type === '刑' && !isLightXing),
        po: conflict.type === '破',
      };
    }));
    const items = conflictItems.flat();
    const coverage = conflictCoverage(record.outcomes, (_, i) => conflictItems[i]!.map(item => item.label));
    const common = coverage.filter(c => c.common).map(c => c.label);
    const conditional = coverage.filter(c => !c.common);
    if (common.length) {
      const shared = items.filter(item => common.includes(item.label));
      const reason: Reason = {
        source: '参与人关系',
        text: `${person.name}：${scope === 'day' ? '日' : '时'}支${branch}与${common.join('、')}`,
        strength: shared.some(item => item.heavy) ? '明确限制' : '条件提示',
      };
      relationSignals.set(reason, { hasPo: shared.some(item => item.po), dominant: false });
      reasons.push(reason);
    }
    if (conditional.length) {
      const annotatedConditional = conditional.map(({ label, ratio }) => `${label}[${coverageText(ratio)}时段]`);
      const reason: Reason = {
        source: '参与人关系',
        text: `${person.name}[时段未定]:${scope === 'day' ? '日' : '时'}支${branch}涉${annotatedConditional.join('、')}`,
        strength: '条件提示',
      };
      relationSignals.set(reason, {
        hasPo: items.some(item => item.po && !common.includes(item.label)),
        dominant: conditional.some(item => item.ratio >= 0.5),
      });
      reasons.push(reason);
    }
  }
  return reasons;
}

/** 本次已迁移依据的初筛，结果不等于完整择日结论。 */
export function screenAlmanac(match: Match, branch: string, participants: Participant[], options: { scope: 'day' | 'hour'; taboos?: ReturnType<typeof assessAlmanacTaboos>; boundary?: string; birthWindow?: { text: string; restricted: boolean }; noUsableHours?: boolean | '条件提示'; hourRestrictions?: { dayBreak: boolean; wuBuYu: boolean }; participantReasons?: readonly Reason[]; strict?: boolean }) {
  const reasons: Reason[] = [];
  if (options.birthWindow) reasons.push({ source: '时段限制', text: options.birthWindow.text, strength: options.birthWindow.restricted ? '明确限制' : '条件提示' });
  if (match.caution.length) reasons.push({ source: '事项忌项', text: `原始忌项命中：${match.caution.join('、')}`, strength: '明确限制' });
  if (match.restriction) reasons.push({ source: '通用限制', text: match.restriction, strength: '明确限制' });
  for (const taboo of options.taboos ?? []) {
    reasons.push({ source: taboo.source, text: `${taboo.name}（${taboo.basis}）：${taboo.strength}`, strength: taboo.strength });
  }
  const strict = options.strict === true;
  const strength = strict ? '明确限制' : '条件提示';
  if (options.boundary) reasons.push({ source: '交节', text: options.boundary, strength });
  if (options.scope === 'day' && !match.support.length) reasons.push({ source: '事项未明确列宜', text: strict ? '原始宜项未明确列出当前事项' : '原始宜项未命中当前事项，结合具体活动场景酌情取用', strength });
  if (options.scope === 'hour') {
    if (options.hourRestrictions?.dayBreak) reasons.push({ source: '时段限制', text: '日破时', strength });
    if (options.hourRestrictions?.wuBuYu) reasons.push({ source: '时段限制', text: '五不遇时', strength });
  }
  if (options.noUsableHours) reasons.push({ source: '时段限制', text: '所选时间范围内未筛出没有明确限制的时辰', strength: options.noUsableHours === '条件提示' ? '条件提示' : strength });
  reasons.push(...(options.participantReasons ?? participantScreeningReasons(branch, participants, options.scope)));
  return { status: reasons.some((reason) => reason.strength === '明确限制') ? '有明确限制' as const : reasons.length ? '需要核对' as const : '未见已列限制' as const,
    reasons, limitation: strict ? '当前为严格初筛，仅按已列规则核对。' : '仅按已列规则初筛，不等于完整择日、现实适宜或成功率。' };
}

const MAJOR_AUSPICIOUS_GODS = new Set(reference.MAJOR_AUSPICIOUS_GODS);
const FAVORABLE_OFFICERS = new Set(reference.FAVORABLE_OFFICERS);
const CAUTION_OFFICERS = new Set(reference.CAUTION_OFFICERS);

export interface BaziElementMatch {
  stemElement: string;
  branchElement: string;
  scoreDelta: number;
  minPersonDelta: number;
  hasPrimaryUnfavorable: boolean;
  participants: Array<{
    name: string;
    scoreDelta: number;
    favorableHits: string[];
    unfavorableHits: string[];
  }>;
  summary: string;
}

/** 比对候选日柱或时柱干支五行与精确出生参与人八字喜用/避忌五行的契合度。 */
export function evaluateBaziElementMatch(ganzhi: string, participants: readonly Participant[]): BaziElementMatch | undefined {
  const withBazi = participants.filter((p) => p.baziUsefulGod);
  if (!withBazi.length || ganzhi.length < 2) return undefined;
  const stemElement = getStemWuxing(ganzhi[0]);
  const branchElement = getBranchWuxing(ganzhi[1]);
  let rawSum = 0;
  let minPersonDelta = Number.POSITIVE_INFINITY;
  let hasPrimaryUnfavorable = false;
  const matched = withBazi.map((person) => {
    const ug = person.baziUsefulGod!;
    const favorableHits: string[] = [];
    const unfavorableHits: string[] = [];
    let personDelta = 0;
    for (const [index, element] of [stemElement, branchElement].entries()) {
      const { label, good, primary } = reference.elementWeights[index];
      const name = `${label}${ganzhi[index]}(${element})`;
      if (ug.favorable.includes(element)) {
        favorableHits.push(`${name}喜用`);
        personDelta += good;
      } else {
        const isPrimary = ug.primaryUnfavorable.includes(element);
        if (isPrimary) hasPrimaryUnfavorable = true;
        if (isPrimary || ug.unfavorable.includes(element)) {
          unfavorableHits.push(`${name}${isPrimary ? '主忌神' : '忌神'}`);
          personDelta -= isPrimary ? primary : 3;
        } else if (ug.conditionalFavorable?.includes(element)) {
          favorableHits.push(`${name}调候喜用`);
          personDelta += Math.max(1, Math.round(good * 0.6));
        }
      }
    }
    rawSum += personDelta;
    if (personDelta < minPersonDelta) minPersonDelta = personDelta;
    return { name: person.name, scoreDelta: personDelta, favorableHits, unfavorableHits };
  });
  // 多人场景下防止某一方大吉抵消另一方触犯主忌神：任意一人触及主忌神时限制正向总加分并显式标注
  const boundedScore = hasPrimaryUnfavorable ? Math.min(rawSum, minPersonDelta) : rawSum;
  const scoreDelta = Math.max(-12, Math.min(12, boundedScore));
  const summaryParts = matched
    .map((m) => {
      const items = [...m.favorableHits, ...m.unfavorableHits];
      return items.length ? `${m.name}:${items.join('、')}` : '';
    })
    .filter(Boolean);
  if (hasPrimaryUnfavorable && withBazi.length > 1) {
    summaryParts.push('存在单方触及主忌神，不因他方喜用而抵消');
  } else if (withBazi.length > 1 && matched.every((m) => m.scoreDelta > 0)) {
    summaryParts.push(`多人喜用同受益（最低单人+${minPersonDelta}）`);
  }
  return {
    stemElement,
    branchElement,
    scoreDelta,
    minPersonDelta: Number.isFinite(minPersonDelta) ? minPersonDelta : 0,
    hasPrimaryUnfavorable,
    participants: matched,
    summary: summaryParts.join('；') || '干支五行未触及喜忌',
  };
}

export interface DayForRecommendation {
  date: string;
  weekday: string;
  lunarDate: string;
  ganzhi?: { year?: string; month?: string; day?: string };
  dayOfficer: string;
  twelveStar: string;
  traditionalFacts: { twentyEightStar: { name: string; luck: string }; kongWang?: readonly string[] };
  match: Match;
  gods: Array<{ name: string; luck: string }>;
  taboos: ReturnType<typeof assessAlmanacTaboos>;
  screening: ReturnType<typeof screenAlmanac>;
  baziMatch?: BaziElementMatch;
  preference: { isWeekend: boolean; matchesWeekend: boolean };
  hours: Array<{
    name: string;
    range: string;
    ganzhi: string;
    effectiveDayGanZhi?: string;
    twelveStar: string;
    match: Match;
    screening: ReturnType<typeof screenAlmanac>;
    baziMatch?: BaziElementMatch;
    preference: { withinWorkHours: boolean; preferredTime: boolean };
  }>;
}

/** 结合建除十二神、黄黑道、核心吉凶神煞、二十八宿、参与人初筛及可选八字喜忌生成结构化择日分级与吉时推荐。 */
export function buildAlmanacRecommendations(days: readonly DayForRecommendation[], trailingNextDay?: DayForRecommendation) {
  const evaluated = days.map((day, dayIndex) => {
    const nextDay = days[dayIndex + 1] ?? (dayIndex === days.length - 1 ? trailingNextDay : undefined);
    const nextDayRestricted = Boolean(
      nextDay
      && (nextDay.screening.status === '有明确限制'
        || nextDay.taboos.some((t) => t.name === '月破' || t.name === '岁破')
        || nextDay.dayOfficer === '破'),
    );
    const keyAuspiciousGods = day.gods.filter((g) => MAJOR_AUSPICIOUS_GODS.has(g.name)).map((g) => g.name);
    const orthodoxMajorTaboos = day.taboos.filter((t) => t.basis !== '通书民俗避忌');
    const folkTaboos = day.taboos.filter((t) => t.basis === '通书民俗避忌');
    const majorTabooGods = day.taboos.map((taboo) => taboo.name);
    // 月破与大耗同由日支对冲月建而来，排序只扣一次。
    const majorTabooCount = new Set(orthodoxMajorTaboos.map((t) => (t.name === '大耗' ? '月破' : t.name))).size;
    const festival = lunarFestival(day.lunarDate);
    const hasDominantDayConflict = day.screening.reasons.some(r => relationSignals.get(r)?.dominant);
    const isHuangdao = isHuangdaoStar(day.twelveStar);
    const starLuck = day.traditionalFacts.twentyEightStar.luck;
    const DAYTIME_BRANCHES = new Set(['卯', '辰', '巳', '午', '未', '申', '酉']);
    const civilDayBranch = day.ganzhi?.day?.[1] ?? '';
    // 两派共用的逐时清筛。通书民俗项只经各自的 day / nextDay 输入影响当日及晚子。
    // 先核完所有时段，再排序；展示上限不得决定是否有吉时。
    const blocks = new Set<string>();
    const reject = (why: string): never[] => { blocks.add(why); return []; };
    const bestHours = day.hours.flatMap((hour) => {
      const { screening: { status }, preference, match, ganzhi, twelveStar, effectiveDayGanZhi } = hour;
      if (!preference.withinWorkHours) return [];
      if (status === '有明确限制' || match.restriction) return reject('时段初筛限制');
      const { dayBreak, wuBuYu } = shichenCautions(ganzhi, effectiveDayGanZhi ?? day.ganzhi?.day);
      const listed = status === '未见已列限制', supported = match.support.length > 0;
      const hourBranch = ganzhi[1] ?? '';
      const effectiveKongWang = effectiveDayGanZhi ? getVoidBranches(effectiveDayGanZhi) : day.traditionalFacts.kongWang;
      const isVoidHour = Boolean(effectiveKongWang?.includes(hourBranch));
      const civilDayClash = hour.name === '晚子时' && Boolean(civilDayBranch && isLiuchong(hourBranch, civilDayBranch));
      const participantPo = hour.screening.reasons.some(r => relationSignals.get(r)?.hasPo);
      const isZaoZi = hour.name === '早子时';
      const huangdao = isHuangdaoStar(twelveStar);
      const hasDominantConflict = hour.screening.reasons.some(r => relationSignals.get(r)?.dominant);
      if (hour.name === '晚子时' && (nextDayRestricted || civilDayClash)) return reject('晚子冲日或次日受限');
      if (hasDominantConflict) return reject('参与人冲刑害破覆盖至少半数候选时长');
      if (!huangdao) return reject('黑道');
      if (isZaoZi) return reject('早子');
      if (dayBreak || wuBuYu) return reject(dayBreak ? '日破时' : '五不遇时');
      if (isVoidHour) return reject('日旬空');
      const effectiveStem = (effectiveDayGanZhi ?? day.ganzhi?.day)?.[0] ?? '';
      if (JIE_LU_BY_STEM[effectiveStem]?.includes(hourBranch)) return reject('截路空亡');
      const timePrior = DAYTIME_BRANCHES.has(hourBranch) ? 12 : hour.name === '晚子时' ? -24 : -10;
      const score = (listed ? supported ? 10 : 2 : 0) + (supported ? 6 : -4) + 4
        + timePrior + (participantPo ? -10 : 0) + (preference.preferredTime ? 3 : 0) + (hour.baziMatch?.scoreDelta ?? 0);
      const hourCautions = [
        hour.name === '晚子时' && '次日干支日界',
        !supported && '原始时宜未明确列宜',
      ].filter((item): item is string => Boolean(item));
      return [{ score, hour: {
        name: hour.name, range: hour.range, ganzhi, twelveStar, huangdao, status,
        ...(hourCautions.length ? { hourCautions } : {}),
        ...(hour.baziMatch ? { baziMatchSummary: hour.baziMatch.summary } : {}),
      } }];
    }).sort((a, b) => b.score - a.score).map(({ hour }) => hour);
    const w = reference.rankWeights;
    const closedPenalty = day.dayOfficer === '闭' && !day.match.support.length ? -15 : 0;
    const holidayPenalty = festival ? -10 : 0;
    const folkTabooPenalty = folkTaboos.length * -4;
    const dominantConflictPenalty = hasDominantDayConflict ? -6 : 0;
    const rankScore = w.status[day.screening.status] + (day.match.support.length ? w.support : 0)
      + (day.match.caution.length ? w.caution : 0) + w.taboo * majorTabooCount + folkTabooPenalty
      + w.auspicious * Math.min(3, keyAuspiciousGods.length) + (isHuangdao ? w.huangdao : 0)
      + (FAVORABLE_OFFICERS.has(day.dayOfficer) ? w.favorableOfficer : 0) + (CAUTION_OFFICERS.has(day.dayOfficer) ? w.cautionOfficer : 0)
      + closedPenalty + holidayPenalty + dominantConflictPenalty
      + (starLuck === '吉' ? w.goodStar : 0) + (day.preference.matchesWeekend ? w.weekend : 0) + (day.baziMatch?.scoreDelta ?? 0);
    const hasTopBlessing = keyAuspiciousGods.some((name) => reference.topBlessings.includes(name));
    const hasPrimaryBaziClash = Boolean(day.baziMatch?.hasPrimaryUnfavorable);
    const timeLimit = day.screening.reasons.find(reason => reason.source === '时段限制' && reason.strength === '明确限制');
    const bestHoursReason = bestHours.length ? undefined : timeLimit?.text
      ?? `所选时窗未筛出可用黄道时辰${blocks.size ? `（${[...blocks].join('、')}）` : ''}`;
    const tier: '优选' | '次选' | '慎用' =
      day.screening.status === '未见已列限制'
      && bestHours.length > 0
      && majorTabooGods.length === 0
      && !festival
      && !CAUTION_OFFICERS.has(day.dayOfficer)
      && day.dayOfficer !== '危'
      && !hasPrimaryBaziClash
      && (isHuangdao || hasTopBlessing)
        ? '优选'
        : day.screening.status !== '有明确限制'
          && orthodoxMajorTaboos.length === 0
          && !CAUTION_OFFICERS.has(day.dayOfficer)
          && !(bestHours.length === 0 && (folkTaboos.length > 0 || hasPrimaryBaziClash))
          ? '次选'
          : '慎用';
    return {
      date: day.date,
      weekday: day.weekday,
      lunarDate: day.lunarDate,
      tier,
      rankScore,
      huangdao: isHuangdao,
      dayOfficer: day.dayOfficer,
      keyAuspiciousGods,
      majorTabooGods,
      ...(day.baziMatch ? { baziMatchSummary: day.baziMatch.summary } : {}),
      bestHours,
      ...(bestHoursReason ? { bestHoursReason } : {}),
    };
  });
  const hasMajorBreakTaboo = (d: (typeof evaluated)[number]) =>
    d.majorTabooGods.some((g) => g === '岁破' || g === '月破') ? 1 : 0;
  const tierOrder = { 优选: 0, 次选: 1, 慎用: 2 };
  const sorted = evaluated.sort((a, b) =>
    tierOrder[a.tier] - tierOrder[b.tier]
    || hasMajorBreakTaboo(a) - hasMajorBreakTaboo(b)
    || Number(!a.bestHours.length) - Number(!b.bestHours.length)
    || (b.rankScore - a.rankScore)
    || a.date.localeCompare(b.date));
  return {
    preferredDays: sorted.filter((d) => d.tier === '优选'),
    secondaryDays: sorted.filter((d) => d.tier === '次选'),
    cautionDays: sorted.filter((d) => d.tier === '慎用'),
    ranked: sorted,
    rule: reference.rule,
  };
}
