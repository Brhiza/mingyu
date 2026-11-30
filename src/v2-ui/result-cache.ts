/** 使用实际送入引擎的参数，忽略对象字段顺序。 */
export function resultInputKey(method: string, payload: Record<string, unknown>, promptGuidance?: unknown): string {
  return JSON.stringify([method, payload, promptGuidance], (_key, value: unknown) => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return value;
    const fields = value as Record<string, unknown>;
    return Object.fromEntries(Object.keys(fields).sort().map((key) => [key, fields[key]]));
  });
}

export class ResultCache<T> extends Map<string, T> {
  constructor(private readonly capacity = 24) {
    super();
  }

  override get(key: string): T | undefined {
    const value = super.get(key);
    if (value !== undefined) {
      this.delete(key);
      super.set(key, value);
    }
    return value;
  }

  override set(key: string, value: T): this {
    this.delete(key);
    super.set(key, value);
    if (this.size > this.capacity) this.delete(this.keys().next().value!);
    return this;
  }
}
