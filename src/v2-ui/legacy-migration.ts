import { methodLabels } from '../method-meta';
import { getWebAiProviderOrigin, WEB_AI_STORAGE_KEYS, type AiConfigProfile } from '../web-ai';
import { ACTIVE_CASE_ID_STORAGE_KEY, MAX_PERSONAL_CASES, PERSONAL_CASES_STORAGE_KEY, parseJsonArray } from './history-codec';
import { readLocalValueStrict, readStoredHistoryForImport } from './history-tx';
import {
  PERSONAL_CASE_DELETED_ERROR,
  PERSONAL_CASE_PREFIX,
  PersonalCaseCapacityError,
  PersonalCaseWriteError,
  caseRowId,
  createDefaultPersonalCase,
  getTimeIndexFromClock,
  importDivinationRecords,
  rankStoredPersonalCaseRows,
  writePersonalCaseChanges,
  type DivinationRecord,
  type PersonalCase,
} from './cases-store';

export const LEGACY_SYNC_MIGRATED_KEY = 'mingyu.v2.migrated.legacy.sync.v1';
export const LEGACY_HISTORY_MIGRATED_KEY = 'mingyu.v2.migrated.legacy.history.v1';

const LEGACY_CASES_KEY = 'shiyue-cases';
const LEGACY_GUANGXING_BIRTH_KEY = 'guangxing-birth';
const LEGACY_ACTIVE_CASE_KEY = 'shiyue-active-case-v1';
const LEGACY_PREFERENCES_KEY = 'shiyue-preferences';
const LEGACY_AI_KEYS_KEY = 'shiyue-ai-keys-v1';

export function hasLegacyAiCredentials(): boolean {
  try {
    const storage = window.localStorage;
    const prefs = parseJson<Record<string, unknown>>(safeGet(storage, LEGACY_PREFERENCES_KEY));
    const hasKey = (value: unknown) => Boolean(value && typeof value === 'object' && 'apiKey' in value && value.apiKey);
    return Boolean(safeGet(storage, LEGACY_AI_KEYS_KEY)) || hasKey(prefs?.aiConfig) ||
      (Array.isArray(prefs?.aiChannels) && prefs.aiChannels.some(hasKey));
  } catch {
    return false;
  }
}

export function clearLegacyAiCredentials(): void {
  try {
    const storage = window.localStorage;
    storage.removeItem(LEGACY_AI_KEYS_KEY);
    const prefs = parseJson<Record<string, unknown>>(safeGet(storage, LEGACY_PREFERENCES_KEY));
    if (!prefs || typeof prefs !== 'object') return;
    const removeKey = (value: unknown) => {
      if (value && typeof value === 'object' && 'apiKey' in value) delete value.apiKey;
    };
    removeKey(prefs.aiConfig);
    if (Array.isArray(prefs.aiChannels)) prefs.aiChannels.forEach(removeKey);
    storage.setItem(LEGACY_PREFERENCES_KEY, JSON.stringify(prefs));
  } catch {}
}

const LEGACY_HISTORY_KEYS = ['shiyue-history', 'sydf-history', 'guangxing-history'] as const;

const SUPPORTED_LEGACY_HISTORY_KINDS = new Set([
  'meihua',
  'liuyao',
  'ssgw',
  'xiaoliuren',
  'jinkoujue',
  'qimen',
  'liuren',
  'taiyi',
  'wuyun-liuqi',
  'huangji-jingshi',
  'almanac',
]);

export interface LegacySyncMigrationResult {
  skipped: boolean;
  failed?: true;
  casesAdded: number;
  casesSkippedCapacity: number;
  activeCaseRestored: boolean;
  aiProfilesAdded: number;
  aiConfigured: boolean;
}

function safeGet(storage: Storage, key: string): string | null {
  try {
    return storage.getItem(key);
  } catch {
    return null;
  }
}

function safeSet(storage: Storage, key: string, value: string): boolean {
  try {
    storage.setItem(key, value);
    return true;
  } catch {
    // 忽略隐私模式或配额限制
    return false;
  }
}

function parseJson<T>(raw: string | null): T | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function parseDateSegments(rawDate: unknown): { year: string; month: string; day: string } | null {
  if (typeof rawDate !== 'string') return null;
  const match = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(rawDate.trim());
  if (!match) return null;
  const yearNum = Number.parseInt(match[1]!, 10);
  const monthNum = Number.parseInt(match[2]!, 10);
  const dayNum = Number.parseInt(match[3]!, 10);
  if (
    !Number.isInteger(yearNum) ||
    !Number.isInteger(monthNum) ||
    !Number.isInteger(dayNum) ||
    yearNum < 1900 ||
    yearNum > 2199 ||
    monthNum < 1 ||
    monthNum > 12 ||
    dayNum < 1 ||
    dayNum > 31
  ) {
    return null;
  }
  return {
    year: String(yearNum),
    month: String(monthNum),
    day: String(dayNum),
  };
}

