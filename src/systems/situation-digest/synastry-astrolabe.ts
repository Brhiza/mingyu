import { sanitizeMinorRomanceWording } from '../minor-guard';
import type { ParsedQuestionContext } from '../question-context';
import { arrayField, digestFields } from './fields';
import { parties } from './synastry-shared';
import type { DigestRecord } from './types';

const classicalSynastryPoints = new Set(['太阳', '月亮', '水星', '金星', '火星', '木星', '土星', '上升', '中天', '下降', '天底']);

export function digestAstrolabeSynastry(rec: DigestRecord, ctx: ParsedQuestionContext): string[] {
  const { label, p1, p2, isMinor } = parties(rec, ctx, false);
  const aspects = [...arrayField<{ person1Name?: string; person2Name?: string; label?: string; deviation?: number }>(rec.aspects)]
    .sort((a, b) => (a.deviation ?? 99) - (b.deviation ?? 99));
  const personal = aspects.filter((a) =>
    classicalSynastryPoints.has(a.person1Name ?? '') && classicalSynastryPoints.has(a.person2Name ?? ''));
  const top = (personal.length ? personal : aspects).slice(0, 3).map((a) =>
    `${p1}${a.person1Name ?? ''}与${p2}${a.person2Name ?? ''}${a.label ?? ''}${typeof a.deviation === 'number' ? `(${a.deviation.toFixed(1)}°)` : ''}`).join('；');
  const counts = rec.counts as { matchedAspects?: number; returnedAspects?: number } | undefined;
  const suffix = top ? `（${personal.length ? '紧密个人相位' : '紧密跨盘相位'}：${top}）` : '';
  const receptions = arrayField(rec.receptions).length;
  const composite = rec.composite as { ascendant?: { sign?: string }; totalAspects?: number } | undefined;
  const annualSync = rec.annualSync as {
    startYear?: number; endYear?: number;
    years?: Array<{ year?: number; sharedBodies?: string[]; validFrom?: string | null }>;
  } | undefined;
  const transits = rec.transits as {
    toPerson1?: Array<{ transitName?: string; label?: string; natalName?: string }>;
    toPerson2?: Array<{ transitName?: string; label?: string; natalName?: string }>;
  } | undefined;
  const compPart = composite?.ascendant?.sign
    ? `组合盘上升${composite.ascendant.sign}${composite.totalAspects ? `（内部相位 ${composite.totalAspects} 条）` : ''}`
    : '';
  const triggered = annualSync?.years?.filter((y) => (y.sharedBodies?.length ?? 0) > 0) ?? [];
  const syncHits = triggered
    .slice(0, 3)
    .map((y) => `${y.year}年(${y.sharedBodies!.slice(0, 2).join('/')}${y.sharedBodies!.length > 2 ? '等' + y.sharedBodies!.length + '星' : ''})`)
    .join('、');
  const syncPart = annualSync
    ? (syncHits ? `${annualSync.startYear}–${annualSync.endYear}年外行星同引动（共${triggered.length}年）：${syncHits}`
      : annualSync.years?.some(y => y.validFrom) ? '双方均已出生的有效问期内未检出同星引动' : '所选年份没有双方均已出生的有效问期')
    : transits
      ? `行运命中 ${p1}${transits.toPerson1?.length ?? 0}条 / ${p2}${transits.toPerson2?.length ?? 0}条`
      : '';
  const comboNote = [compPart, syncPart].filter(Boolean).join('；');
  const lines = digestFields([
    [`合盘场景（${label}）｜星盘互动`, `共命中 ${counts?.matchedAspects ?? aspects.length} 条主要跨盘相位，返回 ${counts?.returnedAspects ?? aspects.length} 条${suffix}。`],
    ['接纳与互容', receptions ? `检出 ${receptions} 组古典互容或接纳，关系张力较有缓冲余地。`
      : '当前计算点未见互容或接纳，重在对照落宫与相位实际互动。'],
    ['组合与同步', comboNote ? `${comboNote}。` : undefined],
  ]);
  return isMinor ? lines.map(sanitizeMinorRomanceWording) : lines;
}
