import { BUILTIN_AI_BASE_URL, listModels, type AiConfig } from './ai';

export interface AiProviderPreset {
  id: string;
  label: string;
  baseUrl: string;
  modelHint: string;
}

export interface AiConfigProfile {
  id: string;
  name: string;
  baseUrl: string;
  apiKey: string;
  model: string;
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

export const AI_PROVIDER_PRESETS: readonly AiProviderPreset[] = [
  { id: 'deepseek', label: 'DeepSeek', baseUrl: 'https://api.deepseek.com/v1', modelHint: '例如 deepseek-flash' },
  { id: 'openai', label: 'OpenAI', baseUrl: 'https://api.openai.com/v1', modelHint: '例如 gpt-4o-mini' },
  { id: 'qwen', label: '通义千问', baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1', modelHint: '例如 qwen-plus' },
  { id: 'moonshot', label: 'Moonshot', baseUrl: 'https://api.moonshot.cn/v1', modelHint: '例如 moonshot-v1-8k' },
  { id: 'zhipu', label: '智谱 GLM', baseUrl: 'https://open.bigmodel.cn/api/paas/v4', modelHint: '例如 glm-4-flash' },
  { id: 'ollama', label: '本地 Ollama', baseUrl: 'http://localhost:11434/v1', modelHint: '例如 qwen2.5' },
];

export const WEB_AI_STORAGE_KEYS = {
  enabled: 'mingyu.v2.ai.webEnabled',
  mode: 'mingyu.v2.ai.mode',
  baseUrl: 'mingyu.v2.ai.baseUrl',
  apiKey: 'mingyu.v2.ai.apiKey',
  credentials: 'mingyu.v2.ai.credentials',
  model: 'mingyu.v2.ai.model',
  profiles: 'mingyu.v2.ai.profiles',
  activeProfileId: 'mingyu.v2.ai.activeProfileId',
} as const;

export function normalizeWebAiDraft(config: AiConfig): AiConfig {
  let url: URL;
  try {
    url = new URL(config.baseUrl.trim());
  } catch {
    throw new Error('请填写有效的模型接口地址。');
  }
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
    throw new Error('接口须为不含账号、查询参数或片段的 HTTP(S) 地址。');
  }
  if (url.protocol === 'http:' && url.hostname !== 'localhost' && url.hostname !== '127.0.0.1') {
    throw new Error('模型接口请使用 HTTPS。HTTP 仅支持 localhost 或 127.0.0.1。');
  }
  const apiKey = config.apiKey?.trim() ?? '';
  if (/\s/.test(apiKey)) throw new Error('模型密钥不能包含空白字符。');
  return { baseUrl: url.href.replace(/\/+$/, ''), apiKey, model: config.model.trim() };
}

export function getWebAiProviderOrigin(baseUrl: string): string | null {
  try {
    return new URL(normalizeWebAiDraft({ baseUrl, model: '' }).baseUrl).origin;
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

export function getWebAiMode(): WebAiMode {
  try {
    return window.localStorage.getItem(WEB_AI_STORAGE_KEYS.mode) === 'builtin' ? 'builtin' : 'custom';
  } catch {
    return 'custom';
  }
}

export function setWebAiMode(mode: WebAiMode): void {
  try {
    window.localStorage.setItem(WEB_AI_STORAGE_KEYS.mode, mode);
  } catch {}
  notifyWebAiChanged();
}

export async function fetchBuiltinAiStatus(
  fetcher: typeof fetch = fetch,
): Promise<{ builtinEnabled: boolean; model?: string }> {
  try {
    const res = await fetcher('/api/ai/status', { cache: 'no-store' });
    if (!res.ok) return { builtinEnabled: false };
    const data = (await res.json()) as { builtinEnabled?: unknown; available?: unknown; model?: unknown };
    return {
      builtinEnabled: (data.available ?? data.builtinEnabled) === true,
      ...((data.available ?? data.builtinEnabled) === true && typeof data.model === 'string' && data.model.trim() ? { model: data.model.trim() } : {}),
    };
  } catch {
    return { builtinEnabled: false };
  }
}

export function isWebAiEnabled(): boolean {
  try {
    const raw = window.localStorage.getItem(WEB_AI_STORAGE_KEYS.enabled);
    if (raw === 'false') return false;
    if (raw === 'true') return true;
    return isWebAiConfigured();
  } catch {
    return false;
  }
}

export function isWebAiConfigured(cfg: AiConfig = readWebAiConfig()): boolean {
  if (getWebAiMode() === 'builtin') return true;
  return Boolean(getWebAiProviderOrigin(cfg.baseUrl) && cfg.model.trim());
}

export function isChatAgentConfigured(cfg: AiConfig = readWebAiConfig()): boolean {
  if (cfg.baseUrl.trim() === BUILTIN_AI_BASE_URL) return false;
  return Boolean(getWebAiProviderOrigin(cfg.baseUrl) && cfg.model.trim());
}

export function isChatAgentActive(): boolean {
  return isWebAiEnabled() && isChatAgentConfigured();
}

export function notifyWebAiChanged() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event('mingyu:web-ai-changed'));
  }
}

