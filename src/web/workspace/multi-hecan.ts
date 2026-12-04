import { NON_CLASSICS_METHODS } from '../../method-registry';
import { asRecord } from '../../lib/record-coerce';
import {
  assembleFullHecanResult,
  type HecanPromptPrefs,
} from '../../systems/hecan/index';
import {
  HECAN_SYSTEM_MAP, getHecanSystemAvailability, hasPersonCoordinates, normalizeHecanSystems,
  type HecanComputedEntry, type HecanOmittedEntry, type HecanSystemId, type MultiHecanResult,
} from './multi-hecan-meta';
import { applyGlobalRulesToPayload, loadGlobalRules } from '../web-settings';
import { runCalculateInBackground } from '../../workers/calc-runner';
import { INVALID_CASE_TIME_ZONE_MESSAGE, resolveCaseBirthClock } from './case-birth';
import { BIRTH_TIME_OPTIONS, hasInvalidCaseTimeZone, type PersonalCase } from './history-codec';
import { buildPersonalChartPayload } from './chart-payloads';

export { extractCleanSystemPromptBody, extractHecanAnchor } from '../../systems/hecan/index';
export {
  ALL_HECAN_SYSTEMS, DEFAULT_HECAN_SYSTEMS, HECAN_SYSTEMS, getAvailableHecanSystems, getHecanSystemAvailability,
  normalizeHecanSystems, readSavedHecanSystems, saveHecanSystems, toggleHecanSystem,
  type HecanComputedEntry, type HecanOmittedEntry, type HecanSystemId, type HecanSystemMeta, type MultiHecanData, type MultiHecanResult,
} from './multi-hecan-meta';

function formatBirthSummaryLine(person: PersonalCase): string {
  const cal = (person.calendar ?? person.dateType) === 'lunar' ? '农历' : '公历';
  const leap = cal === '农历' && person.isLeapMonth ? '闰' : '';
  const datePart = `${cal}${person.year}年${leap}${person.month}月${person.day}日`;
  const clock = resolveCaseBirthClock(person);
  let timePart = '未知时辰';
  if (clock.kind === 'exact') {
    const hh = String(clock.hour).padStart(2, '0');
    const mm = String(clock.minute).padStart(2, '0');
    timePart = `${hh}:${mm}${person.timeReverseBirthRange ? '（候选区间中点估算）' : ''}${person.useTrueSolarTime ? '（真太阳时校正）' : ''}`;
  } else if (clock.kind === 'shichen') {
    const time = BIRTH_TIME_OPTIONS[clock.index];
    if (time) timePart = `${time.label}（${time.range}）`;
  }
  const placePart = person.birthPlace?.trim() ? ` · ${person.birthPlace.trim()}` : '';
  return `${datePart} ${timePart}${placePart}`;
}

export function assembleMultiHecanResult(params: {
  person: PersonalCase;
  selectedSystems: readonly HecanSystemId[];
  computedMap: Partial<Record<HecanSystemId, HecanComputedEntry>>;
  omitted: HecanOmittedEntry[];
  question: string;
  options?: {
    flowYear?: number | null;
    includeClassics?: boolean;
    promptPrefs?: HecanPromptPrefs;
  };
}): MultiHecanResult {
  const { person, options } = params;
  const defaults = loadGlobalRules().prompt;
  const promptPrefs = options?.promptPrefs ?? { ...defaults, customFramework: defaults.customFramework.trim() };
  return assembleFullHecanResult({
    ...params, person: { gender: person.gender, birthSummaryLine: formatBirthSummaryLine(person) },
    options: { ...options, promptPrefs },
  });
}

function buildPersonCacheSignature(person: PersonalCase): string {
  return [
    person.id,
    person.name,
    person.gender,
    person.calendar,
    person.isLeapMonth,
    person.year,
    person.month,
    person.day,
    person.timeIndex,
    person.birthTimeKind,
    person.birthHour,
    person.birthMinute,
    person.birthSecond,
    person.useTrueSolarTime,
    person.birthPlace,
    person.longitude ?? '',
    person.latitude ?? '',
    person.timezone ?? '',
    person.timeZoneId ?? '',
    JSON.stringify(person.timeReverseBirthRange ?? null),
    person.reverseSource
      ? `${person.reverseSource.intervalStart}-${person.reverseSource.intervalEnd}`
      : '',
  ].join(':');
}

export function buildHecanSystemCacheKey(params: {
  person: PersonalCase;
  systemId: HecanSystemId;
  rulesSig?: string;
  includeClassics?: boolean;
  flowYear?: number | null;
  referenceTime?: string;
  missingLocationPolicy?: 'skip-coord-systems' | 'default-beijing';
}): string {
  const meta = HECAN_SYSTEM_MAP.get(params.systemId);
  const flowPart = meta?.supportsFlowYear ? String(params.flowYear ?? params.referenceTime ?? 'default') : 'na';
  const clsPart = Number(Boolean(params.includeClassics) && !NON_CLASSICS_METHODS.has(params.systemId));
  const locPart =
    params.systemId === 'astrolabe' || params.systemId === 'qizheng' || params.systemId === 'vedic'
      ? `::loc:${params.missingLocationPolicy ?? 'skip-coord-systems'}`
      : '';
  return `${buildPersonCacheSignature(params.person)}::${params.systemId}::${params.rulesSig ?? ''}::cls:${clsPart}::flow:${flowPart}${locPart}`;
}

