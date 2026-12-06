import assert from 'node:assert/strict';
import test from 'node:test';
import { Engine } from 'caelus';
import { embeddedData } from 'caelus/data-embedded';
import { calculate, reprompt } from '../../src/core';
import { calculateDavisonChart, calculateMarksCharts } from '../../src/systems/astrology/advanced';
import worker from '../../src/worker';

const p1 = { year: 1990, month: 5, day: 15, hour: 14, minute: 30, latitude: 39.9, longitude: 116.4, timezone: 8 };
const p2 = { year: 1992, month: 8, day: 12, hour: 9, minute: 0, latitude: 31.2, longitude: 121.5, timezone: 8 };
const input = { question: '双方怎样相处？', person1: p1, person2: p2 };

test('计算点筛选、容许度、截断与接纳使用全部命中相位', async () => {
  const options = { points: ['sun', 'moon', 'mercury', 'venus', 'mars', 'jupiter', 'saturn'] as const, maxAspects: 1, includeHouseOverlays: false, aspectOrbs: { conjunction: 2 } };
  const limited = await calculate('astrolabe-synastry', { ...input, options });
  const full = await calculate('astrolabe-synastry', { ...input, options: { ...options, maxAspects: 200 } });
  assert.equal(limited.data.settings.aspectOrbs.conjunction, 2); assert.equal(limited.data.overlays.length, 0);
  assert.equal(limited.data.aspects.length, Math.min(1, limited.data.counts.matchedAspects));
  assert.equal(limited.data.counts.omittedAspects, limited.data.counts.matchedAspects - limited.data.aspects.length);
  assert.deepEqual(limited.data.receptions, full.data.receptions); assert.equal(limited.data.settings.includeAsteroids, false);
  const selected = await calculate('astrolabe-synastry', { ...input, options: { points: ['juno', 'sun'] } });
  assert.equal(selected.data.settings.includeAsteroids, true); assert.equal(selected.data.counts.evaluatedPairs, 4); assert.equal(selected.data.overlays.length, 4);
  await assert.rejects(() => calculate('astrolabe-synastry', { ...input, options: { points: ['sun', 'sun'] } }));
  await assert.rejects(() => calculate('astrolabe-synastry', { ...input, options: { points: ['fake'] } }));
  await assert.rejects(() => calculate('astrolabe-synastry', { ...input, options: { aspectOrbs: { square: 0 } } }));
});

test('保存追问、篡改拒绝、HTTP 与 MCP 调用', async () => {
  const result = await calculate('astrolabe-synastry', { ...input, prompt: { schools: ['traditional'] } });
  const saved = JSON.parse(JSON.stringify(result));
  const reply = await reprompt({ method: 'astrolabe-synastry', result: saved, question: '如何沟通？' });
  assert.match(reply.prompt.text, /如何沟通/); assert.match(reply.prompt.text, /传统占星/); assert.match(reply.prompt.text, /双方本命计算点/);
  saved.data.overlays[0].house = 12; await assert.rejects(() => reprompt({ method: 'astrolabe-synastry', result: saved, question: '追问' }), /不一致/);
  const env = { ASSETS: { fetch: async () => new Response('asset') }, ENABLED_METHODS: 'astrolabe-synastry' };
  const send = (path: string, body: unknown) => worker.fetch(new Request(`https://local${path}`, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify(body) }), env);
  const http = await send('/api/calculate', { method: 'astrolabe-synastry', input }); assert.equal(http.status, 200);
  const mcp = await send('/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'astrolabe-synastry', arguments: input } }); assert.equal(mcp.status, 200);
  const data: any = await mcp.json(); assert.equal(data.result.structuredContent.data.counts.selectedPoints1, 18);
});

test('西洋双盘支持最短圆弧组合中点盘与双人流年行运合参', async () => {
  const result = await calculate('astrolabe-synastry', {
    ...input,
    referenceTime: '2026-06-15T12:00:00Z',
    options: { includeComposite: true },
    prompt: { schools: ['modern', 'timing'] },
  });
  assert.ok(result.data.composite);
  assert.equal(result.data.composite.houses.length, 12);
  assert.equal(result.data.composite.points.length, 18);
  assert.ok(result.data.transits);
  assert.equal(result.data.transits.referenceTime, '2026-06-15T12:00:00Z');
  assert.match(result.prompt.text, /【组合中点盘】/);
  assert.match(result.prompt.text, /【双人行运合参（Transit）】/);
  const noComposite = await calculate('astrolabe-synastry', { ...input, options: { includeComposite: false } });
  assert.equal(noComposite.data.composite, undefined);
});

test('西洋双盘支持跨日界线球面中点 Davison 时空盘与 Marks 马克思盘', async () => {
  const tokyo = { year: 1990, month: 5, day: 15, hour: 12, minute: 0, latitude: 35.6762, longitude: 139.6503, timezone: 9 };
  const honolulu = { year: 1992, month: 8, day: 12, hour: 12, minute: 0, latitude: 21.3069, longitude: -157.8583, timezone: -10 };
  const result = await calculate('astrolabe-synastry', {
    question: '跨太平洋两地合盘时空盘与马克思盘',
    person1: tokyo,
    person2: honolulu,
    options: { includeDavison: true, includeMarks: true },
  });

  const davison = result.data.davison;
  assert.ok(davison);
  // 东京 139.65°E 与火奴鲁鲁 -157.86°W 跨 180° 日界线，最短大圆中点经度应在太平洋侧（|lon| > 150°），绝不能算成 ~-9° 大西洋
  assert.ok(Math.abs(davison.coordinates.longitude) > 150, `Expected Pacific midpoint, got lon=${davison.coordinates.longitude}`);
  assert.equal(davison.points.length, 10);

  const marks = result.data.marks;
  assert.ok(marks);
  assert.equal(marks.person1ToPerson2.points.length, 10);
  assert.equal(marks.person2ToPerson1.points.length, 10);
  assert.notEqual(marks.person1ToPerson2.utcDateTime, marks.person2ToPerson1.utcDateTime);
  assert.match(result.prompt.text, /【时空盘（Davison）】/);
  assert.match(result.prompt.text, /【马克思盘（第一人对第二人）】/);
});

