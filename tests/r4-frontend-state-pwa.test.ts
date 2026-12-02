import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import test from 'node:test';
import ts from 'typescript';
import { downloadOfflinePack, inspectOfflinePackStatus, type PwaOfflineManifest } from '../src/lib/pwa';

const sourceRoot = new URL('../src/', import.meta.url);

test('spread metadata matches the decks and the studio loads only the requested deck', async (t) => {
  const deckLoads: string[] = [];
  const hook = registerHooks({
    load(url, context, nextLoad) {
      const deck = /\/systems\/(tarot|lenormand)-data\.json$/.exec(url)?.[1];
      if (deck) deckLoads.push(deck);
      if (url.endsWith('.css')) return { format: 'module', source: '', shortCircuit: true };
      return nextLoad(url, context);
    },
  });
  t.after(() => hook.deregister());

  for (const deck of ['tarot', 'lenormand']) {
    const metadata = readFileSync(new URL(`systems/${deck}-spreads-meta.ts`, sourceRoot), 'utf8');
    assert.deepEqual(ts.preProcessFile(metadata, true, true).importedFiles, []);
  }
  const shared = readFileSync(new URL('app/components/divination/divination-shared.tsx', sourceRoot), 'utf8');
  const imports = ts.preProcessFile(shared, true, true).importedFiles.map(({ fileName }) => fileName);
  assert.deepEqual(imports.filter((path) => /\/(tarot|lenormand)[.-]/.test(path)).sort(), [
    '../../../systems/lenormand-spreads-meta', '../../../systems/tarot-spreads-meta',
  ]);
  const { TAROT_SPREAD_LIST, LENORMAND_SPREAD_LIST } = await import('../src/app/components/divination/divination-shared');
  assert.deepEqual(deckLoads, []);
  const { loadCardStudioDeck } = await import('../src/app/components/divination/CardDrawStudio');
  assert.deepEqual(deckLoads, []);

  const tarot = await loadCardStudioDeck('tarot');
  assert.deepEqual(deckLoads, ['tarot']);
  assert.strictEqual(tarot.spreads(), TAROT_SPREAD_LIST);
  assert.equal(tarot.cards.length, 78);

  const lenormand = await loadCardStudioDeck('lenormand');
  assert.deepEqual(deckLoads, ['tarot', 'lenormand']);
  assert.strictEqual(lenormand.spreads(), LENORMAND_SPREAD_LIST);
  assert.equal(lenormand.cards.length, 36);

  const { default: tarotData } = await import('../src/systems/tarot-data.json');
  const { default: lenormandData } = await import('../src/systems/lenormand-data.json');
  assert.deepEqual(TAROT_SPREAD_LIST, Object.entries(tarotData.spreads).map(([id, spread]) => ({ id, ...spread })));
  assert.deepEqual(LENORMAND_SPREAD_LIST, Object.entries(lenormandData.spreads).map(([id, spread]) => ({
    id, ...spread, cardCount: spread.positions.length,
  })));
});

class PromptElement extends EventTarget {
  children: PromptElement[] = [];
  classList = { toggle() {} };
  textContent = '';
  value = '';

  constructor(readonly tag: string) { super(); }
  setAttribute() {}
  append(...children: PromptElement[]) { this.children.push(...children); }
  appendChild(child: PromptElement) { this.append(child); }
  replaceChildren(...children: PromptElement[]) { this.children = children; }
  querySelectorAll(selector: string): PromptElement[] {
    return this.children.flatMap((child) => [
      ...(child.tag === selector ? [child] : []), ...child.querySelectorAll(selector),
    ]);
  }
  querySelector(selector: string) { return this.querySelectorAll(selector)[0] ?? null; }
}

