import { randomContext } from './systems/random';
import { resolveTarotReversalMode, TAROT_REVERSAL_RATES, type TarotReversalMode } from './systems/defaults';
import type { ThreeSpreadMode } from './systems/runes';
import type { ZiweiCardDeckScope, ZiweiCardThreeMode } from './systems/ziwei-cards';
import { YAPAI_ROUND_SIZE } from './systems/yapai-settings';
import type { YapaiSpread } from './systems/yapai';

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

/** 预先洗牌并在洗牌阶段锁定整副塔罗牌的正逆位，供交互式逐张抽牌直接按序或按位抽取。 */
export async function createShuffledTarotDeck(
  options?: { majorOnly?: boolean; reversalMode?: TarotReversalMode },
  source?: () => number,
): Promise<ShuffledTarotCard[]> {
  const reference = (await import('./systems/tarot-data.json')).default;
  const fullDeck = reference.cards.map((card) => ({ id: card.number, name: card.name }));
  const deck = options?.majorOnly ? fullDeck.filter((card) => card.id <= 22) : fullDeck;
  const random = randomContext(source);
  const reversalRate = TAROT_REVERSAL_RATES[resolveTarotReversalMode(options?.reversalMode)];
  const shuffled: ShuffledTarotCard[] = deck.map((card) => ({
    ...card,
    reversed: reversalRate > 0 ? random.sample() < reversalRate : false,
  }));
  for (let index = shuffled.length - 1; index > 0; index--) {
    const target = random.integer(index + 1);
    [shuffled[index], shuffled[target]] = [shuffled[target], shuffled[index]];
  }
  return shuffled;
}

/** 预先洗混整副雷诺曼牌（36 张），供交互式逐张抽牌与牌堆槽位一一对应。 */
export async function createShuffledLenormandDeck(
  source?: () => number,
): Promise<ShuffledLenormandCard[]> {
  const reference = (await import('./systems/lenormand-data.json')).default;
  const shuffled: ShuffledLenormandCard[] = reference.cards.map((card) => ({
    id: card.id,
    name: card.name,
  }));
  const random = randomContext(source);
  for (let index = shuffled.length - 1; index > 0; index--) {
    const target = random.integer(index + 1);
    [shuffled[index], shuffled[target]] = [shuffled[target], shuffled[index]];
  }
  return shuffled;
}

/** 预先洗混古弗萨克 24 枚卢恩符文，对称不可逆符文强制保持正向。 */
export async function createShuffledRunesDeck(
  options?: { allowReversed?: boolean },
  source?: () => number,
): Promise<ShuffledRuneCard[]> {
  const { ELDER_FUTHARK_RUNES } = await import('./systems/runes');
  const random = randomContext(source);
  const allowReversed = options?.allowReversed ?? true;
  const shuffled: ShuffledRuneCard[] = ELDER_FUTHARK_RUNES.map((rune) => ({
    id: rune.number,
    runeId: rune.id,
    name: rune.nameOldNorse,
    symbol: rune.symbol,
    reversible: rune.reversible,
    reversed: allowReversed && rune.reversible ? random.sample() < 0.5 : false,
  }));
  for (let index = shuffled.length - 1; index > 0; index--) {
    const target = random.integer(index + 1);
    [shuffled[index], shuffled[target]] = [shuffled[target], shuffled[index]];
  }
  return shuffled;
}

/** 预先洗混紫微牌（28 张或 14 主星），供交互式逐张抽牌与卡背对应。 */
export async function createShuffledZiweiCardsDeck(
  options?: { deckScope?: ZiweiCardDeckScope },
  source?: () => number,
): Promise<ShuffledZiweiCard[]> {
  const { ZIWEI_CARDS } = await import('./systems/ziwei-cards');
  const pool = options?.deckScope === 'major'
    ? ZIWEI_CARDS.filter((c) => c.group === 'major')
    : ZIWEI_CARDS;
  const shuffled: ShuffledZiweiCard[] = pool.map((c) => ({
    id: c.number,
    cardId: c.id,
    name: c.nameZh,
    element: c.element,
    groupZh: c.groupZh,
  }));
  const random = randomContext(source);
  for (let index = shuffled.length - 1; index > 0; index--) {
    const target = random.integer(index + 1);
    [shuffled[index], shuffled[target]] = [shuffled[target], shuffled[index]];
  }
  return shuffled;
}

/** 预先洗混清代传统 32 张牙牌，供交互式逐张抽牌与牌背对应。 */
export async function createShuffledYapaiDeck(
  source?: () => number,
): Promise<ShuffledYapaiTile[]> {
  const { YAPAI_TILES } = await import('./systems/yapai');
  const shuffled: ShuffledYapaiTile[] = YAPAI_TILES.map((t) => ({
    id: t.id,
    name: t.nameZh,
    topPip: t.topPip,
    bottomPip: t.bottomPip,
    category: t.category,
  }));
  const random = randomContext(source);
  for (let index = shuffled.length - 1; index > 0; index--) {
    const target = random.integer(index + 1);
    [shuffled[index], shuffled[target]] = [shuffled[target], shuffled[index]];
  }
  return shuffled;
}

