import type { CalendarToolTabId } from './culture-types';
import type { CalendarData } from './astro-calendar-types';
import { buildAstroCalendarPayload, resolveObservationPlace, type ObservationPlace, type ConversionDraft } from './astro-calendar-payload';

export const observesPlace = (kind: CalendarToolTabId) => kind !== 'solar-term' && kind !== 'lunar-conversion';
export type CalendarDraft = { kind: CalendarToolTabId; date: string; year: string; time: string; place: ObservationPlace; offset?: number; conversion?: ConversionDraft };
export type CalendarResult = { loading?: boolean; data?: CalendarData['result']; error?: string };

export function createAstroCalendarDraft(place: ObservationPlace, now: { dateStr: string; timeStr: string }, initialDay?: string): CalendarDraft {
  return {
    kind: 'solar-term', date: initialDay ?? now.dateStr, year: (initialDay ?? now.dateStr).slice(0, 4),
    time: now.timeStr, place,
  };
}

export function payloadFor({ kind, date, year, time, place, conversion }: CalendarDraft) {
  return buildAstroCalendarPayload(kind, date, year, time, place, conversion);
}

export function resolveDraft(next: CalendarDraft): CalendarDraft {
  if (!observesPlace(next.kind)) return next;
  const observation = resolveObservationPlace(next.date, next.time, next.place, next.offset);
  return { ...next, place: observation.place, offset: observation.selectedOffset };
}