test('clearing a result question clears the saved payload and regenerated preview, and a new edit applies', { timeout: 5000 }, async (t) => {
  const { calculate } = await import('../src/calculate');
  const { splitPromptQuestion } = await import('../src/prompt-question');
  const { buildResultPageRepromptRequest, createResultPrompt } = await import('../src/v2-ui/result-page/prompt');
  const { createResultState, NO_RESULT_QUESTION } = await import('../src/v2-ui/result-page/state');

  const globals = {
    document: {
      createElement: (tag: string) => new PromptElement(tag),
      createElementNS: (_namespace: string, tag: string) => new PromptElement(tag),
    },
    window: Object.assign(new EventTarget(), { setTimeout, clearTimeout }),
  };
  for (const [name, value] of Object.entries(globals)) {
    const original = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { configurable: true, value });
    t.after(() => {
      if (original) Object.defineProperty(globalThis, name, original);
      else Reflect.deleteProperty(globalThis, name);
    });
  }

  const method = 'liuyao';
  const question = '之前的问题：这段感情如何发展？';
  const payload = {
    question,
    currentTime: '2026-06-01T00:00:00.000Z',
    liuyao: { method: 'manual', yaos: [6, 7, 8, 9, 7, 8] },
  };
  const result = await calculate(method, payload);
  const state = createResultState(() => '页面的默认问题');
  assert.equal(state.buildComposedQuestion(method), '页面的默认问题');
  state.currentCtx = { mode: 'divination', activeMethod: method, question };
  state.questionDraft = question;
  state.lastAppliedQuestion = question;
  state.includeClassics = false;
  state.promptDensityTier = 'standard';

  type PromptOptions = Parameters<typeof createResultPrompt>[0];
  type ResultChange = Parameters<NonNullable<PromptOptions['onActiveResultChange']>>;
  const options: PromptOptions = { container: {} as HTMLElement, sharedAiPane: null, onBackToForm() {} };
  const board = { refreshReport() {} } as unknown as Parameters<typeof createResultPrompt>[2];
  const prompt = createResultPrompt(options, state, board, async () => assert.fail('Existing board was recalculated'));
  t.after(() => {
    state.lifetime.abort();
    prompt.cancelPendingWork();
  });
  prompt.syncResultPromptDisplay(method, payload, result);

  const applyQuestion = (value: string) => new Promise<ResultChange>((resolve) => {
    options.onActiveResultChange = (...args) => resolve(args);
    prompt.questionTextarea.value = value;
    prompt.questionTextarea.dispatchEvent(new Event('input'));
    prompt.questionTextarea.dispatchEvent(new Event('blur'));
  });

  const [, clearedPayload, clearedResult] = await applyQuestion('  ');
  assert.equal(state.currentCtx.question, '');
  assert.equal(state.buildComposedQuestion(method), '');
  assert.equal(clearedPayload.question, '');
  assert.equal(state.latestPayload.question, '');
  const request = buildResultPageRepromptRequest(method, state.buildComposedQuestion(method), payload.currentTime,
    { latestPayload: state.latestPayload, latestResult: result }, {});
  assert.equal(request.question, NO_RESULT_QUESTION);
  assert.equal(splitPromptQuestion(state.latestRawPromptText).questionSection, `【问题】\n${NO_RESULT_QUESTION}`);
  assert.doesNotMatch(state.latestRawPromptText, /之前的问题/);
  const preview = prompt.promptDeliverySection.querySelector('pre');
  assert.ok(preview);
  assert.equal(preview.textContent, clearedResult.prompt?.text);
  assert.equal(splitPromptQuestion(preview.textContent).questionSection, '');
  assert.doesNotMatch(prompt.divinationCurrentQuestionStrong.textContent ?? '', /之前的问题/);

  const newQuestion = '我现在换工作顺利吗？';
  const [, updatedPayload, updatedResult] = await applyQuestion(newQuestion);
  assert.equal(state.currentCtx.question, newQuestion);
  assert.equal(updatedPayload.question, newQuestion);
  assert.equal(preview.textContent, updatedResult.prompt?.text);
  assert.match(splitPromptQuestion(preview.textContent).questionSection, /我现在换工作顺利吗/);
});

const coreUrl = '/static-data/version/tables.json';
const charactersUrl = '/character-data/version/index.json';
const offlineManifest: PwaOfflineManifest = {
  version: 'abcd1234',
  coreCount: 1, coreBytes: 100, coreAssets: [{ url: coreUrl, bytes: 100 }],
  characterCount: 1, characterBytes: 200, characterAssets: [{ url: charactersUrl, bytes: 200 }],
};

function offlineCache(onMatch?: (path: string) => void) {
  const responses = new Map<string, Response>();
  const reads: string[] = [];
  const bucket = {
    async match(path: string) {
      reads.push(path);
      onMatch?.(path);
      return responses.get(path)?.clone();
    },
    async put(path: string, response: Response) { responses.set(path, response.clone()); },
    async delete(path: string) { return responses.delete(path); },
  };
  const cacheStorage = {
    keys: async () => ['mingyu-v2-data-v1'],
    open: async () => bucket,
  } as unknown as CacheStorage;
  return { responses, reads, cacheStorage };
}

