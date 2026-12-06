import { bulletList, formatSections, matchRules } from './shared/declarative';
import tables from './taiyi/data/taiyi-data.json';
import { renderNote } from './school-algorithms/shared';
import { formatPromptQuestion } from '../prompt/prompt-question';
import { formatTaiyiAdjudication } from './taiyi/adjudication';
import type { z } from 'zod';
import type { taiyiInput } from '../schemas/index';
import { buildTaiyiChart, getTaiyiGanZhiFromDate, getTaiyiSolsticeBoundaries, type generateTaiyi } from './taiyi/chart';
import { DomainError, inputError } from '../core/domain-error-base';
import { sameJsonValue } from '../core/json-value';
import { snapshotTampered } from '../core/snapshot-verify';
import type { PromptMeta } from '../prompt/prompt-meta';
import { formatSchoolGuidance, resolvePromptSelection } from '../prompt/prompt-selection';
import { evaluateTaiyiSchoolAlgorithms, formatSchoolAlgorithmSection } from './school-algorithms';
import { buildMethodSituationDigest } from './situation-digest';
import {
  formatClassicExcerpts,
  formatReferenceClassics,
  selectTaiyiClassics,
  type ReferenceClassicEntry,
} from './classics/index';
import reference from './taiyi-reference.json';
import { assertRangePillars, describeRangeTimeStandard, matchesDivinationRangeSnapshot, parseDivinationRange, partitionDivinationRange, renderDivinationRangePrompt, withoutCachedEvidence } from './divination-range';
import { historicalBeijingLabelToUtcTimestamp, utcTimestampToHistoricalBeijingLabel } from './calendar';

type Input = z.infer<typeof taiyiInput>;
type Settings = Input['taiyi'];
const scopes = tables.scopes;

const TAIYI_16_GOD_MEANINGS: Record<string, string> = tables.TAIYI_16_GOD_MEANINGS;

const powerRules = [
  { when: (count: number) => count < 10, produce: '无天' },
  { when: (count: number) => count % 10 < 5, produce: '无地' },
  { when: (count: number) => count % 5 === 0, produce: '无人' },
] as const;
const powerDetails: Record<string, string> = tables.powerDetails;

