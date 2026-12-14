import eventLabelsData from './event-labels-tables.json';
export const astroEventLabels: Record<string, string> = eventLabelsData.astroEventLabels;
export const astroEventDirections: Record<string, string> = eventLabelsData.astroEventDirections;
export const astroEclipseLabels: Record<string, string> = eventLabelsData.astroEclipseLabels;
export const nodeTurnPrecision = '真交点停驻按所选星历模型取整秒，极慢折返的实际时刻对模型敏感，不能据此断到秒。';