function parseTimeSegments(rawTime: unknown): {
  hour: string;
  minute: string;
  second: string;
  timeIndex: number | 'unknown';
} {
  if (typeof rawTime !== 'string' || !rawTime.trim()) {
    return { hour: '', minute: '', second: '', timeIndex: 'unknown' };
  }
  const match = /^(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?$/.exec(rawTime.trim());
  if (!match) {
    return { hour: '', minute: '', second: '', timeIndex: 'unknown' };
  }
  const hourNum = Number.parseInt(match[1]!, 10);
  const minuteNum = Number.parseInt(match[2]!, 10);
  const secondNum = match[3] !== undefined ? Number.parseInt(match[3], 10) : NaN;
  if (
    !Number.isInteger(hourNum) ||
    !Number.isInteger(minuteNum) ||
    hourNum < 0 ||
    hourNum > 23 ||
    minuteNum < 0 ||
    minuteNum > 59
  ) {
    return { hour: '', minute: '', second: '', timeIndex: 'unknown' };
  }
  const timeIndex = getTimeIndexFromClock(hourNum, minuteNum);
  return {
    hour: String(hourNum),
    minute: String(minuteNum),
    second: Number.isInteger(secondNum) && secondNum >= 0 && secondNum <= 59 ? String(secondNum) : '',
    timeIndex: timeIndex >= 0 ? timeIndex : 'unknown',
  };
}

function parseOptionalFiniteNumber(value: unknown): number | undefined {
  if (value === '' || value === null || value === undefined) return undefined;
  const num = Number(value);
  return Number.isFinite(num) ? num : undefined;
}

function convertLegacyCaseToPersonalCase(raw: unknown, index: number): PersonalCase | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const dateParts = parseDateSegments(obj.date);
  if (!dateParts) return null;

  const rawId = typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim() : `legacy-case-${index + 1}`;
  const calendar = obj.dateType === 'lunar' ? 'lunar' : 'solar';
  const timeParts = parseTimeSegments(obj.time);
  const rawName =
    (typeof obj.name === 'string' && obj.name.trim()) ||
    (typeof obj.label === 'string' && obj.label.trim()) ||
    '案例';
  const birthPlace = typeof obj.locationName === 'string' ? obj.locationName.trim() : '';
  const longitude = parseOptionalFiniteNumber(obj.longitude);
  const latitude = parseOptionalFiniteNumber(obj.latitude);
  const timezone = parseOptionalFiniteNumber(obj.timezone);

  return createDefaultPersonalCase({
    id: rawId,
    name: rawName,
    gender: obj.gender === 'female' ? 'female' : 'male',
    calendar,
    dateType: calendar,
    isLeapMonth: calendar === 'lunar' && Boolean(obj.isLeapMonth),
    year: dateParts.year,
    month: dateParts.month,
    day: dateParts.day,
    useTrueSolarTime: obj.timeBasis === 'trueSolar',
    timeIndex: timeParts.timeIndex,
    birthHour: timeParts.hour,
    birthMinute: timeParts.minute,
    birthSecond: timeParts.second,
    birthPlace,
    ...(typeof obj.provinceId === 'string' && obj.provinceId.trim() ? { provinceId: obj.provinceId.trim() } : {}),
    ...(typeof obj.cityId === 'string' && obj.cityId.trim() ? { cityId: obj.cityId.trim() } : {}),
    ...(typeof obj.regionId === 'string' && obj.regionId.trim() ? { districtId: obj.regionId.trim() } : {}),
    ...(longitude !== undefined ? { longitude } : {}),
    ...(latitude !== undefined ? { latitude } : {}),
    ...(timezone !== undefined ? { timezone } : {}),
    pinned: Boolean(obj.isDefault),
  });
}

function readExistingArray(storage: Storage, key: string): unknown[] {
  const rows = parseJsonArray(storage.getItem(key));
  if (!rows) throw new Error(`本地迁移数据损坏（${key}）。`);
  return rows;
}

function collectLegacyCases(storage: Storage): PersonalCase[] {
  const rawList = parseJson<unknown>(storage.getItem(LEGACY_CASES_KEY));
  let legacyItems: unknown[] = Array.isArray(rawList) ? rawList : [];

  if (legacyItems.length === 0) {
    const oldBirth = parseJson<Record<string, unknown>>(storage.getItem(LEGACY_GUANGXING_BIRTH_KEY));
    if (oldBirth && typeof oldBirth === 'object' && !Array.isArray(oldBirth)) {
      legacyItems = [{ ...oldBirth, id: 'legacy-guangxing-birth', isDefault: true }];
    }
  }

  return legacyItems
    .map((item, idx) => convertLegacyCaseToPersonalCase(item, idx))
    .filter((item): item is PersonalCase => item !== null);
}

