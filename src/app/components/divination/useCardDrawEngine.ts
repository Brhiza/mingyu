import * as React from 'react';
import { getDefaultPromptTier, type PromptTier } from './LivePromptAiDock';
import { useLiveDivinationCalc } from './useLiveDivinationCalc';
import type { DrawnCardItem } from './divination-shared';
import { drawNext } from '../../../interactive';
import { cardBackArtwork } from './CardBackTile';
import { cardDeckStrategies } from './card-decks';
import type { CardDeck, CardDrawStudioProps, ShuffledDeck } from './card-draw-types';

import { pickAvailableCardSlot, waitForCardBatch, useCardDrawSession } from './card-batch';

export { waitForCardBatch } from './card-batch';

export function useCardDrawEngine(props: CardDrawStudioProps & { deck: CardDeck }) {
  const { method, deck, settings, buildPayload, question = '' } = props;
  const [skinTick, setSkinTick] = React.useState(0);
  const [drawRevision, setDrawRevision] = React.useState(0);
  const [promptTier, setPromptTier] = React.useState<PromptTier>(() => getDefaultPromptTier(false));
  const shuffledDeckRef = React.useRef<ShuffledDeck | null>(null);
  const usedRandomPickRef = React.useRef(false);
  const resetDeck = React.useCallback(() => {
    shuffledDeckRef.current = null;
    usedRandomPickRef.current = false;
  }, []);
  const { isBatchDrawing, setIsBatchDrawing, isShuffling: isShufflingCards, setIsShuffling: setIsShufflingCards,
    shuffleSeed, setShuffleSeed, picked: pickedFanIndices, setPicked: setPickedFanIndices,
    focus: focusedFanIndex, setFocus: setFocusedFanIndex, cancel: invalidateDraw,
    clearTimers: clearCardTimers, run: runDraw, shuffle,
  } = useCardDrawSession(resetDeck);

  React.useEffect(() => {
    const syncDeck = () => {
      setSkinTick((t) => t + 1);
    };
    window.addEventListener('mingyu:theme-changed', syncDeck);
    window.addEventListener('mingyu:remote-skins-loaded', syncDeck);
    return () => {
      window.removeEventListener('mingyu:theme-changed', syncDeck);
      window.removeEventListener('mingyu:remote-skins-loaded', syncDeck);
    };
  }, []);

  const strategy = cardDeckStrategies[method];
  const { spreadId: currentSpreadId, mode: currentMode, drawn, updateDrawnCards, changeMode,
    changeSpread, majorOnly, threeMode,
  } = settings;
  const drawOptions = settings.drawOptions ?? {};
  const drawOptionsKey = JSON.stringify(drawOptions);
  const spreads = React.useMemo(() => deck.spreads(threeMode), [deck, threeMode]);
  const currentSpread = spreads.find((spread) => spread.id === currentSpreadId) ?? spreads[0]!;
  const unitLabel = strategy.unit ?? '张';
  const previewLimit = strategy.previewLimit ?? 6;
  const roundSize = strategy.roundSize?.(currentSpreadId);
  const startsNewRound = (count: number) => Boolean(roundSize && count % roundSize === 0);

  React.useLayoutEffect(() => {
    setIsShufflingCards(false);
    setIsBatchDrawing(false);
    setPickedFanIndices([]);
    return invalidateDraw;
  }, [currentSpreadId, currentMode, drawOptionsKey, invalidateDraw,
    setIsBatchDrawing, setIsShufflingCards, setPickedFanIndices]);

  const backUrl = React.useMemo(() => cardBackArtwork(method).src || undefined, [method, skinTick]);

  React.useEffect(() => {
    if (drawn.length === 0) setPickedFanIndices([]);
  }, [drawn.length]);

  const deckForManual = React.useMemo(
    () => majorOnly ? deck.cards.filter((card) => card.major) : deck.cards,
    [deck, majorOnly],
  );
  const deckCount = deckForManual.length;

  React.useEffect(() => {
    if (currentMode !== 'manual' || drawn.length === currentSpread.cardCount) return;
    updateDrawnCards(currentSpread.positions.map((position, index) => {
      const { id, rawName, name, cardId, runeId, symbol, reversible } = deckForManual[index % deckCount]!;
      return {
        id, name: rawName ?? name, position,
        ...(cardId ? { cardId } : {}),
        ...(runeId ? { runeId, symbol, reversible } : {}),
        ...(strategy.supportsReversal ? { reversed: false } : {}),
      };
    }));
  }, [currentMode, currentSpread, deckForManual, deckCount, drawn.length, strategy, updateDrawnCards]);

  const drawSingleNext = async (currentCards: DrawnCardItem[], signal: AbortSignal, pickIndex?: number) => {
    if (signal.aborted) return null;
    if (!shuffledDeckRef.current || currentCards.length === 0 || startsNewRound(currentCards.length)) {
      const shuffled = await strategy.shuffle(drawOptions);
      if (signal.aborted) return null;
      shuffledDeckRef.current = shuffled;
    }
    const next = await drawNext(method, currentSpread.id, currentCards, undefined,
      { ...drawOptions, preShuffledDeck: shuffledDeckRef.current ?? undefined, pickIndex });
    return signal.aborted ? null : [...currentCards, next.card];
  };

  const trackPicks = strategy.tracksRandomPicks;
  const drawInteractive = (batch: boolean, requested?: number) => runDraw(async (signal) => {
    let cards = drawn;
    let picked = pickedFanIndices;
    const limit = batch ? currentSpread.cardCount : Math.min(currentSpread.cardCount, cards.length + 1);
    while (cards.length < limit) {
      const slot = pickAvailableCardSlot(deckCount, picked, requested);
      const next = await drawSingleNext(cards, signal, slot);
      if (signal.aborted || !next) return;
      cards = next;
      if (trackPicks) usedRandomPickRef.current ||= batch || slot === undefined || slot !== requested;
      if (startsNewRound(cards.length)) {
        picked = [];
        setPickedFanIndices(picked);
      } else if (slot !== undefined && !picked.includes(slot)) {
        picked = [...picked, slot];
        setPickedFanIndices(picked);
      }
      if (!batch && trackPicks && usedRandomPickRef.current && cards.length === currentSpread.cardCount) changeMode('random');
      updateDrawnCards(cards);
      if (cards.length < limit) await waitForCardBatch(signal);
    }
    if (batch && !signal.aborted && (trackPicks || method === 'tarot' || method === 'lenormand')) changeMode('random');
  }, batch);

  const triggerDrawNext = (slot?: number) => drawInteractive(false, slot);
  const triggerDrawRemaining = () => drawInteractive(true);
  const triggerShuffleCards = () => shuffle(() => updateDrawnCards([]));

  const handleResetDrawn = () => {
    clearCardTimers();
    setPickedFanIndices([]);
    setShuffleSeed((s) => s + 1);
    updateDrawnCards([]);
  };

  const triggerDrawAllRandom = () => runDraw(async (signal) => {
    shuffledDeckRef.current = null;
    setPickedFanIndices([]);
    let acc: DrawnCardItem[] = [];
    for (let i = 0; i < currentSpread.cardCount; i += 1) {
      const slot = strategy.indexedRandomDraw ? (roundSize ? i % roundSize : i) : undefined;
      const next = await drawSingleNext(acc, signal, slot);
      if (signal.aborted || !next) return;
      acc = next;
    }
    if (strategy.tracksRandomPicks) changeMode('random');
    setDrawRevision((revision) => revision + 1);
    updateDrawnCards(acc);
  }, true);

  const hasCompleteSpread = drawn.length === currentSpread.cardCount;
  const nextPositionName = currentSpread.positions[drawn.length] ?? `第 ${drawn.length + 1} ${unitLabel}`;

  const livePayload = React.useMemo(
    () => (hasCompleteSpread ? buildPayload() : {}),
    [buildPayload, hasCompleteSpread],
  );

  const calc = useLiveDivinationCalc({
    method,
    enabled: hasCompleteSpread, preloadBoard: hasCompleteSpread && currentMode !== 'manual',
    payload: livePayload, question, promptTier, drawRevision,
    autoSaveMode: currentMode === 'manual' ? 'on-engage' : 'immediate',
  });

  return {
    strategy, currentSpreadId, currentMode, currentSpread, spreads, unitLabel, previewLimit,
    roundSize, backUrl, drawn, deckForManual, deckCount, hasCompleteSpread, nextPositionName,
    isBatchDrawing, isShufflingCards, pickedFanIndices, focusedFanIndex, setFocusedFanIndex,
    shuffleSeed, clearCardTimers, changeMode, changeSpread, updateDrawnCards, triggerDrawNext,
    triggerShuffleCards, triggerDrawRemaining, handleResetDrawn, triggerDrawAllRandom,
    calc, promptTier, setPromptTier,
  };
}
