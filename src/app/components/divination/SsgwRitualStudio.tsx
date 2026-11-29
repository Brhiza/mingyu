import * as React from 'react';
import { clearVisualBoard, renderVisualBoard } from '../../../web-boards';
import { UiSegmentedControl } from '../shared/UiSegmentedControl';
import { getDefaultPromptTier, LivePromptAiDock, type PromptTier } from './LivePromptAiDock';
import type { ShengbeiFace, ShengbeiKind } from './ManualCastStudio';
import { useLiveDivinationCalc } from './useLiveDivinationCalc';

const CN_DIGITS = ['零', '一', '二', '三', '四', '五', '六', '七', '八', '九'] as const;

/**
 * 将 1–92 签号转为传统中文签序（如 1 -> 第一签，10 -> 第十签，42 -> 第四十二签）。
 */
export function toChineseLotNumber(num: number): string {
  if (!Number.isInteger(num) || num < 1 || num > 99) return `第${num}签`;
  if (num < 10) return `第${CN_DIGITS[num]}签`;
  const tens = Math.floor(num / 10);
  const ones = num % 10;
  const tensPart = tens === 1 ? '十' : `${CN_DIGITS[tens]}十`;
  const onesPart = ones === 0 ? '' : CN_DIGITS[ones];
  return `第${tensPart}${onesPart}签`;
}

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

export interface SsgwRitualStudioProps {
  mode: 'interactive' | 'random' | 'manual';
  candidateNumber: string;
  confirmed: boolean;
  beiMessage: string;
  beiPair?: readonly [ShengbeiFace, ShengbeiFace];
  beiHistory: ReadonlyArray<{ short: string; ok: boolean; kind?: ShengbeiKind }>;
  isShaking: boolean;
  isThrowingCups: boolean;
  showSubmitButton?: boolean;
  buildPayload: () => Record<string, unknown>;
  question?: string;
  onChangeQuestion?: (next: string) => void;
  onChangeMode: (next: 'interactive' | 'random' | 'manual') => void;
  onChangeManualNumber: (next: string) => void;
  onRequestShake: () => void;
  onShakeComplete: () => void;
  onRequestThrow: () => void;
  onRandomDraw: () => void;
  onResetRandom: () => void;
}

