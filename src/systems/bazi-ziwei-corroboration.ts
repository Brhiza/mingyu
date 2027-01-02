import { pillarLabels as PILLAR_NAMES, pillarPositions as PILLAR_ORDER } from './bazi/pillar-labels';
import tables from './bazi/data/bazi-ziwei-corroboration-tables.json';
/**
 * @file 八字与紫微斗数跨体系合参互证条件
 * @传统依据 《滴天髓》《紫微斗数全书》《星平会海》：
 * 1. 羊刃与擎羊、陀罗、火星、铃星等煞曜同参（刚烈权柄与制约条件）；
 * 2. 天乙贵人与左辅、右弼、天魁、天钺吉曜同参（外力提携与顺遂条件）。
 */
import { normalizeZiweiPalaceName } from './ziwei/index';
import {
  buildCorroborationConditionsAndJudgment,
  buildCrossSystemBalanceSignals,
  formatBaziZiweiTiming,
  formatCorroborationSection,
  formatCrossSystemBalanceSection,
  type BaziBranchEvidence,
  type BaziPillarKey,
  type CorroborationCondition,
  type CorroborationConditionStatus,
  type CorroborationRelation,
  type CrossSystemBalanceResult,
  type CrossSystemSignalPair,
  type FullBaziPatternInput,
  type FullZiweiPatternInput,
  type ZiweiStarEvidence,
} from './bazi-ziwei-corroboration-format';
import { evaluateBaziZiweiTiming } from './bazi-ziwei-timing';
import type {
  BaziCorroborationInput,
  BaziZiweiCorroborationResult,
  ExtraCorroborationItem,
  GuiRenCorroborationResult,
  ShaYaoCorroborationResult,
  ZiweiCorroborationInput,
  ZiweiCorroborationPalace,
  ZiweiCorroborationScopeLayer,
  ZiweiCorroborationStar,
} from './bazi-ziwei-corroboration-types';

export {
  evaluateBaziZiweiTiming,
  formatBaziZiweiTiming,
  formatCorroborationSection,
  formatCrossSystemBalanceSection,
  type BaziBranchEvidence,
  type BaziCorroborationInput,
  type BaziPillarKey,
  type BaziZiweiCorroborationResult,
  type CorroborationCondition,
  type CorroborationConditionStatus,
  type CorroborationRelation,
  type CrossSystemBalanceResult,
  type CrossSystemSignalPair,
  type GuiRenCorroborationResult,
  type ShaYaoCorroborationResult,
  type ZiweiCorroborationInput,
  type ZiweiCorroborationPalace,
  type ZiweiCorroborationScopeLayer,
  type ZiweiCorroborationStar,
  type ZiweiStarEvidence,
};

const STANDARD_PALACE_NAMES = new Set(tables.STANDARD_PALACE_NAMES);
const SHA_KEY_PALACES = new Set(tables.SHA_KEY_PALACES);
const GUI_KEY_PALACES = new Set(tables.GUI_KEY_PALACES);
const SHA_STAR_SET = new Set(tables.SHA_STAR_SET);
const GUI_STAR_SET = new Set(tables.GUI_STAR_SET);
const SCOPE_LABELS: Record<'decadal' | 'yearly' | 'monthly' | 'daily' | 'hourly' | 'age', string> = tables.SCOPE_LABELS;

export function isStrongDayMasterStatus(status: string): boolean {
  return status === '极强' || status === '身强' || status === '偏强';
}

function matchesKeyPalace(name: string, keys: Set<string>): boolean {
  return keys.has(name) || keys.has(normalizeZiweiPalaceName(name));
}

