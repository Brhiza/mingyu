import { ritualMiniBtnClass, ritualPrimaryButton } from './studio-classes';
import { StudioButton } from './StudioButton';
import { RitualStage, ShengbeiPair } from './RitualStage';
import { getPendingSanshanRecastSlot, replaceSanshanRecasts, rollShengbeiResult, type SanshanRecastItem, type ShengbeiFace, type ShengbeiKind } from './ritual-rng';
import { AltarBoard, LiveStudioDock, useRitualResult, type RitualReadingProps } from './LiveStudioResult';
import { ssgwCupCushionClass } from './studio-classes';

export type { SanshanRecastItem } from './ritual-rng';

export interface SanshanShengbeiStudioProps extends RitualReadingProps {
  casts: Array<ShengbeiKind | null>; recasts: SanshanRecastItem[]; lastPair?: readonly [ShengbeiFace, ShengbeiFace]; isThrowing: boolean;
  showSubmitButton?: boolean;
  buildPayload: () => Record<string, unknown>;
  question?: string;
  onChangeQuestion?: (next: string) => void;
  onChangeMode: (next: 'interactive' | 'manual' | 'random') => void;
  onChangeCasts: (next: Array<ShengbeiKind | null>) => void;
  onChangeRecasts: (next: SanshanRecastItem[]) => void;
  onRequestInteractiveThrow: () => void;
  onRandomizeAll: () => void;
  onResetAll: () => void;
}

const SLOTS: ReadonlyArray<{ slot: 0 | 1 | 2 | 3; seat: string; role: string }> = [
  { slot: 0, seat: '巾山位', role: '内因·根基' },
  { slot: 1, seat: '明山位', role: '过程·往来' },
  { slot: 2, seat: '独山位', role: '收口·决断' },
  { slot: 3, seat: '巡境位', role: '外缘·时势' },
];

const KIND_LABELS: Record<ShengbeiKind, string> = { sacred: '圣杯', laugh: '笑杯', yin: '阴杯' };

export function isRecastComplete(casts: ReadonlyArray<ShengbeiKind | null>, recasts: ReadonlyArray<SanshanRecastItem>): boolean {
  return casts.length === 4 && !casts.some((cast) => cast === null) && getPendingSanshanRecastSlot(casts, recasts) === null;
}

export function generateRandomSanshanCast(): {
  casts: [ShengbeiKind, ShengbeiKind, ShengbeiKind, ShengbeiKind]; recasts: SanshanRecastItem[];
  lastPair: readonly [ShengbeiFace, ShengbeiFace];
} {
  const results = [rollShengbeiResult(), rollShengbeiResult(), rollShengbeiResult(), rollShengbeiResult()] as const;
  const casts = results.map((r) => r.kind) as [ShengbeiKind, ShengbeiKind, ShengbeiKind, ShengbeiKind];
  let lastPair: readonly [ShengbeiFace, ShengbeiFace] = results[3].pair;
  const recasts: SanshanRecastItem[] = [];

  for (let i = 0; i < 4; i++) {
    if (casts[i] !== 'laugh') continue;
    const throws: ShengbeiKind[] = [];
    for (let attempt = 0; attempt < 3; attempt++) {
      const rolled = rollShengbeiResult();
      throws.push(rolled.kind);
      lastPair = rolled.pair;
      if (rolled.kind !== 'laugh') break;
    }
    recasts.push({ slot: i as 0 | 1 | 2 | 3, throws });
  }
  return { casts, recasts, lastPair };
}

