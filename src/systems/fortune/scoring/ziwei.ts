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

const PALACE_ORDER = ['命', '兄弟', '夫妻', '子女', '财帛', '疾厄', '迁移', '交友', '官禄', '田宅', '福德', '父母'] as const;

function oppositePalaceName(name: string): string | undefined {
  const idx = PALACE_ORDER.indexOf(normalizeZiweiPalaceName(name) as (typeof PALACE_ORDER)[number]);
  return idx >= 0 ? PALACE_ORDER[(idx + 6) % 12] : undefined;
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
  const activeMutagens = ziwei[`${scope}Mutagens`];
  const activeLuPalaces = new Set(activeMutagens.filter((m) => m.mutagen === '禄').map((m) => normalizeZiweiPalaceName(m.targetPalace)));
  const activeJiPalaces = new Set(activeMutagens.filter((m) => m.mutagen === '忌').map((m) => normalizeZiweiPalaceName(m.targetPalace)));
  const result = scoreZiweiLayerZeroMean({ activePalace, mutagens: activeMutagens, parentLuPalaces, parentJiPalaces });
  state.totalDelta += result.delta;
  // 补齐对宫冲照（化忌对冲/化禄对拱当期宫）、三方四正会聚与同宫禄忌交战
  if (activePalace) {
    const opp = oppositePalaceName(activePalace);
    const activeIdx = PALACE_ORDER.indexOf(normalizeZiweiPalaceName(activePalace) as (typeof PALACE_ORDER)[number]);
    const triadSet = activeIdx >= 0
      ? new Set([PALACE_ORDER[(activeIdx + 4) % 12], PALACE_ORDER[(activeIdx + 8) % 12], ...(opp ? [opp] : [])])
      : new Set<string>();
    if (opp && (activeJiPalaces.has(opp) || parentJiPalaces.has(opp))) {
      state.totalDelta -= 1.8;
      addFactor(`紫微对宫「${formatZiweiPalaceLabel(opp, isMinor)}」化忌冲照当期宫`, -1.8, 'caution', `对宫化忌直冲本命「${formatZiweiPalaceLabel(activePalace, isMinor)}」，外部拉锯与变动感增强。`);
    } else if (opp && activeLuPalaces.has(opp)) {
      state.totalDelta += 0.8;
      addFactor(`紫微对宫「${formatZiweiPalaceLabel(opp, isMinor)}」化禄照拱`, 0.8, 'positive', `对宫化禄照拱当期宫，外力与机会较易对接。`);
    }
    const triadLuCount = [...triadSet].filter((p) => activeLuPalaces.has(p) || parentLuPalaces.has(p)).length;
    if (triadLuCount >= 2) {
      state.totalDelta += 1.2;
      addFactor(`紫微三方四正会禄权（${triadLuCount}宫）`, 1.2, 'positive', '三方会聚吉化，行动支撑面较广。');
    }
  }
  for (const p of activeLuPalaces) {
    if (activeJiPalaces.has(p) || parentJiPalaces.has(p)) {
      state.totalDelta -= 0.8;
      addFactor(`紫微「${formatZiweiPalaceLabel(p, isMinor)}」禄忌交战`, -0.8, 'caution', '同宫兼见化禄与化忌，易先得后耗、得失并存。');
      break;
    }
  }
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
