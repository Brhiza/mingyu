import { CardTablePreview, CardTableResult, CardResultHeader, CardStudioToolbar } from './CardStudioChrome';
import * as React from 'react';
import '../../../styles/divination-studio.css';
import { CUSTOM_ORACLE_LABEL } from '../../workspace-catalog';
import { getActiveSkinThemeFromDocument, getSkinCardBackUrl, getSkinOracleCardUrl } from '../../../web/remote-assets';
import {
  CUSTOM_ORACLE_BACK_IMAGE_URL, CUSTOM_ORACLE_CARDS, CUSTOM_ORACLE_ELEMENTS,
  CUSTOM_ORACLE_SPREADS, CUSTOM_ORACLE_SPREAD_CATEGORIES, analyzeCustomOracleElements,
  buildCustomOraclePrompt, drawCustomOracleCards, getCustomOracleImageUrl,
  type DrawnCustomOracleCard, type CustomOracleSpreadId,
} from '../../../systems/custom-oracle';
import { pickAvailableCardSlot, waitForCardBatch, useCardDrawSession } from './card-batch';
import { CardSpreadSlots } from './CardSpreadBoard';
import { CardArtFrame } from './CardDeckArtwork';
import { getDefaultPromptTier, LivePromptAiDock, type PromptTier } from './LivePromptAiDock';
import { LabeledSelect } from './divination-shared';
import { useAutoDivinationHistory } from './useAutoDivinationHistory';
import { cardTableSurfaceClass, tarotArtCardClass } from './studio-classes';

export interface CustomOracleRestorePayload {
  nonce: number; recordId: string; spreadId: CustomOracleSpreadId; cardIds: number[]; question?: string;
}

export interface CustomOraclePanelProps {
  restorePayload?: CustomOracleRestorePayload | null;
  onOpenConnect?: () => void;
}

function OracleCardVisual({ card, skinId, compact }: { card: DrawnCustomOracleCard; skinId: string | null; compact?: boolean }) {
  const local = getCustomOracleImageUrl(card.id);
  const src = (skinId && getSkinOracleCardUrl(skinId, card.id)) || local;
  return <CardArtFrame oracle className={`${tarotArtCardClass} oracle-card-art${compact ? ' is-compact' : ''}`} src={src} fallbackSrc={local} alt={`${card.ganzhi} · ${card.title}`} title={card.title}
    placeholder={<div className="flex size-full flex-col items-center justify-between rounded-[11px] bg-gradient-to-b from-[var(--accent-surface)] to-card p-2 text-center">
      <span className="text-[10px] font-bold text-primary-strong">{card.ganzhi}</span>
      <strong className="text-xs leading-snug text-foreground sm:text-sm">{card.title}</strong>
      <span className="text-[10px] text-muted-foreground">{card.nayin}</span>
    </div>} />;
}

export function subscribeOracleSkinAssets(host: Window, refresh: () => void): () => void {
  const worker = host.navigator.serviceWorker;
  host.addEventListener('mingyu:theme-changed', refresh);
  host.addEventListener('mingyu:remote-skins-loaded', refresh);
  worker?.addEventListener('controllerchange', refresh);
  return () => {
    host.removeEventListener('mingyu:theme-changed', refresh);
    host.removeEventListener('mingyu:remote-skins-loaded', refresh);
    worker?.removeEventListener('controllerchange', refresh);
  };
}

const oracleSignature = (spread: CustomOracleSpreadId, ids: readonly number[]) =>
  `custom-oracle:${spread}:${ids.join(',')}`;

function shuffleOracleDeck() {
  const pool = [...CUSTOM_ORACLE_CARDS];
  for (let i = pool.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j]!, pool[i]!];
  }
  return pool;
}

