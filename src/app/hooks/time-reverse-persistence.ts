import type { TimeReverseKnownInfo } from '../../web/workspace/time-reverse';
import type { Dispatch, SetStateAction } from 'react';
import { toast } from '../../components/ui/toast';
import { PersonalCaseConflictError, savePersonalCase,
  saveTemporaryCase, trySaveTemporaryCase, type PersonalCase } from '../../web/workspace/cases-store';
import { getPersonDraftBase } from '../components/person/person-form-helpers';

export function applyShichenPatchWithPersistence(
  basePerson: PersonalCase,
  nextPatch: Partial<PersonalCase>,
  persistence: {
    upsertPersonalCase: typeof savePersonalCase;
    saveTemporaryCase?: typeof saveTemporaryCase;
    trySaveTemporaryCase?: typeof trySaveTemporaryCase;
  } = { upsertPersonalCase: savePersonalCase, trySaveTemporaryCase },
): { person: PersonalCase; caseId?: string; persisted: boolean } {
  const shouldUpdateSavedCase =
    !basePerson.isTemporary && Boolean(basePerson.id) && basePerson.id !== 'temporary';
  try {
    if (shouldUpdateSavedCase) {
      const saved = persistence.upsertPersonalCase(nextPatch, basePerson.id, getPersonDraftBase(basePerson) ?? basePerson);
      return { person: saved, caseId: saved.id, persisted: true };
    }
    const mergedDraft = { ...basePerson, ...nextPatch };
    if (persistence.trySaveTemporaryCase) {
      return persistence.trySaveTemporaryCase(mergedDraft);
    }
    const temporary = (persistence.saveTemporaryCase ?? saveTemporaryCase)(mergedDraft);
    return { person: temporary, persisted: true };
  } catch (error) {
    if (error instanceof PersonalCaseConflictError) toast.error(error.message);
    return {
      person: { ...basePerson, ...nextPatch, id: 'temporary', isTemporary: true },
      persisted: false,
    };
  }
}

export function syncShichenReverseSelfState(
  applied: { person: PersonalCase; persisted: boolean },
  actions: {
    isCompatibilityMode: boolean;
    setEphemeralSelfSeed: (person: PersonalCase | null) => void;
    setStoreRevision: Dispatch<SetStateAction<number>>;
    setCompatibilityEditSelf: (person: PersonalCase | undefined) => void;
  },
): void {
  actions.setEphemeralSelfSeed(applied.persisted ? null : applied.person);
  if (applied.persisted) actions.setStoreRevision((revision) => revision + 1);
  if (actions.isCompatibilityMode) actions.setCompatibilityEditSelf(applied.person);
}


export async function resolveTimeReversePatch(basePerson: PersonalCase, known: TimeReverseKnownInfo, shichenIndex: number): Promise<Partial<PersonalCase>> {
  const { buildTimeReverseCandidatePatch, resolveTimeReverseKnownPlace, timeReversePlacePatch } = await import('../../web/workspace/time-reverse');
  const resolved = known.selectedCandidate ? known : await resolveTimeReverseKnownPlace(known);
  const candidatePatch = known.selectedCandidate ? buildTimeReverseCandidatePatch(known.selectedCandidate) : undefined;
  const dates = Object.fromEntries((['year', 'month', 'day'] as const)
    .map((key) => [key, known[key].trim()]).filter(([, value]) => value));
  return {
    ...basePerson,
    ...(known.gender && { gender: known.gender }),
    calendar: known.calendar,
    dateType: known.calendar,
    isLeapMonth: known.calendar === 'lunar' ? known.isLeapMonth : false,
    ...dates,
    ...timeReversePlacePatch(resolved.birthPlace, resolved),
    useTrueSolarTime: false,
    timeIndex: shichenIndex,
    birthHour: '',
    birthMinute: '',
    birthSecond: '',
    birthTimeKind: undefined,
    reverseSource: null,
    timeReverseBirthRange: undefined,
    ...candidatePatch,
  };
}