test('offline cache validates JSON once per entry version and scopes its inspections', async (t) => {
  const { responses, reads, cacheStorage } = offlineCache();
  const coreJson = '{"core":"downloaded offline fixture"}';
  const charJson = '{"characters":"legacy offline fixture"}';
  const parsed: string[] = [];
  const parse = JSON.parse;
  t.mock.method(JSON, 'parse', (input: string, reviver?: Parameters<typeof JSON.parse>[1]) => {
    if (input === coreJson || input === charJson) parsed.push(input);
    return parse(input, reviver);
  });
  const json = (body: string) => new Response(body, { headers: { 'content-type': 'application/json' } });
  responses.set(charactersUrl, json(charJson));
  const fetcher: typeof fetch = async () => json(coreJson);
  assert.deepEqual(await downloadOfflinePack(offlineManifest, 'core', undefined, { cacheStorage, fetcher }), {
    downloaded: 1, skipped: 0, failed: 0,
  });
  assert.deepEqual(parsed, [coreJson]);
  reads.length = 0;

  const core = await inspectOfflinePackStatus(offlineManifest, cacheStorage, { scope: 'core' });
  assert.equal(core.coreCached, 1);
  assert.equal(core.coreCachedBytes, 100);
  assert.equal(core.characterCached, 0);
  assert.deepEqual(reads, [coreUrl]);
  assert.deepEqual(parsed, [coreJson]);

  const all = await inspectOfflinePackStatus(offlineManifest, cacheStorage);
  assert.equal(all.characterCached, 1);
  assert.equal(all.characterCachedBytes, 200);
  assert.deepEqual(await inspectOfflinePackStatus(offlineManifest, cacheStorage), all);
  assert.deepEqual(await downloadOfflinePack(offlineManifest, 'core', undefined, { cacheStorage, fetcher }), {
    downloaded: 0, skipped: 1, failed: 0,
  });
  assert.deepEqual(parsed, [coreJson, charJson]);

  const nextManifest = { ...offlineManifest, version: 'feed1234' };
  await inspectOfflinePackStatus(nextManifest, cacheStorage, { scope: 'core' });
  await inspectOfflinePackStatus(nextManifest, cacheStorage, { scope: 'core' });
  assert.deepEqual(parsed, [coreJson, charJson, coreJson]);
});

test('offline inspection evicts corrupt JSON and a later download repairs it', async () => {
  const { responses, cacheStorage } = offlineCache();
  const inspect = (deepVerify = false) => inspectOfflinePackStatus(offlineManifest, cacheStorage, { scope: 'core', deepVerify });
  responses.set(coreUrl, new Response('{broken', { headers: { 'content-type': 'application/json' } }));
  assert.equal((await inspect()).coreCached, 0);
  assert.equal(responses.has(coreUrl), false);

  const download = (fetcher: typeof fetch) => downloadOfflinePack(offlineManifest, 'core', undefined, { cacheStorage, fetcher });
  assert.deepEqual(await download(async () => new Response('{broken', {
    headers: { 'content-type': 'application/json' },
  })), { downloaded: 0, skipped: 0, failed: 1 });
  assert.equal(responses.has(coreUrl), false);

  const repair: typeof fetch = async () => Response.json({ repaired: true });
  assert.deepEqual(await download(repair), { downloaded: 1, skipped: 0, failed: 0 });
  const validated = responses.get(coreUrl);
  assert.ok(validated);
  responses.set(coreUrl, new Response('{broken', { headers: validated.headers }));
  assert.equal((await inspect()).coreCached, 1);
  assert.equal((await inspect(true)).coreCached, 0);
  assert.equal(responses.has(coreUrl), false);
  assert.deepEqual(await download(repair), { downloaded: 1, skipped: 0, failed: 0 });
  assert.equal((await inspect()).coreCached, 1);
});

test('aborting offline inspection stops it before reading the next asset', async () => {
  const controller = new AbortController();
  const reason = new Error('inspection canceled');
  const { responses, cacheStorage, reads } = offlineCache(() => controller.abort(reason));
  responses.set(coreUrl, new Response('{broken', { headers: { 'content-type': 'application/json' } }));
  await assert.rejects(inspectOfflinePackStatus(offlineManifest, cacheStorage, { signal: controller.signal }), reason);
  assert.deepEqual(reads, [coreUrl]);
  assert.equal(responses.has(coreUrl), true);
});
