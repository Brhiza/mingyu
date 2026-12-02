import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { qizhengPeriodAssets, qizhengPeriodDirectory, qizhengPeriodSpecs } from '../scripts/qizheng-period-version.mjs';
import { calculate } from '../src/calculate';
import { parseQizhengPeriodShard, qizhengPeriodDataVersion, qizhengPeriodShardName, type QizhengPeriodShard } from '../src/qizheng-period-data';
import { calculateFullHecan } from '../src/systems/hecan';
import { resolveFlowTime, resolveFlowWindow } from '../src/systems/qizheng/flow-time';
import { scanPeriodEvents, unpackPrecomputedYearlyWindow } from '../src/systems/qizheng/period-events';
import { getShiyueOracleImageUrl, SHIYUE_ORACLE_CARDS } from '../src/systems/shiyue-oracle';
import { hourFlyingStar } from '../src/systems/xuankong/flow';
import { buildHecanSystemCacheKey, runMultiHecan } from '../src/v2-ui/multi-hecan';
import { getHecanSystemAvailability } from '../src/v2-ui/multi-hecan-meta';
import { createDefaultPersonalCase } from '../src/v2-ui/cases-store';
import {
  applyGlobalRulesToPayload,
  DEFAULT_GLOBAL_RULES,
  normalizeGlobalRules,
} from '../src/web-settings';
import { renderBaziBoard } from '../src/web-boards/bazi-board';
import { renderZiweiBoard } from '../src/web-boards/ziwei-board';

const root = fileURLToPath(new URL('..', import.meta.url));

class MockClassList {
  private set = new Set<string>();
  sync(raw: string) {
    this.set = new Set(raw.split(/\s+/).filter(Boolean));
  }
  add(...tokens: string[]) {
    for (const t of tokens) if (t) this.set.add(t);
  }
  remove(...tokens: string[]) {
    for (const t of tokens) this.set.delete(t);
  }
  toggle(token: string, force?: boolean) {
    if (force === true) { this.set.add(token); return true; }
    if (force === false) { this.set.delete(token); return false; }
    if (this.set.has(token)) { this.set.delete(token); return false; }
    this.set.add(token);
    return true;
  }
  contains(token: string) {
    return this.set.has(token);
  }
  toString() {
    return [...this.set].join(' ');
  }
}

class MockNode {
  childNodes: MockNode[] = [];
  parentNode: MockNode | null = null;
  nodeValue = '';
  constructor(public nodeType: number) {}
  get children(): MockElement[] {
    return this.childNodes.filter((n): n is MockElement => n instanceof MockElement);
  }
  get childElementCount() {
    return this.children.length;
  }
  append(...nodes: Array<MockNode | string>) {
    for (const item of nodes) {
      if (item === undefined || item === null) continue;
      const node = typeof item === 'string' ? new MockText(item) : item;
      if (node instanceof MockFragment) {
        this.append(...node.childNodes);
        continue;
      }
      node.parentNode = this;
      this.childNodes.push(node);
    }
  }
  prepend(...nodes: Array<MockNode | string>) {
    const added: MockNode[] = [];
    for (const item of nodes) {
      const node = typeof item === 'string' ? new MockText(item) : item;
      if (node instanceof MockFragment) {
        added.push(...node.childNodes);
      } else {
        added.push(node);
      }
    }
    for (const n of added) n.parentNode = this;
    this.childNodes.unshift(...added);
  }
  replaceChildren(...nodes: Array<MockNode | string>) {
    this.childNodes = [];
    this.append(...nodes);
  }
  get textContent(): string {
    if (this instanceof MockText) return this.nodeValue;
    return this.childNodes.map((c) => c.textContent).join('');
  }
  set textContent(v: string) {
    this.childNodes = v ? [new MockText(String(v))] : [];
  }
}

class MockText extends MockNode {
  constructor(text: string) {
    super(3);
    this.nodeValue = text;
  }
}

