import * as React from 'react';
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp } from 'lucide-react';
import type { GrandTableauLayout } from '../../../systems/lenormand';
import { LENORMAND_SPREAD_LIST } from '../../../systems/lenormand-spreads-meta';
import type { RuneDefinition, RuneSpreadType, ThreeSpreadMode } from '../../../systems/runes';
import type { ZiweiCardDefinition, ZiweiCardDeckScope, ZiweiCardSpread, ZiweiCardThreeMode } from '../../../systems/ziwei-cards';
import type { YapaiSpread, YapaiTile } from '../../../systems/yapai';
import { TAROT_SPREAD_CATEGORIES, TAROT_SPREAD_LIST } from '../../../systems/tarot-spreads-meta';
import { YAPAI_ROUND_SIZE } from '../../../systems/yapai-settings';
import {
  getActiveSkinThemeFromDocument,
  getAssetOrigin,
  getSkinBannerUrl,
  getSkinCardBackUrl,
  getSkinLenormandCardUrl,
  getSkinRuneCardBackUrl,
  getSkinRuneCardUrl,
  getSkinTarotCardUrl,
  getSkinZiweiCardBackUrl,
} from '../../../remote-assets';
import { UiSegmentedControl } from '../shared/UiSegmentedControl';
import { Select } from '../../../components/ui';
import { useVisualBoard } from '../../hooks/useVisualBoard';
import { getDefaultPromptTier, LivePromptAiDock, type PromptTier } from './LivePromptAiDock';
import { useLiveDivinationCalc } from './useLiveDivinationCalc';
import type { DrawnCardItem } from './divination-shared';
import {
  createShuffledLenormandDeck,
  createShuffledRunesDeck,
  createShuffledTarotDeck,
  createShuffledYapaiDeck,
  createShuffledZiweiCardsDeck,
  drawNext,
} from '../../../interactive';

type CardStudioMethod = 'tarot' | 'lenormand' | 'runes' | 'ziwei-cards' | 'yapai';
type CardDeckTheme = CardStudioMethod | 'oracle';

