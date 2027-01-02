import { asRecord } from '../lib/record-coerce';
import { decodeRecordRows } from './browser-storage';

export interface ExternalAiClientConfig {
  id: string;
  label: string;
  /** APP 原生唤起链接（优先唤起，如 doubao://、dpsk://chat/new） */
  appUrl?: string;
  /** 网页链接（未安装 APP 或无 APP 链接时打开，如 https://...） */
  webUrl?: string;
  enabled: boolean;
  builtIn?: boolean;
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
  { id: 'doubao', appUrl: 'doubao://', label: '豆包', webUrl: 'https://www.doubao.com/chat/', enabled: true },
  { id: 'deepseek', appUrl: 'dpsk://chat/new', label: 'DeepSeek', webUrl: 'https://chat.deepseek.com/', enabled: true },
  { id: 'yuanbao', label: '腾讯元宝', appUrl: 'yuanbao://', webUrl: 'https://yuanbao.tencent.com/' },
  { id: 'kimi', label: 'Kimi', appUrl: 'kimi://', webUrl: 'https://kimi.moonshot.cn/' },
  { id: 'qwen', label: '通义千问', appUrl: 'tongyi://', webUrl: 'https://tongyi.aliyun.com/qianwen/' },
  { id: 'chatgpt', label: 'ChatGPT', appUrl: 'chatgpt://', webUrl: 'https://chatgpt.com/', enabled: true },
  { id: 'claude', label: 'Claude', appUrl: 'claude://', webUrl: 'https://claude.ai/new' },
  { id: 'gemini', label: 'Gemini', appUrl: 'googlegemini://', webUrl: 'https://gemini.google.com/app', enabled: true },
];

export const DEFAULT_EXTERNAL_AI_CLIENTS: readonly ExternalAiClientConfig[] = EXTERNAL_CLIENT_PRESETS
  .map(({ id, label, appUrl, webUrl, enabled = false }) => ({
    id, label, appUrl, webUrl, enabled, builtIn: true,
  }));

const VALID_SCHEME_RE = /^([a-z][a-z0-9+.-]{1,23}):\/\//i;
const WEB_SCHEME_RE = /^https?:\/\//i;
const ALLOWED_EXTERNAL_APP_SCHEMES = new Set<string>([
  ...EXTERNAL_CLIENT_PRESETS.map((preset) => preset.appUrl.slice(0, preset.appUrl.indexOf(':') + 1).toLowerCase()),
  'chatglm:',
  'perplexity:',
  'poe:',
]);

const trimText = (value: unknown): string => typeof value === 'string' ? value.trim() : '';

