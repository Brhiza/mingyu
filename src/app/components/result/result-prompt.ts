import { methodLabels, type Method } from '../../../method-meta';
import { formatFrameworkPromptBlock, generateChartFollowUps, recommendFrameworkForMethod } from '../../../router-model/chart-assistant';
import { resolveAutoFrameworkForPrompt } from '../../../router-model/frameworks';
import { mergeFrameworkIntoPrompt } from '../../../prompt/prompt-guidance';
import { distillPromptForBrief, distillPromptForUser } from '../../../prompt/prompt-profile';
import { splitPromptQuestion } from '../../../prompt/prompt-question';
import { parseQuestionContext } from '../../../systems/question-context';
import { formatCaseSummary } from '../../../web/workspace/cases-store';
import type { SupplementaryInfoValues } from '../../../web/workspace/supplementary-info';
import { DEFAULT_RESULT_QUESTIONS, getResultQuestionDraft, NO_RESULT_QUESTION, supportsClassicalReferences, type PromptDensityTier, type ResultState } from './result-state';

type ResultSnapshot = NonNullable<ResultState['latestResult']>;

export function buildRepromptRequest(
  method: Method,
  question: string,
  result: Pick<ResultSnapshot, 'currentTime' | 'data' | 'timeBasis' | 'pointTimeInput' | 'promptOptions' | 'outputLanguage'>,
  payloadOutputLanguage: unknown,
  promptOptions: Record<string, unknown>,
): Record<string, unknown> {
  return {
    method,
    // The reprompt schema requires a non-empty string even without a custom question.
    question: question || NO_RESULT_QUESTION,
    result: { method, ...result },
    ...(typeof payloadOutputLanguage === 'string' && !result.outputLanguage
      ? { outputLanguage: payloadOutputLanguage } : {}),
    ...(Object.keys(promptOptions).length > 0 ? { prompt: promptOptions } : {}),
  };
}

export function buildResultPageRepromptRequest(
  method: Method,
  question: string,
  currentTime: string,
  state: Pick<ResultState, 'latestPayload'> & { latestResult: ResultSnapshot },
  promptOptions: Record<string, unknown>,
): Record<string, unknown> {
  const { data, timeBasis, pointTimeInput, promptOptions: previousOptions, outputLanguage } = state.latestResult;
  return buildRepromptRequest(method, question, {
    currentTime, data, timeBasis, promptOptions: previousOptions, outputLanguage,
    ...(pointTimeInput !== undefined ? { pointTimeInput } : {}),
  }, state.latestPayload.outputLanguage, promptOptions);
}

function inferTemplateFromContext(method: Method, question: string, supplementary: SupplementaryInfoValues) {
  const text = `${question} ${supplementary.lifeStageContext} ${supplementary.subjectRole}`.trim();
  const topic = parseQuestionContext(text).inferredTopic;
  if (topic === 'ganqing' || topic === 'shiye' || topic === 'caifu') return topic;
  if (method === 'liuyao' && (topic === 'guaishen' || topic === 'lost')) return 'guaishen';
  return 'general';
}

export function buildRepromptOptions(
  method: Method,
  question: string,
  supplementary: SupplementaryInfoValues,
  includeClassics: boolean,
  existingOptions: unknown,
): Record<string, unknown> {
  const existing = existingOptions && typeof existingOptions === 'object' && !Array.isArray(existingOptions)
    ? existingOptions as Record<string, unknown> : {};
  return {
    ...existing,
    ...(supportsClassicalReferences(method) ? { includeClassics } : {}),
    ...(method === 'liuyao' ? { liuyaoTemplate: inferTemplateFromContext(method, question, supplementary) } : {}),
    ...(method === 'liuren' ? { liurenTemplate: inferTemplateFromContext(method, question, supplementary) } : {}),
  };
}

export function estimatePromptTokens(text: string): number {
  if (!text) return 0;
  let cjk = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code >= 0x4e00 && code <= 0x9fff) cjk += 1;
  }
  const other = text.length - cjk;
  return Math.max(10, Math.round((cjk * 0.68 + other * 0.32) / 10) * 10);
}