export function setWebAiEnabled(enabled: boolean): void {
  try {
    window.localStorage.setItem(WEB_AI_STORAGE_KEYS.enabled, enabled ? 'true' : 'false');
  } catch {}
  notifyWebAiChanged();
}

export function readWebAiConfig(): AiConfig {
  return getWebAiMode() === 'builtin'
    ? { baseUrl: BUILTIN_AI_BASE_URL, apiKey: '', model: 'builtin' }
    : readCustomWebAiConfig();
}

export function readCustomWebAiConfig(): AiConfig {
  try {
    const baseUrl = window.localStorage.getItem(WEB_AI_STORAGE_KEYS.baseUrl) ?? '';
    const origin = getWebAiProviderOrigin(baseUrl);
    const stored = window.localStorage.getItem(WEB_AI_STORAGE_KEYS.credentials);
    let apiKey = '';
    if (origin && stored === null) {
      apiKey = window.localStorage.getItem(WEB_AI_STORAGE_KEYS.apiKey) ?? '';
    } else if (origin && stored) {
      const credentials = JSON.parse(stored) as { origin?: string; apiKey?: string } | null;
      if (credentials?.origin === origin && typeof credentials.apiKey === 'string') apiKey = credentials.apiKey;
    }
    return {
      baseUrl,
      apiKey,
      model: window.localStorage.getItem(WEB_AI_STORAGE_KEYS.model) ?? '',
    };
  } catch {
    return { baseUrl: '', apiKey: '', model: '' };
  }
}

export function clearWebAiConfig(): void {
  try {
    window.localStorage.removeItem(WEB_AI_STORAGE_KEYS.baseUrl);
    window.localStorage.removeItem(WEB_AI_STORAGE_KEYS.apiKey);
    window.localStorage.removeItem(WEB_AI_STORAGE_KEYS.credentials);
    window.localStorage.removeItem(WEB_AI_STORAGE_KEYS.model);
    window.localStorage.removeItem(WEB_AI_STORAGE_KEYS.activeProfileId);
    window.localStorage.removeItem(WEB_AI_STORAGE_KEYS.enabled);
    window.localStorage.setItem(WEB_AI_STORAGE_KEYS.mode, 'custom');
  } catch {}
  notifyWebAiChanged();
}

export function writeWebAiConfig(patch: Partial<AiConfig>): void {
  try {
    const storage = window.localStorage;
    const previousUrl = storage.getItem(WEB_AI_STORAGE_KEYS.baseUrl) ?? '';
    const origin = getWebAiProviderOrigin(patch.baseUrl ?? previousUrl);
    if (patch.baseUrl !== undefined) {
      if (!origin || getWebAiProviderOrigin(previousUrl) !== origin) {
        storage.removeItem(WEB_AI_STORAGE_KEYS.apiKey);
        storage.removeItem(WEB_AI_STORAGE_KEYS.credentials);
        storage.removeItem(WEB_AI_STORAGE_KEYS.model);
      }
      storage.setItem(WEB_AI_STORAGE_KEYS.baseUrl, patch.baseUrl);
    }
    if (patch.apiKey !== undefined && origin) {
      storage.setItem(WEB_AI_STORAGE_KEYS.credentials, JSON.stringify({ origin, apiKey: patch.apiKey }));
      storage.removeItem(WEB_AI_STORAGE_KEYS.apiKey);
    }
    if (patch.model !== undefined) storage.setItem(WEB_AI_STORAGE_KEYS.model, patch.model);
  } catch {}
  notifyWebAiChanged();
}

function inferProfileName(baseUrl: string, model: string): string {
  const cleanUrl = baseUrl.trim().replace(/\/+$/, '');
  const preset = AI_PROVIDER_PRESETS.find((p) => p.baseUrl === cleanUrl);
  const cleanModel = model.trim();
  if (preset && cleanModel) return `${preset.label} · ${cleanModel}`;
  if (preset) return preset.label;
  if (cleanModel) return cleanModel;
  try {
    const host = new URL(cleanUrl).hostname;
    if (host) return host;
  } catch {}
  return '默认配置';
}

