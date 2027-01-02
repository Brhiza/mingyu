import type { FortuneTimingMode } from '../../../router-model/fortune-timing-provider';
import { inferFortuneScope } from '../../../router-model/fortune-scope';
import { isChong } from '../../calendar';
import { isKe, isSheng } from '../../ganzhi-foundation';
import { parseQuestionContext, stripNegatedClauses, type QuestionTopic } from '../../question-context';
import { parseIsoTimestamp } from '../../shared/civil-time';
import { lifetimeLocalTime } from './civil-clock';
import { lifetimeAgeWindows } from './age-windows';
import { describeRelation } from '../evidence-palaces';
import type { QimenPalaceRelationEvidence } from '../evidence-types';
import { getDunJiaStem } from '../layout';
import {
  QIMEN_PUNISHMENTS,
  findTianPanByStem,
  inspectQimenPalaceObstructions,
  qimenSector,
  isQimenGateHarm,
  stemTombs,
} from '../palace';
import type { calculateLifetime } from './chart';
import { splitLifetimeFlowMonths } from './flow-months';
import { lifetimeCivilMonthRange, lifetimeScanYears, lifetimeYearRange, splitLifetimeFlowYears } from './dynamic';
import type { LifetimeTopic, TopicCandidate } from './markers';
import { compactLifetimeStages, dayBefore, lunarNewYearDay, qimenLifetimeReference } from './stages';

type LifetimeData = Awaited<ReturnType<typeof calculateLifetime>>;

const TOPIC_KEYWORD_RULES: ReadonlyArray<readonly [LifetimeTopic, RegExp]> = [
  ['career', /(?:事业|工作|职业|官运|官禄|升迁|仕途|求职|晋升|职场|创业|大运格局)/u],
  ['wealth', /(?:财|富|钱|资产|投资|理财|赚钱|生意|盈利|收益)/u],
  ['marriage', /(?:婚|恋|感情|配偶|妻子|丈夫|另一半|伴侣|桃花|正缘)/u],
  ['health', /(?:健|病|身体|寿|疾厄|医疗|看病|养生)/u],
  ['academic', /(?:学业|考试|考研|考公|升学|论文|进修|文凭|资质)/u],
  ['relocation', /(?:搬家|迁居|出国|移民|旅游|出差|出行|居所|买房|置业)/u],
  ['family', /(?:父母|家庭|原生|长辈|家宅|六亲)/u],
  ['children', /(?:子女|孩子|后代|晚辈|徒弟|学生|生育)/u],
  ['partnership', /(?:合伙|合作|伙伴|股东|签约|同事)/u],
];

const INFERRED_TO_LIFETIME_TOPIC: Partial<Record<QuestionTopic, LifetimeTopic>> = {
  shiye: 'career',
  caifu: 'wealth',
  ganqing: 'marriage',
  guaishen: 'health',
  academic: 'academic',
  travel: 'relocation',
  house: 'relocation',
  family: 'family',
  social: 'partnership',
};

/** 依问题筛选相关人生主题候选宫，通用宽泛问题仍保留全量候选。 */
export function filterLifetimeTopicsForQuestion(topics: TopicCandidate[], question: string): TopicCandidate[] {
  const matched = new Set<LifetimeTopic>();
  const parsed = parseQuestionContext(question);
  const semantic = stripNegatedClauses(parsed.cleanQuestion);
  for (const [topic, regex] of TOPIC_KEYWORD_RULES) {
    if (regex.test(semantic)) matched.add(topic);
  }
  const mapped = INFERRED_TO_LIFETIME_TOPIC[parsed.inferredTopic];
  if (mapped && question.trim() && question.trim() !== '问题') matched.add(mapped);
  if (!matched.size) return topics;
  const filtered = topics.filter((item) => matched.has(item.topic));
  return filtered.length ? filtered : topics;
}

/** 查找日干本命天盘落宫，优先外八宫、次取中五。 */
function resolveNatalDayPalace(chart: LifetimeData['baseChart']) {
  return chart.ganzhi.day ? findTianPanByStem(chart, getDunJiaStem(chart.ganzhi.day)) : undefined;
}

