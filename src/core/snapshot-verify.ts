import { DomainError } from './domain-error-base';
import { sameJsonValue } from './json-value';

/** 八紫合参与命录完整盘的浮点容差。d2 摘要仍须逐字节相同。 */
export const REBUILD_DATA_TOLERANCE = 1e-9;

export function snapshotTampered(message: string, path = 'result.data', cause?: unknown): DomainError {
  return new DomainError('REPROMPT_SNAPSHOT_TAMPERED', message, {
    path,
    ...(cause !== undefined ? { cause } : {}),
  });
}

/** 原盘时刻由结果信封保存。不能用追问时刻或本机当前时间补算原盘。 */
export function savedSnapshotClock(currentTime: string | undefined, path = 'result.currentTime'): string {
  if (typeof currentTime !== 'string' || !Number.isFinite(Date.parse(currentTime))) {
    throw snapshotTampered('原盘参考时刻缺失或无效，请依原始资料重新排盘。', path);
  }
  return currentTime;
}

export function assertSavedSnapshotMatch(
  actual: unknown,
  expected: unknown,
  message: string,
  tolerance?: number,
): void {
  if (!sameJsonValue(actual, expected, tolerance)) {
    throw snapshotTampered(message);
  }
}