export function SsgwRitualStudio({
  mode,
  candidateNumber,
  confirmed,
  beiMessage,
  beiPair,
  beiHistory,
  isShaking,
  isThrowingCups,
  showSubmitButton = false,
  buildPayload,
  question = '',
  onChangeQuestion,
  onChangeMode,
  onChangeManualNumber,
  onRequestShake,
  onShakeComplete,
  onRequestThrow,
  onRandomDraw,
  onResetRandom: _onResetRandom,
}: SsgwRitualStudioProps) {
  const maxNum = 92;
  const videoRef = React.useRef<HTMLVideoElement | null>(null);
  const boardHostRef = React.useRef<HTMLDivElement | null>(null);
  const onShakeCompleteRef = React.useRef(onShakeComplete);
  onShakeCompleteRef.current = onShakeComplete;
  const [shrineImgFailed, setShrineImgFailed] = React.useState(false);
  const [videoFailed, setVideoFailed] = React.useState(false);
  const [failedCups, setFailedCups] = React.useState<Record<number, boolean>>({});
  const [promptTier, setPromptTier] = React.useState<PromptTier>(() => getDefaultPromptTier());

  React.useEffect(() => {
    const video = videoRef.current;
    if (!isShaking) {
      if (video) {
        video.pause();
        if (video.readyState >= 1) {
          try {
            video.currentTime = 0;
          } catch {}
        }
      }
      return;
    }

    if (videoFailed || !video) {
      const failTimer = window.setTimeout(() => {
        onShakeCompleteRef.current();
      }, 800);
      return () => window.clearTimeout(failTimer);
    }

    let settled = false;
    let retryTimer: number | null = null;
    const fallbackTimer = window.setTimeout(() => {
      if (!settled) {
        settled = true;
        onShakeCompleteRef.current();
      }
    }, 6500);

    const settleShake = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(fallbackTimer);
      if (retryTimer !== null) {
        window.clearTimeout(retryTimer);
        retryTimer = null;
      }
      onShakeCompleteRef.current();
    };

    const handleEnded = () => settleShake();
    const startPlayback = () => {
      try {
        video.currentTime = 0;
      } catch {}
      void video.play().catch(() => {
        if (retryTimer === null) {
          retryTimer = window.setTimeout(settleShake, 1200);
        }
      });
    };
    const handleError = () => {
      setVideoFailed(true);
      if (retryTimer === null) {
        retryTimer = window.setTimeout(settleShake, 800);
      }
    };

    video.addEventListener('ended', handleEnded, { once: true });
    video.addEventListener('canplay', startPlayback, { once: true });
    video.addEventListener('error', handleError, { once: true });

    if (video.readyState >= 2) {
      startPlayback();
    }

    return () => {
      settled = true;
      window.clearTimeout(fallbackTimer);
      if (retryTimer !== null) {
        window.clearTimeout(retryTimer);
      }
      video.removeEventListener('ended', handleEnded);
      video.removeEventListener('canplay', startPlayback);
      video.removeEventListener('error', handleError);
    };
  }, [isShaking, candidateNumber, videoFailed]);

  const parsedNum = Number.parseInt(candidateNumber, 10);
  const validLotNum =
    Number.isInteger(parsedNum) && parsedNum >= 1 && parsedNum <= maxNum ? parsedNum : undefined;

  const hasLotOut = Boolean(validLotNum) && !isShaking;
  const hasThrownAtLeastOnce = beiHistory.length > 0;
  const latestBei = hasThrownAtLeastOnce ? beiHistory[beiHistory.length - 1] : undefined;
  const latestKind: ShengbeiKind | undefined = latestBei
    ? latestBei.kind ?? (latestBei.ok ? 'sacred' : 'laugh')
    : undefined;
  const isYinLocked = !isThrowingCups && !confirmed && latestKind === 'yin';

  const currentStep = !hasLotOut ? 1 : confirmed ? 3 : 2;
  const cupStatusText = isThrowingCups
    ? '圣杯起落中…'
    : !hasThrownAtLeastOnce
      ? '请掷圣杯'
      : beiMessage ||
        (latestKind === 'sacred'
          ? '圣杯已定'
          : latestKind === 'yin'
            ? '阴杯 · 此签未契，请重摇签筒'
            : '笑杯 · 可再掷或重摇');

  const displayPair: readonly [ShengbeiFace, ShengbeiFace] = beiPair ?? ['yang', 'yin'];

  const lotReady =
    mode === 'interactive'
      ? confirmed && Boolean(validLotNum) && !isShaking
      : Boolean(validLotNum);

  const livePayload = React.useMemo(
    () => (lotReady ? buildPayload() : {}),
    [buildPayload, lotReady],
  );

  const calc = useLiveDivinationCalc({
    method: 'ssgw',
    enabled: lotReady,
    payload: livePayload,
    question,
    promptTier,
    autoSaveMode: mode === 'manual' ? 'on-engage' : 'immediate',
  });

  React.useEffect(() => {
    const host = boardHostRef.current;
    if (!host || !lotReady) {
      if (host) clearVisualBoard(host);
      return;
    }
    if (!calc.result) return;
    let cancelled = false;
    void renderVisualBoard(host, 'ssgw', calc.result).then((ok) => {
      if (cancelled && host) clearVisualBoard(host);
      if (!ok && host) clearVisualBoard(host);
    });
    return () => {
      cancelled = true;
    };
  }, [calc.result, lotReady]);

  React.useEffect(() => {
    const host = boardHostRef.current;
    return () => {
      if (host) clearVisualBoard(host);
    };
  }, []);

  const stepBar =
    mode === 'interactive' ? (
      <ol className="ssgw-ritual-steps" aria-label="求签进度">
        <li className={currentStep === 1 ? 'is-current' : 'is-done'}>
          <i>壹</i>
          <span>摇签</span>
        </li>
        <li className={currentStep === 2 ? 'is-current' : currentStep > 2 ? 'is-done' : ''}>
          <i>贰</i>
          <span>掷杯</span>
        </li>
        <li className={currentStep === 3 ? 'is-current is-done' : ''}>
          <i>叁</i>
          <span>启签</span>
        </li>
      </ol>
    ) : null;

  const ritualActions =
    mode === 'interactive' ? (
      !hasLotOut ? (
        <button
          type="button"
          disabled={isShaking || isThrowingCups}
          className="workspace-ui-button is-primary ritual-primary-btn"
          onClick={onRequestShake}
        >
          {isShaking ? '摇签中…' : '摇动签筒'}
        </button>
      ) : isYinLocked ? (
        <button
          type="button"
          disabled={isShaking || isThrowingCups}
          className="workspace-ui-button is-primary ritual-primary-btn"
          onClick={onRequestShake}
        >
          重摇签筒
        </button>
      ) : hasThrownAtLeastOnce ? (
        <>
          <button
            type="button"
            disabled={isThrowingCups}
            className="workspace-ui-button is-primary ritual-primary-btn"
            onClick={onRequestThrow}
          >
            {isThrowingCups ? '掷杯中…' : '再掷圣杯'}
          </button>
          <button
            type="button"
            disabled={isShaking || isThrowingCups}
            className="workspace-ui-button is-secondary"
            onClick={onRequestShake}
          >
            重摇签筒
          </button>
        </>
      ) : (
        <>
          <button
            type="button"
            disabled={isThrowingCups}
            className="workspace-ui-button is-primary ritual-primary-btn"
            onClick={onRequestThrow}
          >
            {isThrowingCups ? '掷杯中…' : '掷圣杯'}
          </button>
          <button
            type="button"
            disabled={isShaking || isThrowingCups}
            className="workspace-ui-button is-secondary"
            onClick={onRequestShake}
          >
            重摇签筒
          </button>
        </>
      )
    ) : mode === 'random' ? (
      <button
        type="button"
        className="workspace-ui-button is-primary ritual-primary-btn"
        onClick={onRandomDraw}
      >
        诚心求签
      </button>
    ) : null;

  const stepManual = (delta: -1 | 1) => {
    const base = validLotNum ?? (delta < 0 ? 2 : 0);
    const next = delta < 0 ? (base <= 1 ? maxNum : base - 1) : base >= maxNum ? 1 : base + 1;
    onChangeManualNumber(String(next));
  };

  return (
    <div className={`ssgw-altar-app ssgw-sanctuary${lotReady ? ' is-revealed is-confirmed' : ''}`}>
      <div className="ssgw-altar-toolbar">
        <div className="ssgw-mode-switch">
          <UiSegmentedControl<'interactive' | 'random' | 'manual'>
            value={mode}
            options={[
              { value: 'interactive', label: '摇筒求签' },
              { value: 'random', label: '静心机选' },
              { value: 'manual', label: '自录签号' },
            ]}
            onChange={onChangeMode}
          />
        </div>
        {stepBar}
      </div>

      {lotReady && validLotNum ? (
        <div className="ssgw-altar-split is-complete">
          <div className="ssgw-altar-result-col">
            {mode === 'manual' ? (
              <div className="ssgw-manual-inline-bar">
                <div className="ssgw-manual-inline-label">
                  <strong>{toChineseLotNumber(validLotNum)}</strong>
                  <span>{`No.${String(validLotNum).padStart(2, '0')}`}</span>
                </div>
                <div className="ssgw-manual-inline-controls">
                  <button type="button" className="ritual-mini-btn" onClick={() => stepManual(-1)}>
                    -1
                  </button>
                  <input
                    type="text"
                    inputMode="numeric"
                    aria-label="签号"
                    className="workspace-ui-control ssgw-manual-number-input is-inline"
                    value={candidateNumber}
                    placeholder="1–92"
                    onChange={(e) =>
                      onChangeManualNumber(e.target.value.replace(/[^\d]/g, '').slice(0, 2))
                    }
                  />
                  <button type="button" className="ritual-mini-btn" onClick={() => stepManual(1)}>
                    +1
                  </button>
                  <button
                    type="button"
                    className="ritual-mini-btn"
                    onClick={() =>
                      onChangeManualNumber(String(Math.floor(Math.random() * maxNum) + 1))
                    }
                  >
                    机选
                  </button>
                </div>
              </div>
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
                  <strong>{toChineseLotNumber(validLotNum)}</strong>
                  <span>{`No.${String(validLotNum).padStart(2, '0')}`}</span>
                </div>
                <button
                  type="button"
                  disabled={isShaking || isThrowingCups}
                  className="workspace-ui-button is-secondary"
                  onClick={mode === 'interactive' ? onRequestShake : onRandomDraw}
                >
                  {mode === 'interactive' ? '重摇签筒' : '重求一签'}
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
              {calc.loading && !calc.result ? (
                <div className="ssgw-lot-plaque is-confirmed">
                  <span className="ssgw-lot-plaque-kicker">所求灵签</span>
                  <strong className="ssgw-lot-plaque-cn">{toChineseLotNumber(validLotNum)}</strong>
                  <span className="ssgw-lot-plaque-num">
                    {`No.${String(validLotNum).padStart(2, '0')}`}
                  </span>
                </div>
              ) : null}
              <div ref={boardHostRef} className="live-chart-board-host" />
            </div>
          </div>

          <LivePromptAiDock
            method="ssgw"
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
              !hasLotOut ? (
                <div className="ssgw-cylinder-stage">
                  <button
                    type="button"
                    className={`ssgw-cylinder-trigger${isShaking ? ' is-shaking' : ''}`}
                    disabled={isShaking || isThrowingCups}
                    onClick={onRequestShake}
                    aria-label={isShaking ? '正在摇签' : '点击签筒摇签'}
                  >
                    {!videoFailed ? (
                      <video
                        ref={videoRef}
                        className="ssgw-cylinder-video"
                        poster="/divination-assets/ritual/fortune-shake-poster.webp"
                        loop={false}
                        muted
                        playsInline
                        preload="auto"
                        aria-label="三山国王灵签抽签动画"
                        onLoadedData={() => {
                          if (!isShaking && videoRef.current) {
                            videoRef.current.pause();
                            try {
                              videoRef.current.currentTime = 0;
                            } catch {}
                          }
                        }}
                        onError={() => setVideoFailed(true)}
                      >
                        <source src="/divination-assets/ritual/fortune-shake.webm" type="video/webm" />
                      </video>
                    ) : (
                      <img
                        className={`ssgw-cylinder-video ssgw-cylinder-fallback-img${isShaking ? ' is-shaking' : ''}`}
                        src="/divination-assets/ritual/fortune-shake-poster.webp"
                        alt="三山国王灵签签筒"
                        draggable={false}
                      />
                    )}
                  </button>

                  <div className="ssgw-stage-caption">
                    <strong>{isShaking ? '诚心摇签中…' : '点击签筒摇签'}</strong>
                  </div>
                </div>
              ) : (
                <div className="ssgw-drawn-stage">
                  <div className="ssgw-lot-plaque-row">
                    <div className="ssgw-lot-plaque">
                      <span className="ssgw-lot-plaque-kicker">所求灵签</span>
                      <strong className="ssgw-lot-plaque-cn">
                        {validLotNum ? toChineseLotNumber(validLotNum) : ''}
                      </strong>
                      {validLotNum ? (
                        <span className="ssgw-lot-plaque-num">{`No.${String(validLotNum).padStart(2, '0')}`}</span>
                      ) : null}
                    </div>
                  </div>

                  <div
                    className={`ssgw-cup-altar${
                      !hasThrownAtLeastOnce && !isThrowingCups ? ' is-awaiting' : ''
                    }${isThrowingCups ? ' is-throwing' : ''}${
                      isYinLocked ? ' is-yin' : hasThrownAtLeastOnce && !isThrowingCups ? ' is-laugh' : ''
                    }`}
                  >
                    <button
                      type="button"
                      className="ssgw-cup-cushion"
                      disabled={isThrowingCups || isYinLocked}
                      onClick={onRequestThrow}
                      aria-label={isYinLocked ? '阴杯未契，请重摇签筒' : '点击供垫掷圣杯'}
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

                    <div
                      className={`ssgw-cup-status${
                        isYinLocked
                          ? ' is-yin'
                          : hasThrownAtLeastOnce && !isThrowingCups
                            ? ' is-laugh'
                            : ''
                      }`}
                    >
                      {cupStatusText}
                    </div>

                    {beiHistory.length > 0 ? (
                      <div className="ssgw-bei-records" aria-label="掷杯记录">
                        {beiHistory.map((item, idx) => {
                          const kind = item.kind ?? (item.ok ? 'sacred' : 'laugh');
                          return (
                            <span key={idx} className={`is-${kind}`}>
                              {`${idx + 1} · ${item.short}`}
                            </span>
                          );
                        })}
                      </div>
                    ) : null}
                  </div>
                </div>
              )
            ) : null}

            {mode === 'random' ? (
              <div className="ssgw-random-stage">
                <div className="ssgw-cylinder-trigger is-still" aria-hidden="true">
                  <img
                    className="ssgw-cylinder-video"
                    src="/divination-assets/ritual/fortune-shake-poster.webp"
                    alt=""
                    draggable={false}
                  />
                </div>
                <div className="ssgw-stage-caption">
                  <strong>九十二签 · 诚心机选</strong>
                </div>
              </div>
            ) : null}

            {mode === 'manual' ? (
              <div className="ssgw-manual-box">
                <div className="ssgw-manual-lot-preview">
                  <strong>请输入 1–92 签号</strong>
                </div>

                <label className="workspace-ui-field ssgw-manual-input-wrap">
                  <span>签号（1–92）</span>
                  <input
                    type="text"
                    inputMode="numeric"
                    className="workspace-ui-control ssgw-manual-number-input"
                    value={candidateNumber}
                    placeholder="1–92"
                    onChange={(e) =>
                      onChangeManualNumber(e.target.value.replace(/[^\d]/g, '').slice(0, 2))
                    }
                  />
                </label>

                <div className="ssgw-manual-quick-row">
                  <button type="button" className="ritual-mini-btn" onClick={() => stepManual(-1)}>
                    -1
                  </button>
                  <button type="button" className="ritual-mini-btn" onClick={() => stepManual(1)}>
                    +1
                  </button>
                  <button
                    type="button"
                    className="ritual-mini-btn"
                    onClick={() =>
                      onChangeManualNumber(String(Math.floor(Math.random() * maxNum) + 1))
                    }
                  >
                    机选一签
                  </button>
                </div>
              </div>
            ) : null}
          </div>

          {ritualActions ? <div className="ssgw-altar-actions">{ritualActions}</div> : null}
        </div>
      )}
    </div>
  );
}
