import type { participantProfile } from './participants';
import { getBranchWuxing, getStemWuxing } from '../ganzhi-foundation';
import { EARTHLY_BRANCHES, HEAVENLY_STEMS, getStemYinYang, isKe } from '../calendar';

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
export function screenAlmanac(match: Match, branch: string, participants: Participant[], options: { scope: 'day' | 'hour'; special?: string[]; boundary?: string; noUsableHours?: boolean; participantReasons?: readonly Reason[]; strict?: boolean; gods?: Array<{ name: string }> }) {
  const reasons: Reason[] = [];
  if (match.caution.length) reasons.push({ source: '事项忌项', text: `原始忌项命中：${match.caution.join('、')}`, strength: '明确限制' });
  if (match.restriction) reasons.push({ source: '通用限制', text: match.restriction, strength: '明确限制' });
  for (const text of options.special ?? []) reasons.push({ source: '四离四绝', text, strength: '明确限制' });
  const strict = options.strict === true;
  if (strict) {
    const major = options.gods?.filter(({ name }) => MAJOR_TABOO_GODS.has(name) && name !== '四离' && name !== '四绝');
    if (major?.length) reasons.push({ source: '主要大煞', text: major.map(({ name }) => name).join('、'), strength: '明确限制' });
  }
  const strength = strict ? '明确限制' : '条件提示';
  if (options.boundary) reasons.push({ source: '交节', text: options.boundary, strength });
  if (options.scope === 'day' && !match.support.length) reasons.push({ source: '事项未明确列宜', text: strict ? '原始宜项未明确列出当前事项' : '原始宜项未命中当前事项，结合具体活动场景酌情取用', strength });
  if (options.noUsableHours) reasons.push({ source: '时段限制', text: '所选时间范围内未筛出没有明确限制的时辰', strength: '条件提示' });
  reasons.push(...(options.participantReasons ?? participantScreeningReasons(branch, participants, options.scope)));
  return { status: reasons.some((reason) => reason.strength === '明确限制') ? '有明确限制' as const : reasons.length ? '需要核对' as const : '未见已列限制' as const,
    reasons, limitation: strict ? '当前为严格初筛，仅按已列规则核对。' : '仅按已列规则初筛，不等于完整择日、现实适宜或成功率。' };
}

/** 时辰层的传统扣分因素，以该时辰实际采用的日干支为准。 */
export function almanacHourCautions(hourGanZhi: string, effectiveDayGanZhi?: string) {
  const dayBranchIdx = EARTHLY_BRANCHES.indexOf(effectiveDayGanZhi?.[1] ?? '');
  const dayBreak = dayBranchIdx >= 0 && EARTHLY_BRANCHES.indexOf(hourGanZhi[1]) === (dayBranchIdx + 6) % 12;
  const dayStem = effectiveDayGanZhi?.[0], hourStem = hourGanZhi[0];
  const wuBuYu = !!dayStem && HEAVENLY_STEMS.includes(dayStem) && HEAVENLY_STEMS.includes(hourStem)
    && getStemYinYang(hourStem) === getStemYinYang(dayStem) && isKe(getStemWuxing(hourStem), getStemWuxing(dayStem));
  return { dayBreak, wuBuYu };
}

