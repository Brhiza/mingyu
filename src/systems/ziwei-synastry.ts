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

type Input = z.infer<typeof ziweiSynastryIndependentInput>;
type Source = Pick<Input, 'person1' | 'person2' | 'relationship' | 'referenceTime' | 'syncYears' | 'compareCandidates' | 'comparisonPage' | 'prompt'>;
export type ZiweiSynastryPersonId = 'person1' | 'person2';
export type ZiweiSynastryPromptOptions = Input['prompt'];
type PersonId = ZiweiSynastryPersonId;
type Natal = ZiweiExactData['natal'];
const roles = catalog.roles;
const stars = (palace: Natal['palaces'][number]) => [...palace.majorStars, ...palace.minorStars, ...palace.adjectiveStars];
const AUSPICIOUS_RELIEF_STARS = new Set(catalog.AUSPICIOUS_RELIEF_STARS);
const MALEFIC_STARS = new Set(catalog.maleficStars);
const SELF_KEY_PALACES = new Set(catalog.SELF_KEY_PALACES);
const RELATION_FOCUS_PALACES: Record<keyof typeof roles, string[]> = catalog.RELATION_FOCUS_PALACES as Record<keyof typeof roles, string[]>;

export interface ZiweiSynastryJiModulation {
  direction: 'person1->person2' | 'person2->person1';
  sourceType: '宫干飞忌' | '生年化忌';
  sourcePalace: string;
  star: string;
  targetPalace: string;
  targetBranch: string;
  targetBody: boolean;
  status: '有缓冲' | '吉煞并见（须防叠忌/交战）' | '叠忌承压' | '无明解';
  reliefFactors: string[];
  aggravationFactors?: string[];
}

export interface ZiweiSynastryFlyingBalance {
  relationship: keyof typeof roles;
  luPattern: '双向互禄' | '单向飞禄牵引（第一人→第二人）' | '单向飞禄牵引（第二人→第一人）' | '未见核心宫位互禄';
  p1ToP2Lu: string[];
  p2ToP1Lu: string[];
  jiModulations: ZiweiSynastryJiModulation[];
  coreOverlays: string[];
}