export function isSafeExternalWebUrl(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  if (/[\s\u0000-\u001f\u007f<>"'`\\]/.test(trimmed) || !WEB_SCHEME_RE.test(trimmed)) return false;
  try {
    return Boolean(new URL(trimmed).hostname);
  } catch {
    return false;
  }
}

export function isSafeExternalAppUrl(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  if (/[\s\u0000-\u001f\u007f<>"'`\\]/.test(trimmed) || WEB_SCHEME_RE.test(trimmed)) return false;
  const match = trimmed.match(VALID_SCHEME_RE);
  if (!match) return false;
  return ALLOWED_EXTERNAL_APP_SCHEMES.has(`${match[1]!.toLowerCase()}:`);
}

export function isSafeExternalClientUrl(rawUrl: string): boolean {
  return isSafeExternalWebUrl(rawUrl) || isSafeExternalAppUrl(rawUrl);
}

export function createDefaultExternalAiQuickJumpSettings(): ExternalAiQuickJumpSettings {
  return {
    enabled: true,
    clients: DEFAULT_EXTERNAL_AI_CLIENTS.map((item) => ({ ...item })),
  };
}

const currentVersion = 2;

function decodeLegacyClient(entry: Record<string, unknown>, preset?: ExternalAiClientConfig) {
  const explicit = typeof entry.appUrl === 'string' || typeof entry.webUrl === 'string';
  const legacy = trimText(entry.url);
  if (!explicit && legacy && !isSafeExternalClientUrl(legacy)) return null;
  const migrate = (field: 'appUrl' | 'webUrl', safe: (url: string) => boolean) => {
    if (typeof entry[field] === 'string') return entry[field];
    if (safe(legacy)) return legacy;
    return explicit ? undefined : preset?.[field];
  };
  return { ...entry, appUrl: migrate('appUrl', isSafeExternalAppUrl), webUrl: migrate('webUrl', isSafeExternalWebUrl) };
}

function normalizeClient(obj: Partial<Record<keyof ExternalAiClientConfig, unknown>>, preset?: ExternalAiClientConfig): ExternalAiClientConfig | null {
  const id = trimText(obj.id) || preset?.id;
  const label = trimText(obj.label).slice(0, 24) || preset?.label;
  const appUrl = trimText(obj.appUrl);
  const webUrl = trimText(obj.webUrl);
  if (!id || !label || !(appUrl || webUrl)
      || (appUrl && !isSafeExternalAppUrl(appUrl)) || (webUrl && !isSafeExternalWebUrl(webUrl))) return null;
  return {
    id, label,
    ...(appUrl ? { appUrl } : {}),
    ...(webUrl ? { webUrl } : {}),
    enabled: typeof obj.enabled === 'boolean' ? obj.enabled : Boolean(preset?.enabled),
    ...(preset || obj.builtIn === true ? { builtIn: true } : {}),
  };
}

export function decodeExternalAiQuickJumpSettings(value: unknown, strict = false): ExternalAiQuickJumpSettings | null {
  const obj = asRecord(value);
  if (!obj || (obj.version !== undefined && obj.version !== 1 && obj.version !== currentVersion)) return null;
  if (strict && (typeof obj.enabled !== 'boolean' || !Array.isArray(obj.clients))) return null;
  const legacy = obj.version !== currentVersion;
  const presets = new Map<string, ExternalAiClientConfig>();
  const custom = new Map<string, ExternalAiClientConfig>();
  for (const raw of Array.isArray(obj.clients) ? obj.clients : []) {
    const entry = asRecord(raw);
    const id = trimText(entry?.id);
    if (!entry || !id) {
      if (strict) return null;
      continue;
    }
    const preset = DEFAULT_EXTERNAL_AI_CLIENTS.find((client) => client.id === id);
    const decoded = legacy ? decodeLegacyClient(entry, preset) : entry;
    const client = decoded && normalizeClient(decoded, preset);
    if (strict && (!client || !trimText(entry.label) || typeof entry.enabled !== 'boolean'
        || (entry.builtIn !== undefined && typeof entry.builtIn !== 'boolean')
        || (entry.appUrl !== undefined && typeof entry.appUrl !== 'string')
        || (entry.webUrl !== undefined && typeof entry.webUrl !== 'string')
        || (legacy && entry.url !== undefined && (typeof entry.url !== 'string' || !isSafeExternalClientUrl(entry.url)))
        || !(entry.appUrl || entry.webUrl || (legacy && entry.url)))) return null;
    if (preset) presets.set(id, client ?? preset);
    else if (client && !custom.has(id)) custom.set(id, client);
  }
  return {
    enabled: typeof obj.enabled === 'boolean' ? obj.enabled : true,
    clients: [...DEFAULT_EXTERNAL_AI_CLIENTS.map((preset) => presets.get(preset.id) ?? { ...preset }), ...custom.values()],
  };
}

export function encodeExternalAiQuickJumpSettings(settings: ExternalAiQuickJumpSettings) {
  return {
    version: currentVersion,
    enabled: Boolean(settings.enabled),
    clients: decodeRecordRows(settings.clients, (entry) =>
      normalizeClient(entry, DEFAULT_EXTERNAL_AI_CLIENTS.find(({ id }) => id === entry.id))),
  };
}
