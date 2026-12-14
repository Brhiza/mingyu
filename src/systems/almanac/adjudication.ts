import { parseQuestionContext, stripNegatedClauses, stripQuestionBackground } from '../question-context';
import { daysInGregorianMonth } from '../shared/fixed-offset-time';
import { promptInlineValue } from '../../prompt/prompt-question';
import { indexBy } from '../shared/declarative';
import { getVoidBranches, isLiuchong } from '../ganzhi-foundation';
import { isHuangdaoStar } from '../shichen-facts';
import {
  collectParticipantDayConflicts,
  formatAlmanacParticipantAlerts,
  formatClashSafetyHint,
  type AlmanacData,
} from './participant-alerts';

export type { AlmanacData };
export { collectParticipantDayConflicts, formatAlmanacParticipantAlerts, formatClashSafetyHint };

export interface AlmanacDayLike {
  date: string;
  lunarDate: string;
  jieBoundary?: { name?: string } | null;
  avoids: readonly string[];
  match: { support: readonly string[] };
}

const EXTRA_MATCH_MAP: Record<string, readonly string[]> = {
  搬家入宅: ['搬家', '入宅', '移徙'],
  嫁娶领证: ['结婚', '嫁娶', '领证', '订婚', '订盟'],
  开业启动: ['开业', '开市', '开张'],
  签约立券: ['签约', '立券', '交易'],
  修造动土: ['动土', '修造', '装修'],
  出行赴任: ['出行', '赴任', '移徙'],
};

const EVENING_BIZ_EXCLUDE = new Set(['早子时', '晚子时', '丑时', '寅时', '亥时', '戌时']);

/** 从所问事项中提炼黄历关注焦点标签与扩展忌宜检索词。 */
export function resolveAlmanacFocusSearchTerms(topicLabel: string, question = ''): {
  focusLabel: string;
  focusKeywords: string[];
  extraSearchTerms: string[];
} {
  const clean = stripNegatedClauses(stripQuestionBackground(question)).trim();
  if (!clean) return { focusLabel: topicLabel, focusKeywords: [], extraSearchTerms: [] };
  const extras: string[] = [];
  if (/搬家|入宅|移徙|乔迁/.test(clean) && !topicLabel.includes('搬家')) extras.push('搬家入宅');
  if (/结婚|嫁娶|领证|订婚|订盟/.test(clean) && !topicLabel.includes('婚')) extras.push('嫁娶领证');
  if (/开业|开市|开张|启用|启幕|揭牌|入驻|进驻|新?工作室/.test(clean) && !topicLabel.includes('开业')) extras.push('开业启动');
  if (/签约|合同|立券|交易/.test(clean) && !topicLabel.includes('签约')) extras.push('签约立券');
  if (/动土|装修|修造/.test(clean) && !topicLabel.includes('动土')) extras.push('修造动土');
  if (/出行|出差|旅游/.test(clean) && !topicLabel.includes('出行')) extras.push('出行赴任');
  const inferred = parseQuestionContext(question).inferredTopic;
  const topicHint = inferred === 'caifu' && !extras.length && topicLabel === '自定义事项' ? '求财交易' : '';
  const focusLabel = [topicLabel, ...extras, topicHint].filter(Boolean).join('·');
  const extraSearchTerms = extras.flatMap((k) => EXTRA_MATCH_MAP[k] ?? []);
  return { focusLabel, focusKeywords: extras, extraSearchTerms };
}

/** 排序的传统节期扣分仅用农历节日，公历窗口只作办事提醒。 */
export function lunarFestival(lunarDate: string): string | null {
  if (lunarDate.includes('闰')) return null;
  if (lunarDate.includes('八月十五')) return '中秋节';
  if (lunarDate.includes('五月初五')) return '端午节';
  if (/正月初[一二三]/.test(lunarDate)) return '春节';
  return null;
}

export function classifyAlmanacHoliday(day: { date?: string; lunarDate: string; jieBoundary?: { name?: string } | null }): string | null {
  const md = day.date ? day.date.slice(5) : '';
  const festival = lunarFestival(day.lunarDate);
  if (festival) return festival;
  if (md === '01-01') return '元旦';
  if (md >= '05-01' && md <= '05-03') return '五一前后';
  if (md >= '10-01' && md <= '10-07') return '国庆前后';
  if (day.jieBoundary?.name === '清明') return '清明';
  return null;
}

