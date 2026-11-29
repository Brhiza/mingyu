import {
  ALL_HECAN_SYSTEMS,
  DEFAULT_HECAN_SYSTEMS,
  HECAN_SYSTEM_MAP,
  HECAN_SYSTEMS,
  normalizeHecanSystems,
  toggleHecanSystem,
  type BaziZiweiCrossBalanceSummary,
  type HecanComputedEntry,
  type HecanCorroborationBundle,
  type HecanOmittedEntry,
  type HecanPairedCorroboration,
  type HecanPairedFactItem,
  type HecanPairedRuleId,
  type HecanPersonMeta,
  type HecanPromptPrefs,
  type HecanSystemFamily,
  type HecanSystemId,
  type HecanSystemMeta,
  type MultiHecanData,
  type MultiHecanResult,
} from '../systems/hecan/meta';
import type { PersonalCase } from './cases-store';

export {
  ALL_HECAN_SYSTEMS,
  DEFAULT_HECAN_SYSTEMS,
  HECAN_SYSTEM_MAP,
  HECAN_SYSTEMS,
  normalizeHecanSystems,
  toggleHecanSystem,
  type BaziZiweiCrossBalanceSummary,
  type HecanComputedEntry,
  type HecanCorroborationBundle,
  type HecanOmittedEntry,
  type HecanPairedCorroboration,
  type HecanPairedFactItem,
  type HecanPairedRuleId,
  type HecanPersonMeta,
  type HecanPromptPrefs,
  type HecanSystemFamily,
  type HecanSystemId,
  type HecanSystemMeta,
  type MultiHecanData,
  type MultiHecanResult,
};

const HECAN_STORAGE_KEY = 'mingyu.v2.hecanSystems';

export function readSavedHecanSystems(): HecanSystemId[] {
  if (typeof window === 'undefined') return [...DEFAULT_HECAN_SYSTEMS];
  try {
    const raw = window.localStorage.getItem(HECAN_STORAGE_KEY);
    if (!raw) return [...DEFAULT_HECAN_SYSTEMS];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [...DEFAULT_HECAN_SYSTEMS];
    return normalizeHecanSystems(parsed.filter((x): x is string => typeof x === 'string'));
  } catch {
    return [...DEFAULT_HECAN_SYSTEMS];
  }
}

export function saveHecanSystems(systems: readonly HecanSystemId[]): HecanSystemId[] {
  const normalized = normalizeHecanSystems(systems);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(HECAN_STORAGE_KEY, JSON.stringify(normalized));
    } catch {}
  }
  return normalized;
}

export function getHecanSystemAvailability(
  person: PersonalCase,
  id: HecanSystemId,
): { available: boolean; reason?: string } {
  const meta = HECAN_SYSTEM_MAP.get(id);
  if (!meta) return { available: false, reason: '暂不支持该术数' };
  const hasExplicitClock =
    String(person.birthHour ?? '').trim() !== '' &&
    String(person.birthMinute ?? '').trim() !== '';
  const isUnknownTime = person.timeIndex === 'unknown' && !hasExplicitClock;

  if (person.reverseSource && id !== 'bazi' && isUnknownTime) {
    return { available: false, reason: '四柱反推仅支持八字区间' };
  }
  if (isUnknownTime && meta.needsKnownTime) {
    return { available: false, reason: '未知时辰' };
  }
  return { available: true };
}

export function getAvailableHecanSystems(person: PersonalCase): HecanSystemId[] {
  return ALL_HECAN_SYSTEMS.filter((id) => getHecanSystemAvailability(person, id).available);
}