export function CardBackTile({
  label,
  active,
  deckTheme = 'tarot',
  backUrl,
  onClick,
  fillHeight = false,
}: {
  label?: string;
  active?: boolean;
  deckTheme?: CardDeckTheme;
  backUrl?: string;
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

  return (
    <div
      className={`tarot-art-card-back${active ? ' is-active' : ''}${onClick ? ' is-clickable' : ''}`}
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
    >
      {showVectorBack ? (
        <svg
          viewBox="0 0 80 120"
          width="100%"
          height="100%"
          preserveAspectRatio="none"
          role="img"
          aria-label={label ? `${label}牌背` : isZiweiCards ? '紫微牌背' : '牙牌背'}
          style={{ display: 'block' }}
        >
          {isZiweiCards ? (
            <>
              <rect width="80" height="120" fill="#173f35" />
              <rect x="5" y="5" width="70" height="110" rx="5" fill="#25594b" stroke="#c4b484" />
              <path d="M10 23V10h13 M57 10h13v13 M10 97v13h13 M57 110h13V97" fill="none" stroke="#c4b484" />
              <circle cx="40" cy="60" r="24" fill="none" stroke="#b5c4a1" strokeDasharray="1 3" />
              <circle cx="40" cy="60" r="17" fill="none" stroke="#c4b484" strokeWidth=".6" />
              <path d="M40 36l4 19 13 5-13 5-4 19-4-19-13-5 13-5z" fill="#e7d7a9" />
              <path d="M40 15l3 5-3 5-3-5z M40 95l3 5-3 5-3-5z" fill="#c4b484" />
            </>
          ) : (
            <>
              <rect width="80" height="120" fill="#ae9169" />
              <rect x="3" y="2" width="74" height="113" rx="8" fill="#f4e5c8" stroke="#896944" />
              <rect x="8" y="7" width="64" height="103" rx="5" fill="none" stroke="#c2a47e" />
              <path d="M15 23Q40 9 65 23 M15 29Q40 15 65 29 M15 94Q40 108 65 94 M15 88Q40 102 65 88" fill="none" stroke="#c2a47e" />
              <path d="M40 38l17 20-17 20-17-20z M40 44l12 14-12 14-12-14z" fill="none" stroke="#936847" />
              <path d="M40 52l5 6-5 6-5-6z" fill="#a72d25" />
            </>
          )}
        </svg>
      ) : !showImage ? (
        <div className="flex h-full w-full items-center justify-center rounded-[11px] border border-[var(--border-strong)] bg-[var(--accent-surface)] text-xs font-bold text-[var(--accent-deep)]">
          {fallbackText}
        </div>
      ) : (
        <img
          className="tarot-back-deck-img"
          data-deck-theme={deckTheme}
          src={src}
          alt={label ? `${label}牌背` : `${fallbackText}牌背`}
          loading="eager"
          draggable={false}
          onError={() => {
            if (localFallback && src !== localFallback) {
              setSrc(localFallback);
            } else {
              setImgFailed(true);
            }
          }}
          style={{
            width: '100%',
            height: '100%',
            objectFit: 'cover',
            display: 'block',
          }}
        />
      )}
      {active ? <span className="card-back-active-pill">点选</span> : null}
    </div>
  );
}

function findNearestAvailableIndex(
  fanCount: number,
  pickedSet: ReadonlySet<number>,
  target: number,
  preferDir: 1 | -1 = 1,
): number | null {
  if (fanCount <= 0) return null;
  const clamped = Math.max(0, Math.min(fanCount - 1, Math.round(target)));
  if (!pickedSet.has(clamped)) return clamped;
  for (let offset = 1; offset < fanCount; offset += 1) {
    const first = clamped + preferDir * offset;
    if (first >= 0 && first < fanCount && !pickedSet.has(first)) return first;
    const second = clamped - preferDir * offset;
    if (second >= 0 && second < fanCount && !pickedSet.has(second)) return second;
  }
  return null;
}

function findNextAvailableIndex(
  fanCount: number,
  pickedSet: ReadonlySet<number>,
  current: number,
  dir: -1 | 1,
): number {
  for (let i = current + dir; i >= 0 && i < fanCount; i += dir) {
    if (!pickedSet.has(i)) return i;
  }
  return current;
}

export function ScrollableCardDeckPanel({
  fanCount,
  pickedIndices,
  isShuffling,
  isBusy,
  shuffleSeed,
  nextPositionName,
  deckTheme = 'tarot',
  backUrl,
  onPickCard,
  onShuffle,
  onActiveIndexChange,
}: {
  fanCount: number;
  pickedIndices: readonly number[];
  isShuffling: boolean;
  isBusy: boolean;
  shuffleSeed: number;
  nextPositionName: string;
  deckTheme?: CardDeckTheme;
  backUrl?: string;
  onPickCard: (fanIndex: number) => void;
  onShuffle: () => void;
  onActiveIndexChange?: (index: number | null) => void;
}) {
  const stageRef = React.useRef<HTMLDivElement | null>(null);
  const wheelCooldownRef = React.useRef(0);
  const suppressClickUntilRef = React.useRef(0);
  const dragRef = React.useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    startIndex: number;
    dragged: boolean;
    lockedAxis: 'x' | 'y' | null;
    stageWidth: number;
  } | null>(null);

  const pickedSet = React.useMemo(() => new Set(pickedIndices), [pickedIndices]);
  const [activeIndex, setActiveIndex] = React.useState<number | null>(() =>
    findNearestAvailableIndex(fanCount, new Set(pickedIndices), Math.floor((fanCount - 1) / 2), 1),
  );
  const [isScrubbing, setIsScrubbing] = React.useState(false);

  const mid = Math.max((fanCount - 1) / 2, 0.5);

  // 洗牌或牌数变化时重置到居中的未抽牌
  React.useEffect(() => {
    setActiveIndex(
      findNearestAvailableIndex(fanCount, pickedSet, Math.floor((fanCount - 1) / 2), 1),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shuffleSeed, fanCount]);

  // 当前弹起牌被抽走或越界时，自动切换至最近未抽牌
  React.useEffect(() => {
    setActiveIndex((prev) => {
      if (prev !== null && prev >= 0 && prev < fanCount && !pickedSet.has(prev)) {
        return prev;
      }
      const fallbackTarget = prev ?? Math.floor((fanCount - 1) / 2);
      return findNearestAvailableIndex(fanCount, pickedSet, fallbackTarget, 1);
    });
  }, [fanCount, pickedSet]);

  React.useEffect(() => {
    onActiveIndexChange?.(activeIndex);
  }, [activeIndex, onActiveIndexChange]);

  const stepFocus = (dir: -1 | 1) => {
    if (isShuffling || isBusy || activeIndex === null) return;
    const next = findNextAvailableIndex(fanCount, pickedSet, activeIndex, dir);
    if (next !== activeIndex) {
      setActiveIndex(next);
    }
  };

  const prevDisabled =
    isShuffling ||
    isBusy ||
    activeIndex === null ||
    findNextAvailableIndex(fanCount, pickedSet, activeIndex, -1) === activeIndex;
  const nextDisabled =
    isShuffling ||
    isBusy ||
    activeIndex === null ||
    findNextAvailableIndex(fanCount, pickedSet, activeIndex, 1) === activeIndex;

  const remainingCount = Math.max(fanCount - pickedIndices.length, 0);

  return (
    <div className="tarot-arc-fan-panel">
      <div className="tarot-arc-fan-head">
        <div className="card-deck-active-status">
          <span className="tarot-arc-fan-hint">{`待抽：${nextPositionName}`}</span>
          <span className="card-deck-active-badge" data-testid="deck-active-badge">
            {isShuffling
              ? '洗牌中…'
              : activeIndex !== null
                ? `${activeIndex + 1}/${fanCount}`
                : '已抽完'}
          </span>
        </div>
        <div className="card-deck-head-actions">
          <button
            type="button"
            className="card-deck-step-btn"
            aria-label="切到上一张"
            disabled={prevDisabled}
            onClick={() => stepFocus(-1)}
          >
            <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            className="card-deck-step-btn"
            aria-label="切到下一张"
            disabled={nextDisabled}
            onClick={() => stepFocus(1)}
          >
            <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            disabled={isShuffling || isBusy}
            className="ritual-mini-btn card-shuffle-trigger"
            onClick={onShuffle}
          >
            {isShuffling ? '洗牌中…' : '洗牌'}
          </button>
        </div>
      </div>

      {isShuffling ? (
        <div className="card-shuffle-orbit" aria-label="洗牌切牌动画">
          {[0, 1, 2, 3, 4].map((idx) => (
            <span
              key={idx}
              className="card-shuffle-flying"
              style={{ '--shuffle-idx': idx } as React.CSSProperties}
            >
              <CardBackTile deckTheme={deckTheme} backUrl={backUrl} fillHeight />
            </span>
          ))}
        </div>
      ) : (
        <div className="card-deck-rail-wrap">
          <div
            ref={stageRef}
            className={`card-deck-fan-stage${isScrubbing ? ' is-scrubbing' : ''}`}
            tabIndex={0}
            role="slider"
            aria-label="滑动切换弹起的牌"
            aria-valuemin={1}
            aria-valuemax={fanCount}
            aria-valuenow={activeIndex !== null ? activeIndex + 1 : undefined}
            onKeyDown={(e) => {
              if (e.key === 'ArrowLeft') {
                e.preventDefault();
                stepFocus(-1);
              } else if (e.key === 'ArrowRight') {
                e.preventDefault();
                stepFocus(1);
              } else if ((e.key === 'Enter' || e.key === ' ') && activeIndex !== null && !isBusy) {
                e.preventDefault();
                onPickCard(activeIndex);
              }
            }}
            onWheel={(e) => {
              const absX = Math.abs(e.deltaX);
              const absY = Math.abs(e.deltaY);
              const isHorizontal = (absX > absY && absX > 4) || (e.shiftKey && absY > 4);
              if (!isHorizontal) return;
              e.preventDefault();
              const now = Date.now();
              if (now - wheelCooldownRef.current < 45) return;
              wheelCooldownRef.current = now;
              const delta = absX >= absY ? e.deltaX : e.deltaY;
              stepFocus(delta > 0 ? 1 : -1);
            }}
            onPointerDown={(e) => {
              suppressClickUntilRef.current = 0;
              if (isShuffling || isBusy || activeIndex === null) return;
              if (e.pointerType === 'mouse' && e.button !== 0) return;
              const rect = stageRef.current?.getBoundingClientRect();
              dragRef.current = {
                pointerId: e.pointerId,
                startX: e.clientX,
                startY: e.clientY,
                startIndex: activeIndex,
                dragged: false,
                lockedAxis: null,
                stageWidth: rect?.width ?? 320,
              };
            }}
            onPointerMove={(e) => {
              const drag = dragRef.current;
              if (!drag || drag.pointerId !== e.pointerId) return;
              const dx = e.clientX - drag.startX;
              const dy = e.clientY - drag.startY;
              if (drag.lockedAxis === null) {
                if (Math.abs(dy) > 8 && Math.abs(dy) > Math.abs(dx)) {
                  drag.lockedAxis = 'y';
                  return;
                }
                if (Math.abs(dx) > 6 && Math.abs(dx) >= Math.abs(dy)) {
                  drag.lockedAxis = 'x';
                  drag.dragged = true;
                  setIsScrubbing(true);
                  try {
                    stageRef.current?.setPointerCapture(e.pointerId);
                  } catch {
                    // 忽略不支持 pointer capture 的环境
                  }
                } else {
                  return;
                }
              }
              if (drag.lockedAxis !== 'x') return;
              const pxPerCard = Math.max(
                4,
                Math.min(18, Math.max(drag.stageWidth - 60, 160) / Math.max(fanCount - 1, 1)),
              );
              const deltaCards = Math.round(dx / pxPerCard);
              const rawTarget = Math.max(0, Math.min(fanCount - 1, drag.startIndex + deltaCards));
              const preferDir: 1 | -1 = deltaCards >= 0 ? 1 : -1;
              const resolved = findNearestAvailableIndex(fanCount, pickedSet, rawTarget, preferDir);
              if (resolved !== null) {
                setActiveIndex(resolved);
              }
            }}
            onPointerUp={(e) => {
              const drag = dragRef.current;
              if (!drag || drag.pointerId !== e.pointerId) return;
              if (drag.dragged) {
                suppressClickUntilRef.current = Date.now() + 260;
              }
              setIsScrubbing(false);
              dragRef.current = null;
              try {
                if (stageRef.current?.hasPointerCapture?.(e.pointerId)) {
                  stageRef.current.releasePointerCapture(e.pointerId);
                }
              } catch {
                // 忽略释放异常
              }
            }}
            onPointerCancel={(e) => {
              const drag = dragRef.current;
              if (!drag || drag.pointerId !== e.pointerId) return;
              if (drag.dragged) {
                suppressClickUntilRef.current = Date.now() + 260;
              }
              setIsScrubbing(false);
              dragRef.current = null;
            }}
          >
            <div key={shuffleSeed} className="card-deck-fan-canvas">
              {Array.from({ length: fanCount }, (_, f) => {
                const offset = (f - mid) / mid;
                const angle = offset * 11;
                const lift = offset * offset * 9;
                const distFromCenter = Math.abs(f - mid) / mid;
                const cardRatio = fanCount > 1 ? f / (fanCount - 1) : 0.5;
                const isPicked = pickedSet.has(f);
                const isFocused = !isPicked && activeIndex === f;
                const dist = activeIndex !== null ? Math.abs(f - activeIndex) : 999;
                const neighborLift = !isFocused && !isPicked ? (dist === 1 ? -6 : dist === 2 ? -2 : 0) : 0;

                return (
                  <button
                    key={f}
                    type="button"
                    disabled={isPicked || isBusy}
                    data-active={isFocused ? 'true' : undefined}
                    className={`tarot-arc-fan-card${isPicked ? ' is-picked' : ''}${
                      isFocused ? ' is-focused' : ''
                    }`}
                    style={
                      {
                        '--card-ratio': cardRatio.toFixed(5),
                        '--fan-angle': `${angle.toFixed(1)}deg`,
                        '--fan-drop': `${lift.toFixed(1)}px`,
                        '--neighbor-lift': `${neighborLift}px`,
                        '--fan-delay': `${Math.round(distFromCenter * 180)}ms`,
                        zIndex: f + 1,
                      } as React.CSSProperties
                    }
                    aria-label={
                      isPicked
                        ? '此牌已抽取'
                        : isFocused
                          ? `翻开已弹起的第 ${f + 1} 张牌`
                          : `弹起牌堆第 ${f + 1} 张牌`
                    }
                    onClick={() => {
                      if (Date.now() < suppressClickUntilRef.current || isPicked || isBusy) return;
                      if (f === activeIndex) {
                        onPickCard(f);
                      } else {
                        setActiveIndex(f);
                      }
                    }}
                  >
                    <span className="tarot-arc-fan-card-inner is-blooming">
                      <CardBackTile deckTheme={deckTheme} backUrl={backUrl} fillHeight />
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
          <div className="card-deck-swipe-tip">
            左右滑动切牌 · 点击弹起牌翻开
          </div>
        </div>
      )}
    </div>
  );
}

function CardArtFrame({
  className,
  src,
  alt,
  title,
  subtitle,
  symbol,
  imgClassName,
  reversed = false,
}: {
  className: string;
  src: string;
  alt: string;
  title: string;
  subtitle?: string;
  symbol?: string;
  imgClassName: string;
  reversed?: boolean;
}) {
  const imgRef = React.useRef<HTMLImageElement | null>(null);
  const [loaded, setLoaded] = React.useState(false);
  const [failed, setFailed] = React.useState(false);

  React.useLayoutEffect(() => {
    setFailed(false);
    const el = imgRef.current;
    if (el && el.complete) {
      if (el.naturalWidth > 0) {
        setLoaded(true);
      } else {
        setLoaded(false);
        setFailed(true);
      }
      return;
    }
    setLoaded(false);
  }, [src]);

  return (
    <div
      className={className}
      style={{
        width: '100%',
        maxWidth: '116px',
        aspectRatio: '2 / 3',
        position: 'relative',
        overflow: 'hidden',
        borderRadius: '11px',
        background: 'var(--surface-soft)',
        border: '1px solid var(--border-contrast)',
      }}
    >
      {!loaded || failed ? (
        <div
          className="flex h-full w-full flex-col items-center justify-center gap-1 rounded-[11px] bg-gradient-to-b from-[var(--accent-surface)] to-[var(--surface-base)] p-2 text-center text-xs text-[var(--text-strong)]"
          style={reversed ? { transform: 'rotate(180deg)' } : undefined}
        >
          {symbol ? (
            <span className="text-[28px] leading-none text-[var(--accent-strong)]">{symbol}</span>
          ) : null}
          <strong className="leading-snug">{title}</strong>
          {subtitle ? <span className="text-[10px] font-semibold text-[var(--accent-strong)]">{subtitle}</span> : null}
        </div>
      ) : null}
      {!failed ? (
        <img
          ref={imgRef}
          className={imgClassName}
          src={src}
          alt={alt}
          loading="eager"
          draggable={false}
          onLoad={() => setLoaded(true)}
          onError={() => setFailed(true)}
          style={{
            position: 'absolute',
            inset: 0,
            width: '100%',
            height: '100%',
            objectFit: 'cover',
            display: 'block',
            opacity: loaded ? 1 : 0,
            transition: 'opacity 0.18s ease',
            transform: reversed ? 'rotate(180deg)' : undefined,
          }}
        />
      ) : null}
    </div>
  );
}

function TarotCardFace({
  card,
  index,
}: {
  card: DrawnCardItem;
  index: number;
}) {
  const skin = getActiveSkinThemeFromDocument();
  return (
    <CardArtFrame
      className="tarot-art-card"
      imgClassName="tarot-art-deck-img"
      src={(skin && getSkinTarotCardUrl(skin, index)) || numberedArt('tarot', index)}
      alt={card.name || '塔罗牌面'}
      title={card.name}
      subtitle={card.reversed ? '逆位' : '正位'}
      reversed={Boolean(card.reversed)}
    />
  );
}

function LenormandCardFace({ card, assetId }: { card: DrawnCardItem; assetId: number }) {
  const skin = getActiveSkinThemeFromDocument();
  return (
    <CardArtFrame
      className="lenormand-art-card"
      imgClassName="lenormand-art-deck-img"
      src={(skin && getSkinLenormandCardUrl(skin, assetId)) || numberedArt('lenormand', assetId)}
      alt={card.name || '雷诺曼牌面'}
      title={card.name}
      subtitle={`#${card.id}`}
    />
  );
}

function RuneCardFace({ card, def, art }: {
  card: DrawnCardItem;
  def?: RuneDefinition;
  art?: RuneDefinition;
}) {
  const skin = getActiveSkinThemeFromDocument();
  const number = art?.number ?? card.id ?? 1;
  const runeId = art?.id ?? card.runeId ?? def?.id;
  const reversible = card.reversible ?? def?.reversible ?? true;
  const reversed = Boolean(card.reversed && reversible);
  const symbol = card.symbol ?? def?.symbol ?? '᛭';
  const title = def?.nameOldNorse ?? card.name;
  const zhShort = def?.nameZh.split('（')[0] ?? '';

  return (
    <CardArtFrame
      className="rune-art-card"
      imgClassName="rune-art-deck-img"
      src={(skin && getSkinRuneCardUrl(skin, number, runeId)) || numberedArt('runes', number)}
      alt={`${title} · ${zhShort || '卢恩符文'}`}
      title={title}
      subtitle={reversible ? (reversed ? `${zhShort} · 逆位` : zhShort) : `${zhShort} · 正向`}
      symbol={symbol}
      reversed={reversed}
    />
  );
}

function TraditionalCardFace<Definition>({ loadFace, definition, width, doubleSix, name }: {
  loadFace: (definition: Definition) => Promise<HTMLElement>;
  definition: Definition;
  width: string;
  doubleSix?: boolean;
  name: string;
}) {
  const host = React.useRef<HTMLDivElement | null>(null);
  React.useEffect(() => {
    let current = true;
    void loadFace(definition).then((face) => {
      if (current) host.current?.replaceChildren(face);
    }, () => {
      if (current && host.current) host.current.textContent = name;
    });
    return () => { current = false; };
  }, [definition, loadFace, name]);
  return (
    <div
      ref={host}
      data-double-six={doubleSix ? '' : undefined}
      style={{ display: 'grid', justifyItems: 'center', width: '100%', minWidth: 0, maxWidth: width }}
    />
  );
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
    if (bannerUrl && el && el.complete && el.naturalWidth > 0) {
      setLoadedUrl(bannerUrl);
    }
  }, [bannerUrl, failedUrl]);

  if (!bannerUrl || bannerUrl === failedUrl) return null;

  const isLoaded = loadedUrl === bannerUrl;
  return (
    <div className="card-stage-banner" data-testid="divination-skin-banner">
      <img
        ref={imgRef}
        key={bannerUrl}
        src={bannerUrl}
        alt=""
        aria-hidden="true"
        loading="eager"
        decoding="async"
        draggable={false}
        className={`card-stage-banner-img${isLoaded ? ' is-loaded' : ''}`}
        onLoad={() => setLoadedUrl(bannerUrl)}
        onError={() => setFailedUrl(bannerUrl)}
      />
    </div>
  );
}

export function waitForCardBatch(signal: AbortSignal, delay = 110): Promise<void> {
  if (signal.aborted) return Promise.resolve();
  return new Promise((resolve) => {
    const finish = () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', finish);
      resolve();
    };
    const timer = setTimeout(finish, delay);
    signal.addEventListener('abort', finish, { once: true });
  });
}

export function applyManualRuneSelection(
  drawn: readonly DrawnCardItem[],
  slotIndex: number,
  picked: {
    id: number;
    name: string;
    rawName?: string;
    runeId?: string;
    symbol?: string;
    reversible?: boolean;
  },
): DrawnCardItem[] {
  const next = [...drawn];
  const prevAtI = next[slotIndex]!;
  const dupIdx = next.findIndex((c, idx) => idx !== slotIndex && c.id === picked.id);
  const swappedFrom = dupIdx >= 0 ? next[dupIdx]! : undefined;
  if (dupIdx >= 0) {
    next[dupIdx] = {
      ...next[dupIdx]!,
      id: prevAtI.id,
      name: prevAtI.name,
      runeId: prevAtI.runeId,
      symbol: prevAtI.symbol,
      reversible: prevAtI.reversible,
      reversed: prevAtI.reversible === false ? false : prevAtI.reversed,
    };
  }
  next[slotIndex] = {
    ...prevAtI,
    id: picked.id,
    name: picked.rawName ?? picked.name,
    runeId: picked.runeId,
    symbol: picked.symbol,
    reversible: picked.reversible,
    reversed: picked.reversible === false
      ? false
      : swappedFrom
        ? Boolean(swappedFrom.reversed)
        : Boolean(prevAtI.reversed),
  };
  return next;
}

interface CardDrawStudioProps {
  method: CardStudioMethod;
  showSubmitButton?: boolean;
  buildPayload: () => Record<string, unknown>;
  question?: string;
  onChangeQuestion?: (next: string) => void;
  tarotSpreadId: string;
  tarotDeckScope: 'all' | 'major';
  tarotDrawMode: 'interactive' | 'random' | 'manual';
  tarotReversalMode: 'realistic' | 'balanced' | 'upright-only';
  tarotDrawnCards: DrawnCardItem[];
  lenormandSpreadId: string;
  lenormandGrandTableauLayout: GrandTableauLayout;
  lenormandDrawMode: 'interactive' | 'random' | 'manual';
  lenormandDrawnCards: DrawnCardItem[];
  runesSpread: RuneSpreadType;
  runesThreeMode: ThreeSpreadMode;
  runesAllowReversed: boolean;
  runesDrawMode: 'interactive' | 'random' | 'manual';
  runesDrawnCards: DrawnCardItem[];
  ziweiCardsSpread: ZiweiCardSpread;
  ziweiCardsThreeMode: ZiweiCardThreeMode;
  ziweiCardsDeckScope: ZiweiCardDeckScope;
  ziweiCardsEnableSihua: boolean;
  ziweiCardsDrawMode: 'interactive' | 'random' | 'manual';
  ziweiCardsDrawnCards: DrawnCardItem[];
  yapaiSpread: YapaiSpread;
  yapaiDrawMode: 'interactive' | 'random' | 'manual';
  yapaiDrawnCards: DrawnCardItem[];
  onChangeTarotSpreadId: (id: string) => void;
  onChangeTarotDeckScope: (scope: 'all' | 'major') => void;
  onChangeTarotDrawMode: (mode: 'interactive' | 'random' | 'manual') => void;
  onChangeTarotReversalMode: (mode: 'realistic' | 'balanced' | 'upright-only') => void;
  onChangeTarotDrawnCards: (cards: DrawnCardItem[]) => void;
  onChangeLenormandSpreadId: (id: string) => void;
  onChangeLenormandGrandTableauLayout: (layout: GrandTableauLayout) => void;
  onChangeLenormandDrawMode: (mode: 'interactive' | 'random' | 'manual') => void;
  onChangeLenormandDrawnCards: (cards: DrawnCardItem[]) => void;
  onChangeRunesSpread: (id: RuneSpreadType) => void;
  onChangeRunesThreeMode: (mode: ThreeSpreadMode) => void;
  onChangeRunesAllowReversed: (allow: boolean) => void;
  onChangeRunesDrawMode: (mode: 'interactive' | 'random' | 'manual') => void;
  onChangeRunesDrawnCards: (cards: DrawnCardItem[]) => void;
  onChangeZiweiCardsSpread: (next: ZiweiCardSpread) => void;
  onChangeZiweiCardsThreeMode: (next: ZiweiCardThreeMode) => void;
  onChangeZiweiCardsDeckScope: (next: ZiweiCardDeckScope) => void;
  onChangeZiweiCardsEnableSihua: (next: boolean) => void;
  onChangeZiweiCardsDrawMode: (next: 'interactive' | 'random' | 'manual') => void;
  onChangeZiweiCardsDrawnCards: (next: DrawnCardItem[]) => void;
  onChangeYapaiSpread: (next: YapaiSpread) => void;
  onChangeYapaiDrawMode: (next: 'interactive' | 'random' | 'manual') => void;
  onChangeYapaiDrawnCards: (next: DrawnCardItem[]) => void;
}

type DrawMode = CardDrawStudioProps['tarotDrawMode'];
type DrawOptions = NonNullable<Parameters<typeof drawNext>[4]>;
type ShuffledDeck = NonNullable<DrawOptions['preShuffledDeck']>;
type ManualCard = Pick<DrawnCardItem, 'id' | 'name' | 'cardId' | 'runeId' | 'symbol' | 'reversible'> & {
  rawName?: string;
  major?: boolean;
};
type Spread = { id: string; name: string; cardCount: number; positions: readonly string[] };
type CardDeck = {
  cards: readonly ManualCard[];
  spreads: (mode?: ThreeSpreadMode) => readonly Spread[];
  renderFace: (card: DrawnCardItem) => React.ReactNode;
};
type DeckSettings = {
  spreadId: string;
  mode: DrawMode;
  drawn: DrawnCardItem[];
  updateDrawnCards: (cards: DrawnCardItem[]) => void;
  changeMode: (mode: DrawMode) => void;
  changeSpread: (id: string) => void;
  drawOptions?: DrawOptions;
  majorOnly?: boolean;
  threeMode?: ThreeSpreadMode;
};
type DeckStrategy = {
  name: string;
  load: () => Promise<CardDeck>;
  bind: (props: CardDrawStudioProps) => DeckSettings;
  shuffle: (options: DrawOptions) => Promise<ShuffledDeck>;
  controls?: (props: CardDrawStudioProps, reset: () => void, className: string) => React.ReactNode;
  unit?: string;
  previewLimit?: number;
  manualPreviewLimit?: number;
  supportsReversal?: boolean;
  canReverse?: (card: DrawnCardItem) => boolean;
  manualPick?: typeof replaceManualCard;
  uniqueManualCards?: boolean;
  tracksRandomPicks?: boolean;
  indexedRandomDraw?: boolean;
  roundSize?: (spreadId: string) => number | undefined;
  hideBanner?: boolean;
  spreadCountLabel?: (spread: Spread) => string;
  categories?: typeof TAROT_SPREAD_CATEGORIES;
};

function numberedArt(deck: string, number: number): string {
  return `/cards/${deck}/${String(number).padStart(3, '0')}.webp`;
}

// Keep the shared back tile independent of the board artwork module's card catalogues.
function cardBackArtwork(deck: CardDeckTheme): { src: string; fallback: string } {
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
  const src = (remoteSkin && getSkinCardBackUrl(remoteSkin)) || '/cards/lenormand/back.webp';
  return { src, fallback: src };
}

function replaceManualCard(
  drawn: readonly DrawnCardItem[],
  index: number,
  picked: ManualCard,
  roundSize?: number,
): DrawnCardItem[] {
  const next = [...drawn];
  const previous = next[index]!;
  if (roundSize) {
    const first = Math.floor(index / roundSize) * roundSize;
    const swap = next.findIndex((card, slot) => slot >= first && slot < first + roundSize && card.id === picked.id);
    if (swap >= 0) next[swap] = { ...next[swap]!, id: previous.id, name: previous.name };
  }
  next[index] = {
    ...previous, id: picked.id, name: picked.name,
    ...(picked.cardId ? { cardId: picked.cardId } : {}),
  };
  return next;
}

function slotSpreads<Id extends string>(
  configs: Record<Id, { nameZh: string; count: number; slots: (mode?: ThreeSpreadMode) => readonly { name: string }[] }>,
  threeMode?: ThreeSpreadMode,
): Spread[] {
  return (Object.keys(configs) as Id[]).map((id) => {
    const cfg = configs[id];
    return {
      id, name: cfg.nameZh, cardCount: cfg.count,
      positions: cfg.slots(id === 'three' ? threeMode : undefined).map(({ name }) => name),
    };
  });
}

async function loadZiweiCardFace(star: ZiweiCardDefinition) {
  const { createZiweiCardFace } = await import('../../../web-boards/ziwei-cards-board');
  return createZiweiCardFace(star, { size: 'sm' });
}

async function loadYapaiTileFace(tile: YapaiTile) {
  const { createYapaiTileFace } = await import('../../../web-boards/yapai-board');
  return createYapaiTileFace(tile, { size: 'md' });
}

const cardDeckStrategies: Record<CardStudioMethod, DeckStrategy> = {
  tarot: {
    name: '塔罗',
    categories: TAROT_SPREAD_CATEGORIES,
    supportsReversal: true,
    controls: renderTarotControls,
    async load() {
      const { default: data } = await import('../../../systems/tarot-data.json');
      const cards = data.cards.map((card, index) => ({ id: index + 1, name: card.name, major: index < 22 }));
      return {
        cards,
        spreads: () => TAROT_SPREAD_LIST,
        renderFace: (card) => {
          const index = Number.isInteger(card.id) && cards[card.id - 1] ? card.id - 1
            : Math.max(0, cards.findIndex(({ name }) => name === card.name.trim()));
          return <TarotCardFace card={card} index={index} />;
        },
      };
    },
    bind: (p) => ({
      spreadId: p.tarotSpreadId, mode: p.tarotDrawMode, drawn: p.tarotDrawnCards,
      updateDrawnCards: p.onChangeTarotDrawnCards, changeMode: p.onChangeTarotDrawMode,
      changeSpread: p.onChangeTarotSpreadId, majorOnly: p.tarotDeckScope === 'major',
      drawOptions: { majorOnly: p.tarotDeckScope === 'major', reversalMode: p.tarotReversalMode },
    }),
    shuffle: createShuffledTarotDeck,
  },
  lenormand: {
    name: '雷诺曼',
    controls: renderLenormandControls,
    async load() {
      const { default: data } = await import('../../../systems/lenormand-data.json');
      const cards = data.cards.map(({ id, name }) => ({ id, name }));
      return {
        cards,
        spreads: () => LENORMAND_SPREAD_LIST,
        renderFace: (card) => {
          const assetId = Number.isInteger(card.id) && cards[card.id - 1] ? card.id
            : cards.find(({ name }) => name === card.name.trim())?.id ?? 1;
          return <LenormandCardFace card={card} assetId={assetId} />;
        },
      };
    },
    bind: (p) => ({
      spreadId: p.lenormandSpreadId, mode: p.lenormandDrawMode, drawn: p.lenormandDrawnCards,
      updateDrawnCards: p.onChangeLenormandDrawnCards, changeMode: p.onChangeLenormandDrawMode,
      changeSpread: p.onChangeLenormandSpreadId,
    }),
    shuffle: () => createShuffledLenormandDeck(),
  },
  runes: {
    name: '卢恩',
    unit: '枚',
    manualPreviewLimit: 9,
    supportsReversal: true,
    tracksRandomPicks: true,
    canReverse: (card) => card.reversible !== false,
    manualPick: applyManualRuneSelection,
    controls: renderRuneControls,
    async load() {
      const { ELDER_FUTHARK_RUNES, RUNE_MAP, RUNE_SPREADS } = await import('../../../systems/runes');
      return {
        cards: ELDER_FUTHARK_RUNES.map((rune) => ({
          id: rune.number, runeId: rune.id, rawName: rune.nameOldNorse,
          name: `${rune.symbol} ${rune.nameOldNorse} · ${rune.nameZh.split('（')[0]}`,
          symbol: rune.symbol, reversible: rune.reversible,
        })),
        spreads: (mode) => slotSpreads(RUNE_SPREADS, mode),
        renderFace: (card) => {
          const def = ELDER_FUTHARK_RUNES[card.id - 1];
          const id = card.runeId ?? def?.id;
          const name = card.name.trim().toLowerCase();
          const art = (id ? RUNE_MAP.get(id.trim().toLowerCase()) : undefined) ?? def
            ?? ELDER_FUTHARK_RUNES.find((rune) => [rune.nameOldNorse.toLowerCase(), rune.nameZh.toLowerCase(), rune.id].includes(name));
          return <RuneCardFace card={card} def={def} art={art} />;
        },
      };
    },
    bind: (p) => ({
      spreadId: p.runesSpread, mode: p.runesDrawMode, drawn: p.runesDrawnCards,
      updateDrawnCards: p.onChangeRunesDrawnCards, changeMode: p.onChangeRunesDrawMode,
      changeSpread: (id) => p.onChangeRunesSpread(id as RuneSpreadType), threeMode: p.runesThreeMode,
      drawOptions: { threeMode: p.runesThreeMode, allowReversed: p.runesAllowReversed },
    }),
    shuffle: createShuffledRunesDeck,
  },
  'ziwei-cards': {
    name: '紫微牌',
    tracksRandomPicks: true,
    indexedRandomDraw: true,
    uniqueManualCards: true,
    controls: renderZiweiControls,
    async load() {
      const { ZIWEI_CARDS, ZIWEI_CARD_SPREADS } = await import('../../../systems/ziwei-cards');
      return {
        cards: ZIWEI_CARDS.map((card) => ({
          id: card.number, cardId: card.id, name: card.nameZh, major: card.group === 'major',
        })),
        spreads: (mode) => slotSpreads(ZIWEI_CARD_SPREADS, mode),
        renderFace: (card) => {
          const star = ZIWEI_CARDS.find((item) => card.cardId ? item.id === card.cardId : item.number === card.id);
          return star ? (
            <TraditionalCardFace
              key={star.id}
              name={card.name}
              width="116px"
              definition={star}
              loadFace={loadZiweiCardFace}
            />
          ) : null;
        },
      };
    },
    bind: (p) => ({
      spreadId: p.ziweiCardsSpread, mode: p.ziweiCardsDrawMode, drawn: p.ziweiCardsDrawnCards,
      updateDrawnCards: p.onChangeZiweiCardsDrawnCards, changeMode: p.onChangeZiweiCardsDrawMode,
      changeSpread: (id) => p.onChangeZiweiCardsSpread(id as ZiweiCardSpread),
      majorOnly: p.ziweiCardsDeckScope === 'major', threeMode: p.ziweiCardsThreeMode,
      drawOptions: { ziweiDeckScope: p.ziweiCardsDeckScope, ziweiThreeMode: p.ziweiCardsThreeMode },
    }),
    shuffle: ({ ziweiDeckScope }) => createShuffledZiweiCardsDeck({ deckScope: ziweiDeckScope }),
  },
  yapai: {
    name: '牙牌神数',
    previewLimit: 9,
    tracksRandomPicks: true,
    indexedRandomDraw: true,
    uniqueManualCards: true,
    hideBanner: true,
    roundSize: (spread) => spread === 'classical-full' ? YAPAI_ROUND_SIZE : undefined,
    spreadCountLabel: (spread) => spread.id === 'classical-full' ? '32 牌 × 3 轮' : `${spread.cardCount} 牌`,
    async load() {
      const { YAPAI_SPREADS, YAPAI_TILES } = await import('../../../systems/yapai');
      const spreads = Object.entries(YAPAI_SPREADS).map(([id, cfg]) => ({
        id, name: cfg.nameZh, cardCount: cfg.count,
        positions: cfg.groups.flatMap((group) => group.indices.map((_, index) => `${group.nameZh}${index + 1}`)),
      }));
      return {
        cards: YAPAI_TILES.map((tile) => ({ id: tile.id, name: tile.nameZh })),
        spreads: () => spreads,
        renderFace: (card) => {
          const tile = YAPAI_TILES.find((item) => item.id === card.id);
          return tile ? (
            <TraditionalCardFace
              key={tile.id}
              name={card.name}
              width="3.625rem"
              doubleSix={tile.topPip === 6 && tile.bottomPip === 6}
              definition={tile}
              loadFace={loadYapaiTileFace}
            />
          ) : null;
        },
      };
    },
    bind: (p) => ({
      spreadId: p.yapaiSpread, mode: p.yapaiDrawMode, drawn: p.yapaiDrawnCards,
      updateDrawnCards: p.onChangeYapaiDrawnCards, changeMode: p.onChangeYapaiDrawMode,
      changeSpread: (id) => p.onChangeYapaiSpread(id as YapaiSpread),
    }),
    shuffle: () => createShuffledYapaiDeck(),
  },
};

export function createCardDeckLoader<T>(load: (method: CardStudioMethod) => Promise<T>) {
  const pending = new Map<CardStudioMethod, Promise<T>>();
  return (method: CardStudioMethod) => {
    const existing = pending.get(method);
    if (existing) return existing;
    const next = load(method).catch((error) => {
      pending.delete(method);
      throw error;
    });
    pending.set(method, next);
    return next;
  };
}

export const loadCardStudioDeck = createCardDeckLoader((method) => cardDeckStrategies[method].load());

export function CardDrawStudio(props: CardDrawStudioProps) {
  // Key the loading and drawing lifecycle together so switching decks cancels an old draw.
  return <CardDeckLoader key={props.method} {...props} />;
}

function CardDeckLoader(props: CardDrawStudioProps) {
  const [deck, setDeck] = React.useState<CardDeck | null>(null);
  const [failed, setFailed] = React.useState(false);
  const [attempt, setAttempt] = React.useState(0);
  React.useEffect(() => {
    let current = true;
    void loadCardStudioDeck(props.method).then(
      (value) => { if (current) setDeck(value); },
      () => { if (current) setFailed(true); },
    );
    return () => { current = false; };
  }, [attempt, props.method]);

  if (deck) return <LoadedCardDrawStudio {...props} deck={deck} />;
  return (
    <div className="card-table-app" data-card-studio-method={props.method}>
      {failed ? (
        <div className="workspace-ui-form-error live-chart-error">
          <span>牌组加载失败</span>
          <button type="button" className="ritual-mini-btn" onClick={() => {
            setFailed(false);
            setAttempt((count) => count + 1);
          }}>重试</button>
        </div>
      ) : <div className="card-table-surface" role="status">正在加载牌组…</div>}
    </div>
  );
}

function renderTarotControls(
  p: CardDrawStudioProps, reset: () => void, className: string,
) {
  const { tarotDeckScope, tarotDrawMode, tarotReversalMode, onChangeTarotDeckScope, onChangeTarotReversalMode } = p;
  return (
    <div className={className}>
      <UiSegmentedControl<'all' | 'major'>
        value={tarotDeckScope}
        options={[
          { value: 'all', label: '78张' },
          { value: 'major', label: '大阿22' },
        ]}
        onChange={(nextScope) => {
          reset();
          onChangeTarotDeckScope(nextScope);
        }}
      />
      {tarotDrawMode !== 'manual' ? (
        <UiSegmentedControl<'realistic' | 'balanced' | 'upright-only'>
          value={tarotReversalMode}
          options={[
            { value: 'realistic', label: '30%逆' },
            { value: 'balanced', label: '50%逆' },
            { value: 'upright-only', label: '仅正位' },
          ]}
          onChange={(nextRev) => {
            reset();
            onChangeTarotReversalMode(nextRev);
          }}
        />
      ) : null}
    </div>
  );
}

function renderLenormandControls(p: CardDrawStudioProps) {
  const { lenormandSpreadId, lenormandGrandTableauLayout, onChangeLenormandGrandTableauLayout } = p;
  if (lenormandSpreadId !== 'grandTableau') return null;
  return (
    <div className="card-studio-config-pills" role="group" aria-label="大桌布局">
      {(['9x4', '8x4+4'] as const).map((layout) => {
        const active = lenormandGrandTableauLayout === layout;
        return (
          <button
            key={layout}
            type="button"
            className={`workspace-prompt-focus-pill${active ? ' is-active' : ''}`}
            aria-pressed={active}
            onClick={() => onChangeLenormandGrandTableauLayout(layout)}
          >
            {layout.replace('x', '×')}
          </button>
        );
      })}
    </div>
  );
}

function renderZiweiControls(
  p: CardDrawStudioProps, reset: () => void, className: string,
) {
  const { ziweiCardsDeckScope, ziweiCardsEnableSihua, ziweiCardsSpread, ziweiCardsThreeMode, onChangeZiweiCardsDeckScope, onChangeZiweiCardsEnableSihua, onChangeZiweiCardsThreeMode } = p;
  return (
    <div className={className}>
      <UiSegmentedControl<ZiweiCardDeckScope>
        value={ziweiCardsDeckScope}
        options={[
          { value: 'full', label: '28张' },
          { value: 'major', label: '14主星' },
        ]}
        onChange={(scope) => {
          reset();
          onChangeZiweiCardsDeckScope(scope);
        }}
      />
      <UiSegmentedControl<boolean>
        value={ziweiCardsEnableSihua}
        options={[
          { value: true, label: '四化开' },
          { value: false, label: '关' },
        ]}
        onChange={onChangeZiweiCardsEnableSihua}
      />
      {ziweiCardsSpread === 'three' ? (
        <UiSegmentedControl<ZiweiCardThreeMode>
          value={ziweiCardsThreeMode}
          options={[
            { value: 'time', label: '起因·现状·趋势' },
            { value: 'situation', label: '处境·阻力·建议' },
          ]}
          onChange={(mode) => {
            reset();
            onChangeZiweiCardsThreeMode(mode);
          }}
        />
      ) : null}
    </div>
  );
}

function renderRuneControls(
  p: CardDrawStudioProps, reset: () => void, className: string,
) {
  const { runesSpread, runesDrawMode, runesThreeMode, runesAllowReversed, onChangeRunesThreeMode, onChangeRunesAllowReversed } = p;
  if (runesSpread !== 'three' && runesDrawMode === 'manual') return null;
  return (
    <div className={className}>
      {runesSpread === 'three' ? (
        <UiSegmentedControl<'time' | 'situation'>
          value={runesThreeMode}
          options={[
            { value: 'time', label: '过去·现在·未来' },
            { value: 'situation', label: '现状·阻碍·建议' },
          ]}
          onChange={(nextMode) => {
            reset();
            onChangeRunesThreeMode(nextMode);
          }}
        />
      ) : null}
      {runesDrawMode !== 'manual' ? (
        <UiSegmentedControl<'reversed' | 'upright'>
          value={runesAllowReversed ? 'reversed' : 'upright'}
          options={[
            { value: 'reversed', label: '含正逆位' },
            { value: 'upright', label: '仅正位' },
          ]}
          onChange={(nextOri) => {
            reset();
            onChangeRunesAllowReversed(nextOri === 'reversed');
          }}
        />
      ) : null}
    </div>
  );
}

function CardSlotSelect({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: ReadonlyArray<{ value: string; label: string }>;
  value: string;
  onChange: (val: string) => void;
}) {
  if (options.length <= 6) {
    return (
      <div className="workspace-ui-field form-item">
        <span>{label}</span>
        <UiSegmentedControl<string>
          value={value}
          options={options}
          onChange={onChange}
        />
      </div>
    );
  }
  return (
    <label className="workspace-ui-field form-item">
      <span>{label}</span>
      <Select
        className="form-input"
        value={value}
        onValueChange={onChange}
      >
        {options.map((opt) => (
          <option key={opt.value} value={opt.value}>
            {opt.label}
          </option>
        ))}
      </Select>
    </label>
  );
}

function ManualCardPicker({ drawn, spread, deck, strategy, roundSize, renderFace, onChange }: {
  drawn: DrawnCardItem[];
  spread: Spread;
  deck: readonly ManualCard[];
  strategy: DeckStrategy;
  roundSize?: number;
  renderFace: CardDeck['renderFace'];
  onChange: DeckSettings['updateDrawnCards'];
}) {
  const changeCard = strategy.manualPick ?? replaceManualCard;
  return (
    <div className="card-table-surface">
      <div className="workspace-ui-form-body card-studio-manual-wrap">
        <div className="tarot-manual-preview-row" data-count={drawn.length}>
          {drawn.slice(0, strategy.manualPreviewLimit ?? strategy.previewLimit ?? 6).map((card, index) => (
            <React.Fragment key={index}>{renderFace(card)}</React.Fragment>
          ))}
        </div>
        {drawn.slice(0, spread.cardCount).map((item, index) => {
          const position = spread.positions[index] ?? `第 ${index + 1} ${strategy.unit ?? '张'}`;
          const reversible = strategy.canReverse?.(item) ?? true;
          const exclude = strategy.uniqueManualCards && !roundSize
            ? new Set(drawn.filter((_, slot) => slot !== index).map(({ id }) => id))
            : undefined;
          const available = deck.filter(({ id }) => !exclude?.has(id));
          return (
            <div key={index} className={`workspace-ui-form-row${strategy.supportsReversal ? ' is-two-column' : ''}`}>
              <CardSlotSelect
                label={`${index + 1}. ${position}`}
                options={available.map(({ id, name }) => ({ value: String(id), label: `${id}. ${name}` }))}
                value={String(item.id)}
                onChange={(value) => {
                  const picked = available.find(({ id }) => id === Number(value));
                  if (picked) onChange(changeCard(drawn, index, picked, roundSize));
                }}
              />
              {strategy.supportsReversal ? (
                <CardSlotSelect
                  label="正逆位"
                  options={reversible ? [
                    { value: 'false', label: '正位' }, { value: 'true', label: '逆位' },
                  ] : [{ value: 'false', label: '对称正向（无逆位）' }]}
                  value={String(reversible && Boolean(item.reversed))}
                  onChange={(value) => {
                    if (!reversible) return;
                    const next = [...drawn];
                    next[index] = { ...item, reversed: value === 'true' };
                    onChange(next);
                  }}
                />
              ) : null}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function CardSpreadPreview({ method, spread, count, unit, backUrl, drawn, renderFace, mode, onReveal }: {
  method: CardStudioMethod;
  spread: Spread;
  count: number;
  unit: string;
  backUrl?: string;
  drawn: readonly DrawnCardItem[];
  renderFace: CardDeck['renderFace'];
  mode: 'covered' | 'interactive' | 'revealed';
  onReveal?: () => void;
}) {
  return (
    <div className={mode === 'covered' ? 'tarot-preview-cards-row' : 'tarot-interactive-spread-row'} data-count={count}>
      {Array.from({ length: count }, (_, index) => {
        const card = mode === 'covered' ? undefined : drawn[index];
        const position = spread.positions[index] ?? (mode === 'revealed' && card ? card.position
          : `第 ${index + 1} ${mode === 'covered' ? '牌位' : unit}`);
        const active = mode === 'interactive' && index === drawn.length;
        const orientation = card?.reversed === undefined ? ''
          : ' · ' + (card.reversible === false ? '正向' : card.reversed ? '逆位' : '正位');
        return (
          <div key={index} className={`card-studio-slot${card ? ' is-revealed' : ''}`}>
            <small className="card-studio-slot-pos">{`${index + 1}. ${position}`}</small>
            {card ? (
              <>
                <div className="card-studio-reveal-face">{renderFace(card)}</div>
                {mode === 'interactive' ? <div className="tarot-slot-drawn-caption">{card.name + orientation}</div> : null}
              </>
            ) : (
              <CardBackTile label={position} active={active} deckTheme={method} backUrl={backUrl} onClick={active ? onReveal : undefined} />
            )}
          </div>
        );
      })}
    </div>
  );
}

function LoadedCardDrawStudio(props: CardDrawStudioProps & { deck: CardDeck }) {
  const { method, deck, showSubmitButton = false, buildPayload, question = '', onChangeQuestion } = props;
  const [skinTick, setSkinTick] = React.useState(0);
  const [isBatchDrawing, setIsBatchDrawing] = React.useState(false);
  const [isShufflingCards, setIsShufflingCards] = React.useState(false);
  const [pickedFanIndices, setPickedFanIndices] = React.useState<number[]>([]);
  const [focusedFanIndex, setFocusedFanIndex] = React.useState<number | null>(null);
  const [shuffleSeed, setShuffleSeed] = React.useState(0);
  const [promptTier, setPromptTier] = React.useState<PromptTier>(() => getDefaultPromptTier(false));
  const [mobileConfigOpen, setMobileConfigOpen] = React.useState(false);
  const shuffledDeckRef = React.useRef<ShuffledDeck | null>(null);
  const drawingRef = React.useRef<AbortController | null>(null);
  const shuffleTimerRef = React.useRef<number | null>(null);
  const boardHostRef = React.useRef<HTMLDivElement | null>(null);

  const usedRandomPickRef = React.useRef(false);

  const invalidateDraw = React.useCallback(() => {
    drawingRef.current?.abort();
    drawingRef.current = null;
    shuffledDeckRef.current = null;
    usedRandomPickRef.current = false;
    if (shuffleTimerRef.current !== null) {
      window.clearTimeout(shuffleTimerRef.current);
      shuffleTimerRef.current = null;
    }
  }, []);

  const clearCardTimers = React.useCallback(() => {
    invalidateDraw();
    setIsShufflingCards(false);
    setIsBatchDrawing(false);
  }, [invalidateDraw]);

  React.useEffect(() => {
    const syncDeck = () => {
      setSkinTick((t) => t + 1);
    };
    window.addEventListener('mingyu:theme-changed', syncDeck);
    window.addEventListener('mingyu:remote-skins-loaded', syncDeck);
    return () => {
      window.removeEventListener('mingyu:theme-changed', syncDeck);
      window.removeEventListener('mingyu:remote-skins-loaded', syncDeck);
    };
  }, []);

  const strategy = cardDeckStrategies[method];
  const settings = strategy.bind(props);
  const {
    spreadId: currentSpreadId, mode: currentMode, drawn, updateDrawnCards, changeMode,
    changeSpread, majorOnly, threeMode,
  } = settings;
  const drawOptions = settings.drawOptions ?? {};
  const drawOptionsKey = JSON.stringify(drawOptions);
  const spreads = React.useMemo(() => deck.spreads(threeMode), [deck, threeMode]);
  const currentSpread = spreads.find((spread) => spread.id === currentSpreadId) ?? spreads[0]!;
  const unitLabel = strategy.unit ?? '张';
  const previewLimit = strategy.previewLimit ?? 6;
  const roundSize = strategy.roundSize?.(currentSpreadId);
  const startsNewRound = (count: number) => Boolean(roundSize && count % roundSize === 0);

  React.useLayoutEffect(() => {
    setIsShufflingCards(false);
    setIsBatchDrawing(false);
    setPickedFanIndices([]);
    return invalidateDraw;
  }, [currentSpreadId, currentMode, drawOptionsKey, invalidateDraw]);

  const backUrl = React.useMemo(() => cardBackArtwork(method).src || undefined, [method, skinTick]);

  React.useEffect(() => {
    if (drawn.length === 0) setPickedFanIndices([]);
  }, [drawn.length]);

  const deckForManual = React.useMemo(
    () => majorOnly ? deck.cards.filter((card) => card.major) : deck.cards,
    [deck, majorOnly],
  );
  const deckCount = deckForManual.length;

  React.useEffect(() => {
    if (currentMode !== 'manual' || drawn.length === currentSpread.cardCount) return;
    updateDrawnCards(currentSpread.positions.map((position, index) => {
      const { id, rawName, name, cardId, runeId, symbol, reversible } = deckForManual[index % deckCount]!;
      return {
        id, name: rawName ?? name, position,
        ...(cardId ? { cardId } : {}),
        ...(runeId ? { runeId, symbol, reversible } : {}),
        ...(strategy.supportsReversal ? { reversed: false } : {}),
      };
    }));
  }, [currentMode, currentSpread, deckForManual, deckCount, drawn.length, strategy, updateDrawnCards]);

  const drawSingleNext = async (currentCards: DrawnCardItem[], signal: AbortSignal, pickIndex?: number) => {
    if (signal.aborted) return null;
    if (!shuffledDeckRef.current || currentCards.length === 0 || startsNewRound(currentCards.length)) {
      const shuffled = await strategy.shuffle(drawOptions);
      if (signal.aborted) return null;
      shuffledDeckRef.current = shuffled;
    }
    const next = await drawNext(
      method,
      currentSpread.id,
      currentCards,
      undefined,
      {
        ...drawOptions,
        preShuffledDeck: shuffledDeckRef.current ?? undefined,
        pickIndex,
      },
    );
    return signal.aborted ? null : [...currentCards, next.card];
  };

  const runDraw = async (draw: (signal: AbortSignal) => Promise<void>, batch = false) => {
    if (isShufflingCards || isBatchDrawing || drawingRef.current) return;
    const controller = new AbortController();
    drawingRef.current = controller;
    if (batch) setIsBatchDrawing(true);
    try {
      await draw(controller.signal);
    } finally {
      if (drawingRef.current === controller) {
        drawingRef.current = null;
        if (batch) setIsBatchDrawing(false);
      }
    }
  };

  const pickAvailableSlot = (picked: readonly number[], requested?: number) => {
    const available = Array.from({ length: deckCount }, (_, index) => index)
      .filter((index) => !picked.includes(index));
    return requested !== undefined && available.includes(requested)
      ? requested
      : available[Math.floor(Math.random() * available.length)];
  };

  const triggerDrawNext = (fanIndex?: number) => runDraw(async (signal) => {
    if (drawn.length >= currentSpread.cardCount) return;
    const chosenSlot = pickAvailableSlot(pickedFanIndices, fanIndex);
    const updated = await drawSingleNext(drawn, signal, chosenSlot);
    if (signal.aborted || !updated) return;
    if (strategy.tracksRandomPicks) {
      usedRandomPickRef.current ||= chosenSlot === undefined || chosenSlot !== fanIndex;
      if (usedRandomPickRef.current && updated.length === currentSpread.cardCount) changeMode('random');
    }
    if (startsNewRound(updated.length)) {
      setPickedFanIndices([]);
    } else if (typeof chosenSlot === 'number') {
      setPickedFanIndices((prev) => (prev.includes(chosenSlot) ? prev : [...prev, chosenSlot]));
    }
    updateDrawnCards(updated);
  });

  const triggerShuffleCards = () => {
    if (isShufflingCards || isBatchDrawing) return;
    clearCardTimers();
    setPickedFanIndices([]);
    updateDrawnCards([]);
    setIsShufflingCards(true);
    shuffleTimerRef.current = window.setTimeout(() => {
      shuffleTimerRef.current = null;
      setIsShufflingCards(false);
      setShuffleSeed((s) => s + 1);
    }, 580);
  };

  const triggerDrawRemaining = () => runDraw(async (signal) => {
    let acc = [...drawn];
    let picked = [...pickedFanIndices];
    while (acc.length < currentSpread.cardCount) {
      const slot = pickAvailableSlot(picked);
      const next = await drawSingleNext(acc, signal, slot);
      if (signal.aborted || !next) return;
      acc = next;
      if (startsNewRound(acc.length)) {
        picked = [];
        setPickedFanIndices(picked);
      } else if (typeof slot === 'number') {
        picked = [...picked, slot];
        setPickedFanIndices(picked);
      }
      if (strategy.tracksRandomPicks) {
        usedRandomPickRef.current = true;
        if (acc.length === currentSpread.cardCount) changeMode('random');
      }
      updateDrawnCards(acc);
      if (acc.length < currentSpread.cardCount) {
        await waitForCardBatch(signal);
        if (signal.aborted) return;
      }
    }
  }, true);

  const handleResetDrawn = () => {
    clearCardTimers();
    setPickedFanIndices([]);
    setShuffleSeed((s) => s + 1);
    updateDrawnCards([]);
  };

  const triggerDrawAllRandom = () => runDraw(async (signal) => {
    shuffledDeckRef.current = null;
    setPickedFanIndices([]);
    let acc: DrawnCardItem[] = [];
    for (let i = 0; i < currentSpread.cardCount; i += 1) {
      const slot = strategy.indexedRandomDraw ? (roundSize ? i % roundSize : i) : undefined;
      const next = await drawSingleNext(acc, signal, slot);
      if (signal.aborted || !next) return;
      acc = next;
    }
    if (strategy.tracksRandomPicks) changeMode('random');
    updateDrawnCards(acc);
  }, true);

  const hasCompleteSpread = drawn.length === currentSpread.cardCount;
  const nextPositionName = currentSpread.positions[drawn.length] ?? `第 ${drawn.length + 1} ${unitLabel}`;

  const livePayload = React.useMemo(
    () => (hasCompleteSpread ? buildPayload() : {}),
    [buildPayload, hasCompleteSpread],
  );

  const calc = useLiveDivinationCalc({
    method,
    enabled: hasCompleteSpread,
    preloadBoard: hasCompleteSpread && currentMode !== 'manual',
    payload: livePayload,
    question,
    promptTier,
    autoSaveMode: currentMode === 'manual' ? 'on-engage' : 'immediate',
  });

  useVisualBoard(boardHostRef, method, hasCompleteSpread && currentMode !== 'manual' ? calc.result : null);

  const renderCardFace = deck.renderFace;

  const stepBar =
    currentMode === 'interactive' && !hasCompleteSpread ? (
      <div className="ritual-step-bar card-studio-step-bar" aria-label="抽牌进度">
        <span
          className={`ritual-step-pill${shuffleSeed > 0 || drawn.length > 0 ? ' is-done' : ''}${
            isShufflingCards ? ' is-current' : ''
          }`}
        >
          壹 洗牌
        </span>
        <span className={`ritual-step-pill${!isShufflingCards ? ' is-current' : ''}`}>
          {`贰 抽牌 (${drawn.length}/${currentSpread.cardCount})`}
        </span>
        <span className="ritual-step-pill">叁 启牌</span>
        <span className="card-studio-step-label">
          {isShufflingCards ? '洗牌中…' : `待抽：${nextPositionName}`}
        </span>
      </div>
    ) : null;

  const previewCount = Math.min(currentSpread.cardCount, previewLimit);
  const spreadOption = (spread: Spread) => (
    <option key={spread.id} value={spread.id}>
      {`${spread.name}（${strategy.spreadCountLabel?.(spread) ?? `${spread.cardCount} ${unitLabel}`}）`}
    </option>
  );
  const previewProps = { method, spread: currentSpread, count: previewCount, unit: unitLabel, backUrl, drawn, renderFace: renderCardFace };

  const configToolbar = (
    <div className="card-table-toolbar">
      <div className="card-studio-config-bar">
        <div className="card-studio-config-primary">
          <div className="card-studio-config-mode">
            <UiSegmentedControl<'random' | 'interactive' | 'manual'>
              value={currentMode}
              options={[
                { value: 'random', label: '随机抽牌' },
                { value: 'interactive', label: '逐张抽牌' },
                { value: 'manual', label: '手动录牌' },
              ]}
              onChange={(next) => {
                clearCardTimers();
                updateDrawnCards([]);
                changeMode(next);
              }}
            />
          </div>
          <button
            type="button"
            className="card-studio-mobile-toggle"
            aria-expanded={mobileConfigOpen}
            onClick={() => setMobileConfigOpen((v) => !v)}
          >
            <span>{currentSpread.name}</span>
            {mobileConfigOpen ? (
              <ChevronUp className="h-3 w-3 shrink-0" aria-hidden="true" />
            ) : (
              <ChevronDown className="h-3 w-3 shrink-0" aria-hidden="true" />
            )}
          </button>
        </div>
        <div
          className={`card-studio-config-select${!mobileConfigOpen ? ' is-mobile-collapsed' : ''}`}
        >
          <Select
            size="sm"
            aria-label={`选择${strategy.name}牌阵`}
            value={currentSpreadId}
            onValueChange={(val) => {
              clearCardTimers();
              updateDrawnCards([]);
              changeSpread(val);
            }}
          >
            {strategy.categories
              ? strategy.categories.map((category) => (
                  <optgroup key={category.id} label={category.label}>
                    {category.spreadIds.map((id) => {
                      const spread = spreads.find((item) => item.id === id);
                      return spread ? spreadOption(spread) : null;
                    })}
                  </optgroup>
                ))
              : spreads.map(spreadOption)}
          </Select>
        </div>

        {strategy.controls?.(
          props,
          () => {
            clearCardTimers();
            updateDrawnCards([]);
          },
          `card-studio-config-pills${!mobileConfigOpen ? ' is-mobile-collapsed' : ''}`,
        )}
      </div>
    </div>
  );


  return (
    <div className={`card-table-app${hasCompleteSpread ? ' is-revealed' : ''}`} data-card-studio-method={method}>
      {configToolbar}

      {hasCompleteSpread ? (
        <div className="card-table-split is-complete">
          <div className="card-table-main-col">
            {currentMode === 'manual' ? (
              <ManualCardPicker
                drawn={drawn}
                spread={currentSpread}
                deck={deckForManual}
                strategy={strategy}
                roundSize={roundSize}
                renderFace={renderCardFace}
                onChange={updateDrawnCards}
              />
            ) : (
              <div className="card-table-surface is-revealed is-board-hosted">
                <div className="card-table-surface-head">
                  <div className="card-table-surface-meta">
                    <strong>{currentSpread.name}</strong>
                    <span>{`已启 ${drawn.length} ${unitLabel}`}</span>
                  </div>
                  <div className="card-table-surface-btns">
                    {currentMode === 'random' ? (
                      <button
                        type="button"
                        disabled={isBatchDrawing}
                        className="workspace-ui-button is-secondary"
                        onClick={() => void triggerDrawAllRandom()}
                      >
                        {isBatchDrawing ? '抽牌中…' : '重抽一组'}
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="workspace-ui-button is-secondary"
                        onClick={handleResetDrawn}
                      >
                        重新洗牌
                      </button>
                    )}
                  </div>
                </div>

                {calc.error ? (
                  <div className="workspace-ui-form-error live-chart-error">
                    <span>{calc.error}</span>
                    <button type="button" className="ritual-mini-btn" onClick={calc.retry}>
                      重试
                    </button>
                  </div>
                ) : null}

                <div className={`card-table-board-stage${calc.loading ? ' is-loading' : ''}`}>
                  {calc.loading && !calc.result ? (
                    <CardSpreadPreview {...previewProps} mode="revealed" />
                  ) : null}
                  <div ref={boardHostRef} className="live-chart-board-host" />
                </div>
              </div>
            )}
          </div>

          <LivePromptAiDock
            method={method}
            rawPromptText={calc.rawPromptText}
            question={question}
            onChangeQuestion={(next) => onChangeQuestion?.(next)}
            promptTier={promptTier}
            onChangePromptTier={setPromptTier}
            supportsClassics={calc.supportsClassics}
            isUpdatingPrompt={calc.loading || calc.updatingPrompt}
            boardSignature={calc.boardSignature}
            showArchiveSubmit={showSubmitButton}
            onUserEngage={calc.saveHistoryNow}
          />
        </div>
      ) : (
        <div className="card-table-surface">
          {currentMode !== 'manual' && !strategy.hideBanner ? <CardStageBanner /> : null}
          {stepBar}

          {currentMode === 'random' ? (
            <div className="card-studio-table">
              <CardSpreadPreview {...previewProps} mode="covered" />
              {currentSpread.cardCount > previewLimit ? (
                <div className="card-studio-overflow-note">
                  {`＋ 共 ${currentSpread.cardCount} 个牌位将在启牌后完整展开`}
                </div>
              ) : null}
              <div className="card-table-actions">
                <button
                  type="button"
                  disabled={isBatchDrawing || isShufflingCards}
                  className="workspace-ui-button is-primary ritual-primary-btn"
                  onClick={() => void triggerDrawAllRandom()}
                >
                  {isBatchDrawing ? '抽牌中…' : '一键抽牌'}
                </button>
              </div>
            </div>
          ) : (
            <div className="interactive-draw-session card-studio-table">
              <CardSpreadPreview
                {...previewProps}
                mode="interactive"
                onReveal={() => void triggerDrawNext(focusedFanIndex ?? undefined)}
              />

              <ScrollableCardDeckPanel
                fanCount={deckCount}
                pickedIndices={pickedFanIndices}
                isShuffling={isShufflingCards}
                isBusy={isBatchDrawing}
                shuffleSeed={shuffleSeed}
                nextPositionName={nextPositionName}
                deckTheme={method}
                backUrl={backUrl}
                onPickCard={(f) => void triggerDrawNext(f)}
                onShuffle={triggerShuffleCards}
                onActiveIndexChange={setFocusedFanIndex}
              />

              <div className="card-table-actions">
                <button
                  type="button"
                  className="workspace-ui-button is-primary ritual-primary-btn"
                  disabled={isBatchDrawing || isShufflingCards}
                  onClick={() => void triggerDrawNext(focusedFanIndex ?? undefined)}
                >
                  {isShufflingCards
                    ? '洗牌中…'
                    : focusedFanIndex !== null
                      ? `翻开第 ${focusedFanIndex + 1} ${unitLabel} · ${nextPositionName}`
                      : `抽第 ${drawn.length + 1} ${unitLabel} · ${nextPositionName}`}
                </button>
                <button
                  type="button"
                  className="workspace-ui-button is-secondary"
                  disabled={isBatchDrawing || isShufflingCards}
                  onClick={() => void triggerDrawRemaining()}
                >
                  {isBatchDrawing ? '补抽中…' : '一键补抽'}
                </button>
                {drawn.length > 0 ? (
                  <button
                    type="button"
                    className="workspace-ui-button is-secondary manual-reset-inline-btn"
                    disabled={isBatchDrawing || isShufflingCards}
                    onClick={handleResetDrawn}
                  >
                    重洗
                  </button>
                ) : null}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
