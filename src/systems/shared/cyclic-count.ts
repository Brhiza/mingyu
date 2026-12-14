import { mod } from './declarative';

/** 术数的整数循环取余。大整数只在取余后转为小数值，避免先转换丢失个位。 */
export function countRemainder(count: number | bigint, cycle: number): number {
  return mod(typeof count === 'bigint' ? Number(count % BigInt(cycle)) : count, cycle);
}

/** 以一为首位，整除时取末位。 */
export function positiveOneBased(count: number | bigint, cycle: number): number {
  const remainder = countRemainder(count, cycle);
  return remainder === 0 ? cycle : remainder;
}
