import aiProviderPresets from './ai-provider-presets.json';
import { applyStorageChanges, onStorageChange, requireBrowserStorage, setStorageValue, storageChanges } from './browser-storage';
import { BUILTIN_AI_BASE_URL, builtinAiTokenHeaders, type AiConfig } from '../lib/ai-config';
import { warnDev } from '../lib/dev-log';

export type AiProviderPreset = { id: string; label: string; baseUrl: string; modelHint: string };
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
export type AiStorageWrite = readonly [key: string, value: string | null];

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

export function readAiValues(): Pick<Storage, 'getItem'> {
  const storage = requireBrowserStorage();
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

export function readAiSetting(key: keyof typeof WEB_AI_STORAGE_KEYS): string | null {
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
      try {
        const credentials = JSON.parse(stored) as { origin?: string; apiKey?: string } | null;
        if (credentials?.origin === origin && typeof credentials.apiKey === 'string') apiKey = credentials.apiKey;
      } catch {
        warnDev('web-ai', '本地 AI 凭证 JSON 已损坏，已忽略旧密钥');
      }
    }
    return { baseUrl, apiKey, model: storage.getItem(WEB_AI_STORAGE_KEYS.model) ?? '' };
  } catch {
    return { baseUrl: '', apiKey: '', model: '' };
  }
}

export const AI_STORAGE_ERROR = 'AI 配置未保存，请检查浏览器存储空间或权限。';

export function commitWebAiValues(prepare: (storage: Storage) => readonly AiStorageWrite[], notify = true): boolean {
  try {
    const storage = requireBrowserStorage();
    // A pending transaction publishes its previous values until the final commit.
    const { value: pending, corrupted } = readPendingAiWrite(storage);
    if (corrupted) {
      storage.removeItem(WEB_AI_PENDING_WRITE_KEY);
    } else if (pending) {
      const age = Date.now() - pending.startedAt;
      if (age >= 0 && age < AI_PENDING_TIMEOUT_MS) return false;
      for (let i = pending.previous.length - 1; i >= 0; i--) {
        const [key, previous] = pending.previous[i]!;
        if (storage.getItem(key) !== previous) setStorageValue(storage, key, previous);
      }
      storage.removeItem(WEB_AI_PENDING_WRITE_KEY);
    }
    const changes = storageChanges(storage, [...new Map(prepare(storage))]);
    const previousBytes = changes.reduce((sum, { previous }) => sum + (previous?.length ?? 0), 0);
    const nextBytes = changes.reduce((sum, { value }) => sum + (value?.length ?? 0), 0);
    const isShrinking = changes.every(({ value }) => value === null) || nextBytes <= previousBytes;
    let journal = changes.length > 1;
    if (journal) {
      const pendingTx: PendingAiWrite = { startedAt: Date.now(), previous: changes.map(({ key, previous }) => [key, previous]) };
      try {
        storage.setItem(WEB_AI_PENDING_WRITE_KEY, JSON.stringify(pendingTx));
      } catch (journalError) {
        if (!isShrinking) throw journalError;
        // 满配额下删减/清空 AI 配置时跳过写日志，避免陷入无法释放空间的死锁。
        journal = false;
      }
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

export function clearWebAiValues(): AiStorageWrite[] {
  const keys = WEB_AI_STORAGE_KEYS;
  return [[keys.baseUrl, null], [keys.apiKey, null], [keys.credentials, null], [keys.model, null],
    [keys.activeProfileId, null], [keys.enabled, null], [keys.mode, 'custom']];
}

export function configWrites(patch: Partial<AiConfig>, storage: Storage): AiStorageWrite[] {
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
