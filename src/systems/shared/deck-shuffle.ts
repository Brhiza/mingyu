export const suppliedCardDrawMethods = {
  interactive: '用户逐张抽取牌面',
  manual: '用户按牌位手工录入',
  random: '界面随机抽取牌面',
} as const;

/** Shuffle an owned deck from the end so the random draws keep their original order. */
export function shuffleDeck<T>(deck: T[], randomIndex: (max: number) => number): T[] {
  for (let index = deck.length - 1; index > 0; index--) {
    const target = randomIndex(index + 1);
    [deck[index], deck[target]] = [deck[target], deck[index]];
  }
  return deck;
}

/** Use the forward partial Fisher–Yates algorithm for draws that only shuffle the selected prefix. */
export function drawWithoutReplacement<T>(deck: T[], count: number, randomIndex: (max: number) => number): T[] {
  for (let index = 0; index < count; index++) {
    const target = index + randomIndex(deck.length - index);
    [deck[index], deck[target]] = [deck[target], deck[index]];
  }
  return deck.slice(0, count);
}
