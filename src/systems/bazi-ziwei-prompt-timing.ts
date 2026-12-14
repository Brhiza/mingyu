import { requestedZiweiDays, type ZiweiPromptFlow } from './ziwei/horoscope-range';
import { inferFortuneScope, requestedFortuneDates } from '../router-model/fortune-scope';
import { baziDayClashes, baziDaySegments, ziweiDailyText } from './daily-range';
import { formatCivilDate } from './shared/fixed-offset-time';
import { baziCycleTransitions, baziYearWindow, cycleAt } from './bazi/flow-boundaries';
import { getYearSixtyCycle } from './ganzhi-foundation';
import { natalCivilDay } from './shared/natal-age';
import { formatScopeMutagens } from './ziwei-flying';
import { getMutagensByStem, type HeavenlyStem } from './ziwei/index';
import type { BaziZiweiData } from './bazi-ziwei';
import { type BaziZiweiView } from './bazi-ziwei-header';

/** 合参只对照明确问到的日期，不把推测的月窗、参考日附近几天或不同候选混成同一盘。 */
export async function baziZiweiDailyEvidence(data: BaziZiweiData, question: string, anchor: number) {
  const { bazi, ziwei } = data.charts;
  if (!question || data.alignment.kind !== 'exact' || 'unknown' in ziwei || !bazi.chart || !bazi.fortune) return '';
  const local = natalCivilDay(anchor, data.input.birth);
  const scope = inferFortuneScope(question, local.year, local, data.input.birth.year, 'auto');
  const dates = requestedFortuneDates(scope);
  if (!dates.length) return scope.calendarPeriods ? `【合参问期】\n${scope.calendarPeriods.note}本节未列逐日合参。` : '';
  const { birthTimestamp, cycles } = bazi.fortune;
  const zwDays = await requestedZiweiDays(ziwei, dates, birthTimestamp, scope.springFestival);
  const pillars = [bazi.chart.pillars];
  const rows = dates.map((date, index) => {
    const bz = baziDaySegments(date, data.input.baziRules, birthTimestamp, cycles.at(-1)?.endTimestamp).filter(part => part.covered);
    const zw = zwDays[index] ?? [];
    const dateLabel = formatCivilDate(date);
    const bzLine = bz.map(part => part.span.replace(`[北京${dateLabel} `, '[') + baziDayClashes(part.ganZhi, pillars)).join('、');
    const sameSpans = bz.length && bz.length === zw.length && bz.every((part, i) =>
      part.startTimestamp === zw[i].startTimestamp && part.endTimestamp === zw[i].endTimestamp);
    // 只在起止瞬间逐段相同时省略重复的时段。回拨或不同日界保留原 UTC 偏移和换日时刻。
    const zwLine = sameSpans ? '同段依次' + zw.map(part => ziweiDailyText({ ...part, span: '' })).join('、')
      : zw.map(ziweiDailyText).join('、');
    return `${dateLabel} 八字：${bzLine || '无有效段'}；紫微：${zwLine || '无有效段'}`;
  });
  return [
    '【合参指定流日】',
    `相对日按出生地基准日${formatCivilDate(local)}定位。八字取北京日，紫微取出生地民用日，各依原盘换日；含起不含止，出生前及无有效段不推个人流日。大运、流年仅供背景。`,
    ...rows,
  ].join('\n');
}

export function collectTimingLine(value: BaziZiweiView, data: BaziZiweiData, parsedTs: number, anchorYear?: number, flow?: ZiweiPromptFlow) {
  const { bazi } = data.charts;
  const alignment = data.alignment.kind;
  let bzTimingText = value.baziLocated
    ? `当前${value.baziLocated.cycle ? `大运${value.baziLocated.cycle.ganZhi}` : '童限'}、流年${value.baziLocated.year.ganZhi}`
    : '';
  if (!bzTimingText && alignment === 'exact' && bazi.fortune && anchorYear !== undefined) {
    const cy = cycleAt(bazi.fortune.cycles, parsedTs);
    const [transition] = baziCycleTransitions(bazi.fortune.cycles, [baziYearWindow(anchorYear, anchorYear + 3, data.input.baziRules)]);
    let transNote = '';
    if (transition) {
      const d = natalCivilDay(transition.current.startTimestamp, data.input.birth);
      transNote = `（交脱:${d.year}/${d.month}月${transition.previous.ganZhi}→${transition.current.ganZhi}）`;
    }
    const yearsStr = [0, 1, 2].map((off) => `${anchorYear + off}${getYearSixtyCycle(anchorYear + off)}`).join('/');
    const child = bazi.fortune.childhood;
    const inChildhood = child && child.startTimestamp <= parsedTs && parsedTs < child.endTimestamp;
    const period = cy ? `大运${cy.ganZhi}` : inChildhood ? '童限（尚未起运）' : '';
    bzTimingText = period ? `参考${period}${transNote}·近3年：${yearsStr}` : '基准时刻在已排岁运范围外';
  }
  let zwTimingText = value.ziweiReference
    ? `${value.ziweiReference.layers.decadal.name || '大限'}${value.ziweiReference.layers.decadal.heavenlyStem}${value.ziweiReference.layers.decadal.earthlyBranch}（${formatScopeMutagens(value.ziweiReference.layers.decadal.mutagenPlacements)}）、流年${value.ziweiReference.layers.yearly.heavenlyStem}${value.ziweiReference.layers.yearly.earthlyBranch}（${formatScopeMutagens(value.ziweiReference.layers.yearly.mutagenPlacements)}）`
    : '';
  if (!zwTimingText && flow) {
    const palace = value.ziwei.palaces[flow.decadal.index]!;
    const mutLabel = (stem: string) => {
      const ms = getMutagensByStem(stem as HeavenlyStem, value.ziweiBasis.rules.mutagenSchool);
      return ms.length === 4 ? `禄${ms[0]}/权${ms[1]}/科${ms[2]}/忌${ms[3]}` : '';
    };
    const annSummary = [0, 1, 2].map((off) => {
      const yr = flow.year + off;
      const gz = getYearSixtyCycle(yr);
      const p = value.ziwei.palaces.find((x) => x.earthlyBranch === gz[1]);
      const ms = getMutagensByStem(gz[0] as HeavenlyStem, value.ziweiBasis.rules.mutagenSchool);
      return `${yr}${gz}(${p?.name ?? gz[1]}·禄${ms[0]}/忌${ms[3]})`;
    }).join('/');
    const label = flow.kind === 'childhood' ? '童限' : `第${Math.ceil(flow.range[0] / 10)}大限`;
    zwTimingText = `参考${label}·${palace.name}${palace.heavenlyStem}${palace.earthlyBranch}(${flow.range.join('–')}岁·${mutLabel(palace.heavenlyStem)})、流年${annSummary}`;
  }
  return { bzTimingText, zwTimingText };
}
