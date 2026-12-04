import * as React from 'react';
import type { RuneDefinition } from '../../../systems/runes';
import { getActiveSkinThemeFromDocument, getSkinBannerUrl, getSkinLenormandCardUrl, getSkinRuneCardUrl, getSkinTarotCardUrl } from '../../../web/remote-assets';
import type { DrawnCardItem } from './divination-shared';
import { tarotArtCardClass } from './studio-classes';

export function CardArtFrame({
  className, src, fallbackSrc, alt, title, subtitle, symbol, imgClassName, reversed = false, placeholder, oracle = false,
}: {
  className: string; src: string; fallbackSrc?: string; alt: string; title: string; subtitle?: string; symbol?: string; imgClassName?: string; reversed?: boolean;
  placeholder?: React.ReactNode; oracle?: boolean;
}) {
  const imgRef = React.useRef<HTMLImageElement | null>(null);
  const [failure, setFailure] = React.useState<{ src: string; triedFallback: boolean }>();
  const [loadedUrl, setLoadedUrl] = React.useState<string>();
  const hasFallback = Boolean(fallbackSrc && fallbackSrc !== src);
  const usingFallback = failure?.src === src && hasFallback;
  const url = usingFallback ? fallbackSrc! : src;
  const loaded = loadedUrl === url;
  const showImage = failure?.src !== src || (usingFallback && !failure.triedFallback);
  const handleError = () => {
    setLoadedUrl(undefined);
    setFailure({ src, triedFallback: usingFallback });
  };

  React.useLayoutEffect(() => setFailure(undefined), [src]);
  React.useLayoutEffect(() => {
    if (imgRef.current?.complete && imgRef.current.naturalWidth > 0) setLoadedUrl(url);
  }, [url]);

  return <div className={`${className} card-art-frame relative aspect-[2/3] w-full max-w-29 overflow-hidden rounded-lg border border-border-contrast bg-muted`}>
    {(!loaded || !showImage) && (placeholder ?? <div
      className="flex h-full w-full flex-col items-center justify-center gap-1 rounded-[11px] bg-gradient-to-b from-[var(--accent-surface)] to-card p-2 text-center text-xs text-foreground"
      style={reversed ? { transform: 'rotate(180deg)' } : undefined}>
      {symbol ? <span className="text-[28px] leading-none text-primary-strong">{symbol}</span> : null}
      <strong className="leading-snug">{title}</strong>
      {subtitle ? <span className="text-[10px] font-semibold text-primary-strong">{subtitle}</span> : null}
    </div>)}
    {showImage && <img ref={imgRef} key={url} className={`card-art-image absolute inset-0 size-full object-cover opacity-0 transition-opacity ${imgClassName ?? ''}${loaded ? ' is-loaded' : ''}`}
      src={url} alt={alt} loading="eager" draggable={false} width={oracle ? 360 : undefined}
      height={oracle ? 540 : undefined} onLoad={() => setLoadedUrl(url)} onError={handleError}
      style={reversed ? { transform: 'rotate(180deg)' } : undefined} />}
  </div>;
}

export function TarotCardFace({ card, index }: { card: DrawnCardItem; index: number; }) {
  const skin = getActiveSkinThemeFromDocument();
  return <CardArtFrame className={tarotArtCardClass} imgClassName="tarot-art-deck-img"
    src={(skin && getSkinTarotCardUrl(skin, index)) || numberedArt('tarot', index)} alt={card.name || '塔罗牌面'}
    title={card.name} subtitle={card.reversed ? '逆位' : '正位'} reversed={Boolean(card.reversed)} />;
}

export function LenormandCardFace({ card, assetId }: { card: DrawnCardItem; assetId: number }) {
  const skin = getActiveSkinThemeFromDocument();
  return <CardArtFrame className="lenormand-art-card transition hover:-translate-y-0.5"
    imgClassName="lenormand-art-deck-img"
    src={(skin && getSkinLenormandCardUrl(skin, assetId)) || numberedArt('lenormand', assetId)} alt={card.name || '雷诺曼牌面'} title={card.name} subtitle={`#${card.id}`} />;
}

