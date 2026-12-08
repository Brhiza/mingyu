import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { setTimeout } from 'node:timers/promises';
import test from 'node:test';
import { BUILTIN_AI_BASE_URL } from '../../src/ai';
import { fetchBuiltinAiStatus, formatWebAiModelLabel, getCachedBuiltinAiModel } from '../../src/web/web-ai';
import { createAsyncGeneration } from '../../src/lib/async-generation';
import { DEFAULT_GLOBAL_RULES } from '../../src/web/web-settings';
import { supportsPromptClassicsTier } from '../../src/prompt/prompt-tiers';
import {
  computeDayangThreeChanges,
  rollShengbeiResult,
  rollThreeCoins,
  rollYarrowSingleLine,
} from '../../src/app/components/divination/ritual-rng';
import {
  createDivinationCalcCache,
  liveDivinationCacheKey,
  prepareLiveDivinationPayload,
  scheduleLiveDivinationCalculation,
} from '../../src/app/components/divination/useLiveDivinationCalc';
import { appendPromptContext } from '../../src/app/components/shared/PromptContextDrawer';
import {
  chartPromptMessages,
  createStreamingChartReading,
  formatChartReadingError,
  mergeChartUserMessages,
  type ChartReadingFrame,
} from '../../src/app/components/shared/useStreamingChartReading';

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
}

function samples(...values: number[]) {
  return () => {
    const sample = values.shift();
    assert.notEqual(sample, undefined, '随机源的采样次数超出预期');
    return sample!;
  };
}

test('仪式 RNG 保留三钱组合、蓍草概率分界与三杯判定', () => {
  assert.deepEqual(rollThreeCoins(samples(0, 0.5, 0.99)), { coins: [2, 3, 3], total: 8 });
  assert.deepEqual(rollThreeCoins(samples(0, 0.49, 0)), { coins: [2, 2, 2], total: 6 });
  assert.deepEqual([0, 1 / 16, 6 / 16, 13 / 16].map((value) => rollYarrowSingleLine(() => value)), [6, 7, 8, 9]);
  const sacred = rollShengbeiResult(samples(0.25, 0.75));
  assert.equal(sacred.kind, 'sacred');
  assert.equal(sacred.ok, true);
  assert.deepEqual(sacred.pair, ['yang', 'yin']);
  assert.equal(rollShengbeiResult(samples(0, 0.49)).kind, 'laugh');
  assert.equal(rollShengbeiResult(samples(0.5, 0.99)).kind, 'yin');
});

test('大衍三变守恒、归奇，手动初分会限制在可用范围', () => {
  for (const split of [1, 23.7, 90, Number.NaN, undefined]) {
    const { changes, value } = computeDayangThreeChanges(split, () => 0.75);
    assert.equal(changes.length, 3);
    assert.equal(changes[0]?.before, 49);
    if (split === 1) assert.equal(changes[0]?.left, 6);
    if (split === 90) assert.equal(changes[0]?.left, 43);
    for (const [index, change] of changes.entries()) {
      assert.equal(change.step, index + 1);
      assert.equal(change.left + change.right, change.before);
      assert.equal(change.after + change.removed, change.before);
      assert.equal(change.removed, 1 + (change.left % 4 || 4) + ((change.right - 1) % 4 || 4));
      if (index > 0) assert.equal(change.before, changes[index - 1]?.after);
    }
    assert.equal(value, changes[2]!.after / 4);
    assert.ok(value >= 6 && value <= 9);
  }
});

