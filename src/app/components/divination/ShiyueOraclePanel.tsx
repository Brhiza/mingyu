import * as React from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import '../../../styles/divination-studio.css';
import {
  getActiveSkinThemeFromDocument,
  getSkinCardBackUrl,
  getSkinOracleCardUrl,
} from '../../../remote-assets';
import {
  SHIYUE_ORACLE_BACK_IMAGE_URL,
  SHIYUE_ORACLE_CARDS,
  SHIYUE_ORACLE_ELEMENTS,
  SHIYUE_ORACLE_SPREADS,
  SHIYUE_ORACLE_SPREAD_CATEGORIES,
  analyzeShiyueOracleElements,
  buildShiyueOraclePrompt,
  drawShiyueOracleCards,
  getShiyueOracleImageUrl,
  type DrawnShiyueOracleCard,
  type ShiyueOracleSpreadId,
} from '../../../systems/shiyue-oracle';
import { Select } from '../../../components/ui';
import { UiSegmentedControl } from '../shared/UiSegmentedControl';
import {
  CardBackTile,
  ScrollableCardDeckPanel,
} from './CardDrawStudio';
import { getDefaultPromptTier, LivePromptAiDock, type PromptTier } from './LivePromptAiDock';
import { LabeledSelect } from './divination-shared';
import { useAutoDivinationHistory } from './useAutoDivinationHistory';

export interface ShiyueOracleRestorePayload {
  nonce: number;
  recordId: string;
  spreadId: ShiyueOracleSpreadId;
  cardIds: number[];
  question?: string;
}

export interface ShiyueOraclePanelProps {
  restorePayload?: ShiyueOracleRestorePayload | null;
}

function getSpreadColumns(cardCount: number): 1 | 3 | 4 | 5 {
  if (cardCount <= 1) return 1;
  if (cardCount === 4) return 4;
  if (cardCount === 5) return 5;
  if (cardCount === 6) return 3;
  if (cardCount >= 7) return 4;
  return 3;
}

function buildNextManualIds(
  prev: readonly number[],
  targetLen: number,
  deckSize: number,
): number[] {
  const next: number[] = [];
  const used = new Set<number>();
  for (let i = 0; i < targetLen; i += 1) {
    const candidate = prev[i];
    if (
      typeof candidate === 'number' &&
      candidate >= 1 &&
      candidate <= deckSize &&
      !used.has(candidate)
    ) {
      next.push(candidate);
      used.add(candidate);
    } else {
      let fallback = 1;
      while (used.has(fallback) && fallback <= deckSize) {
        fallback += 1;
      }
      next.push(fallback);
      used.add(fallback);
    }
  }
  return next;
}

function OracleCardVisual({
  card,
  skinId,
  compact = false,
}: {
  card: DrawnShiyueOracleCard;
  skinId: string | null;
  compact?: boolean;
}) {
  const localUrl = getShiyueOracleImageUrl(card.id);
  const preferredUrl = (skinId && getSkinOracleCardUrl(skinId, card.id)) || localUrl;
  const imgRef = React.useRef<HTMLImageElement | null>(null);
  const [src, setSrc] = React.useState(preferredUrl);
  const [loaded, setLoaded] = React.useState(false);
  const [imgFailed, setImgFailed] = React.useState(false);

  React.useEffect(() => {
    setSrc(preferredUrl);
    setImgFailed(false);
    setLoaded(false);
  }, [preferredUrl]);

  React.useLayoutEffect(() => {
    const el = imgRef.current;
    if (el && el.complete) {
      if (el.naturalWidth > 0) {
        setLoaded(true);
      } else {
        setLoaded(false);
      }
    }
  }, [src]);

  return (
    <div
      className="tarot-art-card"
      style={{
        width: compact ? '100%' : 'clamp(84px, 14vw, 112px)',
        maxWidth: compact ? '108px' : '112px',
        aspectRatio: '2 / 3',
        position: 'relative',
        overflow: 'hidden',
        borderRadius: '11px',
        background: 'var(--surface-soft)',
        border: '1px solid var(--border-contrast)',
        flexShrink: 0,
      }}
    >
      {!loaded || imgFailed ? (
        <div className="flex h-full w-full flex-col items-center justify-between rounded-[11px] bg-gradient-to-b from-[var(--accent-surface)] to-[var(--surface-base)] p-2 text-center">
          <span className="text-[10px] font-bold text-[var(--accent-strong)]">{card.ganzhi}</span>
          <strong className="text-xs leading-snug text-[var(--text-strong)] sm:text-sm">
            {card.title}
          </strong>
          <span className="text-[10px] text-[var(--text-muted)]">{card.nayin}</span>
        </div>
      ) : null}
      {!imgFailed ? (
        <img
          ref={imgRef}
          src={src}
          alt={`${card.ganzhi} · ${card.title}`}
          width={360}
          height={540}
          loading="eager"
          draggable={false}
          onLoad={() => setLoaded(true)}
          onError={() => {
            if (src !== localUrl) {
              setSrc(localUrl);
              setLoaded(false);
            } else {
              setImgFailed(true);
            }
          }}
          style={{
            position: 'absolute',
            inset: 0,
            width: '100%',
            height: '100%',
            objectFit: 'contain',
            display: 'block',
            opacity: loaded ? 1 : 0,
            transition: 'opacity 0.18s ease',
          }}
        />
      ) : null}
    </div>
  );
}

