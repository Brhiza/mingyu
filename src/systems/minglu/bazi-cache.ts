import { formatDecadalCycleLines } from '../bazi/fortune-compact';
import { createPromptDocument, parsePromptSections, readPromptDocument } from '../../prompt/prompt-document';
import { baziIndependent, baziIndependentWithRelations, calculateBaziIndependentData, calculateBaziNatalFacts, renderBaziCompactTiming, renderBaziResultWithRelations, } from '../bazi';
import { buildPatternRelations } from '../bazi/pattern-relations';
import type { RuntimeContext } from '../../core/runtime-context';
import type { FortuneTimingMode } from '../../router-model/fortune-timing-provider';
import { HOUR_MS, parseIsoTimestamp } from '../shared/civil-time';
import { remember, reuseMingluChart, rotatingChartLimit } from './cache-store';
import type { MingluBaziChart, MingluBaziResult, MingluComputed } from './orchestrate';

const recentBaziCharts = new Map<string, MingluBaziChart>();
const recentBaziNatal = new Map<string, Promise<{
  facts: Awaited<ReturnType<typeof calculateBaziNatalFacts>>;
  relations: ReturnType<typeof buildPatternRelations>;
}>>();
const recentBaziFlows = new Map<string, Awaited<ReturnType<typeof calculateBaziIndependentData>>>();
const recentBaziFlowHours = new Map<string, Awaited<ReturnType<typeof calculateBaziIndependentData>>>();

async function readBaziFlow(
  natalKey: string, input: Parameters<typeof baziIndependent>[0], currentTime: string | undefined,
  context: RuntimeContext | undefined, facts: Awaited<ReturnType<typeof calculateBaziNatalFacts>>,
) {
  const { referenceTime, rules, timelineYear } = input;
  const calculate = () => calculateBaziIndependentData(input, context, currentTime, facts);
  const timestamp = referenceTime ? parseIsoTimestamp(referenceTime) : NaN;
  if (rules || timelineYear !== undefined || !referenceTime || !Number.isSafeInteger(timestamp) || timestamp % 1_000) {
    return reuseMingluChart(recentBaziFlows, JSON.stringify([natalKey, referenceTime, timelineYear]), calculate, rotatingChartLimit);
  }
  // With the default rules, Beijing day/hour boundaries are on UTC whole
  // hours. The half-open commander and decade spans also guard the solar terms
  // (including Li Chun) and fortune boundaries that can fall inside an hour.
  const key = JSON.stringify([natalKey, Math.floor(timestamp / HOUR_MS)]);
  const cached = recentBaziFlowHours.get(key);
  const located = cached?.located;
  const period = located?.cycle ?? cached?.fortune?.childhood;
  if (cached && located && period
    && period.startTimestamp <= timestamp && timestamp < period.endTimestamp
    && located.monthCommander.startTimestamp <= timestamp && timestamp < located.monthCommander.endTimestamp) {
    return { ...cached, input: { ...cached.input, referenceTime }, located: { ...located, timestamp } };
  }
  const data = await calculate();
  remember(recentBaziFlowHours, key, data, rotatingChartLimit);
  return data;
}

export async function mingluBazi(input: Parameters<typeof baziIndependent>[0], context: RuntimeContext | undefined, currentTime: string | undefined,
  timingMode: FortuneTimingMode, datasetId?: number): Promise<MingluBaziChart> {
  const { birth, birthRange, dailyRange, gender, rules, timelineYear, referenceTime, question } = input;
  if (datasetId === undefined || birth?.clock.kind !== 'exact' || birthRange || dailyRange) {
    return baziIndependentWithRelations(input, context, currentTime, { timingMode });
  }
  const natalKey = JSON.stringify([birth, gender, rules, datasetId]);
  let pending = recentBaziNatal.get(natalKey);
  if (!pending) {
    pending = calculateBaziNatalFacts({ birth: { ...birth, clock: birth.clock }, gender, rules }, context).then((facts) => ({
      facts, relations: buildPatternRelations(facts.chart),
    }));
    remember(recentBaziNatal, natalKey, pending, rotatingChartLimit);
    const calculation = pending;
    void pending.catch(() => {
      if (recentBaziNatal.get(natalKey) === calculation) recentBaziNatal.delete(natalKey);
    });
  }
  const { facts, relations } = await pending;
  const timestamp = parseIsoTimestamp(currentTime ?? '');
  // Exact BaZi reference facts use whole seconds. Within the same UTC second
  // the render sees the same civil dates, solar terms and explicit target.
  const clock = currentTime?.endsWith('Z') && Number.isFinite(timestamp) ? Math.floor(timestamp / 1_000) : currentTime;
  const caption = JSON.stringify([natalKey, referenceTime, timelineYear, question, clock, timingMode]);
  const render = async () => renderBaziResultWithRelations(input,
    await readBaziFlow(natalKey, input, currentTime, context, facts), context, currentTime, timingMode, relations);
  return Number.isFinite(timestamp) ? reuseMingluChart(recentBaziCharts, caption, render, rotatingChartLimit) : render();
}

export function mingluBaziTiming(computed: MingluComputed, question: string) {
  if (question === computed.baziQuestion && computed.patternRelations) {
    const timing = readPromptDocument(computed.baziResult.prompt).sections.find(section => section.id === 'bazi-timing-summary');
    if (timing) return `${timing.header}\n${timing.body}`;
  }
  return computed.patternRelations
    ? renderBaziCompactTiming(computed.baziResult.data, computed.patternRelations, question, computed.subsystemSources.currentTime, computed.timingMode)
    : '';
}

export function retimeMingluBazi(computed: MingluComputed, question: string) {
  return replaceMingluBaziTiming(computed.baziResult, mingluBaziTiming(computed, question));
}

function replaceMingluBaziTiming({ data: { fortune }, prompt }: MingluBaziResult, timing: string) {
  const doc = readPromptDocument(prompt);
  if (!fortune) return doc;
  const sections = [...doc.sections];
  const index = sections.findIndex(({ id }) => id === 'bazi-cycles');
  if (index < 0) return createPromptDocument(sections);
  const priorTiming = sections[index + 1]?.id === 'bazi-timing-summary';
  const firstLine = sections[index].body.split('\n', 1)[0] ?? '';
  const body = timing
    ? firstLine
    : [firstLine, ...formatDecadalCycleLines(fortune.cycles)].filter(Boolean).join('\n');
  sections.splice(index, priorTiming ? 2 : 1, { ...sections[index], body }, ...parsePromptSections(timing));
  return createPromptDocument(sections);
}
