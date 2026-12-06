/** 使用无符号 32 位乘法（Math.imul）计算标准 FNV-1a 哈希，避免 53 位浮点乘法溢出。 */
export function fnv1a32(text: string): number {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    hash = Math.imul(hash ^ text.charCodeAt(i), 16777619);
  }
  return hash >>> 0;
}
