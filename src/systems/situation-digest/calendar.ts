import rules from './field-rules.json';
import { digestFields, extractDigest, textField } from './fields';
import type { DigestRecord } from './types';
import {
  partitionAlmanacSecondaryDays,
  resolveAlmanacFocusSearchTerms,
  type AlmanacDayLike,
} from '../almanac/adjudication';
import {
  evaluateWuyunDepressionsAndRevenge,
  type WuyunDepressionRevengeAnalysis,
} from '../wuyun/shengfu';

type Name = { name?: string };
type Hexagram = { hexagram?: Name };
export function digestAlmanac(rec: DigestRecord, question = ''): string[] {
  const picks = rec.recommendations as { preferredDays?: Array<{ date?: string; dayOfficer?: string; bestHours?: Name[] }>;
    secondaryDays?: Array<{ date: string }>; cautionDays?: unknown[] } | undefined;
  if (!picks) return [];
  const pref = picks.preferredDays ?? [];
  const daysList = Array.isArray(rec.days) ? (rec.days as AlmanacDayLike[]) : [];
  const daysByDate = new Map(daysList.map((d) => [d.date, d] as const));
  const topicLabel = typeof rec.topicLabel === 'string' ? rec.topicLabel : '';
  const { extraSearchTerms } = resolveAlmanacFocusSearchTerms(topicLabel, question);
  const { normalSecondary, emergencySecondary } = partitionAlmanacSecondaryDays(
    picks.secondaryDays ?? [],
    daysByDate,
    extraSearchTerms,
  );
  const top = pref.slice(0, 3).map(({ date, dayOfficer, bestHours }) =>
    `${date}(${dayOfficer}日${bestHours?.[0]?.name ? `·${bestHours[0].name}` : ''})`).join('；');
  const secText = emergencySecondary.length
    ? `次选 ${normalSecondary.length} 天（另应急兜底 ${emergencySecondary.length} 天）`
    : `次选 ${normalSecondary.length} 天`;
  return digestFields([['择吉筛选', `优选 ${pref.length} 天、${secText}、慎用 ${picks.cautionDays?.length ?? 0} 天${top ? `；首选：${top}` : ''}。`]]);
}

export function digestWuyunLiuqi(rec: DigestRecord): string[] {
  const chart = (rec.chart as DigestRecord | undefined) ?? rec;
  const base = extractDigest(chart, rules.wuyun);
  let analysis = rec.depressionRevenge as WuyunDepressionRevengeAnalysis | undefined;
  if (!analysis && chart.annualMovement && chart.sitian && chart.zaiquan && chart.annualRelation && chart.movementSteps && chart.qiSteps) {
    try {
      analysis = evaluateWuyunDepressionsAndRevenge(
        chart as unknown as Parameters<typeof evaluateWuyunDepressionsAndRevenge>[0],
      );
    } catch {
      analysis = undefined;
    }
  }
  if (!analysis) return base;
  const { shengFu, depression } = analysis;
  const sfDesc = shengFu.strength === '太过'
    ? `乘所胜${shengFu.excessOvercomesElement}，极亢防子气${shengFu.revengeElement}复`
    : `胜气${shengFu.victoryElement}易来乘，胜甚则子气${shengFu.revengeElement}来复`;
  const steps = shengFu.revengeQiSteps.length ? `（潜在复气客气见第${shengFu.revengeQiSteps.join('、')}之气，须胜甚方动）` : '';
  const triggers = depression.depressionTriggers.length ? `；触发：${depression.depressionTriggers.join('；')}` : '';
  return [
    ...base,
    ...digestFields([
      ['五郁胜复', `${sfDesc}${steps}；治则「${depression.rule.treatmentPrinciple}」${triggers}。`],
    ]),
  ];
}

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