test('Davison 与 Marks 以未舍入的日月黄经核对合相容许度', (t) => {
  const engine = new Engine(embeddedData);
  const chartAt = engine.chartAt.bind(engine);
  let moon = 8.00004;
  t.mock.method(engine, 'chartAt', (...args: Parameters<Engine['chartAt']>) => {
    const chart = chartAt(...args);
    return { ...chart, bodies: { sun: { ...chart.bodies.sun, lon: 0 }, moon: { ...chart.bodies.moon, lon: moon } } };
  });
  const first = { label: '甲', julianDay: 2451545, latitude: 30, longitude: 90 };
  const second = { ...first, label: '乙', julianDay: 2451845, latitude: 40 };
  const summaries = () => {
    const davison = calculateDavisonChart(first, second, 'whole_sign', 'tropical', engine);
    const marks = calculateMarksCharts(first, second, 'whole_sign', 'tropical', engine);
    return [davison, marks.person1ToPerson2, marks.person2ToPerson1];
  };
  const conjunction = (summary: ReturnType<typeof calculateDavisonChart>) => summary.tightAspects.find(({ point1, point2, type }) =>
    point1 === 'sun' && point2 === 'moon' && type === 'conjunction');
  for (const summary of summaries()) {
    assert.equal(summary.points.find(({ id }) => id === 'moon')?.longitude, 8);
    assert.equal(conjunction(summary), undefined);
  }
  moon = 7.99996;
  for (const summary of summaries()) assert.equal(conjunction(summary)?.deviation, 8);
});

test('组合盘的精确对冲轴采用互为对宫的主端与派生端，交换双人顺序一致', async () => {
  const east = { ...p1, latitude: 0, longitude: 0, timezone: 0 };
  const west = { ...east, longitude: 180 };
  const first = await calculate('astrolabe-synastry', { ...input, person1: east, person2: west });
  const swapped = await calculate('astrolabe-synastry', { ...input, person1: west, person2: east });
  const { points, ambiguousAxes } = first.data.composite;
  assert.deepEqual(ambiguousAxes, swapped.data.composite.ambiguousAxes);
  assert.deepEqual(ambiguousAxes.map((axis: { primary: string }) => axis.primary), ['asc', 'mc']);
  for (const [primary, opposite] of [['asc', 'desc'], ['mc', 'ic'], ['true_node', 'south_node']]) {
    const a = points.find((point: { id: string }) => point.id === primary).longitude;
    const b = points.find((point: { id: string }) => point.id === opposite).longitude;
    assert.ok(Math.abs(Math.abs(a - b) - 180) < 1e-9);
  }
  for (const axis of ambiguousAxes) assert.match(axis.note, /两个相距180°的中点/);
  const oneEnd = await calculate('astrolabe-synastry', { ...input, person1: east, person2: west, options: { points: ['desc', 'ic', 'south_node'] } });
  assert.deepEqual(oneEnd.data.composite.points, points.filter((point: { id: string }) => ['desc', 'ic', 'south_node'].includes(point.id)));
});

test('年度同步先取完整交集，即使原前八条缺少共同过境星也保留双方证据', async () => {
  const { movingPositionsAt } = await import('../../src/systems/astrolabe');
  const east = { ...p1, latitude: 0, longitude: 0, timezone: 0 };
  const sync = await calculate('astrolabe-synastry', { ...input, person1: east, person2: { ...east, longitude: 180 }, syncYears: { startYear: 2025, endYear: 2025 } });
  const { charts, settings, annualSync } = sync.data;
  const moving = movingPositionsAt(Date.UTC(2025, 5, 15, 4) / 86_400_000 + 2_440_587.5,
    new Set(['jupiter', 'saturn', 'uranus', 'neptune', 'pluto', 'true_node']));
  const hits = (chart: typeof charts.person1) => moving.flatMap((star) => [...chart.points, ...chart.derived, ...chart.angles]
    .filter((target) => settings.points.includes(target.id)).flatMap((target) => {
      const distance = Math.abs(star.longitude - target.longitude);
      const angle = Math.min(distance, 360 - distance);
      const orb = Math.min(...[0, 60, 90, 120, 180].map((aspect) => Math.abs(angle - aspect)));
      return orb <= 3 ? [{ name: star.name, orb }] : [];
    })).sort((a, b) => a.orb - b.orb);
  const first = hits(charts.person1), second = hits(charts.person2);
  const shared = [...new Set(first.map((hit) => hit.name).filter((name) => second.some((hit) => hit.name === name)))];
  assert.ok(shared.some((name) => [first, second].some((list) => !list.slice(0, 8).some((hit) => hit.name === name))));
  const year = annualSync.years[0];
  assert.deepEqual(new Set(year.sharedBodies), new Set(shared));
  for (const evidence of [year.toPerson1, year.toPerson2]) {
    assert.equal(evidence.length, 8);
    assert.ok(shared.every((name) => evidence.some((hit: { transitName: string }) => hit.transitName === name)));
  }
});