export function buildZiweiSynastryFlyingBalance(
  first: Natal,
  second: Natal,
  relationship: keyof typeof roles,
  crossFlyingInput?: ReturnType<typeof locateCrossFlying>,
  crossMutagensInput?: ReturnType<typeof compatibility>['crossMutagens'],
): ZiweiSynastryFlyingBalance {
  const crossFlying = crossFlyingInput ?? locateCrossFlying(first, second);
  const crossMutagens = crossMutagensInput ?? compatibility(first, second).crossMutagens;
  const focusSet = new Set(RELATION_FOCUS_PALACES[relationship] ?? ['命', '夫妻']);
  const targetKeySet = new Set([...SELF_KEY_PALACES, ...focusSet]);
  const natals: Record<PersonId, Natal> = { person1: first, person2: second };

  const isSourceFocus = (palaceName: string, person: PersonId) => {
    const norm = normalizeZiweiPalaceName(palaceName);
    if (focusSet.has(norm)) return true;
    const palace = natals[person].palaces.find((p) => normalizeZiweiPalaceName(p.name) === norm);
    return Boolean(palace?.isBodyPalace);
  };

  const isTargetKey = (palaceName: string, isBody: boolean) =>
    isBody || targetKeySet.has(normalizeZiweiPalaceName(palaceName));

  const flyingHits = crossFlying.paths.map((path) => ({
    ...path,
    sourceType: '宫干飞忌' as const,
    label: `${path.sourcePalace}飞禄(${path.star})→${path.targetPalace}`,
    isFocused: isSourceFocus(path.sourcePalace, path.sourcePerson),
  }));
  const birthHits = crossMutagens.map((item) => ({
    ...item,
    targetBranch: item.targetEarthlyBranch,
    sourceType: '生年化忌' as const,
    label: `生年化禄(${item.star})入${item.targetPalace}`,
    isFocused: true,
  }));
  const allHits = [...flyingHits, ...birthHits];
  const coreHits = allHits.filter((item) =>
    item.isFocused && isTargetKey(item.targetPalace, item.targetBody));
  const luFor = (person: PersonId) => coreHits.filter((hit) => hit.mutagen === '禄' && hit.sourcePerson === person)
    .map((hit) => hit.label + (hit.targetBody ? '(身)' : ''));
  const p1ToP2Lu = luFor('person1');
  const p2ToP1Lu = luFor('person2');

  const luDirection = p1ToP2Lu.length ? (p2ToP1Lu.length ? 'both' : 'first') : p2ToP1Lu.length ? 'second' : 'neither';
  const luPattern = catalog.luPatterns[luDirection] as ZiweiSynastryFlyingBalance['luPattern'];

  const jiHitKey = (hit: (typeof coreHits)[number]) =>
    hit.sourceType === '宫干飞忌'
      ? `fly:${hit.sourcePerson}:${hit.sourcePalace}:${hit.star}:${hit.targetBranch}`
      : `birth:${hit.sourcePerson}:${hit.star}:${hit.targetBranch}`;

  const uniqueCoreJiHits: (typeof coreHits)[number][] = [];
  const seenCoreJi = new Set<string>();
  for (const hit of coreHits) {
    if (hit.mutagen !== '忌') continue;
    const key = jiHitKey(hit);
    if (seenCoreJi.has(key)) continue;
    seenCoreJi.add(key);
    uniqueCoreJiHits.push(hit);
  }

  const findTargetPalaceModulation = (
    sourcePerson: PersonId,
    targetPerson: PersonId,
    targetPalaceName: string,
    targetBranch: string,
    currentKey: string,
  ) => {
    const factors: string[] = [];
    const aggravations: string[] = [];
    const targetNorm = normalizeZiweiPalaceName(targetPalaceName);

    for (const hit of coreHits) {
      if (hit.targetPerson !== targetPerson || hit.targetBranch !== targetBranch
        || (hit.mutagen !== '禄' && hit.mutagen !== '科')) continue;
      const origin = hit.sourceType === '宫干飞忌' ? `${hit.sourcePalace}飞` : '生年化';
      factors.push(`对方${origin}${hit.mutagen}(${hit.star})同宫缓解`);
      if (hit.mutagen === '禄') {
        aggravations.push(`同宫对方${origin}禄(${hit.star})（须防禄忌交战）`);
      }
    }
    const otherSameTargetJi = uniqueCoreJiHits
      .filter((hit) => hit.sourcePerson === sourcePerson && hit.targetPerson === targetPerson
        && hit.targetBranch === targetBranch && jiHitKey(hit) !== currentKey)
      .map((hit) => (hit.sourceType === '宫干飞忌' ? `${hit.sourcePalace}飞忌(${hit.star})` : `生年化忌(${hit.star})`));
    if (otherSameTargetJi.length > 0) {
      aggravations.push(`对方多路化忌同入（另见${otherSameTargetJi.join('、')}，形成跨盘叠忌）`);
    }
    const palace = natals[targetPerson].palaces.find(
      (p) => p.earthlyBranch === targetBranch || normalizeZiweiPalaceName(p.name) === targetNorm,
    );
    if (palace) {
      const allStars = stars(palace);
      for (const s of allStars) {
        if (s.mutagen === '忌') aggravations.push(`本命${s.name}化忌（形成叠忌）`);
        else if (s.mutagen === '禄') {
          factors.push(`本命${s.name}化禄`);
          aggravations.push(`同宫本命${s.name}化禄（须防禄忌交战）`);
        } else if (s.mutagen === '权' || s.mutagen === '科') {
          factors.push(`本命${s.name}化${s.mutagen}`);
        }
        if (AUSPICIOUS_RELIEF_STARS.has(s.name)) factors.push(`本命${s.name}`);
        if (MALEFIC_STARS.has(s.name)) aggravations.push(`本命${s.name}`);
      }
    }

    return {
      reliefFactors: [...new Set(factors)],
      aggravationFactors: [...new Set(aggravations)],
    };
  };

  const resolveJiModulationStatus = (
    reliefFactors: readonly string[],
    aggravationFactors: readonly string[],
  ): ZiweiSynastryJiModulation['status'] => {
    const hasRelief = reliefFactors.length > 0;
    const hasAggravation = aggravationFactors.length > 0;
    if (hasRelief && hasAggravation) return '吉煞并见（须防叠忌/交战）';
    if (hasRelief) return '有缓冲';
    if (aggravationFactors.some((f) => f.includes('叠忌'))) return '叠忌承压';
    return '无明解';
  };

  const jiModulations: ZiweiSynastryJiModulation[] = [];
  for (const hit of uniqueCoreJiHits) {
    const { sourceType, sourcePerson, sourcePalace, targetPerson, star, targetPalace, targetBranch, targetBody } = hit;
    const key = jiHitKey(hit);
    const { reliefFactors, aggravationFactors } = findTargetPalaceModulation(
      sourcePerson, targetPerson, targetPalace, targetBranch, key,
    );
    jiModulations.push({
      direction: sourcePerson === 'person1' ? 'person1->person2' : 'person2->person1',
      sourceType, sourcePalace, star, targetPalace, targetBranch, targetBody,
      status: resolveJiModulationStatus(reliefFactors, aggravationFactors),
      reliefFactors,
      ...(aggravationFactors.length ? { aggravationFactors } : {}),
    });
  }

  // 3. 关系核心宫位同支叠合呼应
  const byBranchSecond = indexBy(second.palaces, (palace) => palace.earthlyBranch);
  const coreOverlays: string[] = [];
  for (const p1 of first.palaces) {
    const p2 = byBranchSecond.get(p1.earthlyBranch);
    if (!p2) continue;
    const hit1 = focusSet.has(normalizeZiweiPalaceName(p1.name)) || p1.isBodyPalace;
    const hit2 = focusSet.has(normalizeZiweiPalaceName(p2.name)) || p2.isBodyPalace;
    if (!hit1 && !hit2) continue;
    const s1 = p1.majorStars.map((s) => s.name).join('、') || '空宫';
    const s2 = p2.majorStars.map((s) => s.name).join('、') || '空宫';
    coreOverlays.push(
      `第一人${p1.name}${p1.isBodyPalace ? '(身)' : ''}（${s1}）叠第二人${p2.name}${p2.isBodyPalace ? '(身)' : ''}（${s2}）于${p1.earthlyBranch}宫`,
    );
  }

  return { relationship, luPattern, p1ToP2Lu, p2ToP1Lu, jiModulations, coreOverlays };
}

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
  const calendarWarnings = [...new Set([...first.variants, ...second.variants].flatMap((item) => item.chart.limitations).filter(isLunarDateDiscrepancyWarning))];
  return { input: source, charts: { person1: compact(first.data), person2: compact(second.data) }, selected,
    ...(horoscopeComparison ? { horoscopeComparison } : {}), ...(annualSync ? { annualSync } : {}),
    comparison: shouldCompare ? aggregate(first.variants, second.variants, input.comparisonPage) : null,
    limitation: `独立紫微双盘提供双方各自本命宫干四化、宫位叠合、生年四化及选定双盘的宫干化星跨盘定位；全部候选比较不汇总宫干飞化。不确定出生仅返回候选摘要，完整候选盘可通过独立紫微单盘获取。${horoscopeNote}${calendarWarnings.length ? `\n${calendarWarnings.join('\n')}` : ''}` };
}