class MockFragment extends MockNode {
  constructor() {
    super(11);
  }
}

class MockElement extends MockNode {
  classList = new MockClassList();
  attrs = new Map<string, string>();
  dataset: Record<string, string> = {};
  listeners = new Map<string, Array<(e: unknown) => void>>();
  style: Record<string, unknown> & { setProperty: (k: string, v: string) => void } = {
    setProperty: (k: string, v: string) => {
      this.style[k] = v;
    },
  };
  hidden = false;
  disabled = false;
  scrollLeft = 0;
  type = '';
  role = '';
  title = '';
  value = '';
  constructor(public tagName: string) {
    super(1);
  }
  get className() {
    return this.classList.toString();
  }
  set className(v: string) {
    this.classList.sync(String(v ?? ''));
  }
  setAttribute(k: string, v: string) {
    if (k === 'class') this.className = v;
    else if (k === 'role') this.role = String(v);
    this.attrs.set(k, String(v));
  }
  getAttribute(k: string) {
    if (k === 'class') return this.className;
    if (k === 'role') return this.role || this.attrs.get(k) || null;
    return this.attrs.get(k) ?? null;
  }
  addEventListener(type: string, fn: (e: unknown) => void) {
    const list = this.listeners.get(type) ?? [];
    list.push(fn);
    this.listeners.set(type, list);
  }
  removeEventListener(type: string, fn: (e: unknown) => void) {
    const list = this.listeners.get(type) ?? [];
    this.listeners.set(type, list.filter((item) => item !== fn));
  }
  dispatchEvent(evt: { type: string }) {
    for (const fn of this.listeners.get(evt.type) ?? []) fn(evt);
    return true;
  }
  click() {
    this.dispatchEvent({ type: 'click' });
  }
  matchesSelector(sel: string): boolean {
    if (sel.startsWith('.')) return this.classList.contains(sel.slice(1));
    if (sel === '[role="tab"]') return this.getAttribute('role') === 'tab';
    return this.tagName.toLowerCase() === sel.toLowerCase();
  }
  querySelectorAll(selector: string): MockElement[] {
    const out: MockElement[] = [];
    const visit = (node: MockNode) => {
      for (const child of node.childNodes) {
        if (child instanceof MockElement) {
          if (selector.split(',').some((s) => child.matchesSelector(s.trim()))) {
            out.push(child);
          }
          visit(child);
        }
      }
    };
    visit(this);
    return out;
  }
  querySelector(selector: string): MockElement | null {
    return this.querySelectorAll(selector)[0] ?? null;
  }
  remove() {
    if (!this.parentNode) return;
    this.parentNode.childNodes = this.parentNode.childNodes.filter((n) => n !== this);
    this.parentNode = null;
  }
}

function installMockDom(t: TestContext) {
  const prevDoc = (globalThis as { document?: unknown }).document;
  const prevBtn = (globalThis as { HTMLButtonElement?: unknown }).HTMLButtonElement;
  const prevRaf = (globalThis as { requestAnimationFrame?: unknown }).requestAnimationFrame;
  const body = new MockElement('body');
  const doc = {
    body,
    createElement: (tag: string) => new MockElement(tag),
    createElementNS: (_ns: string, tag: string) => new MockElement(tag),
    createDocumentFragment: () => new MockFragment(),
    createTextNode: (text: string) => new MockText(text),
    addEventListener: () => {},
    removeEventListener: () => {},
  };
  (globalThis as { document?: unknown }).document = doc;
  (globalThis as { HTMLButtonElement?: unknown }).HTMLButtonElement = MockElement;
  (globalThis as { requestAnimationFrame?: unknown }).requestAnimationFrame = () => 0;
  t.after(() => {
    if (prevDoc === undefined) delete (globalThis as { document?: unknown }).document;
    else (globalThis as { document?: unknown }).document = prevDoc;
    if (prevBtn === undefined) delete (globalThis as { HTMLButtonElement?: unknown }).HTMLButtonElement;
    else (globalThis as { HTMLButtonElement?: unknown }).HTMLButtonElement = prevBtn;
    if (prevRaf === undefined) delete (globalThis as { requestAnimationFrame?: unknown }).requestAnimationFrame;
    else (globalThis as { requestAnimationFrame?: unknown }).requestAnimationFrame = prevRaf;
  });
  return { MockElement, doc };
}

