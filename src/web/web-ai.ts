import aiProviderPresets from './ai-provider-presets.json';
import { applyStorageChanges, onStorageChange, optionalString, setStorageValue, storageChanges } from './browser-storage';
import { BUILTIN_AI_BASE_URL, builtinAiTokenHeaders, listModels, type AiConfig } from '../ai';
import { warnDev } from '../lib/dev-log';
import { createClientId } from '../lib/client-id';

const MAX_WEB_AI_PROFILES = 12;
export class WebAiProfileLimitError extends Error {
  constructor() {
    super(`最多可保存 ${MAX_WEB_AI_PROFILES} 个 AI 方案，请先删除一个方案再新建。`);
  }
}

export type AiProviderPreset = { id: string; label: string; baseUrl: string; modelHint: string };
export interface AiConfigProfile extends Required<Pick<AiConfig, 'baseUrl' | 'apiKey' | 'model'>> {
  id: string;
  name: string;
  updatedAt: string;
}
export interface AiConnectionDiagnosis {
  ok: boolean;
  latencyMs: number;
  modelsCount?: number;
  modelFound?: boolean;
  message: string;
  hint?: string;
}

export const AI_PROVIDER_PRESETS: readonly AiProviderPreset[] = aiProviderPresets.providers;

export const WEB_AI_STORAGE_KEYS = {
  enabled: 'mingyu.v2.ai.webEnabled',
  mode: 'mingyu.v2.ai.mode',
  builtinToken: 'mingyu.v2.ai.builtinToken',
  baseUrl: 'mingyu.v2.ai.baseUrl',
  apiKey: 'mingyu.v2.ai.apiKey',
  credentials: 'mingyu.v2.ai.credentials',
  model: 'mingyu.v2.ai.model',
  profiles: 'mingyu.v2.ai.profiles',
  activeProfileId: 'mingyu.v2.ai.activeProfileId',
} as const;

const WEB_AI_PENDING_WRITE_KEY = 'mingyu.v2.ai.pendingWrite';
type AiStorageWrite = readonly [key: string, value: string | null];

const AI_PENDING_TIMEOUT_MS = 5000;
type PendingAiWrite = { startedAt: number; previous: AiStorageWrite[] };

function isPendingAiWrite(value: unknown): value is PendingAiWrite {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const candidate = value as Partial<PendingAiWrite>;
  return typeof candidate.startedAt === 'number' && Number.isFinite(candidate.startedAt)
    && Array.isArray(candidate.previous)
    && candidate.previous.every((item) => Array.isArray(item) && item.length === 2
      && typeof item[0] === 'string' && (item[1] === null || typeof item[1] === 'string'));
}

function readPendingAiWrite(storage: Storage): { value: PendingAiWrite | null; corrupted: boolean } {
  const pending = storage.getItem(WEB_AI_PENDING_WRITE_KEY);
  if (pending === null) return { value: null, corrupted: false };
  try {
    const parsed: unknown = JSON.parse(pending);
    return isPendingAiWrite(parsed) ? { value: parsed, corrupted: false } : { value: null, corrupted: true };
  } catch {
    return { value: null, corrupted: true };
  }
}

function readAiValues(): Pick<Storage, 'getItem'> {
  const storage = window.localStorage;
  const previous = new Map(readPendingAiWrite(storage).value?.previous);
  return { getItem: (key) => previous.has(key) ? previous.get(key)! : storage.getItem(key) };
}

function parseProviderUrl(baseUrl: string): URL {
  let url: URL;
  try {
    url = new URL(baseUrl.trim());
  } catch {
    throw new Error('请填写有效的模型接口地址。');
  }
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
    throw new Error('接口须为不含账号、查询参数或片段的 HTTP(S) 地址。');
  }
  if (url.protocol === 'http:' && url.hostname !== 'localhost' && url.hostname !== '127.0.0.1') {
    throw new Error('模型接口请使用 HTTPS。HTTP 仅支持 localhost 或 127.0.0.1。');
  }
  return url;
}

