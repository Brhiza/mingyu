import { fillTemplate } from './shared/declarative';
import { sanitizeMinorRomanceWording } from './minor-guard';
import { formatPromptInstant } from './shared/fixed-offset-time';
import tables from './bazi/data/bazi-ziwei-corroboration-tables.json';
import judgments from './bazi/data/ziwei-corroboration-judgments.json';
import type {
  BaziBranchEvidence,
  BaziPillarKey,
  BaziZiweiCorroborationResult,
  CorroborationCondition,
  CorroborationConditionStatus,
  CorroborationRelation,
  CrossSystemBalanceResult,
  CrossSystemSignalPair,
  FullBaziPatternInput,
  FullZiweiPatternInput,
  ZiweiCorroborationInput,
  ZiweiStarEvidence,
} from './bazi-ziwei-corroboration-types';
import { buildCrossSystemBalanceSignals } from './bazi-ziwei-balance';
import type { evaluateBaziZiweiTiming } from './bazi-ziwei-timing';

export {
  buildCrossSystemBalanceSignals,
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
};

const AUXILIARY_STARS_WITHOUT_DEFAULT_BRIGHTNESS = new Set(tables.AUXILIARY_STARS_WITHOUT_DEFAULT_BRIGHTNESS);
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

const SCOPE_SHA_STARS = new Set(['运羊', '运陀', '流羊', '流陀']);
const SCOPE_GUI_STARS = new Set(['运魁', '运钺', '流魁', '流钺', '流鸾', '流喜']);

function buildTimingCondition(
  kind: 'sha' | 'gui',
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
      // 运限宫与本命星同宫只能说明定位，不能据此抵消同层的化忌、羊陀等制约。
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

  const evidencePalaceSet = new Set(evidence.map((s) => s.palaceIndex));
  const targetScopeStars = kind === 'sha' ? SCOPE_SHA_STARS : SCOPE_GUI_STARS;
  const scopeEntries = [
    ...(reference.horoscopeStars?.decadal ?? []),
    ...(reference.horoscopeStars?.yearly ?? []),
  ];
  for (const entry of scopeEntries) {
    if (!targetScopeStars.has(entry.name) || !evidencePalaceSet.has(entry.index)) continue;
    if (kind === 'sha') adverse = true;
    else positive = true;
    hits.push(`${entry.name}叠${entry.natalPalace}(${entry.branch})`);
  }
  const relevantOverlayKinds = kind === 'sha'
    ? new Set(['yang-tuo-ji-clamp', 'double-sha-clash', 'ji-clash-natal-decadal'])
    : new Set(['double-lu', 'lu-ma-chariot']);
  for (const ov of reference.horoscopeOverlays ?? []) {
    if (!relevantOverlayKinds.has(ov.kind) || !evidencePalaceSet.has(ov.palaceIndex)) continue;
    if (kind === 'sha') adverse = true;
    else positive = true;
    hits.push(`${ov.label}@${ov.natalPalace}`);
  }

  const constrained = adverse && !positive;
  if (hits.length) return condition(key, constrained ? '不满足' : '满足', constrained ? 'adverseTiming' : 'hitTiming', {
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
    buildTimingCondition(kind, ziwei, ctx.ziweiEvidence, ctx.completeOrigin),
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

export function formatBaziZiweiTiming(timing: NonNullable<ReturnType<typeof evaluateBaziZiweiTiming>>) {
  const overlayLines = (timing.horoscopeComparisons ?? [])
    .slice(0, 3)
    .map((item) => `运限叠宫${item.label}·${item.relation}：${item.detail}`);
  const starLine = timing.horoscopeStarHighlights?.length
    ? `运曜流曜重点：${timing.horoscopeStarHighlights.join('、')}`
    : '';
  return [
    '同瞬岁运 ' + formatPromptInstant(new Date(timing.timestamp), { timezone: timing.timezone ?? 8, timeZoneId: timing.timeZoneId }) + '：' + timing.active.map((item) =>
      item.layer + item.ganzhi + '（干' + item.stem + '、支' + item.branch + '）').join('、'),
    timing.baziDepthNote || '',
    timing.triggerText,
    ...timing.comparisons.map((item) => item.label + '·' + item.relation + '：' + item.detail),
    ...overlayLines,
    starLine,
    timing.boundary,
  ].filter(Boolean).join('\n');
}

/** 格式化为精简的跨盘互证提示段落。 */
export function formatCorroborationSection(
  result: BaziZiweiCorroborationResult,
  options?: { hasCompactTiming?: boolean; isMinor?: boolean; compact?: boolean },
): string {
  const relabelSingleCue = (text: string) => {
    let out = text.replace(/^［互补\/单盘线索］/u, '［单盘独立线索］');
    if (options?.hasCompactTiming) {
      out = out.replace(/(?:[；。]\s*)?本次资料未列可定位的紫微运限日期，结构线索不能外推终身结论或固定应期。?/gu, '').trim();
      if (out && !/[。！!]$/.test(out)) out += '。';
    }
    return out;
  };
  const extraLine = (() => {
    const rawItems = result.extraCorroborations ?? [];
    const items = options?.isMinor ? rawItems.filter((item) => item.id !== 'taohua-luanxi') : rawItems;
    if (!items.length) return '';
    if (options?.hasCompactTiming || options?.compact) return '';
    const active = items.filter((item) => item.relation !== '双盘皆无');
    const absent = items.length - active.length;
    if (!active.length) return `余项互证：${items.length}项双盘皆无`;
    const body = active.map((item) => `${item.label}[${item.relation}]${item.summary}`).join('；');
    const line = `余项互证：${body}${absent ? `（另${absent}项皆无）` : ''}`;
    return options?.isMinor ? sanitizeMinorRomanceWording(line) : line;
  })();
  return [
    `煞曜同参（羊刃/擎羊陀罗火铃）：${relabelSingleCue(result.shaYao.judgment)}`,
    `贵人同参（天乙贵人/辅弼魁钺）：${relabelSingleCue(result.guiRen.judgment)}`,
    ...(extraLine ? [extraLine] : []),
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
    let items = bal[key];
    if (options?.compact && items.length) {
      let seenStorehouse = false;
      items = items.filter((item) => {
        if (!/库|墓/.test(item.topic)) return true;
        if (seenStorehouse) return false;
        seenStorehouse = true;
        return true;
      });
    }
    return items.length
      ? items.map(({ topic, baziSignal, ziweiSignal, condition: cond }) =>
          `- ［${label}·${topic}］八字：${baziSignal}｜紫微：${ziweiSignal}｜${basis}：${cond}。`)
      : !options?.compact && empty ? [`- ［${label}］${empty}`] : [];
  });
  if (options?.compact) {
    return lines.length
      ? lines.join('\n')
      : `- 格局层跨盘共振、互补与张力均未触显著阈值${result.shaYao.relation === 'conflict' ? '（煞曜专条见上，未重计格局）' : ''}。`;
  }
  return [`资料状态：${bal.dataStatus}`, ...lines].join('\n');
}
