import tables from './data/prompt-format.json';
import { formatCivilDateTime, getCivilDateTimeAtFixedOffset, pad2, parseIsoTimestamp } from './shared/fixed-offset-time';
/**
 * 底层源头公共中文格式化工具。
 * 供各术数核心渲染模块与精炼层共同引用，保证源头直接输出纯净中文而无需后期补丁翻译。
 */

export const ASTRO_HOUSE_SYSTEM_LABELS: Record<string, string> = tables.ASTRO_HOUSE_SYSTEM_LABELS;

export const ASTRO_BODY_LABELS: Record<string, string> = tables.ASTRO_BODY_LABELS;

/** 将 UTC ISO 时间戳转为东八区（北京时间）可读时间串。 */
export function formatBeijingTimestamp(iso: string): string {
  const ts = parseIsoTimestamp(iso);
  if (!Number.isFinite(ts)) return iso;
  const local = formatCivilDateTime(getCivilDateTimeAtFixedOffset(new Date(ts))).replace('T', ' ');
  const fraction = /\.(\d+)(?:Z|[+-]\d{2}:?\d{2}(?::\d{2})?)$/i.exec(iso.trim())?.[1];
  return fraction && /[1-9]/.test(fraction) ? `${local}.${fraction}` : local;
}

/** 将同一天或跨日 UTC 区间格式化为东八区紧凑时段窗口（HH:mm–HH:mm）。 */
export function formatBeijingWindow(startIso: string, endIso: string): string | null {
  if (!Number.isFinite(parseIsoTimestamp(startIso)) || !Number.isFinite(parseIsoTimestamp(endIso))) return null;
  const start = formatBeijingTimestamp(startIso);
  const end = formatBeijingTimestamp(endIso);
  if (start.endsWith(':00') && end.endsWith(':00')) {
    const endFrom = start.slice(0, 10) === end.slice(0, 10) ? 11 : start.slice(0, 4) === end.slice(0, 4) ? 5 : 0;
    return `${start.slice(0, 16)}–${end.slice(endFrom, 16)}`;
  }
  return `${start.replace(/\.000$/, '')}–${end.replace(/\.000$/, '')}`;
}

export function formatAstroHouseSystem(system: string): string {
  return ASTRO_HOUSE_SYSTEM_LABELS[system.toLowerCase()] ?? system;
}

export function formatAstroChartWarnings(warnings: readonly unknown[] | undefined): string[] {
  if (!Array.isArray(warnings) || warnings.length === 0) return [];
  const out: string[] = [];
  for (const item of warnings) {
    if (typeof item === 'string') {
      const trimmed = item.trim();
      if (trimmed) out.push(trimmed);
      continue;
    }
    if (item && typeof item === 'object' && !Array.isArray(item)) {
      const rec = item as Record<string, unknown>;
      if (rec.kind === 'outside_validated_range') {
        const bodyRaw = typeof rec.body === 'string' ? rec.body : '';
        const bodyCn = ASTRO_BODY_LABELS[bodyRaw] ?? (bodyRaw || '部分星体');
        const validated =
          rec.validated && typeof rec.validated === 'object'
            ? (rec.validated as { from?: unknown; to?: unknown })
            : undefined;
        const fromYear = validated?.from;
        const toYear = validated?.to;
        if (typeof fromYear === 'number' && typeof toYear === 'number') {
          out.push(`「${bodyCn}」超出星历校验年代范围（${fromYear}–${toYear}年），位置仅供参考`);
        } else {
          out.push(`「${bodyCn}」超出星历校验年代范围，位置仅供参考`);
        }
        continue;
      }
      if (rec.kind === 'delta_t_uncertain') {
        const sigma = typeof rec.sigmaSeconds === 'number' ? rec.sigmaSeconds : '若干';
        const angle = typeof rec.angleSmearDeg === 'number' ? rec.angleSmearDeg : '略有';
        const moon = typeof rec.moonSmearArcmin === 'number' ? rec.moonSmearArcmin : '略有';
        out.push(
          `该年代地球自转时差（ΔT）存在约 ${sigma} 秒不确定度，四轴约偏移 ${angle}°、月亮约偏移 ${moon} 角分`,
        );
        continue;
      }
      if (typeof rec.text === 'string' && rec.text.trim()) {
        out.push(rec.text.trim());
        continue;
      }
      out.push('星历计算存在精度边界提示');
    }
  }
  return out;
}

const ASTRO_REFERENCE_KIND_LABELS: Record<string, string> = tables.ASTRO_REFERENCE_KIND_LABELS;

export function formatAstroReferenceKind(kind: string): string {
  return ASTRO_REFERENCE_KIND_LABELS[kind] ?? kind;
}

const HUANGJI_TABLE_LABELS: Record<string, string> = tables.HUANGJI_TABLE_LABELS;

export function formatHuangjiTableLabel(table: string): string {
  return HUANGJI_TABLE_LABELS[table] ?? table;
}

const BAZI_CLIMATE_MODE_LABELS: Record<string, string> = tables.BAZI_CLIMATE_MODE_LABELS;

export function formatBaziClimateMode(mode: string): string {
  return BAZI_CLIMATE_MODE_LABELS[mode] ?? mode;
}

export function formatClockLike(value: unknown): string | undefined {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed || undefined;
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const rec = value as Record<string, unknown>;
  const year = typeof rec.year === 'number' ? rec.year : undefined;
  const month = typeof rec.month === 'number' ? rec.month : undefined;
  const day = typeof rec.day === 'number' ? rec.day : undefined;
  const hour = typeof rec.hour === 'number' ? rec.hour : undefined;
  const minute = typeof rec.minute === 'number' ? rec.minute : undefined;
  const second = typeof rec.second === 'number' ? rec.second : undefined;
  if (year === undefined || month === undefined || day === undefined) return undefined;
  const datePart = `${String(year).padStart(4, '0')}-${pad2(month)}-${pad2(day)}`;
  if (hour === undefined) return datePart;
  return `${datePart} ${pad2(hour)}:${pad2(minute ?? 0)}:${pad2(second ?? 0)}`;
}

/** 按单行字符预算将条目列表分组折行，避免单行过长。 */
export function wrapLinesByItem(
  items: readonly string[],
  separator = '；',
  maxLineChars = 220,
): string[] {
  const clean = items.map((item) => item.trim()).filter(Boolean);
  if (!clean.length) return [];
  const lines: string[] = [];
  let current = '';
  for (const item of clean) {
    const candidate = current ? `${current}${separator}${item}` : item;
    if (current && candidate.length > maxLineChars) {
      lines.push(current);
      current = item;
    } else {
      current = candidate;
    }
  }
  if (current) lines.push(current);
  return lines;
}