export async function runMultiHecan(params: {
  person: PersonalCase;
  selectedSystems: readonly HecanSystemId[];
  question: string;
  options?: {
    flowYear?: number | null;
    referenceTime?: string;
    includeClassics?: boolean;
    cache?: Map<string, HecanComputedEntry>;
    rulesSig?: string;
    applyGlobalRules?: boolean;
    missingLocationPolicy?: 'skip-coord-systems' | 'default-beijing';
  };
}): Promise<{
  result: MultiHecanResult;
  computedMap: Partial<Record<HecanSystemId, HecanComputedEntry>>;
  omitted: HecanOmittedEntry[];
}> {
  const { person, question, options } = params;
  const selectedSystems = normalizeHecanSystems(params.selectedSystems);
  const flowYear = options?.flowYear ?? null;
  const includeClassics = Boolean(options?.includeClassics);
  const cache = options?.cache;
  const applyRules = options?.applyGlobalRules !== false;
  const globalRules = loadGlobalRules();
  const missingLocationPolicy =
    options?.missingLocationPolicy ?? globalRules.hecan.missingLocationPolicy;
  const effectivePerson: PersonalCase =
    missingLocationPolicy === 'default-beijing' && !hasPersonCoordinates(person)
      ? {
          ...person,
          birthPlace: `${globalRules.time.defaultPlaceDisplayName}（默认参考地估算）`,
          longitude: globalRules.time.defaultPlaceLongitude,
          latitude: globalRules.time.defaultPlaceLatitude,
        }
      : person;

  const computedMap: Partial<Record<HecanSystemId, HecanComputedEntry>> = {};
  const omitted: HecanOmittedEntry[] = [];
  const pendingSystems: Array<{ systemId: HecanSystemId; cacheKey: string; label: string }> = [];
  const invalidTimeZone = hasInvalidCaseTimeZone(person);

  for (const sysId of selectedSystems) {
    const label = HECAN_SYSTEM_MAP.get(sysId)?.label ?? sysId;
    if (invalidTimeZone) {
      omitted.push({ id: sysId, label, reason: INVALID_CASE_TIME_ZONE_MESSAGE });
      continue;
    }
    const avail = getHecanSystemAvailability(person, sysId, { missingLocationPolicy });
    if (!avail.available) {
      omitted.push({ id: sysId, label, reason: avail.reason ?? '当前资料暂不可算' });
      continue;
    }

    const cacheKey = buildHecanSystemCacheKey({
      person: effectivePerson,
      systemId: sysId,
      rulesSig: options?.rulesSig,
      includeClassics,
      flowYear,
      referenceTime: options?.referenceTime,
      missingLocationPolicy,
    });
    const hit = cache?.get(cacheKey);
    if (hit) computedMap[sysId] = hit;
    else pendingSystems.push({ systemId: sysId, cacheKey, label });
  }

  const settled = await Promise.allSettled(pendingSystems.map(async ({ systemId, cacheKey }) => {
    const payload = buildPersonalChartPayload(effectivePerson, systemId, question, {
      flowYear,
      referenceTime: options?.referenceTime,
    });
    if (systemId === 'human-design' && typeof (payload.birth as { latitude?: unknown } | undefined)?.latitude !== 'number') {
      payload.birth = buildPersonalChartPayload(effectivePerson, 'astrolabe', question, { flowYear }).birth;
    }
    const supportsClassics = !NON_CLASSICS_METHODS.has(systemId);
    const withRules = applyRules
      ? applyGlobalRulesToPayload(systemId, payload, supportsClassics) as Record<string, unknown>
      : payload;
    const finalPayload = supportsClassics
      ? { ...withRules, prompt: { ...asRecord(withRules.prompt), includeClassics } }
      : withRules;
    const result = await runCalculateInBackground(systemId, finalPayload, {
      promptGuidance: loadGlobalRules().prompt,
    }) as HecanComputedEntry['result'];
    const entry = { systemId, payload: finalPayload, result };
    cache?.set(cacheKey, entry);
    return entry;
  }));

  for (const [index, item] of settled.entries()) {
    const { systemId, label } = pendingSystems[index];
    if (item.status === 'fulfilled') computedMap[systemId] = item.value;
    else omitted.push({ id: systemId, label, reason: item.reason instanceof Error ? item.reason.message : '计算失败' });
  }

  const result = assembleMultiHecanResult({
    person: effectivePerson, selectedSystems, computedMap, omitted, question, options: { flowYear, includeClassics },
  });

  return { result, computedMap, omitted };
}
