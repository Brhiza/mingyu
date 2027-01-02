import { ritualPrimaryButton } from './studio-classes';
import { StudioButton } from './StudioButton';
import { CastingStepBar } from './CastingStepBar';
import * as React from 'react';
import { randomContext } from '../../../systems/random';
import { isMovingYao, isYangYao } from '../../../systems/shared/hexagram-lines';
import { buildDayangManualLine, computeDayangSingleChange, computeDayangThreeChanges, rollThreeCoins, type CoinThrow, type DayangChangeStep, type DayangLineResult } from './ritual-rng';
import { CoinTrayVisual } from './CoinTrayVisual';
import { YarrowTrayVisual } from './YarrowTrayVisual';
import { YAO_POS_LABELS } from './liuyao-ritual-labels';

export { buildDayangManualLine, computeDayangSingleChange, computeDayangThreeChanges, rollShengbeiResult, rollThreeCoins, rollYarrowSingleLine } from "./ritual-rng";
export type { CoinThrow, DayangChangeStep, DayangLineResult, ShengbeiFace, ShengbeiKind, ShengbeiResult } from './ritual-rng';

export type LiuyaoLivePreview = { originalName: string; changedName?: string; palaceText?: string; };

const YAO_PILL_CHOICES = [[7, '少阳'], [8, '少阴'], [9, '老阳○'], [6, '老阴×']] as const;

/**
 * 六爻摇卦/揲蓍/录爻分栏与阶段感知操作条。
 */