test('实时计算 LRU 命中刷新顺序，规则、问题、档位和预览模式隔离缓存', () => {
  const cache = createDivinationCalcCache(2);
  const value = { result: { data: '盘面' }, payload: { question: '所问' } };
  cache.write('old', value);
  cache.write('second', value);
  assert.equal(cache.read('old'), value);
  cache.write('third', value);
  assert.equal(cache.read('second'), undefined);
  assert.equal(cache.read('old'), value);
  const guidance = DEFAULT_GLOBAL_RULES.prompt;
  const key = liveDivinationCacheKey('board', guidance, 'standard', '问甲');
  for (const changed of [
    liveDivinationCacheKey('changed-board', guidance, 'standard', '问甲'),
    liveDivinationCacheKey('board', { ...guidance, enableContract: !guidance.enableContract }, 'standard', '问甲'),
    liveDivinationCacheKey('board', guidance, 'standard', '问乙'),
    liveDivinationCacheKey('board', guidance, 'brief', '问甲'),
    liveDivinationCacheKey('board', guidance),
  ]) assert.notEqual(changed, key);
});

test('实时计算保留用户选项，按档位合并经典开关并保留参考盘与预览语义', () => {
  const rules = structuredClone(DEFAULT_GLOBAL_RULES);
  rules.prompt.includeClassics = true;
  const payload = { question: '所问', prompt: { custom: '保留', includeClassics: false } };
  assert.deepEqual(prepareLiveDivinationPayload('liuyao', payload, rules, 'deep').prompt, {
    custom: '保留', includeClassics: true,
  });
  assert.deepEqual(prepareLiveDivinationPayload('liuyao', payload, rules, 'brief').prompt, payload.prompt);
  assert.deepEqual(prepareLiveDivinationPayload('liuyao', {}, rules), {});
  assert.equal(prepareLiveDivinationPayload('runes', {}, rules, 'deep').prompt, undefined);
  assert.equal(supportsPromptClassicsTier('tarot'), false);
  assert.equal(prepareLiveDivinationPayload('tarot', {}, rules, 'deep').prompt, undefined);
  assert.equal(prepareLiveDivinationPayload('huangji-jingshi', { huangji: { mode: 'reference' } }, rules, 'deep').prompt, undefined);
  assert.equal(payload.prompt.includeClassics, false);
});

test('实时计算取消定时任务，规则切换和请求替换使旧计算失效', async () => {
  const generation = createAsyncGeneration();
  let scheduled = false;
  const cancel = scheduleLiveDivinationCalculation(generation, 0, async () => { scheduled = true; });
  cancel();
  const slow = deferred<void>();
  const settled = deferred<void>();
  const commits: string[] = [];
  let slowSignal: AbortSignal | undefined;
  const cancelSlow = scheduleLiveDivinationCalculation(generation, undefined, async (isCurrent, signal) => {
    slowSignal = signal;
    await slow.promise;
    if (isCurrent()) commits.push('旧结果');
    settled.resolve();
  });
  generation.invalidate();
  assert.equal(slowSignal?.aborted, true);
  scheduleLiveDivinationCalculation(generation, undefined, async (isCurrent) => {
    if (isCurrent()) commits.push('当前结果');
  });
  cancelSlow();
  slow.resolve();
  await settled.promise;
  await setTimeout(5);
  assert.equal(scheduled, false);
  assert.deepEqual(commits, ['当前结果']);
});

test('牌桌模块初载不读取牌库，选择塔罗时仅导入塔罗数据', async (t) => {
  const decks = /\/systems\/(tarot-data\.json|lenormand-data\.json|runes\.ts|ziwei-cards\.ts|yapai\.ts)(?:\?|$)/;
  const loaded: string[] = [];
  const hooks = registerHooks({
    load(url, context, next) {
      const match = decks.exec(url);
      if (match?.[1]) loaded.push(match[1]);
      return next(url, context);
    },
  });
  t.after(() => hooks.deregister());
  const { loadCardStudioDeck } = await import('../../src/app/components/divination/CardDrawStudio');
  assert.deepEqual(loaded, []);
  await loadCardStudioDeck('tarot');
  assert.deepEqual(loaded, ['tarot-data.json']);
});

