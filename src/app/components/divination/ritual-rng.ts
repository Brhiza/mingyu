import { randomContext } from '../../../systems/random';
import { castThreeCoins, castYarrowLine, type CoinThrow } from '../../../systems/liuyao/cast';
import { recastStatus, rollPhysicalBei, type BeiFace as ShengbeiFace, type BeiKind as ShengbeiKind,
  type Recast as SanshanRecastItem } from '../../../systems/shared/shengbei';
export type { CoinThrow, ShengbeiFace, ShengbeiKind, SanshanRecastItem };

export type DayangChangeStep = {
  step: 1 | 2 | 3; before: number; left: number; right: number; removed: number; after: number;
};

export type DayangLineResult = {
  value: 6 | 7 | 8 | 9; changes: DayangChangeStep[]; splitSource: 'simulated' | 'mixed';
};

export function rollThreeCoins(source?: () => number): CoinThrow {
  return castThreeCoins(randomContext(source));
}

/**
 * 传统大衍揲蓍法真实概率（6: 1/16, 7: 5/16, 8: 7/16, 9: 3/16）。
 */
export function rollYarrowSingleLine(source?: () => number): 6 | 7 | 8 | 9 {
  const r = randomContext(source).sample() * 16;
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
  source?: () => number,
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

export type ShengbeiResult = {
  kind: ShengbeiKind; short: string; label: string; desc: string; ok: boolean;
  pair: readonly [ShengbeiFace, ShengbeiFace];
};

const CUP_READINGS = {
  sacred: { short: '圣杯', label: '圣杯 · 一平一仰', desc: '神明应允，签号确定', ok: true },
  laugh: { short: '笑杯', label: '笑杯 · 双平朝上', desc: '心意未明，可再掷或重摇', ok: false },
  yin: { short: '阴杯', label: '阴杯 · 双凸朝下', desc: '此签未契，请重摇签筒', ok: false },
} satisfies Record<ShengbeiKind, Omit<ShengbeiResult, 'kind' | 'pair'>>;

/** Two independent half-and-half rolls yield 50% 圣杯 and 25% each for 笑杯 and 阴杯. */
export function rollShengbeiResult(source?: () => number): ShengbeiResult {
  const { kind, pair } = rollPhysicalBei(randomContext(source));
  return { kind, ...CUP_READINGS[kind], pair };
}

export function getPendingSanshanRecastSlot(
  casts: readonly (ShengbeiKind | null)[],
  recasts: readonly SanshanRecastItem[],
): SanshanRecastItem['slot'] | null {
  return ([0, 1, 2, 3] as const).find((slot) => {
    if (casts[slot] !== 'laugh') return false;
    const throws = recasts.find((item) => item.slot === slot)?.throws;
    return recastStatus(throws) === 'pending';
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
