import { resolveCompactZiweiReference, ziweiSyncYearResolver } from './ziwei/horoscope-range';
import catalog from './ziwei/data/independent-ziwei-synastry-catalog.json';
import { indexBy } from './shared/declarative';
import { resolveZiweiRules } from './defaults';
import type { z } from 'zod';
import type { ziweiSynastryIndependentInput } from '../schemas/index';
import type { RuntimeContext } from '../core/runtime-context';
import { inputError } from '../core/domain-error-base';
import { assertSavedSnapshotMatch } from '../core/snapshot-verify';
import type { PromptMeta } from '../prompt/prompt-meta';
import {
  calculateZiweiCandidateData,
  calculateZiweiIndependentData,
  type ZiweiBirthSegments,
  type ZiweiExactData,
} from './ziwei';
import { locateCrossFlying } from './ziwei-cross-flying';
import { computeZiweiSynastryFlowResonances, type PersonFlowMeta, type YearFlowMeta } from './ziwei-synastry-flow-resonance';
import { formatFixedTimezoneOffset, parseIsoTimestamp } from './shared/civil-time';
import { birthTimezoneOrDefault, isLunarDateDiscrepancyWarning } from './birth-time';
import { aggregateCandidateFacts } from './shared/candidate-aggregate';
import { formatBeijingInterval, splitTimeWindow } from './shared/flow-window';
import { civilYmdFromIso, computeExactAge } from './minor-guard';
import { lunarBirthToCivilDate } from './lunar-birth-date';
import { natalCivilDay } from './shared/natal-age';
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
// 候选区间右端不含，以最后一个可能的出生秒作为双方可共同起算的下界。
function birthConfirmedAt(chart: { basis: { utcDateTime: string } } | { unknown: { candidates: readonly { endTimestamp: number }[] } }, index?: number) {
  if ('basis' in chart) return parseIsoTimestamp(chart.basis.utcDateTime);
  const candidate = index === undefined ? undefined : chart.unknown.candidates[index];
  return candidate ? candidate.endTimestamp - 1000 : Infinity;
}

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
      ziweiBirthSegments(source.person1.birth, resolveZiweiRules(source.person1.rules)),
      ziweiBirthSegments(source.person2.birth, resolveZiweiRules(source.person2.rules)),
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
    const validFrom = birthConfirmedAt(data, value.candidateIndex);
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
    const yearLimits = chosen && input.syncYears ? ziweiSyncYearResolver(chosen.chart) : undefined;
    const zoneLabel = timeZoneId ?? `UTC${formatFixedTimezoneOffset(timezone)}`;
    return { data, variants, chosen, validFrom, horoscopeAt, yearLimits, zoneLabel };
  };
  const first = await person(source.person1, firstSegments);
  const second = await person(source.person2, secondSegments);
  if (!shouldCompare && (!first.chosen || !second.chosen)) {
    throw inputError('不比较全部候选时，须为出生时间不确定者指定候选。', 'compareCandidates');
  }
  let preparedCrossFlying: ReturnType<typeof locateCrossFlying> | undefined;
  const selected = first.chosen && second.chosen ? (() => {
    const baseEvidence = compatibility(first.chosen.chart.natal, second.chosen.chart.natal);
    const crossFlyingAll = locateCrossFlying(first.chosen.chart.natal, second.chosen.chart.natal);
    preparedCrossFlying = crossFlyingAll;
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
    const limits1 = first.yearLimits, limits2 = second.yearLimits;
    if (!limits1 || !limits2) throw inputError('未取得双方出生候选的排盘时钟，无法计算多年流年同步。', 'syncYears');
    const periods = (await Promise.all(
      Array.from({ length: input.syncYears!.endYear - input.syncYears!.startYear + 1 }, async (_, i) => {
        const year = input.syncYears!.startYear + i;
        const [a, b] = await Promise.all([limits1(year), limits2(year)]);
        const parts = a.spans.flatMap(one => b.spans.flatMap(two => splitTimeWindow({
          startTimestamp: Math.max(first.validFrom, second.validFrom, one.startTimestamp, two.startTimestamp),
          endTimestamp: Math.min(one.endTimestamp, two.endTimestamp),
        }, [...a.cuts, ...b.cuts])));
        return parts.length ? parts.map(part => ({ year, ...part }))
          : [{ year, status: 'no_overlap' as const, reason: '该公历年内双方有效运限没有共同时间区间。' }];
      }),
    )).flat();
    const years = await Promise.all(periods.map(async part => {
        if ('status' in part) return part;
        const { year, startTimestamp, endTimestamp } = part;
        const [h1, h2] = await Promise.all([first.horoscopeAt(startTimestamp), second.horoscopeAt(startTimestamp)]);
        const summarize = ({ decadal, yearly, decadalPeriod }: typeof h1) => {
          const pillar = (layer: typeof decadal) => `${layer.heavenlyStem}${layer.earthlyBranch}(${layer.natalPalace})`;
          return { decadalPeriod, decadal: pillar(decadal), yearly: pillar(yearly), yearlyMutagen: yearly.mutagen };
        };
        const locateOn = (natal: Natal, { earthlyBranch }: typeof h1.yearly) =>
          natal.palaces.find((palace) => palace.earthlyBranch === earthlyBranch)?.name ?? '';
        const { person1, person2 } = selected.natal;
        const buildYearMeta = (natal: Natal, h: typeof h1): YearFlowMeta => {
          const findMut = (layer: typeof h.yearly, m: string) => layer.mutagenPlacements.find((p) => p.mutagen === m);
          const lu = findMut(h.yearly, '禄'), quan = findMut(h.yearly, '权'), ke = findMut(h.yearly, '科'), ji = findMut(h.yearly, '忌');
          const dJi = findMut(h.decadal, '忌');
          const yIdx = natal.palaces.findIndex((p) => p.earthlyBranch === h.yearly.earthlyBranch);
          const dIdx = natal.palaces.findIndex((p) => p.earthlyBranch === h.decadal.earthlyBranch);
          const branchOf = (baseIdx: number, offset: number) => (baseIdx >= 0 ? natal.palaces[(baseIdx + offset) % 12]?.earthlyBranch : undefined);
          return {
            gz: `${h.yearly.heavenlyStem}${h.yearly.earthlyBranch}`,
            yDecStem: h.decadal.heavenlyStem,
            yDecJi: dJi?.star ?? '',
            yDecJiBranch: dJi?.targetBranch,
            yJi: ji?.star ?? '',
            yJiBranch: ji?.targetBranch,
            yLu: lu?.star,
            yLuBranch: lu?.targetBranch,
            yQuan: quan?.star,
            yQuanBranch: quan?.targetBranch,
            yKe: ke?.star,
            yKeBranch: ke?.targetBranch,
            ySpouseBranch: branchOf(yIdx, 10),
            yDecSpouseBranch: branchOf(dIdx, 10),
            yGuanBranch: branchOf(yIdx, 4),
            yCaiBranch: branchOf(yIdx, 8),
            yDecGuanBranch: branchOf(dIdx, 4),
            yDecCaiBranch: branchOf(dIdx, 8),
            yTianBranch: branchOf(yIdx, 3),
          };
        };
        const buildMeta = (natal: Natal, h: typeof h1): PersonFlowMeta => {
          const dJi = h.decadal.mutagenPlacements.find((p) => p.mutagen === '忌');
          const dIdx = natal.palaces.findIndex((p) => p.earthlyBranch === h.decadal.earthlyBranch);
          return {
            palaces: natal.palaces,
            decBranch: h.decadal.earthlyBranch,
            decPalName: h.decadal.natalPalace,
            decJiStar: dJi?.star,
            decJiBranch: dJi?.targetBranch,
            decGuanBranch: dIdx >= 0 ? natal.palaces[(dIdx + 4) % 12]?.earthlyBranch : undefined,
            decCaiBranch: dIdx >= 0 ? natal.palaces[(dIdx + 8) % 12]?.earthlyBranch : undefined,
            decSpouseBranch: dIdx >= 0 ? natal.palaces[(dIdx + 10) % 12]?.earthlyBranch : undefined,
            yearMeta: new Map([[year, buildYearMeta(natal, h)]]),
          };
        };
        const rel = input.relationship ?? 'general';
        const resonances = computeZiweiSynastryFlowResonances({
          selected,
          people: { person1: '甲方', person2: '乙方' },
          m1: buildMeta(person1, h1),
          m2: buildMeta(person2, h2),
          currentFlowYears: { person1: year, person2: year },
          periods: [{ year, key: year, span: '' }],
          currentYearJi: {
            person1: h1.yearly.mutagenPlacements.find((p) => p.mutagen === '忌'),
            person2: h2.yearly.mutagenPlacements.find((p) => p.mutagen === '忌'),
          },
          isCareer: rel === 'career' || rel === 'workplace',
          isMarriage: rel === 'marriage',
          palLabel: (name) => name,
        }).slice(0, 6);
        return {
          year,
          status: 'ok' as const,
          span: formatBeijingInterval(part),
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
          ...(resonances.length ? { resonances } : {}),
        };
    }));
    return {
      startYear: input.syncYears!.startYear,
      endYear: input.syncYears!.endYear,
      years,
      timeZones: { person1: first.zoneLabel, person2: second.zoneLabel },
      limitation: `多年流年同步取双方出生时区（甲方 ${first.zoneLabel}，乙方 ${second.zoneLabel}）同名公历年与有效运限的交集，依各自换岁和换年法分段（北京时，含起不含止）。`,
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
  const data = { input: source, charts: { person1: compact(first.data), person2: compact(second.data) }, selected,
    ...(horoscopeComparison ? { horoscopeComparison } : {}), ...(annualSync ? { annualSync } : {}),
    comparison: shouldCompare ? aggregate(first.variants, second.variants, input.comparisonPage) : null,
    limitation: `独立紫微双盘提供双方各自本命宫干四化、宫位叠合、生年四化及选定双盘的宫干化星跨盘定位；全部候选比较不汇总宫干飞化。不确定出生仅返回候选摘要，完整候选盘可通过独立紫微单盘获取。${horoscopeNote}${calendarWarnings.length ? `\n${calendarWarnings.join('\n')}` : ''}` };
  // 在压缩候选之前保留已选盘，仅供本次渲染使用，不把内部运限写入存档。
  const flowsAt = async (iso?: string) => {
    if (!first.chosen || !second.chosen) return;
    const timestamp = parseIsoTimestamp(input.referenceTime ?? iso ?? '');
    const commonStart = Math.max(first.validFrom, second.validFrom);
    if (!Number.isFinite(timestamp) || timestamp < commonStart) return;
    const [person1, person2] = await Promise.all([
      resolveCompactZiweiReference(first.chosen.chart, timestamp, commonStart),
      resolveCompactZiweiReference(second.chosen.chart, timestamp, commonStart),
    ]);
    return person1 && person2 ? {
      person1: { ...person1, chart: first.chosen.chart },
      person2: { ...person2, chart: second.chosen.chart },
    } : undefined;
  };
  return { data, flowsAt, preparedCrossFlying };
}

export type ZiweiSynastryData = Awaited<ReturnType<typeof calculateData>>['data'];

export function buildZiweiSynastryPromptMeta(data: ZiweiSynastryData, currentTime?: string, hasCurrentFlow?: boolean): PromptMeta {
  const comparisonPage = data.comparison?.page;
  const uncertainTime = Boolean(
    (data.charts?.person1 && 'unknown' in data.charts.person1)
    || (data.charts?.person2 && 'unknown' in data.charts.person2),
  );
  const timing = hasCurrentFlow ?? Boolean(data.selected && currentTime && (['person1', 'person2'] as const).every((id) =>
    data.charts?.[id] && data.input?.[id]
    && parseIsoTimestamp(currentTime) >= birthConfirmedAt(data.charts[id], data.input[id].candidateIndex)));
  const reference = data.input?.referenceTime ?? currentTime;
  const hasRefTime = Boolean(reference && /[T ]/.test(reference));
  const ages: number[] = [];
  for (const id of ['person1', 'person2'] as const) {
    const entry = data.input?.[id];
    if (!entry?.birth) continue;
    const { birth, candidateIndex } = entry;
    const chart = data.charts?.[id];
    const ref = hasRefTime
      ? natalCivilDay(reference!, birth)
      : reference
        ? civilYmdFromIso(reference, true)
        : data.input?.syncYears
          ? { year: data.input.syncYears.startYear, month: 1, day: 1 }
          : civilYmdFromIso(undefined, true);
    if (!ref) continue;
    const timestamps = chart && 'basis' in chart
      ? [chart.basis.utcDateTime]
      : chart && 'unknown' in chart && chart.unknown?.candidates?.length
        ? (() => {
            const chosen = candidateIndex === undefined ? undefined : chart.unknown.candidates[candidateIndex];
            return chosen
              ? [chosen.startTimestamp, chosen.endTimestamp - 1000]
              : [chart.unknown.candidates[0]!.startTimestamp, chart.unknown.candidates.at(-1)!.endTimestamp - 1000];
          })()
        : [];
    if (timestamps.length) {
      for (const ts of timestamps) {
        const age = computeExactAge(natalCivilDay(ts, birth), ref);
        if (age >= 0) ages.push(age);
      }
      continue;
    }
    let birthDay: { year: number; month?: number; day?: number } | undefined = birth;
    if (birth.calendar === 'lunar') {
      try {
        birthDay = lunarBirthToCivilDate(birth.year, birth.month, birth.day, birth.leapMonth);
      } catch {
        birthDay = undefined;
      }
    }
    if (birthDay && Number.isFinite(birthDay.year)) {
      const age = computeExactAge(birthDay, ref);
      if (age >= 0) ages.push(age);
    }
  }
  return {
    uncertainTime,
    hasExactCrossBalance: false,
    isPaginated: Boolean(comparisonPage && ((comparisonPage.offset ?? 0) > 0 || comparisonPage.nextOffset !== null)),
    hasTiming: Boolean(data.annualSync?.years.some(year => year.status === 'ok') || data.horoscopeComparison || timing),
    subjectAge: ages.length ? Math.min(...ages) : null,
  };
}

export async function ziweiSynastryIndependent(input: Input, context?: RuntimeContext, currentTime?: string) {
  const { data, flowsAt, preparedCrossFlying } = await calculateData(input, context);
  const effCurrentTime = currentTime ?? input.currentTime;
  const flows = await flowsAt(effCurrentTime);
  return { data, summary: { title: '紫微双人合盘', lines: [data.selected ? `已选择双盘：${data.selected.evidence.overlays.length} 条宫位叠合` : '出生候选尚未确定', ...(data.comparison ? [`候选组合：${data.comparison.total}`] : [])] }, prompt: await renderZiweiSynastryPrompt(data, input.question, input.prompt, effCurrentTime, flows, preparedCrossFlying), promptMeta: buildZiweiSynastryPromptMeta(data, effCurrentTime, Boolean(flows)) };
}

export async function promptForSavedZiweiSynastryIndependent(data: unknown, source: Source, question: string, options?: Input['prompt'], context?: RuntimeContext, savedCurrentTime?: string, referenceTime = savedCurrentTime) {
  const { data: expected, flowsAt, preparedCrossFlying } = await calculateData(source, context);
  assertSavedSnapshotMatch(data, expected, '紫微双盘与双方出生资料或时制不一致，请重新排盘。');
  const currentTime = referenceTime ?? savedCurrentTime;
  const flows = await flowsAt(currentTime);
  return { ...await renderZiweiSynastryPrompt(expected, question, options, currentTime, flows, preparedCrossFlying), promptMeta: buildZiweiSynastryPromptMeta(expected, currentTime, Boolean(flows)) };
}
