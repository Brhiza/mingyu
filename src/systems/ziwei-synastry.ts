import catalog from './ziwei/data/independent-ziwei-synastry-catalog.json';
import { bulletList, formatSections, indexBy } from './shared/declarative';
import { normalizeZiweiRules } from './ziwei/index';
import type { z } from 'zod';
import type { ziweiSynastryIndependentInput } from '../schemas/index';
import type { RuntimeContext } from '../core/runtime-context';
import { sameJsonValue } from '../core/json-value';
import { calculateZiweiCandidateData, calculateZiweiIndependentData, type ZiweiBirthSegments, selectZiweiClassicsForPalaces, type ZiweiExactData } from './ziwei';
import { formatNatalFlying, formatScopeMutagens } from './ziwei-flying';
import { formatCrossFlying, locateCrossFlying } from './ziwei-cross-flying';
import { formatFixedTimezoneOffset, resolveCivilDayStart } from './shared/civil-time';
import { birthTimezoneOrDefault, isLunarDateDiscrepancyWarning } from './birth-time';
import { dedupeExcerpts, formatClassicExcerpts, selectZiweiClassics } from './classics/index';
import { buildMethodSituationDigest } from './situation-digest';

type Input = z.infer<typeof ziweiSynastryIndependentInput>;
type Source = Pick<Input, 'person1' | 'person2' | 'relationship' | 'referenceTime' | 'syncYears' | 'compareCandidates' | 'comparisonPage' | 'prompt'>;
type PersonId = 'person1' | 'person2';
type Natal = ZiweiExactData['natal'];
const roles = catalog.roles;
const schools = catalog.schools;
const stars = (palace: Natal['palaces'][number]) => [...palace.majorStars, ...palace.minorStars, ...palace.adjectiveStars];
const AUSPICIOUS_RELIEF_STARS = new Set(catalog.AUSPICIOUS_RELIEF_STARS);
const MALEFIC_STARS = new Set(catalog.maleficStars);
const SELF_KEY_PALACES = new Set(catalog.SELF_KEY_PALACES);
const RELATION_FOCUS_PALACES: Record<keyof typeof roles, string[]> = catalog.RELATION_FOCUS_PALACES as Record<keyof typeof roles, string[]>;

