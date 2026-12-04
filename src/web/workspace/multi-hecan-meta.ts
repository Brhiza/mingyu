import { HECAN_STORAGE_KEY } from './system-preference-keys';
import { readSystemPreference, writeSystemPreference } from './system-preferences';
import { resolveCaseBirthClock } from './case-birth';
import { ALL_HECAN_SYSTEMS, DEFAULT_HECAN_SYSTEMS, HECAN_SYSTEM_MAP, normalizeHecanSystems, type HecanSystemId } from '../../systems/hecan/meta';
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
} from '../../systems/hecan/meta';

export function readSavedHecanSystems(): HecanSystemId[] {
  return readSystemPreference(HECAN_STORAGE_KEY, DEFAULT_HECAN_SYSTEMS, normalizeHecanSystems);
}

export function saveHecanSystems(systems: readonly HecanSystemId[]): HecanSystemId[] {
  return writeSystemPreference(HECAN_STORAGE_KEY, normalizeHecanSystems(systems), '合参系统偏好未保存，请检查浏览器存储。');
}

const COORD_REQUIRED_SYSTEMS = new Set<HecanSystemId>(['astrolabe', 'qizheng', 'vedic']);

export function hasPersonCoordinates(person: Partial<PersonalCase>): boolean {
  return (
    (typeof person.latitude === 'number' && Number.isFinite(person.latitude)
      && typeof person.longitude === 'number' && Number.isFinite(person.longitude))
    || Boolean(person.birthPlace?.trim())
  );
}

export function getHecanSystemAvailability(
  person: PersonalCase,
  id: HecanSystemId,
  options?: { missingLocationPolicy?: 'skip-coord-systems' | 'default-beijing' },
): { available: boolean; reason?: string; shortReason?: string } {
  const meta = HECAN_SYSTEM_MAP.get(id);
  if (!meta) return { available: false, reason: '暂不支持该术数', shortReason: '暂不支持' };
  const isUnknownTime = resolveCaseBirthClock(person).kind === 'unknown';

  if (person.reverseSource && id !== 'bazi' && isUnknownTime) {
    return { available: false, reason: '四柱反推仅支持八字区间', shortReason: '仅八字' };
  }
  if (isUnknownTime && meta.needsKnownTime) {
    return { available: false, reason: '未知时辰', shortReason: '缺时辰' };
  }
  const policy = options?.missingLocationPolicy ?? 'skip-coord-systems';
  if (policy === 'skip-coord-systems' && COORD_REQUIRED_SYSTEMS.has(id) && !hasPersonCoordinates(person)) {
    return {
      available: false,
      reason: '缺少出生地经纬度（可在设置中改为估算）',
      shortReason: '缺经纬度',
    };
  }
  return { available: true };
}

export function getAvailableHecanSystems(
  person: PersonalCase,
  options?: { missingLocationPolicy?: 'skip-coord-systems' | 'default-beijing' },
): HecanSystemId[] {
  return ALL_HECAN_SYSTEMS.filter((id) => getHecanSystemAvailability(person, id, options).available);
}
