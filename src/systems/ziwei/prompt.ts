import type { z } from 'zod';
import { inputError } from '../../core/domain-error-base';
import { inferFortuneScope } from '../../router-model/fortune-scope';
import type { ziweiIndependentInput } from '../../schemas/index';
import { annualYearsForCivilScope } from '../bazi/fortune-compact';
import { getNoonGregorianDaySixtyCycle } from '../calendar';
import { dedupeExcerpts, formatClassicExcerpts, selectZiweiClassics } from '../classics/index';
import { formatZiweiDailyRangeBlock } from '../daily-range';
import { getYearSixtyCycle } from '../ganzhi-foundation';
import { evaluateZiweiSchoolAlgorithms, formatSchoolAlgorithmSection } from '../school-algorithms';
import { parseIsoTimestamp } from '../shared/civil-time';
import { formatSections } from '../shared/declarative';
import { buildMethodSituationDigest } from '../situation-digest';
import type { ZiweiCalculationOptions, ZiweiExactData, ZiweiIndependentData } from '../ziwei';
import {
  buildThreeTierMutagenOverlay,
  buildZiweiStructureHighlights,
  formatFeixingHighlights,
  formatNatalFlying,
  formatScopeFlying,
  formatScopeFlyingHighlights,
  formatScopeMutagens,
  formatThreeTierMutagenOverlay,
} from '../ziwei-flying';
import { formatZiweiPatternRelations, formatZiweiPatterns } from '../ziwei-patterns';
import catalog from './data/independent-ziwei-catalog.json';
import copy from './data/prompt-copy.json';
import { buildZiweiFlyingTrace, formatZiweiFlyingTrace, type ZiweiFlyingTrace } from './flying-trace';
import {
  getMutagensByStem,
  resolveOppositePalace,
  resolveOppositePalaceIndex,
  type EarthlyBranch,
  type HeavenlyStem,
  type ZiweiEngineRules,
} from './index';

type Input = z.infer<typeof ziweiIndependentInput>;
type Options = Input['prompt'];

const BEIJING_OFFSET_MS = 8 * 3_600_000;
const ZIWEI_TOPIC_PALACE_HINTS = catalog.ZIWEI_TOPIC_PALACE_HINTS as Partial<
  Record<NonNullable<NonNullable<Options>['topic']>, readonly string[]>
>;
const topicLabels: Record<NonNullable<NonNullable<Options>['topic']>, string> = copy.topicLabels;
const topicFocus: Record<NonNullable<NonNullable<Options>['topic']>, string> = copy.topicFocus;
const scopes = ['decadal', 'yearly', 'monthly', 'daily', 'hourly', 'age'] as const;
const scopeLabels = { decadal: '大限', yearly: '流年', monthly: '流月', daily: '流日', hourly: '流时', age: '小限' } as const;
const schoolTasks = copy.schoolTasks;
const algorithmLabels: Record<ZiweiEngineRules['algorithm'], string> = copy.algorithmLabels;
const mutagenLabels: Record<ZiweiEngineRules['mutagenSchool'], string> = copy.mutagenLabels;
const plateLabels: Record<ZiweiEngineRules['plateType'], string> = copy.plateLabels;
const leapLabels: Record<ZiweiEngineRules['leapMonthMode'], string> = copy.leapLabels;
const yearDivideLabels: Record<ZiweiEngineRules['yearDivide'], string> = copy.yearDivideLabels;
const dayDivideLabels: Record<ZiweiEngineRules['dayDivide'], string> = copy.dayDivideLabels;

