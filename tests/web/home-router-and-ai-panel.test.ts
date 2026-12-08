import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import React, { createElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { AgentChatPanel } from '../../src/app/components/AgentChatPanel';
import { HomePage } from '../../src/app/components/HomePage';
import { LivePromptAiDock } from '../../src/app/components/LivePromptAiDock';
import { SingleChartAiPanel } from '../../src/app/components/SingleChartAiPanel';
import { ChartAiReadingPanel } from '../../src/app/components/shared/ChartAiReadingPanel';
import { FortuneAiReportSection } from '../../src/app/components/fortune/FortuneAiReportSection';
import { TimeReverseResultPanel } from '../../src/app/components/time-reverse/TimeReverseResultPanel';
import { useResultCalculation } from '../../src/app/components/result/useResultCalculation';
import { applyLocalAgentRecommendationAction } from '../../src/app/workspace-agent-actions';
import { createEmptyAgentSession, type AgentChatSession } from '../../src/web/web-agent-storage';
import { setWebAiEnabled, setWebAiMode, writeWebAiConfig } from '../../src/web/web-ai';
import { createDefaultPersonalCase } from '../../src/web/workspace/case-codec';
import { SINGLE_READINGS_STORAGE_KEY } from '../../src/web/workspace/single-reading-storage';

function createMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.get(key) ?? null;
    },
    key(index: number) {
      return [...map.keys()][index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, String(value));
    },
  };
}

function installBrowserEnv(t: TestContext, aiConfigured: boolean) {
  const localStorage = createMemoryStorage();
  const prevWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const mockWindow = {
    localStorage,
    innerWidth: 1280,
    innerHeight: 800,
    matchMedia: () => ({
      matches: false,
      addEventListener() {},
      removeEventListener() {},
    }),
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent() {
      return true;
    },
  };
  Object.defineProperty(globalThis, 'window', { value: mockWindow, configurable: true });
  t.after(() => {
    if (prevWindow) Object.defineProperty(globalThis, 'window', prevWindow);
    else Reflect.deleteProperty(globalThis, 'window');
  });

  if (aiConfigured) {
    writeWebAiConfig({
      baseUrl: 'https://api.example.com/v1',
      apiKey: 'sk-test',
      model: 'gpt-test',
    });
    setWebAiEnabled(true);
  }
}

const noop = () => {};

test('首页即使已配置并启用自定义 AI 也始终走本地智能路由且不展示历史聊天气泡', (t) => {
  installBrowserEnv(t, true);
  const session: AgentChatSession = {
    ...createEmptyAgentSession(null),
    title: '旧会话标题',
    messages: [
      { id: 'u1', role: 'user', content: '历史问题内容', createdAt: '2026-12-01T00:00:00Z' },
      { id: 'a1', role: 'assistant', content: '历史回复内容', createdAt: '2026-12-01T00:00:01Z', toolTraces: [], status: 'done' },
    ],
  };

  const panelHtml = renderToStaticMarkup(
    createElement(AgentChatPanel, {
      variant: 'home-hero',
      session,
      cases: [],
      isRunning: false,
      statusText: '',
      onSendMessage: noop,
      onStop: noop,
      onNewChat: noop,
      onSelectAttachedCase: noop,
      onOpenConnect: noop,
      onOpenVisualResult: noop,
      onApplyLocalAgentRecommendation: noop,
    }),
  );

  assert.ok(panelHtml.includes('aria-label="智能路由"'));
  assert.ok(panelHtml.includes('今天想问什么？'));
  assert.ok(panelHtml.includes('输入想问的事，或贴入生辰…'));
  assert.equal(panelHtml.includes('历史问题内容'), false);
  assert.equal(panelHtml.includes('历史回复内容'), false);

  const homeHtml = renderToStaticMarkup(
    createElement(HomePage, {
      caseCount: 0,
      onOpenChartInput: noop,
      onOpenCasesDrawer: noop,
      onOpenCustomShortcutTarget: noop,
      agentChat: {
        session,
        cases: [],
        isRunning: false,
        statusText: '',
        onSendMessage: noop,
        onStop: noop,
        onNewChat: noop,
        onSelectAttachedCase: noop,
        onOpenConnect: noop,
        onOpenVisualResult: noop,
        onApplyLocalAgentRecommendation: noop,
      },
    }),
  );

  assert.ok(homeHtml.includes('data-testid="desktop-home-core"'));
  assert.ok(homeHtml.includes('data-testid="mobile-home-shortcuts"'));
  assert.equal(homeHtml.includes('历史回复内容'), false);

  // 独立 /chat 对话详情页仍完整保留多轮聊天消息视图
  const chatPageHtml = renderToStaticMarkup(
    createElement(AgentChatPanel, {
      variant: 'full-page',
      session,
      cases: [],
      isRunning: false,
      statusText: '',
      onSendMessage: noop,
      onStop: noop,
      onNewChat: noop,
      onSelectAttachedCase: noop,
      onOpenConnect: noop,
      onOpenVisualResult: noop,
    }),
  );
  assert.ok(chatPageHtml.includes('aria-label="对话详情"'));
  assert.ok(chatPageHtml.includes('旧会话标题'));
  assert.ok(chatPageHtml.includes('输入想问的事…'));
});