function persistWebAiProfiles(profiles: AiConfigProfile[], activeId: string | null): void {
  try {
    window.localStorage.setItem(WEB_AI_STORAGE_KEYS.profiles, JSON.stringify(profiles));
    if (activeId) {
      window.localStorage.setItem(WEB_AI_STORAGE_KEYS.activeProfileId, activeId);
    } else {
      window.localStorage.removeItem(WEB_AI_STORAGE_KEYS.activeProfileId);
    }
  } catch {}
}

export function loadWebAiProfiles(): AiConfigProfile[] {
  try {
    const raw = window.localStorage.getItem(WEB_AI_STORAGE_KEYS.profiles);
    if (raw) {
      const parsed = JSON.parse(raw) as unknown;
      if (Array.isArray(parsed)) {
        const valid = parsed.filter(
          (item): item is AiConfigProfile =>
            Boolean(item) &&
            typeof item === 'object' &&
            typeof (item as AiConfigProfile).id === 'string' &&
            typeof (item as AiConfigProfile).baseUrl === 'string' &&
            typeof (item as AiConfigProfile).model === 'string',
        );
        return valid;
      }
    }
    // 无多配置列表但已有单组旧配置时，自动平滑映射为方案 1
    const legacy = readCustomWebAiConfig();
    if (getWebAiProviderOrigin(legacy.baseUrl)) {
      const seeded: AiConfigProfile = {
        id: 'default',
        name: inferProfileName(legacy.baseUrl, legacy.model),
        baseUrl: legacy.baseUrl,
        apiKey: legacy.apiKey ?? '',
        model: legacy.model,
        updatedAt: new Date().toISOString(),
      };
      persistWebAiProfiles([seeded], seeded.id);
      return [seeded];
    }
    return [];
  } catch {
    return [];
  }
}

export function getActiveWebAiProfileId(): string | null {
  try {
    return window.localStorage.getItem(WEB_AI_STORAGE_KEYS.activeProfileId) || null;
  } catch {
    return null;
  }
}

export function saveWebAiProfile(input: {
  id?: string;
  name?: string;
  baseUrl: string;
  apiKey?: string;
  model: string;
}): AiConfigProfile {
  const profiles = loadWebAiProfiles();
  const { baseUrl: cleanUrl, model: cleanModel, apiKey: cleanKey = '' } = normalizeWebAiDraft(input);
  const now = new Date().toISOString();
  const targetId = input.id?.trim() || `prof_${Date.now().toString(36)}`;
  const existingIdx = profiles.findIndex((p) => p.id === targetId);
  const resolvedName =
    input.name?.trim() ||
    (existingIdx >= 0 ? profiles[existingIdx].name : '') ||
    inferProfileName(cleanUrl, cleanModel);

  const nextProfile: AiConfigProfile = {
    id: targetId,
    name: resolvedName,
    baseUrl: cleanUrl,
    apiKey: cleanKey,
    model: cleanModel,
    updatedAt: now,
  };

  const nextList =
    existingIdx >= 0
      ? profiles.map((p, i) => (i === existingIdx ? nextProfile : p))
      : [...profiles, nextProfile].slice(-12);

  persistWebAiProfiles(nextList, nextProfile.id);
  try {
    window.localStorage.setItem(WEB_AI_STORAGE_KEYS.mode, 'custom');
    window.localStorage.setItem(WEB_AI_STORAGE_KEYS.enabled, 'true');
  } catch {}
  writeWebAiConfig({
    baseUrl: nextProfile.baseUrl,
    apiKey: nextProfile.apiKey,
    model: nextProfile.model,
  });
  return nextProfile;
}

export function activateWebAiProfile(id: string): AiConfigProfile | null {
  const profiles = loadWebAiProfiles();
  const hit = profiles.find((p) => p.id === id);
  if (!hit) return null;
  persistWebAiProfiles(profiles, hit.id);
  try {
    window.localStorage.setItem(WEB_AI_STORAGE_KEYS.mode, 'custom');
    window.localStorage.setItem(WEB_AI_STORAGE_KEYS.enabled, 'true');
  } catch {}
  writeWebAiConfig({
    baseUrl: hit.baseUrl,
    apiKey: hit.apiKey,
    model: hit.model,
  });
  return hit;
}