export function normalizeWebAiDraft(config: AiConfig): AiConfig {
  const url = parseProviderUrl(config.baseUrl);
  const apiKey = config.apiKey?.trim() ?? '';
  if (/\s/.test(apiKey)) throw new Error('模型密钥不能包含空白字符。');
  return { baseUrl: url.href.replace(/\/+$/, ''), apiKey, model: config.model.trim() };
}

export function getWebAiProviderOrigin(baseUrl: string): string | null {
  try {
    return parseProviderUrl(baseUrl).origin;
  } catch {
    return null;
  }
}

export function changeWebAiDraftBaseUrl(draft: AiConfig, baseUrl: string): AiConfig {
  const origin = getWebAiProviderOrigin(baseUrl);
  return origin && origin === getWebAiProviderOrigin(draft.baseUrl)
    ? { ...draft, baseUrl }
    : { baseUrl, apiKey: '', model: '' };
}

export type WebAiMode = 'custom' | 'builtin';

function readAiSetting(key: keyof typeof WEB_AI_STORAGE_KEYS): string | null {
  try {
    return readAiValues().getItem(WEB_AI_STORAGE_KEYS[key]);
  } catch {
    return null;
  }
}

export const getWebAiMode = (): WebAiMode => readAiSetting('mode') === 'builtin' ? 'builtin' : 'custom';

export function isWebAiStorageChange(key: string | null): boolean {
  return key === null || key === WEB_AI_PENDING_WRITE_KEY ||
    Object.values(WEB_AI_STORAGE_KEYS).some((storedKey) => key === storedKey);
}

export class WebAiModeChangedError extends Error {
  constructor() {
    super('AI 模式已在其他页面切换，请确认当前设置后重试。');
  }
}

export function requireCurrentWebAiMode(mode: WebAiMode): void {
  if (mode !== getWebAiMode()) throw new WebAiModeChangedError();
}

export function requireCurrentWebAiModeForConfig(config: Pick<AiConfig, 'baseUrl'>): void {
  requireCurrentWebAiMode(config.baseUrl.trim() === BUILTIN_AI_BASE_URL ? 'builtin' : 'custom');
}

export function setWebAiMode(mode: WebAiMode, enabled?: boolean): boolean {
  return commitWebAiValues(() => [
    [WEB_AI_STORAGE_KEYS.mode, mode],
    ...(enabled === undefined ? [] : [[WEB_AI_STORAGE_KEYS.enabled, String(enabled)] as const]),
  ]);
}

export const readBuiltinAiToken = () => readAiSetting('builtinToken') ?? '';

export function setBuiltinAiToken(value: string): boolean {
  const token = builtinAiTokenHeaders(value)['x-mingyu-ai-token'];
  return commitWebAiValues(() => [[WEB_AI_STORAGE_KEYS.builtinToken, token ?? null]]);
}

export interface BuiltinAiStatus {
  builtinEnabled: boolean;
  model?: string;
  tokenRequired?: boolean;
  reason?: string;
}

let cachedBuiltinAiModel: string | undefined;

export function getCachedBuiltinAiModel(): string | undefined {
  return cachedBuiltinAiModel;
}

export function formatWebAiModelLabel(
  config: Pick<AiConfig, 'baseUrl' | 'model'>,
  builtinModel?: string,
): string {
  const raw = config.model.trim();
  if (config.baseUrl.trim() === BUILTIN_AI_BASE_URL || raw === 'builtin') {
    return builtinModel?.trim() || cachedBuiltinAiModel || '站内模型';
  }
  return raw || 'AI 解读';
}

