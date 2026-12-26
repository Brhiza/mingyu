import { click, createHookRunner, findProps, hookHarness, mockImports } from './react-harness';
import { setGlobal, installStorage } from '../fixtures/browser';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test, describe, it } from 'node:test';
import { runInNewContext } from 'node:vm';
import { readSavedFortuneReports } from '../../src/web/workspace/fortune-storage';
import { buildFortuneCacheKey, hashFortuneInput, loadFortuneDataOnly } from '../../src/app/hooks/fortune-cache';
import { zhouyiInput } from '../../src/schemas/reference';
import { resolveBrandConfig } from '../../src/brand-config';
import { parseAssetManifest, validateRemoteAssetManifest } from '../../src/web/remote-asset-manifest';
import { withAgentSessionWriteLock } from '../../src/web/web-agent-session-store';
import { diagnoseWebAiConnection, loadWebAiProfiles, readCustomWebAiConfig, setWebAiMode, writeWebAiConfig, normalizeWebAiDraft, WEB_AI_STORAGE_KEYS } from '../../src/web/web-ai';
import { importDivinationRecords, loadDivinationRecordResult, loadDivinationRecords, saveDivinationRecord } from '../../src/web/workspace/cases-store';
import { stageFloorPlanImages } from '../../src/web/workspace/floor-plan-backup';
import { restoreLocalItems } from '../../src/web/workspace/backup-local-restore';
import { WORKSPACE_PREFERENCES_STORAGE_KEY } from '../../src/web/workspace/workspace-preferences';
import { updateHistoryBatchInDb } from '../../src/web/workspace/history-tx-core';
import { toast } from '../../src/components/ui/toast';
import { DIVINATION_RECORDS_STORAGE_KEY } from '../../src/web/workspace/case-codec';
import { installHistoryDb } from '../fixtures/history-db';
import type { ReactElement } from 'react';
import { loadInspirationLibrary, resolveInspirationTabs, searchInspirationTabs } from '../../src/app/components/QuestionInspirationModal';
import { inferInspirationMode } from '../../src/web/workspace/supplementary-info';
import { type InspirationEntry, type InspirationMethod } from '../../src/web/workspace/inspiration-library-data';
import { SYNASTRY_RELATIONSHIP_OPTIONS } from '../../src/systems/focus-presets';
import { parseQuestionContext } from '../../src/systems/question-context';
import { isReadingMessageList } from '../../src/lib/reading-messages';
import { buildMarkdownExport } from '../../src/app/components/SingleChartAiPanel';
import { ChartAiReadingPanel, resolveComposerSubmission } from '../../src/app/components/shared/ChartAiReadingPanel';
import { AiFollowupComposer, AiMessageList } from '../../src/app/components/shared/AiReadingBlocks';