/** 宫位身份、身宫定位和星曜列表完整，才可把未列星曜解释为未命中。 */
export function hasCompleteZiweiOrigin(ziwei: ZiweiCorroborationInput): boolean {
  const palaces = ziwei.natal?.palaces;
  if (!palaces || palaces.length !== 12) return false;
  const names = palaces.map((palace) => normalizeZiweiPalaceName(palace.name));
  const bodyPalaceCount = palaces.filter((palace) => palace.isBodyPalace).length;
  return (
    new Set(palaces.map((palace) => palace.index)).size === 12 &&
    bodyPalaceCount === 1 &&
    palaces.every(
      (palace) =>
        Number.isInteger(palace.index) &&
        palace.index >= 0 &&
        palace.index < 12 &&
        typeof palace.isBodyPalace === 'boolean' &&
        Array.isArray(palace.majorStars) &&
        Array.isArray(palace.minorStars) &&
        Array.isArray(palace.adjectiveStars),
    ) &&
    new Set(names).size === 12 &&
    names.every((name) => STANDARD_PALACE_NAMES.has(name))
  );
}

function findBaziShenShaEvidence(
  bazi: BaziCorroborationInput,
  rule: BaziBranchEvidence['rule'],
): BaziBranchEvidence[] | undefined {
  const entries = bazi.shensha?.entries;
  if (bazi.isThreePillars || !Array.isArray(entries)) return undefined;
  const hitPillars = new Set(
    entries.filter((entry) => entry.name === rule).map((entry) => entry.position),
  );
  return PILLAR_ORDER.filter((pillar) => hitPillars.has(pillar)).map((pillar) => ({
    rule,
    pillar,
    pillarName: PILLAR_NAMES[pillar],
    branch: bazi.pillars[pillar].zhi,
  }));
}

function palaceRole(palace: ZiweiCorroborationPalace): ZiweiStarEvidence['palaceRole'] {
  if (palace.isBodyPalace) return '身宫';
  if (normalizeZiweiPalaceName(palace.name) === '命') return '命宫';
  return '关键宫';
}

function collectActiveMutagensByStarAndPalace(
  reference?: ZiweiCorroborationInput['reference'],
): Map<string, string[]> {
  const map = new Map<string, string[]>();
  const layers = reference?.layers;
  if (!layers) return map;
  for (const [scopeKey, layer] of Object.entries(layers)) {
    if (!layer?.mutagenPlacements) continue;
    const scopeLabel = scopeKey === 'decadal' && reference?.decadalPeriod?.kind === 'childhood'
      ? '童限'
      : (SCOPE_LABELS[scopeKey as keyof typeof SCOPE_LABELS] ?? layer.name);
    for (const item of layer.mutagenPlacements) {
      const k = `${item.targetIndex}:${item.star}`;
      const list = map.get(k) ?? [];
      list.push(`${scopeLabel}化${item.mutagen}`);
      map.set(k, list);
    }
  }
  return map;
}

function buildZiweiStarEvidence(
  palaces: readonly ZiweiCorroborationPalace[] | undefined,
  keyPalaces: Set<string>,
  starNames: Set<string>,
  scopeMutagens: ReadonlyMap<string, string[]>,
): ZiweiStarEvidence[] {
  return (palaces ?? [])
    .filter((palace) => palace.isBodyPalace || matchesKeyPalace(palace.name, keyPalaces))
    .flatMap((palace) =>
      [...palace.majorStars, ...palace.minorStars, ...palace.adjectiveStars]
        .filter((star) => starNames.has(star.name) && (!star.scope || star.scope === 'origin'))
        .map((star) => {
          const hits = scopeMutagens.get(`${palace.index}:${star.name}`) ?? [];
          const hasScopeJi = hits.some((h) => h.endsWith('化忌'));
          const activeMutagen = hasScopeJi ? '忌' : hits[0]?.slice(-1);
          return {
            name: star.name,
            palaceIndex: palace.index,
            palaceName: palace.name,
            palaceRole: palaceRole(palace),
            kind: star.type || '未记录',
            ...(star.scope ? { scope: star.scope } : {}),
            state: {
              ...(star.brightness ? { brightness: star.brightness } : {}),
              ...(star.mutagen ? { birthMutagen: star.mutagen } : {}),
              ...(activeMutagen ? { activeScopeMutagen: activeMutagen } : {}),
            },
          };
        }),
    );
}