export function RuneCardFace({ card, def, art }: {
  card: DrawnCardItem; def?: RuneDefinition; art?: RuneDefinition;
}) {
  const skin = getActiveSkinThemeFromDocument();
  const number = art?.number ?? card.id ?? 1;
  const runeId = art?.id ?? card.runeId ?? def?.id;
  const reversible = card.reversible ?? def?.reversible ?? true;
  const reversed = Boolean(card.reversed && reversible);
  const symbol = card.symbol ?? def?.symbol ?? '᛭';
  const title = def?.nameOldNorse ?? card.name;
  const zhShort = def?.nameZh.split('（')[0] ?? '';

  return <CardArtFrame className="rune-art-card" imgClassName="rune-art-deck-img"
    src={(skin && getSkinRuneCardUrl(skin, number, runeId)) || numberedArt('runes', number)}
    alt={`${title} · ${zhShort || '卢恩符文'}`} title={title}
    subtitle={reversible ? (reversed ? `${zhShort} · 逆位` : zhShort) : `${zhShort} · 正向`} symbol={symbol}
    reversed={reversed} />;
}

export function TraditionalCardFace({ width, doubleSix, name, children }: {
  width: string; doubleSix?: boolean; name: string; children: React.ReactNode;
}) {
  return <div data-double-six={doubleSix ? '' : undefined}
    style={{ display: 'grid', justifyItems: 'center', width: '100%', minWidth: 0, maxWidth: width }}>
    <React.Suspense fallback={<span style={{ fontSize: '0.85rem' }}>{name}</span>}>{children}</React.Suspense>
  </div>;
}

export function CardStageBanner() {
  const [tick, setTick] = React.useState(0);
  const [loadedUrl, setLoadedUrl] = React.useState<string | null>(null);
  const [failedUrl, setFailedUrl] = React.useState<string | null>(null);
  const imgRef = React.useRef<HTMLImageElement | null>(null);

  React.useEffect(() => {
    const sync = () => {
      setFailedUrl(null);
      setTick((t) => t + 1);
    };
    const onControllerChange = () => window.dispatchEvent(new Event('mingyu:remote-skins-loaded'));
    window.addEventListener('mingyu:theme-changed', sync);
    window.addEventListener('mingyu:remote-skins-loaded', sync);
    navigator.serviceWorker?.addEventListener('controllerchange', onControllerChange);
    return () => {
      window.removeEventListener('mingyu:theme-changed', sync);
      window.removeEventListener('mingyu:remote-skins-loaded', sync);
      navigator.serviceWorker?.removeEventListener('controllerchange', onControllerChange);
    };
  }, []);

  const skinId = React.useMemo(() => getActiveSkinThemeFromDocument(), [tick]);
  const bannerUrl = React.useMemo(
    () => (skinId ? getSkinBannerUrl(skinId) : null),
    [skinId, tick],
  );

  React.useLayoutEffect(() => {
    const el = imgRef.current;
    if (bannerUrl && el && el.complete && el.naturalWidth > 0) setLoadedUrl(bannerUrl);
  }, [bannerUrl, failedUrl]);

  if (!bannerUrl || bannerUrl === failedUrl) return null;

  const isLoaded = loadedUrl === bannerUrl;
  return <div className="card-stage-banner relative w-full max-w-120 overflow-hidden rounded-xl border border-border bg-muted shadow-sm" data-testid="divination-skin-banner">
    <img ref={imgRef} key={bannerUrl} src={bannerUrl} alt="" aria-hidden="true" loading="eager" decoding="async"
      draggable={false}
      className={`card-stage-banner-img block w-full h-auto max-h-52.5 object-cover [object-position:center_22%] opacity-0 [transition:opacity_0.2s_ease] max-[680px]:max-h-42${isLoaded ? ' is-loaded' : ''}`}
      onLoad={() => setLoadedUrl(bannerUrl)} onError={() => setFailedUrl(bannerUrl)} />
  </div>;
}

function numberedArt(deck: string, number: number): string {
  return `/cards/${deck}/${String(number).padStart(3, '0')}.webp`;
}
