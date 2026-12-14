import { buildPersonalCaseSignature } from './result-cache';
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
import { applyOutputLanguageToPrompt } from '../../core/output-language';
import { resolveCalculationRequest } from './calculation-request';
import { DEFAULT_GLOBAL_RULES, loadGlobalRules } from '../web-settings';
import { runCalculateInBackground, runRepromptInBackground } from '../../workers/calc-runner';
import { INVALID_CASE_TIME_ZONE_MESSAGE, resolveCaseBirthClock } from './case-birth';
import { BIRTH_TIME_OPTIONS, ensureCaseLocationResolverLoaded, hasInvalidCaseTimeZone, type PersonalCase } from './case-codec';
import { buildPersonalChartPayload } from './chart-payloads';
import { describeCaseRange } from './case-reverse-codec';

export { extractCleanSystemPromptBody, extractHecanAnchor } from '../../systems/hecan/index';
export {
  ALL_HECAN_SYSTEMS, DEFAULT_HECAN_SYSTEMS, HECAN_SYSTEMS, getAvailableHecanSystems, getHecanSystemAvailability,
  normalizeHecanSystems, readSavedHecanSystems, saveHecanSystems, toggleHecanSystem,
  type HecanComputedEntry, type HecanOmittedEntry, type HecanSystemId, type HecanSystemMeta, type MultiHecanData, type MultiHecanResult,
} from './multi-hecan-meta';

function formatBirthSummaryLine(person: PersonalCase): string {
  const cal = person.calendar === 'lunar' ? '农历' : '公历';
  const leap = cal === '农历' && person.isLeapMonth ? '闰' : '';
  const datePart = `${cal}${person.year}年${leap}${person.month}月${person.day}日`;
  const clock = resolveCaseBirthClock(person);
  let timePart = '未知时辰';
  if (clock.kind === 'exact') {
    const hh = String(clock.hour).padStart(2, '0');
    const mm = String(clock.minute).padStart(2, '0');
    const range = describeCaseRange(person);
    timePart = `${hh}:${mm}:${String(clock.second).padStart(2, '0')}${range ? `（逆推区间 ${range}，八字保留全区间，其余按中点估算）` : ''}${person.useTrueSolarTime ? '（真太阳时校正）' : ''}`;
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
    referenceTime?: string;
    includeClassics?: boolean;
    outputLanguage?: string;
    promptPrefs?: HecanPromptPrefs;
  };
}): MultiHecanResult {
  const { person, options } = params;
  const defaults = loadGlobalRules().prompt;
  const promptPrefs = options?.promptPrefs ?? { ...defaults, customFramework: defaults.customFramework.trim() };
  const { year, month, day, calendar, isLeapMonth } = person;
  const built = assembleFullHecanResult({
    ...params,
    person: {
      gender: person.gender,
      birthSummaryLine: formatBirthSummaryLine(person),
      birth: { year: Number(year), month: Number(month), day: Number(day), calendar, isLeapMonth },
    },
    options: { ...options, promptPrefs },
  });
  const lang = options?.outputLanguage ?? defaults.outputLanguage;
  return {
    ...built,
    prompt: applyOutputLanguageToPrompt(built.prompt, lang, 'bazi-ziwei'),
  };
}

const REPROMPT_REUSABLE_HECAN_SYSTEMS = new Set<HecanSystemId>([
  'bazi', 'ziwei', 'astrolabe', 'qizheng', 'suyao', 'human-design',
]);

