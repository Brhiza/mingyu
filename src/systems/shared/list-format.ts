export interface FormatCappedListOptions<T> {
  sep?: string;
  unit?: string;
  total?: number;
  render?: (item: T) => string;
  suffix?: (total: number, shown: number) => string;
}

/** 列表超限时按原序截取前 limit 项并追加总数注记，未截断时不加后缀。 */
export function formatCappedList<T>(
  items: readonly T[],
  limit: number,
  options?: FormatCappedListOptions<T>,
): string {
  if (!items.length || limit <= 0) return '';
  const sep = options?.sep ?? '、';
  const unit = options?.unit ?? '项';
  const render = options?.render ?? ((item: T) => String(item));
  const capped = items.slice(0, Math.floor(limit));
  const total = Math.max(items.length, options?.total ?? items.length);
  const text = capped.map(render).join(sep);
  if (total <= capped.length) return text;
  const suffix = options?.suffix
    ? options.suffix(total, capped.length)
    : `（共${total}${unit}，列前${capped.length}${unit}）`;
  return `${text}${suffix}`;
}
