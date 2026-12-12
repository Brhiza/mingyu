import type { z } from 'zod';
import { inputError } from '../../core/domain-error-base';
import type { ziweiIndependentInput } from '../../schemas/index';
import { trueSolarTime } from '../astronomy/true-solar';
import { selectZiweiClassics } from '../classics/index';
import { parseQuestionContext, type QuestionTopic } from '../question-context';
import { civilYmdFromIso, isMinorAge, resolveIsMinor } from '../minor-guard';
import { getLunarDayAt } from '../lunar-calendar';
import { addCivilDays, parseIsoTimestamp } from '../shared/civil-time';
import { getCivilDateTimeAtFixedOffset } from '../shared/fixed-offset-time';
import type { ZiweiExactData } from '../ziwei';
import { readNatalAstrolabe } from './horoscope-range';
import catalog from './data/independent-ziwei-catalog.json';
import copy from './data/prompt-copy.json';
import { getMutagensByStem, normalizeZiweiRules, type HeavenlyStem, type ZiweiEngineRules } from './index';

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
export const mutagenLabels: Record<ZiweiEngineRules['mutagenSchool'], string> = copy.mutagenLabels;

const algorithmLabels: Record<ZiweiEngineRules['algorithm'], string> = copy.algorithmLabels;
const plateLabels: Record<ZiweiEngineRules['plateType'], string> = copy.plateLabels;
const leapLabels: Record<ZiweiEngineRules['leapMonthMode'], string> = copy.leapLabels;
const yearDivideLabels: Record<ZiweiEngineRules['yearDivide'], string> = copy.yearDivideLabels;
const dayDivideLabels: Record<ZiweiEngineRules['dayDivide'], string> = copy.dayDivideLabels;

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

export function formatZiweiStarLabel(
  star: { name: string; brightness?: string; mutagen?: string },
  opts?: { parenBrightness?: boolean },
): string {
  const rawBright = star.brightness ?? '';
  const bright = rawBright === '不' ? '不得' : rawBright;
  const useParen = Boolean(opts?.parenBrightness || (rawBright === '不' && star.mutagen));
  const brightPart = bright ? (useParen ? `(${bright})` : bright) : '';
  return `${star.name}${brightPart}${star.mutagen ? `·化${star.mutagen}` : ''}`;
}

/** 格式化本命宫名并补齐“宫”字尾（避免命宫→命宫宫）。 */
export function formatZiweiPalaceNameTag(name?: string): string {
  if (!name) return '';
  return name.endsWith('宫') ? name : `${name}宫`;
}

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

export function formatZiweiRulesSummary(rules: ZiweiEngineRules): string {
  const brightnessLabels: Record<ZiweiEngineRules['brightnessSchool'], string> = {
    default: '标准庙旺',
    quanshu: '《全书》庙旺口径',
    zhongzhou: '中州星表庙旺口径',
  };
  return [
    `${algorithmLabels[rules.algorithm]}安星`,
    ...(rules.mutagenSchool !== 'default' ? [mutagenLabels[rules.mutagenSchool]] : []),
    ...(rules.brightnessSchool !== 'default' ? [brightnessLabels[rules.brightnessSchool]] : []),
    ...(rules.kuiYueMode === 'quanshu' ? ['《全书》辛年魁寅钺午'] : []),
    ...(rules.shangShiMode === 'fixed' ? ['伤使固定仆疾'] : rules.shangShiMode === 'zhongzhou' ? ['伤使阴男阳女互换'] : []),
    ...(rules.plateType !== 'heaven' ? [plateLabels[rules.plateType]] : []),
    ...(rules.tianmaMode !== 'year' ? ['月马'] : []),
    leapLabels[rules.leapMonthMode],
    `年分界=${yearDivideLabels[rules.yearDivide] ?? rules.yearDivide}，运限分界=${yearDivideLabels[rules.horoscopeDivide] ?? rules.horoscopeDivide}，晚子日界=${dayDivideLabels[rules.dayDivide] ?? rules.dayDivide}${rules.ageDivide === 'birthday' ? '，年龄分界=按生辰' : ''}`,
  ].join('；');
}

