import { asRecord } from '../lib/record-coerce';
import { copyTextToClipboard } from '../components/ui/copy-button';
import { decodeRecordRows } from './browser-storage';
import { APP_NAME } from '../brand-config';

export type ExternalAiShareTarget = 'doubao' | 'deepseek';

export const EXTERNAL_AI_TARGETS = {
  doubao: { appUrl: 'doubao://', label: '豆包' },
  deepseek: { appUrl: 'dpsk://chat/new', label: 'DeepSeek' },
} satisfies Record<ExternalAiShareTarget, { appUrl: string; label: string }>;

export interface ExternalAiClientConfig {
  id: string;
  label: string;
  /** APP 原生唤起链接（优先唤起，如 doubao://、dpsk://chat/new） */
  appUrl?: string;
  /** 网页链接（未安装 APP 或无 APP 链接时打开，如 https://...） */
  webUrl?: string;
  /** 兼容字段：首选跳转地址（优先 appUrl，其次 webUrl） */
  url: string;
  enabled: boolean;
  builtIn?: boolean;
}

export interface ExternalAiLaunchPlan {
  primaryUrl: string;
  primaryKind: 'app' | 'web';
  fallbackWebUrl?: string;
}

export type ExternalAiQuickJumpSettings = { enabled: boolean; clients: ExternalAiClientConfig[] };

export const EXTERNAL_AI_JUMP_STORAGE_KEY = 'mingyu.v2.externalAiJump.v1';
export const EXTERNAL_AI_JUMP_CHANGED_EVENT = 'mingyu:external-ai-jump-changed';

type ExternalClientPreset = {
  id: string;
  label: string;
  appUrl: string;
  webUrl: string;
  enabled?: true;
};

const EXTERNAL_CLIENT_PRESETS: readonly ExternalClientPreset[] = [
  { id: 'doubao', ...EXTERNAL_AI_TARGETS.doubao, webUrl: 'https://www.doubao.com/chat/', enabled: true },
  { id: 'deepseek', ...EXTERNAL_AI_TARGETS.deepseek, webUrl: 'https://chat.deepseek.com/', enabled: true },
  { id: 'yuanbao', label: '腾讯元宝', appUrl: 'yuanbao://', webUrl: 'https://yuanbao.tencent.com/' },
  { id: 'kimi', label: 'Kimi', appUrl: 'kimi://', webUrl: 'https://kimi.moonshot.cn/' },
  { id: 'qwen', label: '通义千问', appUrl: 'tongyi://', webUrl: 'https://tongyi.aliyun.com/qianwen/' },
  { id: 'chatgpt', label: 'ChatGPT', appUrl: 'chatgpt://', webUrl: 'https://chatgpt.com/', enabled: true },
  { id: 'claude', label: 'Claude', appUrl: 'claude://', webUrl: 'https://claude.ai/new' },
  { id: 'gemini', label: 'Gemini', appUrl: 'googlegemini://', webUrl: 'https://gemini.google.com/app', enabled: true },
];

export const DEFAULT_EXTERNAL_AI_CLIENTS: readonly ExternalAiClientConfig[] = EXTERNAL_CLIENT_PRESETS
  .map(({ id, label, appUrl, webUrl, enabled = false }) => ({
    id, label, appUrl, webUrl, url: appUrl, enabled, builtIn: true,
  }));

const UNSAFE_SCHEME_RE = /^(javascript|data|vbscript|file):/i;
const VALID_SCHEME_RE = /^[a-z][a-z0-9+.-]{1,23}:\/\//i;
const WEB_SCHEME_RE = /^https?:\/\//i;

const trimUrl = (value: unknown): string => typeof value === 'string' ? value.trim() : '';

