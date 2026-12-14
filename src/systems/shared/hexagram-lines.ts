/** 爻序一律初到上。卦库按上卦、下卦存码，每个经卦内部仍由下到上。 */
export function toBottomUpLines(binarySymbol: string): string[] {
  return [3, 4, 5, 0, 1, 2].map(index => binarySymbol[index]);
}

export function fromBottomUpLines(lines: readonly (string | number)[]): string {
  return lines.slice(3, 6).join('') + lines.slice(0, 3).join('');
}

/** 下互取二三四，上互取三四五。由各起卦法选择用本卦还是变卦作底。 */
export function mutualLines<T>(lines: readonly T[]): T[] {
  return [...lines.slice(1, 4), ...lines.slice(2, 5)];
}

export function flipLine(lines: readonly number[], position: number): number[] {
  const changed = [...lines];
  changed[position - 1] = 1 - changed[position - 1];
  return changed;
}

export const isYangYao = (value?: number) => value === 7 || value === 9;
export const isMovingYao = (value?: number) => value === 6 || value === 9;
