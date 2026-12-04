import { castYarrowLine } from '../../../systems/liuyao/cast';
export type CoinThrow = { coins: [2 | 3, 2 | 3, 2 | 3]; total: 6 | 7 | 8 | 9; };

export type DayangChangeStep = {
  step: 1 | 2 | 3; before: number; left: number; right: number; removed: number; after: number;
};

export type DayangLineResult = {
  value: 6 | 7 | 8 | 9; changes: DayangChangeStep[]; splitSource: 'simulated' | 'mixed';
};

export function rollThreeCoins(source: () => number = Math.random): CoinThrow {
  const c1: 2 | 3 = source() < 0.5 ? 2 : 3;
  const c2: 2 | 3 = source() < 0.5 ? 2 : 3;
  const c3: 2 | 3 = source() < 0.5 ? 2 : 3;
  return { coins: [c1, c2, c3], total: (c1 + c2 + c3) as 6 | 7 | 8 | 9 };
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
  const first = initialLeftSplit !== undefined && Number.isFinite(initialLeftSplit)
    ? [Math.max(6, Math.min(43, Math.round(initialLeftSplit)))] : [];
  const { value, changes } = castYarrowLine(first, source);
  return {
    value,
    changes: changes.map(({ initial, left, right, removed, remaining }, index) => ({
      step: (index + 1) as DayangChangeStep['step'], before: initial, left, right, removed, after: remaining,
    })),
    splitSource: first.length ? 'mixed' : 'simulated',
  };
}

export type ShengbeiFace = 'yang' | 'yin';
export type ShengbeiKind = 'sacred' | 'laugh' | 'yin';

export type ShengbeiResult = {
  kind: ShengbeiKind; short: string; label: string; desc: string; ok: boolean;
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

const CUP_READINGS = {
  sacred: { short: '圣杯', label: '圣杯 · 一平一仰', desc: '神明应允，签号确定', ok: true },
  laugh: { short: '笑杯', label: '笑杯 · 双平朝上', desc: '心意未明，可再掷或重摇', ok: false },
  yin: { short: '阴杯', label: '阴杯 · 双凸朝下', desc: '此签未契，请重摇签筒', ok: false },
} satisfies Record<ShengbeiKind, Omit<ShengbeiResult, 'kind' | 'pair'>>;

/** Two independent half-and-half rolls yield 50% 圣杯 and 25% each for 笑杯 and 阴杯. */
export function rollShengbeiResult(source?: () => number): ShengbeiResult {
  const face = () => randomUnit(source) < 0.5 ? 'yang' : 'yin';
  const first = face(), second = face();
  const kind = first !== second ? 'sacred' : first === 'yang' ? 'laugh' : 'yin';
  return { kind, ...CUP_READINGS[kind], pair: [first, second] };
}

export interface SanshanRecastItem {
  slot: 0 | 1 | 2 | 3; throws: ShengbeiKind[];
}

export function getPendingSanshanRecastSlot(
  casts: readonly (ShengbeiKind | null)[],
  recasts: readonly SanshanRecastItem[],
): SanshanRecastItem['slot'] | null {
  return ([0, 1, 2, 3] as const).find((slot) => {
    if (casts[slot] !== 'laugh') return false;
    const throws = recasts.find((item) => item.slot === slot)?.throws;
    return !throws?.length || (throws.at(-1) === 'laugh' && throws.length < 3);
  }) ?? null;
}

export function replaceSanshanRecasts(
  recasts: readonly SanshanRecastItem[],
  slot: SanshanRecastItem['slot'],
  throws: ShengbeiKind[],
): SanshanRecastItem[] {
  const updated = recasts.filter((item) => item.slot !== slot);
  if (throws.length) updated.push({ slot, throws });
  return updated.sort((a, b) => a.slot - b.slot);
}
