import { APP_SEAL_CHAR } from '../brand-config';
import { getSkinLogoUrl } from '../web/remote-assets';

export interface ThemeFaviconColors {
  accent: string;
  accentStrong: string;
  contrast: string;
}

export const BUILT_IN_FAVICON_PALETTE: Readonly<Record<string, ThemeFaviconColors>> = {
  blossom: { accent: '#b83b2b', accentStrong: '#9e2d20', contrast: '#ffffff' },
  jade: { accent: '#1f6f5b', accentStrong: '#185c4b', contrast: '#ffffff' },
  indigo: { accent: '#2b5b84', accentStrong: '#21496b', contrast: '#ffffff' },
  amber: { accent: '#a6621a', accentStrong: '#8c4f12', contrast: '#ffffff' },
  violet: { accent: '#6c4678', accentStrong: '#583563', contrast: '#ffffff' },
};

const MAX_VERIFIED_SKIN_FAVICON_URLS = 64;
let faviconSyncSeq = 0;
const verifiedSkinFaviconUrls = new Set<string>();

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/**
 * 构建与 `.workspace-brand-seal` 一致的 64×64 圆角印章 SVG Data URL。
 */
export function buildSealFaviconDataUrl(options: {
  char?: string;
  accent: string;
  accentStrong: string;
  contrast?: string;
}): string {
  const firstChar = Array.from((options.char ?? APP_SEAL_CHAR).trim())[0] || '命';
  const char = escapeXml(firstChar);
  const accent = escapeXml(options.accent);
  const accentStrong = escapeXml(options.accentStrong);
  const contrast = escapeXml(options.contrast || '#ffffff');
  const fontFamily = escapeXml(
    'system-ui,-apple-system,BlinkMacSystemFont,"PingFang SC","Hiragino Sans GB","Microsoft YaHei","Noto Sans SC",sans-serif',
  );
  const svg = [
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">',
    '<defs>',
    '<linearGradient id="g" x1="0%" y1="0%" x2="100%" y2="100%">',
    `<stop offset="0%" stop-color="${accent}"/>`,
    `<stop offset="100%" stop-color="${accentStrong}"/>`,
    '</linearGradient>',
    '</defs>',
    '<rect width="64" height="64" rx="18" fill="url(#g)"/>',
    `<text x="32" y="34" text-anchor="middle" dominant-baseline="central" fill="${contrast}" font-family="${fontFamily}" font-size="34" font-weight="800">${char}</text>`,
    '</svg>',
  ].join('');
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

/**
 * 优先读取文档计算样式中的品牌色，缺省时回退到内置色表。
 */
export function resolveThemeFaviconColors(
  themeId: string,
  styleSource?: Pick<CSSStyleDeclaration, 'getPropertyValue'> | null,
): ThemeFaviconColors {
  const fallback = BUILT_IN_FAVICON_PALETTE[themeId] ?? BUILT_IN_FAVICON_PALETTE.blossom;
  if (!styleSource) return fallback;
  const accent = styleSource.getPropertyValue('--accent').trim();
  const accentStrong = styleSource.getPropertyValue('--accent-strong').trim();
  const contrast = styleSource.getPropertyValue('--accent-contrast').trim();
  return {
    accent: accent || fallback.accent,
    accentStrong: accentStrong || fallback.accentStrong,
    contrast: contrast || fallback.contrast,
  };
}

/**
 * 根据图标链接推断 MIME 类型，便于浏览器正确解析标签页图标。
 */
export function inferFaviconMimeType(href: string): string {
  const clean = href.trim().toLowerCase();
  if (clean.startsWith('data:image/svg+xml')) return 'image/svg+xml';
  const pathOnly = clean.split(/[?#]/, 1)[0] ?? clean;
  if (pathOnly.endsWith('.webp') || pathOnly === '/_mingyu/remote-image') return 'image/webp';
  if (pathOnly.endsWith('.svg')) return 'image/svg+xml';
  if (pathOnly.endsWith('.ico')) return 'image/x-icon';
  return 'image/png';
}

/**
 * 仅替换 `<link rel="icon">`，不触碰桌面快捷方式与清单声明。
 */
export function applyDocumentFaviconLink(href: string, type?: string, doc?: Document): boolean {
  const targetDoc = doc ?? (typeof document !== 'undefined' ? document : undefined);
  if (!targetDoc?.head) return false;
  const resolvedType = type ?? inferFaviconMimeType(href);
  const existing = Array.from(targetDoc.head.querySelectorAll<HTMLLinkElement>('link[rel="icon"]'));
  if (
    existing.length === 1 &&
    existing[0].getAttribute('href') === href &&
    existing[0].getAttribute('type') === resolvedType
  ) {
    return false;
  }
  const next = targetDoc.createElement('link');
  next.setAttribute('rel', 'icon');
  next.setAttribute('type', resolvedType);
  next.setAttribute('href', href);
  if (existing.length > 0) {
    targetDoc.head.insertBefore(next, existing[0]);
    for (const oldLink of existing) {
      oldLink.remove();
    }
  } else {
    targetDoc.head.appendChild(next);
  }
  return true;
}

function defaultPreloadImage(url: string): Promise<boolean> {
  if (typeof Image !== 'function') return Promise.resolve(false);
  return new Promise<boolean>((resolve) => {
    const img = new Image();
    img.onload = () => resolve(true);
    img.onerror = () => resolve(false);
    img.src = url;
  });
}

function readDocumentComputedStyle(doc: Document): CSSStyleDeclaration | null {
  if (typeof getComputedStyle !== 'function' || !doc.documentElement) return null;
  try {
    return getComputedStyle(doc.documentElement);
  } catch {
    return null;
  }
}

/**
 * 按当前主题同步浏览器标签页图标：纯色主题用印章 SVG，远程皮肤优先用 `logo.webp`。
 */
export function syncDocumentFavicon(
  themeId: string,
  options?: {
    doc?: Document;
    preloadImage?: (url: string) => Promise<boolean>;
    sealChar?: string;
    originOverride?: string;
  },
): void {
  faviconSyncSeq += 1;
  const seq = faviconSyncSeq;
  const targetDoc = options?.doc ?? (typeof document !== 'undefined' ? document : undefined);
  if (!targetDoc?.head) return;

  const colors = resolveThemeFaviconColors(themeId, readDocumentComputedStyle(targetDoc));
  const fallbackHref = buildSealFaviconDataUrl({
    char: options?.sealChar,
    accent: colors.accent,
    accentStrong: colors.accentStrong,
    contrast: colors.contrast,
  });

  const skinLogoUrl = getSkinLogoUrl(themeId, options?.originOverride);
  if (!skinLogoUrl) {
    applyDocumentFaviconLink(fallbackHref, 'image/svg+xml', targetDoc);
    return;
  }
  if (verifiedSkinFaviconUrls.has(skinLogoUrl)) {
    verifiedSkinFaviconUrls.delete(skinLogoUrl);
    verifiedSkinFaviconUrls.add(skinLogoUrl);
    applyDocumentFaviconLink(skinLogoUrl, inferFaviconMimeType(skinLogoUrl), targetDoc);
    return;
  }

  // 先用对应配色的印章兜底，防止远程图标加载期间或 404 时出现空白/旧图。
  applyDocumentFaviconLink(fallbackHref, 'image/svg+xml', targetDoc);

  const preload = options?.preloadImage ?? defaultPreloadImage;
  void preload(skinLogoUrl)
    .then((ok) => {
      if (!ok || seq !== faviconSyncSeq) return;
      verifiedSkinFaviconUrls.delete(skinLogoUrl);
      while (verifiedSkinFaviconUrls.size >= MAX_VERIFIED_SKIN_FAVICON_URLS) {
        const oldest = verifiedSkinFaviconUrls.values().next().value;
        if (oldest === undefined) break;
        verifiedSkinFaviconUrls.delete(oldest);
      }
      verifiedSkinFaviconUrls.add(skinLogoUrl);
      applyDocumentFaviconLink(skinLogoUrl, inferFaviconMimeType(skinLogoUrl), targetDoc);
    })
    .catch(() => {});
}

export function resetFaviconSyncStateForTests(): void {
  faviconSyncSeq = 0;
  verifiedSkinFaviconUrls.clear();
}