export async function fetchBuiltinAiStatus(
  fetcher: typeof fetch = fetch,
  token = readBuiltinAiToken(),
  signal?: AbortSignal,
): Promise<BuiltinAiStatus> {
  try {
    const res = await fetcher('/api/ai/status', {
      cache: 'no-store', credentials: 'same-origin', redirect: 'error', headers: builtinAiTokenHeaders(token), signal,
    });
    if (!res.ok && res.status !== 401) return { builtinEnabled: false };
    const data = (await res.json()) as { builtinEnabled?: unknown; available?: unknown; model?: unknown; tokenRequired?: unknown; reason?: unknown };
    const model = optionalString(data.model)?.trim();
    const available = res.ok && (data.available ?? data.builtinEnabled) === true;
    cachedBuiltinAiModel = available && model ? model : undefined;
    return {
      builtinEnabled: available,
      ...(available && model && { model }),
      ...(data.tokenRequired === true ? { tokenRequired: true } : {}),
      ...(typeof data.reason === 'string' ? { reason: data.reason } : {}),
    };
  } catch {
    return { builtinEnabled: false };
  }
}

export function isWebAiEnabled(): boolean {
  try {
    const raw = readAiValues().getItem(WEB_AI_STORAGE_KEYS.enabled);
    if (raw === 'false') return false;
    if (raw === 'true') return true;
    return isWebAiConfigured();
  } catch {
    return false;
  }
}

export function isWebAiConfigured(cfg: AiConfig = readWebAiConfig()): boolean {
  return getWebAiMode() === 'builtin' || hasCustomProvider(cfg);
}

export function isChatAgentConfigured(cfg: AiConfig = readWebAiConfig()): boolean {
  return cfg.baseUrl.trim() !== BUILTIN_AI_BASE_URL && hasCustomProvider(cfg);
}
const hasCustomProvider = (cfg: AiConfig) => Boolean(getWebAiProviderOrigin(cfg.baseUrl) && cfg.model.trim());

export const isChatAgentActive = () => isWebAiEnabled() && isChatAgentConfigured();

export const isBuiltinWebAiActive = (): boolean => isWebAiEnabled() && getWebAiMode() === 'builtin';

export const WEB_AI_CHANGED_EVENT = 'mingyu:web-ai-changed';

export function notifyWebAiChanged() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(WEB_AI_CHANGED_EVENT));
  }
}

export function subscribeWebAiConfig(
  listener: () => void,
  options?: { syncCrossTab?: boolean },
): () => void {
  return onStorageChange(
    options?.syncCrossTab === false ? false : isWebAiStorageChange,
    [WEB_AI_CHANGED_EVENT],
    listener,
  );
}

export const setWebAiEnabled = (enabled: boolean) => commitWebAiValues(() => [[WEB_AI_STORAGE_KEYS.enabled, String(enabled)]]);

export function readWebAiConfig(): AiConfig {
  if (getWebAiMode() !== 'builtin') return readCustomWebAiConfig();
  return resolveWebAiRequestConfig({ baseUrl: BUILTIN_AI_BASE_URL, apiKey: '', model: 'builtin' });
}

export function resolveWebAiRequestConfig(config: Pick<AiConfig, 'baseUrl' | 'apiKey' | 'model'>): AiConfig {
  if (config.baseUrl.trim() !== BUILTIN_AI_BASE_URL) return config;
  const builtinToken = readBuiltinAiToken();
  return { ...config, ...(builtinToken ? { builtinToken } : {}) };
}

export function readCustomWebAiConfig(): AiConfig {
  try {
    const storage = readAiValues();
    const baseUrl = storage.getItem(WEB_AI_STORAGE_KEYS.baseUrl) ?? '';
    const origin = getWebAiProviderOrigin(baseUrl);
    const stored = storage.getItem(WEB_AI_STORAGE_KEYS.credentials);
    let apiKey = '';
    if (origin && stored === null) {
      apiKey = storage.getItem(WEB_AI_STORAGE_KEYS.apiKey) ?? '';
    } else if (origin && stored) {
      const credentials = JSON.parse(stored) as { origin?: string; apiKey?: string } | null;
      if (credentials?.origin === origin && typeof credentials.apiKey === 'string') apiKey = credentials.apiKey;
    }
    return { baseUrl, apiKey, model: storage.getItem(WEB_AI_STORAGE_KEYS.model) ?? '' };
  } catch {
    return { baseUrl: '', apiKey: '', model: '' };
  }
}

