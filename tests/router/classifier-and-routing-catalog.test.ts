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
import { resolveXuankongEvaluationYun, xuankong } from '../../src/systems/xuankong';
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

test('48 类全量分类器顺序及停用过滤完整覆盖全部目录项', () => {
  const weights = JSON.parse(readFileSync(new URL('../../src/router-model/weights.json', import.meta.url), 'utf8'));
  assert.equal(CLASSIFIER_METHODS.length, 48);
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
    '8b63ff823ff8b46094cded26511b81982d782431d333e9a4fc0ae8cb0343c00a',
    '902d4b69c6de9c27a1e55eb29d57f30e6a131acd82924e311cb63cf71cbf7639',
    '52379ac264f6615ce30adaab1beb61f170167a09303c47e6cd180abf97233ad0',
  ],
  [
    1965, '2025-10-12', '卯',
    '6fc70b2e9c1ffb85ce60177be1c2a0661ce76fdd7a750bfd4e7ad5ad7962ff43',
    '5a9cd9fe59695a96518513be486ce3aac62839f3d022284670d337298293e946',
    '50ac9804db7500e8d07527169dbceba6cba82e343a4225c8600179cb54537964',
  ],
  [
    2025, '2026-03-15', '午',
    'cd15c5329e49ae07c49a876e7f16bd395ba004f6d307d09090569a01a967d1d5',
    '852d665c86f97abeb8ec66e2f9e1ed42ac092dac358259170a6c872ed382b700',
    '7a01573ce439c47c5f7475f318403833c1636de03d3ac2374e3492bc132c8c38',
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
    const yun = resolveXuankongEvaluationYun(xk.data.flow?.year.year) ?? chart.period.yun;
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
    [1899, 'a1a7e5dee9b1b71a555e4378ec6fbb727748a134949c849f5c4faee2e7a4800b'],
    [2025, 'a5b8f4c204aa2efce5ccf306211a23ca3c75ed6c63eafe088fe4605b06077f82'],
    [2025.7, '622b74153f75eff783e3740876e2d64a0692557b3ca74891f41aa80e84b9c867'],
    [2027, 'ac73d92fc934d31a4f69d55a219ba4ba40fea801074d7778a42b29b6f62bc089'],
    [2101, 'da2fdb37225574c8293756cb299a7286fbbcd319d409837410026c8a2c8ee1f0'],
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
