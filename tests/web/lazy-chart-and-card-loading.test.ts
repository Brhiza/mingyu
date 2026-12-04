import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';

import { registerHooks } from 'node:module';
import test, { type TestContext } from 'node:test';
import { createElement, type ReactElement } from 'react';
import { prerender } from 'react-dom/static';
import ts from 'typescript';
import * as runesMeta from '../../src/systems/runes-meta';
import * as runesEngine from '../../src/systems/runes';
import * as yapaiMeta from '../../src/systems/yapai-meta';
import * as yapaiEngine from '../../src/systems/yapai';
import * as ziweiCardsMeta from '../../src/systems/ziwei-cards-meta';
import * as ziweiCardsEngine from '../../src/systems/ziwei-cards';
import { lookupMetaphysicsTerm } from '../../src/systems/terms';

const srcUrl = new URL('../../src/', import.meta.url);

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

test('card metadata loads without the card engines or natal chart engine', () => {
  const { stdout, status, stderr } = spawnSync(process.execPath, ['--import', 'tsx', '--input-type=module', '-e',
    `import { registerHooks } from 'node:module';
    const loaded = [];
    registerHooks({ load(url, context, next) { loaded.push(url); return next(url, context); } });
    await Promise.all(['ziwei-cards-meta', 'yapai-meta', 'runes-meta'].map(name => import('./src/systems/' + name + '.ts')));
    console.log(JSON.stringify(loaded));`], { encoding: 'utf8' });
  assert.equal(status, 0, stderr);
  const modules = JSON.parse(stdout) as string[];
  assert.deepEqual(modules.filter((url) => url.includes('/src/')).map((url) => url.split('/src/').at(-1)).sort(), [
    'core/json-value.ts', 'systems/runes-meta.ts', 'systems/yapai-meta.ts', 'systems/yapai-settings.ts', 'systems/ziwei-cards-meta.ts',
  ]);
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

test('the divination form loads the live chart and almanac independently', async (t) => {
  const loaded = trackModuleLoads(t);
  const { DivinationFormPanel } = await import('../../src/app/components/divination/DivinationFormPanel');
  const studios = [
    'CardDrawStudio',
    'ManualCastStudio',
    'SsgwRitualStudio',
    'SanshanShengbeiStudio',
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
