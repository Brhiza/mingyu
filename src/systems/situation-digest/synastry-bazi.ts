import { sanitizeMinorRomanceWording } from '../minor-guard';
import type { ParsedQuestionContext } from '../question-context';
import { digestFields } from './fields';
import { parties } from './synastry-shared';
import type { DigestRecord } from './types';

export function digestBaziSynastry(rec: DigestRecord, ctx: ParsedQuestionContext): string[] {
  const { rel, label, p1, p2, rename, isMinor } = parties(rec, ctx);
  const compat = rec.compatibility as {
    dayMasterRelation?: { person1Stem?: string; person2Stem?: string; person1ToPerson2?: string;
      person2AsPerson1TenGod?: string; person1AsPerson2TenGod?: string };
    spousePalaceDeep?: { isTianDeHe?: boolean; isTianKeDiChong?: boolean; judgment?: string };
    usefulGodComplementarity?: { level?: string; judgment?: string };
    synastryBalance?: { dayPillarPattern?: string; dayPillarDisplayPattern?: string; overallBalanceTag?: string; usefulDirection?: string; usefulTensions?: string[]; crossPillarModulations?: string[] };
    fortuneComparison?: { sharedYear?: string; person1?: { dayun?: { ganZhi?: string; overallTendency?: string } | null; yearTendency?: { overallTendency?: string } }; person2?: { dayun?: { ganZhi?: string; overallTendency?: string } | null; yearTendency?: { overallTendency?: string } }; crossDayunRelations?: Array<{ name?: string }> };
    annualSync?: { startYear?: number; endYear?: number; syncWindowsSummary?: string; years?: Array<{ year?: number; span?: string; syncAssessment?: string; resonanceWindow?: string }> };
  } | undefined;
  if (!compat) return [`合盘场景：${isMinor && (rel === 'marriage' || rel === 'inlaws') ? '长幼互动' : label}；当前处于多时辰候选比较阶段，选定双方时辰后可展开逐项细论。`];
  const displayLabel = isMinor && (rel === 'marriage' || rel === 'inlaws') ? '长幼互动' : label;
  const { dayMasterRelation: dm, spousePalaceDeep: spouse, usefulGodComplementarity: useful, synastryBalance: balance, fortuneComparison: fc, annualSync: sync } = compat;
  const extra = balance?.crossPillarModulations?.[0] ?? balance?.usefulTensions?.[0];
  const badge = spouse?.isTianDeHe ? '天地德合 · ' : spouse?.isTianKeDiChong ? '天克地冲 · ' : '';
  const discountNote = balance?.usefulTensions?.find((t) => t.startsWith('喜用打折：'));
  const shortLevel = useful?.level
    ? `${useful.level}${balance?.usefulDirection ? `（${rename(balance.usefulDirection)}${discountNote ? '·主用受合刑打折' : ''}）` : ''}`
    : undefined;
  const syncNote = sync?.years?.length
    ? (() => {
        const paired = sync.years.filter(y => y.syncAssessment);
        const summary = !isMinor && (rel === 'marriage' || rel === 'general') ? sync.syncWindowsSummary
          : sync.syncWindowsSummary?.replace(/同步动婚引动期/g, '双盘日柱岁运共振期');
        if (summary) return `${sync.startYear}–${sync.endYear}年：${summary}`;
        const smooth = paired.filter((y) => y.syncAssessment === '同向顺遂').map((y) => y.span);
        const stress = paired.filter((y) => y.syncAssessment === '同步承压').map((y) => y.span);
        const parts = [
          smooth.length ? `同向顺遂 ${smooth.join('、')}` : '',
          stress.length ? `同步承压 ${stress.join('、')}` : '',
        ].filter(Boolean);
        return `${sync.startYear}–${sync.endYear}年：${parts.join('；') || `共同有效流年 ${new Set(paired.map(y => y.year)).size} 年，共 ${paired.length} 段`}`;
      })()
    : fc?.sharedYear
      ? `参考流年${fc.sharedYear}（${p1}${fc.person1?.yearTendency?.overallTendency ?? ''} / ${p2}${fc.person2?.yearTendency?.overallTendency ?? ''}）${fc.crossDayunRelations?.length ? `；大运${fc.crossDayunRelations.map((r) => r.name).join('、')}` : ''}`
      : undefined;
  const lines = digestFields([
    [`合盘场景（${displayLabel}）｜日主互动`, dm?.person1Stem && dm.person2Stem
      && `${p1}（${dm.person1Stem}）与 ${p2}（${dm.person2Stem}）${dm.person1ToPerson2 ?? ''}，互为${dm.person2AsPerson1TenGod ?? '—'} / ${dm.person1AsPerson2TenGod ?? '—'}。`],
    ['喜用互补', shortLevel ? shortLevel + '（明细见下方用神裁定对照）。' : undefined],
    ['夫妻宫合参', !isMinor && rel === 'marriage' && spouse?.judgment && badge + spouse.judgment],
    ['干支制衡', balance && `日柱「${balance.dayPillarDisplayPattern ?? balance.dayPillarPattern ?? ''}」、全盘「${balance.overallBalanceTag ?? ''}」${extra ? '；' + rename(extra) : ''}。`],
    ['年度共振', syncNote ? `${syncNote}。` : undefined],
  ]);
  return isMinor ? lines.map(sanitizeMinorRomanceWording) : lines;
}
