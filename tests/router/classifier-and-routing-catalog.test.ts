import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test, describe } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { methodIds, methodLabels, type Method } from '../../src/method-meta';
import { CLASSIFIER_METHODS, METHOD_LABELS, recommendMethods } from '../../src/router-model/index';
import '../../src/router-model/neural-engine';
import { runLocalAgentPlan } from '../../src/router-model/local-agent';
import { DEFAULT_BROWSER_DISABLED_ROUTER_METHODS, EXCLUDED_ROUTER_METHODS, ROUTER_METHOD_CATALOG } from '../../src/router-model/local-preferences';
import { CompassOverlaySvg } from '../../src/app/components/fengshui/CompassOverlaySvg';
import { computeAnnualFengShuiSha as workbenchAnnualSha, computeWorkbenchSnapshot, evaluateFloorPlanMarkers } from '../../src/app/components/fengshui/fengshui-engine';
import { createDefaultFloorPlan, createDefaultHouseProfile } from '../../src/app/components/fengshui/fengshui-store';
import { residential } from '../../src/systems/residential';
import { resolveXuankongEvaluationYun, xuankong } from '../../src/systems/xuankong';
import { BAZHAI_LUCKY_SET, DOUBLE_STAR_META, computeAnnualFengShuiSha, hasFiveSha, hasTwoSha, starTimeliness } from '../../src/systems/xuankong/rules';
import { collectAstrolabeRange } from '../../src/core/astrolabe-range-client';
import { calculate, reprompt } from '../../src/core';
import { collectQizhengRange } from '../../src/core/qizheng-range-client';
import { inferFortuneScope } from '../../src/router-model/fortune-scope';
import { calculateAstrolabeRangeData, type AstrolabeRangeData } from '../../src/systems/astrolabe-range';
import { calculateFullHecan } from '../../src/systems/hecan/index';
import { methodExamples } from '../../scripts/method-examples.mjs';
import { getExactDayGanZhi, resolveDailyRange } from '../../src/systems/daily-range';

