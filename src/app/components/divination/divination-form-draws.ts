import { nowWholeSecondIso } from '../../../core/whole-second-iso';
import type { RuneSpreadType, ThreeSpreadMode } from '../../../systems/runes-meta';
import type { DrawMode } from './card-draw-types';
import { ZIWEI_CARD_SPREADS, type ZiweiCardSpread } from '../../../systems/ziwei-cards-meta';
import { YAPAI_SPREADS, type YapaiSpread } from '../../../systems/yapai-meta';
import { getRunesSpreadList, LENORMAND_SPREAD_LIST, TAROT_SPREAD_LIST, type DrawnCardItem } from './divination-catalog';

export const selectSpread = <Spread extends { id: string }>(spreads: readonly Spread[], id: string) =>
  spreads.find((spread) => spread.id === id) ?? spreads[1]!;

export const runesSpreadInfo = (spread: RuneSpreadType, mode: ThreeSpreadMode) =>
  selectSpread(getRunesSpreadList(mode), spread);
const completeDrawAt = (complete: boolean) => complete ? nowWholeSecondIso() : undefined;
const spreadDrawTime = (spreads: readonly { id: string; cardCount: number }[]) =>
  (id: string, cards: readonly DrawnCardItem[]) => completeDrawAt(cards.length === selectSpread(spreads, id).cardCount);
export const tarotDrawTime = spreadDrawTime(TAROT_SPREAD_LIST);
export const lenormandDrawTime = spreadDrawTime(LENORMAND_SPREAD_LIST);
export const nonemptyId = (id: unknown) => typeof id === 'string' && id.length > 0;
export const hasCompleteZiweiCardsDraw = (spread: ZiweiCardSpread, cards: readonly DrawnCardItem[]) =>
  cards.length === ZIWEI_CARD_SPREADS[spread].count && cards.every(({ cardId }) => nonemptyId(cardId));

export function createRunesDraw(spread: RuneSpreadType, threeMode: ThreeSpreadMode, cards: DrawnCardItem[]) {
  const complete = cards.length === runesSpreadInfo(spread, threeMode).cardCount &&
    cards.every(({ runeId }) => nonemptyId(runeId));
  return { runesDrawnCards: cards, runesDrawnAt: completeDrawAt(complete) };
}

export function createZiweiCardsDraw(spread: ZiweiCardSpread, cards: DrawnCardItem[]) {
  return { ziweiCardsDrawnCards: cards, ziweiCardsDrawnAt: completeDrawAt(hasCompleteZiweiCardsDraw(spread, cards)) };
}

export function createYapaiDraw(spread: YapaiSpread, cards: DrawnCardItem[]) {
  const complete = cards.length === YAPAI_SPREADS[spread].count &&
    cards.every(({ id }) => Number.isInteger(id) && id >= 1 && id <= 32);
  return { yapaiDrawnCards: cards, yapaiDrawnAt: completeDrawAt(complete) };
}

export const drawSelection = (complete: boolean, selectionMode: DrawMode, key: string, items: () => unknown[]) =>
  complete ? { [key]: items(), selectionMode } : {};

export const requiredDraw = (
  mode: DrawMode, done: readonly DrawnCardItem[], count: number, ending = '张牌后，再点击「开始占卜」。',
) => mode === 'manual' && done.length !== count ? `请先手工录入全部 ${count} ${ending}`
  : mode === 'interactive' && done.length !== count ? `请先抽取全部 ${count} ${ending}` : null;