function migrateLegacyCases(
  storage: Storage,
  converted: readonly PersonalCase[],
  expectedBeforeByKey: ReadonlyMap<string, string | null>,
  existingActiveId: string | undefined,
  legacyActiveId: string | undefined,
  pendingIds?: ReadonlySet<string>,
) {
  if (converted.length === 0) {
    return { casesAdded: 0, pendingIds: [], activeCaseRestored: false, failed: false };
  }

  let persistedIds = new Set<string>();
  let remaining: string[] = [];
  let casesAdded = 0;
  let failed = false;
  for (let attempt = 1; attempt <= 3; attempt++) {
    if (storage.getItem(LEGACY_SYNC_MIGRATED_KEY) === '1') {
      casesAdded = 0;
      remaining = [];
      failed = false;
      break;
    }
    const liveExisting = rankStoredPersonalCaseRows(
      readExistingArray(storage, PERSONAL_CASES_STORAGE_KEY), storage, {},
    ).map(({ row }) => row);
    persistedIds = new Set(liveExisting.map(caseRowId).filter(Boolean));
    const seenIds = new Set(persistedIds);
    const toAppend: PersonalCase[] = [];
    for (const c of converted) {
      if (seenIds.has(c.id) || (pendingIds && !pendingIds.has(c.id))) continue;
      const key = PERSONAL_CASE_PREFIX + c.id;
      if (expectedBeforeByKey.get(key) === 'null' || readLocalValueStrict(key, storage) === 'null') continue;
      seenIds.add(c.id);
      toAppend.push(c);
    }

    const available = Math.max(0, MAX_PERSONAL_CASES - liveExisting.length);
    toAppend.sort((left, right) => Number(Boolean(right.pinned)) - Number(Boolean(left.pinned)));
    const append = toAppend.slice(0, available);
    remaining = toAppend.slice(available).map(({ id }) => id);
    if (append.length === 0) break;

    try {
      failed = !writePersonalCaseChanges(
        [...liveExisting, ...append], append, [], storage, undefined, undefined, expectedBeforeByKey, true,
      );
    } catch (cause) {
      if (attempt < 3 && (cause instanceof PersonalCaseCapacityError ||
          (cause instanceof PersonalCaseWriteError && cause.message !== PERSONAL_CASE_DELETED_ERROR))) {
        continue;
      }
      failed = true;
    }
    if (!failed) {
      for (const { id } of append) persistedIds.add(id);
      casesAdded = append.length;
    }
    break;
  }

  let activeCaseRestored = false;
  if (!existingActiveId) {
    const defaultPinnedId = converted.find((c) => c.pinned)?.id ?? '';
    const candidateId =
      legacyActiveId && persistedIds.has(legacyActiveId)
        ? legacyActiveId
        : defaultPinnedId && persistedIds.has(defaultPinnedId)
          ? defaultPinnedId
          : '';
    if (candidateId && !storage.getItem(ACTIVE_CASE_ID_STORAGE_KEY)?.trim()) {
      if (safeSet(storage, ACTIVE_CASE_ID_STORAGE_KEY, candidateId)) {
        activeCaseRestored = true;
      } else {
        failed = true;
      }
    }
  }

  return { casesAdded, pendingIds: remaining, activeCaseRestored, failed };
}

interface LegacyChannelCandidate {
  id: string;
  name: string;
  baseUrl: string;
  model: string;
  apiKey: string;
}

function collectLegacyAiChannels(storage: Storage): {
  channels: LegacyChannelCandidate[];
  activeChannelId: string;
} {
  const prefs = parseJson<Record<string, unknown>>(storage.getItem(LEGACY_PREFERENCES_KEY));
  if (!prefs || typeof prefs !== 'object' || Array.isArray(prefs)) {
    return { channels: [], activeChannelId: '' };
  }

  const keysMapRaw = parseJson<Record<string, unknown>>(storage.getItem(LEGACY_AI_KEYS_KEY));
  const keysMap =
    keysMapRaw && typeof keysMapRaw === 'object' && !Array.isArray(keysMapRaw) ? keysMapRaw : {};
  const activeChannelId = typeof prefs.activeAiChannelId === 'string' ? prefs.activeAiChannelId.trim() : '';

  const channels: LegacyChannelCandidate[] = [];
  if (Array.isArray(prefs.aiChannels)) {
    for (let i = 0; i < prefs.aiChannels.length; i++) {
      const ch = prefs.aiChannels[i];
      if (!ch || typeof ch !== 'object' || Array.isArray(ch)) continue;
      const obj = ch as Record<string, unknown>;
      const provider = typeof obj.provider === 'string' ? obj.provider : '';
      if (provider !== 'openai-compatible') continue;

      const id = typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim() : `legacy-channel-${i + 1}`;
      const baseUrl = typeof obj.baseUrl === 'string' ? obj.baseUrl.trim() : '';
      const model = typeof obj.model === 'string' ? obj.model.trim() : '';
      const keyFromStore = typeof keysMap[id] === 'string' ? (keysMap[id] as string).trim() : '';
      const keyFromChannel = typeof obj.apiKey === 'string' ? obj.apiKey.trim() : '';
      const apiKey = keyFromStore || keyFromChannel;
      if (!getWebAiProviderOrigin(baseUrl) || (!model && !apiKey)) continue;

      const name = (typeof obj.name === 'string' && obj.name.trim()) || model || `自定义接口 ${i + 1}`;
      channels.push({ id, name, baseUrl, model, apiKey });
    }
  } else if (prefs.aiConfig && typeof prefs.aiConfig === 'object' && !Array.isArray(prefs.aiConfig)) {
    const legacyCfg = prefs.aiConfig as Record<string, unknown>;
    const baseUrl = typeof legacyCfg.baseUrl === 'string' ? legacyCfg.baseUrl.trim() : '';
    const model = typeof legacyCfg.model === 'string' ? legacyCfg.model.trim() : '';
    const apiKey = typeof legacyCfg.apiKey === 'string' ? legacyCfg.apiKey.trim() : '';
    if (legacyCfg.enabled === true && getWebAiProviderOrigin(baseUrl) && (model || apiKey)) {
      channels.push({
        id: 'legacy-custom-1',
        name: model || '自定义配置',
        baseUrl,
        model,
        apiKey,
      });
    }
  }

  return { channels, activeChannelId };
}

