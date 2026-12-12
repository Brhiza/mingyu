import {
  EARTHLY_BRANCHES,
  HEAVENLY_STEMS,
  SIXTY_CYCLE,
  type HeavenlyStem,
} from '../../../systems/shared/ganzhi-constants';
import { OPEN_CASE_PICKER_EVENT } from '../../workspace-events';
import { BIRTH_TIME_OPTIONS, createDefaultPersonalCase, getTimeIndexFromClock, PersonalCaseConflictError, savePersonalCaseDrafts, savePersonalCaseTargets, type PersonalCase, type PersonalCaseSaveDraft } from '../../../web/workspace/cases-store';
import type { ValidationResult } from '../../../web/workspace/case-birth';

export type PersonRole = 'self' | 'partner';
export type PersonInputMode = 'solar' | 'lunar' | 'pillars';

// Keep the opening revision with drafts that move between roles or screens.
const caseBaselines = new WeakMap<Partial<PersonalCase>, PersonalCase>();

export const getPersonDraftBase = (person: Partial<PersonalCase>) => caseBaselines.get(person);

export function copyPersonDraft(
  person: PersonalCase, patch: Partial<PersonalCase> = {}, baseCase = getPersonDraftBase(person),
): PersonalCase {
  const draft = { ...person, ...patch };
  if (baseCase) caseBaselines.set(draft, baseCase);
  return draft;
}

export function openingCaseSnapshot(draft: Partial<PersonalCase> | undefined, normalized: PersonalCase) {
  if (normalized.isTemporary || normalized.id === 'temporary') return undefined;
  return (draft && getPersonDraftBase(draft)) ?? structuredClone(normalized);
}
export function normalizeInitialPerson(initialCase: Partial<PersonalCase> | undefined, forcePrecise: boolean) {
  const next = createDefaultPersonalCase({ ...initialCase, ...(forcePrecise && { useTrueSolarTime: true }) });
  if (forcePrecise && (next.birthHour === '' || next.birthMinute === '')) {
    next.birthHour = '12';
    next.birthMinute = '00';
    next.timeIndex = getTimeIndexFromClock(12, 0);
  }
  return next;
}

export function deriveInputMode(person: PersonalCase): PersonInputMode {
  return person.reverseSource ? 'pillars' : person.calendar === 'lunar' ? 'lunar' : 'solar';
}

export const emptyBirthClock = { birthHour: '', birthMinute: '', birthSecond: '' };
export function makeBirthClockPatch(birthHour: string, birthMinute: string): Partial<PersonalCase> {
  const timeIndex = getTimeIndexFromClock(Number(birthHour), Number(birthMinute));
  return { birthHour, birthMinute, birthSecond: '0', ...(timeIndex >= 0 && { timeIndex }) };
}

export function resolveClockFromTimeIndex(timeIndex: PersonalCase['timeIndex']): { hour: string; minute: string } {
  const option = typeof timeIndex === 'number' || (typeof timeIndex === 'string' && /^\d+$/.test(timeIndex))
    ? BIRTH_TIME_OPTIONS[Number(timeIndex)]
    : undefined;
  return {
    hour: String(option?.hour ?? 12).padStart(2, '0'),
    minute: String(option?.minute ?? 0).padStart(2, '0'),
  };
}

export interface PersonFormCardHandle {
  getPerson: () => PersonalCase;
  setPerson: (next: Partial<PersonalCase>) => void;
  updatePerson: (patch: Partial<PersonalCase>) => void;
  getInputMode: () => PersonInputMode;
  setInputMode: (mode: PersonInputMode) => void;
  shouldSaveToCase: () => boolean;
  setSaveToCase: (save: boolean) => void;
  validate: () => ValidationResult;
  getSaveDraft: () => PersonalCaseSaveDraft;
  applySavedCase: (saved: PersonalCase) => void;
  saveToCasesStore: () => PersonalCase;
}

export interface PersonFormSaveChoices {
  self: boolean;
  partner: boolean;
}

export interface PersonFormWorkspaceHandle {
  selfCard: PersonFormCardHandle | null;
  partnerCard: PersonFormCardHandle | null;
  getState: () => { self: PersonalCase; partner?: PersonalCase };
  validate: () => ValidationResult;
  persistIfRequested: () => { self: PersonalCase; partner?: PersonalCase };
}

