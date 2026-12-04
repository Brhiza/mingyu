import { useState, useSyncExternalStore, type ReactNode } from 'react';
import {
  getActiveSkinThemeFromDocument,
  getSkinCardBackUrl,
  getSkinLenormandCardUrl,
  getSkinRuneCardBackUrl,
  getSkinRuneCardUrl,
  getSkinTarotCardUrl,
  getSkinZiweiCardBackUrl,
} from '../../../../web/remote-assets';
import tarotData from '../../../../systems/tarot-data.json';
import lenormandData from '../../../../systems/lenormand-data.json';
import { ELDER_FUTHARK_RUNES, RUNE_MAP } from '../../../../systems/runes';
import { cn } from '../../../../lib/utils';

export const SHARED_CARD_BACK_URL = '/cards/lenormand/back.webp';
export const DEFAULT_RUNE_CARD_BACK_URL = '/cards/runes/back.webp';
export const DEFAULT_YAPAI_CARD_BACK_URL = '/cards/yapai/back.webp';
export type CardFaceSize = 'sm' | 'md' | 'lg';

const skinEvents = ['mingyu:theme-changed', 'mingyu:remote-skins-loaded'] as const;
const subscribers = new Set<() => void>();
let skinArtworkVersion = 0;

function notifySkinChange() {
  skinArtworkVersion += 1;
  subscribers.forEach((listener) => listener());
}

function subscribeToSkinArtwork(listener: () => void) {
  if (typeof window === 'undefined') return () => {};
  if (subscribers.size === 0) {
    for (const event of skinEvents) window.addEventListener(event, notifySkinChange);
    window.navigator.serviceWorker?.addEventListener('controllerchange', notifySkinChange);
    // Recheck the initial snapshot in case the theme or manifest changed before subscription.
    skinArtworkVersion += 1;
  }
  subscribers.add(listener);
  return () => {
    subscribers.delete(listener);
    if (subscribers.size === 0) {
      for (const event of skinEvents) window.removeEventListener(event, notifySkinChange);
      window.navigator.serviceWorker?.removeEventListener('controllerchange', notifySkinChange);
    }
  };
}

export function useSkinArtworkVersion(): number {
  return useSyncExternalStore(subscribeToSkinArtwork, () => skinArtworkVersion, () => 0);
}

export function useSkinArtwork() {
  const version = useSkinArtworkVersion();
  return { theme: getActiveSkinThemeFromDocument(), version };
}

const localZiweiFiles = new Set(
  typeof __MINGYU_LOCAL_ZIWEI_CARDS__ === 'undefined' ? [] : __MINGYU_LOCAL_ZIWEI_CARDS__,
);

export function getLocalZiweiArtworkUrl(...files: string[]): string | null {
  const file = files.find((candidate) => localZiweiFiles.has(candidate));
  return file ? `/cards/ziwei-cards/${file}` : null;
}

interface DeckArtworkProps {
  src?: string | null; localSrc?: string | null; version?: number;
  className: string; alt: string; fallback?: ReactNode; revealOnLoad?: boolean;
}

function ArtworkImage({ src, localSrc, version, className, alt, fallback, revealOnLoad }: DeckArtworkProps) {
  const [failure, setFailure] = useState<{ version?: number; next: 'local' | 'failed' }>();
  const [loadedSrc, setLoadedSrc] = useState<string>();
  const attempt = failure?.version === version ? failure?.next : undefined;
  const imageSrc = attempt === 'failed' ? null : attempt === 'local' ? localSrc : src || localSrc;
  const loaded = loadedSrc === imageSrc;
  return <>
    {(!imageSrc || (revealOnLoad && !loaded)) && fallback}
    {imageSrc && <img key={imageSrc} className={className} alt={alt} src={imageSrc} loading="lazy" decoding="async"
      draggable={false} data-loaded={revealOnLoad && loaded ? '' : undefined}
      style={revealOnLoad ? { opacity: loaded ? 1 : 0 } : undefined}
      onLoad={revealOnLoad ? () => setLoadedSrc(imageSrc) : undefined}
      onError={() => setFailure({ version, next: localSrc && imageSrc !== localSrc ? 'local' : 'failed' })} />}
  </>;
}