export const DEFAULT_ZIWEI_RULE_SUMMARY = formatZiweiRulesSummary(normalizeZiweiRules(undefined));

export function resolveZiweiAgeInfo(data: ZiweiExactData, referenceTime?: string) {
  const birthDateParts = data.basis.effectiveDate.split('-').map(Number);
  const [by, bm, bd] = birthDateParts;
  if (!Number.isFinite(by) || !Number.isFinite(bm) || !Number.isFinite(bd)) {
    return { ageAnchorText: '', isMinor: false, birthYear: NaN, refYear: NaN };
  }
  let refDateText = '';
  let ry = NaN;
  let rm = NaN;
  let rd = NaN;
  if (data.reference?.localDateTime) {
    refDateText = data.reference.localDateTime.slice(0, 10);
    [ry, rm, rd] = refDateText.split('-').map(Number);
  } else if (referenceTime) {
    const parsedRefTs = parseIsoTimestamp(referenceTime);
    if (Number.isFinite(parsedRefTs)) {
      const civil = getCivilDateTimeAtFixedOffset(new Date(parsedRefTs), data.basis.timezone);
      ry = civil.year;
      rm = civil.month;
      rd = civil.day;
      refDateText = `${ry}-${String(rm).padStart(2, '0')}-${String(rd).padStart(2, '0')}`;
    }
  }
  if (!refDateText || !Number.isFinite(ry)) {
    return {
      ageAnchorText: '',
      isMinor: isMinorAge({ year: by, month: bm, day: bd }, civilYmdFromIso(undefined, true)),
      birthYear: by,
      refYear: NaN,
    };
  }
  const passedBday = rm > bm || (rm === bm && rd >= bd);
  const exactAge = Math.max(0, ry - by - (passedBday ? 0 : 1));
  const nominalAge = data.reference?.layers.age.nominalAge ?? Math.max(1, ry - by + 1);
  return {
    ageAnchorText: `；基准${refDateText}（${exactAge}周岁/虚岁${nominalAge}岁）`,
    isMinor: exactAge < 16,
    birthYear: by,
    refYear: ry,
  };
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

function formatZiweiAdjAnchor(
  data: ZiweiExactData,
  adjIdx: number,
  tag: string,
  referenceTime?: string,
  sourceHour?: number,
) {
  const branchNames = ['早子', '丑', '寅', '卯', '辰', '巳', '午', '未', '申', '酉', '戌', '亥'] as const;
  const g = (data.input.gender === 'male' || data.input.gender === 'female') ? data.input.gender : 'male';
  let effDate = data.basis.effectiveDate;
  let utcMs = 'utcTimestamp' in data.basis && typeof data.basis.utcTimestamp === 'number'
    ? data.basis.utcTimestamp
    : parseIsoTimestamp(data.basis.correctedLocalDateTime);
  if (
    adjIdx === 11
    && ((sourceHour === 0) || (sourceHour === 23 && data.basis.rules.dayDivide === 'forward'))
  ) {
    const m = /^(-?\d+)-(\d{2})-(\d{2})$/u.exec(effDate.trim());
    if (m) {
      const prev = addCivilDays({ year: Number(m[1]), month: Number(m[2]), day: Number(m[3]) }, -1);
      effDate = `${String(prev.year).padStart(4, '0')}-${String(prev.month).padStart(2, '0')}-${String(prev.day).padStart(2, '0')}`;
    }
    utcMs -= 3_600_000;
  } else if (adjIdx === 0 && sourceHour === 22 && data.basis.rules.dayDivide === 'forward') {
    const m = /^(-?\d+)-(\d{2})-(\d{2})$/u.exec(effDate.trim());
    if (m) {
      const next = addCivilDays({ year: Number(m[1]), month: Number(m[2]), day: Number(m[3]) }, 1);
      effDate = `${String(next.year).padStart(4, '0')}-${String(next.month).padStart(2, '0')}-${String(next.day).padStart(2, '0')}`;
    }
    utcMs += 3_600_000;
  }
  const adj = readNatalAstrolabe(effDate, adjIdx, g, data.basis.rules, utcMs);
  const palaceStars = (name: string) => {
    const p = adj.palaces.find((pal) => pal.name === name);
    if (!p) return '无';
    if (p.majorStars.length) return p.majorStars.map((s) => s.name).join('·');
    const opp = adj.palaces[(p.index + 6) % 12];
    const oppStr = opp?.majorStars.map((s) => s.name).join('·') || '';
    return oppStr ? `空(借${oppStr})` : '空宫';
  };
  const by = data.basis.rules.ageDivide === 'birthday'
    ? Number(data.basis.effectiveDate.split('-')[0])
    : getLunarDayAt(utcMs, data.basis.timezone).getYear();
  const refYStr = data.reference?.localDateTime.split('-')[0] ?? (referenceTime ? String(getCivilDateTimeAtFixedOffset(new Date(parseIsoTimestamp(referenceTime) || Date.now()), data.basis.timezone).year) : '');
  const ry = Number(refYStr);
  const nomAge = data.reference?.layers.age.nominalAge ?? (Number.isFinite(by) && Number.isFinite(ry) ? Math.max(1, ry - by + 1) : NaN);
  const decPal = Number.isFinite(nomAge)
    ? adj.palaces.find((pal) => pal.decadal?.range?.length === 2 && nomAge >= pal.decadal.range[0] && nomAge <= pal.decadal.range[1])
    : undefined;
  const decMut = decPal ? getMutagensByStem(decPal.heavenlyStem as HeavenlyStem, data.basis.rules.mutagenSchool) : undefined;
  const decNote = decPal
    ? `；虚岁${nomAge}岁大限${decPal.name}${decPal.heavenlyStem}${decPal.earthlyBranch}(${decPal.decadal.range.join('–')}岁${decMut?.[0] && decMut?.[3] ? `·大限禄${decMut[0]}/忌${decMut[3]}` : ''})`
    : '';
  const classChanged = adj.fiveElementsClass !== data.natal.fiveElementsClass;
  const changeNote = classChanged
    ? '两盘主星与局数皆变'
    : `两盘宫位与主星重排（五行局同为${adj.fiveElementsClass}）`;
  return `${tag}邻近${branchNames[adjIdx]}时备选对照：命宫${adj.earthlyBranchOfSoulPalace}（${palaceStars('命宫')}）、官禄（${palaceStars('官禄')}）、财帛（${palaceStars('财帛')}）、身宫${adj.earthlyBranchOfBodyPalace}、${adj.fiveElementsClass}${decNote}（换盘提醒：${changeNote}，其余宫星与四化未展开，待核实夏令时与经度后重排勿补造）。`;
}

export function buildZiweiBoundaryAndDstNotices(data: ZiweiExactData, referenceTime?: string) {
  const dstHasWarn = 'chinaDstWarning' in data.basis && Boolean(data.basis.chinaDstWarning);
  const boundaryClockNotice = (() => {
    if (data.basis.trueSolarCorrection || data.input.birth.clock.kind !== 'exact') return '';
    const m = data.basis.localDateTime.match(/T(\d{2}):(\d{2})/);
    if (!m) return '';
    const hour = Number(m[1]);
    const minute = Number(m[2]);
    const totalMin = hour * 60 + minute;
    let minDist = Infinity;
    for (let h = 1; h <= 23; h += 2) {
      const cut = h * 60;
      const d = Math.min(Math.abs(totalMin - cut), Math.abs(totalMin - (cut - 1440)), Math.abs(totalMin - (cut + 1440)));
      if (d < minDist) minDist = d;
    }
    if (minDist > 35) return '';
    const refIsoMs = parseIsoTimestamp(`${data.basis.localDateTime}Z`) - data.basis.timezone * 3_600_000;
    const eotMin = Number.isFinite(refIsoMs) ? Math.round(trueSolarTime(new Date(refIsoMs), 120).equationOfTimeMinutes) : 0;
    let adjLine = '';
    if (!dstHasWarn && minDist <= 20) {
      const curIdx = Math.floor(((hour + 1) % 24) / 2);
      const adjIdx = hour % 2 === 1 && minute <= 20 ? (curIdx + 11) % 12 : (curIdx + 1) % 12;
      adjLine = `\n${formatZiweiAdjAnchor(data, adjIdx, '', referenceTime, hour)}`;
    }
    return `\n⚠️ 临界时辰：距邻近换时仅 ${minDist} 分钟，叠加经度差与当日均时差（约${eotMin >= 0 ? '+' : ''}${eotMin}分）或跨时换命宫，请核对出生地经度。${adjLine}`;
  })();

  const dstHeaderNotice = 'chinaDstWarning' in data.basis && data.basis.chinaDstWarning
    ? (() => {
        const base = data.basis.chinaDstWarning
          .replace(/，请核对后在出生地选择中国城市.*$/, '')
          .replace(/可能影响时柱、起运或命宫/u, '可能影响出生时辰与命身宫排布');
        const cm = data.basis.correctedLocalDateTime.match(/T(\d{2}):(\d{2})/);
        const hour = cm ? Number(cm[1]) : NaN;
        const minute = cm ? Number(cm[2]) : NaN;
        const branchIdx = (h: number) => Math.floor(((h + 1) % 24) / 2);
        const shiftedH = (hour + 23) % 24;
        const crosses = Number.isFinite(hour) && branchIdx(hour) !== branchIdx(shiftedH);
        const nearShifted = Number.isFinite(hour) && shiftedH % 2 === 1 && minute <= 20;
        const refIsoMs = parseIsoTimestamp(`${data.basis.localDateTime}Z`) - data.basis.timezone * 3_600_000;
        const eotMin = Number.isFinite(refIsoMs) ? trueSolarTime(new Date(refIsoMs), 120).equationOfTimeMinutes : 0;
        const nonDstCutLon = !data.basis.trueSolarCorrection && Number.isFinite(hour) && hour % 2 === 1 && minute <= 25
          ? (data.basis.timezone * 15 + (0 - minute - eotMin) / 4).toFixed(1)
          : '';
        const shiftHint = crosses
          ? `（若按夏令时减1小时为${String(shiftedH).padStart(2, '0')}:${String(minute).padStart(2, '0')}将退入前一时辰重排命身宫，须先核实出生是否属夏令时${nonDstCutLon ? `；即使非夏令时，叠均时${eotMin >= 0 ? '+' : ''}${eotMin.toFixed(1)}分，东经${nonDstCutLon}°以西折真太阳时亦退入前一时辰` : ''}）`
          : nearShifted
            ? `（若按夏令时减1小时为${String(shiftedH).padStart(2, '0')}:${String(minute).padStart(2, '0')}正卡换时边界，略偏西即退入前一时辰）`
            : '';
        let adjLine = '';
        if (crosses || nearShifted) {
          const curIdx = branchIdx(hour);
          const adjIdx = crosses ? branchIdx(shiftedH) : (curIdx + 11) % 12;
          adjLine = `\n${formatZiweiAdjAnchor(data, adjIdx, '', referenceTime, hour)}`;
        }
        return `\n⚠️ ${base}${shiftHint}。${adjLine}`;
      })()
    : '';

  return { boundaryClockNotice, dstHeaderNotice };
}
