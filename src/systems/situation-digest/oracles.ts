import type { DigestRecord } from './types';

export function digestSsgw(rec: DigestRecord): string[] {
  const lines: string[] = [];
  const title = typeof rec.title === 'string' ? rec.title : (rec.lot as { title?: string } | undefined)?.title;
  const num = typeof rec.number === 'number' ? rec.number : undefined;
  const core = (rec.details as Record<string, string> | undefined)?.['此签核心'];
  if (title) {
    const cleanTitle = title.trim();
    const prefix = num && !/^第.+签/u.test(cleanTitle) ? `第${num}签 ` : '';
    lines.push(`灵签主线：${prefix}${cleanTitle}${core ? `（${core}）` : ''}。`);
  }
  return lines;
}

export function digestSanshanShengbei(rec: DigestRecord): string[] {
  const lines: string[] = [];
  const base = rec.base as { juNumber?: number; tripod?: { name?: string }; balance?: number } | undefined;
  const target = rec.target as { juNumber?: number; tripod?: { name?: string }; balance?: number } | undefined;
  const evolution = rec.evolution as { mode?: string; trend?: string; recastTraces?: Array<{ seat?: string; finalLabel?: string }> } | undefined;
  const patrol = rec.patrol as { final?: { name?: string; stance?: string } } | undefined;
  const climate = rec.climate as { name?: string; nature?: string } | undefined;
  if (base?.juNumber && target?.juNumber && patrol?.final?.name) {
    const juSpan = base.juNumber === target.juNumber ? `第${base.juNumber}局` : `第${base.juNumber}局→第${target.juNumber}局`;
    const liveHint = evolution?.recastTraces?.length
      ? `；活眼：${evolution.recastTraces.map((t) => `${t.seat}→${t.finalLabel}`).join('、')}`
      : '';
    lines.push(
      `圣筶主线：${juSpan}（${target.tripod?.name ?? ''}），终取「${patrol.final.name}」（${patrol.final.stance ?? ''}），${evolution?.mode ?? ''}·${evolution?.trend ?? ''}${liveHint}。`,
    );
    if (climate?.name) {
      lines.push(`界石气候：${climate.name}（${climate.nature ?? ''}）。`);
    }
  }
  return lines;
}

export function digestZhuge(rec: DigestRecord): string[] {
  const lines: string[] = [];
  if (rec.mode === 'coins') {
    const num = typeof rec.number === 'number' ? rec.number : undefined;
    const name = typeof rec.name === 'string' ? rec.name : '';
    const grade = typeof rec.grade === 'string' ? rec.grade : '';
    if (num || name) {
      lines.push(`神数铜钱主线：${num ? `第${num}卦` : ''}${name ? ` ${name}` : ''}${grade ? `（${grade}）` : ''}。`);
    }
    return lines;
  }
  const sign = rec.sign as { poem?: string } | undefined;
  const num = typeof rec.number === 'number' ? rec.number : undefined;
  const summary = typeof rec.sourceSummary === 'string' ? rec.sourceSummary : '';
  if (sign?.poem || summary) {
    lines.push(`神数主线：${num ? `第${num}签` : '诸葛神数'}${summary ? `（${summary}）` : ''}。`);
  }
  return lines;
}
