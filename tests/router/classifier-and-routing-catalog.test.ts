import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { methodIds, methodLabels, type Method } from '../../src/method-meta';
import { CLASSIFIER_METHODS, METHOD_LABELS, recommendMethods } from '../../src/router-model/index';
import { runLocalAgentPlan } from '../../src/router-model/local-agent';
import {
  DEFAULT_BROWSER_DISABLED_ROUTER_METHODS,
  EXCLUDED_ROUTER_METHODS,
  ROUTER_METHOD_CATALOG,
} from '../../src/router-model/local-preferences';
import { CompassOverlaySvg } from '../../src/app/components/fengshui/CompassOverlaySvg';
import {
  computeAnnualFengShuiSha as workbenchAnnualSha,
  computeWorkbenchSnapshot,
  evaluateFloorPlanMarkers,
} from '../../src/app/components/fengshui/fengshui-engine';
import {
  createDefaultFloorPlan,
  createDefaultHouseProfile,
} from '../../src/app/components/fengshui/fengshui-store';
import { residential } from '../../src/systems/residential';
import { xuankong } from '../../src/systems/xuankong';
import {
  BAZHAI_LUCKY_SET,
  DOUBLE_STAR_META,
  computeAnnualFengShuiSha,
  hasFiveSha,
  hasTwoSha,
  starTimeliness,
} from '../../src/systems/xuankong/rules';

const addedMethods = [
  'vedic', 'suyao', 'human-design', 'maya', 'runes', 'ziwei-cards', 'yapai', 'horary', 'sanshan-shengbei',
] as const satisfies readonly Method[];

test('路由目录以权威标签覆盖 48 项中的所有适用术数', () => {
  const items = ROUTER_METHOD_CATALOG.flatMap((category) => category.items);
  const covered = items.flatMap((item) => [item.id, ...(item.linkedIds ?? [])]);
  assert.equal(methodIds.length, 48);
  assert.equal(items.length, 44);
  assert.equal(covered.length, 46);
  assert.deepEqual([...covered, ...EXCLUDED_ROUTER_METHODS].sort(), [...methodIds].sort());
  assert.deepEqual([...EXCLUDED_ROUTER_METHODS].sort(), ['instant', 'random-divination']);
  for (const item of items) assert.equal(item.label, methodLabels[item.id]);
  assert.strictEqual(METHOD_LABELS, methodLabels);
  for (const id of addedMethods) assert.ok(items.some((item) => item.id === id), id);
  assert.deepEqual(
    items.filter((item) => item.linkedIds).map(({ id, linkedIds }) => [id, linkedIds]).sort(),
    [['astrolabe', ['astrolabe-range']], ['qizheng', ['qizheng-range']]],
  );
  assert.deepEqual(
    [...DEFAULT_BROWSER_DISABLED_ROUTER_METHODS].sort(),
    ['fortune', 'huangji-jingshi', 'taiyi', 'wuyun-liuqi', 'zhuge'],
  );
});

test('39 类分类器顺序及停用过滤独立于新增目录项', () => {
  const weights = JSON.parse(readFileSync(new URL('../../src/router-model/weights.json', import.meta.url), 'utf8'));
  assert.equal(CLASSIFIER_METHODS.length, 39);
  assert.deepEqual(CLASSIFIER_METHODS, weights.methods);
  const enabled: readonly Method[] = ['bazi', 'qimen', 'tarot', 'liuyao'];
  const disabledMethods = CLASSIFIER_METHODS.filter((method) => !enabled.includes(method));
  const query = '下周面试可以通过吗';
  const baseline = recommendMethods({ query, disabledMethods }).recommendations;
  const expanded = recommendMethods({ query, disabledMethods: [...disabledMethods, ...addedMethods] }).recommendations;
  assert.equal(baseline.length, 3);
  assert.ok(baseline.every(({ method }) => enabled.includes(method)));
  assert.deepEqual(expanded, baseline);
});

test('本地助手可用权威名称直达九门新增术数及其解读框架', async () => {
  for (const [index, id] of addedMethods.entries()) {
    const { routing } = await runLocalAgentPlan(`使用${methodLabels[id]}`);
    assert.equal(routing.recommendations[0]?.method, id);
    assert.equal(routing.recommendations[0]?.label, methodLabels[id]);
    assert.equal(routing.recommendedFramework.id, index < 4 ? 'natal-panorama' : 'event-verdict', id);
    assert.doesNotMatch(routing.recommendations[0]?.reason ?? '', /，\s*$/);
  }
});

