import { isGenericOverviewOnly, parseQuestionContext, stripNegatedClauses, stripQuestionBackground } from '../question-context';
import type { HuangjiJingshiCalculation } from './cycle';
import type { HuangjiDateTimeForecast } from './datetime';
import type { HuangjiSixDayDateResult } from './six-day-types';
import { formatHuangjiCivilYear } from './standard';

export type HuangjiChartForFocus = Omit<HuangjiJingshiCalculation, 'input'> & {
  input: {
    mode: string;
    calendar: HuangjiJingshiCalculation['input']['calendar'];
    epochYear: number;
    year: number;
    elapsedYears: number;
  };
  dateTimeForecast?: HuangjiDateTimeForecast;
  sixDayCycle?: HuangjiSixDayDateResult;
};

type ThemeKey = 'timing_detail' | 'macro_era' | 'annual_trend' | 'career_decision' | 'life_cycle';

function detectTheme(chart: HuangjiChartForFocus, ctx: ReturnType<typeof parseQuestionContext>, semantic: string): ThemeKey | undefined {
  const hasFineGrain = Boolean(chart.dateTimeForecast || chart.sixDayCycle);
  if (hasFineGrain && (/六日|逐爻|时辰|时段|日卦|时卦|月经卦|旬纬卦|今天|今日|当下|近期节点|具体时间|择时|几点|哪天/u.test(semantic))) {
    return 'timing_detail';
  }
  if (
    ctx.inferredTopic === 'shiye'
    || ctx.inferredTopic === 'caifu'
    || ctx.inferredTopic === 'decision'
    || /事业|创业|投资|求财|决策|稳进|扩张|收缩|节奏|工作|合作|项目/u.test(semantic)
  ) {
    return 'career_decision';
  }
  if (
    ctx.inferredTopic === 'academic'
    || ctx.inferredTopic === 'house'
    || ctx.inferredTopic === 'family'
    || ctx.inferredTopic === 'social'
    || ctx.inferredTopic === 'ganqing'
    || ctx.inferredTopic === 'guaishen'
    || /学业|考试|考学|家宅|置业|搬迁|家庭|感情|健康|养生/u.test(semantic)
  ) {
    return 'life_cycle';
  }
  if (/时代|宏观|大势|元会运世|长周期|百年|大运|时代阶段|世运|盛衰/u.test(semantic)) return 'macro_era';
  if (/今年|明年|年度|流年|值年|十年卦|转折|走势|趋势|运势变化/u.test(semantic)) return 'annual_trend';
  return undefined;
}

function yearStr(chart: HuangjiChartForFocus, value: number): string {
  return chart.input.calendar === '公元纪年（无公元0年）' ? formatHuangjiCivilYear(value) : String(value);
}

