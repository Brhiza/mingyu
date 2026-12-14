import { methodLabels, type Method } from '../../../method-meta';
import { formatFrameworkPromptBlock, generateChartFollowUps, recommendFrameworkForMethod } from '../../../router-model/chart-assistant';
import { resolveAutoFrameworkForPrompt } from '../../../router-model/frameworks';
import { mergeFrameworkIntoPrompt } from '../../../prompt/prompt-guidance';
import { parsePromptDocument, prependSection, renderPromptDocument } from '../../../prompt/prompt-document';
import { distillPromptForTier, stripQuestionSectionFromPrompt } from '../../../prompt/prompt-profile';
import { splitPromptQuestion } from '../../../prompt/prompt-question';
import { formatCaseSummary } from '../../../web/workspace/cases-store';
import { describeCaseRange } from '../../../web/workspace/case-reverse-codec';
import { DEFAULT_RESULT_QUESTIONS, getResultQuestionDraft, NO_RESULT_QUESTION, type PromptDensityTier, type ResultState } from './result-state';

type ResultSnapshot = NonNullable<ResultState['latestResult']>;

export function buildRepromptRequest(
  method: Method,
  question: string,
  result: Pick<ResultSnapshot, 'currentTime' | 'data' | 'timeBasis' | 'pointTimeInput' | 'promptOptions' | 'outputLanguage' | 'snapshotQuestion'>,
  payloadOutputLanguage: unknown,
  promptOptions: Record<string, unknown>,
): Record<string, unknown> {
  return {
    method,
    // The reprompt schema requires a non-empty string even without a custom question.
    question: question || NO_RESULT_QUESTION,
    result: { method, ...result },
    ...(typeof payloadOutputLanguage === 'string'
      ? { outputLanguage: payloadOutputLanguage } : {}),
    ...(result.promptOptions !== undefined || Object.keys(promptOptions).length > 0 ? { prompt: promptOptions } : {}),
  };
}

export function buildResultPageRepromptRequest(
  method: Method,
  question: string,
  currentTime: string,
  state: Pick<ResultState, 'latestPayload'> & { latestResult: ResultSnapshot },
  promptOptions: Record<string, unknown>,
): Record<string, unknown> {
  const { data, timeBasis, pointTimeInput, promptOptions: previousOptions, outputLanguage, snapshotQuestion } = state.latestResult;
  return buildRepromptRequest(method, question, {
    currentTime, data, timeBasis, promptOptions: previousOptions, outputLanguage,
    ...(snapshotQuestion !== undefined ? { snapshotQuestion } : {}),
    ...(pointTimeInput !== undefined ? { pointTimeInput } : {}),
  }, state.latestPayload.outputLanguage, promptOptions);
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

export function stripDefaultResultQuestion(rawText: string): string {
  const { questionSection } = splitPromptQuestion(rawText);
  return questionSection.trim() === `【问题】\n${NO_RESULT_QUESTION}` ? stripQuestionSectionFromPrompt(rawText) : rawText;
}

export function formatPromptForTier(rawText: string, tier: PromptDensityTier, questionDraft: string): string {
  if (!rawText) return '';
  const text = questionDraft.trim() ? rawText : stripQuestionSectionFromPrompt(rawText);
  return distillPromptForTier(text, tier);
}

export function transformResultPrompt(
  rawText: string,
  method: Method,
  state: Parameters<typeof getResultQuestionDraft>[0] & Pick<ResultState, 'promptDensityTier'> & {
    isCompatOverviewMode?: () => boolean;
  },
): string {
  const { currentCtx, promptDensityTier } = state;
  const questionDraft = getResultQuestionDraft(state);
  let text = formatPromptForTier(rawText, promptDensityTier, questionDraft ?? '');
  if (!text.trim()) return text;
  const { person, partner, mode, question } = currentCtx ?? {};
  if ((mode === 'personal' || mode === 'compatibility') && method !== 'minglu' &&
      (person?.timeReverseBirthRange || person?.reverseSource ||
       (mode === 'compatibility' && (partner?.timeReverseBirthRange || partner?.reverseSource)))) {
    const ranges = [person, ...(mode === 'compatibility' ? [partner] : [])].map((p, index) => {
      const range = describeCaseRange(p);
      return range && `${mode === 'compatibility' ? `第${index + 1}人` : ''}${range}`;
    }).filter(Boolean).join('，');
    const note = mode === 'personal' && method === 'bazi'
      ? '八字采用逆推候选区间，请保留区间内的候选差异。'
      : '仅支持单一时刻的项目按候选区间中点估算，跨日时日期也可能变化，请勿当作已确认的出生时刻。';
    text = renderPromptDocument(prependSection(parsePromptDocument(text), { header: '【逆推出生时间】', body: `${ranges}。${note}` }, { ifMissing: true }));
  }
  // mergeFrameworkIntoPrompt 只检查正文分段，问题中的同名标题不代表已指定框架。
  if (promptDensityTier === 'brief' || promptDensityTier === 'deep' || state.isCompatOverviewMode?.()) return text;

  const activeQuestion = questionDraft ?? question ?? '';
  const recommended = recommendFrameworkForMethod(activeQuestion, method);
  const frameworkId = resolveAutoFrameworkForPrompt(method, activeQuestion, recommended);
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
  const title = hecanLabel ?? (methodLabels[method] ?? method);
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
