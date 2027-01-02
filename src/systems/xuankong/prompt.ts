import { castleGateStatus } from './castle-gate-status';
import tables from './data/prompt.json';
import type { z } from 'zod';
import type { xuankongInput } from '../../schemas/index';
import { formatSchoolGuidance, type SchoolGuidanceEntry } from '../../prompt/prompt-selection';
import { selectXuankongClassics } from '../classics/fengshui';
import { formatClassicExcerpts } from '../classics/types';
import { formatSchoolAlgorithmSection } from '../school-algorithms/format';
import { evaluateXuankongSchoolAlgorithms } from '../school-algorithms/xuankong';
import { digestXuankong } from '../situation-digest/fengshui';
import { xuankongFlowScope } from './flow-scope';
import { formatCivilDate } from '../shared/civil-time';
import { selectPalaceFocusStars } from './foundation';
import { formatSitMeasurement } from '../compass';
import { monthFlyingStarSegments } from './flow';
import { DOUBLE_STAR_META, HOURLY_STAR_SCOPE, formatZhengLing, NINE_STAR_SHORT, starTimeliness } from './rules';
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
  summarizeHourlyFlowHints,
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
  const { year, month } = monthFlow.date;
  const periods = monthFlyingStarSegments(year, month);
  return `节气月界（${periods[0]!.jie}交节秒起换盘，含起不含止）：${periods.map(p =>
    `${p.span}${p.solarTermYear}年盘·${p.monthGanZhi}月（${p.starName}入中）${p.monthBranch === monthFlow.monthBranch ? '〔所选时点〕' : ''}`
  ).join('；')}。`;
}

export function renderXuankongPrompt(data: XuankongData, question: string, options?: Input['prompt']) {
  const isOfficePrompt = isXuankongOfficeScenario(question);
  const flowYun = resolveXuankongEvaluationYun(data.flow?.year.year);
  const { showMonthFlow, showDayFlow } = xuankongFlowScope(data.flow, question);
  const isMultiChart = data.charts.length > 1;
  const originalMode = data.charts[0]?.mode ?? '下卦';
  const renovation = isOfficePrompt ? '商业写字楼整栋翻建或改立大楼总向' : '旧宅全面换顶大修或大改立向';
  const jiuyunNote = `九运换天心提醒：2024年立春交九运后，若未发生${renovation}，仍依原建${originalMode}论盘；如已改建须复核实际起运年。本盘按偏离山中线超过4.5°且不到7.5°核对兼向替卦，须计入测量误差。`;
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
      ? chart.castleGate.candidates.filter((c) => castleGateStatus(c.classification, c.evidence.waterStar, yun, evaluationYun).activeWater).map((c) => `${c.role}${c.mountain}方`)
      : [];
    const gatePeriodNote = evaluationYun !== yun
      ? `〔注：原建${yun}运城门于当前${evaluationYun}运已退气，按${evaluationYun}运核对${NINE_STAR_SHORT[evaluationYun]}与${NINE_STAR_SHORT[(evaluationYun % 9) + 1]}${activeCastleInEval.length ? `；惟${activeCastleInEval.join('、')}向星恰值${evaluationYun}运当令可参用` : ''}〕`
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
        const monthLabel = showMonthFlow && p.monthStar ? `、月${p.monthStar}(${starTimeliness(p.monthStar, evaluationYun)})` : '';
        const dayLabel = showDayFlow && p.dayStar ? `、日${p.dayStar}(${starTimeliness(p.dayStar, evaluationYun)})` : '';
        const hourLabel = showDayFlow && p.hourStar ? `、时${p.hourStar}(${starTimeliness(p.hourStar, evaluationYun)})` : '';
        return `${dirLabel}（${p.earth}宫）：运${p.period}、山${p.mountain}（${starTimeliness(p.mountain, evaluationYun)}）、向${p.water}（${starTimeliness(p.water, evaluationYun)}）${yearLabel}${monthLabel}${dayLabel}${hourLabel}${note}`;
      }),
      ...(showDayFlow && data.flow?.hour ? [summarizeHourlyFlowHints(chart, evaluationYun, isOfficePrompt)].filter(Boolean) : []),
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
    data.measurement && data.input.orientation.kind === 'degree' ? `${formatSitMeasurement(data.input.orientation, data.measurement)}${warningsText}。` : '',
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
  const digestLines = data.charts.length === 1 ? digestXuankong(data) : [
    `飞星候选：${data.charts.map((chart) => `${chart.period.yun}运${chart.sitMountain}山${chart.facingMountain}向（${chart.formation}）`).join('；')}。`,
  ];
  const dayDateStr = showDayFlow && data.flow?.day
    ? formatCivilDate(data.flow.day.date)
    : '';
  const jieNote = showMonthFlow ? formatMonthJieBoundaryNote(data.flow?.month ?? null) : '';
  const flowSection = data.flow
    ? `【流年${showMonthFlow ? '流月' : ''}${showDayFlow ? '流日' : ''}${showDayFlow && data.flow.hour ? '流时' : ''}】\n年${data.flow.year.year}中宫${data.flow.year.centerStar}${showMonthFlow && data.flow.month ? `；月支${data.flow.month.monthBranch}中宫${data.flow.month.centerStar}` : ''}${showDayFlow && data.flow.day ? `；流日（${dayDateStr}）中宫${data.flow.day.centerStar}` : ''}${showDayFlow && data.flow.hour ? `；流时（${data.flow.hour.clock}）${data.flow.hour.direction}中宫${data.flow.hour.centerStar}（${data.flow.hour.rule}）\n${HOURLY_STAR_SCOPE}` : ''}${showDayFlow && data.flow.day ? `\n${data.flow.day.rule}` : ''}${showMonthFlow && data.flow.month ? `\n${data.flow.month.rule}` : ''}${jieNote ? `\n${jieNote}` : ''}`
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
