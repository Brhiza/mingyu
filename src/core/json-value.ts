// Compare the JSON representation, ignoring object key order and in-memory undefined fields.
function sameValue(actual: unknown, expected: unknown, numericTolerance: number): boolean {
  if (typeof actual === 'number' && !Number.isFinite(actual)) actual = null;
  if (typeof expected === 'number' && !Number.isFinite(expected)) expected = null;
  if (actual === expected) return true;
  if (numericTolerance > 0 && typeof actual === 'number' && typeof expected === 'number') return Math.abs(actual - expected) <= numericTolerance;
  if (!actual || !expected || typeof actual !== 'object' || typeof expected !== 'object') return false;
  if (Array.isArray(actual) || Array.isArray(expected)) {
    if (!Array.isArray(actual) || !Array.isArray(expected) || actual.length !== expected.length) return false;
    for (let i = 0; i < actual.length; i++) {
      if (!sameValue(actual[i] === undefined ? null : actual[i], expected[i] === undefined ? null : expected[i], numericTolerance)) return false;
    }
    return true;
  }
  const a = actual as Record<string, unknown>, b = expected as Record<string, unknown>;
  let fields = 0;
  for (const key in a) {
    if (!Object.hasOwn(a, key) || a[key] === undefined) continue;
    if (!Object.hasOwn(b, key) || !sameValue(a[key], b[key], numericTolerance)) return false;
    fields++;
  }
  for (const key in b) {
    if (Object.hasOwn(b, key) && b[key] !== undefined) fields--;
  }
  return fields === 0;
}

export function sameJsonValue(actual: unknown, expected: unknown, numericTolerance = 0): boolean {
  if (actual === undefined || expected === undefined) return actual === expected;
  if (!Number.isFinite(numericTolerance) || numericTolerance < 0) throw new Error('数值比较容差无效。');
  return sameValue(actual, expected, numericTolerance);
}

/** Protect a JSON dataset and its nested records before sharing it across calculations. */
export function freezeJsonValue<T>(value: T): T {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.values(value).forEach(freezeJsonValue);
    Object.freeze(value);
  }
  return value;
}
