import { arrayField, digestFields, textField } from './fields';
import type { DigestRecord } from './types';

export function digestYapai(rec: DigestRecord): string[] {
  type Group = { nameZh?: string; result?: { nameZh?: string; grade?: string; openings?: number } };
  const items = arrayField<Group>(rec.groups);
  if (!items.length) return [];
  const base = [`牙牌主线：${textField(rec.spreadNameZh, '牙牌神数')} — ${items.map(({ nameZh, result }) => `${nameZh ?? ''}·${result?.nameZh ?? ''}${result?.openings === 0 ? '(零开，另行处理)' : result?.grade ? `(${result.grade})` : ''}`).join(' · ')}。`];
  const totalPips = typeof rec.totalPips === 'number' ? rec.totalPips : undefined;
  const classical = rec.classical as { totalOpenings?: number; rounds?: Array<{ openings?: number; grade?: string }> } | undefined;
  const roundsSummary = classical?.rounds?.length
    ? `；三轮共${classical.totalOpenings ?? classical.rounds.reduce((s, r) => s + (r.openings ?? 0), 0)}开（${classical.rounds.map((r) => r.openings === 0 ? '零开' : r.grade ?? '').filter(Boolean).join('/')}）`
    : '';
  return [
    ...base,
    ...digestFields([
      ['点数结构', (totalPips !== undefined || Boolean(roundsSummary)) && `${totalPips !== undefined ? `总${totalPips}点（红${rec.redPips ?? 0}/黑${rec.blackPips ?? 0}）` : ''}${roundsSummary}。`],
    ]),
  ];
}
