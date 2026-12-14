import { formatSkyInstant } from '../sky-clock';
import { formatBeijingDateTime, type CivilTimeZoneInput } from '../fixed-offset-time';
import { resolveOffsetAtInstant } from '../resolved-instant';

export function formatRangePage(range: { complete: boolean; startIndex: number; endIndex: number; nextCursor: number | null }) {
  if (range.complete) return '已覆盖整个区间。';
  const next = range.nextCursor === null ? '没有下一页' : `可传下一页游标 ${range.nextCursor}`;
  return `本页覆盖第 ${range.startIndex} 至 ${range.endIndex - 1} 秒。${next}；本页不能代表完整区间。`;
}

/** 跨回拨时，两个相同的当地钟点可能指向不同瞬时。区间两端各自求偏移。 */
export function formatRangeWindow(startUtc: string, endUtc: string, zone: CivilTimeZoneInput, compactBeijing = false) {
  const firstOffset = resolveOffsetAtInstant(Date.parse(startUtc), zone);
  const lastOffset = resolveOffsetAtInstant(Date.parse(endUtc), zone);
  const beijing = firstOffset === 8 && lastOffset === 8 && (!zone.timeZoneId || zone.timeZoneId === 'Asia/Shanghai');
  const showOffset = zone.timeZoneId && (firstOffset !== lastOffset || (zone.timeZoneId === 'Asia/Shanghai' && !beijing));
  const first = formatSkyInstant(startUtc, zone, Boolean(showOffset));
  const last = formatSkyInstant(endUtc, zone, Boolean(showOffset));
  const span = compactBeijing && beijing
    ? `${formatBeijingDateTime(new Date(startUtc))} 至 ${formatBeijingDateTime(new Date(endUtc))}（UTC+08:00）`
    : `${first} 至 ${last}`;
  return { span, beijing };
}

/** 仅当旧行按原顺序全部保留时，才能让后续分支继承基准盘。重复行也逐次比对。 */
export function addedBranchLines(base: readonly string[], current: readonly string[], key = (line: string) => line.trim()) {
  const additions: string[] = [];
  let index = 0;
  for (const line of current) {
    if (index < base.length && key(base[index]) === key(line)) index++;
    else additions.push(line);
  }
  return index === base.length ? additions : null;
}

export function absentBranchHeaders(base: Iterable<string>, current: readonly { header: string }[]) {
  const present = new Set(current.map(({ header }) => header));
  const missing = [...base].filter(header => header && !present.has(header));
  return missing.length ? `本分支未列${missing.map(h => h.slice(1, -1)).join('、')}，不可沿用分支 1 对应结论。` : '';
}

/** 行数相同可逐行替换。句数也相同时，按分号定位，仅展示被替换的句。 */
export function branchReplacements(base: readonly string[], current: readonly string[], key = (line: string) => line) {
  if (base.length !== current.length) return null;
  const changes: string[] = [];
  current.forEach((line, i) => {
    if (key(line) === key(base[i])) return;
    const row = `第${i + 1}行`;
    const previous = base[i].split('；');
    const next = line.split('；');
    const parts = next.flatMap((text, j) => text === previous[j] ? [] : [`${row}第${j + 1}句：${text}`]);
    const partial = parts.join('\n');
    changes.push(previous.length === next.length && partial.length < line.length ? partial : `${row}：${line}`);
  });
  return changes.join('\n');
}
