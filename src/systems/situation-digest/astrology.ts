import rules from './field-rules.json';
import { CLASSICAL_PLANETS, WESTERN_PLANET_NAMES_ZH } from '../astrology/constants';
import { arrayField, digestFields, extractDigest, textField } from './fields';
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
  return extractDigest({
    sect: basis?.dayChart ? '昼盘' : '夜盘', asc: asc ? `上升${asc.sign}` : '',
    sun: sun ? `、太阳${sun.sign}${sun.house}宫` : '', moon: moon ? `、月亮${moon.sign}${moon.house}宫` : '',
    natal: selected.slice(0, 4).map((a) =>
      `${names[a.first ?? ''] ?? a.first}${a.name ?? ''}${names[a.second ?? ''] ?? a.second}${angularDistance(a.deviation)}`).join('；'),
    transit: events.slice(0, 2).map((a) => `行运${a.movingName}${a.label}本命${a.natalName}${angularDistance(a.deviation)}`).join('；'),
  }, rules.astrolabe);
}

export function digestQizheng(rec: DigestRecord): string[] {
  const roles = rec.enNan as { mingZhu?: string; enStars?: string[]; nanStars?: string[];
    interactions?: Array<{ role?: string; star?: string; aspect?: string }> } | undefined;
  const aspects = arrayField<{ star1?: string; star2?: string; type?: string; orb?: number }>(rec.aspects)
    .filter(({ star1, star2, orb }) => typeof orb === 'number'
      && !((star1?.startsWith('罗睺') && star2?.startsWith('计都')) || (star1?.startsWith('计都') && star2?.startsWith('罗睺'))))
    .sort((a, b) => (a.orb ?? 99) - (b.orb ?? 99)).slice(0, 3);
  return extractDigest({
    mingDu: rec.mingDu, ruler: rec.mingZhu ?? roles?.mingZhu ?? '',
    roles: roles ? `；恩星[${(roles.enStars ?? []).join('、')}]、难星[${(roles.nanStars ?? []).join('、')}]` : '',
    interactions: roles?.interactions?.slice(0, 3).map((i) => `${i.role}${i.star}${i.aspect}命主`).join('；'),
    aspects: aspects.map((a) => `${a.star1}${a.type}${a.star2}${angularDistance(a.orb)}`).join('；'),
  }, rules.qizheng);
}

export function digestAstrologyRange(rec: DigestRecord): string[] {
  const range = rec.range as { totalSeconds?: number; startIndex?: number; endIndex?: number; complete?: boolean } | undefined;
  const count = arrayField(rec.branches).length;
  const start = range?.startIndex ?? 0, end = range?.endIndex ?? start;
  const page = end > start ? `（第 ${start}–${end - 1} 秒）` : '';
  const status = range?.complete && count === 1 ? '全区间盘面骨架稳定无跳宫切换' : `本页包含 ${count} 个分支`;
  return digestFields([
    ['出生范围概览', `本页覆盖 ${end - start} 秒${page}，全区间共 ${range?.totalSeconds ?? end} 秒；${status}。`],
    ['核对要点', count >= 2 && '严禁私自选盘，须对照各分支命宫/宫位切换与共同稳定特征。'],
  ]);
}

export function digestVedic(rec: DigestRecord): string[] {
  const yogas = (rec.yogas as { verifiedList?: Array<{ zhName?: string; present?: boolean }> } | undefined)?.verifiedList ?? [];
  const active = yogas.filter((y) => y.present).map((y) => y.zhName).filter(Boolean).slice(0, 3).join('、');
  const dasha = (rec.dashas as { active?: { vimshottari?: { maha?: string; antar?: string } } | null } | undefined)?.active?.vimshottari;
  return extractDigest({ lagna: rec.lagna, yogas: active || '无重点大格', dasha: dasha ? `；当前大运 ${dasha.maha}/${dasha.antar}` : '' }, rules.vedic);
}

export const digestSuyao = (rec: DigestRecord): string[] => extractDigest(rec, rules.suyao);

export function digestHorary(rec: DigestRecord): string[] {
  const planet = (value: unknown) => {
    const name = textField(value);
    const key = name.toLowerCase();
    return (CLASSICAL_PLANETS as readonly string[]).includes(key) ? WESTERN_PLANET_NAMES_ZH[key] : name;
  };
  const moon = (rec.voidOfCourse as { isVoid?: boolean } | undefined)?.isVoid ? '空亡' : '有传相';
  const count = arrayField(rec.strictures).length;
  return extractDigest({ asc: rec.asc, querent: planet(rec.querentLord), quesited: planet(rec.quesitedLord),
    moon, strictures: count ? `，审盘警示 ${count} 项` : '，盘面有效' }, rules.horary);
}

export function digestHumanDesign(rec: DigestRecord): string[] {
  const channels = arrayField<{ id?: string }>(rec.definedChannels).map((channel) => channel.id).filter(Boolean).join('、');
  return extractDigest({ ...rec, channels: channels || '无（全开放反映者）' }, rules.humanDesign);
}
