import rules from './field-rules.json';
import { digestFields, extractDigest, textField } from './fields';
import type { DigestRecord } from './types';

export function digestMaya(rec: DigestRecord): string[] {
  if (typeof rec.kin !== 'number' || !rec.kin || !textField(rec.fullName)) return [];
  const base = extractDigest(rec, rules.maya);
  const py = rec.personalYear as { status?: string; personalYearKin?: number; node?: { fullName?: string } } | undefined;
  const comp = rec.composite as { relationshipHints?: string[]; candidates?: unknown[] } | undefined;
  const candidate = rec.natalKinCandidates || comp?.candidates ? '闰日时辰未定，以下按午前候选。' : '';
  const tags = [
    rec.isGap ? '星系激活门(GAP)' : '',
    rec.isMysticColumn ? '中央神秘脊柱' : '',
    py?.status === 'active' && py.personalYearKin ? `流年 Kin ${py.personalYearKin} ${py.node?.fullName ?? ''}` : '',
    comp?.relationshipHints?.[0]?.replace(/[。.]+\s*$/u, '') ?? '',
  ].filter(Boolean);
  return [
    ...(candidate ? [candidate] : []),
    ...base,
    ...digestFields([
      ['共时特征', tags.length > 0 && `${tags.join('；')}。`],
    ]),
  ];
}
