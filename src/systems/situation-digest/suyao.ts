import rules from './field-rules.json';
import { arrayField, digestFields, extractDigest } from './fields';
import type { DigestRecord } from './types';

export function digestSuyao(rec: DigestRecord): string[] {
  const lines = extractDigest(rec, rules.suyao);
  const syn = rec.synastry as {
    relationTypeMatch?: boolean;
    siderealRelation?: { directionSummary?: string };
  } | undefined;
  const p1 = rec.person1 as {
    name?: string; clockProvided?: boolean; dualCaliberMatch?: boolean;
    weekday?: { index?: number; yaoName?: string }; specialDayTags?: string[];
  } | undefined;
  const p2 = rec.person2 as { name?: string; clockProvided?: boolean } | undefined;
  const targetDay = rec.targetDay as {
    date?: string; weekday?: { index?: number; yaoName?: string }; specialDayTags?: string[];
  } | undefined;
  const timing = rec.timing as {
    year?: { relation?: { relation?: string } };
    month?: { relation?: { relation?: string }; ryohan?: { startLunarDay?: number; endLunarDay?: number } | null };
    day?: { relation?: { relation?: string; rokugai?: string | null }; isRyohan?: boolean };
  } | undefined;

  const caliberNote = syn
    ? (syn.relationTypeMatch === false && syn.siderealRelation?.directionSummary
        ? `恒星口径：${syn.siderealRelation.directionSummary}（双口径分歧）`
        : '双口径（农历查表 vs 恒星真宿）三九一致')
    : p1
      ? (p1.dualCaliberMatch ? '双口径（农历与恒星真宿）重合一致' : '双口径分歧（流年流月从农历查表，真宿独立核对）')
      : '';
  const specialTags = [
    ...(p1?.weekday?.index === 0 ? ['本命密日'] : []),
    ...arrayField<string>(p1?.specialDayTags),
    ...(targetDay?.weekday?.index === 0 ? [`目标日(${targetDay.date ?? ''})密日`] : []),
    ...arrayField<string>(targetDay?.specialDayTags),
  ];
  const timingParts = timing ? [
    timing.year?.relation?.relation ? `流年「${timing.year.relation.relation}」` : '',
    timing.month?.relation?.relation ? `流月「${timing.month.relation.relation}」` : '',
    timing.day?.relation?.relation ? `流日「${timing.day.relation.relation}」` : '',
    timing.day?.isRyohan
      ? `正值凌犯期逆转${timing.day.relation?.rokugai ? `（命中六害·${timing.day.relation.rokugai}）` : ''}`
      : timing.month?.ryohan
        ? `本月凌犯（农历${timing.month.ryohan.startLunarDay}–${timing.month.ryohan.endLunarDay}日）`
        : '本月无凌犯期',
  ].filter(Boolean) : [];
  const clockGap = (p1?.clockProvided === false || p2?.clockProvided === false) ? '未提供精确出生时辰按正午估算真宿' : '';
  return [
    ...lines,
    ...digestFields([
      ['双口径与特日', (caliberNote || specialTags.length || clockGap) && `${[caliberNote, specialTags.length ? `特日：${[...new Set(specialTags)].join('、')}` : '', clockGap].filter(Boolean).join('；')}。`],
      ['岁运与凌犯', timingParts.length > 0 && `${timingParts.join(' · ')}。`],
    ]),
  ];
}