const AI_STORAGE_ERROR = 'AI 配置未保存，请检查浏览器存储空间或权限。';

function commitWebAiValues(prepare: (storage: Storage) => readonly AiStorageWrite[], notify = true): boolean {
  try {
    const storage = window.localStorage;
    // A pending transaction publishes its previous values until the final commit.
    const { value: pending, corrupted } = readPendingAiWrite(storage);
    if (corrupted) {
      storage.removeItem(WEB_AI_PENDING_WRITE_KEY);
    } else if (pending) {
      if (Date.now() - pending.startedAt < AI_PENDING_TIMEOUT_MS) return false;
      for (const [key, previous] of pending.previous) {
        if (storage.getItem(key) !== previous) setStorageValue(storage, key, previous);
      }
      storage.removeItem(WEB_AI_PENDING_WRITE_KEY);
    }
    const changes = storageChanges(storage, [...new Map(prepare(storage))]);
    const journal = changes.length > 1;
    if (journal) {
      const pending: PendingAiWrite = { startedAt: Date.now(), previous: changes.map(({ key, previous }) => [key, previous]) };
      storage.setItem(WEB_AI_PENDING_WRITE_KEY, JSON.stringify(pending));
    }
    applyStorageChanges(storage, changes, (errors, cause) => {
      warnDev('web-ai', '写入 AI 配置失败，正在尝试恢复原设置', cause instanceof Error ? cause.name : undefined);
      for (const error of errors) {
        warnDev('web-ai', '恢复原 AI 配置失败，保留待恢复的事务', error instanceof Error ? error.name : undefined);
      }
      if (journal && !errors.length) storage.removeItem(WEB_AI_PENDING_WRITE_KEY);
      throw cause;
    }, journal ? () => storage.removeItem(WEB_AI_PENDING_WRITE_KEY) : undefined);
  } catch (error) {
    warnDev('web-ai', '无法提交 AI 配置', error instanceof Error ? error.name : undefined);
    return false;
  }
  if (notify) notifyWebAiChanged();
  return true;
}

function clearWebAiValues(): AiStorageWrite[] {
  const keys = WEB_AI_STORAGE_KEYS;
  return [[keys.baseUrl, null], [keys.apiKey, null], [keys.credentials, null], [keys.model, null],
    [keys.activeProfileId, null], [keys.enabled, null], [keys.mode, 'custom']];
}

export function clearWebAiConfig() {
  cachedBuiltinAiModel = undefined;
  return commitWebAiValues(() => [...clearWebAiValues(), [WEB_AI_STORAGE_KEYS.builtinToken, null]]);
}

function configWrites(patch: Partial<AiConfig>, storage: Storage): AiStorageWrite[] {
  const keys = WEB_AI_STORAGE_KEYS;
  const previousUrl = storage.getItem(keys.baseUrl) ?? '';
  const origin = getWebAiProviderOrigin(patch.baseUrl ?? previousUrl);
  const changes: AiStorageWrite[] = [];
  if (patch.baseUrl !== undefined) {
    if (!origin || getWebAiProviderOrigin(previousUrl) !== origin) {
      changes.push([keys.apiKey, null], [keys.credentials, null], [keys.model, null]);
    }
    changes.push([keys.baseUrl, patch.baseUrl]);
  }
  if (patch.apiKey !== undefined && origin) {
    changes.push([keys.credentials, JSON.stringify({ origin, apiKey: patch.apiKey })], [keys.apiKey, null]);
  }
  if (patch.model !== undefined) changes.push([keys.model, patch.model]);
  return changes;
}

