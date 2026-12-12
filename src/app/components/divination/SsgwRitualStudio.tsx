import { StudioButton } from './StudioButton';
import { Button, Input } from '../../../components/ui/index';
import * as React from 'react';
import { randomContext } from '../../../systems/random';
import { type RitualReadingProps } from './LiveStudioResult';
import { RitualStage, ShengbeiPair } from './RitualStage';
import type { ShengbeiFace, ShengbeiKind } from './ritual-rng';
import { AltarBoard, LiveStudioDock, useRitualResult } from './LiveStudioResult';
import { ritualMiniBtnClass, ssgwCupCushionClass } from './studio-classes';

const CN_DIGITS = ['零', '一', '二', '三', '四', '五', '六', '七', '八', '九'] as const;

/**
 * 将 1–92 签号转为传统中文签序（如 1 -> 第一签，10 -> 第十签，42 -> 第四十二签）。
 */
export function toChineseLotNumber(num: number): string {
  if (!Number.isInteger(num) || num < 1 || num > 99) return `第${num}签`;
  if (num < 10) return `第${CN_DIGITS[num]}签`;
  const tens = Math.floor(num / 10);
  const ones = num % 10;
  return `第${tens === 1 ? '' : CN_DIGITS[tens]}十${ones ? CN_DIGITS[ones] : ''}签`;
}

function formatLotSerial(number: number): string {
  return `No.${String(number).padStart(2, '0')}`;
}

export { FallbackCupSvg } from './RitualStage';

export interface SsgwRitualStudioProps extends RitualReadingProps {
  candidateNumber: string; confirmed: boolean; beiMessage: string; beiPair?: readonly [ShengbeiFace, ShengbeiFace];
  beiHistory: ReadonlyArray<{ short: string; ok: boolean; kind?: ShengbeiKind }>; isShaking: boolean;
  isThrowingCups: boolean;
  onChangeManualNumber: (next: string) => void;
  onRequestShake: () => void;
  onShakeComplete: () => void;
  onRequestThrow: () => void;
  onRandomDraw: () => void;
}

const POSTER = '/divination-assets/ritual/fortune-shake-poster.webp';

function LotPlaque({ number }: { number: number }) {
  return <div className={`ssgw-lot-plaque grid min-w-38 justify-items-center gap-0.5 rounded-lg border border-primary/30 bg-ring-soft px-5 py-2.5`}>
    <span className="text-xs font-bold tracking-wider text-primary-strong">所求灵签</span>
    <strong className="font-serif text-2xl text-foreground">{toChineseLotNumber(number)}</strong>
    <span className="font-mono text-xs text-muted-foreground">{formatLotSerial(number)}</span>
  </div>;
}

function LotCylinder({ shaking, busy, onShake, onComplete }: {
  shaking: boolean; busy: boolean;
  onShake: () => void;
  onComplete: () => void;
}) {
  const video = React.useRef<HTMLVideoElement>(null);
  const finish = React.useRef(onComplete);
  const [failed, setFailed] = React.useState(false);
  finish.current = onComplete;

  React.useEffect(() => {
    if (!shaking) return;
    let active = true;
    const complete = () => {
      if (!active) return;
      active = false;
      finish.current();
    };
    const timeout = window.setTimeout(complete, failed ? 800 : 6500);
    const player = video.current;
    const play = () => void player?.play().catch(() => { if (active) setFailed(true); });
    player?.addEventListener('ended', complete);
    if (player && player.readyState >= 2) play();
    else player?.addEventListener('canplay', play, { once: true });
    return () => {
      active = false;
      window.clearTimeout(timeout);
      player?.pause();
      player?.removeEventListener('ended', complete);
      player?.removeEventListener('canplay', play);
    };
  }, [shaking, failed]);

  return <div className="ssgw-cylinder-stage grid w-full justify-items-center gap-3">
    <button type="button" disabled={busy} onClick={onShake} aria-label={shaking ? '正在摇签' : '点击签筒摇签'}
      className="ssgw-cylinder-trigger grid cursor-pointer place-items-center rounded-xl bg-ring-soft p-2 disabled:cursor-default">
      {failed ? <img src={POSTER} alt="三山国王灵签签筒" draggable={false}
        className={`ssgw-cylinder-video h-40 w-48 object-contain min-[680px]:max-lg:h-32 ${shaking ? 'motion-safe:animate-[sign-video-pulse_0.36s_ease-in-out_infinite_alternate]' : ''}`} /> : <video key={shaking ? 'playing' : 'idle'} ref={video} poster={POSTER} muted playsInline preload="auto" aria-label="三山国王灵签抽签动画"
          className="ssgw-cylinder-video h-40 w-48 object-contain min-[680px]:max-lg:h-32" onError={() => setFailed(true)}>
        <source src="/divination-assets/ritual/fortune-shake.webm" type="video/webm" />
      </video>}
    </button>
    <strong className="font-serif text-sm text-foreground">{shaking ? '诚心摇签中…' : '点击签筒摇签'}</strong>
  </div>;
}

