import { serviceUnavailableError } from '../../core/domain-error-base';
import { pillarPositions as positions } from './pillar-labels';
import { freezeJsonValue } from '../../core/json-value';
import { validateStaticDataset, type StaticDatasetLoader } from '../../data/loaders/static-data';
import { STEM_WUXING, type HeavenlyStem } from '../ganzhi-foundation';
import { loadStaticDataset } from '../static-data-loader';
import { assessClimateRule, type ClimateContext, type ClimateRule } from './climate-match';
import type { BaziPillar, PillarName } from './pillars';
import type { buildDayMasterStrength } from './strength';
import type { summarizePattern } from './pattern';

type Pillars = Record<PillarName, BaziPillar>;
let loadedClimateRules: readonly ClimateRule[] | null = null;
const validatedRuleArrays = new WeakSet<readonly ClimateRule[]>();
const ruleBuckets = new WeakMap<readonly ClimateRule[], Map<string, readonly ClimateRule[]>>();

function validateClimateRules(rules: readonly ClimateRule[], freeze = false) {
  if (validatedRuleArrays.has(rules)) return;
  validateStaticDataset(rules, 'bazi-climate-rules');
  // 按需加载后检查全部规则的条件名，避免预筛选让不受支持的条件被静默跳过。
  for (const rule of rules) assessClimateRule(rule, {});
  if (freeze) freezeJsonValue(rules);
  if (Object.isFrozen(rules)) {
    validatedRuleArrays.add(rules);
    // 浅冻结的覆盖规则仍可修改内部筛选条件，只有固定的条件才能复用分组。
    if (rules.every((rule) => Object.isFrozen(rule) && Object.isFrozen(rule.months)
      && Object.isFrozen(rule.dayStems) && Object.isFrozen(rule.dayMasters))) {
      ruleBuckets.set(rules, new Map());
    }
  }
}

/** 按需加载并校验《穷通宝鉴》调候规则集，避免将该 JSON 直接打入 Worker/主包。 */
export async function ensureClimateRulesLoaded(load?: StaticDatasetLoader): Promise<readonly ClimateRule[]> {
  const rules = await loadStaticDataset<ClimateRule[]>('bazi-climate-rules', load);
  validateClimateRules(rules, !load);
  if (!load) {
    loadedClimateRules = rules;
  }
  return rules;
}

function matchesKnown(values: string[] | undefined, value: string | undefined) {
  return !values?.length || value === undefined || values.includes(value);
}

// Policy fields are static JSON, but each result owns its copy.
function cloneJsonValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(cloneJsonValue);
  if (value && typeof value === 'object') {
    const clone: Record<string, unknown> = { ...value };
    for (const key of Object.keys(clone)) {
      const item = clone[key];
      if (item && typeof item === 'object') clone[key] = cloneJsonValue(item);
    }
    return clone;
  }
  return value;
}

/** 条件候选与参考用途分开记录，协调结果另见调候条件层。 */
export function buildClimateCandidates(pillars: Pillars, strength: ReturnType<typeof buildDayMasterStrength>, pattern: ReturnType<typeof summarizePattern>, currentJieqi?: string, rulesOverride?: readonly ClimateRule[]) {
  if (pattern.source !== '普通月令取格候选' && pattern.source !== '外格优先条件模型') return { applicability: '特殊格暂不套用普通调候' as const, currentJieqi: currentJieqi ?? null, candidates: [], limitation: '特殊格以顺从旺势为先，不直接套用普通扶抑调候；寒暖需求在不逆破格势前提下配合，见用神权衡层。' };
  const climateRules = rulesOverride ?? loadedClimateRules;
  if (!climateRules) throw serviceUnavailableError('八字调候规则尚未加载。');
  validateClimateRules(climateRules);
  const visibleStemSources = positions.map((pillar) => ({ pillar, stem: pillars[pillar].gan }));
  const hiddenStemSources = positions.map((pillar) => ({ pillar, branch: pillars[pillar].zhi, stems: pillars[pillar].hiddenStems.map((item) => item.stem) }));
  const wuxingCounts: Record<string, number> = { 木: 0, 火: 0, 土: 0, 金: 0, 水: 0 };
  for (const position of positions) { wuxingCounts[pillars[position].stemElement]++; wuxingCounts[pillars[position].branchElement]++; }
  const monthBranch = pillars.month.zhi;
  const { gan: dayStem, stemElement: dayMaster } = pillars.day;
  const context: ClimateContext = { strengthStatus: strength.status, yearStem: pillars.year.gan, monthBranch, hourBranch: pillars.hour.zhi, dayMaster, dayStem,
    ...(currentJieqi ? { currentJieqi } : {}), visibleStems: visibleStemSources.map((item) => item.stem), visibleStemSources,
    hiddenStems: hiddenStemSources.flatMap((item) => item.stems), hiddenStemSources,
    formationWuxings: [...new Set(strength.formations.filter((item) => item.established).map((item) => item.element))], wuxingCounts };
  const buckets = dayMaster === STEM_WUXING[dayStem as HeavenlyStem] ? ruleBuckets.get(climateRules) : undefined;
  const key = `${monthBranch}:${dayStem}`;
  let matchingRules = buckets?.get(key);
  if (matchingRules === undefined) {
    matchingRules = climateRules.filter((rule) => matchesKnown(rule.months, monthBranch)
      && matchesKnown(rule.dayStems, dayStem) && matchesKnown(rule.dayMasters, dayMaster));
    buckets?.set(key, matchingRules);
  }
  const candidates = [];
  for (const rule of matchingRules) {
    const assessment = assessClimateRule(rule, context);
    if (assessment.status === '不满足') continue;
    candidates.push({ id: rule.id, label: rule.label as string, priority: (rule.priority ?? 0) as number, status: assessment.status, missingInputs: assessment.missingInputs,
      mode: (rule.policy?.mode ?? 'reference') as string, usefulElement: rule.usefulWuxing as string, favorableOrder: [...(rule.favorableOrder ?? [])],
      recommendationStems: [...(rule.recommendationStems ?? [])], hint: rule.hint as string,
      ...(rule.policy ? { source: cloneJsonValue(rule.policy.source), effects: cloneJsonValue(rule.policy.effects) } : {}) });
  }
  candidates.sort((a, b) => b.priority - a.priority);
  return { applicability: '普通格调候候选' as const, currentJieqi: currentJieqi ?? null, candidates,
    limitation: '候选仅记录规则条件与资料缺口；优先级与冲突另见调候条件层，格局作用、病药及岁运尚未综合，不可直接作为最终用神。' };
}

export function summarizeClimate(value: ReturnType<typeof buildClimateCandidates>) {
  const isOrdinary = value.applicability === '普通格调候候选';
  const prefix = isOrdinary ? '' : `${value.applicability}；`;
  const list = value.candidates.map((item) => {
    const cleanLabel = item.label
      .replace(/规则$/u, '')
      .replace(/贫贱/gu, '偏枯欠暖')
      .replace(/下流/gu, '泄耗失调')
      .replace(/奔流/gu, '冲击偏枯')
      .replace(/常人/gu, '调候未齐')
      .replace(/中流/gu, '调候一般')
      .replace(/孤贫/gu, '清寒待助');
    return item.status === '满足' ? cleanLabel : `${cleanLabel}（${item.status}）`;
  }).join('、');
  const suffix = list || (isOrdinary ? '按月令寒暖常规调衡' : '');
  return `${prefix}节气${value.currentJieqi ?? '按月令当季论'}${suffix ? `；${suffix}` : ''}`;
}
