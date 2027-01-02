import { formatBaziRuleSummary as formatRuleSummary } from './rule-summary';
import { inputError } from '../../core/domain-error-base';
import { sameJsonValue } from '../../core/json-value';
import { pillarPositions as positions } from './pillar-labels';
import { formatBaziGenderLabel } from './natal-facts';
import tables from './data/bazi-tables.json';
import { formatSections } from '../shared/declarative';
import { formatCivilDateTime, formatPromptInstant, getBeijingYear, getCivilDateTimeAtFixedOffset, parseIsoTimestamp } from '../shared/fixed-offset-time';
import { type FortuneTimingMode } from '../../router-model/fortune-timing-provider';
import type { RuntimeContext } from '../../core/runtime-context';
import { baziRulesForBirth } from './range-rules';
import { formatDecadalAge } from './decadal-window';
import { resolveBaziRules } from '../defaults';
import { getSolarTermPillarsAt } from '../calendar';
import { baziAgeBoundaryLabel, baziNominalAge, buildLocatedBaziDynamicTriggers, resolveFlowYearAndGanZhi } from './fortune';
import { baziFlowAtBeijingInstant } from './flow-boundaries';
import { buildPillarFact, resolveBaziTermTimestamp } from './pillars';
import { baziPromptTask } from './prompt-options';
import { buildSchoolConsensusSummary, evaluateBaziSchoolAlgorithms } from './school-algorithms';
import { formatSchoolAlgorithmSection } from '../school-algorithms/format';
import { buildFortuneEvidence } from './fortune-evidence';
import { buildBaziDynamicTriggers, formatBaziDynamicTriggers, formatBaziLayerMatrix } from './dynamic-triggers';
import { buildPatternRelations } from './pattern-relations';
import { buildCompactFortuneDynamics, formatCompactFortuneDynamics, formatDecadalCycleLines } from './fortune-compact';
import { resolveCompactFortuneWindow } from './cycle-interactions';
import { formatBaziDailyRangeBlock } from '../daily-range';
import { calculateFortuneShensha, formatFortuneShensha } from './fortune-shensha';
import { natalAge, natalCivilDay } from '../shared/natal-age';
import { selectBaziClassics } from '../classics/bazi';
import { formatClassicExcerpts } from '../classics/types';
import { digestBazi } from '../situation-digest/bazi';
import type { DigestRecord } from '../situation-digest/types';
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
  const referenceTime = located?.timestamp ?? data.input.referenceTime ?? currentTime;
  const ts = typeof referenceTime === 'number' ? referenceTime : parseIsoTimestamp(referenceTime ?? '');
  const { yearBoundary, solarTermMode } = data.input.rules ?? {};
  const referenceYear = located?.flowYear ?? (Number.isFinite(ts)
    ? resolveFlowYearAndGanZhi(ts, yearBoundary, solarTermMode).flowYear : undefined);
  return { chart, fortune, question, timingMode, referenceTime, referenceYear, flowRules: data.input.rules };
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
  const reference = typeof input.referenceTime === 'number' ? input.referenceTime : parseIsoTimestamp(input.referenceTime ?? '');
  if (reference < input.fortune.birthTimestamp) return '';
  const text = formatCompactFortuneDynamics(buildCompactFortuneDynamics({ ...input, patternRelations }));
  return text ? `${BAZI_COMPACT_TIMING_HEADING}\n${text}` : '';
}

