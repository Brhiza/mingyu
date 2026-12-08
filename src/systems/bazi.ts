import { inputError } from '../core/domain-error-base';
import type { PromptMeta } from '../prompt/prompt-meta';
import { pillarPositions as positions, pillarLabels as labels } from './bazi/pillar-labels';
import tables from './bazi/data/bazi-tables.json';
import { formatSections } from './shared/declarative';
import { formatPromptInstant, parseIsoTimestamp } from './shared/fixed-offset-time';
import { type FortuneTimingMode, type FortuneTimingOptions } from '../router-model/fortune-timing-provider';
import { assertSavedSnapshotMatch } from '../core/snapshot-verify';
import type { z } from 'zod';
import type { baziIndependentInput } from '../schemas/index';
import type { RuntimeContext } from '../core/runtime-context';
import { resolveBaziRules } from './defaults';
import { calculateBaziPillars } from './bazi/pillars';
import { buildLocatedBaziDynamicTriggers, calculateBaziFortune, locateBaziFortune } from './bazi/fortune';
import { calculateBaziTimeRange, calculateUnknownBaziTime } from './bazi/unknown-time';
import { baziPromptTask } from './bazi/prompt-options';
import { buildSchoolConsensusSummary, evaluateBaziSchoolAlgorithms } from './bazi/school-algorithms';
import { formatSchoolAlgorithmSection } from './school-algorithms';
import { buildFortuneEvidence } from './bazi/fortune-evidence';
import { buildBaziDynamicTriggers, formatBaziDynamicTriggers } from './bazi/dynamic-triggers';
import { stemElementOf } from './bazi/natal-facts';
import { formatTransformation } from './bazi/transformation';
import { formatQuzhi } from './bazi/quzhi';
import { formatCongEr } from './bazi/conger';
import { formatExtremePattern } from './bazi/extreme';
import { formatUsefulBaseline } from './bazi/useful-baseline';
import { summarizeClimate } from './bazi/climate';
import { formatClimateDecision, summarizeClimateDecision } from './bazi/climate-decision';
import { formatUsefulStrategy, summarizeUsefulStrategy } from './bazi/useful-strategy';
import { determineUsefulGod, formatUsefulGod } from './bazi/useful-god';
import { formatPatternEvidence } from './bazi/pattern-evidence';
import { buildPatternRelations, formatPatternRelations } from './bazi/pattern-relations';
import { buildCompactFortuneDynamics, formatCompactFortuneDynamics, formatDecadalCycleLines } from './bazi/fortune-compact';
import { formatBaziDailyRangeBlock, resolveDailyRange } from './daily-range';
import { calculateFortuneShensha, formatFortuneShensha } from './bazi/fortune-shensha';
import { formatBaziShensha, formatBaziShenshaHits, partitionBaziShensha } from './bazi/shensha';
import { dedupeExcerpts, formatClassicExcerpts, selectBaziClassics } from './classics/index';
import { buildMethodSituationDigest } from './situation-digest';
import { formatBaziClimateMode } from './prompt-format';
import { loadStaticDataset } from './static-data-loader';

type Input = z.infer<typeof baziIndependentInput>;
type Source = Pick<Input, 'birth' | 'birthRange' | 'gender' | 'referenceTime' | 'timelineYear' | 'dailyRange' | 'rules'>;
type Options = Input['prompt'];
const layerLabels: Record<string, string> = tables.layerLabels;
const baziSchoolLabels: Record<string, string> = tables.baziSchoolLabels;
const iso = (timestamp: number) => new Date(timestamp).toISOString();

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

