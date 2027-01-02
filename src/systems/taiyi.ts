import { bulletList, formatSections, matchRules } from './shared/declarative';
import tables from './taiyi/data/taiyi-data.json';
import { renderNote } from './school-algorithms/shared';
import { formatPromptQuestion } from '../prompt/prompt-question';
import { formatTaiyiAdjudication } from './taiyi/adjudication';
import { buildTaiyiTopicFocusBlock } from './taiyi/topic-focus';
import type { z } from 'zod';
import type { taiyiInput } from '../schemas/index';
import { buildTaiyiChart, getTaiyiGanZhiFromDate, getTaiyiSolsticeBoundaries, type generateTaiyi } from './taiyi/chart';
import { DomainError, inputError } from '../core/domain-error-base';
import { sameJsonValue } from '../core/json-value';
import { snapshotTampered } from '../core/snapshot-verify';
import type { PromptMeta } from '../prompt/prompt-meta';
import { formatSchoolGuidance, resolvePromptSelection } from '../prompt/prompt-selection';
import { formatSchoolAlgorithmSection } from './school-algorithms/format';
import { evaluateTaiyiSchoolAlgorithms } from './school-algorithms/taiyi';
import { digestTaiyi } from './situation-digest/taiyi';
import type { DigestRecord } from './situation-digest/types';
import { selectTaiyiClassics } from './classics/taiyi';
import {
  formatClassicExcerpts,
  formatReferenceClassics,
  type ReferenceClassicEntry,
} from './classics/types';
import reference from './taiyi-reference.json';
import { assertRangePillars, describeRangeTimeStandard, matchesDivinationRangeSnapshot, parseDivinationRange, partitionDivinationRange, renderDivinationRangePrompt, withoutCachedEvidence } from './divination-range';
import { getHistoricalBeijingDateTimeParts, historicalBeijingLabelToUtcTimestamp, utcTimestampToHistoricalBeijingLabel } from './calendar';

type Input = z.infer<typeof taiyiInput>;
type Settings = Input['taiyi'];
const scopes = tables.scopes;

const TAIYI_16_GOD_MEANINGS: Record<string, string> = tables.TAIYI_16_GOD_MEANINGS;

const powerRules = [
  { when: (count: number) => count < 10, produce: '无天' },
  { when: (count: number) => count % 10 < 5, produce: '无地' },
  { when: (count: number) => count % 5 === 0, produce: '无人' },
] as const;