function collectSharedContext(
  bazi: BaziCorroborationInput,
  ziwei: ZiweiCorroborationInput,
  rule: BaziBranchEvidence['rule'],
  keyPalaces: Set<string>,
  starSet: Set<string>,
  scopeMutagens: ReadonlyMap<string, string[]>,
) {
  const baziEvidence = findBaziShenShaEvidence(bazi, rule);
  const baziShenShaAvailable = baziEvidence !== undefined;
  const baziShenShaIssue = bazi.isThreePillars
    ? '出生时辰待补，八字神煞尚未计算'
    : '八字神煞资料未提供';
  const baziPositions = baziEvidence ?? [];
  const palaces = ziwei.natal?.palaces;
  const completeOrigin = hasCompleteZiweiOrigin(ziwei);
  const originIssue = palaces ? '紫微原盘十二宫资料不完整' : '紫微原盘资料缺失';
  const ziweiEvidence = buildZiweiStarEvidence(palaces, keyPalaces, starSet, scopeMutagens);
  const ziweiStars = ziweiEvidence.map((star) => `${star.name}(${star.palaceName})`);
  return {
    baziShenShaAvailable,
    baziShenShaIssue,
    baziPositions,
    hasBaziHit: baziPositions.length > 0,
    hasOriginObject: Boolean(palaces),
    completeOrigin,
    originIssue,
    ziweiEvidence,
    ziweiStars,
  };
}

const corroborationRules = {
  sha: { ...tables.assess.sha, baziRule: tables.assess.sha.baziRule as '羊刃', keyPalaces: SHA_KEY_PALACES, stars: SHA_STAR_SET },
  gui: { ...tables.assess.gui, baziRule: tables.assess.gui.baziRule as '天乙贵人', keyPalaces: GUI_KEY_PALACES, stars: GUI_STAR_SET },
};

function assessCorroboration(
  kind: keyof typeof corroborationRules,
  bazi: BaziCorroborationInput,
  ziwei: ZiweiCorroborationInput,
  scopeMutagens: ReturnType<typeof collectActiveMutagensByStarAndPalace>,
) {
  const rule = corroborationRules[kind];
  const ctx = collectSharedContext(bazi, ziwei, rule.baziRule, rule.keyPalaces, rule.stars, scopeMutagens);
  const strengthStatus = bazi.strength?.status || '未知';
  const strong = isStrongDayMasterStatus(strengthStatus);
  const assessment = buildCorroborationConditionsAndJudgment({
    kind,
    rule,
    ctx,
    ziwei,
    strengthStatus,
    strong,
  });
  return { ctx, strengthStatus, ...assessment };
}

function assessShaYao(
  bazi: BaziCorroborationInput, ziwei: ZiweiCorroborationInput,
  scopeMutagens: ReturnType<typeof collectActiveMutagensByStarAndPalace>,
): ShaYaoCorroborationResult {
  const { ctx, strengthStatus, favorable, ...assessment } = assessCorroboration('sha', bazi, ziwei, scopeMutagens);
  return {
    hasBaziYangRen: ctx.hasBaziHit, baziDayMasterStrength: strengthStatus, ziweiShaStars: ctx.ziweiStars,
    baziYangRenPositions: ctx.baziPositions, ziweiShaEvidence: ctx.ziweiEvidence,
    effectConditions: assessment.effectConditions, isHarmonized: favorable,
    relation: assessment.relation, judgment: assessment.judgment, ziweiCheckStatus: assessment.ziweiCheckStatus,
  };
}

