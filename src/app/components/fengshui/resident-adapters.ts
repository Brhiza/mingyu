import { caseMingGuaBirth } from '../../../web/workspace/bazhai-birth';
import type { PersonalCase } from '../../../web/workspace/cases-store';
import type { AlmanacParticipantDraft } from '../divination/divination-catalog';
import type { ResidentMember } from '../../../web/workspace/fengshui-store';

/**
 * 将「个人档案」转为阳宅居住成员；若原档案为农历，自动换算为公历年月日以准确判定立春命卦边界。
 */
export function personalCaseToResident(c: PersonalCase): ResidentMember {
  const member = { id: `case_${c.id}`, name: c.name?.trim() || '档案成员', gender: c.gender, caseId: c.id };
  const { year, month, day, ...details } = caseMingGuaBirth(c);
  return {
    ...member,
    birthYear: year, birthMonth: month, birthDay: day, ...details,
  };
}

export function residentToAlmanacParticipant(r: ResidentMember): AlmanacParticipantDraft {
  return {
    id: r.id, name: r.name, gender: r.gender === 'female' ? '女' : '男', year: String(r.birthYear),
    month: r.birthMonth ? String(r.birthMonth) : '', day: r.birthDay ? String(r.birthDay) : '',
    shichenIndex: r.clock && 'index' in r.clock ? String(r.clock.index) : '', calendar: 'solar',
    ...(r.birthMonth && r.birthDay ? { importedBirth: {
      ...(r.clock && 'hour' in r.clock && { exact: r.clock }),
      ...(r.timeZoneId && { timeZoneId: r.timeZoneId }),
      ...(r.timezone !== undefined && { timezone: r.timezone }),
      ...(r.applyChinaDst && { applyChinaDst: true }),
      ...(r.trueSolarLongitude !== undefined && { trueSolarLongitude: r.trueSolarLongitude }),
    } } : {}),
  };
}