test('router-ranking.json 的 reasons 覆盖全部 48 项术数且显式指定不产出残缺句子', () => {
  const ranking = JSON.parse(readFileSync(new URL('../../src/router-model/router-ranking.json', import.meta.url), 'utf8')) as {
    reasons: Record<string, string>;
  };
  for (const id of methodIds) {
    assert.ok(typeof ranking.reasons[id] === 'string' && ranking.reasons[id].trim().length > 0, `缺少 ${id} 的理由`);
    const result = recommendMethods({ query: `请使用${methodLabels[id]}占卜或排盘`, disabledMethods: [] });
    const top = result.recommendations.find((item) => item.method === id);
    if (top) {
      assert.doesNotMatch(top.reason, /，\s*$/, `${id} 的 reason 不得出现残缺句`);
    }
  }
});

const digest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');

// 重构前按同一组固定输入记录，逐字覆盖盘面、风水提示词及吉凶文案。
const palaceFixtures = [
  [
    1945, '2026-07-07', '子',
    'aba15828ebe1b19f4a68670eff66dfd09d35bd10276038a765d4c6c076662dc9',
    '53f3048eae95515e41d7badd7b91ac4dd2babba67f8fa290e13cae5ad502f2a2',
    'fb3c742aeb5a32ae41e3bb6bc02739bc531a97e7a15d41fd6e994f2e08a6b093',
  ],
  [
    1965, '2025-10-12', '卯',
    '3a8fac4536f9c031aeb168abcc31546d27383a12e67f2b607eab233c9af38c3c',
    '1612823e410b94f4c8712eab408b154ba15f2a94942b6b64eb93f01b5a6627a4',
    'aaedeca4d29a035c76b0ef308bf318eb396fa9421ac03d2c1369ade569b553ad',
  ],
  [
    2025, '2026-03-15', '午',
    '7d3f566721f582bcd4de37236d7ee507acec6a9345da309816b5883a925ebf3e',
    'c385f4dff03321c339b342c782d121864baaa4253153cccc6486262c01f3888f',
    '0844062f4f44dae14e690d857b2f4d660486e4758c659401fb09fa80ab8d6722',
  ],
] as const;

for (const [constructionYear, flowDate, sitMountain, workbenchDigest, xkDigest, resDigest] of palaceFixtures) {
  test(`${constructionYear} 年 ${sitMountain} 山共享旺衰与吉凶规则后输出逐字等价`, () => {
    const snapshot = computeWorkbenchSnapshot(createDefaultHouseProfile({
      orientationKind: 'mountain', sitMountain, constructionYear,
      flowGranularity: 'date', flowDate, flowYear: 2026,
    }));
    const [year, month, day] = flowDate.split('-').map(Number);
    const input = {
      orientation: { kind: 'mountain', sitMountain } as const,
      construction: { year: constructionYear },
      flow: { kind: 'date', year, month, day } as const,
      question: '布局与太岁如何看？',
    };
    const xk = xuankong(input);
    const res = residential({ ...input, person: { kind: 'birth', gender: 'male', year: 1990 } });
    assert.deepEqual(res.data.xuankong, xk.data);
    assert.equal(digest([snapshot.zhengLing, snapshot.palaces]), workbenchDigest);
    assert.equal(digest(xk.prompt.text), xkDigest);
    assert.equal(digest([res.data.advice, res.prompt.text]), resDigest);

    const chart = xk.data.charts[0]!;
    const yun = chart.period.yun;
    for (const palace of chart.palaces) {
      const view = snapshot.palaces.find(({ earth }) => earth === palace.earth)!;
      const overlay = view.xuankong!;
      const pair = DOUBLE_STAR_META[`${palace.mountain}${palace.water}`];
      const flow = [palace.yearStar, palace.monthStar];
      assert.equal(overlay.mountainTimeliness, starTimeliness(palace.mountain, yun));
      assert.equal(overlay.waterTimeliness, starTimeliness(palace.water, yun));
      assert.equal(overlay.doubleStarKind, pair?.kind);
      assert.equal(overlay.hasFiveSha, hasFiveSha(palace, { yun, flow }));
      assert.equal(overlay.hasTwoSha, hasTwoSha(palace, { yun, flow, ignoreNineYunNatal: true }));
      if (view.bazhai) {
        assert.equal(view.bazhai.mingLuck === '吉', BAZHAI_LUCKY_SET.has(view.bazhai.mingLabel));
        assert.equal(view.bazhai.houseLuck === '吉', BAZHAI_LUCKY_SET.has(view.bazhai.houseLabel));
      }
    }
  });
}

