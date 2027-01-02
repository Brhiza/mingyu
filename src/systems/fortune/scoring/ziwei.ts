import reference from '../data/score-ziwei-reference.json';
import { scoreZiweiLayerZeroMean, type DimId } from '../calibration';
import { normalizeZiweiPalaceName } from '../../ziwei/palace-utils';
import { fillTemplate } from '../../shared/declarative';
import { recordFactors, type ScoreState, type ScoringInput } from './state';

const palaces = new Map(
  Object.entries(reference.ZIWEI_PALACE_DIM as Record<string, { dim: DimId; scene: string }>)
    .map(([name, profile]) => [normalizeZiweiPalaceName(name), profile]),
);

function formatZiweiPalaceLabel(palace: string, isMinor = false): string {
  const normalized = normalizeZiweiPalaceName(palace);
  if (isMinor && normalized === '夫妻') return '人际互动位';
  return palace.endsWith('宫') ? palace : `${palace}宫`;
}

const MINOR_PALACE_SCENES: Record<string, string> = {
  夫妻: '同伴协作与长幼沟通',
  兄弟: '手足同辈与校园协作',
  财帛: '零花用度与日常节俭',
  官禄: '学业节奏与课业表现',
  田宅: '居家作息与家庭生活',
  交友: '同伴协作与班级人脉',
  父母: '师长沟通与课业规范',
  子女: '兴趣创作与活力表达',
};

function resolveZiweiPalaceProfile(palace: string, isMinor = false) {
  const normalized = normalizeZiweiPalaceName(palace);
  const base = palaces.get(normalized);
  if (!base) return undefined;
  if (isMinor && Object.hasOwn(MINOR_PALACE_SCENES, normalized)) {
    return { ...base, scene: MINOR_PALACE_SCENES[normalized]! };
  }
  return base;
}

export function scoreZiwei({ scope, ziwei, isMinor = false }: ScoringInput, state: ScoreState) {
  if (!ziwei) return;
  const { keywords, activeSigmas, addDimReason, pushDimPolar } = state;
  const addFactor = recordFactors(state, 'ziwei');
  const activePalace = ziwei[`${scope}Palace`], scopeName = reference.scopes[scope];
  const decadalParents = ziwei.decadalMutagens ?? [];
  const parents = scope === 'daily' ? [...decadalParents, ...ziwei.monthlyMutagens, ...ziwei.yearlyMutagens]
    : scope === 'monthly' ? [...decadalParents, ...ziwei.yearlyMutagens] : decadalParents;
  const parentLuPalaces = new Set<string>(), parentJiPalaces = new Set<string>();
  for (const { mutagen, targetPalace } of ziwei.natalMutagens ?? []) {
    const palace = normalizeZiweiPalaceName(targetPalace);
    if (mutagen === '禄' || mutagen === '权') parentLuPalaces.add(palace);
    if (mutagen === '忌') parentJiPalaces.add(palace);
  }
  for (const { mutagen, targetPalace } of parents) {
    const palace = normalizeZiweiPalaceName(targetPalace);
    if (mutagen === '禄' || mutagen === '权') parentLuPalaces.add(palace);
    if (mutagen === '忌') parentJiPalaces.add(palace);
  }
  const result = scoreZiweiLayerZeroMean({ activePalace, mutagens: ziwei[`${scope}Mutagens`], parentLuPalaces, parentJiPalaces });
  state.totalDelta += result.delta;
  activeSigmas.push(scope === 'daily' ? 4.2 : scope === 'monthly' ? 3.8 : 3.5);
  if (activePalace) {
    const activeLabel = formatZiweiPalaceLabel(activePalace, isMinor);
    const profile = resolveZiweiPalaceProfile(activePalace, isMinor);
    const score = result.palaceScore;
    if (profile) {
      const dimDelta = score < 0 ? -2.5 : 2.5;
      pushDimPolar({ [profile.dim]: dimDelta }, 0.85);
      addDimReason(
        profile.dim,
        3,
        score < 0 ? `${profile.scene}方面易有耗神或变量` : `生活重心集中在${profile.scene}`,
        score < 0 ? `留意${profile.scene}边界并预留缓冲` : `优先打理好${profile.scene}`,
      );
    }
    addFactor(`紫微${scopeName}叠入本命「${activeLabel}」`, score, score > 0 ? 'positive' : score < 0 ? 'caution' : 'neutral',
      profile ? `当前阶段精力与事件主要围绕「${profile.scene}」展开。` : `流运宫位锚定在本命${activeLabel}。`);
  }
  for (const { mutagen, star, targetPalace: palace, impact, isResonanceJi, isResonanceLu } of result.mutagenDetails) {
    if (!Object.hasOwn(reference.mutagenRules, mutagen)) continue;
    const rule = reference.mutagenRules[mutagen as keyof typeof reference.mutagenRules];
    const palaceLabel = formatZiweiPalaceLabel(palace, isMinor);
    const profile = resolveZiweiPalaceProfile(palace, isMinor);
    const dim = profile?.dim ?? (mutagen === '忌' ? 'decision' : undefined);
    const values = { palace: palaceLabel, scene: profile?.scene ?? `${palaceLabel}事务` };
    if (dim) {
      const dims: Partial<Record<DimId, number>> = { ...rule.extra };
      dims[dim] = (dims[dim] ?? 0) + (isResonanceJi ? -6.5 : rule.dimScore);
      pushDimPolar(dims, rule.weight);
      addDimReason(dim, isResonanceJi ? 8 : rule.reasonWeight, fillTemplate(rule.reason, values), fillTemplate(rule.tip, values));
    }
    const safeKeywordPalace = isMinor && normalizeZiweiPalaceName(palace) === '夫妻' ? '人际互动' : palace;
    if (mutagen === '禄') keywords.add(`化禄入${safeKeywordPalace}`);
    if (mutagen === '忌') keywords.add(`留意${palaceLabel}`);
    const suffix = (mutagen === '禄' && isResonanceLu) || isResonanceJi ? rule.suffix : '';
    const sentiment = mutagen === '忌'
      ? (impact < 0 ? 'caution' : 'neutral')
      : (impact > 0 ? 'positive' : 'neutral');
    addFactor(`紫微${scopeName}${star}化${mutagen}入「${palaceLabel}」${suffix}`,
      Math.round(impact * 10) / 10, sentiment, fillTemplate(rule.detail, values));
  }
}
