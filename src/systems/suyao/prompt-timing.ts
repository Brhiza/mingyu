import { computeExactAge } from '../minor-guard';
import { formatCappedList } from '../shared/list-format';
import { LunarDay, LunarMonth } from 'tyme4ts';
import type { calculateSuyaoMonthEvidence, calculateSuyaoSiderealDayEvidence } from './timing-evidence';
import suyaoDataTables from './suyao-tables.json';
import { calculateJiuyaoYear } from '../suyao';
import { calculateSuyaoMonthFlow, evaluateSanKuWithRyohan, sanjiuRole } from './ryohan';
import { type SuyaoData } from '../suyao';

const LUNAR_MONTH_NAMES = suyaoDataTables.LUNAR_MONTH_NAMES;
const SANJIU_POLARITY_LABELS = suyaoDataTables.SANJIU_POLARITY_LABELS;

type SolarDay = ReturnType<LunarDay['getSolarDay']>;
const dayLabel = (day: SolarDay): string =>
  `${String(day.getMonth()).padStart(2, '0')}-${String(day.getDay()).padStart(2, '0')}`;
const dateSpan = (span: readonly [SolarDay, SolarDay] | undefined): string =>
  span ? `（公历 ${span.map((day) => `${day.getYear()}-${dayLabel(day)}`).join(' 至 ')}）` : '';

