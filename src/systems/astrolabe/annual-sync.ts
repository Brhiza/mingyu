import { formatBeijingDateTime } from '../shared/fixed-offset-time';
import type { AnnualSyncWindow } from './annual-windows';

export function annualWindowText(windows: readonly AnnualSyncWindow[], detailed = true) {
  if (!windows.length) return '';
  const stamp = (time: number) => {
    const label = formatBeijingDateTime(new Date(time));
    return label.slice(5);
  };
  const entries = windows.map(({ transitName, from, until, endExclusive, centerPasses }) => {
    const span = from === until ? `${stamp(from)}触界`
      : `[${stamp(from)}～${endExclusive ? formatBeijingDateTime(new Date(until)) : stamp(until)}${endExclusive ? ')' : ']'}`;
    const passes = centerPasses.length ? `过中${centerPasses.length}次${detailed ? '（' + centerPasses.map(stamp).join('、') + '）' : ''}` : '';
    return transitName + span + passes;
  });
  return `同步窗口${windows.length}段：${entries.join('；')}。`;
}

export function annualContactLabel(aspect: Record<string, unknown>) {
  const time = typeof aspect.utcDateTime === 'string' ? new Date(aspect.utcDateTime) : undefined;
  const stamp = time && Number.isFinite(time.getTime()) ? formatBeijingDateTime(time).slice(5) + ' ' : '';
  const orb = typeof aspect.deviation === 'number' ? `（偏${aspect.deviation > 0 && aspect.deviation < 0.005 ? '<0.005' : aspect.deviation.toFixed(2)}°）` : '';
  return `${stamp}${aspect.transitName}${aspect.label}${aspect.natalName}${orb}`;
}

/** Keep one aspect for each shared transit body before filling the remaining slots. */
export function selectAnnualSyncAspects<T extends Record<string, unknown>>(
  aspects: readonly T[], sharedBodies: readonly string[], limit: number,
): T[] {
  const required = new Set(sharedBodies.map((name) => aspects.find((aspect) => aspect.transitName === name)));
  required.delete(undefined);
  let remaining = Math.max(0, limit - required.size);
  return aspects.filter((aspect) => {
    if (required.has(aspect)) return true;
    if (remaining === 0) return false;
    remaining--;
    return true;
  });
}