test('岁煞兼容重导出保留四组三煞、年/月飞星及年份取整边界', () => {
  assert.strictEqual(workbenchAnnualSha, computeAnnualFengShuiSha);
  for (const [year, expected] of [
    [1899, '6f4637740bae3ebc1a277f85ff341cd52538f242482197c8e1ef1b0b02a3ee33'],
    [2025, '87846d28a1b9f6af152fe472a529b9586f68161575ce8686e9dbaae980abdfcd'],
    [2025.7, '1874b22df1a83934ec1b3f466b8574ac4fdd20bf9b692c968021ca73d84b4ab7'],
    [2027, 'd9ffd31be02b0d4a83e16a9ce1d715a7c54f19ffdbe781baba295a4d15bf1ae4'],
    [2101, '2168aa571ecafcc60fe024ce4a61c3060f78a0db600efc44aa0c1031bfc36366'],
  ] as const) {
    assert.equal(digest(computeAnnualFengShuiSha(year)), expected, String(year));
  }
});

test('户型图罗盘 SVG 保留二十四山顺序、八方、叠盘图层与三角指针', () => {
  const snapshot = computeWorkbenchSnapshot(createDefaultHouseProfile({ constructionYear: 2025, flowYear: 2026 }));
  const palaceByDir = new Map(snapshot.palaces.map((palace) => [palace.direction, palace]));
  const layers = createDefaultFloorPlan();
  const markup = renderToStaticMarkup(createElement(CompassOverlaySvg, {
    layers, palaceByDir, style: { opacity: 0.78, transform: 'rotate(15deg)' },
  }));
  assert.match(markup, /viewBox="0 0 400 400"/);
  assert.match(markup, /aria-label="户型方位叠盘"/);
  assert.match(markup, /opacity:0\.78;transform:rotate\(15deg\)/);
  assert.match(markup, /M200 18 L190 45 L200 40 L210 45 Z/);
  const labels = (html: string, fontSize: string) =>
    [...html.matchAll(new RegExp(`<text[^>]+font-size="${fontSize}"[^>]*>([^<]+)</text>`, 'g'))]
      .map((match) => match[1]);
  assert.equal(labels(markup, '13').join(''), '子癸丑艮寅甲卯乙辰巽巳丙午丁未坤申庚酉辛戌乾亥壬');
  assert.deepEqual(labels(markup, '14'), ['北', '东北', '东', '东南', '南', '西南', '西', '西北']);
  const layeredLabels = labels(markup, '11.5');
  assert.equal(layeredLabels.filter((label) => label === '吉' || label === '避').length, 8);
  assert.equal(layeredLabels.filter((label) => /^\d\/\d$/.test(label)).length, 8);

  const plain = renderToStaticMarkup(createElement(CompassOverlaySvg, {
    layers: { showCompass: false, showBazhaiLayer: false, showXuankongLayer: false },
    palaceByDir,
  }));
  assert.deepEqual(labels(plain, '13'), []);
  assert.deepEqual(labels(plain, '11.5'), []);
  assert.equal(labels(plain, '17').join(''), '坎艮震巽离坤兑乾');
});

