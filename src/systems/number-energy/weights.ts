const values = { 助益: 1, 守成: 0.2, 考验: -1.2 } as const;
const weights = {
  early: 1,
  late: 1.5,
  tail: 2.5,
  tailZeroPositive: 0.5,
  tailZeroNegative: 1.1,
  tailFive: 1.2,
  embeddedZeroPositive: 0.7,
  embeddedZeroNegative: 1,
  embeddedFive: 1.15,
} as const;

export type MagneticStarTier = 1 | 2 | 3 | 4;

export const MAGNETIC_TIER_LABELS: Readonly<Record<MagneticStarTier, string>> = {
  1: '一级(强)',
  2: '二级(中强)',
  3: '三级(中弱)',
  4: '四级(弱)',
};

/** 八星 64 对传统能量强弱四级只读参考表（不改动既有评分公式与 nature 权重）。 */
export const STAR_TIER_MAP: Readonly<Record<string, MagneticStarTier>> = {
  // 天医
  '13': 1, '31': 1, '68': 2, '86': 2, '49': 3, '94': 3, '27': 4, '72': 4,
  // 生气
  '14': 1, '41': 1, '67': 2, '76': 2, '39': 3, '93': 3, '28': 4, '82': 4,
  // 延年
  '19': 1, '91': 1, '78': 2, '87': 2, '34': 3, '43': 3, '26': 4, '62': 4,
  // 伏位
  '11': 1, '22': 1, '88': 2, '99': 2, '66': 3, '77': 3, '33': 4, '44': 4,
  // 绝命
  '12': 1, '21': 1, '69': 2, '96': 2, '48': 3, '84': 3, '37': 4, '73': 4,
  // 五鬼
  '18': 1, '81': 1, '79': 2, '97': 2, '36': 3, '63': 3, '24': 4, '42': 4,
  // 六煞
  '16': 1, '61': 1, '47': 2, '74': 2, '38': 3, '83': 3, '29': 4, '92': 4,
  // 祸害
  '17': 1, '71': 1, '89': 2, '98': 2, '46': 3, '64': 3, '23': 4, '32': 4,
};

export function lookupStarTier(pair: string): { tier: MagneticStarTier; tierLabel: string } | null {
  const tier = Object.hasOwn(STAR_TIER_MAP, pair) ? STAR_TIER_MAP[pair] : undefined;
  return tier ? { tier, tierLabel: MAGNETIC_TIER_LABELS[tier] } : null;
}

export interface MagneticScorePair {
  nature: keyof typeof values;
  modifiers?: readonly { digit: 0 | 5 }[];
}

export function magneticPositionScore(pairs: readonly MagneticScorePair[], tailDigit?: 0 | 5) {
  let sum = 0;
  let total = 0;
  pairs.forEach(({ nature, modifiers }, index) => {
    const isLast = index === pairs.length - 1;
    const base10 = Math.round((index >= pairs.length - 2 ? weights.tail
      : index >= Math.floor(pairs.length / 2) ? weights.late : weights.early) * 10);
    const hasEmbeddedZero = Boolean(modifiers?.some((m) => m.digit === 0));
    const hasEmbeddedFive = Boolean(modifiers?.some((m) => m.digit === 5));
    const val10 = Math.round(values[nature] * 10);
    const isPositive = val10 > 0;

    // 组内夹 5 与尾 5 仅放大有效权重（连续多个 5 不叠乘）；尾 0 仅调制星性强度而不缩减分母，
    // 防止单组 130 抵消系数或 13120 因凶星权重折半反而暴涨。
    const embeddedFive100 = hasEmbeddedFive ? Math.round(weights.embeddedFive * 100) : 100;
    const tailFive100 = isLast && tailDigit === 5 ? Math.round(weights.tailFive * 100) : 100;
    const embeddedZero10 = hasEmbeddedZero
      ? Math.round((isPositive ? weights.embeddedZeroPositive : weights.embeddedZeroNegative) * 10)
      : 10;
    const tailZero10 = isLast && tailDigit === 0
      ? Math.round((isPositive ? weights.tailZeroPositive : weights.tailZeroNegative) * 10)
      : 10;

    // weightScaled = 权重 × 100_000；valueScaled = 星性 × 1_000；全部在整数域精确四舍五入。
    const weightScaled = base10 * embeddedFive100 * tailFive100;
    const valueScaled = val10 * embeddedZero10 * tailZero10;
    sum += valueScaled * weightScaled;
    total += weightScaled;
  });
  if (total <= 0) return null;
  const num = sum + total * 1000;
  const den = total * 20;
  return Math.max(0, Math.min(100, Math.floor((2 * num + den) / (2 * den))));
}

export const magneticPositionRule =
  `位置分按助益 +${values.助益}、守成 +${values.守成}、考验 ${values.考验} 加权。前半段（组数向下取整）权重 ${weights.early}、其余 ${weights.late}，末两组优先取 ${weights.tail}。组内夹 0 时助益/守成强度乘 ${weights.embeddedZeroPositive}、考验维持 ${weights.embeddedZeroNegative}（不缩减分母）；夹 5 时该组权重乘 ${weights.embeddedFive}（连 5 不叠乘）。末位为 0 时尾组助益/守成强度乘 ${weights.tailZeroPositive}、考验负权乘 ${weights.tailZeroNegative}（维持分母，避免凶尾反升分）；末位为 5 时尾组权重乘 ${weights.tailFive}。加权均值乘 50 加 50，四舍五入并限于 0 至 100，仅作民俗规则参考。`;
