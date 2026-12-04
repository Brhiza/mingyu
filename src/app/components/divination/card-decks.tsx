import * as React from 'react';
import { LENORMAND_SPREAD_LIST } from '../../../systems/lenormand-spreads-meta';
import type { ThreeSpreadMode } from '../../../systems/runes';
import { TAROT_SPREAD_CATEGORIES, TAROT_SPREAD_LIST } from '../../../systems/tarot-spreads-meta';
import { YAPAI_ROUND_SIZE } from '../../../systems/yapai-settings';
import { createShuffledLenormandDeck, createShuffledRunesDeck, createShuffledTarotDeck, createShuffledYapaiDeck, createShuffledZiweiCardsDeck } from '../../../interactive';
import type { CardStudioMethod, DeckStrategy, Spread } from './card-draw-types';
import { TarotCardFace, LenormandCardFace, RuneCardFace, TraditionalCardFace } from './CardDeckArtwork';
import { applyManualRuneSelection } from './ManualCardSelector';

function slotSpreads<Id extends string>(
  configs: Record<Id, { nameZh: string; count: number; slots: (mode?: ThreeSpreadMode) => readonly { name: string }[] }>,
  threeMode?: ThreeSpreadMode,
): Spread[] {
  return (Object.keys(configs) as Id[]).map((id) => {
    const cfg = configs[id];
    return {
      id, name: cfg.nameZh, cardCount: cfg.count,
      positions: cfg.slots(id === 'three' ? threeMode : undefined).map(({ name }) => name),
    };
  });
}

const LazyZiweiCardFace = React.lazy(() =>
  import('../boards/cards/ZiweiCardsBoard').then(({ ZiweiCardFace }) => ({ default: ZiweiCardFace })),
);

const LazyYapaiTileFace = React.lazy(() =>
  import('../boards/cards/YapaiBoard').then(({ YapaiTileFace }) => ({ default: YapaiTileFace })),
);

