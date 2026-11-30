import * as React from 'react';
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp } from 'lucide-react';
import {
  createShuffledLenormandDeck,
  createShuffledTarotDeck,
  drawNext,
  type ShuffledLenormandCard,
  type ShuffledTarotCard,
} from '../../../interactive';
import tarotData from '../../../systems/tarot-data.json';
import lenormandData from '../../../systems/lenormand-data.json';
import type { GrandTableauLayout } from '../../../systems/lenormand';
import {
  getLenormandCardImageUrl,
  getSharedCardBackUrl,
  getTarotCardImageUrl,
} from '../../../web-boards/tarot-card-art';
import { UiSegmentedControl } from '../shared/UiSegmentedControl';
import { Select } from '../../../components/ui';
import { useVisualBoard } from '../../hooks/useVisualBoard';
import { getDefaultPromptTier, LivePromptAiDock, type PromptTier } from './LivePromptAiDock';
import { useLiveDivinationCalc } from './useLiveDivinationCalc';
import {
  LENORMAND_SPREAD_LIST,
  LabeledSelect,
  TAROT_SPREAD_CATEGORIES,
  TAROT_SPREAD_LIST,
  type DrawnCardItem,
} from './divination-shared';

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
  deckTheme?: 'tarot' | 'lenormand' | 'oracle';
  backUrl?: string;
  onClick?: () => void;
  fillHeight?: boolean;
}) {
  const defaultBack = getSharedCardBackUrl();
  const [src, setSrc] = React.useState(backUrl || defaultBack);
  const [imgFailed, setImgFailed] = React.useState(false);

  React.useEffect(() => {
    setSrc(backUrl || getSharedCardBackUrl());
    setImgFailed(false);
  }, [backUrl]);

  const fallbackText =
    deckTheme === 'lenormand' ? '雷诺曼' : deckTheme === 'oracle' ? '神谕' : '塔罗';

  return (
    <div
      className={`tarot-art-card-back${active ? ' is-active' : ''}${onClick ? ' is-clickable' : ''}`}
      style={{
        width: '100%',
        maxWidth: fillHeight ? '100%' : '108px',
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
      {imgFailed ? (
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
            if (src !== defaultBack) {
              setSrc(defaultBack);
            } else {
              setImgFailed(true);
            }
          }}
          style={{ width: '100%', height: '100%', objectFit: 'contain', display: 'block' }}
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
  deckTheme?: 'tarot' | 'lenormand' | 'oracle';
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
  imgClassName,
  reversed = false,
}: {
  className: string;
  src: string;
  alt: string;
  title: string;
  subtitle?: string;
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
        maxWidth: '108px',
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
            objectFit: 'contain',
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
}: {
  card: { id: number; name: string; reversed?: boolean };
}) {
  return (
    <CardArtFrame
      className="tarot-art-card"
      imgClassName="tarot-art-deck-img"
      src={getTarotCardImageUrl(card)}
      alt={card.name || '塔罗牌面'}
      title={card.name}
      subtitle={card.reversed ? '逆位' : '正位'}
      reversed={Boolean(card.reversed)}
    />
  );
}

function LenormandCardFace({ card }: { card: { id: number; name: string } }) {
  return (
    <CardArtFrame
      className="lenormand-art-card"
      imgClassName="lenormand-art-deck-img"
      src={getLenormandCardImageUrl(card)}
      alt={card.name || '雷诺曼牌面'}
      title={card.name}
      subtitle={`#${card.id}`}
    />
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

export function CardDrawStudio({
  method,
  showSubmitButton = false,
  buildPayload,
  question = '',
  onChangeQuestion,
  tarotSpreadId,
  tarotDeckScope,
  tarotDrawMode,
  tarotReversalMode,
  tarotDrawnCards,
  lenormandSpreadId,
  lenormandGrandTableauLayout,
  lenormandDrawMode,
  lenormandDrawnCards,
  onChangeTarotSpreadId,
  onChangeTarotDeckScope,
  onChangeTarotDrawMode,
  onChangeTarotReversalMode,
  onChangeTarotDrawnCards,
  onChangeLenormandSpreadId,
  onChangeLenormandGrandTableauLayout,
  onChangeLenormandDrawMode,
  onChangeLenormandDrawnCards,
}: {
  method: 'tarot' | 'lenormand';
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
  onChangeTarotSpreadId: (id: string) => void;
  onChangeTarotDeckScope: (scope: 'all' | 'major') => void;
  onChangeTarotDrawMode: (mode: 'interactive' | 'random' | 'manual') => void;
  onChangeTarotReversalMode: (mode: 'realistic' | 'balanced' | 'upright-only') => void;
  onChangeTarotDrawnCards: (cards: DrawnCardItem[]) => void;
  onChangeLenormandSpreadId: (id: string) => void;
  onChangeLenormandGrandTableauLayout: (layout: GrandTableauLayout) => void;
  onChangeLenormandDrawMode: (mode: 'interactive' | 'random' | 'manual') => void;
  onChangeLenormandDrawnCards: (cards: DrawnCardItem[]) => void;
}) {
  const [skinTick, setSkinTick] = React.useState(0);
  const [isBatchDrawing, setIsBatchDrawing] = React.useState(false);
  const [isShufflingCards, setIsShufflingCards] = React.useState(false);
  const [pickedFanIndices, setPickedFanIndices] = React.useState<number[]>([]);
  const [focusedFanIndex, setFocusedFanIndex] = React.useState<number | null>(null);
  const [shuffleSeed, setShuffleSeed] = React.useState(0);
  const [promptTier, setPromptTier] = React.useState<PromptTier>(() => getDefaultPromptTier(false));
  const [mobileConfigOpen, setMobileConfigOpen] = React.useState(false);
  const shuffledDeckRef = React.useRef<Array<ShuffledTarotCard | ShuffledLenormandCard> | null>(null);
  const drawingRef = React.useRef<AbortController | null>(null);
  const shuffleTimerRef = React.useRef<number | null>(null);
  const boardHostRef = React.useRef<HTMLDivElement | null>(null);

  const invalidateDraw = React.useCallback(() => {
    drawingRef.current?.abort();
    drawingRef.current = null;
    shuffledDeckRef.current = null;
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

  const isTarot = method === 'tarot';
  const spreads = isTarot ? TAROT_SPREAD_LIST : LENORMAND_SPREAD_LIST;
  const currentSpreadId = isTarot ? tarotSpreadId : lenormandSpreadId;
  const currentSpread = spreads.find((s) => s.id === currentSpreadId) ?? spreads[0]!;
  const currentMode = isTarot ? tarotDrawMode : lenormandDrawMode;
  const drawn = isTarot ? tarotDrawnCards : lenormandDrawnCards;
  React.useLayoutEffect(() => {
    setIsShufflingCards(false);
    setIsBatchDrawing(false);
    setPickedFanIndices([]);
    return invalidateDraw;
  }, [method, currentSpreadId, currentMode, tarotDeckScope, tarotReversalMode, invalidateDraw]);

  const backUrl = React.useMemo(() => getSharedCardBackUrl(), [skinTick]);

  React.useEffect(() => {
    if (drawn.length === 0) {
      setPickedFanIndices([]);
    }
  }, [drawn.length]);

  const deckForManual = React.useMemo(
    () =>
      isTarot
        ? (tarotDeckScope === 'major' ? tarotData.cards.slice(0, 22) : tarotData.cards).map(
            (c, idx) => ({ id: idx + 1, name: c.name }),
          )
        : lenormandData.cards.map((c) => ({ id: c.id, name: c.name })),
    [isTarot, tarotDeckScope],
  );
  const deckCount = deckForManual.length;

  // 手动录牌模式切换牌阵/范围时同步补齐默认牌面
  React.useEffect(() => {
    if (currentMode !== 'manual') return;
    if (drawn.length === currentSpread.cardCount) return;
    const initialCards: DrawnCardItem[] = currentSpread.positions.map((pos, idx) => ({
      id: deckForManual[idx % deckForManual.length]!.id,
      name: deckForManual[idx % deckForManual.length]!.name,
      position: pos,
      ...(isTarot ? { reversed: false } : {}),
    }));
    if (isTarot) onChangeTarotDrawnCards(initialCards);
    else onChangeLenormandDrawnCards(initialCards);
  }, [
    currentMode,
    currentSpread.cardCount,
    currentSpread.positions,
    deckForManual,
    drawn.length,
    isTarot,
    onChangeLenormandDrawnCards,
    onChangeTarotDrawnCards,
  ]);

  const drawSingleNext = async (currentCards: DrawnCardItem[], signal: AbortSignal, pickIndex?: number) => {
    if (signal.aborted) return null;
    if (!shuffledDeckRef.current || currentCards.length === 0) {
      const shuffled = isTarot
        ? await createShuffledTarotDeck({
            majorOnly: tarotDeckScope === 'major',
            reversalMode: tarotReversalMode,
          })
        : await createShuffledLenormandDeck();
      if (signal.aborted) return null;
      shuffledDeckRef.current = shuffled;
    }
    const next = await drawNext(
      isTarot ? 'tarot' : 'lenormand',
      currentSpread.id,
      currentCards,
      undefined,
      {
        ...(isTarot
          ? {
              majorOnly: tarotDeckScope === 'major',
              reversalMode: tarotReversalMode,
            }
          : {}),
        preShuffledDeck: shuffledDeckRef.current ?? undefined,
        pickIndex,
      },
    );
    return signal.aborted ? null : [...currentCards, next.card];
  };

  const triggerDrawNext = async (fanIndex?: number) => {
    if (
      isShufflingCards ||
      isBatchDrawing ||
      drawingRef.current ||
      drawn.length >= currentSpread.cardCount
    ) {
      return;
    }
    const batch = new AbortController();
    drawingRef.current = batch;
    try {
      const available = Array.from({ length: deckCount }, (_, i) => i).filter(
        (idx) => !pickedFanIndices.includes(idx),
      );
      const chosenSlot =
        typeof fanIndex === 'number'
          ? fanIndex
          : available.length > 0
            ? available[Math.floor(Math.random() * available.length)]!
            : undefined;
      const updated = await drawSingleNext(drawn, batch.signal, chosenSlot);
      if (drawingRef.current !== batch || !updated) return;
      if (typeof chosenSlot === 'number') {
        setPickedFanIndices((prev) => (prev.includes(chosenSlot) ? prev : [...prev, chosenSlot]));
      }
      if (isTarot) onChangeTarotDrawnCards(updated);
      else onChangeLenormandDrawnCards(updated);
    } finally {
      if (drawingRef.current === batch) drawingRef.current = null;
    }
  };

  const triggerShuffleCards = () => {
    if (isShufflingCards || isBatchDrawing) return;
    clearCardTimers();
    shuffledDeckRef.current = null;
    setPickedFanIndices([]);
    if (isTarot) onChangeTarotDrawnCards([]);
    else onChangeLenormandDrawnCards([]);
    setIsShufflingCards(true);
    shuffleTimerRef.current = window.setTimeout(() => {
      shuffleTimerRef.current = null;
      setIsShufflingCards(false);
      setShuffleSeed((s) => s + 1);
    }, 580);
  };

  const triggerDrawRemaining = async () => {
    if (isShufflingCards || drawingRef.current || drawn.length >= currentSpread.cardCount) return;
    const batch = new AbortController();
    drawingRef.current = batch;
    setIsBatchDrawing(true);
    try {
      let acc = [...drawn];
      let picked = [...pickedFanIndices];
      while (acc.length < currentSpread.cardCount) {
        const available = Array.from({ length: deckCount }, (_, i) => i).filter(
          (i) => !picked.includes(i),
        );
        const slot =
          available.length > 0
            ? available[Math.floor(Math.random() * available.length)]!
            : undefined;
        const next = await drawSingleNext(acc, batch.signal, slot);
        if (drawingRef.current !== batch || !next) return;
        acc = next;
        if (typeof slot === 'number') {
          picked = [...picked, slot];
          setPickedFanIndices(picked);
        }
        if (isTarot) onChangeTarotDrawnCards(acc);
        else onChangeLenormandDrawnCards(acc);
        if (acc.length < currentSpread.cardCount) {
          await waitForCardBatch(batch.signal);
          if (drawingRef.current !== batch) return;
        }
      }
    } finally {
      if (drawingRef.current === batch) {
        drawingRef.current = null;
        setIsBatchDrawing(false);
      }
    }
  };

  const handleResetDrawn = () => {
    clearCardTimers();
    shuffledDeckRef.current = null;
    setPickedFanIndices([]);
    setShuffleSeed((s) => s + 1);
    if (isTarot) onChangeTarotDrawnCards([]);
    else onChangeLenormandDrawnCards([]);
  };

  const triggerDrawAllRandom = async () => {
    if (isShufflingCards || isBatchDrawing || drawingRef.current) return;
    const batch = new AbortController();
    drawingRef.current = batch;
    setIsBatchDrawing(true);
    try {
      shuffledDeckRef.current = null;
      setPickedFanIndices([]);
      let acc: DrawnCardItem[] = [];
      for (let i = 0; i < currentSpread.cardCount; i += 1) {
        const next = await drawSingleNext(acc, batch.signal);
        if (drawingRef.current !== batch || !next) return;
        acc = next;
      }
      if (isTarot) onChangeTarotDrawnCards(acc);
      else onChangeLenormandDrawnCards(acc);
    } finally {
      if (drawingRef.current === batch) {
        drawingRef.current = null;
        setIsBatchDrawing(false);
      }
    }
  };

  const hasCompleteSpread = drawn.length === currentSpread.cardCount;
  const nextPositionName = currentSpread.positions[drawn.length] ?? `第 ${drawn.length + 1} 张`;

  const livePayload = React.useMemo(
    () => (hasCompleteSpread ? buildPayload() : {}),
    [buildPayload, hasCompleteSpread],
  );

  const calc = useLiveDivinationCalc({
    method,
    enabled: hasCompleteSpread,
    payload: livePayload,
    question,
    promptTier,
    autoSaveMode: currentMode === 'manual' ? 'on-engage' : 'immediate',
  });

  useVisualBoard(boardHostRef, method, hasCompleteSpread && currentMode !== 'manual' ? calc.result : null);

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

  const previewCount = Math.min(currentSpread.cardCount, 6);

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
                if (isTarot) {
                  onChangeTarotDrawnCards([]);
                  onChangeTarotDrawMode(next);
                } else {
                  onChangeLenormandDrawnCards([]);
                  onChangeLenormandDrawMode(next);
                }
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
            aria-label={`选择${isTarot ? '塔罗' : '雷诺曼'}牌阵`}
            value={currentSpreadId}
            onValueChange={(val) => {
              clearCardTimers();
              if (isTarot) {
                onChangeTarotDrawnCards([]);
                onChangeTarotSpreadId(val);
              } else {
                onChangeLenormandDrawnCards([]);
                onChangeLenormandSpreadId(val);
              }
            }}
          >
            {isTarot
              ? TAROT_SPREAD_CATEGORIES.map((cat) => (
                  <optgroup key={cat.id} label={cat.label}>
                    {cat.spreadIds.map((sid) => {
                      const sp = spreads.find((s) => s.id === sid);
                      if (!sp) return null;
                      return (
                        <option key={sp.id} value={sp.id}>
                          {`${sp.name}（${sp.cardCount} 张）`}
                        </option>
                      );
                    })}
                  </optgroup>
                ))
              : spreads.map((sp) => (
                  <option key={sp.id} value={sp.id}>
                    {`${sp.name}（${sp.cardCount} 张）`}
                  </option>
                ))}
          </Select>
        </div>

        {isTarot ? (
          <div
            className={`card-studio-config-pills${!mobileConfigOpen ? ' is-mobile-collapsed' : ''}`}
          >
            <UiSegmentedControl<'all' | 'major'>
              value={tarotDeckScope}
              options={[
                { value: 'all', label: '78张' },
                { value: 'major', label: '大阿22' },
              ]}
              onChange={(nextScope) => {
                clearCardTimers();
                onChangeTarotDrawnCards([]);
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
                  clearCardTimers();
                  onChangeTarotDrawnCards([]);
                  onChangeTarotReversalMode(nextRev);
                }}
              />
            ) : null}
          </div>
        ) : currentSpread.id === 'grandTableau' ? (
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
        ) : null}
      </div>
    </div>
  );

  const manualSelectorsSurface = (
    <div className="card-table-surface">
      <div className="workspace-ui-form-body card-studio-manual-wrap">
        <div className="tarot-manual-preview-row">
          {drawn.slice(0, 6).map((c, idx) =>
            isTarot ? (
              <TarotCardFace key={idx} card={c} />
            ) : (
              <LenormandCardFace key={idx} card={c} />
            ),
          )}
        </div>

        {drawn.slice(0, currentSpread.cardCount).map((item, i) => {
          const posName = currentSpread.positions[i] ?? `第 ${i + 1} 张`;
          return (
            <div
              key={i}
              className={`workspace-ui-form-row${isTarot ? ' is-two-column' : ''}`}
            >
              <LabeledSelect
                label={`${i + 1}. ${posName}`}
                options={deckForManual.map((d) => ({
                  value: String(d.id),
                  label: `${d.id}. ${d.name}`,
                }))}
                value={String(item.id)}
                onChange={(val) => {
                  const picked =
                    deckForManual.find((d) => d.id === Number(val)) ?? deckForManual[0]!;
                  const next = [...drawn];
                  next[i] = { ...next[i]!, id: picked.id, name: picked.name };
                  if (isTarot) onChangeTarotDrawnCards(next);
                  else onChangeLenormandDrawnCards(next);
                }}
              />
              {isTarot ? (
                <LabeledSelect
                  label="正逆位"
                  options={[
                    { value: 'false', label: '正位' },
                    { value: 'true', label: '逆位' },
                  ]}
                  value={String(Boolean(item.reversed))}
                  onChange={(val) => {
                    const next = [...drawn];
                    next[i] = { ...next[i]!, reversed: val === 'true' };
                    onChangeTarotDrawnCards(next);
                  }}
                />
              ) : null}
            </div>
          );
        })}
      </div>
    </div>
  );

  return (
    <div className={`card-table-app${hasCompleteSpread ? ' is-revealed' : ''}`}>
      {configToolbar}

      {hasCompleteSpread ? (
        <div className="card-table-split is-complete">
          <div className="card-table-main-col">
            {currentMode === 'manual' ? (
              manualSelectorsSurface
            ) : (
              <div className="card-table-surface is-revealed is-board-hosted">
                <div className="card-table-surface-head">
                  <div className="card-table-surface-meta">
                    {!calc.result ? <strong>{currentSpread.name}</strong> : null}
                    <span>{`已启 ${drawn.length} 张`}</span>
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
                    <div className="tarot-interactive-spread-row">
                      {drawn.slice(0, previewCount).map((drawnCard, idx) => (
                        <div key={idx} className="card-studio-slot is-revealed">
                          <small className="card-studio-slot-pos">
                            {`${idx + 1}. ${currentSpread.positions[idx] ?? drawnCard.position}`}
                          </small>
                          <div className="card-studio-reveal-face">
                            {isTarot ? (
                              <TarotCardFace card={drawnCard} />
                            ) : (
                              <LenormandCardFace card={drawnCard} />
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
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
          {stepBar}

          {currentMode === 'random' ? (
            <div className="card-studio-table">
              <div className="tarot-preview-cards-row" data-count={previewCount}>
                {Array.from({ length: previewCount }, (_, i) => {
                  const posName = currentSpread.positions[i] ?? `第 ${i + 1} 牌位`;
                  return (
                    <div key={i} className="card-studio-slot">
                      <small className="card-studio-slot-pos">{`${i + 1}. ${posName}`}</small>
                      <CardBackTile
                        label={posName}
                        deckTheme={isTarot ? 'tarot' : 'lenormand'}
                        backUrl={backUrl}
                      />
                    </div>
                  );
                })}
              </div>
              {currentSpread.cardCount > 6 ? (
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
              <div className="tarot-interactive-spread-row" data-count={previewCount}>
                {Array.from({ length: previewCount }, (_, idx) => {
                  const posName = currentSpread.positions[idx] ?? `第 ${idx + 1} 张`;
                  const drawnCard = drawn[idx];
                  return (
                    <div key={idx} className={`card-studio-slot${drawnCard ? ' is-revealed' : ''}`}>
                      <small className="card-studio-slot-pos">{`${idx + 1}. ${posName}`}</small>
                      {drawnCard ? (
                        <>
                          <div className="card-studio-reveal-face">
                            {isTarot ? (
                              <TarotCardFace card={drawnCard} />
                            ) : (
                              <LenormandCardFace card={drawnCard} />
                            )}
                          </div>
                          <div className="tarot-slot-drawn-caption">
                            {`${drawnCard.name}${
                              drawnCard.reversed === undefined
                                ? ''
                                : drawnCard.reversed
                                  ? ' · 逆位'
                                  : ' · 正位'
                            }`}
                          </div>
                        </>
                      ) : (
                        <CardBackTile
                          label={posName}
                          active={idx === drawn.length}
                          deckTheme={isTarot ? 'tarot' : 'lenormand'}
                          backUrl={backUrl}
                          onClick={
                            idx === drawn.length
                              ? () => void triggerDrawNext(focusedFanIndex ?? undefined)
                              : undefined
                          }
                        />
                      )}
                    </div>
                  );
                })}
              </div>

              <ScrollableCardDeckPanel
                fanCount={deckCount}
                pickedIndices={pickedFanIndices}
                isShuffling={isShufflingCards}
                isBusy={isBatchDrawing}
                shuffleSeed={shuffleSeed}
                nextPositionName={nextPositionName}
                deckTheme={isTarot ? 'tarot' : 'lenormand'}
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
                      ? `翻开第 ${focusedFanIndex + 1} 张 · ${nextPositionName}`
                      : `抽第 ${drawn.length + 1} 张 · ${nextPositionName}`}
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