const MAJOR_AUSPICIOUS_GODS = new Set(['天德', '月德', '天德合', '月德合', '天赦', '天愿', '岁德', '岁德合', '三合', '六合', '母仓', '五富', '天喜', '益后', '续世']);
const MAJOR_TABOO_GODS = new Set(['岁破', '月破', '大耗', '四离', '四绝', '受死', '往亡', '十恶大败', '杨公忌', '三娘煞', '五墓', '天吏', '致死']);
const HUANGDAO_STARS = new Set(['青龙', '明堂', '金匮', '天德', '玉堂', '司命']);
const FAVORABLE_OFFICERS = new Set(['成', '开', '定', '满']);
const CAUTION_OFFICERS = new Set(['破', '闭']);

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
    if (ug.favorable.includes(stemElement)) {
      favorableHits.push(`干${ganzhi[0]}(${stemElement})喜用`);
      personDelta += 4;
    } else if (ug.primaryUnfavorable.includes(stemElement) || ug.unfavorable.includes(stemElement)) {
      const isPrimary = ug.primaryUnfavorable.includes(stemElement);
      if (isPrimary) hasPrimaryUnfavorable = true;
      unfavorableHits.push(`干${ganzhi[0]}(${stemElement})${isPrimary ? '主忌神' : '忌神'}`);
      personDelta -= isPrimary ? 5 : 3;
    }
    if (ug.favorable.includes(branchElement)) {
      favorableHits.push(`支${ganzhi[1]}(${branchElement})喜用`);
      personDelta += 5;
    } else if (ug.primaryUnfavorable.includes(branchElement) || ug.unfavorable.includes(branchElement)) {
      const isPrimary = ug.primaryUnfavorable.includes(branchElement);
      if (isPrimary) hasPrimaryUnfavorable = true;
      unfavorableHits.push(`支${ganzhi[1]}(${branchElement})${isPrimary ? '主忌神' : '忌神'}`);
      personDelta -= isPrimary ? 6 : 3;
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
    const majorTabooGods = day.gods.filter((g) => MAJOR_TABOO_GODS.has(g.name)).map((g) => g.name);
    const isHuangdao = HUANGDAO_STARS.has(day.twelveStar);
    const starLuck = day.traditionalFacts.twentyEightStar.luck;
    const cautionsFor = (hour: DayForRecommendation['hours'][number]) =>
      almanacHourCautions(hour.ganzhi, hour.effectiveDayGanZhi ?? day.ganzhi?.day);
    const bestHours = day.hours
      .filter((h) => h.screening.status !== '有明确限制' && h.preference.withinWorkHours)
      .sort((a, b) => {
        const scoreHour = (h: typeof a) => {
          const { dayBreak, wuBuYu } = cautionsFor(h);
          return (h.screening.status === '未见已列限制' && h.match.support.length ? 10 : h.screening.status === '未见已列限制' ? 2 : 0)
          + (h.match.support.length ? 6 : -4)
          + (HUANGDAO_STARS.has(h.twelveStar) ? 4 : 0)
          + (dayBreak ? -12 : 0)
          + (wuBuYu ? -10 : 0)
          + (h.preference.preferredTime ? 3 : 0)
          + (h.baziMatch?.scoreDelta ?? 0);
        };
        return scoreHour(b) - scoreHour(a);
      })
      .slice(0, 4)
      .map((h) => {
        const { dayBreak, wuBuYu } = cautionsFor(h);
        const hourCautions = [
          ...(dayBreak ? ['日破时'] : []),
          ...(wuBuYu ? ['五不遇时'] : []),
          ...(!h.match.support.length ? ['原始时宜未明确列宜'] : []),
        ];
        return {
          name: h.name,
          range: h.range,
          ganzhi: h.ganzhi,
          twelveStar: h.twelveStar,
          huangdao: HUANGDAO_STARS.has(h.twelveStar),
          status: h.screening.status,
          ...(hourCautions.length ? { hourCautions } : {}),
          ...(h.baziMatch ? { baziMatchSummary: h.baziMatch.summary } : {}),
        };
      });
    let rankScore = 0;
    if (day.screening.status === '未见已列限制') rankScore += 40;
    else if (day.screening.status === '需要核对') rankScore += 15;
    else rankScore -= 40;
    if (day.match.support.length) rankScore += 20;
    if (day.match.caution.length) rankScore -= 25;
    if (majorTabooGods.length) rankScore -= 20 * majorTabooGods.length;
    if (keyAuspiciousGods.length) rankScore += 6 * Math.min(3, keyAuspiciousGods.length);
    if (isHuangdao) rankScore += 8;
    if (FAVORABLE_OFFICERS.has(day.dayOfficer)) rankScore += 6;
    if (CAUTION_OFFICERS.has(day.dayOfficer)) rankScore -= 15;
    if (starLuck === '吉') rankScore += 4;
    if (day.preference.matchesWeekend) rankScore += 5;
    if (day.baziMatch) rankScore += day.baziMatch.scoreDelta;
    const hasTopBlessing = keyAuspiciousGods.some((g) => ['天德', '月德', '天赦', '天德合', '月德合'].includes(g));
    const hasPrimaryBaziClash = Boolean(day.baziMatch?.hasPrimaryUnfavorable);
    const tier: '优选' | '次选' | '慎用' =
      day.screening.status === '未见已列限制'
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
    };
  });
  const sorted = [...evaluated].sort((a, b) => b.rankScore - a.rankScore || a.date.localeCompare(b.date));
  return {
    preferredDays: sorted.filter((d) => d.tier === '优选'),
    secondaryDays: sorted.filter((d) => d.tier === '次选'),
    cautionDays: sorted.filter((d) => d.tier === '慎用'),
    ranked: sorted,
    rule: '综合原始宜忌、参与人年日支冲克、四离四绝、岁破/月破/受死/十恶大败等大忌、天德/月德/天赦等吉神、建除十二神、黄黑道及二十八宿分级；优选须无明确限制且无大忌神煞。',
  };
}
