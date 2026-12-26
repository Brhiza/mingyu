import type { Method } from '../../../method-meta';
import type { PersonalCase } from '../../../web/workspace/cases-store';
import { loadGlobalRules } from '../../../web/web-settings';
import { isWebAiConfigured, isWebAiEnabled } from '../../../web/web-ai-core';
import { buildResultPageInputKey, type CalculatedResult } from './calculate-result';
import { buildPromptFollowUps, stripDefaultResultQuestion, transformResultPrompt } from './result-prompt';
import {
  calculatedPersonalCase,
  createResultState,
  getResultQuestionDraft,
  type ResultPageContext,
  type ResultPageOptions,
  type ResultPublicationContext,
  type ResultState,
} from './result-state';

export type Snapshot = CalculatedResult['result'];
export type ResultMode = ResultPageContext['mode'];
export type ResultTab = Method | 'overview';

export interface ResultSessionState extends ResultState {
  mode?: ResultMode;
  activeMethod: Method;
  board: { result: Snapshot; method: Method } | null;
  loading: boolean;
  error: string;
  promptError: boolean;
  mobileAssistantOpen: boolean;
  contextKey: number;
  readingRevision: number;
  autoStartAiToken: number;
  autoStartAiPending: boolean;
}

export interface ResultSessionRuntime {
  owner: ResultPublicationContext | undefined;
  active: { controller: AbortController; completion: Promise<void> } | undefined;
  debounce: ReturnType<typeof setTimeout> | undefined;
  compatTimer: ReturnType<typeof setTimeout> | undefined;
  guardPersonalTab: boolean;
  promptDirty: boolean;
  pendingQuestionChange: boolean;
  pendingAutoStartAi: boolean;
  autoStartSeq: number;
  overviewFallback: { data: CalculatedResult; raw: string; draft: string } | undefined;
}

export function createInitialResultSessionState(): ResultSessionState {
  return Object.assign(createResultState(), {
    mode: undefined,
    activeMethod: 'bazi' as Method,
    board: null,
    loading: false,
    error: '',
    promptError: false,
    mobileAssistantOpen: false,
    contextKey: 0,
    readingRevision: 0,
    autoStartAiToken: 0,
    autoStartAiPending: false,
  });
}

export function createResultSessionRuntime(): ResultSessionRuntime {
  return {
    owner: undefined,
    active: undefined,
    debounce: undefined,
    compatTimer: undefined,
    guardPersonalTab: false,
    promptDirty: false,
    pendingQuestionChange: false,
    pendingAutoStartAi: false,
    autoStartSeq: 0,
    overviewFallback: undefined,
  };
}

export function clearAutoStartAi(state: ResultSessionState, rt: ResultSessionRuntime): void {
  rt.pendingAutoStartAi = false;
  state.autoStartAiToken = 0;
  state.autoStartAiPending = false;
}

export function clearQuestionTimer(rt: ResultSessionRuntime): void {
  clearTimeout(rt.debounce);
  rt.debounce = undefined;
}

export function cancelResultOperations(rt: ResultSessionRuntime): void {
  clearQuestionTimer(rt);
  clearTimeout(rt.compatTimer);
  rt.compatTimer = undefined;
  rt.active?.controller.abort();
  rt.active = undefined;
}

export function canPublishResult(rt: ResultSessionRuntime, signal: AbortSignal): boolean {
  return !signal.aborted && rt.owner?.canPublishResult?.() !== false;
}

export function invalidateResultState(
  state: ResultSessionState,
  rt: ResultSessionRuntime,
  callbacks: () => ResultPageOptions,
  keepBoard = false,
): void {
  Object.assign(state, {
    latestPayload: {},
    schoolOverride: undefined,
    latestResult: null,
    latestRawPromptText: '',
    latestFollowUps: [],
    promptError: false,
    readingRevision: state.readingRevision + 1,
  });
  if (!keepBoard) {
    state.board = null;
    rt.overviewFallback = undefined;
  }
  callbacks().onResultInvalidated?.(rt.owner);
}

