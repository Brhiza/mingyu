import { getPersonalCaseById, isSamePersonalCaseRevision } from '../../../web/workspace/cases-store';
import type { MultiCompatData } from '../../../web/workspace/multi-compat';
import { calculateResult, type CalculatedResult, type CompatRetry } from './calculate-result';
import { repromptResult } from './result-calculation-flow';
import type { ResultPageOptions } from './result-state';
import {
  canPublishResult,
  clearAutoStartAi,
  clearQuestionTimer,
  invalidateResultState,
  publishResultSnapshot,
  runResultOperation,
  type ResultSessionRuntime,
  type ResultSessionState,
} from './result-session-runtime';

export interface ResultSessionActionContext {
  state: ResultSessionState;
  rt: ResultSessionRuntime;
  callbacks: () => ResultPageOptions;
  render: () => void;
  markPromptError: () => void;
}

export function startResultLoading(
  state: ResultSessionState,
  rt: ResultSessionRuntime,
  callbacks: () => ResultPageOptions,
  render: () => void,
  keepBoard: boolean,
): void {
  if (keepBoard && state.latestResult) {
    rt.overviewFallback = {
      data: { payload: state.latestPayload, result: state.latestResult },
      raw: state.latestRawPromptText,
      draft: state.lastAppliedQuestion,
    };
  }
  invalidateResultState(state, rt, callbacks, keepBoard);
  state.error = '';
  state.loading = true;
  render();
}

export function executeResultCalculation(
  actionCtx: ResultSessionActionContext,
  retry?: CompatRetry,
  { keepReady = false, initial }: { keepReady?: boolean; initial?: CalculatedResult } = {},
): Promise<void> {
  const { state, rt, callbacks, render, markPromptError } = actionCtx;
  const ctx = state.currentCtx;
  if (!ctx) return Promise.resolve();
  if (!keepReady) {
    startResultLoading(
      state, rt, callbacks, render,
      state.isCompatOverviewMode() && Boolean(
        state.board && (state.board.result.data as MultiCompatData | undefined)?.kind === 'multi-compat',
      ),
    );
  }
  const method = ctx.activeMethod;
  return runResultOperation(state, rt, callbacks, render, async (signal) => {
    while (!signal.aborted) {
      let person = ctx.person;
      const checkRevision = rt.guardPersonalTab && person && rt.owner?.canPublishResult?.() === undefined;
      if (checkRevision && person) {
        const latest = getPersonalCaseById(person.id);
        if (!latest) throw new Error('此档案已删除，请重新选择命主。');
        person = ctx.person = latest;
      }
      const draft = state.questionDraft.trim();
      const version = state.promptOptionsVersion;
      const previousQuestion = rt.overviewFallback?.data.payload.question;
      const question = retry && typeof previousQuestion === 'string' ? previousQuestion : state.buildComposedQuestion(method);
      let data: CalculatedResult;
      try {
        if (initial?.result.method !== undefined && initial.result.method !== method) {
          throw new Error('原盘与所选术数不一致，请核对记录后重新排盘。');
        }
        data = initial ?? await calculateResult(state, ctx, question, signal, retry);
      } catch (error) {
        if (!keepReady || signal.aborted) throw error;
        markPromptError();
        return;
      }
      initial = undefined;
      if (!canPublishResult(rt, signal)) return;
      if (checkRevision && !isSamePersonalCaseRevision(getPersonalCaseById(person?.id), person)) continue;
      const nextDraft = state.questionDraft.trim();
      if (draft !== nextDraft || version !== state.promptOptionsVersion || rt.pendingQuestionChange) {
        rt.pendingQuestionChange = false;
        if (ctx.mode !== 'divination') continue;
        const repromptQuestion = nextDraft === '' && draft ? '' : state.buildComposedQuestion(method);
        let failed = false;
        try {
          data = await repromptResult(state, data.result, data.payload, method, repromptQuestion, signal, data.hecan);
        } catch {
          failed = true;
        }
        if (!canPublishResult(rt, signal)) return;
        if (state.questionDraft.trim() !== nextDraft || version !== state.promptOptionsVersion) {
          initial = data;
          rt.pendingQuestionChange = true;
          continue;
        }
        if (failed) {
          rt.promptDirty = true;
          Object.assign(state, {
            board: { result: data.result, method }, loading: false, latestResult: data.result, latestPayload: data.payload,
          });
          markPromptError();
          return;
        }
      }
      publishResultSnapshot(state, rt, callbacks, render, method, data, nextDraft, {
        person: checkRevision ? person : undefined,
      });
      return;
    }
  });
}

export function refreshResultPrompt(actionCtx: ResultSessionActionContext): Promise<void> {
  const { state, rt, callbacks, render, markPromptError } = actionCtx;
  clearQuestionTimer(rt);
  clearAutoStartAi(state, rt);
  const ctx = state.currentCtx;
  if (!ctx) return Promise.resolve();
  const method = ctx.activeMethod;
  const chart = state.latestResult;
  const draft = state.questionDraft.trim();
  if (state.isCompatOverviewMode()) return executeResultCalculation(actionCtx, undefined, { keepReady: Boolean(chart) });
  if (!chart) {
    rt.pendingQuestionChange = true;
    return Promise.resolve();
  }
  if ((method === 'minglu' && ctx.mode !== 'divination') || !chart.data ||
      (state.isPersonalHecanMode(method) && state.latestHecanIncludeClassics !== state.includeClassics)) {
    if (ctx.mode !== 'divination') return executeResultCalculation(actionCtx, undefined, { keepReady: true });
    markPromptError();
    return Promise.resolve();
  }
  const question = state.buildComposedQuestion(method);
  return runResultOperation(state, rt, callbacks, render, async (signal) => {
    const payload = state.latestPayload;
    const isCurrent = () => canPublishResult(rt, signal) && state.questionDraft.trim() === draft;
    try {
      const data = await repromptResult(state, chart, payload, method, question, signal);
      if (isCurrent()) publishResultSnapshot(state, rt, callbacks, render, method, data, draft, { preserveBoard: true });
    } catch {
      if (isCurrent()) markPromptError();
    }
  });
}