describe("history and readings interactions", () => {
  type Props = Record<string, unknown>;
  const nextTurn = () => new Promise<void>((resolve) => setImmediate(resolve));

  test('历史同输入只合并相同盘面，指定已有 ID 时只更新该条记录', async (t) => {
    installStorage(t);
    setGlobal(t, 'indexedDB', undefined);
    const save = (id: string, card: string) => saveDivinationRecord({
      id, method: 'tarot', question: '工作如何', inputJson: '{}', result: { data: { cards: [card] } },
    });
    assert.equal((await save('a', '愚者'))?.id, 'a');
    assert.equal((await save('b', '世界'))?.id, 'b');
    assert.equal((await save('c', '世界'))?.id, 'c');
    assert.deepEqual(loadDivinationRecords().map(({ id }) => id).sort(), ['a', 'c']);
    const old = loadDivinationRecords().find(({ id }) => id === 'a');
    assert.equal((await save('a', '世界'))?.createdAt, old?.createdAt);
    assert.deepEqual(loadDivinationRecords().map(({ id }) => id).sort(), ['a', 'c']);
    assert.deepEqual(await loadDivinationRecordResult('a'), { data: { cards: ['世界'] } });
  });

  test('IndexedDB 事务与降级保存读取原盘后只替换真正重复的历史行', async (t) => {
    const storage = installStorage(t);
    const { db, metadata, originals } = installHistoryDb(t);
    const save = (id: string, data: object) => saveDivinationRecord({
      id, method: 'tarot', question: '工作如何', inputJson: '{}', result: { data },
    });
    assert.equal((await save('first', { cards: ['愚者'], spread: 'single' }))?.id, 'first');
    assert.equal((await save('second', { cards: ['世界'], spread: 'single' }))?.id, 'second');
    assert.equal((await save('duplicate', { spread: 'single', cards: ['世界'] }))?.id, 'duplicate');
    assert.deepEqual([...metadata.keys()].sort(), ['duplicate', 'first']);
    assert.deepEqual([...originals.keys()].sort(), ['duplicate', 'first']);
    assert.deepEqual(originals.get('first')?.result, { data: { cards: ['愚者'], spread: 'single' } });

    db.failWrites = true;
    assert.equal(await save('failed-when-db-down', { cards: ['月亮'] }), null);
    assert.equal(storage.getItem(DIVINATION_RECORDS_STORAGE_KEY), null);
    assert.deepEqual(await loadDivinationRecordResult('first'), { data: { cards: ['愚者'], spread: 'single' } });
    assert.deepEqual(await loadDivinationRecordResult('duplicate'), { data: { spread: 'single', cards: ['世界'] } });
  });

  test('切换录爻或卸载时清除蓍草动画，迟到回调无法写入爻位', async (t) => {
    const harness = hookHarness(t);
    const timers = new Map<number, { delay: number; run: () => void }>();
    let sequence = 0;
    setGlobal(t, 'window', {
      setTimeout(run: () => void, delay: number) { timers.set(++sequence, { delay, run }); return sequence; },
      clearTimeout(id: number) { timers.delete(id); },
    });
    mockImports(t, { 'ManualCastStudio.tsx': { react: harness.hooks } });
    const { useInteractiveLiuyaoParts } = await import('../../src/app/components/divination/ManualCastStudio');
    const writes: unknown[] = [];
    const render = (mode: 'yarrow' | 'manual' | 'coins') => harness.render(() => useInteractiveLiuyaoParts({
      mode, coinThrows: [], manualYaos: [], yarrowLines: [], isShaking: false,
      onRequestShakeCoin() {}, onUpdateCoins() {}, onUpdateManual() {},
      onUpdateYarrow(next) { writes.push(next); },
    }));
    const begin = () => {
      const props = findProps(render('yarrow').leftExtra, (props) => typeof props.onSplitCast === 'function');
      assert.ok(props);
      (props.onSplitCast as (split: number) => void)(24);
      assert.deepEqual([...timers.values()].map(({ delay }) => delay), [210, 420, 640]);
      return [...timers.values()].at(-1)!.run;
    };

    const lateManual = begin();
    render('manual');
    assert.equal(timers.size, 0);
    const lateCoins = begin();
    render('coins');
    assert.equal(timers.size, 0);
    const lateUnmounted = begin();
    harness.dispose();
    assert.equal(timers.size, 0);
    lateManual();
    lateCoins();
    lateUnmounted();
    assert.deepEqual(writes, []);

    const active = begin();
    active();
    assert.equal(writes.length, 1);
    assert.equal(writes[0]?.length, 1);
  });

  test('周易深度解读使用已完成查询对应的输入和结果，忽略表单未提交的改动', async (t) => {
    const lookup = hookHarness(t);
    const { normalizeGlobalRules } = await import('../../src/web/web-settings');
    const rules = normalizeGlobalRules({ prompt: { schoolSelections: { zhouyi: { schools: ['jingfang', 'yili'] } } } });
    const execution = hookHarness(t);
    const response = { prompt: { text: '乾卦解读' }, data: { result: { kind: 'hexagram', hexagram: { id: 1 } } } };
    let submitted: unknown;
    const pending = Promise.withResolvers<typeof response>();
    mockImports(t, {
      'ZhouyiLookupPanel.tsx': {
        react: lookup.hooks,
        './shared/PageSchoolSettingsButton': { PageSchoolSettingsButton: () => null, useGlobalRules: () => rules },
        '../../workers/calc-runner': {
          runCalculateInBackground(method: string, payload: unknown) {
            assert.equal(method, 'zhouyi');
            submitted = payload;
            return pending.promise;
          },
        },
      },
      'useWorkspaceExecution.ts': { react: execution.hooks },
    });
    const { ZhouyiLookupPanel } = await import('../../src/app/components/ZhouyiLookupPanel');
    const { useWorkspaceExecution } = await import('../../src/app/hooks/useWorkspaceExecution');
    let opened: Props | undefined;
    const routes: string[] = [];
    const handler = execution.render(() => useWorkspaceExecution(
      {} as never, {} as never, { navigateToRoute: (route: string) => routes.push(route), routeStateRef: { current: {} } } as never,
      {} as never, { openResult: (result: Props) => { opened = result; } } as never, {} as never, {} as never,
    )).handleOpenZhouyiResult;
    const view = () => lookup.render(() => ZhouyiLookupPanel({
      onOpenInResult: (payload, result) => handler(payload, result as typeof response),
    }));
    const changeDraft = (value: string) => {
      const input = findProps(view(), (props) => String(props.placeholder).includes('当下做决定'));
      assert.ok(input);
      (input.onChange as (event: unknown) => void)({ target: { value } });
    };
    changeDraft('未提交的新问题');
    pending.resolve(response);
    await nextTurn();
    assert.equal(findProps(view(), (props) => typeof props.text === 'string' && props.text === '乾卦解读')?.text, undefined);
    assert.equal(opened, undefined);
    changeDraft((submitted as { question: string }).question);
    click(view(), '深度解读');

    assert.deepEqual(routes, ['result']);
    assert.deepEqual(opened?.initialPayload, submitted);
    assert.deepEqual((submitted as Props).prompt, { schools: ['jingfang', 'yili'] });
    assert.equal(opened?.initialResult, response);
    assert.equal(zhouyiInput.safeParse(opened?.initialPayload).success, true);
    assert.notEqual(opened?.question, '未提交的新问题');
  });

  test('停止运势 AI 流时同步缓存已收到的内容，流抛出 AbortError 后可重新打开', async (t) => {
    const harness = hookHarness(t);
    const localStorage = installStorage(t);
    setGlobal(t, 'window', Object.assign(new EventTarget(), { localStorage }));
    const frames = new Map<number, FrameRequestCallback>();
    setGlobal(t, 'requestAnimationFrame', (callback: FrameRequestCallback) => { frames.set(1, callback); return 1; });
    setGlobal(t, 'cancelAnimationFrame', (id: number) => frames.delete(id));
    const fixture = await loadFortuneDataOnly({ scope: 'daily', year: 2030, month: 1, day: 1, selectedCase: null });
    let rejected = false;
    mockImports(t, {
      'FortunePage.tsx': { react: harness.hooks },
      'useFortuneAiReport.ts': {
        react: harness.hooks,
        '../../ai': {
          streamChat(_config: unknown, _messages: unknown, onChunk: (text: string) => void, signal: AbortSignal) {
            onChunk('已经收到的');
            onChunk('报告内容');
            return new Promise((_resolve, reject) => {
              signal.addEventListener('abort', () => {
                rejected = true;
                reject(new DOMException('stopped', 'AbortError'));
                onChunk('取消后的内容');
              }, { once: true });
            });
          },
        },
        '../../web/web-ai': {
          isWebAiConfigured: () => true, isWebAiEnabled: () => true, readWebAiConfig: () => ({}),
          subscribeWebAiConfig: () => () => {}, requireCurrentWebAiModeForConfig: () => {}, WebAiModeChangedError: class extends Error {},
        },
        '../hooks/fortune-cache': {
          buildFortuneCacheKey, hashFortuneInput,
          getCachedFortuneResult: () => ({ ...fixture, promptText: '【问题】\n今日如何？' }),
          ensureFortunePrompt: () => Promise.resolve(fixture),
          resolveLuckySwatchHex: () => '#ffffff',
        },
      },
      'useFortuneCalculation.ts': { react: harness.hooks,
        '../hooks/fortune-cache': {
          buildFortuneCacheKey, hashFortuneInput,
          getCachedFortuneResult: () => ({ ...fixture, promptText: '【问题】\n今日如何？' }),
          ensureFortunePrompt: () => Promise.resolve(fixture),
          resolveLuckySwatchHex: () => '#ffffff',
        },
      },
    });
    const { FortunePage } = await import('../../src/app/components/FortunePage');
    const render = () => {
      const view = harness.render(() => FortunePage({ cases: [] }));
      const section = findProps(view, (props) => typeof props.onGenerateReport === 'function');
      assert.ok(section);
      return section;
    };
    const report = render();
    (report.onGenerateReport as () => void)();
    assert.equal(frames.size, 1);
    (report.onStopStreaming as () => void)();
    assert.equal(frames.size, 0);
    assert.equal(rejected, true);
    const saved = Object.values(readSavedFortuneReports());
    assert.equal(saved.length, 1);
    assert.deepEqual(saved[0]?.messages, [
      { role: 'user', content: '请结合当前运势盘面做一次整体解读' },
      { role: 'assistant', content: '已经收到的报告内容' },
    ]);
    await nextTurn();
    harness.dispose();
    render();
    const reopened = render();
    assert.deepEqual(reopened.aiMessages, saved[0]?.messages);
    assert.match(String(reopened.aiStatus), /已恢复上次部分报告/);
  });

  test('户型导出在懒加载前克隆罗盘，导出器在图纸解码前也捕获 SVG', async (t) => {
    const harness = hookHarness(t);
    const { computeWorkbenchSnapshot } = await import('../../src/app/components/fengshui/fengshui-engine');
    const { createDefaultHouseProfile } = await import('../../src/app/components/fengshui/fengshui-store');
    const { exportFloorPlanCanvas } = await import('../../src/app/components/fengshui/exportFloorPlanCanvas');
    type ExportOptions = Parameters<typeof exportFloorPlanCanvas>[0];
    const exported = Promise.withResolvers<ExportOptions>();
    let liveShape = '点击时的罗盘';
    let clones = 0;
    const svg = {
      cloneNode(deep: boolean) {
        assert.equal(deep, true);
        clones++;
        return { shape: liveShape, removeAttribute() {}, setAttribute() {} };
      },
    };
    class ImageStub {
      naturalWidth = 640;
      naturalHeight = 480;
      onload?: () => void;
      set src(_value: string) { this.onload?.(); }
    }
    setGlobal(t, 'Image', ImageStub);
    mockImports(t, {
      'FloorPlanOverlayTab.tsx': {
        react: harness.hooks,
        './fengshui-store': {
          ...await import('../../src/app/components/fengshui/fengshui-store'),
          loadFloorPlanImageBlob: async () => new Blob(['image']),
        },
        './exportFloorPlanCanvas': {
          exportFloorPlanCanvas: async (options: ExportOptions) => exported.resolve(options),
        },
      },
    });
    const { FloorPlanOverlayTab } = await import('../../src/app/components/fengshui/FloorPlanOverlayTab');
    const profile = createDefaultHouseProfile();
    Object.assign(profile.floorPlan, { imageWidth: 640, imageHeight: 480, topDirection: 'north' });
    const snapshot = computeWorkbenchSnapshot(profile);
    const render = () => harness.render(() => FloorPlanOverlayTab({
      profile, snapshot, isDefaultProfile: false, onUpdateProfile() {},
    }));
    render();
    await nextTurn();
    const view = render();
    const overlay = findProps(view, (props) => props.layers === profile.floorPlan);
    assert.ok(overlay);
    (overlay.ref as { current: unknown }).current = svg;
    click(view, '导出标注图');
    assert.equal(clones, 1);
    liveShape = '点击后编辑的罗盘';
    const options = await exported.promise;
    assert.equal((options.compassSvg as unknown as { shape: string }).shape, '点击时的罗盘');

    const decoded = Promise.withResolvers<HTMLImageElement>();
    let serialized: string | undefined;
    class Serializer {
      serializeToString(node: { shape: string }) { serialized = node.shape; return '<svg/>'; }
    }
    setGlobal(t, 'XMLSerializer', Serializer);
    setGlobal(t, 'window', { setTimeout() {} });
    setGlobal(t, 'document', {
      body: { appendChild() {} },
      createElement(tag: string) {
        if (tag === 'a') return { click() {}, remove() {} };
        assert.equal(tag, 'canvas');
        return {
          getContext: () => ({ drawImage() {}, save() {}, translate() {}, rotate() {}, restore() {} }),
          toBlob: (done: (blob: Blob) => void) => done(new Blob(['png'])),
        };
      },
    });
    const image = new ImageStub() as unknown as HTMLImageElement;
    const task = exportFloorPlanCanvas({
      ...options, compassSvg: svg as unknown as SVGSVGElement,
      loadImage: async (url) => url === options.imageUrl ? decoded.promise : image,
    });
    liveShape = '解码期间编辑的罗盘';
    decoded.resolve(image);
    await task;
    assert.equal(serialized, '点击后编辑的罗盘');
  });

  test('AI 表单限制接口地址并在切换配置和卸载时取消模型发现', async (t) => {
    const harness = hookHarness(t);
    const model = 'model';
    for (const baseUrl of ['https://remote.example/v1', 'http://localhost:11434/v1', 'http://127.0.0.1:11434/v1']) {
      assert.equal(normalizeWebAiDraft({ baseUrl, model }).baseUrl, baseUrl);
    }
    const blocked = /HTTPS.*localhost.*127\.0\.0\.1/;
    for (const baseUrl of ['http://remote.example/v1', 'http://192.168.1.5/v1', 'http://localhost.example/v1']) {
      assert.throws(() => normalizeWebAiDraft({ baseUrl, model }), blocked);
    }
    const localStorage = installStorage(t);
    const host = Object.assign(new EventTarget(), { localStorage });
    setGlobal(t, 'window', host);
    mockImports(t, { 'WebAiConfigForm.tsx': { react: harness.hooks } });
    const { WebAiConfigForm } = await import('../../src/app/components/WebAiConfigForm');
    const render = () => harness.render(() => WebAiConfigForm({}));
    const address = findProps(render(), (props) => props.type === 'url');
    assert.ok(address);
    (address.onChange as (event: unknown) => void)({ target: { value: 'http://remote.example/v1' } });
    click(render(), '保存模型');
    const message = findProps(render(), (props) => props.role === 'status');
    assert.match(String(message?.children), blocked);
    assert.equal(localStorage.getItem(WEB_AI_STORAGE_KEYS.baseUrl), null);

    const requests: AbortSignal[] = [];
    t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
      if (url === '/api/ai/status') return Response.json({ available: false });
      assert.ok(init.signal);
      requests.push(init.signal);
      return new Promise<Response>(() => {});
    });
    const changeAddress = (value: string) => {
      const field = findProps(render(), (props) => props.type === 'url');
      (field?.onChange as (event: unknown) => void)({ target: { value } });
    };
    changeAddress('https://first.example/v1');
    click(render(), '获取模型');
    assert.equal(requests.length, 1);
    assert.equal(requests[0].aborted, false);

    changeAddress('https://second.example/v1');
    assert.equal(requests[0].aborted, true);
    click(render(), '获取模型');
    assert.equal(requests.length, 2);
    assert.equal(requests[1].aborted, false);

    localStorage.setItem(WEB_AI_STORAGE_KEYS.mode, 'builtin');
    click(render(), '获取模型');
    assert.equal(requests.length, 2);
    assert.equal(requests[1].aborted, true);
    const emitModeChange = () => host.dispatchEvent(Object.assign(new Event('storage'), { key: WEB_AI_STORAGE_KEYS.mode }));
    emitModeChange();
    assert.equal(findProps(render(), (props) => props.type === 'url'), undefined);

    localStorage.setItem(WEB_AI_STORAGE_KEYS.mode, 'custom');
    localStorage.setItem(WEB_AI_STORAGE_KEYS.baseUrl, 'https://other-tab.example/v1');
    emitModeChange();
    assert.equal(findProps(render(), (props) => props.type === 'url')?.value, 'https://other-tab.example/v1');
    click(render(), '获取模型');
    assert.equal(requests.length, 3);
    harness.dispose();
    assert.equal(requests[2].aborted, true);
    await nextTurn();
  });

  test('文档的复制按钮快速连点只保留单个计时器，失败和迟到结果不会卡住按钮文案', async () => {
    class Element {
      dataset = {};
      textContent: string;
      classes = new Set<string>();
      classList = {
        toggle: (name: string, enabled: boolean) => enabled ? this.classes.add(name) : this.classes.delete(name),
        remove: (name: string) => this.classes.delete(name),
      };
      listeners = new Map<string, () => void>();
      constructor(label = '') { this.textContent = label; }
      addEventListener(event: string, fn: () => void) { this.listeners.set(event, fn); }
      click() { this.listeners.get('click')!.call(this); }
    }
    const first = new Element('复制 Markdown 链接');
    const second = new Element('复制 AI 提示词');
    const elements = new Map([
      ['live-origin-label', new Element()], ['ai-prompt-text', new Element()],
      ['copy-md-url-btn', first], ['copy-ai-prompt-btn', second],
      ['copy-full-md-btn', new Element()], ['doc-search', new Element()],
    ]);
    const requests: Array<ReturnType<typeof Promise.withResolvers<void>>> = [];
    const timers = new Map<number, () => void>();
    let sequence = 0;
    runInNewContext(readFileSync(new URL('../../public/api-docs/app.js', import.meta.url), 'utf8'), {
      window: { location: { origin: 'https://example.test' } },
      document: { getElementById: (id: string) => elements.get(id), querySelectorAll: () => [] },
      navigator: { clipboard: { writeText() {
        const request = Promise.withResolvers<void>();
        requests.push(request);
        return request.promise;
      } } },
      setTimeout(callback: () => void, delay: number) {
        assert.equal(delay, 1600);
        timers.set(++sequence, callback);
        return sequence;
      },
      clearTimeout(id: number) { timers.delete(id); },
    });
    first.click();
    requests[0]!.resolve();
    await nextTurn();
    assert.equal(first.textContent, '✓ 已复制');
    assert.equal(timers.size, 1);

    first.click();
    first.click();
    second.click();
    requests[2]!.resolve();
    requests[1]!.reject(new Error('stale clipboard request'));
    requests[3]!.reject(new Error('clipboard permission denied'));
    await nextTurn();
    assert.equal(first.textContent, '✓ 已复制');
    assert.equal(second.textContent, '复制失败');
    assert.deepEqual([...timers.keys()], [2, 3]);

    for (const reset of timers.values()) reset();
    assert.equal(first.textContent, '复制 Markdown 链接');
    assert.equal(second.textContent, '复制 AI 提示词');
    assert.equal(first.classes.has('is-copied'), false);
  });

  test('api-docs app.js 拒绝非 HTTP(S) origin、转义 cURL 单引号并容忍损坏 Markdown JSON 与缺失节点', async () => {
    class Element {
      textContent = '';
      dataset: Record<string, string> = {};
      attrs = new Map<string, string>();
      classes = new Set<string>();
      classList = {
        toggle: (name: string, force?: boolean) => {
          if (force) this.classes.add(name);
          else this.classes.delete(name);
        },
        remove: (name: string) => { this.classes.delete(name); },
      };
      listeners = new Map<string, () => void>();
      constructor(label = '') { this.textContent = label; }
      getAttribute(name: string) { return this.attrs.get(name) ?? null; }
      addEventListener(event: string, fn: () => void) { this.listeners.set(event, fn); }
      click() { this.listeners.get('click')?.call(this); }
    }
    const originLabel = new Element();
    originLabel.dataset.configuredOrigin = 'javascript:alert(1)';
    const copyFullBtn = new Element('复制完整 Markdown');
    const rawMdNode = new Element('{bad-json');
    const curlNode = new Element();
    curlNode.attrs.set('data-curl-json', '{"q":"it\'s ok"}');
    const elements = new Map([
      ['live-origin-label', originLabel],
      ['copy-full-md-btn', copyFullBtn],
      ['raw-markdown-data', rawMdNode],
    ]);
    const timers: Array<() => void> = [];
    runInNewContext(readFileSync(new URL('../../public/api-docs/app.js', import.meta.url), 'utf8'), {
      window: { location: { origin: 'https://safe.example/' } },
      document: {
        getElementById: (id: string) => elements.get(id) ?? null,
        querySelectorAll: (selector: string) => selector === '.curl-snippet' ? [curlNode] : [],
      },
      navigator: { clipboard: { writeText: async () => {} } },
      setTimeout: (cb: () => void) => { timers.push(cb); return timers.length; },
      clearTimeout: () => {},
    });
    assert.equal(originLabel.textContent, 'https://safe.example');
    assert.match(curlNode.textContent, /^curl -X POST 'https:\/\/safe\.example\/api\/calculate'/);
    assert.ok(curlNode.textContent.includes("'\\''"));
    assert.doesNotThrow(() => copyFullBtn.click());
    assert.equal(copyFullBtn.textContent, '复制失败');
    for (const reset of timers) reset();
    assert.equal(copyFullBtn.textContent, '复制完整 Markdown');
  });
});

