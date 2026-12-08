import assert from 'node:assert/strict';
import { describe, it, type TestContext } from 'node:test';
import {
  buildLiveReadingKey,
  buildRecordReadingKey,
  buildTimeReverseReadingKey,
  clearChartReadingMemory,
  readChartReadingMemory,
  readChartReadingMemoryWithFallback,
  saveChartReadingMemory,
} from '../../src/app/components/shared/chart-reading-persistence';
import { setWebAiMode, writeWebAiConfig } from '../../src/web/web-ai';
import {
  loadStoredSingleReadings,
  MAX_STORED_SINGLE_READINGS,
  saveStoredSingleReading,
  SINGLE_READINGS_STORAGE_KEY,
} from '../../src/web/workspace/single-reading-storage';
import { mountSingleReading } from './reading-panel-harness';

function installMemoryBrowser(t: TestContext) {
  const map = new Map<string, string>();
  const storage = {
    get length() { return map.size; },
    clear() { map.clear(); },
    getItem(key: string) { return map.get(key) ?? null; },
    key(index: number) { return [...map.keys()][index] ?? null; },
    removeItem(key: string) { map.delete(key); },
    setItem(key: string, value: string) { map.set(key, String(value)); },
  };
  const prevWindow = (globalThis as { window?: unknown }).window;
  const fakeWindow = {
    localStorage: storage,
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent() { return true; },
    setTimeout,
    clearTimeout,
    URL,
  };
  (globalThis as { window?: unknown }).window = fakeWindow;
  const prevRaf = globalThis.requestAnimationFrame;
  const prevCancelRaf = globalThis.cancelAnimationFrame;
  globalThis.requestAnimationFrame = ((cb: FrameRequestCallback) =>
    setTimeout(() => cb(Date.now()), 0) as unknown as number) as typeof requestAnimationFrame;
  globalThis.cancelAnimationFrame = ((id: number) =>
    clearTimeout(id as unknown as ReturnType<typeof setTimeout>)) as typeof cancelAnimationFrame;
  t.after(() => {
    if (prevWindow === undefined) delete (globalThis as { window?: unknown }).window;
    else (globalThis as { window?: unknown }).window = prevWindow;
    globalThis.requestAnimationFrame = prevRaf;
    globalThis.cancelAnimationFrame = prevCancelRaf;
  });
  return storage;
}

async function waitFor(condition: () => boolean, timeoutMs = 1500) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (condition()) return;
    await new Promise((r) => setTimeout(r, 10));
  }
  assert.fail('waitFor timed out');
}

function findProps(tree: unknown, match: (props: Record<string, any>) => boolean): Record<string, any> | undefined {
  if (Array.isArray(tree)) {
    for (const child of tree) {
      const found = findProps(child, match);
      if (found) return found;
    }
  } else if (tree && typeof tree === 'object' && 'props' in tree) {
    const props = (tree as { props: Record<string, any> }).props;
    return match(props) ? props : findProps(props.children, match);
  }
  return undefined;
}

function createControlledSseStream() {
  let controller!: ReadableStreamDefaultController<Uint8Array>;
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(ctrl) { controller = ctrl; },
  });
  return {
    response: new Response(stream, { headers: { 'content-type': 'text/event-stream' } }),
    pushChunk(content: string, finishReason: string | null = null) {
      const frame = { choices: [{ delta: { content }, finish_reason: finishReason }] };
      controller.enqueue(encoder.encode(`data: ${JSON.stringify(frame)}\n\n`));
    },
    done() {
      controller.enqueue(encoder.encode('data: [DONE]\n\n'));
      controller.close();
    },
    error(err: unknown) {
      controller.error(err);
    },
  };
}

