import { KE_MAP, SHENG_MAP, SIXTY_CYCLE as cycle, WUXING, type Wuxing } from '../ganzhi-foundation';

export const SIXTY_CYCLE = [...cycle];
export function assertValidGanZhi(value: unknown, label = '干支'): asserts value is string {
  if (typeof value !== 'string' || !SIXTY_CYCLE.includes(value)) throw new Error(`${label}组合无效：${String(value)}`);
}
const order = WUXING.join('');
export function isSheng(source: string, target: string) {
  return order.includes(source) && order.includes(target) && SHENG_MAP[order[order.indexOf(source)] as Wuxing] === target;
}
export function isKe(source: string, target: string) {
  return order.includes(source) && order.includes(target) && KE_MAP[order[order.indexOf(source)] as Wuxing] === target;
}
