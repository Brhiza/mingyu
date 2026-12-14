import { buildPillarFacts, type PillarNames } from '../../src/systems/bazi/pillars';
import { buildNatalFacts } from '../../src/systems/bazi/natal-facts';
import { buildDayMasterStrength } from '../../src/systems/bazi/strength';
import { buildOrdinaryPattern, summarizePattern } from '../../src/systems/bazi/pattern';
import { buildTransformation } from '../../src/systems/bazi/transformation';
import { buildQuzhi } from '../../src/systems/bazi/quzhi';
import { buildCongEr } from '../../src/systems/bazi/conger';
import { buildExtremePattern } from '../../src/systems/bazi/extreme';
import { buildUsefulBaseline } from '../../src/systems/bazi/useful-baseline';
import { buildClimateCandidates, ensureClimateRulesLoaded } from '../../src/systems/bazi/climate';
import { resolveClimate } from '../../src/systems/bazi/climate-decision';
import { buildPatternEvidence } from '../../src/systems/bazi/pattern-evidence';
import { determineUsefulGod } from '../../src/systems/bazi/useful-god';
import { buildNatalDirections, buildNatalPatterns } from '../../src/systems/bazi/natal-analysis';
import { calculateBaziShensha } from '../../src/systems/bazi/shensha';

export const climateRules = await ensureClimateRulesLoaded();

export function evaluateChart(names: PillarNames, commanderStem?: string, currentJieqi?: string) {
  const pillars = buildPillarFacts(names);
  const stem = commanderStem ?? pillars.month.hiddenStems[0]!.stem;
  const monthCommander = { stem, branch: pillars.month.zhi };
  const natal = buildNatalPatterns(pillars, stem, 'standard');
  const patternEvidence = buildPatternEvidence(pillars, natal.patternOverview, stem, natal.strength.status);
  const directions = buildNatalDirections(pillars, natal, stem, currentJieqi, climateRules);
  const usefulGod = determineUsefulGod({ pillars, ...natal, ...directions, patternEvidence, monthCommander });
  const natalFacts = buildNatalFacts(pillars, stem);
  return { pillars, monthCommander, natalFacts, ...natal, ...directions, patternEvidence, usefulGod };
}

export function topicChart(names: PillarNames, gender: 'male' | 'female' = 'male') {
  const chart = evaluateChart(names);
  return { ...chart, gender, shensha: calculateBaziShensha(chart.pillars, gender) };
}

// 流派对照需要在格局判定之前指定身强弱，不能直接覆盖最终盘面。
export function buildSchoolChart(
  names: PillarNames,
  commanderStem: string,
  overrides?: {
    strengthStatus?: string;
    patternOverview?: ReturnType<typeof summarizePattern>;
    currentJieqi?: string;
  },
) {
  const pillars = buildPillarFacts(names);
  const natalFacts = buildNatalFacts(pillars, commanderStem);
  const strength = {
    ...buildDayMasterStrength(pillars, commanderStem),
    ...(overrides?.strengthStatus ? { status: overrides.strengthStatus } : {}),
  };
  const ordinaryPattern = buildOrdinaryPattern(pillars, commanderStem);
  const transformation = buildTransformation(pillars, strength);
  const quzhi = buildQuzhi(pillars);
  const conger = buildCongEr(pillars, strength, commanderStem);
  const extreme = buildExtremePattern(pillars, strength, commanderStem, quzhi, conger);
  const patternOverview = overrides?.patternOverview ?? summarizePattern(ordinaryPattern, transformation, quzhi, conger, extreme);
  const patternEvidence = buildPatternEvidence(pillars, patternOverview, commanderStem, strength.status);
  const usefulBaseline = buildUsefulBaseline(pillars, strength, patternOverview, transformation);
  const climate = buildClimateCandidates(pillars, strength, patternOverview, overrides?.currentJieqi);
  const climateDecision = resolveClimate(climate.candidates, usefulBaseline);
  const usefulGod = determineUsefulGod({
    pillars,
    strength,
    patternOverview,
    patternEvidence,
    transformation,
    climate,
    climateDecision,
    monthCommander: { stem: commanderStem },
  });
  return {
    pillars,
    monthCommander: { branch: pillars.month.zhi, stem: commanderStem },
    natalFacts,
    strength,
    ordinaryPattern,
    patternOverview,
    patternEvidence,
    climate,
    usefulGod,
  };
}