export function SanshanShengbeiStudio({ mode, casts, recasts, lastPair, isThrowing,
  showSubmitButton = false, buildPayload, question = '', onChangeQuestion, onChangeMode, onChangeCasts,
  onChangeRecasts, onRequestInteractiveThrow, onRandomizeAll, onResetAll,
}: SanshanShengbeiStudioProps) {
  const fourFilled = casts.length === 4 && casts.every((c) => c !== null);
  const nextBaseSlot = casts.findIndex((c) => c === null);
  const pendingRecastSlot = fourFilled ? getPendingSanshanRecastSlot(casts, recasts) : null;

  const ready = fourFilled && (mode === 'manual' || pendingRecastSlot === null);

  const { calc, ...dock } = useRitualResult('sanshan-shengbei', ready, buildPayload, question, mode === 'manual');
  const currentStep = !fourFilled ? 1 : ready ? 3 : 2;
  const hasAnyCast = casts.some(Boolean);

  const cupStatusText = (() => {
    if (isThrowing) return '圣杯起落中…';
    if (nextBaseSlot >= 0) return `请掷第 ${nextBaseSlot + 1}/4 筶 · ${SLOTS[nextBaseSlot]!.seat}`;
    if (pendingRecastSlot !== null) {
      const target = SLOTS[pendingRecastSlot]!;
      const curCount = recasts.find((r) => r.slot === pendingRecastSlot)?.throws.length ?? 0;
      return `笑杯活眼 · 复掷${target.seat}（${curCount + 1}/3）`;
    }
    return '四筶已成';
  })();

  const interactiveBtnLabel = isThrowing
    ? '掷杯中…'
    : pendingRecastSlot !== null
      ? '复掷活眼'
      : `掷第 ${Math.max(nextBaseSlot, 0) + 1} 筶`;

  const setManualSlot = (slot: 0 | 1 | 2 | 3, kind: ShengbeiKind) => {
    const nextCasts = [...casts] as Array<ShengbeiKind | null>;
    nextCasts[slot] = kind;
    onChangeCasts(nextCasts);
    if (kind !== 'laugh') onChangeRecasts(recasts.filter((r) => r.slot !== slot));
  };

  const setManualRecast = (slot: 0 | 1 | 2 | 3, index: number, kind: ShengbeiKind | null) => {
    const existing = recasts.find((r) => r.slot === slot)?.throws ?? [];
    const nextThrows = existing.slice(0, index);
    if (kind !== null) nextThrows[index] = kind;
    onChangeRecasts(replaceSanshanRecasts(recasts, slot, nextThrows));
  };

  const cupPair = <ShengbeiPair pair={lastPair} />;
  const choices = (value: ShengbeiKind | null, onSelect: (kind: ShengbeiKind) => void, short = false) =>
    (Object.keys(KIND_LABELS) as ShengbeiKind[]).map((kind) => <StudioButton key={kind}
      className={`${ritualMiniBtnClass} sssb-bei-btn ${value === kind ? 'is-active' : ''}`} aria-pressed={value === kind} onClick={() => onSelect(kind)}>
      {short ? KIND_LABELS[kind][0] : KIND_LABELS[kind]}
    </StudioButton>);

  const manualGrid = mode === 'manual' && <div className={`sssb-manual-grid grid w-full gap-2 ${ready ? '' : 'mx-auto max-w-[560px]'}`}>
    {SLOTS.map(({ slot, seat, role }) => {
      const cur = casts[slot] ?? null;
      const recastItem = recasts.find((r) => r.slot === slot);
      const throws = recastItem?.throws ?? [];
      return <div key={slot} className="sssb-manual-row flex flex-wrap items-center justify-between gap-y-2 gap-x-3 px-3 py-2.5 rounded-[10px] border border-border bg-muted">
        <div className="sssb-manual-seat flex items-baseline gap-1.5 min-w-30">
          <strong>{seat}</strong>
          <span>{role}</span>
        </div>
        <div className="sssb-manual-btns flex gap-1.5">{choices(cur, (kind) => setManualSlot(slot, kind))}</div>
        {cur === 'laugh' ? <div className="sssb-recast-strip flex flex-wrap items-center gap-2 w-full pt-1.5 border-t border-dashed border-t-border">
          <span className="sssb-recast-tag text-xs font-semibold text-muted-foreground">活眼复掷</span>
          {([0, 1, 2] as const).map((attemptIdx) => {
            if (attemptIdx > 0 && throws[attemptIdx - 1] !== 'laugh') return null;
            const val = throws[attemptIdx] ?? null;
            return <div key={attemptIdx} className="sssb-recast-attempt flex items-center gap-1">
              <em>{`第${attemptIdx + 1}掷`}</em>
              {choices(val, (kind) => setManualRecast(slot, attemptIdx, val === kind ? null : kind), true)}
            </div>;
          })}
        </div> : null}
      </div>;
    })}
  </div>;

  const ritualActions =
    mode === 'interactive' ? <>
      <StudioButton disabled={isThrowing} className={ritualPrimaryButton} onClick={onRequestInteractiveThrow}>
        {interactiveBtnLabel}
      </StudioButton>
      {hasAnyCast ? <StudioButton disabled={isThrowing} className="workspace-ui-button is-secondary" onClick={onResetAll}>重头再掷</StudioButton> : null}
    </> : mode === 'random' ? <StudioButton className={ritualPrimaryButton} onClick={onRandomizeAll}>随机起筶</StudioButton> : <StudioButton className="workspace-ui-button is-secondary" onClick={onRandomizeAll}>随机填充</StudioButton>;

  return <RitualStage mode={mode} onChangeMode={onChangeMode} className="sssb-studio" ready={ready} interactiveLabel="掷筶" manualLabel="自选"
    progress={{ label: '掷筶进度', labels: ['掷四筶', '复活眼', '成局'], current: currentStep }} actions={ritualActions}
    resultHeader={manualGrid}
    resultBadge={mode === 'manual' ? undefined : {
      title: '三山圣筶',
      text: ready ? casts.map((kind, index) => `${SLOTS[index]!.seat.slice(0, 2)}${kind ? KIND_LABELS[kind][0] : ''}`).join(' · ') : '',
      action: '重新起局',
      onClick: mode === 'random' ? onRandomizeAll : onResetAll,
    }} resultBoard={<AltarBoard method="sanshan-shengbei" calc={calc} />}
    dock={<LiveStudioDock {...dock} calc={calc} method="sanshan-shengbei" question={question}
      onChangeQuestion={onChangeQuestion} showArchiveSubmit={showSubmitButton} />}>
    {mode === 'interactive' ? <div className="ssgw-drawn-stage flex flex-col items-center gap-3.5 w-full">
      <div className="sssb-slot-strip grid grid-cols-4 gap-2.5 w-full max-w-165 mx-auto my-0 max-[641px]:grid-cols-2">
        {SLOTS.map(({ slot, seat, role }) => {
          const kind = casts[slot] ?? null;
          const recast = recasts.find((r) => r.slot === slot);
          const isActive =
            nextBaseSlot === slot || (nextBaseSlot < 0 && pendingRecastSlot === slot);
          const lastRecast = recast?.throws[recast.throws.length - 1];
          return <div key={slot}
            className={`sssb-slot-card text-center flex flex-col items-center gap-[3px] px-2 py-[11px] rounded-[10px] border transition-colors${kind ? ` is-${kind}` : ''} ${isActive ? 'border-primary bg-ring-soft is-active' : 'border-border bg-muted'}`}>
            <span className="sssb-slot-seat text-[0.86rem] font-bold">{seat}</span>
            <small className="sssb-slot-role text-xs text-muted-foreground">{role}</small>
            <strong className="sssb-slot-val mt-0.5 text-[0.98rem]">{kind ? KIND_LABELS[kind] : '待掷'}</strong>
            {kind === 'laugh' && recast?.throws.length ? <em className="sssb-slot-recast not-italic text-[0.74rem] text-primary">
              {`复：${recast.throws.map((t) => KIND_LABELS[t].slice(0, 1)).join('→')}${lastRecast === 'laugh' && recast.throws.length >= 3 ? '（悬）' : ''
                }`}
            </em> : null}
          </div>;
        })}
      </div>
      <div
        className={`ssgw-cup-altar flex flex-col items-center gap-2 w-full${!hasAnyCast && !isThrowing ? ' is-awaiting' : ''}${isThrowing ? ' is-throwing' : ''
          }`}>
        <StudioButton className={ssgwCupCushionClass} disabled={isThrowing} onClick={onRequestInteractiveThrow} aria-label={cupStatusText}>
          {cupPair}
        </StudioButton>
        <div className="ssgw-cup-status text-center text-[13px] font-semibold text-foreground">{cupStatusText}</div>
      </div>
    </div> : mode === 'random' ? <div className="ssgw-random-stage flex flex-col items-center gap-3 w-full">
      <div className={`${ssgwCupCushionClass} is-still`} aria-hidden="true">{cupPair}</div>
      <div className="ssgw-stage-caption"><strong>三山四筶 · 随机起筶</strong></div>
    </div> : (
      manualGrid
    )}
  </RitualStage>;
}