export function DeckArtwork(props: DeckArtworkProps) {
  const { src, localSrc, version } = props;
  // Keep successful images mounted and retry failures when remote artwork becomes available.
  return <ArtworkImage key={JSON.stringify([src, localSrc])} {...props} version={src ? version : undefined} />;
}

type CardFaceProps<Card> = { card: Card; size?: CardFaceSize; className?: string };
type NamedCard = { id?: number; name: string };
const tarotIndexByName = new Map(tarotData.cards.map((card, index) => [card.name, index]));
const lenormandIdByName = new Map(lenormandData.cards.map((card) => [card.name, card.id]));
export const cardWidths = { sm: 'max-w-[124px]', md: 'max-w-[156px]', lg: 'max-w-[196px]' };
const artworkFrame = 'relative mx-auto block aspect-[2/3] w-full select-none overflow-hidden rounded-xl drop-shadow-md';
const artworkImage = 'block size-full object-cover';
const artworkFallback = 'grid size-full content-center gap-1 rounded-xl border border-border bg-muted p-2 text-center text-xs text-foreground';

function validNumber(value: number | undefined, max: number): value is number {
  return value !== undefined && Number.isInteger(value) && value >= 1 && value <= max;
}
function numberedArtwork(deck: string, number: number) {
  return `/cards/${deck}/${String(number).padStart(3, '0')}.webp`;
}

function NamedFace({ deck, card, size = 'md', className }: CardFaceProps<NamedCard & { reversed?: boolean; isHomeHouse?: boolean }>
  & { deck: 'tarot' | 'lenormand' }) {
  const { theme, version } = useSkinArtwork();
  const tarot = deck === 'tarot';
  const index = tarot ? (validNumber(card.id, 78) ? card.id - 1 : tarotIndexByName.get(card.name.trim()) ?? 0)
    : (validNumber(card.id, 36) ? card.id : lenormandIdByName.get(card.name.trim()) ?? 1);
  const name = card.name || (tarot ? '塔罗牌' : '雷诺曼');
  const skinUrl = tarot ? getSkinTarotCardUrl : getSkinLenormandCardUrl;
  return <span data-card-art="" className={cn(artworkFrame, cardWidths[size], `${deck}-art-card`, className)}>
    <DeckArtwork src={theme ? skinUrl(theme, index) : null} localSrc={numberedArtwork(deck, index)}
      version={version} alt={name} className={cn(artworkImage, 'transition-transform', card.reversed && 'rotate-180')}
      fallback={<span className={artworkFallback}><strong>{name}</strong>{tarot ? (card.reversed ? '逆位' : '正位') : `#${index}`}</span>} />
  </span>;
}
export function TarotCardFace(props: CardFaceProps<NamedCard & { reversed?: boolean }>) {
  return <NamedFace deck="tarot" {...props} />;
}
export function LenormandCardFace(props: CardFaceProps<NamedCard & { isHomeHouse?: boolean }>) {
  return <NamedFace deck="lenormand" {...props} />;
}

export interface RuneCardFaceInput {
  id?: string;
  number?: number;
  name?: string;
  nameOldNorse?: string;
  symbol?: string;
  reversible?: boolean;
  reversed?: boolean;
}

function resolveRune(card: RuneCardFaceInput) {
  const id = card.id?.trim().toLowerCase();
  const byId = id ? RUNE_MAP.get(id) : undefined;
  if (byId) return byId;
  if (validNumber(card.number, ELDER_FUTHARK_RUNES.length)) return ELDER_FUTHARK_RUNES[card.number - 1];
  const name = (card.nameOldNorse || card.name || '').trim().toLowerCase();
  return ELDER_FUTHARK_RUNES.find((rune) => [rune.id, rune.nameOldNorse.toLowerCase(), rune.nameZh.toLowerCase()].includes(name));
}

