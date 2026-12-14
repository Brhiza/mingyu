const values = { 助益: 1, 守成: 0.2, 考验: -1.2 } as const;
const weights = { early: 1, late: 1.5, tail: 2.5, zero: 0.5, five: 1.2 } as const;

export function magneticPositionScore(pairs: readonly { nature: keyof typeof values }[], tailDigit?: 0 | 5) {
  let sum = 0;
  let total = 0;
  pairs.forEach(({ nature }, index) => {
    const base = index >= pairs.length - 2 ? weights.tail
      : index >= Math.floor(pairs.length / 2) ? weights.late : weights.early;
    const factor = index < pairs.length - 1 ? 1 : tailDigit === 0 ? weights.zero : tailDigit === 5 ? weights.five : 1;
    // 一位小数的权重和尾数系数按百分位转整数，星性按十分位。
    // 先在整数域合并 +50，再四舍五入，避免 22.5 被误算成 22.499999…。
    const weight = Math.round(base * 10) * Math.round(factor * 10);
    sum += Math.round(values[nature] * 10) * weight;
    total += weight;
  });
  return total > 0 ? Math.max(0, Math.min(100, Math.round((sum * 5 + total * 50) / total))) : null;
}

export const magneticPositionRule =
  `位置分按助益 +${values.助益}、守成 +${values.守成}、考验 ${values.考验} 加权。前半段（组数向下取整）权重 ${weights.early}、其余 ${weights.late}，末两组优先取 ${weights.tail}。末位为 0 或 5 时尾组权重再乘 ${weights.zero} 或 ${weights.five}。加权均值乘 50 加 50，四舍五入并限于 0 至 100，仅作民俗规则参考。`;
