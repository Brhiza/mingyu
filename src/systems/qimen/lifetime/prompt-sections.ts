import type { FortuneTimingMode } from '../../../router-model/fortune-timing-provider';
import { inferFortuneScope } from '../../../router-model/fortune-scope';
import { isChong, getSolarTermPillarsAt } from '../../calendar';
import { getYearSixtyCycle, isKe, isSheng } from '../../ganzhi-foundation';
import { parseQuestionContext } from '../../question-context';
import { createUtcTimestamp, getHistoricalTimezoneOffsetAt, parseIsoTimestamp } from '../../shared/civil-time';
import { describeRelation } from '../evidence-palaces';
import type { QimenPalaceRelationEvidence } from '../evidence-types';
import { getDunJiaStem } from '../layout';
import {
  QIMEN_PUNISHMENTS,
  doorElements,
  getTianPanStems,
  hasTianPanStem,
  isQimenGateHarm,
  stemTombs,
} from '../palace';
import type { calculateLifetime } from './chart';
import { lifetimeCivilMonthRange, resolveLifetimeFlowYear, splitLifetimeFlowYears } from './dynamic';
import type { LifetimeTopic, TopicCandidate } from './markers';
import { isQimenLifetimeStageActive } from './stages';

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

const INFERRED_TO_LIFETIME_TOPIC: Partial<Record<string, LifetimeTopic>> = {
  gongzuo: 'career',
  shiye: 'career',
  career: 'career',
  caifu: 'wealth',
  wealth: 'wealth',
  ganqing: 'marriage',
  relationship: 'marriage',
  guaishen: 'health',
  health: 'health',
  academic: 'academic',
  travel: 'relocation',
  house: 'relocation',
  family: 'family',
  social: 'partnership',
};

/** 依问题筛选相关人生主题候选宫，通用宽泛问题仍保留全量候选。 */
export function filterLifetimeTopicsForQuestion(topics: TopicCandidate[], question: string): TopicCandidate[] {
  const matched = new Set<LifetimeTopic>();
  for (const [topic, regex] of TOPIC_KEYWORD_RULES) {
    if (regex.test(question)) matched.add(topic);
  }
  const parsed = parseQuestionContext(question);
  const mapped = parsed.inferredTopic ? INFERRED_TO_LIFETIME_TOPIC[parsed.inferredTopic] : undefined;
  if (mapped && question.trim() && question.trim() !== '问题') matched.add(mapped);
  if (!matched.size) return topics;
  const filtered = topics.filter((item) => matched.has(item.topic));
  return filtered.length ? filtered : topics;
}

/** 查找日干本命天盘落宫，优先外八宫、次取中五。 */
function resolveNatalDayPalace(chart: LifetimeData['baseChart']) {
  const dayStemRaw = chart.ganzhi.day?.[0];
  const dayEffective = dayStemRaw === '甲' ? getDunJiaStem(chart.ganzhi.day) : dayStemRaw;
  if (!dayEffective) return undefined;
  const palaces = chart.jiuGongGe;
  return palaces.find((p) => p.gong !== 5 && hasTianPanStem(p, dayEffective)) ?? palaces.find((p) => hasTianPanStem(p, dayEffective));
}