export const cardDeckStrategies: Record<CardStudioMethod, DeckStrategy> = {
  tarot: {
    name: '塔罗',
    categories: TAROT_SPREAD_CATEGORIES,
    supportsReversal: true,
    async load() {
      const { default: data } = await import('../../../systems/tarot-data.json');
      const cards = data.cards.map((card, index) => ({ id: index + 1, name: card.name, major: index < 22 }));
      return {
        cards,
        spreads: () => TAROT_SPREAD_LIST,
        renderFace: (card) => {
          const index = Number.isInteger(card.id) && cards[card.id - 1] ? card.id - 1
            : Math.max(0, cards.findIndex(({ name }) => name === card.name.trim()));
          return <TarotCardFace card={card} index={index} />;
        },
      };
    },
    shuffle: createShuffledTarotDeck,
  },
  lenormand: {
    name: '雷诺曼',
    async load() {
      const { default: data } = await import('../../../systems/lenormand-data.json');
      const cards = data.cards.map(({ id, name }) => ({ id, name }));
      return {
        cards,
        spreads: () => LENORMAND_SPREAD_LIST,
        renderFace: (card) => {
          const assetId = Number.isInteger(card.id) && cards[card.id - 1] ? card.id
            : cards.find(({ name }) => name === card.name.trim())?.id ?? 1;
          return <LenormandCardFace card={card} assetId={assetId} />;
        },
      };
    },
    shuffle: () => createShuffledLenormandDeck(),
  },
  runes: {
    name: '卢恩',
    unit: '枚',
    manualPreviewLimit: 9,
    supportsReversal: true,
    tracksRandomPicks: true,
    canReverse: (card) => card.reversible !== false,
    manualPick: applyManualRuneSelection,
    async load() {
      const { ELDER_FUTHARK_RUNES, RUNE_MAP, RUNE_SPREADS } = await import('../../../systems/runes');
      return {
        cards: ELDER_FUTHARK_RUNES.map((rune) => ({
          id: rune.number, runeId: rune.id, rawName: rune.nameOldNorse,
          name: `${rune.symbol} ${rune.nameOldNorse} · ${rune.nameZh.split('（')[0]}`,
          symbol: rune.symbol, reversible: rune.reversible,
        })),
        spreads: (mode) => slotSpreads(RUNE_SPREADS, mode),
        renderFace: (card) => {
          const def = ELDER_FUTHARK_RUNES[card.id - 1];
          const id = card.runeId ?? def?.id;
          const name = card.name.trim().toLowerCase();
          const art = (id ? RUNE_MAP.get(id.trim().toLowerCase()) : undefined) ?? def
            ?? ELDER_FUTHARK_RUNES.find((rune) => [rune.nameOldNorse.toLowerCase(), rune.nameZh.toLowerCase(), rune.id].includes(name));
          return <RuneCardFace card={card} def={def} art={art} />;
        },
      };
    },
    shuffle: createShuffledRunesDeck,
  },
  'ziwei-cards': {
    name: '紫微牌',
    tracksRandomPicks: true,
    indexedRandomDraw: true,
    uniqueManualCards: true,
    async load() {
      const { ZIWEI_CARDS, ZIWEI_CARD_SPREADS } = await import('../../../systems/ziwei-cards');
      return {
        cards: ZIWEI_CARDS.map((card) => ({
          id: card.number, cardId: card.id, name: card.nameZh, major: card.group === 'major',
        })),
        spreads: (mode) => slotSpreads(ZIWEI_CARD_SPREADS, mode),
        renderFace: (card) => {
          const star = ZIWEI_CARDS.find((item) => card.cardId ? item.id === card.cardId : item.number === card.id);
          return star ? <TraditionalCardFace key={star.id} name={card.name} width="116px">
            <LazyZiweiCardFace star={star} size="sm" />
          </TraditionalCardFace> : null;
        },
      };
    },
    shuffle: ({ ziweiDeckScope }) => createShuffledZiweiCardsDeck({ deckScope: ziweiDeckScope }),
  },
  yapai: {
    name: '牙牌神数',
    previewLimit: 9,
    tracksRandomPicks: true,
    indexedRandomDraw: true,
    uniqueManualCards: true,
    hideBanner: true,
    roundSize: (spread) => spread === 'classical-full' ? YAPAI_ROUND_SIZE : undefined,
    spreadCountLabel: (spread) => spread.id === 'classical-full' ? '32 牌 × 3 轮' : `${spread.cardCount} 牌`,
    async load() {
      const { YAPAI_SPREADS, YAPAI_TILES } = await import('../../../systems/yapai');
      const spreads = Object.entries(YAPAI_SPREADS).map(([id, cfg]) => ({
        id, name: cfg.nameZh, cardCount: cfg.count,
        positions: cfg.groups.flatMap((group) => group.indices.map((_, index) => `${group.nameZh}${index + 1}`)),
      }));
      return {
        cards: YAPAI_TILES.map((tile) => ({ id: tile.id, name: tile.nameZh })),
        spreads: () => spreads,
        renderFace: (card) => {
          const tile = YAPAI_TILES.find((item) => item.id === card.id);
          return tile ? <TraditionalCardFace key={tile.id} name={card.name} width="3.625rem"
            doubleSix={tile.topPip === 6 && tile.bottomPip === 6}>
            <LazyYapaiTileFace tile={tile} size="md" />
          </TraditionalCardFace> : null;
        },
      };
    },
    shuffle: () => createShuffledYapaiDeck(),
  },
};

export function createCardDeckLoader<T>(load: (method: CardStudioMethod) => Promise<T>) {
  const pending = new Map<CardStudioMethod, Promise<T>>();
  return (method: CardStudioMethod) => {
    const existing = pending.get(method);
    if (existing) return existing;
    const next = load(method).catch((error) => {
      pending.delete(method);
      throw error;
    });
    pending.set(method, next);
    return next;
  };
}

export const loadCardStudioDeck = createCardDeckLoader((method) => cardDeckStrategies[method].load());