function describeCountDetail(label: string, count: number, nature?: string): string {
  const parity = count % 2 === 1 ? '单数阳算' : '偶数阴算';
  const lengthType = count >= 11 ? '长算（利缓图、深谋）' : '短算（利速决、浅攻）';
  const details = matchRules(count, powerRules).map((tag) =>
    tag === '无人' && count % 10 === 5 ? '逢五杜塞无人（落中五宫，人事受阻未发）' : powerDetails[tag],
  );
  if (count >= 16 && count % 10 >= 6) details.push('天地人三才俱足');
  return `${label}${count}：${parity}、${lengthType}${nature ? `、${nature}` : ''}${details.length ? `，${details.join('，')}` : ''}`;
}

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
      tag === '无人' && count % 10 === 5 ? '杜塞/无人' : tag,
    );
    return `${side}算${count}（${count >= 11 ? '长算' : '短算'}/${count % 2 === 1 ? '阳' : '阴'}/${missing.join('、') || '三才俱足'}）`;
  });
  const centerTrapped = sides.flatMap(([side, , general, assistant]) => [
    general === 5 ? `${side}大将` : '',
    assistant === 5 ? `${side}参将` : '',
  ].filter(Boolean));
  const generalText = sides.map(([side, , general, assistant]) =>
    `${side}大将${general}宫/${side}参将${assistant}宫`).join('，');

  const { threeGates, fiveGenerals, yinYangHarmony } = result.conditions;
  const patterns = result.adjudication.formations.map((fact) => {
    const left = `${fact.left}${fact.eyePosition ?? fact.leftPalace}`;
    const right = `${fact.right}${fact.targetPosition ?? fact.rightPalace}`;
    return fact.kind === '对' ? `${fact.classification}（${left}对宫对${right}）`
      : `${left}与${right}成${fact.classification}`;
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
    : `二目五行：文昌${elementFact.hostPosition}（${elementFact.hostElement ?? '待考'}）、始击${elementFact.guestPosition}（${elementFact.guestElement ?? '待考'}）`;

  const lines = [
    `主客算力对比：${countCompare}；${setCompare}；结构：${countProfiles.join('；')}。`,
    `将神落宫与中宫状态：${generalText}；五将状态：${fiveGenerals.launched ? '五将已发' : '五将受阻未发'}；入中五宫：${centerTrapped.length ? `${centerTrapped.join('、')}落中宫受制` : '六将均未入中五宫'}。`,
    `格象叠加：${patterns.length ? `命中 ${patterns.length} 项——${patterns.join('；')}` : '未见掩、囚、迫、击、关、格、对'}。`,
    `受迫与助势条件：三门${gateSummary}；阴阳和——相和：${harmonyMatched.join('、') || '无'}，不和：${harmonyUnmatched.join('、') || '无'}；${elementNote}。`,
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
  ].map(([name, position]) => `${name}临${position}宫${TAIYI_16_GOD_MEANINGS[position] ?? ''}`);
  const countDetails = [
    describeCountDetail('主算', result.lordCount, result.countNatures?.lord),
    describeCountDetail('客算', result.guestCount, result.countNatures?.guest),
    describeCountDetail('定算', result.setCount, result.countNatures?.set),
  ];
  return formatSections([
    { title: '四神所临十六神职司', lines: bulletList(fourKeyGods) },
    { title: '主客定算三才与单双长短', lines: bulletList(countDetails) },
  ]);
}

const HOUR_GATES = tables.HOUR_GATES;

async function resolveHourDirectGate(
  yinYang: '阳遁' | '阴遁',
  solstice: NonNullable<ReturnType<typeof buildTaiyiChart>['hourSolstice']>,
  chartClock: Date,
  longitude?: number,
) {
  const startClock = longitude === undefined ? solstice.utcTimestamp
    : (await import('./astronomy/true-solar')).trueSolarTime(new Date(solstice.utcTimestamp), longitude).effectiveTimestamp;
  const doubleHour = (instant: number) => Math.floor((instant + 9 * 3_600_000) / 7_200_000);
  const elapsed = doubleHour(historicalBeijingLabelToUtcTimestamp(chartClock.getTime())) - doubleHour(startClock);
  const gateIndex = Math.floor(elapsed / 30) % 4;
  const startTimestamp = utcTimestampToHistoricalBeijingLabel(solstice.utcTimestamp);
  return {
    solstice: solstice.name, startTimestamp, accumulatedHours: elapsed + 1, gateIndex,
    ...(startTimestamp !== solstice.utcTimestamp ? { startUtcTimestamp: solstice.utcTimestamp } : {}),
    hourInGate: elapsed % 30 + 1, gate: HOUR_GATES[yinYang][gateIndex],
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
  const chartClock = correction
    ? new Date(utcTimestampToHistoricalBeijingLabel(correction.effectiveTimestamp))
    : date;
  const { chart, hourSolstice } = scope === 'year'
    ? buildTaiyiChart({ scope, year: settings.year, ganZhi: settings.ganZhi })
    : buildTaiyiChart({ scope, date: chartClock, ...(correction ? { termReferenceDate: date } : {}), ganZhi: settings.ganZhi });
  const hourDirectGate = hourSolstice
    ? await resolveHourDirectGate(chart.yinYang, hourSolstice, chartClock!, correction?.longitude)
    : undefined;
  return { input, result: { ...chart, ...(hourDirectGate ? { hourDirectGate } : {}) }, correction };
}

type TaiyiChartWithPrompt = Awaited<ReturnType<typeof compute>>['result'];

function buildPrompt(result: TaiyiChartWithPrompt, question: string, options: Input['prompt'], now: string, correction?: Awaited<ReturnType<typeof compute>>['correction'], includeQuestion = true) {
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
  const evidence = result.evidenceAnalysis!;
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
  const digestLines = buildMethodSituationDigest('taiyi', result, question);
  const user = [
    digestLines.length ? `【局势要点】\n${digestLines.join('\n')}` : '',
    correction ? `【时间】\n经度 ${correction.longitude}°；经度修正 ${correction.longitudeCorrectionMinutes.toFixed(3)} 分钟，均时差 ${correction.equationOfTimeMinutes.toFixed(3)} 分钟；日时按真太阳时钟表，节气、年月及阴阳遁按实际起局时刻。提示词时间：${now}。` : `【时间】\n提示词时间：${now}。`,
    result.prompt,
    result.hourDirectGate ? `【时计直门（卷一时节法）】\n${result.hourDirectGate.source}，${result.hourDirectGate.solstice}交节（${new Date(result.hourDirectGate.startTimestamp + 8 * 3_600_000).toISOString().slice(0, 19).replace('T', ' ')}，北京时间）起积时。${result.yinYang}第${result.hourDirectGate.accumulatedHours}时辰，时节法按${result.hourDirectGate.gate}直使（本门第${result.hourDirectGate.hourInGate}时辰，每三十时辰换门）；上文盘面与下文三门具否判据均依积数240周对照直使（${result.conditions.threeGates.directGate}），两法并列对照。` : '',
    buildTaiyiExtendedAnalysis(result),
    `【主客算与将神制衡关系】\n${analyzeTaiyiRelations(result).text}`,
    `【主客判据】\n${formatTaiyiAdjudication(result.adjudication)} 定目${result.setEyePosition}，按本计支六合复算得${result.setCount}。${options?.includeClassics ? `\n典据：${result.adjudication.sources.join('、')}。` : ''}`,
    `【模型口径】\n${result.model.precision}`,
    `【计算与条件】\n${evidence.calculationSteps
      .filter((item) => !['taiyi:calculation:three-gates', 'taiyi:calculation:five-generals', 'taiyi:calculation:yin-yang-harmony'].includes(item.key))
      .map((item) => item.promptText)
      .join('；')}`,
    ...(() => {
      const activeCounters = evidence.counterEvidenceFacts.filter(
        (item) => !/^未见(?:掩|囚|主将参中宫|客将参中宫)/u.test(item.promptText) && !/^三门条件已命中/u.test(item.promptText),
      );
      return activeCounters.length
        ? [`【反证】\n${activeCounters.map((item) => item.promptText).join('；')}`]
        : [];
    })(),
    selection ? `【解读选择】\n${selection.section}` : '',
    formatSchoolAlgorithmSection(evaluateTaiyiSchoolAlgorithms(result, options?.schools)),
    schoolText,
    classics,
    classicExcerpts,
    formatSections([{ title: '任务', lines: [...tables.task, selection?.task] }]),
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
        ? new Date(utcTimestampToHistoricalBeijingLabel(value.correction.effectiveTimestamp))
        : actual;
      assertRangePillars(range.pillars, getTaiyiGanZhiFromDate(date, actual), '太乙');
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
    return { branch, promptText: buildPrompt(result, question, options, now, correction, false).text };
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

function matchesSavedTaiyiRange(saved: TaiyiRange, expected: TaiyiRange) {
  return matchesDivinationRangeSnapshot(saved, expected, (branch, expectedBranch) => {
    const { chart, ...interval } = branch;
    const { chart: expectedChart, ...expectedInterval } = expectedBranch;
    return sameJsonValue(interval, expectedInterval)
      && Boolean(chart) && typeof chart === 'object' && !Array.isArray(chart)
      && sameJsonValue(
        withoutCachedEvidence(chart as unknown as Record<string, unknown>),
        withoutCachedEvidence(expectedChart as unknown as Record<string, unknown>),
      );
  });
}

export async function promptForTaiyiRange(data: unknown, input: Input, now: string) {
  if (!data || typeof data !== 'object' || !input.range) throw snapshotTampered('太乙范围结果缺少有效区间。');
  const saved = data as TaiyiRange;
  if (saved.kind !== 'range' || !saved.input || !Array.isArray(saved.branches)) throw snapshotTampered('太乙范围结果缺少原始输入或分支。');
  const expected = await generateTaiyiRange(input.range, input.taiyi);
  if (matchesSavedTaiyiRange(saved, expected)) return rangePrompt(expected, input.question, input.prompt, now);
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
    prompt: buildPrompt(result, input.question, input.prompt, now, correction),
    promptMeta: buildTaiyiPromptMeta(false),
  };
}

export async function promptForTaiyi(data: Record<string, unknown>, input: Input, now: string) {
  if ((input.taiyi.scope ?? 'year') !== 'year' && !input.taiyi.date) throw snapshotTampered('太乙结果缺少原始起局时刻。');
  const { result, correction } = await compute(input.taiyi, now);
  if (!data.chart || typeof data.chart !== 'object' || Array.isArray(data.chart)) throw snapshotTampered('太乙结果缺少盘面。');
  const { prompt: _prompt, ...expected } = result;
  if (sameJsonValue(
    withoutCachedEvidence(data.chart as Record<string, unknown>),
    withoutCachedEvidence(expected as unknown as Record<string, unknown>),
  )) {
    return buildPrompt(result, input.question, input.prompt, now, correction);
  }
  throw snapshotTampered('太乙盘面与计式或起局资料不一致。');
}
