import tables from './data/prompt.json';
import type { z } from 'zod';
import type { xuankongInput } from '../../schemas/index';
import { formatSchoolGuidance, type SchoolGuidanceEntry } from '../../prompt/prompt-selection';
import { selectXuankongClassics } from '../classics/fengshui';
import { formatClassicExcerpts } from '../classics/types';
import { evaluateXuankongSchoolAlgorithms, formatSchoolAlgorithmSection } from '../school-algorithms';
import { buildMethodSituationDigest } from '../situation-digest';
import { getSolarTerm, getSolarTermPillarsAt, getSolarTermTime } from '../calendar';
import { stripNegatedClauses, stripQuestionBackground } from '../question-context';
import { formatCivilDate, pad2, resolveCivilTime } from '../shared/civil-time';
import { selectPalaceFocusStars } from './foundation';
import { monthFlyingStar } from './flow';
import { DOUBLE_STAR_META, formatZhengLing, starTimeliness } from './rules';
import { buildXuankongTopicFocus } from './topic-focus';
import {
  buildXuankongFlowAlerts,
  buildXuankongPatternRelations,
  buildXuankongZoneVerdicts,
  detectFengshuiScenario,
  evaluateZhaoPalaceWaterBlock,
  formatPairLabel,
  formatXuankongCombinationName,
  formatYearStarTag,
  isXuankongOfficeScenario,
  resolveXuankongEvaluationYun,
  type FengshuiScenario,
  type XuankongData,
earthSetForRole,
} from './adjudication';

type Input = z.infer<typeof xuankongInput>;
export type { FengshuiScenario, XuankongData };
export {
  buildXuankongFlowAlerts,
  buildXuankongZoneVerdicts,
  detectFengshuiScenario,
  formatXuankongCombinationName,
  resolveXuankongEvaluationYun,
};

const schoolGuidance: Record<'shenshi' | 'wuchang', SchoolGuidanceEntry> = tables.schoolGuidance;

function formatMonthJieBoundaryNote(monthFlow: NonNullable<XuankongData['flow']>['month']): string {
  if (!monthFlow) return '';
  const mDate = monthFlow.date as { year: number; month: number; day: number };
  const jie = getSolarTerm(mDate.year, mDate.month * 2 - 1);
  const jieDayNum = getSolarTermTime(jie).getSolarDay().getDay();
  const postDay = Math.min(28, jieDayNum + 1);
  const preMonth = monthFlyingStar(mDate.year, mDate.month, 1);
  const postMonth = monthFlyingStar(mDate.year, mDate.month, postDay);
  if (preMonth.monthBranch === postMonth.monthBranch) return '';
  const isPreJie = monthFlow.monthBranch === preMonth.monthBranch;
  const altMonth = isPreJie ? postMonth : preMonth;
  const curSampleDay = isPreJie ? 1 : postDay;
  const altSampleDay = isPreJie ? postDay : 1;
  const curPillar = getSolarTermPillarsAt(resolveCivilTime({ year: mDate.year, month: mDate.month, day: curSampleDay, hour: 12, minute: 0, second: 0, timezone: 8 }).utcTimestamp).month;
  const altPillar = getSolarTermPillarsAt(resolveCivilTime({ year: mDate.year, month: mDate.month, day: altSampleDay, hour: 12, minute: 0, second: 0, timezone: 8 }).utcTimestamp).month;
  const jieStr = `${pad2(mDate.month)}-${pad2(jieDayNum)}`;
  if (isPreJie) {
    return `节气月界：${mDate.year}-${pad2(mDate.month)}-${pad2(mDate.day)} 位于${jie.getName()}（${jieStr}）前之${curPillar}月（${monthFlow.starName}入中）；${jie.getName()}交节起（${jieStr}起）转属${altPillar}月（${altMonth.starName}入中）。`;
  }
  return `节气月界：${mDate.year}-${pad2(mDate.month)}-${pad2(mDate.day)} 位于${jie.getName()}（${jieStr}）后之${curPillar}月（${monthFlow.starName}入中）；公历 ${pad2(mDate.month)}-01 至${jie.getName()}交节前属${altPillar}月（${altMonth.starName}入中）。`;
}

