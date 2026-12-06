import copy from '../data/score-astrolabe.json';
import { fillTemplate } from '../../shared/declarative';
import { clampRange, type DimId } from '../calibration';
import { recordFactors, type ScoreState, type ScoringInput } from './state';

const aspectScores: Record<string, number> = copy.aspectScores;

export function classifyAstrolabeAspect(aspectLabel: string, movingName: string): 'good' | 'tense' | 'neutral' {
  if (aspectLabel === '拱相' || aspectLabel === '六合') return 'good';
  if (aspectLabel === '刑相' || aspectLabel === '冲相') return 'tense';
  if (aspectLabel === '合相') {
    return copy.malefic.some((planet) => movingName.includes(planet)) ? 'tense' : 'good';
  }
  return 'neutral';
}

export function scoreAstrolabe({ scope, astrolabe }: ScoringInput, state: ScoreState) {
  if (!astrolabe?.topAspects.length) return;
  const addFactor = recordFactors(state, 'astrolabe');
  let delta = 0;
  for (const { movingName, aspectLabel, strength } of astrolabe.topAspects) {
    const fraction = clampRange((strength ?? 50) / 100, 0.1, 1);
    if (aspectLabel === '合相') {
      const benefic = copy.benefic.some((planet) => movingName.includes(planet));
      const malefic = copy.malefic.some((planet) => movingName.includes(planet));
      delta += (benefic ? 1.8 : malefic ? -1.4 : 0.5) * fraction;
    } else if (Object.hasOwn(aspectScores, aspectLabel)) {
      delta += aspectScores[aspectLabel] * fraction;
    }
  }
  state.totalDelta += delta;
  state.activeSigmas.push(copy.sigmas[scope]);
  for (const rule of copy.effects) {
    const top = astrolabe.topAspects.find(({ aspectLabel, movingName }) =>
      classifyAstrolabeAspect(aspectLabel, movingName) === rule.polarity,
    );
    if (!top) continue;
    const profile = copy.planetTopics.find(({ name }) => top.movingName.includes(name));
    const dim = (profile?.dim ?? 'decision') as DimId;
    const values = { topic: profile?.topic ?? '阶段节奏转换', strength: Math.round(top.strength) };
    state.pushDimPolar({ [dim]: rule.dimScore }, 0.85);
    state.addDimReason(dim, 4, fillTemplate(rule.reason, values), rule.tip);
    const impact = Math.sign(rule.impact) * Math.round(Math.abs(rule.impact) * ((top.strength ?? 60) / 100) * 10) / 10;
    addFactor(`行运${top.movingName}${top.aspectLabel}本命${top.natalName}`, impact,
      rule.sentiment as 'positive' | 'caution', fillTemplate(rule.detail, values));
  }
}
