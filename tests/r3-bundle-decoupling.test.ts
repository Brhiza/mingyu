import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import test, { type TestContext } from 'node:test';
import { createElement, type ReactElement } from 'react';
import { prerender } from 'react-dom/static';
import ts from 'typescript';
import {
  closePlaceModalSession,
  closeQuestionInspirationSession,
  closeTermModalSession,
  getModalBusSnapshot,
  openPlaceModalSession,
  openQuestionInspirationSession,
  openTermModalSession,
} from '../src/app/modal-bus';
import * as runesMeta from '../src/systems/runes-meta';
import * as runesEngine from '../src/systems/runes';
import * as yapaiMeta from '../src/systems/yapai-meta';
import * as yapaiEngine from '../src/systems/yapai';
import * as ziweiCardsMeta from '../src/systems/ziwei-cards-meta';
import * as ziweiCardsEngine from '../src/systems/ziwei-cards';
import { lookupMetaphysicsTerm } from '../src/systems/terms';

const srcUrl = new URL('../src/', import.meta.url);

function trackModuleLoads(t: TestContext) {
  const loaded = new Set<string>();
  const hook = registerHooks({
    load(url, context, nextLoad) {
      if (url.startsWith(srcUrl.href)) loaded.add(url.slice(srcUrl.href.length));
      // The browser handles the form's CSS imports.
      if (url.endsWith('.css')) return { format: 'module', source: '', shortCircuit: true };
      return nextLoad(url, context);
    },
  });
  t.after(() => hook.deregister());
  return loaded;
}

async function render(element: ReactElement) {
  const { prelude } = await prerender(element);
  return new Response(prelude).text();
}

test('card engines re-export their metadata by reference', () => {
  const pairs: Array<[Record<string, unknown>, Record<string, unknown>]> = [
    [ziweiCardsMeta, ziweiCardsEngine],
    [yapaiMeta, yapaiEngine],
    [runesMeta, runesEngine],
  ];
  for (const [metadata, engine] of pairs) {
    for (const [name, value] of Object.entries(metadata)) {
      assert.strictEqual(engine[name], value, name);
    }
  }
  assert.equal(ziweiCardsMeta.ZIWEI_CARDS.length, 28);
  assert.equal(yapaiMeta.YAPAI_TILES.length, 32);
  assert.equal(runesMeta.ELDER_FUTHARK_RUNES.length, 24);
  assert.ok(Object.isFrozen(runesMeta.ELDER_FUTHARK_RUNES[0]!.keywords));
});

test('card metadata imports only standalone types, counts and JSON helpers', () => {
  const expectedImports = {
    'systems/ziwei-cards-meta.ts': ['./ziwei/types'],
    'systems/yapai-meta.ts': ['./yapai-settings'],
    'systems/runes-meta.ts': ['../json-value'],
    'systems/yapai-settings.ts': [],
    'json-value.ts': [],
  };
  for (const [path, imports] of Object.entries(expectedImports)) {
    const source = readFileSync(new URL(path, srcUrl), 'utf8');
    const found = ts.preProcessFile(source, true, true).importedFiles.map((entry) => entry.fileName);
    assert.deepEqual(found, imports, path);
  }
  const ziweiSource = readFileSync(new URL('systems/ziwei-cards-meta.ts', srcUrl), 'utf8');
  assert.match(ziweiSource, /import type \{ Mutagen \} from '\.\/ziwei\/types'/);
});

test('the synchronous glossary resolves Tarot, Yapai, Rune and Ziwei card terms', () => {
  const terms = [
    ['The Fool', '塔罗', '愚者', /大阿卡纳/],
    ['tian-a', '牙牌', '天牌', /朱 6 · 墨 6/],
    ['ᚠ', '卢恩', '费胡', /Fehu/],
    ['ziwei', '紫微', '紫微', /主星.*五行主土/],
  ] as const;
  for (const [query, category, name, detail] of terms) {
    const term = lookupMetaphysicsTerm(query, { category });
    assert.equal(term?.term, name);
    assert.equal(term.category, category);
    assert.match(term.detail, detail);
  }
});

test('the portal host loads each modal only when its own session opens', async (t) => {
  const loaded = trackModuleLoads(t);
  t.after(() => {
    closePlaceModalSession();
    closeQuestionInspirationSession();
    closeTermModalSession();
  });
  const { PortalModalsHost } = await import('../src/app/components/PortalModalsHost');
  const place = 'app/components/BirthPlaceModal.tsx';
  const inspiration = 'app/components/QuestionInspirationModal.tsx';
  const term = 'app/components/TermDetailModal.tsx';
  const loadedModals = () => [place, inspiration, term].filter((path) => loaded.has(path));

  await render(createElement(PortalModalsHost));
  assert.deepEqual(loadedModals(), []);

  const placeKey = openPlaceModalSession({});
  await render(createElement(PortalModalsHost));
  assert.deepEqual(loadedModals(), [place]);

  closePlaceModalSession(placeKey);
  openQuestionInspirationSession({ onSelect() {} });
  await render(createElement(PortalModalsHost));
  assert.deepEqual(loadedModals(), [place, inspiration]);
  assert.equal(loaded.has('v2-ui/inspiration-library-data.ts'), false);

  openTermModalSession('愚者');
  await render(createElement(PortalModalsHost));
  assert.deepEqual(loadedModals(), [place, inspiration, term]);
});

test('stale inspiration selection cannot select from or dismiss a newer session', async (t) => {
  t.after(() => closeQuestionInspirationSession());
  const { selectInspirationQuestion } = await import('../src/app/components/QuestionInspirationModal');
  const selected: string[] = [];
  openQuestionInspirationSession({
    onSelect(question) {
      selected.push(question);
      openQuestionInspirationSession({ onSelect: (next) => selected.push(next) });
    },
  });
  const first = getModalBusSnapshot().inspiration!;
  selectInspirationQuestion(first, 'first');
  const second = getModalBusSnapshot().inspiration!;
  assert.ok(second);
  assert.notEqual(second.key, first.key);

  selectInspirationQuestion(first, 'stale');
  assert.deepEqual(selected, ['first']);
  assert.strictEqual(getModalBusSnapshot().inspiration, second);

  selectInspirationQuestion(second, 'second');
  assert.deepEqual(selected, ['first', 'second']);
  assert.equal(getModalBusSnapshot().inspiration, null);
});

test('the divination form loads the live chart and almanac independently', async (t) => {
  const loaded = trackModuleLoads(t);
  const { DivinationFormPanel } = await import('../src/app/components/divination/DivinationFormPanel');
  const studios = [
    'CardDrawStudio',
    'ManualCastStudio',
    'SsgwRitualStudio',
    'SanshanShengbeiStudio',
    'FolkDivinationStudios',
    'LiveChartWorkbench',
    'AlmanacForm',
  ];
  const loadedStudios = () => studios.filter((name) => loaded.has(`app/components/divination/${name}.tsx`));
  assert.deepEqual(loadedStudios(), []);

  const live = await render(createElement(DivinationFormPanel, {
    method: 'horary',
    initialPayload: { question: '近期事业如何？' },
  }));
  assert.match(live, /近期事业如何？/);
  assert.deepEqual(loadedStudios(), ['LiveChartWorkbench']);

  const almanac = await render(createElement(DivinationFormPanel, {
    method: 'almanac',
    showSubmitButton: true,
    onSubmit() {},
  }));
  assert.match(almanac, /开始择日/);
  assert.deepEqual(loadedStudios(), ['LiveChartWorkbench', 'AlmanacForm']);
});
