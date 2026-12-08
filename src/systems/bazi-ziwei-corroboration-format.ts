import { fillTemplate } from './shared/declarative';
import { formatPromptInstant } from './shared/fixed-offset-time';
import tables from './bazi/data/bazi-ziwei-corroboration-tables.json';
import balanceRules from './bazi/data/ziwei-balance-rules.json';
import judgments from './bazi/data/ziwei-corroboration-judgments.json';
import { buildPatternRelations } from './bazi/pattern-relations';
import type { BaziPillar } from './bazi/pillars';
import type { buildDayMasterStrength } from './bazi/strength';
import type { UsefulGodResult } from './bazi/useful-god';
import { normalizeZiweiPalaceName } from './ziwei/index';
import { analyzeZiweiPatternRelations, type ZiweiPattern, type ZiweiPatternPalace } from './ziwei-patterns';
import type {
  BaziCorroborationInput,
  BaziZiweiCorroborationResult,
  ZiweiCorroborationInput,
  evaluateBaziZiweiTiming,
} from './bazi-ziwei-corroboration';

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

const AUXILIARY_STARS_WITHOUT_DEFAULT_BRIGHTNESS = new Set(tables.AUXILIARY_STARS_WITHOUT_DEFAULT_BRIGHTNESS);
const KEY_MUTAGEN_PALACES = new Set(tables.KEY_MUTAGEN_PALACES);
const SCOPE_LABELS: Record<'decadal' | 'yearly' | 'monthly' | 'daily' | 'hourly' | 'age', string> = tables.SCOPE_LABELS;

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

export function isConstrainedZiweiStar(star: ZiweiStarEvidence): boolean {
  return (
    star.state.brightness === '陷' ||
    [star.state.birthMutagen, star.state.horoscopeMutagen, star.state.activeScopeMutagen].includes('忌')
  );
}

function condition(
  key: string,
  status: CorroborationConditionStatus,
  template: keyof typeof tables.conditions,
  values?: Record<string, string | number>,
): CorroborationCondition {
  const copy = tables.conditions[template];
  return { key, status, detail: values ? fillTemplate(copy, values) : copy };
}

function buildStarStateCondition(
  key: string,
  evidence: ZiweiStarEvidence[],
  label: string,
  hasOrigin: boolean,
  constrained: ZiweiStarEvidence[],
): CorroborationCondition {
  if (!hasOrigin) return condition(key, '资料不足', 'missingStarState', { label });
  if (!evidence.length) return condition(key, '不满足', 'absentStar', { label });
  if (constrained.length) return condition(key, '不满足', 'constrainedStar', { stars: formatZiweiEvidence(constrained) });
  const stateful = evidence.filter((star) => star.state.brightness || AUXILIARY_STARS_WITHOUT_DEFAULT_BRIGHTNESS.has(star.name)).length;
  return stateful === evidence.length
    ? condition(key, '满足', 'supportedStar', { stars: formatZiweiEvidence(evidence) })
    : condition(key, '资料不足', 'unknownStarState', { label, stateful, total: evidence.length });
}

function buildOriginCondition(complete: boolean, present: boolean): CorroborationCondition {
  return complete
    ? condition('ziwei.origin', '满足', 'completeOrigin')
    : condition('ziwei.origin', '资料不足', 'missingOrigin', { origin: present ? '不完整' : '缺失' });
}