function normalizeZiweiPalaceName(name: string): string {
  const bare = name.endsWith('宫') ? name.slice(0, -1) : name;
  return bare === '仆役' ? '交友' : bare;
}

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
    ...path, sourceType: '宫干飞忌' as const, label: `${path.sourcePalace}飞禄(${path.star})→${path.targetPalace}`,
    isFocused: isSourceFocus(path.sourcePalace, path.sourcePerson),
  }));
  const birthHits = crossMutagens.map((item) => ({
    ...item, targetBranch: item.targetEarthlyBranch, sourceType: '生年化忌' as const,
    label: `生年化禄(${item.star})入${item.targetPalace}`, isFocused: true,
  }));
  const allHits = [...flyingHits, ...birthHits];
  const coreHits = allHits.filter((item) =>
    item.isFocused && isTargetKey(item.targetPalace, item.targetBody));
  const luFor = (person: PersonId) => coreHits.filter((hit) => hit.mutagen === '禄' && hit.sourcePerson === person)
    .map((hit) => hit.label + (hit.targetBody ? '(身)' : ''));
  const p1ToP2Lu = luFor('person1'), p2ToP1Lu = luFor('person2');

  const luDirection = p1ToP2Lu.length ? (p2ToP1Lu.length ? 'both' : 'first') : p2ToP1Lu.length ? 'second' : 'neither';
  const luPattern = catalog.luPatterns[luDirection] as ZiweiSynastryFlyingBalance['luPattern'];

  const findTargetPalaceModulation = (targetPerson: PersonId, targetPalaceName: string, targetBranch: string) => {
    const factors: string[] = [];
    const aggravations: string[] = [];
    const targetNorm = normalizeZiweiPalaceName(targetPalaceName);

    for (const hit of allHits) {
      if (hit.targetPerson !== targetPerson || hit.targetBranch !== targetBranch
        || (hit.mutagen !== '禄' && hit.mutagen !== '科')) continue;
      const origin = hit.sourceType === '宫干飞忌' ? `${hit.sourcePalace}飞` : '生年化';
      factors.push(`对方${origin}${hit.mutagen}(${hit.star})同宫缓解`);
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
  const seenJi = new Set<string>();

  for (const hit of coreHits) {
    if (hit.mutagen !== '忌') continue;
    const { sourceType, sourcePerson, sourcePalace, targetPerson, star, targetPalace, targetBranch, targetBody } = hit;
    const key = sourceType === '宫干飞忌' ? `fly:${sourcePerson}:${sourcePalace}:${star}:${targetBranch}`
      : `birth:${sourcePerson}:${star}:${targetBranch}`;
    if (seenJi.has(key)) continue;
    seenJi.add(key);
    const { reliefFactors, aggravationFactors } = findTargetPalaceModulation(targetPerson, targetPalace, targetBranch);
    jiModulations.push({
      direction: sourcePerson === 'person1' ? 'person1->person2' : 'person2->person1',
      sourceType, sourcePalace, star, targetPalace, targetBranch, targetBody,
      status: resolveJiModulationStatus(reliefFactors, aggravationFactors), reliefFactors,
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

  return {
    relationship,
    luPattern,
    p1ToP2Lu,
    p2ToP1Lu,
    jiModulations,
    coreOverlays,
  };
}

function formatZiweiSynastryFlyingBalance(balance: ZiweiSynastryFlyingBalance, people: Record<PersonId, string>): string {
  const replaceNames = (text: string) =>
    text.replace(/第一人|第二人/g, (t) => (t === '第一人' ? people.person1 : people.person2));
  const luLine = `互禄与飞禄牵引方向：${replaceNames(balance.luPattern)}；${people.person1}→${people.person2}：${balance.p1ToP2Lu.slice(0, 4).join('、') || catalog.prompt.noCoreLu}；${people.person2}→${people.person1}：${balance.p2ToP1Lu.slice(0, 4).join('、') || catalog.prompt.noCoreLu}。`;

  const formatSideJi = (source: PersonId, target: PersonId, limit = 5) => {
    const from = people[source], to = people[target];
    const list = balance.jiModulations.filter((item) => item.direction === `${source}->${target}`);
    const shown = list.slice(0, limit).map(({ sourcePalace, sourceType, star, targetPalace, targetBody, targetBranch,
      status, reliefFactors, aggravationFactors }) => {
      const aggr = aggravationFactors?.length ? `｜叠险：${aggravationFactors.slice(0, 3).join('、')}` : '';
      const relief = reliefFactors.slice(0, 4).join('、') || catalog.prompt.noRelief;
      return `${from}${sourcePalace}${sourceType}(${star})→${to}${targetPalace}${targetBody ? '(身)' : ''}(${targetBranch})［${status}：${relief}${aggr}］`;
    });
    if (list.length > limit) shown.push(`${from}侧另有 ${list.length - limit} 项飞忌`);
    return shown;
  };
  const ji = [...formatSideJi('person1', 'person2'), ...formatSideJi('person2', 'person1')];
  return bulletList([
    luLine,
    `飞忌冲击与缓解制衡：${ji.join('；') || catalog.prompt.noJi}。`,
    `核心宫位叠合：${balance.coreOverlays.slice(0, 6).map(replaceNames).join('；') || '无'}。`,
  ]).join('\n');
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
type Fact = Evidence['overlays'][number] | Evidence['crossMutagens'][number] | Evidence['gaps'][number];
type Variant = { index: number | null; chart: ZiweiExactData };
function aggregate(first: Variant[], second: Variant[], page?: Input['comparisonPage']) {
  const total = first.length * second.length;
  if (total > 1024) throw new Error('出生候选组合超过 1024 组，请缩小出生时段。');
  const facts = new Map<string, { fact: Fact; count: number; example: { person1Index: number | null; person2Index: number | null } }>();
  for (const a of first) for (const b of second) {
    const evidence = compatibility(a.chart.natal, b.chart.natal), seen = new Set<string>();
    for (const fact of [...evidence.overlays, ...evidence.crossMutagens, ...evidence.gaps]) {
      const key = JSON.stringify(fact);
      if (seen.has(key)) continue;
      seen.add(key);
      const item = facts.get(key);
      if (item) item.count++; else facts.set(key, { fact, count: 1, example: { person1Index: a.index, person2Index: b.index } });
    }
  }
  const all = [...facts.values()], variable = all.filter((item) => item.count < total), offset = page?.offset ?? 0, limit = page?.limit ?? 100;
  if (offset > 0 && offset >= variable.length) throw new Error('候选变化事实分页偏移超出范围。');
  return { person1Candidates: first.length, person2Candidates: second.length, total, common: all.filter((item) => item.count === total), variable: variable.slice(offset, offset + limit),
    variableTotal: variable.length, page: { offset, limit, nextOffset: offset + limit < variable.length ? offset + limit : null },
    limitation: catalog.candidateLimitation };
}
function buildPersonHoroscope(chart: ZiweiExactData) {
  const ref = chart.reference;
  if (!ref) throw new Error('紫微双盘缺少参考时刻运限数据。');
  const summarize = (scope: 'decadal' | 'yearly') => {
    const layer = ref.layers[scope];
    return {
      index: layer.index,
      heavenlyStem: layer.heavenlyStem,
      earthlyBranch: layer.earthlyBranch,
      natalPalace: chart.natal.palaces[layer.index]?.name ?? '',
      palaceNames: layer.palaceNames,
      mutagen: layer.mutagen,
      mutagenPlacements: layer.mutagenPlacements,
    };
  };
  return {
    localDateTime: ref.localDateTime,
    timezone: ref.timezone,
    decadal: summarize('decadal'),
    decadalPeriod: ref.decadalPeriod,
    yearly: summarize('yearly'),
  };
}

const periodName = (period: ReturnType<typeof buildPersonHoroscope>['decadalPeriod']) =>
  period.kind === 'childhood' ? '童限' : '大限';
const periodLabel = (period: ReturnType<typeof buildPersonHoroscope>['decadalPeriod']) =>
  `${periodName(period)}（${period.range.join('–')}岁）`;


async function calculateData(input: Source, context?: RuntimeContext) {
  const source = { person1: input.person1, person2: input.person2, relationship: input.relationship ?? 'general' as const,
    ...(input.referenceTime ? { referenceTime: input.referenceTime } : {}),
    ...(input.syncYears ? { syncYears: input.syncYears } : {}),
    ...(input.compareCandidates !== undefined ? { compareCandidates: input.compareCandidates } : {}), ...(input.comparisonPage ? { comparisonPage: input.comparisonPage } : {}), ...(input.prompt ? { prompt: input.prompt } : {}) };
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
    if (value.candidateIndex !== undefined && !variants[value.candidateIndex]) throw new Error(`紫微出生候选索引超出范围：共有 ${variants.length} 项。`);
    const chosen = 'unknown' in data ? (value.candidateIndex === undefined ? null : variants[value.candidateIndex]) : variants[0];
    const segment = 'unknown' in data && chosen ? data.unknown.candidates[chosen.index!] : undefined;
    const validFrom = segment ? segment.endTimestamp - 1000 : chosen ? Date.parse(chosen.chart.basis.utcDateTime) : Infinity;
    const horoscopeAt = async (timestamp: number) => {
      if (timestamp < validFrom) throw new Error('运限参考时刻不得早于所选出生区间内的最晚候选瞬时。');
      const sourceAt = { ...natalSource, referenceTime: new Date(timestamp).toISOString() };
      const chart = segment
        ? await calculateZiweiCandidateData(sourceAt, segment)
        : timestamp === Date.parse(input.referenceTime ?? '') && chosen?.chart.reference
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
  const first = await person(source.person1, firstSegments), second = await person(source.person2, secondSegments);
  if (!shouldCompare && (!first.chosen || !second.chosen)) throw new Error('不比较全部候选时，须为出生时间不确定者指定候选。');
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
    person1: await first.horoscopeAt(Date.parse(input.referenceTime)),
    person2: await second.horoscopeAt(Date.parse(input.referenceTime)),
    limitation: catalog.horoscopeLimitation,
  } : null;
  const annualSync = selected && input.syncYears ? await (async () => {
    const years = await Promise.all(
      Array.from({ length: input.syncYears!.endYear - input.syncYears!.startYear + 1 }, async (_, i) => {
        const year = input.syncYears!.startYear + i;
        const startTimestamp = Math.max(first.validFrom, second.validFrom,
          first.yearStart(year),
          second.yearStart(year));
        const endTimestamp = Math.min(first.yearStart(year + 1), second.yearStart(year + 1));
        if (startTimestamp >= endTimestamp) {
          return { year, status: 'no_overlap' as const, sampleTimestamp: null, reason: '该公历年内双方有效运限没有共同时间区间。' };
        }
        const preferred = Date.UTC(year, 5, 15, 4);
        const sampleTimestamp = (preferred >= startTimestamp && preferred < endTimestamp)
          ? preferred : Math.floor((startTimestamp + endTimestamp) / 2);
        const [h1, h2] = await Promise.all([
          first.horoscopeAt(sampleTimestamp),
          second.horoscopeAt(sampleTimestamp),
        ]);
        const summarize = ({ decadal, yearly, decadalPeriod }: typeof h1) => {
          const pillar = (layer: typeof decadal) => `${layer.heavenlyStem}${layer.earthlyBranch}(${layer.natalPalace})`;
          return { decadalPeriod, decadal: pillar(decadal), yearly: pillar(yearly), yearlyMutagen: yearly.mutagen };
        };
        const locateOn = (natal: Natal, { earthlyBranch }: typeof h1.yearly) =>
          natal.palaces.find((palace) => palace.earthlyBranch === earthlyBranch)?.name ?? '';
        const { person1, person2 } = selected.natal;
        return {
          year, status: 'ok' as const, sampleTimestamp, window: { startTimestamp, endTimestamp },
          person1: summarize(h1), person2: summarize(h2),
          decadalOverlap: {
            sameDecadalBranch: h1.decadal.earthlyBranch === h2.decadal.earthlyBranch,
            person1DecadalOnPerson2Palace: locateOn(person2, h1.decadal),
            person2DecadalOnPerson1Palace: locateOn(person1, h2.decadal),
          },
          yearlyOverlap: {
            sameBranch: h1.yearly.earthlyBranch === h2.yearly.earthlyBranch, yearlyBranch: h1.yearly.earthlyBranch,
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
  const compact = (data: typeof first.data) => 'unknown' in data ? { input: data.input, unknown: { source: data.unknown.source, possible: data.unknown.possible, limitation: data.unknown.limitation,
    candidates: data.unknown.candidates.map(({ chart, ...segment }) => ({ ...segment, soulBranch: chart.natal.soulBranch, bodyBranch: chart.natal.bodyBranch, fiveElementsClass: chart.natal.fiveElementsClass })) } } : data;
  const horoscopeNote = horoscopeComparison
    ? `运限合参仅含${[horoscopeComparison.person1, horoscopeComparison.person2].some(({ decadalPeriod }) => decadalPeriod.kind === 'childhood') ? '阶段运限' : '大限'}与流年，完整专业证据尚未迁移。`
    : '运限合参与完整专业证据尚未迁移。';
  const calendarWarnings = [...new Set([...first.variants, ...second.variants].flatMap((item) => item.chart.limitations).filter(isLunarDateDiscrepancyWarning))];
  return { input: source, charts: { person1: compact(first.data), person2: compact(second.data) }, selected,
    ...(horoscopeComparison ? { horoscopeComparison } : {}),
    ...(annualSync ? { annualSync } : {}),
    comparison: shouldCompare ? aggregate(first.variants, second.variants, input.comparisonPage) : null,
    limitation: `独立紫微双盘提供双方各自本命宫干四化、宫位叠合、生年四化及选定双盘的宫干化星跨盘定位；全部候选比较不汇总宫干飞化。不确定出生仅返回候选摘要，完整候选盘可通过独立紫微单盘获取。${horoscopeNote}${calendarWarnings.length ? `\n${calendarWarnings.join('\n')}` : ''}` };
}
type Data = Awaited<ReturnType<typeof calculateData>>;
function render(data: Data, question: string, options?: Input['prompt']) {
  const people = { person1: data.input.person1.name ?? '第一人', person2: data.input.person2.name ?? '第二人' };
  const factText = (fact: Fact) => {
    const from = people[fact.sourcePerson], to = people[fact.targetPerson], body = fact.sourceBody ? '（身宫同宫）' : '';
    if (fact.kind === 'palace-overlay') return `${from}${fact.sourcePalace}${body}与${to}${fact.targetPalace}${fact.targetBody ? '（身宫同宫）' : ''}同处${fact.earthlyBranch}支；双方主星分别为${fact.sourceMajorStars.join('、') || '无'} / ${fact.targetMajorStars.join('、') || '无'}`;
    if (fact.kind === 'cross-mutagen') return `${from}${fact.sourcePalace}${body}的${fact.star}生年化${fact.mutagen}；同名星在${to}${fact.targetPalace}${fact.targetBody ? '（身宫同宫）' : ''}（${fact.targetEarthlyBranch}）`;
    return `${from}${fact.sourcePalace}${body}的${fact.star}化${fact.mutagen}：${fact.reason}${fact.candidatePalaces.length ? `（${fact.candidatePalaces.join('、')}）` : ''}`;
  };
  const selected = data.selected;
  const chosenHeader = selected
    ? `${people.person1}：命宫${selected.natal.person1.soulBranch}、身宫${selected.natal.person1.bodyBranch}、命主${selected.natal.person1.soul}、身主${selected.natal.person1.body}、${selected.natal.person1.fiveElementsClass}；${people.person2}：命宫${selected.natal.person2.soulBranch}、身宫${selected.natal.person2.bodyBranch}、命主${selected.natal.person2.soul}、身主${selected.natal.person2.body}、${selected.natal.person2.fiveElementsClass}。`
    : '';
  const chosen = selected ? `【所选双盘】\n候选索引 ${selected.person1Index ?? '精确'} / ${selected.person2Index ?? '精确'}；若为时段候选，仅代表各自所选时段。\n${chosenHeader}\n【同支宫位】\n${selected.evidence.overlays.filter((item) => item.sourcePerson === 'person1').map(factText).join('\n')}\n【跨盘生年四化】\n${selected.evidence.crossMutagens.map(factText).join('\n') || '未形成可定位的跨盘四化。'}\n【双方各自本命宫干四化】\n${people.person1}：\n${formatNatalFlying(selected.natal.person1.palaces)}\n${people.person2}：\n${formatNatalFlying(selected.natal.person2.palaces)}\n【定位缺口】\n${selected.evidence.gaps.map(factText).join('\n') || '未见缺口。'}` : '';
  const crossFlying = options?.schools?.includes('feixing')
    ? selected ? `【宫干化星跨盘定位】\n按来源宫干四化表，在对方本命盘查找同名星曜；不判断跨盘自化，也不计算运限。\n${formatCrossFlying(selected.evidence.crossFlying ?? locateCrossFlying(selected.natal.person1, selected.natal.person2), people)}`
      : '【宫干化星跨盘定位】\n尚未选定双方出生候选；全部候选比较不汇总此项，选定双方候选后可查看。'
    : '';
  const formatHoroscopePerson = (label: string, h: ReturnType<typeof buildPersonHoroscope>) =>
    `${label}（当地 ${h.localDateTime}，UTC${h.timezone >= 0 ? '+' : ''}${h.timezone}）：\n`
    + `  ${periodName(h.decadalPeriod)}：${h.decadal.heavenlyStem}${h.decadal.earthlyBranch}（本命${h.decadal.natalPalace}，${h.decadalPeriod.range.join('–')}岁），四化禄权科忌依序为${h.decadal.mutagen.join('、')}；${formatScopeMutagens(h.decadal.mutagenPlacements)}\n`
    + `  流年：${h.yearly.heavenlyStem}${h.yearly.earthlyBranch}（本命${h.yearly.natalPalace}），四化禄权科忌依序为${h.yearly.mutagen.join('、')}；${formatScopeMutagens(h.yearly.mutagenPlacements)}`;
  const horoscopeText = data.horoscopeComparison
    ? `【运限合参】\n参考时刻 ${data.horoscopeComparison.referenceTime}\n${formatHoroscopePerson(people.person1, data.horoscopeComparison.person1)}\n${formatHoroscopePerson(people.person2, data.horoscopeComparison.person2)}\n${data.horoscopeComparison.limitation}`
    : data.input.referenceTime
      ? '【运限合参】\n尚未选定双方出生候选；全部候选比较不汇总运限合参，选定双方候选后可查看。'
      : '';
  const comparison = data.comparison;
  const factLine = (item: NonNullable<typeof comparison>['common'][number]) => `${factText(item.fact)}（${item.count}/${comparison!.total} 组；示例候选 ${item.example.person1Index ?? '精确'} / ${item.example.person2Index ?? '精确'}）`;
  const variable = comparison && options?.detailMode !== 'full' ? comparison.variable.slice(0, 30) : comparison?.variable;
  const comparing = comparison ? `【全部出生候选比较】\n${people.person1} ${comparison.person1Candidates} 段、${people.person2} ${comparison.person2Candidates} 段，共 ${comparison.total} 组。\n每组共同事实：\n${comparison.common.map(factLine).join('\n') || '无'}\n部分组合事实（当前页 ${comparison.variable.length} / 全部 ${comparison.variableTotal} 项，偏移 ${comparison.page.offset}）：\n${variable!.map(factLine).join('\n') || '无'}${comparison.variable.length > variable!.length ? `\n本页另有 ${comparison.variable.length - variable!.length} 项见结构化结果，可用 detailMode=full 列出本页。` : ''}${comparison.page.nextOffset === null ? '' : `\n下一页 comparisonPage.offset=${comparison.page.nextOffset}。`}\n${comparison.limitation}` : '';
  const task = roles[data.input.relationship];
  const situationLines = buildMethodSituationDigest('ziwei-synastry', data, question);
  const schoolText = options?.schools?.map((school) => schools[school]).join('\n');
  const classics = options?.includeClassics
    ? (() => {
        const excerpts = selected
          ? [
              ...selectZiweiClassicsForPalaces(selected.natal.person1.palaces, {
                schools: options?.schools,
                isUnknownTime: selected.person1Index !== null,
              }),
              ...selectZiweiClassicsForPalaces(selected.natal.person2.palaces, {
                schools: options?.schools,
                isUnknownTime: selected.person2Index !== null,
              }),
            ]
          : [
              ...(['person1', 'person2'] as const).flatMap((id) =>
                'natal' in data.charts[id]
                  ? selectZiweiClassicsForPalaces(data.charts[id].natal.palaces, {
                      schools: options?.schools,
                      isUnknownTime: true,
                    })
                  : [],
              ),
              ...(data.comparison
                ? [...data.comparison.common, ...data.comparison.variable]
                    .map((item) => item.fact)
                    .filter((fact): fact is Extract<Fact, { kind: 'palace-overlay' }> => fact.kind === 'palace-overlay')
                    .flatMap((fact) =>
                      selectZiweiClassics(
                        [
                          ...(fact.sourcePalace === '命宫' || fact.sourceBody ? fact.sourceMajorStars : []),
                          ...(fact.targetPalace === '命宫' || fact.targetBody ? fact.targetMajorStars : []),
                        ],
                        4,
                        {
                          hasZiFuSamePalace: false,
                          hasHuoTanSamePalace: false,
                          hasChangQuOrFuBiFocus: false,
                          hasYangTuoJiaJi: false,
                          isUnknownTime: true,
                          schools: options?.schools,
                          topicLabel: task.label,
                        },
                      ),
                    )
                : []),
            ];
        return formatClassicExcerpts(
          dedupeExcerpts(excerpts).slice(0, 8),
          '典籍片段',
          { showEmptyNote: true, emptyNote: catalog.prompt.classicsEmpty },
        );
      })()
    : '';
  const sync = data.annualSync;
  const hasChildhood = sync?.years.some((item) => item.status !== 'no_overlap' &&
    [item.person1, item.person2].some(({ decadalPeriod }) => decadalPeriod.kind === 'childhood'));
  const syncText = sync
    ? [
        `【多年${hasChildhood ? '运限' : '大限'}与流年同步（${sync.startYear}–${sync.endYear}）】`,
        ...sync.years.map((item) => {
          if (item.status === 'no_overlap') return `${item.year}年：${item.reason}`;
          const { person1, person2, decadalOverlap, yearlyOverlap } = item;
          const summarize = (person: typeof person1) => `${periodLabel(person.decadalPeriod)}${person.decadal}，流年${person.yearly}，四化${person.yearlyMutagen.join('、')}`;
          const overlap = `${people.person1}${periodName(person1.decadalPeriod)}入${people.person2}本命${decadalOverlap.person1DecadalOnPerson2Palace}，${people.person2}${periodName(person2.decadalPeriod)}入${people.person1}本命${decadalOverlap.person2DecadalOnPerson1Palace}`;
          return `${item.year}年：${people.person1}[${summarize(person1)}]；${people.person2}[${summarize(person2)}]；${[person1, person2].every(({ decadalPeriod }) => decadalPeriod.kind === 'decadal') ? '大限' : '运限'}互落：${overlap}${decadalOverlap.sameDecadalBranch ? '（同支叠合）' : ''}；太岁同临（${yearlyOverlap.yearlyBranch}）：${people.person1}本命${yearlyOverlap.person2YearlyOnPerson1Palace} / ${people.person2}本命${yearlyOverlap.person1YearlyOnPerson2Palace}。`;
        }),
        sync.limitation,
      ].join('\n')
    : data.input.syncYears
      ? '【多年运限与流年同步】\n尚未选定双方出生候选；选定双方候选后可查看。'
      : '';
  const flyingBalanceText = selected
    ? `【双向飞化与宫位制衡关系】\n${formatZiweiSynastryFlyingBalance(selected.evidence.flyingBalance, people)}`
    : '';
  const g1 = data.input.person1.gender === 'male' ? '（男）' : data.input.person1.gender === 'female' ? '（女）' : '';
  const g2 = data.input.person2.gender === 'male' ? '（男）' : data.input.person2.gender === 'female' ? '（女）' : '';
  const sections = [`【紫微双人合盘】\n${people.person1}${g1}与${people.person2}${g2}；${catalog.prompt.header}`,
    situationLines.length ? `【局势要点】\n${situationLines.join('\n')}` : '',
    chosen, flyingBalanceText, crossFlying, horoscopeText, syncText, comparing,
    schoolText ? `【解读口径】\n${schoolText}` : '', classics,
    `【${task.label}任务】\n${task.task} ${catalog.prompt.taskGuide}`,
    `【限制】\n${data.limitation}\n${catalog.prompt.footnote}`, `【问题】\n${question}`];
  return { text: formatSections(sections.map((body) => ({ lines: [body] }))) };
}
export async function ziweiSynastryIndependent(input: Input, context?: RuntimeContext) {
  const data = await calculateData(input, context);
  return { data, summary: { title: '紫微双人合盘', lines: [data.selected ? `已选择双盘：${data.selected.evidence.overlays.length} 条宫位叠合` : '出生候选尚未确定', ...(data.comparison ? [`候选组合：${data.comparison.total}`] : [])] }, prompt: render(data, input.question, input.prompt) };
}
export async function promptForSavedZiweiSynastryIndependent(data: unknown, source: Source, question: string, options?: Input['prompt'], context?: RuntimeContext) {
  const expected = await calculateData(source, context);
  if (!sameJsonValue(data, expected)) throw new Error('紫微双盘与双方出生资料不一致。');
  return render(expected, question, options);
}
