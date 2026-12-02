import { getBaziQiongtongAdvice } from '../classics/bazi-qiongtong';
import { buildPatternRelations } from '../bazi/pattern-relations';
import { summarizeZiweiPatternBalanceLines } from './ziwei';
import type { DigestRecord } from './types';

function summarizeBaziPatternBalanceLine(chart: Record<string, unknown> | undefined): string | null {
  if (!chart) return null;
  const pillars = chart.pillars as Record<string, Record<string, unknown>> | undefined;
  const strength = chart.strength as Record<string, unknown> | undefined;
  const overview = chart.patternOverview as { pattern?: string; source?: string } | undefined;
  const ordinary = chart.ordinaryPattern as { candidate?: string } | undefined;
  const usefulGod = chart.usefulGod as Record<string, unknown> | undefined;
  if (
    !pillars?.year?.gan ||
    !pillars?.month?.gan ||
    !pillars?.day?.gan ||
    !pillars?.hour?.gan ||
    !strength?.status ||
    !strength?.tendencies ||
    !overview?.pattern ||
    !overview?.source ||
    !ordinary?.candidate ||
    !usefulGod
  ) {
    return null;
  }
  const rel = buildPatternRelations({
    pillars: pillars as unknown as Parameters<typeof buildPatternRelations>[0]['pillars'],
    strength: strength as unknown as Parameters<typeof buildPatternRelations>[0]['strength'],
    patternOverview: { pattern: overview.pattern, source: overview.source },
    ordinaryPattern: { candidate: ordinary.candidate },
    usefulGod: usefulGod as unknown as Parameters<typeof buildPatternRelations>[0]['usefulGod'],
  });
  const parts: string[] = [];
  if (rel.synergies.length) {
    parts.push(`格局协同：${rel.synergies.slice(0, 2).map((s) => s.name).join('、')}`);
  }
  if (rel.specialPatterns.length) {
    parts.push(
      `兼带外象：${rel.specialPatterns.slice(0, 2).map((sp) => `${sp.name}[${sp.status}]`).join('、')}`,
    );
  }
  if (rel.conflictChains.length) {
    parts.push(
      `病药制衡：${rel.conflictChains.slice(0, 2).map((c) => `${c.conflict}（${c.rescueStatus}）`).join('；')}`,
    );
  }
  return parts.length ? `核心制衡：${parts.join('｜')}。` : null;
}

export function digestBazi(rec: DigestRecord, method: 'bazi' | 'bazi-ziwei'): string[] {
  const lines: string[] = [];
  const charts = rec.charts as { bazi?: Record<string, unknown>; ziwei?: Record<string, unknown> } | undefined;
  const bazi = (charts?.bazi ?? (rec.bazi as Record<string, unknown> | undefined) ?? rec) as Record<string, unknown>;
  let chart = (bazi.chart as Record<string, unknown> | undefined) ?? (bazi.pillars ? bazi : undefined);
  let ziweiNatal: Record<string, unknown> | undefined;

  if (method === 'bazi-ziwei') {
    const zwObj = charts?.ziwei;
    const alignment = rec.alignment as {
      kind?: string;
      candidates?: Array<{ baziIndex: number; ziweiIndex: number }>;
    } | undefined;
    const selIdx =
      typeof rec.selectedCandidateIndex === 'number'
        ? rec.selectedCandidateIndex
        : (rec.input as { prompt?: { candidateIndex?: number } } | undefined)?.prompt?.candidateIndex;
    if (!chart && alignment?.kind === 'candidates' && typeof selIdx === 'number') {
      const pair = alignment.candidates?.[selIdx];
      const segments = (bazi.unknown as { segments?: Record<string, unknown>[] } | undefined)?.segments;
      if (pair && segments?.[pair.baziIndex]) chart = segments[pair.baziIndex];
      const zwCandidates = (zwObj?.unknown as { candidates?: Array<{ chart?: { natal?: Record<string, unknown> } }> } | undefined)?.candidates;
      if (pair && zwCandidates?.[pair.ziweiIndex]?.chart?.natal) {
        ziweiNatal = zwCandidates[pair.ziweiIndex].chart?.natal;
      }
    } else if (zwObj && !('unknown' in zwObj)) {
      ziweiNatal = zwObj.natal as Record<string, unknown> | undefined;
    }
  }

  const pillars = chart?.pillars as Record<string, { gan?: string; zhi?: string }> | undefined;
  const strength = chart?.strength as { status?: string } | undefined;
  const overview = chart?.patternOverview as { pattern?: string } | undefined;
  const dayGan = pillars?.day?.gan ?? '';
  const monthZhi = pillars?.month?.zhi ?? '';
  const qiongtong = dayGan && monthZhi ? getBaziQiongtongAdvice(dayGan, monthZhi) : undefined;
  if (strength?.status || overview?.pattern) {
    lines.push(
      `命局骨架：${dayGan ? `${dayGan}日主` : ''}${monthZhi ? `生于${monthZhi}月` : ''}，${strength?.status ?? ''}，主格取向「${overview?.pattern ?? '正格常规论断'}」。`,
    );
  }
  const baziBalanceLine = summarizeBaziPatternBalanceLine(chart);
  if (baziBalanceLine) lines.push(baziBalanceLine);
  const usefulGod = chart?.usefulGod as {
    favorableWuxing?: string[];
    unfavorableWuxing?: string[];
    primaryUsefulGod?: { wuxing?: string; role?: string } | string;
  } | undefined;
  if (usefulGod?.favorableWuxing?.length || usefulGod?.unfavorableWuxing?.length) {
    const fav = usefulGod.favorableWuxing?.join('、') || '待结合岁运';
    const unfav = usefulGod.unfavorableWuxing?.join('、') || '无';
    const located = bazi.located as {
      cycle?: { ganZhi?: string };
      year?: { ganZhi?: string };
    } | undefined;
    const flowTag =
      located?.cycle?.ganZhi || located?.year?.ganZhi
        ? `；当前岁运：${[located.cycle?.ganZhi ? `大运${located.cycle.ganZhi}` : '', located.year?.ganZhi ? `流年${located.year.ganZhi}` : ''].filter(Boolean).join(' / ')}`
        : '';
    lines.push(`用神喜忌：喜用[${fav}]、忌避[${unfav}]${flowTag}。`);
  }
  if (qiongtong) {
    lines.push(
      `调候参用：《穷通宝鉴》提示${qiongtong.season}，优先参看 ${qiongtong.preferredGods}（${qiongtong.advice}）。`,
    );
  }
  if (method === 'bazi-ziwei') {
    const zwParts = summarizeZiweiPatternBalanceLines(ziweiNatal);
    if (zwParts.length) {
      lines.push(`紫微制衡：${zwParts.join('｜')}。`);
    }
    const corr = rec.corroboration as {
      crossSystemBalance?: {
        resonances?: Array<{ topic?: string }>;
        tensions?: Array<{ topic?: string }>;
      };
    } | undefined;
    const resTopics = (corr?.crossSystemBalance?.resonances ?? []).map((x) => x.topic).filter(Boolean);
    const tenTopics = (corr?.crossSystemBalance?.tensions ?? []).map((x) => x.topic).filter(Boolean);
    if (resTopics.length || tenTopics.length) {
      const segs = [
        resTopics.length ? `同向共振（${resTopics.slice(0, 2).join('、')}）` : '',
        tenTopics.length ? `分歧制衡（${tenTopics.slice(0, 2).join('、')}）` : '',
      ].filter(Boolean);
      lines.push(`双盘合参：${segs.join('；')}。`);
    }
  }
  return lines;
}