function migrateLegacyAiConfig(
  storage: Storage,
  { channels, activeChannelId }: ReturnType<typeof collectLegacyAiChannels>,
  existingProfiles: readonly unknown[],
  existing: ReadonlyMap<string, string | null>,
) {
  if (channels.length === 0) {
    return { aiProfilesAdded: 0, aiConfigured: false, failed: false };
  }

  const seenIds = new Set(existingProfiles.map((profile) => legacyObject(profile)?.id));
  const now = new Date().toISOString();
  const addedProfiles: AiConfigProfile[] = [];
  for (const ch of channels) {
    if (seenIds.has(ch.id)) continue;
    seenIds.add(ch.id);
    addedProfiles.push({
      id: ch.id,
      name: ch.name,
      baseUrl: ch.baseUrl,
      apiKey: ch.apiKey,
      model: ch.model,
      updatedAt: now,
    });
  }

  let aiProfilesAdded = 0;
  let failed = false;
  if (addedProfiles.length > 0) {
    if (safeSet(storage, WEB_AI_STORAGE_KEYS.profiles, JSON.stringify([...existingProfiles, ...addedProfiles]))) {
      aiProfilesAdded = addedProfiles.length;
    } else {
      failed = true;
    }
  }

  let aiConfigured = false;
  const existingBase = existing.get(WEB_AI_STORAGE_KEYS.baseUrl)?.trim();
  const existingModel = existing.get(WEB_AI_STORAGE_KEYS.model)?.trim();
  const existingEnabled = existing.get(WEB_AI_STORAGE_KEYS.enabled);
  const hasExistingEnabled = existingEnabled === 'true' || existingEnabled === 'false';
  if (!(existingBase && existingModel && hasExistingEnabled)) {
    const candidates = channels.filter((channel) => channel.baseUrl && channel.model &&
      (!existingBase || channel.baseUrl === existingBase) && (!existingModel || channel.model === existingModel));
    const picked =
      candidates.find((channel) => channel.id === activeChannelId) ??
      candidates.find((channel) => channel.apiKey) ??
      candidates[0];
    if (picked) {
      const setIfMissing = (key: string, value: string) => existing.get(key) != null || safeSet(storage, key, value);
      const configuredOk =
        setIfMissing(WEB_AI_STORAGE_KEYS.credentials, JSON.stringify({
          origin: getWebAiProviderOrigin(picked.baseUrl), apiKey: picked.apiKey,
        })) &&
        setIfMissing(WEB_AI_STORAGE_KEYS.activeProfileId, picked.id) &&
        setIfMissing(WEB_AI_STORAGE_KEYS.mode, 'custom') &&
        (Boolean(existingBase) || safeSet(storage, WEB_AI_STORAGE_KEYS.baseUrl, picked.baseUrl)) &&
        (Boolean(existingModel) || safeSet(storage, WEB_AI_STORAGE_KEYS.model, picked.model)) &&
        (hasExistingEnabled || safeSet(storage, WEB_AI_STORAGE_KEYS.enabled, 'true'));
      aiConfigured = configuredOk;
      if (!configuredOk) failed = true;
    }
  }

  return { aiProfilesAdded, aiConfigured, failed };
}

/**
 * 在首屏渲染前同步将旧版时月东方（sydf.cc）用户的档案、选中命主与 AI 接口配置
 * 无损迁移至 V2（仅只读旧键，不删除旧数据）。
 */
export function migrateLegacySyncStorage(
  storage: Storage | undefined = typeof localStorage !== 'undefined' ? localStorage : undefined,
): LegacySyncMigrationResult {
  const empty = {
    casesAdded: 0, casesSkippedCapacity: 0, activeCaseRestored: false, aiProfilesAdded: 0, aiConfigured: false,
  };
  try {
    const marker = storage?.getItem(LEGACY_SYNC_MIGRATED_KEY) ?? null;
    if (!storage || marker === '1') return { ...empty, skipped: true };

    const converted = collectLegacyCases(storage);
    const ai = collectLegacyAiChannels(storage);
    // Read all existing destinations before either migration writes.
    const expectedBeforeByKey = new Map<string, string | null>();
    for (const { id } of converted) {
      const key = PERSONAL_CASE_PREFIX + id;
      if (!expectedBeforeByKey.has(key)) expectedBeforeByKey.set(key, readLocalValueStrict(key, storage));
    }
    const activeCaseId = converted.length ? storage.getItem(ACTIVE_CASE_ID_STORAGE_KEY)?.trim() : undefined;
    const legacyActiveId = converted.length && !activeCaseId
      ? storage.getItem(LEGACY_ACTIVE_CASE_KEY)?.trim().replace(/^"|"$/g, '')
      : undefined;
    const existingProfiles = ai.channels.length ? readExistingArray(storage, WEB_AI_STORAGE_KEYS.profiles) : [];
    const aiKeys = [
      WEB_AI_STORAGE_KEYS.baseUrl, WEB_AI_STORAGE_KEYS.model, WEB_AI_STORAGE_KEYS.enabled,
      WEB_AI_STORAGE_KEYS.credentials, WEB_AI_STORAGE_KEYS.activeProfileId, WEB_AI_STORAGE_KEYS.mode,
    ];
    const existingAi = new Map(ai.channels.length ? aiKeys.map((key) => [key, storage.getItem(key)]) : []);

    const pending = parseJsonArray(marker)?.filter((id): id is string => typeof id === 'string');
    const { casesAdded, pendingIds, activeCaseRestored, failed: casesFailed } = migrateLegacyCases(
      storage, converted, expectedBeforeByKey, activeCaseId, legacyActiveId,
      marker && pending ? new Set(pending) : undefined,
    );
    const { aiProfilesAdded, aiConfigured, failed: aiFailed } = migrateLegacyAiConfig(
      storage, ai, existingProfiles, existingAi,
    );
    const marked = !casesFailed && (storage.getItem(LEGACY_SYNC_MIGRATED_KEY) === '1' ||
      safeSet(storage, LEGACY_SYNC_MIGRATED_KEY, pendingIds.length || aiFailed ? JSON.stringify(pendingIds) : '1'));
    return {
      skipped: false, casesAdded, casesSkippedCapacity: pendingIds.length, activeCaseRestored, aiProfilesAdded, aiConfigured,
      ...(!marked || aiFailed ? { failed: true } : {}),
    };
  } catch {
    return { ...empty, skipped: false, failed: true };
  }
}

