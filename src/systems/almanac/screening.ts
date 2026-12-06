import reference from './data/screening-reference.json';
import type { participantProfile } from './participants';
import { getBranchWuxing, getStemWuxing } from '../ganzhi-foundation';
import { isHuangdaoStar, shichenCautions } from '../shichen-facts';
import type { assessAlmanacTaboos } from './gods';

type Participant = Awaited<ReturnType<typeof participantProfile>>;
type Match = { support: string[]; caution: string[]; restriction: string | null };
type Reason = { source: '事项忌项' | '通用限制' | '参与人关系' | '四离四绝' | '交节' | '事项未明确列宜' | '时段限制' | '主要大煞'; text: string; strength: '明确限制' | '条件提示' };

export function participantScreeningReasons(branch: string, participants: Participant[], scope: 'day' | 'hour') {
  const reasons: Reason[] = [];
  for (const person of participants) {
    const record = person.relationsByBranch.find((item) => item.candidateBranch === branch);
    if (!record) throw new Error('参与人关系缺少候选地支。');
    const conflictSets = record.outcomes.map((outcome) => new Set(outcome.conflicts.map((conflict) => `${conflict.scope === 'year' ? '年支' : '日支'}${conflict.targetBranch}${conflict.type}${'detail' in conflict ? `（${conflict.detail}）` : ''}`)));
    const union = [...new Set(conflictSets.flatMap((set) => [...set]))];
    const common = union.filter((item) => conflictSets.every((set) => set.has(item)));
    const conditional = union.filter((item) => !common.includes(item));
    if (common.length) reasons.push({ source: '参与人关系', text: `${person.name}：候选${scope === 'day' ? '日' : '时'}支${branch}与${common.join('、')}`, strength: '明确限制' });
    if (conditional.length) reasons.push({ source: '参与人关系', text: `${person.name}：出生时段未定时，候选${scope === 'day' ? '日' : '时'}支${branch}可能与${conditional.join('、')}（仅部分出生候选触发）`, strength: '条件提示' });
  }
  return reasons;
}