test('神谕卡目录清理了 9 张旧图并由 V2 改名替换，共 61 个文件且全量落盘', () => {
  const oracleDir = join(root, 'public/cards/oracle');
  const files = readdirSync(oracleDir).filter((name) => !name.startsWith('.')).sort();
  assert.equal(files.length, 61);
  assert.ok(files.includes('back.webp'));
  assert.equal(files.some((name) => name.includes('-v2')), false);

  for (let id = 1; id <= SHIYUE_ORACLE_CARDS.length; id++) {
    const expectedUrl = `/cards/oracle/${String(id).padStart(3, '0')}.webp`;
    assert.equal(getShiyueOracleImageUrl(id), expectedUrl);
    assert.ok(existsSync(join(root, 'public', expectedUrl.slice(1))), `缺少 ${expectedUrl}`);
  }
});

test('安全头、外置主题脚本、Service Worker 无内联事件与自动缓存路径齐备', () => {
  const indexHtml = readFileSync(join(root, 'index.html'), 'utf8');
  assert.match(indexHtml, /<script src="\/theme-init\.js"><\/script>/);
  assert.equal(indexHtml.includes('onclick='), false);
  const scriptTags = [...indexHtml.matchAll(/<script\b([^>]*)>/gi)];
  assert.ok(scriptTags.length >= 2);
  for (const [, attrs] of scriptTags) {
    assert.match(attrs, /\bsrc=/i, 'index.html 不应包含内联 <script>');
  }

  const themeInitPath = join(root, 'public/theme-init.js');
  assert.ok(existsSync(themeInitPath));
  new vm.Script(readFileSync(themeInitPath, 'utf8'), { filename: 'theme-init.js' });

  const sw = readFileSync(join(root, 'public/sw.js'), 'utf8');
  assert.equal(sw.includes('onclick='), false);
  assert.ok(sw.includes("'/theme-init.js'"));
  assert.ok(sw.includes("'/qizheng-period-data/'"));

  const headers = readFileSync(join(root, 'public/_headers'), 'utf8');
  assert.match(headers, /\/qizheng-period-data\/\*/);
  assert.match(headers, /X-Content-Type-Options:\s*nosniff/);
  assert.match(headers, /X-Frame-Options:\s*SAMEORIGIN/);
  assert.match(headers, /Referrer-Policy:/);
  assert.match(headers, /Permissions-Policy:/);
  assert.match(headers, /^[ \t]+Content-Security-Policy:/mi);
  assert.doesNotMatch(headers, /^[ \t]*Content-Security-Policy-Report-Only:/mi);
});

