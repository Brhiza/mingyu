import { createAsyncGeneration } from '../../../lib/async-generation';
import * as React from 'react';
import type { Method } from '../../../core';
import { resolveGlobalZoneOffset, resolveGlobalZoneOffsetAtDate, toWallClockPartsFromDate } from '../../../web/global-time';
import { loadGlobalRules } from '../../../web/web-settings';
import { runCalculateInBackground } from '../../../workers/calc-runner';
import { initialCalendarPlace } from './astro-calendar-place-store';
import { createAstroCalendarDraft, payloadFor, resolveDraft, observesPlace, type CalendarDraft, type CalendarResult } from './astro-calendar-draft';
import type { CalendarData } from './astro-calendar-types';
import { renderAstroCalendarView } from './AstroCalendarView';

export interface AstroCalendarPanelProps {
  initialDate?: string;
  onChange?: (method: Method, payload: Record<string, unknown>) => void;
  onResult?: (method: Method, payload: Record<string, unknown>, result: unknown) => void;
}

export { buildAstroCalendarPayload, getRepeatedCivilTimeOffsets } from './astro-calendar-payload';
export { solarIlluminationFacts } from './AstroCalendarView';

export function AstroCalendarPanel({ initialDate, onChange, onResult }: AstroCalendarPanelProps) {
  const [initPlace] = React.useState(initialCalendarPlace);
  const [now] = React.useState(() => toWallClockPartsFromDate(
    new Date(),
    resolveGlobalZoneOffsetAtDate(new Date(), { timeZoneId: initPlace.timeZoneId, timezone: initPlace.timezone }),
  ));
  const initialDay = initialDate && /^\d{4}-\d{2}-\d{2}$/.test(initialDate) ? initialDate : undefined;
  const [draft, setDraft] = React.useState(() => createAstroCalendarDraft(initPlace, now, initialDay));
  const [status, setStatus] = React.useState<CalendarResult>({});
  const [timePickerOpen, setTimePickerOpen] = React.useState(false);
  const [calculation] = React.useState(createAsyncGeneration);
  const [placePicker] = React.useState(createAsyncGeneration);

  function updateDraft(patch: Partial<CalendarDraft>) {
    const updated = { ...draft, ...patch };
    const next = patch.year === undefined ? resolveDraft(updated) : updated;
    calculation.invalidate();
    placePicker.invalidate();
    setStatus({});
    setDraft(next);
    const payload = payloadFor(next);
    if (payload) onChange?.('calendar', payload);
  }

  async function runCalculation(input = draft) {
    const token = calculation.begin();
    placePicker.invalidate();
    const next = observesPlace(input.kind) ? resolveDraft(input) : input;
    if (next !== draft) setDraft(next);
    const payload = payloadFor(next);
    if (!payload) {
      setStatus({ error: next.kind === 'solar-term' ? '请输入 1900–2199 年。' :
        next.kind === 'lunar-conversion' ? '请检查年月日，换算范围为公历 1901 至 2100 年。' :
        resolveGlobalZoneOffset(next.date, next.time, next.place, next.offset).error ?? '请检查日期、时刻与观测地点。' });
      return;
    }
    onChange?.('calendar', payload);
    setStatus({ loading: true });
    try {
      const result = await runCalculateInBackground<{ data?: CalendarData }>('calendar', payload,
        { promptGuidance: loadGlobalRules().prompt });
      if (!calculation.isCurrent(token)) return;
      onResult?.('calendar', payload, result);
      setStatus({ data: result.data?.result });
    } catch (error) {
      if (!calculation.isCurrent(token)) return;
      const message = error instanceof Error ? error.message.trim() : '';
      setStatus({ error: message && !message.startsWith('[') ? message : '历法推算失败，请检查输入年份与地点。' });
    }
  }

  React.useLayoutEffect(() => {
    void runCalculation(initialDay ? { ...draft, conversion: undefined, date: initialDay, year: initialDay.slice(0, 4) } : draft);
    return () => { calculation.invalidate(); placePicker.invalidate(); };
    // Recalculate automatically only when the external date changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialDate]);

  return renderAstroCalendarView({ draft, status, timePickerOpen, setTimePickerOpen, updateDraft, runCalculation });
}