describe('AI 历史记录防丢与持久化恢复', () => {
  it('stop、incomplete 与部分输出后断网 failed 均保留并落盘，重挂完整还原且支持重试或续问', async (t) => {
    installMemoryBrowser(t);
    const streams: Array<ReturnType<typeof createControlledSseStream>> = [];
    const prevFetch = globalThis.fetch;
    globalThis.fetch = (async () => {
      const sse = createControlledSseStream();
      streams.push(sse);
      return sse.response;
    }) as typeof fetch;
    t.after(() => { globalThis.fetch = prevFetch; });

    assert.equal(setWebAiMode('custom', true), true);
    assert.equal(writeWebAiConfig({ baseUrl: 'https://model.example/v1', model: 'persist-test' }), true);

    const prompt = '六爻泽天夬 测试盘面';

    // 1. 生成中途停止 -> 已收到正文自动落盘并带 stopped 状态
    const first = mountSingleReading(t, prompt);
    first.start();
    await waitFor(() => streams.length === 1);
    streams[0]!.pushChunk('第一段已生成内容');
    await waitFor(() => Boolean(first.view()) && (findProps(first.view(), (p) => p.id === 'ai-output')?.children !== undefined));
    // 等待 rAF 刷新 text
    await new Promise((r) => setTimeout(r, 25));
    first.stop();
    await waitFor(() => (loadStoredSingleReadings()[0]?.messages.length ?? 0) === 1);
    const afterStop = loadStoredSingleReadings()[0]!;
    assert.equal(afterStop.messages[0]?.content, '第一段已生成内容');
    assert.equal(afterStop.messages[0]?.status, 'stopped');
    first.dispose();

    // 2. 重挂面板自动还原该 stopped 记录，并在其后继续追问（不覆盖前文）且遇到 incomplete（length）也保存
    const restored = mountSingleReading(t, prompt);
    restored.ask('继续追问应期');
    await waitFor(() => streams.length === 2);
    streams[1]!.pushChunk('第二轮半截追问', 'length');
    streams[1]!.done();
    await waitFor(() => (loadStoredSingleReadings()[0]?.messages.length ?? 0) === 3);
    const afterIncomplete = loadStoredSingleReadings()[0]!;
    assert.equal(afterIncomplete.messages[0]?.content, '第一段已生成内容');
    assert.equal(afterIncomplete.messages[1]?.content, '继续追问应期');
    assert.equal(afterIncomplete.messages[2]?.content, '第二轮半截追问');
    assert.equal(afterIncomplete.messages[2]?.status, 'incomplete');

    // 3. 点击「重试」应基于 baseTurns 替换最后一轮，而非再追加第 4 条
    const retryBtn = findProps(restored.view(), (p) => p.children === '重试' && typeof p.onClick === 'function');
    assert.ok(retryBtn, 'incomplete 后应显示重试按钮');
    retryBtn.onClick();
    await waitFor(() => streams.length === 3);
    streams[2]!.pushChunk('第三段中途断网输出');
    await new Promise((r) => setTimeout(r, 25));
    streams[2]!.error(new TypeError('network drop'));
    await waitFor(() => loadStoredSingleReadings()[0]?.messages[2]?.status === 'failed');
    const afterMidFail = loadStoredSingleReadings()[0]!;
    assert.equal(afterMidFail.messages.length, 3);
    assert.equal(afterMidFail.messages[2]?.content, '第三段中途断网输出');
    assert.equal(afterMidFail.messages[2]?.status, 'failed');
    restored.dispose();
  });

  it('流式已出字后提前卸载组件会抢救落盘；未出字前提前卸载不污染存储', async (t) => {
    installMemoryBrowser(t);
    const streams: Array<ReturnType<typeof createControlledSseStream>> = [];
    const prevFetch = globalThis.fetch;
    globalThis.fetch = (async () => {
      const sse = createControlledSseStream();
      streams.push(sse);
      return sse.response;
    }) as typeof fetch;
    t.after(() => { globalThis.fetch = prevFetch; });

    assert.equal(setWebAiMode('custom', true), true);
    assert.equal(writeWebAiConfig({ baseUrl: 'https://model.example/v1', model: 'rescue-test' }), true);

    // 尚未收到任何 chunk 就卸载 -> 不应写入空白垃圾记录
    const emptyAbort = mountSingleReading(t, '未出字卸载盘面');
    emptyAbort.start();
    await waitFor(() => streams.length === 1);
    emptyAbort.dispose();
    assert.equal(loadStoredSingleReadings().length, 0);

    // 收到正文后不点停止直接卸载（模拟路由切换/刷新）-> 抢救落盘
    const partialUnmount = mountSingleReading(t, '已出字卸载盘面');
    partialUnmount.start();
    await waitFor(() => streams.length === 2);
    streams[1]!.pushChunk('尚未结束但很关键的半截推演');
    await new Promise((r) => setTimeout(r, 25));
    partialUnmount.dispose();

    const rescued = loadStoredSingleReadings();
    assert.equal(rescued.length, 1);
    assert.equal(rescued[0]?.messages[0]?.content, '尚未结束但很关键的半截推演');
    assert.equal(rescued[0]?.messages[0]?.status, 'stopped');
  });

  it('即时占卜与时辰逆推 key 与盘面绑定稳定且可增删恢复', (t) => {
    installMemoryBrowser(t);

    const k1 = buildLiveReadingKey('liuyao', 'liuyao:{"year":2026}:cast1');
    const k2 = buildLiveReadingKey('liuyao', 'liuyao:{"year":2026}:cast2');
    assert.ok(k1.startsWith('live_liuyao_'));
    assert.notEqual(k1, k2);
    assert.equal(buildLiveReadingKey('liuyao', ''), '');

    const trKey = buildTimeReverseReadingKey('时辰逆推提示词样本');
    assert.ok(trKey.startsWith('tr_'));

    assert.equal(saveChartReadingMemory(k1, {
      context: '补充背景',
      turns: [
        { role: 'user', content: '工作变动如何？' },
        { role: 'assistant', content: '宜先稳再动。', model: 'm1', status: 'stopped', restarted: true },
      ],
    }), true);

    const restored = readChartReadingMemory(k1);
    assert.ok(restored);
    assert.equal(restored.context, '补充背景');
    assert.equal(restored.turns[1]?.status, 'stopped');
    assert.equal(restored.turns[1]?.restarted, true);
    assert.equal(restored.turns[1]?.model, 'm1');
    assert.equal(readChartReadingMemory(k2), undefined);

    assert.equal(clearChartReadingMemory(k1), true);
    assert.equal(readChartReadingMemory(k1), undefined);
  });

  it('recordId 跨页共享同一占卜记录键，未传 recordId 时回退读 promptKey', (t) => {
    installMemoryBrowser(t);

    const recordKey = buildRecordReadingKey('rec_liuyao_123');
    assert.equal(recordKey, 'rec_rec_liuyao_123');
    assert.equal(buildRecordReadingKey(undefined), '');

    assert.equal(saveChartReadingMemory(recordKey, {
      context: '',
      turns: [
        { role: 'user', content: '此次换岗成败如何？' },
        { role: 'assistant', content: '世应比和，秋分后可成。', model: 'm-rec' },
      ],
    }), true);

    // 即使结果页 prompt 文本变化（promptKey 不同），凭借相同 recordId 仍精确命中
    const byRecord = readChartReadingMemoryWithFallback(recordKey, 'r_different_prompt_123');
    assert.equal(byRecord?.turns[1]?.content, '世应比和，秋分后可成。');

    // 无 recordId 时自动回退旧 promptKey
    saveChartReadingMemory('r_legacy_prompt_key', {
      context: '',
      turns: [{ role: 'assistant', content: '旧命盘解读' }],
    });
    const byFallback = readChartReadingMemoryWithFallback('', 'r_legacy_prompt_key');
    assert.equal(byFallback?.turns[0]?.content, '旧命盘解读');
  });

  it('QuotaExceededError 时自动淘汰最旧记录保住最新解读，普通写入报错仍返回 false', (t) => {
    const storage = installMemoryBrowser(t);
    assert.equal(MAX_STORED_SINGLE_READINGS, 60);

    assert.equal(saveStoredSingleReading({
      key: 'oldest-1',
      updatedAt: '2026-01-01T00:00:00Z',
      model: 'm',
      messages: [{ role: 'assistant', content: '最旧内容' }],
    }), true);
    assert.equal(saveStoredSingleReading({
      key: 'newer-2',
      updatedAt: '2026-02-01T00:00:00Z',
      model: 'm',
      messages: [{ role: 'assistant', content: '较新内容' }],
    }), true);

    const origSetItem = storage.setItem.bind(storage);
    let quotaThrows = 1;
    storage.setItem = (key: string, value: string) => {
      if (key === SINGLE_READINGS_STORAGE_KEY && quotaThrows > 0) {
        quotaThrows--;
        const err = new Error('QuotaExceededError');
        err.name = 'QuotaExceededError';
        throw err;
      }
      origSetItem(key, value);
    };

    assert.equal(saveStoredSingleReading({
      key: 'latest-3',
      updatedAt: '2026-03-01T00:00:00Z',
      model: 'm',
      messages: [{ role: 'assistant', content: '必须保住的最新解读' }],
    }), true);

    const rows = loadStoredSingleReadings();
    assert.equal(rows.some((r) => r.key === 'latest-3'), true);
    assert.equal(rows.some((r) => r.key === 'newer-2'), true);
    assert.equal(rows.some((r) => r.key === 'oldest-1'), false);

    storage.setItem = () => { throw new Error('ReadOnlyStorage'); };
    assert.equal(saveStoredSingleReading({
      key: 'should-fail',
      updatedAt: '2026-04-01T00:00:00Z',
      model: 'm',
      messages: [{ role: 'assistant', content: '普通报错不误吞' }],
    }), false);
  });
});
