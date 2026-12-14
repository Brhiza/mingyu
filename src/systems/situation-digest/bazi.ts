import { getBaziQiongtongAdvice } from '../classics/bazi-qiongtong';
import { buildPatternRelations } from '../bazi/pattern-relations';
import { isStem, STEM_WUXING } from '../ganzhi-foundation';
import { digestFields } from './fields';
import { summarizeZiweiPatternBalanceLines } from './ziwei';
import type { DigestRecord } from './types';

function formatFilteredClimate(
  climate: ReturnType<typeof getBaziQiongtongAdvice>,
  unfavorableWuxing?: readonly string[],
): string | undefined {
  if (!climate) return undefined;
  const unfav = new Set(unfavorableWuxing ?? []);
  if (!unfav.size) {
    return `《穷通宝鉴》提示${climate.season}，优先参看 ${climate.preferredGods}（${climate.advice}）。`;
  }
  const godChars = [...climate.preferredGods].filter((ch) => isStem(ch));
  const usable = godChars.filter((ch) => !unfav.has(STEM_WUXING[ch]!));
  const taboo = godChars.filter((ch) => unfav.has(STEM_WUXING[ch]!));
  if (!taboo.length) {
    return `《穷通宝鉴》提示${climate.season}，优先参看 ${climate.preferredGods}（${climate.advice}）。`;
  }
  if (usable.length) {
    return `《穷通宝鉴》提示${climate.season}，传统参看 ${climate.preferredGods}（结合本局喜忌：优先${usable.join('、')}，${taboo.join('、')}属原局忌避须慎用）。`;
  }
  return `《穷通宝鉴》提示${climate.season}，传统参看 ${climate.preferredGods}（注意皆触原局忌避五行，须配扶抑喜用制衡，切忌单用）。`;
}

type BaziPatternInput = Parameters<typeof buildPatternRelations>[0];

function baziBalance(chart?: DigestRecord): string[] {
  if (!chart) return [];
  const { pillars, strength, patternOverview, ordinaryPattern, usefulGod } = chart as Partial<BaziPatternInput>;
  if (!pillars || !(['year', 'month', 'day', 'hour'] as const).every((key) => pillars[key]?.gan)
    || !strength?.status || !strength.tendencies || !patternOverview?.pattern
    || !patternOverview.source || !ordinaryPattern?.rule || !ordinaryPattern.candidate || !usefulGod
    || (patternOverview.source === '普通月令取格候选' && !('ordinaryRule' in patternOverview))) return [];
  const { synergies, specialPatterns, conflictChains } = buildPatternRelations({ pillars, strength, patternOverview, ordinaryPattern, usefulGod });
  return digestFields([
    ['格局协同', synergies.slice(0, 2).map((item) => item.name).join('、')],
    ['兼带外象', specialPatterns.slice(0, 2).map((item) => `${item.name}[${item.status}]`).join('、')],
    ['病药制衡', conflictChains.slice(0, 2).map((item) => `${item.conflict}（${item.rescueStatus}）`).join('；')],
  ]);
}

type Charts = { bazi?: DigestRecord; ziwei?: DigestRecord };

function readCharts(rec: DigestRecord, withZiwei: boolean): { bazi: DigestRecord; chart?: DigestRecord; natal?: DigestRecord; unknown?: DigestRecord } {
  const charts = rec.charts as Charts | undefined;
  const bazi = charts?.bazi ?? rec.bazi as DigestRecord | undefined ?? rec;
  const directChart = bazi.chart as DigestRecord | undefined ?? (bazi.pillars ? bazi : undefined);
  const unknown = bazi.unknown as DigestRecord | undefined;
  const unknownSegments = (unknown as { segments?: DigestRecord[] } | undefined)?.segments;
  const singleUnknownChart = !directChart && !withZiwei && unknownSegments?.length === 1 ? unknownSegments[0] : undefined;
  const chart = directChart ?? singleUnknownChart;
  const ziwei = withZiwei ? charts?.ziwei : undefined;
  if (!withZiwei) return { bazi, chart, unknown };
  const alignment = rec.alignment as { kind?: string; candidates?: Array<{ baziIndex: number; ziweiIndex: number }> } | undefined;
  const index = (rec.input as { prompt?: { candidateIndex?: number } } | undefined)?.prompt?.candidateIndex;
  if (!chart && alignment?.kind === 'candidates' && typeof index === 'number') {
    const pair = alignment.candidates?.[index];
    const bz = bazi.unknown as { segments?: DigestRecord[] } | undefined;
    const zw = ziwei?.unknown as { candidates?: Array<{ chart?: { natal?: DigestRecord } }> } | undefined;
    return { bazi, chart: pair ? bz?.segments?.[pair.baziIndex] : undefined, natal: pair ? zw?.candidates?.[pair.ziweiIndex]?.chart?.natal : undefined, unknown };
  }
  return { bazi, chart, natal: ziwei && !('unknown' in ziwei) ? ziwei.natal as DigestRecord | undefined : undefined, unknown };
}

