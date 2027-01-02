import { LunarDay, LunarMonth } from 'tyme4ts';
import { sameJsonValue } from '../core/json-value';
import { inputError } from '../core/domain-error-base';
import { lunarDateDiscrepancy } from './birth-time';
import { hkoCivilDate, hkoLunarDate } from './hko-calendar';
import { lunarBirthCivilDate, lunarBirthMonthLength } from './lunar-birth-date';
import { getLunarDayForSolarDate } from './lunar-calendar';
import { formatCivilDate, validateCivilDate, type CivilDateParts } from './shared/fixed-offset-time';

type Pair = { solar: CivilDateParts; lunar: CivilDateParts & { leapMonth: boolean } };
const outside = '对照日期须落在公历 1901 年 1 月 1 日至 2100 年 12 月 31 日之间。';

function compareDates(from: 'solar' | 'lunar', date: CivilDateParts, leapMonth: boolean): [Pair | null, Pair | null] {
  const { year, month, day } = date;
  if (from === 'solar') {
    validateCivilDate(date);
    const reference = hkoLunarDate(date);
    if (!reference) throw inputError(outside, 'calendar');
    const value = getLunarDayForSolarDate(date);
    const lunar = { year: value.getYear(), month: Math.abs(value.getMonth()), day: value.getDay(), leapMonth: value.getMonth() < 0 };
    return [{ solar: date, lunar }, { solar: date, lunar: reference }];
  }
  if (!Number.isInteger(year) || year < 1900 || year > 2101) throw inputError(outside, 'calendar');
  const lunar = { ...date, leapMonth };
  const reference = hkoCivilDate(lunar);
  const length = lunarBirthMonthLength(year, month, leapMonth);
  const solar = Number.isInteger(day) && day >= 1 && day <= length ? lunarBirthCivilDate(year, month, day, leapMonth) : null;
  if (solar && (solar.year < 1901 || solar.year > 2100)) throw inputError(outside, 'calendar');
  if (!reference && !solar) throw inputError(length ? '农历日期超出该月天数。' : '该年不存在指定的农历月份，请核对闰月。', 'calendar');
  return [solar && { solar, lunar }, reference && { solar: reference, lunar }];
}

function describe(pair: Pair | null) {
  if (!pair) return '该历表无此日期';
  const { year, month, day, leapMonth } = pair.lunar;
  return `公历 ${formatCivilDate(pair.solar)} 对应农历 ${year} 年${leapMonth ? '闰' : ''}${LunarMonth.NAMES[month - 1]}${LunarDay.NAMES[day - 1]}`;
}

export function convertLunarDate({ from, year, month, day, leapMonth = false }: CivilDateParts & { from: 'solar' | 'lunar'; leapMonth?: boolean }) {
  const [model, observatory] = compareDates(from, { year, month, day }, leapMonth);
  const modelText = describe(model), observatoryText = describe(observatory);
  const status = !model ? 'observatory-only' : !observatory ? 'model-only' : sameJsonValue(model, observatory) ? 'agree' : 'different';
  const warning = lunarDateDiscrepancy((model ?? observatory)!.solar);
  const note = status === 'agree' ? warning ?? '两份历表在该日期一致。'
    : [warning, '请按原始记录核对公历日期，再用于出生排盘。'].filter(Boolean).join('');
  return { model, observatory, status, modelText, observatoryText, note };
}
