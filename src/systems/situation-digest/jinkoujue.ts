import rules from './field-rules.json';
import { arrayField, extractDigest } from './fields';
import type { DigestRecord } from './types';

type Evidence = { counterEvidenceFacts?: Array<{ promptText?: string }> };

export function digestJinkoujue(rec: DigestRecord): string[] {
  const position = (rec.yinYangUse as { usePosition?: string } | undefined)?.usePosition;
  const warning = (rec.evidenceAnalysis as Evidence | undefined)?.counterEvidenceFacts?.[0]?.promptText;
  return extractDigest({
    ...(rec.positions as DigestRecord | undefined), use: position ? `；以${position}发用` : '',
    moves: arrayField<{ name?: string }>(rec.movements).map((item) => item.name).filter(Boolean).join('、'),
    warning: warning?.replace('，力量条件偏弱', ''),
  }, rules.jinkoujue);
}
