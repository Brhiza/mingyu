import { getSynastryRelationshipOption, type SynastryRelationship } from '../focus-presets';
import { resolveNatalMinor } from '../shared/natal-age';
import { promptSynastryNames } from '../../prompt/prompt-question';
import type { ParsedQuestionContext } from '../question-context';
import type { DigestRecord } from './types';

export type Pair<T> = { person1?: T; person2?: T };
type PartialBirth = { year?: number; month?: number; day?: number; birth?: { year?: number; month?: number; day?: number } };

export function parties(rec: DigestRecord, ctx: ParsedQuestionContext, useInput = true) {
  const input = rec.input as (Pair<{ name?: string } & PartialBirth> & { relationship?: SynastryRelationship; referenceTime?: string }) | undefined;
  const b1 = input?.person1?.birth ?? input?.person1;
  const b2 = input?.person2?.birth ?? input?.person2;
  const birth1 = typeof b1?.year === 'number' ? { ...b1, year: b1.year } : undefined;
  const birth2 = typeof b2?.year === 'number' ? { ...b2, year: b2.year } : undefined;
  const refIso = input?.referenceTime
    ?? (rec.compatibility as { fortuneComparison?: { referenceTime?: string } } | undefined)?.fortuneComparison?.referenceTime;
  const isMinor = resolveNatalMinor([birth1, birth2], refIso, ctx.rawQuestion);
  let rel = (useInput ? input?.relationship : undefined) ?? ctx.synastryRelationship ?? 'general';
  if (isMinor && rel === 'marriage') rel = 'children';
  const label = getSynastryRelationshipOption(rel).tagLabel;
  const { person1: p1, person2: p2 } = promptSynastryNames(input);
  const rename = (text: string) => text.replace(/第一人|第二人/g, (name) => name === '第一人' ? p1 : p2);
  return { rel, label, p1, p2, rename, isMinor };
}