test('七政 1900–2100 静态周期分片与实时计算逐字段一致，并由按需加载器复用缓存', async () => {
  assert.equal(qizhengPeriodSpecs.length, 8);
  const { version, files } = qizhengPeriodAssets(root);
  assert.equal(version, qizhengPeriodDataVersion);
  assert.equal(qizhengPeriodShardName(1899), null);
  assert.equal(qizhengPeriodShardName(1900), 'shard-1900-1924');
  assert.equal(qizhengPeriodShardName(2026), 'shard-2025-2049');
  assert.equal(qizhengPeriodShardName(2100), 'shard-2075-2100');
  assert.equal(qizhengPeriodShardName(2101), null);

  const loadedShards = new Map<string, QizhengPeriodShard>();
  const getShard = async (name: string) => {
    if (!loadedShards.has(name)) {
      const parsed = await parseQizhengPeriodShard(
        new Response(files[`${name}.json`], { headers: { 'content-type': 'application/json' } }),
      );
      loadedShards.set(name, parsed);
    }
    return loadedShards.get(name)!;
  };

  const natalStars = [
    { name: '太阳', longitude: 54.25 },
    { name: '太阴', longitude: 142.8 },
    { name: '岁星(木)', longitude: 88.1 },
    { name: '镇星(土)', longitude: 292.4 },
  ];
  const palaces = Array.from({ length: 12 }, (_, idx) => ({
    palace: `宫${idx}`,
    signIndex: idx,
    signBranch: [...'戌酉申未午巳辰卯寅丑子亥'][idx]!,
  }));
  const sampleBirth = { year: 1990, month: 5, day: 15, hour: 10, minute: 30, timezone: 8, latitude: 39.9, longitude: 116.4 };

  for (const year of [1900, 1990, 2026, 2100]) {
    const flow = { kind: 'year' as const, year };
    const win = resolveFlowWindow(flow, sampleBirth, resolveFlowTime(flow, sampleBirth));
    const shard = await getShard(qizhengPeriodShardName(year)!);
    for (const nodeModel of ['true', 'mean'] as const) {
      const precomputed = unpackPrecomputedYearlyWindow(shard, year, nodeModel, win.startUtcMs, win.endUtcMs);
      assert.ok(precomputed, `${year} ${nodeModel} 应存在预计算窗口`);
      const fromShard = scanPeriodEvents({
        startUtcMs: win.startUtcMs,
        endUtcMs: win.endUtcMs,
        mode: 'yearly',
        timezone: 8,
        nodeModel,
        natalStars,
        palaces,
        precomputedWindow: precomputed,
      });
      const realtime = scanPeriodEvents({
        startUtcMs: win.startUtcMs,
        endUtcMs: win.endUtcMs,
        mode: 'yearly',
        timezone: 8,
        nodeModel,
        natalStars,
        palaces,
      });
      assert.deepEqual(fromShard, realtime, `${year} ${nodeModel} 分片输出与实时扫描一致`);
    }
  }

  let shardReads = 0;
  const cachedRes = await calculate(
    'qizheng',
    {
      question: '七政流年周期测试',
      birth: sampleBirth,
      gender: 'male',
      flow: { kind: 'year', year: 2026 },
      periodEvents: true,
    },
    {
      async qizhengPeriodData(name) {
        shardReads += 1;
        return getShard(name);
      },
    },
  );
  assert.equal(shardReads, 1);
  assert.ok((cachedRes.data as { flowing?: { period?: { events: unknown[] } } }).flowing?.period?.events.length);
});

