import catalog from './ziwei/data/independent-ziwei-synastry-catalog.json';
import { indexBy } from './shared/declarative';
import { normalizeZiweiPalaceName, normalizeZiweiRules } from './ziwei/index';
import type { z } from 'zod';
import type { ziweiSynastryIndependentInput } from '../schemas/index';
import type { RuntimeContext } from '../core/runtime-context';
import { inputError } from '../core/domain-error-base';
import { assertSavedSnapshotMatch } from '../core/snapshot-verify';
import type { PromptMeta } from '../prompt/prompt-meta';
import {
  calculateZiweiCandidateData,
  calculateZiweiIndependentData,
  restoreZiweiCandidateClockMetadata,
  type ZiweiBirthSegments,
  type ZiweiExactData,
} from './ziwei';
import { locateCrossFlying } from './ziwei-cross-flying';
import { formatFixedTimezoneOffset, parseIsoTimestamp, resolveCivilDayStart } from './shared/civil-time';
import { birthTimezoneOrDefault, isLunarDateDiscrepancyWarning } from './birth-time';
import { aggregateCandidateFacts, resolveSyncYearSampleTimestamp } from './shared/candidate-aggregate';
import { renderZiweiSynastryPrompt } from './ziwei-synastry-prompt';

import {
  buildZiweiSynastryFlyingBalance,
  type ZiweiSynastryFlyingBalance,
  type ZiweiSynastryJiModulation,
} from './ziwei-synastry-balance';

export {
  buildZiweiSynastryFlyingBalance,
  type ZiweiSynastryFlyingBalance,
  type ZiweiSynastryJiModulation,
};

type Input = z.infer<typeof ziweiSynastryIndependentInput>;
type Source = Pick<Input, 'person1' | 'person2' | 'relationship' | 'referenceTime' | 'syncYears' | 'compareCandidates' | 'comparisonPage' | 'prompt'>;
export type ZiweiSynastryPersonId = 'person1' | 'person2';
export type ZiweiSynastryPromptOptions = Input['prompt'];
type PersonId = ZiweiSynastryPersonId;
type Natal = ZiweiExactData['natal'];
const stars = (palace: Natal['palaces'][number]) => [...palace.majorStars, ...palace.minorStars, ...palace.adjectiveStars];

function direction(from: PersonId, to: PersonId, source: Natal, target: Natal) {
  const byBranch = indexBy(target.palaces, (palace) => palace.earthlyBranch);
  if (source.palaces.length !== 12 || byBranch.size !== 12 || new Set(source.palaces.map((palace) => palace.earthlyBranch)).size !== 12) throw new Error('紫微双盘须各有十二个不同地支宫位。');
  const overlays = source.palaces.map((palace) => {
    const match = byBranch.get(palace.earthlyBranch);
    if (!match) throw new Error('紫微双盘缺少相同地支宫位。');
    return { kind: 'palace-overlay' as const, sourcePerson: from, targetPerson: to, sourcePalace: palace.name, sourceBody: palace.isBodyPalace,
      earthlyBranch: palace.earthlyBranch, targetPalace: match.name, targetBody: match.isBodyPalace,
      sourceMajorStars: palace.majorStars.map((star) => star.name), targetMajorStars: match.majorStars.map((star) => star.name) };
  });
  const targetStars = new Map<string, Natal['palaces']>();
  for (const palace of target.palaces) for (const star of stars(palace)) {
    const matches = targetStars.get(star.name) ?? [];
    if (!matches.some((item) => item.index === palace.index)) matches.push(palace);
    targetStars.set(star.name, matches);
  }
  const placements = [], gaps = [];
  for (const palace of source.palaces) for (const star of stars(palace)) {
    if (!star.mutagen) continue;
    const matches = targetStars.get(star.name) ?? [];
    const common = { sourcePerson: from, targetPerson: to, star: star.name, mutagen: star.mutagen, sourcePalace: palace.name, sourceBody: palace.isBodyPalace };
    if (matches.length === 1) {
      const match = matches[0];
      placements.push({ kind: 'cross-mutagen' as const, ...common, targetPalace: match.name, targetBody: match.isBodyPalace, targetEarthlyBranch: match.earthlyBranch });
    } else gaps.push({ kind: 'cross-mutagen-gap' as const, ...common, reason: matches.length ? '目标盘同名星曜落宫不唯一' : '目标盘缺少同名星曜', candidatePalaces: matches.map((match) => `${match.name}（${match.earthlyBranch}）`) });
  }
  return { overlays, placements, gaps };
}

