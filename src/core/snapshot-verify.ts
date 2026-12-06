import { DomainError } from './domain-error-base';
import { sameJsonValue } from './json-value';

export function snapshotTampered(message: string, path = 'result.data', cause?: unknown): DomainError {
  return new DomainError('REPROMPT_SNAPSHOT_TAMPERED', message, {
    path,
    ...(cause !== undefined ? { cause } : {}),
  });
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
