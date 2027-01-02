import { randomContext } from './systems/random';
import { shuffleDeck } from './systems/shared/deck-shuffle';
import { LENORMAND_SPREAD_MAP } from './systems/lenormand-spreads-meta';
import { TAROT_SPREAD_MAP } from './systems/tarot-spreads-meta';
import { resolveTarotReversalMode, TAROT_REVERSAL_RATES, type TarotReversalMode } from './systems/defaults';
import type { ThreeSpreadMode } from './systems/runes';
import type { ZiweiCardDeckScope, ZiweiCardThreeMode } from './systems/ziwei-cards';
import { YAPAI_ROUND_SIZE } from './systems/yapai-settings';

type Method = 'tarot' | 'lenormand' | 'runes' | 'ziwei-cards' | 'yapai';
type Chosen = {
  id: number;
  name: string;
  position: string;
  reversed?: boolean;
  runeId?: string;
  cardId?: string;
  symbol?: string;
  reversible?: boolean;
};
export type ShuffledTarotCard = { id: number; name: string; reversed: boolean };
export type ShuffledLenormandCard = { id: number; name: string };
export type ShuffledRuneCard = {
  id: number;
  runeId: string;
  name: string;
  symbol: string;
  reversible: boolean;
  reversed: boolean;
};
export type ShuffledZiweiCard = {
  id: number;
  cardId: string;
  name: string;
  element: string;
  groupZh: string;
};
export type ShuffledYapaiTile = {
  id: number;
  name: string;
  topPip: number;
  bottomPip: number;
  category: 'wen' | 'wu';
};

type Random = ReturnType<typeof randomContext>;
type DeckCard = ShuffledTarotCard | ShuffledLenormandCard | ShuffledRuneCard | ShuffledZiweiCard | ShuffledYapaiTile;

const tarotReversalRate = (mode?: TarotReversalMode) => TAROT_REVERSAL_RATES[resolveTarotReversalMode(mode)];
const reversed = (random: Random, rate: number) => rate > 0 && random.sample() < rate;
const tarotCards = <T extends { id: number }>(cards: T[], majorOnly?: boolean) =>
  majorOnly ? cards.filter(({ id }) => id <= 22) : cards;
const runeCard = (rune: (typeof import('./systems/runes').ELDER_FUTHARK_RUNES)[number]) => ({
  id: rune.number, runeId: rune.id, name: rune.nameOldNorse, symbol: rune.symbol, reversible: rune.reversible,
});
const ziweiCards = (cards: typeof import('./systems/ziwei-cards').ZIWEI_CARDS, scope?: ZiweiCardDeckScope) =>
  (scope === 'major' ? cards.filter(({ group }) => group === 'major') : cards).map(({ number, id, nameZh, element, groupZh }) =>
    ({ id: number, cardId: id, name: nameZh, element, groupZh }));
const yapaiTiles = (tiles: typeof import('./systems/yapai').YAPAI_TILES) =>
  tiles.map(({ id, nameZh, topPip, bottomPip, category }) => ({ id, name: nameZh, topPip, bottomPip, category }));

export async function createShuffledTarotDeck(
  options?: { majorOnly?: boolean; reversalMode?: TarotReversalMode }, source?: () => number,
): Promise<ShuffledTarotCard[]> {
  const { cards } = (await import('./systems/tarot-data.json')).default;
  const random = randomContext(source);
  const rate = tarotReversalRate(options?.reversalMode);
  const deck = tarotCards(cards.map(({ number, name }) => ({ id: number, name })), options?.majorOnly);
  return shuffleDeck(deck.map((card) => ({ ...card, reversed: reversed(random, rate) })), random.integer);
}

export async function createShuffledLenormandDeck(source?: () => number): Promise<ShuffledLenormandCard[]> {
  const { cards } = (await import('./systems/lenormand-data.json')).default;
  return shuffleDeck(cards.map(({ id, name }) => ({ id, name })), randomContext(source).integer);
}

export async function createShuffledRunesDeck(
  options?: { allowReversed?: boolean }, source?: () => number,
): Promise<ShuffledRuneCard[]> {
  const { ELDER_FUTHARK_RUNES } = await import('./systems/runes');
  const random = randomContext(source);
  const cards = ELDER_FUTHARK_RUNES.map(runeCard);
  return shuffleDeck(cards.map((card) => ({
    ...card, reversed: reversed(random, (options?.allowReversed ?? true) && card.reversible ? 0.5 : 0),
  })), random.integer);
}

export async function createShuffledZiweiCardsDeck(
  options?: { deckScope?: ZiweiCardDeckScope }, source?: () => number,
): Promise<ShuffledZiweiCard[]> {
  const { ZIWEI_CARDS } = await import('./systems/ziwei-cards');
  return shuffleDeck(ziweiCards(ZIWEI_CARDS, options?.deckScope), randomContext(source).integer);
}

export async function createShuffledYapaiDeck(source?: () => number): Promise<ShuffledYapaiTile[]> {
  return shuffleDeck(yapaiTiles((await import('./systems/yapai')).YAPAI_TILES), randomContext(source).integer);
}

type DrawOptions = {
  majorOnly?: boolean;
  reversalMode?: TarotReversalMode;
  threeMode?: ThreeSpreadMode;
  ziweiThreeMode?: ZiweiCardThreeMode;
  ziweiDeckScope?: ZiweiCardDeckScope;
  allowReversed?: boolean;
  preShuffledDeck?: readonly DeckCard[];
  pickIndex?: number;
};

