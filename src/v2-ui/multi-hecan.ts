import { NON_CLASSICS_METHODS } from '../method-registry';
import type { Method } from '../schema';
import {
  assembleFullHecanResult,
  extractCleanSystemPromptBody,
  extractHecanAnchor,
  type HecanPersonMeta,
  type HecanPromptPrefs,
} from '../systems/hecan';
import {
  ALL_HECAN_SYSTEMS,
  DEFAULT_HECAN_SYSTEMS,
  HECAN_SYSTEM_MAP,
  HECAN_SYSTEMS,
  getAvailableHecanSystems,
  getHecanSystemAvailability,
  hasPersonCoordinates,
  normalizeHecanSystems,
  readSavedHecanSystems,
  saveHecanSystems,
  toggleHecanSystem,
  type HecanComputedEntry,
  type HecanOmittedEntry,
  type HecanSystemId,
  type HecanSystemMeta,
  type MultiHecanData,
  type MultiHecanResult,
} from './multi-hecan-meta';
import { applyGlobalRulesToPayload, DEFAULT_GLOBAL_RULES, loadGlobalRules } from '../web-settings';
import { runCalculateInBackground } from '../workers/calc-runner';
import { INVALID_CASE_TIME_ZONE_MESSAGE, resolveCaseBirthClock } from './case-birth';
import { BIRTH_TIME_OPTIONS, type PersonalCase } from './cases-store';
import { hasInvalidCaseTimeZone } from './history-codec';
import { buildPersonalChartPayload } from './chart-payloads';

export {
  ALL_HECAN_SYSTEMS,
  DEFAULT_HECAN_SYSTEMS,
  HECAN_SYSTEMS,
  extractCleanSystemPromptBody,
  extractHecanAnchor,
  getAvailableHecanSystems,
  getHecanSystemAvailability,
  normalizeHecanSystems,
  readSavedHecanSystems,
  saveHecanSystems,
  toggleHecanSystem,
  type HecanComputedEntry,
  type HecanOmittedEntry,
  type HecanSystemId,
  type HecanSystemMeta,
  type MultiHecanData,
  type MultiHecanResult,
};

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

function readBrowserPromptPrefs(): HecanPromptPrefs | undefined {
  try {
    const loaded = loadGlobalRules().prompt;
    return {
      enableContract: loaded.enableContract ?? true,
      replyStyle: loaded.replyStyle ?? 'standard',
      topTaskAnchor: loaded.topTaskAnchor ?? false,
      customFramework: loaded.customFramework?.trim() ?? '',
    };
  } catch {
    return undefined;
  }
}

function toHecanPersonMeta(person: PersonalCase): HecanPersonMeta {
  return {
    gender: person.gender,
    birthSummaryLine: formatBirthSummaryLine(person),
  };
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
  return assembleFullHecanResult({
    person: toHecanPersonMeta(params.person),
    selectedSystems: params.selectedSystems,
    computedMap: params.computedMap,
    omitted: params.omitted,
    question: params.question,
    options: {
      flowYear: params.options?.flowYear,
      includeClassics: params.options?.includeClassics,
      promptPrefs: params.options?.promptPrefs ?? readBrowserPromptPrefs(),
    },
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
  const clsPart = NON_CLASSICS_METHODS.has(params.systemId as Method)
    ? '0'
    : params.includeClassics
      ? '1'
      : '0';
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
  const globalRules = (() => {
    try {
      return loadGlobalRules();
    } catch {
      return DEFAULT_GLOBAL_RULES;
    }
  })();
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
  const pendingSystems: HecanSystemId[] = [];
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
    if (hit) {
      computedMap[sysId] = hit;
    } else {
      pendingSystems.push(sysId);
    }
  }

  if (pendingSystems.length > 0) {
    const settled = await Promise.all(
      pendingSystems.map(async (sysId) => {
        const label = HECAN_SYSTEM_MAP.get(sysId)?.label ?? sysId;
        try {
          const basePayload = buildPersonalChartPayload(effectivePerson, sysId, question, {
            flowYear,
            referenceTime: options?.referenceTime,
          });
          const hdBirthFallback =
            sysId === 'human-design' &&
            typeof (basePayload.birth as { latitude?: unknown } | undefined)?.latitude !== 'number'
              ? {
                  ...basePayload,
                  birth: buildPersonalChartPayload(effectivePerson, 'astrolabe', question, { flowYear }).birth,
                }
              : basePayload;
          const rawPayload = hdBirthFallback;
          const supportsClassics = !NON_CLASSICS_METHODS.has(sysId as Method);
          const withRules = applyRules
            ? (applyGlobalRulesToPayload(sysId as Method, rawPayload, supportsClassics) as Record<
                string,
                unknown
              >)
            : rawPayload;
          const existingPrompt =
            withRules.prompt &&
            typeof withRules.prompt === 'object' &&
            !Array.isArray(withRules.prompt)
              ? (withRules.prompt as Record<string, unknown>)
              : {};
          const finalPayload: Record<string, unknown> = supportsClassics
            ? {
                ...withRules,
                prompt: {
                  ...existingPrompt,
                  includeClassics,
                },
              }
            : withRules;

          const res = (await runCalculateInBackground(sysId as Method, finalPayload, {
            promptGuidance: loadGlobalRules().prompt,
          })) as HecanComputedEntry['result'];
          const entry: HecanComputedEntry = {
            systemId: sysId,
            payload: finalPayload,
            result: res,
          };
          const cacheKey = buildHecanSystemCacheKey({
            person: effectivePerson,
            systemId: sysId,
            rulesSig: options?.rulesSig,
            includeClassics,
            flowYear,
            referenceTime: options?.referenceTime,
            missingLocationPolicy,
          });
          cache?.set(cacheKey, entry);
          return { ok: true as const, sysId, entry };
        } catch (err) {
          return {
            ok: false as const,
            sysId,
            label,
            reason: err instanceof Error ? err.message : '计算失败',
          };
        }
      }),
    );

    for (const item of settled) {
      if (item.ok) {
        computedMap[item.sysId] = item.entry;
      } else {
        omitted.push({ id: item.sysId, label: item.label, reason: item.reason });
      }
    }
  }

  const result = assembleMultiHecanResult({
    person: effectivePerson,
    selectedSystems,
    computedMap,
    omitted,
    question,
    options: {
      flowYear,
      includeClassics,
    },
  });

  return { result, computedMap, omitted };
}