export function formatPromptForTier(rawText: string, tier: PromptDensityTier, questionDraft: string): string {
  if (!rawText) return '';
  const text = questionDraft.trim() ? rawText : splitPromptQuestion(rawText).body;
  return tier === 'brief'
    ? distillPromptForBrief(text)
    : distillPromptForUser(text, { includeClassics: tier === 'deep' });
}

function toRouterMethodId(method: Method): Parameters<typeof resolveAutoFrameworkForPrompt>[0] {
  if (method === 'vedic' || method === 'human-design' || method === 'horary') return 'astrolabe';
  if (method === 'suyao') return 'astrolabe-synastry';
  if (method === 'maya') return 'bazi';
  if (method === 'runes' || method === 'ziwei-cards' || method === 'yapai') return 'tarot';
  return method as Parameters<typeof resolveAutoFrameworkForPrompt>[0];
}

export function transformResultPrompt(
  rawText: string,
  method: Method,
  state: Parameters<typeof getResultQuestionDraft>[0] & Pick<ResultState, 'promptDensityTier'>,
): string {
  const { currentCtx, promptDensityTier } = state;
  const questionDraft = getResultQuestionDraft(state);
  let text = formatPromptForTier(rawText, promptDensityTier, questionDraft ?? '');
  if (!text.trim()) return text;
  const { person, partner, mode, question } = currentCtx ?? {};
  if (method !== 'maya' && (person?.timeReverseBirthRange || partner?.timeReverseBirthRange) &&
      !text.includes('【逆推出生时间】')) {
    const note = mode === 'personal' && method === 'bazi'
      ? '八字采用逆推候选区间，请保留区间内的候选差异。'
      : mode === 'personal' && method === 'minglu'
        ? '八字采用逆推候选区间。其余需要时分的章节使用区间中点估算，宫位、运限等结论随实际出生时刻而变。'
        : '需要时分的盘面使用逆推候选区间中点估算，宫位、运限等结论随实际出生时刻而变。';
    text = `【逆推出生时间】\n${note}\n\n${text}`;
  }
  if (promptDensityTier === 'brief' || text.includes('【指定解读框架：')) return text;

  const activeQuestion = questionDraft ?? question ?? '';
  const routerMethod = toRouterMethodId(method);
  const recommended = recommendFrameworkForMethod(activeQuestion, routerMethod);
  const frameworkId = resolveAutoFrameworkForPrompt(routerMethod, activeQuestion, recommended);
  if (!frameworkId || (mode === 'personal' && method === 'bazi-ziwei' && frameworkId === 'natal-panorama')) return text;
  const block = formatFrameworkPromptBlock(frameworkId);
  return block ? mergeFrameworkIntoPrompt(text, block) : text;
}

export function resolveResultQuestion(
  method: Method,
  payload: Record<string, unknown>,
  questionDraft: string,
  currentCtx: ResultState['currentCtx'],
  hecanLabel?: string,
): string {
  const payloadQuestion = typeof payload.question === 'string' ? payload.question.trim() : '';
  const contextQuestion = currentCtx?.question?.trim() ?? '';
  const inheritedQuestion = currentCtx?.question === '' ? '' : (
    (DEFAULT_RESULT_QUESTIONS.has(payloadQuestion) ? '' : payloadQuestion) ||
    (DEFAULT_RESULT_QUESTIONS.has(contextQuestion) ? '' : contextQuestion)
  );
  const explicit = questionDraft.trim() || inheritedQuestion;
  if (explicit) return explicit;
  const person = currentCtx?.person;
  if (person) return `${person.name || '当前命盘'} · ${formatCaseSummary(person)}`;
  const title = hecanLabel ?? (methodLabels[method] ?? method)
    .replace(/（(?:基础)?预览）/g, '').replace('住宅风水', '阳宅风水');
  return `${title}综合解析`;
}

export function buildPromptFollowUps(
  method: Method,
  result: { data?: unknown; summary?: unknown } | null,
  relationship: ResultState['compatRelationship'],
  currentYear: number,
): ResultState['latestFollowUps'] {
  return generateChartFollowUps(method, result, { relationship, currentYear })
    .map(({ label, question, reason }) => ({ label, question, reason }));
}