export function persistOptionalPersonCase(
  card: Pick<PersonFormCardHandle, 'shouldSaveToCase' | 'saveToCasesStore' | 'getPerson'>,
): PersonalCase {
  if (!card.shouldSaveToCase()) return card.getPerson();
  try {
    return card.saveToCasesStore();
  } catch (error) {
    if (error instanceof PersonalCaseConflictError) throw error;
    return { ...card.getPerson(), id: 'temporary', isTemporary: true };
  }
}

export function persistCompatibilityPersons(selfCard: PersonFormCardHandle, partnerCard: PersonFormCardHandle) {
  if (!selfCard.shouldSaveToCase() || !partnerCard.shouldSaveToCase()) {
    return { self: persistOptionalPersonCase(selfCard), partner: persistOptionalPersonCase(partnerCard) };
  }
  const self = selfCard.getPerson();
  const partner = partnerCard.getPerson();
  const selfId = self.isTemporary ? undefined : self.id;
  const partnerId = partner.isTemporary ? undefined : partner.id;
  const selfDraft = selfCard.getSaveDraft();
  const partnerDraft = partnerCard.getSaveDraft();
  if (selfId && selfId === partnerId) {
    const saved = savePersonalCaseDrafts([selfDraft, partnerDraft], selfId);
    selfCard.applySavedCase(saved);
    partnerCard.applySavedCase(saved);
    return { self: saved, partner: saved };
  }
  const [savedSelf, savedPartner] = savePersonalCaseTargets([
    { drafts: [selfDraft], existingId: selfId }, { drafts: [partnerDraft], existingId: partnerId },
  ]);
  selfCard.applySavedCase(savedSelf!);
  partnerCard.applySavedCase(savedPartner!);
  return { self: savedSelf!, partner: savedPartner! };
}

const FIRST_MONTH_STEM_BY_YEAR_STEM: Record<HeavenlyStem, HeavenlyStem> = {
  甲: '丙',
  乙: '戊',
  丙: '庚',
  丁: '壬',
  戊: '甲',
  己: '丙',
  庚: '戊',
  辛: '庚',
  壬: '壬',
  癸: '甲',
};

const FIRST_HOUR_STEM_BY_DAY_STEM: Record<HeavenlyStem, HeavenlyStem> = {
  甲: '甲',
  乙: '丙',
  丙: '戊',
  丁: '庚',
  戊: '壬',
  己: '甲',
  庚: '丙',
  辛: '戊',
  壬: '庚',
  癸: '壬',
};

const MONTH_BRANCHES = [...EARTHLY_BRANCHES.slice(2), ...EARTHLY_BRANCHES.slice(0, 2)] as const;

function buildPillarCycleOptions(firstStem: HeavenlyStem, branches: readonly string[]): string[] {
  const firstIdx = HEAVENLY_STEMS.indexOf(firstStem);
  return branches.map(
    (branch, offset) => `${HEAVENLY_STEMS[(firstIdx + offset) % HEAVENLY_STEMS.length]}${branch}`,
  );
}

/** 五虎遁：根据年柱返回有效的 12 个月柱。 */
export function getBaziMonthPillarOptions(yearPillar: string): string[] {
  if (!yearPillar || !SIXTY_CYCLE.includes(yearPillar)) return [];
  const stem = yearPillar[0] as HeavenlyStem;
  return buildPillarCycleOptions(FIRST_MONTH_STEM_BY_YEAR_STEM[stem], MONTH_BRANCHES);
}

/** 五鼠遁：根据日柱返回有效的 12 个时柱。 */
export function getBaziHourPillarOptions(dayPillar: string): string[] {
  if (!dayPillar || !SIXTY_CYCLE.includes(dayPillar)) return [];
  const stem = dayPillar[0] as HeavenlyStem;
  return buildPillarCycleOptions(FIRST_HOUR_STEM_BY_DAY_STEM[stem], EARTHLY_BRANCHES);
}

/**
 * 当外部未传入 `onRequestCasePicker` 时，唤醒工作台全局「个人档案」右侧抽屉。
 */
export function openCasePickerModal(options: {
  roleLabel?: string;
  activeCaseId?: string | null;
  allowTemporaryOption?: boolean;
  onSelect: (selectedCase: PersonalCase, isTemporary: boolean) => void;
  onClose?: () => void;
}): { close: () => void } {
  const role: PersonRole = options.roleLabel?.includes('二') ? 'partner' : 'self';
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent(OPEN_CASE_PICKER_EVENT, {
        detail: {
          role,
          applyCase: (person: PersonalCase, isTemporary: boolean) =>
            options.onSelect(person, isTemporary),
        },
      }),
    );
  }
  return {
    close: () => {
      options.onClose?.();
    },
  };
}