export async function calculateBaziIndependentData(
  input: Source,
  context?: RuntimeContext,
  savedCurrentTime?: string,
) {
  const source = {
    ...(input.birth ? { birth: input.birth } : {}),
    ...(input.birthRange ? { birthRange: input.birthRange } : {}),
    ...(input.gender ? { gender: input.gender } : {}),
    ...(input.referenceTime ? { referenceTime: input.referenceTime } : {}),
    ...(input.timelineYear !== undefined ? { timelineYear: input.timelineYear } : {}),
    ...(input.dailyRange ? { dailyRange: input.dailyRange } : {}),
    ...(input.rules ? { rules: input.rules } : {}),
  };
  const rangeRules = source.birthRange?.rules;
  const resolvedRules = resolveBaziRules(rangeRules ? { ...source.rules, ...rangeRules } : source.rules);
  if (source.birthRange) {
    const { start, end, pillars, rules: _rules, ...settings } = source.birthRange;
    const unknown = await calculateBaziTimeRange({ ...settings, startTimestamp: parseIsoTimestamp(start), endTimestamp: parseIsoTimestamp(end) }, source.gender, context?.staticDataset, resolvedRules);
    if (pillars && unknown.segments.some((segment) => positions.some((position) => segment.pillars[position].ganZhi !== pillars[position]))) throw inputError('出生范围内的干支与所给四柱来源不一致。');
    return { input: source, chart: null, unknown, fortune: null, located: null };
  }
  if (!source.birth) throw inputError('缺少出生资料或出生范围。');
  if (source.birth.clock.kind !== 'exact') {
    const { clock, ...birth } = source.birth;
    return { input: source, chart: null, unknown: await calculateUnknownBaziTime({ ...birth, ...(clock.kind === 'shichen' ? { shichenIndex: clock.index } : {}) }, source.gender, context?.staticDataset, resolvedRules, undefined), fortune: null, located: null };
  }
  const baseChart = await calculateBaziPillars({ ...source.birth, clock: source.birth.clock }, source.gender, source.rules, context?.staticDataset);
  const chart = { ...baseChart, usefulGod: determineUsefulGod(baseChart) };
  const fortune = source.gender && source.birth.clock.kind === 'exact'
    ? calculateBaziFortune(chart, source.gender, { fortuneRule: resolvedRules.fortuneRule, solarTermMode: resolvedRules.solarTermMode })
    : null;
  const located = source.referenceTime && fortune
    ? locateBaziFortune(chart, fortune, parseIsoTimestamp(source.referenceTime), resolvedRules)
    : null;
  const timeline = source.timelineYear !== undefined && fortune ? (await import('./bazi/fortune-timeline')).calculateFortuneYear(chart, fortune, source.timelineYear) : undefined;
  const dailyAnchorStr = source.referenceTime ?? savedCurrentTime;
  const dailyAnchorTs = dailyAnchorStr ? parseIsoTimestamp(dailyAnchorStr) : NaN;
  const dailyRange = source.dailyRange
    ? resolveDailyRange(source.dailyRange, Number.isFinite(dailyAnchorTs) ? dailyAnchorTs : undefined)
    : undefined;
  return { input: source, chart, unknown: null, fortune, located, ...(timeline ? { timeline } : {}), ...(dailyRange ? { dailyRange } : {}) };
}
type Data = Awaited<ReturnType<typeof calculateBaziIndependentData>>;

