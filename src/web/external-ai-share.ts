import { copyTextToClipboard } from '../components/ui/copy-button';
import { readBrowserStorage } from './browser-storage';
import { APP_NAME } from '../brand-config';
import {
  createDefaultExternalAiQuickJumpSettings, decodeExternalAiQuickJumpSettings, encodeExternalAiQuickJumpSettings,
  EXTERNAL_AI_JUMP_CHANGED_EVENT, EXTERNAL_AI_JUMP_STORAGE_KEY, isSafeExternalAppUrl, isSafeExternalWebUrl,
  type ExternalAiClientConfig, type ExternalAiQuickJumpSettings,
} from './external-ai-share-codec';

export {
  createDefaultExternalAiQuickJumpSettings, DEFAULT_EXTERNAL_AI_CLIENTS,
  EXTERNAL_AI_JUMP_CHANGED_EVENT, EXTERNAL_AI_JUMP_STORAGE_KEY,
  isSafeExternalAppUrl, isSafeExternalClientUrl, isSafeExternalWebUrl,
  type ExternalAiClientConfig, type ExternalAiQuickJumpSettings,
} from './external-ai-share-codec';

export interface ExternalAiLaunchPlan {
  primaryUrl: string;
  primaryKind: 'app' | 'web';
  fallbackWebUrl?: string;
}

export function loadExternalAiQuickJumpSettings(storage?: Storage): ExternalAiQuickJumpSettings {
  try {
    const raw = (storage ?? readBrowserStorage())?.getItem(EXTERNAL_AI_JUMP_STORAGE_KEY);
    if (raw) {
      const settings = decodeExternalAiQuickJumpSettings(JSON.parse(raw));
      if (settings) return settings;
    }
  } catch {}
  return createDefaultExternalAiQuickJumpSettings();
}

export function saveExternalAiQuickJumpSettings(
  settings: ExternalAiQuickJumpSettings,
  storage?: Storage,
): ExternalAiQuickJumpSettings {
  const encoded = encodeExternalAiQuickJumpSettings(settings);
  const { enabled, clients } = encoded;
  const sanitized = { enabled, clients };
  try {
    const target = storage ?? readBrowserStorage();
    if (!target) return loadExternalAiQuickJumpSettings(storage);
    target.setItem(EXTERNAL_AI_JUMP_STORAGE_KEY, JSON.stringify(encoded));
  } catch {
    return loadExternalAiQuickJumpSettings(storage);
  }
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    window.dispatchEvent(new CustomEvent(EXTERNAL_AI_JUMP_CHANGED_EVENT, { detail: sanitized }));
  }
  return sanitized;
}

export function resolveExternalAiLaunchPlan(
  client: Pick<ExternalAiClientConfig, 'appUrl' | 'webUrl'>,
): ExternalAiLaunchPlan | null {
  const app = client.appUrl?.trim() ?? '';
  const web = client.webUrl?.trim() ?? '';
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

function isAndroidUserAgent(userAgent: string): boolean {
  return /Android/i.test(userAgent);
}

function isIosDevice(userAgent: string, platform = '', maxTouchPoints = 0): boolean {
  return /iPad|iPhone|iPod/i.test(userAgent) || (platform === 'MacIntel' && maxTouchPoints > 1);
}

function buildExternalAiShareData(text: string): ShareData {
  return { title: `${APP_NAME}解读提示词`, text };
}

function navigateExternalAiWindow(popup: Window, url: string) {
  const link = popup.document.createElement('a');
  link.href = url;
  link.referrerPolicy = 'no-referrer';
  popup.document.body.append(link);
  link.click();
}

export async function launchExternalAiClient(
  client: Pick<ExternalAiClientConfig, 'appUrl' | 'webUrl'>,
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
  const copied = await copyTextToClipboard(promptText);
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

  let cancelFallback: (() => void) | undefined;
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
    cancelFallback = onAppHandled;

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
    cancelFallback?.();
    return { copied, mode: 'none', webUrl };
  }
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
  return (await copyTextToClipboard(clean)) ? 'copied' : 'failed';
}