test('启用 AI 后结果页与占卜工作舱替换掉提示词与补充背景，仅保留极简复制提示词按钮', (t) => {
  installBrowserEnv(t, true);

  const workbenchSource = readFileSync(
    join(process.cwd(), 'src/app/components/result/ResultWorkbench.tsx'),
    'utf8',
  );
  assert.equal(workbenchSource.includes('<ResultPromptDrawer session={session} share={share} hidden={ai}'), false);
  assert.ok(workbenchSource.includes('<ResultPromptDrawer session={session} share={share} hidden={false}'));
  assert.equal(workbenchSource.includes('ResultPromptContext'), false);
  assert.equal(workbenchSource.includes('action={!ai &&'), false);

  const singleHtml = renderToStaticMarkup(
    createElement(SingleChartAiPanel, {
      prompt: '测试命盘提示词',
      method: 'bazi',
      onConfigure: noop,
    }),
  );
  assert.ok(singleHtml.includes('整体解读当前盘面'));
  assert.equal(singleHtml.includes('补充背景'), false);

  const dockAiHtml = renderToStaticMarkup(
    createElement(LivePromptAiDock, {
      method: 'liuyao',
      rawPromptText: '测试六爻提示词',
      question: '',
      onChangeQuestion: noop,
      promptTier: 'standard',
      onChangePromptTier: noop,
      supportsClassics: true,
      isUpdatingPrompt: false,
      boardSignature: 'sig-1',
    }),
  );
  assert.ok(dockAiHtml.includes('AI 对话'));
  assert.ok(dockAiHtml.includes('复制提示词'));
  assert.equal(dockAiHtml.includes('提示词详略'), false);
  assert.equal(dockAiHtml.includes('补充背景'), false);
  assert.equal(dockAiHtml.includes('补充性别 / 出生日期'), false);
  assert.equal(dockAiHtml.includes('预览提示词'), false);

  const fortuneAiHtml = renderToStaticMarkup(
    createElement(FortuneAiReportSection, {
      aiReady: true,
      promptText: '测试运势提示词',
      computing: false,
      aiStatus: '',
      aiStreaming: false,
      aiMessages: [],
      followupDraft: '',
      onChangeFollowupDraft: noop,
      onGenerateReport: noop,
      onStopStreaming: noop,
      onClearReport: noop,
      onSendFollowup: noop,
    }),
  );
  assert.ok(fortuneAiHtml.includes('AI 运势对话'));
  assert.ok(fortuneAiHtml.includes('复制提示词'));
  assert.equal(fortuneAiHtml.includes('复制到常用 AI'), false);

  const reverseAiHtml = renderToStaticMarkup(
    createElement(TimeReverseResultPanel, {
      outputSectionRef: { current: null },
      generatedPrompt: '测试逆推提示词',
      webAiEnabled: true,
      outputTab: 'ai',
      onChangeOutputTab: noop,
      aiConfigured: true,
      aiModelName: 'gpt-test',
      isStreaming: false,
      isComputing: false,
      aiStatus: '',
      visibleMessages: [],
      streamingContent: '',
      followupDraft: '',
      onChangeFollowupDraft: noop,
      onStopStreaming: noop,
      onStartAiFromPrompt: noop,
      onSendFollowup: noop,
      candidatesResult: null,
      draftKnown: {
        gender: 'male',
        calendarType: 'solar',
        year: 1995,
        month: 1,
        day: 1,
        isLeapMonth: false,
        birthPlace: '',
        useTrueSolarTime: false,
        profile: { appearance: '', personality: '', siblings: '', parents: '' },
        milestones: [],
        extraNote: '',
      },
      onApplyShichen: noop,
    }),
  );
  assert.ok(reverseAiHtml.includes('AI 逆推解读'));
  assert.ok(reverseAiHtml.includes('复制提示词'));
  assert.equal(reverseAiHtml.includes('约 7 字'), false);
});