export interface ZiweiPromptFlowRuntime {
  resolveCompactReference: (
    data: ZiweiExactData,
    refTs: number,
  ) => Promise<{
    civilWall: number;
    yearly?: { heavenlyStem: string; earthlyBranch: string };
    currentNominalAge?: number;
  }>;
  formatRequestedFlowMonths: (
    data: ZiweiExactData,
    months: ReturnType<typeof inferFortuneScope>['months'],
  ) => Promise<string>;
}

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
  const brightPart = bright ? (opts?.parenBrightness ? `(${bright})` : bright) : '';
  return `${star.name}${brightPart}${star.mutagen ? `·化${star.mutagen}` : ''}`;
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
  opts?: { topic?: NonNullable<Options>['topic']; schools?: readonly string[]; isUnknownTime?: boolean },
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
    allStarsOf(p).some((s) => s.name === '地空' || s.name === '天空' || s.name === '截空' || s.name === '旬空'),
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

function formatZiweiRulesSummary(rules: ZiweiEngineRules): string {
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

function wantsFlyingTrace(rules: ZiweiEngineRules, options?: Options) {
  return options?.schools?.length ? options.schools.includes('feixing') : rules.mutagenSchool === 'default';
}

export function traceForZiweiChart(data: ZiweiExactData, options?: Options) {
  const rules = data.basis.rules;
  return wantsFlyingTrace(rules, options) ? buildZiweiFlyingTrace(data.natal.palaces, rules.mutagenSchool) : undefined;
}

async function buildCompactZiweiFortuneBlock(
  data: ZiweiExactData,
  question: string,
  includeDecadal: boolean,
  runtime: ZiweiPromptFlowRuntime,
  calcOptions?: ZiweiCalculationOptions,
  referenceTime?: string,
): Promise<string> {
  const palaces = data.natal.palaces;
  if (!palaces.length || !palaces.every((p) => Array.isArray(p.decadal?.range) && p.decadal.range.length === 2 && p.decadal.range[0] > 0)) {
    return '';
  }
  const fallbackTs = parseIsoTimestamp(referenceTime ?? '');
  const refTs = data.reference?.utcTimestamp ?? (Number.isFinite(fallbackTs) ? fallbackTs : Date.now());
  const { effectiveDate } = data.basis;
  const { civilWall, yearly, currentNominalAge } = data.reference
    ? {
        civilWall: Date.parse(`${data.reference.localDateTime}Z`),
        yearly: data.reference.layers.yearly,
        currentNominalAge: data.reference.layers.age.nominalAge,
      }
    : data.input.birth.clock.kind === 'exact' && (data.input.gender as string) !== 'neutral'
      ? await runtime.resolveCompactReference(data, refTs)
      : { civilWall: refTs + BEIJING_OFFSET_MS, yearly: undefined, currentNominalAge: undefined };

  const rawRefYear = new Date(civilWall).getUTCFullYear();
  const refYearlyGz = yearly && yearly.heavenlyStem + yearly.earthlyBranch;
  const refYear = [rawRefYear, rawRefYear - 1, rawRefYear + 1].find((year) => getYearSixtyCycle(year) === refYearlyGz) ?? rawRefYear;
  const birthYear = Number(effectiveDate.slice(0, 4));

  const lines: string[] = [];
  if (includeDecadal) {
    const sorted = [...palaces].sort((a, b) => a.decadal.range[0] - b.decadal.range[0]);
    const currentIdx = currentNominalAge !== undefined
      ? sorted.findIndex((p) => currentNominalAge >= p.decadal.range[0] && currentNominalAge <= p.decadal.range[1])
      : -1;
    const windowEnd = currentIdx >= 8 ? Math.min(sorted.length, currentIdx + 2) : Math.min(sorted.length, 8);
    const windowStart = Math.max(0, windowEnd - 8);
    const decadalLine = sorted
      .slice(windowStart, windowEnd)
      .map((p) => {
        const [start, end] = p.decadal.range;
        const isCurrent = currentNominalAge !== undefined && currentNominalAge >= start && currentNominalAge <= end;
        return `${p.name}${p.heavenlyStem}${p.earthlyBranch}(${start}-${end}${isCurrent ? '·当前' : ''})`;
      })
      .join('｜');
    lines.push(`大限：${decadalLine}`);
  }

  const scopeBirthYear = Number.isFinite(birthYear) ? birthYear : undefined;
  const yearRange = { minYear: 1900, maxYear: 2500 };
  // The shared scope parser expects a UTC+8 timestamp, so pass the local civil date in that clock.
  const civilAnchor = civilWall - BEIJING_OFFSET_MS;
  const civilScope = inferFortuneScope(question, rawRefYear, civilAnchor, scopeBirthYear, calcOptions?.timingMode, yearRange);
  if (civilScope.granularity === 'natal') return '';
  const palacesByBranch = new Map(palaces.map((palace) => [palace.earthlyBranch, palace]));
  const yearlyLine = annualYearsForCivilScope(civilScope, refYear, yearRange.maxYear).map((year) => {
    const ganZhi = getYearSixtyCycle(year);
    const stem = ganZhi[0] as HeavenlyStem;
    const branch = ganZhi[1];
    const targetPalace = palacesByBranch.get(branch as EarthlyBranch);
    const mutagens = getMutagensByStem(stem, data.basis.rules.mutagenSchool);
    const lu = mutagens[0] ?? '';
    const ji = mutagens[3] ?? '';
    const sihua = lu && ji ? `·禄${lu}/忌${ji}` : '';
    const palacePart = targetPalace ? `落${targetPalace.name}${branch}` : `落${branch}宫`;
    return `${year}${ganZhi}(${palacePart}${sihua})`;
  }).join('｜');
  lines.push(`流年：${yearlyLine}`);

  const subParts: string[] = [];
  const flowMonths = await runtime.formatRequestedFlowMonths(data, civilScope.months);
  if (flowMonths) lines.push(`参考流月：\n${flowMonths}`);
  if (civilScope.dates.length > 0) {
    const dayTokens = civilScope.dates.map((d) => `${d.month}/${d.day}${getNoonGregorianDaySixtyCycle(d.year, d.month, d.day)}`);
    if (dayTokens.length > 8) {
      if (subParts.length > 0) {
        lines.push(subParts.join('；'));
        subParts.length = 0;
      }
      const rows: string[] = [];
      for (let i = 0; i < dayTokens.length; i += 8) {
        rows.push(dayTokens.slice(i, i + 8).join('｜'));
      }
      lines.push(`参考流日（共${dayTokens.length}天）：\n${rows.join('\n')}`);
    } else {
      subParts.push(`参考流日：${dayTokens.join('｜')}`);
    }
  }
  if (subParts.length > 0) {
    lines.push(subParts.join('；'));
  }

  return `【运限动态与流年四化（压平精要）】\n${lines.join('\n')}`;
}

async function renderExactZiwei(
  data: ZiweiExactData,
  question: string,
  runtime: ZiweiPromptFlowRuntime,
  options?: Options,
  precomputedTrace?: ZiweiFlyingTrace,
  calcOptions?: ZiweiCalculationOptions,
  referenceTime?: string,
) {
  const scope = options?.scope ?? (data.reference ? 'full' : 'origin');
  if (scope !== 'origin' && !data.reference) throw inputError('选择运限层级必须提供参考时刻。', 'prompt.scope');
  const selected = scope === 'origin' ? [] : scope === 'full' ? scopes : [scope];
  const palaces = data.natal.palaces;
  const isDetailedFlow = Boolean(data.input.includeTimeline || options?.schools?.includes('zhongzhou'));
  const palaceText = palaces.map((p) => {
    const opposite = resolveOppositePalace(palaces, p)!;
    const majorStr = p.majorStars.length
      ? p.majorStars.map((s) => formatZiweiStarLabel(s)).join('、')
      : isDetailedFlow
        ? `无（空宫，借对宫${opposite.name}${opposite.earthlyBranch}：${opposite.majorStars.map((s) => formatZiweiStarLabel(s)).join('、') || '无主星'}）`
        : `无（空宫，借对宫${opposite.name}${opposite.earthlyBranch}）`;
    const rings = [p.changsheng12 ? `长生${p.changsheng12}` : '', p.boshi12 ? `博士${p.boshi12}` : '', p.suiqian12 ? `岁前${p.suiqian12}` : '', p.jiangqian12 ? `将前${p.jiangqian12}` : ''].filter(Boolean).join('、');
    const palaceTags = [p.isBodyPalace ? '身宫' : '', p.isOriginalPalace ? '来因宫' : ''].filter(Boolean).join('，');
    const decadalStr = p.decadal.range[0] > 0 ? `；大限${p.decadal.range.join('–')}岁` : '';
    return `${p.name}（${p.heavenlyStem}${p.earthlyBranch}${palaceTags ? `，${palaceTags}` : ''}）：主星${majorStr}；辅星${p.minorStars.map((s) => formatZiweiStarLabel(s)).join('、') || '无'}；杂曜${p.adjectiveStars.map((s) => s.name).join('、') || '无'}${rings ? `；四圈［${rings}］` : ''}${decadalStr}`;
  }).join('\n');
  const mingPalace = palaces.find((p) => p.name === '命宫')!;
  const sanFangIndices = [mingPalace.index, (mingPalace.index + 4) % 12, (mingPalace.index + 8) % 12, resolveOppositePalaceIndex(mingPalace.index)];
  const sanFangSummary = sanFangIndices.map((idx) => {
    const p = palaces[idx];
    const opp = resolveOppositePalace(palaces, p)!;
    const majors = p.majorStars.length ? p.majorStars : opp.majorStars;
    const tag = p.majorStars.length ? '' : '（借对宫）';
    return `${p.name}${p.earthlyBranch}${tag}［${majors.map((s) => formatZiweiStarLabel(s)).join('、') || '无'}］`;
  }).join(' + ');
  const flyingText = formatNatalFlying(data.natal.palaces);
  const trace = precomputedTrace ?? traceForZiweiChart(data, options);
  const feixingHighlights = options?.schools?.includes('feixing') ? formatFeixingHighlights(data.natal.palaces) : '';
  const flowText = selected.map((key) => {
    const layer = data.reference!.layers[key];
    const label = key === 'decadal' ? layer.name : scopeLabels[key];
    const core = `${label}：${key === 'monthly' ? `${data.reference!.monthLabel}，` : ''}${layer.heavenlyStem}${layer.earthlyBranch}，叠本命${data.natal.palaces[layer.index]?.name ?? ''}宫${layer.nominalAge === undefined ? '' : `，虚岁${layer.nominalAge}`}；四化禄权科忌依序为${layer.mutagen.join('、')}；${formatScopeMutagens(layer.mutagenPlacements)}`;
    if (!isDetailedFlow) return `${core}。`;
    return `${core}；十二宫序${layer.palaceNames.join('、')}；流曜${layer.stars?.map((stars, index) => stars.length ? `${data.natal.palaces[index].earthlyBranch}宫${stars.map((s) => s.name).join('、')}` : '').filter(Boolean).join('；') || '未列'}。`;
  }).join('\n');
  const decadalLabel = data.reference?.decadalPeriod.kind === 'childhood' ? '童限' : '大限';
  const threeTierOverlayText = data.reference?.layers
    ? formatThreeTierMutagenOverlay(
        buildThreeTierMutagenOverlay(
          data.natal.palaces,
          selected.includes('decadal') ? data.reference.layers.decadal.mutagenPlacements : undefined,
          selected.includes('yearly') ? data.reference.layers.yearly.mutagenPlacements : undefined,
          decadalLabel,
        ),
      )
    : '';
  const flyingByScope = options?.schools?.includes('feixing') ? selected.map((key) => {
    const layer = data.reference!.layers[key];
    const scopeLabel = key === 'decadal' ? decadalLabel : scopeLabels[key];
    const keyCollisions = formatScopeFlyingHighlights(data.natal.palaces, scopeLabel, layer.palaceNames);
    return `【${scopeLabel}宫名对应的本命宫干飞化】\n${scopeLabel}重点引动（三方命财官迁→本命重点宫禄忌）：${keyCollisions}\n${formatScopeFlying(data.natal.palaces, layer.palaceNames)}`;
  }).join('\n\n') : '';
  const timelineText = [
    data.decadalTimeline
      ? `【十二大限】\n${data.decadalTimeline.map((step) => `${step.startAge}–${step.endAge}岁：${step.palaceName}（${step.heavenlyStem}${step.earthlyBranch}，叠本命${data.natal.palaces[step.index]?.name ?? ''}宫），四化禄权科忌依序为${step.mutagens.join('、')}`).join('\n')}`
      : '',
    data.reference?.yearlyTimeline
      ? `【当前${data.reference.decadalPeriod.kind === 'childhood' ? '童限' : '大限十年'}流年时间线】\n${data.reference.yearlyTimeline.map((y) => `${y.solarYear}年（虚岁${y.age}${y.isReferenceInterval ? '，当前' : ''}）${y.ganZhi}〔${new Date(y.startTimestamp).toISOString()} 至 ${new Date(y.endTimestamp).toISOString()}，终点不含〕：流年命宫叠本命${y.natalPalaceName}（索引${y.index}），四化${y.mutagen.join('、')}`).join('\n')}`
      : '',
    data.reference?.monthlyTimeline
      ? `【${data.reference.monthlyTimeline.length === 12 ? '流年十二流月' : '流年含闰月的流月'}时间线】\n${data.reference.monthlyTimeline.map((m) => `${m.monthLabel}（${m.heavenlyStem}${m.earthlyBranch}）：流月命宫叠本命${m.natalPalaceName}（索引${m.index}）；${formatScopeMutagens(m.mutagenPlacements)}`).join('\n')}`
      : '',
  ].filter(Boolean).join('\n\n');
  const topic = options?.topic ?? 'life';
  const genderLabel = data.input.gender === 'male' ? '男' : data.input.gender === 'female' ? '女' : '';
  const digestLines = buildMethodSituationDigest('ziwei', data, question);
  const structureHighlights = buildZiweiStructureHighlights(data.natal.palaces);
  const calendarWarnings = data.limitations.filter((line) => /香港天文台|历表|相差一天/u.test(line));
  const patternRelationsText = formatZiweiPatternRelations(data.natal.palaces, data.natal.patterns, { compact: !isDetailedFlow });
  const traceText = trace ? formatZiweiFlyingTrace(trace, { compact: !isDetailedFlow }) : '';
  const sections = [`【命主资料】\n${genderLabel ? `性别：${genderLabel}；` : ''}出生 ${data.basis.localDateTime.replace('T', ' ')}${data.basis.correctedLocalDateTime !== data.basis.localDateTime ? `（排盘 ${data.basis.correctedLocalDateTime.replace('T', ' ')}）` : ''}；口径：${formatZiweiRulesSummary(data.basis.rules)}。\n命宫${data.natal.soulBranch}，身宫${data.natal.bodyBranch}，命主${data.natal.soul}，身主${data.natal.body}，${data.natal.fiveElementsClass}；${data.natal.chineseDate}。\n命宫三方四正（命/财/官/迁）：${sanFangSummary}。`,
    digestLines.length ? `【局势要点】\n${digestLines.join('\n')}` : '',
    calendarWarnings.length ? `【历法差异】\n${calendarWarnings.join('\n')}` : '',
    `【本命十二宫】\n${palaceText}`, `【本命宫干四化】\n${flyingText}`,
    structureHighlights ? `【空宫借星、夹宫与核心自化核验】\n${structureHighlights}` : '',
    feixingHighlights ? `【飞星关键脉络（离心自化/对宫/集禄集忌）】\n${feixingHighlights}` : '',
    `【本命格局】\n${formatZiweiPatterns(data.natal.patterns)}`,
    patternRelationsText ? `【格局叠合与成败制衡关系】\n${patternRelationsText}` : '',
    await buildCompactZiweiFortuneBlock(data, question, scope === 'origin' || scope === 'full' || scope === 'decadal', runtime, calcOptions, referenceTime),
    data.dailyRange && data.dailySamples ? formatZiweiDailyRangeBlock(data.dailyRange, data.dailySamples) : '',
    timelineText, flowText ? `【运限】\n参考当地 ${data.reference!.localDateTime.replace('T', ' ')}（UTC${data.reference!.timezone >= 0 ? '+' : ''}${data.reference!.timezone}）；${flowText}` : '',
    threeTierOverlayText ? `【三代四化叠宫引动（本命×${decadalLabel}×流年）】\n${threeTierOverlayText}` : '',
    flyingByScope ? `【运限宫名映射说明】\n${copy.guidance.flyingByScope}\n\n${flyingByScope}` : '',
    topic !== 'life' ? `【主题】\n${topicLabels[topic]}；优先核对${topicFocus[topic]}。` : '',
    formatSchoolAlgorithmSection(evaluateZiweiSchoolAlgorithms(data, options?.schools)),
    options?.schools?.length ? `【解读口径】\n${options.schools.map((school) => schoolTasks[school]).join('\n')}` : '',
    options?.includeClassics
      ? formatClassicExcerpts(
          selectZiweiClassicsForPalaces(data.natal.palaces, { topic, schools: options?.schools }),
          '典籍片段',
          { showEmptyNote: true },
        )
      : '',
    traceText ? `【本命飞星四化闭环】\n${traceText}` : '',
    `【问题】\n${question}`];
  const text = formatSections(sections.map((body) => ({ lines: [body] })));
  return { text };
}

export async function renderZiweiPrompt(
  data: ZiweiIndependentData,
  question: string,
  runtime: ZiweiPromptFlowRuntime,
  options?: Options,
  trace?: ZiweiFlyingTrace,
  calcOptions?: ZiweiCalculationOptions,
  referenceTime?: string,
) {
  if (!('unknown' in data)) {
    if (options?.candidateIndex !== undefined) throw inputError('精确出生不接受候选索引。', 'prompt.candidateIndex');
    return renderExactZiwei(data, question, runtime, options, trace, calcOptions, referenceTime);
  }
  const { unknown } = data, selected = options?.candidateIndex;
  const referenceTimestamp = data.input.referenceTime ? parseIsoTimestamp(data.input.referenceTime) : Infinity;
  if (selected !== undefined) {
    const candidate = unknown.candidates[selected];
    if (!candidate) throw inputError('紫微出生候选索引超出范围。', 'prompt.candidateIndex');
    validateCandidateReferenceTime(referenceTimestamp, candidate.endTimestamp, true);
    const details = await renderExactZiwei(candidate.chart, question, runtime, options, trace, calcOptions, referenceTime);
    const text = `【出生候选 ${selected}】\n范围 UTC ${new Date(candidate.startTimestamp).toISOString()} 至 ${new Date(candidate.endTimestamp).toISOString()}（终点不含）。以下出生时刻是该候选首秒的计算样本，不是已核实的出生瞬时。\n\n${details.text}`;
    return { text };
  }
  const scope = options?.scope ?? (data.input.referenceTime ? 'full' : 'origin');
  if (scope !== 'origin' && !data.input.referenceTime) throw inputError('选择运限层级必须提供参考时刻。', 'prompt.scope');
  const levels = scope === 'origin' ? [] : scope === 'full' ? scopes : [scope];
  if (levels.length) validateCandidateReferenceTime(referenceTimestamp, unknown.candidates.at(-1)!.endTimestamp, false);
  const rows = unknown.candidates.map((candidate, index) => {
    const chart = candidate.chart, natal = chart.natal;
    const palaces = natal.palaces.map((p) => `${p.name}${p.earthlyBranch}：${p.majorStars.map((star) => `${star.name}${star.mutagen ? `化${star.mutagen}` : ''}`).join('、') || '无主星'}`).join('；');
    const flows = levels.map((level) => { const item = chart.reference!.layers[level]; const label = level === 'decadal' && chart.reference!.decadalPeriod.kind === 'childhood' ? '童限' : scopeLabels[level]; return `${label}${item.heavenlyStem}${item.earthlyBranch}，${natal.palaces[item.index]?.name ?? `第${item.index + 1}宫`}，${formatScopeMutagens(item.mutagenPlacements)}`; }).join('；');
    return `候选 ${index}：UTC ${new Date(candidate.startTimestamp).toISOString()} 至 ${new Date(candidate.endTimestamp).toISOString()}（不含终点），当地 UTC${candidate.timezone >= 0 ? '+' : ''}${candidate.timezone}；命宫${natal.soulBranch}、身宫${natal.bodyBranch}、${natal.fiveElementsClass}。\n${palaces}${flows ? `\n运限：${flows}` : ''}`;
  });
  const topic = options?.topic ?? 'life', schoolText = options?.schools?.map((school) => schoolTasks[school]).join('\n');
  const rules = unknown.candidates[0].chart.basis.rules;
  const genderLabel = data.input.gender === 'male' ? '男' : data.input.gender === 'female' ? '女' : '';
  const reqTz = 'requiredTimezone' in unknown.source ? unknown.source.requiredTimezone : undefined;
  const rangeCalendarWarnings = [...new Set(unknown.candidates.flatMap((candidate) => candidate.chart.limitations))]
    .filter((line) => /香港天文台|历表|相差一天/u.test(line));
  const sections = [`【紫微出生时段候选】\n${genderLabel ? `性别：${genderLabel}；` : ''}当地日 ${unknown.source.solarDate}；${unknown.source.shichen ? `指定民用时辰索引 ${unknown.source.shichen.index}（${unknown.source.shichen.startHour}:00 至 ${unknown.source.shichen.endHour}:00，不含终点）` : '出生时辰未知'}；${'timeZoneId' in unknown.source ? `时区 ${unknown.source.timeZoneId}` : `时区 UTC${unknown.source.timezone >= 0 ? '+' : ''}${unknown.source.timezone}`}；${reqTz !== undefined ? `只保留 UTC${reqTz >= 0 ? '+' : ''}${reqTz}；` : ''}排除 ${unknown.source.excludedSeconds} 秒；共 ${unknown.candidates.length} 个连续候选；口径：${formatZiweiRulesSummary(rules)}${data.input.birth.timeStandard === 'true-solar' ? `，真太阳时(${data.input.birth.longitude}°)` : ''}。${unknown.limitation}`,
    rangeCalendarWarnings.length ? `【历法差异】\n${rangeCalendarWarnings.join('\n')}` : '',
    `【候选取值】\n命宫：${unknown.possible.soulBranch.join('、')}；身宫：${unknown.possible.bodyBranch.join('、')}；五行局：${unknown.possible.fiveElementsClass.join('、')}。`,
    `【候选盘】\n${rows.join('\n\n')}\n${copy.guidance.rangeData}`,
    topic !== 'life' ? `【主题】\n${topicLabels[topic]}；优先核对${topicFocus[topic]}。` : '',
    schoolText ? `【解读口径】\n${schoolText}${options?.schools?.includes('feixing') && levels.length ? `\n${copy.guidance.rangeFlying}` : ''}` : '',
    options?.includeClassics
      ? formatClassicExcerpts(
          dedupeExcerpts(
            unknown.candidates.flatMap((candidate) =>
              selectZiweiClassicsForPalaces(candidate.chart.natal.palaces, {
                topic,
                schools: options?.schools,
                isUnknownTime: true,
              }),
            ),
          ).slice(0, 8),
          '典籍片段',
          { showEmptyNote: true, emptyNote: copy.guidance.rangeClassicsEmpty },
        )
      : '',
    `【问题】\n${question}`];
  const text = formatSections(sections.map((body) => ({ lines: [body] })));
  return { text };
}
