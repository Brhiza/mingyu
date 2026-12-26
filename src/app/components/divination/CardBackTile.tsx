import * as React from 'react';
import { getActiveSkinThemeFromDocument, getAssetOrigin, getSkinCardBackUrl, getSkinRuneCardBackUrl, getSkinZiweiCardBackUrl } from '../../../web/remote-assets';
import type { CardDeckTheme } from './card-draw-types';

export function CardBackTile({ label, active, deckTheme = 'tarot', backUrl, onClick, fillHeight = false }: {
  label?: string; active?: boolean; deckTheme?: CardDeckTheme; backUrl?: string;
  onClick?: () => void;
  fillHeight?: boolean;
}) {
  const isZiweiCards = deckTheme === 'ziwei-cards';
  const isYapai = deckTheme === 'yapai';
  const { src: defaultBack, fallback: localFallback } = cardBackArtwork(deckTheme);
  const effectiveSrc = isYapai ? defaultBack : (backUrl || defaultBack);
  const [src, setSrc] = React.useState(effectiveSrc);
  const [imgFailed, setImgFailed] = React.useState(false);

  React.useEffect(() => {
    setSrc(effectiveSrc);
    setImgFailed(false);
  }, [effectiveSrc]);

  const showImage = Boolean(src) && !imgFailed;
  const showVectorBack = (isYapai || isZiweiCards) && !showImage;

  const fallbackText =
    deckTheme === 'lenormand'
      ? '雷诺曼'
      : deckTheme === 'oracle'
        ? '神谕'
        : deckTheme === 'runes'
          ? '卢恩'
          : isZiweiCards
            ? '紫微牌'
            : isYapai ? '牙牌' : '塔罗';

  return <div
    role={onClick ? 'button' : undefined}
    tabIndex={onClick ? 0 : undefined}
    aria-label={onClick ? (label ? `抽取${label}` : `抽取${fallbackText}`) : undefined}
    className={`tarot-art-card-back rounded-[11px] border border-[color-mix(in_srgb,_var(--accent)_28%,_var(--border-strong))] [transition:transform_180ms_ease,_box-shadow_180ms_ease]${active ? ' is-active' : ''}${onClick ? ' is-clickable' : ''}`}
    style={{
      width: '100%',
      maxWidth: fillHeight ? '100%' : '116px',
      height: fillHeight ? '100%' : undefined,
      aspectRatio: '2 / 3',
      position: 'relative',
      overflow: 'hidden',
      borderRadius: '11px',
      cursor: onClick ? 'pointer' : undefined,
      boxShadow: active
        ? '0 0 0 2px var(--accent-strong), 0 8px 20px color-mix(in srgb, var(--accent) 24%, transparent)'
        : undefined,
    }}
    onClick={onClick}
    onKeyDown={onClick ? (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        onClick();
      }
    } : undefined}>
    {showVectorBack ? <svg viewBox="0 0 80 120" width="100%" height="100%" preserveAspectRatio="none" role="img"
      aria-label={label ? `${label}牌背` : isZiweiCards ? '紫微牌背' : '牙牌背'} style={{ display: 'block' }}>
      {isZiweiCards ? <>
        <rect width="80" height="120" fill="#173f35" />
        <rect x="5" y="5" width="70" height="110" rx="5" fill="#25594b" stroke="#c4b484" />
        <path d="M10 23V10h13 M57 10h13v13 M10 97v13h13 M57 110h13V97" fill="none" stroke="#c4b484" />
        <circle cx="40" cy="60" r="24" fill="none" stroke="#b5c4a1" strokeDasharray="1 3" />
        <circle cx="40" cy="60" r="17" fill="none" stroke="#c4b484" strokeWidth=".6" />
        <path d="M40 36l4 19 13 5-13 5-4 19-4-19-13-5 13-5z" fill="#e7d7a9" />
        <path d="M40 15l3 5-3 5-3-5z M40 95l3 5-3 5-3-5z" fill="#c4b484" />
      </> : <>
        <rect width="80" height="120" fill="#ae9169" />
        <rect x="3" y="2" width="74" height="113" rx="8" fill="#f4e5c8" stroke="#896944" />
        <rect x="8" y="7" width="64" height="103" rx="5" fill="none" stroke="#c2a47e" />
        <path d="M15 23Q40 9 65 23 M15 29Q40 15 65 29 M15 94Q40 108 65 94 M15 88Q40 102 65 88" fill="none" stroke="#c2a47e" />
        <path d="M40 38l17 20-17 20-17-20z M40 44l12 14-12 14-12-14z" fill="none" stroke="#936847" />
        <path d="M40 52l5 6-5 6-5-6z" fill="#a72d25" />
      </>}
    </svg> : !showImage ? <div className="flex h-full w-full items-center justify-center rounded-[11px] border border-border-strong bg-[var(--accent-surface)] text-xs font-bold text-primary-deep">
      {fallbackText}
    </div> : <img className="tarot-back-deck-img" data-deck-theme={deckTheme} src={src}
      alt={label ? `${label}牌背` : `${fallbackText}牌背`} loading="eager" draggable={false}
      onError={() => {
        if (localFallback && src !== localFallback) {
          setSrc(localFallback);
        } else {
          setImgFailed(true);
        }
      }} style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />}
    {active ? <span className={`card-back-active-pill bottom-1.5 left-1/2 -translate-x-1/2 rounded-full bg-primary-strong px-1.5 text-[10px] font-bold whitespace-nowrap text-primary-foreground shadow-sm absolute pointer-events-none`}>点选</span> : null}
  </div>;
}

// Keep the shared back tile independent of the board artwork module's card catalogues.
export function cardBackArtwork(deck: CardDeckTheme): { src: string; fallback: string } {
  const skin = getActiveSkinThemeFromDocument();
  const remoteSkin = skin && getAssetOrigin() ? skin : null;
  if (deck === 'yapai') return { src: '/cards/yapai/back.webp', fallback: '' };
  if (deck === 'ziwei-cards') {
    const fallback = typeof __MINGYU_LOCAL_ZIWEI_CARDS__ !== 'undefined'
      && Array.isArray(__MINGYU_LOCAL_ZIWEI_CARDS__)
      && __MINGYU_LOCAL_ZIWEI_CARDS__.includes('back.webp') ? '/cards/ziwei-cards/back.webp' : '';
    return { src: (remoteSkin && getSkinZiweiCardBackUrl(remoteSkin)) || fallback, fallback };
  }
  if (deck === 'runes') {
    const fallback = '/cards/runes/back.webp';
    return { src: (remoteSkin && getSkinRuneCardBackUrl(remoteSkin)) || fallback, fallback };
  }
  const fallback = deck === 'oracle' ? '/cards/oracle/back.webp' : '/cards/lenormand/back.webp';
  const src = (remoteSkin && getSkinCardBackUrl(remoteSkin)) || fallback;
  return { src, fallback };
}