export function analyzeTaiyiRelations(result: ReturnType<typeof generateTaiyi>) {
  const { lordCount, guestCount, setCount } = result;
  const diff = lordCount - guestCount;
  const text = tables.relationText;
  const countCompare = renderNote(text.count[diff > 0 ? 'lord' : diff < 0 ? 'guest' : 'equal'], {
    lordCount, guestCount, diff: Math.abs(diff),
  });
  const boundary = setCount === lordCount && setCount === guestCount ? 'both'
    : setCount === lordCount ? 'lord' : setCount === guestCount ? 'guest'
    : setCount > Math.max(lordCount, guestCount) ? 'above'
    : setCount < Math.min(lordCount, guestCount) ? 'below' : 'between';
  const setCompare = renderNote(text.set[boundary], { setCount });

  const sides = [
    ['主', lordCount, result.lordGeneral, result.lordAssistant],
    ['客', guestCount, result.guestGeneral, result.guestAssistant],
    ['定', setCount, result.setGeneral, result.setAssistant],
  ] as const;
  const countProfiles = sides.map(([side, count]) => {
    const missing = matchRules(count, powerRules).map((tag) =>
      tag === '无人' && count % 10 === 5 ? '逢五杜塞无人' : tag,
    );
    return `${side}算${count}：${count >= 11 ? '长算' : '短算'}/${count % 2 === 1 ? '阳' : '阴'}/${missing.join('、') || '三才俱足'}`;
  });
  const centerTrapped = sides.flatMap(([side, , general, assistant]) => [
    general === 5 ? `${side}大将` : '',
    assistant === 5 ? `${side}参将` : '',
  ].filter(Boolean));
  const generalText = sides.map(([side, , general, assistant]) =>
    `${side}大将${general}宫/${side}参将${assistant}宫`).join('，');

  const { threeGates, fiveGenerals, yinYangHarmony } = result.conditions;
  const patterns = result.adjudication.formations.map((fact) => {
    const left = fact.eyePosition ? `${fact.left}${fact.eyePosition}·第${fact.leftPalace}宫` : `${fact.left}第${fact.leftPalace}宫`;
    const right = fact.targetPosition ? `${fact.right}${fact.targetPosition}·第${fact.rightPalace}宫` : `${fact.right}第${fact.rightPalace}宫`;
    if (fact.kind === '对' || fact.classification === '格') {
      return fact.classification === '格'
        ? `对格（${left}与${right}成格）`
        : `${fact.classification}（${left}对宫对${right}）`;
    }
    return `${left}与${right}成${fact.classification}`;
  });
  if (result.adjudication.shared.equalCountGuan) patterns.push('主客同算成数齐关');

  const gateSummary = `${threeGates.status}（直门${threeGates.directGate}；${threeGates.roles
    .map((r) => `${r.role}临${r.gate ?? '中宫'}`)
    .join('、')}${threeGates.blockedRoles.length ? `；受阻：${threeGates.blockedRoles.join('、')}` : ''}）`;
  const harmonyMatched = yinYangHarmony.pairFacts.filter((p) => p.matched).map((p) => p.role);
  const harmonyUnmatched = yinYangHarmony.pairFacts.filter((p) => !p.matched).map((p) => p.role);
  const elementFact = fiveGenerals.hostGuestElementRelation;
  const elementNote = elementFact.complete
    ? `二目五行与日纳音：${elementFact.relation}（${elementFact.dayNayinSummary}）`
    : `二目五行：文昌${elementFact.hostPosition}（${elementFact.hostElement ?? '待考'}）、始击${elementFact.guestPosition}（${elementFact.guestElement ?? '待考'}）→${elementFact.relation}（纳音决断仅限日计）`;
  const setReviewText = fiveGenerals.setGeneralReview?.length
    ? `；定算复审（不计入五将发否）：${fiveGenerals.setGeneralReview.map((item) => `${item.role}${item.palace}宫${item.issue === '杜塞' ? '入中宫杜塞' : `与太乙成${item.issue}`}`).join('、')}`
    : '';

  const lines = [
    `主客算力对比：${countCompare}；${setCompare}；结构：${countProfiles.join('；')}。`,
    `将神落宫与中宫状态：${generalText}；五将状态：${fiveGenerals.launched ? '五将已发' : '五将受阻未发'}；入中五宫：${centerTrapped.length ? `${centerTrapped.join('、')}落中宫受制` : '六将均未入中五宫'}${setReviewText}。`,
    `格象叠加：${patterns.length ? `命中 ${patterns.length} 项——${patterns.join('；')}` : '未见掩、囚、迫、击、关、格、对'}。`,
    `受迫与助势条件：三门状态：${gateSummary}；阴阳和——相和：${harmonyMatched.join('、') || '无'}，不和：${harmonyUnmatched.join('、') || '无'}；${elementNote}。`,
  ];

  return {
    diff,
    countCompare,
    setCompare,
    centerTrapped,
    patterns,
    fiveGeneralsLaunched: fiveGenerals.launched,
    threeGatesStatus: threeGates.status,
    harmonyMatched,
    harmonyUnmatched,
    text: lines.join('\n'),
  };
}

function buildTaiyiExtendedAnalysis(result: ReturnType<typeof generateTaiyi>): string {
  const fourKeyGods = [
    ['太乙', result.taiyiPosition], ['文昌（主目）', result.wenChangPosition],
    ['始击（客目）', result.shiJiPosition], ['计神', result.jiShenPosition],
  ].map(([name, position]) => `${name}·${position}：${TAIYI_16_GOD_MEANINGS[position] ?? ''}`);
  return formatSections([
    { title: '四神所临十六神职司', lines: bulletList(fourKeyGods) },
  ]);
}

const HOUR_GATES = tables.HOUR_GATES;