export type ZiweiSynastryData = Awaited<ReturnType<typeof calculateData>>;

export function buildZiweiSynastryPromptMeta(data: ZiweiSynastryData): PromptMeta {
  const comparisonPage = data.comparison?.page;
  const uncertainTime = Boolean(
    (data.charts?.person1 && 'unknown' in data.charts.person1)
    || (data.charts?.person2 && 'unknown' in data.charts.person2),
  );
  return {
    uncertainTime,
    hasExactCrossBalance: false,
    isPaginated: Boolean(comparisonPage && ((comparisonPage.offset ?? 0) > 0 || comparisonPage.nextOffset !== null)),
    hasTiming: Boolean(data.annualSync || data.horoscopeComparison || data.input.referenceTime || data.input.syncYears),
  };
}

export async function ziweiSynastryIndependent(input: Input, context?: RuntimeContext) {
  const data = await calculateData(input, context);
  return { data, summary: { title: '紫微双人合盘', lines: [data.selected ? `已选择双盘：${data.selected.evidence.overlays.length} 条宫位叠合` : '出生候选尚未确定', ...(data.comparison ? [`候选组合：${data.comparison.total}`] : [])] }, prompt: renderZiweiSynastryPrompt(data, input.question, input.prompt), promptMeta: buildZiweiSynastryPromptMeta(data) };
}

export async function promptForSavedZiweiSynastryIndependent(data: unknown, source: Source, question: string, options?: Input['prompt'], context?: RuntimeContext) {
  const expected = await calculateData(source, context);
  const saved = data as { charts?: Partial<Record<PersonId, unknown>> } | null | undefined;
  const restoreClock = (person: PersonId) => {
    const chart = expected.charts[person];
    return 'unknown' in chart ? restoreZiweiCandidateClockMetadata(saved?.charts?.[person], chart.unknown.source) : saved?.charts?.[person];
  };
  const withClockMetadata = saved?.charts && { ...saved, charts: { ...saved.charts, person1: restoreClock('person1'), person2: restoreClock('person2') } };
  assertSavedSnapshotMatch(withClockMetadata, expected, '紫微双盘与双方出生资料不一致。');
  return { ...renderZiweiSynastryPrompt(expected, question, options), promptMeta: buildZiweiSynastryPromptMeta(expected) };
}