test('Canvas 导出保留原图缩放、罗盘栅格化、房间标点、文件名及 URL 清理', async (t) => {
  const { exportFloorPlanCanvas } = await import('../../src/app/components/fengshui/exportFloorPlanCanvas');
  const floorPlan = {
    ...createDefaultFloorPlan(),
    imageWidth: 8000, imageHeight: 4000, showNineGrid: true,
    compassCenterX: 40, compassCenterY: 60, compassSize: 50, compassOpacity: 70,
    markers: [{ id: 'door', kind: 'door', label: '大门', x: 40, y: 20 }] as const,
  };
  const profile = createDefaultHouseProfile({
    constructionYear: 2025, flowYear: 2026,
    floorPlan: { ...floorPlan, markers: [...floorPlan.markers] },
  });
  const reports = evaluateFloorPlanMarkers(profile, computeWorkbenchSnapshot(profile));
  assert.equal(reports[0]?.direction, '北');
  const source = { naturalWidth: 8000, naturalHeight: 4000 };
  const raster = { naturalWidth: 400, naturalHeight: 400 };
  const noop = () => {};
  const ctx = {
    globalAlpha: 1,
    drawImage: t.mock.fn(), translate: t.mock.fn(), rotate: t.mock.fn(), fillText: t.mock.fn(),
    moveTo: t.mock.fn(), setLineDash: t.mock.fn(), lineTo: noop, beginPath: noop, stroke: noop,
    fill: noop, roundRect: noop, save: noop, restore: noop, measureText: () => ({ width: 100 }),
  };
  const canvas = {
    width: 0, height: 0,
    getContext: (kind: string) => (assert.equal(kind, '2d'), ctx),
    toBlob: (callback: (blob: Blob) => void, type: string) => {
      assert.equal(type, 'image/png');
      callback(new Blob(['png'], { type }));
    },
  };
  const link = { href: '', download: '', click: t.mock.fn(), remove: t.mock.fn() };
  const svg = { removeAttribute: t.mock.fn(), setAttribute: t.mock.fn() };
  const compassSvg = {
    cloneNode: (deep: boolean) => {
      assert.equal(deep, true);
      return svg;
    },
  } as unknown as SVGSVGElement;
  const blobs: Blob[] = [];
  t.mock.method(URL, 'createObjectURL', (blob: Blob) => `blob:${blobs.push(blob)}`);
  const revoke = t.mock.method(URL, 'revokeObjectURL', noop);
  const appendChild = t.mock.fn();
  const timers: Array<() => void> = [];
  const browserGlobals = {
    document: { createElement: (tag: string) => (tag === 'canvas' ? canvas : link), body: { appendChild } },
    XMLSerializer: class {
      serializeToString(node: unknown) {
        assert.equal(node, svg);
        return '<svg>罗盘</svg>';
      }
    },
    window: {
      setTimeout: (callback: () => void, delay: number) => {
        assert.equal(delay, 30_000);
        timers.push(callback);
      },
    },
  };
  for (const [name, value] of Object.entries(browserGlobals)) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { configurable: true, value });
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, name, previous);
      else Reflect.deleteProperty(globalThis, name);
    });
  }

  const options = {
    imageUrl: 'source-image', profileName: ' 山/向 ', floorPlan: profile.floorPlan,
    compassSvg, compassRotation: 90, markerReportMap: new Map(reports.map((r) => [r.marker.id, r])),
    loadImage: async (url: string) => {
      if (url === 'source-image') return source as HTMLImageElement;
      assert.equal(url, 'blob:1');
      return raster as HTMLImageElement;
    },
  };
  await exportFloorPlanCanvas(options);
  const width = 4096;
  const height = 2048;
  assert.deepEqual([canvas.width, canvas.height], [width, height]);
  const calls = (mock: typeof ctx.drawImage) => mock.mock.calls.map((call) => call.arguments);
  assert.deepEqual(calls(ctx.drawImage), [[source, 0, 0, width, height], [raster, -512, -512, 1024, 1024]]);
  assert.deepEqual(calls(ctx.setLineDash), [[[12, 8]]]);
  assert.deepEqual(calls(ctx.moveTo), [[width / 3, 0], [0, height / 3], [2 * width / 3, 0], [0, 2 * height / 3]]);
  assert.deepEqual(calls(ctx.translate), [[width * 0.4, height * 0.6]]);
  assert.deepEqual(calls(ctx.rotate), [[Math.PI / 2]]);
  assert.equal(ctx.globalAlpha, 0.7);
  assert.deepEqual(calls(ctx.fillText), [['大门·北', width * 0.4, height * 0.2]]);
  assert.deepEqual(calls(svg.removeAttribute), [['style'], ['class']]);
  assert.deepEqual(calls(svg.setAttribute), [['xmlns', 'http://www.w3.org/2000/svg'], ['width', '400'], ['height', '400']]);
  assert.deepEqual(blobs.map(({ type }) => type), ['image/svg+xml;charset=utf-8', 'image/png']);
  assert.equal(await blobs[0]!.text(), '<svg>罗盘</svg>');
  assert.equal(link.download, '山-向-户型吉凶图.png');
  assert.equal(link.href, 'blob:2');
  assert.deepEqual(calls(appendChild), [[link]]);
  assert.equal(link.click.mock.callCount(), 1);
  assert.equal(link.remove.mock.callCount(), 1);
  assert.deepEqual(revoke.mock.calls.map((call) => call.arguments), [['blob:1']]);
  assert.equal(timers.length, 1);
  timers[0]!();
  assert.deepEqual(revoke.mock.calls.map((call) => call.arguments), [['blob:1'], ['blob:2']]);

  await assert.rejects(exportFloorPlanCanvas({
    ...options,
    loadImage: async (url) => {
      if (url === 'source-image') return source as HTMLImageElement;
      throw new Error('图片解码失败');
    },
  }), /图片解码失败/);
  assert.deepEqual(revoke.mock.calls.map((call) => call.arguments), [['blob:1'], ['blob:2'], ['blob:3']]);
  assert.equal(link.click.mock.callCount(), 1);
});
