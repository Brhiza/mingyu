import questionSuggestions from './question-suggestions.json';
import { FENGSHUI_METHODS, SYNASTRY_METHODS } from '../method-registry';
import { getBeijingYear } from '../systems/shared/fixed-offset-time';
import { parseQuestionContext, type ParsedQuestionContext } from '../systems/question-context';
import type { SynastryRelationship } from '../systems/focus-presets';
import { extractBirthProfiles, type ExtractedBirthResult } from './birth-extractor';
import { inferFortuneScope, inferSemanticTimeIntent, type FortuneScope, type SemanticTimeIntentResult } from './fortune-scope';
import { resolveFortuneTimingMode } from './fortune-timing-provider';
import { scoreDomain, scoreFramework, type DetectedDomainResult, type RecommendedFrameworkResult } from './frameworks';
import type { MethodRecommendation, RouterResult } from './index';
import { detectExplicitDivinationIntent } from './feature-intents';
import { METHOD_LABELS, NATAL_METHODS, type MethodId, type RouterInput } from './feature-methods';
import { normalizeQuery } from './feature-query';
import { EXCLUDED_ROUTER_METHODS, loadLocalRouterSettings } from './local-preferences';
import { getMultiTaskPredictor, type MultiTaskPrediction } from './runtime-hook';

export { extractSubstantiveQuestion } from './feature-intents';

export { formatFrameworkPromptBlock, generateChartFollowUps, type ChartFollowUpSuggestion } from './chart-assistant';

export interface UnifiedQueryAnalysis {
  questionContext: ParsedQuestionContext;
  domain: DetectedDomainResult;
  fortuneScope: FortuneScope;
  timeIntent: SemanticTimeIntentResult;
  extractedBirth: ExtractedBirthResult;
  recommendedFramework: RecommendedFrameworkResult | null;
}

export interface QuestionQuickFix {
  id: string;
  label: string;
  appendText: string;
  patch?: {
    lifeStageContext?: string;
    timeHorizon?: '近期几天' | '一三个月' | '半年一年' | '长期走向';
  };
}

export interface QuestionQualityReport {
  score: number;
  level: 'brief' | 'good' | 'rich';
  hint?: string;
  quickFixes: QuestionQuickFix[];
}

export interface LocalAgentPlan {
  query: string;
  routing: RouterResult;
  analysis: UnifiedQueryAnalysis;
  quality: QuestionQualityReport;
}

interface AnalysisOptions {
  method?: MethodId | null;
  referenceYear?: number;
  birthYear?: number;
  partnerBirthYear?: number;
}
export function analyzeUserQuery(rawQuery: string, options?: AnalysisOptions): UnifiedQueryAnalysis {
  const query = rawQuery.trim();
  return analyze(query, extractBirthProfiles(query), options);
}

function analyze(
  query: string,
  extractedBirth: ExtractedBirthResult,
  options?: AnalysisOptions,
  precomputed?: {
    questionContext?: ParsedQuestionContext;
    fortuneScope?: FortuneScope;
    neuralPred?: MultiTaskPrediction;
  },
): UnifiedQueryAnalysis {
  const questionContext = precomputed?.questionContext ?? parseQuestionContext(query);
  const refYear = options?.referenceYear ?? getBeijingYear();
  const year = options?.birthYear ?? questionContext.birthYear ?? extractedBirth.profiles[0]?.year ??
    options?.partnerBirthYear ?? extractedBirth.profiles[1]?.year;
  const fortuneScope = precomputed?.fortuneScope ?? inferFortuneScope(query, refYear, undefined, year);
  const timeIntent = inferSemanticTimeIntent(query, { referenceYear: refYear, neural: precomputed?.neuralPred });
  const method = options?.method === null ? undefined : options?.method ??
    (extractedBirth.isTwoPerson ? 'bazi-synastry' : 'bazi');
  const normalized = normalizeQuery(query);
  const domain = scoreDomain(normalized, method);
  return {
    questionContext, domain, fortuneScope, timeIntent, extractedBirth,
    recommendedFramework: method ? scoreFramework(normalized, method, domain) : null,
  };
}

