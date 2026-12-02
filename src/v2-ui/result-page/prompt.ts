import { methodLabels, type Method } from '../../method-meta';
import { runRepromptInBackground } from '../../workers/calc-runner';
import { isWebAiEnabled } from '../../web-ai';
import { setTransientFortuneTimingMode, type FortuneTimingMode } from '../../router-model/fortune-scope';
import { closeQuestionInspirationModal, openQuestionInspirationModal } from '../inspiration-modals';
import { inferInspirationMode } from '../supplementary-info';
import { getResultQuestionDraft, supportsUiClassicsTier, type PromptDensityTier, type ResultPageOptions, type ResultState } from './state';
import type { ResultBoard } from './board';
import { supportsResultTimingMode } from './calculation';
import { createPromptContext } from './prompt-context';
import { createPromptShare } from './prompt-share';
import {
  buildPromptFollowUps, buildRepromptOptions, buildRepromptRequest,
  estimatePromptTokens, resolveResultQuestion, transformResultPrompt,
} from './prompt-transform';

type ResultSnapshot = NonNullable<ResultState['latestResult']>;

export function buildResultPageRepromptRequest(
  method: Method,
  question: string,
  currentTime: string,
  state: Pick<ResultState, 'latestPayload'> & { latestResult: ResultSnapshot },
  promptOptions: Record<string, unknown>,
): Record<string, unknown> {
  return buildRepromptRequest(method, question, {
    currentTime,
    data: state.latestResult.data,
    timeBasis: state.latestResult.timeBasis,
    promptOptions: state.latestResult.promptOptions,
    outputLanguage: state.latestResult.outputLanguage,
  }, state.latestPayload.outputLanguage, promptOptions);
}

const PROMPT_TIERS: ReadonlyArray<{ id: PromptDensityTier; label: string; hint: string }> = [
  { id: 'brief', label: '精简', hint: '仅保留核心盘面事实，约省 45%~60% 字数' },
  { id: 'standard', label: '标准', hint: '平衡完整盘面与字数' },
  { id: 'deep', label: '典籍', hint: '附带已核验经典古籍原文依据' },
];

function element<K extends keyof HTMLElementTagNameMap>(tag: K, className: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  return node;
}