/** 补齐焦距人生主题第一主宫与本命日干宫的显性有向生克及四害/内外盘标记，弥补仅以值符为中心时的盲区。 */
export function buildLifetimeFocusCrossRelations(
  chart: LifetimeData['baseChart'],
  visibleTopics: readonly TopicCandidate[],
  existingRelations: readonly QimenPalaceRelationEvidence[],
): string[] {
  const focusTopic = visibleTopics[0];
  const focusGong = focusTopic?.primaryPalaces.find((gong) => gong !== 5);
  const natalDayPalace = resolveNatalDayPalace(chart);
  const narrowFocused = visibleTopics.length === 1;
  if (!narrowFocused) {
    if (!focusTopic || !focusGong || !natalDayPalace || natalDayPalace.gong === 5 || focusGong === natalDayPalace.gong) {
      return [];
    }
    const pairKey = `${Math.min(focusGong, natalDayPalace.gong)}-${Math.max(focusGong, natalDayPalace.gong)}`;
    const covered = new Set(existingRelations.map((r) => `${Math.min(r.fromGong, r.toGong)}-${Math.max(r.fromGong, r.toGong)}`));
    if (covered.has(pairKey)) return [];
    const focusPalace = chart.jiuGongGe.find((p) => p.gong === focusGong);
    if (!focusPalace) return [];
    const rel = describeRelation(focusPalace, natalDayPalace);
    const left = `${focusPalace.name}[${focusTopic.topicName}主宫](${focusPalace.element})`;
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
    return [text];
  }
  if (!focusTopic || !focusGong) return [];
  const focusPalace = chart.jiuGongGe.find((p) => p.gong === focusGong);
  if (!focusPalace) return [];

  const innerGongs = chart.isYangDun ? new Set([1, 8, 3, 4]) : new Set([9, 2, 7, 6]);
  const pace = innerGongs.has(focusPalace.gong) ? '内盘' : '外盘';
  const stems = getTianPanStems(focusPalace);
  const harms = [
    isQimenGateHarm(focusPalace.renPan.door, focusPalace.gong) ? '门迫' : '',
    stems.some((s) => QIMEN_PUNISHMENTS[s] === focusPalace.gong) ? '击刑' : '',
    stems.some((s) => stemTombs[s]?.palace === focusPalace.gong) ? '入墓' : '',
    (chart.voidPalaces ?? []).some((v) => v.palace === focusPalace.gong) ? '空亡' : '',
  ].filter(Boolean);
  const focusMark = [pace, ...harms].join('·');

  if (!natalDayPalace || natalDayPalace.gong === 5) {
    return [`${focusPalace.name}[${focusTopic.topicName}主宫]（${focusMark}）`];
  }
  if (focusGong === natalDayPalace.gong) {
    return [`${focusPalace.name}[${focusTopic.topicName}主宫与日干同宫]（${focusMark}）`];
  }
  const pairKey = `${Math.min(focusGong, natalDayPalace.gong)}-${Math.max(focusGong, natalDayPalace.gong)}`;
  const covered = new Set(existingRelations.map((r) => `${Math.min(r.fromGong, r.toGong)}-${Math.max(r.fromGong, r.toGong)}`));
  if (covered.has(pairKey)) {
    return [`${focusPalace.name}[${focusTopic.topicName}主宫]（${focusMark}）`];
  }
  const rel = describeRelation(focusPalace, natalDayPalace);
  const left = `${focusPalace.name}[${focusTopic.topicName}主宫](${focusPalace.element})`;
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
  return [`${text}（${focusPalace.name}:${focusMark}）`];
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
  if (!/(?:中晚年|晚年|中后期|后半生|老运)/u.test(question) || !stages.length) return '';
  const natalDayPalace = resolveNatalDayPalace(data.baseChart);
  if (!natalDayPalace) return '';
  const focusTopic = visibleTopics[0];
  const focusGong = focusTopic?.primaryPalaces.find((gong) => gong !== 5);
  const focusPalace = focusGong && focusGong !== natalDayPalace.gong
    ? data.baseChart.jiuGongGe.find((p) => p.gong === focusGong)
    : undefined;
  const laterStages = stages.filter((s) => s.ageStart >= 40 && s.ageStart <= 87);
  const picked = laterStages.length ? laterStages.slice(0, 4) : stages.slice(-3);
  const items = picked.flatMap((stage) => {
    const marker = stage.associatedMarkers.find((m) => /^运干[^：]+：天盘/u.test(m));
    const palaceName = marker?.match(/^运干[^：]+：天盘([^（]+)/u)?.[1];
    const palace = palaceName
      ? data.baseChart.jiuGongGe.find((p) => p.name === palaceName)
      : stage.dominantPalaces[0] ? data.baseChart.jiuGongGe.find((p) => p.gong === stage.dominantPalaces[0].palace) : undefined;
    if (!palace) return [];
    const rels = [
      palace.gong === natalDayPalace.gong ? '同日干宫' : elementImpactTag(palace.element, natalDayPalace.element, '日干宫'),
      ...(focusPalace ? [palace.gong === focusPalace.gong ? `同${focusTopic!.topicName}宫` : elementImpactTag(palace.element, focusPalace.element, focusPalace.name)] : []),
    ];
    return [`${stage.title.replace(/大运$/, '')}(${stage.ageStart}-${stage.ageEnd}·天落${palace.name}：${rels.join('/')})`];
  });
  return items.length ? `中晚年运干生克：${items.join('｜')}` : '';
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
  const offset = data.basis.timeZoneId
    ? getHistoricalTimezoneOffsetAt(new Date(refTs), data.basis.timeZoneId)
    : data.basis.timezone;
  const refDate = new Date(refTs + Math.round(offset * 3_600_000));
  const refYear = refDate.getUTCFullYear();
  const refDateStr = refDate.toISOString().slice(0, 10);

  if (!stages.length || !data.baseChart.jiuGongGe.length) return { block: '', refDateStr };

  const birthYear = Number(data.basis.localDateTime.slice(0, 4));
  const currentStageIndex = stages.find((stage) => isQimenLifetimeStageActive(stage, refTs, refDateStr))?.stageIndex;

  const maxStages = 8;
  const visibleStages = stages.length <= maxStages
    ? stages
    : (() => {
        const curPos = stages.findIndex((s) => s.stageIndex === currentStageIndex);
        if (curPos < 0 || curPos < maxStages) return stages.slice(0, maxStages);
        const start = Math.min(stages.length - maxStages, Math.max(0, curPos - maxStages + 2));
        return stages.slice(start, start + maxStages);
      })();

  const stageLine = visibleStages
    .map((stage) => {
      const label = stage.title.replace(/大运$/, '');
      const isCurrent = stage.stageIndex === currentStageIndex;
      return `${label}(${stage.ageStart}-${stage.ageEnd}${isCurrent ? '·当前' : ''})`;
    })
    .join('｜');

  const fortuneScope = inferFortuneScope(question, refYear, {
    year: refYear, month: refDate.getUTCMonth() + 1, day: refDate.getUTCDate(),
  }, Number.isFinite(birthYear) ? birthYear : undefined, timingMode);
  if (fortuneScope.granularity === 'natal') return { block: '', refDateStr };
  const voidSet = new Set((data.baseChart.voidPalaces ?? []).map((v) => v.palace));
  const palaces = data.baseChart.jiuGongGe;

  const firstRequestedDay = fortuneScope.anchorDate ?? fortuneScope.dates[0];
  const years = firstRequestedDay && firstRequestedDay.year !== refYear
    && fortuneScope.focus === 'day-term'
    ? [...new Set(fortuneScope.years.map((year) => Math.min(2100, Math.max(1900, firstRequestedDay.year + year - refYear))))]
    : fortuneScope.years;
  const context = { timezone: data.basis.timezone, timeZoneId: data.basis.timeZoneId };
  const selectedDates = fortuneScope.anchorDate ? [fortuneScope.anchorDate] : fortuneScope.dates;
  const dateRanges = selectedDates.filter(({ year }) => year >= 1900 && year <= 2200).map(({ year, month, day }) => {
    const date = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    return { startDate: date, endDate: date };
  });
  if (!selectedDates.length) {
    dateRanges.push(...fortuneScope.months.filter(({ year }) => year >= 1900 && year <= 2200)
      .map(({ year, month }) => lifetimeCivilMonthRange(year, month)));
  }
  const hasExplicitRange = Boolean(
    data.input.periodRange
    || selectedDates.length > 0
    || (fortuneScope.months.length > 0 && /(?:\d{1,2}\s*月|本月|这个月|下月|下个月|上月|上个月)/u.test(question)),
  );
  if (!data.input.periodRange && !dateRanges.length && years.includes(refYear) &&
      !fortuneScope.explicitYears.includes(refYear) && resolveLifetimeFlowYear(refTs, refYear).flowYear < refYear) {
    dateRanges.push({ startDate: `${refYear}-01-01`, endDate: `${refYear}-12-31` });
  }
  const intervals: ReturnType<typeof splitLifetimeFlowYears> = [];
  const ranges = data.input.periodRange ? [data.input.periodRange] : dateRanges;
  for (const range of ranges) {
    for (const interval of splitLifetimeFlowYears(range, context)) {
      const previous = intervals.at(-1);
      if (previous?.endTimestamp === interval.startTimestamp && previous.year === interval.year && previous.flowYear === interval.flowYear) {
        previous.endTimestamp = interval.endTimestamp;
      } else {
        intervals.push(interval);
      }
    }
  }
  const timedYears = new Set(intervals.map((interval) => interval.year));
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
  const formatLocalBoundary = (ts: number) => {
    const off = data.basis.timeZoneId
      ? getHistoricalTimezoneOffsetAt(new Date(ts), data.basis.timeZoneId)
      : data.basis.timezone;
    const localIso = new Date(ts + Math.round(off * 3_600_000)).toISOString();
    return localIso.slice(11, 19) === '00:00:00' ? localIso.slice(0, 10) : localIso.slice(0, 19).replace('T', ' ');
  };
  const annualRows = mergedIntervals.map(({ label, ganzhi, startTimestamp, endTimestamp }) => ({
    label,
    ganzhi,
    interval: hasExplicitRange
      ? `［${new Date(startTimestamp).toISOString()} 至 ${new Date(endTimestamp).toISOString()}，起点含、终点不含］（当地${formatLocalBoundary(startTimestamp)}至${formatLocalBoundary(endTimestamp)}）`
      : `［当地${formatLocalBoundary(startTimestamp)}至${formatLocalBoundary(endTimestamp)}，起点含、终点不含］`,
  }));
  if (!data.input.periodRange) {
    for (const year of years) {
      if (timedYears.has(year)) continue;
      const { flowYear, ganzhi } = year === refYear && !fortuneScope.explicitYears.includes(year)
        ? resolveLifetimeFlowYear(refTs, refYear)
        : { flowYear: year, ganzhi: getYearSixtyCycle(year) };
      annualRows.push({ label: `${flowYear}${ganzhi}`, ganzhi, interval: '' });
    }
  }
  const natalDayPalace = resolveNatalDayPalace(data.baseChart);
  const natalVoidBranches = data.baseChart.voidBranches ?? [];

  const evaluateStemLanding = (rawStem: string) => {
    const lookupStem = rawStem === '甲' ? getDunJiaStem(rawStem) : rawStem;
    const stemLabel = rawStem === '甲' ? `天盘甲遁${lookupStem}` : `天盘${lookupStem}`;
    const palace =
      palaces.find((p) => p.gong !== 5 && hasTianPanStem(p, lookupStem)) ??
      palaces.find((p) => hasTianPanStem(p, lookupStem));
    if (!palace) return { stemLabel, palace: null, detail: '' };
    const door = palace.renPan.door || '';
    const star =
      palace.tianPan.companionStem === lookupStem && palace.tianPan.companionStar
        ? palace.tianPan.companionStar
        : palace.tianPan.star || '';
    const flags: string[] = [];
    if (voidSet.has(palace.gong)) flags.push('空亡');
    if (data.baseChart.horseStar?.palace === palace.gong) flags.push('马星');
    if (door && doorElements[door] && isKe(doorElements[door], palace.element)) flags.push('门迫');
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

  const yearItems = annualRows
    .map(({ label, ganzhi: ganZhi, interval }) => {
      const rawStem = ganZhi[0] ?? '';
      const lookupStem = rawStem === '甲' ? getDunJiaStem(ganZhi) : rawStem;
      const stemLabel = rawStem === '甲' ? `天盘甲遁${lookupStem}` : `天盘${lookupStem}`;
      const landing = evaluateStemLanding(lookupStem);
      if (!landing.palace) return `${label}(${stemLabel}未落宫)${interval}`;
      const extraFlags: string[] = [];
      if (ganZhi[1] && natalVoidBranches.includes(ganZhi[1]!)) extraFlags.push('填实空亡');
      const clashedVoids = ganZhi[1] && !natalVoidBranches.includes(ganZhi[1]!)
        ? natalVoidBranches.filter((vb) => isChong(ganZhi[1]!, vb))
        : [];
      const voidNote = clashedVoids.length ? `·太岁${ganZhi[1]}冲原局空(${clashedVoids.join('/')})` : '';
      const fullDetail = [landing.detail, ...extraFlags].filter(Boolean).join('·');
      return `${label}(${stemLabel}落${landing.palace.name}${fullDetail ? `·${fullDetail}` : ''})${voidNote}${interval}`;
    });

  const monthItems = fortuneScope.months.slice(0, 3).map(({ year, month }) => {
    const midTs = createUtcTimestamp(year, month - 1, 15, 12);
    const { month: monthGanZhi, year: yearGanZhi } = getSolarTermPillarsAt(midTs);
    const mStem = monthGanZhi[0] ?? '';
    const lookupStem = mStem === '甲' ? getDunJiaStem(monthGanZhi) : mStem;
    const landing = evaluateStemLanding(lookupStem);
    const clashYear = monthGanZhi[1] && yearGanZhi[1] && isChong(monthGanZhi[1], yearGanZhi[1]) ? '·冲岁' : '';
    return landing.palace
      ? `${year}年${month}月(节气后${monthGanZhi}月·月干${mStem === '甲' ? `甲遁${lookupStem}` : lookupStem}落${landing.palace.name}${landing.detail ? `·${landing.detail}` : ''}${clashYear})`
      : `${year}年${month}月(节气后${monthGanZhi}月)`;
  });

  const rawYearLine = `流年：${yearItems.join('｜')}`;
  const formattedYearSection = rawYearLine.length > 350 && yearItems.length > 1
    ? `流年：${yearItems[0]}\n${yearItems.slice(1).map((item) => `- ${item}`).join('\n')}`
    : rawYearLine;
  const monthSection = monthItems.length ? `\n流月（十二节五虎遁）：${monthItems.join('｜')}` : '';

  return { block: `【阶段运限与流年落宫（压平精要）】\n阶段：${stageLine}\n${formattedYearSection}${monthSection}`, refDateStr };
}
