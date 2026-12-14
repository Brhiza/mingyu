import { previewGeometry } from '../boards/cards/spread-geometry';
import * as React from 'react';
import { LabeledSelect, type DrawnCardItem } from './divination-shared';
import type { CardDeck, CardStudioMethod, DeckSettings, DeckStrategy, ManualCard, Spread } from './card-draw-types';
import { cardTableSurfaceClass } from './studio-classes';

export function applyManualRuneSelection(
  drawn: readonly DrawnCardItem[],
  slotIndex: number,
  picked: {
    id: number; name: string; rawName?: string; runeId?: string; symbol?: string; reversible?: boolean;
  },
): DrawnCardItem[] {
  const next = [...drawn];
  const prevAtI = next[slotIndex]!;
  const dupIdx = next.findIndex((c, idx) => idx !== slotIndex && c.id === picked.id);
  const swappedFrom = dupIdx >= 0 ? next[dupIdx]! : undefined;
  if (dupIdx >= 0) {
    next[dupIdx] = {
      ...next[dupIdx]!,
      id: prevAtI.id,
      name: prevAtI.name,
      runeId: prevAtI.runeId,
      symbol: prevAtI.symbol,
      reversible: prevAtI.reversible,
      reversed: prevAtI.reversible === false ? false : prevAtI.reversed,
    };
  }
  next[slotIndex] = {
    ...prevAtI,
    id: picked.id,
    name: picked.rawName ?? picked.name,
    runeId: picked.runeId,
    symbol: picked.symbol,
    reversible: picked.reversible,
    reversed: picked.reversible === false
      ? false
      : swappedFrom
        ? Boolean(swappedFrom.reversed)
        : Boolean(prevAtI.reversed),
  };
  return next;
}

export function replaceManualCard(
  drawn: readonly DrawnCardItem[],
  index: number,
  picked: ManualCard,
  roundSize?: number,
): DrawnCardItem[] {
  const next = [...drawn];
  const previous = next[index]!;
  if (!roundSize) {
    const swap = drawn.findIndex((card, slot) => slot !== index && card.id === picked.id);
    if (swap >= 0) {
      next[swap] = { ...previous, position: drawn[swap].position };
      next[index] = { ...drawn[swap], position: previous.position };
      return next;
    }
  } else {
    const first = Math.floor(index / roundSize) * roundSize;
    const swap = next.findIndex((card, slot) => slot >= first && slot < first + roundSize && card.id === picked.id);
    if (swap >= 0) next[swap] = { ...next[swap]!, id: previous.id, name: previous.name };
  }
  next[index] = { ...previous, id: picked.id, name: picked.name, ...(picked.cardId ? { cardId: picked.cardId } : {}) };
  return next;
}

export function ManualCardSelector({ method, drawn, spread, deck, strategy, roundSize, renderFace, onChange }: {
  method: CardStudioMethod; drawn: DrawnCardItem[]; spread: Spread; deck: readonly ManualCard[]; strategy: DeckStrategy;
  roundSize?: number; renderFace: CardDeck['renderFace']; onChange: DeckSettings['updateDrawnCards'];
}) {
  const changeCard = strategy.manualPick ?? replaceManualCard;
  const preview = drawn.slice(0, strategy.manualPreviewLimit ?? strategy.previewLimit ?? 6);
  const layout = previewGeometry(method, spread.cardCount);
  const grid = layout?.grid ?? 'grid-cols-[repeat(auto-fit,_minmax(88px,_118px))] justify-center max-[680px]:grid-cols-3';
  return <div className={cardTableSurfaceClass}>
    <div className="workspace-ui-form-body card-studio-manual-wrap w-[min(100%,_640px)]">
      <div className={`tarot-manual-preview-row grid w-full min-w-0 gap-3 max-[680px]:gap-2 ${grid}`} data-count={drawn.length}>
        {preview.map((card, index) => <div key={index} className="grid min-w-0 justify-items-center gap-1"
          style={layout?.areas && { gridArea: layout.areas[index] }}>
          {layout && <span className="text-center text-xs">{index + 1}. {spread.positions[index]}</span>}
          {renderFace(card)}
        </div>)}
      </div>
      {preview.length < drawn.length && <span className="text-xs">图示前{preview.length}张，共{drawn.length}张，按下列全部牌位排盘。</span>}
      {drawn.length > 1 && !strategy.uniqueManualCards && <span className="text-xs">选到已在阵内的牌时，两处自动互换，牌位不变。</span>}
      {drawn.slice(0, spread.cardCount).map((item, index) => {
        const position = spread.positions[index] ?? `第 ${index + 1} ${strategy.unit ?? '张'}`;
        const reversible = strategy.canReverse?.(item) ?? true;
        const exclude = strategy.uniqueManualCards && !roundSize
          ? new Set(drawn.filter((_, slot) => slot !== index).map(({ id }) => id))
          : undefined;
        const available = deck.filter(({ id }) => !exclude?.has(id));
        return <div key={index} className={strategy.supportsReversal ? 'grid min-w-0 grid-cols-[minmax(0,1fr)_auto] gap-2.5 max-[420px]:grid-cols-1' : 'workspace-ui-form-row'}>
          <LabeledSelect label={`${index + 1}. ${position}`}
            options={available.map(({ id, name }) => ({ value: String(id), label: `${id}. ${name}` }))}
            value={String(item.id)}
            onChange={(value) => {
              const picked = available.find(({ id }) => id === Number(value));
              if (picked) onChange(changeCard(drawn, index, picked, roundSize));
            }} />
          {strategy.supportsReversal ? <LabeledSelect label="正逆位"
            options={reversible ? [{ value: 'false', label: '正位' }, { value: 'true', label: '逆位' }] : [{ value: 'false', label: '对称正向（无逆位）' }]}
            value={String(reversible && Boolean(item.reversed))}
            onChange={(value) => {
              if (!reversible) return;
              const next = [...drawn];
              next[index] = { ...item, reversed: value === 'true' };
              onChange(next);
            }} /> : null}
        </div>;
      })}
    </div>
  </div>;
}