export function createResultPrompt(
  options: ResultPageOptions,
  state: ResultState,
  board: ResultBoard,
  loadAndRenderActiveTab: () => Promise<void>,
) {
  const inspirationBtn = element('button', 'workspace-prompt-inspiration-btn');
  inspirationBtn.type = 'button';
  inspirationBtn.textContent = '✦ 问题灵感';
  const context = createPromptContext(state, inspirationBtn, regeneratePromptForQuestion, loadAndRenderActiveTab);
  const share = createPromptShare(state);
  const { questionTextarea, divinationCurrentQuestionStrong } = context;
  let activeInspirationKey: number | undefined;
  let pendingQuestionApply = false;
  let lastQuestionRequest: { question: string; token: number } | undefined;
  let displayedQuestion: string | undefined;
  let questionInputTimer: number | undefined;

  inspirationBtn.addEventListener('click', () => {
    const target = state.currentCtx;
    if (!target || state.disposed) return;
    const { activeMethod: method, mode: resultMode, person, partner } = target;
    const targetResult = state.latestResult;
    const targetToken = state.computeToken;
    const mode = inferInspirationMode(method, resultMode === 'personal' ? undefined : resultMode);
    const key = openQuestionInspirationModal({
      method,
      mode,
      compatRelationship: mode === 'compatibility' ? state.compatRelationship : undefined,
      selectedQuestion: state.questionDraft.trim(),
      onSelect: (selected) => {
        const current = state.currentCtx;
        if (state.disposed || activeInspirationKey !== key || current !== target ||
            current.activeMethod !== method || current.mode !== resultMode ||
            current.person?.id !== person?.id || current.partner?.id !== partner?.id ||
            state.latestResult !== targetResult || state.computeToken !== targetToken) return;
        state.questionDraft = selected;
        questionTextarea.value = selected;
        void applyCustomQuestionFromInput();
      },
    });
    activeInspirationKey = key;
  });

  function clearQuestionTimer() {
    if (questionInputTimer !== undefined) window.clearTimeout(questionInputTimer);
    questionInputTimer = undefined;
  }

  function applyChangedQuestion() {
    clearQuestionTimer();
    if (hasQuestionChange()) void applyCustomQuestionFromInput();
  }

  function supersedesQuestionRequest() {
    // A calculation can publish after the input reverts and before blur applies the draft.
    return lastQuestionRequest?.token === state.computeToken &&
      lastQuestionRequest.question !== state.questionDraft.trim();
  }

  function hasQuestionChange() {
    const appliedQuestion = state.isCompatOverviewMode() && state.latestResult
      ? displayedQuestion ?? state.lastAppliedQuestion
      : state.lastAppliedQuestion;
    return state.questionDraft.trim() !== appliedQuestion || supersedesQuestionRequest();
  }

  questionTextarea.addEventListener('input', () => {
    state.questionDraft = questionTextarea.value;
    clearQuestionTimer();
    questionInputTimer = window.setTimeout(applyChangedQuestion, 320);
  });
  questionTextarea.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
      event.preventDefault();
      clearQuestionTimer();
      void applyCustomQuestionFromInput();
    }
  });
  questionTextarea.addEventListener('blur', applyChangedQuestion);

  async function applyCustomQuestionFromInput() {
    if (state.disposed || !state.currentCtx) return;
    const isCompatOverview = state.isCompatOverviewMode();
    pendingQuestionApply = !state.latestResult && !isCompatOverview && !supersedesQuestionRequest();
    if (pendingQuestionApply) return;
    await regeneratePromptForQuestion();
  }

  async function syncPendingQuestionAfterResult() {
    if (!pendingQuestionApply || !state.latestResult) return;
    pendingQuestionApply = false;
    if (hasQuestionChange()) await applyCustomQuestionFromInput();
  }

  const promptWorkbenchLayout = element('div', 'workspace-prompt-layout is-workbench');
  const promptDeliverySection = element('section', 'workspace-ui-surface workspace-prompt-delivery');
  const promptCardHead = element('div', 'workspace-prompt-card-head');
  const promptCardCopy = element('div', 'workspace-prompt-card-copy');
  const promptCardTitle = document.createElement('h3');
  promptCardTitle.textContent = '专属提示词';
  const promptCardMetaPill = element('span', 'workspace-prompt-meta-pill');
  promptCardCopy.append(promptCardTitle, promptCardMetaPill);
  const promptCardHeadRight = element('div', 'workspace-prompt-card-head-right');
  promptCardHead.append(promptCardCopy, promptCardHeadRight);
  const promptHeroCopyHost = element('div', 'workspace-prompt-hero-card');

  const timingSelect = element('select', 'workspace-prompt-timing-select');
  timingSelect.title = '切换附带的大运/流年/流月/流日时间范围';
  timingSelect.setAttribute('aria-label', '岁运时间窗');
  timingSelect.setAttribute('style',
    'height:26px;padding:0 8px;border-radius:8px;border:1px solid var(--border-soft);background:var(--surface-base);color:var(--text-secondary);font-size:11.5px;font-weight:700;cursor:pointer;');
  for (const [value, label] of [
    ['auto', '岁运:自动'], ['natal', '仅看原局'], ['years', '近3年'], ['months', '含流月'], ['days', '含流日'],
  ]) {
    const option = document.createElement('option');
    option.value = value;
    option.textContent = label;
    timingSelect.appendChild(option);
  }
  timingSelect.addEventListener('change', () => {
    if (state.disposed || !state.currentCtx || !supportsResultTimingMode(state.currentCtx.activeMethod)) return;
    state.selectedTimingMode = timingSelect.value as FortuneTimingMode;
    setTransientFortuneTimingMode(state.selectedTimingMode);
    void (state.latestResult ? regeneratePromptForQuestion() : loadAndRenderActiveTab());
  });

  const promptTierPills = element('div', 'workspace-prompt-depth-pills');
  const promptTierBtns = new Map<PromptDensityTier, HTMLButtonElement>();
  for (const { id, label, hint } of PROMPT_TIERS) {
    const btn = element('button', 'workspace-prompt-depth-pill');
    btn.type = 'button';
    btn.textContent = label;
    btn.title = hint;
    btn.addEventListener('click', () => {
      if (state.disposed || state.promptDensityTier === id) return;
      const method = state.currentCtx?.activeMethod ?? 'bazi';
      state.promptDensityTier = id;
      syncPromptTierButtons();
      const needsClassics = state.promptDensityTier === 'deep' && !state.includeClassics;
      if (needsClassics) state.includeClassics = true;
      if (id !== 'deep') state.includeClassics = false;
      if (hasQuestionChange()) {
        void applyCustomQuestionFromInput();
        return;
      }
      if (needsClassics || (getResultQuestionDraft(state) === '' && state.latestPayload.question !== '')) {
        void regeneratePromptForQuestion();
        return;
      }
      if (!state.latestRawPromptText) return;
      const text = transformResultPrompt(state.latestRawPromptText, method, state);
      if (!state.latestResult) {
        showPreview(text);
        return;
      }
      const result = { ...state.latestResult, prompt: { text } };
      commitPromptResult(method, state.latestPayload, result, state.latestRawPromptText);
      publishResult(method, result);
    });
    promptTierBtns.set(id, btn);
    promptTierPills.appendChild(btn);
  }
  promptCardHeadRight.append(timingSelect, promptTierPills);
  syncPromptTierButtons();

  function syncPromptTierButtons(method = state.currentCtx?.activeMethod ?? 'bazi') {
    const hasClassics = supportsUiClassicsTier(method);
    timingSelect.hidden = !supportsResultTimingMode(method);
    timingSelect.value = state.selectedTimingMode;
    if (!hasClassics && state.promptDensityTier === 'deep') state.promptDensityTier = 'standard';
    for (const [id, btn] of promptTierBtns) {
      if (id === 'deep') btn.hidden = !hasClassics;
      const active = state.promptDensityTier === id;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', String(active));
    }
  }

  const preview = element('details', 'workspace-prompt-preview');
  const previewSummary = element('summary', 'workspace-prompt-preview-summary');
  const previewTitle = document.createElement('span');
  previewTitle.textContent = '预览提示词';
  const previewMeta = document.createElement('small');
  previewSummary.append(previewTitle, previewMeta);
  const previewBody = element('div', 'workspace-prompt-preview-body');
  previewBody.setAttribute('aria-live', 'polite');
  const previewText = document.createElement('pre');
  previewBody.appendChild(previewText);
  preview.append(previewSummary, previewBody);
  promptDeliverySection.append(
    promptCardHead, promptHeroCopyHost, context.customDrawerDetails, preview, context.questionComposerHostPrompt,
  );
  promptWorkbenchLayout.append(promptDeliverySection);

  function showPreview(text: string) {
    previewText.textContent = text;
    promptCardMetaPill.textContent = text ? `~${estimatePromptTokens(text)} tok` : '就绪';
    previewMeta.textContent = text ? `${text.length} 字` : '';
  }

  function commitPromptResult(
    method: Method, payload: Record<string, unknown>, result: ResultSnapshot, rawPrompt: string,
    followUps?: ResultState['latestFollowUps'],
  ) {
    if (state.latestResult?.prompt?.text !== result.prompt?.text) share.cancelFeedback();
    state.latestPayload = payload;
    state.latestRawPromptText = rawPrompt;
    state.latestResult = result;
    // 追问胶囊仅透传给在线 AI 解读面板，在首轮 AI 解读完成后展示。
    state.latestFollowUps = followUps ?? (isWebAiEnabled()
      ? buildPromptFollowUps(method, result, state.compatRelationship, state.flowCurrentYear) : []);
    showPreview(result.prompt?.text ?? '');
    share.syncButtons();
  }

  function syncResultPromptDisplay(
    method: Method, payload: Record<string, unknown>, result: ResultSnapshot, questionDraft = state.questionDraft,
    restoredPrompt?: { rawPromptText: string; followUps: ResultState['latestFollowUps'] },
  ) {
    syncPromptTierButtons(method);
    const rawPrompt = restoredPrompt?.rawPromptText ??
      (result.prompt?.text ?? '').replace(/\n*【问题】\n未指定具体问题\s*$/u, '');
    const text = restoredPrompt
      ? result.prompt?.text ?? ''
      : transformResultPrompt(rawPrompt, method, { ...state, questionDraft });
    const displayResult = result.prompt && text !== result.prompt.text ? { ...result, prompt: { text } } : result;
    displayedQuestion = questionDraft.trim();
    commitPromptResult(method, payload, displayResult, rawPrompt, restoredPrompt?.followUps);
    const hecanLabel = state.isPersonalHecanMode(method) ? state.getHecanDisplayLabel() : undefined;
    divinationCurrentQuestionStrong.textContent = resolveResultQuestion(method, payload, questionDraft, state.currentCtx, hecanLabel);
    return displayResult;
  }

  function publishResult(method: Method, result: ResultSnapshot) {
    options.onActiveResultChange?.(method, state.latestPayload, { ...result, followUps: state.latestFollowUps }, state.getResultViewState());
  }

  async function regeneratePromptForQuestion() {
    const target = state.currentCtx;
    if (state.disposed || !target) return;
    const isCompatOverview = state.isCompatOverviewMode();
    if (!isCompatOverview && !state.latestResult && !supersedesQuestionRequest()) return;
    const { activeMethod: method, person } = target;
    const baseQ = state.questionDraft.trim();
    const question = state.buildComposedQuestion(method);
    const hasExplicitQuestion = getResultQuestionDraft(state) !== undefined;
    const isCurrent = (token: number) => !state.disposed && state.currentCtx === target &&
      target.activeMethod === method && state.computeToken === token && state.questionDraft.trim() === baseQ;
    const markQuestionApplied = () => {
      if (hasExplicitQuestion) target.question = question;
      state.lastAppliedQuestion = baseQ;
    };
    const recalculate = async () => {
      const previousResult = state.latestResult;
      const previousPayload = state.latestPayload;
      const pending = loadAndRenderActiveTab();
      const token = state.computeToken;
      lastQuestionRequest = { question: baseQ, token };
      await pending;
      if (isCurrent(token) && state.latestResult &&
          (state.latestResult !== previousResult || state.latestPayload !== previousPayload) &&
          state.latestPayload.question === question) {
        markQuestionApplied();
      }
    };
    if (isCompatOverview) return recalculate();

    const isHecan = state.isPersonalHecanMode(method);
    const nextPayload = () => state.applyExplicitClassicsOption(method, {
      ...state.latestPayload,
      question,
    });

    if (isHecan && person && Object.keys(state.latestHecanComputedMap).length > 0) {
      if (state.latestHecanIncludeClassics !== state.includeClassics) return recalculate();
      const token = ++state.computeToken;
      lastQuestionRequest = { question: baseQ, token };
      const hecan = await import('../multi-hecan').catch(() => undefined);
      if (!isCurrent(token)) return;
      if (!hecan) return recalculate();
      const assembled = hecan.assembleMultiHecanResult({
        person, selectedSystems: state.selectedHecanSystems, computedMap: state.latestHecanComputedMap,
        omitted: state.latestHecanOmitted, question,
        options: { flowYear: state.selectedFlowYear, includeClassics: state.includeClassics },
      });
      const display = syncResultPromptDisplay(method, nextPayload(), assembled, baseQ);
      markQuestionApplied();
      publishResult(method, display);
      return;
    }

    if (state.latestResult?.data && method !== 'minglu') {
      const token = ++state.computeToken;
      lastQuestionRequest = { question: baseQ, token };
      const resultCurrentTime = state.latestResult.currentTime ?? new Date().toISOString();
      try {
        const promptOptions = buildRepromptOptions(method, baseQ, state.supplementary, state.includeClassics, state.latestResult.promptOptions);
        const repromptReq = buildResultPageRepromptRequest(
          method, question, resultCurrentTime,
          { latestPayload: state.latestPayload, latestResult: state.latestResult }, promptOptions,
        );
        const { prompt } = await runRepromptInBackground<{ prompt?: { text: string } }>(repromptReq);
        if (!isCurrent(token)) return;
        syncPromptTierButtons(method);
        const rawPrompt = prompt?.text ?? '';
        const text = transformResultPrompt(rawPrompt, method, { ...state, questionDraft: baseQ });
        const updatedResult = { ...state.latestResult, currentTime: resultCurrentTime, prompt: prompt && { text } };
        const payload = nextPayload();
        commitPromptResult(method, payload, updatedResult, rawPrompt);
        markQuestionApplied();
        divinationCurrentQuestionStrong.textContent = resolveResultQuestion(
          method, payload, baseQ, target, isHecan ? state.getHecanDisplayLabel() : undefined,
        );
        board.refreshReport(updatedResult, method, question, token);
        publishResult(method, updatedResult);
        return;
      } catch {
        if (!isCurrent(token)) return;
        // 占卜盘禁止回退重算以免覆盖原本随机抽得的卦象/牌阵
        if (target.mode === 'divination') return;
      }
    }
    await recalculate();
  }

  function clearResultPreview() {
    share.clearPreview();
    showPreview('');
    syncPromptTierButtons();
  }

  function cancelPendingWork() {
    pendingQuestionApply = false;
    lastQuestionRequest = undefined;
    const key = activeInspirationKey;
    activeInspirationKey = undefined;
    clearQuestionTimer();
    context.cancelPendingWork();
    share.cancelFeedback();
    if (key !== undefined) closeQuestionInspirationModal(key);
  }

  return { questionTextarea, divinationCurrentQuestionStrong,
    get displayedQuestion() { return displayedQuestion; },
    contextExtractBar: context.contextExtractBar, contextExtractHostPrompt: context.contextExtractHostPrompt,
    questionComposerBox: context.questionComposerBox, questionComposerHostPrompt: context.questionComposerHostPrompt,
    syncContextExtractBar: context.syncContextExtractBar, syncGuideState: context.syncGuideState,
    dockCopyBtn: share.dockCopyBtn,
    externalShareBar: share.externalShareBar,
    deliveryCopyBtn: share.deliveryCopyBtn,
    promptHeroCopyHost, promptWorkbenchLayout, promptDeliverySection,
    syncResultPromptDisplay, syncPendingQuestionAfterResult, syncPromptTierButtons, cancelPendingWork, clearResultPreview,
    get guideDrawerOpen() { return context.guideDrawerOpen; },
    set guideDrawerOpen(value: boolean) { context.guideDrawerOpen = value; },
  };
}

export type ResultPrompt = ReturnType<typeof createResultPrompt>;