/** Draw one new card locally; only the chosen cards are passed to calculation. */
export async function drawNext(
  method: Method,
  spreadId: string,
  chosen: readonly Chosen[],
  source?: () => number,
  options?: {
    majorOnly?: boolean;
    reversalMode?: TarotReversalMode;
    threeMode?: ThreeSpreadMode;
    ziweiThreeMode?: ZiweiCardThreeMode;
    ziweiDeckScope?: ZiweiCardDeckScope;
    allowReversed?: boolean;
    preShuffledDeck?: readonly (ShuffledTarotCard | ShuffledLenormandCard | ShuffledRuneCard | ShuffledZiweiCard | ShuffledYapaiTile)[];
    pickIndex?: number;
  },
) {
  if (method === 'ziwei-cards') {
    const { ZIWEI_CARDS, ZIWEI_CARD_SPREADS } = await import('./systems/ziwei-cards');
    if (!Object.hasOwn(ZIWEI_CARD_SPREADS, spreadId)) throw new Error('未知的牌阵。');
    const spreadCfg = ZIWEI_CARD_SPREADS[spreadId as keyof typeof ZIWEI_CARD_SPREADS];
    const slots = spreadCfg.slots(spreadId === 'three' ? (options?.ziweiThreeMode ?? 'time') : undefined);
    if (chosen.length >= slots.length) throw new Error('本次牌阵已经抽完。');
    const pool = (options?.ziweiDeckScope ?? 'full') === 'major'
      ? ZIWEI_CARDS.filter((c) => c.group === 'major')
      : ZIWEI_CARDS;
    const ids = new Set(chosen.map((card) => card.id));
    if (ids.size !== chosen.length || [...ids].some((id) => !pool.some((c) => c.number === id))) {
      throw new Error('已有选牌无效。');
    }
    if (options?.preShuffledDeck?.length) {
      const preDeck = options.preShuffledDeck as readonly ShuffledZiweiCard[];
      const indexedPick = typeof options.pickIndex === 'number' ? preDeck[options.pickIndex] : undefined;
      const picked = indexedPick && !ids.has(indexedPick.id) && pool.some((c) => c.number === indexedPick.id)
        ? indexedPick
        : preDeck.find((c) => !ids.has(c.id) && pool.some((p) => p.number === c.id));
      if (!picked) throw new Error('预洗牌堆已无可用牌面。');
      return {
        card: { id: picked.id, cardId: picked.cardId, name: picked.name, position: slots[chosen.length]!.name },
        total: slots.length,
        spreadName: spreadCfg.nameZh,
      };
    }
    const remaining = pool.filter((c) => !ids.has(c.number));
    const random = randomContext(source);
    const picked = remaining[random.integer(remaining.length)]!;
    return {
      card: { id: picked.number, cardId: picked.id, name: picked.nameZh, position: slots[chosen.length]!.name },
      total: slots.length,
      spreadName: spreadCfg.nameZh,
    };
  }

  if (method === 'yapai') {
    const { YAPAI_SPREADS, YAPAI_TILES } = await import('./systems/yapai');
    if (!Object.hasOwn(YAPAI_SPREADS, spreadId)) throw new Error('未知的牌阵。');
    const spreadCfg = YAPAI_SPREADS[spreadId as YapaiSpread];
    const slotLabels = spreadCfg.groups.flatMap((g) => g.indices.map((_, idx) => `${g.nameZh}${idx + 1}`));
    if (chosen.length >= spreadCfg.count) throw new Error('本次牌阵已经抽完。');
    const roundSize = spreadId === 'classical-full' ? YAPAI_ROUND_SIZE : spreadCfg.count;
    const ids = new Set<number>();
    for (const [index, { id }] of chosen.entries()) {
      if (index % roundSize === 0) ids.clear();
      if (ids.has(id) || !YAPAI_TILES.some((tile) => tile.id === id)) throw new Error('已有选牌无效。');
      ids.add(id);
    }
    if (chosen.length % roundSize === 0) ids.clear();
    if (options?.preShuffledDeck?.length) {
      const preDeck = options.preShuffledDeck as readonly ShuffledYapaiTile[];
      const indexedPick = typeof options.pickIndex === 'number' ? preDeck[options.pickIndex] : undefined;
      const picked = indexedPick && !ids.has(indexedPick.id)
        ? indexedPick
        : preDeck.find((t) => !ids.has(t.id));
      if (!picked) throw new Error('预洗牌堆已无可用牌面。');
      return {
        card: { id: picked.id, name: picked.name, position: slotLabels[chosen.length] ?? `第${chosen.length + 1}牌` },
        total: spreadCfg.count,
        spreadName: spreadCfg.nameZh,
      };
    }
    const remaining = YAPAI_TILES.filter((t) => !ids.has(t.id));
    const random = randomContext(source);
    const picked = remaining[random.integer(remaining.length)]!;
    return {
      card: { id: picked.id, name: picked.nameZh, position: slotLabels[chosen.length] ?? `第${chosen.length + 1}牌` },
      total: spreadCfg.count,
      spreadName: spreadCfg.nameZh,
    };
  }
  if (method === 'runes') {
    const { ELDER_FUTHARK_RUNES, RUNE_SPREADS } = await import('./systems/runes');
    if (!Object.hasOwn(RUNE_SPREADS, spreadId)) throw new Error('未知的牌阵。');
    const spreadCfg = RUNE_SPREADS[spreadId as keyof typeof RUNE_SPREADS];
    const slots = spreadCfg.slots(spreadId === 'three' ? (options?.threeMode ?? 'time') : undefined);
    if (chosen.length >= slots.length) throw new Error('本次牌阵已经抽完。');
    const ids = new Set(chosen.map((card) => card.id));
    const deck = ELDER_FUTHARK_RUNES.map((r) => ({
      id: r.number,
      runeId: r.id,
      name: r.nameOldNorse,
      symbol: r.symbol,
      reversible: r.reversible,
    }));
    if (ids.size !== chosen.length || [...ids].some((id) => !deck.some((card) => card.id === id))) {
      throw new Error('已有选牌无效。');
    }
    if (options?.preShuffledDeck?.length) {
      const preDeck = options.preShuffledDeck as readonly ShuffledRuneCard[];
      const indexedPick = typeof options.pickIndex === 'number' ? preDeck[options.pickIndex] : undefined;
      const picked =
        indexedPick && !ids.has(indexedPick.id)
          ? indexedPick
          : preDeck.find((card) => !ids.has(card.id));
      if (!picked) throw new Error('预洗牌堆已无可用牌面。');
      const next: Chosen = {
        id: picked.id,
        runeId: picked.runeId,
        name: picked.name,
        symbol: picked.symbol,
        reversible: picked.reversible,
        position: slots[chosen.length]!.name,
        reversed: picked.reversible ? Boolean(picked.reversed) : false,
      };
      return { card: next, total: slots.length, spreadName: spreadCfg.nameZh };
    }
    const remaining = deck.filter((card) => !ids.has(card.id));
    const random = randomContext(source);
    const card = remaining[random.integer(remaining.length)]!;
    const allowReversed = options?.allowReversed ?? true;
    const next: Chosen = {
      ...card,
      position: slots[chosen.length]!.name,
      reversed: allowReversed && card.reversible ? random.sample() < 0.5 : false,
    };
    return { card: next, total: slots.length, spreadName: spreadCfg.nameZh };
  }

  const reference = method === 'tarot'
    ? (await import('./systems/tarot-data.json')).default
    : (await import('./systems/lenormand-data.json')).default;
  const spreads = reference.spreads as Record<string, { name: string; positions: string[] }>;
  if (!Object.hasOwn(spreads, spreadId)) throw new Error('未知的牌阵。');
  const spread = spreads[spreadId];
  if (chosen.length >= spread.positions.length) throw new Error('本次牌阵已经抽完。');
  const ids = new Set(chosen.map((card) => card.id));
  const fullDeck = reference.cards.map((card) => ({ id: 'id' in card ? card.id : card.number, name: card.name }));
  const deck = method === 'tarot' && options?.majorOnly ? fullDeck.filter((card) => card.id <= 22) : fullDeck;
  if (ids.size !== chosen.length || [...ids].some((id) => !deck.some((card) => card.id === id))) throw new Error('已有选牌无效。');
  if (options?.preShuffledDeck?.length) {
    const deckIdSet = new Set(deck.map((d) => d.id));
    const indexedPick =
      typeof options.pickIndex === 'number' ? options.preShuffledDeck[options.pickIndex] : undefined;
    const picked =
      indexedPick && !ids.has(indexedPick.id) && deckIdSet.has(indexedPick.id)
        ? indexedPick
        : options.preShuffledDeck.find((card) => !ids.has(card.id) && deckIdSet.has(card.id));
    if (!picked) throw new Error('预洗牌堆已无可用牌面。');
    const next: Chosen = {
      id: picked.id,
      name: picked.name,
      position: spread.positions[chosen.length],
      ...(method === 'tarot'
        ? { reversed: Boolean((picked as ShuffledTarotCard).reversed) }
        : {}),
    };
    return { card: next, total: spread.positions.length, spreadName: spread.name };
  }
  const remaining = deck.filter((card) => !ids.has(card.id));
  const random = randomContext(source);
  const card = remaining[random.integer(remaining.length)];
  const reversalRate = TAROT_REVERSAL_RATES[resolveTarotReversalMode(options?.reversalMode)];
  const next: Chosen = {
    ...card,
    position: spread.positions[chosen.length],
    ...(method === 'tarot' ? { reversed: reversalRate > 0 ? random.sample() < reversalRate : false } : {}),
  };
  return { card: next, total: spread.positions.length, spreadName: spread.name };
}