/** 仅由档案、体系与口径决定的纯盘面缓存键（不含 question）。 */
export function buildHecanChartCacheKey(params: {
  person: PersonalCase;
  systemId: HecanSystemId;
  rulesSig?: string;
  includeClassics?: boolean;
  flowYear?: number | null;
  referenceTime?: string;
  missingLocationPolicy?: 'skip-coord-systems' | 'default-beijing';
}): string {
  const meta = HECAN_SYSTEM_MAP.get(params.systemId);
  const flowPart = meta?.supportsFlowYear ? JSON.stringify([params.flowYear ?? null, params.referenceTime ?? null]) : 'na';
  const clsPart = Number(Boolean(params.includeClassics) && !NON_CLASSICS_METHODS.has(params.systemId));
  const locPart =
    params.systemId === 'astrolabe' || params.systemId === 'qizheng' || params.systemId === 'vedic'
      ? `::loc:${params.missingLocationPolicy ?? 'skip-coord-systems'}`
      : '';
    return `${buildPersonalCaseSignature(params.person)}::${params.systemId}::${params.rulesSig ?? ''}::cls:${clsPart}::flow:${flowPart}${locPart}`;
}

export function buildHecanSystemCacheKey(params: {
  person: PersonalCase;
  systemId: HecanSystemId;
  question?: string;
  rulesSig?: string;
  includeClassics?: boolean;
  flowYear?: number | null;
  referenceTime?: string;
  missingLocationPolicy?: 'skip-coord-systems' | 'default-beijing';
}): string {
  return `${buildHecanChartCacheKey(params)}::question:${JSON.stringify(params.question?.trim() ?? '')}`;
}

function findReusableHecanChartEntry(
  cache: ReadonlyMap<string, HecanComputedEntry> | undefined,
  chartKey: string,
): HecanComputedEntry | undefined {
  if (!cache) return undefined;
  const prefix = `${chartKey}::question:`;
  for (const [key, entry] of cache.entries()) {
    if (key.startsWith(prefix) && entry?.result && 'data' in entry.result) return entry;
  }
  return undefined;
}