function digestUnknownBazi(unknown: DigestRecord): string[] {
  const rec = unknown as {
    segments?: DigestRecord[];
    common?: Record<string, string | null>;
    commonStrength?: string | null;
    possibleStrengths?: string[];
    commonOrdinaryPattern?: string | null;
    possibleOrdinaryPatterns?: string[];
  };
  const segments = rec.segments ?? [];
  if (segments.length < 2) return [];
  const fixedLabels = [
    ['year', '年'],
    ['month', '月'],
    ['day', '日'],
    ['hour', '时'],
  ] as const;
  const fixedParts = fixedLabels.flatMap(([key, label]) => (rec.common?.[key] ? [`${label}${rec.common[key]}`] : []));
  const firstPillars = segments[0]?.pillars as Record<string, { gan?: string; zhi?: string }> | undefined;
  const tripleKey = (s: DigestRecord) => {
    const p = s.pillars as Record<string, { ganZhi?: string }> | undefined;
    return `${p?.year?.ganZhi ?? ''}|${p?.month?.ganZhi ?? ''}|${p?.day?.ganZhi ?? ''}`;
  };
  const counts = new Map<string, { count: number; seg: DigestRecord }>();
  for (const s of segments) {
    const k = tripleKey(s);
    const cur = counts.get(k);
    counts.set(k, { count: (cur?.count ?? 0) + 1, seg: cur?.seg ?? s });
  }
  const top = [...counts.values()].sort((a, b) => b.count - a.count)[0];
  const hasDominantTriple = Boolean(top && top.count * 4 >= segments.length * 3);
  const domPillars = top?.seg.pillars as Record<string, { ganZhi?: string; gan?: string; zhi?: string }> | undefined;
  const dayGan = (hasDominantTriple ? domPillars : firstPillars)?.day?.gan;
  const monthZhi = (hasDominantTriple ? domPillars : firstPillars)?.month?.zhi;
  const sameDayGan = Boolean(dayGan && segments.every((s) => (s.pillars as typeof firstPillars)?.day?.gan === dayGan));
  const sameMonthZhi = Boolean(monthZhi && segments.every((s) => (s.pillars as typeof firstPillars)?.month?.zhi === monthZhi));
  const lateZiNote = !sameDayGan && hasDominantTriple && rec.common?.year && rec.common?.month
    ? '（23:00–24:00晚子换日）'
    : '';
  const skeletonText = fixedParts.length === 3 && rec.common?.year && rec.common?.month && rec.common?.day
    ? `已定三柱[${fixedParts.join(' ')}]（${segments.length}个候选时段），${dayGan}日主生于${monthZhi}月。`
    : fixedParts.length === 3 && rec.common?.hour
      ? `固定三柱[${fixedParts.join(' ')}]（跨节气换月共${segments.length}段），${dayGan}日主（须核对交节前后）。`
      : hasDominantTriple && domPillars && rec.common?.year && rec.common?.month
        ? `主流三柱[年${domPillars.year?.ganZhi} 月${domPillars.month?.ganZhi} 日${domPillars.day?.ganZhi}]（共${segments.length}段${lateZiNote}），${dayGan}日主生于${monthZhi}月。`
        : `跨界多候选[${fixedParts.join(' ') || '年月日均有切换'}]（共${segments.length}段），须先确认出生在交节/换日前后。`;
  const strengthText = rec.commonStrength
    ? `旺衰稳定（${rec.commonStrength}）`
    : `旺衰在[${rec.possibleStrengths?.join('/') ?? '待分'}]间切换`;
  const patternText = rec.commonOrdinaryPattern
    ? `普通取格稳定（${rec.commonOrdinaryPattern}）`
    : `取格候选[${rec.possibleOrdinaryPatterns?.slice(0, 8).join('/') ?? '待分'}]`;
  const readUseful = (seg: DigestRecord) => seg.usefulGod as { favorableWuxing?: string[]; unfavorableWuxing?: string[] } | undefined;
  const favKeySet = [...new Set(segments.map((s) => (readUseful(s)?.favorableWuxing ?? []).join('、')))];
  const unfavKeySet = [...new Set(segments.map((s) => (readUseful(s)?.unfavorableWuxing ?? []).join('、')))];
  const firstFav = readUseful(segments[0]!)?.favorableWuxing ?? [];
  const firstUnfav = readUseful(segments[0]!)?.unfavorableWuxing ?? [];
  const commonFav = firstFav.filter((el) => segments.every((s) => readUseful(s)?.favorableWuxing?.includes(el)));
  const commonUnfav = firstUnfav.filter((el) => segments.every((s) => readUseful(s)?.unfavorableWuxing?.includes(el)));
  const usefulText = favKeySet.length === 1 && unfavKeySet.length === 1
    ? `用神全天一致：喜[${favKeySet[0] || '随运调衡'}]、忌[${unfavKeySet[0] || '无'}]。`
    : `用神随候选时辰分化${commonFav.length ? `（全天共喜[${commonFav.join('、')}]）` : ''}，须先考时定盘。`;
  const climate = sameDayGan && sameMonthZhi ? getBaziQiongtongAdvice(dayGan!, monthZhi!) : undefined;
  return digestFields([
    ['三柱骨架', skeletonText],
    ['稳定与分歧', `${strengthText}；${patternText}。`],
    ['用神倾向', usefulText],
    ['调候参用', formatFilteredClimate(climate, commonUnfav)],
  ]);
}

