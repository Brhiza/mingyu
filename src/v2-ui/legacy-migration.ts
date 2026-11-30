import { methodLabels } from '../method-meta';
import { getWebAiProviderOrigin, WEB_AI_STORAGE_KEYS, type AiConfigProfile } from '../web-ai';
import {
  createDefaultPersonalCase,
  getTimeIndexFromClock,
  importDivinationRecords,
  type DivinationRecord,
  type PersonalCase,
} from './cases-store';

export const LEGACY_SYNC_MIGRATED_KEY = 'mingyu.v2.migrated.legacy.sync.v1';
export const LEGACY_HISTORY_MIGRATED_KEY = 'mingyu.v2.migrated.legacy.history.v1';

const PERSONAL_CASES_STORAGE_KEY = 'mingyu.v2.personal.cases';
const ACTIVE_CASE_ID_STORAGE_KEY = 'mingyu.v2.activeCaseId';
const MAX_PERSONAL_CASES = 200;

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
  casesAdded: number;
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

function safeSet(storage: Storage, key: string, value: string): void {
  try {
    storage.setItem(key, value);
  } catch {
    // 忽略隐私模式或配额限制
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

function migrateLegacyCases(storage: Storage): { casesAdded: number; activeCaseRestored: boolean } {
  const rawList = parseJson<unknown>(safeGet(storage, LEGACY_CASES_KEY));
  let legacyItems: unknown[] = Array.isArray(rawList) ? rawList : [];

  if (legacyItems.length === 0) {
    const oldBirth = parseJson<Record<string, unknown>>(safeGet(storage, LEGACY_GUANGXING_BIRTH_KEY));
    if (oldBirth && typeof oldBirth === 'object' && !Array.isArray(oldBirth)) {
      legacyItems = [{ ...oldBirth, id: 'legacy-guangxing-birth', isDefault: true }];
    }
  }

  const converted = legacyItems
    .map((item, idx) => convertLegacyCaseToPersonalCase(item, idx))
    .filter((item): item is PersonalCase => item !== null);

  if (converted.length === 0) {
    return { casesAdded: 0, activeCaseRestored: false };
  }

  const existingRaw = parseJson<unknown>(safeGet(storage, PERSONAL_CASES_STORAGE_KEY));
  const existingList = Array.isArray(existingRaw) ? existingRaw : [];
  const seenIds = new Set<string>();
  for (const item of existingList) {
    if (item && typeof item === 'object') {
      const id = (item as { id?: unknown }).id;
      if (typeof id === 'string' && id.trim()) seenIds.add(id.trim());
    }
  }

  const toAppend: PersonalCase[] = [];
  for (const c of converted) {
    if (seenIds.has(c.id)) continue;
    seenIds.add(c.id);
    toAppend.push(c);
  }

  const merged = [...existingList, ...toAppend].slice(0, MAX_PERSONAL_CASES);
  if (toAppend.length > 0) {
    safeSet(storage, PERSONAL_CASES_STORAGE_KEY, JSON.stringify(merged));
  }

  let activeCaseRestored = false;
  const existingActiveId = safeGet(storage, ACTIVE_CASE_ID_STORAGE_KEY)?.trim() ?? '';
  if (!existingActiveId) {
    const rawLegacyActive = safeGet(storage, LEGACY_ACTIVE_CASE_KEY)?.trim() ?? '';
    const legacyActiveId = rawLegacyActive.replace(/^"|"$/g, '');
    const defaultPinnedId = converted.find((c) => c.pinned)?.id ?? '';
    const candidateId =
      legacyActiveId && seenIds.has(legacyActiveId)
        ? legacyActiveId
        : defaultPinnedId && seenIds.has(defaultPinnedId)
          ? defaultPinnedId
          : '';
    if (candidateId) {
      safeSet(storage, ACTIVE_CASE_ID_STORAGE_KEY, candidateId);
      activeCaseRestored = true;
    }
  }

  return { casesAdded: toAppend.length, activeCaseRestored };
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
  const prefs = parseJson<Record<string, unknown>>(safeGet(storage, LEGACY_PREFERENCES_KEY));
  if (!prefs || typeof prefs !== 'object' || Array.isArray(prefs)) {
    return { channels: [], activeChannelId: '' };
  }

  const keysMapRaw = parseJson<Record<string, unknown>>(safeGet(storage, LEGACY_AI_KEYS_KEY));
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

function migrateLegacyAiConfig(storage: Storage): { aiProfilesAdded: number; aiConfigured: boolean } {
  const { channels, activeChannelId } = collectLegacyAiChannels(storage);
  if (channels.length === 0) {
    return { aiProfilesAdded: 0, aiConfigured: false };
  }

  const existingRaw = parseJson<unknown>(safeGet(storage, WEB_AI_STORAGE_KEYS.profiles));
  const existingProfiles: AiConfigProfile[] = Array.isArray(existingRaw)
    ? existingRaw.filter(
        (item): item is AiConfigProfile =>
          Boolean(item) &&
          typeof item === 'object' &&
          typeof (item as AiConfigProfile).id === 'string' &&
          typeof (item as AiConfigProfile).baseUrl === 'string',
      )
    : [];

  const seenIds = new Set(existingProfiles.map((p) => p.id));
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

  if (addedProfiles.length > 0) {
    safeSet(
      storage,
      WEB_AI_STORAGE_KEYS.profiles,
      JSON.stringify([...existingProfiles, ...addedProfiles]),
    );
  }

  let aiConfigured = false;
  const hasExistingBase = Boolean(safeGet(storage, WEB_AI_STORAGE_KEYS.baseUrl)?.trim());
  const hasExistingModel = Boolean(safeGet(storage, WEB_AI_STORAGE_KEYS.model)?.trim());
  if (!hasExistingBase && !hasExistingModel) {
    const activeMatch = activeChannelId
      ? channels.find((c) => c.id === activeChannelId && c.baseUrl && c.model)
      : undefined;
    const picked =
      activeMatch ??
      channels.find((c) => c.baseUrl && c.model && c.apiKey) ??
      channels.find((c) => c.baseUrl && c.model);
    if (picked) {
      safeSet(storage, WEB_AI_STORAGE_KEYS.baseUrl, picked.baseUrl);
      safeSet(storage, WEB_AI_STORAGE_KEYS.credentials, JSON.stringify({
        origin: getWebAiProviderOrigin(picked.baseUrl), apiKey: picked.apiKey,
      }));
      safeSet(storage, WEB_AI_STORAGE_KEYS.model, picked.model);
      safeSet(storage, WEB_AI_STORAGE_KEYS.activeProfileId, picked.id);
      safeSet(storage, WEB_AI_STORAGE_KEYS.mode, 'custom');
      safeSet(storage, WEB_AI_STORAGE_KEYS.enabled, 'true');
      aiConfigured = true;
    }
  }

  return { aiProfilesAdded: addedProfiles.length, aiConfigured };
}

/**
 * 在首屏渲染前同步将旧版时月东方（sydf.cc）用户的档案、选中命主与 AI 接口配置
 * 无损迁移至 V2（仅只读旧键，不删除旧数据）。
 */
export function migrateLegacySyncStorage(
  storage: Storage | undefined = typeof localStorage !== 'undefined' ? localStorage : undefined,
): LegacySyncMigrationResult {
  if (!storage || safeGet(storage, LEGACY_SYNC_MIGRATED_KEY) === '1') {
    return {
      skipped: true,
      casesAdded: 0,
      activeCaseRestored: false,
      aiProfilesAdded: 0,
      aiConfigured: false,
    };
  }

  const { casesAdded, activeCaseRestored } = migrateLegacyCases(storage);
  const { aiProfilesAdded, aiConfigured } = migrateLegacyAiConfig(storage);
  safeSet(storage, LEGACY_SYNC_MIGRATED_KEY, '1');

  return {
    skipped: false,
    casesAdded,
    activeCaseRestored,
    aiProfilesAdded,
    aiConfigured,
  };
}

function toIsoTimestamp(raw: unknown): string {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) {
    return new Date(raw).toISOString();
  }
  if (typeof raw === 'string' && raw.trim()) {
    const asNum = Number(raw);
    if (Number.isFinite(asNum) && asNum > 0) {
      return new Date(asNum).toISOString();
    }
    const parsed = Date.parse(raw);
    if (Number.isFinite(parsed)) {
      return new Date(parsed).toISOString();
    }
  }
  return new Date().toISOString();
}

function extractLegacySummaryTitle(result: Record<string, unknown> | undefined): string | undefined {
  if (!result) return undefined;
  const directCandidates = [
    result.originalName,
    result.title,
    result.patternName,
    result.summary,
  ];
  for (const cand of directCandidates) {
    if (typeof cand === 'string' && cand.trim()) {
      const firstLine = cand.trim().split('\n')[0]?.trim() ?? '';
      if (firstLine) return firstLine.slice(0, 60);
    }
  }
  if (result.mainHexagram && typeof result.mainHexagram === 'object') {
    const name = (result.mainHexagram as { name?: unknown }).name;
    if (typeof name === 'string' && name.trim()) return name.trim();
  }
  return undefined;
}

function extractLegacyYear(result: Record<string, unknown> | undefined, isoTime: string): number {
  const candidates = [result?.year, result?.targetYear];
  for (const raw of candidates) {
    const num = Number(raw);
    if (Number.isInteger(num) && num >= 1 && num <= 9999) return num;
  }
  if (result?.ganzhi && typeof result.ganzhi === 'object') {
    const gYear = Number((result.ganzhi as { yearNum?: unknown }).yearNum);
    if (Number.isInteger(gYear) && gYear >= 1 && gYear <= 9999) return gYear;
  }
  const parsed = new Date(isoTime);
  return Number.isNaN(parsed.getTime()) ? new Date().getFullYear() : parsed.getFullYear();
}

function buildLegacyInputJson(
  kind: string,
  question: string,
  divinationTime: string,
  result: Record<string, unknown> | undefined,
): Record<string, unknown> {
  switch (kind) {
    case 'liuyao': {
      const rawYao = Array.isArray(result?.yaoArray)
        ? result.yaoArray.map(Number).filter((n) => n === 6 || n === 7 || n === 8 || n === 9)
        : [];
      if (rawYao.length === 6) {
        return {
          question,
          divinationTime,
          liuyao: { method: 'manual', yaos: rawYao },
        };
      }
      return {
        question,
        divinationTime,
        liuyao: { method: 'time' },
      };
    }

    case 'ssgw': {
      const lotNum = Number(result?.number);
      if (Number.isInteger(lotNum) && lotNum >= 1 && lotNum <= 92) {
        return { question, ssgw: { method: 'manual', number: lotNum } };
      }
      return { question, ssgw: {} };
    }

    case 'meihua':
      return { question, divinationTime, meihua: { method: 'time' } };

    case 'qimen': {
      const rawScope = typeof result?.scope === 'string' ? result.scope : '';
      const scope = ['hour', 'day', 'month', 'year'].includes(rawScope) ? rawScope : 'hour';
      const layout = result?.layout === 'feipan' ? '飞盘' : '转盘';
      return {
        question,
        divinationTime,
        qimen: { method: layout, scope },
      };
    }

    case 'liuren':
      return { question, divinationTime, liuren: {} };

    case 'xiaoliuren':
      return { question, divinationTime, xiaoliuren: { rule: 'common' } };

    case 'jinkoujue':
      return { question, divinationTime, jinkoujue: { method: 'time' } };

    case 'taiyi':
      return { question, taiyi: { scope: 'hour', date: divinationTime } };

    case 'wuyun-liuqi':
      return { question, wuyun: { year: extractLegacyYear(result, divinationTime) } };

    case 'huangji-jingshi':
      return { question, huangji: { mode: 'datetime', date: divinationTime } };

    case 'almanac':
      return { question, divinationTime, almanac: {} };

    default:
      return { question, divinationTime };
  }
}

function convertLegacyHistoryEntry(item: unknown): DivinationRecord | null {
  if (!item || typeof item !== 'object' || Array.isArray(item)) return null;
  const obj = item as Record<string, unknown>;
  const id = typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim() : '';
  const kind = typeof obj.kind === 'string' ? obj.kind.trim() : '';
  if (!id || !SUPPORTED_LEGACY_HISTORY_KINDS.has(kind)) return null;

  const isoTime = toIsoTimestamp(obj.createdAt);
  const methodLabel =
    (typeof obj.methodLabel === 'string' && obj.methodLabel.trim()) ||
    (methodLabels as Record<string, string>)[kind] ||
    kind;
  const question = (typeof obj.question === 'string' && obj.question.trim()) || `${methodLabel}排盘`;
  const resultObj =
    obj.result && typeof obj.result === 'object' && !Array.isArray(obj.result)
      ? (obj.result as Record<string, unknown>)
      : undefined;
  const summaryTitle = extractLegacySummaryTitle(resultObj);
  const payload = buildLegacyInputJson(kind, question, isoTime, resultObj);

  return {
    id,
    type: 'divination',
    method: kind,
    methodLabel,
    question,
    ...(summaryTitle ? { summaryTitle } : {}),
    ...(typeof obj.caseId === 'string' && obj.caseId.trim() ? { caseId: obj.caseId.trim() } : {}),
    inputJson: JSON.stringify(payload),
    createdAt: isoTime,
    updatedAt: isoTime,
  };
}

/**
 * 异步将旧版时月东方（shiyue-history / sydf-history / guangxing-history）占卜记录
 * 转换为 V2 可重算参数后写入 IndexedDB（不修改原旧键，支持回滚）。
 */
export async function migrateLegacyHistoryToDb(
  storage: Storage | undefined = typeof localStorage !== 'undefined' ? localStorage : undefined,
): Promise<{ skipped: boolean; historyAdded: number }> {
  if (!storage || safeGet(storage, LEGACY_HISTORY_MIGRATED_KEY) === '1') {
    return { skipped: true, historyAdded: 0 };
  }

  let rawEntries: unknown[] = [];
  for (const key of LEGACY_HISTORY_KEYS) {
    const parsed = parseJson<unknown>(safeGet(storage, key));
    if (Array.isArray(parsed) && parsed.length > 0) {
      rawEntries = parsed;
      break;
    }
  }

  const converted = rawEntries
    .map(convertLegacyHistoryEntry)
    .filter((item): item is DivinationRecord => item !== null);

  const result = await importDivinationRecords(converted, storage);
  if (!result.failed) safeSet(storage, LEGACY_HISTORY_MIGRATED_KEY, '1');

  return { skipped: false, historyAdded: result.added };
}