function toIsoTimestamp(raw: unknown): string | undefined {
  if (typeof raw !== 'number' && (typeof raw !== 'string' || !raw.trim())) return;
  const numeric = Number(raw);
  const timestamp = Number.isSafeInteger(numeric) ? numeric
    : typeof raw === 'string' && /(?:Z|[+-]\d{2}:?\d{2})$/i.test(raw.trim()) ? Date.parse(raw) : NaN;
  const date = new Date(timestamp);
  if (Number.isFinite(date.getTime())) return date.toISOString();
}

function legacyObject(raw: unknown): Record<string, unknown> | undefined {
  return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw as Record<string, unknown> : undefined;
}

function legacyTitle(value: unknown): string | undefined {
  return typeof value === 'string' ? value.trim().split('\n')[0]?.trim() || undefined : undefined;
}

function legacyHexagramNames(data?: Record<string, unknown>) {
  return [data?.originalName, legacyObject(data?.mainHexagram)?.name];
}

function legacySummaryTitles(result?: Record<string, unknown>, data = result) {
  return [
    ...legacyHexagramNames(data), data?.title, data?.patternName,
    legacyObject(result?.summary)?.title ?? result?.summary,
  ].flatMap((value) => legacyTitle(value) ?? []);
}

function legacyInteger(raw: unknown): number | undefined {
  const value = typeof raw === 'string' && /^\d+$/.test(raw.trim()) ? Number(raw) : raw;
  return typeof value === 'number' && Number.isSafeInteger(value) ? value : undefined;
}

function buildLegacyMeihuaSettings(
  entry: Record<string, unknown>,
  data?: Record<string, unknown>,
): Record<string, unknown> | undefined {
  const calculation = legacyObject(data?.calculation);
  const saved = legacyObject(entry.meihua) ?? legacyObject(entry.meihuaSettings) ?? legacyObject(data?.meihuaSettings);
  const draft = legacyObject(entry.draft) ?? legacyObject(entry.input);
  const source = { ...data, ...calculation, ...saved };
  const number = legacyInteger(source.number ?? draft?.meihuaNumber ?? entry.meihuaNumber);
  const soundCount = legacyInteger(source.soundCount ?? draft?.meihuaSoundCount);
  const method = saved?.method ?? draft?.meihuaMethod ?? entry.meihuaMethod ?? calculation?.methodKey ??
    data?.methodKey ?? data?.method ?? (number !== undefined ? 'number' : soundCount !== undefined ? 'sound' : undefined);
  const basis = {
    ...(source.timeStandard === 'true-solar' ? { timeStandard: source.timeStandard, longitude: source.longitude } : {}),
  };
  switch (method) {
    case 'number': return number !== undefined ? { method, number, ...basis } : undefined;
    case 'sound': return soundCount !== undefined ? { method, soundCount, ...basis } : undefined;
    case 'time': return { method, ...basis };
    case 'direction': return { method, direction: source.direction ?? draft?.meihuaDirection, objectType: source.objectType ?? draft?.meihuaObjectType, ...basis };
    case 'character': return {
      method,
      characterText: source.characterText ?? draft?.meihuaCharacterText,
      characterCount: source.characterCount,
      characterTones: source.characterTones,
      characterStrokeCounts: source.characterStrokeCounts,
      characterLeftStrokes: legacyInteger(source.characterLeftStrokes ?? draft?.meihuaCharacterLeftStrokes),
      characterRightStrokes: legacyInteger(source.characterRightStrokes ?? draft?.meihuaCharacterRightStrokes),
      ...basis,
    };
    // 仅存了先天卦序或随机卦象时，V2 没有可核验的公开起盘参数。
    default: return undefined;
  }
}

