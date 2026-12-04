import type { PersonalCase } from './cases-store';

export interface TimeReverseTarget {
  targetCaseId: string | null;
  targetCaseUpdatedAt: string | null;
}

export function bindTimeReverseTarget(person?: Partial<PersonalCase>): TimeReverseTarget {
  return {
    targetCaseId: person?.isTemporary || person?.id === 'temporary' ? null : person?.id ?? null,
    targetCaseUpdatedAt: person?.updatedAt ?? null,
  };
}

export function matchesTimeReverseTarget(target: TimeReverseTarget, other: TimeReverseTarget): boolean {
  return target.targetCaseId === other.targetCaseId && target.targetCaseUpdatedAt === other.targetCaseUpdatedAt;
}

