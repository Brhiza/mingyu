import * as React from 'react';
import { useVisualBoard } from '../../hooks/useVisualBoard';
import { UiSegmentedControl } from '../shared/UiSegmentedControl';
import { getDefaultPromptTier, LivePromptAiDock, type PromptTier } from './LivePromptAiDock';
import { rollShengbeiResult, type ShengbeiFace, type ShengbeiKind } from './ritual-rng';
import { FallbackCupSvg } from './SsgwRitualStudio';
import { useLiveDivinationCalc } from './useLiveDivinationCalc';

export interface SanshanRecastItem {
  slot: 0 | 1 | 2 | 3;
  throws: ShengbeiKind[];
}

export interface SanshanShengbeiStudioProps {
  mode: 'interactive' | 'manual' | 'random';
  casts: Array<ShengbeiKind | null>;
  recasts: SanshanRecastItem[];
  lastPair?: readonly [ShengbeiFace, ShengbeiFace];
  isThrowing: boolean;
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

const KIND_LABELS: Record<ShengbeiKind, string> = {
  sacred: '圣杯',
  laugh: '笑杯',
  yin: '阴杯',
};

export function isRecastComplete(casts: ReadonlyArray<ShengbeiKind | null>, recasts: ReadonlyArray<SanshanRecastItem>): boolean {
  if (casts.length !== 4 || casts.some((c) => c === null)) return false;
  for (let i = 0; i < 4; i++) {
    if (casts[i] !== 'laugh') continue;
    const item = recasts.find((r) => r.slot === i);
    if (!item || item.throws.length === 0) return false;
    const last = item.throws[item.throws.length - 1];
    if (last === 'laugh' && item.throws.length < 3) return false;
  }
  return true;
}

export function generateRandomSanshanCast(): {
  casts: [ShengbeiKind, ShengbeiKind, ShengbeiKind, ShengbeiKind];
  recasts: SanshanRecastItem[];
  lastPair: readonly [ShengbeiFace, ShengbeiFace];
} {
  const results = [
    rollShengbeiResult(),
    rollShengbeiResult(),
    rollShengbeiResult(),
    rollShengbeiResult(),
  ] as const;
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

export function SanshanShengbeiStudio({
  mode,
  casts,
  recasts,
  lastPair,
  isThrowing,
  showSubmitButton = false,
  buildPayload,
  question = '',
  onChangeQuestion,
  onChangeMode,
  onChangeCasts,
  onChangeRecasts,
  onRequestInteractiveThrow,
  onRandomizeAll,
  onResetAll,
}: SanshanShengbeiStudioProps) {
  const boardHostRef = React.useRef<HTMLDivElement | null>(null);
  const [shrineImgFailed, setShrineImgFailed] = React.useState(false);
  const [failedCups, setFailedCups] = React.useState<Record<number, boolean>>({});
  const [promptTier, setPromptTier] = React.useState<PromptTier>(() => getDefaultPromptTier());

  const fourFilled = casts.length === 4 && casts.every((c) => c !== null);
  const nextBaseSlot = casts.findIndex((c) => c === null);
  const pendingRecastSlot = fourFilled
    ? SLOTS.find(({ slot }) => {
        if (casts[slot] !== 'laugh') return false;
        const item = recasts.find((r) => r.slot === slot);
        if (!item || item.throws.length === 0) return true;
        const last = item.throws[item.throws.length - 1];
        return last === 'laugh' && item.throws.length < 3;
      })?.slot ?? null
    : null;

  const interactiveDone = isRecastComplete(casts, recasts);
  const ready = mode === 'manual' ? fourFilled : interactiveDone;

  const livePayload = React.useMemo(
    () => (ready ? buildPayload() : {}),
    [buildPayload, ready],
  );

  const calc = useLiveDivinationCalc({
    method: 'sanshan-shengbei',
    enabled: ready,
    payload: livePayload,
    question,
    promptTier,
    autoSaveMode: mode === 'manual' ? 'on-engage' : 'immediate',
  });

  useVisualBoard(boardHostRef, 'sanshan-shengbei', ready ? calc.result : null);

  const displayPair: readonly [ShengbeiFace, ShengbeiFace] = lastPair ?? ['yang', 'yin'];
  const currentStep = !fourFilled ? 1 : ready ? 3 : 2;
  const hasAnyCast = casts.some(Boolean);

  const cupStatusText = (() => {
    if (isThrowing) return '圣杯起落中…';
    if (nextBaseSlot >= 0) {
      return `请掷第 ${nextBaseSlot + 1}/4 筶 · ${SLOTS[nextBaseSlot]!.seat}`;
    }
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

  const stepBar =
    mode === 'interactive' ? (
      <ol className="ssgw-ritual-steps" aria-label="掷筶进度">
        <li className={currentStep === 1 ? 'is-current' : 'is-done'}>
          <i>壹</i>
          <span>掷四筶</span>
        </li>
        <li className={currentStep === 2 ? 'is-current' : currentStep > 2 ? 'is-done' : ''}>
          <i>贰</i>
          <span>复活眼</span>
        </li>
        <li className={currentStep === 3 ? 'is-current is-done' : ''}>
          <i>叁</i>
          <span>成局</span>
        </li>
      </ol>
    ) : null;

  const setManualSlot = (slot: 0 | 1 | 2 | 3, kind: ShengbeiKind) => {
    const nextCasts = [...casts] as Array<ShengbeiKind | null>;
    nextCasts[slot] = kind;
    onChangeCasts(nextCasts);
    if (kind !== 'laugh') {
      onChangeRecasts(recasts.filter((r) => r.slot !== slot));
    }
  };

  const setManualRecast = (slot: 0 | 1 | 2 | 3, index: number, kind: ShengbeiKind | null) => {
    const existing = recasts.find((r) => r.slot === slot)?.throws ?? [];
    let nextThrows: ShengbeiKind[];
    if (kind === null) {
      nextThrows = existing.slice(0, index);
    } else {
      nextThrows = existing.slice(0, index);
      nextThrows[index] = kind;
      if (kind !== 'laugh') {
        nextThrows = nextThrows.slice(0, index + 1);
      }
    }
    const others = recasts.filter((r) => r.slot !== slot);
    if (nextThrows.length > 0) {
      others.push({ slot, throws: nextThrows });
      others.sort((a, b) => a.slot - b.slot);
    }
    onChangeRecasts(others);
  };

  const renderCupPair = () => (
    <div className="ssgw-cup-pair">
      {displayPair.map((face, idx) => {
        const cupCls = `ssgw-bei-cup is-${face} ${idx === 0 ? 'is-left' : 'is-right'}`;
        return failedCups[idx] ? (
          <figure key={idx} className={cupCls}>
            <FallbackCupSvg face={face} />
          </figure>
        ) : (
          <figure key={idx} className={cupCls}>
            <img
              src={`/divination-assets/ritual/shengbei-${face}.webp`}
              alt={`第${idx + 1}枚圣杯：${face === 'yang' ? '阳面（平）' : '阴面（凸）'}`}
              loading="lazy"
              onError={() => setFailedCups((prev) => ({ ...prev, [idx]: true }))}
            />
          </figure>
        );
      })}
    </div>
  );

  const renderManualGrid = () => (
    <div className="sssb-manual-grid">
      {SLOTS.map(({ slot, seat, role }) => {
        const cur = casts[slot] ?? null;
        const recastItem = recasts.find((r) => r.slot === slot);
        const throws = recastItem?.throws ?? [];
        const canAttempt2 = throws[0] === 'laugh';
        const canAttempt3 = canAttempt2 && throws[1] === 'laugh';
        return (
          <div key={slot} className="sssb-manual-row">
            <div className="sssb-manual-seat">
              <strong>{seat}</strong>
              <span>{role}</span>
            </div>
            <div className="sssb-manual-btns">
              {(['sacred', 'laugh', 'yin'] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  className={`ritual-mini-btn sssb-bei-btn is-${k}${cur === k ? ' is-active' : ''}`}
                  onClick={() => setManualSlot(slot, k)}
                >
                  {KIND_LABELS[k]}
                </button>
              ))}
            </div>
            {cur === 'laugh' ? (
              <div className="sssb-recast-strip">
                <span className="sssb-recast-tag">活眼复掷</span>
                {([0, 1, 2] as const).map((attemptIdx) => {
                  if (attemptIdx === 1 && !canAttempt2) return null;
                  if (attemptIdx === 2 && !canAttempt3) return null;
                  const val = throws[attemptIdx] ?? null;
                  return (
                    <div key={attemptIdx} className="sssb-recast-attempt">
                      <em>{`第${attemptIdx + 1}掷`}</em>
                      {(['sacred', 'laugh', 'yin'] as const).map((k) => (
                        <button
                          key={k}
                          type="button"
                          className={`ritual-mini-btn is-${k}${val === k ? ' is-active' : ''}`}
                          onClick={() => setManualRecast(slot, attemptIdx, val === k ? null : k)}
                        >
                          {KIND_LABELS[k].slice(0, 1)}
                        </button>
                      ))}
                    </div>
                  );
                })}
              </div>
            ) : null}
          </div>
        );
      })}
    </div>
  );

  const ritualActions =
    mode === 'interactive' ? (
      <>
        <button
          type="button"
          disabled={isThrowing}
          className="workspace-ui-button is-primary ritual-primary-btn"
          onClick={onRequestInteractiveThrow}
        >
          {interactiveBtnLabel}
        </button>
        {hasAnyCast ? (
          <button
            type="button"
            disabled={isThrowing}
            className="workspace-ui-button is-secondary"
            onClick={onResetAll}
          >
            重头再掷
          </button>
        ) : null}
      </>
    ) : mode === 'random' ? (
      <button
        type="button"
        className="workspace-ui-button is-primary ritual-primary-btn"
        onClick={onRandomizeAll}
      >
        诚心起局
      </button>
    ) : (
      <button
        type="button"
        className="workspace-ui-button is-secondary"
        onClick={onRandomizeAll}
      >
        机选四筶
      </button>
    );

  return (
    <div className={`ssgw-altar-app ssgw-sanctuary sssb-studio${ready ? ' is-revealed is-confirmed' : ''}`}>
      <div className="ssgw-altar-toolbar">
        <div className="ssgw-mode-switch">
          <UiSegmentedControl<'interactive' | 'random' | 'manual'>
            value={mode}
            options={[
              { value: 'interactive', label: '亲掷四筶' },
              { value: 'random', label: '静心机选' },
              { value: 'manual', label: '自录筶象' },
            ]}
            onChange={onChangeMode}
          />
        </div>
        {stepBar}
      </div>

      {ready ? (
        <div className="ssgw-altar-split is-complete">
          <div className="ssgw-altar-result-col">
            {mode === 'manual' ? (
              renderManualGrid()
            ) : (
              <div className="ssgw-altar-result-head">
                <div className="ssgw-altar-result-badge">
                  {!shrineImgFailed ? (
                    <img
                      className="ssgw-altar-mini-shrine"
                      src="/divination-assets/ritual/ssgw.webp"
                      alt=""
                      draggable={false}
                      onError={() => setShrineImgFailed(true)}
                    />
                  ) : null}
                  <strong>三山圣筶</strong>
                  <span>{casts.map((c, i) => `${SLOTS[i]!.seat.slice(0, 2)}${c ? KIND_LABELS[c].slice(0, 1) : ''}`).join(' · ')}</span>
                </div>
                <button
                  type="button"
                  className="workspace-ui-button is-secondary"
                  onClick={mode === 'random' ? onRandomizeAll : onResetAll}
                >
                  重新起局
                </button>
              </div>
            )}

            {calc.error ? (
              <div className="workspace-ui-form-error live-chart-error">
                <span>{calc.error}</span>
                <button type="button" className="ritual-mini-btn" onClick={calc.retry}>
                  重试
                </button>
              </div>
            ) : null}

            <div className={`ssgw-altar-board-stage${calc.loading ? ' is-loading' : ''}`}>
              <div ref={boardHostRef} className="live-chart-board-host" />
            </div>
          </div>

          <LivePromptAiDock
            method="sanshan-shengbei"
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
        <div className="ssgw-altar-stage">
          {!shrineImgFailed ? (
            <div className="ssgw-shrine-banner">
              <img
                className="ssgw-shrine-img"
                src="/divination-assets/ritual/ssgw.webp"
                alt="三山国王神龛圣像"
                loading="eager"
                decoding="async"
                draggable={false}
                onError={() => setShrineImgFailed(true)}
              />
            </div>
          ) : null}

          <div className="ssgw-altar-body">
            {mode === 'interactive' ? (
              <div className="ssgw-drawn-stage">
                <div className="sssb-slot-strip">
                  {SLOTS.map(({ slot, seat, role }) => {
                    const kind = casts[slot] ?? null;
                    const recast = recasts.find((r) => r.slot === slot);
                    const isActive =
                      nextBaseSlot === slot || (nextBaseSlot < 0 && pendingRecastSlot === slot);
                    const lastRecast = recast?.throws[recast.throws.length - 1];
                    return (
                      <div
                        key={slot}
                        className={`sssb-slot-card${kind ? ` is-${kind}` : ''}${isActive ? ' is-active' : ''}`}
                      >
                        <span className="sssb-slot-seat">{seat}</span>
                        <small className="sssb-slot-role">{role}</small>
                        <strong className="sssb-slot-val">
                          {kind ? KIND_LABELS[kind] : '待掷'}
                        </strong>
                        {kind === 'laugh' && recast?.throws.length ? (
                          <em className="sssb-slot-recast">
                            {`复：${recast.throws.map((t) => KIND_LABELS[t].slice(0, 1)).join('→')}${
                              lastRecast === 'laugh' && recast.throws.length >= 3 ? '（悬）' : ''
                            }`}
                          </em>
                        ) : null}
                      </div>
                    );
                  })}
                </div>

                <div
                  className={`ssgw-cup-altar${!hasAnyCast && !isThrowing ? ' is-awaiting' : ''}${
                    isThrowing ? ' is-throwing' : ''
                  }`}
                >
                  <button
                    type="button"
                    className="ssgw-cup-cushion"
                    disabled={isThrowing}
                    onClick={onRequestInteractiveThrow}
                    aria-label={cupStatusText}
                  >
                    {renderCupPair()}
                  </button>

                  <div className="ssgw-cup-status">{cupStatusText}</div>
                </div>
              </div>
            ) : mode === 'random' ? (
              <div className="ssgw-random-stage">
                <div className="ssgw-cup-cushion is-still" aria-hidden="true">
                  {renderCupPair()}
                </div>
                <div className="ssgw-stage-caption">
                  <strong>三山四筶 · 诚心机选</strong>
                </div>
              </div>
            ) : (
              renderManualGrid()
            )}
          </div>

          <div className="ssgw-altar-actions">{ritualActions}</div>
        </div>
      )}
    </div>
  );
}
