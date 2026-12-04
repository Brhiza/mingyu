import { fillTemplate } from './shared/declarative';
import { pillarLabels as PILLAR_NAMES, pillarPositions as PILLAR_ORDER } from './bazi/pillar-labels';

import tables from './bazi/data/bazi-ziwei-corroboration-tables.json';
import balanceRules from './bazi/data/ziwei-balance-rules.json';
import judgments from './bazi/data/ziwei-corroboration-judgments.json';
import type { calculateBaziIndependentData } from './bazi';
import { buildLocatedBaziDynamicTriggers } from './bazi/fortune';
import { formatBaziDynamicTriggers } from './bazi/dynamic-triggers';
import { buildThreeTierMutagenOverlay } from './ziwei-flying';
import type { ZiweiExactData } from './ziwei';
/**
 * @file 八字与紫微斗数跨体系合参互证条件
 * @传统依据 《滴天髓》《紫微斗数全书》《星平会海》：
 * 1. 羊刃与擎羊、陀罗、火星、铃星等煞曜同参（刚烈权柄与制约条件）；
 * 2. 天乙贵人与左辅、右弼、天魁、天钺吉曜同参（外力提携与顺遂条件）。
 */

import { buildPatternRelations } from './bazi/pattern-relations';
import type { BaziPillar } from './bazi/pillars';
import type { buildDayMasterStrength } from './bazi/strength';
import type { UsefulGodResult } from './bazi/useful-god';
import { analyzeZiweiPatternRelations, type ZiweiPattern, type ZiweiPatternPalace } from './ziwei-patterns';

export type CorroborationConditionStatus = '满足' | '不满足' | '资料不足';

export interface CorroborationCondition {
  /** 条件稳定键，便于下游按条件过滤或追踪。 */
  key: string;
  status: CorroborationConditionStatus;
  detail: string;
}

export type BaziPillarKey = 'year' | 'month' | 'day' | 'hour';

export interface BaziBranchEvidence {
  rule: '羊刃' | '天乙贵人';
  pillar: BaziPillarKey;
  pillarName: string;
  branch: string;
}

export interface ZiweiStarEvidence {
  name: string;
  palaceIndex: number;
  palaceName: string;
  palaceRole: '命宫' | '身宫' | '关键宫';
  kind: string;
  scope?: string;
  state: {
    brightness?: string;
    birthMutagen?: string;
    horoscopeMutagen?: string;
    activeScopeMutagen?: string;
  };
}

export type CorroborationRelation =
  | 'corroborate'
  | 'complement'
  | 'conflict'
  | 'incomparable'
  | 'none';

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

export interface CrossSystemSignalPair {
  topic: string;
  baziSignal: string;
  ziweiSignal: string;
  condition: string;
}

export interface CrossSystemBalanceResult {
  dataStatus: '双盘格局资料完整' | '部分格局资料缺项';
  resonances: CrossSystemSignalPair[];
  complements: CrossSystemSignalPair[];
  tensions: CrossSystemSignalPair[];
  incomparable: string[];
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
    layers?: Partial<Record<'decadal' | 'yearly' | 'monthly' | 'daily' | 'hourly' | 'age', ZiweiCorroborationScopeLayer>>;
  } | null;
}



const STANDARD_PALACE_NAMES = new Set(tables.STANDARD_PALACE_NAMES);

const SHA_KEY_PALACES = new Set(tables.SHA_KEY_PALACES);
const GUI_KEY_PALACES = new Set(tables.GUI_KEY_PALACES);
const SHA_STAR_SET = new Set(tables.SHA_STAR_SET);
const GUI_STAR_SET = new Set(tables.GUI_STAR_SET);
const AUXILIARY_STARS_WITHOUT_DEFAULT_BRIGHTNESS = new Set(tables.AUXILIARY_STARS_WITHOUT_DEFAULT_BRIGHTNESS);

const SCOPE_LABELS: Record<'decadal' | 'yearly' | 'monthly' | 'daily' | 'hourly' | 'age', string> = tables.SCOPE_LABELS;

export function isStrongDayMasterStatus(status: string): boolean {
  return status === '极强' || status === '身强' || status === '偏强';
}