function assessGuiRen(
  bazi: BaziCorroborationInput, ziwei: ZiweiCorroborationInput,
  scopeMutagens: ReturnType<typeof collectActiveMutagensByStarAndPalace>,
): GuiRenCorroborationResult {
  const { ctx, favorable, ...assessment } = assessCorroboration('gui', bazi, ziwei, scopeMutagens);
  return {
    hasBaziTianYi: ctx.hasBaziHit, ziweiGuiStars: ctx.ziweiStars, baziTianYiPositions: ctx.baziPositions,
    ziweiGuiEvidence: ctx.ziweiEvidence, effectConditions: assessment.effectConditions, isDoubleBlessed: favorable,
    relation: assessment.relation, judgment: assessment.judgment, ziweiCheckStatus: assessment.ziweiCheckStatus,
  };
}

/** 评估羊刃与紫微煞曜同参。 */
export function evaluateShaYaoCorroboration(bazi: BaziCorroborationInput, ziwei: ZiweiCorroborationInput) {
  return assessShaYao(bazi, ziwei, collectActiveMutagensByStarAndPalace(ziwei.reference));
}

/** 评估天乙贵人与紫微辅弼魁钺同参。 */
export function evaluateGuiRenCorroboration(bazi: BaziCorroborationInput, ziwei: ZiweiCorroborationInput) {
  return assessGuiRen(bazi, ziwei, collectActiveMutagensByStarAndPalace(ziwei.reference));
}

function hasFullBaziPatternData(bazi: BaziCorroborationInput): bazi is FullBaziPatternInput {
  return Boolean(
    !bazi.isThreePillars &&
      bazi.patternOverview &&
      bazi.ordinaryPattern &&
      bazi.usefulGod &&
      bazi.strength?.status &&
      bazi.strength?.tendencies &&
      PILLAR_ORDER.every(
        (k) =>
          typeof bazi.pillars[k]?.gan === 'string' &&
          typeof bazi.pillars[k]?.tenGod === 'string' &&
          Array.isArray(bazi.pillars[k]?.hiddenStems),
      ),
  );
}

function hasFullZiweiPatternData(ziwei: ZiweiCorroborationInput): ziwei is FullZiweiPatternInput {
  return Boolean(
    hasCompleteZiweiOrigin(ziwei) &&
      Array.isArray(ziwei.natal?.patterns) &&
      ziwei.natal?.palaces?.every((p) => typeof p.earthlyBranch === 'string' && p.earthlyBranch.length > 0),
  );
}

/** 评估八字与紫微双盘在格局、喜忌/四化与强弱动静上的相互印证、互补、冲突与可比性（不重复计入煞曜/贵人底层证据）。 */
export function evaluateCrossSystemBalance(
  bazi: BaziCorroborationInput,
  ziwei: ZiweiCorroborationInput,
  _shaYao?: ShaYaoCorroborationResult,
  _guiRen?: GuiRenCorroborationResult,
): CrossSystemBalanceResult {
  const incomparable: string[] = [];
  const baziReady = hasFullBaziPatternData(bazi);
  const ziweiReady = hasFullZiweiPatternData(ziwei);

  if (!baziReady) {
    incomparable.push(
      bazi.isThreePillars
        ? '八字为三柱缺时辰盘面，无法完整核算四柱格局与双盘平衡'
        : '八字格局、强弱或喜用结构化资料缺项，无法完成双盘格局对比',
    );
  }
  if (!ziweiReady) {
    incomparable.push('紫微原盘十二宫或格局资料不完整，无法完成双盘格局对比');
  }

  const signals = baziReady && ziweiReady
    ? buildCrossSystemBalanceSignals(bazi, ziwei, isStrongDayMasterStatus)
    : { resonances: [], complements: [], tensions: [] };

  return {
    dataStatus: baziReady && ziweiReady ? '双盘格局资料完整' : '部分格局资料缺项',
    ...signals,
    incomparable,
  };
}