function buildLegacyInputJson(
  kind: string,
  question: string,
  divinationTime: string | undefined,
  entry: Record<string, unknown>,
  data: Record<string, unknown> | undefined,
): Record<string, unknown> | undefined {
  const saved = legacyObject(typeof entry.inputJson === 'string' ? parseJson<unknown>(entry.inputJson) : entry.inputJson)
    ?? legacyObject(entry.input);
  const timed = { question, divinationTime, currentTime: divinationTime };
  const settingsKey = kind === 'huangji-jingshi' ? 'huangji' : kind === 'wuyun-liuqi' ? 'wuyun' : kind;
  if (saved && (saved[settingsKey] !== undefined || saved.range || saved.divinationTime ||
      (kind === 'almanac' && saved.topic))) {
    // 只重放有确定性来源的起卦输入。
    const settings = legacyObject(saved[kind]);
    if ((['meihua', 'ssgw', 'jinkoujue'].includes(kind) && settings?.method === 'random') ||
        (kind === 'ssgw' && settings?.method !== 'manual') ||
        (kind === 'liuyao' && ((settings?.method === 'coins' && !settings.coinThrows) ||
          (settings?.method === 'yarrow' && !settings.yarrowSplits)))) return;
    if (['meihua', 'liuyao', 'liuren', 'jinkoujue', 'qimen', 'xiaoliuren'].includes(kind) &&
        !saved.range && !saved.divinationTime && !saved.currentTime && !divinationTime) return;
    const taiyi = legacyObject(saved.taiyi);
    const huangji = legacyObject(saved.huangji);
    if (!saved.range && !saved.currentTime &&
        ((taiyi && taiyi.scope && taiyi.scope !== 'year' && !taiyi.date) ||
         (huangji?.mode === 'datetime' && !huangji.date))) return;
    return { ...saved, question, ...(divinationTime ? { currentTime: saved.currentTime ?? divinationTime } : {}) };
  }

  switch (kind) {
    case 'liuyao': {
      const yaos = Array.isArray(data?.yaoArray) ? data.yaoArray.map(legacyInteger) : [];
      if (divinationTime && yaos.length === 6 && yaos.every((n) => n !== undefined && n >= 6 && n <= 9)) {
        return { ...timed, liuyao: { method: 'manual', yaos } };
      }
      return;
    }
    case 'ssgw': {
      const number = legacyInteger(data?.number);
      if (number !== undefined && number >= 1 && number <= 92) return { ...timed, ssgw: { method: 'manual', number } };
      return;
    }
    case 'meihua': {
      const meihua = buildLegacyMeihuaSettings(entry, data);
      if (divinationTime && meihua) return { ...timed, meihua };
      return;
    }
    case 'qimen': {
      const scope = data?.scope;
      const layout = data?.layout;
      if (divinationTime && typeof scope === 'string' && ['hour', 'day', 'month', 'year'].includes(scope) &&
          (layout === 'feipan' || layout === 'zhuanpan')) {
        return { ...timed, qimen: { method: layout, scope, juMethod: data?.juMethod } };
      }
      return;
    }
    case 'wuyun-liuqi': {
      const year = legacyInteger(data?.year ?? data?.targetYear);
      if (year !== undefined) return { question, wuyun: { year } };
      return;
    }
    default:
      // 这些盘的算法口径、计式、日期或参与者无法从保存时间推定。
      return;
  }
}

function matchesLegacyResult(
  result: unknown,
  titles: readonly string[],
  original?: Record<string, unknown>,
): boolean {
  const reconstructed = legacyObject(result);
  const data = legacyObject(reconstructed?.data);
  if (!data) return false;
  const summary = legacyObject(reconstructed?.summary);
  const labels = [
    ...legacySummaryTitles(reconstructed, data),
    ...(Array.isArray(summary?.tags) ? summary.tags : []),
    ...(Array.isArray(summary?.lines) ? summary.lines : []),
  ].flatMap((value) => legacyTitle(value) ?? []);
  const normalize = (value: string) => value.replace(/[\s:：]/g, '');
  const allLabels = new Set(labels.map(normalize));
  if (titles.some((title) => title.split(/\s+·\s+/).some((part) => !allLabels.has(normalize(part))))) return false;

  const fields = ['originalName', 'interName', 'changedName', 'number', 'yaoArray', 'movingYao',
    'monthLeader', 'diFenBranch', 'juShu', 'zhiFu', 'zhiShi', 'bureau', 'poem'];
  const matchedBoardLabel = titles.some((title) => normalize(title) !== normalize(legacyTitle(summary?.title) ?? ''));
  const originalCalculation = legacyObject(original?.calculation);
  const calculation = legacyObject(data.calculation);
  const hexagramPairs: Array<[unknown, unknown]> = [
    [legacyObject(original?.mainHexagram)?.name ?? original?.originalName, legacyObject(data.mainHexagram)?.name ?? data.originalName],
    [legacyObject(original?.interHexagram)?.name ?? original?.interName, legacyObject(data.interHexagram)?.name ?? data.interName],
    [legacyObject(original?.changedHexagram)?.name ?? original?.changedName, legacyObject(data.changedHexagram)?.name ?? data.changedName],
  ];
  const hasBoardEvidence = matchedBoardLabel ||
    fields.some((key) => original?.[key] !== undefined && data[key] !== undefined) ||
    hexagramPairs.some(([old, next]) => old !== undefined && next !== undefined);
  const comparisons = [
    ...hexagramPairs,
    [original?.number, data.number ?? calculation?.number],
    [original?.soundCount, data.soundCount ?? calculation?.soundCount],
    ...[...fields.filter((key) => key !== 'number'), 'scope', 'layout', 'isYangDun', 'yinYang', 'timestamp'].map((key) => [original?.[key], data[key]]),
    ...['methodKey', 'upperTrigramIndex', 'lowerTrigramIndex', 'movingYaoIndex', 'number', 'soundCount']
      .map((key) => [originalCalculation?.[key], calculation?.[key]]),
  ].filter(([old, next]) => old !== undefined && next !== undefined);
  return hasBoardEvidence &&
    comparisons.every(([old, next]) => {
      if (Array.isArray(old) && Array.isArray(next)) {
        return old.length === next.length && old.every((item, index) => (legacyInteger(item) ?? item) === next[index]);
      }
      if (typeof next === 'number') return legacyInteger(old) === next;
      const oldObject = legacyObject(old);
      const nextObject = legacyObject(next);
      if (oldObject && nextObject) {
        return Object.keys(oldObject).every((key) => !Object.hasOwn(nextObject, key) ||
          JSON.stringify(oldObject[key]) === JSON.stringify(nextObject[key]));
      }
      return old === next;
    });
}