function buildTimingCondition(
  ziwei: ZiweiCorroborationInput,
  evidence: ZiweiStarEvidence[],
  hasOrigin: boolean,
): CorroborationCondition {
  const key = 'timing.period';
  if (!hasOrigin) return condition(key, '资料不足', 'missingTimingOrigin');
  const reference = ziwei.reference;
  const layers = Object.entries(reference?.layers ?? {}).filter(([, layer]) => Boolean(layer));
  if (!reference || !layers.length) return condition(key, '资料不足', 'missingTimingLayer');

  const originIndexes = new Set((ziwei.natal?.palaces ?? []).map(({ index }) => index));
  const dateLabel = reference.localDateTime.slice(0, 10);
  const scopes: string[] = [];
  const hits: string[] = [];
  let allLocated = true;
  let positive = false;
  let adverse = false;
  for (const [scope, layer] of layers) {
    const scopeLabel = scope === 'decadal' && layer.name === '童限'
      ? '童限'
      : (SCOPE_LABELS[scope as keyof typeof SCOPE_LABELS] ?? layer.name);
    const label = `${scopeLabel}（${dateLabel}）`;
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
    hits: hits.join('；'),
    partial: allLocated ? '' : tables.conditions.partialTiming,
  });
  return allLocated
    ? condition(key, '不满足', 'absentTiming', { scopes: scopes.join('、') })
    : condition(key, '资料不足', 'unknownTiming');
}

