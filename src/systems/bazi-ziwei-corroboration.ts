import { pillarLabels as PILLAR_NAMES, pillarPositions as PILLAR_ORDER } from './bazi/pillar-labels';
import tables from './bazi/data/bazi-ziwei-corroboration-tables.json';
import type { calculateBaziIndependentData } from './bazi';
import { buildLocatedBaziDynamicTriggers } from './bazi/fortune';
import { formatBaziDynamicTriggers } from './bazi/dynamic-triggers';
import { buildThreeTierMutagenOverlay } from './ziwei-flying';
import type { ZiweiExactData } from './ziwei';
import { normalizeZiweiPalaceName } from './ziwei/index';
/**
 * @file 八字与紫微斗数跨体系合参互证条件
 * @传统依据 《滴天髓》《紫微斗数全书》《星平会海》：
 * 1. 羊刃与擎羊、陀罗、火星、铃星等煞曜同参（刚烈权柄与制约条件）；
 * 2. 天乙贵人与左辅、右弼、天魁、天钺吉曜同参（外力提携与顺遂条件）。
 */
import type { buildPatternEvidence } from './bazi/pattern-evidence';
import type { BaziPillar } from './bazi/pillars';
import type { buildDayMasterStrength } from './bazi/strength';
import type { UsefulGodResult } from './bazi/useful-god';
import type { ZiweiPattern, ZiweiPatternPalace } from './ziwei-patterns';
import {
  buildCorroborationConditionsAndJudgment,
  buildCrossSystemBalanceSignals,
  type BaziBranchEvidence,
  type BaziPillarKey,
  type CorroborationCondition,
  type CorroborationRelation,
  type CrossSystemBalanceResult,
  type FullBaziPatternInput,
  type FullZiweiPatternInput,
  type ZiweiStarEvidence,
} from './bazi-ziwei-corroboration-format';

export {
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
  type ZiweiStarEvidence,
} from './bazi-ziwei-corroboration-format';

export interface ShaYaoCorroborationResult {
  hasBaziYangRen: boolean;
  baziDayMasterStrength: string;
  ziweiShaStars: string[];
  baziYangRenPositions: BaziBranchEvidence[];
  ziweiShaEvidence: ZiweiStarEvidence[];
  effectConditions: CorroborationCondition[];
  isHarmonized: boolean;
  relation: CorroborationRelation;
  judgment: string;
  ziweiCheckStatus: 'checked' | 'origin-missing';
}

export interface GuiRenCorroborationResult {
  hasBaziTianYi: boolean;
  ziweiGuiStars: string[];
  baziTianYiPositions: BaziBranchEvidence[];
  ziweiGuiEvidence: ZiweiStarEvidence[];
  effectConditions: CorroborationCondition[];
  isDoubleBlessed: boolean;
  relation: CorroborationRelation;
  judgment: string;
  ziweiCheckStatus: 'checked' | 'origin-missing';
}

export interface BaziZiweiCorroborationResult {
  shaYao: ShaYaoCorroborationResult;
  guiRen: GuiRenCorroborationResult;
  crossSystemBalance: CrossSystemBalanceResult;
  timing?: ReturnType<typeof evaluateBaziZiweiTiming>;
  corroborationPoints: string[];
  summary: string;
}

export interface BaziCorroborationInput {
  pillars: Record<BaziPillarKey, { zhi: string } & Partial<BaziPillar>>;
  shensha?: {
    entries?: ReadonlyArray<{ name: string; position: BaziPillarKey; branch?: string }>;
  } | null;
  strength?: ({
    status?: string;
  } & Partial<ReturnType<typeof buildDayMasterStrength>>) | null;
  patternOverview?: { pattern: string; source: string } | null;
  ordinaryPattern?: { candidate: string } | null;
  patternEvidence?: { decision?: Pick<NonNullable<ReturnType<typeof buildPatternEvidence>['decision']>, 'status' | 'reason'> | null } | null;
  usefulGod?: UsefulGodResult | null;
  isThreePillars?: boolean;
}

