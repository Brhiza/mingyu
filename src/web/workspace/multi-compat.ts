import { applyGlobalRulesToPayload, loadGlobalRules } from '../web-settings';
import { runCalculateInBackground } from '../../workers/calc-runner';
import { type SynastryRelationship } from '../../systems/focus-presets';
import type { PersonalCase } from './cases-store';
import { resultInputKey } from './result-cache';
import { NON_CLASSICS_METHODS } from '../../method-registry';
import { buildCompatibilityChartPayload } from './chart-payloads';
import type { CompatibilityChartTabId } from './chart-tabs';
import { COMPAT_SYSTEM_META } from './multi-compat-selection';
import { assembleMultiCompatResult } from './multi-compat-assembly';
import type { CompatComputedEntry, MultiCompatData } from './multi-compat-repository';

export {
  ALL_COMPAT_SYSTEMS, DEFAULT_COMPAT_SYSTEMS, COMPAT_SYSTEM_META,
  normalizeCompatSystems, readSavedCompatSystems, saveCompatSystems,
} from './multi-compat-selection';
export {
  restoreMultiCompatData, type CompatComputedEntry, type CompatOverviewCard,
  type CompatOverviewError, type MultiCompatData,
} from './multi-compat-repository';
export { assembleMultiCompatResult };

export function normalizeCompatibilityPayload(
  method: CompatibilityChartTabId,
  rawPayload: Record<string, unknown>,
  includeClassics: boolean,
  rules = loadGlobalRules(),
): Record<string, unknown> {
  const supportsClassics = !NON_CLASSICS_METHODS.has(method);
  const payload = applyGlobalRulesToPayload(method, rawPayload, supportsClassics, rules) as Record<string, unknown>;
  return supportsClassics ? {
    ...payload,
    prompt: {
      ...(typeof payload.prompt === 'object' && payload.prompt ? payload.prompt : {}),
      includeClassics,
    },
  } : payload;
}

export async function runMultiCompat(params: {
  person1: PersonalCase;
  person2: PersonalCase;
  selectedSystems: CompatibilityChartTabId[];
  relationship: SynastryRelationship;
  question: string;
  options: {
    flowYear?: number | null;
    syncYears?: { startYear: number; endYear: number } | null;
    includeClassics?: boolean;
    outputLanguage?: string;
    cache: Map<string, CompatComputedEntry>;
    referenceTime?: string;
    retry?: { systemId: CompatibilityChartTabId; previous: MultiCompatData };
  };
}) {
  const { person1, person2, selectedSystems, relationship, question, options } = params;
  const rules = loadGlobalRules();
  const effectiveLang = options.outputLanguage ?? rules.prompt.outputLanguage;
  const { retry } = options;
  const computedMap = { ...retry?.previous.computedResults };
  const errors = (retry?.previous.errors ?? []).filter(({ systemId }) => systemId !== retry?.systemId);
  const pending = retry ? [retry.systemId] : selectedSystems;

  const settled = await Promise.allSettled(
    pending.map(async (id) => {
      const rawPayload = buildCompatibilityChartPayload(person1, person2, id, question, { ...options, relationship });
      const basePayload = normalizeCompatibilityPayload(id, rawPayload, Boolean(options.includeClassics), rules);
      const payload: Record<string, unknown> = effectiveLang && effectiveLang !== 'zh-CN'
        ? { ...basePayload, outputLanguage: effectiveLang }
        : (() => { const { outputLanguage: _ol, ...rest } = basePayload; return rest; })();
      const cacheKey = resultInputKey(id, payload, rules.prompt);
      const hit = retry ? undefined : options.cache.get(cacheKey);
      if (hit) return hit;
      const result = await runCalculateInBackground<CompatComputedEntry['result']>(id, payload, { promptGuidance: rules.prompt });
      const entry = { systemId: id, payload, result };
      options.cache.set(cacheKey, entry);
      return entry;
    }),
  );

  settled.forEach((item, index) => {
    const systemId = pending[index]!;
    if (item.status === 'fulfilled') {
      computedMap[systemId] = item.value;
    } else {
      const message = item.reason instanceof Error ? item.reason.message.trim() : '';
      const line = message.split('\n', 1)[0] ?? '';
      const reason = line.length > 1 ? (line.length > 64 ? `${line.slice(0, 63)}…` : line) : '排盘失败';
      errors.push({ systemId, label: COMPAT_SYSTEM_META[systemId].label, reason });
    }
  });

  return {
    result: assembleMultiCompatResult({ ...params, outputLanguage: effectiveLang, computedMap, errors }),
    computedMap,
  };
}
