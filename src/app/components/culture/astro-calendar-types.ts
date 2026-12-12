export type CalendarData = Awaited<ReturnType<typeof import('../../../systems/calendar-tool').calendarTool>>['data'];
export type SolarIlluminationResult = Extract<CalendarData['result'], { kind: 'solar-illumination' }>;