export function RuneCardFace({ card, size = 'md', className }: CardFaceProps<RuneCardFaceInput>) {
  const { theme, version } = useSkinArtwork();
  const rune = resolveRune(card);
  const number = rune?.number ?? card.number ?? 1;
  const reversed = card.reversed && (card.reversible ?? rune?.reversible ?? true);
  const norseName = card.nameOldNorse ?? rune?.nameOldNorse ?? card.name;
  const nameZh = (rune?.nameZh ?? card.name)?.split('（')[0];
  return <span data-card-art="" className={cn('rune-art-card', artworkFrame, cardWidths[size], className)}>
    <DeckArtwork src={theme ? getSkinRuneCardUrl(theme, number, rune?.id ?? card.id) : null}
      localSrc={numberedArtwork('runes', number)} version={version} revealOnLoad
      className={cn(artworkImage, 'absolute inset-0 transition duration-200', reversed && 'rotate-180')}
      alt={[norseName, nameZh].filter(Boolean).join(' · ') || '卢恩符文牌面'}
      fallback={<span className={cn(artworkFallback, 'bg-linear-to-br from-ring-soft to-muted')}>
        <span className={cn('text-3xl text-primary-strong', reversed && 'rotate-180')}>{card.symbol ?? rune?.symbol ?? '᛭'}</span>
        {norseName && <strong>{norseName}</strong>}{nameZh && <span>{nameZh}</span>}
      </span>} />
  </span>;
}

const backDecks = {
  tarot: { label: '塔罗', skinUrl: getSkinCardBackUrl, localSrc: SHARED_CARD_BACK_URL },
  lenormand: { label: '雷诺曼', skinUrl: getSkinCardBackUrl, localSrc: SHARED_CARD_BACK_URL },
  runes: { label: '卢恩', skinUrl: getSkinRuneCardBackUrl, localSrc: DEFAULT_RUNE_CARD_BACK_URL },
  'ziwei-cards': { label: '紫微牌', skinUrl: getSkinZiweiCardBackUrl, localSrc: getLocalZiweiArtworkUrl('back.webp') },
  yapai: { label: '牙牌', skinUrl: null, localSrc: DEFAULT_YAPAI_CARD_BACK_URL },
} as const;

export function TarotCardBack({ label, sublabel, active, size = 'sm', deckTheme = 'tarot', onClick, className }: {
  label?: string; sublabel?: string; active?: boolean; size?: 'sm' | 'md';
  deckTheme?: keyof typeof backDecks; onClick?: () => void; className?: string;
}) {
  const { theme, version } = useSkinArtwork();
  const deck = backDecks[deckTheme];
  const alt = `${label || deck.label}牌背`;
  const props = { 'data-card-back-size': size, className: cn('tarot-art-card-back', artworkFrame,
    size === 'md' ? 'max-w-[136px]' : 'max-w-[106px]', active && 'ring-2 ring-primary', onClick && 'cursor-pointer', className) };
  const content = <>
    <DeckArtwork src={theme ? deck.skinUrl?.(theme) : null} localSrc={deck.localSrc} version={version}
      className={cn('card-back-artwork', artworkImage)} alt={onClick ? '' : alt} fallback={<span className={artworkFallback}>{deck.label}</span>} />
    {(label || sublabel) && <span className="absolute inset-x-0 bottom-0 grid bg-linear-to-t from-black/80 p-1 text-center text-xs text-white">
      <strong>{label}</strong><small>{sublabel}</small>
    </span>}
  </>;
  return onClick ? <button {...props} type="button" aria-label={alt} aria-pressed={active} onClick={onClick}>{content}</button>
    : <div {...props}>{content}</div>;
}
