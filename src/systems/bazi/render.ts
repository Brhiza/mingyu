import { inputError } from '../../core/domain-error-base';
import { sameJsonValue } from '../../core/json-value';
import { pillarPositions as positions } from './pillar-labels';
import { formatBaziGenderLabel } from './natal-facts';
import tables from './data/bazi-tables.json';
import { formatSections } from '../shared/declarative';
import { formatCivilDate, formatCivilDateTime, formatPromptInstant, getCivilDateTimeAtFixedOffset, parseIsoTimestamp } from '../shared/fixed-offset-time';
import { type FortuneTimingMode } from '../../router-model/fortune-timing-provider';
import type { RuntimeContext } from '../../core/runtime-context';
import { resolveBaziRules } from '../defaults';
import { getSolarTermPillarsAt } from '../calendar';
import { buildLocatedBaziDynamicTriggers } from './fortune';
import { baziPromptTask } from './prompt-options';
import { buildSchoolConsensusSummary, evaluateBaziSchoolAlgorithms } from './school-algorithms';
import { formatSchoolAlgorithmSection } from '../school-algorithms';
import { buildFortuneEvidence } from './fortune-evidence';
import { buildBaziDynamicTriggers, formatBaziDynamicTriggers, formatBaziLayerMatrix } from './dynamic-triggers';
import { buildPatternRelations } from './pattern-relations';
import { buildCompactFortuneDynamics, formatCompactFortuneDynamics, formatDecadalCycleLines } from './fortune-compact';
import { resolveCompactFortuneWindow } from './cycle-interactions';
import { formatBaziDailyRangeBlock } from '../daily-range';
import { calculateFortuneShensha, formatFortuneShensha } from './fortune-shensha';
import { civilYmdFromIso, resolveIsMinor } from '../minor-guard';
import { formatClassicExcerpts, selectBaziClassics } from '../classics/index';
import { buildMethodSituationDigest } from '../situation-digest';
import { loadStaticDataset } from '../static-data-loader';
import { formatBaziCoreNatalSections, formatRecentAnnualTriggersOnPillars } from './natal-prompt';
import { formatBaziTimelineSection, formatBoundaryClockNotice, formatLateZiSchoolNotice, formatPromptDstWarning, formatTrueSolarHeaderInfo, } from './header-notices';
import { renderUnknownBaziPrompt } from './unknown-prompt';

import type { BaziData as Data, BaziInput as Input, BaziSource as Source } from './data';

type Options = Input['prompt'];
const layerLabels: Record<string, string> = tables.layerLabels;
const baziSchoolLabels: Record<string, string> = tables.baziSchoolLabels;
const iso = (timestamp: number) => new Date(timestamp).toISOString();
function formatTzWindow(startTs: number, endTs: number, timezone: number, includeEndNote = false): string {
  const start = formatCivilDateTime(getCivilDateTimeAtFixedOffset(new Date(startTs), timezone)).replace('T', ' ');
  const end = formatCivilDateTime(getCivilDateTimeAtFixedOffset(new Date(endTs), timezone)).replace('T', ' ');
  const tz = `UTC${timezone >= 0 ? '+' : ''}${timezone}`;
  const span = start.endsWith(':00') && end.endsWith(':00')
    ? (start.slice(0, 10) === end.slice(0, 10) ? `${start.slice(0, 16)}–${end.slice(11, 16)}` : `${start.slice(0, 16)}–${end.slice(5, 16)}`)
    : `${start} 至 ${end}`;
  return `${span}（${tz}${includeEndNote ? '，终点不含' : ''}）`;
}

type RuleLabel = { label: string; options: Record<string, string> };
const coreRuleLabels = Object.entries(tables.ruleLabels) as [keyof typeof tables.ruleLabels, RuleLabel][];
const optionalRuleLabels = Object.entries(tables.optionalRules) as [keyof typeof tables.optionalRules,
  { label: string; options: keyof typeof tables.optionalLabels }][];