export const writeWebAiConfig = (patch: Partial<AiConfig>) => commitWebAiValues((storage) => configWrites(patch, storage));

function inferProfileName(baseUrl: string, model: string): string {
  const cleanUrl = baseUrl.trim().replace(/\/+$/, '');
  const preset = AI_PROVIDER_PRESETS.find((p) => p.baseUrl === cleanUrl);
  const cleanModel = model.trim();
  const label = [preset?.label, cleanModel].filter(Boolean).join(' · ');
  if (label) return label;
  try {
    const host = new URL(cleanUrl).hostname;
    if (host) return host;
  } catch {}
  return '默认配置';
}

function profileWrites(profiles: AiConfigProfile[], activeId: string | null): AiStorageWrite[] {
  return [[WEB_AI_STORAGE_KEYS.profiles, JSON.stringify(profiles)], [WEB_AI_STORAGE_KEYS.activeProfileId, activeId]];
}

function commitWebAiProfile(profiles: AiConfigProfile[], active: AiConfigProfile): void {
  if (!commitWebAiValues((storage) => [
    ...configWrites({ ...active, apiKey: active.apiKey ?? '' }, storage),
    ...profileWrites(profiles, active.id),
    [WEB_AI_STORAGE_KEYS.mode, 'custom'],
    [WEB_AI_STORAGE_KEYS.enabled, 'true'],
  ])) throw new Error(AI_STORAGE_ERROR);
}

export function loadWebAiProfiles(seedCurrentConfig = true): AiConfigProfile[] {
  try {
    const raw = readAiValues().getItem(WEB_AI_STORAGE_KEYS.profiles);
    const parsed: unknown = raw && JSON.parse(raw);
    if (Array.isArray(parsed)) return parsed.filter((item): item is AiConfigProfile =>
      typeof item?.id === 'string' && typeof item.baseUrl === 'string' && typeof item.model === 'string');

    const current = readCustomWebAiConfig();
    if (!getWebAiProviderOrigin(current.baseUrl)) return [];
    const seeded: AiConfigProfile = {
      ...current, id: 'default', name: inferProfileName(current.baseUrl, current.model),
      apiKey: current.apiKey ?? '', updatedAt: new Date().toISOString(),
    };
    if (seedCurrentConfig) commitWebAiValues(() => profileWrites([seeded], seeded.id), false);
    return [seeded];
  } catch {
    return [];
  }
}

export const getActiveWebAiProfileId = () => readAiSetting('activeProfileId') || null;

export function saveWebAiProfile(input: AiConfig & { id?: string; name?: string }): AiConfigProfile {
  const profiles = loadWebAiProfiles(false);
  const { baseUrl, model, apiKey = '' } = normalizeWebAiDraft(input);
  const id = input.id?.trim() || createClientId('prof');
  const index = profiles.findIndex((profile) => profile.id === id);
  if (index < 0 && profiles.length >= MAX_WEB_AI_PROFILES) throw new WebAiProfileLimitError();
  const name = input.name?.trim() || profiles[index]?.name || inferProfileName(baseUrl, model);
  const profile = { id, name, baseUrl, apiKey, model, updatedAt: new Date().toISOString() };
  profiles.splice(index < 0 ? profiles.length : index, index < 0 ? 0 : 1, profile);
  commitWebAiProfile(profiles, profile);
  return profile;
}

export function activateWebAiProfile(id: string): AiConfigProfile | null {
  const profiles = loadWebAiProfiles(false);
  const hit = profiles.find((p) => p.id === id);
  if (!hit) return null;
  commitWebAiProfile(profiles, hit);
  return hit;
}