export async function renderBaziPrompt(data: Data, question: string, options: Options, context?: RuntimeContext,
  dynamicTriggers?: ReturnType<typeof getBaziDynamicTriggers>, referenceTime?: string, timingMode?: FortuneTimingMode,
  precomputedPatternRelations?: ReturnType<typeof buildPatternRelations>) {
  const scope = timingMode === 'natal' ? 'natal' : options?.scope ?? 'full';
  const details: Record<string, { description: string; traceHints?: string[] }> | null =
    options?.detailMode === 'full'
      ? await loadStaticDataset<Record<string, { description: string; traceHints?: string[] }>>('bazi-climate-details', context?.staticDataset)
      : null;
  const climateDetail = (id: string) => {
    const item = details?.[id];
    return item ? `；说明：${item.description}${item.traceHints?.length ? `；提示：${item.traceHints.join('、')}` : ''}` : '';
  };
  if (scope !== 'full' && scope !== 'natal' && !data.located) throw inputError('选择具体岁运层级需要精确出生时间、性别和已保存的参考时刻。');
  const digestLines = digestBazi((scope === 'natal' ? { ...data, located: undefined } : data) as unknown as DigestRecord, 'bazi');
  if (!data.chart) {
    return renderUnknownBaziPrompt({
      unknown: data.unknown!,
      dailyRange: 'dailyRange' in data ? data.dailyRange : undefined,
      input: { ...data.input, rules: baziRulesForBirth(data.input.rules, data.input.birthRange) },
      digestLines,
      natalOnly: scope === 'natal',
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
  const refStr = located?.timestamp ?? data.input.referenceTime ?? referenceTime;
  const refParsedTs = typeof refStr === 'number' ? refStr : parseIsoTimestamp(refStr ?? '');
  const beforeBirth = refParsedTs < chart.basis.utcTimestamp;
  const zone = { ...chart.basis, applyChinaDst: data.input.birth?.applyChinaDst };
  const birthDate = natalCivilDay(chart.basis.utcTimestamp, zone);
  const ref = Number.isFinite(refParsedTs) ? natalCivilDay(refParsedTs, zone) : undefined;
  const { isMinor: baziIsMinor, anchor } = natalAge(birthDate, ref, question);
  const noGenderFortuneShensha = !fortune && maxPromptLayerIndex >= 0 && Number.isFinite(refParsedTs) && !beforeBirth
    ? (() => {
        const flow = baziFlowAtBeijingInstant(refParsedTs, data.input.rules);
        const dayGan = chart.pillars.day.gan;
        const earthRule = data.input.rules?.earthRule;
        const active = [
          { id: 'year' as const, pillar: buildPillarFact(flow.year, dayGan, false, earthRule) },
          { id: 'month' as const, pillar: buildPillarFact(flow.month, dayGan, false, earthRule) },
          { id: 'day' as const, pillar: buildPillarFact(flow.day, dayGan, false, earthRule) },
          { id: 'hour' as const, pillar: buildPillarFact(flow.hour, dayGan, false, earthRule) },
        ].filter((layer) => layerOrder.indexOf(layer.id) <= maxPromptLayerIndex);
        return {
          active,
          shensha: calculateFortuneShensha(chart.pillars, active, undefined, resolveBaziRules(data.input.rules)),
        };
      })()
    : undefined;
  const fortuneShenshaText = located && maxPromptLayerIndex >= 0
    ? formatFortuneShensha(located.shensha, activeLayers.map((layer) => layer.id), isFull, isFull, !isFull, baziIsMinor)
    : noGenderFortuneShensha
      ? formatFortuneShensha(noGenderFortuneShensha.shensha, noGenderFortuneShensha.active.map((layer) => layer.id), isFull, isFull, !isFull, baziIsMinor)
      : '';
  const { sections: natalSections, patternRelations } = formatBaziCoreNatalSections({
    chart,
    gender: data.input.gender,
    kongWangMode: data.input.rules?.kongWangMode,
    isFull,
    climateDetail,
    question,
    fortune: scope === 'natal' || beforeBirth ? undefined : fortune,
    referenceTime: refStr,
    flowRules: data.input.rules,
    natalOnly: scope === 'natal' || beforeBirth,
    isMinor: baziIsMinor,
    precomputedPatternRelations,
  });
  const compactFortuneSection = scope === 'full' ? renderBaziCompactTiming(data, patternRelations, question, referenceTime, timingMode) : '';
  let fortuneSection = '';
  if (scope === 'full') {
    if (!fortune) fortuneSection = '【大运】\n未计算：需要明确出生时分秒及性别。';
    else {
      const direction = fortune.direction === 'forward' ? '顺行' : '逆行';
      const age = formatDecadalAge(fortune.startAge);
      const startYear = getBeijingYear(fortune.firstTimestamp);
      const lines = isFull
        ? [fortune.rule, `${direction}；起运 ${iso(fortune.firstTimestamp)}；年龄 ${age}。`, ...formatDecadalCycleLines(fortune.cycles, true)]
        : compactFortuneSection
          ? [`${direction}；起运 ${startYear}年（${age}）。`]
          : [`${direction}；起运 ${startYear}年（${age}）。`, ...formatDecadalCycleLines(fortune.cycles)];
      fortuneSection = `【大运】\n${lines.join('\n')}`;
    }
  }
  const noGenderTriggersText = !dynamicTriggers?.reference && noGenderFortuneShensha
    ? (() => {
        const byId = Object.fromEntries(noGenderFortuneShensha.active.map((item) => [item.id, item.pillar]));
        const trig = buildBaziDynamicTriggers(chart.pillars, byId, chart.usefulGod);
        return formatBaziDynamicTriggers(trig, maxPromptLayerIndex);
      })()
    : '';
  const referenceTriggers = maxPromptLayerIndex >= 0 && dynamicTriggers?.reference
    ? formatBaziDynamicTriggers(dynamicTriggers.reference, maxPromptLayerIndex)
    : noGenderTriggersText;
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
  const selectedSection = maxPromptLayerIndex < 0 ? '' : beforeBirth
    ? '【参考时刻】早于出生，不推当时的个人岁运。'
    : located && evidence
    ? isFull
      ? `【指定时刻岁运】\n参考时刻 ${formatPromptInstant(new Date(located.timestamp), { timezone: chart.basis.timezone, timeZoneId: chart.basis.timeZoneId })}；${located.inChildhood ? '童限，尚无大运；' : ''}${activeLayers.map((layer) => `${layerLabels[layer.id]}${layer.ganZhi}`).join('、') || '当前没有所选岁运层级'}${located.cycle ? `；大运区间 ${iso(located.cycle.startTimestamp)} 至 ${iso(located.cycle.endTimestamp)}（终点不含）` : ''}${maxPromptLayerIndex >= 1 ? `；小运${located.smallFortune.pillar.ganZhi}（虚岁${located.smallFortune.nominalAge}岁）` : ''}。岁运按北京时间和真实参考时刻定位，所列关系只针对该时点。\n${comparisons!.join('\n') || '未命中所列层级关系。'}\n${formations!.join('\n') || '未由所列岁运补全三合三会。'}\n${evidence.limitation}`
      : `【指定时刻岁运】\n${formatPromptInstant(new Date(located.timestamp), { timezone: chart.basis.timezone, timeZoneId: chart.basis.timeZoneId }).replace(/：00(?=）|$)/, '')}；${located.inChildhood ? '童限，尚无大运；' : ''}${located.cycle ? `运${getBeijingYear(located.cycle.startTimestamp)}–${getBeijingYear(located.cycle.endTimestamp)}` : ''}${maxPromptLayerIndex >= 1 ? `；小运${located.smallFortune.pillar.ganZhi}(虚岁${located.smallFortune.nominalAge}岁)` : ''}。\n${formatBaziLayerMatrix(chart.pillars, activeLayers, evidence, chart.usefulGod)}`
    : compactFortuneSection
      ? ''
      : !fortune && Number.isFinite(refParsedTs)
        ? (() => {
            const { yearBoundary, solarTermMode } = data.input.rules ?? {};
            const { yearGanZhi, flowYear } = resolveFlowYearAndGanZhi(refParsedTs, yearBoundary, solarTermMode);
            const st = getSolarTermPillarsAt(resolveBaziTermTimestamp(refParsedTs, solarTermMode));
            const annualTriggers = formatRecentAnnualTriggersOnPillars(
              chart.pillars,
              positions,
              data.input.rules?.earthRule,
              flowYear,
              3,
            );
            return `【指定时刻岁运】\n参考时刻 ${formatPromptInstant(new Date(refParsedTs), { timezone: chart.basis.timezone, timeZoneId: chart.basis.timeZoneId })}；未提供性别，仅列流年流月干支互动，未起大运顺逆；流年${yearGanZhi}、流月${st.month}（${st.jieName}节令）。${annualTriggers ? `\n近3年引动：${annualTriggers}。` : ''}`;
          })()
        : '【指定时刻岁运】\n未提供可计算的参考时刻，不得虚构流年、流月、流日或流时。';
  const genderLabel = formatBaziGenderLabel(data.input.gender);
  const tzDisplay = chart.basis.timeZoneId ?? `UTC${chart.basis.timezone >= 0 ? '+' : ''}${chart.basis.timezone}`;
  const hasCustomRules = Boolean(data.input.rules && formatRuleSummary(data.input.rules) !== formatRuleSummary(undefined));
  const dstNotice = await formatPromptDstWarning(chart, data.input);
  const trueSolarInfo = formatTrueSolarHeaderInfo(chart);
  const boundaryClockNotice = formatBoundaryClockNotice(chart, data.input);
  const showAge = fortune && scope !== 'natal' && refParsedTs >= chart.basis.utcTimestamp;
  const nominalAge = showAge ? located?.smallFortune.nominalAge ?? baziNominalAge(chart, refParsedTs, data.input.rules) : undefined;
  const anchorHeaderInfo = anchor(nominalAge, baziAgeBoundaryLabel(data.input.rules?.yearBoundary));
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
    scope !== 'natal' && 'dailyRange' in data && data.dailyRange ? formatBaziDailyRangeBlock(data.dailyRange, [chart.pillars], chart.basis.utcTimestamp, data.input.rules) : '',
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