function stripPalaceSuffix(name: string): string {
  return name.length > 2 && name.endsWith('宫') ? name.slice(0, -1) : name;
}

function matchesKeyPalace(name: string, keys: Set<string>): boolean {
  return keys.has(name) || keys.has(stripPalaceSuffix(name)) || keys.has(normalizeOriginPalaceName(name));
}

function normalizeOriginPalaceName(name: string): string {
  const bareName = name.endsWith('宫') ? name.slice(0, -1) : name;
  return bareName === '仆役' ? '交友' : bareName;
}

/** 宫位身份、身宫定位和星曜列表完整，才可把未列星曜解释为未命中。 */
export function hasCompleteZiweiOrigin(ziwei: ZiweiCorroborationInput): boolean {
  const palaces = ziwei.natal?.palaces;
  if (!palaces || palaces.length !== 12) return false;
  const names = palaces.map((palace) => normalizeOriginPalaceName(palace.name));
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
  if (palace.name === '命宫' || stripPalaceSuffix(palace.name) === '命') return '命宫';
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
    const scopeLabel = SCOPE_LABELS[scopeKey as keyof typeof SCOPE_LABELS] ?? layer.name;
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

function formatBaziEvidence(evidence: BaziBranchEvidence[]): string {
  return evidence.length
    ? evidence.map((item) => `${item.pillarName}${item.branch}`).join('、')
    : '未命中四柱地支';
}

function getStarMutagenLabels(star: ZiweiStarEvidence): string[] {
  return [
    star.state.birthMutagen ? `生年化${star.state.birthMutagen}` : '',
    star.state.horoscopeMutagen ? `流曜化${star.state.horoscopeMutagen}` : '',
    star.state.activeScopeMutagen ? `运限化${star.state.activeScopeMutagen}` : '',
  ].filter(Boolean);
}

function formatZiweiEvidence(evidence: ZiweiStarEvidence[]): string {
  return evidence.length
    ? evidence
        .map((star) => {
          const state = [star.state.brightness, ...getStarMutagenLabels(star)].filter(Boolean);
          return `${star.name}入${star.palaceName}${state.length ? `（${state.join('、')}）` : ''}`;
        })
        .join('、')
    : '关键宫未记录目标星曜';
}

function isConstrainedZiweiStar(star: ZiweiStarEvidence): boolean {
  return (
    star.state.brightness === '陷' ||
    [star.state.birthMutagen, star.state.horoscopeMutagen, star.state.activeScopeMutagen].includes('忌')
  );
}

function condition(key: string, status: CorroborationConditionStatus, template: keyof typeof tables.conditions,
  values?: Record<string, string | number>): CorroborationCondition {
  const copy = tables.conditions[template];
  return { key, status, detail: values ? fillTemplate(copy, values) : copy };
}

function buildStarStateCondition(key: string, evidence: ZiweiStarEvidence[], label: string,
  hasOrigin: boolean, constrained: ZiweiStarEvidence[]): CorroborationCondition {
  if (!hasOrigin) return condition(key, '资料不足', 'missingStarState', { label });
  if (!evidence.length) return condition(key, '不满足', 'absentStar', { label });
  if (constrained.length) return condition(key, '不满足', 'constrainedStar', { stars: formatZiweiEvidence(constrained) });
  const stateful = evidence.filter((star) => star.state.brightness || AUXILIARY_STARS_WITHOUT_DEFAULT_BRIGHTNESS.has(star.name)).length;
  return stateful === evidence.length
    ? condition(key, '满足', 'supportedStar', { stars: formatZiweiEvidence(evidence) })
    : condition(key, '资料不足', 'unknownStarState', { label, stateful, total: evidence.length });
}

function buildOriginCondition(complete: boolean, present: boolean): CorroborationCondition {
  return complete ? condition('ziwei.origin', '满足', 'completeOrigin')
    : condition('ziwei.origin', '资料不足', 'missingOrigin', { origin: present ? '不完整' : '缺失' });
}

function buildTimingCondition(ziwei: ZiweiCorroborationInput, evidence: ZiweiStarEvidence[], hasOrigin: boolean): CorroborationCondition {
  const key = 'timing.period';
  if (!hasOrigin) return condition(key, '资料不足', 'missingTimingOrigin');
  const reference = ziwei.reference;
  const layers = Object.entries(reference?.layers ?? {}).filter(([, layer]) => Boolean(layer));
  if (!reference || !layers.length) return condition(key, '资料不足', 'missingTimingLayer');

  const originIndexes = new Set((ziwei.natal?.palaces ?? []).map(({ index }) => index));
  const dateLabel = reference.localDateTime.slice(0, 10);
  const scopes: string[] = [], hits: string[] = [];
  let allLocated = true;
  let positive = false;
  let adverse = false;
  for (const [scope, layer] of layers) {
    const label = `${SCOPE_LABELS[scope as keyof typeof SCOPE_LABELS] ?? layer.name}（${dateLabel}）`;
    scopes.push(label);
    const located = typeof layer.index === 'number' && originIndexes.has(layer.index);
    allLocated &&= located;
    if (located) for (const star of evidence) {
      if (star.palaceIndex !== layer.index) continue;
      positive = true;
      hits.push(`${label}定位${star.palaceName}，本命${star.name}同宫`);
    }
    for (const item of layer.mutagenPlacements ?? []) {
      if (!Number.isInteger(item.targetIndex)
          || !evidence.some((star) => star.name === item.star && star.palaceIndex === item.targetIndex)) continue;
      adverse ||= item.mutagen === '忌';
      positive ||= item.mutagen !== '忌';
      hits.push(`${label}${item.star}化${item.mutagen}入${item.natalPalace ?? `第${item.targetIndex + 1}宫`}`);
    }
  }
  if (adverse && !positive) return condition(key, '不满足', 'adverseTiming', { hits: hits.join('；') });
  if (hits.length) return condition(key, '满足', 'hitTiming', {
    hits: hits.join('；'), partial: allLocated ? '' : tables.conditions.partialTiming,
  });
  return allLocated ? condition(key, '不满足', 'absentTiming', { scopes: scopes.join('、') })
    : condition(key, '资料不足', 'unknownTiming');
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
  const constrained = ctx.ziweiEvidence.filter(isConstrainedZiweiStar);
  const ziweiHit = ctx.ziweiEvidence.length > 0;
  const favorable = ctx.completeOrigin && ctx.hasBaziHit && ziweiHit && !constrained.length && (kind === 'gui' || strong);
  const baziEvidence = formatBaziEvidence(ctx.baziPositions);
  const ziweiEvidence = formatZiweiEvidence(ctx.ziweiEvidence);

  const effectConditions: CorroborationCondition[] = [{
    key: rule.baziKey,
    status: !ctx.baziShenShaAvailable ? '资料不足' : ctx.hasBaziHit ? '满足' : '不满足',
    detail: !ctx.baziShenShaAvailable ? `${ctx.baziShenShaIssue}，无法按当前口径核验${rule.baziRule}。`
      : ctx.hasBaziHit ? `按当前八字神煞口径，${rule.baziRule}命中${baziEvidence}。` : `按当前八字神煞口径，四柱未记录${rule.baziRule}。`,
  }];
  if (kind === 'sha') effectConditions.push({
    key: 'bazi.day-master-strength',
    status: strengthStatus === '未知' ? '资料不足' : strong ? '满足' : '不满足',
    detail: `八字日主强弱状态为${strengthStatus}；权柄相济线索需要可核验的身强状态。`,
  });
  effectConditions.push(
    buildOriginCondition(ctx.completeOrigin, ctx.hasOriginObject),
    {
      key: `ziwei.${kind}-star-position`,
      status: !ctx.completeOrigin ? '资料不足' : ziweiHit ? '满足' : '不满足',
      detail: !ctx.completeOrigin ? `${ctx.originIssue}，无法完整核验关键宫${rule.starLabel}。`
        : ziweiHit ? `紫微关键宫记录${ziweiEvidence}。` : `紫微关键宫未记录${rule.absentStars}。`,
    },
    buildStarStateCondition(`ziwei.${kind}-star-state`, ctx.ziweiEvidence, `紫微${rule.starLabel}`, ctx.completeOrigin, constrained),
    buildTimingCondition(ziwei, ctx.ziweiEvidence, ctx.completeOrigin),
  );

  const prose = judgments[kind];
  const { baziShenShaAvailable, completeOrigin, hasBaziHit } = ctx;
  const relation: CorroborationRelation = !baziShenShaAvailable || !completeOrigin ? 'incomparable'
    : hasBaziHit && ziweiHit ? favorable ? 'corroborate' : 'conflict'
    : hasBaziHit || ziweiHit ? 'complement' : 'none';
  const template = !baziShenShaAvailable
    ? !completeOrigin ? prose.missingBoth : ziweiHit ? prose.missingBaziWithZiweiHit : prose.missingBaziWithoutZiweiHit
    : !completeOrigin ? hasBaziHit ? prose.missingZiweiWithBaziHit : prose.missingZiweiWithoutBaziHit
    : relation === 'corroborate' ? prose.corroborate
    : relation === 'conflict' ? kind === 'gui' ? judgments.gui.constrained
      : !constrained.length ? judgments.sha.weakMaster
      : strong ? judgments.sha.constrainedWithStrongMaster : judgments.sha.constrainedWithWeakMaster
    : hasBaziHit ? prose.baziOnly : ziweiHit ? prose.ziweiOnly : prose.none;

  const tokens: Record<string, string> = {
    originIssue: ctx.originIssue, baziShenShaIssue: ctx.baziShenShaIssue,
    baziEvidence, ziweiEvidence, strengthStatus,
    constrainedEvidence: formatZiweiEvidence(constrained),
    conditions: effectConditions.slice(-2).map((condition) => condition.detail).join('；'),
  };
  const judgment = fillTemplate(template, tokens);
  return { ctx, strengthStatus, effectConditions, favorable, relation, judgment,
    ziweiCheckStatus: ctx.completeOrigin ? 'checked' as const : 'origin-missing' as const };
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

const KEY_MUTAGEN_PALACES = new Set(tables.KEY_MUTAGEN_PALACES);

function hasFullBaziPatternData(bazi: BaziCorroborationInput): bazi is BaziCorroborationInput & {
  pillars: Record<BaziPillarKey, BaziPillar>;
  strength: ReturnType<typeof buildDayMasterStrength>;
  patternOverview: { pattern: string; source: string };
  ordinaryPattern: { candidate: string };
  usefulGod: UsefulGodResult;
} {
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

function hasFullZiweiPatternData(ziwei: ZiweiCorroborationInput): ziwei is ZiweiCorroborationInput & {
  natal: {
    palaces: readonly ZiweiPatternPalace[];
    patterns: readonly ZiweiPattern[];
  };
} {
  return Boolean(
    hasCompleteZiweiOrigin(ziwei) &&
      Array.isArray(ziwei.natal?.patterns) &&
      ziwei.natal?.palaces?.every((p) => typeof p.earthlyBranch === 'string' && p.earthlyBranch.length > 0),
  );
}

type BalanceRule = keyof typeof balanceRules;
function signal(rule: BalanceRule, baziSignal: string, ziweiSignal: string, detail?: string): CrossSystemSignalPair {
  const { topic, condition } = balanceRules[rule] as { topic: string; condition?: string };
  return { topic, baziSignal, ziweiSignal, condition: detail ?? condition! };
}

/** 评估八字与紫微双盘在格局、喜忌/四化与强弱动静上的相互印证、互补、冲突与可比性（不重复计入煞曜/贵人底层证据）。 */
export function evaluateCrossSystemBalance(
  bazi: BaziCorroborationInput,
  ziwei: ZiweiCorroborationInput,
  _shaYao?: ShaYaoCorroborationResult,
  _guiRen?: GuiRenCorroborationResult
): CrossSystemBalanceResult {
  const resonances: CrossSystemSignalPair[] = [];
  const complements: CrossSystemSignalPair[] = [];
  const tensions: CrossSystemSignalPair[] = [];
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

  if (baziReady && ziweiReady) {
    const bzRel = buildPatternRelations({
      pillars: bazi.pillars,
      strength: bazi.strength,
      patternOverview: bazi.patternOverview,
      ordinaryPattern: bazi.ordinaryPattern,
      usefulGod: bazi.usefulGod,
    });
    const zwRel = analyzeZiweiPatternRelations(ziwei.natal.palaces, ziwei.natal.patterns);
    const zwAuspicious = ziwei.natal.patterns.filter((p) => p.kind === 'auspicious');
    const zwInauspicious = ziwei.natal.patterns.filter((p) => p.kind === 'inauspicious');

    const bzUnrescued = bzRel.conflictChains.filter((c) => c.rescueStatus !== '原局明透已救');
    const bzHasSynergy = bzRel.synergies.length > 0;
    const bzClean = bzUnrescued.length === 0;
    const zwHasSynergy = zwRel.synergies.length > 0 || (zwAuspicious.length > 0 && zwRel.damagedAuspicious.length === 0);
    const zwUnrescued = zwRel.inauspiciousRescues.filter((r) => r.status === '原局无明救');
    const zwHasDamage = zwRel.damagedAuspicious.length > 0 || zwUnrescued.length > 0;

    const { primaryPattern } = bzRel;
    const synergyNames = bzRel.synergies.slice(0, 2).map(({ name }) => name).join('、');
    const auspiciousNames = zwAuspicious.slice(0, 2).map(({ name }) => name).join('、');
    const baziConflicts = bzUnrescued.slice(0, 2).map(({ conflict, rescueStatus }) => `${conflict}（${rescueStatus}）`);
    const ziweiDamage = (resonant: boolean) => [
      ...zwRel.damagedAuspicious.slice(0, 1).map(({ patternName, breakers }) =>
        `${patternName}${resonant ? '成中有破' : '受破'}（${breakers.slice(0, 2).join('、')}）`),
      ...zwUnrescued.slice(0, 1).map(({ targetName }) => `${targetName}${resonant ? '原局无明救' : '无明救'}`),
    ].join('；');
    const ziweiSynergy = zwRel.synergies[0] ?? `吉格${auspiciousNames}未受破`;
    const patternResonance = bzClean && zwHasSynergy && !zwHasDamage;
    const damageResonance = !bzClean && zwHasDamage;
    if (patternResonance) {
      resonances.push(signal('pure', bzHasSynergy ? `${primaryPattern}兼见${synergyNames}` : `${primaryPattern}清纯无破格病灶`,
        zwRel.synergies[0] ?? `命中吉格${auspiciousNames}且未见煞忌破格`));
    } else if (damageResonance) {
      resonances.push(signal('unrescued', baziConflicts.join('；'), ziweiDamage(true),
        `双盘均显原局结构阻力：八字须待岁运补「${bzUnrescued[0].remedyNeeded}」，紫微须待大限流年逢禄权科或辅弼救应`));
    } else if (bzClean && zwHasDamage) {
      tensions.push(signal('ziweiDamaged',
        bzHasSynergy ? `${primaryPattern}兼${bzRel.synergies[0].name}` : `${primaryPattern}未见明显破格病灶`, ziweiDamage(false)));
    } else if (!bzClean && zwHasSynergy && !zwHasDamage) {
      const topic = bzHasSynergy ? '格局成败张力（八字协同与病灶并存 vs 紫微成格）' : '格局成败张力（八字带病 vs 紫微成格）';
      tensions.push({
        topic, baziSignal: `${bzHasSynergy ? `兼见${bzRel.synergies[0].name}但` : ''}${baziConflicts.join('；')}`,
        ziweiSignal: ziweiSynergy,
        condition: `紫微星曜架构具备成格条件，但八字原局病灶须待行运见「${bzUnrescued[0].remedyNeeded}」方能与紫微吉格同频落地`,
      });
    }

    // 2. 生年四化落宫与八字喜忌/病药的交叉共振或张力（区分落陷/同宫化忌的伪纯吉化禄）
    const cleanKeyLu: string[] = [];
    const constrainedKeyLu: string[] = [];
    const keyJi: string[] = [];
    for (const palace of ziwei.natal.palaces) {
      const norm = normalizeOriginPalaceName(palace.name);
      if (!KEY_MUTAGEN_PALACES.has(norm) && !palace.isBodyPalace) continue;
      const palaceStars = [...palace.majorStars, ...palace.minorStars];
      const hasSamePalaceJi = palaceStars.some((s) => s.mutagen === '忌');
      for (const star of palaceStars) {
        if (star.mutagen === '禄') {
          const label = `${palace.name}${palace.isBodyPalace ? '(身)' : ''}${star.name}化禄`;
          if (star.brightness === '陷' || hasSamePalaceJi) constrainedKeyLu.push(`${label}（陷或同宫忌）`);
          else cleanKeyLu.push(label);
        }
        if (star.mutagen === '忌') keyJi.push(`${palace.name}${palace.isBodyPalace ? '(身)' : ''}${star.name}化忌`);
      }
    }
    const { incrementStatus, useful, favorableWuxing } = bazi.usefulGod;
    const favorable = favorableWuxing.join('、');
    const usefulStable = `（喜${favorable || '中和'}），原局无未救破格`;
    const cleanLuSignal = `关键宫见生年化禄：${cleanKeyLu.join('、')}`;
    if (keyJi.length && !bzClean && !damageResonance) {
      resonances.push(signal('jiAndBaziDamage', baziConflicts.join('；'), `关键宫生年化忌：${keyJi.join('、')}`));
    } else if (keyJi.length && bzClean && incrementStatus !== '部分判定') {
      tensions.push(signal('jiAndStableBazi', `用神裁定主用${useful}${usefulStable}`, `关键宫见生年化忌：${keyJi.join('、')}`));
    }
    if (constrainedKeyLu.length) {
      tensions.push(signal('constrainedLu', `用神主用${useful}`, `关键宫见受制约化禄：${constrainedKeyLu.join('、')}`));
    }
    if (cleanKeyLu.length && !bzClean) {
      tensions.push(signal('luAndBaziDamage', baziConflicts[0], cleanLuSignal));
    }

    // 3. 动静强弱张力（八字强弱 vs 紫微命宫空宫/落陷/杀破狼）
    const soulPalace = ziwei.natal.palaces.find((p) => normalizeOriginPalaceName(p.name) === '命');
    const soulEmpty = Boolean(soulPalace && soulPalace.majorStars.length === 0);
    const soulFallen = Boolean(soulPalace?.majorStars.some((s) => s.brightness === '陷'));
    const hasShaPoLang = zwRel.synergies.some((s) => s.includes('杀破狼')) || zwInauspicious.some((p) => p.name.includes('杀破狼'));
    const bzStrong = isStrongDayMasterStatus(bazi.strength.status);
    const bzWeak = bazi.strength.status === '身弱' || bazi.strength.status === '偏弱' || bazi.strength.status === '极弱';
    const isSpecialFollowPattern = ['从财格', '从杀格', '从儿格', '从势格'].includes(bazi.patternOverview.pattern);

    if (bzStrong && (soulEmpty || soulFallen)) {
      tensions.push(signal('strongAndEmpty', `日主${bazi.strength.status}，具备主动承压与向外发力条件`,
        soulEmpty ? '命宫无主星（须借对宫迁移主星发挥）' : '命宫主星见落陷'));
    } else if (bzWeak && !isSpecialFollowPattern && hasShaPoLang) {
      const favorableText = favorable || '调衡五行';
      tensions.push(signal('weakAndDynamic', `日主${bazi.strength.status}，原局承压带宽有限（喜${favorableText}）`,
        '命宫三方成杀破狼变动架构', `紫微变动冲劲强，推进变革须以八字岁运见喜用（${favorableText}）生扶承接为前提`));
    }

    if (cleanKeyLu.length && bzClean && !keyJi.length && incrementStatus !== '部分判定') {
      complements.push(signal('stableAndLu', `用神主用${useful}${usefulStable}`, cleanLuSignal));
    }
    if (bzHasSynergy && !zwHasSynergy && !zwHasDamage) {
      complements.push(signal('baziSynergy', `${primaryPattern}兼见${synergyNames}`, '紫微未触特殊大格亦无明显破格煞忌'));
    } else if (zwHasSynergy && !zwHasDamage && !bzHasSynergy && bzClean && !patternResonance) {
      complements.push(signal('ziweiSynergy', `${primaryPattern}无明显病灶亦无叠加强协同`, ziweiSynergy));
    }
  }

  return {
    dataStatus: baziReady && ziweiReady ? '双盘格局资料完整' : '部分格局资料缺项',
    resonances,
    complements,
    tensions,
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
  const condition = (element: string) => favorableWuxing.includes(element) ? '喜' : unfavorableWuxing.includes(element) ? '忌' : '中性';
  const active = ([['大运', located.cycle?.pillar], ['流年', located.year]] as const).flatMap(([layer, pillar]) =>
    pillar ? [{ layer, ganzhi: pillar.ganZhi, stem: condition(pillar.stemElement), branch: condition(pillar.branchElement) }] : []);
  const triggers = buildLocatedBaziDynamicTriggers(chart, located);
  const triggerText = formatBaziDynamicTriggers(triggers, 1);
  const overlay = buildThreeTierMutagenOverlay(ziwei.natal.palaces,
    reference.layers.decadal.mutagenPlacements, reference.layers.yearly.mutagenPlacements)
    .filter((item) => item.kind === 'multi-lu' || item.kind === 'multi-ji');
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
    timestamp: located.timestamp, active, triggerText, comparisons,
    boundary: tables.timingBoundary,
  };
}

export function formatBaziZiweiTiming(timing: NonNullable<ReturnType<typeof evaluateBaziZiweiTiming>>) {
  return [
    '同瞬岁运' + new Date(timing.timestamp).toISOString() + '：' + timing.active.map((item) =>
      item.layer + item.ganzhi + '（干' + item.stem + '、支' + item.branch + '）').join('、'),
    timing.triggerText,
    ...timing.comparisons.map((item) => item.label + '·' + item.relation + '：' + item.detail),
    timing.boundary,
  ].filter(Boolean).join('\n');
}

/** 跨体系合参综合互证。 */
export function evaluateBaziZiweiCorroboration(
  bazi: BaziCorroborationInput,
  ziwei: ZiweiCorroborationInput,
  timing?: ReturnType<typeof evaluateBaziZiweiTiming>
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

/** 格式化为精简的跨盘互证提示段落。 */
export function formatCorroborationSection(result: BaziZiweiCorroborationResult): string {
  return [
    `煞曜同参（羊刃/擎羊陀罗火铃）：${result.shaYao.judgment}`,
    `贵人同参（天乙贵人/辅弼魁钺）：${result.guiRen.judgment}`,
    ...(result.timing ? [formatBaziZiweiTiming(result.timing)] : []),
  ].join('\n');
}

/** 格式化为结构化的【跨体系同向共振与分歧制衡】段落（明确区分相互印证、互补、冲突与因输入不足无法比较）。 */
export function formatCrossSystemBalanceSection(result: BaziZiweiCorroborationResult): string {
  const bal = result.crossSystemBalance;
  if (bal.incomparable.length > 0) {
    return [
      `资料状态：${bal.dataStatus}`,
      `- ［因输入不足无法比较］${bal.incomparable.join('；')}。请补齐对应资料后再作双盘格局比较，严禁以缺项盘面强行认定一致或无张力。`,
    ].join('\n');
  }
  const lines = (Object.keys(tables.balanceGroups) as (keyof typeof tables.balanceGroups)[]).flatMap((key) => {
    const { label, basis, empty } = tables.balanceGroups[key];
    const items = bal[key];
    return items.length ? items.map(({ topic, baziSignal, ziweiSignal, condition }) =>
      `- ［${label}·${topic}］八字：${baziSignal}｜紫微：${ziweiSignal}｜${basis}：${condition}。`)
      : empty ? [`- ［${label}］${empty}`] : [];
  });
  return [`资料状态：${bal.dataStatus}`, ...lines].join('\n');
}
