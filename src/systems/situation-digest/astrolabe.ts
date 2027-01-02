import rules from './field-rules.json';
import { astroDignityLabels } from '../astrology/constants';
import { arrayField, extractDigest } from './fields';
import type { DigestRecord } from './types';

type Point = { id?: string; name?: string; sign?: string; house?: number };
type Aspect = { first?: string; second?: string; name?: string; deviation?: number };
const major = new Set(['合相', '冲相', '刑相', '拱相', '六合']);
const core = new Set(['sun', 'moon', 'mercury', 'venus', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune', 'pluto', 'asc', 'mc']);
const angularDistance = (value?: number) => `(${(value ?? 0).toFixed(1)}°)`;

export function digestAstrolabe(rec: DigestRecord): string[] {
  const basis = rec.basis as { dayChart?: boolean } | undefined;
  const points = arrayField<Point>(rec.points);
  const asc = arrayField<Point>(rec.angles).find((p) => p?.id === 'asc' || (typeof p?.name === 'string' && p.name.includes('上升')));
  const sun = points.find((p) => p?.id === 'sun'), moon = points.find((p) => p?.id === 'moon');
  const names = Object.fromEntries(points.flatMap((p) => typeof p?.id === 'string' && typeof p.name === 'string' ? [[p.id, p.name]] : []));
  const ordered = arrayField<Aspect>(rec.aspects).filter((a) => Number.isFinite(a?.deviation))
    .sort((a, b) => (a.deviation ?? 99) - (b.deviation ?? 99));
  const majorAspects = ordered.filter((a) => major.has(a.name ?? ''));
  const preferred = majorAspects.filter((a) => core.has(a.first ?? '') && core.has(a.second ?? ''));
  const selected = preferred.length >= 2 ? preferred.concat(majorAspects.filter((a) => !preferred.includes(a)))
    : majorAspects.length ? majorAspects : ordered;
  const transit = (rec.flow as { transit?: { aspects?: unknown } } | undefined)?.transit;
  const events = arrayField<{ movingName?: string; natalName?: string; label?: string; deviation?: number }>(transit?.aspects)
    .filter((a) => Number.isFinite(a?.deviation)).sort((a, b) => (a.deviation ?? 99) - (b.deviation ?? 99));
  const elements = arrayField<{ label?: string; members?: unknown[] }>((rec.distributions as { elements?: unknown } | undefined)?.elements);
  const domElem = elements.filter((e) => (e.members?.length ?? 0) >= 4).map((e) => `${e.label}${e.members!.length}星`).join('、');
  const weakElem = elements.filter((e) => (e.members?.length ?? 0) <= 1).map((e) => `${e.label}${e.members!.length ?? 0}`).join('、');
  type MajorReception = { mutual: boolean; mutualTypes?: ('domicile' | 'exaltation' | 'mixed')[] };
  const mutual = arrayField<MajorReception>((rec.classicalDignities as { receptions?: unknown } | undefined)?.receptions)
    .filter(r => r.mutual);
  const pairs = new Map<string, number>();
  for (const reception of mutual) {
    // A pair may qualify by more than one dignity. Count it only once.
    const labels = reception.mutualTypes?.map(kind => astroDignityLabels[kind]).join('／') || '主要尊贵';
    pairs.set(labels, (pairs.get(labels) ?? 0) + 1);
  }
  const baseLines = extractDigest({
    sect: basis?.dayChart ? '昼盘' : '夜盘', asc: asc ? `上升${asc.sign}` : '',
    sun: sun ? `、太阳${sun.sign}${sun.house}宫` : '', moon: moon ? `、月亮${moon.sign}${moon.house}宫` : '',
    natal: selected.slice(0, 4).map((a) =>
      `${names[a.first ?? ''] ?? a.first}${a.name ?? ''}${names[a.second ?? ''] ?? a.second}${angularDistance(a.deviation)}`).join('；'),
    transit: events.slice(0, 2).map((a) => `行运${a.movingName}${a.label}本命${a.natalName}${angularDistance(a.deviation)}`).join('；'),
  }, rules.astrolabe);
  const structParts = [
    domElem ? `主导${domElem}` : '',
    weakElem ? `偏弱${weakElem}` : '',
    ...Array.from(pairs, ([kind, n]) => `${kind}互容 ${n} 组`),
  ].filter(Boolean);
  if (!structParts.length) return baseLines;
  const extraLine = `元素与互容：${structParts.join('；')}。`;
  return baseLines.length > 1 ? [baseLines[0]!, extraLine, ...baseLines.slice(1)] : [...baseLines, extraLine];
}
