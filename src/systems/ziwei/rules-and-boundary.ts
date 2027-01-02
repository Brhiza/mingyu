import type { z } from 'zod';
import { inputError } from '../../core/domain-error-base';
import type { ziweiIndependentInput } from '../../schemas/index';
import { trueSolarTime } from '../astronomy/true-solar';
import { selectZiweiClassics } from '../classics/ziwei';
import { parseQuestionContext, type QuestionTopic } from '../question-context';
import { resolveIsMinor } from '../minor-guard';
import { alternateDstClock, previousShichenLongitude, shichenBoundaryMinutes, shichenLongitudeWindow } from '../shared/natal-boundary';
import { parseIsoTimestamp, getCivilDateTimeAtFixedOffset, HOUR_MS } from '../shared/civil-time';
import { natalAge, natalCivilDay } from '../shared/natal-age';
import type { ZiweiExactData } from '../ziwei';
import { timeIndex, restoreZiweiFlowClock, readZiweiHoroscope, readNatalAstrolabe } from './horoscope-sampler';
import catalog from './data/independent-ziwei-catalog.json';
import copy from './data/prompt-copy.json';
import { resolveZiweiRules } from '../defaults';
import { formatZiweiDstWarning, formatZiweiRulesSummary } from './rule-summary';
export { formatZiweiRulesSummary, mutagenLabels } from './rule-summary';

type Input = z.infer<typeof ziweiIndependentInput>;
export type ZiweiPromptOptions = Input['prompt'];
export type ZiweiTopic = NonNullable<NonNullable<ZiweiPromptOptions>['topic']>;

export const ZIWEI_TOPIC_PALACE_HINTS = catalog.ZIWEI_TOPIC_PALACE_HINTS as Partial<Record<ZiweiTopic, readonly string[]>>;
export const ZIWEI_QUESTION_TOPIC_MAP: Partial<Record<QuestionTopic, ZiweiTopic>> = {
  ganqing: 'relationship',
  caifu: 'investment-partnership',
  shiye: 'career-wealth',
  guaishen: 'health',
  academic: 'study',
  family: 'family',
  house: 'home-move',
  travel: 'settle-relocate',
  litigation: 'social',
  social: 'social',
  decision: 'growth',
};
export const topicLabels: Record<ZiweiTopic, string> = copy.topicLabels;
export const topicFocus: Record<ZiweiTopic, string> = copy.topicFocus;
export const schoolTasks = copy.schoolTasks;
export const MINOR_SUPPRESSED_TOPICS = new Set<ZiweiTopic>([
  'relationship',
  'relationship-push',
  'relationship-decision',
  'reconciliation-decision',
]);

export function validateCandidateReferenceTime(timestamp: number, endTimestamp: number, selected: boolean) {
  if (timestamp < endTimestamp - 1000) {
    throw inputError(selected ? '运限参考时刻不得早于所选出生区间内的最晚候选瞬时。' : '运限参考时刻不得早于任一出生候选瞬时。', 'referenceTime');
  }
}

export { formatZiweiStarLabel, formatZiweiPalaceNameTag } from './palace-utils';

/** Collect major star names from 命宫/身宫, falling back to all natal palaces if empty. */
export function collectZiweiMajorStars(
  palaces: ReadonlyArray<{ name: string; isBodyPalace?: boolean; majorStars: ReadonlyArray<{ name: string }> }>,
): string[] {
  const focus = palaces
    .filter((p) => p.name === '命宫' || p.isBodyPalace)
    .flatMap((p) => p.majorStars.map((s) => s.name));
  return focus.length ? focus : palaces.flatMap((p) => p.majorStars.map((s) => s.name));
}