/** 将各题域共同使用的主宫合并一次，保留每个题域归属。中宫仍依寄宫法解读。 */
function topicPalaces(topics: readonly TopicCandidate[]) {
  const palaces = new Map<number, string[]>();
  for (const topic of topics) for (const gong of topic.primaryPalaces) {
    if (gong === 5) continue;
    const labels = palaces.get(gong) ?? [];
    labels.push(topic.topicName);
    palaces.set(gong, labels);
  }
  return palaces;
}

/** 补齐人生主题主宫与本命日干宫的有向生克及四害、内外盘标记。 */
export function buildLifetimeFocusCrossRelations(
  chart: LifetimeData['baseChart'],
  visibleTopics: readonly TopicCandidate[],
  existingRelations: readonly QimenPalaceRelationEvidence[],
): string[] {
  return [...topicPalaces(visibleTopics)].flatMap(([gong, names]) =>
    focusCrossRelation(chart, gong, names.join('、'), visibleTopics.length === 1, existingRelations));
}

function focusCrossRelation(chart: LifetimeData['baseChart'], focusGong: number, topicName: string,
  narrowFocused: boolean, existingRelations: readonly QimenPalaceRelationEvidence[]) {
  const natalDayPalace = resolveNatalDayPalace(chart);
  const focusPalace = chart.jiuGongGe.find((p) => p.gong === focusGong);
  if (!focusPalace) return [];

  const pace = qimenSector(chart.isYangDun, focusPalace.gong) + '盘';
  const { doorPressure, punishments, tombs } = inspectQimenPalaceObstructions(focusPalace);
  const harms = [
    doorPressure ? '门迫' : '',
    punishments.length ? '击刑' : '',
    tombs.length ? '入墓' : '',
    (chart.voidPalaces ?? []).some((v) => v.palace === focusPalace.gong) ? '空亡' : '',
  ].filter(Boolean);
  const focusMark = [pace, ...harms].join('·');

  const dayGong = natalDayPalace?.gong;
  if (!natalDayPalace || dayGong === 5 || focusGong === dayGong || existingRelations.some(r =>
    (r.fromGong === focusGong && r.toGong === dayGong) || (r.fromGong === dayGong && r.toGong === focusGong))) {
    return narrowFocused ? [`${focusPalace.name}[${topicName}主宫${focusGong === dayGong ? '与日干同宫' : ''}]（${focusMark}）`] : [];
  }
  const rel = describeRelation(focusPalace, natalDayPalace);
  const left = `${focusPalace.name}[${topicName}主宫](${focusPalace.element})`;
  const right = `${natalDayPalace.name}[天盘日干](${natalDayPalace.element})`;
  const text = rel.relation === '比和'
    ? `${left}与${right}同属${focusPalace.element}`
    : rel.relation === '前宫生后宫'
      ? `${left}生${right}`
      : rel.relation === '后宫生前宫'
        ? `${right}生${left}`
        : rel.relation === '前宫克后宫'
          ? `${left}克${right}`
          : rel.relation === '后宫克前宫'
            ? `${right}克${left}`
            : `${left}与${right}平势参看`;
  return [narrowFocused ? `${text}（${focusPalace.name}:${focusMark}）` : text];
}

function elementImpactTag(srcEl: string, dstEl: string, targetName: string): string {
  if (srcEl === dstEl) return `助${targetName}`;
  if (isSheng(srcEl, dstEl)) return `生${targetName}`;
  if (isKe(srcEl, dstEl)) return `克${targetName}`;
  if (isSheng(dstEl, srcEl)) return `${targetName}生之`;
  return `被${targetName}克`;
}