export function useInteractiveLiuyaoParts({ mode, coinThrows, manualYaos, yarrowLines, isShaking,
  isHoldingShell = false, isCascading = false, showSubmitButton = true, liuyaoPreview = null,
  onRequestShakeCoin, onHoldShakeStart, onHoldShakeRelease, onRequestCascadeCast, onUpdateCoins,
  onUpdateManual, onUpdateYarrow,
}: {
  mode: 'coins' | 'manual' | 'yarrow'; coinThrows: readonly CoinThrow[];
  manualYaos: readonly (6 | 7 | 8 | 9)[]; yarrowLines: readonly DayangLineResult[]; isShaking: boolean;
  isHoldingShell?: boolean; isCascading?: boolean; showSubmitButton?: boolean;
  liuyaoPreview?: LiuyaoLivePreview | null;
  onRequestShakeCoin: () => void;
  onHoldShakeStart?: () => void;
  onHoldShakeRelease?: () => void;
  onRequestCascadeCast?: () => void;
  onUpdateCoins: (next: CoinThrow[]) => void;
  onUpdateManual: (next: Array<6 | 7 | 8 | 9>) => void;
  onUpdateYarrow: (next: DayangLineResult[]) => void;
}): {
  stepBar: React.ReactNode; leftExtra: React.ReactNode; rightContent: React.ReactNode;
  actions: React.ReactNode; isComplete: boolean;
  cancelPendingYarrowCast: () => void;
} {
  const [yarrowSplitInfo, setYarrowSplitInfo] = React.useState<DayangChangeStep | null>(null);
  const [fullManualYarrow, setFullManualYarrow] = React.useState(false);
  const [selectedSplit, setSelectedSplit] = React.useState<number | null>(24);
  const [manualChanges, setManualChanges] = React.useState<DayangChangeStep[]>([]);
  const yarrowTimersRef = React.useRef<number[]>([]);
  const yarrowGenerationRef = React.useRef(0);

  const clearYarrowTimers = React.useCallback(() => {
    yarrowGenerationRef.current++;
    for (const id of yarrowTimersRef.current) window.clearTimeout(id);
    yarrowTimersRef.current = [];
  }, []);

  const cancelPendingYarrowCast = React.useCallback(() => {
    clearYarrowTimers();
    setYarrowSplitInfo(null);
  }, [clearYarrowTimers]);

  React.useLayoutEffect(() => {
    if (mode !== 'yarrow') {
      setYarrowSplitInfo(null);
      setManualChanges([]);
    }
    return clearYarrowTimers;
  }, [mode, clearYarrowTimers]);

  const yarrowYaos = yarrowLines.map(({ value }) => value);
  const manualStep = (manualChanges.length + 1) as DayangChangeStep['step'];
  const manualRemaining = manualChanges.at(-1)?.after ?? 49;
  const visibleYaos =
    mode === 'coins' ? coinThrows.map((t) => t.total) : mode === 'manual' ? manualYaos : yarrowYaos;
  const isComplete = mode === 'manual' || visibleYaos.length >= 6;
  const isBusy = isShaking || isHoldingShell || isCascading || Boolean(yarrowSplitInfo);
  const canTapCast = !isBusy && visibleYaos.length < 6;

  const count = visibleYaos.length;
  const nextPosition = YAO_POS_LABELS[count];
  const headTitle = mode === 'manual' ? '逐爻定阴阳动静'
    : mode === 'coins' ? (isComplete ? '六爻已成' : `待摇${nextPosition}`)
      : isComplete ? '十八变成卦'
        : fullManualYarrow ? `大衍揲蓍 · ${nextPosition} · 第${manualStep}/3变`
          : `大衍揲蓍 · ${nextPosition}`;

  const handleToggleFullManualYarrow = React.useCallback((next: boolean) => {
    clearYarrowTimers();
    setYarrowSplitInfo(null);
    setManualChanges([]);
    setFullManualYarrow(next);
    setSelectedSplit(next ? null : 24);
  }, [clearYarrowTimers]);

  const runInteractiveDayangSplit = React.useCallback(
    (leftSplit?: number) => {
      if (mode !== 'yarrow' || isBusy || yarrowLines.length >= 6) return;
      if (fullManualYarrow) {
        if (typeof leftSplit !== 'number') return;
        clearYarrowTimers();
        const generation = yarrowGenerationRef.current;
        const step = (manualChanges.length + 1) as DayangChangeStep['step'];
        const remaining = manualChanges.at(-1)?.after ?? 49;
        const change = computeDayangSingleChange(remaining, leftSplit, step);
        const nextChanges = [...manualChanges, change];
        setYarrowSplitInfo(change);
        yarrowTimersRef.current = [window.setTimeout(() => {
          if (generation !== yarrowGenerationRef.current) return;
          yarrowTimersRef.current = [];
          setYarrowSplitInfo(null);
          setSelectedSplit(null);
          if (step < 3) {
            setManualChanges(nextChanges);
          } else {
            const res = buildDayangManualLine([nextChanges[0]!.left, nextChanges[1]!.left, change.left]);
            setManualChanges([]);
            onUpdateYarrow([...yarrowLines, res]);
          }
        }, 210)];
        return;
      }
      clearYarrowTimers();
      const generation = yarrowGenerationRef.current;
      const splitPoint =
        typeof leftSplit === 'number' ? leftSplit : 14 + randomContext().integer(21);
      const res = computeDayangThreeChanges(splitPoint);
      setYarrowSplitInfo(res.changes[0]);

      const phases = [
        () => setYarrowSplitInfo(res.changes[1]),
        () => setYarrowSplitInfo(res.changes[2]),
        () => {
          yarrowTimersRef.current = [];
          setYarrowSplitInfo(null);
          onUpdateYarrow([...yarrowLines, res]);
        },
      ];
      yarrowTimersRef.current = [210, 420, 640].map((delay, index) => window.setTimeout(() => {
        if (generation === yarrowGenerationRef.current) phases[index]!();
      }, delay));
    },
    [clearYarrowTimers, fullManualYarrow, isBusy, manualChanges, mode, onUpdateYarrow, yarrowLines],
  );

  const handleCastNext = () => {
    if (!canTapCast) return;
    if (mode === 'coins') onRequestShakeCoin();
    if (mode === 'yarrow' && selectedSplit !== null) runInteractiveDayangSplit(selectedSplit);
  };

  const handleCascade = () => {
    if (isBusy || visibleYaos.length >= 6 || (mode === 'yarrow' && fullManualYarrow)) return;
    if (onRequestCascadeCast) {
      onRequestCascadeCast();
      return;
    }
    if (mode === 'coins') {
      const rest = Array.from({ length: 6 - coinThrows.length }, () => rollThreeCoins());
      onUpdateCoins([...coinThrows, ...rest]);
    } else if (mode === 'yarrow') {
      const rest = Array.from({ length: 6 - yarrowLines.length }, () => computeDayangThreeChanges());
      onUpdateYarrow([...yarrowLines, ...rest]);
    }
  };

  const handleReset = () => {
    cancelPendingYarrowCast();
    setManualChanges([]);
    setSelectedSplit(fullManualYarrow ? null : 24);
    if (mode === 'coins') onUpdateCoins([]);
    else if (mode === 'yarrow') onUpdateYarrow([]);
  };

  const sealNode =
    isComplete && liuyaoPreview ? <div className="liuyao-seal-banner inline-flex items-center gap-2 rounded-full border border-primary/40 bg-ring-soft px-3 py-1" aria-live="polite">
      <span className="liuyao-seal-stamp px-1.5 py-[1px] rounded-[4px] border-[1.5px] border-primary-strong text-primary-strong font-serif text-[10.5px] font-extrabold leading-[1.2]">成卦</span>
      <strong className="liuyao-seal-name font-serif text-[13px] font-bold text-foreground">
        {liuyaoPreview.changedName && liuyaoPreview.changedName !== liuyaoPreview.originalName
          ? `${liuyaoPreview.originalName} → ${liuyaoPreview.changedName}`
          : liuyaoPreview.originalName}
      </strong>
      {liuyaoPreview.palaceText ? <small className="liuyao-seal-palace text-[11.5px] text-muted-foreground">{liuyaoPreview.palaceText}</small> : null}
    </div> : null;

  const stepBar =
    mode === 'coins' || mode === 'yarrow' ? <div className="ritual-step-stack relative z-[1] flex flex-col items-center gap-2 w-full">
      <CastingStepBar label="六爻进度" layout="lines" steps={YAO_POS_LABELS.map((label, index) => ({
        label,
        done: index < visibleYaos.length,
        current: !isComplete && index === visibleYaos.length,
      }))} />
      {sealNode}
    </div> : (
      sealNode
    );

  const headNode = (
    <div className="manual-entry-head flex items-center justify-between gap-3 text-foreground">
      <strong>{headTitle}</strong>
      <span className="manual-progress-pill inline-flex items-center px-2.5 py-0.5 rounded-full text-[12px] font-semibold bg-ring-soft text-primary-strong">{`${visibleYaos.length} / 6`}</span>
    </div>
  );

  const nextLabel = mode === 'yarrow' && fullManualYarrow
    ? (selectedSplit === null ? `请点选第${manualStep}变策位` : `确认第${manualStep}变（第 ${selectedSplit} 策）`)
    : `${mode === 'coins' ? '摇' : '演'}${YAO_POS_LABELS[count]} (${count + 1}/6)`;
  const castLabel = isCascading ? '连摇成卦中…' : yarrowSplitInfo ? (fullManualYarrow ? `第${yarrowSplitInfo.step}变推演中…` : '三变演爻中…')
    : isShaking || isHoldingShell ? '摇卦中…' : nextLabel;
  const castDisabled = isBusy || (mode === 'yarrow' && fullManualYarrow && selectedSplit === null);
  const submit = showSubmitButton && <StudioButton type="submit" className={ritualPrimaryButton}>开始占卜</StudioButton>;
  const reset = mode !== 'manual' && (count > 0 || manualChanges.length > 0) && <StudioButton
    className={`workspace-ui-button is-secondary${count < 6 ? ' manual-reset-inline-btn' : ''}`}
    disabled={count < 6 && isBusy} onClick={handleReset}>重起</StudioButton>;
  const actions = mode === 'manual' && !showSubmitButton ? null : <>
    {isComplete ? submit : <>
      <StudioButton className={ritualPrimaryButton} disabled={castDisabled} onClick={handleCastNext}>{castLabel}</StudioButton>
      {!(mode === 'yarrow' && fullManualYarrow) ? <StudioButton className="workspace-ui-button is-secondary" disabled={isBusy} onClick={handleCascade}>
        {mode === 'coins' ? '一键连摇' : '连演六爻'}
      </StudioButton> : null}
    </>}
    {reset}
  </>;

  const leftExtra = mode !== 'manual' && <div className="liuyao-studio-left-group flex min-w-0 flex-col gap-2.5">
    {headNode}
    {mode === 'coins' ? <CoinTrayVisual coinThrows={coinThrows} animatingIndex={coinThrows.length - 1} isShakingShell={isShaking}
      isHoldingShell={isHoldingShell} canTap={canTapCast} onTapCast={handleCastNext} onHoldStart={onHoldShakeStart} onHoldEnd={onHoldShakeRelease} /> : <YarrowTrayVisual yarrowYaos={yarrowYaos} selectedSplit={selectedSplit} lastDayangDetail={yarrowLines.at(-1)} activeSplitInfo={yarrowSplitInfo} canTap={canTapCast}
        fullManual={fullManualYarrow} manualStep={manualStep} manualRemaining={manualRemaining}
        onChangeSelectedSplit={setSelectedSplit} onSplitCast={runInteractiveDayangSplit} onToggleFullManual={handleToggleFullManualYarrow} />}
  </div>;

  const stackNode = (
    <div className="liuyao-reveal-stack mx-auto grid gap-1.5 w-[min(100%,_580px)] max-[679px]:gap-1" aria-label="逐爻显示六爻卦象">
      {[5, 4, 3, 2, 1, 0].map((i) => {
        const val = visibleYaos[i];
        const isYin = Boolean(val) && !isYangYao(val);
        const isMoving = isMovingYao(val);
        const yaoLabel = YAO_PILL_CHOICES.find(([value]) => value === val)?.[1] ?? '';

        return <div key={i}
          className={`liuyao-reveal-row grid items-center min-h-8.5 max-[679px]:min-h-7 ${
            val ? 'text-content-secondary is-filled' : 'text-subtle-foreground'
          } ${
            mode === 'manual'
              ? 'grid-cols-[40px_minmax(64px,1fr)_auto] gap-2.5 max-[679px]:grid-cols-[32px_minmax(28px,1fr)_auto] max-[679px]:gap-1.5'
              : 'grid-cols-[42px_minmax(100px,1fr)_minmax(72px,0.85fr)] gap-3 max-[679px]:grid-cols-[32px_minmax(42px,1fr)_auto] max-[679px]:gap-1.5'
          }${i === visibleYaos.length - 1 ? ' is-latest' : ''}`}>
          <span className="liuyao-reveal-label text-[13px] max-[679px]:text-xs">{YAO_POS_LABELS[i]}</span>
          <span
            className={`liuyao-reveal-line justify-center flex items-center gap-3.5 max-[679px]:gap-2 min-w-0 h-3.5 ${
              val ? 'border-transparent is-filled' : '[border-block:1px_dashed_var(--border-soft)]'
            }${isYin ? ' is-yin' : ' is-yang'}${isMoving ? ' is-moving' : ''}`}>
            {val && <><i />{isYin && <i />}</>}
          </span>
          {mode === 'manual' ? <div className="manual-yao-pill-group grid shrink-0 grid-cols-4 gap-1.5 max-[679px]:gap-1">
            {YAO_PILL_CHOICES.map(([value, label]) => {
              const isActive = manualYaos[i] === value;
              const isMovingPill = isMovingYao(value);
              const stateClass = isActive
                ? isMovingPill
                  ? 'border-[#b45309] bg-[#b45309] text-white font-semibold is-active is-moving'
                  : 'border-primary-strong bg-primary-strong text-primary-foreground font-semibold is-active'
                : `bg-card border-border text-content-secondary font-medium hover:border-primary-strong hover:text-primary-strong${isMovingPill ? ' is-moving' : ''}`;
              return <StudioButton key={value}
                aria-pressed={isActive}
                className={`manual-yao-pill whitespace-nowrap px-2.5 py-1 rounded-full border text-xs cursor-pointer transition-colors max-[679px]:px-1.5 max-[679px]:text-[11px] ${stateClass}`}
                title={`${YAO_POS_LABELS[i]}设为${label} (${value})`}
                onClick={() => {
                  const next = [...manualYaos] as Array<6 | 7 | 8 | 9>;
                  next[i] = value;
                  onUpdateManual(next);
                }}>
                {label}
              </StudioButton>;
            })}
          </div> : <span className="liuyao-reveal-value text-[13px] overflow-hidden text-ellipsis whitespace-nowrap">
            {val ? yaoLabel : mode === 'coins' ? '待摇' : '待演'}
          </span>}
        </div>;
      })}
    </div>
  );

  const rightContent = mode === 'manual' ? <>{headNode}{stackNode}</> : stackNode;

  return { stepBar, leftExtra, rightContent, actions, isComplete, cancelPendingYarrowCast };
}