function buildLegacySnapshotResult(
  methodLabel: string,
  question: string,
  isoTime: string,
  summaryTitle: string | undefined,
  entry: Record<string, unknown>,
) {
  const notice = '旧版原盘快照，起盘参数或重算结果无法核验，无法直接按参数重算。';
  return {
    summary: { title: summaryTitle || methodLabel, lines: [notice, `占问：${question}`, `时间：${isoTime}`, '完整原始记录见提示词。'] },
    prompt: {
      text: [
        `【旧版记录回放 · ${methodLabel}】`,
        notice,
        `所问：${question}`,
        `记录时间：${isoTime}`,
        ...(summaryTitle ? [`摘要：${summaryTitle}`] : []),
        `原始快照：\n${JSON.stringify(entry, null, 2)}`,
      ].join('\n'),
    },
  };
}

function convertLegacyHistoryEntry(obj: Record<string, unknown>, id: string, kind: string): {
  record: Omit<DivinationRecord, 'inputJson'>;
  payload?: Record<string, unknown>;
  titles: string[];
  original?: Record<string, unknown>;
  fallbackResult: ReturnType<typeof buildLegacySnapshotResult>;
} {
  const isoTime = toIsoTimestamp(obj.createdAt) ?? new Date().toISOString();
  const methodLabel =
    (typeof obj.methodLabel === 'string' && obj.methodLabel.trim()) ||
    (methodLabels as Record<string, string>)[kind] ||
    kind;
  const question = (typeof obj.question === 'string' && obj.question.trim()) || `${methodLabel}排盘`;
  const resultObj = legacyObject(obj.result);
  const original = legacyObject(resultObj?.data) ?? resultObj;
  const titles = [legacyTitle(obj.summaryTitle), ...legacySummaryTitles(resultObj, original)]
    .filter((title): title is string => Boolean(title));
  const summaryTitle = titles[0];
  const divinationTime = [obj.divinationTime, original?.divinationTime, original?.timestamp, obj.createdAt]
    .map(toIsoTimestamp).find((time) => time !== undefined);
  const payload = buildLegacyInputJson(kind, question, divinationTime, obj, original);
  const fallbackResult = buildLegacySnapshotResult(methodLabel, question, isoTime, summaryTitle, obj);

  return {
    record: {
      id,
      type: 'divination',
      method: kind,
      methodLabel,
      question,
      ...(summaryTitle ? { summaryTitle } : {}),
      ...(typeof obj.caseId === 'string' && obj.caseId.trim() ? { caseId: obj.caseId.trim() } : {}),
      createdAt: isoTime,
      updatedAt: isoTime,
    },
    payload,
    titles,
    original,
    fallbackResult,
  };
}

type LegacyHistoryMigrationResult = { skipped: boolean; historyAdded: number; failed?: true };

const historyMigrations = new WeakMap<Storage, Promise<LegacyHistoryMigrationResult>>();

/** 记录已被删除的旧占卜 ID，防止部分迁移因进度键写入失败而在后续重试时复活。 */
export function markLegacyHistoryProcessed(
  ids: Iterable<string>,
  storage: Storage | undefined = typeof localStorage !== 'undefined' ? localStorage : undefined,
): void {
  if (!storage) return;
  const targetIds = new Set([...ids].map((id) => id.trim()).filter(Boolean));
  if (!targetIds.size) return;
  for (const key of LEGACY_HISTORY_KEYS) {
    const marker = `${LEGACY_HISTORY_MIGRATED_KEY}:${key}`;
    const progress = safeGet(storage, marker);
    if (progress === '1') continue;
    const rows = parseJson<unknown>(safeGet(storage, key));
    if (!Array.isArray(rows) || !rows.length) continue;
    const sourceIds = new Set(
      rows.flatMap((row) => {
        const obj = legacyObject(row);
        const id = typeof obj?.id === 'string' ? obj.id.trim() : '';
        return id && targetIds.has(id) ? [id] : [];
      }),
    );
    if (!sourceIds.size) continue;
    const processed = new Set((parseJsonArray(progress) ?? []).filter((id): id is string => typeof id === 'string'));
    const before = processed.size;
    for (const id of sourceIds) processed.add(id);
    if (processed.size > before) safeSet(storage, marker, JSON.stringify([...processed]));
  }
}