export interface ZiweiCorroborationStar {
  name: string;
  type: string;
  scope?: string;
  brightness?: string;
  mutagen?: string;
}

export interface ZiweiCorroborationPalace {
  index: number;
  name: string;
  earthlyBranch?: string;
  isBodyPalace: boolean;
  majorStars: readonly ZiweiCorroborationStar[];
  minorStars: readonly ZiweiCorroborationStar[];
  adjectiveStars: readonly ZiweiCorroborationStar[];
}

export interface ZiweiCorroborationScopeLayer {
  index: number;
  name: string;
  mutagenPlacements?: readonly {
    mutagen: string;
    star: string;
    targetIndex: number;
    natalPalace?: string;
  }[];
}

export interface ZiweiCorroborationInput {
  natal?: {
    palaces?: readonly ZiweiCorroborationPalace[];
    patterns?: readonly ZiweiPattern[];
  } | null;
  reference?: {
    localDateTime: string;
    utcTimestamp?: number;
    decadalPeriod?: { kind: 'childhood' | 'decadal'; range: [number, number] };
    layers?: Partial<Record<'decadal' | 'yearly' | 'monthly' | 'daily' | 'hourly' | 'age', ZiweiCorroborationScopeLayer>>;
  } | null;
}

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

type BaziData = Awaited<ReturnType<typeof calculateBaziIndependentData>>;

export function evaluateBaziZiweiTiming(
  bazi: Pick<BaziData, 'chart' | 'located'>,
  ziwei: Pick<ZiweiExactData, 'natal' | 'reference'>,
) {
  const { chart, located } = bazi;
  const reference = ziwei.reference;
  if (!chart || !located || reference?.utcTimestamp !== located.timestamp) return undefined;
  const { favorableWuxing, unfavorableWuxing } = chart.usefulGod;
  const condition = (element: string) => (favorableWuxing.includes(element) ? '喜' : unfavorableWuxing.includes(element) ? '忌' : '中性');
  const active = ([['大运', located.cycle?.pillar], ['流年', located.year]] as const).flatMap(([layer, pillar]) =>
    pillar ? [{ layer, ganzhi: pillar.ganZhi, stem: condition(pillar.stemElement), branch: condition(pillar.branchElement) }] : []);
  const triggers = buildLocatedBaziDynamicTriggers(chart, located);
  const triggerText = formatBaziDynamicTriggers(triggers, 1);
  const decadalTierLabel = reference.decadalPeriod.kind === 'childhood' ? '童限' : '大限';
  const overlay = buildThreeTierMutagenOverlay(
    ziwei.natal.palaces,
    reference.layers.decadal.mutagenPlacements,
    reference.layers.yearly.mutagenPlacements,
    decadalTierLabel,
  ).filter((item) => item.kind === 'multi-lu' || item.kind === 'multi-ji');
  const hasFavorable = active.some((layer) => layer.stem === '喜' || layer.branch === '喜');
  const hasAdverse = active.some((layer) => layer.stem === '忌' || layer.branch === '忌')
    || triggers.pillarPairs.some((item) => item.layer !== 'month' && item.fanyin);
  const comparisons = overlay.map((item) => {
    const isLu = item.kind === 'multi-lu';
    const matches = isLu ? hasFavorable : hasAdverse;
    const diverges = isLu ? hasAdverse : hasFavorable;
    const relation = matches && diverges ? '喜忌并见' : matches ? '同向' : diverges ? '有张力' : '互补';
    return { ...item, relation };
  });
  return {
    timestamp: located.timestamp,
    active,
    triggerText,
    comparisons,
    boundary: tables.timingBoundary,
  };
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
  const crossSystemBalance = evaluateCrossSystemBalance(bazi, ziwei, shaYao, guiRen);
  return {
    shaYao,
    guiRen,
    crossSystemBalance,
    ...(timing ? { timing } : {}),
    corroborationPoints: [shaYao.judgment, guiRen.judgment],
    summary: `八字紫微互证：${shaYao.judgment}；${guiRen.judgment}`,
  };
}