/** 针对询问中晚年/后半生大运的问题，预计算各步运干天盘宫对日干宫及主用神宫的生克关系。 */
export function buildCompactStageRelationsNote(
  data: LifetimeData,
  stages: LifetimeData['stages'],
  visibleTopics: readonly TopicCandidate[],
  question: string,
): string {
  const isLateFocus = /(?:中晚年|晚年|中后期|后半生|老运)/u.test(question);
  const isBroadStageFocus = /(?:大运|运势|阶段|青年|中年|前半生|早年|一生|全程|事业|财|婚|人生|格局|走势)/u.test(question);
  if ((!isLateFocus && !isBroadStageFocus) || !stages.length) return '';
  const natalDayPalace = resolveNatalDayPalace(data.baseChart);
  if (!natalDayPalace) return '';
  const primary = topicPalaces(visibleTopics);
  const targets = [natalDayPalace, ...data.baseChart.jiuGongGe.filter(p => p.gong !== natalDayPalace.gong && primary.has(p.gong))];
  const decadal = data.basis.stagePolicy.model === 'decadalGanzhi';
  const filteredStages = isLateFocus
    ? stages.filter(s => s.ageEnd >= 40)
    : stages.length > 2
      ? (() => {
          const idx = Math.max(0, stages.findIndex((s) => s.ageEnd >= 25 && s.ageStart <= 55));
          return stages.slice(idx, idx + 2);
        })()
      : stages;
  const items = filteredStages.flatMap((stage) => {
    const annualStem = 'ganzhi' in stage && typeof stage.ganzhi === 'string' ? getDunJiaStem(stage.ganzhi) : undefined;
    const heaven = annualStem ? findTianPanByStem(data.baseChart, annualStem) : undefined;
    const palaces = decadal ? (heaven ? [heaven] : []) :
      data.baseChart.jiuGongGe.filter(p => stage.dominantPalaces.some(d => d.palace === p.gong));
    const rows = palaces.map(palace => {
      const rels = targets.map(target => {
        const label = target === natalDayPalace ? '日干宫' : target.name;
        const raw = palace.gong === target.gong ? '同' + label : elementImpactTag(palace.element, target.element, label);
        return isLateFocus ? raw : raw.replace(/日干宫/u, '日');
      });
      return `${palace.name}${isLateFocus ? '：' : ':'}${rels.join('/')}`;
    });
    const startAge = isLateFocus ? Math.max(40, stage.ageStart) : stage.ageStart;
    return rows.length ? [`${stage.title.replace(/大运$/, '')}(${startAge}-${stage.ageEnd}${isLateFocus ? '岁' : ''}·${rows.join(isLateFocus ? '；' : ';')})`] : [];
  });
  const prefix = isLateFocus ? '中晚年（取已列40岁起区间）' : '各运（已列区间）';
  const header = `${prefix}${decadal ? '天盘运干' : '阶段主宫'}生克：`;
  if (!items.length) return '';
  if (`${header}${items.join('｜')}`.length <= 220) return `${header}${items.join('｜')}`;
  const lines: string[] = [];
  for (let i = 0; i < items.length; i += 3) {
    lines.push(`${i === 0 ? header : '  '}${items.slice(i, i + 3).join('｜')}`);
  }
  return lines.join('\n');
}