export function ShiyueOraclePanel({ restorePayload = null }: ShiyueOraclePanelProps) {
  const [question, setQuestion] = React.useState('');
  const [spreadId, setSpreadId] = React.useState<ShiyueOracleSpreadId>('three');
  const [mode, setMode] = React.useState<'random' | 'interactive' | 'manual'>('random');
  const [manualIds, setManualIds] = React.useState<number[]>([1, 2, 3]);
  const [cards, setCards] = React.useState<DrawnShiyueOracleCard[]>([]);
  const [pickedFanIndices, setPickedFanIndices] = React.useState<number[]>([]);
  const [focusedFanIndex, setFocusedFanIndex] = React.useState<number | null>(null);
  const [isShuffling, setIsShuffling] = React.useState(false);
  const [isBatchDrawing, setIsBatchDrawing] = React.useState(false);
  const [shuffleSeed, setShuffleSeed] = React.useState(0);
  const [promptTier, setPromptTier] = React.useState<PromptTier>(() => getDefaultPromptTier(false));
  const [mobileConfigOpen, setMobileConfigOpen] = React.useState(false);
  const [skinId, setSkinId] = React.useState<string | null>(() =>
    getActiveSkinThemeFromDocument(),
  );

  const shuffleTimerRef = React.useRef<number | null>(null);
  const batchTimerRef = React.useRef<number | null>(null);
  const poolRef = React.useRef<typeof SHIYUE_ORACLE_CARDS | null>(null);

  const clearTimers = React.useCallback(() => {
    if (shuffleTimerRef.current !== null) {
      window.clearTimeout(shuffleTimerRef.current);
      shuffleTimerRef.current = null;
    }
    if (batchTimerRef.current !== null) {
      window.clearTimeout(batchTimerRef.current);
      batchTimerRef.current = null;
    }
    setIsShuffling(false);
    setIsBatchDrawing(false);
  }, []);

  React.useEffect(() => clearTimers, [clearTimers]);

  React.useEffect(() => {
    const syncSkin = () => setSkinId(getActiveSkinThemeFromDocument());
    window.addEventListener('mingyu:theme-changed', syncSkin);
    window.addEventListener('mingyu:remote-skins-loaded', syncSkin);
    return () => {
      window.removeEventListener('mingyu:theme-changed', syncSkin);
      window.removeEventListener('mingyu:remote-skins-loaded', syncSkin);
    };
  }, []);

  const backUrl = (skinId && getSkinCardBackUrl(skinId)) || SHIYUE_ORACLE_BACK_IMAGE_URL;
  const spread = SHIYUE_ORACLE_SPREADS[spreadId];
  const cardCount = spread.positions.length;
  const spreadCols = getSpreadColumns(cardCount);
  const deckCount = SHIYUE_ORACLE_CARDS.length;

  const manualDrawnCards = React.useMemo(
    () => drawShiyueOracleCards(spreadId, manualIds.slice(0, cardCount)),
    [cardCount, manualIds, spreadId],
  );

  const displayedResultCards = mode === 'manual' ? manualDrawnCards : cards;
  const hasCompleteSpread = displayedResultCards.length === cardCount;
  const promptText = React.useMemo(
    () =>
      hasCompleteSpread
        ? buildShiyueOraclePrompt(question, spread, displayedResultCards)
        : '',
    [displayedResultCards, hasCompleteSpread, question, spread],
  );
  const elementSummary = React.useMemo(
    () =>
      displayedResultCards.length >= 2
        ? analyzeShiyueOracleElements(displayedResultCards)
        : null,
    [displayedResultCards],
  );
  const boardSignature = `shiyue-oracle:${spreadId}:${displayedResultCards.map((c) => c.id).join(',')}`;

  const lastRestoreNonceRef = React.useRef<number | null>(null);
  React.useEffect(() => {
    if (!restorePayload || restorePayload.nonce === lastRestoreNonceRef.current) return;
    lastRestoreNonceRef.current = restorePayload.nonce;
    clearTimers();
    const targetSpread = SHIYUE_ORACLE_SPREADS[restorePayload.spreadId] ? restorePayload.spreadId : 'three';
    setSpreadId(targetSpread);
    setMode('random');
    setCards(drawShiyueOracleCards(targetSpread, restorePayload.cardIds));
    setPickedFanIndices([]);
    setFocusedFanIndex(null);
    if (restorePayload.question !== undefined) {
      setQuestion(restorePayload.question);
    }
  }, [clearTimers, restorePayload]);

  const oraclePayload = React.useMemo(
    () =>
      hasCompleteSpread
        ? {
            spreadId,
            mode,
            cardIds: displayedResultCards.map((c) => c.id),
            question: question.trim(),
          }
        : null,
    [displayedResultCards, hasCompleteSpread, mode, question, spreadId],
  );

  const oracleResult = React.useMemo(
    () =>
      hasCompleteSpread
        ? {
            summary: {
              title: `${spread.name} · ${displayedResultCards.map((c) => c.title).join(' / ')}`,
            },
            prompt: { text: promptText },
          }
        : null,
    [displayedResultCards, hasCompleteSpread, promptText, spread.name],
  );

  const restoredRecordRef = React.useMemo(
    () =>
      restorePayload
        ? {
            boardSignature: `shiyue-oracle:${restorePayload.spreadId}:${restorePayload.cardIds.join(',')}`,
            recordId: restorePayload.recordId,
            question: restorePayload.question,
          }
        : null,
    [restorePayload],
  );

  const { saveNow } = useAutoDivinationHistory({
    enabled: hasCompleteSpread,
    method: 'shiyue-oracle',
    methodLabel: '时月神谕',
    boardSignature,
    question,
    payload: oraclePayload,
    result: oracleResult,
    mode: mode === 'manual' ? 'on-engage' : 'immediate',
    restoredRecord: restoredRecordRef,
  });

  const nextPositionName = spread.positions[cards.length] ?? `第 ${cards.length + 1} 张`;

  const ensureShuffledPool = () => {
    if (!poolRef.current) {
      const next = [...SHIYUE_ORACLE_CARDS];
      for (let i = next.length - 1; i > 0; i -= 1) {
        const j = Math.floor(Math.random() * (i + 1));
        const tmp = next[i]!;
        next[i] = next[j]!;
        next[j] = tmp;
      }
      poolRef.current = next;
    }
    return poolRef.current;
  };

  const handleDrawRandom = () => {
    setCards(drawShiyueOracleCards(spreadId));
  };

  const handleDrawOne = (fanIndex?: number) => {
    if (isShuffling || isBatchDrawing || cards.length >= cardCount) return;
    if (cards.length === 0) poolRef.current = null;
    const pool = ensureShuffledPool();
    const usedIds = new Set(cards.map((c) => c.id));
    const availableSlots = Array.from({ length: deckCount }, (_, i) => i).filter(
      (i) => !pickedFanIndices.includes(i),
    );
    const slot =
      typeof fanIndex === 'number'
        ? fanIndex
        : availableSlots.length > 0
          ? availableSlots[Math.floor(Math.random() * availableSlots.length)]!
          : undefined;
    const candidate = typeof slot === 'number' ? pool[slot] : undefined;
    const nextCard =
      (candidate && !usedIds.has(candidate.id) ? candidate : undefined) ??
      pool.find((c) => !usedIds.has(c.id)) ??
      pool[cards.length % pool.length]!;
    const pos = spread.positions[cards.length] ?? `第 ${cards.length + 1} 张`;
    if (typeof slot === 'number') {
      setPickedFanIndices((prev) => (prev.includes(slot) ? prev : [...prev, slot]));
    }
    setCards((prev) => [...prev, { ...nextCard, position: pos }]);
  };

  const handleDrawRemaining = async () => {
    if (isShuffling || isBatchDrawing || cards.length >= cardCount) return;
    setIsBatchDrawing(true);
    try {
      if (cards.length === 0) poolRef.current = null;
      const pool = ensureShuffledPool();
      let acc = [...cards];
      let picked = [...pickedFanIndices];
      while (acc.length < cardCount) {
        const usedIds = new Set(acc.map((c) => c.id));
        const avail = Array.from({ length: deckCount }, (_, i) => i).filter(
          (i) => !picked.includes(i),
        );
        const slot =
          avail.length > 0 ? avail[Math.floor(Math.random() * avail.length)]! : undefined;
        const candidate = typeof slot === 'number' ? pool[slot] : undefined;
        const nextCard =
          (candidate && !usedIds.has(candidate.id) ? candidate : undefined) ??
          pool.find((c) => !usedIds.has(c.id)) ??
          pool[acc.length % pool.length]!;
        const pos = spread.positions[acc.length] ?? `第 ${acc.length + 1} 张`;
        acc = [...acc, { ...nextCard, position: pos }];
        if (typeof slot === 'number') {
          picked = [...picked, slot];
          setPickedFanIndices(picked);
        }
        setCards(acc);
        if (acc.length < cardCount) {
          await new Promise<void>((resolve) => {
            batchTimerRef.current = window.setTimeout(resolve, 110);
          });
        }
      }
    } finally {
      batchTimerRef.current = null;
      setIsBatchDrawing(false);
    }
  };

  const handleShuffle = () => {
    if (isShuffling || isBatchDrawing) return;
    clearTimers();
    poolRef.current = null;
    setCards([]);
    setPickedFanIndices([]);
    setIsShuffling(true);
    shuffleTimerRef.current = window.setTimeout(() => {
      shuffleTimerRef.current = null;
      setIsShuffling(false);
      setShuffleSeed((s) => s + 1);
    }, 580);
  };

  const stepBar =
    mode === 'interactive' && !hasCompleteSpread ? (
      <div className="ritual-step-bar card-studio-step-bar" aria-label="抽牌进度">
        <span
          className={`ritual-step-pill${shuffleSeed > 0 || cards.length > 0 ? ' is-done' : ''}${
            isShuffling ? ' is-current' : ''
          }`}
        >
          壹 洗牌
        </span>
        <span className={`ritual-step-pill${!isShuffling ? ' is-current' : ''}`}>
          {`贰 抽牌 (${cards.length}/${cardCount})`}
        </span>
        <span className="ritual-step-pill">叁 启牌</span>
        <span className="card-studio-step-label">
          {isShuffling ? '洗牌中…' : `待抽：${nextPositionName}`}
        </span>
      </div>
    ) : null;

  const toolbar = (
    <div className="card-table-toolbar">
      <div className="card-studio-config-bar">
        <div className="card-studio-config-primary">
          <div className="card-studio-config-mode">
            <UiSegmentedControl<'random' | 'interactive' | 'manual'>
              value={mode}
              options={[
                { value: 'random', label: '随机抽牌' },
                { value: 'interactive', label: '逐张抽牌' },
                { value: 'manual', label: '手动录牌' },
              ]}
              onChange={(next) => {
                clearTimers();
                poolRef.current = null;
                setPickedFanIndices([]);
                setCards([]);
                setMode(next);
              }}
            />
          </div>
          <button
            type="button"
            className="card-studio-mobile-toggle"
            aria-expanded={mobileConfigOpen}
            onClick={() => setMobileConfigOpen((v) => !v)}
          >
            <span>{`${spread.name} · ${cardCount}张`}</span>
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
            aria-label="选择时月神谕牌阵"
            value={spreadId}
            onValueChange={(val) => {
              const next = val as ShiyueOracleSpreadId;
              clearTimers();
              poolRef.current = null;
              setPickedFanIndices([]);
              setCards([]);
              setSpreadId(next);
              const len = SHIYUE_ORACLE_SPREADS[next].positions.length;
              setManualIds((prev) => buildNextManualIds(prev, len, deckCount));
            }}
          >
            {SHIYUE_ORACLE_SPREAD_CATEGORIES.map((cat) => (
              <optgroup key={cat.id} label={cat.label}>
                {cat.spreadIds.map((sid) => {
                  const sp = SHIYUE_ORACLE_SPREADS[sid];
                  return (
                    <option key={sp.id} value={sp.id}>
                      {`${sp.name}（${sp.positions.length} 张）`}
                    </option>
                  );
                })}
              </optgroup>
            ))}
          </Select>
        </div>
      </div>
    </div>
  );

  const renderOracleMeanings = () => (
    <section className="shiyue-results-panel" aria-label="神谕牌义与指引">
      {elementSummary ? (
        <div className="shiyue-elements-bar" aria-label="牌面纳音五行分布">
          {SHIYUE_ORACLE_ELEMENTS.filter((el) => elementSummary.counts[el] > 0).map((el) => (
            <span key={el} className="shiyue-element-pill">
              {`${el} ${elementSummary.counts[el]}`}
            </span>
          ))}
          {elementSummary.repeatedNayin.map((item) => (
            <span key={item.nayin} className="shiyue-element-pill is-accent">
              {`同纳音：${item.nayin}`}
            </span>
          ))}
        </div>
      ) : null}
      <div className="shiyue-results-list">
        {displayedResultCards.map((card, idx) => (
          <div key={`${card.id}-${idx}`} className="shiyue-result-item">
            <OracleCardVisual card={card} skinId={skinId} />
            <div className="grid min-w-0 flex-1 gap-1.5 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded bg-[var(--accent-surface)] px-2 py-0.5 font-bold text-[var(--accent-deep)]">
                  {card.position}
                </span>
                <strong className="text-sm text-[var(--text-strong)]">
                  {`${card.title}（${card.ganzhi} · ${card.nayin}）`}
                </strong>
              </div>
              <p className="m-0 leading-relaxed text-[var(--text-primary)]">{card.meaning}</p>
              <p className="m-0 leading-relaxed text-[var(--text-secondary)]">{`建议：${card.guidance}`}</p>
            </div>
          </div>
        ))}
      </div>
    </section>
  );

  return (
    <div className={`card-table-app${hasCompleteSpread ? ' is-revealed' : ''}`}>
      {toolbar}

      {hasCompleteSpread ? (
        <div className="card-table-split is-complete">
          <div className="card-table-main-col">
            <div className="card-table-surface is-revealed">
              {mode === 'manual' ? (
                <div className="workspace-ui-form-body card-studio-manual-wrap">
                  <div
                    className="tarot-manual-preview-row shiyue-spread-grid"
                    data-spread-cols={spreadCols}
                  >
                    {manualDrawnCards.map((c, idx) => (
                      <div key={`${c.id}-${idx}`} className="card-studio-slot is-revealed">
                        <small className="card-studio-slot-pos">{`${idx + 1}. ${c.position}`}</small>
                        <OracleCardVisual card={c} skinId={skinId} compact />
                      </div>
                    ))}
                  </div>

                  {spread.positions.map((pos, idx) => (
                    <LabeledSelect
                      key={pos}
                      label={`${idx + 1}. ${pos}`}
                      value={String(manualIds[idx] ?? idx + 1)}
                      options={SHIYUE_ORACLE_CARDS.map((c) => ({
                        value: String(c.id),
                        label: `${c.id}. ${c.ganzhi} · ${c.title}`,
                      }))}
                      onChange={(raw) => {
                        const val = Number(raw);
                        setManualIds((prev) => prev.map((item, i) => (i === idx ? val : item)));
                      }}
                    />
                  ))}
                </div>
              ) : (
                <>
                  <div className="card-table-surface-head">
                    <div className="card-table-surface-meta">
                      <strong>{spread.name}</strong>
                      <span>{`已启 ${displayedResultCards.length} 张`}</span>
                      <span className="shiyue-spread-focus">{spread.focus}</span>
                    </div>
                    <div className="card-table-surface-btns">
                      {mode === 'random' ? (
                        <button
                          type="button"
                          className="workspace-ui-button is-secondary"
                          onClick={handleDrawRandom}
                        >
                          重抽一组
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="workspace-ui-button is-secondary"
                          onClick={handleShuffle}
                        >
                          重新洗牌
                        </button>
                      )}
                    </div>
                  </div>

                  <div
                    className="tarot-preview-cards-row shiyue-spread-grid"
                    data-spread-cols={spreadCols}
                  >
                    {displayedResultCards.map((drawnCard, i) => (
                      <div key={`${drawnCard.id}-${i}`} className="card-studio-slot is-revealed">
                        <small className="card-studio-slot-pos">{`${i + 1}. ${drawnCard.position}`}</small>
                        <div className="card-studio-reveal-face">
                          <OracleCardVisual card={drawnCard} skinId={skinId} compact />
                        </div>
                        <div className="tarot-slot-drawn-caption">
                          {`${drawnCard.title} · ${drawnCard.ganzhi}`}
                        </div>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>

            {renderOracleMeanings()}
          </div>

          <LivePromptAiDock
            method="shiyue-oracle"
            rawPromptText={promptText}
            question={question}
            onChangeQuestion={setQuestion}
            promptTier={promptTier}
            onChangePromptTier={setPromptTier}
            supportsClassics={false}
            isUpdatingPrompt={false}
            boardSignature={boardSignature}
            onUserEngage={saveNow}
          />
        </div>
      ) : (
        <div className="card-table-surface">
          {stepBar}
          <div className="shiyue-spread-head">
            <strong>{spread.name}</strong>
            <span>{`${cardCount} 张`}</span>
            <span className="shiyue-spread-focus">{spread.focus}</span>
          </div>

          {mode === 'random' ? (
            <div className="card-studio-table">
              <div
                className="tarot-preview-cards-row shiyue-spread-grid"
                data-spread-cols={spreadCols}
              >
                {spread.positions.map((posName, i) => (
                  <div key={posName} className="card-studio-slot">
                    <small className="card-studio-slot-pos">{`${i + 1}. ${posName}`}</small>
                    <CardBackTile label={posName} deckTheme="oracle" backUrl={backUrl} />
                  </div>
                ))}
              </div>
              <div className="card-table-actions">
                <button
                  type="button"
                  className="workspace-ui-button is-primary ritual-primary-btn"
                  onClick={handleDrawRandom}
                >
                  抽取神谕
                </button>
              </div>
            </div>
          ) : (
            <div className="interactive-draw-session card-studio-table">
              <div
                className="tarot-interactive-spread-row shiyue-spread-grid"
                data-spread-cols={spreadCols}
              >
                {spread.positions.map((posName, idx) => {
                  const drawnCard = cards[idx];
                  return (
                    <div key={posName} className={`card-studio-slot${drawnCard ? ' is-revealed' : ''}`}>
                      <small className="card-studio-slot-pos">{`${idx + 1}. ${posName}`}</small>
                      {drawnCard ? (
                        <>
                          <div className="card-studio-reveal-face">
                            <OracleCardVisual card={drawnCard} skinId={skinId} compact />
                          </div>
                          <div className="tarot-slot-drawn-caption">
                            {`${drawnCard.title} · ${drawnCard.ganzhi}`}
                          </div>
                        </>
                      ) : (
                        <CardBackTile
                          label={posName}
                          active={idx === cards.length}
                          deckTheme="oracle"
                          backUrl={backUrl}
                          onClick={
                            idx === cards.length
                              ? () => handleDrawOne(focusedFanIndex ?? undefined)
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
                isShuffling={isShuffling}
                isBusy={isBatchDrawing}
                shuffleSeed={shuffleSeed}
                nextPositionName={nextPositionName}
                deckTheme="oracle"
                backUrl={backUrl}
                onPickCard={(f) => handleDrawOne(f)}
                onShuffle={handleShuffle}
                onActiveIndexChange={setFocusedFanIndex}
              />

              <div className="card-table-actions">
                <button
                  type="button"
                  className="workspace-ui-button is-primary ritual-primary-btn"
                  disabled={isBatchDrawing || isShuffling}
                  onClick={() => handleDrawOne(focusedFanIndex ?? undefined)}
                >
                  {isShuffling
                    ? '洗牌中…'
                    : focusedFanIndex !== null
                      ? `翻开第 ${focusedFanIndex + 1} 张 · ${nextPositionName}`
                      : `抽第 ${cards.length + 1} 张 · ${nextPositionName}`}
                </button>
                <button
                  type="button"
                  className="workspace-ui-button is-secondary"
                  disabled={isBatchDrawing || isShuffling}
                  onClick={() => void handleDrawRemaining()}
                >
                  {isBatchDrawing ? '补抽中…' : '一键补抽'}
                </button>
                {cards.length > 0 ? (
                  <button
                    type="button"
                    className="workspace-ui-button is-secondary manual-reset-inline-btn"
                    disabled={isBatchDrawing || isShuffling}
                    onClick={handleShuffle}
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
