export type CoinThrow = {
  coins: [2 | 3, 2 | 3, 2 | 3];
  total: 6 | 7 | 8 | 9;
};

export type DayangChangeStep = {
  step: 1 | 2 | 3;
  before: number;
  left: number;
  right: number;
  removed: number;
  after: number;
};

export type DayangLineResult = {
  value: 6 | 7 | 8 | 9;
  changes: DayangChangeStep[];
};

export function rollThreeCoins(source: () => number = Math.random): CoinThrow {
  const c1: 2 | 3 = source() < 0.5 ? 2 : 3;
  const c2: 2 | 3 = source() < 0.5 ? 2 : 3;
  const c3: 2 | 3 = source() < 0.5 ? 2 : 3;
  return {
    coins: [c1, c2, c3],
    total: (c1 + c2 + c3) as 6 | 7 | 8 | 9,
  };
}

/**
 * 传统大衍揲蓍法真实概率（6: 1/16, 7: 5/16, 8: 7/16, 9: 3/16）。
 */
export function rollYarrowSingleLine(source: () => number = Math.random): 6 | 7 | 8 | 9 {
  const r = source() * 16;
  if (r < 1) return 6;
  if (r < 6) return 7;
  if (r < 13) return 8;
  return 9;
}

/**
 * 严格按「分二、挂一、揲四、归奇」推演大衍 49 策三变过程，返回三变余数记录与最终成爻（6/7/8/9）。
 */
export function computeDayangThreeChanges(
  initialLeftSplit?: number,
  source: () => number = Math.random,
): DayangLineResult {
  let stalks = 49;
  const changes: DayangChangeStep[] = [];

  for (let i = 1 as 1 | 2 | 3; i <= 3; i = (i + 1) as 1 | 2 | 3) {
    const minLeft = i === 1 ? 6 : 3;
    const maxLeft = stalks - minLeft;
    const rawLeft =
      i === 1 && typeof initialLeftSplit === 'number' && Number.isFinite(initialLeftSplit)
        ? Math.round(initialLeftSplit)
        : minLeft + Math.floor(source() * Math.max(1, maxLeft - minLeft + 1));
    const left = Math.max(minLeft, Math.min(maxLeft, rawLeft));
    const right = stalks - left;

    // 挂一于右策
    const rightRemainBase = right - 1;
    const remLeft = left % 4 || 4;
    const remRight = rightRemainBase % 4 || 4;
    const removed = 1 + remLeft + remRight;
    const after = stalks - removed;

    changes.push({ step: i, before: stalks, left, right, removed, after });
    stalks = after;
  }

  const value = Math.max(6, Math.min(9, Math.round(stalks / 4))) as 6 | 7 | 8 | 9;
  return { value, changes };
}

export type ShengbeiFace = 'yang' | 'yin';
export type ShengbeiKind = 'sacred' | 'laugh' | 'yin';

export type ShengbeiResult = {
  kind: ShengbeiKind;
  short: string;
  label: string;
  desc: string;
  ok: boolean;
  pair: readonly [ShengbeiFace, ShengbeiFace];
};

function randomUnit(source?: () => number): number {
  if (source) return source();
  if (typeof globalThis.crypto?.getRandomValues === 'function') {
    const buf = new Uint32Array(1);
    globalThis.crypto.getRandomValues(buf);
    return buf[0]! / 0x100000000;
  }
  return Math.random();
}

/**
 * 模拟两枚圣杯独立抛掷（平=yang、凸=yin，各 50%）：
 * 一平一仰为圣杯（50%）、双平为笑杯（25%）、双凸为阴杯（25%）。
 */
export function rollShengbeiResult(source?: () => number): ShengbeiResult {
  const cupA: ShengbeiFace = randomUnit(source) < 0.5 ? 'yang' : 'yin';
  const cupB: ShengbeiFace = randomUnit(source) < 0.5 ? 'yang' : 'yin';
  if (cupA !== cupB) {
    return {
      kind: 'sacred',
      short: '圣杯',
      label: '圣杯 · 一平一仰',
      desc: '神明应允，签号确定',
      ok: true,
      pair: [cupA, cupB],
    };
  }
  if (cupA === 'yang') {
    return {
      kind: 'laugh',
      short: '笑杯',
      label: '笑杯 · 双平朝上',
      desc: '心意未明，可再掷或重摇',
      ok: false,
      pair: ['yang', 'yang'],
    };
  }
  return {
    kind: 'yin',
    short: '阴杯',
    label: '阴杯 · 双凸朝下',
    desc: '此签未契，请重摇签筒',
    ok: false,
    pair: ['yin', 'yin'],
  };
}