const optionalLabels: Record<string, Record<string, string>> = tables.optionalLabels;

function formatRuleSummary(rules: Input['rules']) {
  const resolved = resolveBaziRules(rules);
  return [
    ...coreRuleLabels.map(([key, { label, options }]) => {
      const value = String(resolved[key]);
      return `${label}=${options[value] ?? value}`;
    }),
    ...optionalRuleLabels.flatMap(([key, { label, options }]) => {
      const value = rules?.[key];
      return value ? [`${label}=${optionalLabels[options][value] ?? value}`] : [];
    }),
  ].join('，');
}

export function getBaziDynamicTriggers(data: Data, rules: Source['rules']) {
  if (!data.chart || !data.fortune || (!data.located && !data.timeline)) return undefined;
  const { chart, fortune, located, timeline: savedTimeline } = data;
  const reference = located ? buildLocatedBaziDynamicTriggers(chart, located) : undefined;
  const shenshaOptions = resolveBaziRules(rules);
  const timeline = savedTimeline?.segments.map((item) => {
    const dayun = item.cycle ? fortune.cycles[item.cycle.index].pillar : undefined;
    return {
      startTimestamp: item.startTimestamp,
      endTimestamp: item.endTimestamp,
      triggers: buildBaziDynamicTriggers(chart.pillars, { dayun, year: item.year, month: item.month }, chart.usefulGod,
        () => calculateFortuneShensha(chart.pillars, [{ id: 'year', pillar: item.year }], fortune.gender,
          shenshaOptions).layers[0].entries.some((entry) => entry.name === '羊刃')),
    };
  });
  return { ...(reference ? { reference } : {}), ...(timeline ? { timeline } : {}) };
}

type NatalEvidence = NonNullable<Data['chart']> | NonNullable<Data['unknown']>['segments'][number];

export function selectBaziNatalClassics(chart: NatalEvidence, options?: {
  schools?: NonNullable<Options>['schools'];
  isUnknownTime?: boolean;
}) {
  const { pillars, climate, climateDecision, patternEvidence, patternOverview, ordinaryPattern } = chart;
  return selectBaziClassics(pillars.day.gan, patternOverview.pattern || ordinaryPattern.candidate, pillars.month.zhi, {
    climateApplicability: climate.applicability,
    climateMissingInputs: [...new Set(climate.candidates.flatMap(({ missingInputs }) => missingInputs))],
    climateConflicts: climateDecision.conflicts.map((id) => climate.candidates.find((candidate) => candidate.id === id)?.label ?? '调候候选存在冲突'),
    patternStatus: patternEvidence.decision?.status,
    patternReason: patternEvidence.decision?.reason,
    ...(options?.schools ? { schools: options.schools.map((school) => baziSchoolLabels[school] ?? school) } : {}),
    ...(options?.isUnknownTime ? { isUnknownTime: true } : {}),
  });
}

export const BAZI_COMPACT_TIMING_HEADING = '【岁运动态与格局引动（压平精要）】';

function compactTimingInput(data: Data, question: string, currentTime?: string, timingMode?: FortuneTimingMode) {
  const { chart, fortune, located } = data;
  if (!chart || !fortune) return;
  return {
    chart, fortune, question, timingMode,
    ...(located ? { referenceTime: located.timestamp, referenceYear: located.flowYear }
      : { referenceTime: data.input.referenceTime ?? currentTime }),
  };
}

export function baziCompactTimingUsesDefaultWindow(data: Data, question: string, currentTime?: string, timingMode?: FortuneTimingMode) {
  const input = compactTimingInput(data, question, currentTime, timingMode);
  if (!input) return true;
  const asked = resolveCompactFortuneWindow(input);
  const baseline = resolveCompactFortuneWindow({ ...input, question: '' });
  return asked.refTimestamp === baseline.refTimestamp && sameJsonValue(asked.scope, baseline.scope);
}