export function formatSuyaoTiming(
  data: SuyaoData,
  monthEvidence: ReturnType<typeof calculateSuyaoMonthEvidence>,
  siderealDay: ReturnType<typeof calculateSuyaoSiderealDayEvidence> | null,
  hasMonthOrCollabScope: boolean,
  presentation: 'standalone' | 'embedded' = 'standalone',
): string {
  const describeRelation = (relation: SuyaoData['timing']['day']['relation']) =>
    `${relation.relation} · ${relation.distanceTier ?? '—'} · ${SANJIU_POLARITY_LABELS[relation.polarity]}`;
  const { year, month, day, referenceDate } = data.timing;
  const displayMonth = month.rawLunarMonth ?? month.lunarMonth;
  const shiftedNote = month.rawLunarMonth !== undefined && month.rawLunarMonth !== month.lunarMonth
    ? `（宿曜按${LUNAR_MONTH_NAMES[month.lunarMonth - 1]}月起例）`
    : '';
  const lunarNatalIdx = data.person1.lunarMansion.index27;
  const siderealNatalIdx = data.person1.siderealMansion.index27;
  const bidirectional = (label: '流年' | '流月', relation: typeof year.relation) => {
    const facingRole = relation.relation;
    const natalRole = sanjiuRole(-relation.stepDistance);
    return data.person2
      ? `（主客视角：本命看${label}=${facingRole}[${label}作为${facingRole}方对己作用，即上列${label}三九]，${label}看本命=${natalRole}[本命所处${natalRole}位角色]）`
      : `（本命看${label}=${facingRole}[即上列${label}三九定性]）`;
  };
  const lunarMonthGregorian = dateSpan(monthEvidence.monthSpan);
  const ryohanGregorian = dateSpan(monthEvidence.ryohanSpan);
  const daysUntilRyohan = month.ryohan ? month.ryohan.startLunarDay - day.lunarDay : 0;
  const siderealTimingLine = !siderealDay ? '' : !siderealDay.samples.length
    ? '- ' + siderealDay.summary + '。'
    : siderealDay.samples.map(({ relation, mansion, partner, offset }) => {
        const fold = siderealDay.samples.length > 1 ? `当地正午重复（${offset}），` : '';
        return `- ${fold}恒星真宿（${data.person1.siderealMansion.fullName}）同源流日对照：真宿流日(${mansion.fullName})${describeRelation(relation)}${partner ? '；乙方同刻对照：' + describeRelation(partner) : ''}（按${data.person2 ? '甲方' : '命主'}所在时区民用正午取月亮；恒星真宿只与同源真宿比较，不套用农历凌犯或六害）。`;
      }).join('\n');
  const splitPhase = monthEvidence.splitLeapMonth ? (day.lunarDay < 16 ? '闰月上半月' : '闰月下半月') : '';
  const intervalLabel = splitPhase || '本月';
  const ryohanStatusTag = !month.ryohan
    ? ''
    : day.isRyohan
      ? '处于历表凌犯期'
      : daysUntilRyohan > 0
        ? daysUntilRyohan <= 7
          ? `尚未进入历表凌犯期（距起日尚余 ${daysUntilRyohan} 日，宜预留风控缓冲）`
          : `参考日尚未进入历表凌犯期（距起日尚有 ${daysUntilRyohan} 日）`
        : `在历表凌犯期之后（${intervalLabel}凌犯期已过）`;
  const ryohanRokugaiDates: string[] = [];
  const ryohanTurnGoodDates: string[] = [];
  const ryohanTurnBadDates: string[] = [];
  const nonRyohanCautionDates: string[] = [];
  const nonRyohanGoodDates: string[] = [];
  for (const { lunarDay, solarDay, relation, inRyohan, inReferenceInterval } of monthEvidence.dates) {
    const tier = `${relation.distanceTier ?? ''}${relation.relation}`;
    const prefix = `农历${displayMonth}月${lunarDay}日(${dayLabel(solarDay)}·`;
    if (inReferenceInterval) {
      if (relation.rokugai) {
        ryohanRokugaiDates.push(`${prefix}${relation.rokugai}${relation.note ? `：${relation.note.replace(/。$/u, '')}` : ''})`);
      } else if (relation.normalPolarity === 'auspicious') {
        ryohanTurnBadDates.push(`${prefix}${tier}→转凶)`);
      } else if (relation.normalPolarity === 'inauspicious') {
        ryohanTurnGoodDates.push(`${prefix}${tier}→转吉)`);
      }
    } else if (!inRyohan && (relation.relation === '坏' || relation.relation === '命')) {
      nonRyohanCautionDates.push(`${prefix}${tier})`);
    } else if (!inRyohan && ['荣', '成', '亲', '友'].includes(relation.relation)) {
      nonRyohanGoodDates.push(`${prefix}${tier})`);
    }
  }
  const ryohanReversalBreakdown = [
    ryohanTurnGoodDates.length ? `常凶转吉：${formatCappedList(ryohanTurnGoodDates, 6, { sep: '、', unit: '日' })}` : '',
    ryohanTurnBadDates.length ? `常吉转凶：${formatCappedList(ryohanTurnBadDates, 6, { sep: '、', unit: '日' })}` : '',
  ].filter(Boolean).join('；');
  const monthHighRiskRyohanNote = month.ryohan && hasMonthOrCollabScope && day.lunarDay <= month.ryohan.endLunarDay
    ? `- 本月${daysUntilRyohan <= 0 ? '正值' : '高危'}凌犯段提醒：${ryohanGregorian ? ryohanGregorian.replace(/^（|）$/gu, '') : `农历 ${month.ryohan.startLunarDay}–${month.ryohan.endLunarDay} 日`}期间常规吉凶逆转（常吉转凶、常凶转吉），惟命中六害日一律直作大凶严避（原凶不转吉、原吉亦直落大凶）${ryohanRokugaiDates.length ? `（其中命中六害具体日：${ryohanRokugaiDates.join('、')}）` : ''}${ryohanReversalBreakdown ? `；其余逆转逐日对照（${ryohanReversalBreakdown}）` : ''}，重要协作签约或关键节点推进宜前置避开或留足风控缓冲。`
    : '';
  const nonRyohanCautionNote = nonRyohanCautionDates.length
    ? `- 本月非凌犯期慎用日（本命坏/命日，其中近坏/命日尤须留意）：${formatCappedList(nonRyohanCautionDates, 6, { sep: '、', unit: '日' })}，谨防强势冲撞或自我内耗。`
    : '';
  const nonRyohanGoodNote = nonRyohanGoodDates.length
    ? `- 本月非凌犯期宜用吉宿日（荣/成/亲/友）：${formatCappedList(nonRyohanGoodDates, 8, { sep: '、', unit: '日' })}，利于合作签约、推进落地。`
    : '';
  const nextMonthRyohanNote = (() => {
    if (monthEvidence.upcomingRyohanSpan) return '';
    const lastLunarDay = monthEvidence.monthSpan ? monthEvidence.dates.length + day.lunarDay - 1 : 0;
    const daysLeft = lastLunarDay ? lastLunarDay - day.lunarDay : 99;
    if (daysLeft > 7 && !hasMonthOrCollabScope) return '';
    try {
      const nextYmYear = displayMonth === 12 ? month.lunarYear + 1 : month.lunarYear;
      const nextYmMonth = displayMonth === 12 ? 1 : displayMonth + 1;
      const nextLast = LunarMonth.fromYm(nextYmYear, nextYmMonth).getDayCount();
      const nextFlow = calculateSuyaoMonthFlow(nextYmYear, nextYmMonth, lunarNatalIdx, nextYmMonth, [1, nextLast]);
      if (!nextFlow.ryohan) return '';
      const span: [SolarDay, SolarDay] = [
        LunarDay.fromYmd(nextYmYear, nextYmMonth, nextFlow.ryohan.startLunarDay).getSolarDay(),
        LunarDay.fromYmd(nextYmYear, nextYmMonth, Math.min(nextFlow.ryohan.endLunarDay, nextLast)).getSolarDay(),
      ];
      return `- 下个常月（农历${LUNAR_MONTH_NAMES[nextYmMonth - 1]}月）凌犯期预览：农历 ${nextFlow.ryohan.startLunarDay}–${nextFlow.ryohan.endLunarDay} 日${dateSpan(span)}。`;
    } catch {
      return '';
    }
  })();
  const sameNamePeriods = siderealNatalIdx !== lunarNatalIdx
    ? [
        year.mansion.index27 === siderealNatalIdx ? '流年' : '',
        month.mansion.index27 === siderealNatalIdx ? '流月' : '',
        day.mansion.index27 === siderealNatalIdx ? '流日' : '',
      ].filter(Boolean)
    : [];
  const crossNameGuardLine = sameNamePeriods.length
    ? `- 跨系同名防呆：天文恒星真宿与历表${sameNamePeriods.join('/')}宿虽同名为「${data.person1.siderealMansion.name}」，但分属恒星黄道与农历查表不同坐标体系，严禁合论为“本命值年/月/日同宿”。`
    : '';
  return [
    `【《宿曜经》二十七宿（含凌犯/流年流月${data.person2 ? ' · 以甲本命宿计' : ''}）】`,
    `- 农历 ${year.lunarYear} 年值${year.mansion.fullName}，流年三九为${describeRelation(year.relation)}${bidirectional('流年', year.relation)}。`,
    ...(data.person2 ? [`- 乙方（${data.person2.name}）流年三九对照：${describeRelation(evaluateSanKuWithRyohan(year.mansion.index27 - data.person2.lunarMansion.index27, false))}。`] : []),
    `- 本月按农历月计（参考日对应农历 ${month.isLeapMonth ? '闰' : ''}${displayMonth}月${shiftedNote}${lunarMonthGregorian}），值${month.mansion.fullName}，流月三九为${describeRelation(month.relation)}${bidirectional('流月', month.relation)}。`,
    ...(data.person2 ? [`- 乙方（${data.person2.name}）流月三九对照：${describeRelation(evaluateSanKuWithRyohan(month.mansion.index27 - data.person2.lunarMansion.index27, false))}。`] : []),
    siderealTimingLine,
    siderealDay?.samples.length && siderealDay.detail ? '- ' + siderealDay.detail + '。' : '',
    ...(crossNameGuardLine ? [crossNameGuardLine] : []),
    `- ${data.person2 ? `甲方（${data.person1.name}）` : ''}${referenceDate.year}年${referenceDate.month}月${referenceDate.day}日历表日宿为${day.mansion.fullName}，${describeRelation(day.relation)}。`,
    ...(data.person2 ? [
      `- 乙方（${data.person2.name}）${referenceDate.year}年${referenceDate.month}月${referenceDate.day}日27宿历表日宿对照：${describeRelation(evaluateSanKuWithRyohan(day.mansion.index27 - data.person2.lunarMansion.index27, day.isRyohan))}。`,
    ] : []),
    month.ryohan
      ? `- ${intervalLabel}历表凌犯期（七曜陵逼非天文日月星掩犯）为农历 ${month.ryohan.startLunarDay} 至 ${month.ryohan.endLunarDay} 日${ryohanGregorian}（注：凌犯逆转仅作用于流日三九，不逆转流月/流年三九）。${ryohanStatusTag}。`
      : splitPhase ? `- 参考日所在的${splitPhase}查表无历表凌犯期。` : '- 本月朔日查表无历表凌犯期。',
    monthEvidence.upcomingRyohanSpan
      ? `- 闰月下半月按下一常月起例，另有历表凌犯期${dateSpan(monthEvidence.upcomingRyohanSpan)}。`
      : '',
    nextMonthRyohanNote,
    monthHighRiskRyohanNote,
    nonRyohanGoodNote,
    nonRyohanCautionNote,
    day.relation.isReversed ? `- 凌犯判定：常规${SANJIU_POLARITY_LABELS[day.relation.normalPolarity]}，当日${SANJIU_POLARITY_LABELS[day.relation.polarity]}${day.relation.rokugai ? `，六害${day.relation.rokugai}，${day.relation.note}` : ''}。` : '',
    ...(() => {
      const lines: string[] = [];
      for (const key of ['person1', 'person2'] as const) {
        const person = data[key], birth = data.input[key];
        if (!person || !birth) continue;
        const star = calculateJiuyaoYear(person.lunarDate.year, year.lunarYear);
        const age = computeExactAge(birth, referenceDate);
        if (!star || age < 0) continue;
        const exact = presentation === 'standalone' ? `${age}周岁/农历` : '';
        lines.push(`- ${data.person2 ? person.name : ''}${exact}虚岁${star.nominalAge}岁值${star.star}（${star.luck}：${star.tip}）${key === 'person1' ? '；' : '。'}`);
      }
      return lines;
    })(),
  ].filter(Boolean).join('\n');
}