test('全局流派分歧接入设置并提供默认值与按需分叉（八字/紫微/六壬/金口诀/玄空/择日/合参）', async () => {
  // 1. 八字外格优先不再抛出未知特殊格局，且与 standard 形成实际分叉
  const baziBirth = {
    year: 1990,
    month: 1,
    day: 3,
    clock: { kind: 'exact' as const, hour: 12, minute: 0, second: 0 },
    timezone: 8,
  };
  const bzStd = await calculate('bazi', { question: '看格局', birth: baziBirth, gender: 'male', rules: { patternMode: 'standard' } });
  const bzSf = await calculate('bazi', { question: '看格局', birth: baziBirth, gender: 'male', rules: { patternMode: 'special-first' } });
  assert.equal((bzStd.data as { chart: { patternOverview: { pattern: string } } }).chart.patternOverview.pattern, '正财格');
  const bzSfOverview = (bzSf.data as { chart: { patternOverview: { pattern: string; externalCompanions?: Array<{ name: string }> } } }).chart.patternOverview;
  assert.equal(bzSfOverview.pattern, '正财格');
  assert.ok(bzSfOverview.externalCompanions?.some((item) => item.name === '日德格'));
  const jinShenBirth = {
    year: 2020,
    month: 5,
    day: 6,
    clock: { kind: 'exact' as const, hour: 2, minute: 0, second: 0 },
    timezone: 8,
  };
  const jsStd = await calculate('bazi', { question: '看金神格', birth: jinShenBirth, gender: 'male', rules: { patternMode: 'standard' } });
  const jsSf = await calculate('bazi', { question: '看金神格', birth: jinShenBirth, gender: 'male', rules: { patternMode: 'special-first' } });
  assert.equal((jsStd.data as { chart: { patternOverview: { pattern: string } } }).chart.patternOverview.pattern, '伤官格');
  assert.equal((jsSf.data as { chart: { patternOverview: { pattern: string } } }).chart.patternOverview.pattern, '金神格');

  // 2. 大六壬涉害 depth vs meng-zhong-ji（2026-01-04T22:00:00Z 实测分叉）
  const lrDepth = await calculate('liuren', {
    question: '涉害测试',
    divinationTime: '2026-01-04T22:00:00Z',
    liuren: { shehaiMode: 'depth' },
  });
  const lrMzj = await calculate('liuren', {
    question: '涉害测试',
    divinationTime: '2026-01-04T22:00:00Z',
    liuren: { shehaiMode: 'meng-zhong-ji' },
  });
  assert.equal((lrDepth.data as { threeTransmissions: Array<{ branch: string }> }).threeTransmissions[0]!.branch, '亥');
  assert.equal((lrMzj.data as { threeTransmissions: Array<{ branch: string }> }).threeTransmissions[0]!.branch, '丑');

  // 3. 大六壬与金口诀昼夜贵人分界：北京冬晨 07:15 卯时（尚未日出）
  const winterMorningIso = '2026-01-05T23:15:00Z';
  const lrMaoYou = await calculate('liuren', {
    question: '昼夜分界测试',
    divinationTime: winterMorningIso,
    liuren: { dayNightMode: 'mao-you' },
  });
  const lrSun = await calculate('liuren', {
    question: '昼夜分界测试',
    divinationTime: winterMorningIso,
    liuren: { dayNightMode: 'sunrise-sunset', latitude: 39.9042, longitude: 116.4074 },
  });
  assert.equal((lrMaoYou.data as { dayNight: string }).dayNight, '昼占');
  assert.equal((lrSun.data as { dayNight: string }).dayNight, '夜占');

  const jkMaoYou = await calculate('jinkoujue', {
    question: '昼夜分界测试',
    divinationTime: winterMorningIso,
    jinkoujue: { dayNightMode: 'mao-you' },
  });
  const jkSun = await calculate('jinkoujue', {
    question: '昼夜分界测试',
    divinationTime: winterMorningIso,
    jinkoujue: { dayNightMode: 'sunrise-sunset', latitude: 39.9042, longitude: 116.4074 },
  });
  assert.equal((jkMaoYou.data as { dayNight: string }).dayNight, '昼占');
  assert.equal((jkSun.data as { dayNight: string }).dayNight, '夜占');

  // 4. 玄空流时换遁（2024-12-21 冬至当日正午）
  const xkSolstice = hourFlyingStar(2024, 12, 21, 12, 'solstice');
  const xkJiazi = hourFlyingStar(2024, 12, 21, 12, 'nearest-jiazi');
  assert.equal(xkSolstice.direction, '顺飞');
  assert.equal(xkJiazi.direction, '逆飞');
  assert.notEqual(xkSolstice.centerStar, xkJiazi.centerStar);

  // 5. 择日标准 vs 严格初筛
  const almBase = {
    question: '择日测试',
    topic: 'opening' as const,
    startDate: '2026-01-01',
    endDate: '2026-01-07',
  };
  const almStd = await calculate('almanac', { ...almBase, screeningMode: 'standard' });
  const almStrict = await calculate('almanac', { ...almBase, screeningMode: 'strict' });
  assert.equal(
    (almStrict.data as { recommendations: { preferredDays: unknown[] } }).recommendations.preferredDays.length <=
    (almStd.data as { recommendations: { preferredDays: unknown[] } }).recommendations.preferredDays.length,
    true,
  );
  assert.ok(
    (almStrict.data as { limitations: string[] }).limitations.some((l) => l.includes('严格模式')),
  );

  // 6. 合参缺出生地坐标默认跳过 vs 按默认参考地估算
  const noLocBirth = {
    year: 1990,
    month: 5,
    day: 15,
    clock: { kind: 'exact' as const, hour: 12, minute: 0, second: 0 },
    timezone: 8,
  };
  const hecanSkip = await calculateFullHecan({
    question: '合参缺坐标',
    birth: noLocBirth,
    gender: 'male',
    systems: ['bazi', 'astrolabe', 'qizheng', 'vedic'],
  });
  assert.deepEqual(hecanSkip.result.data.computedSystems, ['bazi']);
  assert.deepEqual(hecanSkip.omitted.map((x) => x.id), ['astrolabe', 'qizheng', 'vedic']);

  const hecanFallback = await calculateFullHecan({
    question: '合参估算坐标',
    birth: noLocBirth,
    gender: 'male',
    systems: ['bazi', 'astrolabe'],
    missingLocationPolicy: 'default-beijing',
  });
  assert.deepEqual(hecanFallback.result.data.computedSystems, ['bazi', 'astrolabe']);

  const caseNoLoc = createDefaultPersonalCase({
    year: '1990',
    month: '5',
    day: '15',
    timeIndex: 6,
    birthPlace: '',
    longitude: undefined,
    latitude: undefined,
  });
  assert.equal(getHecanSystemAvailability(caseNoLoc, 'astrolabe').available, false);
  assert.equal(
    getHecanSystemAvailability(caseNoLoc, 'astrolabe', { missingLocationPolicy: 'default-beijing' }).available,
    true,
  );
  assert.notEqual(
    buildHecanSystemCacheKey({ person: caseNoLoc, systemId: 'astrolabe', missingLocationPolicy: 'skip-coord-systems' }),
    buildHecanSystemCacheKey({ person: caseNoLoc, systemId: 'astrolabe', missingLocationPolicy: 'default-beijing' }),
  );
  void runMultiHecan;

  // 7. web-settings 归一化、紫微占验派、以及新增规则注入
  const normalized = normalizeGlobalRules({
    ziwei: { mutagenSchool: 'zhanyan' },
    liuren: { dayNightMode: 'sunrise-sunset', shehaiMode: 'meng-zhong-ji' },
    jinkoujue: { dayNightMode: 'sunrise-sunset' },
    xuankong: { hourDunMode: 'nearest-jiazi' },
    almanac: { screeningMode: 'strict' },
    hecan: { missingLocationPolicy: 'default-beijing' },
  });
  assert.equal(normalized.ziwei.mutagenSchool, 'zhanyan');
  assert.equal(normalized.liuren.dayNightMode, 'sunrise-sunset');
  assert.equal(normalized.liuren.shehaiMode, 'meng-zhong-ji');
  assert.equal(normalized.xuankong.hourDunMode, 'nearest-jiazi');
  assert.equal(normalized.almanac.screeningMode, 'strict');
  assert.equal(normalized.hecan.missingLocationPolicy, 'default-beijing');
  assert.equal(DEFAULT_GLOBAL_RULES.hecan.missingLocationPolicy, 'skip-coord-systems');

  const injectedLiuren = applyGlobalRulesToPayload('liuren', { question: '占事' }, false, normalized) as {
    liuren: { dayNightMode?: string; shehaiMode?: string; latitude?: number; longitude?: number };
  };
  assert.equal(injectedLiuren.liuren.dayNightMode, 'sunrise-sunset');
  assert.equal(injectedLiuren.liuren.shehaiMode, 'meng-zhong-ji');
  assert.equal(injectedLiuren.liuren.latitude, normalized.time.defaultPlaceLatitude);

  const injectedXk = applyGlobalRulesToPayload(
    'xuankong',
    { question: '风水', construction: { year: 2024 }, orientation: { kind: 'mountain', sitMountain: '子' } },
    false,
    normalized,
  ) as { hourDunMode?: string };
  assert.equal(injectedXk.hourDunMode, 'nearest-jiazi');

  const injectedAlm = applyGlobalRulesToPayload('almanac', almBase, false, normalized) as { screeningMode?: string };
  assert.equal(injectedAlm.screeningMode, 'strict');
});