function compatibility(first: Natal, second: Natal) {
  const a = direction('person1', 'person2', first, second), b = direction('person2', 'person1', second, first);
  return { overlays: [...a.overlays, ...b.overlays], crossMutagens: [...a.placements, ...b.placements], gaps: [...a.gaps, ...b.gaps],
    limitation: catalog.overlayLimitation };
}

type Evidence = ReturnType<typeof compatibility>;
export type ZiweiSynastryFact = Evidence['overlays'][number] | Evidence['crossMutagens'][number] | Evidence['gaps'][number];
type Variant = { index: number | null; chart: ZiweiExactData };

function aggregate(first: Variant[], second: Variant[], page?: Input['comparisonPage']) {
  return aggregateCandidateFacts<Variant, Variant, ZiweiSynastryFact>({
    first,
    second,
    maxTotal: 1024,
    zeroOrLimitError: '出生候选组合超过 1024 组，请缩小出生时段。',
    extractFacts: (a, b) => {
      const evidence = compatibility(a.chart.natal, b.chart.natal);
      return [...evidence.overlays, ...evidence.crossMutagens, ...evidence.gaps];
    },
    page,
    limitation: catalog.candidateLimitation,
  });
}

function buildPersonHoroscope(chart: ZiweiExactData) {
  const ref = chart.reference;
  if (!ref) throw new Error('紫微双盘缺少参考时刻运限数据。');
  const summarize = (scope: 'decadal' | 'yearly') => {
    const layer = ref.layers[scope];
    return { index: layer.index, heavenlyStem: layer.heavenlyStem, earthlyBranch: layer.earthlyBranch,
      natalPalace: chart.natal.palaces[layer.index]?.name ?? '', palaceNames: layer.palaceNames,
      mutagen: layer.mutagen, mutagenPlacements: layer.mutagenPlacements };
  };
  return { localDateTime: ref.localDateTime, timezone: ref.timezone, decadal: summarize('decadal'), decadalPeriod: ref.decadalPeriod, yearly: summarize('yearly') };
}

export type ZiweiSynastryPersonHoroscope = ReturnType<typeof buildPersonHoroscope>;

