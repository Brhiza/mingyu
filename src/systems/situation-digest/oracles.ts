import { digestFields, textField } from './fields';
import type { DigestRecord } from './types';

export function digestSsgw(rec: DigestRecord): string[] {
  const title = textField(rec.title, (rec.lot as { title?: string } | undefined)?.title);
  if (!title) return [];
  const clean = title.trim();
  const num = typeof rec.number === 'number' ? rec.number : undefined;
  const core = (rec.details as Record<string, string> | undefined)?.['此签核心'];
  const prefix = num && !/^第.+签/u.test(clean) ? `第${num}签 ` : '';
  return digestFields([['灵签主线', `${prefix}${clean}${core ? `（${core}）` : ''}。`]]);
}

export function digestSanshanShengbei(rec: DigestRecord): string[] {
  const base = rec.base as { juNumber?: number } | undefined;
  const target = rec.target as { juNumber?: number; tripod?: { name?: string } } | undefined;
  const evolution = rec.evolution as { mode?: string; trend?: string; recastTraces?: Array<{ seat?: string; finalLabel?: string }> } | undefined;
  const final = (rec.patrol as { final?: { name?: string; stance?: string } } | undefined)?.final;
  const climate = rec.climate as { name?: string; nature?: string } | undefined;
  if (!base?.juNumber || !target?.juNumber || !final?.name) return [];
  const ju = base.juNumber === target.juNumber ? `第${base.juNumber}局` : `第${base.juNumber}局→第${target.juNumber}局`;
  const traces = evolution?.recastTraces?.map((t) => `${t.seat}→${t.finalLabel}`).join('、');
  return digestFields([
    ['圣筶主线', `${ju}（${target.tripod?.name ?? ''}），终取「${final.name}」（${final.stance ?? ''}），${evolution?.mode ?? ''}·${evolution?.trend ?? ''}${traces ? `；活眼：${traces}` : ''}。`],
    ['界石气候', climate?.name && `${climate.name}（${climate.nature ?? ''}）。`],
  ]);
}

export function digestZhuge(rec: DigestRecord): string[] {
  const num = typeof rec.number === 'number' ? rec.number : undefined;
  if (rec.mode === 'coins') {
    const name = textField(rec.name);
    const grade = textField(rec.grade);
    return digestFields([['神数铜钱主线', Boolean(num || name) && `${num ? `第${num}卦` : ''}${name ? ` ${name}` : ''}${grade ? `（${grade}）` : ''}。`]]);
  }
  const summary = textField(rec.sourceSummary);
  const sign = rec.sign as { poem?: string } | undefined;
  return digestFields([['神数主线', (sign?.poem || summary) && `${num ? `第${num}签` : '诸葛神数'}${summary ? `（${summary}）` : ''}。`]]);
}
