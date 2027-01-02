import { digestFields } from './fields';
import type { DigestRecord } from './types';
import {
  partitionAlmanacSecondaryDays,
  resolveAlmanacFocusSearchTerms,
  type AlmanacDayLike,
} from '../almanac/adjudication';

type Name = { name?: string };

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
