import type { PromptSubjectMeta } from './prompt-topics';

export interface PromptMeta extends PromptSubjectMeta {
  schoolReading?: string;
  /** 出生地民用参考日及周岁。null 表示无法确定实龄，禁止从运限年龄反推。 */
  referenceDay?: import('../systems/shared/fixed-offset-time').CivilDateParts;
  subjectAge?: number | null;
  uncertainTime?: boolean;
  isPaginated?: boolean;
  hasExactCrossBalance?: boolean;
}

export const DEFAULT_PROMPT_META: Readonly<PromptMeta> = Object.freeze({
  uncertainTime: false,
  hasExactCrossBalance: false,
  isPaginated: false,
});

export interface CrossSystemBalanceLike {
  dataStatus?: unknown;
  incomparable?: readonly unknown[];
  resonances?: readonly unknown[];
  tensions?: readonly unknown[];
  complements?: readonly unknown[];
}

export interface CorroborationLike {
  crossSystemBalance?: CrossSystemBalanceLike | null;
}

export function isExactCrossBalance(
  corroboration: CorroborationLike | null | undefined,
): boolean {
  const bal = corroboration?.crossSystemBalance;
  if (!bal || typeof bal !== 'object' || Array.isArray(bal)) return false;
  if (Array.isArray(bal.incomparable) && bal.incomparable.length > 0) return false;
  return bal.dataStatus === 'complete'
    || (Array.isArray(bal.resonances) && bal.resonances.length > 0)
    || (Array.isArray(bal.tensions) && bal.tensions.length > 0)
    || (Array.isArray(bal.complements) && bal.complements.length > 0);
}
