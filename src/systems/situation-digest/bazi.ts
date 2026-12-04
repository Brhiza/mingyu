import { getBaziQiongtongAdvice } from '../classics/bazi-qiongtong';
import { buildPatternRelations } from '../bazi/pattern-relations';
import { digestFields } from './fields';
import { summarizeZiweiPatternBalanceLines } from './ziwei';
import type { DigestRecord } from './types';

type BaziPatternInput = Parameters<typeof buildPatternRelations>[0];

function baziBalance(chart?: DigestRecord): string[] {
  if (!chart) return [];
  const { pillars, strength, patternOverview, ordinaryPattern, usefulGod } = chart as Partial<BaziPatternInput>;
  if (!pillars || !(['year', 'month', 'day', 'hour'] as const).every((key) => pillars[key]?.gan)
    || !strength?.status || !strength.tendencies || !patternOverview?.pattern
    || !patternOverview.source || !ordinaryPattern?.candidate || !usefulGod) return [];
  const { synergies, specialPatterns, conflictChains } = buildPatternRelations({ pillars, strength, patternOverview, ordinaryPattern, usefulGod });
  return digestFields([
    ['格局协同', synergies.slice(0, 2).map((item) => item.name).join('、')],
    ['兼带外象', specialPatterns.slice(0, 2).map((item) => `${item.name}[${item.status}]`).join('、')],
    ['病药制衡', conflictChains.slice(0, 2).map((item) => `${item.conflict}（${item.rescueStatus}）`).join('；')],
  ]);
}

type Charts = { bazi?: DigestRecord; ziwei?: DigestRecord };

function readCharts(rec: DigestRecord, withZiwei: boolean): { bazi: DigestRecord; chart?: DigestRecord; natal?: DigestRecord } {
  const charts = rec.charts as Charts | undefined;
  const bazi = charts?.bazi ?? rec.bazi as DigestRecord | undefined ?? rec;
  const chart = bazi.chart as DigestRecord | undefined ?? (bazi.pillars ? bazi : undefined);
  const ziwei = withZiwei ? charts?.ziwei : undefined;
  if (!withZiwei) return { bazi, chart };
  const alignment = rec.alignment as { kind?: string; candidates?: Array<{ baziIndex: number; ziweiIndex: number }> } | undefined;
  const inputIndex = (rec.input as { prompt?: { candidateIndex?: number } } | undefined)?.prompt?.candidateIndex;
  const index = typeof rec.selectedCandidateIndex === 'number' ? rec.selectedCandidateIndex : inputIndex;
  if (!chart && alignment?.kind === 'candidates' && typeof index === 'number') {
    const pair = alignment.candidates?.[index];
    const bz = bazi.unknown as { segments?: DigestRecord[] } | undefined;
    const zw = ziwei?.unknown as { candidates?: Array<{ chart?: { natal?: DigestRecord } }> } | undefined;
    return { bazi, chart: pair ? bz?.segments?.[pair.baziIndex] : undefined, natal: pair ? zw?.candidates?.[pair.ziweiIndex]?.chart?.natal : undefined };
  }
  return { bazi, chart, natal: ziwei && !('unknown' in ziwei) ? ziwei.natal as DigestRecord | undefined : undefined };
}

export function digestBazi(rec: DigestRecord, method: 'bazi' | 'bazi-ziwei'): string[] {
  const combined = method === 'bazi-ziwei';
  const { bazi, chart, natal } = readCharts(rec, combined);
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
    ['调候参用', climate && `《穷通宝鉴》提示${climate.season}，优先参看 ${climate.preferredGods}（${climate.advice}）。`],
    ['紫微制衡', ziwei && ziwei + '。'], ['双盘合参', highlights.length > 0 && highlights.join('；') + '。'],
  ]);
}
