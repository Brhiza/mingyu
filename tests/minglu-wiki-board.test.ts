import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { calculate } from '../src/core';
import { buildPersonalChartPayload } from '../src/v2-ui/chart-payloads';
import { createDefaultPersonalCase } from '../src/v2-ui/cases-store';
import { buildCopyMarkdown, disposeMingluWikiBoard, renderMingluWikiBoard } from '../src/web-boards/minglu-wiki-board';
import { applyGlobalRulesToPayload, DEFAULT_GLOBAL_RULES, saveGlobalRules } from '../src/web-settings';

class TestElement {
  id = '';
  href = '';
  className = '';
  children: TestElement[] = [];
  private text = '';

  constructor(readonly tag: string) {}

  get textContent(): string {
    return [this.text, ...this.children.map((child) => child.textContent)].filter(Boolean).join('\n');
  }

  set textContent(text: string) {
    this.text = text;
    this.children = [];
  }

  append(...children: TestElement[]) { this.children.push(...children); }
  replaceChildren(...children: TestElement[]) { this.children = children; }
  setAttribute() {}
  addEventListener() {}

  findAll(predicate: (element: TestElement) => boolean): TestElement[] {
    return [...(predicate(this) ? [this] : []), ...this.children.flatMap((child) => child.findAll(predicate))];
  }

  findById(id: string) { return this.findAll((element) => element.id === id)[0]; }
}

function useGlobal(t: TestContext, key: string, value: unknown) {
  const before = Object.getOwnPropertyDescriptor(globalThis, key);
  Object.defineProperty(globalThis, key, { value, configurable: true });
  t.after(() => {
    if (before) Object.defineProperty(globalThis, key, before);
    else Reflect.deleteProperty(globalThis, key);
  });
}

function render(t: TestContext, value: unknown) {
  useGlobal(t, 'document', { createElement: (tag: string) => new TestElement(tag) });
  useGlobal(t, 'HTMLButtonElement', TestElement);
  const root = new TestElement('div');
  assert.equal(renderMingluWikiBoard(root as unknown as HTMLElement, value), true);
  return root;
}

const birth = {
  year: 1990, month: 5, day: 15, timezone: 8,
  clock: { kind: 'exact', hour: 14, minute: 30, second: 0 },
} as const;

