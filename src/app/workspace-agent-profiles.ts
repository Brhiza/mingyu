import { formatGenderLabel } from '../systems/shared/declarative';
import type { Method } from '../method-meta';
import { parseQuestionContext } from '../systems/question-context';
import {
  getPersonalCaseById,
  saveTemporaryCase,
  setActiveCaseId,
  type PersonalCase,
} from '../web/workspace/cases-store';
import { isCompatibilityChartMethod } from '../web/workspace/chart-tabs';
import { formatSupplementaryAppendix } from '../web/workspace/supplementary-info';
import type { LocalAgentApplyPayload } from './components/AgentChatPanel';

export const personalMethodsRequiringPointTime = new Set<Method>([
  'astrolabe', 'qizheng', 'vedic', 'human-design', 'qimen-lifetime', 'minglu',
]);

export function appendDivinationSeekerContext(question: string, person: PersonalCase | null): string {
  if (!person) return question;
  const ctx = parseQuestionContext(question);
  const gender = !ctx.gender ? formatGenderLabel(person.gender) : '';
  const yearNum = Number.parseInt(person.year, 10);
  const birthYear = !ctx.birthYear && Number.isInteger(yearNum) && yearNum >= 1800 && yearNum <= 2200 ? String(yearNum) : '';
  const appendix = formatSupplementaryAppendix({ gender, birthYear });
  if (!appendix) return question;
  return question ? `${question}\n\n${appendix}` : appendix;
}

export function canUsePointTime(person: PersonalCase): boolean {
  if (person.birthTimeKind && person.birthTimeKind !== 'exact') return Boolean(person.birthHour && person.birthMinute);
  return person.timeIndex !== 'unknown';
}

export function buildAgentPersonalCasePatch(
  profile: LocalAgentApplyPayload['profiles'][number],
  seededPerson: PersonalCase,
  base: Partial<PersonalCase>,
  defaultName = '',
): PersonalCase {
  const nowIso = new Date().toISOString();
  const exact = profile.timeKind === 'exact' && profile.hour !== undefined;
  const trimmedName = profile.name?.trim();
  return {
    ...seededPerson,
    ...base,
    id: base.id || `temp-${Date.now()}`,
    isTemporary: true,
    name: trimmedName || defaultName,
    generatedName: !trimmedName,
    gender: profile.gender ?? base.gender ?? 'male',
    calendar: profile.calendarType,
    isLeapMonth: Boolean(profile.isLeapMonth),
    year: String(profile.year),
    month: String(profile.month),
    day: String(profile.day),
    timeIndex: profile.timeIndex,
    birthTimeKind: profile.timeKind,
    birthHour: exact ? String(profile.hour) : '',
    birthMinute: exact ? String(profile.minute ?? 0) : '',
    birthSecond: exact ? String(profile.second ?? 0) : '',
    ...(profile.birthPlace
      ? {
          birthPlace: profile.birthPlace,
          latitude: profile.latitude ?? base.latitude,
          longitude: profile.longitude ?? base.longitude,
          ...(profile.timezone !== undefined ? { timezone: profile.timezone } : {}),
          ...(profile.timeZoneId ? { timeZoneId: profile.timeZoneId } : {}),
          useTrueSolarTime: exact,
        }
      : {}),
    updatedAt: nowIso,
  };
}

export function buildPartnerHintSeed(
  hint: NonNullable<LocalAgentApplyPayload['partnerHint']>,
  fallbackSelfGender: PersonalCase['gender'],
): Partial<PersonalCase> {
  return {
    id: `temp-partner-${Date.now()}`,
    isTemporary: true,
    name: '命主二',
    generatedName: true,
    gender: hint.gender ?? (fallbackSelfGender === 'male' ? 'female' : 'male'),
    calendar: 'solar',
    isLeapMonth: false,
    year: hint.year ? String(hint.year) : '',
    month: '',
    day: '',
    timeIndex: 'unknown',
    birthTimeKind: 'unknown',
    birthHour: '',
    birthMinute: '',
    birthSecond: '',
    birthPlace: hint.birthPlace ?? '',
    ...(hint.latitude !== undefined && { latitude: hint.latitude }),
    ...(hint.longitude !== undefined && { longitude: hint.longitude }),
    ...(hint.timezone !== undefined && { timezone: hint.timezone }),
    ...(hint.timeZoneId && { timeZoneId: hint.timeZoneId }),
  };
}

export function resolveAgentTargetCases(
  payload: LocalAgentApplyPayload,
  seededPerson: PersonalCase,
  partnerSeed: Partial<PersonalCase> | undefined,
  setPartnerSeed: (partner: Partial<PersonalCase> | undefined) => void,
): { firstCase: PersonalCase | null; secondCase: PersonalCase | null; attachedCase: PersonalCase | null } {
  const assignTemporarySelf = (profile: LocalAgentApplyPayload['profiles'][number], defaultName = ''): PersonalCase => {
    setActiveCaseId(null);
    const person = buildAgentPersonalCasePatch(profile, seededPerson, seededPerson, defaultName);
    saveTemporaryCase(person);
    return person;
  };
  const assignTemporaryPartner = (profile: LocalAgentApplyPayload['profiles'][number]): PersonalCase => {
    const partner = buildAgentPersonalCasePatch(profile, seededPerson, partnerSeed ?? seededPerson, '命主二');
    setPartnerSeed(partner);
    return partner;
  };

  let firstCase: PersonalCase | null = null;
  let secondCase: PersonalCase | null = null;
  const attachedCase = payload.attachedCaseId ? getPersonalCaseById(payload.attachedCaseId) : null;
  if (payload.profiles.length >= 2) {
    firstCase = assignTemporarySelf(payload.profiles[0]!, '命主一');
    secondCase = assignTemporaryPartner(payload.profiles[1]!);
  } else if (payload.profiles.length === 1) {
    if (attachedCase && isCompatibilityChartMethod(payload.method)) {
      firstCase = attachedCase;
      secondCase = assignTemporaryPartner(payload.profiles[0]!);
    } else {
      firstCase = assignTemporarySelf(payload.profiles[0]!);
      if (isCompatibilityChartMethod(payload.method) && payload.partnerHint) {
        setPartnerSeed(buildPartnerHintSeed(payload.partnerHint, firstCase.gender));
      }
    }
  } else if (attachedCase) {
    firstCase = attachedCase;
  }
  return { firstCase, secondCase, attachedCase };
}

export function detectNumberEnergyPurpose(val: string): 'phone' | 'plate' | 'general' {
  if (/^1[3-9]\d{9}$/.test(val)) return 'phone';
  if (/^[京津沪渝冀豫云辽黑湘皖鲁新苏浙赣鄂桂甘晋蒙陕吉闽贵粤青藏川宁琼]/.test(val)) return 'plate';
  return 'general';
}