export function selectZiweiClassicsForPalaces(
  palaces: ReadonlyArray<{
    name: string;
    isBodyPalace?: boolean;
    majorStars: ReadonlyArray<{ name: string; mutagen?: string }>;
    minorStars?: ReadonlyArray<{ name: string; mutagen?: string }>;
    adjectiveStars?: ReadonlyArray<{ name: string; mutagen?: string }>;
  }>,
  opts?: { topic?: ZiweiTopic; schools?: readonly string[]; isUnknownTime?: boolean },
) {
  const topicHints = opts?.topic ? ZIWEI_TOPIC_PALACE_HINTS[opts.topic] ?? [] : [];
  const isFocalPalace = (p: { name: string; isBodyPalace?: boolean }) =>
    p.name === '命宫' || Boolean(p.isBodyPalace) || topicHints.some((hint) => p.name.includes(hint));
  const focalPalaces = palaces.filter(isFocalPalace);
  const targetPalaces = focalPalaces.length ? focalPalaces : palaces;
  const focalStars = targetPalaces.flatMap((p) => p.majorStars.map((s) => s.name));
  const allStarsOf = (p: typeof palaces[number]) => [
    ...p.majorStars,
    ...(p.minorStars ?? []),
    ...(p.adjectiveStars ?? []),
  ];
  const hasZiFuSamePalace = palaces.some((p) => {
    const names = new Set(p.majorStars.map((s) => s.name));
    return names.has('紫微') && names.has('天府');
  });
  const hasHuoTanSamePalace = palaces.some((p) => {
    const names = new Set(allStarsOf(p).map((s) => s.name));
    return names.has('贪狼') && (names.has('火星') || names.has('铃星'));
  });
  const mingIdx = palaces.findIndex((p) => p.name === '命宫');
  const sanFangIndices = mingIdx >= 0 ? [mingIdx, (mingIdx + 4) % 12, (mingIdx + 8) % 12, (mingIdx + 6) % 12] : [];
  const sanFangNames = new Set(
    sanFangIndices.flatMap((idx) => (palaces[idx] ? allStarsOf(palaces[idx]).map((s) => s.name) : [])),
  );
  const hasChangQuOrFuBiFocus =
    (sanFangNames.has('文昌') && sanFangNames.has('文曲'))
    || (sanFangNames.has('左辅') && sanFangNames.has('右弼'));
  const hasYangTuoJiaJi = palaces.some((p, idx) => {
    const cur = allStarsOf(p);
    if (!cur.some((s) => s.mutagen === '忌')) return false;
    const prev = palaces[(idx + 11) % 12];
    const next = palaces[(idx + 1) % 12];
    if (!prev || !next) return false;
    const prevNames = new Set(allStarsOf(prev).map((s) => s.name));
    const nextNames = new Set(allStarsOf(next).map((s) => s.name));
    return (prevNames.has('擎羊') && nextNames.has('陀罗')) || (prevNames.has('陀罗') && nextNames.has('擎羊'));
  });
  const hasLuMaFocus = focalPalaces.some((p) => {
    const all = allStarsOf(p);
    const names = new Set(all.map((s) => s.name));
    const hasLu = names.has('禄存') || all.some((s) => s.mutagen === '禄');
    return hasLu && names.has('天马');
  }) || ((sanFangNames.has('禄存') || sanFangIndices.some((idx) => palaces[idx] && allStarsOf(palaces[idx]).some((s) => s.mutagen === '禄'))) && sanFangNames.has('天马'));
  const hasVoidStarFocus = focalPalaces.some((p) =>
    allStarsOf(p).some((s) => s.name === '地空' || s.name === '天空' || s.name === '截空' || s.name === '截路' || s.name === '旬空'),
  );
  const starPool = focalStars.length ? focalStars : collectZiweiMajorStars(palaces);
  return selectZiweiClassics(starPool, 8, {
    hasZiFuSamePalace,
    hasHuoTanSamePalace,
    hasChangQuOrFuBiFocus,
    hasYangTuoJiaJi,
    hasLuMaFocus,
    hasVoidStarFocus,
    isUnknownTime: opts?.isUnknownTime,
    schools: opts?.schools,
    topicLabel: opts?.topic ? topicLabels[opts.topic] : undefined,
  });
}

export const DEFAULT_ZIWEI_RULE_SUMMARY = formatZiweiRulesSummary(resolveZiweiRules());

export function resolveZiweiAgeInfo(data: ZiweiExactData, referenceTime?: string, nominalAge = data.reference?.layers.age.nominalAge) {
  const birth = natalCivilDay(data.basis.utcDateTime, data.input.birth);
  const instant = data.reference?.utcTimestamp ?? parseIsoTimestamp(referenceTime ?? '');
  const ref = Number.isFinite(instant) ? natalCivilDay(instant, data.input.birth) : undefined;
  const { anchor, isMinor } = natalAge(birth, ref);
  const rule = data.basis.rules.ageDivide === 'birthday' ? '公历生日' : '农历正月初一';
  return { ageAnchorText: anchor(nominalAge, rule), isMinor, birthYear: birth.year, ref, refYear: ref?.year };
}