async function calculateData(input: Source, context?: RuntimeContext) {
  const source = { person1: input.person1, person2: input.person2, relationship: input.relationship ?? ('general' as const),
    ...(input.referenceTime ? { referenceTime: input.referenceTime } : {}), ...(input.syncYears ? { syncYears: input.syncYears } : {}),
    ...(input.compareCandidates !== undefined ? { compareCandidates: input.compareCandidates } : {}),
    ...(input.comparisonPage ? { comparisonPage: input.comparisonPage } : {}), ...(input.prompt ? { prompt: input.prompt } : {}) };
  const shouldCompare = input.compareCandidates ?? (!!input.comparisonPage || [source.person1, source.person2]
    .some((value) => value.birth.clock.kind !== 'exact' && value.candidateIndex === undefined));
  let firstSegments: ZiweiBirthSegments | undefined;
  let secondSegments: ZiweiBirthSegments | undefined;
  if (context?.checkCandidatePairs && shouldCompare && source.person1.birth.clock.kind !== 'exact' && source.person2.birth.clock.kind !== 'exact') {
    const { ziweiBirthSegments } = await import('./ziwei-birth-range');
    [firstSegments, secondSegments] = await Promise.all([
      ziweiBirthSegments(source.person1.birth, normalizeZiweiRules(source.person1.rules)),
      ziweiBirthSegments(source.person2.birth, normalizeZiweiRules(source.person2.rules)),
    ]);
    context.checkCandidatePairs(firstSegments.segments.length, secondSegments.segments.length);
  }
  const person = async (value: Input['person1'], prepared?: ZiweiBirthSegments) => {
    const natalSource = { birth: value.birth, gender: value.gender, rules: value.rules };
    const useSelectedWindow = value.birth.clock.kind !== 'exact' && value.candidateIndex !== undefined;
    const data = await calculateZiweiIndependentData({ ...natalSource, referenceTime: useSelectedWindow ? undefined : input.referenceTime }, undefined, prepared);
    const variants: Variant[] = 'unknown' in data ? data.unknown.candidates.map((item, index) => ({ index, chart: item.chart })) : [{ index: null, chart: data }];
    if (value.candidateIndex !== undefined && !variants[value.candidateIndex]) {
      throw inputError(`紫微出生候选索引超出范围：共有 ${variants.length} 项。`);
    }
    const chosen = 'unknown' in data ? (value.candidateIndex === undefined ? null : variants[value.candidateIndex]) : variants[0];
    const segment = 'unknown' in data && chosen ? data.unknown.candidates[chosen.index!] : undefined;
    const validFrom = segment ? segment.endTimestamp - 1000 : chosen ? parseIsoTimestamp(chosen.chart.basis.utcDateTime) : Infinity;
    const horoscopeAt = async (timestamp: number) => {
      if (timestamp < validFrom) throw inputError('运限参考时刻不得早于所选出生区间内的最晚候选瞬时。', 'referenceTime');
      const sourceAt = { ...natalSource, referenceTime: new Date(timestamp).toISOString() };
      const chart = segment
        ? await calculateZiweiCandidateData(sourceAt, segment)
        : timestamp === parseIsoTimestamp(input.referenceTime ?? '') && chosen?.chart.reference
          ? chosen.chart
          : await calculateZiweiIndependentData(sourceAt) as ZiweiExactData;
      return buildPersonHoroscope(chart);
    };
    const { timeZoneId } = value.birth;
    const timezone = birthTimezoneOrDefault(value.birth.timezone);
    const zone = timeZoneId ? { timeZoneId } : { timezone };
    const yearStart = (year: number) => resolveCivilDayStart({ year, month: 1, day: 1, ...zone }).utcTimestamp;
    const zoneLabel = timeZoneId ?? `UTC${formatFixedTimezoneOffset(timezone)}`;
    return { data, variants, chosen, validFrom, horoscopeAt, yearStart, zoneLabel };
  };
  const first = await person(source.person1, firstSegments);
  const second = await person(source.person2, secondSegments);
  if (!shouldCompare && (!first.chosen || !second.chosen)) {
    throw inputError('不比较全部候选时，须为出生时间不确定者指定候选。', 'compareCandidates');
  }
  const selected = first.chosen && second.chosen ? (() => {
    const baseEvidence = compatibility(first.chosen.chart.natal, second.chosen.chart.natal);
    const crossFlyingAll = locateCrossFlying(first.chosen.chart.natal, second.chosen.chart.natal);
    const flyingBalance = buildZiweiSynastryFlyingBalance(
      first.chosen.chart.natal,
      second.chosen.chart.natal,
      source.relationship,
      crossFlyingAll,
      baseEvidence.crossMutagens,
    );
    return {
      person1Index: first.chosen.index,
      person2Index: second.chosen.index,
      natal: { person1: first.chosen.chart.natal, person2: second.chosen.chart.natal },
      evidence: {
        ...baseEvidence,
        flyingBalance,
        ...(input.prompt?.schools?.includes('feixing') ? { crossFlying: crossFlyingAll } : {}),
      },
    };
  })() : null;
  const horoscopeComparison = selected && input.referenceTime ? {
    referenceTime: input.referenceTime,
    person1: await first.horoscopeAt(parseIsoTimestamp(input.referenceTime)),
    person2: await second.horoscopeAt(parseIsoTimestamp(input.referenceTime)),
    limitation: catalog.horoscopeLimitation,
  } : null;
  const annualSync = selected && input.syncYears ? await (async () => {
    const years = await Promise.all(
      Array.from({ length: input.syncYears!.endYear - input.syncYears!.startYear + 1 }, async (_, i) => {
        const year = input.syncYears!.startYear + i;
        const startTimestamp = Math.max(first.validFrom, second.validFrom, first.yearStart(year), second.yearStart(year));
        const endTimestamp = Math.min(first.yearStart(year + 1), second.yearStart(year + 1));
        if (startTimestamp >= endTimestamp) {
          return { year, status: 'no_overlap' as const, sampleTimestamp: null, reason: '该公历年内双方有效运限没有共同时间区间。' };
        }
        const sampleTimestamp = resolveSyncYearSampleTimestamp(year, startTimestamp, endTimestamp, 'midpoint');
        const [h1, h2] = await Promise.all([first.horoscopeAt(sampleTimestamp), second.horoscopeAt(sampleTimestamp)]);
        const summarize = ({ decadal, yearly, decadalPeriod }: typeof h1) => {
          const pillar = (layer: typeof decadal) => `${layer.heavenlyStem}${layer.earthlyBranch}(${layer.natalPalace})`;
          return { decadalPeriod, decadal: pillar(decadal), yearly: pillar(yearly), yearlyMutagen: yearly.mutagen };
        };
        const locateOn = (natal: Natal, { earthlyBranch }: typeof h1.yearly) =>
          natal.palaces.find((palace) => palace.earthlyBranch === earthlyBranch)?.name ?? '';
        const { person1, person2 } = selected.natal;
        return {
          year,
          status: 'ok' as const,
          sampleTimestamp,
          window: { startTimestamp, endTimestamp },
          person1: summarize(h1),
          person2: summarize(h2),
          decadalOverlap: {
            sameDecadalBranch: h1.decadal.earthlyBranch === h2.decadal.earthlyBranch,
            person1DecadalOnPerson2Palace: locateOn(person2, h1.decadal),
            person2DecadalOnPerson1Palace: locateOn(person1, h2.decadal),
          },
          yearlyOverlap: {
            sameBranch: h1.yearly.earthlyBranch === h2.yearly.earthlyBranch,
            yearlyBranch: h1.yearly.earthlyBranch,
            person1YearlyOnPerson2Palace: locateOn(person2, h1.yearly),
            person2YearlyOnPerson1Palace: locateOn(person1, h2.yearly),
          },
        };
      }),
    );
    return {
      startYear: input.syncYears!.startYear,
      endYear: input.syncYears!.endYear,
      years,
      timeZones: { person1: first.zoneLabel, person2: second.zoneLabel },
      limitation: `多年流年同步取双方出生时区（甲方 ${first.zoneLabel}，乙方 ${second.zoneLabel}）的同名公历年半开区间，与双方出生后的有效运限求交。`,
    };
  })() : undefined;
  const compact = (data: typeof first.data) => 'unknown' in data
    ? { input: data.input, unknown: { source: data.unknown.source, possible: data.unknown.possible, limitation: data.unknown.limitation,
        candidates: data.unknown.candidates.map(({ chart, ...segment }) => ({ ...segment, soulBranch: chart.natal.soulBranch, bodyBranch: chart.natal.bodyBranch, fiveElementsClass: chart.natal.fiveElementsClass })) } }
    : data;
  const horoscopeNote = horoscopeComparison
    ? `运限合参仅含${[horoscopeComparison.person1, horoscopeComparison.person2].some(({ decadalPeriod }) => decadalPeriod.kind === 'childhood') ? '阶段运限' : '大限'}与流年，完整专业证据尚未迁移。`
    : '运限合参与完整专业证据尚未迁移。';
  const calendarWarnings = [...new Set([...first.variants, ...second.variants].flatMap((item) => item.chart.limitations).filter((l) => isLunarDateDiscrepancyWarning(l) || l.includes('夏令时')))];
  return { input: source, charts: { person1: compact(first.data), person2: compact(second.data) }, selected,
    ...(horoscopeComparison ? { horoscopeComparison } : {}), ...(annualSync ? { annualSync } : {}),
    comparison: shouldCompare ? aggregate(first.variants, second.variants, input.comparisonPage) : null,
    limitation: `独立紫微双盘提供双方各自本命宫干四化、宫位叠合、生年四化及选定双盘的宫干化星跨盘定位；全部候选比较不汇总宫干飞化。不确定出生仅返回候选摘要，完整候选盘可通过独立紫微单盘获取。${horoscopeNote}${calendarWarnings.length ? `\n${calendarWarnings.join('\n')}` : ''}` };
}

