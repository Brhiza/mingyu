import { digestFields, textField } from './fields';
import type { DigestRecord } from './types';

export function digestTaiyi(rec: DigestRecord): string[] {
  const ju = rec.bureau ?? rec.juNumber ?? rec.ju;
  const pos = textField(rec.taiyiPosition);
  const counts = [['主算', rec.lordCount ?? rec.hostCount ?? rec.zhuSuan],
    ['客算', rec.guestCount ?? rec.keSuan], ['定算', rec.setCount ?? rec.fixedCount ?? rec.dingSuan]];
  const parts = [
    ju !== undefined && `${textField(rec.yinYang)}${ju}局${pos ? `（太乙落${pos}）` : ''}`,
    ...counts.map(([label, value]) => value === undefined ? '' : `${label}${value}`),
  ].filter(Boolean);
  const adjudication = rec.adjudication as { outcome?: string; initiative?: string } | undefined;
  const verdict = [adjudication?.outcome, adjudication?.initiative].filter(Boolean).join('、');
  return digestFields([['主客定局', parts.length > 0 && `${parts.join('、')}${verdict ? `；裁定${verdict}` : ''}。`]]);
}
