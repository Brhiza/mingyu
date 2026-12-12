import type { Method } from '../../../../schemas/index';
import type { MethodCalculationMap, MethodDataMap } from '../../../../calculate';
import { unwrapBoardData, type BoardComponentProps } from './types';

export type MethodCalculation<M extends Method> = MethodCalculationMap[M];
export type MethodData<M extends Method> = MethodDataMap[M];

/**
 * 唯一静态类型收敛边界：在入口将运行时 unknown（兼容随机起卦包装与损坏快照）
 * 校验为非空对象并标注为 MethodData<M>，使看板内部享有完整编译器类型检查。
 */
export function readTypedBoardData<M extends Method>(
  props: Pick<BoardComponentProps, 'data' | 'result'>,
): MethodData<M> | undefined {
  const raw = props.data && typeof props.data === 'object' ? props.data : unwrapBoardData(props.result);
  return raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as MethodData<M>) : undefined;
}
