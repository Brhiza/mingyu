import { StudioButton } from './StudioButton';
import * as React from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { CardBackTile } from './CardBackTile';
import type { CardDeckTheme } from './card-draw-types';
import { useHorizontalScrub } from './useHorizontalScrub';
import { ritualMiniBtnClass, studioStepButton } from './studio-classes';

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

export function ScrollableCardDeckPanel({ fanCount, pickedIndices, isShuffling, isBusy, shuffleSeed,
  nextPositionName, deckTheme = 'tarot', backUrl, onPickCard, onShuffle, onActiveIndexChange,
}: {
  fanCount: number; pickedIndices: readonly number[]; isShuffling: boolean; isBusy: boolean;
  shuffleSeed: number; nextPositionName: string; deckTheme?: CardDeckTheme; backUrl?: string;
  onPickCard: (fanIndex: number) => void;
  onShuffle: () => void;
  onActiveIndexChange?: (index: number | null) => void;
}) {
  const [stageEl, setStageEl] = React.useState<HTMLDivElement | null>(null);
  const wheelCooldown = React.useRef(0);
  const wheelHandlerRef = React.useRef<(event: WheelEvent) => void>(() => {});
  const pickedSet = React.useMemo(() => new Set(pickedIndices), [pickedIndices]);
  const [activeIndex, setActiveIndex] = React.useState<number | null>(() =>
    findNearestAvailableIndex(fanCount, new Set(pickedIndices), Math.floor((fanCount - 1) / 2), 1),
  );
  const [isScrubbing, setIsScrubbing] = React.useState(false);

  const mid = Math.max((fanCount - 1) / 2, 0.5);

  // 洗牌或牌数变化时重置到居中的未抽牌
  React.useEffect(() => {
    setActiveIndex(findNearestAvailableIndex(fanCount, pickedSet, Math.floor((fanCount - 1) / 2), 1));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shuffleSeed, fanCount]);

  // 当前弹起牌被抽走或越界时，自动切换至最近未抽牌
  React.useEffect(() => {
    setActiveIndex((prev) => {
      if (prev !== null && prev >= 0 && prev < fanCount && !pickedSet.has(prev)) return prev;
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
    if (next !== activeIndex) setActiveIndex(next);
  };

  wheelHandlerRef.current = (e: WheelEvent) => {
    const absX = Math.abs(e.deltaX);
    const absY = Math.abs(e.deltaY);
    const isHorizontal = (absX > absY && absX > 4) || (e.shiftKey && absY > 4);
    if (!isHorizontal) return;
    e.preventDefault();
    const now = Date.now();
    if (now - wheelCooldown.current < 45) return;
    wheelCooldown.current = now;
    const delta = absX >= absY ? e.deltaX : e.deltaY;
    stepFocus(delta > 0 ? 1 : -1);
  };

  React.useEffect(() => {
    if (!stageEl) return;
    const listener = (event: WheelEvent) => wheelHandlerRef.current(event);
    stageEl.addEventListener('wheel', listener, { passive: false });
    return () => {
      stageEl.removeEventListener('wheel', listener);
    };
  }, [stageEl]);

  const busy = isShuffling || isBusy;
  const scrub = useHorizontalScrub(busy ? null : activeIndex, (start, steps) => {
    const next = findNearestAvailableIndex(fanCount, pickedSet, start + steps, steps < 0 ? -1 : 1);
    if (next !== null) setActiveIndex(next);
  }, (width) => Math.max(4, Math.min(18, Math.max(width - 60, 160) / Math.max(fanCount - 1, 1))),
    { threshold: 6, onScrub: setIsScrubbing });

  return <div className={`tarot-arc-fan-panel my-1 w-full overflow-hidden rounded-xl border border-border bg-muted p-2.5 text-center`}>
    <div className="tarot-arc-fan-head mb-1 flex items-center justify-between gap-2 px-0.5 min-w-0">
      <div className="card-deck-active-status inline-flex items-center gap-1.5 min-w-0 flex-auto">
        <span className="tarot-arc-fan-hint text-[12px] font-semibold text-content-secondary text-left min-w-0 overflow-hidden text-ellipsis whitespace-nowrap max-[680px]:text-[11.5px]">{`待抽：${nextPositionName}`}</span>
        <span className="card-deck-active-badge inline-flex items-center shrink-0 p-0 rounded-none bg-transparent border-0 text-muted-foreground text-[11px] font-medium tabular-nums whitespace-nowrap" data-testid="deck-active-badge">
          {isShuffling
            ? '洗牌中…'
            : activeIndex !== null
              ? `${activeIndex + 1}/${fanCount}`
              : '已抽完'}
        </span>
      </div>
      <div className="card-deck-head-actions inline-flex items-center gap-1 shrink-0">
        {([-1, 1] as const).map((direction) => {
          const Icon = direction < 0 ? ChevronLeft : ChevronRight;
          const disabled = busy || activeIndex === null ||
            findNextAvailableIndex(fanCount, pickedSet, activeIndex, direction) === activeIndex;
          return <StudioButton key={direction} className={studioStepButton} disabled={disabled}
            aria-label={direction < 0 ? '切到上一张' : '切到下一张'} onClick={() => stepFocus(direction)}>
            <Icon className="size-3.5" aria-hidden="true" />
          </StudioButton>;
        })}
        <StudioButton disabled={isShuffling || isBusy} className={`${ritualMiniBtnClass} card-shuffle-trigger`} onClick={onShuffle}>
          {isShuffling ? '洗牌中…' : '洗牌'}
        </StudioButton>
      </div>
    </div>
    {isShuffling ? <div className="card-shuffle-orbit relative h-44 flex items-center justify-center" aria-label="洗牌切牌动画">
      {[0, 1, 2, 3, 4].map((idx) => <span key={idx}
        className="card-shuffle-flying absolute w-23 h-34.5 animate-[cardShuffleOrbit_0.56s_ease-in-out_both] "
        style={{ '--shuffle-idx': idx, animationDelay: `${idx * 55}ms` } as React.CSSProperties}>
        <CardBackTile deckTheme={deckTheme} backUrl={backUrl} fillHeight />
      </span>)}
    </div> : <div className="card-deck-rail-wrap relative w-full min-w-0">
      <div {...scrub.handlers}
        ref={setStageEl}
        className={`card-deck-fan-stage relative select-none w-full touch-pan-y px-2.5 pt-7 pb-2 outline-none cursor-grab max-[680px]:px-1.5 max-[680px]:pt-5.5 max-[680px]:pb-1.5${isScrubbing ? ' is-scrubbing' : ''}`}
        tabIndex={0} role="slider" aria-label="滑动切换弹起的牌" aria-valuemin={1} aria-valuemax={fanCount}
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
        }}>
        <div key={shuffleSeed} className="card-deck-fan-canvas relative h-31 w-full min-[680px]:h-38">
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

            return <StudioButton key={f} disabled={isPicked || isBusy} data-active={isFocused ? 'true' : undefined}
              className={`tarot-arc-fan-card absolute bottom-1 cursor-pointer p-0${isPicked ? ' is-picked' : ''}${isFocused ? ' is-focused' : ''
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
                if (scrub.suppressClick() || isPicked || isBusy) return;
                if (f === activeIndex) {
                  onPickCard(f);
                } else {
                  setActiveIndex(f);
                }
              }}>
              <span className="tarot-arc-fan-card-inner is-blooming block w-full h-full">
                <CardBackTile deckTheme={deckTheme} backUrl={backUrl} fillHeight />
              </span>
            </StudioButton>;
          })}
        </div>
      </div>
      <div className="card-deck-swipe-tip mt-0.5 tracking-[0.03em] text-[11px] text-muted-foreground">左右滑动切牌 · 点击弹起牌翻开</div>
    </div>}
  </div>;
}