function spreadAt<T>(spreads: Record<string, T>, id: string): T {
  if (!Object.hasOwn(spreads, id)) throw new Error('未知的牌阵。');
  return spreads[id];
}

function chooseCard<T extends { id: number; name: string }>(
  deck: T[], chosen: readonly Chosen[], total: number, random: Random, options?: DrawOptions,
  roundSize = total, checkPreShuffledIds = true,
) {
  if (chosen.length >= total) throw new Error('本次牌阵已经抽完。');
  const deckIds = new Set(deck.map(({ id }) => id));
  const ids = new Set<number>();
  for (const [index, { id }] of chosen.entries()) {
    if (index % roundSize === 0) ids.clear();
    if (ids.has(id) || !deckIds.has(id)) throw new Error('已有选牌无效。');
    ids.add(id);
  }
  if (chosen.length % roundSize === 0) ids.clear();
  const preDeck = options?.preShuffledDeck;
  if (!preDeck?.length) {
    const remaining = deck.filter(({ id }) => !ids.has(id));
    if (!remaining.length) throw new Error('可用牌面不足。');
    return { card: remaining[random.integer(remaining.length)]!, preShuffled: false } as const;
  }
  const available = ({ id }: DeckCard) => !ids.has(id) && (!checkPreShuffledIds || deckIds.has(id));
  const indexed = typeof options?.pickIndex === 'number' ? preDeck[options.pickIndex] : undefined;
  const card = indexed && available(indexed) ? indexed : preDeck.find(available);
  if (!card) throw new Error('预洗牌堆已无可用牌面。');
  return { card: card as unknown as T, preShuffled: true } as const;
}

export async function drawNext(method: Method, spreadId: string, chosen: readonly Chosen[], source?: () => number, options?: DrawOptions) {
  const random = randomContext(source);
  const index = chosen.length;
  if (method === 'ziwei-cards') {
    const { ZIWEI_CARDS, ZIWEI_CARD_SPREADS } = await import('./systems/ziwei-cards');
    const spread = spreadAt(ZIWEI_CARD_SPREADS, spreadId);
    const slots = spread.slots(spreadId === 'three' ? options?.ziweiThreeMode ?? 'time' : undefined);
    const { card: { id, cardId, name } } = chooseCard(ziweiCards(ZIWEI_CARDS, options?.ziweiDeckScope), chosen, slots.length, random, options);
    return { card: { id, cardId, name, position: slots[index]!.name }, total: slots.length, spreadName: spread.nameZh };
  }
  if (method === 'yapai') {
    const { YAPAI_SPREADS, YAPAI_TILES } = await import('./systems/yapai');
    const spread = spreadAt(YAPAI_SPREADS, spreadId);
    const labels = spread.groups.flatMap(({ nameZh, indices }) => indices.map((_, slot) => `${nameZh}${slot + 1}`));
    const roundSize = spreadId === 'classical-full' ? YAPAI_ROUND_SIZE : spread.count;
    const { card: { id, name } } = chooseCard(yapaiTiles(YAPAI_TILES), chosen, spread.count, random, options, roundSize, false);
    return { card: { id, name, position: labels[index] ?? `第${index + 1}牌` }, total: spread.count, spreadName: spread.nameZh };
  }
  if (method === 'runes') {
    const { ELDER_FUTHARK_RUNES, RUNE_SPREADS } = await import('./systems/runes');
    const spread = spreadAt(RUNE_SPREADS, spreadId);
    const slots = spread.slots(spreadId === 'three' ? options?.threeMode ?? 'time' : undefined);
    const { card, preShuffled } = chooseCard(ELDER_FUTHARK_RUNES.map(runeCard), chosen, slots.length, random, options);
    const { id, runeId, name, symbol, reversible } = card;
    const rate = (options?.allowReversed ?? true) && reversible ? 0.5 : 0;
    const next: Chosen = { id, runeId, name, symbol, reversible, position: slots[index]!.name,
      reversed: preShuffled ? (rate > 0 ? Boolean((card as ShuffledRuneCard).reversed) : false) : reversed(random, rate) };
    return { card: next, total: slots.length, spreadName: spread.nameZh };
  }

  const tarot = method === 'tarot';
  const reference = tarot ? (await import('./systems/tarot-data.json')).default : (await import('./systems/lenormand-data.json')).default;
  const spread = spreadAt((tarot ? TAROT_SPREAD_MAP : LENORMAND_SPREAD_MAP) as Record<string, { name: string; positions: readonly string[] }>, spreadId);
  const deck = tarotCards(reference.cards.map((card) => ({ id: 'id' in card ? card.id : card.number, name: card.name })), tarot && options?.majorOnly);
  const { card, preShuffled } = chooseCard(deck, chosen, spread.positions.length, random, options);
  const next: Chosen = { id: card.id, name: card.name, position: spread.positions[index] };
  if (tarot) {
    const rate = tarotReversalRate(options?.reversalMode);
    next.reversed = preShuffled ? (rate > 0 ? Boolean((card as ShuffledTarotCard).reversed) : false) : reversed(random, rate);
  }
  return { card: next, total: spread.positions.length, spreadName: spread.name };
}