export function CustomOraclePanel({ restorePayload = null, onOpenConnect }: CustomOraclePanelProps) {
  const [question, setQuestion] = React.useState('');
  const [spreadId, setSpreadId] = React.useState<CustomOracleSpreadId>('three');
  const [mode, setMode] = React.useState<'random' | 'interactive' | 'manual'>('random');
  const [manualIds, setManualIds] = React.useState<number[]>([1, 2, 3]);
  const [cards, setCards] = React.useState<DrawnCustomOracleCard[]>([]);
  const [promptTier, setPromptTier] = React.useState<PromptTier>(() => getDefaultPromptTier(false));
  const [, refreshSkinAssets] = React.useReducer((revision: number) => revision + 1, 0);
  const skinId = getActiveSkinThemeFromDocument();
  const poolRef = React.useRef<typeof CUSTOM_ORACLE_CARDS | null>(null);
  const resetPool = React.useCallback(() => { poolRef.current = null; }, []);
  const { picked, setPicked, focus, setFocus, isShuffling, isBatchDrawing, shuffleSeed, clearTimers, cancel, run, shuffle,
  } = useCardDrawSession(resetPool);

  React.useEffect(() => cancel, [cancel]);

  React.useEffect(() => {
    const unsubscribe = subscribeOracleSkinAssets(window, refreshSkinAssets);
    refreshSkinAssets();
    return unsubscribe;
  }, []);

  const backUrl = (skinId && getSkinCardBackUrl(skinId)) || CUSTOM_ORACLE_BACK_IMAGE_URL;
  const spread = CUSTOM_ORACLE_SPREADS[spreadId];
  const cardCount = spread.positions.length;
  const previewCount = Math.min(cardCount, 6);

  const manualDrawnCards = React.useMemo(() => {
    const picks = manualIds.flatMap((id, index) => id === 0 ? [] : [{ id, index }]);
    return drawCustomOracleCards(spreadId, picks.map(({ id }) => id)).map((card, index) =>
      ({ ...card, position: spread.positions[picks[index].index] }));
  }, [manualIds, spread, spreadId]);

  const displayedResultCards = mode === 'manual' ? manualDrawnCards : cards;
  const hasCompleteSpread = displayedResultCards.length === cardCount;
  const history = React.useMemo(() => {
    const cardIds = displayedResultCards.map(({ id }) => id);
    const boardSignature = oracleSignature(spreadId, cardIds);
    const promptText = hasCompleteSpread ? buildCustomOraclePrompt(question, spread, displayedResultCards) : '';
    return {
      boardSignature, promptText, options: {
        payload: hasCompleteSpread ? { spreadId, mode, cardIds, question: question.trim() } : null,
        result: hasCompleteSpread ? {
          summary: { title: `${spread.name} · ${displayedResultCards.map(({ title }) => title).join(' / ')}` },
          prompt: { text: promptText },
        } : null,
      }
    };
  }, [displayedResultCards, hasCompleteSpread, mode, question, spread, spreadId]);
  const { boardSignature, promptText } = history;
  const elementSummary = displayedResultCards.length >= 2 ? analyzeCustomOracleElements(displayedResultCards) : null;

  const lastRestoreNonceRef = React.useRef<number | null>(null);
  React.useEffect(() => {
    if (!restorePayload || restorePayload.nonce === lastRestoreNonceRef.current) return;
    lastRestoreNonceRef.current = restorePayload.nonce;
    clearTimers();
    const validSpread = Object.hasOwn(CUSTOM_ORACLE_SPREADS, restorePayload.spreadId);
    const targetSpread = validSpread ? restorePayload.spreadId : 'three';
    setSpreadId(targetSpread);
    setMode('random');
    const restored = validSpread ? drawCustomOracleCards(targetSpread, restorePayload.cardIds ?? []) : [];
    setCards(restored);
    setManualIds(restored.map((card) => card.id));
    setPicked([]);
    setFocus(null);
    if (restorePayload.question !== undefined) setQuestion(restorePayload.question);
  }, [clearTimers, restorePayload, setFocus, setPicked]);

  const restoredRecord = React.useMemo(() => restorePayload && Array.isArray(restorePayload.cardIds) ? {
    boardSignature: oracleSignature(restorePayload.spreadId, restorePayload.cardIds),
    recordId: restorePayload.recordId, question: restorePayload.question,
  } : null, [restorePayload]);
  const { saveNow } = useAutoDivinationHistory({
    enabled: hasCompleteSpread, method: 'custom-oracle', methodLabel: CUSTOM_ORACLE_LABEL, boardSignature, question,
    ...history.options, mode: mode === 'manual' ? 'on-engage' : 'immediate', restoredRecord,
  });

  const nextPositionName = spread.positions[cards.length] ?? `第 ${cards.length + 1} 张`;

  const handleDrawRandom = () => setCards(drawCustomOracleCards(spreadId));
  const handleShuffle = () => shuffle(() => setCards([]));
  const drawCards = (all: boolean, requested?: number) => run(async (signal) => {
    if (cards.length >= cardCount) return;
    if (!poolRef.current || !cards.length) poolRef.current = shuffleOracleDeck();
    const pool = poolRef.current;
    const limit = all ? cardCount : cards.length + 1;
    let drawn = cards;
    let usedSlots = picked;
    while (!signal.aborted && drawn.length < limit) {
      const slot = requested ?? pickAvailableCardSlot(pool.length, usedSlots);
      const usedIds = new Set(drawn.map(({ id }) => id));
      const candidate = slot === undefined ? undefined : pool[slot];
      const card = candidate && !usedIds.has(candidate.id) ? candidate
        : pool.find(({ id }) => !usedIds.has(id)) ?? pool[drawn.length % pool.length]!;
      const position = spread.positions[drawn.length] ?? `第 ${drawn.length + 1} 张`;
      drawn = [...drawn, { ...card, position }];
      if (slot !== undefined && !usedSlots.includes(slot)) {
        usedSlots = [...usedSlots, slot];
        setPicked(usedSlots);
      }
      setCards(drawn);
      if (drawn.length < limit) await waitForCardBatch(signal);
    }
  }, all);
  const handleDrawOne = (fanIndex?: number) => { void drawCards(false, fanIndex); };
  const resetDraw = () => {
    clearTimers();
    setPicked([]);
    setCards([]);
  };

  const toolbar = (
    <CardStudioToolbar mode={mode} spreadId={spreadId} spreadName={spread.name} spreadLabel="选择时月神谕牌阵"
      onChangeMode={(next) => {
        resetDraw();
        setMode(next);
      }}
      onChangeSpread={(value) => {
        const next = value as CustomOracleSpreadId;
        resetDraw();
        setSpreadId(next);
        setManualIds((prev) => prev.slice(0, CUSTOM_ORACLE_SPREADS[next].positions.length));
      }}>
      {CUSTOM_ORACLE_SPREAD_CATEGORIES.map((category) => <optgroup key={category.id} label={category.label}>
        {category.spreadIds.map((id) => {
          const option = CUSTOM_ORACLE_SPREADS[id];
          return <option key={id} value={id}>{`${option.name}（${option.positions.length} 张）`}</option>;
        })}
      </optgroup>)}
    </CardStudioToolbar>
  );

  const meanings = <section className="custom-oracle-results-panel grid gap-3 rounded-[14px] px-4 py-3.5 border border-border bg-popover" aria-label="神谕牌义与指引">
    {elementSummary ? <div className="custom-oracle-elements-bar flex flex-wrap items-center gap-1.5" aria-label="牌面纳音五行分布">
      {CUSTOM_ORACLE_ELEMENTS.filter((el) => elementSummary.counts[el] > 0).map((el) => <span key={el} className="custom-oracle-element-pill rounded-full border border-border bg-muted px-2 py-0.5 text-xs font-semibold text-content-secondary">{`${el} ${elementSummary.counts[el]}`}</span>)}
      {elementSummary.repeatedNayin.map((item) => <span key={item.nayin} className={`custom-oracle-element-pill rounded-full border border-border bg-muted px-2 py-0.5 text-xs font-semibold text-content-secondary is-accent`}>
        {`同纳音：${item.nayin}`}
      </span>)}
    </div> : null}
    {displayedResultCards.map((card, idx) => <div key={`${card.id}-${idx}`} className="custom-oracle-result-item flex items-start gap-3 p-3 rounded-[12px] border border-border bg-muted">
      <OracleCardVisual card={card} skinId={skinId} />
      <div className="grid min-w-0 flex-1 gap-1.5 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded bg-[var(--accent-surface)] px-2 py-0.5 font-bold text-primary-deep">{card.position}</span>
          <strong className="text-sm text-foreground">{`${card.title}（${card.ganzhi} · ${card.nayin}）`}</strong>
        </div>
        <p className="m-0 leading-relaxed text-[var(--text-primary)]">{card.meaning}</p>
        <p className="m-0 leading-relaxed text-content-secondary">{`建议：${card.guidance}`}</p>
      </div>
    </div>)}
  </section>;

  const manualForm = mode === 'manual' ? <div className="workspace-ui-form-body card-studio-manual-wrap w-[min(100%,_640px)]">
    <div className="tarot-manual-preview-row grid grid-cols-[repeat(auto-fit,_minmax(88px,_118px))] justify-center gap-3 w-full max-[680px]:grid-cols-3 max-[680px]:gap-2">
      {manualDrawnCards.slice(0, 6).map((card) => <OracleCardVisual key={card.id} card={card} skinId={skinId} compact />)}
    </div>
    {spread.positions.map((position, index) => <LabeledSelect key={position} label={`${index + 1}. ${position}`} value={String(manualIds[index] ?? 0)}
      options={[
        { value: '0', label: '请选择' },
        ...CUSTOM_ORACLE_CARDS
          .filter((card) => card.id === manualIds[index] || !manualIds.includes(card.id))
          .map((card) => ({ value: String(card.id), label: `${card.id}. ${card.ganzhi} · ${card.title}` })),
      ]}
      onChange={(raw) => setManualIds((prev) => spread.positions.map((_, i) => i === index ? Number(raw) : prev[i] ?? 0))} />)}
  </div> : null;

  const slots = {
    deck: 'oracle' as const,
    backUrl,
    renderFace: (card: DrawnCustomOracleCard) => <OracleCardVisual card={card} skinId={skinId} compact />,
    caption: (card: DrawnCustomOracleCard) => `${card.title} · ${card.ganzhi}`,
  };
  const previewPositions = spread.positions.slice(0, previewCount);
  return <div className={`card-table-app grid min-w-0 gap-3${hasCompleteSpread ? ' is-revealed' : ''}`}>
    {toolbar}
    {hasCompleteSpread ? <CardTableResult dock={<LivePromptAiDock method="custom-oracle" rawPromptText={promptText}
      question={question} onChangeQuestion={setQuestion} promptTier={promptTier} onChangePromptTier={setPromptTier}
      supportsClassics={false} isUpdatingPrompt={false} boardSignature={boardSignature} onUserEngage={saveNow}
      onOpenConnect={onOpenConnect} />}>
      <div className={`${cardTableSurfaceClass} is-revealed`}>
        {mode === 'manual' ? manualForm : <>
          <CardResultHeader name={spread.name} count={displayedResultCards.length} unit="张"
            action={mode === 'random' ? '重抽一组' : '重新洗牌'} onAction={mode === 'random' ? handleDrawRandom : handleShuffle} />
          <CardSpreadSlots {...slots} mode="revealed" positions={spread.positions} cards={displayedResultCards} />
        </>}
      </div>
      {meanings}
    </CardTableResult> : mode === 'manual' ? <div className={cardTableSurfaceClass}>{manualForm}</div> :
      <CardTablePreview mode={mode} count={cardCount} previewCount={previewCount} unit="张" drawn={cards.length} focus={focus} reset={handleShuffle} random={handleDrawRandom} fill={() => void drawCards(true)}
        fan={{
          fanCount: CUSTOM_ORACLE_CARDS.length, pickedIndices: picked, isShuffling, isBusy: isBatchDrawing,
          shuffleSeed, nextPositionName, deckTheme: 'oracle', backUrl, onPickCard: handleDrawOne,
          onShuffle: handleShuffle, onActiveIndexChange: setFocus
        }}>
        {(mode, onReveal) => <CardSpreadSlots {...slots} mode={mode} onReveal={onReveal} positions={previewPositions} cards={cards} caption={mode === 'covered' ? undefined : slots.caption} />}
      </CardTablePreview>}
  </div>;
}