export function renderXuankongPrompt(data: XuankongData, question: string, options?: Input['prompt']) {
  const semanticQuestion = stripNegatedClauses(stripQuestionBackground(question));
  const isOfficePrompt = isXuankongOfficeScenario(semanticQuestion);
  const flowYun = resolveXuankongEvaluationYun(data.flow?.year.year);
  const hasMonthlyOnlyIntent = Boolean(data.flow?.month)
    && /(?:流月|\d+\s*月|本月|下月|上月)/u.test(semanticQuestion)
    && !/(?:流日|今日|今天|当日|当天|\d+\s*日|\d+\s*号|流时)/u.test(semanticQuestion);
  const hasAnnualOnlyIntent = Boolean(data.flow?.year)
    && /(?:20\d{2}\s*年|今年|明年|流年|九运|全年)/u.test(semanticQuestion)
    && !/(?:流月|\d+\s*月|本月|下月|上月|流日|今日|今天|当日|当天|\d+\s*日|\d+\s*号|流时)/u.test(semanticQuestion);
  const showMonthFlow = Boolean(data.flow?.month) && !hasAnnualOnlyIntent;
  const showDayFlow = Boolean(data.flow?.day) && !hasMonthlyOnlyIntent && !hasAnnualOnlyIntent;
  const isMultiChart = data.charts.length > 1;
  const jiuyunNote = isOfficePrompt
    ? '九运换天心提醒：2024年交九运后，商业写字楼如未整栋翻建或改立大楼总向，仍依原建下卦论盘；如完成全栋翻建或重立外门总向则须按九运重新立极核盘（且实测立向偏离正中超3°须复核是否入兼向替卦）。'
    : '九运换天心提醒：2024年交九运后，旧运建宅如未全面换顶大修/改门纳气仍依原建下卦论盘；如已完成屋顶重修或大改立向则须按九运重新立极核盘（且实测立向偏离正中超3°须复核是否入兼向替卦）。';
  const charts = data.charts.map((chart) => {
    const yun = chart.period.yun;
    const evaluationYun = flowYun ?? yun;
    const zl = formatZhengLing(evaluationYun, true);
    const lingPalace = chart.palaces.find((p) => earthSetForRole(evaluationYun, 'ling').has(p.earth));
    const lingFiveWarn = lingPalace?.water === 5 ? `（⚠️注：该零神${lingPalace.name}宫向星恰逢五黄，严忌见水强催）` : '';
    const candidateLabel = (data.measurement?.candidates.length ?? 0) > 1
      ? chart.isCenterReading ? '（中心读数盘，待复测核定）' : '（误差范围候选盘）'
      : '';
    const { sitting, facing } = chart.formationEvidence;
    const activeCastleInEval = evaluationYun !== yun
      ? chart.castleGate.candidates.filter((c) => c.classification !== '未成城门' && c.evidence.waterStar === evaluationYun).map((c) => `${c.role}${c.mountain}方`)
      : [];
    const gatePeriodNote = evaluationYun !== yun
      ? `〔注：原建${yun}运城门于当前${evaluationYun}运已退气，九运纳气改重${evaluationYun}紫/${(evaluationYun % 9) + 1}白${activeCastleInEval.length ? `；惟${activeCastleInEval.join('、')}向星恰值${evaluationYun}运当令可参用` : ''}〕`
      : '';
    const zhaoBlockNote = evaluateZhaoPalaceWaterBlock(chart, evaluationYun);
    return [`${chart.period.yuan}${yun}运（${chart.period.startYear}–${chart.period.endYear}），${chart.sitMountain}山${chart.facingMountain}向，${chart.mode}，${chart.formation}${candidateLabel}。`,
      ...(evaluationYun !== yun ? [`按${evaluationYun}运评估飞星旺衰。`] : []),
      `坐宫山${sitting.mountain}向${sitting.water}，向宫山${facing.mountain}向${facing.water}。到山：${chart.arrival.shanToMountain ? '是' : '否'}；到向：${chart.arrival.xiangToFacing ? '是' : '否'}。${chart.formationEvidence.limitation ?? ''}`,
      `元运水神（正零照）：正神${zl.zheng}；零神${zl.ling}${lingFiveWarn}；照神${zl.zhao}${zhaoBlockNote}。`,
      ...(chart.replacement ? [`替星：山${chart.replacement.mountain.originalCenterStar}→${chart.replacement.mountain.replacementStar}（${chart.replacement.mountain.referenceMountain}、${chart.replacement.mountain.yuanDragon}、${chart.replacement.mountain.direction}、${chart.replacement.mountain.reason}）；向${chart.replacement.facing.originalCenterStar}→${chart.replacement.facing.replacementStar}（${chart.replacement.facing.referenceMountain}、${chart.replacement.facing.yuanDragon}、${chart.replacement.facing.direction}、${chart.replacement.facing.reason}）。`] : []),
      `城门盘面：${chart.castleGate.candidates.map((c) => `${c.role}${c.mountain}方（${c.gongName}宫·${c.classification}${c.evidence.waterStar === evaluationYun ? `·向盘${c.evidence.waterStar}当令` : c.evidence.waterTimeliness ? `·原建${yun}运标${c.evidence.waterTimeliness}` : ''}）`).join('；')}。${gatePeriodNote}城门实际可用性须结合同元方的门路、水口与来去水核实。`,
      ...chart.palaces.map((p) => {
        const dirLabel = p.direction === '中' && p.name === '中' ? '中宫' : `${p.direction}${p.name}`;
        const pairKey = `${p.mountain}${p.water}`;
        const pair = DOUBLE_STAR_META[pairKey];
        const note = pair ? `［${formatPairLabel(pairKey, pair.label, isOfficePrompt)}］` : '';
        const yearTag = p.yearStar ? formatYearStarTag(p.yearStar, evaluationYun) : '';
        const yearLabel = p.yearStar ? `、年${p.yearStar}${yearTag ? `(${yearTag})` : ''}` : '';
        return `${dirLabel}（${p.earth}宫）：运${p.period}、山${p.mountain}（${starTimeliness(p.mountain, evaluationYun)}）、向${p.water}（${starTimeliness(p.water, evaluationYun)}）${yearLabel}${showMonthFlow && p.monthStar ? `、月${p.monthStar}` : ''}${showDayFlow && p.dayStar ? `、日${p.dayStar}` : ''}${showDayFlow && p.hourStar ? `、时${p.hourStar}` : ''}${note}`;
      }),
      `组合：${chart.combinations.map((item) => formatXuankongCombinationName(item, chart.palaces)).join('、') || '未命中已列组合'}。${chart.combinations.some((item) => 'scope' in item.evidence && item.evidence.scope === '单宫') ? '（注：单宫伏/反吟仅单宫数值巧合，非全盘反伏吟大凶）' : ''}`,
      ...(!isMultiChart && evaluationYun === 9 && yun !== 9 ? [jiuyunNote] : [])].join('\n');
  });
  const sharedJiuyunNote = isMultiChart && data.charts.some((chart) => (flowYun ?? chart.period.yun) === 9 && chart.period.yun !== 9)
    ? `\n\n${jiuyunNote}`
    : '';
  const patternEvidence = data.charts.flatMap((chart) => chart.combinations.filter(({ evidence }) =>
    !('scope' in evidence) || evidence.scope === '全盘').map((item) =>
    `${chart.period.yun}运${chart.sitMountain}山${chart.facingMountain}向 · ${formatXuankongCombinationName(item, chart.palaces)}。${item.note}`));
  const warningsText = data.measurement
    ? (data.measurement.warnings.map((w) => w.replace(/。+$/u, '')).join('；') || '未跨二十四山边界')
    : '';
  const headerLines = [
    data.measurement ? `修正后坐山${data.measurement.correctedDegree}°；${data.measurement.stability}；${warningsText}。` : '',
    data.periodBoundary === '交界双候选' ? `运期跨立春交运边界，保留${data.charts.length}组候选。` : data.charts.length > 1 ? `共${data.charts.length}组候选盘。` : '',
  ].filter(Boolean);
  const schools = formatSchoolGuidance(options?.schools, schoolGuidance);
  const xkFocusStars = selectPalaceFocusStars(data.charts, 'xuankong');
  const classics = options?.includeClassics
    ? formatClassicExcerpts(
        selectXuankongClassics(xkFocusStars, {
          yun: data.periodBoundary === '已核定' ? data.charts[0]?.period.yun : undefined,
          schools: options?.schools,
          scopeNote: '当运坐向与煞气焦点宫',
          isSubstitutePlate: data.charts.some((c) => c.mode === '替卦'),
          includeZangshu: true,
        }),
        '典籍片段',
        { showEmptyNote: true },
      )
    : '';
  const digestLines = data.charts.length === 1 ? buildMethodSituationDigest('xuankong', data, question) : [
    `飞星候选：${data.charts.map((chart) => `${chart.period.yun}运${chart.sitMountain}山${chart.facingMountain}向（${chart.formation}）`).join('；')}。`,
  ];
  const dayDateStr = showDayFlow && data.flow?.day
    ? formatCivilDate(data.flow.day.date)
    : '';
  const jieNote = showMonthFlow ? formatMonthJieBoundaryNote(data.flow?.month ?? null) : '';
  const flowSection = data.flow
    ? `【流年${showMonthFlow ? '流月' : ''}${showDayFlow ? '流日' : ''}${showDayFlow && data.flow.hour ? '流时' : ''}】\n年${data.flow.year.year}中宫${data.flow.year.centerStar}${showMonthFlow && data.flow.month ? `；月支${data.flow.month.monthBranch}中宫${data.flow.month.centerStar}` : ''}${showDayFlow && data.flow.day ? `；流日（${dayDateStr}）中宫${data.flow.day.centerStar}` : ''}${showDayFlow && data.flow.hour ? `；流时（${data.flow.hour.date.hour}时）${data.flow.hour.direction}中宫${data.flow.hour.centerStar}${data.input.hourDunMode === 'nearest-jiazi' ? `（${data.flow.hour.rule}）` : ''}` : ''}${jieNote ? `\n${jieNote}` : ''}`
    : '';
  const text = [headerLines.length ? `【玄空飞星】\n${headerLines.join('\n')}` : '',
    digestLines.length ? `【局势要点】\n${digestLines.join('\n')}` : '',
    flowSection,
    `【候选盘】\n${charts.join('\n\n')}${sharedJiuyunNote}`,
    patternEvidence.length ? `【格局证据】\n${patternEvidence.join('\n')}` : '',
    `【方位格局与理气制衡关系】\n${buildXuankongPatternRelations(data, flowYun, question, showMonthFlow, showDayFlow)}`,
    buildXuankongTopicFocus(data, question, flowYun, showMonthFlow, showDayFlow),
    formatSchoolAlgorithmSection(evaluateXuankongSchoolAlgorithms(data, options?.schools)),
    schools,
    classics,
    `【问题】\n${question}`].filter(Boolean).join('\n\n');
  return { text };
}