export function resolveZiweiFocusContext(question: string, options: ZiweiPromptOptions | undefined, isMinor: boolean) {
  const effectiveMinor = isMinor || resolveIsMinor({ question });
  const rawTopic: ZiweiTopic = options?.topic ?? 'life';
  const topic: ZiweiTopic = effectiveMinor && MINOR_SUPPRESSED_TOPICS.has(rawTopic) ? 'growth' : rawTopic;
  const parsedQuestion = parseQuestionContext(question);
  const inferred = ZIWEI_QUESTION_TOPIC_MAP[parsedQuestion.inferredTopic] ?? 'life';
  const focusTopic: ZiweiTopic = topic !== 'life'
    ? topic
    : (effectiveMinor && MINOR_SUPPRESSED_TOPICS.has(inferred) ? 'growth' : inferred);
  const isCompetitionQuery = focusTopic === 'career-wealth' || focusTopic === 'job-change' || focusTopic === 'startup-partnership'
    || /竞聘|晋升|竞争|小人|上级|考官|评委/u.test(question);
  const defaultPalaces = effectiveMinor ? ['财帛', '官禄', '父母', '福德', '迁移'] : ['财帛', '官禄', '夫妻', '迁移'];
  const focusPalaceNames = [...new Set([
    '命宫', '身宫',
    ...(focusTopic !== 'life' ? (ZIWEI_TOPIC_PALACE_HINTS[focusTopic] ?? defaultPalaces) : defaultPalaces),
    ...(isCompetitionQuery ? ['仆役', '父母', '迁移'] : []),
  ])];
  return { topic, focusTopic, focusPalaceNames, inferredQuestionTopic: parsedQuestion.inferredTopic, allQuestionTopics: parsedQuestion.allTopics ?? [], isMinor: effectiveMinor };
}

async function formatZiweiAdjAnchor(
  data: ZiweiExactData,
  adjacent: { year: number; month: number; day: number; hour: number },
  utcMs: number,
  refTs?: number,
  isMinor = false,
) {
  const branchNames = ['早子', '丑', '寅', '卯', '辰', '巳', '午', '未', '申', '酉', '戌', '亥', '晚子'] as const;
  const adjIdx = timeIndex(adjacent.hour);
  // 年月交节按瞬时，换时及晚子日界只作用于盘面钟表，统一交给主引擎。
  const adj = readNatalAstrolabe(adjacent, adjIdx, data.input.gender, data.basis.rules, utcMs);
  const palaceStars = (name: string) => {
    const p = adj.palaces.find((pal) => pal.name === name);
    if (!p) return '无';
    if (p.majorStars.length) return p.majorStars.map((s) => s.name).join('·');
    const opp = adj.palaces[(p.index + 6) % 12];
    const oppStr = opp?.majorStars.map((s) => s.name).join('·') || '';
    return oppStr ? `空(借${oppStr})` : '空宫';
  };
  let decNote = '';
  const birth = data.input.birth;
  const clock = refTs !== undefined && refTs >= utcMs ? restoreZiweiFlowClock(data) : undefined;
  if (refTs !== undefined && clock) {
    // 备选时辰可能跨农历年界，必须对备选本命盘独立定位。
    const { horoscope } = await readZiweiHoroscope(adj, clock, refTs, natalCivilDay(data.basis.utcDateTime, birth));
    const { decadal, age } = horoscope;
    const p = adj.palaces[decadal.index]!;
    decNote = `；虚岁${age.nominalAge}岁${decadal.name}${p.name}${p.heavenlyStem}${p.earthlyBranch}(${decadal.range.join('–')}岁·禄${decadal.mutagen[0]}/忌${decadal.mutagen[3]})`;
  }
  const classChanged = adj.fiveElementsClass !== data.natal.fiveElementsClass;
  const changeNote = classChanged
    ? '两盘主星与局数皆变'
    : `两盘宫位与主星重排（五行局同为${adj.fiveElementsClass}）`;
  const birthMutagenDiff = (() => {
    const pick = (palaces: typeof adj.palaces) => ['禄', '权', '科', '忌'].map((m) => {
      const hit = palaces.flatMap((p) => [...p.majorStars, ...p.minorStars].filter((s) => s.mutagen === m).map((s) => `${s.name}@${p.name}`));
      return `${m}${hit[0] ?? '无'}`;
    }).join('/');
    const cur = pick(data.natal.palaces);
    const next = pick(adj.palaces);
    return cur === next ? '生年四化宫位不变' : `备选生年四化：${next}`;
  })();
  return `邻近${branchNames[adjIdx]}时备选对照：命宫${adj.earthlyBranchOfSoulPalace}（${palaceStars('命宫')}）、官禄（${palaceStars('官禄')}）、财帛（${palaceStars('财帛')}）、${isMinor ? '人际互动位' : '夫妻'}（${palaceStars('夫妻')}）、迁移（${palaceStars('迁移')}）、田宅（${palaceStars('田宅')}）、身宫${adj.earthlyBranchOfBodyPalace}、${adj.fiveElementsClass}${decNote}；${birthMutagenDiff}（换盘提醒：${changeNote}，如核实须按备选重排）。`;
}