test('牌组只调用选中加载器，各牌组并发独立，失败可以重试', async () => {
  const { createCardDeckLoader } = await import('../../src/app/components/divination/CardDrawStudio');
  const tarot = deferred<string>();
  const runes = deferred<string>();
  const invoked: string[] = [];
  const load = createCardDeckLoader((method) => {
    invoked.push(method);
    return method === 'tarot' ? tarot.promise : method === 'runes' ? runes.promise : Promise.reject(new Error('加载失败'));
  });
  const first = load('tarot');
  assert.equal(first, load('tarot'));
  assert.deepEqual(invoked, ['tarot']);
  const second = load('runes');
  runes.resolve('current');
  tarot.resolve('previous');
  assert.deepEqual(await Promise.all([second, first]), ['current', 'previous']);
  assert.deepEqual(invoked, ['tarot', 'runes']);
  await assert.rejects(load('yapai'), /加载失败/);
  await assert.rejects(load('yapai'), /加载失败/);
  assert.deepEqual(invoked, ['tarot', 'runes', 'yapai', 'yapai']);
});

test('切换五套牌组时读取各自牌阵与选项，卢恩换位保留不可逆限制', async () => {
  const { applyManualRuneSelection, loadCardStudioDeck } = await import('../../src/app/components/divination/CardDrawStudio');
  for (const [method, cardCount, spreadId, slots] of [
    ['tarot', 78, 'celtic', 10],
    ['lenormand', 36, 'grandTableau', 36],
    ['runes', 24, 'three', 3],
    ['ziwei-cards', 28, 'three', 3],
    ['yapai', 32, 'classical-full', 96],
  ] as const) {
    const deck = await loadCardStudioDeck(method);
    assert.equal(deck.cards.length, cardCount);
    assert.equal(new Set(deck.cards.map(({ id }) => id)).size, cardCount);
    assert.equal(deck.spreads().find(({ id }) => id === spreadId)?.positions.length, slots);
    if (method === 'runes' || method === 'ziwei-cards') {
      assert.notDeepEqual(
        deck.spreads('time').find(({ id }) => id === 'three')?.positions,
        deck.spreads('situation').find(({ id }) => id === 'three')?.positions,
      );
    }
  }
  const next = applyManualRuneSelection([
    { id: 1, name: 'Fehu', position: '甲', reversed: true },
    { id: 7, name: 'Gebo', position: '乙', reversible: false },
  ], 0, { id: 7, name: 'Gebo', reversible: false });
  assert.deepEqual(next.map(({ id, position, reversed }) => [id, position, reversed]), [[7, '甲', false], [1, '乙', true]]);
});

const config = { baseUrl: 'https://example.test', model: 'test-model' };
const messages = chartPromptMessages('盘面');

test('共享 AI 流累积思考和内容，停止时保留帧，丢弃迟到的旧流', async () => {
  const previous = deferred<{ content: string; finishReason: string }>();
  const next = deferred<{ content: string; finishReason: string }>();
  const observed: Array<{
    text: (chunk: string) => void;
    reasoning?: (chunk: string) => void;
    signal?: AbortSignal;
  }> = [];
  const changes: boolean[] = [];
  const reading = createStreamingChartReading(async (_cfg, _messages, text, signal, _fetch, reasoning) => {
    observed.push({ text, reasoning, signal });
    return observed.length === 1 ? previous.promise : next.promise;
  }, (streaming) => changes.push(streaming));
  const frames: ChartReadingFrame[] = [];
  const stale = reading.run(config, messages, (frame) => frames.push(frame));
  await reading.run(config, messages, () => assert.fail('请求进行中应拒绝重复发送'));
  observed[0]!.reasoning?.('思考');
  observed[0]!.text('前');
  observed[0]!.text('半');
  await Promise.resolve();
  assert.equal(frames.length, 2);
  assert.deepEqual(frames[1], { phase: 'streaming', channel: 'content', first: true, content: '前半', reasoning: '思考' });
  reading.stop();
  assert.equal(observed[0]!.signal?.aborted, true);
  assert.deepEqual(frames.at(-1), { phase: 'stopped', content: '前半', reasoning: '思考' });
  const current = reading.run(config, messages, (frame) => frames.push(frame));
  observed[0]!.text('迟到');
  previous.reject(new Error('旧请求中止'));
  await stale;
  assert.equal(reading.isActive(), true);
  observed[1]!.reasoning?.('新思考');
  next.resolve({ content: '完整回复', finishReason: 'stop' });
  await current;
  assert.deepEqual(frames.at(-1), { phase: 'completed', content: '完整回复', reasoning: '新思考', finishReason: 'stop' });
  assert.deepEqual(changes, [true, false, true, false]);
});