async function resolveHourDirectGate(
  yinYang: '阳遁' | '阴遁',
  solstice: NonNullable<ReturnType<typeof buildTaiyiChart>['hourSolstice']>,
  chartUtcTimestamp: number,
  longitude?: number,
  actualUtcTimestamp = chartUtcTimestamp,
) {
  const trueSolar = longitude === undefined ? undefined : (await import('./astronomy/true-solar')).trueSolarTime;
  const startClock = trueSolar ? trueSolar(new Date(solstice.utcTimestamp), longitude!).effectiveTimestamp : solstice.utcTimestamp;
  const doubleHour = (instant: number) => Math.floor((instant + 9 * 3_600_000) / 7_200_000);
  const elapsed = doubleHour(chartUtcTimestamp) - doubleHour(startClock);
  const gateIndex = Math.floor(elapsed / 30) % 4;
  const startTimestamp = utcTimestampToHistoricalBeijingLabel(solstice.utcTimestamp);
  const nextGateDoubleHour = doubleHour(startClock) + (Math.floor(elapsed / 30) + 1) * 30;
  const rawNextGateClock = nextGateDoubleHour * 7_200_000 - 9 * 3_600_000;
  const nextSolstice = getTaiyiSolsticeBoundaries(new Date(actualUtcTimestamp)).next;
  const nextSolsticeClock = nextSolstice
    ? (trueSolar ? trueSolar(new Date(nextSolstice.utcTimestamp), longitude!).effectiveTimestamp : nextSolstice.utcTimestamp)
    : undefined;
  const nextGateResetsAtSolstice = Boolean(nextSolsticeClock !== undefined && rawNextGateClock >= nextSolsticeClock);
  let nextGateUtc = nextGateResetsAtSolstice && nextSolstice ? nextSolstice.utcTimestamp : rawNextGateClock;
  if (!nextGateResetsAtSolstice && trueSolar) {
    let approxUtc = rawNextGateClock - (startClock - solstice.utcTimestamp);
    for (let i = 0; i < 2; i++) {
      approxUtc += rawNextGateClock - trueSolar(new Date(approxUtc), longitude!).effectiveTimestamp;
    }
    nextGateUtc = approxUtc;
  }
  const nextGateTimestamp = utcTimestampToHistoricalBeijingLabel(nextGateUtc);
  const nextSolsticeTimestamp = nextSolstice ? utcTimestampToHistoricalBeijingLabel(nextSolstice.utcTimestamp) : undefined;
  return {
    solstice: solstice.name, startTimestamp, accumulatedHours: elapsed + 1, gateIndex,
    ...(startTimestamp !== solstice.utcTimestamp ? { startUtcTimestamp: solstice.utcTimestamp } : {}),
    hourInGate: elapsed % 30 + 1, gate: HOUR_GATES[yinYang][gateIndex],
    nextGateTimestamp, nextGateResetsAtSolstice,
    ...(nextSolstice && nextSolsticeTimestamp !== undefined ? { nextSolsticeName: nextSolstice.term.getName(), nextSolsticeTimestamp } : {}),
    source: '《太乙金镜式经》卷一·推八门用法',
  };
}

async function compute(settings: Settings, now: string) {
  const scope = settings.scope ?? 'year';
  const date = scope === 'year' ? undefined : new Date(settings.date ?? now);
  const correction = date && settings.timeStandard === 'true-solar'
    ? (await import('./astronomy/true-solar')).trueSolarTime(
        new Date(historicalBeijingLabelToUtcTimestamp(date.getTime())),
        settings.longitude!,
      )
    : undefined;
  const input = scope === 'year'
    ? { scope, year: settings.year!, ...(settings.ganZhi ? { ganZhi: settings.ganZhi } : {}) }
    : { scope, date: date!.toISOString(), ...(settings.ganZhi ? { ganZhi: settings.ganZhi } : {}), ...(settings.timeStandard ? { timeStandard: settings.timeStandard } : {}), ...(settings.longitude !== undefined ? { longitude: settings.longitude } : {}) };
  const chartParts = correction ? getHistoricalBeijingDateTimeParts(correction.effectiveTimestamp) : undefined;
  const chartClock = correction
    ? new Date(correction.effectiveTimestamp)
    : date;
  const termReferenceParts = correction && date ? getHistoricalBeijingDateTimeParts(historicalBeijingLabelToUtcTimestamp(date.getTime())) : undefined;
  const { chart, hourSolstice } = scope === 'year'
    ? buildTaiyiChart({ scope, year: settings.year, ganZhi: settings.ganZhi })
    : buildTaiyiChart({ scope, date: chartClock, ...(chartParts ? { civilParts: chartParts } : {}), ...(correction ? { termReferenceDate: date, termReferenceParts } : {}), ganZhi: settings.ganZhi });
  const actualUtcTimestamp = date ? historicalBeijingLabelToUtcTimestamp(date.getTime()) : undefined;
  const hourDirectGate = hourSolstice
    ? await resolveHourDirectGate(
        chart.yinYang,
        hourSolstice,
        correction ? correction.effectiveTimestamp : actualUtcTimestamp!,
        correction?.longitude,
        actualUtcTimestamp,
      )
    : undefined;
  return { input, result: { ...chart, ...(hourDirectGate ? { hourDirectGate } : {}) }, correction };
}