export function deleteWebAiProfile(id: string): AiConfigProfile[] {
  const profiles = loadWebAiProfiles(false).filter((p) => p.id !== id);
  const currentActive = getActiveWebAiProfileId();
  const deletingActive = currentActive === id;
  const next = deletingActive ? profiles[0] : undefined;
  const nextActive = deletingActive ? next?.id ?? null : currentActive;
  if (!commitWebAiValues((storage) => [
    ...profileWrites(profiles, nextActive),
    ...(deletingActive ? (next ? configWrites(next, storage) : clearWebAiValues()) : []),
  ])) throw new Error(AI_STORAGE_ERROR);
  return profiles;
}

const HTTP_DIAGNOSES: ReadonlyArray<readonly [status: string, diagnosis: Pick<AiConnectionDiagnosis, 'message' | 'hint'>]> = [
  ['401', {
    message: '密钥认证未通过（401）：API 密钥无效或已失效。',
    hint: '请核对密钥是否复制完整（前后不能有空格），或在服务商后台重新生成密钥。',
  }],
  ['402', { message: '账户余额不足（402）：请前往对应服务商后台充值或切换有额度的密钥。' }],
  ['403', { message: '无访问权限（403）：密钥可能缺少模型调用权限，或当前地区受限。' }],
  ['404', { message: '接口路径不存在（404）：请检查地址末尾是否漏写了 /v1。' }],
  ['429', { message: '请求频率超限或配额已用尽（429）：请稍等片刻或更换密钥/模型。' }],
];

const CONNECTION_DIAGNOSES = [
  {
    matches: (error: unknown) => error instanceof Error && error.name === 'TimeoutError',
    message: '连接超时（超过 12 秒无响应）。',
    hint: '请检查当前网络、代理设置，或确认该服务商地址是否可从本机访问。',
  },
  {
    matches: (_error: unknown, message: string) => /failed to fetch|load failed|networkerror/i.test(message),
    message: '浏览器无法直连该接口（跨域限制或网络不可达）。',
    hint: '请换用支持浏览器直连的服务商/中转站，或直接用结果页「复制提示词」免配置粘贴给任意 AI。',
  },
];

export async function diagnoseWebAiConnection(
  cfg: Pick<AiConfig, 'baseUrl' | 'apiKey' | 'model'>,
  fetchImpl: typeof fetch = fetch,
  signal?: AbortSignal,
): Promise<AiConnectionDiagnosis> {
  let draft: AiConfig;
  try {
    draft = normalizeWebAiDraft(cfg);
  } catch (err) {
    return { ok: false, latencyMs: 0, message: (err as Error).message };
  }
  const { model } = draft;
  const startedAt = Date.now();
  const latency = () => Math.max(1, Date.now() - startedAt);
  try {
    const models = await listModels(draft, fetchImpl, signal);
    const latencyMs = latency();
    const modelsCount = models.length;
    const measured = `耗时 ${latencyMs}ms`;
    const base = { ok: true, latencyMs, modelsCount };
    if (modelsCount && model) {
      const modelFound = models.includes(model);
      return {
        ...base, modelFound,
        ...(modelFound
          ? { message: `连通正常（${measured}，发现 ${modelsCount} 个可用模型，已确认包含「${model}」）` }
          : {
              message: `接口已连通（${measured}，共 ${modelsCount} 个模型），但列表里未显式出现「${model}」`,
              hint: '部分中转站会隐藏或别名映射模型名；如果确认名称无误，直接保存使用即可。',
            }),
      };
    }
    return { ...base, message: `接口已连通（${measured}${modelsCount ? `，返回 ${modelsCount} 个模型` : ''}）` };
  } catch (err) {
    const failure = { ok: false, latencyMs: latency() };
    const raw = err instanceof Error ? err.message : '';
    const diagnosed = CONNECTION_DIAGNOSES.find(({ matches }) => matches(err, raw));
    if (diagnosed) return { ...failure, message: diagnosed.message, hint: diagnosed.hint };
    const knownStatus = HTTP_DIAGNOSES.find(([status]) => raw.includes(status));
    return { ...failure, ...(knownStatus?.[1] ?? { message: raw || '连接检测失败，请检查接口地址、密钥与网络。' }) };
  }
}
