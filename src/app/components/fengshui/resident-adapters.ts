import { warnDev } from '../../../lib/dev-log';
import { lunarBirthToCivilDate } from '../../../systems/lunar-birth-date';
import { resolveCaseBirthClock } from '../../../web/workspace/case-birth';
import { enrichPlaceCoordinates, type PersonalCase } from '../../../web/workspace/cases-store';
import type { AlmanacParticipantDraft } from '../divination/divination-catalog';
import { clampNumber, type ResidentClock, type ResidentMember } from '../../../web/workspace/fengshui-store';

const validPart = (value: number, last: number) => value >= 1 && value <= last ? value : undefined;

/**
 * 将「个人档案」转为阳宅居住成员；若原档案为农历，自动换算为公历年月日以准确判定立春命卦边界。
 */
export function personalCaseToResident(c: PersonalCase): ResidentMember {
  const rawYear = Math.round(clampNumber(c.year, 1990, 1900, 2100));
  const rawMonth = Number.parseInt(String(c.month ?? ''), 10);
  const rawDay = Number.parseInt(String(c.day ?? ''), 10);
  let birthYear = rawYear;
  let birthMonth = validPart(rawMonth, 12);
  let birthDay = validPart(rawDay, 31);

  if (c.calendar === 'lunar' && birthMonth && birthDay) {
    try {
      const solar = lunarBirthToCivilDate(rawYear, birthMonth, birthDay, Boolean(c.isLeapMonth));
      birthYear = solar.year;
      birthMonth = solar.month;
      birthDay = solar.day;
    } catch (error) {
      warnDev('fengshui-store', '居住成员的农历出生日期换算失败，已省略月日', error);
      birthMonth = undefined;
      birthDay = undefined;
    }
  }
  const caseClock = resolveCaseBirthClock(c);
  const clock: ResidentClock | undefined =
    caseClock.kind === 'exact'
      ? { hour: caseClock.hour, minute: caseClock.minute, second: caseClock.second }
      : caseClock.kind === 'shichen'
        ? { kind: 'shichen', index: caseClock.index }
        : undefined;
  const placeInfo = enrichPlaceCoordinates(c);

  return {
    id: `case_${c.id}`,
    name: c.name?.trim() || '档案成员',
    birthYear,
    ...(birthMonth ? { birthMonth } : {}),
    ...(birthDay ? { birthDay } : {}),
    ...(clock ? { clock } : {}),
    ...(placeInfo.timeZoneId
      ? { timeZoneId: placeInfo.timeZoneId }
      : placeInfo.timezone !== undefined
        ? { timezone: placeInfo.timezone }
        : {}),
    gender: c.gender === 'female' ? 'female' : 'male',
    caseId: c.id,
  };
}

export function residentToAlmanacParticipant(r: ResidentMember): AlmanacParticipantDraft {
  return {
    id: r.id, name: r.name, gender: r.gender === 'female' ? '女' : '男', year: String(r.birthYear),
    month: r.birthMonth ? String(r.birthMonth) : '', day: r.birthDay ? String(r.birthDay) : '',
    shichenIndex: '', calendar: 'solar',
  };
}
