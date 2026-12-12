import { inputError } from '../../core/domain-error-base';
import { pillarPositions as positions } from './pillar-labels';
import { parseIsoTimestamp } from '../shared/fixed-offset-time';
import type { z } from 'zod';
import type { baziIndependentInput } from '../../schemas/index';
import type { RuntimeContext } from '../../core/runtime-context';
import { resolveBaziRules } from '../defaults';
import { calculateBaziPillars } from './pillars';
import { calculateBaziFortune, locateBaziFortune } from './fortune';
import { calculateBaziTimeRange, calculateUnknownBaziTime } from './unknown-time';
import { determineUsefulGod } from './useful-god';
import { resolveDailyRange } from '../daily-range';

export type BaziInput = z.infer<typeof baziIndependentInput>;
export type BaziSource = Pick<BaziInput, 'birth' | 'birthRange' | 'gender' | 'referenceTime' | 'timelineYear' | 'dailyRange' | 'rules'>;

export async function calculateBaziIndependentData(
  input: BaziSource,
  context?: RuntimeContext,
  savedCurrentTime?: string,
) {
  return calculateBaziDataWithNatal(input, context, savedCurrentTime);
}

type BaziNatalSource = Pick<BaziSource, 'gender' | 'rules'> & { birth: Parameters<typeof calculateBaziPillars>[0] };

export async function calculateBaziNatalFacts(source: BaziNatalSource, context?: RuntimeContext) {
  const rules = resolveBaziRules(source.rules);
  const baseChart = await calculateBaziPillars({ ...source.birth, clock: source.birth.clock }, source.gender, source.rules, context?.staticDataset);
  const chart = { ...baseChart, usefulGod: determineUsefulGod(baseChart) };
  const fortune = source.gender && source.birth.clock.kind === 'exact'
    ? calculateBaziFortune(chart, source.gender, { fortuneRule: rules.fortuneRule, solarTermMode: rules.solarTermMode })
    : null;
  return { chart, fortune };
}

export async function calculateBaziDataWithNatal(
  input: BaziSource,
  context?: RuntimeContext,
  savedCurrentTime?: string,
  natal?: Awaited<ReturnType<typeof calculateBaziNatalFacts>>,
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
  const { chart, fortune } = natal ?? await calculateBaziNatalFacts({ ...source, birth: { ...source.birth, clock: source.birth.clock } }, context);
  const located = source.referenceTime && fortune
    ? locateBaziFortune(chart, fortune, parseIsoTimestamp(source.referenceTime), resolvedRules)
    : null;
  const timeline = source.timelineYear !== undefined && fortune ? (await import('./fortune-timeline')).calculateFortuneYear(chart, fortune, source.timelineYear, resolvedRules) : undefined;
  const dailyAnchorStr = source.referenceTime ?? savedCurrentTime;
  const dailyAnchorTs = dailyAnchorStr ? parseIsoTimestamp(dailyAnchorStr) : NaN;
  const dailyRange = source.dailyRange
    ? resolveDailyRange(source.dailyRange, Number.isFinite(dailyAnchorTs) ? dailyAnchorTs : undefined)
    : undefined;
  return { input: source, chart, unknown: null, fortune, located, ...(timeline ? { timeline } : {}), ...(dailyRange ? { dailyRange } : {}) };
}
export type BaziData = Awaited<ReturnType<typeof calculateBaziIndependentData>>;