type SuggestedFix = Omit<QuestionQuickFix, 'patch'> & {
  patch?: { lifeStageContext?: string; timeHorizon?: string };
};
const stageFixes: Partial<Record<string, readonly SuggestedFix[]>> = questionSuggestions.stage;

function quickFixes(rows: readonly SuggestedFix[]): QuestionQuickFix[] {
  return rows.map(({ patch, ...suggestion }) => ({
    ...suggestion, ...(patch && { patch: { ...patch } as QuestionQuickFix['patch'] }),
  }));
}

interface QualityOptions {
  method?: MethodId;
  mode?: 'personal' | 'compatibility' | 'divination';
  relationship?: SynastryRelationship;
  hasLifeStage?: boolean;
  hasTimeHorizon?: boolean;
}

export function inspectQuestionQuality(rawQuestion: string, options?: QualityOptions): QuestionQualityReport {
  return scoreQuestionQuality(rawQuestion.trim(), options);
}

function scoreQuestionQuality(
  query: string,
  options?: QualityOptions,
  context?: ParsedQuestionContext,
  scope?: FortuneScope,
  precomputedNeuralPred?: MultiTaskPrediction,
): QuestionQualityReport {
  const mode = options?.mode ?? 'personal';
  if (query.length < 6) {
    const category = mode === 'compatibility' ? mode : options?.method && FENGSHUI_METHODS.has(options.method) ?
      'fengshui' : 'personal';
    const { score, hint, quickFixes: fixes } = questionSuggestions.brief[category];
    return { score, level: 'brief', hint, quickFixes: quickFixes(fixes) };
  }

  const ctx = context ?? parseQuestionContext(query);
  const neuralPred = precomputedNeuralPred !== undefined
    ? precomputedNeuralPred
    : (() => {
        const predictor = getMultiTaskPredictor();
        return predictor && query ? predictor(query) : undefined;
      })();
  const hasStage = options?.hasLifeStage || ctx.lifeStageContext ||
    /单身|恋爱|已婚|分手|暧昧|在职|离职|待业|创业|学生|备考|谈婚论嫁|合伙/.test(query) ||
    (neuralPred !== undefined && neuralPred.qualityFlags.hasStage >= 0.65);
  const hasTime = options?.hasTimeHorizon || ctx.timeHorizon ||
    (scope ?? inferFortuneScope(query)).focus !== 'default' ||
    (neuralPred !== undefined && neuralPred.qualityFlags.hasTime >= 0.85);
  const score = 60 + (query.length >= 16 ? 15 : 0) + (hasStage ? 15 : 0) + (hasTime ? 10 : 0);
  const relationship = options?.relationship ?? ctx.synastryRelationship;
  const stage = mode === 'compatibility' ? relationship === 'career' ? 'career' : 'compatibility' : ctx.inferredTopic;
  const fixes = hasStage ? [] : [...(stageFixes[stage ?? 'general'] ?? [])];
  if (!hasTime) fixes.push(...questionSuggestions.timing.slice(0, mode === 'divination' ? 1 : 2));
  return {
    score, level: score >= 85 ? 'rich' : score >= 65 ? 'good' : 'brief',
    hint: fixes.length ? '本地助手检测到可补充背景，点选下方胶囊可让 AI 回复更切中你的现状' : undefined,
    quickFixes: quickFixes(fixes.slice(0, 3)),
  };
}

const SYNASTRY_ORDER = [...SYNASTRY_METHODS];
const NON_CHART_QUESTION = /四柱反推|反推日期|起名|取名|测名|改名/;
type AgentOptions = Omit<RouterInput, 'query'> & { referenceYear?: number };

function recommendation(method: MethodId, confidence: number, reason: string): MethodRecommendation {
  return { method, confidence, label: METHOD_LABELS[method], reason, missingInfoHint: '', calibrationSuggested: false };
}