export function isAlmanacEmergencySecondaryDay(
  date: string,
  daysByDate: ReadonlyMap<string, AlmanacDayLike>,
  extraSearchTerms: readonly string[],
): boolean {
  if (!extraSearchTerms.length) return false;
  const day = daysByDate.get(date);
  if (!day || day.match.support.length > 0) return false;
  if (!classifyAlmanacHoliday(day)) return false;
  return extraSearchTerms.some((term) => day.avoids.some((a) => a.includes(term)));
}

/** 将次选池一致划分为常规次选与节期兼犯忌应急候补，确保摘要计数与正文一致。 */
export function partitionAlmanacSecondaryDays<T extends { date: string }>(
  secondaryDays: readonly T[],
  daysByDate: ReadonlyMap<string, AlmanacDayLike>,
  extraSearchTerms: readonly string[],
): { normalSecondary: T[]; emergencySecondary: T[] } {
  const normalSecondary: T[] = [];
  const emergencySecondary: T[] = [];
  for (const item of secondaryDays) {
    if (isAlmanacEmergencySecondaryDay(item.date, daysByDate, extraSearchTerms)) {
      emergencySecondary.push(item);
    } else {
      normalSecondary.push(item);
    }
  }
  return { normalSecondary, emergencySecondary };
}

/** 硬性时窗及黄道吉时已由排盘筛选。问办公时优先展示日间，不改原盘。 */
export function preferredAlmanacHours<T extends { name: string }>(hours: T[], wantWorkWindow: boolean) {
  if (!wantWorkWindow) return hours;
  const biz = hours.filter((h) => !EVENING_BIZ_EXCLUDE.has(h.name));
  return biz.length ? biz : hours;
}

export const JIE_LU_BY_STEM: Record<string, readonly string[]> = {
  甲: ['申', '酉'], 己: ['申', '酉'],
  乙: ['午', '未'], 庚: ['午', '未'],
  丙: ['辰', '巳'], 辛: ['辰', '巳'],
  丁: ['寅', '卯'], 壬: ['寅', '卯'],
  戊: ['子', '丑'], 癸: ['子', '丑'],
};

/** 从所问事项中提炼黄历关注焦点标签，无额外事项补充时返回主题名。 */
export function resolveAlmanacQuestionFocus(topicLabel: string, question = ''): { focusLabel: string; focusKeywords: string[] } {
  const { focusLabel, focusKeywords } = resolveAlmanacFocusSearchTerms(topicLabel, question);
  return { focusLabel, focusKeywords };
}