type TaiyiChartWithPrompt = Awaited<ReturnType<typeof compute>>['result'];

function buildPrompt(result: TaiyiChartWithPrompt, question: string, options: Input['prompt'], correction?: Awaited<ReturnType<typeof compute>>['correction'], includeQuestion = true) {
  const scope = scopes[result.scope];
  if (options?.scope && options.scope !== scope) throw new DomainError('INPUT_VALIDATION_ERROR', '提示词时间范围与太乙计式不一致。', { path: 'prompt' });
  const selection = resolvePromptSelection('taiyi', options, scope);
  const schoolText = formatSchoolGuidance(options?.schools, reference.schools);
  const classics = options?.includeClassics
    ? formatReferenceClassics(
        reference.classics as readonly ReferenceClassicEntry[],
        (entry) => {
          if (entry.id === 'taiyi-accumulation-and-periods') {
            const matched = Boolean(
              result.scope === 'year'
                && Number.isFinite(result.accumulatedValue)
                && Number.isFinite(result.taiyiPalace),
            );
            return {
              matched,
              matchedCondition: `当前为太乙岁计（year），${result.accumulatedLabel} ${result.accumulatedValue}、太乙落 ${result.taiyiPalace} 宫`,
            };
          }
          if (entry.id === 'taiyi-five-generals-host-guest') {
            const matched = Boolean(
              Number.isFinite(result.taiyiPalace)
                && result.wenChangPosition
                && result.shiJiPosition
                && Number.isFinite(result.lordGeneral)
                && Number.isFinite(result.guestGeneral),
            );
            return {
              matched,
              matchedCondition: `太乙 ${result.taiyiPalace} 宫、文昌临${result.wenChangPosition}、始击临${result.shiJiPosition}，主大将 ${result.lordGeneral} 宫、客大将 ${result.guestGeneral} 宫`,
            };
          }
          return false;
        },
        '经典依据',
      )
    : '';
  const activeTaiyiGenerals = [
    '太乙',
    '文昌',
    '始击',
    ...(result.lordGeneral ? ['主将'] : []),
    ...(result.guestGeneral ? ['客将'] : []),
    ...(result.lordAssistant === 5 || result.lordAssistant === result.taiyiPalace ? ['主参'] : []),
    ...(result.guestAssistant === 5 || result.guestAssistant === result.taiyiPalace ? ['客参'] : []),
    '计神',
  ];
  const classicExcerpts = options?.includeClassics
    ? formatClassicExcerpts(selectTaiyiClassics(activeTaiyiGenerals), '典籍片段', { showEmptyNote: true })
    : '';
  const digestLines = digestTaiyi(result as unknown as DigestRecord);
  const user = [
    digestLines.length ? `【局势要点】\n${digestLines.join('\n')}` : '',
    correction ? `【时间】\n真太阳时（经度 ${correction.longitude}°，按北京时间口径；日时依真太阳时，节气、年月及阴阳遁依实际起局时刻）` : '',
    result.prompt,
    result.hourDirectGate ? (() => {
      const g = result.hourDirectGate;
      const fmtBj = (labelMs: number) => new Date(labelMs + 8 * 3_600_000).toISOString().slice(0, 19).replace('T', ' ');
      const nextNote = [
        `下次换门 ${fmtBj(g.nextGateTimestamp)}（北京时间${correction ? '，按本经度真太阳时折算' : ''}）${g.nextGateResetsAtSolstice && g.nextSolsticeName ? `（受${g.nextSolsticeName}重置）` : ''}`,
        g.nextSolsticeName && g.nextSolsticeTimestamp !== undefined ? `下次交节${g.nextSolsticeName} ${fmtBj(g.nextSolsticeTimestamp)}` : '',
      ].filter(Boolean).join('；');
      return `【时计直门（卷一时节法）】\n${g.source}，${g.solstice}交节（${fmtBj(g.startTimestamp)}，北京时间）起积时。${result.yinYang}第${g.accumulatedHours}时辰，时节法按${g.gate}直使（本门第${g.hourInGate}时辰，每三十时辰换门；${nextNote}）；上文盘面与下文三门具否判据均依积数240周对照直使（${result.conditions.threeGates.directGate}），两法并列对照。`;
    })() : '',
    buildTaiyiExtendedAnalysis(result),
    `【主客算与将神制衡关系】\n${analyzeTaiyiRelations(result).text}`,
    `【主客判据】\n${formatTaiyiAdjudication(result.adjudication, Boolean(options?.includeClassics), { omitFormations: true })} 定目${result.setEyePosition}，按本计支六合复算得${result.setCount}。${options?.includeClassics ? `\n典据：${result.adjudication.sources.join('、')}。` : ''}`,
    buildTaiyiTopicFocusBlock(result, question, selection?.focusTopic),
    selection ? `【解读选择】\n${selection.section}` : '',
    formatSchoolAlgorithmSection(evaluateTaiyiSchoolAlgorithms(result, options?.schools)),
    schoolText,
    classics,
    classicExcerpts,
    includeQuestion ? formatPromptQuestion(question) : '',
  ].filter(Boolean).join('\n\n');
  return { text: user };
}

