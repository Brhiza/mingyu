declare const __MINGYU_BRAND_CONFIG__: BrandConfig | undefined;

function readBuildEnv(key: string): string | undefined {
  const metaValue = (import.meta as { env?: Record<string, unknown> }).env?.[key];
  if (typeof metaValue === 'string') return metaValue.trim();
  return typeof process === 'undefined' ? undefined : process.env?.[key]?.trim();
}

export interface BrandConfig {
  appName: string;
  appFullName: string;
  appSlogan: string;
  description: string;
  sealChar: string;
  appOrigin: string;
  explicitAppOrigin: string;
  assetOrigin: string;
  defaultTheme: string;
  meritBoxUrl: string;
  builtinAiHint: boolean;
  enableCustomEdition: boolean;
}

function parseOrigin(value: string | undefined, httpsOnly = false): string {
  if (!value) return '';
  try {
    const url = new URL(value);
    if ((url.protocol === 'https:' || (!httpsOnly && url.protocol === 'http:')) &&
        !url.username && !url.password && !url.search && !url.hash && /^\/+$/.test(url.pathname)) {
      return url.origin;
    }
  } catch {
    return '';
  }
  return '';
}

function parseSafeHttpUrl(value: string | undefined): string {
  if (!value || /[\u0000-\u001f\u007f\s]/.test(value)) return '';
  try {
    const url = new URL(value);
    if ((url.protocol === 'https:' || url.protocol === 'http:') && !url.username && !url.password) {
      return url.href;
    }
  } catch {
    return '';
  }
  return '';
}

export function resolveBrandConfig(overrides?: Partial<Record<string, string>>): BrandConfig {
  const get = (key: string) => (overrides && key in overrides ? overrides[key]?.trim() : readBuildEnv(key));

  const appName = get('VITE_APP_NAME') || '命语';
  const appFullName = get('VITE_APP_FULL_NAME') || appName;
  const defaultSlogan = appName === '命语' && appFullName === '命语' ? '观四时之命，译数术之语' : '';
  const appSlogan = get('VITE_APP_SLOGAN') ?? defaultSlogan;
  const description = appSlogan
    ? `${appSlogan.replace(/[。！？]$/, '')}。在线术数排盘与 AI 解读工具。`
    : `${appFullName}提供在线术数排盘与 AI 解读。`;
  const sealChar = get('VITE_APP_SEAL_CHAR') || appName.slice(0, 1) || '命';
  const explicitAppOrigin = parseOrigin(get('VITE_APP_ORIGIN'));
  const appOrigin = explicitAppOrigin;
  const assetOrigin = parseOrigin(get('VITE_ASSET_ORIGIN'), true);
  const defaultTheme = get('VITE_DEFAULT_THEME') || 'blossom';
  const meritBoxUrl = parseSafeHttpUrl(get('VITE_MERIT_BOX_URL'));
  const builtinAiHint = get('VITE_BUILTIN_AI_ENABLED') === 'true';
  const enableCustomEdition = Boolean(assetOrigin) || get('VITE_CUSTOM_EDITION') === 'true';

  return {
    appName,
    appFullName,
    appSlogan,
    description,
    sealChar,
    appOrigin,
    explicitAppOrigin,
    assetOrigin,
    defaultTheme,
    meritBoxUrl,
    builtinAiHint,
    enableCustomEdition,
  };
}

export const BRAND_CONFIG = typeof __MINGYU_BRAND_CONFIG__ !== 'undefined'
  ? __MINGYU_BRAND_CONFIG__ : resolveBrandConfig();

export function resolveApiOrigin(
  locationOrigin?: string,
  brand: Pick<BrandConfig, 'explicitAppOrigin'> = BRAND_CONFIG,
): string {
  return brand.explicitAppOrigin || parseOrigin(locationOrigin) || '/';
}
export const APP_NAME = BRAND_CONFIG.appName;
export const APP_FULL_NAME = BRAND_CONFIG.appFullName;
export const APP_SLOGAN = BRAND_CONFIG.appSlogan;
export const APP_SEAL_CHAR = BRAND_CONFIG.sealChar;
export const APP_ORIGIN = BRAND_CONFIG.appOrigin;
export const ASSET_ORIGIN = BRAND_CONFIG.assetOrigin;
export const DEFAULT_WORKSPACE_THEME_ID = BRAND_CONFIG.defaultTheme;
export const MERIT_BOX_URL = BRAND_CONFIG.meritBoxUrl;
export const BUILTIN_AI_HINT = BRAND_CONFIG.builtinAiHint;
export const ENABLE_CUSTOM_EDITION = BRAND_CONFIG.enableCustomEdition;
