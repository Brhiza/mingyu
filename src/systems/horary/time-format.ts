import { WESTERN_PLANET_NAMES_ZH } from '../astrology/constants';
import { formatSkyInstant, sunriseWeekdayBasis } from '../shared/sky-clock';
import { jdToUtcIso } from '../shared/julian-day';
import type { RenderableHoraryData } from './reception-render';

export function formatHoraryTime(data: Pick<RenderableHoraryData, 'input'>, instant: number | string) {
  return formatSkyInstant(typeof instant === 'number' ? jdToUtcIso(instant) : instant, data.input?.horary);
}

export function formatPlanetaryHour(data: Pick<RenderableHoraryData, 'input' | 'planetaryHour'>) {
  const hour = data.planetaryHour;
  if (hour === undefined) return '';
  if (!hour) return '行星时不可用，未据此判合根。';
  const zone = data.input?.horary;
  const weekday = sunriseWeekdayBasis(zone) === 'civil-sunrise' ? '当地民用日出' : '日出按经度折算星期';
  return `${hour.kind === 'day' ? '昼' : '夜'}段 · 日出起第 ${hour.hour} 行星时，时主${WESTERN_PLANET_NAMES_ZH[hour.ruler]}、日主${WESTERN_PLANET_NAMES_ZH[hour.dayRuler]}（${weekday}）。${formatHoraryTime(data, hour.start)} 至 ${formatHoraryTime(data, hour.end)}。`;
}