test('共享 AI 区分截断、失败和静默重置', async () => {
  const frames: ChartReadingFrame[] = [];
  const fail = new TypeError('connection');
  const incomplete = createStreamingChartReading(async (_cfg, _messages, send) => {
    send('截断内容');
    return { content: '截断内容', finishReason: 'length' };
  });
  const failed = createStreamingChartReading(async (_cfg, _messages, send) => {
    send('失败前内容');
    throw fail;
  });
  const pending = deferred<{ content: string; finishReason: string }>();
  const cleared = createStreamingChartReading(() => pending.promise);
  const emit = (frame: ChartReadingFrame) => frames.push(frame);
  await incomplete.run(config, messages, emit);
  assert.deepEqual(frames.at(-1), { phase: 'incomplete', content: '截断内容', reasoning: '', finishReason: 'length' });
  await failed.run(config, messages, emit);
  assert.deepEqual(frames.at(-1), { phase: 'failed', content: '失败前内容', reasoning: '', error: fail });
  const task = cleared.run(config, messages, emit);
  cleared.reset();
  pending.resolve({ content: '已清空', finishReason: 'stop' });
  await task;
  assert.deepEqual(frames.at(-1), { phase: 'started' });
  assert.equal(formatChartReadingError(fail), '无法连接模型服务，请检查地址和网络。');
  assert.equal(formatChartReadingError(new Error('服务错误'), 'live'), '服务错误');
});

test('补充背景置于盘面事实中，保留原问题尾部和追问发送时间', () => {
  const question = '【问题】\n原提问\n【解读与交付契约】\n提问内的小标题';
  const prompt = `【盘面】\n盘面资料\n\n【解读与交付契约】\n交付要求\n\n${question}`;
  const enriched = appendPromptContext(prompt, '【当前情况】背景说明');
  assert.ok(enriched.endsWith(question));
  const [system, user] = chartPromptMessages(enriched);
  assert.equal(system?.role, 'system');
  assert.match(system!.content, /交付要求/);
  assert.equal(user?.role, 'user');
  assert.match(user!.content, /背景说明/);
  const sent = mergeChartUserMessages(user!, { role: 'user', content: '追问', submittedAt: '2026-12-02T00:00:00.000Z' });
  assert.ok(sent.content.endsWith('【用户提问】\n追问'));
  assert.equal(sent.submittedAt, '2026-12-02T00:00:00.000Z');
});

test('站内 AI 模型展示名称隐藏内部 builtin 占位并在拉取状态后显示真实别名', async () => {
  assert.equal(
    formatWebAiModelLabel({ baseUrl: BUILTIN_AI_BASE_URL, model: 'builtin' }),
    getCachedBuiltinAiModel() ?? '站内模型',
  );
  assert.equal(
    formatWebAiModelLabel({ baseUrl: 'https://api.example.com/v1', model: 'deepseek-chat' }, 'sydf-v2'),
    'deepseek-chat',
  );
  const status = await fetchBuiltinAiStatus(async () => new Response(JSON.stringify({
    builtinEnabled: true,
    available: true,
    model: 'sydf-v2',
    fallbackModel: 'sydf-v2-flash',
  }), { status: 200 }));
  assert.equal(status.model, 'sydf-v2');
  assert.equal(getCachedBuiltinAiModel(), 'sydf-v2');
  assert.equal(
    formatWebAiModelLabel({ baseUrl: BUILTIN_AI_BASE_URL, model: 'builtin' }),
    'sydf-v2',
  );
});