export function renderBaziCompactTiming(data: Data, patternRelations: ReturnType<typeof buildPatternRelations>,
  question: string, currentTime?: string, timingMode?: FortuneTimingMode) {
  const input = compactTimingInput(data, question, currentTime, timingMode);
  if (!input) return '';
  const text = formatCompactFortuneDynamics(buildCompactFortuneDynamics({ ...input, patternRelations }));
  return text ? `${BAZI_COMPACT_TIMING_HEADING}\n${text}` : '';
}

export async function renderBaziPrompt(data: Data, question: string, options: Options, context?: RuntimeContext,
  dynamicTriggers?: ReturnType<typeof getBaziDynamicTriggers>, referenceTime?: string, timingMode?: FortuneTimingMode,
  precomputedPatternRelations?: ReturnType<typeof buildPatternRelations>) {
  const scope = options?.scope ?? 'full';
  const details: Record<string, { description: string; traceHints?: string[] }> | null =
    options?.detailMode === 'full'
      ? await loadStaticDataset<Record<string, { description: string; traceHints?: string[] }>>('bazi-climate-details', context?.staticDataset)
      : null;
  const climateDetail = (id: string) => {
    const item = details?.[id];
    return item ? `；说明：${item.description}${item.traceHints?.length ? `；提示：${item.traceHints.join('、')}` : ''}` : '';
  };
  if (scope !== 'full' && scope !== 'natal' && !data.located) throw inputError('选择具体岁运层级需要精确出生时间、性别和已保存的参考时刻。');
  const digestLines = buildMethodSituationDigest('bazi', data, question);
  if (!data.chart) {
    return renderUnknownBaziPrompt({
      unknown: data.unknown!,
      input: data.input,
      digestLines,
      question,
      options,
      referenceTime,
      climateDetail,
      selectNatalClassics: selectBaziNatalClassics,
    });
  }
  const { chart, fortune, located } = data;
  const isFull = options?.detailMode === 'full';
  const layerOrder = ['dayun', 'year', 'month', 'day', 'hour'] as const;
  const scopeIndex = scope === 'full' ? 4 : scope === 'natal' ? -1 : layerOrder.indexOf(scope);
  const maxPromptLayerIndex = scope === 'full' && !isFull ? 2 : scopeIndex;
  const activeLayers = located && maxPromptLayerIndex >= 0 ? [
    ...(located.cycle ? [{ id: 'dayun' as const, pillar: located.cycle.pillar }] : []),
    { id: 'year' as const, pillar: located.year }, { id: 'month' as const, pillar: located.month },
    { id: 'day' as const, pillar: located.day }, { id: 'hour' as const, pillar: located.hour },
  ].filter((layer) => layerOrder.indexOf(layer.id) <= maxPromptLayerIndex).map((layer) => ({ ...layer, ganZhi: layer.pillar.ganZhi })) : [];
  const evidence = located && maxPromptLayerIndex >= 0 ? buildFortuneEvidence(chart.pillars, activeLayers) : undefined;
  const comparisons = evidence && isFull
    ? evidence.comparisons.map((pair) =>
      `${layerLabels[pair.source]}${pair.sourceGanZhi}与${layerLabels[pair.target]}${pair.targetGanZhi}：${pair.relations.map((relation) => relation.name).join('、') || '未命中所列关系'}`)
    : undefined;
  const formations = evidence?.formations.map((item) =>
    `${item.branches.join('')} ${item.name}${item.element}；参与：${item.participants.map((p) => `${layerLabels[p.layer]}${p.branch}`).join('、')}；补全来源：${item.triggers.map((p) => `${layerLabels[p.layer]}${p.branch}`).join('、')}`);
  const refStr = referenceTime ?? data.input.referenceTime ?? (located ? located.timestamp : undefined);
  const refParsedTs = typeof refStr === 'number' ? refStr : typeof refStr === 'string' ? parseIsoTimestamp(refStr) : NaN;
  const localYmdMatch = /^(\d{4})-(\d{2})-(\d{2})/.exec(chart.basis.localDateTime);
  const birthYear = localYmdMatch ? Number(localYmdMatch[1]) : Number(chart.basis.localDateTime.slice(0, 4));
  const birthDate = localYmdMatch
    ? { year: Number(localYmdMatch[1]), month: Number(localYmdMatch[2]), day: Number(localYmdMatch[3]) }
    : undefined;
  const refIso = typeof refStr === 'number' ? new Date(refStr).toISOString() : refStr;
  const baziIsMinor = resolveIsMinor({
    birth: birthDate ?? (Number.isFinite(birthYear) ? { year: birthYear } : undefined),
    ref: civilYmdFromIso(refIso, true),
    question,
  });
  const fortuneShenshaText = located && maxPromptLayerIndex >= 0
    ? formatFortuneShensha(located.shensha, activeLayers.map((layer) => layer.id), isFull, isFull, !isFull, baziIsMinor)
    : '';
  const { sections: natalSections, patternRelations } = formatBaziCoreNatalSections({
    chart,
    gender: data.input.gender,
    kongWangMode: data.input.rules?.kongWangMode,
    isFull,
    climateDetail,
    question,
    fortune,
    referenceTime: refStr,
    birthYear: Number.isFinite(birthYear) ? birthYear : undefined,
    birthDate,
    isMinor: baziIsMinor,
    precomputedPatternRelations,
  });
  const compactFortuneSection = scope === 'full' ? renderBaziCompactTiming(data, patternRelations, question, referenceTime, timingMode) : '';
  let fortuneSection = '';
  if (scope === 'full') {
    if (!fortune) fortuneSection = '【大运】\n未计算：需要明确出生时分秒及性别。';
    else {
      const { years, months, days, hours, minutes } = fortune.startAge;
      const direction = fortune.direction === 'forward' ? '顺行' : '逆行';
      const age = `${years}年${months}月${days}日`;
      const startYear = new Date(fortune.firstTimestamp + 8 * 3_600_000).getUTCFullYear();
      const lines = isFull
        ? [fortune.rule, `${direction}；起运 ${iso(fortune.firstTimestamp)}；年龄 ${age}${hours}小时${minutes}分。`, ...formatDecadalCycleLines(fortune.cycles, true)]
        : compactFortuneSection
          ? [`${direction}；起运 ${startYear}年（${age}）。`]
          : [`${direction}；起运 ${startYear}年（${age}）。`, ...formatDecadalCycleLines(fortune.cycles)];
      fortuneSection = `【大运】\n${lines.join('\n')}`;
    }
  }
  const referenceTriggers = maxPromptLayerIndex >= 0 && dynamicTriggers?.reference
    ? formatBaziDynamicTriggers(dynamicTriggers.reference, maxPromptLayerIndex) : '';
  const timelineSection = scope === 'full' && 'timeline' in data && data.timeline
    ? formatBaziTimelineSection(data.timeline, chart.basis.timezone, layerLabels, formatTzWindow)
    : '';
  const timelineTriggers = scope === 'full' && dynamicTriggers?.timeline?.length
    ? (() => {
        const items = dynamicTriggers.timeline;
        const rows: string[] = [];
        let lastBase = '';
        for (const item of items) {
          const baseTrig = formatBaziDynamicTriggers(item.triggers, 1);
          const fullTrig = formatBaziDynamicTriggers(item.triggers, 2);
          if (!fullTrig) continue;
          if (baseTrig && baseTrig !== lastBase) {
            lastBase = baseTrig;
            rows.push(`岁运基线引动：${baseTrig}`);
          }
          const monthDelta = baseTrig && fullTrig.startsWith(baseTrig)
            ? fullTrig.slice(baseTrig.length).replace(/^；/, '')
            : fullTrig;
          if (monthDelta) rows.push(`${formatTzWindow(item.startTimestamp, item.endTimestamp, chart.basis.timezone)}｜${monthDelta}`);
        }
        return rows.join('\n');
      })()
    : '';
  const triggerEvidence = referenceTriggers || timelineTriggers ? [
    '【岁运引动证据】', referenceTriggers, timelineTriggers ? `所选立春年流月：\n${timelineTriggers}` : '',
    isFull ? (dynamicTriggers?.reference?.limitation ?? dynamicTriggers?.timeline?.[0]?.triggers.limitation) : '',
  ].filter(Boolean).join('\n') : '';
  const selectedSection = maxPromptLayerIndex < 0 ? '' : located && evidence
    ? isFull
      ? `【指定时刻岁运】\n参考时刻 ${formatPromptInstant(new Date(located.timestamp), { timezone: chart.basis.timezone, timeZoneId: chart.basis.timeZoneId })}；${located.inChildhood ? '童限，尚无大运；' : ''}${activeLayers.map((layer) => `${layerLabels[layer.id]}${layer.ganZhi}`).join('、') || '当前没有所选岁运层级'}${located.cycle ? `；大运区间 ${iso(located.cycle.startTimestamp)} 至 ${iso(located.cycle.endTimestamp)}（终点不含）` : ''}${maxPromptLayerIndex >= 1 ? `；小运${located.smallFortune.pillar.ganZhi}（虚岁${located.smallFortune.nominalAge}岁）` : ''}。岁运按北京时间和真实参考时刻定位，所列关系只针对该时点。\n${comparisons!.join('\n') || '未命中所列层级关系。'}\n${formations!.join('\n') || '未由所列岁运补全三合三会。'}\n${evidence.limitation}`
      : `【指定时刻岁运】\n${formatPromptInstant(new Date(located.timestamp), { timezone: chart.basis.timezone, timeZoneId: chart.basis.timeZoneId }).replace(/：00(?=）|$)/, '')}；${located.inChildhood ? '童限，尚无大运；' : ''}${located.cycle ? `运${new Date(located.cycle.startTimestamp + 8 * 3_600_000).getUTCFullYear()}–${new Date(located.cycle.endTimestamp + 8 * 3_600_000).getUTCFullYear()}` : ''}${maxPromptLayerIndex >= 1 ? `；小运${located.smallFortune.pillar.ganZhi}(虚岁${located.smallFortune.nominalAge}岁)` : ''}。\n${formatBaziLayerMatrix(chart.pillars, activeLayers, evidence, chart.usefulGod)}`
    : compactFortuneSection
      ? ''
      : !fortune && Number.isFinite(refParsedTs)
        ? (() => {
            const st = getSolarTermPillarsAt(refParsedTs);
            const annualTriggers = formatRecentAnnualTriggersOnPillars(
              chart.pillars,
              positions,
              data.input.rules?.earthRule,
              st.solarTermYear,
              3,
            );
            return `【指定时刻岁运】\n参考时刻 ${formatPromptInstant(new Date(refParsedTs), { timezone: chart.basis.timezone, timeZoneId: chart.basis.timeZoneId })}；未提供性别，仅列流年流月干支互动，未起大运顺逆；流年${st.year}、流月${st.month}（${st.jieName}节令）。${annualTriggers ? `\n近3年引动：${annualTriggers}。` : ''}`;
          })()
        : '【指定时刻岁运】\n未提供可计算的参考时刻，不得虚构流年、流月、流日或流时。';
  const genderLabel = formatBaziGenderLabel(data.input.gender);
  const tzDisplay = chart.basis.timeZoneId ?? `UTC${chart.basis.timezone >= 0 ? '+' : ''}${chart.basis.timezone}`;
  const hasCustomRules = Boolean(data.input.rules && formatRuleSummary(data.input.rules) !== formatRuleSummary(undefined));
  const dstNotice = await formatPromptDstWarning(chart, data.input);
  const trueSolarInfo = formatTrueSolarHeaderInfo(chart);
  const boundaryClockNotice = formatBoundaryClockNotice(chart, data.input);
  const anchorHeaderInfo = (() => {
    if (!Number.isFinite(refParsedTs) || !Number.isFinite(birthYear)) return '';
    const civil = getCivilDateTimeAtFixedOffset(new Date(refParsedTs), chart.basis.timezone);
    const dateStr = formatCivilDate(civil);
    const bMonth = Number(chart.basis.localDateTime.slice(5, 7));
    const bDay = Number(chart.basis.localDateTime.slice(8, 10));
    const passedBirthday = civil.month > bMonth || (civil.month === bMonth && civil.day >= bDay);
    const exactAge = Math.max(0, civil.year - birthYear - (passedBirthday ? 0 : 1));
    const nominalAge = Math.max(1, civil.year - birthYear + 1);
    return `；基准${dateStr}（${exactAge}周岁/虚岁${nominalAge}岁）`;
  })();
  const lateZiSchoolNotice = formatLateZiSchoolNotice(chart, data.input);
  const chartHeader = isFull
    ? `【八字命盘】\n${genderLabel ? `性别：${genderLabel}；` : ''}出生当地钟表：${chart.basis.localDateTime}；真实出生瞬时：${iso(chart.basis.utcTimestamp)}；时区：${chart.basis.timeZoneId ?? `UTC${chart.basis.timezone >= 0 ? '+' : ''}${chart.basis.timezone}`}${chart.basis.usedChinaDstCorrection ? '（已减 1 小时校正中国历史夏令时）' : ''}；日时依据：${trueSolarInfo ? trueSolarInfo.full : chart.basis.timeStandard === 'true-solar' ? '真太阳时' : '当地民用时间'}${anchorHeaderInfo}；排盘口径：${formatRuleSummary(data.input.rules)}。${'limitation' in chart.basis ? chart.basis.limitation : ''}${dstNotice}${boundaryClockNotice}${lateZiSchoolNotice}`
    : `【命主资料】\n${genderLabel ? `性别：${genderLabel}；` : ''}${chart.basis.localDateTime.replace('T', ' ')} ${tzDisplay}${chart.basis.usedChinaDstCorrection ? '·校夏令时' : ''}·${trueSolarInfo ? trueSolarInfo.compact : chart.basis.timeStandard === 'true-solar' ? '真太阳' : '民用'}${anchorHeaderInfo}${hasCustomRules ? `；排盘口径：${formatRuleSummary(data.input.rules)}` : ''}。${dstNotice}${boundaryClockNotice}${lateZiSchoolNotice}`;
  const schoolEvals = evaluateBaziSchoolAlgorithms(chart, options?.schools);
  const consensus = buildSchoolConsensusSummary(schoolEvals);
  const sections = [
    chartHeader,
    digestLines.length ? `【局势要点】\n${digestLines.join('\n')}` : '',
    ...natalSections,
    fortuneSection,
    compactFortuneSection,
    'dailyRange' in data && data.dailyRange ? formatBaziDailyRangeBlock(data.dailyRange, chart.pillars) : '',
    timelineSection,
    selectedSection,
    fortuneShenshaText ? `【岁运神煞】\n${fortuneShenshaText}` : '',
    triggerEvidence,
    options?.includeClassics
      ? formatClassicExcerpts(selectBaziNatalClassics(chart, options), '典籍片段', { showEmptyNote: true }) : '',
    formatSchoolAlgorithmSection(schoolEvals, consensus.formattedText),
    baziPromptTask(options),
    `【问题】\n${question}`,
  ];
  const text = formatSections(sections.map((body) => ({ lines: [body] })));
  return { text };
}