test('未启用 AI 时占卜工作舱、运势与时辰逆推保留完整提示词页面', (t) => {
  installBrowserEnv(t, false);

  const dockPromptHtml = renderToStaticMarkup(
    createElement(LivePromptAiDock, {
      method: 'liuyao',
      rawPromptText: '测试六爻提示词',
      question: '',
      onChangeQuestion: noop,
      promptTier: 'standard',
      onChangePromptTier: noop,
      supportsClassics: true,
      isUpdatingPrompt: false,
      boardSignature: 'sig-2',
    }),
  );
  assert.ok(dockPromptHtml.includes('专属提示词'));
  assert.ok(dockPromptHtml.includes('提示词详略'));
  assert.ok(dockPromptHtml.includes('预览提示词'));
  assert.ok(dockPromptHtml.includes('补充背景'));

  const fortunePromptHtml = renderToStaticMarkup(
    createElement(FortuneAiReportSection, {
      aiReady: false,
      promptText: '测试运势提示词',
      computing: false,
      aiStatus: '',
      aiStreaming: false,
      aiMessages: [],
      followupDraft: '',
      onChangeFollowupDraft: noop,
      onGenerateReport: noop,
      onStopStreaming: noop,
      onClearReport: noop,
      onSendFollowup: noop,
    }),
  );
  assert.ok(fortunePromptHtml.includes('AI 提示词'));
  assert.ok(fortunePromptHtml.includes('复制提示词'));

  const reversePromptHtml = renderToStaticMarkup(
    createElement(TimeReverseResultPanel, {
      outputSectionRef: { current: null },
      generatedPrompt: '测试逆推提示词',
      webAiEnabled: false,
      outputTab: 'prompt',
      onChangeOutputTab: noop,
      aiConfigured: false,
      aiModelName: '',
      isStreaming: false,
      isComputing: false,
      aiStatus: '',
      visibleMessages: [],
      streamingContent: '',
      followupDraft: '',
      onChangeFollowupDraft: noop,
      onStopStreaming: noop,
      onStartAiFromPrompt: noop,
      onSendFollowup: noop,
      candidatesResult: null,
      draftKnown: {
        gender: 'male',
        calendarType: 'solar',
        year: 1995,
        month: 1,
        day: 1,
        isLeapMonth: false,
        birthPlace: '',
        useTrueSolarTime: false,
        profile: { appearance: '', personality: '', siblings: '', parents: '' },
        milestones: [],
        extraNote: '',
      },
      onApplyShichen: noop,
    }),
  );
  assert.ok(reversePromptHtml.includes('时辰逆推提示词'));
  assert.ok(reversePromptHtml.includes('约 7 字'));
});

