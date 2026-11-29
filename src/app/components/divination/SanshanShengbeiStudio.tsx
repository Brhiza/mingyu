import * as React from 'react';
import { clearVisualBoard, renderVisualBoard } from '../../../web-boards';
import { UiSegmentedControl } from '../shared/UiSegmentedControl';
import { getDefaultPromptTier, LivePromptAiDock, type PromptTier } from './LivePromptAiDock';
import { rollShengbeiResult, type ShengbeiFace, type ShengbeiKind } from './ManualCastStudio';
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

function FallbackCupSvg({ face }: { face: 'yang' | 'yin' }) {
  return (
    <svg
      className={`ssgw-fallback-cup is-${face}`}
      viewBox="0 0 88 52"
      fill="none"
      aria-label={face === 'yang' ? '圣杯阳面（平）' : '圣杯阴面（凸）'}
    >
      <path
        d="M10 35C18 11 46 6 78 21C67 34 45 43 10 35Z"
        className="ssgw-fallback-cup-shape"
        strokeWidth="2"
      />
      {face === 'yang' ? (
        <path
          d="M18 32C34 26 52 24 69 22"
          stroke="currentColor"
          strokeWidth="1.2"
          strokeDasharray="3 3"
          opacity="0.55"
        />
      ) : (
        <path
          d="M22 25C38 14 55 15 69 21"
          stroke="currentColor"
          strokeWidth="1.4"
          opacity="0.55"
        />
      )}
    </svg>
  );
}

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

  React.useEffect(() => {
    const host = boardHostRef.current;
    if (!host || !ready) {
      if (host) clearVisualBoard(host);
      return;
    }
    if (!calc.result) return;
    let cancelled = false;
    void renderVisualBoard(host, 'sanshan-shengbei', calc.result).then((ok) => {
      if ((cancelled || !ok) && host) clearVisualBoard(host);
    });
    return () => {
      cancelled = true;
    };
  }, [calc.result, ready]);

  React.useEffect(() => {
    const host = boardHostRef.current;
    return () => {
      if (host) clearVisualBoard(host);
    };
  }, []);

  const displayPair: readonly [ShengbeiFace, ShengbeiFace] = lastPair ?? ['yang', 'yin'];

  const activePromptLabel = (() => {
    if (isThrowing) return '圣杯起落中…';
    if (nextBaseSlot >= 0) {
      const target = SLOTS[nextBaseSlot]!;
      return `掷第 ${nextBaseSlot + 1}/4 筶 · ${target.seat}`;
    }
    if (pendingRecastSlot !== null) {
      const target = SLOTS[pendingRecastSlot]!;
      const curCount = recasts.find((r) => r.slot === pendingRecastSlot)?.throws.length ?? 0;
      return `复掷${target.seat}活眼（${curCount + 1}/3）`;
    }
    return '四筶已成';
  })();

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

  return (
    <div className={`ssgw-altar-app ssgw-sanctuary sssb-studio${ready ? ' is-revealed is-confirmed' : ''}`}>
      <div className="ssgw-altar-toolbar">
        <div className="ssgw-mode-switch">
          <UiSegmentedControl<'interactive' | 'manual' | 'random'>
            value={mode}
            options={[
              { value: 'interactive', label: '亲掷四筶' },
              { value: 'manual', label: '录入真筶' },
              { value: 'random', label: '随机起局' },
            ]}
            onChange={onChangeMode}
          />
        </div>
        {mode === 'interactive' && !ready ? (
          <div className="sssb-step-hint">{activePromptLabel}</div>
        ) : null}
      </div>

      {mode === 'manual' ? (
        <div className="ssgw-altar-split is-complete">
          <div className="ssgw-altar-result-col">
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

            {ready ? (
              <>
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
              </>
            ) : null}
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
      ) : ready ? (
        <div className="ssgw-altar-split is-complete">
          <div className="ssgw-altar-result-col">
            <div className="ssgw-altar-result-head">
              <div className="ssgw-altar-result-badge">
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

          {mode === 'interactive' ? (
            <div className={`ssgw-cup-altar${isThrowing ? ' is-throwing' : ''}`}>
              <button
                type="button"
                className="ssgw-cup-cushion"
                disabled={isThrowing}
                onClick={onRequestInteractiveThrow}
                aria-label={activePromptLabel}
              >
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
              </button>

              <div className="ssgw-cup-status">{activePromptLabel}</div>

              <div className="ssgw-altar-actions">
                <button
                  type="button"
                  disabled={isThrowing}
                  className="workspace-ui-button is-primary ritual-primary-btn"
                  onClick={onRequestInteractiveThrow}
                >
                  {isThrowing ? '掷杯中…' : activePromptLabel}
                </button>
                {casts.some(Boolean) ? (
                  <button
                    type="button"
                    disabled={isThrowing}
                    className="workspace-ui-button is-secondary"
                    onClick={onResetAll}
                  >
                    重头再掷
                  </button>
                ) : null}
              </div>
            </div>
          ) : (
            <div className="ssgw-altar-actions">
              <button
                type="button"
                className="workspace-ui-button is-primary ritual-primary-btn"
                onClick={onRandomizeAll}
              >
                诚心起局
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