export function digestBazi(rec: DigestRecord, method: 'bazi' | 'bazi-ziwei'): string[] {
  const combined = method === 'bazi-ziwei';
  const { bazi, chart, natal, unknown } = readCharts(rec, combined);
  if (!combined && !chart && unknown) {
    return digestUnknownBazi(unknown);
  }
  const pillars = chart?.pillars as Record<string, { gan?: string; zhi?: string }> | undefined;
  const strength = (chart?.strength as { status?: string } | undefined)?.status;
  const pattern = (chart?.patternOverview as { pattern?: string } | undefined)?.pattern;
  const day = pillars?.day?.gan, month = pillars?.month?.zhi;
  const climate = day && month ? getBaziQiongtongAdvice(day, month) : undefined;
  const useful = chart?.usefulGod as { favorableWuxing?: string[]; unfavorableWuxing?: string[] } | undefined;
  const located = bazi.located as { cycle?: { ganZhi?: string }; year?: { ganZhi?: string } } | undefined;
  const flow = [located?.cycle?.ganZhi && '大运' + located.cycle.ganZhi, located?.year?.ganZhi && '流年' + located.year.ganZhi].filter(Boolean).join(' / ');
  const balance = baziBalance(chart).join('｜');
  const ziwei = combined ? summarizeZiweiPatternBalanceLines(natal).join('｜') : '';
  type Topic = { topic?: string };
  const corr = combined ? rec.corroboration as { crossSystemBalance?: { resonances?: Topic[]; tensions?: Topic[] } } | undefined : undefined;
  const synthesis = [['同向共振', corr?.crossSystemBalance?.resonances], ['分歧制衡', corr?.crossSystemBalance?.tensions]] as const;
  const highlights = synthesis.flatMap(([label, topics]) => {
    const selected = topics?.map((item) => item.topic).filter(Boolean).slice(0, 2).join('、');
    return selected ? [`${label}（${selected}）`] : [];
  });
  return digestFields([
    ['命局骨架', (strength || pattern) && `${day ? `${day}日主` : ''}${month ? `生于${month}月` : ''}，${strength ?? ''}，主格取向「${pattern ?? '正格常规论断'}」。`],
    ['核心制衡', balance && balance + '。'],
    ['用神喜忌', (useful?.favorableWuxing?.length || useful?.unfavorableWuxing?.length)
      ? `喜用[${useful.favorableWuxing?.join('、') || '待结合岁运'}]、忌避[${useful.unfavorableWuxing?.join('、') || '无'}]${flow ? `；当前岁运：${flow}` : ''}。` : undefined],
    ['调候参用', formatFilteredClimate(climate, useful?.unfavorableWuxing)],
    ['紫微制衡', ziwei && ziwei + '。'], ['双盘合参', highlights.length > 0 && highlights.join('；') + '。'],
  ]);
}