type Range = NonNullable<Input['range']>;
type Chart = Omit<TaiyiChartWithPrompt, 'prompt'>;
type TaiyiRange = { kind: 'range'; input: { range: Range; taiyi: Settings }; source: { startTimestamp: number; endTimestamp: number; endExclusive: true; timezone: 'UTC+08:00' }; status: 'stable' | 'conditional'; branches: Array<{ startTimestamp: number; endTimestamp: number; endExclusive: true; chart: Chart }> };

function chartFacts(chart: ReturnType<typeof generateTaiyi>) {
  const { dateTime: _date, termReferenceDateTime: _actual, prompt: _prompt, evidenceAnalysis: _evidence, ...facts } = chart;
  return JSON.stringify(facts);
}

export async function generateTaiyiRange(
  range: Range,
  settings: Settings
): Promise<TaiyiRange> {
  const { start, end } = parseDivinationRange(range, '太乙');
  if ((settings.scope ?? 'year') === 'year' || settings.date || settings.year !== undefined) throw inputError('太乙范围起局仅支持不指定单一日期的月、日、时计。', 'taiyi');
  const make = async (timestamp: number) => {
    const actual = new Date(timestamp), value = await compute({ ...settings, date: actual.toISOString() }, actual.toISOString());
    if (range.pillars) {
      const date = value.correction
        ? new Date(value.correction.effectiveTimestamp)
        : actual;
      assertRangePillars(
        range.pillars,
        getTaiyiGanZhiFromDate(date, actual, value.correction ? getHistoricalBeijingDateTimeParts(value.correction.effectiveTimestamp) : undefined),
        '太乙',
      );
    }
    return value;
  };
  const nextSolstice = settings.scope === 'hour' ? getTaiyiSolsticeBoundaries(new Date(start)).next : undefined;
  const extraCuts = nextSolstice ? [utcTimestampToHistoricalBeijingLabel(nextSolstice.utcTimestamp)] : [];
  const segments = await partitionDivinationRange({ start, end }, settings, {
    label: '太乙',
    termTimestampBasis: 'historical-beijing-label',
    trueSolarClockBasis: 'historical-beijing-label',
    extraCuts,
    calculate: make,
    fingerprint: (value) => chartFacts(value.result),
  });
  const branches = segments.map(({ startTimestamp, endTimestamp, endExclusive, first }) => {
    const { prompt: _prompt, ...chart } = first.result;
    return { startTimestamp, endTimestamp, endExclusive, chart };
  });
  return { kind: 'range', input: { range, taiyi: settings }, source: { startTimestamp: start, endTimestamp: end, endExclusive: true, timezone: 'UTC+08:00' }, status: branches.length === 1 ? 'stable' : 'conditional', branches };
}