/** 从已排定分级推荐中按所问事项提炼 Top 3 优选/补位日期及最佳两小时吉时窗口（纯渲染期函数）。 */
export function buildAlmanacTopDigest(
  rec: AlmanacData['recommendations'],
  selected: readonly AlmanacData['days'][number][],
  topicLabel = '',
  question = '',
  participants: AlmanacData['participants'] = [],
): string {
  const dayByDate = indexBy(selected, (d) => d.date);
  const semanticQ = stripNegatedClauses(stripQuestionBackground(question));
  const { focusLabel, extraSearchTerms } = resolveAlmanacFocusSearchTerms(topicLabel, question);
  const wantWorkNotice = /(?:签约|合同|立券|领证|办理|公证|登记|审批|开业|开市|启用|启幕|入驻|进驻|工作室|公司|办公|工作日)/u.test(semanticQ);
  const holidayTagOf = (day: AlmanacData['days'][number] | undefined) => {
    if (!day) return '';
    if (day.mainlandHoliday) return `${day.mainlandHoliday.region}${day.mainlandHoliday.name}${day.mainlandHoliday.status}`;
    const holiday = classifyAlmanacHoliday(day);
    if (holiday) return holiday;
    if (wantWorkNotice && (day.weekday === '星期六' || day.weekday === '星期日')) return '周末需核对营业';
    return '';
  };
  const formatPick = (entry: AlmanacData['recommendations']['ranked'][number], roleTag = '') => {
    const day = dayByDate.get(entry.date);
    const finalHours = preferredAlmanacHours(entry.bestHours, wantWorkNotice);
    const hoursText = finalHours.slice(0, 2).map((h) => {
      const bizTag = wantWorkNotice && EVENING_BIZ_EXCLUDE.has(h.name) ? '·晚间非办公' : '';
      const mildCautions = h.hourCautions ?? [];
      const mildTag = mildCautions.length ? `·留意:${mildCautions.join('/')}` : '';
      return `${h.name}(${h.range}·黄道${bizTag}${mildTag})`;
    }).join('、') || entry.bestHoursReason || '无合规吉时';
    const extraHits = day && extraSearchTerms.length
      ? extraSearchTerms.filter((t) => day.recommends.some((r) => r.includes(t)))
      : [];
    const mergedSupport = [...new Set([...(day?.match.support ?? []), ...extraHits])];
    const hitSupport = mergedSupport.length ? `·宜[${mergedSupport.slice(0, 3).join('、')}]` : '';
    const extraAvoids = day && extraSearchTerms.length
      ? extraSearchTerms.filter((t) => day.avoids.some((a) => a.includes(t)))
      : [];
    const extraAvoidTag = extraAvoids.length ? `·⚠️兼问动作犯忌[${extraAvoids.slice(0, 3).join('、')}]` : '';
    const majorBreaks = entry.majorTabooGods.filter((g) => g === '岁破' || g === '月破');
    const breakTag = majorBreaks.length ? `·⚠️大煞(${majorBreaks.join('/')})` : '';
    const holidayTag = holidayTagOf(day);
    const holidayNote = holidayTag ? `·${holidayTag}` : '';
    const hasGuiJi = Boolean(day?.gods.some((g) => g.name === '归忌'));
    const guiJiNote = hasGuiJi && /搬|入宅|移徙|乔迁|出行/u.test(semanticQ) ? '·犯归忌(忌入宅移徙出行)' : '';
    const zhiDayNote = entry.dayOfficer === '执' ? '·执日(宜固守签约，大兴移徙/开工慎用)' : '';
    const participantConflicts = collectParticipantDayConflicts(day, participants);
    const participantTag = (participantConflicts.length ? `·⚠️参与人(${participantConflicts.slice(0, 2).join('·')})` : '')
      + (day?.participation ? `·${day.participation.note}` : '');
    const safetyHint = day ? `·${formatClashSafetyHint(day.clash)}` : '';
    const officerNote = entry.dayOfficer === '闭' && !day?.match.support.length ? '·闭日主闭塞宜避开张签约' : '';
    const compoundDeny = extraAvoids.length && holidayTag && !day?.match.support.length
      ? '·应急候补（无主宜·节期兼犯忌，建议扩窗重择或拆日分办）'
      : '';
    return `${roleTag}${entry.date}(${entry.weekday}·${entry.dayOfficer}·${entry.huangdao ? '黄道' : '黑道'}${holidayNote}${breakTag}${officerNote}${zhiDayNote}${guiJiNote}${hitSupport}${extraAvoidTag}${compoundDeny}${participantTag}${entry.baziMatchSummary ? `·${promptInlineValue(entry.baziMatchSummary)}` : ''}${safetyHint}) 吉时:${hoursText}`;
  };
  const formatAvoidSummary = (entry: AlmanacData['recommendations']['ranked'][number]) => {
    const day = dayByDate.get(entry.date);
    const dayKongWang: readonly string[] = day?.traditionalFacts.kongWang ?? [];
    const dayStemChar = day?.ganzhi.day[0] ?? '';
    const dayBranchChar = day?.ganzhi.day[1] ?? '';
    const shownCleanNames = new Set(preferredAlmanacHours(entry.bestHours, wantWorkNotice).map((h) => h.name));
    const tabooCautions = (day?.hours ?? []).flatMap((h) => {
      if (shownCleanNames.has(h.name)) return [];
      const hb = h.ganzhi[1] ?? '';
      const rawCautions = (h.hourCautions ?? []).filter((c) => c !== '日旬空' && c !== '截路空亡');
      const hardReasons: string[] = [...rawCautions];
      if (h.match.restriction && !hardReasons.includes(h.match.restriction)) hardReasons.push(h.match.restriction);
      if (dayBranchChar && isLiuchong(hb, dayBranchChar) && !hardReasons.some((r) => r.includes('日破') || r.includes('冲当日'))) {
        hardReasons.push(`冲当日${dayBranchChar}`);
      }
      if (h.twelveStar && !isHuangdaoStar(h.twelveStar)) {
        hardReasons.push(`${h.twelveStar}黑道`);
      }
      if (h.screening.status === '有明确限制') {
        for (const sr of h.screening.reasons) {
          if (sr.strength === '明确限制' && !hardReasons.some((r) => r.includes(sr.text.slice(0, 8)))) {
            const compactText = sr.source === '参与人关系'
              ? sr.text.replace(/^([^：:\[]+)(?:\[时段未定\]|（时段未定）)?[：:](?:候选)?[日时]支[子丑寅卯辰巳午未申酉戌亥](?:与|可能涉|涉)/u, '$1:')
              : sr.text;
            hardReasons.push(compactText.replace(/%时段\]/gu, '%时段·按真实候选时段毫秒占比]'));
          }
        }
        if (!hardReasons.length && h.screening.reasons[0]?.text) hardReasons.push(h.screening.reasons[0].text);
      }
      const effDayGz = h.effectiveDayGanZhi;
      const effStem = effDayGz?.[0] ?? dayStemChar;
      const effKongWang = effDayGz && effDayGz !== day?.ganzhi.day ? getVoidBranches(effDayGz) : dayKongWang;
      const voidReasons: string[] = [];
      if (effKongWang.includes(hb)) voidReasons.push('日旬空');
      if ((JIE_LU_BY_STEM[effStem] ?? []).includes(hb)) voidReasons.push('截路空亡');
      if (h.name === '晚子时') voidReasons.push('次日干支日界');
      const reasons = [...new Set([...hardReasons, ...voidReasons])];
      if (!reasons.length) {
        reasons.push(wantWorkNotice && EVENING_BIZ_EXCLUDE.has(h.name) ? '黄道·非办公时段' : '非优先时段');
      }
      return reasons.length ? [`${h.name}(${reasons.slice(0, 3).map(promptInlineValue).join('/')})`] : [];
    });
    return tabooCautions.length
      ? `${entry.date}避：${tabooCautions.slice(0, 13).join('、')}${tabooCautions.length > 13 ? `等${tabooCautions.length}时` : ''}`
      : '';
  };
  const hasCompoundAvoid = (entry: AlmanacData['recommendations']['ranked'][number]) => {
    const day = dayByDate.get(entry.date);
    const avoidPenalty = extraSearchTerms.length && day && extraSearchTerms.some((t) => day.avoids.some((a) => a.includes(t))) ? 2 : 0;
    const holidayPenalty = day && holidayTagOf(day) ? (day.match.support.length ? 1 : 2) : 0;
    const eveningOnlyPenalty = wantWorkNotice && entry.bestHours.length > 0 && entry.bestHours.every((h) => EVENING_BIZ_EXCLUDE.has(h.name)) ? 1 : 0;
    return avoidPenalty + holidayPenalty + eveningOnlyPenalty;
  };
  const comparePicks = (a: (typeof rec.ranked)[number], b: (typeof rec.ranked)[number]) =>
    Number(!a.bestHours.length) - Number(!b.bestHours.length) || hasCompoundAvoid(a) - hasCompoundAvoid(b);
  const rangeBoundaryGapNote = (() => {
    const m = question.match(/(\d{1,2})\s*月下旬/u);
    if (!m || !selected.length) return '';
    const qMonth = Number(m[1]);
    const firstDate = selected[0]!.date;
    const lastDate = selected.at(-1)!.date;
    const inMonth = selected.filter(({ date }) => Number(date.slice(5, 7)) === qMonth);
    if (!inMonth.length) return '';
    const monthEnd = daysInGregorianMonth(Number(inMonth[0]!.date.slice(0, 4)), qMonth);
    const present = new Set(inMonth.map(({ date }) => Number(date.slice(8, 10))));
    const missing = Array.from({ length: monthEnd - 20 }, (_, i) => i + 21).filter((d) => !present.has(d));
    if (!missing.length) return '';
    return `〔区间边界提示：已列日期从 ${firstDate} 至 ${lastDate}，尚未涵盖${qMonth}月${missing.join('、')}日；如欲对比完整下旬更佳开日/成日，请补全 ${String(qMonth).padStart(2, '0')}-21 至 ${String(qMonth).padStart(2, '0')}-${monthEnd} 重查〕`;
  })();
  const scopePrefix = focusLabel ? `〔${focusLabel}〕` : '';
  const firstSelected = selected[0];
  const firstRanked = firstSelected ? rec.ranked.find((r) => r.date === firstSelected.date) : undefined;
  const firstDayDowngrade = firstRanked && firstRanked.tier !== '优选'
    ? (() => {
        const reason = firstSelected?.screening.reasons.map((r) => promptInlineValue(r.text)).join('；') || firstRanked.bestHoursReason || (firstRanked.dayOfficer === '闭' ? '闭日主闭塞非优选' : '未达全吉优选门槛');
        return `（首日${firstRanked.date}降档因：${reason}）`;
      })()
    : '';
  const orderedPreferred = [...rec.preferredDays].sort(comparePicks);
  const orderedSecondary = [...rec.secondaryDays].sort(comparePicks);
  const boundaryPrefix = rangeBoundaryGapNote ? `${rangeBoundaryGapNote} ` : '';
  if (orderedPreferred.length) {
    const chosen = orderedPreferred.slice(0, 3);
    const picks = chosen.map((d) => formatPick(d));
    const avoidEntries = [...chosen];
    if (picks.length < 3 && orderedSecondary.length) {
      const extra = orderedSecondary.slice(0, 3 - picks.length);
      picks.push(...extra.map((d) => formatPick(d, '（次选备选）')));
      avoidEntries.push(...extra);
    }
    const picksJoined = picks.join(' ｜ ');
    const picksText = picksJoined.length > 320 ? `\n- ${picks.join('\n- ')}` : picksJoined;
    const avoidLines = avoidEntries.map(formatAvoidSummary).filter(Boolean);
    return `${scopePrefix}${boundaryPrefix}Top 优选直出（最优吉时窗）：${picksText}${firstDayDowngrade}。${avoidLines.length ? `\n候选日避时明细：\n- ${avoidLines.join('\n- ')}` : ''}`;
  }
  if (orderedSecondary.length) {
    const { normalSecondary: normalSec, emergencySecondary: emergencySec } = partitionAlmanacSecondaryDays(
      orderedSecondary,
      dayByDate,
      extraSearchTerms,
    );
    const chosen = (normalSec.length ? normalSec : emergencySec).slice(0, 3);
    const picks = chosen.map((d) => formatPick(d));
    const picksJoined = picks.join(' ｜ ');
    const picksText = picksJoined.length > 320 ? `\n- ${picks.join('\n- ')}` : picksJoined;
    const avoidLines = chosen.map(formatAvoidSummary).filter(Boolean);
    const top = chosen[0]!;
    const day = dayByDate.get(top.date);
    const hasDaytimeBizHour = top.bestHours.some(h => !EVENING_BIZ_EXCLUDE.has(h.name));
    const noMainYiOnHoliday = Boolean(day && holidayTagOf(day) && !day.match.support.length);
    const relaxAdvice = !hasDaytimeBizHour || noMainYiOnHoliday
      ? '；因次选亦缺乏常规白天吉时或适逢节期，建议放宽日期区间或将核心签约与常规落地拆日分办'
      : '';
    const reason = day?.screening.reasons.map((r) => promptInlineValue(r.text)).join('；') || top.bestHoursReason || '未达全吉优选门槛';
    const emergencyTail = normalSec.length && emergencySec.length
      ? `（另有应急兜底日 ${emergencySec.map((d) => d.date).join('、')} 属无主宜且节期犯忌，不作推荐次选）`
      : '';
    return `${scopePrefix}${boundaryPrefix}无全吉优选，次选折中Top：${picksText}（首日降档因：${reason}${relaxAdvice}）${emergencyTail}。${avoidLines.length ? `\n候选日避时明细：\n- ${avoidLines.join('\n- ')}` : ''}`;
  }
  if (rec.cautionDays.length) {
    const top = rec.cautionDays.find(entry => !dayByDate.get(entry.date)?.participation?.excludedIds.length);
    if (!top) return `${scopePrefix}所选日期无全员已出生的完整候选时辰，仅列历法与已确认参与人资料，不作应急推荐。`;
    const avoidLine = formatAvoidSummary(top);
    return `${scopePrefix}全段均属慎用，应急备选：${formatPick(top)}${top.majorTabooGods.length ? `（犯${top.majorTabooGods.join('、')}）` : ''}。${avoidLine ? `\n候选日避时明细：\n- ${avoidLine}` : ''}`;
  }
  return '暂无候选日期。';
}