function createHookRunner() {
  const slots: any[] = [];
  const pending: Array<() => void> = [];
  const cleanups = new Map<number, () => void>();
  let cursor = 0;
  function useMemo<T>(fn: () => T, deps?: readonly unknown[]) {
    const index = cursor++;
    const prev = slots[index];
    if (prev && deps && deps.length === prev.deps?.length && deps.every((d, i) => Object.is(d, prev.deps[i]))) {
      return prev.value as T;
    }
    const value = fn();
    slots[index] = { deps, value };
    return value;
  }
  function useEffect(effect: () => (() => void) | void, deps?: readonly unknown[]) {
    const index = cursor;
    useMemo(() => pending.push(() => {
      cleanups.get(index)?.();
      const dispose = effect();
      if (dispose) cleanups.set(index, dispose);
      else cleanups.delete(index);
    }), deps);
  }
  const hooks = {
    useContext: () => ({ close() {} }),
    useEffect,
    useLayoutEffect: useEffect,
    useMemo,
    useCallback: <T>(fn: T, deps?: readonly unknown[]) => useMemo(() => fn, deps),
    useRef: <T>(current: T) => useMemo(() => ({ current }), []),
    useState<T>(initial: T | (() => T)) {
      const index = cursor++;
      if (!(index in slots)) slots[index] = typeof initial === 'function' ? (initial as () => T)() : initial;
      return [slots[index], (next: T | ((cur: T) => T)) => {
        slots[index] = typeof next === 'function' ? (next as (cur: T) => T)(slots[index]) : next;
      }];
    },
    useSyncExternalStore: (_: unknown, getSnapshot: () => unknown) => getSnapshot(),
  };
  const dispatcher = (React as unknown as { __CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE: { H: unknown } })
    .__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE;
  return {
    render<T>(fn: () => T): T {
      cursor = 0;
      const prev = dispatcher.H;
      dispatcher.H = hooks;
      try {
        const result = fn();
        for (const run of pending.splice(0)) run();
        return result;
      } finally {
        dispatcher.H = prev;
      }
    },
    dispose() {
      for (const cleanup of cleanups.values()) cleanup();
      slots.length = 0;
      cleanups.clear();
    },
  };
}

function findNodeProps(tree: unknown, match: (props: Record<string, any>) => boolean): Record<string, any> | undefined {
  if (Array.isArray(tree)) {
    for (const child of tree) {
      const found = findNodeProps(child, match);
      if (found) return found;
    }
  } else if (tree && typeof tree === 'object' && 'props' in tree) {
    const props = (tree as { props: Record<string, any> }).props;
    return match(props) ? props : findNodeProps(props.children, match);
  }
}

