import rules from './field-rules.json';
import { digestFields, extractDigest, textField } from './fields';
import type { DigestRecord } from './types';

type Name = { name?: string };
type Hexagram = { hexagram?: Name };
export function digestAlmanac(rec: DigestRecord): string[] {
  const picks = rec.recommendations as { preferredDays?: Array<{ date?: string; dayOfficer?: string; bestHours?: Name[] }>;
    secondaryDays?: unknown[]; cautionDays?: unknown[] } | undefined;
  if (!picks) return [];
  const pref = picks.preferredDays ?? [];
  const top = pref.slice(0, 3).map(({ date, dayOfficer, bestHours }) =>
    `${date}(${dayOfficer}日${bestHours?.[0]?.name ? `·${bestHours[0].name}` : ''})`).join('；');
  return digestFields([['择吉筛选', `优选 ${pref.length} 天、次选 ${picks.secondaryDays?.length ?? 0} 天、慎用 ${picks.cautionDays?.length ?? 0} 天${top ? `；首选：${top}` : ''}。`]]);
}

export const digestWuyunLiuqi = (rec: DigestRecord): string[] => extractDigest(rec, rules.wuyun);

export function digestHuangjiJingshi(rec: DigestRecord): string[] {
  const forecast = rec.forecast as { hexagrams?: { annual?: Name & { ganzhi?: string }; decade?: Hexagram;
    sixtyYear?: Hexagram; yun?: Hexagram } } | undefined;
  const h = forecast?.hexagrams;
  if (h?.annual?.name) {
    const additional = [['十年卦', h.decade], ['六十年统卦', h.sixtyYear], ['运卦', h.yun]] as const;
    const suffix = additional.flatMap(([label, item]) => item?.hexagram?.name ? [`、${label}「${item.hexagram.name}」`] : []).join('');
    return digestFields([['周期主线', `值年卦「${h.annual.name}${h.annual.ganzhi ? `·${h.annual.ganzhi}` : ''}」${suffix}。`]]);
  }
  const position = rec.position as Record<'hui' | 'yun' | 'shi', { indexInYuan?: number }> | undefined;
  if (!(position?.hui || position?.yun || position?.shi)) return [];
  const cycles = [['hui', '会'], ['yun', '运'], ['shi', '世']] as const;
  return digestFields([['周期坐标', cycles.map(([key, label]) => `第${position[key]?.indexInYuan ?? '?'}${label}`).join('、') + '。']]);
}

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

export function digestInstant(rec: DigestRecord): string[] {
  const basis = rec.basis as { localDateTime?: string } | undefined;
  const bazi = rec.bazi as { pillars?: Record<string, { ganZhi?: string }>; patternOverview?: { pattern?: string } } | undefined;
  const ziwei = rec.ziwei as { soulBranch?: string; fiveElementsClass?: string } | undefined;
  const astro = rec.astrolabe as { points?: Array<{ id?: string; sign?: string }> } | undefined;
  const qz = rec.qizheng as { mingGong?: number | string; mingZhu?: string;
    twelvePalaces?: Array<{ signIndex?: number; signBranch?: string }> } | undefined;
  const mingBranch = typeof qz?.mingGong === 'number'
    ? qz.twelvePalaces?.find((palace) => palace.signIndex === qz.mingGong)?.signBranch
    : qz?.mingGong;
  const parts = [
    bazi?.pillars && `即时四柱 ${['year', 'month', 'day', 'hour'].map((key) => bazi.pillars?.[key]?.ganZhi ?? '').join(' ')}（${bazi.patternOverview?.pattern ?? ''}）`,
    ziwei?.soulBranch && `即时紫微命宫${ziwei.soulBranch}（${ziwei.fiveElementsClass ?? ''}）`,
    astro?.points && `即时星盘太阳${astro.points.find((p) => p.id === 'sun')?.sign ?? ''}、月亮${astro.points.find((p) => p.id === 'moon')?.sign ?? ''}`,
    mingBranch && `即时七政命宫${mingBranch}宫（命主${qz?.mingZhu ?? ''}）`,
  ].filter(Boolean);
  const normalizedBasis = basis?.localDateTime ? { ...basis, localDateTime: basis.localDateTime.replace('T', ' ') } : basis;
  return extractDigest({ basis: normalizedBasis, summary: parts.join('；') || undefined }, rules.instant);
}

export function digestMaya(rec: DigestRecord): string[] {
  return typeof rec.kin === 'number' && rec.kin && textField(rec.fullName) ? extractDigest(rec, rules.maya) : [];
}
