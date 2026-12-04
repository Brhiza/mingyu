import data from './data/bazi-qiongtong.json';
import { seasons } from './data/matching.json';
import { createClassicMatcher } from './selectors';
import type { ClassicExcerpt } from './types';

export interface QiongtongTiaohouEntry {
  stem: string; monthBranch: string; season: string; preferredGods: string; verse: string; advice: string;
}
const seasonByBranch: Record<string, string> = seasons;
const rules: Record<string, Record<string, readonly string[]>> = data;
const classic = createClassicMatcher('bazi-qiongtong');

export function getBaziQiongtongAdvice(dayMaster: string, monthBranch?: string): QiongtongTiaohouEntry | undefined {
  const stem = dayMaster?.trim();
  const branch = monthBranch?.trim();
  if (!stem || !branch) return undefined;
  const row = rules[stem]?.[branch];
  if (!row) return undefined;
  return { stem, monthBranch: branch, season: seasonByBranch[branch] ?? `${branch}月`, preferredGods: row[0], verse: row[1], advice: row[2] };
}

export type QiongtongExcerptContext = {
  applicability?: string; missingInputs?: string[]; conflicts?: string[]; isUnknownTime?: boolean; schoolNote?: string;
};
export function selectQiongtongExcerpt(
  dayMaster: string, monthBranch?: string, context?: QiongtongExcerptContext,
): ClassicExcerpt | undefined {
  const entry = getBaziQiongtongAdvice(dayMaster, monthBranch);
  if (!entry) return undefined;
  const { applicability, missingInputs, conflicts, isUnknownTime, schoolNote } = context ?? {};
  const counterParts = [
    applicability && /特殊格|从.*格|专旺|化气|曲直|炎上|稼穑|从革|润下/.test(applicability)
      && `当前盘面为「${applicability}」，普通月令调候不得直接压过特殊格顺势取用`,
    missingInputs?.length && `原局缺少调候关键字（${missingInputs.join('、')}），实际效用须视岁运补足与否`,
    conflicts?.length && `与扶抑/格局存在张力：${conflicts.join('；')}`,
    isUnknownTime && '出生时辰未定，时柱干支尚未确定，可能补齐或冲克调候字',
  ];
  return classic('climate', {
    entry, school: schoolNote ?? '调候派（与子平格局派、旺衰扶抑派并参）',
    conditionDetail: applicability ? ` · ${applicability}` : '',
    counterCondition: counterParts.filter(Boolean).join('；') || undefined,
  });
}