export function prepareResultTransition(
  state: ResultSessionState,
  rt: ResultSessionRuntime,
  callbacks: () => ResultPageOptions,
  setMobileAssistantOpen: (open: boolean) => void,
  mode?: ResultMode,
  method?: Method,
  nextOwner?: ResultPublicationContext,
): void {
  cancelResultOperations(rt);
  rt.owner = nextOwner;
  const autoAi = Boolean(nextOwner?.autoStartAi && isWebAiEnabled() && isWebAiConfigured());
  rt.pendingAutoStartAi = autoAi;
  Object.assign(state, {
    currentCtx: null,
    mode,
    activeMethod: method ?? 'bazi',
    loading: Boolean(mode),
    error: '',
    latestHecanComputedMap: {},
    latestHecanOmitted: [],
    contextKey: state.contextKey + 1,
    autoStartAiToken: 0,
    autoStartAiPending: autoAi,
  });
  rt.guardPersonalTab = false;
  rt.promptDirty = false;
  rt.pendingQuestionChange = false;
  invalidateResultState(state, rt, callbacks);
  setMobileAssistantOpen(autoAi);
}

export function publishResultSnapshot(
  state: ResultSessionState,
  rt: ResultSessionRuntime,
  callbacks: () => ResultPageOptions,
  render: () => void,
  method: Method,
  { payload, result, hecan }: CalculatedResult,
  draft: string,
  opts: { preserveBoard?: boolean; raw?: string; person?: PersonalCase } = {},
): void {
  const raw = opts.raw ?? stripDefaultResultQuestion(result.prompt?.text ?? '');
  const text = opts.raw === undefined ? transformResultPrompt(raw, method, { ...state, questionDraft: draft })
    : result.prompt?.text ?? '';
  const display = { ...result, prompt: result.prompt && { text } };
  const publishedPayload = opts.person ? { ...payload, [calculatedPersonalCase]: opts.person } : payload;
  const followUps = text ? buildPromptFollowUps(method, result, state.compatRelationship, state.flowCurrentYear) : [];
  // A case switch can fail during its storage commit. Keep the new display private until accepted.
  const operation = rt.active;
  const accepted = callbacks().onActiveResultChange?.(
    method, publishedPayload, { ...display, followUps }, state.getResultViewState(), rt.owner,
  );
  if (accepted === false || rt.active !== operation) return;

  if (hecan) {
    state.latestHecanComputedMap = hecan.computedMap;
    state.latestHecanOmitted = hecan.omitted;
    state.latestHecanIncludeClassics = state.includeClassics;
  }
  if (state.latestResult?.prompt?.text !== text) state.readingRevision++;
  Object.assign(state, {
    latestRawPromptText: raw,
    latestResult: display,
    latestPayload: publishedPayload,
    latestFollowUps: followUps,
    lastAppliedQuestion: draft,
    promptError: false,
    loading: false,
  });
  if (state.currentCtx && typeof payload.question === 'string' && getResultQuestionDraft(state) !== undefined) {
    state.currentCtx.question = payload.question;
  }
  if (!opts.preserveBoard) {
    state.board = { result, method };
  } else if (state.currentCtx?.mode === 'personal' && !state.isPersonalHecanMode(method)) {
    state.resultCache.set(buildResultPageInputKey(method, publishedPayload, loadGlobalRules().prompt, state), {
      payload: publishedPayload,
      result,
    });
  }
  rt.promptDirty = false;
  rt.overviewFallback = undefined;
  if (rt.pendingAutoStartAi && text.trim()) {
    rt.pendingAutoStartAi = false;
    state.autoStartAiPending = false;
    state.autoStartAiToken = ++rt.autoStartSeq;
  } else if (state.autoStartAiPending) {
    state.autoStartAiPending = false;
  }
  render();
}

export function runResultOperation(
  state: ResultSessionState,
  rt: ResultSessionRuntime,
  callbacks: () => ResultPageOptions,
  render: () => void,
  work: (signal: AbortSignal) => Promise<void>,
): Promise<void> {
  cancelResultOperations(rt);
  const controller = new AbortController();
  // Let the caller update the visible state before work starts, even for a cached chart.
  const operation = {
    controller,
    completion: Promise.resolve().then(() => {
      controller.signal.throwIfAborted();
      return work(controller.signal);
    }).catch((error: unknown) => {
      if (controller.signal.aborted) return;
      clearAutoStartAi(state, rt);
      state.error = error instanceof Error && /[\u3400-\u9fff]/.test(error.message)
        ? error.message : '盘面加载失败，请核对出生资料后重试。';
      if (rt.overviewFallback) {
        const { data, raw, draft } = rt.overviewFallback;
        publishResultSnapshot(state, rt, callbacks, render, state.activeMethod, data, draft, { preserveBoard: true, raw });
      }
      state.loading = false;
      render();
    }).finally(() => {
      if (rt.active === operation) rt.active = undefined;
    }),
  };
  rt.active = operation;
  return operation.completion;
}