/** 时机题按已排层次取证。年度与自定纪元不能凭题中日期补日时卦。 */
export function buildHuangjiTopicFocus(chart: HuangjiChartForFocus, question: string, selection?: { topicId?: string; subtopicId?: string }): string {
  const q = question.trim();
  if (selection?.topicId === 'general') return '';
  const baseQ = stripQuestionBackground(q);
  const semantic = stripNegatedClauses(baseQ);
  if (!selection?.topicId && (!semantic.trim() || isGenericOverviewOnly(semantic))) return '';
  const ctx = parseQuestionContext(q);
  const theme = selection?.topicId === 'timing'
    ? (chart.dateTimeForecast || chart.sixDayCycle) && selection.subtopicId !== 'yearly' ? 'timing_detail' : 'annual_trend'
    : detectTheme(chart, ctx, semantic);
  if (!theme) return '';

  const { position, progress, forecast, eraTrend, dateTimeForecast, sixDayCycle } = chart;
  const posText = `第${position.yuan.indexFromEpoch}元·第${position.hui.indexInYuan}会${forecast ? `(${forecast.hui.branch}会)` : ''}·第${position.yun.indexInHui}运·第${position.shi.indexInYun}世第${position.year.indexInShi}年（本世余${progress.shi.remainingYearsAfterCurrent}年）`;

  const forecastLine = forecast
    ? `十年卦「${forecast.hexagrams.decade.hexagram.name}」(${yearStr(chart, forecast.hexagrams.decade.startYear)}~${yearStr(chart, forecast.hexagrams.decade.endYear)}) → 值年卦「${forecast.hexagrams.annual.name}」(${forecast.hexagrams.annual.ganzhi})${eraTrend ? `·${eraTrend.phase}(${eraTrend.yangLineCount}阳${eraTrend.yinLineCount}阴)` : ''}；互「${forecast.relatedHexagrams.mutual.name}」·错「${forecast.relatedHexagrams.opposite.name}」·综「${forecast.relatedHexagrams.reversed.name}」`
    : '自定义纪元坐标模式（仅具元会运世坐标，无通行值年卦与互错综推演）';

  const fineLine = sixDayCycle
    ? `六日逐爻：第${sixDayCycle.dayOfCycle}日·经卦「${sixDayCycle.hexagrams.jing.name}」第${sixDayCycle.dayLine}爻 → 当日变卦「${sixDayCycle.hexagrams.daily.name}」→ 时变卦「${sixDayCycle.hexagrams.hourly.name}」(${sixDayCycle.hourRange})`
    : dateTimeForecast
      ? `年月日时：${dateTimeForecast.calendar.activeSolarTerm}·月经「${dateTimeForecast.hexagrams.monthJing.name}」·旬纬「${dateTimeForecast.hexagrams.xunWei.name}」·日卦「${dateTimeForecast.hexagrams.daily.name}」·时经「${dateTimeForecast.hexagrams.hourJing.name}」(${dateTimeForecast.calendar.hourRange})`
      : '';

  const phaseAdvice = !eraTrend
    ? '宜依世运推进进度审慎定标'
    : eraTrend.phase === '极盛防变'
      ? '阳盛将决之象，重收敛守成、留足冗余，忌盲目加杠杆'
      : eraTrend.phase === '剥极将生'
        ? '阴尽待复之象，重蓄力筑底、去冗存精，待机而动'
        : eraTrend.phase === '阳息进取'
          ? '阳息渐进之象，宜顺势推进主线、循序扩局'
          : '阴长阳消之象，宜重内部梳理、控节奏防急进';

  const healthNote = ctx.inferredTopic === 'guaishen' || /健康|养生|身体|疾厄|病|手术|康复|体检|就医|失眠/u.test(semantic)
    ? '；涉及身心调养时仅作象理作息参考，不替代医疗诊断'
    : '';
  const boundary = `（边界提示：皇极经世仅为宏观周期与象理节奏参考，不作确定性事件预言或替代现实决策${healthNote}）`;

  if (!forecast) {
    return [
      '【皇极占事专轴·自定义纪元】',
      `周期定位：${posText}；${forecastLine}。`,
      `仅按所设纪元与本世位置观察周期，不套通行卦序断事。${boundary}`,
    ].join('\n');
  }

  if (theme === 'timing_detail') {
    return [
      '【皇极占事专轴·时段节点细推】',
      `${fineLine || forecastLine}；大势底盘：${posText}${forecast ? `（值年「${forecast.hexagrams.annual.name}」·十年「${forecast.hexagrams.decade.hexagram.name}」）` : ''}。`,
      `节点参看：${fineLine ? '以日/时变卦察当下短期动静，以值年与十年卦定中长期底线' : '按当世坐标定节律'}，${phaseAdvice}。${boundary}`,
    ].join('\n');
  }

  if (theme === 'macro_era') {
    const macroBg = forecast
      ? `会内统卦「${forecast.hexagrams.governing.hexagram.name}」·运卦「${forecast.hexagrams.yun.hexagram.name}」·六十年统卦「${forecast.hexagrams.sixtyYear.hexagram.name}」；${forecastLine}`
      : forecastLine;
    return [
      '【皇极占事专轴·宏观时代阶段】',
      `周期定位：${posText}；${macroBg}。`,
      `阶段气象：${phaseAdvice}；借互错综观察过程推演、反向对照与换位视角。${boundary}`,
    ].join('\n');
  }

  if (theme === 'annual_trend') {
    return [
      '【皇极占事专轴·年度趋势与转折】',
      `${forecastLine}；所属层级：${posText}${fineLine ? `；附${fineLine}` : ''}。`,
      `趋势观察：${phaseAdvice}；由十年卦审中段承压点，以互卦察过程变量、错综卦备对冲转折方案。${boundary}`,
    ].join('\n');
  }

  if (theme === 'career_decision') {
    return [
      '【皇极占事专轴·事业决策与稳进节奏】',
      `${forecastLine}；坐标：${posText}${fineLine ? `；${fineLine}` : ''}。`,
      `节奏建议：${phaseAdvice}；决策重“先核十年卦大背景，再以值年与互错综审防风险边界”。${boundary}`,
    ].join('\n');
  }

  const subLabel = /学业|考试|考学/u.test(semantic) ? '学业周期参考'
    : /家宅|置业|搬迁/u.test(semantic) ? '家宅周期参考'
      : /合作|人际|社交/u.test(semantic) ? '合作周期参考'
        : '生活周期参考';
  return [
    `【皇极占事专轴·${subLabel}】`,
    `${forecastLine}；坐标：${posText}${fineLine ? `；${fineLine}` : ''}。`,
    `节律参看：${phaseAdvice}；以互卦看内部磨合过程，以综卦看换位协同空间。${boundary}`,
  ].join('\n');
}