test('applyLocalAgentRecommendationAction 在 autoStartAi 为 true 时透传自动开聊、年份、求测人背景与运势周期', async (t) => {
  installBrowserEnv(t, true);
  const openedResults: any[] = [];
  const quickCasts: any[] = [];
  const fortuneOpens: any[] = [];
  const pendingChartQuestionRef = { current: '' };
  const pendingChartAutoAiRef = { current: false };
  const seededPerson = createDefaultPersonalCase({ id: 'seed-1', name: '默认命主', gender: 'male' });

  const makeDeps = () => ({
    isCurrent: () => true,
    seededPerson,
    compatRelationship: 'general' as const,
    pendingChartQuestionRef,
    pendingChartAutoAiRef,
    setPartnerSeed: noop,
    setCompatRelationship: noop,
    setCompatibilityMethod: noop,
    setPreferredPersonalChartTab: noop,
    openHomeTileWorkbench: noop,
    executeDivination: async () => {},
    quickExecuteHomeTile: async (method: string, q?: string, nums?: number[], opts?: { autoStartAi?: boolean }) => {
      quickCasts.push({ method, q, nums, opts });
    },
    onOpenFortuneAutoAi: (opts: unknown) => {
      fortuneOpens.push(opts);
    },
    navigateToRoute: noop,
    openResult: async (ctx: unknown) => {
      openedResults.push(ctx);
    },
  });

  // 1. 个人命盘 + 显式流年
  await applyLocalAgentRecommendationAction(makeDeps(), {
    method: 'bazi',
    query: '2027年事业走势如何',
    profiles: [{
      year: 1995, month: 8, day: 12, calendarType: 'solar', timeKind: 'exact', timeIndex: 1,
      hour: 2, minute: 0, second: 0, gender: 'female', summary: '1995-08-12 02:00 女',
    }],
    isTwoPerson: false,
    structured: {},
    explicitYear: 2027,
    autoStartAi: true,
  });
  assert.equal(openedResults[0]?.mode, 'personal');
  assert.equal(openedResults[0]?.autoStartAi, true);
  assert.equal(openedResults[0]?.viewState?.flowYear, 2027);

  // 2. 双人合盘 + 显式流年
  await applyLocalAgentRecommendationAction(makeDeps(), {
    method: 'bazi-synastry',
    query: '2026年感情契合度',
    profiles: [
      { year: 1995, month: 5, day: 1, calendarType: 'solar', timeKind: 'exact', timeIndex: 4, hour: 8, minute: 0, second: 0, gender: 'male', summary: '男' },
      { year: 1997, month: 9, day: 15, calendarType: 'solar', timeKind: 'exact', timeIndex: 6, hour: 12, minute: 0, second: 0, gender: 'female', summary: '女' },
    ],
    isTwoPerson: true,
    relationship: 'love',
    structured: {},
    explicitYear: 2026,
    autoStartAi: true,
  });
  assert.equal(openedResults[1]?.mode, 'compatibility');
  assert.equal(openedResults[1]?.autoStartAi, true);
  assert.equal(openedResults[1]?.viewState?.flowYear, 2026);
  assert.equal(openedResults[1]?.viewState?.relationship, 'love');

  // 3. 占卜起卦携带提取出的求测人性别与出生年份
  await applyLocalAgentRecommendationAction(makeDeps(), {
    method: 'liuyao',
    query: '这次面试能过吗',
    profiles: [{
      year: 1998, month: 3, day: 20, calendarType: 'solar', timeKind: 'unknown', timeIndex: 'unknown',
      gender: 'female', summary: '1998年女',
    }],
    isTwoPerson: false,
    structured: {},
    autoStartAi: true,
  });
  assert.equal(quickCasts[0]?.method, 'liuyao');
  assert.equal(quickCasts[0]?.opts?.autoStartAi, true);
  assert.ok(quickCasts[0]?.q?.includes('这次面试能过吗'));
  assert.ok(quickCasts[0]?.q?.includes('性别：女'));
  assert.ok(quickCasts[0]?.q?.includes('出生年：1998年'));

  // 4. 运势直达并触发自动开聊
  await applyLocalAgentRecommendationAction(makeDeps(), {
    method: 'fortune',
    query: '今年整体运势如何',
    profiles: [],
    isTwoPerson: false,
    structured: {},
    fortuneScope: 'yearly',
    autoStartAi: true,
  });
  assert.deepEqual(fortuneOpens[0], { scope: 'yearly', question: '今年整体运势如何', autoStartAi: true });
});

