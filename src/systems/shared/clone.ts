/**
 * Fast deep clone for JSON-shaped plain objects/arrays with cycle and non-plain leaf safety.
 * Avoids the allocate-then-discard fallback cliff of whole-tree structuredClone.
 */
export function cloneJsonValue<T>(snapshot: T): T {
  if (!snapshot || typeof snapshot !== 'object') return snapshot;
  const seen = new Map<object, unknown>();
  const copy = (value: object): unknown => {
    const existing = seen.get(value);
    if (existing !== undefined) return existing;
    if (Array.isArray(value)) {
      const length = value.length;
      const target = new Array<unknown>(length);
      seen.set(value, target);
      for (let i = 0; i < length; i++) {
        const child = value[i];
        target[i] = child && typeof child === 'object' ? copy(child) : child;
      }
      return target;
    }
    const proto = Object.getPrototypeOf(value);
    if (proto === Object.prototype || proto === null) {
      const target: Record<string, unknown> = proto === null ? Object.create(null) : {};
      seen.set(value, target);
      const source = value as Record<string, unknown>;
      for (const key in source) {
        if (!Object.hasOwn(source, key)) continue;
        const child = source[key];
        target[key] = child && typeof child === 'object' ? copy(child) : child;
      }
      return target;
    }
    if (value instanceof Date) {
      const cloned = new Date(value.getTime());
      seen.set(value, cloned);
      return cloned;
    }
    const cloned = structuredClone(value);
    seen.set(value, cloned);
    return cloned;
  };
  return copy(snapshot) as T;
}
