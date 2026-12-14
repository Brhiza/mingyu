import { arrayField, digestFields, textField } from './fields';
import type { DigestRecord } from './types';

export function digestSsgw(rec: DigestRecord): string[] {
  const title = textField(rec.title, (rec.lot as { title?: string } | undefined)?.title);
  if (!title) return [];
  const clean = title.trim();
  const num = typeof rec.number === 'number' ? rec.number : undefined;
  const prefix = num && !/^第.+签/u.test(clean) ? `第${num}签 ` : '';
  const details = rec.details as Record<string, string> | undefined;
  const stripTail = (s?: string) => s?.trim().replace(/[。.]+\s*$/u, '') ?? '';
  const core = stripTail(details?.['此签核心']) || stripTail(details?.['核心寓意']);
  const palace = stripTail(details?.['宫位']);
  return digestFields([
    ['灵签主线', `${prefix}${clean.replace(/[。.]+\s*$/u, '')}。`],
    ['签意要点', (palace || core) && `${[palace ? `${palace}宫` : '', core].filter(Boolean).join('；')}。`],
  ]);
}

export function digestSanshanShengbei(rec: DigestRecord): string[] {
  const base = rec.base as { juNumber?: number } | undefined;
  const target = rec.target as { juNumber?: number; tripod?: { name?: string } } | undefined;
  const evolution = rec.evolution as { mode?: string; trend?: string; recastTraces?: Array<{ seat?: string; finalLabel?: string; status?: string }> } | undefined;
  const final = (rec.patrol as { final?: { name?: string; stance?: string } } | undefined)?.final;
  if (!base?.juNumber || !target?.juNumber || !final?.name) return [];
  const ju = base.juNumber === target.juNumber ? `第${base.juNumber}局` : `第${base.juNumber}局→第${target.juNumber}局`;
  const unsettled = evolution?.recastTraces?.some((t) => t.status === 'pending' || t.status === 'suspended');
  const traces = evolution?.recastTraces?.map((t) => `${t.seat}→${t.finalLabel}`).join('、');
  return digestFields([
    ['圣筶主线', `${ju}（${target.tripod?.name ?? ''}），${unsettled ? '暂列' : '终取'}「${final.name}」（${final.stance ?? ''}），${evolution?.mode ?? ''}·${evolution?.trend ?? ''}${traces ? `；活眼：${traces}` : ''}。`],
  ]);
}

export function digestZhuge(rec: DigestRecord): string[] {
  const num = typeof rec.number === 'number' ? rec.number : undefined;
  const interp = rec.interpretation as { condition?: string } | undefined;
  if (rec.mode === 'coins') {
    const name = textField(rec.name);
    const grade = textField(rec.grade);
    const draws = arrayField<{ polarity?: string }>(rec.draws);
    const yang = draws.filter((d) => d.polarity === '阳').length;
    const balance = draws.length ? `，${yang}阳${draws.length - yang}阴` : '';
    return digestFields([['神数铜钱主线', Boolean(num || name) && `${num ? `第${num}卦` : ''}${name ? ` ${name}` : ''}${grade ? `（${grade}${balance}）` : ''}。`]]);
  }
  const summary = textField(rec.sourceSummary)?.replace(/[。.]\s*$/u, '');
  const sign = rec.sign as { poem?: string } | undefined;
  const cond = interp?.condition?.trim();
  return digestFields([
    ['神数主线', (sign?.poem || summary) && `${num ? `第${num}签` : '诸葛神数'}${summary ? `（${summary}）` : ''}。`],
    ['应事条件', cond ? `${cond.replace(/[。.]\s*$/u, '')}。` : undefined],
  ]);
}