async function rangePrompt(
  range: TaiyiRange,
  question: string,
  options: Input['prompt'],
  now: string
) {
  const rendered = await Promise.all(range.branches.map(async (branch) => {
    const { result, correction } = await compute({ ...range.input.taiyi, date: new Date(branch.startTimestamp).toISOString() }, now);
    return { branch, promptText: buildPrompt(result, question, options, correction, false).text };
  }));
  return renderDivinationRangePrompt({
    startTimestamp: range.source.startTimestamp,
    endTimestamp: range.source.endTimestamp,
    headerNote: `按${describeRangeTimeStandard(range.input.taiyi)}计算日时，节气与阴阳遁按实际起局时刻。`,
    branches: rendered,
    renderBranch: ({ branch, promptText }, _index, format) =>
      `${format(branch.startTimestamp)} 至 ${format(branch.endTimestamp)}（起点含、终点不含）；以下盘面时间为该分支起点的代表时刻。\n${promptText}`,
    taskLine: '分别比较各分支的共同点和差异，结论须标明适用时间段；不能把某一分支起点当作确定起局时刻。',
    question,
  });
}

export async function promptForTaiyiRange(data: unknown, input: Input, now: string) {
  if (!data || typeof data !== 'object' || !input.range) throw snapshotTampered('太乙范围结果缺少有效区间。');
  const saved = data as TaiyiRange;
  if (saved.kind !== 'range' || !saved.input || !Array.isArray(saved.branches)) throw snapshotTampered('太乙范围结果缺少原始输入或分支。');
  const expected = await generateTaiyiRange(input.range, input.taiyi);
  if (matchesDivinationRangeSnapshot('taiyi', saved, expected)) return rangePrompt(expected, input.question, input.prompt, now);
  throw snapshotTampered('太乙范围结果与原始输入不一致。');
}

export function buildTaiyiPromptMeta(isRange: boolean): PromptMeta {
  return {
    uncertainTime: isRange,
    hasTiming: true,
    isPaginated: false,
    hasExactCrossBalance: false,
  };
}

export async function taiyi(input: Input, now: string) {
  if (input.range) {
    const data = await generateTaiyiRange(input.range, input.taiyi);
    return { data, summary: { title: '太乙神数范围起局', tags: [data.status === 'stable' ? '盘面稳定' : '条件分支', `${data.branches.length} 段`], lines: data.branches.map((branch, index) => `分支 ${index + 1}：${new Date(branch.startTimestamp).toISOString()} 至 ${new Date(branch.endTimestamp).toISOString()}（终点不含）；${branch.chart.yinYang}${branch.chart.bureau}局`) },
      prompt: await rangePrompt(data, input.question, input.prompt, now), promptMeta: buildTaiyiPromptMeta(true) };
  }
  const { input: settings, result, correction } = await compute(input.taiyi, now);
  const { prompt: _prompt, ...chart } = result;
  return {
    data: { input: settings, chart },
    summary: { title: `太乙神数${{ year: '年计', month: '月计', day: '日计', hour: '时计' }[result.scope]}`, tags: [`${result.yinYang}${result.bureau}局`, `太乙：${result.taiyiPosition}`], lines: [`主算${result.lordCount}、客算${result.guestCount}、定算${result.setCount}`] },
    prompt: buildPrompt(result, input.question, input.prompt, correction),
    promptMeta: buildTaiyiPromptMeta(false),
  };
}

export async function promptForTaiyi(data: Record<string, unknown>, input: Input, now: string) {
  if ((input.taiyi.scope ?? 'year') !== 'year' && !input.taiyi.date) throw snapshotTampered('太乙结果缺少原始起局时刻。');
  const { input: settings, result, correction } = await compute(input.taiyi, now);
  const { chart, ...envelope } = data;
  if (!sameJsonValue(envelope, { input: settings })) throw snapshotTampered('太乙原始起局资料与计式不一致。');
  if (!data.chart || typeof data.chart !== 'object' || Array.isArray(data.chart)) throw snapshotTampered('太乙结果缺少盘面。');
  const { prompt: _prompt, ...expected } = result;
  if (sameJsonValue(
    withoutCachedEvidence(chart as Record<string, unknown>),
    withoutCachedEvidence(expected as unknown as Record<string, unknown>),
  )) {
    return buildPrompt(result, input.question, input.prompt, correction);
  }
  throw snapshotTampered('太乙盘面与计式或起局资料不一致。');
}