test('八字时辰与未知时辰输出区间参考大运，且八字三柱降级盘与紫微候选看板可渲染切换', async (t) => {
  const unknownBazi = await calculate('bazi', {
    question: '未知时辰降级',
    birth: { year: 1990, month: 5, day: 15, clock: { kind: 'unknown' }, timezone: 8 },
    gender: 'male',
  });
  const unknownData = unknownBazi.data as {
    unknown: {
      approximateFortune?: { direction: string; minStartAge: { years: number }; maxStartAge: { years: number }; cycles: Array<{ ganZhi: string }> };
      segments: unknown[];
    };
  };
  assert.ok(unknownData.unknown.approximateFortune);
  assert.equal(unknownData.unknown.approximateFortune!.cycles.length, 12);
  assert.match(unknownBazi.prompt.text, /【参考大运（区间估算，非精确起运）】/);

  // 跨立春交换月干支时不得伪造单一参考大运
  const lichunUnknown = await calculate('bazi', {
    question: '立春跨界',
    birth: { year: 2024, month: 2, day: 4, clock: { kind: 'unknown' }, timezone: 8 },
    gender: 'male',
  });
  assert.equal(
    (lichunUnknown.data as { unknown: { approximateFortune?: unknown } }).unknown.approximateFortune,
    undefined,
  );

  // 指定单时辰
  const shichenBazi = await calculate('bazi', {
    question: '指定午时',
    birth: { year: 1990, month: 5, day: 15, clock: { kind: 'shichen', index: 6 }, timezone: 8 },
    gender: 'female',
  });
  assert.ok((shichenBazi.data as { unknown: { approximateFortune?: unknown } }).unknown.approximateFortune);

  const shichenZiwei = await calculate('ziwei', {
    question: '紫微未知时辰',
    birth: { year: 1990, month: 5, day: 15, clock: { kind: 'unknown' }, timezone: 8 },
    gender: 'male',
  });

  const { MockElement } = installMockDom(t);
  const bzContainer = new MockElement('div') as unknown as HTMLElement;
  assert.equal(renderBaziBoard(bzContainer, unknownBazi), true);
  const bzEl = bzContainer as unknown as MockElement;
  assert.match(bzEl.textContent, /八字三柱盘/);
  assert.match(bzEl.textContent, /未知时辰 · 三柱排盘/);
  assert.match(bzEl.textContent, /区间估算起运/);
  const tabs = bzEl.querySelectorAll('[role="tab"]');
  assert.ok(tabs.length > 2);
  tabs[1]!.click();
  assert.match(bzEl.textContent, /八字四柱盘/);

  const shichenContainer = new MockElement('div') as unknown as HTMLElement;
  assert.equal(renderBaziBoard(shichenContainer, shichenBazi), true);
  assert.match((shichenContainer as unknown as MockElement).textContent, /指定时辰降级盘/);

  const zwContainer = new MockElement('div') as unknown as HTMLElement;
  assert.equal(renderZiweiBoard(zwContainer, shichenZiwei), true);
  const zwEl = zwContainer as unknown as MockElement;
  const zwTabs = zwEl.querySelectorAll('[role="tab"]');
  assert.ok(zwTabs.length >= 2);
  zwTabs[1]!.click();
  assert.match(zwEl.textContent, /候选盘 2\//);
});
