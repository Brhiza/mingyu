import reference from '../data/score-ziwei-reference.json';
import { scoreZiweiLayerZeroMean, type DimId } from '../calibration';
import { fillTemplate } from '../../shared/declarative';
import { recordFactors, type ScoreState, type ScoringInput } from './state';

const palaces = reference.ZIWEI_PALACE_DIM as Record<string, { dim: DimId; scene: string }>;

export function scoreZiwei({ scope, ziwei }: ScoringInput, state: ScoreState) {
  if (!ziwei) return;
  const { keywords, activeSigmas, addDimReason, pushDimPolar } = state;
  const addFactor = recordFactors(state, 'ziwei');
  const activePalace = ziwei[`${scope}Palace`], scopeName = reference.scopes[scope];
  const parents = scope === 'daily' ? [...ziwei.monthlyMutagens, ...ziwei.yearlyMutagens]
    : scope === 'monthly' ? ziwei.yearlyMutagens : [];
  const parentLuPalaces = new Set<string>(), parentJiPalaces = new Set<string>();
  for (const { mutagen, targetPalace } of parents) {
    const palace = targetPalace.replace(/宫$/u, '');
    if (mutagen === '禄' || mutagen === '权') parentLuPalaces.add(palace);
    if (mutagen === '忌') parentJiPalaces.add(palace);
  }
  const result = scoreZiweiLayerZeroMean({ activePalace, mutagens: ziwei[`${scope}Mutagens`], parentLuPalaces, parentJiPalaces });
  state.totalDelta += result.delta;
  activeSigmas.push(scope === 'daily' ? 4.2 : scope === 'monthly' ? 3.8 : 3.5);
  if (activePalace) {
    const profile = palaces[activePalace];
    if (profile) {
      pushDimPolar({ [profile.dim]: 2.5 }, 0.85);
      addDimReason(profile.dim, 3, `生活重心集中在${profile.scene}`, `优先打理好${profile.scene}`);
    }
    const score = result.palaceScore;
    addFactor(`紫微${scopeName}叠入本命「${activePalace}宫」`, score, score > 0 ? 'positive' : score < 0 ? 'caution' : 'neutral',
      profile ? `当前阶段精力与事件主要围绕「${profile.scene}」展开。` : `流运宫位锚定在本命${activePalace}宫。`);
  }
  for (const { mutagen, star, targetPalace: palace, impact, isResonanceJi, isResonanceLu } of result.mutagenDetails) {
    if (!Object.hasOwn(reference.mutagenRules, mutagen)) continue;
    const rule = reference.mutagenRules[mutagen as keyof typeof reference.mutagenRules];
    const profile = palaces[palace], dim = profile?.dim ?? (mutagen === '忌' ? 'decision' : undefined);
    const values = { palace, scene: profile?.scene ?? `${palace}事务` };
    if (dim) {
      pushDimPolar({ [dim]: isResonanceJi ? -6.5 : rule.dimScore, ...rule.extra }, rule.weight);
      addDimReason(dim, isResonanceJi ? 8 : rule.reasonWeight, fillTemplate(rule.reason, values), fillTemplate(rule.tip, values));
    }
    if (mutagen === '禄') keywords.add(`化禄入${palace}`);
    if (mutagen === '忌') keywords.add(`留意${palace}宫`);
    const suffix = (mutagen === '禄' && isResonanceLu) || isResonanceJi ? rule.suffix : '';
    const sentiment = mutagen === '禄' ? impact >= 0 ? 'positive' : 'neutral'
      : impact < 0 ? 'caution' : impact > 0 && mutagen !== '忌' ? 'positive' : 'neutral';
    addFactor(`紫微${scopeName}${star}化${mutagen}入「${palace}宫」${suffix}`,
      Math.round(impact * 10) / 10, sentiment, fillTemplate(rule.detail, values));
  }
}