function inferredBirthTime(profiles: ExtractedBirthResult['profiles']): RouterInput['birthTimeStatus'] {
  if (!profiles.length) return undefined;
  if (profiles.some(({ timeKind }) => timeKind === 'unknown' || timeKind === 'invalid')) return 'unknown';
  return profiles.some(({ timeKind }) => timeKind === 'range') ? 'range' : 'exact';
}

export async function runLocalAgentPlan(rawQuery: string, options?: AgentOptions): Promise<LocalAgentPlan> {
  const clean = rawQuery.trim();
  const [routerMod] = await Promise.all([
    import('./index'),
    import('./neural-engine').catch(() => undefined),
    import('./slot-ner-engine').catch(() => undefined),
  ]);
  const extracted = extractBirthProfiles(clean);
  const { profiles, structured, isTwoPerson } = extracted;
  const query = extracted.question ?? clean;
  const { explicitMethod, numberEnergy, hasFourPillarsGanzhi } = structured;
  const settings = loadLocalRouterSettings();
  const preferredChart = options?.preferredChart === undefined ? settings.preferredChart : options.preferredChart;
  const preferredDivination = options?.preferredDivination === undefined ? settings.preferredDivination : options.preferredDivination;
  const disabledMethods = [...EXCLUDED_ROUTER_METHODS, ...(options?.disabledMethods ?? settings.disabledMethods)];
  const routingInputQuery = profiles.length && extracted.question
    ? `${profiles.map(({ summary }) => summary).join('；')}。${query}` : clean;
  const birthTimeStatus = options?.birthTimeStatus ?? inferredBirthTime(profiles);
  const explicitRange = birthTimeStatus === 'range' &&
    (explicitMethod === 'astrolabe' ? 'astrolabe-range' : explicitMethod === 'qizheng' ? 'qizheng-range' : undefined);
  const rawRouting = explicitMethod ? {
    recommendations: [recommendation(explicitRange || explicitMethod, 1, `已按你明确指定的「${METHOD_LABELS[explicitMethod]}」定位。`)],
    latencyMs: 0,
  } : routerMod.recommendMethods({
    query: routingInputQuery, birthTimeStatus,
    depthPref: options?.depthPref, traditionPref: options?.traditionPref, preferredChart, preferredDivination, disabledMethods,
  });
  let recommendations = rawRouting.recommendations;
  if (recommendations[0]?.method === 'bazi-reverse' && !hasFourPillarsGanzhi && explicitMethod !== 'bazi-reverse') {
    recommendations = recommendations.filter((rec) => rec.method !== 'bazi-reverse');
  }
  const refYear = options?.referenceYear ?? getBeijingYear();
  // A standalone question may contain its own birth date when the tagged profile section is empty.
  const analysisBirth = profiles.length || query === clean ? extracted : extractBirthProfiles(query);
  const questionContext = parseQuestionContext(query);
  const birthYear = profiles[0]?.year ?? questionContext.birthYear ?? analysisBirth.profiles[0]?.year ??
    profiles[1]?.year ?? analysisBirth.profiles[1]?.year;
  let precomputedScope: FortuneScope | undefined;
  if (!explicitMethod && !isTwoPerson) {
    const scope = inferFortuneScope(query, refYear, undefined, birthYear, 'auto');
    if (resolveFortuneTimingMode() === 'auto') precomputedScope = scope;
    if (scope.focus === 'explicit-dates') {
      if (recommendations.some(({ method }) => SYNASTRY_METHODS.has(method))) {
        recommendations = recommendations.filter(({ method }) => !SYNASTRY_METHODS.has(method));
      }
      if (/运势|日运|月运|年运|流运/.test(query) && !disabledMethods.includes('fortune') && recommendations[0]?.method !== 'fortune') {
        const promoted = recommendations.find(({ method }) => method === 'fortune') ??
          recommendation('fortune', 0.92, '已识别指定日期的运势查询，优先使用「运势」按目标日期推演。');
        recommendations = [promoted, ...recommendations.filter(({ method }) => method !== 'fortune')].slice(0, 3);
      }
    }
  }
  if (!explicitMethod && rawRouting.recommendations.length) {
    const first = recommendations[0]?.method;
    const enabled = (method: MethodId) => !disabledMethods.includes(method);
    let target: MethodId | undefined;
    let reason = '';
    if (profiles.length >= 2 && !(first && SYNASTRY_METHODS.has(first))) {
      target = SYNASTRY_ORDER.find(enabled);
      if (target) reason = `已识别双方完整生辰资料，优先使用「${METHOD_LABELS[target]}」对比契合度与流年。`;
    } else if (!profiles.length && numberEnergy && enabled('number-energy')) {
      target = 'number-energy';
      reason = `已识别号码「${numberEnergy}」，直接进入数字能量磁场推演。`;
    } else if (profiles.length === 1 && !isTwoPerson && !detectExplicitDivinationIntent(clean) &&
      !NON_CHART_QUESTION.test(query)) {
      const preferred = preferredChart && enabled(preferredChart) ? preferredChart : undefined;
      const hasImplicitNatalCue = /(?:紫微|星盘|上升星座|宫位|七政|果老|宿曜|印占|吠陀|达莎|人类图|生产者|投射者|玛雅|卓尔金|波符|命录)/.test(clean);
      if (!first || !NATAL_METHODS.includes(first) || (preferred && first !== preferred) ||
        (!preferred && !options?.traditionPref && !hasImplicitNatalCue && first === 'ziwei' && enabled('bazi'))) {
        target = preferred ?? NATAL_METHODS.find(enabled);
        if (target) reason = `已识别完整生辰资料，优先使用「${METHOD_LABELS[target]}」。`;
      }
    }
    if (target) {
      const promoted = recommendations.find(({ method }) => method === target) ?? recommendation(target, 0.92, reason);
      recommendations = [promoted, ...recommendations.filter(({ method }) => method !== target)].slice(0, 3);
    }
  }

  const primary = recommendations[0];
  const predictor = getMultiTaskPredictor();
  const neuralPred = predictor && clean ? predictor(clean) : undefined;
  const queryNeuralPred = query === clean
    ? neuralPred
    : (predictor && query ? predictor(query) : undefined);
  const analysis = analyze(
    query,
    analysisBirth,
    {
      method: primary?.method ?? null,
      referenceYear: refYear,
      birthYear: profiles[0]?.year,
      partnerBirthYear: profiles[1]?.year,
    },
    { questionContext, fortuneScope: precomputedScope, neuralPred: queryNeuralPred },
  );
  analysis.extractedBirth = extracted;
  const noRecommendationReason = ('noRecommendationReason' in rawRouting ? rawRouting.noRecommendationReason : undefined) ??
    (primary ? undefined : '未匹配到可用术数，可直接点名所需术数。');
  const routing: RouterResult = {
    recommendations, latencyMs: rawRouting.latencyMs,
    detectedDomain: analysis.domain, recommendedFramework: analysis.recommendedFramework,
    calibrationSuggested: primary?.calibrationSuggested ?? false, ...(noRecommendationReason && { noRecommendationReason }),
  };
  const neuralTwoPerson = Boolean(
    neuralPred && neuralPred.interactionMode.top === 'two_person' && neuralPred.interactionMode.confidence >= 0.72,
  );
  const effectiveRelationship = extracted.relationship ?? analysis.questionContext.synastryRelationship;
  const mode = isTwoPerson || neuralTwoPerson || (primary && SYNASTRY_METHODS.has(primary.method)) ? 'compatibility' : 'personal';
  const quality = scoreQuestionQuality(
    query,
    { method: primary?.method, mode, relationship: effectiveRelationship },
    analysis.questionContext,
    analysis.fortuneScope,
    queryNeuralPred,
  );
  return { query, routing, analysis, quality };
}