export function deleteWebAiProfile(id: string): AiConfigProfile[] {
  const profiles = loadWebAiProfiles().filter((p) => p.id !== id);
  const currentActive = getActiveWebAiProfileId();
  const nextActive =
    currentActive === id ? (profiles[0]?.id ?? null) : currentActive;
  persistWebAiProfiles(profiles, nextActive);
  if (currentActive === id && profiles.length === 0) {
    clearWebAiConfig();
  } else if (currentActive === id && profiles[0]) {
    writeWebAiConfig({
      baseUrl: profiles[0].baseUrl,
      apiKey: profiles[0].apiKey,
      model: profiles[0].model,
    });
  } else {
    notifyWebAiChanged();
  }
  return profiles;
}

export async function diagnoseWebAiConnection(
  cfg: Pick<AiConfig, 'baseUrl' | 'apiKey' | 'model'>,
  fetchImpl: typeof fetch = fetch,
): Promise<AiConnectionDiagnosis> {
  let draft: AiConfig;
  try {
    draft = normalizeWebAiDraft(cfg);
  } catch (err) {
    return { ok: false, latencyMs: 0, message: (err as Error).message };
  }
  const cleanModel = draft.model;

  const startedAt = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12_000);
  try {
    const models = await listModels(
      draft,
      fetchImpl,
      controller.signal,
    );
    const latencyMs = Math.max(1, Date.now() - startedAt);
    const modelFound = cleanModel ? models.includes(cleanModel) : undefined;
    if (models.length > 0 && cleanModel && modelFound) {
      return {
        ok: true,
        latencyMs,
        modelsCount: models.length,
        modelFound: true,
        message: `连通正常（耗时 ${latencyMs}ms，发现 ${models.length} 个可用模型，已确认包含「${cleanModel}」）`,
      };
    }
    if (models.length > 0 && cleanModel && !modelFound) {
      return {
        ok: true,
        latencyMs,
        modelsCount: models.length,
        modelFound: false,
        message: `接口已连通（耗时 ${latencyMs}ms，共 ${models.length} 个模型），但列表里未显式出现「${cleanModel}」`,
        hint: '部分中转站会隐藏或别名映射模型名；如果确认名称无误，直接保存使用即可。',
      };
    }
    return {
      ok: true,
      latencyMs,
      modelsCount: models.length,
      message: `接口已连通（耗时 ${latencyMs}ms${models.length ? `，返回 ${models.length} 个模型` : ''}）`,
    };
  } catch (err) {
    const latencyMs = Math.max(1, Date.now() - startedAt);
    if (err instanceof Error && err.name === 'AbortError') {
      return {
        ok: false,
        latencyMs,
        message: '连接超时（超过 12 秒无响应）。',
        hint: '请检查当前网络、代理设置，或确认该服务商地址是否可从本机访问。',
      };
    }
    const raw = err instanceof Error ? err.message : '';
    const lower = raw.toLowerCase();
    if (lower.includes('failed to fetch') || lower.includes('load failed') || lower.includes('networkerror')) {
      return {
        ok: false,
        latencyMs,
        message: '浏览器无法直连该接口（跨域限制或网络不可达）。',
        hint: '请换用支持浏览器直连的服务商/中转站，或直接用结果页「复制提示词」免配置粘贴给任意 AI。',
      };
    }
    if (raw.includes('401')) {
      return {
        ok: false,
        latencyMs,
        message: '密钥认证未通过（401）：API 密钥无效或已失效。',
        hint: '请核对密钥是否复制完整（前后不能有空格），或在服务商后台重新生成密钥。',
      };
    }
    if (raw.includes('402')) {
      return {
        ok: false,
        latencyMs,
        message: '账户余额不足（402）：请前往对应服务商后台充值或切换有额度的密钥。',
      };
    }
    if (raw.includes('403')) {
      return {
        ok: false,
        latencyMs,
        message: '无访问权限（403）：密钥可能缺少模型调用权限，或当前地区受限。',
      };
    }
    if (raw.includes('404')) {
      return {
        ok: false,
        latencyMs,
        message: '接口路径不存在（404）：请检查地址末尾是否漏写了 /v1。',
      };
    }
    if (raw.includes('429')) {
      return {
        ok: false,
        latencyMs,
        message: '请求频率超限或配额已用尽（429）：请稍等片刻或更换密钥/模型。',
      };
    }
    return {
      ok: false,
      latencyMs,
      message: raw || '连接检测失败，请检查接口地址、密钥与网络。',
    };
  } finally {
    clearTimeout(timer);
  }
}