describe("question inspiration library", () => {
  describe('问题灵感场景化题库与检索', () => {
    it('能够准确推断本命、合盘、占卜与工具 4 种场景模式', () => {
      assert.equal(inferInspirationMode('bazi'), 'natal');
      assert.equal(inferInspirationMode('ziwei'), 'natal');
      assert.equal(inferInspirationMode('bazi-ziwei'), 'natal');
      assert.equal(inferInspirationMode('astrolabe'), 'natal');
      assert.equal(inferInspirationMode('bazi-synastry'), 'compatibility');
      assert.equal(inferInspirationMode('ziwei-synastry'), 'compatibility');
      assert.equal(inferInspirationMode('liuren'), 'divination');
      assert.equal(inferInspirationMode('custom-oracle'), 'divination');
      assert.equal(inferInspirationMode('tarot'), 'divination');
      assert.equal(inferInspirationMode('almanac'), 'tool');
      assert.equal(inferInspirationMode('residential'), 'tool');
      assert.equal(inferInspirationMode('chinese-naming'), 'tool');
      assert.equal(inferInspirationMode('taiyi'), 'tool');
      assert.equal(inferInspirationMode('bazi', 'divination'), 'divination');
    });

    it('覆盖断事大库 9 大分类、本命大库 7 大专题与 10 类合盘关系场景', async () => {
      const { MATTER_INSPIRATION_TABS, NATAL_INSPIRATION_TABS, COMPAT_INSPIRATION_TABS } = await loadInspirationLibrary();
      assert.equal(MATTER_INSPIRATION_TABS.length, 9);
      assert.equal(NATAL_INSPIRATION_TABS.length, 7);
      assert.deepEqual(
        COMPAT_INSPIRATION_TABS.map((t) => t.id),
        SYNASTRY_RELATIONSHIP_OPTIONS.map((o) => o.value),
      );

      const matterCount = MATTER_INSPIRATION_TABS.reduce(
        (sum, tab) => sum + tab.sections.reduce((s, sec) => s + sec.items.length, 0),
        0,
      );
      const natalCount = NATAL_INSPIRATION_TABS.reduce(
        (sum, tab) => sum + tab.sections.reduce((s, sec) => s + sec.items.length, 0),
        0,
      );
      const compatCount = COMPAT_INSPIRATION_TABS.reduce(
        (sum, tab) => sum + tab.sections.reduce((s, sec) => s + sec.items.length, 0),
        0,
      );
      assert.ok(matterCount >= 320, `expected matterCount >= 320, got ${matterCount}`);
      assert.ok(natalCount >= 65, `expected natalCount >= 65, got ${natalCount}`);
      assert.ok(compatCount >= 60, `expected compatCount >= 60, got ${compatCount}`);
    });

    it('合盘模式下根据当前关系自动置顶并激活对应场景标签', async () => {
      const library = await loadInspirationLibrary();
      for (const rel of SYNASTRY_RELATIONSHIP_OPTIONS) {
        const resolved = resolveInspirationTabs(library, {
          mode: 'compatibility',
          method: 'bazi-synastry',
          compatRelationship: rel.value,
        });
        assert.equal(resolved.canSwitchToMatter, true);
        assert.equal(resolved.primaryLabel, '合盘场景');
        assert.equal(resolved.defaultTabId, rel.value);
        assert.equal(resolved.tabs[0]?.id, rel.value);
        assert.equal(resolved.tabs.length, SYNASTRY_RELATIONSHIP_OPTIONS.length);
      }

      const matterSwitch = resolveInspirationTabs(library, {
        mode: 'compatibility',
        method: 'bazi-synastry',
        compatRelationship: 'career',
        libraryView: 'matter',
      });
      assert.deepEqual(
        matterSwitch.tabs.map((t) => t.id),
        library.MATTER_INSPIRATION_TABS.map((t) => t.id),
      );
    });

    it('全部 46 项非合盘术数与工具页均挂载专属灵感页签且支持视角切换', async () => {
      const library = await loadInspirationLibrary();
      const expectedMethods: InspirationMethod[] = [
        'bazi',
        'ziwei',
        'bazi-ziwei',
        'minglu',
        'fortune',
        'astrolabe',
        'astrolabe-range',
        'qizheng',
        'qizheng-range',
        'vedic',
        'suyao',
        'human-design',
        'maya',
        'qimen-lifetime',
        'bazi-reverse',
        'qimen',
        'liuren',
        'jinkoujue',
        'xiaoliuren',
        'meihua',
        'liuyao',
        'horary',
        'instant',
        'random-divination',
        'tarot',
        'lenormand',
        'runes',
        'ziwei-cards',
        'yapai',
        'ssgw',
        'sanshan-shengbei',
        'zhuge',
        'custom-oracle',
        'almanac',
        'calendar',
        'bazhai',
        'xuankong',
        'residential',
        'chinese-name',
        'chinese-naming',
        'character-query',
        'zhouyi',
        'number-energy',
        'taiyi',
        'huangji-jingshi',
        'wuyun-liuqi',
      ];

      for (const method of expectedMethods) {
        const mode = inferInspirationMode(method);
        const resolved = resolveInspirationTabs(library, { mode, method });
        assert.equal(resolved.defaultTabId, 'special', `method=${method}`);
        assert.equal(resolved.tabs[0]?.id, 'special', `method=${method}`);
        assert.ok((resolved.tabs[0]?.sections.length ?? 0) > 0, `method=${method}`);
      }

      const natalBazi = resolveInspirationTabs(library, { mode: 'natal', method: 'bazi' });
      assert.equal(natalBazi.canSwitchToMatter, true);
      assert.equal(natalBazi.primaryLabel, '本命专题');
      assert.ok(natalBazi.tabs.map((t) => t.id).includes('natal-core'));
      assert.ok(natalBazi.tabs.map((t) => t.id).includes('natal-study-growth'));

      const divLiuren = resolveInspirationTabs(library, { mode: 'divination', method: 'liuren' });
      assert.equal(divLiuren.canSwitchToMatter, false);
      assert.equal(divLiuren.tabs[0]?.label, '六壬断课');
    });

    it('全量题库符合简洁展示、详细解析维度与 Prompt 安全格式要求', async () => {
      const library = await loadInspirationLibrary();
      const allSections: Array<{ scope: string; secId: string; items: readonly InspirationEntry[] }> = [];

      for (const tab of library.MATTER_INSPIRATION_TABS) {
        for (const sec of tab.sections) allSections.push({ scope: `matter:${tab.id}:${sec.id}`, secId: sec.id, items: sec.items });
      }
      for (const tab of library.NATAL_INSPIRATION_TABS) {
        for (const sec of tab.sections) allSections.push({ scope: `natal:${tab.id}:${sec.id}`, secId: sec.id, items: sec.items });
      }
      for (const tab of library.COMPAT_INSPIRATION_TABS) {
        for (const sec of tab.sections) allSections.push({ scope: `compat:${tab.id}:${sec.id}`, secId: sec.id, items: sec.items });
      }
      for (const [method, group] of Object.entries(library.METHOD_SPECIAL_INSPIRATION)) {
        if (!group) continue;
        for (const sec of group.sections) allSections.push({ scope: `method:${method}:${sec.id}`, secId: sec.id, items: sec.items });
      }

      const reservedHeadingPattern = /【(?:问题|所问|用户问题|用户具体问题|求测背景|求测人|补充背景)】/;
      for (const { scope, items } of allSections) {
        const seenLabels = new Set<string>();
        for (const entry of items) {
          assert.ok(entry.label.length >= 2 && entry.label.length <= 12, `${scope} label="${entry.label}" length=${entry.label.length}`);
          assert.ok(!seenLabels.has(entry.label), `${scope} duplicate label="${entry.label}"`);
          seenLabels.add(entry.label);
          assert.ok(entry.question.length >= 8 && entry.question.length <= 34, `${scope} "${entry.label}" summary length=${entry.question.length}`);
          assert.ok(entry.dimensions.length >= 3, `${scope} "${entry.label}" dimensions=${entry.dimensions.length}`);
          assert.ok(entry.prompt.length >= 90 && entry.prompt.length <= 650, `${scope} "${entry.label}" prompt length=${entry.prompt.length}`);
          assert.ok(!entry.prompt.includes('\n\n'), `${scope} "${entry.label}" prompt must not contain double newlines`);
          assert.ok(!reservedHeadingPattern.test(entry.prompt), `${scope} "${entry.label}" prompt contains reserved heading`);
        }
      }

      const lostItem = library.MATTER_INSPIRATION_TABS
        .flatMap((t) => t.sections)
        .find((s) => s.id === 'matter-lost')?.items.find((i) => i.label === '寻找失物');
      assert.ok(lostItem);
      assert.equal(parseQuestionContext(lostItem.prompt).inferredTopic, 'lost');

      const studyItem = library.MATTER_INSPIRATION_TABS
        .flatMap((t) => t.sections)
        .find((s) => s.id === 'matter-study')?.items.find((i) => i.label === '考公考编');
      assert.ok(studyItem);
      assert.equal(parseQuestionContext(studyItem.prompt).inferredTopic, 'academic');
    });

    it('支持跨分类与跨视角全局搜索、同义词命中且结果不重复', async () => {
      const library = await loadInspirationLibrary();
      const matterResolved = resolveInspirationTabs(library, { mode: 'divination', method: 'liuren' });
      const natalResolved = resolveInspirationTabs(library, { mode: 'natal', method: 'bazi' });
      const compatResolved = resolveInspirationTabs(library, {
        mode: 'compatibility',
        method: 'bazi-synastry',
        compatRelationship: 'marriage',
      });

      const queriesInMatter = ['裸辞', '二胎', '试管', '官司', '封号', '正缘', '失物', '摇号', '解梦'];
      for (const kw of queriesInMatter) {
        const sections = searchInspirationTabs(matterResolved.tabs, 'special', kw);
        const items = sections.flatMap((s) => s.items);
        assert.ok(items.length > 0, `matter keyword=${kw}`);
        const uniqueKeys = new Set(items.map((i) => `${i.label}::${i.question}`));
        assert.equal(uniqueKeys.size, items.length);
        assert.ok(items.every((i) => (i.dimensions?.length ?? 0) >= 3));
      }

      const natalHits = searchInspirationTabs(natalResolved.tabs, 'special', '正缘');
      assert.ok(natalHits.flatMap((s) => s.items).length > 0);

      const compatHits = searchInspirationTabs(compatResolved.tabs, 'marriage', '合婚');
      assert.ok(compatHits.flatMap((s) => s.items).length > 0);

      const multiTokenHits = searchInspirationTabs(matterResolved.tabs, 'special', '事业 跳槽');
      assert.ok(multiTokenHits.flatMap((s) => s.items).some((i) => i.label === '离职时机'));

      const crossViewHits = searchInspirationTabs(
        [...natalResolved.tabs, ...library.MATTER_INSPIRATION_TABS],
        'special',
        '裸辞',
      );
      const crossItems = crossViewHits.flatMap((s) => s.items);
      assert.ok(crossItems.some((i) => i.label === '离职时机'));
      const crossKeys = new Set(crossItems.map((i) => `${i.label}::${i.question}`));
      assert.equal(crossKeys.size, crossItems.length);
    });
  });

  function findElements(tree: unknown, match: (element: ReactElement<any>) => boolean, out: ReactElement<any>[] = []): ReactElement<any>[] {
    if (Array.isArray(tree)) {
      for (const child of tree) findElements(child, match, out);
    } else if (tree && typeof tree === 'object' && 'type' in tree && 'props' in tree) {
      const el = tree as ReactElement<any>;
      if (match(el)) out.push(el);
      findElements(el.props.children, match, out);
    }
    return out;
  }

  describe('问题灵感发送标题与内容分离', () => {
    it('resolveComposerSubmission 正确处理标题直发、标题附加补充与改写文本', () => {
      const bound = {
        label: '离职时机',
        prompt: '我想占断「离职时机」（现在适不适合离职跳槽）。请直接依据当前盘面深入解析。',
      };

      assert.deepEqual(resolveComposerSubmission('离职时机', bound), {
        content: bound.prompt,
        displayContent: '离职时机',
      });

      assert.deepEqual(resolveComposerSubmission('离职时机，', bound), {
        content: bound.prompt,
        displayContent: '离职时机',
      });

      assert.deepEqual(resolveComposerSubmission('离职时机，目前在考虑转去外企', bound), {
        content: `${bound.prompt}\n用户补充：目前在考虑转去外企`,
        displayContent: '离职时机，目前在考虑转去外企',
      });

      assert.deepEqual(resolveComposerSubmission('今天适合面试吗', bound), {
        content: '今天适合面试吗',
      });
    });

    it('持久化校验与 Markdown 导出优先使用简短展示标题', () => {
      assert.equal(isReadingMessageList([
        { role: 'user', content: '完整提示词内容', displayContent: '离职时机' },
        { role: 'assistant', content: '解析结果' },
      ]), true);

      assert.equal(isReadingMessageList([
        { role: 'user', content: '普通提问' },
      ]), true);

      assert.equal(isReadingMessageList([
        { role: 'user', content: '完整提示词内容', displayContent: 123 },
      ]), false);

      const exported = buildMarkdownExport([
        { role: 'user', content: '我想占断「离职时机」……（此处省略五百字完整提示词）', displayContent: '离职时机' },
        { role: 'assistant', content: '建议先骑驴找马。' },
      ]);
      assert.ok(exported.includes('## 追问 1\n\n离职时机\n'));
      assert.ok(!exported.includes('此处省略五百字完整提示词'));
    });

    it('AI 对话选择灵感后输入框和气泡仅展示简单标题，实际请求仍发送完整指令', async (t) => {
      let capturedOnSelect: ((q: string, item?: { label?: string; question: string; prompt: string }) => void) | undefined;
      const modalActions = {
        close() {},
        openInspiration(opts: any) {
          capturedOnSelect = opts.onSelect;
          return 1;
        },
      };

      const runner = createHookRunner(modalActions);
      t.after(runner.dispose);

      const localStorage = installStorage(t);
      setGlobal(t, 'window', Object.assign(new EventTarget(), { localStorage }));
      setGlobal(t, 'requestAnimationFrame', () => 1);
      setGlobal(t, 'cancelAnimationFrame', () => {});

      const sentRequests: Array<{ body: any }> = [];
      setGlobal(t, 'fetch', async (_url: unknown, init?: RequestInit) => {
        sentRequests.push({ body: JSON.parse(String(init?.body ?? '{}')) });
        const sse = [
          'data: {"choices":[{"delta":{"content":"简明结论"}}]}\n\n',
          'data: {"choices":[{"delta":{},"finish_reason":"stop"}]}\n\n',
          'data: [DONE]\n\n',
        ].join('');
        return new Response(sse, { status: 200, headers: { 'content-type': 'text/event-stream' } });
      });

      setWebAiMode('custom');
      writeWebAiConfig({ baseUrl: 'https://example.com/v1', apiKey: 'test-key', model: 'test-model' });

      const render = () => runner.render(() => ChartAiReadingPanel({
        variant: 'result',
        prompt: '测试八字盘面提示词',
        inspiration: { method: 'bazi', mode: 'natal' },
      }));

      let tree = render();
      const composer = () => findElements(tree, (el) => el.type === AiFollowupComposer)[0]!;
      const inspButton = findElements(composer().props.leftAction, (el) => typeof el.props.onClick === 'function')[0]!;
      inspButton.props.onClick();
      assert.ok(capturedOnSelect);

      const fullPrompt = '请结合我的本命盘与岁运节奏，围绕「正缘画像与婚恋时机」做系统深入解读。1. 性格特征\n2. 相识途径';
      capturedOnSelect!(fullPrompt, {
        label: '正缘画像',
        question: '真正适合相守的正缘是什么样、通过什么途径相遇',
        prompt: fullPrompt,
      });

      tree = render();
      assert.equal(composer().props.value, '正缘画像');

      composer().props.onSend();
      await new Promise((resolve) => setTimeout(resolve, 20));
      tree = render();

      assert.equal(sentRequests.length, 1);
      const sentUserMessage = sentRequests[0]!.body.messages.find((m: any) => m.role === 'user')?.content ?? '';
      assert.ok(sentUserMessage.includes(fullPrompt));

      const msgList = findElements(tree, (el) => el.type === AiMessageList)[0]!;
      assert.equal(msgList.props.messages[0]?.role, 'user');
      assert.equal(msgList.props.messages[0]?.displayContent, '正缘画像');
      assert.equal(msgList.props.messages[0]?.content, fullPrompt);

      const renderedBubble = AiMessageList({ messages: msgList.props.messages, variant: 'result' });
      const userParagraph = findElements(renderedBubble, (el) => el.type === 'p')[0]!;
      assert.equal(userParagraph.props.children, '正缘画像');
    });
  });

  test('品牌配置、远端清单、存储事务、Agent 锁与 AI 配置边界回归校验', async (t) => {
    // 1. brand-config meritBoxUrl 协议安全检查
    assert.equal(resolveBrandConfig({ VITE_MERIT_BOX_URL: 'https://support.example.com/donate?ref=1' }).meritBoxUrl, 'https://support.example.com/donate?ref=1');
    assert.equal(resolveBrandConfig({ VITE_MERIT_BOX_URL: 'javascript:alert(1)' }).meritBoxUrl, '');
    assert.equal(resolveBrandConfig({ VITE_MERIT_BOX_URL: 'data:text/html,<script>alert(1)</script>' }).meritBoxUrl, '');
    assert.equal(resolveBrandConfig({ VITE_MERIT_BOX_URL: 'https://user:pass@example.com/' }).meritBoxUrl, '');
    assert.equal(resolveBrandConfig({ VITE_MERIT_BOX_URL: 'https://example.com/\tbad' }).meritBoxUrl, '');

    // 2. parseAssetManifest 非 200 取消流、无效 JSON 中文错误与 hex 色值校验
    let cancelled = false;
    const body500 = new ReadableStream({
      start(controller) { controller.enqueue(new TextEncoder().encode('err')); },
      cancel() { cancelled = true; },
    });
    await assert.rejects(
      () => parseAssetManifest(new Response(body500, { status: 500 })),
      /资源清单拉取失败（500）/,
    );
    assert.equal(cancelled, true);
    await assert.rejects(
      () => parseAssetManifest(new Response('{bad json', { status: 200, headers: { 'content-type': 'application/json' } })),
      /资源清单格式无效/,
    );
    const badHexManifest = validateRemoteAssetManifest({
      version: 1,
      packages: {},
      skins: [{ id: 'custom-a', label: '测试', swatches: ['#12345', '#fff', '#000000'] }],
    });
    assert.equal(badHexManifest?.skins?.length, 0);

    // 3. withAgentSessionWriteLock 同步抛错应返回 rejected Promise，且兼容缺少 request 的 locks mock
    setGlobal(t, 'navigator', { locks: {} });
    await assert.rejects(
      withAgentSessionWriteLock(() => { throw new Error('sync boom'); }),
      /sync boom/,
    );

    // 4. readCustomWebAiConfig 凭证 JSON 损坏时保留 baseUrl 与 model；commitWebAiValues 未来时间戳可自愈
    const storage = installStorage(t);
    storage.setItem(WEB_AI_STORAGE_KEYS.baseUrl, 'https://example.com/v1');
    storage.setItem(WEB_AI_STORAGE_KEYS.model, 'gpt-test');
    storage.setItem(WEB_AI_STORAGE_KEYS.credentials, '{broken');
    assert.deepEqual(readCustomWebAiConfig(), { baseUrl: 'https://example.com/v1', apiKey: '', model: 'gpt-test' });
    storage.setItem('mingyu.v2.ai.pendingWrite', JSON.stringify({
      startedAt: Date.now() + 3_600_000,
      previous: [[WEB_AI_STORAGE_KEYS.model, 'old-model']],
    }));
    assert.equal(writeWebAiConfig({ model: 'recovered-model' }), true);
    assert.equal(storage.getItem(WEB_AI_STORAGE_KEYS.model), 'recovered-model');
    assert.equal(storage.getItem('mingyu.v2.ai.pendingWrite'), null);

    // 5. loadWebAiProfiles 过滤非法 apiKey 字段
    storage.setItem(WEB_AI_STORAGE_KEYS.profiles, JSON.stringify([
      { id: 'bad', baseUrl: 'https://example.com/v1', model: 'm', apiKey: { nested: true }, name: 'bad', updatedAt: '' },
      { id: 'ok', baseUrl: 'https://example.com/v1', model: 'm', apiKey: 'sk', name: 'ok', updatedAt: '' },
    ]));
    assert.deepEqual(loadWebAiProfiles(false).map((p) => p.id), ['ok']);

    // 6. diagnoseWebAiConnection 不误把端口/请求号当 HTTP 状态码
    const diagnosis = await diagnoseWebAiConnection(
      { baseUrl: 'https://example.com/v1', apiKey: 'sk', model: 'm' },
      async () => { throw new Error('connect failed at 127.0.0.1:8401 request 14042'); },
    );
    assert.equal(diagnosis.ok, false);
    assert.doesNotMatch(diagnosis.message, /密钥认证未通过|接口路径不存在/);
    assert.equal(diagnosis.message, 'connect failed at 127.0.0.1:8401 request 14042');

    // 7. updateHistoryBatchInDb 捕获 tx.onerror 根因；QuotaExceededError 给出中文空间提示；import 忽略不可序列化原盘
    const { metadata, originals } = installHistoryDb(t);
    const saved = await saveDivinationRecord({
      id: 'meta-keep', method: 'tarot', question: '初问', inputJson: '{}', result: { data: { cards: ['愚者'] } },
    });
    assert.ok(saved);
    // 元数据更新时事务内读取原盘，避免并发删改导致旧快照回写
    const updated = await saveDivinationRecord({
      id: 'meta-keep', method: 'tarot', question: '追问', inputJson: '{}',
    });
    assert.equal(updated?.question, '追问');
    assert.deepEqual(originals.get('meta-keep')?.result, { data: { cards: ['愚者'] } });

    const circular: Record<string, unknown> = { data: { ok: true } };
    circular.self = circular;
    const imported = await importDivinationRecords([
      { id: 'bad-circular', method: 'tarot', question: 'q', inputJson: '{}', fullResult: circular },
      { id: 'good-row', method: 'tarot', question: 'q2', inputJson: '{}', fullResult: { data: { cards: ['太阳'] } } },
    ]);
    assert.equal(imported.added, 1);
    assert.equal(imported.failed, true);
    assert.ok(metadata.has('good-row'));
    assert.ok(!metadata.has('bad-circular'));

    // QuotaExceededError 错误传播与提示
    let capturedError: unknown;
    const origOpen = globalThis.indexedDB.open.bind(globalThis.indexedDB);
    const quotaErr = new DOMException('quota', 'QuotaExceededError');
    const toastErrors: string[] = [];
    const origToastError = toast.error;
    toast.error = ((msg: string) => { toastErrors.push(msg); return ''; }) as typeof toast.error;
    t.after(() => { toast.error = origToastError; });
    Object.defineProperty(globalThis, 'indexedDB', {
      configurable: true,
      value: {
        open() {
          const req = origOpen('mingyu-local-db', 1);
          const wrap = () => {
            const realDb = req.result;
            const origTx = realDb.transaction.bind(realDb);
            realDb.transaction = (...args: Parameters<typeof realDb.transaction>) => {
              const tx = origTx(...args);
              const origStore = tx.objectStore.bind(tx);
              tx.objectStore = (name: string) => {
                const st = origStore(name);
                const origPut = st.put.bind(st);
                st.put = (val: unknown) => {
                  const r = origPut(val);
                  queueMicrotask(() => {
                    Object.defineProperty(r, 'error', { value: quotaErr, configurable: true });
                    tx.onerror?.({ target: r } as unknown as Event);
                    tx.onabort?.({} as Event);
                  });
                  return r;
                };
                return st;
              };
              return tx;
            };
          };
          const proxyReq = {
            get result() { return req.result; },
            set onupgradeneeded(fn: IDBOpenDBRequest['onupgradeneeded']) { req.onupgradeneeded = fn; },
            set onerror(fn: IDBOpenDBRequest['onerror']) { req.onerror = fn; },
            set onblocked(fn: IDBOpenDBRequest['onblocked']) { req.onblocked = fn; },
            set onsuccess(fn: IDBOpenDBRequest['onsuccess']) {
              req.onsuccess = (ev) => { wrap(); fn?.call(req, ev); };
            },
          };
          return proxyReq;
        },
      },
    });
    const batchOut = await updateHistoryBatchInDb(
      () => ({ entries: [{ meta: { id: 'q-fail', updatedAt: '2026-01-01' } }], deleteIds: [], result: true }),
      undefined,
      { onError: (err) => { capturedError = err; } },
    );
    assert.equal(batchOut, null);
    assert.equal(capturedError, quotaErr);
    assert.equal(await saveDivinationRecord({ id: 'q-toast', method: 'tarot', question: 'q', inputJson: '{}', result: { data: { cards: ['星'] } } }), null);
    assert.ok(toastErrors.some((msg) => msg.includes('存储空间已满')));

    // 8. stageFloorPlanImages 在损坏附件校验失败后不扣减剩余预算
    const badPngBase64 = btoa('not-a-real-png-header-at-all');
    const staged = await stageFloorPlanImages(
      [{
        id: 'p1', name: '宅', location: '', floor: '', notes: '',
        orientationKind: 'degree', sitMountain: '子', degree: 180, degreeReading: 'facing',
        measurementTarget: 'balcony', northReference: 'true', magneticDeclination: 0, uncertaintyDegrees: 1,
        constructionYear: 2024, xuankongMode: '下卦', flowGranularity: 'year', flowYear: 2026, flowDate: '2026-01-01',
        residents: [], primaryResidentId: '', roomPlacements: {},
        floorPlan: {
          imageId: 'img-bad', imageName: 'bad.png', imageWidth: 100, imageHeight: 100,
          compassCenterX: 50, compassCenterY: 50, compassSize: 58, compassOpacity: 78,
          topDirection: 'north', fineAngle: 0, showCompass: true, showBazhaiLayer: true,
          showXuankongLayer: true, showNineGrid: false, showMarkers: true, markers: [],
        },
        updatedAt: '2026-01-01T00:00:00.000Z',
      }],
      new Map(),
      [{ profileId: 'p1', imageId: 'img-bad', mime: 'image/png', base64: badPngBase64 }],
    );
    assert.equal(staged.restored.get('p1'), null);
    assert.equal(staged.written.size, 0);

    // 9. restoreLocalItems 恢复工作台偏好时同步应用五行配色模式
    const attrs = new Map<string, string>();
    setGlobal(t, 'window', Object.assign(new EventTarget(), {
      localStorage: storage,
      requestAnimationFrame: () => 0,
      cancelAnimationFrame() {},
    }));
    setGlobal(t, 'document', {
      documentElement: {
        setAttribute: (k: string, v: string) => attrs.set(k, v),
        removeAttribute: (k: string) => attrs.delete(k),
        getAttribute: (k: string) => attrs.get(k) ?? null,
        style: { removeProperty() {} },
      },
      querySelector: () => null,
    });
    const restoreSummary = restoreLocalItems({
      [WORKSPACE_PREFERENCES_STORAGE_KEY]: JSON.stringify({ theme: 'jade', wuxingColorMode: 'mono' }),
    }, storage);
    assert.equal(restoreSummary.settingsRestored, 1);
    assert.equal(attrs.get('data-wuxing-color'), 'mono');
    assert.equal(attrs.get('data-accent-theme'), 'jade');
  });
});