export function isSafeExternalClientUrl(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  if (/[\s<>"'`\\]/.test(trimmed) || UNSAFE_SCHEME_RE.test(trimmed) || !VALID_SCHEME_RE.test(trimmed)) return false;
  if (!WEB_SCHEME_RE.test(trimmed)) return true;
  try {
    return Boolean(new URL(trimmed).hostname);
  } catch {
    return false;
  }
}

export function isSafeExternalWebUrl(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  return WEB_SCHEME_RE.test(trimmed) && isSafeExternalClientUrl(trimmed);
}

export function isSafeExternalAppUrl(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  return !WEB_SCHEME_RE.test(trimmed) && isSafeExternalClientUrl(trimmed);
}

export function createDefaultExternalAiQuickJumpSettings(): ExternalAiQuickJumpSettings {
  return {
    enabled: true,
    clients: DEFAULT_EXTERNAL_AI_CLIENTS.map((item) => ({ ...item })),
  };
}

function normalizeClientEntry(
  raw: unknown,
  fallbackBuiltIn?: ExternalAiClientConfig,
): ExternalAiClientConfig | null {
  const obj = asRecord(raw);
  if (!obj) return null;
  const id = trimUrl(obj.id) || fallbackBuiltIn?.id;
  const label = trimUrl(obj.label).slice(0, 24) || fallbackBuiltIn?.label;
  if (!id || !label) return null;

  const explicit = typeof obj.appUrl === 'string' || typeof obj.webUrl === 'string';
  const legacy = trimUrl(obj.url);
  const candidate = legacy || fallbackBuiltIn?.url || '';
  const resolveUrl = (field: 'appUrl' | 'webUrl', safe: (url: string) => boolean): string | null => {
    const value = obj[field];
    if (explicit) {
      const url = typeof value === 'string' ? value.trim() : safe(legacy) ? legacy : '';
      return !url || safe(url) ? url : null;
    }
    if (safe(candidate)) return candidate;
    const fallback = fallbackBuiltIn?.[field] ?? '';
    return safe(fallback) ? fallback : '';
  };
  if (!explicit && !isSafeExternalClientUrl(candidate)) return null;
  const appUrl = resolveUrl('appUrl', isSafeExternalAppUrl);
  const webUrl = resolveUrl('webUrl', isSafeExternalWebUrl);
  if (appUrl === null || webUrl === null) return null;

  const preferredUrl = appUrl || webUrl;
  if (!preferredUrl) return null;

  return {
    id,
    label,
    ...(appUrl ? { appUrl } : {}),
    ...(webUrl ? { webUrl } : {}),
    url: preferredUrl,
    enabled: typeof obj.enabled === 'boolean' ? obj.enabled : Boolean(fallbackBuiltIn?.enabled),
    ...(fallbackBuiltIn || obj.builtIn === true ? { builtIn: true } : {}),
  };
}

export function loadExternalAiQuickJumpSettings(
  storage?: Storage,
): ExternalAiQuickJumpSettings {
  const defaults = createDefaultExternalAiQuickJumpSettings();
  try {
    const raw = (storage ?? globalThis.window?.localStorage)?.getItem(EXTERNAL_AI_JUMP_STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<ExternalAiQuickJumpSettings>;
    const enabled = typeof parsed.enabled === 'boolean' ? parsed.enabled : true;
    const savedPresets = new Map<string, Record<string, unknown>>();
    const custom = new Map<string, ExternalAiClientConfig>();
    for (const item of Array.isArray(parsed.clients) ? parsed.clients : []) {
      const entry = asRecord(item);
      const id = trimUrl(entry?.id);
      if (!entry || !id) continue;
      if (defaults.clients.some((preset) => preset.id === id)) savedPresets.set(id, entry);
      else if (!custom.has(id)) {
        const client = normalizeClientEntry(entry);
        if (client) custom.set(id, client);
      }
    }
    const presets = defaults.clients.map((preset) => normalizeClientEntry(savedPresets.get(preset.id), preset) ?? preset);
    return { enabled, clients: [...presets, ...custom.values()] };
  } catch {
    return defaults;
  }
}

export function saveExternalAiQuickJumpSettings(
  settings: ExternalAiQuickJumpSettings,
  storage?: Storage,
): ExternalAiQuickJumpSettings {
  const sanitized: ExternalAiQuickJumpSettings = {
    enabled: Boolean(settings.enabled),
    clients: decodeRecordRows(settings.clients, (item) =>
      normalizeClientEntry(item, DEFAULT_EXTERNAL_AI_CLIENTS.find(({ id }) => id === item.id))),
  };
  try {
    const target = storage ?? globalThis.window?.localStorage;
    if (!target) return loadExternalAiQuickJumpSettings(storage);
    target.setItem(EXTERNAL_AI_JUMP_STORAGE_KEY, JSON.stringify(sanitized));
  } catch {
    return loadExternalAiQuickJumpSettings(storage);
  }
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    window.dispatchEvent(new CustomEvent(EXTERNAL_AI_JUMP_CHANGED_EVENT, { detail: sanitized }));
  }
  return sanitized;
}

export function resolveExternalAiLaunchPlan(
  client: Pick<ExternalAiClientConfig, 'appUrl' | 'webUrl' | 'url'>,
): ExternalAiLaunchPlan | null {
  const legacy = trimUrl(client.url);
  const app = trimUrl(client.appUrl) || legacy;
  const web = trimUrl(client.webUrl) || legacy;
  const validApp = isSafeExternalAppUrl(app) ? app : '';
  const validWeb = isSafeExternalWebUrl(web) ? web : '';

  if (validApp) return { primaryUrl: validApp, primaryKind: 'app', ...(validWeb ? { fallbackWebUrl: validWeb } : {}) };
  return validWeb ? { primaryUrl: validWeb, primaryKind: 'web' } : null;
}

export function getVisibleExternalAiClients(
  settings: ExternalAiQuickJumpSettings = loadExternalAiQuickJumpSettings(),
): ExternalAiClientConfig[] {
  if (!settings.enabled) return [];
  return settings.clients.filter((client) => client.enabled && Boolean(resolveExternalAiLaunchPlan(client)));
}

export function isAndroidUserAgent(userAgent: string): boolean {
  return /Android/i.test(userAgent);
}

export function isIosDevice(userAgent: string, platform = '', maxTouchPoints = 0): boolean {
  return /iPad|iPhone|iPod/i.test(userAgent) || (platform === 'MacIntel' && maxTouchPoints > 1);
}

export const buildExternalAiShareData = (text: string): ShareData => ({ title: `${APP_NAME}解读提示词`, text });
export const getExternalAiAppUrl = (target: ExternalAiShareTarget): string => EXTERNAL_AI_TARGETS[target].appUrl;
export const copyPromptText = copyTextToClipboard;

function navigateExternalAiWindow(popup: Window, url: string) {
  const link = popup.document.createElement('a');
  link.href = url;
  link.referrerPolicy = 'no-referrer';
  popup.document.body.append(link);
  link.click();
}

export async function launchExternalAiClient(
  client: Pick<ExternalAiClientConfig, 'appUrl' | 'webUrl' | 'url'>,
  promptText: string,
): Promise<{ copied: boolean; mode: 'app' | 'web' | 'none'; webUrl?: string }> {
  const plan = resolveExternalAiLaunchPlan(client);
  const webUrl = plan?.primaryKind === 'web' ? plan.primaryUrl : plan?.fallbackWebUrl;
  // Reserve the tab while the click still carries user activation.
  let popup: Window | null = null;
  const closePopup = () => {
    try { if (popup && !popup.closed) popup.close(); } catch {}
  };
  if (plan?.primaryKind === 'web' && typeof window !== 'undefined') {
    try {
      popup = window.open('', '_blank');
      if (popup) popup.opener = null;
    } catch {
      closePopup();
      popup = null;
    }
  }
  const copied = await copyPromptText(promptText);
  if (!copied || typeof window === 'undefined' || !plan) {
    closePopup();
    return { copied, mode: 'none', webUrl };
  }

  if (plan.primaryKind === 'web') {
    try {
      if (popup && !popup.closed) {
        navigateExternalAiWindow(popup, plan.primaryUrl);
        return { copied, mode: 'web', webUrl };
      }
    } catch {
      closePopup();
    }
    return { copied, mode: 'none', webUrl };
  }

  if (plan.fallbackWebUrl && typeof document !== 'undefined') {
    const fallbackUrl = plan.fallbackWebUrl;
    const { userAgent = '', platform, maxTouchPoints } = globalThis.navigator ?? {};
    const isMobile = isAndroidUserAgent(userAgent) || isIosDevice(userAgent, platform, maxTouchPoints);
    let settled = false;
    const onAppHandled = () => {
      settled = true;
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('pagehide', onAppHandled);
      window.removeEventListener('blur', onAppHandled);
    };

    const onVisibilityChange = () => {
      if (document.hidden) onAppHandled();
    };

    const timer = window.setTimeout(() => {
      if (settled) return;
      onAppHandled();
      if (!document.hidden) {
        window.open(fallbackUrl, '_blank', 'noopener,noreferrer');
      }
    }, isMobile ? 1100 : 900);

    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('pagehide', onAppHandled, { once: true });
    window.addEventListener('blur', onAppHandled, { once: true });
  }

  try {
    window.location.href = plan.primaryUrl;
    // The browser does not report whether a native handler opened the URL.
    return { copied, mode: 'app', webUrl };
  } catch {
    return { copied, mode: 'none', webUrl };
  }
}

export async function launchExternalAiApp(
  target: ExternalAiShareTarget,
  promptText: string,
): Promise<{ copied: boolean }> {
  const settings = loadExternalAiQuickJumpSettings();
  const matched = settings.clients.find((c) => c.id === target);
  if (matched) {
    return launchExternalAiClient(matched, promptText);
  }
  const copied = await copyPromptText(promptText);
  if (copied && typeof window !== 'undefined') {
    window.location.href = getExternalAiAppUrl(target);
  }
  return { copied };
}

export async function sharePromptViaSystem(promptText: string): Promise<'shared' | 'cancelled' | 'copied' | 'failed'> {
  const clean = promptText.trim();
  if (!clean) return 'failed';
  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      await navigator.share(buildExternalAiShareData(clean));
      return 'shared';
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') {
        return 'cancelled';
      }
    }
  }
  return (await copyPromptText(clean)) ? 'copied' : 'failed';
}
