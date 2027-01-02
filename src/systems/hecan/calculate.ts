import tables from './data/calculate-tables.json';
import { toWholeSecondIso } from '../../core/whole-second-iso';
import { civilDateAtReference, getCivilDateTimeAtFixedOffset, HOUR_MS, parseIsoTimestamp } from '../shared/civil-time';
import type { RuntimeContext } from '../../core/runtime-context';
import type { z } from 'zod';
import type { astrolabeIndependentInput, baziIndependentInput, ziweiIndependentInput, qimenLifetimeInput } from '../../schemas/index';
import { isChinaHistoricalDstZone, lunarToCivilDate, resolveBirthCivilDay, resolveBirthClock } from '../birth-time';
import { assembleFullHecanResult } from './assemble';
import {
  DEFAULT_HECAN_SYSTEMS,
  HECAN_SYSTEM_MAP,
  normalizeHecanSystems,
  type HecanComputedEntry,
  type HecanOmittedEntry,
  type HecanPersonMeta,
  type HecanPromptPrefs,
  type HecanSystemId,
  type MultiHecanResult,
} from './meta';

const coordRequiredSystems = new Set(tables.coordRequiredSystems);

type BaziBirthInput = NonNullable<z.output<typeof baziIndependentInput>['birth']>;
type ZiweiRulesInput = z.output<typeof ziweiIndependentInput>['rules'];

export interface FullHecanInput {
  question: string;
  birth: BaziBirthInput;
  gender?: 'male' | 'female';
  name?: string;
  location?: {
    latitude: number;
    longitude: number;
    locationName?: string;
  };
  systems?: readonly HecanSystemId[];
  referenceTime?: string;
  flowYear?: number | null;
  baziRules?: z.output<typeof baziIndependentInput>['rules'];
  ziweiRules?: ZiweiRulesInput;
  qimenOptions?: Pick<z.output<typeof qimenLifetimeInput>, 'method' | 'juMethod' | 'centerPalace' | 'feipanMode' | 'stagePolicy'>;
  astroOptions?: z.output<typeof astrolabeIndependentInput>['options'];
  firdariaSchool?: NonNullable<z.output<typeof astrolabeIndependentInput>['flow']>['firdariaSchool'];
  includeClassics?: boolean;
  promptPrefs?: HecanPromptPrefs;
  currentTime?: string;
  missingLocationPolicy?: 'skip-coord-systems' | 'default-beijing';
}

function wholeSecondIsoNow(now?: string): string {
  const ts = now ? parseIsoTimestamp(now) : Date.now();
  return toWholeSecondIso(Number.isFinite(ts) ? ts : Date.now());
}

function resolveSubchartBirth(birth: BaziBirthInput) {
  if (birth.clock.kind !== 'exact') {
    const solarYmd = birth.calendar === 'lunar'
      ? lunarToCivilDate(birth.year, birth.month, birth.day, birth.leapMonth)
      : { year: birth.year, month: birth.month, day: birth.day };
    const window = resolveBirthCivilDay(solarYmd, birth);
    const dateOnly = { ...solarYmd, hour: undefined, minute: undefined, second: undefined };
    const manualDstNoon = birth.applyChinaDst && window.civilOffsetAt(window.startUtcMs + 12 * HOUR_MS) === 9;
    return {
      solarYmd: dateOnly,
      timezone: window.offsetAt(window.startUtcMs),
      timeZoneId: manualDstNoon ? 'Asia/Shanghai' : birth.timeZoneId,
      civilClock: undefined,
    };
  }
  const resolved = resolveBirthClock({ ...birth, ...birth.clock, second: birth.clock.second ?? 0 });
  const corrected = 'usedChinaDstCorrection' in resolved && resolved.usedChinaDstCorrection;
  const correctedIana = corrected && isChinaHistoricalDstZone(birth.timeZoneId);
  return {
    solarYmd: resolved.localTime,
    timezone: resolved.timezone,
    timeZoneId: correctedIana ? undefined : birth.timeZoneId,
    civilClock: corrected ? {
      ...getCivilDateTimeAtFixedOffset(new Date(resolved.utcTimestamp), 9),
      timezone: 9,
      timeZoneId: birth.timeZoneId ?? 'Asia/Shanghai',
    } : undefined,
  };
}