test('SingleChartAiPanel 收到 autoStartToken 时自动且仅发起一次 AI 请求，并展示初始提问气泡', async (t) => {
  installBrowserEnv(t, true);
  assert.equal(setWebAiMode('custom', true), true);
  assert.equal(writeWebAiConfig({ baseUrl: 'https://model.example/v1', apiKey: 'sk-test', model: 'gpt-test' }), true);

  const parent = createHookRunner();
  const panel = createHookRunner();
  const parent2 = createHookRunner();
  const panel2 = createHookRunner();
  t.after(() => {
    panel2.dispose();
    parent2.dispose();
    panel.dispose();
    parent.dispose();
  });

  const prevRaf = Object.getOwnPropertyDescriptor(globalThis, 'requestAnimationFrame');
  const prevCancelRaf = Object.getOwnPropertyDescriptor(globalThis, 'cancelAnimationFrame');
  globalThis.requestAnimationFrame = () => 1;
  globalThis.cancelAnimationFrame = () => {};
  t.after(() => {
    if (prevRaf) Object.defineProperty(globalThis, 'requestAnimationFrame', prevRaf);
    else Reflect.deleteProperty(globalThis, 'requestAnimationFrame');
    if (prevCancelRaf) Object.defineProperty(globalThis, 'cancelAnimationFrame', prevCancelRaf);
    else Reflect.deleteProperty(globalThis, 'cancelAnimationFrame');
  });

  const requests: Array<{ messages: Array<{ role: string; content: string }> }> = [];
  t.mock.method(globalThis, 'fetch', async (_url: string, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body ?? '{}'));
    requests.push({ messages: body.messages });
    const frame = { choices: [{ delta: { content: '测试首轮 AI 解读完成' }, finish_reason: 'stop' }] };
    return new Response(`data: ${JSON.stringify(frame)}\n\ndata: [DONE]\n\n`, {
      headers: { 'content-type': 'text/event-stream' },
    });
  });

  const consumedTokens: number[] = [];
  let tokenValue = 1;
  const promptText = '【命盘资料】\n测试八字盘面\n\n【用户具体问题】\n今年事业走势如何';
  const renderTree = () => {
    const element = parent.render(() => SingleChartAiPanel({
      prompt: promptText,
      method: 'bazi',
      onConfigure: noop,
      initialQuestion: '今年事业走势如何',
      autoStartToken: tokenValue,
      autoStartPending: false,
      onAutoStartConsumed: (token) => {
        consumedTokens.push(token);
        tokenValue = 0;
      },
    })) as ReactElement<Parameters<typeof ChartAiReadingPanel>[0]>;
    return panel.render(() => ChartAiReadingPanel(element.props));
  };

  renderTree();
  await new Promise((resolve) => setTimeout(resolve, 25));

  assert.equal(requests.length, 1);
  assert.deepEqual(consumedTokens, [1]);
  // 提示词里已有用户问题，不应再重复拼接第二条 user 消息
  const userMessages = requests[0]!.messages.filter((m) => m.role === 'user');
  assert.equal(userMessages.length, 1);

  const treeAfter = renderTree();
  const outputNode = findNodeProps(treeAfter, (props) => props.id === 'ai-output');
  assert.ok(outputNode);
  const bubbleNode = findNodeProps(outputNode.children, (props) => typeof props.className === 'string' && props.className.includes('ai-message-user'));
  assert.ok(bubbleNode);
  const storedRaw = window.localStorage.getItem(SINGLE_READINGS_STORAGE_KEY);
  assert.ok(storedRaw && storedRaw.includes('测试首轮 AI 解读完成'));

  // 相同盘面已有保存记录时，即使再次挂载新 token 也不会重复消费额度
  const element2 = parent2.render(() => SingleChartAiPanel({
    prompt: promptText,
    method: 'bazi',
    onConfigure: noop,
    initialQuestion: '今年事业走势如何',
    autoStartToken: 2,
    onAutoStartConsumed: (token) => consumedTokens.push(token),
  })) as ReactElement<Parameters<typeof ChartAiReadingPanel>[0]>;
  panel2.render(() => ChartAiReadingPanel(element2.props));
  await new Promise((resolve) => setTimeout(resolve, 25));
  assert.equal(requests.length, 1);
});

test('useResultCalculation 在 autoStartAi 为 true 时立即打开移动端 AI 聊天并在发布盘面后生成单次 autoStartAiToken', async (t) => {
  installBrowserEnv(t, true);
  assert.equal(setWebAiMode('custom', true), true);
  assert.equal(writeWebAiConfig({ baseUrl: 'https://model.example/v1', apiKey: 'sk-test', model: 'gpt-test' }), true);

  const runner = createHookRunner();
  t.after(() => runner.dispose());
  const callbacksRef = { current: {} as any };
  const renderSession = () => runner.render(() => useResultCalculation(callbacksRef, true));

  const session = renderSession();
  await session.controller.openWithContext({
    mode: 'divination',
    activeMethod: 'liuyao',
    question: '近期财运如何',
    autoStartAi: true,
    initialPayload: { question: '近期财运如何' },
    initialResult: {
      summary: { title: '六爻测试盘' },
      prompt: { text: '【六爻盘面】\n测试用神与世应\n\n【用户具体问题】\n近期财运如何' },
    },
  });

  const afterPublish = renderSession();
  assert.equal(afterPublish.state.mobileAssistantOpen, true);
  assert.equal(afterPublish.state.autoStartAiPending, false);
  assert.equal(afterPublish.state.autoStartAiToken, 1);

  afterPublish.consumeAutoStartAi(1);
  afterPublish.setQuestion('补充问题', false);
  assert.equal(renderSession().state.autoStartAiToken, 0);
});