/** 构造紧邻【阶段运限】的 3 行压平精要，并返回基准当地公历日期 refDateStr。 */
export function buildCompactQimenFortuneBlock(
  data: LifetimeData,
  stages: LifetimeData['stages'],
  question: string,
  now: string,
  timingMode?: FortuneTimingMode,
): { block: string; refDateStr: string } {
  const parsedNow = parseIsoTimestamp(now);
  const refTs = Number.isFinite(parsedNow) ? parsedNow : Date.now();
  const { refDate, refDateStr, beforeBirth, current } = qimenLifetimeReference({ basis: data.basis, stages }, refTs);
  const refYear = refDate.getUTCFullYear();

  if (!stages.length || !data.baseChart.jiuGongGe.length) return { block: '', refDateStr };

  const birthYear = Number(data.basis.localDateTime.slice(0, 4));
  const currentStageIndex = current?.stageIndex;

  // 阶段运限段已有全量大运，此处只锚定实落的当前大运。
  const visibleStages = data.basis.stagePolicy.model === 'decadalGanzhi' && currentStageIndex !== undefined
    ? stages.filter((stage) => stage.stageIndex === currentStageIndex)
    : compactLifetimeStages(stages, currentStageIndex, 8);
  const stageLine = visibleStages
    .map((stage) => {
      const label = stage.title.replace(/大运$/, '');
      const isCurrent = stage.stageIndex === currentStageIndex;
      return `${label}(${stage.ageStart}-${stage.ageEnd}${isCurrent ? '·当前' : ''})`;
    })
    .join('｜');

  const fortuneScope = inferFortuneScope(question, refYear, {
    year: refYear, month: refDate.getUTCMonth() + 1, day: refDate.getUTCDate(),
  }, Number.isFinite(birthYear) ? birthYear : undefined, timingMode, lifetimeYearRange);
  if (fortuneScope.granularity === 'natal') return { block: '', refDateStr };
  const voidSet = new Set((data.baseChart.voidPalaces ?? []).map((v) => v.palace));

  const years = fortuneScope.years;
  const context = data.basis;
  const selectedDates = fortuneScope.anchorDate ? [fortuneScope.anchorDate] : fortuneScope.dates;
  const festival = fortuneScope.springFestival;
  const periods = fortuneScope.calendarPeriods;
  const ageWindow = lifetimeAgeWindows(context, fortuneScope, data.input.periodRange);
  if (periods && !periods.ranges.length && !data.input.periodRange) {
    return { block: `【阶段运限与问期】\n${periods.note}\n未取目标年月。阶段：${stageLine}`, refDateStr };
  }
  const iso = ({ year, month, day }: { year: number; month: number; day: number }) =>
    `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  const newYearDate = festival ? iso(lunarNewYearDay(festival.year)) : undefined;
  const dateRanges = periods ? periods.ranges.map(({ start, end }) => ({ startDate: iso(start), endDate: iso(end) }))
    : selectedDates.map(day => ({ startDate: iso(day), endDate: iso(day) }));
  if (!periods && !selectedDates.length) {
    for (const { year, month } of fortuneScope.explicitMonths ?? fortuneScope.months) {
      const range = lifetimeCivilMonthRange(year, month);
      if (newYearDate && festival?.side === 'before' && range.endDate >= newYearDate) range.endDate = dayBefore(newYearDate);
      if (newYearDate && festival?.side === 'after' && range.startDate < newYearDate) range.startDate = newYearDate;
      if (range.startDate <= range.endDate) dateRanges.push(range);
    }
  }
  const hasExplicitRange = Boolean(
    data.input.periodRange || festival || periods || fortuneScope.explicitAges
    || selectedDates.length > 0
    || (fortuneScope.months.length > 0 && /(?:\d{1,2}\s*月|本月|这个月|下月|下个月|上月|上个月)/u.test(question)),
  );
  const selectedStage = stages.length === 1 ? stages[0] : undefined;
  if (!dateRanges.length && !festival && !periods && (!data.input.periodRange || fortuneScope.explicitAges)) {
    for (const year of fortuneScope.explicitYears.length ? fortuneScope.explicitYears : years) {
      dateRanges.push({ startDate: `${year}-01-01`, endDate: `${year}-12-31` });
    }
  }
  const intervals: ReturnType<typeof splitLifetimeFlowYears> = [];
  const period = data.input.periodRange;
  // 先按民用日期裁剪，再拆分成真实瞬时。问期本身可能很长，不能让交集外的年份触发上限。
  const askedRanges = !period ? dateRanges : dateRanges.map(range => ({
    startDate: range.startDate < period.startDate ? period.startDate : range.startDate,
    endDate: range.endDate > period.endDate ? period.endDate : range.endDate,
  })).filter(range => range.startDate <= range.endDate);
  if (askedRanges.some(r => Number(r.endDate.slice(0, 4)) - Number(r.startDate.slice(0, 4)) >= lifetimeScanYears)) {
    return { block: `【阶段运限与问期】\n${periods?.note ?? fortuneScope.reason}\n连续问期超过${lifetimeScanYears}个年份，请分段提问。阶段：${stageLine}`, refDateStr };
  }
  const ranges = period && !fortuneScope.explicitAges ? [period] : askedRanges;
  const ordered = ranges.flatMap(range => splitLifetimeFlowYears(range, context))
    .concat(ageWindow.intervals).sort((a, b) => a.startTimestamp - b.startTimestamp);
  let hasPreBirth = false;
  for (const interval of ordered) {
    if (selectedStage) {
      interval.startTimestamp = Math.max(interval.startTimestamp, selectedStage.startTimestamp);
      interval.endTimestamp = Math.min(interval.endTimestamp, selectedStage.endTimestamp);
      if (interval.startTimestamp >= interval.endTimestamp) continue;
    }
    if (interval.startTimestamp < context.birthTimestamp) {
      hasPreBirth = true;
      interval.startTimestamp = context.birthTimestamp;
      if (interval.startTimestamp >= interval.endTimestamp) continue;
    }
    const previous = intervals.at(-1);
    if (previous && previous.endTimestamp >= interval.startTimestamp && previous.year === interval.year && previous.flowYear === interval.flowYear) {
      previous.endTimestamp = Math.max(previous.endTimestamp, interval.endTimestamp);
    } else {
      intervals.push(interval);
    }
  }
  const mergedIntervals: Array<{ label: string; ganzhi: string; flowYear: number; startTimestamp: number; endTimestamp: number }> = [];
  for (const item of intervals) {
    const prev = mergedIntervals.at(-1);
    if (prev && prev.endTimestamp === item.startTimestamp && prev.flowYear === item.flowYear && prev.ganzhi === item.ganzhi) {
      prev.endTimestamp = item.endTimestamp;
      prev.label = `${prev.label.replace(/（[^）]+）$/u, '')}–${item.year}年${item.phase}（${item.ganzhi}）`;
    } else {
      mergedIntervals.push({
        label: `${item.year}年${item.phase}（${item.ganzhi}）`,
        ganzhi: item.ganzhi,
        flowYear: item.flowYear,
        startTimestamp: item.startTimestamp,
        endTimestamp: item.endTimestamp,
      });
    }
  }
  const formatLocalBoundary = (ts: number) => lifetimeLocalTime(ts, data.basis).replace('T', ' ');
  const annualRows = mergedIntervals.map(({ label, ganzhi, startTimestamp, endTimestamp }) => ({
    label,
    ganzhi,
    interval: hasExplicitRange
      ? `［${new Date(startTimestamp).toISOString()} 至 ${new Date(endTimestamp).toISOString()}，起点含、终点不含］（当地${formatLocalBoundary(startTimestamp)}至${formatLocalBoundary(endTimestamp)}）`
      : `［当地${formatLocalBoundary(startTimestamp)}至${formatLocalBoundary(endTimestamp)}，起点含、终点不含］`,
  }));
  const natalDayPalace = resolveNatalDayPalace(data.baseChart);
  const natalVoidBranches = data.baseChart.voidBranches ?? [];

  const evaluateStemLanding = (pillar: string) => {
    const rawStem = pillar[0];
    const lookupStem = getDunJiaStem(pillar);
    const stemLabel = rawStem === '甲' ? `天盘甲遁${lookupStem}` : `天盘${lookupStem}`;
    const palace = findTianPanByStem(data.baseChart, lookupStem);
    if (!palace) return { stemLabel, palace: null, detail: '' };
    const door = palace.renPan.door || '';
    const star =
      palace.tianPan.companionStem === lookupStem && palace.tianPan.companionStar
        ? palace.tianPan.companionStar
        : palace.tianPan.star || '';
    const flags: string[] = [];
    if (voidSet.has(palace.gong)) flags.push('空亡');
    if (data.baseChart.horseStar?.palace === palace.gong) flags.push('马星');
    if (isQimenGateHarm(door, palace.gong)) flags.push('门迫');
    if (QIMEN_PUNISHMENTS[lookupStem] === palace.gong) flags.push('击刑');
    if (stemTombs[lookupStem]?.palace === palace.gong) flags.push('入墓');
    if (natalDayPalace) {
      if (palace.gong === natalDayPalace.gong) flags.push('与日干同宫');
      else if (palace.element === natalDayPalace.element) flags.push('与日干宫比和');
      else if (isSheng(palace.element, natalDayPalace.element)) flags.push('生助日干宫');
      else if (isKe(palace.element, natalDayPalace.element)) flags.push('克制日干宫');
      else if (isKe(natalDayPalace.element, palace.element)) flags.push('被日干宫克');
    }
    return {
      stemLabel,
      palace,
      detail: [`${door}${star}`, ...(flags.length ? [flags.join('/')] : [])].filter(Boolean).join('·'),
    };
  };

  const horseBranch = data.baseChart.horseStar?.branch;
  const natalBranchFlags = (branch: string | undefined, scopeLabel: '太岁' | '流月') => {
    if (!branch) return { fillVoid: '', extra: '' };
    const fillVoid = natalVoidBranches.includes(branch) ? '填实空亡' : '';
    const clashedVoids = !fillVoid ? natalVoidBranches.filter((vb) => isChong(branch, vb)) : [];
    const horseTags = [
      horseBranch && branch === horseBranch ? '同本命驿马' : '',
      horseBranch && isChong(branch, horseBranch) ? `冲本命驿马(${horseBranch})` : '',
    ].filter(Boolean);
    const notes = [
      clashedVoids.length ? `${scopeLabel}${branch}冲原局空(${clashedVoids.join('/')})` : '',
      ...horseTags,
    ].filter(Boolean);
    return { fillVoid, extra: notes.length ? `·${notes.join('·')}` : '' };
  };
  const yearItems = annualRows
    .map(({ label, ganzhi: ganZhi, interval }) => {
      const landing = evaluateStemLanding(ganZhi);
      const { stemLabel } = landing;
      if (!landing.palace) return `${label}(${stemLabel}未落宫)${interval}`;
      const { fillVoid, extra } = natalBranchFlags(ganZhi[1], '太岁');
      const fullDetail = [landing.detail, fillVoid].filter(Boolean).join('·');
      return `${label}(${stemLabel}落${landing.palace.name}${fullDetail ? `·${fullDetail}` : ''})${extra}${interval}`;
    });

  // 流月和流年必须覆盖同一问日。在指定长期动态期下，只取所问日期窗与该期的交集。
  const monthWindows = !fortuneScope.months.length && !selectedDates.length ? []
    : !data.input.periodRange ? intervals
      : askedRanges.flatMap(range => splitLifetimeFlowYears(range, context)).flatMap(window =>
          intervals.filter(item => item.startTimestamp < window.endTimestamp && item.endTimestamp > window.startTimestamp)
            .map(item => ({ startTimestamp: Math.max(item.startTimestamp, window.startTimestamp),
              endTimestamp: Math.min(item.endTimestamp, window.endTimestamp) })));
  const monthItems = splitLifetimeFlowMonths(monthWindows).map(({ year, month, startTimestamp, endTimestamp }) => {
    const landing = evaluateStemLanding(month);
    const clashYear = isChong(month[1], year[1]) ? '·冲岁' : '';
    const { fillVoid, extra } = natalBranchFlags(month[1], '流月');
    const detailText = [landing.detail, fillVoid].filter(Boolean).join('·');
    const stem = landing.stemLabel.replace(/^天盘/u, '');
    const location = landing.palace ? `${stem}落${landing.palace.name}${detailText ? `·${detailText}` : ''}` : `${stem}未落宫`;
    return `[${formatLocalBoundary(startTimestamp)}, ${formatLocalBoundary(endTimestamp)}) ${month}月·月干${location}${clashYear}${extra}`;
  });

  const rawYearLine = yearItems.length ? `流年：${yearItems.join('｜')}` : selectedStage ? '所列时间窗与选定阶段无有效交集。' : '所问区间内无可列流年。';
  const formattedYearSection = rawYearLine.length > 350 && yearItems.length > 1
    ? `流年：${yearItems[0]}\n${yearItems.slice(1).map((item) => `- ${item}`).join('\n')}`
    : rawYearLine;
  const monthSection = monthItems.length ? `\n流月（十二节五虎遁，当地起含止不含）：${monthItems.join('｜')}` : '';

  const festivalNote = festival ? `当地春节为${newYearDate}，${festival.side === 'before' ? '节前不含当日' : festival.side === 'after' ? '节后自当日起' : '取节前后月份'}。流年仍以立春为界。${data.input.periodRange ? '指定动态期保留为背景，流月只列与问期的交集。' : ''}\n` : '';
  const periodNote = periods ? periods.note + (data.input.periodRange ? '指定动态期保留为背景，流月只列与问期的交集。' : '') + '\n' : '';
  const boundary = periodNote + festivalNote + (ageWindow.note ? ageWindow.note + '\n' : '')
    + (beforeBirth ? '推算基准早于出生时刻，尚无当前运。\n' : '')
    + (hasPreBirth ? '出生前的年月只作历法参照，以下个人流年流月已按出生瞬时裁剪。\n' : '');
  return { block: `【阶段运限与流年落宫（压平精要）】\n${boundary}阶段：${stageLine}\n${formattedYearSection}${monthSection}`, refDateStr };
}
