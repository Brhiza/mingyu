import { buildClimateCandidates } from './climate';
import { resolveClimate } from './climate-decision';
import { buildCongEr } from './conger';
import { buildExtremePattern } from './extreme';
import { buildOrdinaryPattern, summarizePattern, type BaziPatternMode } from './pattern';
import type { BaziPillar, PillarName } from './pillars';
import { buildQuzhi } from './quzhi';
import { detectBaziSpecialPatterns } from './special-patterns';
import { applyTransformationToStrength, buildDayMasterStrength } from './strength';
import { buildTransformation } from './transformation';
import { buildUsefulBaseline } from './useful-baseline';
import { buildUsefulStrategy } from './useful-strategy';

type Pillars = Record<PillarName, BaziPillar>;

export function buildNatalPatterns(pillars: Pillars, commander: string, patternMode: BaziPatternMode) {
  const baseStrength = buildDayMasterStrength(pillars, commander);
  const ordinaryPattern = buildOrdinaryPattern(pillars, commander);
  const transformation = buildTransformation(pillars, baseStrength);
  const strength = applyTransformationToStrength(baseStrength, transformation);
  const quzhi = buildQuzhi(pillars);
  const conger = buildCongEr(pillars, strength, commander);
  const extreme = buildExtremePattern(pillars, strength, commander, quzhi, conger);
  const patternOverview = summarizePattern(ordinaryPattern, transformation, quzhi, conger, extreme, patternMode,
    patternMode === 'special-first' ? detectBaziSpecialPatterns(pillars, strength) : undefined);
  const usefulBaseline = buildUsefulBaseline(pillars, strength, patternOverview, transformation);
  return { strength, ordinaryPattern, transformation, quzhi, conger, extreme, patternOverview, usefulBaseline };
}

export function buildNatalDirections(pillars: Pillars,
  { strength, patternOverview, usefulBaseline }: Pick<ReturnType<typeof buildNatalPatterns>, 'strength' | 'patternOverview' | 'usefulBaseline'>,
  commander: string, jieqi: Parameters<typeof buildClimateCandidates>[3], rules: Parameters<typeof buildClimateCandidates>[4]) {
  const climate = buildClimateCandidates(pillars, strength, patternOverview, jieqi, rules);
  const climateDecision = resolveClimate(climate.candidates, usefulBaseline);
  const usefulStrategy = buildUsefulStrategy(pillars, strength, patternOverview, commander, climateDecision);
  return { climate, climateDecision, usefulStrategy };
}