describe("classifier and routing catalog", () => {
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

  // 中宫依次核对山、向、年、月、日星。宅运随建造年份变，岁方取所选日期。
  const palaceFixtures = [
    [1945, '2026-07-07', '子', '5运子山午向·旺山旺向', [1, 9, 1, 3, 9]],
    [1965, '2025-10-12', '卯', '6运卯山酉向·上山下水', [4, 8, 2, 3, 7]],
    [2025, '2026-03-15', '午', '9运午山子向·双星到向', [4, 5, 1, 7, 4]],
  ] as const;

  for (const [constructionYear, flowDate, sitMountain, pattern, stars] of palaceFixtures) {
    test(`${constructionYear} 年 ${sitMountain} 山的工作台、玄空与阳宅合参保留同一盘面和岁方`, () => {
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
      const chart = xk.data.charts[0]!;
      const center = chart.palaces.find(p => p.earth === 5)!;
      assert.deepEqual([center.mountain, center.water, center.yearStar, center.monthStar, center.dayStar], stars);
      assert.ok(res.prompt.text.includes(pattern));
      const annual = year === 2025 ? '乙巳年）：太岁东南、岁破西北、正三煞东' : '丙午年）：太岁南、岁破北、正三煞北';
      for (const result of [xk, res]) assert.ok(result.prompt.text.includes(annual));
      assert.deepEqual(snapshot.zhengLing, { zheng: '离（正南）', ling: '坎（正北）', zhao: '兑（正西）' });
      assert.equal(snapshot.palaces.length, 9);
      const yun = resolveXuankongEvaluationYun(xk.data.flow?.year.year) ?? chart.period.yun;
      for (const palace of chart.palaces) {
        const view = snapshot.palaces.find(({ earth }) => earth === palace.earth)!;
        const overlay = view.xuankong!;
        assert.deepEqual(
          [overlay.periodStar, overlay.mountainStar, overlay.waterStar, overlay.yearStar, overlay.monthStar, overlay.dayStar],
          [palace.period, palace.mountain, palace.water, palace.yearStar, palace.monthStar, palace.dayStar],
          palace.name,
        );
        const pair = DOUBLE_STAR_META[`${palace.mountain}${palace.water}`];
        const flow = [palace.yearStar, palace.monthStar, palace.dayStar];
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
    for (const [input, year, ganZhi, opposite, mountains] of [
      [1899, 1899, '己亥', '巳', '申酉戌'],
      [2025, 2025, '乙巳', '亥', '寅卯辰'],
      [2025.7, 2026, '丙午', '子', '亥子丑'],
      [2027, 2027, '丁未', '丑', '申酉戌'],
      [2101, 2100, '庚申', '寅', '巳午未'],
    ] as const) {
      const sha = computeAnnualFengShuiSha(input);
      assert.deepEqual([sha.year, sha.ganZhi, sha.taiSui.branch, sha.suiPo.branch, sha.sanSha.mountains],
        [year, ganZhi, ganZhi[1], opposite, mountains]);
      assert.equal(sha.annualPlate[4], sha.annualCenterStar);
      assert.equal(sha.monthlyPlates.length, 24);
      for (const month of sha.monthlyPlates) {
        assert.equal(month.plate[month.fiveEarth - 1], 5);
        assert.equal(month.plate[month.twoEarth - 1], 2);
        assert.equal(month.plate[4], month.centerStar);
      }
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
    let renderedSize: [number, number] | undefined;
    const canvas = {
      width: 0, height: 0,
      getContext: (kind: string) => (assert.equal(kind, '2d'), ctx),
      toBlob: (callback: (blob: Blob) => void, type: string) => {
        assert.equal(type, 'image/png');
        renderedSize = [canvas.width, canvas.height];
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
    assert.deepEqual(renderedSize, [width, height]);
    assert.deepEqual([canvas.width, canvas.height], [0, 0]);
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
});

describe("date window routing", () => {
  const currentTime = '2026-12-02T04:00:00Z';
  const question = '请按盘面说明。';
  const saved = <T>(result: T): T => JSON.parse(JSON.stringify(result));

  test('未知时辰运势只采用跨晚子候选的共同日主、十神和柱间关系', async () => {
    const birth = { year: 1990, month: 6, day: 15, timezone: 8, clock: { kind: 'unknown' as const } };
    const bazi = await calculate('bazi', { birth, question });
    assert.equal(bazi.data.unknown!.common.day, null);
    assert.deepEqual([...new Set(bazi.data.unknown!.segments.map(({ pillars }) => pillars.day.ganZhi))], ['辛亥', '壬子']);

    const result = await calculate('fortune', { birth, question, currentTime, target: { year: 2026, month: 12, day: 3 } });
    const summary = result.data.baziSummary!;
    assert.equal(summary.dayMaster, null);
    assert.equal(summary.dayMasterElement, null);
    assert.deepEqual(summary.flowTenGods, { year: null, month: null, day: null });
    assert.ok(summary.unresolvedPillarRelations?.includes('day'));
    assert.equal(summary.pillarHits!.some((hit) => hit.kind === 'fuyin' && hit.layer === 'day'), false);
    assert.equal(result.data.overview.scoreFactors.some((factor) => factor.category === 'bazi' && /流日十神|辛亥伏吟/.test(factor.label)), false);
    assert.match(result.prompt.text, /日主 未定/);
    assert.match(result.prompt.text, /流日 辛亥（十神未定）/);
    const follow = await reprompt({ method: 'fortune', result: saved(result), question: '追问流日十神' });
    assert.match(follow.prompt.text, /流日 辛亥（十神未定）/);

    const nextDay = await calculate('fortune', { birth, question, currentTime, target: { year: 2026, month: 12, day: 4 } });
    for (const layer of ['year', 'month']) {
      assert.ok(nextDay.data.baziSummary!.pillarHits!.some((hit) => hit.layer === layer && hit.kind === 'clash'));
    }
    const stable = await calculate('fortune', { question, currentTime, birthRange: {
      start: '1990-06-15T04:00:00Z', end: '1990-06-15T04:00:02Z', timezone: 8,
    }, target: { year: 2026, month: 12, day: 3 } });
    assert.equal(stable.data.baziSummary!.dayMaster, '辛');
    assert.equal(stable.data.baziSummary!.flowTenGods.day, '比肩');
    assert.ok(stable.data.baziSummary!.pillarHits!.some((hit) => hit.kind === 'fuyin' && hit.layer === 'day'));
  });

  test('上海历史夏令时出生的命录和合参按原 IANA 民用生日换宫', async () => {
    const date = { year: 1990, month: 6, day: 15 };
    const clock = { hour: 0, minute: 30, second: 0 };
    const location = { longitude: 121.47, latitude: 31.23 };
    const timeZoneId = 'Asia/Shanghai';
    const birth = { ...date, clock: { kind: 'exact' as const, ...clock }, timeZoneId, timezone: 9 };
    const at = '1992-06-14T16:00:00Z';
    const independent = await calculate('astrolabe', { question, birth: { ...date, ...clock, ...location, timeZoneId }, flow: {
      reference: { kind: 'instant', at }, techniques: ['profection'],
    } });
    const minglu = await calculate('minglu', { question, birth, location, gender: 'female', referenceTime: at, include: { ziwei: false, bazhai: false } });
    const hecan = await calculateFullHecan({ question, birth, location, referenceTime: at, systems: ['astrolabe'] });
    const hecanAstro = hecan.computedMap.astrolabe!.result.data as typeof independent.data;
    assert.deepEqual(hecan.omitted, []);
    assert.equal(hecan.computedMap.astrolabe!.payload.birth.timeZoneId, timeZoneId);
    for (const chart of [independent.data, minglu.data.astrolabe!, hecanAstro]) {
      assert.equal(chart.basis.utcDateTime, '1990-06-14T15:30:00.000Z');
      assert.deepEqual(chart.flow!.profection, independent.data.flow!.profection);
      assert.equal(chart.flow!.profection!.ageYears, 1);
      assert.equal(chart.flow!.profection!.annual.house, 2);
    }
    const follow = await reprompt({ method: 'minglu', result: saved(minglu), question: '追问小限' });
    assert.match(follow.prompt.text, /追问小限/);
  });

  test('半年、季度和季节共用绑定年份，八字流月提示沿用解析结果', async () => {
    const scope = (query: string) => inferFortuneScope(query, undefined, Date.parse(currentTime));
    const pairs = (query: string) => scope(query).months.map(({ year, month }) => [year, month]);
    assert.deepEqual(pairs('后年上半年运势'), [1, 2, 3, 4, 5, 6].map((month) => [2028, month]));
    assert.deepEqual(pairs('2027 年下半年运势'), [7, 8, 9, 10, 11, 12].map((month) => [2027, month]));
    assert.deepEqual(pairs('今年开春运势'), [[2026, 2], [2026, 3], [2026, 4]]);
    assert.deepEqual(pairs('后年第三季度流月'), [[2028, 7], [2028, 8], [2028, 9]]);
    assert.deepEqual(pairs('2027 年冬季流月'), [[2027, 11], [2027, 12], [2028, 1]]);
    assert.deepEqual(pairs('提到明年只是背景，主要看今年夏天的运势'), [[2026, 5], [2026, 6], [2026, 7]]);

    const result = await calculate('bazi', {
      question: '后年上半年运势', currentTime, gender: 'female',
      birth: { year: 1990, month: 6, day: 15, timezone: 8, clock: { kind: 'exact', hour: 12, minute: 0, second: 0 } },
    });
    const monthLines = result.prompt.text.match(/^流月\([^\n]*(?:\n  [^\n]+)*/m)?.[0] ?? '';
    assert.deepEqual([...new Set(monthLines.match(/北京2028-\d{2}-01 00:00:00/g))],
      ['01', '02', '03', '04', '05', '06'].map((month) => '北京2028-' + month + '-01 00:00:00'));
    assert.match(monthLines, /～07-01 00:00:00\)/u);
  });

  test('整周从周一开始，具体星期和周末优先，年月来自目标窗口', () => {
    const scope = (query: string, at = currentTime) => inferFortuneScope(query, undefined, Date.parse(at));
    const dates = (query: string, at?: string) => scope(query, at).dates.map(({ month, day }) => [month, day]);
    assert.deepEqual(dates('本周每天运势'), [[11, 30], [12, 1], [12, 2], [12, 3], [12, 4], [12, 5], [12, 6]]);
    assert.deepEqual(dates('未来一周每天运势')[0], [12, 2]);
    for (const [query, expected] of [
      ['周末运势', [[12, 5], [12, 6]]],
      ['这周末运势', [[12, 5], [12, 6]]],
      ['下周末运势', [[12, 12], [12, 13]]],
    ] as const) assert.deepEqual(dates(query), expected);
    assert.deepEqual(scope('本周安排，主要看本周五').anchorDate, { year: 2026, month: 12, day: 4 });
    const crossYear = scope('本周每天', '2027-01-01T04:00:00Z');
    assert.deepEqual(crossYear.dates[0], { year: 2026, month: 12, day: 28 });
    assert.deepEqual(crossYear.years, [2026, 2027]);
    assert.deepEqual(crossYear.months, [{ year: 2026, month: 12 }, { year: 2027, month: 1 }]);
  });

  test('下旬时间窗覆盖本月 21 日到月末', () => {
    const { dates: days } = inferFortuneScope('9月下旬签约', 2026, { year: 2026, month: 9, day: 20 });
    assert.deepEqual(days, Array.from({ length: 10 }, (_, index) => ({ year: 2026, month: 9, day: index + 21 })));
  });

  test('喀土穆正午跳时仅省略无法起盘的宿曜，保留未知时辰八字和紫微', async () => {
    const birth = { year: 2000, month: 1, day: 15, timeZoneId: 'Africa/Khartoum', clock: { kind: 'unknown' as const } };
    const result = await calculateFullHecan({ birth, question, gender: 'female', systems: ['bazi', 'ziwei', 'suyao'] });
    assert.deepEqual(result.result.data.computedSystems, ['bazi', 'ziwei']);
    assert.equal(result.result.data.alignment?.kind, 'candidates');
    assert.equal(result.omitted.length, 1);
    assert.equal(result.omitted[0].id, 'suyao');
    assert.match(result.omitted[0].reason, /不存在|跳时|正午/);
  });

  const rangeSource = {
    question, currentTime,
    birth: { year: 2024, month: 6, day: 15, hour: 17, minute: 24, second: 30, timezone: 0, longitude: 0, latitude: 40 },
    range: { start: '2024-06-15T17:24:30Z', end: '2024-06-15T17:24:32Z', pageSize: 2 },
  };
  const astroRangeSource = { ...rangeSource, flow: {
    reference: { kind: 'instant' as const, at: currentTime }, techniques: ['astrocartography' as const],
  } };

  test('迁移线端点和中点按相同经度分支展开，逐秒与跨页一致', async () => {
    const page = await calculate('astrolabe-range', astroRangeSource);
    const merged = await collectAstrolabeRange({ ...astroRangeSource, range: { ...rangeSource.range, pageSize: 1 } }, (input) => calculateAstrolabeRangeData(input));
    assert.equal(page.data.branches.length, 1);
    assert.deepEqual(merged.data.branches, page.data.branches);
    const branch = page.data.branches[0];
    const first = branch.first.flow!.astrocartography!.bodyLines.find(({ body }) => body === 'sun')!.ascBandLonRange!;
    const last = branch.last.flow!.astrocartography!.bodyLines.find(({ body }) => body === 'sun')!.ascBandLonRange!;
    assert.ok(Math.abs(first.minLon - last.minLon) > 359);
    const shift = Math.round((first.sampleMidLon - last.sampleMidLon) / 360) * 360;
    for (const key of ['minLon', 'maxLon', 'sampleMidLon'] as const) {
      const metric = branch.metrics[`flow.astrocartography.bodyLines.sun.ascBandLonRange.${key}`];
      assert.equal(metric.first, first[key]);
      assert.equal(metric.last, last[key] + shift);
      assert.ok(metric.max - metric.min < 0.1);
    }
    const archived = saved({ ...page, data: page.data as AstrolabeRangeData });
    const follow = await reprompt({ method: 'astrolabe-range', result: archived, question: '追问迁移线' });
    assert.match(follow.prompt.text, /追问迁移线/);

    assert.notEqual(shift, 0);
    archived.data.branches[0].metrics['flow.astrocartography.bodyLines.sun.ascBandLonRange.minLon'].last = last.minLon;
    await assert.rejects(() => reprompt({
      method: 'astrolabe-range', result: archived, question: '追问迁移线',
    }), { code: 'REPROMPT_SNAPSHOT_TAMPERED' });
  });

  test('晚子时反推范围可以原样进入八字、姓名分析和起名，且支持保存后追问', async () => {
    const pillars = { year: '庚午', month: '壬午', day: '辛亥', hour: '庚子' };
    const rules = { ziHourMode: 'split-zi' as const, nightZiStemMode: 'next-day' as const };
    const reverse = await calculate('bazi-reverse', { pillars, rules, startYear: 1990, endYear: 1990, question });
    const birthRange = reverse.data.candidates[0].birthRange!;
    assert.match(birthRange.start, /^1990-06-15T23:00:00/);
    const transferred = { yearBoundary:'lichun', solarTermMode:'exact-instant', ...rules };
    assert.deepEqual(birthRange.rules, transferred);
    assert.match(reverse.prompt.text, /重排沿用 分早晚子时、零点换日/);
    const bazi = await calculate('bazi', { birthRange, question });
    assert.equal(bazi.data.unknown!.common.day, '辛亥');

    const name = await calculate('chinese-name', { birthRange, fullName: '张知远', question });
    const naming = await calculate('chinese-naming', { birthRange, surname: '张', limit: 3, question });
    for (const result of [name, naming]) {
      assert.deepEqual(result.data.birthContext!.rangeInput!.rules, transferred);
      for (const segment of result.data.birthContext!.segments) assert.deepEqual(segment.pillars, Object.values(pillars));
      const follow = await reprompt({ method: result.method, result: saved(result), question: '追问用字' });
      assert.match(follow.prompt.text, /追问用字/);
    }
    const currentDay = await calculate('bazi-reverse', {
      pillars: { ...pillars, hour: '戊子' }, rules: { ...rules, nightZiStemMode: 'current-day' },
      startYear: 1990, endYear: 1990, question,
    });
    const currentDayRange = currentDay.data.candidates.find(({ start }) => start.includes('T23:00:00'))!.birthRange!;
    const currentDayName = await calculate('chinese-name', { birthRange: currentDayRange, fullName: '张知远', question });
    assert.equal(currentDayName.data.birthContext!.segments[0].pillars[3], '戊子');

    const { rules: _rules, ...oldRange } = birthRange;
    await assert.rejects(() => calculate('chinese-name', { birthRange: oldRange, fullName: '张知远', question }), /不一致/);
    const legacyReverse = saved(reverse);
    assert.match((await reprompt({ method:'bazi-reverse', result:legacyReverse, question })).prompt.text, /重排沿用/);
    delete legacyReverse.data.candidates[0].birthRange!.rules;
    await assert.rejects(reprompt({ method: 'bazi-reverse', result: legacyReverse, question }), {code:'REPROMPT_SNAPSHOT_TAMPERED',message:/重新排盘/});
  });

  test('禁用全部自动分类时返回空推荐，明确指定仍有效', async () => {
    for (const disabledMethods of [CLASSIFIER_METHODS, methodIds]) {
      for (const query of ['我想了解整体事业走向', '我出生于1990年6月15日13:20，想了解事业', '13800138000']) {
        const routing = recommendMethods({ query, disabledMethods });
        assert.deepEqual(routing.recommendations, []);
        assert.equal(routing.recommendedFramework, null);
        assert.match(routing.noRecommendationReason!, /没有启用/);
        const plan = await runLocalAgentPlan(query, { disabledMethods });
        assert.deepEqual(plan.routing.recommendations, []);
        assert.equal(plan.analysis.recommendedFramework, null);
        assert.equal(plan.routing.calibrationSuggested, false);
      }
    }
    const query = '请用六爻看看面试。';
    assert.deepEqual(recommendMethods({ query, disabledMethods: methodIds }).recommendations.map(({ method }) => method), ['liuyao']);
    assert.deepEqual((await runLocalAgentPlan(query, { disabledMethods: methodIds })).routing.recommendations.map(({ method }) => method), ['liuyao']);
  });

  test('9 项新增术数的中文规则与方法名在分类入口和本地助手均可命中', async () => {
    for (const [method, alias] of [
      ['sanshan-shengbei', '掷筶'],
      ['runes', '卢恩'],
      ['ziwei-cards', '紫微抽牌'],
      ['yapai', '参禅图谱'],
      ['horary', '卜卦占星'],
      ['vedic', '印占'],
      ['suyao', '二十七宿'],
      ['human-design', '人类图'],
      ['maya', '玛雅印记'],
    ] as const) {
      assert.ok(methodIds.includes(method));
      assert.ok(CLASSIFIER_METHODS.includes(method));
      for (const query of [`请用${alias}看看事业走向`, `使用 ${method} 看事业`]) {
        assert.equal(recommendMethods({ query, disabledMethods: methodIds }).recommendations[0]?.method, method, query);
        assert.equal((await runLocalAgentPlan(query)).routing.recommendations[0]?.method, method, query);
      }
    }
  });

  test('即时星盘与七政保留香港历史秒级偏移，即时和追问输出星盘尊贵', async () => {
    const at = '1900-06-15T04:00:00Z';
    const observer = { latitude: 22.3, longitude: 114.2, timeZoneId: 'Asia/Hong_Kong' };
    const birth = { ...observer, year: 1900, month: 6, day: 15, hour: 11, minute: 36, second: 42 };
    const astro = await calculate('astrolabe', { question, birth });
    const qizheng = await calculate('qizheng', { question, birth });
    for (const type of ['astrolabe', 'qizheng'] as const) {
      const result = await calculate('instant', { question, type, at, observer });
      assert.equal(result.data.basis.localDateTime, '1900-06-15T11:36:42');
      assert.equal(result.data.basis.timezone * 3600, 7 * 3600 + 36 * 60 + 42);
      assert.equal(result.data.astrolabe?.basis.utcDateTime ?? result.data.qizheng!.basis.utcTimestamp,
        type === 'astrolabe' ? astro.data.basis.utcDateTime : qizheng.data.basis.utcTimestamp);
    }
    await assert.rejects(() => calculate('instant', {
      question, type: 'astrolabe', at, observer: { latitude: 22.3, longitude: 114.2, timezone: 7 + 2202 / 3600 },
    }), /整分钟/);
    const result = await calculate('instant', { question, type: 'astrolabe', at: '2024-06-15T04:00:00Z',
      observer: { latitude: 39.9, longitude: 116.4, timezone: 8 } });
    const follow = await reprompt({ method: 'instant', result: saved(result), question });
    for (const { text } of [result.prompt, follow.prompt]) {
      assert.match(text, /^水星 .*入庙/m);
      assert.match(text, /^火星 .*失势/m);
      assert.match(text, /^木星 .*失势/m);
    }
  });

  test('两类完整范围与单页和保存追问共用解读与交付契约', async () => {
    const astroPage = await calculate('astrolabe-range', rangeSource);
    const qizhengPage = await calculate('qizheng-range', rangeSource);
    const paginated = { ...rangeSource, range: { ...rangeSource.range, pageSize: 1 } };
    const astro = await collectAstrolabeRange(paginated, async (input) => (await calculate('astrolabe-range', input)).data);
    const qizheng = await collectQizhengRange(paginated, async (input) => (await calculate('qizheng-range', input)).data);
    for (const result of [astroPage, qizhengPage, astro, qizheng]) {
      assert.match(result.prompt.text, /【解读与交付契约】/);
      const follow = await reprompt({ method: result.method, result: saved(result), question: '追问范围' });
      assert.match(follow.prompt.text, /【解读与交付契约】/);
    }
  });

  // 固定参考时间：2026-11-22 12:00:00 +08:00（周日）
  const REF_TS = Date.parse('2026-11-22T12:00:00+08:00');
  const REF_YEAR = 2026;

  const SAMPLE_BIRTH = {
    calendar: 'solar' as const,
    year: 1992,
    month: 5,
    day: 16,
    timezone: 8,
    timeStandard: 'civil' as const,
    clock: { kind: 'exact' as const, hour: 10, minute: 30, second: 0 },
  };

  test('自动时间识别：整月流日、整周流日、星期、周末、相对日、季度与年龄全覆盖', () => {
    // 1. 整月流日
    const decFull = inferFortuneScope('帮我看看12月整月流日怎么安排', REF_YEAR, REF_TS);
    assert.equal(decFull.dates.length, 31);
    assert.deepEqual(decFull.dates[0], { year: 2026, month: 12, day: 1 });
    assert.deepEqual(decFull.dates[30], { year: 2026, month: 12, day: 31 });

    const nextMonthFull = inferFortuneScope('下个月每天的流日都要看', REF_YEAR, REF_TS);
    assert.equal(nextMonthFull.dates.length, 31);
    assert.equal(nextMonthFull.dates[0].month, 12);

    // 2. 整周流日
    const nextWeekDaily = inferFortuneScope('下周每天运势怎么样', REF_YEAR, REF_TS);
    assert.equal(nextWeekDaily.dates.length, 7);
    // 2026-11-22 是周日，下周一为 2026-11-23
    assert.deepEqual(nextWeekDaily.dates[0], { year: 2026, month: 11, day: 23 });
    assert.deepEqual(nextWeekDaily.dates[6], { year: 2026, month: 11, day: 29 });

    const next7Days = inferFortuneScope('接下来7天适合谈合作吗', REF_YEAR, REF_TS);
    assert.equal(next7Days.dates.length, 7);
    assert.deepEqual(next7Days.dates[0], { year: 2026, month: 11, day: 22 });

    // 3. 具体星期与周末
    const nextWed = inferFortuneScope('下周三去面试怎么样', REF_YEAR, REF_TS);
    assert.ok(nextWed.dates.some((d) => d.year === 2026 && d.month === 11 && d.day === 25));

    const thisWeekend = inferFortuneScope('本周末适合出门签约吗', REF_YEAR, REF_TS);
    assert.ok(thisWeekend.dates.some((d) => d.year === 2026 && d.month === 11 && d.day === 22));

    // 4. 相对日期（明天自带连续 5 天走势窗口，首日为 11/23；昨天命中 11/21）
    const tomorrow = inferFortuneScope('明天适合表白吗', REF_YEAR, REF_TS);
    assert.deepEqual(tomorrow.dates[0], { year: 2026, month: 11, day: 23 });
    assert.ok(tomorrow.dates.length >= 1);

    const yesterday = inferFortuneScope('昨天吵了一架，后面会和好吗', REF_YEAR, REF_TS);
    assert.ok(yesterday.dates.some((d) => d.year === 2026 && d.month === 11 && d.day === 21));

    // 5. 季度 / 半年 / 年底前 / 金九银十
    const q2 = inferFortuneScope('明年Q2适合跳槽吗', REF_YEAR, REF_TS);
    assert.ok(q2.months.some((m) => m.year === 2027 && m.month === 4));
    assert.ok(q2.months.some((m) => m.year === 2027 && m.month === 6));

    const firstHalf = inferFortuneScope('明年上半年财运怎么样', REF_YEAR, REF_TS);
    assert.equal(firstHalf.months.length, 6);
    assert.equal(firstHalf.months[0].year, 2027);
    assert.equal(firstHalf.months[0].month, 1);

    const beforeYearEnd = inferFortuneScope('年底前能拿到offer吗', REF_YEAR, REF_TS);
    assert.ok(beforeYearEnd.months.some((m) => m.year === 2026 && m.month === 12));

    const sepOct = inferFortuneScope('今年金九银十适合换工作吗', REF_YEAR, REF_TS);
    assert.ok(sepOct.months.some((m) => m.month === 9));
    assert.ok(sepOct.months.some((m) => m.month === 10));

    // 6. 路由交付年龄，不代替流派确定岁首。
    const age35 = inferFortuneScope('我35岁那年事业会有大变动吗', REF_YEAR, REF_TS, 1992);
    assert.deepEqual(age35.explicitAges, [35]);
    assert.deepEqual(age35.years, []);

    const ageRange = inferFortuneScope('35到38岁这几年财运如何', REF_YEAR, REF_TS, 1992);
    assert.deepEqual(ageRange.explicitAges, [35, 36, 37, 38]);
    assert.deepEqual(ageRange.years, []);

    // 7. 中文年份 & 两位年份 & 出生年份防误判
    const cnYear = inferFortuneScope('二零二八年适合买房吗', REF_YEAR, REF_TS);
    assert.ok(cnYear.years.includes(2028));

    const twoDigitYear = inferFortuneScope('28年适合创业吗', REF_YEAR, REF_TS);
    assert.ok(twoDigitYear.years.includes(2028));

    const birthMention = inferFortuneScope('我是1992年出生的，今年感情怎么样', REF_YEAR, REF_TS, 1992);
    assert.ok(!birthMention.years.includes(1992));
    assert.ok(birthMention.years.includes(2026));
  });

  test('手动区间流日解析与边界校验', () => {
    assert.equal(getExactDayGanZhi(2000, 1, 1), '戊午');

    const week = resolveDailyRange({ preset: 'week', anchorDate: '2026-12-01' }, REF_TS);
    assert.equal(week.daysCount, 7);
    assert.equal(week.startDate, '2026-12-01');
    assert.equal(week.endDate, '2026-12-07');

    const feb2026 = resolveDailyRange({ preset: 'month', year: 2026, month: 2 }, REF_TS);
    assert.equal(feb2026.daysCount, 28);

    const feb2024 = resolveDailyRange({ preset: 'month', year: 2024, month: 2 }, REF_TS);
    assert.equal(feb2024.daysCount, 29);

    assert.throws(
      () => resolveDailyRange({ startDate: '2026-12-01', endDate: '2027-01-05' }, REF_TS),
      /最多支持 31 天/,
    );
    assert.throws(
      () => resolveDailyRange({ startDate: '2026-12-10', endDate: '2026-12-01' }, REF_TS),
      /不能早于开始日期/,
    );
    assert.throws(
      () => resolveDailyRange({ startDate: '2026-02-30', endDate: '2026-03-01' }, REF_TS),
      /不存在的公历日期/,
    );
  });

  test('八字手动 dailyRange（整月31天/整周7天/自定义区间）且不输出逐日喜忌，并支持 reprompt', async () => {
    const resMonth = await calculate('bazi', {
      birth: SAMPLE_BIRTH,
      gender: 'male',
      referenceTime: '2026-11-22T12:00:00+08:00',
      dailyRange: { preset: 'month', year: 2026, month: 12 },
      question: '看看12月每天的节奏',
    });
    const textMonth = resMonth.prompt.text;
    assert.match(textMonth, /【手动区间流日一览】/);
    assert.match(textMonth, /整月流日（2026年12月，共31天）/);
    assert.match(textMonth, /12\/1\[北京2026-12-01 00:00:00～23:00:00\)己酉/);
    assert.match(textMonth, /12\/31\[北京2026-12-31 00:00:00～23:00:00\)己卯/);
    // 确认手动区间流日块内不含逐日喜忌标注
    const rangeBlock = textMonth.split('【手动区间流日一览】')[1].split('\n\n')[0];
    assert.ok(!/\(喜|\(忌/.test(rangeBlock), `不应出现逐日喜忌标签，实际为：\n${rangeBlock}`);

    // reprompt 应原样通过一致性校验并保留手动流日块
    const re = await reprompt({
      method: 'bazi',
      result: resMonth,
      question: '换个问题：12月哪几天适合签约？',
    });
    assert.match(re.prompt.text, /【手动区间流日一览】/);
    assert.match(re.prompt.text, /整月流日（2026年12月，共31天）/);

    // 自定义 10 天区间
    const resCustom = await calculate('bazi', {
      birth: SAMPLE_BIRTH,
      gender: 'male',
      referenceTime: '2026-11-22T12:00:00+08:00',
      dailyRange: { startDate: '2026-12-01', endDate: '2026-12-10' },
      question: '看看12月上旬',
    });
    assert.match(resCustom.prompt.text, /指定区间流日（2026-12-01 至 2026-12-10，共10天）/);
  });

  test('紫微斗数手动 dailyRange（整周7天/整月31天）与自动整月流日并支持 reprompt', async () => {
    const resWeek = await calculate('ziwei', {
      birth: SAMPLE_BIRTH,
      gender: 'male',
      referenceTime: '2026-11-22T12:00:00+08:00',
      dailyRange: { preset: 'week', anchorDate: '2026-12-01' },
      question: '看看12月第一周',
    });
    assert.match(resWeek.prompt.text, /【手动区间流日一览】/);
    assert.match(resWeek.prompt.text, /整周流日（2026-12-01 至 2026-12-07，共7天）/);
    assert.match(resWeek.prompt.text, /12\/1：2026-12-01 00:00–23:00（UTC\+8，终点不含）己酉\(田宅·忌文曲\)/);

    const re = await reprompt({
      method: 'ziwei',
      result: resWeek,
      question: '再看下这周哪天注意沟通',
    });
    assert.match(re.prompt.text, /【手动区间流日一览】/);

    // 自动识别整月流日（不传 dailyRange，仅通过问题触发）
    const resAuto = await calculate('ziwei', {
      birth: SAMPLE_BIRTH,
      gender: 'male',
      referenceTime: '2026-11-22T12:00:00+08:00',
      question: '帮我列出12月整月流日',
    });
    assert.match(resAuto.prompt.text, /参考流日（出生地民用日期，按排盘钟分段，共31天）：/);
  });

  test('自动时间识别防误判修复与手动时间窗模式（含五大体系 natal 省略验证）', async () => {
    // 1. “今天”不劫持“一辈子”
    const lifeHijack = inferFortuneScope('今天想算一下我一辈子的事业', REF_YEAR, REF_TS);
    assert.equal(lifeHijack.focus, 'lifetime');
    assert.equal(lifeHijack.dates.length, 0);

    // 2. 工龄/婚龄不被误改写成 2020年/2025年
    const workDur = inferFortuneScope('工作20年了，想看以后发展', REF_YEAR, REF_TS);
    assert.ok(!workDur.years.includes(2020), `不应包含2020: ${workDur.years}`);
    const marryDur = inferFortuneScope('结婚25年了，婚姻走势如何', REF_YEAR, REF_TS);
    assert.ok(!marryDur.years.includes(2025), `不应包含2025: ${marryDur.years}`);

    // 3. 自报当前年龄不锁死单年
    const curAge = inferFortuneScope('我今年32岁，想看以后发展', REF_YEAR, REF_TS, 1994);
    assert.notEqual(curAge.focus, 'explicit-years');
    assert.equal(curAge.years.length, 3);
    const plainAge = inferFortuneScope('我32岁，想看以后发展', REF_YEAR, REF_TS, 1994);
    assert.equal(plainAge.focus, 'default');
    assert.equal(plainAge.years.length, 3);

    // 4. 纯方向决策（不含近期词）不被“考公/创业”硬塞流月
    const dirOnly = inferFortuneScope('我适合考公还是创业？', REF_YEAR, REF_TS);
    assert.equal(dirOnly.focus, 'default');
    assert.equal(dirOnly.months.length, 0);

    // 5. “周边”不误触星期流日
    const around = inferFortuneScope('周边环境变化会影响工作吗', REF_YEAR, REF_TS);
    assert.equal(around.dates.length, 0);

    // 6. 显式手动时间窗档位
    assert.equal(inferFortuneScope('看看流月', REF_YEAR, REF_TS, 1992, 'natal').granularity, 'natal');
    assert.equal(inferFortuneScope('任意问题', REF_YEAR, REF_TS, 1992, 'years').years.length, 3);
    assert.equal(inferFortuneScope('任意问题', REF_YEAR, REF_TS, 1992, 'months').months.length, 4);
    assert.equal(inferFortuneScope('任意问题', REF_YEAR, REF_TS, 1992, 'days').dates.length, 7);

    // 7. 手动设为仅看原局（natal）时，5 大接入体系均优雅省略岁运压平精要
    const q = '看看近期流月和流日';
    for (const [method, heading] of [
      ['bazi', '岁运动态与格局引动'],
      ['ziwei', '运限动态与流年四化'],
      ['astrolabe', '小限与年运窗口'],
      ['qizheng', '行限与流年小限'],
      ['qimen-lifetime', '阶段运限与流年落宫'],
    ] as const) {
      const result = await calculate(method, { ...methodExamples[method], question: q }, undefined, { timingMode: 'natal' });
      assert.ok(!result.prompt.text.includes(`【${heading}（压平精要）】`), method);
    }
  });
});
