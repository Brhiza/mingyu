import { previewGeometry } from '../boards/cards/spread-geometry';
import type { ReactNode } from 'react';
import { cn } from '../../../lib/utils';
import type { DrawnCardItem } from './divination-shared';
import { CardBackTile } from './CardBackTile';
import type { CardDeck, CardDeckTheme, CardStudioMethod, Spread } from './card-draw-types';

type SpreadMode = 'covered' | 'interactive' | 'revealed';

export function CardSpreadSlots<Card extends { id: number }>({ deck, positions, cards, mode, backUrl, renderFace, caption, onReveal }: {
  deck: CardDeckTheme; positions: readonly string[]; cards: readonly Card[]; mode: SpreadMode;
  backUrl?: string;
  renderFace: (card: Card) => ReactNode;
  caption?: (card: Card) => ReactNode;
  onReveal?: () => void;
}) {
  const count = positions.length;
  const layout = previewGeometry(deck, count);
  const coveredRow = mode === 'covered' || (mode === 'revealed' && deck === 'oracle');
  const row = coveredRow ? 'tarot-preview-cards-row' : 'tarot-interactive-spread-row';
  return <div className={layout ? cn(row, 'grid w-full min-w-0 gap-2', layout.grid) : cn(row, 'grid w-full grid-cols-3 justify-center gap-2 min-[680px]:grid-cols-[repeat(auto-fit,minmax(88px,118px))] min-[680px]:gap-3',
    count === 1 && 'max-[680px]:grid-cols-[minmax(96px,120px)]',
    count <= 3 && 'min-[680px]:grid-cols-[repeat(auto-fit,minmax(104px,120px))] min-[680px]:gap-4')} data-count={count}>
    {positions.map((position, index) => {
      const card = cards[index];
      const active = mode === 'interactive' && index === cards.length;
      return <div key={`${index}:${card?.id ?? 'covered'}`} style={layout?.areas && { gridArea: layout.areas[index] }} className={cn('card-studio-slot flex min-w-0 flex-col items-center gap-1.5 [perspective:900px]', card && 'is-revealed')}>
        <small className="card-studio-slot-pos text-center text-[11px] font-semibold text-content-secondary">
          {index + 1}. {position}
        </small>
        {card ? <>
          <div className="card-studio-reveal-face flex w-full justify-center motion-safe:animate-[cardFlipReveal_0.34s_cubic-bezier(0.22,1,0.36,1)_both]">
            {renderFace(card)}
          </div>
          {caption && <div className="tarot-slot-drawn-caption text-center text-[11.5px] font-bold leading-tight text-foreground">{caption(card)}</div>}
        </> : <CardBackTile label={position} active={active} deckTheme={deck} backUrl={backUrl}
          onClick={active ? onReveal : undefined} />}
      </div>;
    })}
  </div>;
}

export function CardSpreadBoard({ method, spread, count, unit, backUrl, drawn, renderFace, mode, onReveal }: {
  method: CardStudioMethod; spread: Spread; count: number; unit: string; backUrl?: string;
  drawn: readonly DrawnCardItem[]; renderFace: CardDeck['renderFace']; mode: SpreadMode;
  onReveal?: () => void;
}) {
  const positions = Array.from({ length: count }, (_, index) =>
    spread.positions[index] ?? (mode === 'revealed' ? drawn[index]?.position : undefined) ??
    `第 ${index + 1} ${mode === 'covered' ? '牌位' : unit}`);
  return <CardSpreadSlots deck={method} positions={positions} cards={mode === 'covered' ? [] : drawn} mode={mode} backUrl={backUrl} renderFace={renderFace} onReveal={onReveal}
    caption={mode === 'interactive' ? ({ name, reversed, reversible }) =>
      name + (reversed === undefined ? '' : ` · ${reversible === false ? '正向' : reversed ? '逆位' : '正位'}`) : undefined} />;
}