/** 迁移旧占卜记录与可核验的重算参数，保留旧存储键。 */
export function migrateLegacyHistoryToDb(
  storage: Storage | undefined = typeof localStorage !== 'undefined' ? localStorage : undefined,
): Promise<LegacyHistoryMigrationResult> {
  if (!storage) return Promise.resolve({ skipped: true, historyAdded: 0 });
  const active = historyMigrations.get(storage);
  if (active) return active;
  const locks = globalThis.navigator?.locks;
  const work = Promise.resolve(typeof locks?.request === 'function'
    ? locks.request(LEGACY_HISTORY_MIGRATED_KEY, () => migrateLegacyHistory(storage))
    : migrateLegacyHistory(storage))
    .catch((): LegacyHistoryMigrationResult => ({ skipped: false, historyAdded: 0, failed: true }))
    .finally(() => historyMigrations.delete(storage));
  historyMigrations.set(storage, work);
  return work;
}

async function migrateLegacyHistory(storage: Storage): Promise<LegacyHistoryMigrationResult> {
  const sources = LEGACY_HISTORY_KEYS.flatMap((key) => {
    const rows = parseJson<unknown>(storage.getItem(key));
    const marker = `${LEGACY_HISTORY_MIGRATED_KEY}:${key}`;
    return Array.isArray(rows) && rows.length ? [{ key, rows, marker, progress: storage.getItem(marker) }] : [];
  });
  const pending = sources.filter(({ progress }) => progress !== '1');
  const alreadyMigrated = storage.getItem(LEGACY_HISTORY_MIGRATED_KEY) === '1';
  if (!pending.length) {
    if (!alreadyMigrated) safeSet(storage, LEGACY_HISTORY_MIGRATED_KEY, '1');
    return { skipped: alreadyMigrated, historyAdded: 0 };
  }

  readStoredHistoryForImport(storage);
  const calcModule = await import('../calculate').catch(() => null);
  if (!calcModule) return { skipped: false, historyAdded: 0 };
  const { calculate } = calcModule;

  let historyAdded = 0;
  let complete = true;
  const seen = new Set<string>();
  // 旧的全局标记只覆盖首个有记录的来源。
  const oldFirstSource = alreadyMigrated &&
      sources.every(({ progress }) => progress !== '1')
    ? sources[0]?.key : undefined;
  for (const { key, rows, marker } of sources) {
    let progress: string | null;
    try {
      progress = storage.getItem(marker);
    } catch {
      return { skipped: false, historyAdded, failed: true };
    }
    const processed = new Set((parseJsonArray(progress) ?? []).filter((id): id is string => typeof id === 'string'));
    const prepared = rows.flatMap((row) => {
      const obj = legacyObject(row);
      if (!obj || typeof obj.id !== 'string' || typeof obj.kind !== 'string') return [];
      const id = obj.id.trim();
      const kind = obj.kind.trim();
      if (!id || !SUPPORTED_LEGACY_HISTORY_KINDS.has(kind) || seen.has(id)) return [];
      seen.add(id);
      if (progress === '1' || key === oldFirstSource || processed.has(id)) return [];
      return [convertLegacyHistoryEntry(obj, id, kind)];
    });
    if (progress === '1') continue;
    if (key === oldFirstSource) {
      if (!safeSet(storage, marker, '1')) complete = false;
      continue;
    }

    const converted: DivinationRecord[] = [];
    let cursor = 0;
    const worker = async () => {
      while (cursor < prepared.length) {
        const index = cursor++;
        const { record, payload, titles, original, fallbackResult } = prepared[index]!;
        const reconstructed = payload && await calculate(
          record.method as Parameters<typeof calculate>[0],
          payload,
        ).catch(() => null);
        converted[index] = payload && matchesLegacyResult(reconstructed, titles, original)
          ? { ...record, inputJson: JSON.stringify(payload), result: reconstructed }
          : {
              ...record,
              inputJson: JSON.stringify({ ...payload, question: record.question, legacySnapshotOnly: true }),
              result: fallbackResult,
            };
      }
    };
    await Promise.all(Array.from({ length: Math.min(4, prepared.length) }, worker));
    const result = await importDivinationRecords(converted, storage).catch(() => null);
    if (!result) return { skipped: false, historyAdded, failed: true };
    historyAdded += result.added;
    if (result.failed) {
      complete = false;
      if ('processedIds' in result && Array.isArray(result.processedIds)) {
        for (const id of result.processedIds) if (typeof id === 'string') processed.add(id);
        if (processed.size) safeSet(storage, marker, JSON.stringify([...processed]));
      }
    } else {
      if (!safeSet(storage, marker, '1')) complete = false;
    }
  }
  if (complete) safeSet(storage, LEGACY_HISTORY_MIGRATED_KEY, '1');
  return { skipped: false, historyAdded };
}