function evaluateExtraPairs(
  bazi: BaziCorroborationInput,
  ziwei: ZiweiCorroborationInput,
): ExtraCorroborationItem[] {
  const entries = bazi.shensha?.entries;
  const palaces = ziwei.natal?.palaces;
  if (bazi.isThreePillars || !Array.isArray(entries) || !hasCompleteZiweiOrigin(ziwei) || !palaces) return [];
  const pairs = tables.extraPairs as ReadonlyArray<{
    id: string;
    label: string;
    baziShensha: readonly string[];
    ziweiStars: readonly string[];
    matchMutagen?: string;
  }>;
  return pairs.map((pair) => {
    const baziNames = new Set(pair.baziShensha);
    const zwNames = new Set(pair.ziweiStars);
    const baziBranches = new Set<string>();
    const baziHits: string[] = [];
    for (const entry of entries) {
      if (!baziNames.has(entry.name)) continue;
      const pos = entry.position as BaziPillarKey;
      const branch = bazi.pillars[pos]?.zhi ?? entry.branch ?? '';
      if (branch) baziBranches.add(branch);
      const tag = `${entry.name}@${PILLAR_NAMES[pos]}${branch}`;
      if (!baziHits.includes(tag)) baziHits.push(tag);
    }
    const zwBranches = new Set<string>();
    const ziweiHits: string[] = [];
    for (const p of palaces) {
      for (const s of [...p.majorStars, ...p.minorStars, ...p.adjectiveStars]) {
        const hit = zwNames.has(s.name) || (pair.matchMutagen && s.mutagen === pair.matchMutagen);
        if (!hit) continue;
        if (p.earthlyBranch) zwBranches.add(p.earthlyBranch);
        const tag = `${s.name}${s.mutagen === pair.matchMutagen && pair.matchMutagen ? `化${s.mutagen}` : ''}@${p.name}${p.earthlyBranch ?? ''}`;
        if (!ziweiHits.includes(tag)) ziweiHits.push(tag);
      }
    }
    const overlap = [...baziBranches].filter((b) => zwBranches.has(b));
    const sameBranch = overlap.length > 0;
    const relation: ExtraCorroborationItem['relation'] = sameBranch
      ? '同支共振'
      : baziHits.length && ziweiHits.length
        ? '同象呼应'
        : baziHits.length || ziweiHits.length
          ? '单盘独见'
          : '双盘皆无';
    const summary = sameBranch
      ? `同落${overlap.join('/')}支（八字${baziHits.join('、')} × 紫微${ziweiHits.join('、')}）`
      : relation === '同象呼应'
        ? `八字${baziHits.join('、')}；紫微${ziweiHits.join('、')}`
        : relation === '单盘独见'
          ? `仅见${baziHits.length ? `八字${baziHits.join('、')}` : `紫微${ziweiHits.join('、')}`}`
          : '双盘未见对应星煞';
    return { id: pair.id, label: pair.label, baziHits, ziweiHits, sameBranch, relation, summary };
  }).filter((item) => item.relation !== '双盘皆无');
}

/** 跨体系合参综合互证。 */
export function evaluateBaziZiweiCorroboration(
  bazi: BaziCorroborationInput,
  ziwei: ZiweiCorroborationInput,
  timing?: ReturnType<typeof evaluateBaziZiweiTiming>,
): BaziZiweiCorroborationResult {
  const scopeMutagens = collectActiveMutagensByStarAndPalace(ziwei.reference);
  const shaYao = assessShaYao(bazi, ziwei, scopeMutagens);
  const guiRen = assessGuiRen(bazi, ziwei, scopeMutagens);
  const extraCorroborations = evaluateExtraPairs(bazi, ziwei);
  const crossSystemBalance = evaluateCrossSystemBalance(bazi, ziwei, shaYao, guiRen);
  return {
    shaYao,
    guiRen,
    ...(extraCorroborations.length ? { extraCorroborations } : {}),
    crossSystemBalance,
    ...(timing ? { timing } : {}),
    corroborationPoints: [shaYao.judgment, guiRen.judgment],
    summary: `八字紫微互证：${shaYao.judgment}；${guiRen.judgment}`,
  };
}
