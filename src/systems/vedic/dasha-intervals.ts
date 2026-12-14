import { julianDayToRoundedTimestamp as dashaBoundaryMs } from '../shared/julian-day';
import { VIMSHOTTARI_ORDER, VIMSHOTTARI_YEARS, type GrahaKey } from './constants';

export const DAY_PER_DASHA_YEAR = 365.25;
export type DashaPeriod<Lord extends string> = { lord: Lord; start: number; end: number };

/** 以完整父限的累计权重定位交界，末段贴合父限终点。 */
export function* dashaSubdivisions<Lord extends string>(
  parent: DashaPeriod<Lord>, order: readonly Lord[], years: Record<Lord, number>,
) {
  const first = order.indexOf(parent.lord);
  const total = order.reduce((sum, lord) => sum + years[lord], 0);
  let start = parent.start;
  let weight = 0;
  for (let i = 0; i < order.length; i++) {
    const lord = order[(first + i) % order.length];
    weight += years[lord];
    const end = i === order.length - 1 ? parent.end : parent.start + (parent.end - parent.start) * weight / total;
    yield { lord, start, end };
    start = end;
  }
}

/** 首运从出生前起算。先排完整中运，再截取出生后的实际可见部分。 */
export function* visibleVimAntars(
  maha: { lord: GrahaKey; startJd: number; endJd: number }, fullStart = maha.startJd,
) {
  const parent = { lord: maha.lord, start: fullStart, end: maha.endJd };
  for (const sub of dashaSubdivisions(parent, VIMSHOTTARI_ORDER, VIMSHOTTARI_YEARS)) {
    const startJd = Math.max(sub.start, maha.startJd);
    if (dashaBoundaryMs(startJd) < dashaBoundaryMs(sub.end)) yield { lord: sub.lord, startJd, endJd: sub.end };
  }
}
