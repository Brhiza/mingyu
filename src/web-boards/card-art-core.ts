/// <reference types="vite/client" />

import { el } from './dom';
import { loadStylesheets } from '../lib/load-stylesheets';
import { getActiveSkinThemeFromDocument, getSkinCardBackUrl, getSkinRuneCardBackUrl } from '../remote-assets';

export const SHARED_CARD_BACK_URL = '/cards/lenormand/back.webp';
export const DEFAULT_RUNE_CARD_BACK_URL = '/cards/runes/back.webp';

export function resolveDeckArtworkUrl<T extends string | null>(
  skinUrl: (theme: string) => string | null,
  fallback: () => T,
): string | T {
  const theme = getActiveSkinThemeFromDocument();
  return (theme ? skinUrl(theme) : null) ?? fallback();
}

export function getSharedCardBackUrl(): string {
  return resolveDeckArtworkUrl(getSkinCardBackUrl, () => SHARED_CARD_BACK_URL);
}

export function getRuneCardBackUrl(): string {
  return resolveDeckArtworkUrl(getSkinRuneCardBackUrl, () => DEFAULT_RUNE_CARD_BACK_URL);
}

export type CardFaceSize = 'sm' | 'md' | 'lg';
export interface TarotCardFaceOptions {
  size?: CardFaceSize;
}

let artworkCss: Promise<void> | undefined;

export function loadCardArtworkCss(): Promise<void> {
  return (artworkCss ??= import('./boards-cards.css?url')
    .then(({ default: href }) => loadStylesheets([href]))
    .catch((error) => {
      artworkCss = undefined;
      throw error;
    }));
}

function ensureArtworkCss(): void {
  if (typeof window !== 'undefined' && typeof document !== 'undefined' && document.head) {
    void loadCardArtworkCss().catch(() => {});
  }
}

const artworkRefreshers = new Map<string, (element: HTMLElement) => void>();
const listeningWindows = new WeakSet<Window>();

export function syncRenderedDeckArtwork(): void {
  if (typeof document === 'undefined') return;
  for (const [selector, refresh] of artworkRefreshers) {
    document.querySelectorAll<HTMLElement>(selector).forEach(refresh);
  }
}

export function ensureDeckChangeListener(): void {
  if (typeof window === 'undefined' || listeningWindows.has(window)) return;
  listeningWindows.add(window);
  window.addEventListener('mingyu:theme-changed', syncRenderedDeckArtwork);
  window.addEventListener('mingyu:remote-skins-loaded', syncRenderedDeckArtwork);
}

export function registerDeckArtwork<T extends HTMLElement>(selector: string, refresh: (element: T) => void): void {
  if (!artworkRefreshers.has(selector)) artworkRefreshers.set(selector, (element) => refresh(element as T));
  ensureDeckChangeListener();
}

export function updateDeckImageSource(img: HTMLImageElement, url: string): void {
  if (img.dataset?.deckArtworkUrl === url) return;
  if (img.dataset) {
    img.dataset.deckArtworkUrl = url;
    delete img.dataset.fallbackApplied;
  }
  if (img.getAttribute('src') !== url) img.src = url;
}

export function retryDeckImage(img: HTMLImageElement, fallbackUrl: string | null): boolean {
  if (!fallbackUrl || img.dataset?.fallbackApplied || (img.getAttribute('src') ?? img.src) === fallbackUrl) return false;
  if (img.dataset) img.dataset.fallbackApplied = '1';
  img.src = fallbackUrl;
  return true;
}

export function createDeckImage(
  className: string,
  url: string,
  alt: string,
  dataset?: Record<string, string | undefined>,
): HTMLImageElement {
  const img = el('img', { className, dataset });
  img.alt = alt;
  img.loading = 'lazy';
  img.draggable = false;
  updateDeckImageSource(img, url);
  return img;
}

export function createCardFaceRoot(className: string): HTMLElement {
  ensureArtworkCss();
  return el('div', { className, dataset: { cardArt: '' } });
}

export function appendCardFaceImage(root: HTMLElement, image: HTMLImageElement, fallbackUrl: string, fallback?: HTMLElement): void {
  image.addEventListener('error', () => {
    if (retryDeckImage(image, fallbackUrl)) return;
    image.remove();
    if (fallback) root.appendChild(fallback);
  });
  root.appendChild(image);
}

export interface TarotCardBackOptions {
  label?: string;
  sublabel?: string;
  active?: boolean;
  size?: 'sm' | 'md';
  deckTheme?: 'tarot' | 'lenormand';
  onClick?: () => void;
}

export function registerSharedCardBackArtwork(): void {
  registerDeckArtwork<HTMLImageElement>('img.tarot-back-deck-img', (img) => {
    const theme = img.dataset?.deckTheme;
    if (theme !== 'yapai' && theme !== 'ziwei-cards') {
      updateDeckImageSource(img, theme === 'runes' ? getRuneCardBackUrl() : getSharedCardBackUrl());
    }
  });
}

export function createTarotCardBack(options?: TarotCardBackOptions): HTMLElement {
  ensureArtworkCss();
  registerSharedCardBackArtwork();
  const deckTheme = options?.deckTheme ?? 'tarot';
  const size = options?.size ?? 'sm';
  const className = `tarot-art-card-back${options?.active ? ' is-active' : ''}${options?.onClick ? ' is-clickable' : ''}`;
  const root = options?.onClick ? el('button', { className, type: 'button' }) : el('div', className);
  if (options?.onClick) root.addEventListener('click', options.onClick);
  root.setAttribute('data-card-back-size', size);

  const deckLabel = deckTheme === 'lenormand' ? '雷诺曼' : '塔罗';
  const img = createDeckImage('tarot-back-deck-img', getSharedCardBackUrl(), `${options?.label || deckLabel}牌背`, { deckTheme });
  img.addEventListener('error', () => {
    if (retryDeckImage(img, SHARED_CARD_BACK_URL)) return;
    img.remove();
    root.insertBefore(el('div', 'tarot-back-text-fallback', deckLabel), root.firstChild);
  });
  root.appendChild(img);

  if (options?.label || options?.sublabel) {
    root.appendChild(el('div', 'tarot-back-caption',
      options.label && el('div', 'tarot-back-label', options.label),
      options.sublabel && el('div', 'tarot-back-sublabel', options.sublabel),
    ));
  }
  return root;
}