/**
 * 纯后端全术数合参计算总入口（供 CLI / MCP / API / 单元测试直接调用，不依赖任何浏览器环境）。
 * 并行调度全量 8 项本命体系，并统一由第一性原理同源互证 plugins 与 5 层合参框架组装输出。
 */
export async function calculateFullHecan(
  input: FullHecanInput,
  context?: RuntimeContext,
): Promise<{
  result: MultiHecanResult;
  computedMap: Partial<Record<HecanSystemId, HecanComputedEntry>>;
  omitted: HecanOmittedEntry[];
}> {
  const selectedSystems = normalizeHecanSystems(input.systems ?? DEFAULT_HECAN_SYSTEMS);
  const flowYear =
    typeof input.flowYear === 'number' && Number.isInteger(input.flowYear)
      ? input.flowYear
      : null;
  const refIso = input.referenceTime ?? (flowYear
    ? `${flowYear}-06-15T12:00:00+08:00`
    : wholeSecondIsoNow(input.currentTime));
  // The two sky snapshots share an explicit instant. Annual-only requests
  // retain each technique's own anchor (Western July 1 and 七政立春).
  const skyReference = input.referenceTime ? { kind: 'instant' as const, at: input.referenceTime }
    : flowYear === null ? null : { kind: 'year' as const, year: flowYear };
  const nowIso = wholeSecondIsoNow(input.currentTime);
  const includeClassics = Boolean(input.includeClassics);
  const isExactClock = input.birth.clock.kind === 'exact';
  const hasExplicitLocation = Boolean(
    input.location
    && Number.isFinite(input.location.latitude)
    && Number.isFinite(input.location.longitude),
  );
  const missingLocationPolicy = input.missingLocationPolicy ?? 'skip-coord-systems';
  const latitude = input.location?.latitude ?? tables.fallbackLocation.latitude;
  const longitude = input.location?.longitude ?? input.birth.longitude ?? tables.fallbackLocation.longitude;
  const effectiveLocationName = input.location?.locationName
    ?? (!hasExplicitLocation && missingLocationPolicy === 'default-beijing' ? tables.fallbackLocation.name : undefined);
  const useTrueSolar = input.birth.timeStandard === 'true-solar';

  const { birth } = input;
  const personMeta: HecanPersonMeta = {
    gender: input.gender,
    birth: {
      calendar: birth.calendar,
      isLeapMonth: birth.leapMonth,
      year: birth.year,
      month: birth.month,
      day: birth.day,
      ...(birth.clock.kind === 'exact' ? { hour: birth.clock.hour, minute: birth.clock.minute } : {
        timeLabel: birth.clock.kind === 'shichen' ? `时辰索引 ${birth.clock.index}` : '未知时辰',
      }),
      useTrueSolarTime: useTrueSolar,
      birthPlace: effectiveLocationName,
    },
  };
  let resolvedMeta: ReturnType<typeof resolveSubchartBirth> | undefined;
  const resolveMeta = () => resolvedMeta ??= resolveSubchartBirth(birth);

  const omitted: HecanOmittedEntry[] = [];
  const computable: HecanSystemId[] = [];

  for (const id of selectedSystems) {
    const meta = HECAN_SYSTEM_MAP.get(id);
    const reason = !meta ? tables.omission.unsupported
      : !isExactClock && meta.needsKnownTime ? tables.omission.unknownClock
      : id === 'ziwei' && !input.gender ? tables.omission.gender
      : !hasExplicitLocation && missingLocationPolicy === 'skip-coord-systems' && coordRequiredSystems.has(id)
        ? tables.omission.coordinates : undefined;
    if (reason) omitted.push({ id, label: meta?.label ?? id, reason });
    else computable.push(id);
  }

  const astroBirth = (preserveCivilClock = false) => {
    const { solarYmd, timezone, timeZoneId, civilClock } = resolveMeta();
    return {
      ...(input.name ? { name: input.name } : {}),
      ...(input.gender ? { gender: input.gender } : {}),
      year: solarYmd.year,
      month: solarYmd.month,
      day: solarYmd.day,
      hour: solarYmd.hour!,
      minute: solarYmd.minute!,
      second: solarYmd.second ?? 0,
      latitude,
      longitude,
      timezone,
      ...(timeZoneId ? { timeZoneId } : {}),
      ...(preserveCivilClock && birth.timeZoneId ? civilClock : undefined),
      ...(effectiveLocationName ? { locationName: effectiveLocationName } : {}),
      ...(useTrueSolar ? { useTrueSolarTime: true } : {}),
    };
  };

  const question = input.question;
  const promptOptions = () => ({ includeClassics });
  const named = input.name ? { name: input.name } : {};
  const gender = input.gender ? { gender: input.gender } : {};

  const birthForSubsystems = useTrueSolar && birth.longitude === undefined && longitude !== undefined
    ? { ...birth, longitude }
    : birth;
  const adapters: Record<HecanSystemId, () => Promise<Pick<HecanComputedEntry, 'payload' | 'result'>>> = {
    bazi: async () => {
      const { baziIndependent } = await import('../bazi');
      const payload = {
        question, birth: birthForSubsystems, ...gender,
        ...(input.baziRules ? { rules: input.baziRules } : {}),
        ...(isExactClock && input.gender ? { referenceTime: refIso, ...(flowYear ? { timelineYear: flowYear } : {}) } : {}),
        prompt: promptOptions(),
      };
      return { payload, result: await baziIndependent(payload, context) };
    },
    ziwei: async () => {
      const { ziweiIndependent } = await import('../ziwei');
      const payload = {
        question,
        birth: birthForSubsystems,
        gender: input.gender!,
        ...(isExactClock ? { referenceTime: refIso } : {}),
        ...(input.ziweiRules ? { rules: input.ziweiRules } : {}),
        prompt: promptOptions(),
      };
      return { payload, result: await ziweiIndependent(payload) };
    },
    'qimen-lifetime': async () => {
      const { solarYmd, timezone, timeZoneId, civilClock } = resolveMeta();
      const { year, month, day, hour, minute, second } = civilClock ?? solarYmd;
      const zone = birth.applyChinaDst ? { timezone: 8, applyChinaDst: true }
        : civilClock ? { timezone: civilClock.timezone, timeZoneId: civilClock.timeZoneId }
        : { timezone, ...(timeZoneId ? { timeZoneId } : {}) };
      const { qimenLifetime } = await import('../qimen-lifetime');
      const rules = input.qimenOptions;
      const policy = rules?.stagePolicy ?? (input.gender ? { model: 'decadalGanzhi' as const } : undefined);
      const payload = {
        question, ...named,
        birth: { year, month, day, hour: hour!, minute: minute!, second: second ?? 0, ...zone,
          ...(useTrueSolar ? { timeStandard: 'true-solar' as const, longitude } : {}) },
        ...gender,
        ...(rules?.method && { method: rules.method }),
        ...(rules?.juMethod && { juMethod: rules.juMethod }),
        ...(rules?.centerPalace && { centerPalace: rules.centerPalace }),
        ...(rules?.feipanMode && { feipanMode: rules.feipanMode }),
        ...(policy && { stagePolicy: policy }),
        prompt: promptOptions(),
      };
      return { payload, result: await qimenLifetime(payload, refIso) };
    },
    astrolabe: async () => {
      const { astrolabeIndependent } = await import('../astrolabe');
      const techniques = [...tables.techniques] as NonNullable<NonNullable<Parameters<typeof astrolabeIndependent>[0]['flow']>['techniques']>;
      const payload = { question, currentTime: nowIso, birth: astroBirth(true),
        ...(input.astroOptions && { options: input.astroOptions }),
        ...(skyReference ? { flow: { reference: skyReference, techniques,
          ...(input.firdariaSchool && { firdariaSchool: input.firdariaSchool }) } } : {}), prompt: promptOptions() };
      return { payload, result: await astrolabeIndependent(payload, context) };
    },
    qizheng: async () => {
      const { solarYmd, timezone, timeZoneId, civilClock } = resolveMeta();
      const { qizheng } = await import('../qizheng');
      const qzZone = civilClock?.timeZoneId ?? timeZoneId;
      const qzOffset = civilClock?.timezone ?? timezone;
      const { year, month, day, hour, minute, second } = civilClock ?? solarYmd;
      const payload = {
        question,
        birth: { year, month, day, hour: hour!, minute: minute!, second: second ?? 0, latitude, longitude, timezone: qzOffset,
          ...(qzZone ? { timeZoneId: qzZone } : {}),
          ...(useTrueSolar ? { timeStandard: 'true-solar' as const } : {}) },
        ...(skyReference ? { ...gender, flow: skyReference } : {}),
        prompt: promptOptions(),
      };
      return { payload, result: await qizheng(payload) };
    },
    vedic: async () => {
      const { vedic } = await import('../vedic');
      const payload = { question, birth: astroBirth(), referenceTime: refIso, prompt: promptOptions() };
      return { payload, result: await vedic(payload as Parameters<typeof vedic>[0], nowIso) };
    },
    suyao: async () => {
      const { solarYmd, timezone, timeZoneId, civilClock } = resolveMeta();
      const { suyao } = await import('../suyao');
      const civilZone = civilClock?.timeZoneId ?? timeZoneId;
      const civilOffset = civilClock?.timezone ?? timezone;
      const referenceDate = civilDateAtReference(refIso, { timezone: civilOffset, timeZoneId: civilZone });
      const { year, month, day, hour, minute, second } = civilClock ?? solarYmd;
      const payload = {
        question,
        person1: { ...named, year, month, day, ...(isExactClock ? { hour, minute, second } : {}),
          ...(!civilZone || isExactClock ? { timezone: civilOffset } : {}), ...(civilZone ? { timeZoneId: civilZone } : {}) },
        currentTime: refIso,
        ...(flowYear || input.referenceTime ? { targetDate: referenceDate } : {}),
        prompt: promptOptions(),
      };
      return { payload, result: await suyao(payload as Parameters<typeof suyao>[0]) };
    },
    'human-design': async () => {
      const { humanDesign } = await import('../human-design');
      const payload = { question, birth: astroBirth(), referenceTime: refIso };
      return { payload, result: await humanDesign(payload as Parameters<typeof humanDesign>[0]) };
    },
  };

  const settled = await Promise.all(computable.map(async (id) => {
    try {
      return { ok: true as const, entry: { systemId: id, ...await adapters[id]() } };
    } catch (error) {
      return { ok: false as const, id, label: HECAN_SYSTEM_MAP.get(id)?.label ?? id,
        reason: error instanceof Error ? error.message : tables.omission.calculation };
    }
  }));
  const computedMap: Partial<Record<HecanSystemId, HecanComputedEntry>> = {};
  for (const item of settled) {
    if (item.ok) computedMap[item.entry.systemId] = item.entry;
    else omitted.push({ id: item.id, label: item.label, reason: item.reason });
  }

  const result = assembleFullHecanResult({
    person: personMeta,
    selectedSystems,
    computedMap,
    omitted,
    question: input.question,
    options: {
      flowYear,
      referenceTime: refIso,
      currentTime: nowIso,
      includeClassics,
      promptPrefs: input.promptPrefs,
    },
  });

  return { result, computedMap, omitted };
}