const CUP_MESSAGES = { sacred: '圣杯已定', yin: '阴杯 · 此签未契，请重摇签筒', laugh: '笑杯 · 可再掷或重摇' };
const CUP_TONE = { sacred: 'text-primary-strong', yin: 'text-content-secondary', laugh: 'text-[var(--secondary-strong)]' };

export function SsgwRitualStudio({ mode, candidateNumber, confirmed, beiMessage, beiPair, beiHistory, isShaking, isThrowingCups,
  buildPayload, question = '', onChangeQuestion, onOpenConnect, onChangeMode,
  onChangeManualNumber, onRequestShake, onShakeComplete, onRequestThrow, onRandomDraw,
}: SsgwRitualStudioProps) {
  const parsed = Number.parseInt(candidateNumber, 10);
  const number = Number.isInteger(parsed) && parsed >= 1 && parsed <= 92 ? parsed : undefined;
  const hasLot = number !== undefined && !isShaking;
  const interactive = mode === 'interactive';
  const manual = mode === 'manual';
  const ready = interactive ? hasLot && confirmed : number !== undefined;
  const { calc, ...dock } = useRitualResult('ssgw', ready, buildPayload, question, manual);
  const latest = beiHistory.at(-1);
  const kind = latest?.kind ?? (latest ? latest.ok ? 'sacred' : 'laugh' : undefined);
  const locked = !isThrowingCups && !confirmed && kind === 'yin';
  const busy = isShaking || isThrowingCups;
  const canThrow = hasLot && !locked;
  const status = isThrowingCups ? '圣杯起落中…' : kind ? beiMessage || CUP_MESSAGES[kind] : '请掷圣杯';

  const chooseLot = (delta: -1 | 1) => {
    const base = number ?? (delta < 0 ? 2 : 0);
    onChangeManualNumber(String((base + delta + 91) % 92 + 1));
  };

  const manualControls = (inline: boolean) => <div className="flex flex-wrap items-center justify-center gap-1.5">
    <StudioButton className={ritualMiniBtnClass} onClick={() => chooseLot(-1)}>-1</StudioButton>
    <Input type="text" inputMode="numeric" aria-label="签号" value={candidateNumber} placeholder="1–92"
      onChange={(event) => onChangeManualNumber(event.target.value.replace(/[^\d]/g, '').slice(0, 2))}
      className={`ssgw-manual-number-input text-center font-serif text-lg font-bold ${inline ? 'w-16' : 'w-28'}`} />
    <StudioButton className={ritualMiniBtnClass} onClick={() => chooseLot(1)}>+1</StudioButton>
    <StudioButton className={ritualMiniBtnClass}
      onClick={() => onChangeManualNumber(String(randomContext().integer(92) + 1))}>
      {inline ? '随机' : '随机抽签'}
    </StudioButton>
  </div>;
  const actions = manual ? null : interactive ? <>
    {canThrow && <Button type="button" variant="primary" className="h-10 min-w-44 rounded-[10px] text-[13px]" disabled={isThrowingCups} onClick={onRequestThrow}>
      {isThrowingCups ? '掷杯中…' : latest ? '再掷圣杯' : '掷圣杯'}
    </Button>}
    <Button type="button" variant={canThrow ? 'secondary' : 'primary'} className={canThrow ? 'h-10 rounded-[10px] text-[13px]' : 'h-10 min-w-44 rounded-[10px] text-[13px]'} disabled={busy} onClick={onRequestShake}>
      {hasLot ? '重摇签筒' : isShaking ? '摇签中…' : '摇动签筒'}
    </Button>
  </> : <Button type="button" variant="primary" className="h-10 min-w-44 rounded-[10px] text-[13px]" onClick={onRandomDraw}>诚心求签</Button>;

  return <RitualStage mode={mode} onChangeMode={onChangeMode} ready={ready} interactiveLabel="摇签" manualLabel="自选" actions={actions}
    progress={{ label: '求签进度', labels: ['摇签', '掷杯', '启签'], current: !hasLot ? 1 : confirmed ? 3 : 2 }}
    resultBadge={!manual && number !== undefined ? {
      title: toChineseLotNumber(number), text: formatLotSerial(number),
      action: interactive ? '重摇签筒' : '重求一签', onClick: interactive ? onRequestShake : onRandomDraw,
      disabled: busy,
    } : undefined}
    resultHeader={number === undefined ? null : <div className="ssgw-manual-inline-bar flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-popover p-3">
      <strong className="font-serif text-foreground">{toChineseLotNumber(number)} · {formatLotSerial(number)}</strong>
      {manualControls(true)}
    </div>}
    resultBoard={<AltarBoard method="ssgw" calc={calc} fallback={number === undefined ? null : <LotPlaque number={number} />} />}
    dock={<LiveStudioDock {...dock} calc={calc} method="ssgw" question={question} onChangeQuestion={onChangeQuestion} onOpenConnect={onOpenConnect} />}>
    {manual ? <div className="ssgw-manual-box grid justify-items-center gap-3">
      <strong className="text-sm text-foreground">请输入 1–92 签号</strong>
      {manualControls(false)}
    </div> : !interactive ? <div className="ssgw-random-stage grid justify-items-center gap-3">
      <img src={POSTER} className="h-40 w-48 object-contain min-[680px]:max-lg:h-32" alt="" draggable={false} />
      <strong className="font-serif text-sm text-foreground">九十二签 · 随机抽签</strong>
    </div> : !hasLot || number === undefined ? <LotCylinder shaking={isShaking} busy={busy} onShake={onRequestShake} onComplete={onShakeComplete} /> : <div className="ssgw-drawn-stage grid w-full justify-items-center gap-3.5">
      <LotPlaque number={number} />
      <div className={`ssgw-cup-altar grid w-full justify-items-center gap-2${isThrowingCups ? ' is-throwing' : !latest ? ' is-awaiting' : locked ? ' is-yin' : ' is-laugh'}`}>
        <StudioButton className={ssgwCupCushionClass} disabled={isThrowingCups || locked} onClick={onRequestThrow}
          aria-label={locked ? '阴杯未契，请重摇签筒' : '点击供垫掷圣杯'}>
          <ShengbeiPair pair={beiPair} />
        </StudioButton>
        <p className={`ssgw-cup-status text-center text-[13px] font-semibold ${kind ? CUP_TONE[kind] : 'text-foreground'}`}>{status}</p>
        {beiHistory.length > 0 && <div className="ssgw-bei-records flex flex-wrap justify-center gap-1.5" aria-label="掷杯记录">
          {beiHistory.map(({ short, ok, kind }, index) => <span key={index} className={`rounded-full border border-border bg-muted px-2 py-0.5 text-xs ${CUP_TONE[kind ?? (ok ? 'sacred' : 'laugh')]}`}>
            {index + 1} · {short}
          </span>)}
        </div>}
      </div>
    </div>}
  </RitualStage>;
}
