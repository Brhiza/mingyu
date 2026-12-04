import { StudioButton } from './StudioButton';
import * as React from 'react';
import { type CoinThrow } from './ritual-rng';
import { YAO_NAME_MAP, YAO_POS_LABELS } from './liuyao-ritual-labels';

export const coinFaceSrc = (yang: boolean) => `/divination-assets/ritual/coin-${yang ? 'heads' : 'tails'}.webp`;
export const coinTrayClass = 'manual-coin-tray relative flex w-full items-center justify-center gap-3 rounded-xl border border-border p-3';

export function CoinTrayVisual({ coinThrows, animatingIndex, isShakingShell, isHoldingShell = false,
  canTap = false, onTapCast, onHoldStart, onHoldEnd,
}: {
  coinThrows: readonly CoinThrow[]; animatingIndex: number; isShakingShell: boolean;
  isHoldingShell?: boolean; canTap?: boolean;
  onTapCast?: () => void;
  onHoldStart?: () => void;
  onHoldEnd?: () => void;
}) {
  const [shellImgFailed, setShellImgFailed] = React.useState(false);
  const [failedCoins, setFailedCoins] = React.useState<Record<string, boolean>>({});
  const [loadedSrcs, setLoadedSrcs] = React.useState<Record<string, boolean>>({});
  const pressingRef = React.useRef(false);
  const lastPointerEndRef = React.useRef(0);

  const markLoaded = React.useCallback((src: string) => {
    setLoadedSrcs((previous) => previous[src] ? previous : { ...previous, [src]: true });
  }, []);

  React.useEffect(() => {
    for (const src of [coinFaceSrc(true), coinFaceSrc(false)]) {
      const img = new Image();
      img.onload = () => markLoaded(src);
      img.src = src;
      if (img.complete && img.naturalWidth > 0) markLoaded(src);
    }
  }, [markLoaded]);

  React.useEffect(() => {
    const finishGlobalHold = () => {
      if (!pressingRef.current) return;
      pressingRef.current = false;
      lastPointerEndRef.current = Date.now();
      onHoldEnd?.();
    };
    const events = ['pointerup', 'pointercancel'] as const;
    events.forEach((event) => window.addEventListener(event, finishGlobalHold));
    return () => events.forEach((event) => window.removeEventListener(event, finishGlobalHold));
  }, [onHoldEnd]);

  const interactive = canTap && (Boolean(onHoldStart && onHoldEnd) || Boolean(onTapCast));

  const pointerHandlers = interactive
    ? {
      onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
        if (e.button !== 0 && e.pointerType === 'mouse') return;
        if (!onHoldStart || !onHoldEnd) return;
        pressingRef.current = true;
        onHoldStart();
      },
      onClick: () => {
        // 若刚刚通过真实指针完成按压松手，避免重复落爻
        if (Date.now() - lastPointerEndRef.current < 450) return;
        onTapCast?.();
      },
    }
    : {};

  const nextPos = YAO_POS_LABELS[coinThrows.length] ?? (coinThrows.length ? '下一爻' : '六爻');
  const showingShell = isShakingShell || isHoldingShell || !coinThrows.length;
  const trayClass = `${coinTrayClass}${isHoldingShell ? ' is-holding' : ''}${coinThrows.length >= 6 ? ' is-complete' : ''}`;
  const latest = coinThrows.at(-1);
  const content = showingShell || !latest ? <div className={`manual-shell-stage relative flex flex-col items-center gap-2${isShakingShell || isHoldingShell ? ' is-shaking' : ''}${isHoldingShell ? ' is-holding' : ''}`}>
    <div className={`manual-shell-aura absolute pointer-events-none`} aria-hidden="true" />
    {!shellImgFailed ? <img
      className="manual-shell-img relative z-[1] w-27.5 h-29.5 object-contain [filter:drop-shadow(0_10px_16px_rgba(92,_58,_20,_0.22))] max-[680px]:w-20.5 max-[680px]:h-22"
      src="/divination-assets/ritual/shell.webp" alt={isHoldingShell || isShakingShell ? '龟壳正在摇卦' : '按住或轻触龟壳起初爻'} loading="eager" decoding="async"
      draggable={false} onError={() => setShellImgFailed(true)} /> : null}
    <span className="manual-shell-caption text-[12.5px] font-semibold text-muted-foreground">
      {isHoldingShell
        ? `松手落钱 · ${nextPos}`
        : isShakingShell
          ? `正在摇${nextPos}…`
          : '按住或轻触龟壳起初爻'}
    </span>
  </div> : <div className="manual-coin-result-stage flex flex-col items-center gap-2.5">
    <div className="manual-coin-result-grid flex items-center justify-center gap-3.5">
      {latest.coins.map((val, idx) => {
        const isYang = val === 3;
        const imgKey = `${coinThrows.length}-${idx}-${val}`;
        const imgSrc = coinFaceSrc(isYang);
        const imgFailed = Boolean(failedCoins[imgKey]);
        const imgLoaded = Boolean(loadedSrcs[imgSrc]);
        const seed = (coinThrows.length * 7 + idx * 13 + val * 3) % 11;
        const tilt = (idx === 0 ? -9 : idx === 1 ? 4 : 10) + (seed - 5) * 1.3;
        const dy = idx === 1 ? -4 + (seed % 3) : 2 + ((seed + idx) % 4);
        return <div key={imgKey}
          style={
            {
              '--coin-rot': `${tilt.toFixed(1)}deg`,
              '--coin-dy': `${dy}px`,
              animationDelay: animatingIndex >= 0 ? `${idx * 60}ms` : undefined,
            } as React.CSSProperties
          }
          className={`manual-bronze-coin relative size-15 rounded-full transition sm:size-18${imgFailed ? '' : ' is-photo'}${imgLoaded ? ' is-photo-loaded' : ''
            } ${isYang ? 'is-front' : 'is-back'}${animatingIndex >= 0 ? ' is-spinning' : ''}`}
          aria-label={`第${idx + 1}枚铜钱：${isYang ? '字面(阳3)' : '背面(阴2)'}`}>
          {!imgFailed ? <img className="manual-bronze-coin-img" src={imgSrc} alt={isYang ? '铜钱正面（阳·3）' : '铜钱背面（阴·2）'} loading="eager" decoding="async" draggable={false}
            onLoad={() => markLoaded(imgSrc)}
            onError={() => setFailedCoins((prev) => ({ ...prev, [imgKey]: true }))} /> : null}
          {(!imgLoaded || imgFailed) && <strong className="absolute inset-0 grid place-items-center font-serif text-xl">{isYang ? '乾' : '阴'}</strong>}
          <small className="pointer-events-none absolute -right-1 -bottom-1 z-10 rounded-full border border-border
              bg-popover px-1.5 text-[10px] text-content-secondary">{isYang ? '阳 · 3' : '背 · 2'}</small>
        </div>;
      })}
    </div>
    <div className="manual-coin-result-caption inline-flex items-baseline gap-[7px] text-[12.5px]">
      <strong>{YAO_NAME_MAP[latest.total]}</strong>
      <span>{`${latest.total} 点 · ${YAO_POS_LABELS[coinThrows.length - 1] ?? ''}`}</span>
      {interactive ? <small>· 续摇下一爻</small> : null}
    </div>
  </div>;

  return interactive ? <StudioButton className={`${trayClass} is-tappable`} aria-label={`摇${nextPos}`} {...pointerHandlers}>{content}</StudioButton> : <div className={trayClass}>{content}</div>;
}