export async function runMultiHecan(params: {
  person: PersonalCase;
  selectedSystems: readonly HecanSystemId[];
  question: string;
  options?: {
    flowYear?: number | null;
    referenceTime?: string;
    includeClassics?: boolean;
    outputLanguage?: string;
    cache?: Map<string, HecanComputedEntry>;
    rulesSig?: string;
    /** 仅控制算盘规则与缺坐标策略的继承，语言与提示偏好单独处理。 */
    applyGlobalRules?: boolean;
    fallbackReferenceTime?: string;
    signal?: AbortSignal;
    missingLocationPolicy?: 'skip-coord-systems' | 'default-beijing';
  };
}): Promise<{
  result: MultiHecanResult;
  computedMap: Partial<Record<HecanSystemId, HecanComputedEntry>>;
  omitted: HecanOmittedEntry[];
}> {
  const { person, question, options } = params;
  const signal = options?.signal;
  signal?.throwIfAborted();
  const selectedSystems = normalizeHecanSystems(params.selectedSystems);
  const flowYear = options?.flowYear ?? null;
  const includeClassics = Boolean(options?.includeClassics);
  const cache = options?.cache;
  const applyRules = options?.applyGlobalRules !== false;
  const globalRules = loadGlobalRules();
  const chartRules = applyRules ? globalRules : DEFAULT_GLOBAL_RULES;
  const effectiveLang = options?.outputLanguage ?? globalRules.prompt.outputLanguage;
  const missingLocationPolicy =
    options?.missingLocationPolicy ?? chartRules.hecan.missingLocationPolicy;
  if (person.birthPlace?.trim() && !hasPersonCoordinates(person)) await ensureCaseLocationResolverLoaded();
  signal?.throwIfAborted();
  const effectivePerson: PersonalCase =
    missingLocationPolicy === 'default-beijing' && !hasPersonCoordinates(person)
      ? {
          ...person,
          birthPlace: `${chartRules.time.defaultPlaceDisplayName}（默认参考地估算）`,
          longitude: chartRules.time.defaultPlaceLongitude,
          latitude: chartRules.time.defaultPlaceLatitude,
        }
      : person;

  const computedMap: Partial<Record<HecanSystemId, HecanComputedEntry>> = {};
  const omitted: HecanOmittedEntry[] = [];
  const pendingSystems: Array<{ systemId: HecanSystemId; cacheKey: string; label: string; reusableEntry?: HecanComputedEntry }> = [];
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

    const chartKey = buildHecanChartCacheKey({
      person: effectivePerson,
      systemId: sysId,
      rulesSig: JSON.stringify([options?.rulesSig, applyRules ? globalRules : globalRules.prompt, effectiveLang, options?.fallbackReferenceTime]),
      includeClassics,
      flowYear,
      referenceTime: options?.referenceTime,
      missingLocationPolicy,
    });
    const cacheKey = `${chartKey}::question:${JSON.stringify(question?.trim() ?? '')}`;
    const hit = cache?.get(cacheKey);
    if (hit) computedMap[sysId] = hit;
    else {
      const reusableEntry = REPROMPT_REUSABLE_HECAN_SYSTEMS.has(sysId)
        ? findReusableHecanChartEntry(cache, chartKey)
        : undefined;
      pendingSystems.push({ systemId: sysId, cacheKey, label, reusableEntry });
    }
  }

  const settled = await Promise.allSettled(pendingSystems.map(async ({ systemId, reusableEntry }) => {
    const promptGuidance = globalRules.prompt;
    if (reusableEntry) {
      try {
        const promptOptions = asRecord(reusableEntry.result.promptOptions);
        const reprompted = await runRepromptInBackground<{ prompt: HecanComputedEntry['result']['prompt'] }>(
          {
            method: systemId,
            result: reusableEntry.result,
            question,
            ...(effectiveLang && effectiveLang !== 'zh-CN' ? { outputLanguage: effectiveLang } : {}),
            ...(promptOptions ? { prompt: promptOptions } : {}),
          },
          { promptGuidance, signal },
        );
        const entry: HecanComputedEntry = {
          systemId,
          payload: { ...reusableEntry.payload, question },
          result: { ...reusableEntry.result, prompt: reprompted.prompt },
        };
        signal?.throwIfAborted();
        return entry;
      } catch {
        signal?.throwIfAborted();
        // 若旧条目缺少完整校验字段则退回重算，不阻塞合参流程。
      }
    }
    const payload = buildPersonalChartPayload(effectivePerson, systemId, question, {
      flowYear,
      referenceTime: options?.referenceTime,
      fallbackReferenceTime: options?.fallbackReferenceTime,
      ...(systemId === 'qimen-lifetime' ? { qimenLifetimeOptions: {
        stagePolicy: { model: chartRules.qimenLifetime.stageModel },
      } } : {}),
    });
    if (systemId === 'human-design' && typeof (payload.birth as { latitude?: unknown } | undefined)?.latitude !== 'number') {
      payload.birth = buildPersonalChartPayload(effectivePerson, 'astrolabe', question, { flowYear }).birth;
    }
    const finalPayload = resolveCalculationRequest(systemId, payload, {
      includeClassics, outputLanguage: effectiveLang,
    }, applyRules ? globalRules : undefined);
    const result = await runCalculateInBackground(systemId, finalPayload, {
      promptGuidance, signal,
    }) as HecanComputedEntry['result'];
    const entry = { systemId, payload: finalPayload, result };
    signal?.throwIfAborted();
    return entry;
  }));

  signal?.throwIfAborted();
  for (const [index, item] of settled.entries()) {
    const { systemId, label } = pendingSystems[index];
    if (item.status === 'fulfilled') {
      computedMap[systemId] = item.value;
      cache?.set(pendingSystems[index].cacheKey, item.value);
    } else omitted.push({ id: systemId, label, reason: item.reason instanceof Error ? item.reason.message : '计算失败' });
  }

  const result = assembleMultiHecanResult({
    person: effectivePerson, selectedSystems, computedMap, omitted, question,
    options: { flowYear, referenceTime: options?.referenceTime, includeClassics, outputLanguage: effectiveLang },
  });

  return { result, computedMap, omitted };
}
