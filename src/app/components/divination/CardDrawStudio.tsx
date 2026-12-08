import { CardTablePreview, CardTableResult, CardResultHeader, CardStudioToolbar } from './CardStudioChrome';
import { LiveStudioDock, StudioBoardHost, StudioError } from './LiveStudioResult';
import * as React from 'react';
import { CardSpreadBoard } from './CardSpreadBoard';
import { ManualCardSelector } from './ManualCardSelector';
import { loadCardStudioDeck } from './card-decks';
import { useCardDrawEngine } from './useCardDrawEngine';
import type { CardDeck, CardDrawStudioProps, Spread } from './card-draw-types';
import { cardTableSurfaceClass } from './studio-classes';

const cardTableAppClass = `card-table-app grid grid-cols-[minmax(0,_1fr)] gap-3 w-full min-w-0 max-w-full`;

export { CardBackTile } from './CardBackTile';
export { ScrollableCardDeckPanel } from './CardDeckFan';
export { CardStageBanner } from './CardDeckArtwork';
export { applyManualRuneSelection } from './ManualCardSelector';
export { createCardDeckLoader, loadCardStudioDeck } from './card-decks';
export { waitForCardBatch } from './useCardDrawEngine';

function CardDeckSkeleton() {
  return <div className={cardTableSurfaceClass} role="status" aria-busy="true" aria-label="正在加载牌组">
    <div className="flex items-center justify-center gap-3 py-3">
      <div className="ws-skeleton-block h-32 w-22 rounded-xl" />
      <div className="ws-skeleton-block h-36 w-24 rounded-xl" />
      <div className="ws-skeleton-block h-32 w-22 rounded-xl" />
    </div>
    <div className="ws-skeleton-block h-10 w-44 rounded-[10px]" />
  </div>;
}

export function CardDrawStudio(props: CardDrawStudioProps) {
  // Key the loading and drawing lifecycle together so switching decks cancels an old draw.
  return <CardDeckLoader key={props.method} {...props} />;
}

function CardDeckLoader(props: CardDrawStudioProps) {
  const [deck, setDeck] = React.useState<CardDeck | null>(null);
  const [failed, setFailed] = React.useState(false);
  const [attempt, setAttempt] = React.useState(0);
  React.useEffect(() => {
    let current = true;
    void loadCardStudioDeck(props.method).then(
      (value) => { if (current) setDeck(value); },
      () => { if (current) setFailed(true); },
    );
    return () => { current = false; };
  }, [attempt, props.method]);

  if (deck) return <LoadedCardDrawStudio {...props} deck={deck} />;
  return <div className={cardTableAppClass} data-card-studio-method={props.method}>
    {failed ? <StudioError error="牌组加载失败" retry={() => {
      setFailed(false);
      setAttempt((count) => count + 1);
    }} /> : <CardDeckSkeleton />}
  </div>;
}

function LoadedCardDrawStudio(props: CardDrawStudioProps & { deck: CardDeck }) {
  const { method, deck, showSubmitButton = false, question = '', onChangeQuestion } = props;
  const { strategy, currentSpreadId, currentMode, currentSpread, spreads, unitLabel, previewLimit,
    roundSize, backUrl, drawn, deckForManual, deckCount, hasCompleteSpread, nextPositionName,
    isBatchDrawing, isShufflingCards, pickedFanIndices, focusedFanIndex, setFocusedFanIndex, shuffleSeed, clearCardTimers, changeMode, changeSpread, updateDrawnCards, triggerDrawNext,
    triggerShuffleCards, triggerDrawRemaining, handleResetDrawn, triggerDrawAllRandom, calc, promptTier, setPromptTier,
  } = useCardDrawEngine(props);
  const renderCardFace = deck.renderFace;
  const previewCount = Math.min(currentSpread.cardCount, previewLimit);
  const spreadOption = (spread: Spread) => <option key={spread.id} value={spread.id}>
    {`${spread.name}（${strategy.spreadCountLabel?.(spread) ?? `${spread.cardCount} ${unitLabel}`}）`}
  </option>;
  const previewProps = { method, spread: currentSpread, count: previewCount, unit: unitLabel, backUrl, drawn, renderFace: renderCardFace };

  const resetDraw = () => {
    clearCardTimers();
    updateDrawnCards([]);
  };
  const configToolbar = (
    <CardStudioToolbar mode={currentMode} spreadId={currentSpreadId} spreadName={currentSpread.name}
      spreadLabel={`选择${strategy.name}牌阵`}
      onChangeMode={(next) => {
        resetDraw();
        changeMode(next);
      }}
      onChangeSpread={(next) => {
        resetDraw();
        changeSpread(next);
      }} controls={(className) => props.renderControls?.(resetDraw, className)}>
      {strategy.categories ? strategy.categories.map((category) => <optgroup key={category.id} label={category.label}>
        {category.spreadIds.map((id) => {
          const spread = spreads.find((item) => item.id === id);
          return spread ? spreadOption(spread) : null;
        })}
      </optgroup>) : spreads.map(spreadOption)}
    </CardStudioToolbar>
  );

  return <div className={`${cardTableAppClass}${hasCompleteSpread ? ' is-revealed' : ''}`} data-card-studio-method={method}>
    {configToolbar}
    {hasCompleteSpread && <CardTableResult dock={<LiveStudioDock calc={calc} method={method} question={question}
      onChangeQuestion={onChangeQuestion} promptTier={promptTier} onChangePromptTier={setPromptTier}
      showArchiveSubmit={showSubmitButton} />}>
      {currentMode === 'manual' ? <ManualCardSelector drawn={drawn} spread={currentSpread} deck={deckForManual}
        strategy={strategy} roundSize={roundSize} renderFace={renderCardFace} onChange={updateDrawnCards} /> :
        <div className={`${cardTableSurfaceClass} is-revealed is-board-hosted`}>
          <CardResultHeader name={currentSpread.name} count={drawn.length} unit={unitLabel}
            action={currentMode === 'random' ? (isBatchDrawing ? '抽牌中…' : '重抽一组') : '重新洗牌'}
            disabled={currentMode === 'random' && isBatchDrawing}
            onAction={currentMode === 'random' ? triggerDrawAllRandom : handleResetDrawn} />
          <StudioError error={calc.error} retry={calc.retry} />
          <div className={`card-table-board-stage relative min-w-0 ${calc.loading ? 'is-loading' : ''}`}>
            {calc.loading && !calc.result && <CardSpreadBoard {...previewProps} mode="revealed" />}
            <StudioBoardHost method={method} result={calc.result} />
          </div>
        </div>}
    </CardTableResult>}
    {!hasCompleteSpread && (currentMode === 'manual' ? <CardDeckSkeleton /> :
      <CardTablePreview mode={currentMode} count={currentSpread.cardCount} previewCount={previewLimit} drawn={drawn.length} unit={unitLabel} focus={focusedFanIndex} banner={!strategy.hideBanner}
        fill={triggerDrawRemaining} reset={handleResetDrawn} random={triggerDrawAllRandom} fan={{
          fanCount: deckCount, pickedIndices: pickedFanIndices, isShuffling: isShufflingCards, isBusy: isBatchDrawing,
          shuffleSeed, nextPositionName, deckTheme: method, backUrl, onPickCard: triggerDrawNext,
          onShuffle: triggerShuffleCards, onActiveIndexChange: setFocusedFanIndex,
        }}>
        {(mode, onReveal) => <CardSpreadBoard {...previewProps} mode={mode} onReveal={onReveal} />}
      </CardTablePreview>)}
  </div>;
}