/** 本次已迁移依据的初筛，结果不等于完整择日结论。 */
export function screenAlmanac(match: Match, branch: string, participants: Participant[], options: { scope: 'day' | 'hour'; taboos?: ReturnType<typeof assessAlmanacTaboos>; boundary?: string; noUsableHours?: boolean | '条件提示'; hourRestrictions?: { dayBreak: boolean; wuBuYu: boolean }; participantReasons?: readonly Reason[]; strict?: boolean }) {
  const reasons: Reason[] = [];
  if (match.caution.length) reasons.push({ source: '事项忌项', text: `原始忌项命中：${match.caution.join('、')}`, strength: '明确限制' });
  if (match.restriction) reasons.push({ source: '通用限制', text: match.restriction, strength: '明确限制' });
  for (const taboo of options.taboos ?? []) {
    reasons.push({ source: taboo.source, text: `${taboo.name}（${taboo.basis}）：${taboo.strength}`, strength: taboo.strength });
  }
  const strict = options.strict === true;
  const strength = strict ? '明确限制' : '条件提示';
  if (options.boundary) reasons.push({ source: '交节', text: options.boundary, strength });
  if (options.scope === 'day' && !match.support.length) reasons.push({ source: '事项未明确列宜', text: strict ? '原始宜项未明确列出当前事项' : '原始宜项未命中当前事项，结合具体活动场景酌情取用', strength });
  if (options.scope === 'hour' && strict) {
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
  traditionalFacts: { twentyEightStar: { name: string; luck: string } };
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
export function buildAlmanacRecommendations(days: readonly DayForRecommendation[]) {
  const evaluated = days.map((day) => {
    const keyAuspiciousGods = day.gods.filter((g) => MAJOR_AUSPICIOUS_GODS.has(g.name)).map((g) => g.name);
    const majorTabooGods = day.taboos.map((taboo) => taboo.name);
    // 月破与大耗同由日支对冲月建而来，排序只扣一次。
    const majorTabooCount = new Set(majorTabooGods.map((name) => name === '大耗' ? '月破' : name)).size;
    const isHuangdao = isHuangdaoStar(day.twelveStar);
    const starLuck = day.traditionalFacts.twentyEightStar.luck;
    const bestHours = day.hours.flatMap((hour) => {
      const { screening: { status }, preference, match, ganzhi, twelveStar, effectiveDayGanZhi } = hour;
      if (status === '有明确限制' || !preference.withinWorkHours) return [];
      const listed = status === '未见已列限制', supported = match.support.length > 0;
      const { dayBreak, wuBuYu } = shichenCautions(ganzhi, effectiveDayGanZhi ?? day.ganzhi?.day);
      const huangdao = isHuangdaoStar(twelveStar);
      const score = (listed ? supported ? 10 : 2 : 0) + (supported ? 6 : -4) + (huangdao ? 4 : 0)
        + (dayBreak ? -12 : 0) + (wuBuYu ? -10 : 0) + (preference.preferredTime ? 3 : 0) + (hour.baziMatch?.scoreDelta ?? 0);
      const hourCautions = [dayBreak && '日破时', wuBuYu && '五不遇时', !supported && '原始时宜未明确列宜']
        .filter((item): item is string => Boolean(item));
      return [{ score, hour: {
        name: hour.name, range: hour.range, ganzhi, twelveStar, huangdao, status,
        ...(hourCautions.length ? { hourCautions } : {}),
        ...(hour.baziMatch ? { baziMatchSummary: hour.baziMatch.summary } : {}),
      } }];
    }).sort((a, b) => b.score - a.score).slice(0, 4).map(({ hour }) => hour);
    const w = reference.rankWeights;
    const rankScore = w.status[day.screening.status] + (day.match.support.length ? w.support : 0)
      + (day.match.caution.length ? w.caution : 0) + w.taboo * majorTabooCount
      + w.auspicious * Math.min(3, keyAuspiciousGods.length) + (isHuangdao ? w.huangdao : 0)
      + (FAVORABLE_OFFICERS.has(day.dayOfficer) ? w.favorableOfficer : 0) + (CAUTION_OFFICERS.has(day.dayOfficer) ? w.cautionOfficer : 0)
      + (starLuck === '吉' ? w.goodStar : 0) + (day.preference.matchesWeekend ? w.weekend : 0) + (day.baziMatch?.scoreDelta ?? 0);
    const hasTopBlessing = keyAuspiciousGods.some((name) => reference.topBlessings.includes(name));
    const hasPrimaryBaziClash = Boolean(day.baziMatch?.hasPrimaryUnfavorable);
    const bestHoursReason = bestHours.length ? undefined : day.screening.reasons.find((reason) => reason.source === '时段限制');
    const tier: '优选' | '次选' | '慎用' =
      day.screening.status === '未见已列限制'
      && bestHours.length > 0
      && majorTabooGods.length === 0
      && !CAUTION_OFFICERS.has(day.dayOfficer)
      && day.dayOfficer !== '危'
      && !hasPrimaryBaziClash
      && (isHuangdao || hasTopBlessing)
        ? '优选'
        : day.screening.status !== '有明确限制' && majorTabooGods.length === 0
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
      ...(bestHoursReason?.strength === '明确限制' ? { bestHoursReason: bestHoursReason.text } : {}),
    };
  });
  const sorted = evaluated.sort((a, b) => b.rankScore - a.rankScore || a.date.localeCompare(b.date));
  return {
    preferredDays: sorted.filter((d) => d.tier === '优选'),
    secondaryDays: sorted.filter((d) => d.tier === '次选'),
    cautionDays: sorted.filter((d) => d.tier === '慎用'),
    ranked: sorted,
    rule: reference.rule,
  };
}