test('命录 Wiki 渲染十体系、动态目录、互证和八宅，并导出同一套档案', async (t) => {
  const result = await calculate('minglu', {
    question: '命录', birth, gender: 'male', referenceTime: '2026-06-15T04:00:00Z',
    location: { latitude: 39.9, longitude: 116.4 }, include: { all: true },
    ziweiRules: { algorithm: 'zhongzhou' },
  });
  let observerCallback: IntersectionObserverCallback | undefined;
  let disconnected = 0;
  const observed: TestElement[] = [];
  useGlobal(t, 'IntersectionObserver', class {
    constructor(callback: IntersectionObserverCallback) { observerCallback = callback; }
    observe(node: TestElement) { observed.push(node); }
    disconnect() { disconnected++; }
  });
  const root = render(t, result);
  const md = buildCopyMarkdown(result.data);
  const sections = {
    'minglu-sec-pillars': ['三垣与胎息', '胎元', '命宫', '身宫', '胎息'],
    'minglu-sec-wuxing': ['五行格局与大运', '特殊格局'],
    'minglu-sec-ziwei': ['紫微十二宫', '中州派', '来因宫'],
    'minglu-east-deep': ['东方深层体系', '七政四余', '奇门终身局', '洞微大限'],
    'minglu-astro-sidereal': ['星历与宿曜', '西洋星盘', '印度占星', '宿曜二十七宿'],
    'minglu-modern': ['现代能量体系', '人类图', '玛雅历', '卓尔金 Kin'],
    'minglu-corroboration': ['跨体系互证与方位', '八字×紫微互证', '回归太阳黄经同源核验', '四吉方', '生气', '天医', '延年', '伏位'],
  };
  const links = root.findAll((element) => element.tag === 'a').map((element) => element.href);
  for (const [id, terms] of Object.entries(sections)) {
    assert.ok(links.includes(`#${id}`), id);
    const section = root.findById(id);
    assert.ok(section, id);
    for (const term of terms) {
      assert.ok(section.textContent.includes(term), term);
      assert.ok(md.includes(term), term);
    }
  }
  const ziwei = result.data.ziwei;
  assert.ok(ziwei && 'natal' in ziwei);
  assert.equal(root.findById('minglu-sec-ziwei')?.findAll((element) => element.tag === 'article').length, 12);
  assert.ok(root.findAll((e) => e.className.includes('minglu-header-summary')).length > 0);
  assert.equal(root.findAll((e) => e.className.includes('minglu-wx-row')).length, 5);
  assert.ok(root.findAll((e) => e.className.includes('minglu-dayun-chip') && e.className.includes('is-current')).length === 1);
  assert.ok(root.findAll((e) => e.className.includes('minglu-shensha-pill')).length > 0);
  assert.ok(root.findAll((e) => e.tag === 'details' && e.className.includes('minglu-glossary-group')).length >= 2);
  for (const pattern of ziwei.natal.patterns) assert.ok(md.includes(pattern.name));
  assert.match(md, /^# 命录/);
  assert.ok(observed.length > 1);
  const activeLink = () => root.findAll((node) => node.tag === 'a' && node.className.includes('is-active'))[0]?.href;
  const notify = (node: TestElement) => observerCallback?.(
    [{ isIntersecting: true, target: node } as unknown as IntersectionObserverEntry],
    {} as IntersectionObserver,
  );
  notify(observed[1]!);
  assert.equal(activeLink(), `#${observed[1]!.id}`);
  disposeMingluWikiBoard(root as unknown as HTMLElement);
  disposeMingluWikiBoard(root as unknown as HTMLElement);
  notify(observed[0]!);
  assert.equal(disconnected, 1);
  assert.equal(activeLink(), `#${observed[1]!.id}`);
});

test('命录 Wiki 未知时辰只展示三柱，保留估算大运和多候选紫微', async (t) => {
  const result = await calculate('minglu', {
    question: '命录', birth: { ...birth, clock: { kind: 'unknown' } },
    gender: 'male', include: { all: true },
  });
  const root = render(t, result.data);
  const md = buildCopyMarkdown(result);
  const pillars = root.findById('minglu-sec-pillars');
  assert.ok(pillars);
  assert.equal(pillars.findAll((element) => element.tag === 'article').length, 3);
  assert.doesNotMatch(md, /^### 时柱$/m);
  for (const text of ['时柱未知（已按三柱降级，不虚构时柱）', '区间估算大运', '起运范围', '候选盘', '命宫候选', '未计算项目与原因']) {
    assert.ok(root.textContent.includes(text), text);
    assert.ok(md.includes(text), text);
  }
  assert.equal(root.findById('minglu-east-deep'), undefined);
  assert.equal(root.findAll((element) => element.href === '#minglu-east-deep').length, 0);
  assert.match(root.findById('minglu-astro-sidereal')?.textContent ?? '', /宿曜二十七宿/);
  assert.match(root.findById('minglu-modern')?.textContent ?? '', /玛雅历/);
});

test('命录 Wiki 为单候选紫微展示十二宫并保留候选标签', async (t) => {
  const result = await calculate('minglu', {
    question: '命录', birth: { ...birth, clock: { kind: 'shichen', index: 7 } },
    gender: 'male',
  });
  const root = render(t, result);
  const ziwei = root.findById('minglu-sec-ziwei');
  assert.ok(ziwei);
  assert.match(ziwei.textContent, /单一时段候选/);
  assert.equal(ziwei.findAll((element) => element.tag === 'article').length, 12);
});

test('命录网页默认全算，按缺少地点策略构造载荷并合并全局规则', (t) => {
  const storage = new Map<string, string>();
  useGlobal(t, 'localStorage', {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
  });
  const person = createDefaultPersonalCase({ birthHour: '14', birthMinute: '30', birthTimeKind: 'exact' });
  const base = buildPersonalChartPayload(person, 'minglu');
  assert.deepEqual(base.include, { all: true });
  assert.equal(Object.hasOwn(base, 'location'), false);
  assert.deepEqual(buildPersonalChartPayload({ ...person, latitude: 0, longitude: 0 }, 'minglu').location, { latitude: 0, longitude: 0 });
  assert.throws(() => buildPersonalChartPayload({ ...person, useTrueSolarTime: true }, 'minglu'), /真太阳时需要出生地经度/);

  const settings = structuredClone(DEFAULT_GLOBAL_RULES);
  settings.hecan.missingLocationPolicy = 'default-beijing';
  settings.bazi.includeExtraPalaces = false;
  settings.bazi.yearBoundary = 'lunar-new-year';
  settings.ziwei.algorithm = 'zhongzhou';
  settings.ziwei.includeTimeline = true;
  settings.astro.houseSystem = 'whole_sign';
  settings.qizheng.nodeModel = 'mean';
  settings.qimen.juMethod = 'zhirun';
  saveGlobalRules(settings);
  const payload = buildPersonalChartPayload(person, 'minglu');
  assert.deepEqual(payload.location, { latitude: 39.9042, longitude: 116.4074, locationName: '默认参考地（北京估算）' });

  assert.deepEqual(applyGlobalRulesToPayload('minglu', payload, false), {
    ...payload,
    baziRules: { includeExtraPalaces: false, yearBoundary: 'lunar-new-year' },
    ziweiRules: { algorithm: 'zhongzhou' },
    astroOptions: { houseSystem: 'whole_sign' },
    qizhengOptions: { nodeModel: 'mean' },
    qimenJuMethod: 'zhirun',
  });
  const overrides = { ...payload, baziRules: { yearBoundary: 'lichun' }, qimenJuMethod: 'chaibu' };
  assert.deepEqual(applyGlobalRulesToPayload('minglu', overrides, false), {
    ...overrides,
    baziRules: { includeExtraPalaces: false, yearBoundary: 'lichun' },
    ziweiRules: { algorithm: 'zhongzhou' },
    astroOptions: { houseSystem: 'whole_sign' },
    qizhengOptions: { nodeModel: 'mean' },
  });
});