export function buildCorroborationConditionsAndJudgment(params: {
  kind: 'sha' | 'gui';
  rule: { baziKey: string; baziRule: '羊刃' | '天乙贵人'; starLabel: string; absentStars: string };
  ctx: {
    baziShenShaAvailable: boolean;
    baziShenShaIssue: string;
    baziPositions: BaziBranchEvidence[];
    hasBaziHit: boolean;
    hasOriginObject: boolean;
    completeOrigin: boolean;
    originIssue: string;
    ziweiEvidence: ZiweiStarEvidence[];
  };
  ziwei: ZiweiCorroborationInput;
  strengthStatus: string;
  strong: boolean;
}) {
  const { kind, rule, ctx, ziwei, strengthStatus, strong } = params;
  const constrained = ctx.ziweiEvidence.filter(isConstrainedZiweiStar);
  const ziweiHit = ctx.ziweiEvidence.length > 0;
  const favorable = ctx.completeOrigin && ctx.hasBaziHit && ziweiHit && !constrained.length && (kind === 'gui' || strong);
  const baziEvidence = formatBaziEvidence(ctx.baziPositions);
  const ziweiEvidence = formatZiweiEvidence(ctx.ziweiEvidence);

  const effectConditions: CorroborationCondition[] = [{
    key: rule.baziKey,
    status: !ctx.baziShenShaAvailable ? '资料不足' : ctx.hasBaziHit ? '满足' : '不满足',
    detail: !ctx.baziShenShaAvailable
      ? `${ctx.baziShenShaIssue}，无法按当前口径核验${rule.baziRule}。`
      : ctx.hasBaziHit
        ? `按当前八字神煞口径，${rule.baziRule}命中${baziEvidence}。`
        : `按当前八字神煞口径，四柱未记录${rule.baziRule}。`,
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
      detail: !ctx.completeOrigin
        ? `${ctx.originIssue}，无法完整核验关键宫${rule.starLabel}。`
        : ziweiHit
          ? `紫微关键宫记录${ziweiEvidence}。`
          : `紫微关键宫未记录${rule.absentStars}。`,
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
    : relation === 'conflict'
      ? kind === 'gui'
        ? judgments.gui.constrained
        : !constrained.length
          ? judgments.sha.weakMaster
          : strong ? judgments.sha.constrainedWithStrongMaster : judgments.sha.constrainedWithWeakMaster
    : hasBaziHit ? prose.baziOnly : ziweiHit ? prose.ziweiOnly : prose.none;

  const tokens: Record<string, string> = {
    originIssue: ctx.originIssue,
    baziShenShaIssue: ctx.baziShenShaIssue,
    baziEvidence,
    ziweiEvidence,
    strengthStatus,
    constrainedEvidence: formatZiweiEvidence(constrained),
    conditions: effectConditions.slice(-2).map((item) => item.detail).join('；'),
  };
  const judgment = fillTemplate(template, tokens);
  return {
    effectConditions,
    favorable,
    relation,
    judgment,
    ziweiCheckStatus: ctx.completeOrigin ? ('checked' as const) : ('origin-missing' as const),
  };
}

type BalanceRule = keyof typeof balanceRules;
function signal(rule: BalanceRule, baziSignal: string, ziweiSignal: string, detail?: string): CrossSystemSignalPair {
  const { topic, condition: defaultCondition } = balanceRules[rule] as { topic: string; condition?: string };
  return { topic, baziSignal, ziweiSignal, condition: detail ?? defaultCondition! };
}

export type FullBaziPatternInput = BaziCorroborationInput & {
  pillars: Record<BaziPillarKey, BaziPillar>;
  strength: ReturnType<typeof buildDayMasterStrength>;
  patternOverview: { pattern: string; source: string };
  ordinaryPattern: { candidate: string };
  usefulGod: UsefulGodResult;
};

export type FullZiweiPatternInput = ZiweiCorroborationInput & {
  natal: {
    palaces: readonly ZiweiPatternPalace[];
    patterns: readonly ZiweiPattern[];
  };
};

export function buildCrossSystemBalanceSignals(
  bazi: FullBaziPatternInput,
  ziwei: FullZiweiPatternInput,
  isStrong: (status: string) => boolean,
): Pick<CrossSystemBalanceResult, 'resonances' | 'complements' | 'tensions'> {
  const resonances: CrossSystemSignalPair[] = [];
  const complements: CrossSystemSignalPair[] = [];
  const tensions: CrossSystemSignalPair[] = [];

  const bzRel = buildPatternRelations({
    pillars: bazi.pillars,
    strength: bazi.strength,
    patternOverview: bazi.patternOverview,
    ordinaryPattern: bazi.ordinaryPattern,
    usefulGod: bazi.usefulGod,
  });
  const zwRel = analyzeZiweiPatternRelations(ziwei.natal.palaces, ziwei.natal.patterns);
  const zwAuspicious = ziwei.natal.patterns.filter((p) => p.kind === 'auspicious');

  const bzUnrescued = bzRel.conflictChains.filter((c) => c.rescueStatus !== '原局明透已救');
  const bzHasSynergy = bzRel.synergies.length > 0;
  const decision = bazi.patternEvidence?.decision;
  const bzBroken = decision && ['破格', '轻度破格偏破', '破格有救意'].includes(decision.status);
  const bzClean = !bzBroken && bzUnrescued.length === 0;
  const zwHasSynergy = zwRel.synergies.length > 0 || (zwAuspicious.length > 0 && zwRel.damagedAuspicious.length === 0);
  const zwUnrescued = zwRel.inauspiciousRescues.filter((r) => r.status === '原局无明救');
  const zwHasDamage = zwRel.damagedAuspicious.length > 0 || zwUnrescued.length > 0;

  const { primaryPattern } = bzRel;
  const synergyNames = bzRel.synergies.slice(0, 2).map(({ name }) => name).join('、');
  const auspiciousNames = zwAuspicious.slice(0, 2).map(({ name }) => name).join('、');
  const baziConflicts = [
    ...(bzBroken ? [`${primaryPattern}${decision.status}（${decision.reason}）`] : []),
    ...bzUnrescued.slice(0, 2).map(({ conflict, rescueStatus }) => `${conflict}（${rescueStatus}）`),
  ];
  const remedyNeeded = bzUnrescued[0]?.remedyNeeded;
  const ziweiDamage = (resonant: boolean) => [
    ...zwRel.damagedAuspicious.slice(0, 1).map(({ patternName, breakers }) =>
      `${patternName}${resonant ? '成中有破' : '受破'}（${breakers.slice(0, 2).join('、')}）`),
    ...zwUnrescued.slice(0, 1).map(({ targetName }) => `${targetName}${resonant ? '原局无明救' : '无明救'}`),
  ].join('；');
  const ziweiSynergy = zwRel.synergies[0] ?? `吉格${auspiciousNames}未受破`;
  const patternResonance = bzClean && bzHasSynergy && zwHasSynergy && !zwHasDamage;
  const damageResonance = !bzClean && zwHasDamage;
  if (patternResonance) {
    resonances.push(signal('pure', bzHasSynergy ? `${primaryPattern}兼见${synergyNames}` : `${primaryPattern}清纯无破格病灶`,
      zwRel.synergies[0] ?? `命中吉格${auspiciousNames}且未见煞忌破格`));
  } else if (damageResonance) {
    resonances.push(signal('unrescued', baziConflicts.join('；'), ziweiDamage(true),
      `双盘均显原局结构阻力：八字须待岁运${remedyNeeded ? `补「${remedyNeeded}」` : '改善成格条件'}，紫微须待大限流年逢禄权科或辅弼救应`));
  } else if (bzClean && zwHasDamage) {
    tensions.push(signal('ziweiDamaged',
      bzHasSynergy ? `${primaryPattern}兼${bzRel.synergies[0].name}` : `${primaryPattern}未见明显破格病灶`, ziweiDamage(false)));
  } else if (!bzClean && zwHasSynergy && !zwHasDamage) {
    const topic = bzHasSynergy ? '格局成败张力（八字协同与病灶并存 vs 紫微成格）' : '格局成败张力（八字带病 vs 紫微成格）';
    tensions.push({
      topic,
      baziSignal: `${bzHasSynergy ? `兼见${bzRel.synergies[0].name}但` : ''}${baziConflicts.join('；')}`,
      ziweiSignal: ziweiSynergy,
      condition: `紫微星曜架构具备成格条件，但八字${remedyNeeded ? `原局病灶须待行运见「${remedyNeeded}」` : '须待岁运改善成格条件'}方能与紫微吉格同频落地`,
    });
  }

  // 2. 生年四化落宫与八字喜忌/病药的交叉共振或张力（区分落陷/同宫化忌的伪纯吉化禄）
  const cleanKeyLu: string[] = [];
  const constrainedKeyLu: string[] = [];
  const keyJi: string[] = [];
  for (const palace of ziwei.natal.palaces) {
    const norm = normalizeZiweiPalaceName(palace.name);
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
  const soulPalace = ziwei.natal.palaces.find((p) => normalizeZiweiPalaceName(p.name) === '命');
  const soulEmpty = Boolean(soulPalace && soulPalace.majorStars.length === 0);
  const soulFallen = Boolean(soulPalace?.majorStars.some((s) => s.brightness === '陷'));
  const hasShaPoLang = zwRel.hasShaPoLang;
  const bzStrong = isStrong(bazi.strength.status);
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

  return { resonances, complements, tensions };
}

export function formatBaziZiweiTiming(timing: NonNullable<ReturnType<typeof evaluateBaziZiweiTiming>>) {
  return [
    '同瞬岁运 ' + formatPromptInstant(new Date(timing.timestamp), { timezone: 8 }) + '：' + timing.active.map((item) =>
      item.layer + item.ganzhi + '（干' + item.stem + '、支' + item.branch + '）').join('、'),
    timing.triggerText,
    ...timing.comparisons.map((item) => item.label + '·' + item.relation + '：' + item.detail),
    timing.boundary,
  ].filter(Boolean).join('\n');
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
export function formatCrossSystemBalanceSection(
  result: BaziZiweiCorroborationResult,
  options?: { compact?: boolean },
): string {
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
    return items.length
      ? items.map(({ topic, baziSignal, ziweiSignal, condition: cond }) =>
          `- ［${label}·${topic}］八字：${baziSignal}｜紫微：${ziweiSignal}｜${basis}：${cond}。`)
      : !options?.compact && empty ? [`- ［${label}］${empty}`] : [];
  });
  if (options?.compact) {
    return lines.length ? lines.join('\n') : '- 跨盘共振、互补与张力均未触及显著阈值。';
  }
  return [`资料状态：${bal.dataStatus}`, ...lines].join('\n');
}