function getBaziDynamicTriggers(data: Data, rules: Source['rules']) {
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

const formatApproxAge = ({ years, months, days }: { years: number; months: number; days: number }) =>
  `${years}岁${months ? `${months}月` : ''}${days ? `${days}天` : ''}`;

export const BAZI_COMPACT_TIMING_HEADING = '【岁运动态与格局引动（压平精要）】';

export function renderBaziCompactTiming(data: Data, patternRelations: ReturnType<typeof buildPatternRelations>,
  question: string, currentTime?: string, timingMode?: FortuneTimingMode) {
  const { chart, fortune, located } = data;
  if (!chart || !fortune) return '';
  const text = formatCompactFortuneDynamics(buildCompactFortuneDynamics({
    chart, fortune, patternRelations, question, timingMode,
    ...(located ? { referenceTime: located.timestamp, referenceYear: located.flowYear }
      : { referenceTime: data.input.referenceTime ?? currentTime }),
  }));
  return text ? `${BAZI_COMPACT_TIMING_HEADING}\n${text}` : '';
}

async function render(data: Data, question: string, options: Options, context?: RuntimeContext,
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
  if (!data.chart) {
    const unknown = data.unknown!;
    const shensha = partitionBaziShensha(unknown.segments.map((segment) => segment.shensha));
    const segments = unknown.segments.map((segment, index) => {
      const pillarText = positions.map((position) => `${labels[position]}${segment.pillars[position].ganZhi}`).join('、');
      const relations = options?.detailMode === 'full' ? `；原局关系：${segment.natalFacts.relations.map((item) => `${item.positions.map((position) => labels[position]).join('、')}${item.name}${item.element ?? ''}`).join('、') || '未命中所列关系'}；调候说明：${segment.climate.candidates.map((item) => `${item.label}${climateDetail(item.id)}`).join('；') || '无'}` : '';
      const stemConditions = `格神月令${segment.patternEvidence.monthGate?.status ?? segment.patternEvidence.decision?.monthGate ?? '不适用'}；普通格局条件模型${segment.patternEvidence.decision?.status ?? '不适用'}；可参与透干${segment.patternEvidence.visible.filter((item) => item.effective).map((item) => `${labels[item.position]}${item.stem}${item.tenGod}`).join('、') || '无'}`;
      return `${index + 1}｜${iso(segment.startTimestamp)} 至 ${iso(segment.endTimestamp)}（终点不含）；当地 UTC${segment.timezone >= 0 ? '+' : ''}${segment.timezone}；${pillarText}；神煞${formatBaziShenshaHits(shensha.differences[index], options?.detailMode === 'full', '无额外命中')}；司权${segment.monthCommander.stem}；旺衰模型${segment.strength.status}；普通取格候选${segment.ordinaryPattern.candidate}；化气${segment.transformation ? `${segment.transformation.pattern}（${segment.transformation.status}）` : '未见日干配合'}；曲直${segment.quzhi ? `${segment.quzhi.route}（${segment.quzhi.status}）` : '未命中'}；从儿${segment.conger?.route ? `${segment.conger.route}（${segment.conger.status}）` : '未命中'}；从财优先${segment.conger?.competingWealth ?? '未命中'}；已核算路线优先${segment.patternOverview.pattern}${segment.patternOverview.mode === 'special-first' ? `（${segment.patternOverview.source}）` : ''}；${stemConditions}；基础有利五行${segment.usefulBaseline.favorable.join('、') || '随运平衡'}、不利五行${segment.usefulBaseline.unfavorable.join('、') || '随运避偏'}；${summarizeClimate(segment.climate)}；${summarizeClimateDecision(segment.climateDecision)}；${summarizeUsefulStrategy(segment.usefulStrategy)}；用神裁定${segment.usefulGod.incrementStatus}（主用${segment.usefulGod.useful}、喜${segment.usefulGod.favorableWuxing.join('、') || '随运平衡'}、忌${segment.usefulGod.unfavorableWuxing.join('、') || '随运避偏'}）${relations}`;
    });
    const common = positions.map((position) => `${labels[position]}：${unknown.common[position] ?? `不确定（${unknown.possible[position].join('、')}）`}`).join('；');
    const shichen = unknown.source.shichen, range = data.input.birthRange;
    const classics = options?.includeClassics ? formatClassicExcerpts(
      dedupeExcerpts(unknown.segments.flatMap((segment) =>
        selectBaziNatalClassics(segment, { schools: options.schools, isUnknownTime: true }))),
      '典籍片段', { showEmptyNote: true },
    ) : '';
    const genderLabel = data.input.gender === 'male' ? '乾造（男）' : data.input.gender === 'female' ? '坤造（女）' : '';
    const approxFortune = unknown.approximateFortune;
    const approxFortuneSection = approxFortune
      ? `【参考大运（区间估算，非精确起运）】\n${approxFortune.direction === 'forward' ? '顺行' : '逆行'}；起运岁数约 ${formatApproxAge(approxFortune.minStartAge)} 至 ${formatApproxAge(approxFortune.maxStartAge)}（${approxFortune.limitation}）；十二步大运：${approxFortune.cycles.map((c) => `${c.ganZhi}${c.pillar?.tenGod ? `(${c.pillar.tenGod})` : ''}`).join(' → ')}。`
      : '';
    const text = [`【八字出生时段】\n${genderLabel ? `性别：${genderLabel}；` : ''}${range ? '指定出生范围；' : `当地公历日 ${unknown.source.solarDate}；${shichen ? `选择当地民用钟表 ${String(shichen.startHour).padStart(2, '0')}:00 至 ${String(shichen.endHour).padStart(2, '0')}:00（终点不含）；` : '时辰未知；'}`}日时依据：${unknown.input.timeStandard === 'true-solar' ? `真太阳时，经度 ${unknown.input.longitude}°` : '当地民用时间'}；${range ? '所选范围覆盖的' : '当地日覆盖的'}真实瞬时范围 ${iso(unknown.source.startTimestamp)} 至 ${iso(unknown.source.endTimestamp)}（终点不含）；排除 ${unknown.source.excludedSeconds} 秒。${range?.pillars ? '四柱来源已核对所有分段。' : ''}${unknown.limitation}`,
      `【稳定与候选】\n${common}；月令司权：${unknown.commonMonthCommander ?? `不确定（${unknown.possibleMonthCommanders.join('、')}）`}；旺衰模型：${unknown.commonStrength ?? `不确定（${unknown.possibleStrengths.join('、')}）`}；普通取格候选：${unknown.commonOrdinaryPattern ?? `不确定（${unknown.possibleOrdinaryPatterns.join('、')}）`}。`,
      `【各候选共同的神煞】\n${formatBaziShenshaHits(shensha.common, options?.detailMode === 'full', '没有共同命中项')}\n【候选时段：神煞仅列与共同项的差异】\n${segments.join('\n')}${options?.detailMode === 'full' ? `\n${unknown.segments[0].shensha.rule}\n${unknown.segments[0].shensha.limitation}` : ''}`,
      approxFortuneSection,
      classics,
      baziPromptTask(options),
      `【问题】\n${question}`].filter(Boolean).join('\n\n');
    return { text };
  }
  const { chart, fortune, located } = data, facts = chart.natalFacts;
  const pillars = positions.map((position) => {
    const p = chart.pillars[position];
    return `${labels[position]}：${p.ganZhi}（${p.tenGod}）；藏干 ${p.hiddenStems.map((x) => `${x.stem}${x.tenGod}`).join('、')}；纳音 ${p.naYin}；旬空 ${p.voidBranches.join('、')}；日主十二长生 ${p.lifeStage}；自坐 ${p.selfLifeStage}`;
  });
  const relations = facts.relations.map((item) => `${item.positions.map((position) => labels[position]).join('、')} ${item.values.join('、')}：${item.name}${item.subtype ? `（${item.subtype}）` : ''}${item.element ? `（${item.element}）` : ''}`);
  const rootAndExposure = facts.roots.map((root, index) => {
    const exp = facts.exposedStems[index];
    const expText = exp ? `月令${exp.seasonStatus}，${exp.matchesCommander ? '司权透出' : exp.monthHiddenIndex >= 0 ? `月支藏干第${exp.monthHiddenIndex + 1}位透出` : exp.sameElementAsMonthBranch ? '与月支同气' : '未见月支同气'}；` : '';
    const srcText = root.sources.map((source) => `${labels[source.position]}${source.branch}藏${source.stem}（${source.hiddenRole}、${source.kind}${source.clashSources.length ? `；与${source.clashSources.map((x) => `${labels[x.position]}${x.branch}`).join('、')}六冲` : ''}）`).join('、') || '未见同气藏干';
    return `${labels[root.position]}${root.stem}：${expText}${root.status}；${srcText}`;
  });
  const distribution = facts.tenGodDistribution
    .filter((item) => item.visible.length || item.hidden.length)
    .map((item) => {
      const vis = item.visible.length ? `透${item.visible.map((x) => labels[x]).join('、')}` : '';
      const hid = item.hidden.length ? `藏${item.hidden.map((x) => `${labels[x.position]}${x.stem}`).join('、')}` : '';
      return `${item.tenGod}（${[vis, hid].filter(Boolean).join('，')}）`;
    });
  const wuxingSummary = (() => {
    const elements = ['木', '火', '土', '金', '水'] as const;
    const stats = Object.fromEntries(elements.map((el) => [el, { stem: 0, branch: 0, hidden: 0 }])) as Record<(typeof elements)[number], { stem: number; branch: number; hidden: number }>;
    for (const pos of positions) {
      const p = chart.pillars[pos];
      if (p.stemElement in stats) stats[p.stemElement as (typeof elements)[number]].stem += 1;
      if (p.branchElement in stats) stats[p.branchElement as (typeof elements)[number]].branch += 1;
      for (const h of p.hiddenStems) {
        const hEl = stemElementOf(h.stem);
        if (hEl in stats) stats[hEl as (typeof elements)[number]].hidden += 1;
      }
    }
    const totallyMissing = elements.filter((el) => stats[el].stem === 0 && stats[el].hidden === 0);
    const surfaceMissing = elements.filter((el) => stats[el].stem === 0 && stats[el].branch === 0 && stats[el].hidden > 0);
    const countsText = elements.map((el) => `${el}（干${stats[el].stem}/支${stats[el].branch}/藏${stats[el].hidden}）`).join('、');
    const missingText = totallyMissing.length
      ? `原局明暗缺${totallyMissing.join('、')}`
      : surfaceMissing.length
        ? `五行俱全（干支明字不见${surfaceMissing.join('、')}，仅存于藏干）`
        : '四柱明字五行俱全';
    return `五行分布：${countsText}；${missingText}。`;
  })();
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
  const comparisons = (() => {
    if (!evidence) return undefined;
    if (options?.detailMode === 'full') {
      return evidence.comparisons.map(
        (pair) =>
          `${layerLabels[pair.source]}${pair.sourceGanZhi}与${layerLabels[pair.target]}${pair.targetGanZhi}：${pair.relations.map((relation) => relation.name).join('、') || '未命中所列关系'}`,
      );
    }
    const grouped = new Map<string, string[]>();
    for (const pair of evidence.comparisons) {
      if (!pair.relations.length) continue;
      const srcKey = `${layerLabels[pair.source]}${pair.sourceGanZhi}`;
      const list = grouped.get(srcKey) ?? [];
      list.push(`${layerLabels[pair.target]}${pair.targetGanZhi}（${pair.relations.map((r) => r.name).join('、')}）`);
      grouped.set(srcKey, list);
    }
    return [...grouped.entries()].map(([src, targets]) => `${src}与${targets.join('、')}`);
  })();
  const formations = evidence?.formations.map((item) => `${item.branches.join('')} ${item.name}${item.element}；参与：${item.participants.map((p) => `${layerLabels[p.layer]}${p.branch}`).join('、')}；补全来源：${item.triggers.map((p) => `${layerLabels[p.layer]}${p.branch}`).join('、')}`);
  const fortuneShenshaText = located && maxPromptLayerIndex >= 0
    ? formatFortuneShensha(located.shensha, activeLayers.map((layer) => layer.id), isFull, isFull)
    : '';
  const patternRelations = precomputedPatternRelations ?? buildPatternRelations({ pillars: chart.pillars, strength: chart.strength, patternOverview: chart.patternOverview, ordinaryPattern: chart.ordinaryPattern, usefulGod: chart.usefulGod });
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
  const timelineSection = scope === 'full' && 'timeline' in data && data.timeline ? `【${data.timeline.year}立春年流月时间线】\n${data.timeline.segments.map((item) => {
    const relations = item.evidence.comparisons.filter((pair) => pair.relations.length).map((pair) => `${layerLabels[pair.source]}${pair.sourceGanZhi}与${layerLabels[pair.target]}${pair.targetGanZhi}：${pair.relations.map((relation) => relation.name).join('、')}`);
    const formations = item.evidence.formations.map((item) => `${item.branches.join('')}${item.name}${item.element}（${item.participants.map((p) => `${layerLabels[p.layer]}${p.branch}`).join('、')}）`);
    return `${iso(item.startTimestamp)} 至 ${iso(item.endTimestamp)}（终点不含）：${item.jie.name}节令，${item.cycle ? `大运${item.cycle.ganZhi}` : '童限'}，流年${item.year.ganZhi}、流月${item.month.ganZhi}；${relations.join('；') || '未命中所列干支关系'}${formations.length ? `；${formations.join('；')}` : ''}`;
  }).join('\n')}\n${data.timeline.limitation}` : '';
  const timelineTriggers = scope === 'full' ? dynamicTriggers?.timeline?.flatMap((item) => {
    const evidence = formatBaziDynamicTriggers(item.triggers, 2);
    return evidence ? [`${iso(item.startTimestamp)} 至 ${iso(item.endTimestamp)}（终点不含）｜${evidence}`] : [];
  }).join('\n') : '';
  const triggerEvidence = referenceTriggers || timelineTriggers ? [
    '【岁运引动证据】', referenceTriggers, timelineTriggers ? `所选立春年流月：\n${timelineTriggers}` : '',
    isFull ? (dynamicTriggers?.reference?.limitation ?? dynamicTriggers?.timeline?.[0]?.triggers.limitation) : '',
  ].filter(Boolean).join('\n') : '';
  const selectedSection = maxPromptLayerIndex < 0 ? '' : located && evidence ? `【指定时刻岁运】\n参考时刻 ${formatPromptInstant(new Date(located.timestamp), { timezone: chart.basis.timezone, timeZoneId: chart.basis.timeZoneId })}；${located.inChildhood ? '童限，尚无大运；' : ''}${activeLayers.map((layer) => `${layerLabels[layer.id]}${layer.ganZhi}`).join('、') || '当前没有所选岁运层级'}${located.cycle ? (isFull ? `；大运区间 ${iso(located.cycle.startTimestamp)} 至 ${iso(located.cycle.endTimestamp)}（终点不含）` : `；大运${new Date(located.cycle.startTimestamp + 8 * 3_600_000).getUTCFullYear()}–${new Date(located.cycle.endTimestamp + 8 * 3_600_000).getUTCFullYear()}年`) : ''}${maxPromptLayerIndex >= 1 ? `；小运${located.smallFortune.pillar.ganZhi}（虚岁${located.smallFortune.nominalAge}）` : ''}。${isFull ? '岁运按北京时间和真实参考时刻定位，所列关系只针对该时点。' : ''}\n${comparisons!.join('\n') || '未命中所列层级关系。'}\n${formations!.join('\n') || '未由所列岁运补全三合三会。'}${isFull ? `\n${evidence.limitation}` : ''}` : '【指定时刻岁运】\n未提供可计算的参考时刻，不得虚构流年、流月、流日或流时。';
  const extraPalacesSection = chart.extraPalaces
    ? `【辅助宫位（命宫/身宫/胎元/胎息）】\n${([
        ['命宫', chart.extraPalaces.mingGong],
        ['身宫', chart.extraPalaces.shenGong],
        ['胎元', chart.extraPalaces.taiYuan],
        ['胎息', chart.extraPalaces.taiXi],
      ] as const).map(([label, p]) => `${label}：${p.ganZhi}（${p.tenGod}，${p.naYin}，旬空${p.voidBranches.join('、')}，长生${p.lifeStage}）`).join('；')}`
    : '';
  const kongWangLine = data.input.rules?.kongWangMode === 'day-and-year'
    ? `\n旬空查法（年日互换）：日柱旬空 ${chart.pillars.day.voidBranches.join('、')}；年柱旬空 ${chart.pillars.year.voidBranches.join('、')}。`
    : '';
  const digestLines = buildMethodSituationDigest('bazi', data, question);
  const patternEvidenceText = formatPatternEvidence(chart.patternEvidence, isFull);
  const usefulBaselineText = formatUsefulBaseline(chart.usefulBaseline, isFull);
  const usefulStrategyText = formatUsefulStrategy(chart.usefulStrategy, isFull);
  const genderLabel = data.input.gender === 'male' ? '乾造（男）' : data.input.gender === 'female' ? '坤造（女）' : '';
  const tzDisplay = chart.basis.timeZoneId ?? `UTC${chart.basis.timezone >= 0 ? '+' : ''}${chart.basis.timezone}`;
  const hasCustomRules = Boolean(data.input.rules && formatRuleSummary(data.input.rules) !== formatRuleSummary(undefined));
  const formatPromptDstWarning = (warning?: string) =>
    warning ? `\n⚠️ ${warning.replace(/，请核对后在出生地选择中国城市.*$/, '。')}` : '';
  const chartHeader = isFull
    ? `【八字命盘】\n${genderLabel ? `性别：${genderLabel}；` : ''}出生当地钟表：${chart.basis.localDateTime}；真实出生瞬时：${iso(chart.basis.utcTimestamp)}；时区：${chart.basis.timeZoneId ?? `UTC${chart.basis.timezone >= 0 ? '+' : ''}${chart.basis.timezone}`}${chart.basis.usedChinaDstCorrection ? '（已减 1 小时校正中国历史夏令时）' : ''}；日时依据：${chart.basis.timeStandard === 'true-solar' ? '真太阳时' : '当地民用时间'}；排盘口径：${formatRuleSummary(data.input.rules)}。${'limitation' in chart.basis ? chart.basis.limitation : ''}${chart.basis.chinaDstWarning ? `\n⚠️ ${chart.basis.chinaDstWarning}` : ''}`
    : `【命主资料】\n${genderLabel ? `性别：${genderLabel}；` : ''}出生：${chart.basis.localDateTime.replace('T', ' ')}（${tzDisplay}${chart.basis.usedChinaDstCorrection ? '，已校夏令时' : ''}，${chart.basis.timeStandard === 'true-solar' ? '真太阳时' : '民用时间'}）${hasCustomRules ? `；排盘口径：${formatRuleSummary(data.input.rules)}` : ''}。${formatPromptDstWarning(chart.basis.chinaDstWarning)}`;
  const sections = [
    chartHeader,
    digestLines.length ? `【局势要点】\n${digestLines.join('\n')}` : '',
    `【四柱】\n${pillars.join('\n')}${kongWangLine}\n月支${chart.monthCommander.branch}，分日司权${chart.monthCommander.stem}${isFull ? `；范围 ${iso(chart.monthCommander.startTimestamp)} 至 ${iso(chart.monthCommander.endTimestamp)}（终点不含）。${chart.monthCommander.rule}` : '。'}`,
    extraPalacesSection,
    isFull
      ? `【本命神煞（${chart.shensha.included.length}项）】\n${formatBaziShensha(chart.shensha)}`
      : `【本命神煞】\n${formatBaziShenshaHits(chart.shensha, false)}${chart.shensha.unavailable.length ? `\n${chart.shensha.unavailable.map((item) => item.name).join('、')}因未提供性别未计算。` : ''}`,
    `【本命结构】\n${relations.length ? relations.join('；') : '未命中所列干支关系。'}${isFull ? `\n${facts.limitation}` : ''}`,
    isFull ? `【通根与月令透干】\n${rootAndExposure.join('\n')}` : '',
    `【日主旺衰条件模型】\n${chart.strength.status}；月令${chart.strength.month.season}、司权${chart.strength.month.commanderStem}${chart.strength.month.commanderEffect}；月令与司权${chart.strength.tendencies.month}、根气${chart.strength.tendencies.root}、结构${chart.strength.tendencies.structure}。\n日主根气：${chart.strength.roots.map((root) => `${labels[root.position]}${root.branch}藏${root.stem}（${root.hiddenRole}，${root.clashStatus}；${root.actionable ? '参与结构' : '受冲减力'}）`).join('、') || '未见同气根'}。\n扶身来源：${chart.strength.support.map((item) => `${labels[item.position]}${item.value}${item.effect}${item.actionable ? '' : '（受冲减力）'}`).join('、') || '无'}；克泄耗来源：${chart.strength.constraint.map((item) => `${labels[item.position]}${item.value}${item.effect}${item.actionable ? '' : '（受冲减力）'}`).join('、') || '无'}。\n${chart.strength.formations.map((item) => `${item.members}${item.name}${item.element}：月令${item.monthState}，${item.established ? '满足模型成势条件' : '不满足模型成势条件'}`).join('；') || '未见完整三合三会。'}${isFull ? `\n${chart.strength.limitation}` : ''}`,
    isFull ? `【普通月令取格候选】\n${chart.ordinaryPattern.candidate}；依据${chart.ordinaryPattern.source}（${chart.ordinaryPattern.selectedStem}）。月支本气${chart.ordinaryPattern.monthPrincipal.stem}${chart.ordinaryPattern.monthPrincipal.tenGod}，本气候选${chart.ordinaryPattern.monthPrincipal.pattern}；分日司权${chart.ordinaryPattern.commander.stem}${chart.ordinaryPattern.commander.tenGod}，${chart.ordinaryPattern.commander.positions.length ? `透于${chart.ordinaryPattern.commander.positions.map((position) => labels[position]).join('、')}` : '未透年、月、时干'}。\n月支藏干：${chart.ordinaryPattern.monthHiddenStems.map((item) => `${item.stem}${item.tenGod}（${item.positions.length ? `透于${item.positions.map((position) => labels[position]).join('、')}` : '未透年、月、时干'}）`).join('、')}。\n${chart.ordinaryPattern.limitation}` : '',
    chart.transformation || isFull ? `【日干五合化气】\n${formatTransformation(chart.transformation)}` : '',
    chart.quzhi || isFull ? `【曲直格条件】\n${formatQuzhi(chart.quzhi)}` : '',
    chart.conger?.route || chart.conger?.competingWealth || isFull ? `【从儿与从财条件】\n${formatCongEr(chart.conger)}` : '',
    chart.extreme?.candidate || isFull ? `【专旺与通用从格条件】\n${formatExtremePattern(chart.extreme)}` : '',
    isFull || chart.patternOverview.mode === 'special-first' ? `【已迁移路线的格局排序】\n${chart.patternOverview.pattern}（${chart.patternOverview.source}）。${isFull ? chart.patternOverview.limitation : ''}` : '',
    `【格局组合与互制关系】\n${formatPatternRelations(patternRelations, { compact: !isFull })}`,
    isFull ? `【格局透干与根气条件】\n${patternEvidenceText}` : '',
    isFull ? `【取用基础取向】\n${usefulBaselineText}` : '',
    isFull
      ? `【调候条件候选】\n节气${chart.climate.currentJieqi ?? '按月令当季论'}；${chart.climate.applicability}。\n${chart.climate.candidates.map((item) => `${item.label}（${item.status}，${formatBaziClimateMode(item.mode)}）：${item.hint}${item.missingInputs.length ? `；缺少${item.missingInputs.join('、')}` : ''}${climateDetail(item.id)}`).join('\n') || '未命中可列候选。'}\n${chart.climate.limitation}`
      : chart.climate.candidates.length ? `【调候参考】\n${summarizeClimate(chart.climate)}` : '',
    isFull ? `【调候条件协调】\n${formatClimateDecision(chart.climateDecision, chart.climate.candidates)}` : '',
    isFull ? `【司权、病药与通关候选】\n${usefulStrategyText}` : '',
    `【用神裁定与落位】\n${formatUsefulGod(chart.usefulGod, { compact: !isFull })}`,
    `【十神分布】\n${distribution.join('；') || '无可用透藏记录。'}\n${wuxingSummary}${isFull ? '\n日干作为参照，不计作透出的比肩；数量不等于力量。' : ''}`,
    fortuneSection,
    compactFortuneSection,
    'dailyRange' in data && data.dailyRange ? formatBaziDailyRangeBlock(data.dailyRange, chart.pillars) : '',
    timelineSection,
    selectedSection,
    fortuneShenshaText ? `【岁运神煞】\n${fortuneShenshaText}` : '',
    triggerEvidence,
    options?.includeClassics
      ? formatClassicExcerpts(selectBaziNatalClassics(chart, options), '典籍片段', { showEmptyNote: true }) : '',
    (() => {
      const schoolEvals = evaluateBaziSchoolAlgorithms(chart, options?.schools);
      const consensus = buildSchoolConsensusSummary(schoolEvals);
      return formatSchoolAlgorithmSection(schoolEvals, consensus.formattedText);
    })(),
    baziPromptTask(options),
    `【问题】\n${question}`,
  ];
  const text = formatSections(sections.map((body) => ({ lines: [body] })));
  return { text };
}

export function buildBaziPromptMeta(data: Data): PromptMeta {
  return {
    uncertainTime: Boolean(data.unknown),
    hasTiming: Boolean(data.located || data.fortune || ('timeline' in data && data.timeline) || ('dailyRange' in data && data.dailyRange)),
    isPaginated: false,
    hasExactCrossBalance: false,
  };
}

export async function baziIndependentWithRelations(input: Input, context?: RuntimeContext, savedCurrentTime?: string, { timingMode }: FortuneTimingOptions = {}) {
  const data = await calculateBaziIndependentData(input, context, savedCurrentTime);
  const promptMeta = buildBaziPromptMeta(data);
  if (!data.chart) {
    const approx = data.unknown!.approximateFortune;
    return {
      baziResult: {
        data,
        summary: {
          title: '八字出生时段',
          tags: [data.input.birthRange ? '指定出生范围' : data.unknown!.source.shichen ? '指定时辰' : '未知时辰', `${data.unknown!.segments.length} 个候选时段`],
          lines: [
            '候选时段不能当作已确定的出生时间。',
            approx
              ? `未计算精确起运；区间参考起运约 ${formatApproxAge(approx.minStartAge)}～${formatApproxAge(approx.maxStartAge)}（十二步大运干支已定）。`
              : '未计算精确起运。',
          ],
        },
        prompt: await render(data, input.question, input.prompt, context),
        promptMeta,
      },
      patternRelations: undefined,
    };
  }
  // Keep the chart data consumed and compared by 命录 and 合参 on its existing contract.
  const dynamicTriggers = getBaziDynamicTriggers(data, input.rules);
  const patternRelations = buildPatternRelations(data.chart);
  return {
    baziResult: {
      data,
      ...(dynamicTriggers ? { dynamicTriggers } : {}),
      summary: {
        title: '八字命盘',
        tags: positions.map((position) => data.chart.pillars[position].ganZhi),
        lines: [data.chart.basis.precision === 'shichen' ? '时辰使用中点，不能代表整个时段。' : '已按明确出生时分秒排盘。', data.fortune ? '已计算十二步大运。' : '未计算大运。', data.located ? '已定位指定时刻岁运。' : '未指定岁运时刻。'],
      },
      prompt: await render(data, input.question, input.prompt, context, dynamicTriggers, input.currentTime ?? savedCurrentTime, timingMode, patternRelations),
      promptMeta,
    },
    patternRelations,
  };
}

export async function baziIndependent(input: Input, context?: RuntimeContext, savedCurrentTime?: string, options?: FortuneTimingOptions) {
  return (await baziIndependentWithRelations(input, context, savedCurrentTime, options)).baziResult;
}

export async function renderBaziIndependentData(
  data: Data,
  question: string,
  options?: Options,
  context?: RuntimeContext,
  dynamicTriggers?: ReturnType<typeof getBaziDynamicTriggers>,
  referenceTime?: string,
  timingMode?: FortuneTimingMode,
) {
  return render(data, question, options, context, dynamicTriggers ?? getBaziDynamicTriggers(data, data.input.rules), referenceTime, timingMode);
}

export async function promptForBaziIndependent(data: unknown, input: Source, question: string, options: Options, context?: RuntimeContext, savedCurrentTime?: string, referenceTime = savedCurrentTime, timingMode?: FortuneTimingMode) {
  const expected = await calculateBaziIndependentData(input, context, savedCurrentTime);
  assertSavedSnapshotMatch(data, expected, '八字预览结果与出生资料或岁运时刻不一致。');
  const prompt = await render(expected, question, options, context, getBaziDynamicTriggers(expected, input.rules), referenceTime, timingMode);
  return { ...prompt, promptMeta: buildBaziPromptMeta(expected) };
}