export async function buildZiweiBoundaryAndDstNotices(data: ZiweiExactData, refTs?: number, isMinor = false) {
  const dstHasWarn = 'chinaDstWarning' in data.basis && Boolean(data.basis.chinaDstWarning);
  const boundaryClockNotice = await (async () => {
    if (data.basis.trueSolarCorrection || data.input.birth.clock.kind !== 'exact') return '';
    const m = data.basis.correctedLocalDateTime.match(/T(\d{2}):(\d{2})(?::(\d{2}))?/);
    if (!m) return '';
    const hour = Number(m[1]);
    const minute = Number(m[2]);
    const second = Number(m[3] ?? '0');
    const { minDist } = shichenBoundaryMinutes(hour, minute);
    if (minDist > 35) return '';
    const refIsoMs = parseIsoTimestamp(data.basis.utcDateTime);
    const lonWin = Number.isFinite(refIsoMs)
      ? shichenLongitudeWindow(refIsoMs, data.basis.timezone, hour, minute, second)
      : undefined;
    const eotMin = lonWin ? Math.round(lonWin.eot) : Math.round(trueSolarTime(new Date(refIsoMs), 120).equationOfTimeMinutes);
    const lonBoundsNote = lonWin
      ? `（约${lonWin.west.label}以西退入前一时辰，约${lonWin.east.label}以东进入下一时辰${lonWin.dateLineNote ? `；${lonWin.dateLineNote}` : ''}）`
      : '';
    let adjLine = '';
    if (!dstHasWarn && minDist <= 20) {
      const shift = hour % 2 === 1 ? -HOUR_MS : HOUR_MS;
      const adjacent = getCivilDateTimeAtFixedOffset(new Date(parseIsoTimestamp(`${data.basis.correctedLocalDateTime}Z`) + shift), 0);
      adjLine = `\n${await formatZiweiAdjAnchor(data, adjacent, refIsoMs, refTs, isMinor)}`;
    }
    return `\n⚠️ 临界时辰：距邻近换时仅 ${minDist} 分钟，叠加经度差与当日均时差（约${eotMin >= 0 ? '+' : ''}${eotMin}分）或跨时换命宫${lonBoundsNote}，请核对出生地经度。${adjLine}`;
  })();

  const warning = 'chinaDstWarning' in data.basis && data.basis.chinaDstWarning;
  const dstHeaderNotice = warning
    ? await (async () => {
        const base = formatZiweiDstWarning(warning);
        const alternate = !data.basis.trueSolarCorrection && alternateDstClock(data.basis.localDateTime);
        if (!alternate) return `\n⚠️ ${base}。`;
        const { adjacent, timestamp, crosses, shifted: { hour: shiftedH, minute, second } } = alternate;
        const cut = crosses && minute <= 25
          ? previousShichenLongitude(parseIsoTimestamp(data.basis.utcDateTime), data.basis.timezone, minute + second / 60)
          : null;
        const shiftHint = crosses
          ? `（若按夏令时减1小时为${String(shiftedH).padStart(2, '0')}:${String(minute).padStart(2, '0')}将退入前一时辰重排命身宫，须先核实出生是否属夏令时${cut ? `；即使非夏令时，叠均时${cut.eot >= 0 ? '+' : ''}${cut.eot.toFixed(1)}分，${cut.label}以西折真太阳时亦退入前一时辰` : ''}）`
          : `（若按夏令时减1小时为${String(shiftedH).padStart(2, '0')}:${String(minute).padStart(2, '0')}，临近换时边界，另核经度与均时差）`;
        const adjLine = `\n${await formatZiweiAdjAnchor(data, adjacent, timestamp, refTs, isMinor)}`;
        return `\n⚠️ ${base}${shiftHint}。${adjLine}`;
      })()
    : '';

  return { boundaryClockNotice, dstHeaderNotice };
}