export type ZiweiSynastryData = Awaited<ReturnType<typeof calculateData>>;

export function buildZiweiSynastryPromptMeta(data: ZiweiSynastryData, currentTime?: string): PromptMeta {
  const comparisonPage = data.comparison?.page;
  const uncertainTime = Boolean(
    (data.charts?.person1 && 'unknown' in data.charts.person1)
    || (data.charts?.person2 && 'unknown' in data.charts.person2),
  );
  return {
    uncertainTime,
    hasExactCrossBalance: false,
    isPaginated: Boolean(comparisonPage && ((comparisonPage.offset ?? 0) > 0 || comparisonPage.nextOffset !== null)),
    hasTiming: Boolean(data.annualSync || data.horoscopeComparison || data.input.referenceTime || data.input.syncYears || (data.selected && currentTime)),
  };
}

export async function ziweiSynastryIndependent(input: Input, context?: RuntimeContext, currentTime?: string) {
  const data = await calculateData(input, context);
  const effCurrentTime = currentTime ?? input.currentTime;
  return { data, summary: { title: '紫微双人合盘', lines: [data.selected ? `已选择双盘：${data.selected.evidence.overlays.length} 条宫位叠合` : '出生候选尚未确定', ...(data.comparison ? [`候选组合：${data.comparison.total}`] : [])] }, prompt: renderZiweiSynastryPrompt(data, input.question, input.prompt, effCurrentTime), promptMeta: buildZiweiSynastryPromptMeta(data, effCurrentTime) };
}

export async function promptForSavedZiweiSynastryIndependent(data: unknown, source: Source, question: string, options?: Input['prompt'], context?: RuntimeContext, savedCurrentTime?: string, referenceTime = savedCurrentTime) {
  const expected = await calculateData(source, context);
  const saved = data as { charts?: Partial<Record<PersonId, unknown>> } | null | undefined;
  const restoreClock = (person: PersonId) => {
    const chart = expected.charts[person];
    return 'unknown' in chart ? restoreZiweiCandidateClockMetadata(saved?.charts?.[person], chart.unknown.source) : saved?.charts?.[person];
  };
  const withClockMetadata = saved?.charts && { ...saved, charts: { ...saved.charts, person1: restoreClock('person1'), person2: restoreClock('person2') } };
  assertSavedSnapshotMatch(withClockMetadata, expected, '紫微双盘与双方出生资料不一致。');
  return { ...renderZiweiSynastryPrompt(expected, question, options, referenceTime ?? savedCurrentTime), promptMeta: buildZiweiSynastryPromptMeta(expected, referenceTime ?? savedCurrentTime) };
}
