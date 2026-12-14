import { lunarBirthToCivilDate } from '../../systems/lunar-birth-date';
import { toV2BirthPayload, validatePersonalCase } from './case-birth';
import { validatePersonalCaseCivilClock } from './case-birth-validation';
import type { PersonalCase } from './case-codec';
import type { ResidentMember } from './fengshui-store';

type MingGuaBirth = Pick<ResidentMember, 'clock' | 'timeZoneId' | 'timezone' | 'applyChinaDst' | 'trueSolarLongitude'>
  & { year: number; month?: number; day?: number };

/** 八宅和住宅共用民用钟表。保留时区回拨选支；经度仅随档案转交择日八字。 */
export function caseMingGuaBirth(record: PersonalCase): MingGuaBirth {
  if (record.timeReverseBirthRange || record.reverseSource || record.birthTimeKind === 'candidate-midpoint') {
    throw new RangeError('命卦暂不支持反推区间。请改用已确认的出生档案，或手动填写公历年份查看命卦候选。');
  }
  const year = Number(record.year);
  if (!record.month && !record.day && record.calendar !== 'lunar' && Number.isInteger(year) && year >= 1900 && year <= 2100) {
    return { year };
  }
  const valid = validatePersonalCase(record);
  if (!valid.ok) throw new RangeError(valid.message);
  const validClock = validatePersonalCaseCivilClock(record);
  if (!validClock.ok) throw new RangeError(validClock.message);
  const birth = toV2BirthPayload(record, { method: 'bazi' });
  const date = birth.calendar === 'lunar'
    ? lunarBirthToCivilDate(birth.year, birth.month, birth.day, Boolean(birth.leapMonth)) : birth;
  if (date.year < 1900 || date.year > 2100) throw new RangeError('命卦支持的公历出生年为 1900 至 2100 年。');
  const { clock } = birth;
  return {
    year: date.year, month: date.month, day: date.day,
    ...(clock.kind === 'exact' ? { clock: { hour: clock.hour, minute: clock.minute, second: clock.second } }
      : clock.kind === 'shichen' ? { clock } : {}),
    ...(birth.timeZoneId && { timeZoneId: birth.timeZoneId }),
    ...(birth.timezone !== undefined && { timezone: birth.timezone }),
    ...(birth.applyChinaDst && { applyChinaDst: true }),
    ...(birth.timeStandard === 'true-solar' && { trueSolarLongitude: birth.longitude }),
  };
}
