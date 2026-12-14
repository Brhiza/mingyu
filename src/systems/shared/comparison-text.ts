/** 保留最少必要位数，避免将阈值两侧或排序不同的值显示成相等。 */
export function comparisonText(value: number, digits: number, ...references: number[]): string {
  for (let n = digits; n <= 8; n++) {
    const text = value.toFixed(n);
    if (references.every(ref => ref === value || Number(ref.toFixed(n)) !== Number(text))) return text;
  }
  return String(value);
}
