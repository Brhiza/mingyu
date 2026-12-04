import { StudioButton } from './StudioButton';
import { YAO_NAME_MAP, YAO_POS_LABELS } from "./liuyao-ritual-labels";
import type { CSSProperties } from 'react';
import { useHorizontalScrub } from './useHorizontalScrub';
import { studioStepButton } from './studio-classes';
import { coinTrayClass } from './CoinTrayVisual';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { type DayangChangeStep, type DayangLineResult } from './ritual-rng';

export function YarrowTrayVisual({ yarrowYaos, selectedSplit, lastDayangDetail, activeSplitInfo,
  canTap = false, onChangeSelectedSplit, onSplitCast,
}: {
  yarrowYaos: readonly (6 | 7 | 8 | 9)[]; selectedSplit: number;
  lastDayangDetail?: DayangLineResult | null; activeSplitInfo?: DayangChangeStep | null;
  canTap?: boolean;
  onChangeSelectedSplit: (nextSplit: number) => void;
  onSplitCast?: (leftSplit: number) => void;
}) {
  const doneCount = yarrowYaos.length;
  const totalStalks = activeSplitInfo?.before ?? 49;
  const minSplit = 6;
  const maxSplit = 43;
  const clampSplit = (value: number) => Math.max(minSplit, Math.min(maxSplit, value));
  const phaseLabels: Record<1 | 2 | 3, string> = { 1: '一变 · 分二挂一', 2: '二变 · 揲四归奇', 3: '三变 · 定爻成策' };

  let captionText = '左右滑动选分二位置 · 点弹起竹策或下方按钮演初爻';
  if (activeSplitInfo) {
    captionText = `${phaseLabels[activeSplitInfo.step]}（左 ${activeSplitInfo.left} · 右 ${activeSplitInfo.right}）`;
  } else if (doneCount > 0 && doneCount < 6) {
    const latest = yarrowYaos[doneCount - 1]!;
    const pos = YAO_POS_LABELS[doneCount - 1] ?? '';
    const chain = lastDayangDetail
      ? `（49→${lastDayangDetail.changes.map((c) => c.after).join('→')}）`
      : '';
    captionText = `${pos}已得 ${YAO_NAME_MAP[latest]}${chain} · 滑动选位再演下一爻`;
  } else if (doneCount >= 6) captionText = '十八变圆满 · 六爻已成';

  const previewSplit = activeSplitInfo?.left ?? selectedSplit;
  const activeIdx = previewSplit - 1;
  const isWaitingPick = doneCount < 6 && !activeSplitInfo;
  const splitInteractive = canTap && isWaitingPick;

  const stepSplit = (delta: -1 | 1) => {
    if (!splitInteractive) return;
    const next = clampSplit(selectedSplit + delta);
    if (next !== selectedSplit) onChangeSelectedSplit(next);
  };

  const stepButton = (delta: -1 | 1) => {
    const Icon = delta < 0 ? ChevronLeft : ChevronRight;
    return <StudioButton className={studioStepButton} aria-label={delta < 0 ? '左移一策' : '右移一策'}
      disabled={!splitInteractive || selectedSplit + delta !== clampSplit(selectedSplit + delta)}
      onClick={() => stepSplit(delta)}><Icon className="size-3.5" aria-hidden="true" /></StudioButton>;
  };

  const scrub = useHorizontalScrub(splitInteractive ? selectedSplit : null,
    (start, steps) => onChangeSelectedSplit(clampSplit(start + steps)),
    (width) => Math.max(4, Math.min(12, width / totalStalks)), { threshold: 5 });

  return <div
    className={`${coinTrayClass} manual-yarrow-tray flex-col border-dashed${doneCount >= 6 ? ' is-complete' : ''}${activeSplitInfo ? ' is-splitting' : ''
      }`}>
    <div className="manual-yarrow-stage flex flex-col items-center gap-2 w-full">
      <div className="manual-yarrow-bundles flex items-center justify-center gap-2" aria-hidden="true">
        {Array.from({ length: 6 }, (_, i) => {
          const val = yarrowYaos[i];
          return <span key={i}
            className={`manual-yarrow-stalk relative justify-center inline-flex items-center w-7.5 h-11 rounded-[7px] border border-[rgba(162,_128,_72,_0.28)] text-muted-foreground text-[11.5px] font-bold [transition:transform_0.18s_ease,_border-color_0.18s_ease,_background-color_0.18s_ease]${val ? ' is-done' : i === doneCount ? ' is-next' : ''
              }`}>
            {val ? YAO_POS_LABELS[i]!.slice(0, 1) : String(i + 1)}
          </span>;
        })}
      </div>
      {doneCount < 6 ? <div className="yarrow-split-bar inline-flex items-center justify-center gap-1.5 max-w-full">
        {stepButton(-1)}
        <span className="yarrow-active-badge inline-flex items-center px-2.5 py-0.5 rounded-full bg-ring-soft border border-primary/40 text-primary-strong text-[11.5px] font-bold whitespace-nowrap" data-testid="yarrow-active-badge">
          {activeSplitInfo
            ? `${phaseLabels[activeSplitInfo.step]} · 左 ${activeSplitInfo.left} / 右 ${activeSplitInfo.right}`
            : `第 ${selectedSplit} 策 · 左 ${selectedSplit} / 右 ${totalStalks - selectedSplit}`}
        </span>
        {stepButton(1)}
      </div> : null}
      <div className="yarrow-mat-wrap relative w-full pt-6">
        {isWaitingPick ? <span className="yarrow-focus-pin pointer-events-none absolute top-0 -translate-x-1/2 rounded-full bg-primary-strong px-2 text-xs font-bold text-primary-foreground" data-testid="yarrow-focus-pin"
          style={{ '--split-ratio': ((selectedSplit - 0.5) / totalStalks).toFixed(5) } as CSSProperties}>
          {`第 ${selectedSplit} 策`}
        </span> : null}
        <div {...scrub.handlers}
          className={`yarrow-mat-stalks select-none flex items-center justify-center gap-[2.5px] w-full max-w-full px-1 pt-3.5 pb-1.5 touch-pan-y outline-none focus-visible:rounded-[10px] max-[680px]:gap-[1.5px] max-[680px]:px-0.5 max-[680px]:pt-3 max-[680px]:pb-1${activeSplitInfo ? ' is-split' : ''}${splitInteractive ? ' is-interactive' : ''
            }`} tabIndex={doneCount < 6 ? 0 : undefined} role="slider" aria-label="滑动调整大衍分二位置，点击弹起竹策演爻"
          aria-valuemin={minSplit} aria-valuemax={maxSplit} aria-valuenow={selectedSplit}
          onKeyDown={(e) => {
            if (!splitInteractive) return;
            if (e.key === 'ArrowLeft') {
              e.preventDefault();
              stepSplit(-1);
            } else if (e.key === 'ArrowRight') {
              e.preventDefault();
              stepSplit(1);
            } else if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              onSplitCast?.(selectedSplit);
            }
          }}>
          {Array.from({ length: totalStalks }, (_, idx) => {
            const dist = Math.abs(idx - activeIdx);
            const isFocused = isWaitingPick && idx === activeIdx;
            const isNear1 = isWaitingPick && dist === 1;
            const isNear2 = isWaitingPick && dist === 2;
            const isRightBundle = doneCount < 6 && idx >= previewSplit;
            const isPreviewGap = isWaitingPick && idx === previewSplit;
            const isSplitGap = Boolean(activeSplitInfo) && idx === previewSplit;
            const isRightHalf = Boolean(activeSplitInfo) && idx >= previewSplit;
            const isEdgeMuted = isWaitingPick && (idx < minSplit - 1 || idx > maxSplit - 1);

            return <StudioButton key={idx} disabled={!splitInteractive} data-active={isFocused ? 'true' : undefined}
              className={`yarrow-single-reed [flex:1_1_3px] max-w-[5px] min-w-0.5 h-10.5 p-0 border-0 rounded-[2px] cursor-default [transition:transform_0.14s_ease,_margin_0.2s_ease,_filter_0.14s_ease,_opacity_0.16s_ease] max-[680px]:min-w-0.5 max-[680px]:h-9.5${isFocused ? ' is-focused' : ''}${isNear1 ? ' is-near-1' : isNear2 ? ' is-near-2' : ''
                }${isRightBundle ? ' is-right-bundle' : ''}${isPreviewGap ? ' is-preview-gap' : ''
                }${isRightHalf ? ' is-right-half' : ''}${isSplitGap ? ' is-split-gap' : ''}${isEdgeMuted ? ' is-edge-muted' : ''
                }`}
              aria-label={
                isFocused
                  ? `在第 ${idx + 1} 策处分二演爻`
                  : `将分二位置切到第 ${idx + 1} 策`
              }
              onClick={() => {
                if (scrub.suppressClick() || !splitInteractive) return;
                const tappedSplit = clampSplit(idx + 1);
                if (Math.abs(tappedSplit - selectedSplit) <= 1) {
                  onSplitCast?.(selectedSplit);
                } else {
                  onChangeSelectedSplit(tappedSplit);
                }
              }} />;
          })}
        </div>
      </div>
      <span className="manual-shell-caption text-[12.5px] font-semibold text-muted-foreground">{captionText}</span>
    </div>
  </div>;
}
