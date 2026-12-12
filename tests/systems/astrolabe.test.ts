import assert from 'node:assert/strict';
import { test, describe, type TestContext } from 'node:test';
import { calculate, reprompt } from '../../src/core';
import { renderAstrolabeIndependentData, calculateAstrolabeIndependentData } from '../../src/systems/astrolabe';
import { WESTERN_SIGNS_ZH } from '../../src/systems/astrology/constants';
import worker from '../../src/worker';
import { natalEvidence } from '../../src/systems/astrology/natal-evidence';
import { Engine } from 'caelus';
import { embeddedData } from 'caelus/data-embedded';
import { embeddedEphemeris } from '../../src/systems/astrology/ephemeris';
import { westernChartAt } from '../../src/systems/astrology/geometry';
import { timestampToJulianDay } from '../../src/systems/astronomy/ephemeris';
import { formatAstroHouseSystem } from '../../src/systems/prompt-format';
import { calculateAstrocartographySummary, calculateDavisonChart, calculateMarksCharts } from '../../src/systems/astrology/advanced';
import { scanAstrolabePeriod } from '../../src/systems/astrolabe-period';
import { calculateAstrolabeRangeData } from '../../src/systems/astrolabe-range';
import { DIVINATION_RECORDS_STORAGE_KEY } from '../../src/web/workspace/case-codec';
import { HISTORY_META_STORE, HISTORY_RESULT_STORE } from '../../src/web/workspace/history-db';
import { ensureDivinationHistoryReady } from '../../src/web/workspace/cases-store';
import { buildAstrolabeTopicFocusBlock } from '../../src/systems/astrolabe/topic-focus';
import { buildAstrolabeSynastryTopicBlock, resolveAstrolabeSynastryRelationship } from '../../src/systems/astrolabe/synastry-topic';

describe("astrolabe", () => {
  const birth = { year: 1990, month: 5, day: 15, hour: 14, minute: 30, latitude: 39.9, longitude: 116.4, timezone: 8 };
  const input = { question: '事业如何？', birth, options: { includeAsteroids: true } };

  test('时区、高纬降级、真太阳时和出生信息边界', async () => {
    const baseline = await calculate('astrolabe', { ...input, options: undefined });
    assert.equal(baseline.data.points.length, 13);
    const solar = await calculate('astrolabe', { ...input, options: undefined, birth: { ...birth, useTrueSolarTime: true } });
    assert.deepEqual(solar.data.points, baseline.data.points); assert.ok(solar.data.basis.trueSolarTimeCorrection);
    const polar = await calculate('astrolabe', { ...input, options: undefined, birth: { ...birth, latitude: 80 } });
    assert.equal(polar.data.basis.houseSystem, 'whole_sign'); assert.match(polar.prompt.text, /已改用整宫/);
    const ny = { ...birth, year: 2024, month: 7, day: 15, hour: 12, minute: 0, timezone: undefined, timeZoneId: 'America/New_York' };
    const result = await calculate('astrolabe', { ...input, options: undefined, birth: ny });
    assert.equal(result.data.basis.utcDateTime, '2024-07-15T16:00:00.000Z');
    await assert.rejects(() => calculate('astrolabe', { ...input, birth: { ...ny, month: 11, day: 3, hour: 1, minute: 30 } }));
    await assert.rejects(() => calculate('astrolabe', { ...input, birth: { ...birth, latitude: 90 } }));
    await assert.rejects(() => calculate('astrolabe', { ...input, birth: { ...birth, month: 2, day: 30 } }));
    await assert.rejects(() => calculate('astrolabe', { ...input, birth: { ...birth, year: 1899 } }));
  });

  test('本命提示词区分同座焦伤、跨座日光下与十七角分日核', async () => {
    const { data } = await calculate('astrolabe', input);
    const pointLines = (longitudes: Record<string, number>) => {
      const points = data.points.map((point) => {
        const longitude = longitudes[point.id];
        if (longitude === undefined) return point;
        const signIndex = Math.floor(longitude / 30);
        return { ...point, longitude, signIndex, sign: WESTERN_SIGNS_ZH[signIndex], degreeInSign: longitude % 30 };
      });
      const { text } = renderAstrolabeIndependentData({ ...data, points }, input.question);
      const lines = text.split('【星体与计算点】\n')[1].split('\n')[0].split('；');
      return (name: string) => lines.find((line) => line.startsWith(name))!;
    };
    const orb = pointLines({ sun: 29, moon: 26, mercury: 32, venus: 20.5, mars: 20.49, jupiter: 46, saturn: 46.01 });
    assert.match(orb('月亮'), /焦伤/);
    assert.match(orb('水星'), /日光下/);
    assert.match(orb('金星'), /焦伤/);
    assert.match(orb('火星'), /日光下/);
    assert.match(orb('木星'), /日光下/);
    assert.doesNotMatch(orb('土星'), /日核|焦伤|日光下/);
    const cazimi = pointLines({ sun: 0, moon: 17 / 60, mercury: 17 / 60 + 0.000001 });
    assert.match(cazimi('月亮'), /日核/);
    assert.match(cazimi('水星'), /焦伤/);
  });

  test('保存与追问核对盘面，Worker HTTP 和 MCP 使用同一独立能力', async () => {
    const result = await calculate('astrolabe', input);
    const next = await reprompt({ method: 'astrolabe', result: JSON.parse(JSON.stringify(result)), question: '继续询问', prompt: { schools: ['traditional'] } });
    assert.match(next.prompt.text, /继续询问/); assert.match(next.prompt.text, /传统占星/);
    const altered = structuredClone(result); altered.data.points[0].longitude += 1;
    await assert.rejects(() => reprompt({ method: 'astrolabe', result: altered, question: '继续询问' }), /不一致/);
    const env = { ASSETS: { fetch: async () => new Response('asset') }, ENABLED_METHODS: 'astrolabe' };
    const request = (path: string, body: unknown) => worker.fetch(new Request(`https://local${path}`, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify(body) }), env);
    const http = await request('/api/calculate', { method: 'astrolabe', input }); assert.equal(http.status, 200);
    const mcp = await request('/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'astrolabe', arguments: input } });
    assert.equal(mcp.status, 200); const json: any = await mcp.json(); assert.equal(json.result.structuredContent.data.points.length, 17);
    assert.equal(json.result.structuredContent.data.distributions.elements.reduce((sum: number, item: any) => sum + item.members.length, 0), 10);
    assert.ok(Array.isArray(json.result.structuredContent.data.patterns)); assert.match(json.result.structuredContent.prompt.text, /十大星体格局/);
  });

  const ids = ['sun', 'moon', 'mercury', 'venus', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune', 'pluto'];
  const labels = ['太阳', '月亮', '水星', '金星', '火星', '木星', '土星', '天王星', '海王星', '冥王星'];
  const signs = ['白羊', '金牛', '双子', '巨蟹', '狮子', '处女', '天秤', '天蝎', '射手', '摩羯', '水瓶', '双鱼'];
  const extra = [10, 20, 32, 39, 45, 50, 52];
  function fixture(longitudes: number[], edges: Array<[number, number, string]>) {
    const values = [...longitudes, ...extra].slice(0, 10);
    const points = values.map((longitude, index) => ({ id: ids[index], name: labels[index], longitude, sign: signs[Math.floor(longitude / 30)], signIndex: Math.floor(longitude / 30), house: index % 12 + 1, retrograde: index === 2 }));
    const aspects = edges.map(([a, b, type]) => ({ first: ids[a], second: ids[b], type, name: type, deviation: 0, allowedOrb: 3, strength: 100 }));
    return { points, aspects };
  }
  const cases: Array<{ type: string; values: number[]; edges: Array<[number, number, string]>; apex?: string }> = [
    { type: 't_square', values: [0, 180, 90], edges: [[0, 1, 'opposition'], [0, 2, 'square'], [1, 2, 'square']], apex: 'mercury' },
    { type: 'grand_trine', values: [0, 120, 240], edges: [[0, 1, 'trine'], [0, 2, 'trine'], [1, 2, 'trine']] },
    { type: 'yod', values: [0, 60, 210], edges: [[0, 1, 'sextile'], [0, 2, 'quincunx'], [1, 2, 'quincunx']], apex: 'mercury' },
    { type: 'grand_cross', values: [0, 90, 180, 270], edges: [[0, 1, 'square'], [0, 2, 'opposition'], [0, 3, 'square'], [1, 2, 'square'], [1, 3, 'opposition'], [2, 3, 'square']] },
    { type: 'kite', values: [0, 120, 240, 180], edges: [[0, 1, 'trine'], [0, 2, 'trine'], [0, 3, 'opposition'], [1, 2, 'trine'], [1, 3, 'sextile'], [2, 3, 'sextile']] },
    { type: 'mystic_rectangle', values: [0, 60, 180, 240], edges: [[0, 1, 'sextile'], [0, 2, 'opposition'], [0, 3, 'trine'], [1, 2, 'trine'], [1, 3, 'opposition'], [2, 3, 'sextile']] },
  ];

  test('六类相位格局保留成员、焦点与全部必要相位，缺一条不得成立', () => {
    for (const item of cases) {
      const { points, aspects } = fixture(item.values, item.edges), target = ids.slice(0, item.values.length).sort().join(',');
      const result = natalEvidence(points, aspects);
      const found = result.patterns.find((pattern) => pattern.type === item.type && pattern.members.map((member) => member.id).sort().join(',') === target);
      assert.ok(found, item.type); assert.equal(found.aspects.length, item.edges.length);
      if (item.apex) assert.equal(found.apex?.id, item.apex);
      const incomplete = natalEvidence(points, aspects.slice(1));
      assert.ok(!incomplete.patterns.some((pattern) => pattern.type === item.type && pattern.members.map((member) => member.id).sort().join(',') === target), item.type);
    }
  });

  test('元素、模式、逆行只统计十大星体，同座同宫星群不伪称合相', () => {
    const { points, aspects } = fixture([0, 12, 29], []);
    points[0].house = points[1].house = points[2].house = 5;
    const result = natalEvidence([...points, { id: 'ceres', name: '谷神星', longitude: 0, sign: '白羊', signIndex: 0, house: 5, retrograde: true }], aspects);
    assert.equal(result.distributions.elements.reduce((sum, item) => sum + item.members.length, 0), 10);
    assert.equal(result.distributions.modalities.reduce((sum, item) => sum + item.members.length, 0), 10);
    assert.deepEqual(result.distributions.retrograde.map((point) => point.id), ['mercury']);
    const signGroup = result.patterns.find((pattern) => pattern.type === 'stellium_sign' && pattern.sign === '白羊')!;
    const houseGroup = result.patterns.find((pattern) => pattern.type === 'stellium_house' && pattern.house === 5)!;
    assert.ok(signGroup); assert.ok(houseGroup); assert.deepEqual(signGroup.aspects, []); assert.deepEqual(houseGroup.aspects, []);
    assert.equal(signGroup.maxOrb, null); assert.equal(houseGroup.maxOrb, null);
    assert.ok(!signGroup.members.some((item) => item.id === 'ceres'));
    assert.throws(() => natalEvidence(points.slice(0, 9), aspects), /不完整/);
  });

  test('真实盘格局证据均可回溯本命相位，追问重算并拒绝篡改', async () => {
    for (const year of [1900, 1950, 1990, 2024, 2050, 2100]) {
      const result = await calculate('astrolabe', { question: '解读格局', birth: { year, month: 5, day: 15, hour: 14, minute: 30, latitude: 39.9, longitude: 116.4, timezone: 8 } });
      assert.equal(result.data.distributions.elements.reduce((sum, item) => sum + item.members.length, 0), 10);
      for (const pattern of result.data.patterns) for (const edge of pattern.aspects) assert.ok(result.data.aspects.some((a) => a.first === edge.first && a.second === edge.second && a.type === edge.type));
      assert.match(result.prompt.text, /十大星体分布/); assert.match(result.prompt.text, /十大星体格局/);
      if (result.data.patterns.some((pattern) => pattern.type.startsWith('stellium'))) assert.match(result.prompt.text, /不要求各星体形成合相/);
      const saved = JSON.parse(JSON.stringify(result));
      assert.match((await reprompt({ method: 'astrolabe', result: saved, question: '再看一次' })).prompt.text, /再看一次/);
      saved.data.distributions.elements[0].members.push({ id: 'fake', name: '伪造' });
      await assert.rejects(() => reprompt({ method: 'astrolabe', result: saved, question: '追问' }), /不一致/);
    }
  });

  test('黄道与地平重合时西洋星盘与印占整宫盘均拒绝不唯一的上升点', async () => {
    for (const [latitude, longitude] of [[66.56159081410838, 169.84873659211394], [-66.56159081410838, -10.151263407886063]]) {
      const birth = { year: 2024, month: 1, day: 1, hour: 0, minute: 0, timezone: 0, latitude, longitude };
      const input = { birth, options: { houseSystem: 'whole_sign' as const }, question: '黄道地平重合' };
      await assert.rejects(() => calculate('astrolabe', input), /黄道与地平重合/);
      await assert.rejects(() => calculate('vedic', { birth, question: input.question }), /黄道与地平重合/);
      const { data } = await calculate('astrolabe', { ...input, birth: { ...birth, longitude: longitude - 1e-8 } });
      assert.equal(data.houses.length, 12);
    }
  });

  test('西洋星盘的星历与外部数据盘在水星停顺附近采用短差分', () => {
    const jd = timestampToJulianDay(Date.parse('2024-01-02T03:08:08Z'));
    for (const engine of [embeddedEphemeris, new Engine(embeddedData)]) {
      const { bodies } = westernChartAt(engine, jd, 0, 0, { houseSystem: 'whole_sign', aspects: {} });
      assert.equal(bodies.mercury.retrograde, false);
      assert.ok(Math.abs(bodies.mercury.speed - 0.00005869) < 1e-7);
    }
  });

  describe('astrolabe house systems', () => {
    const birth = {
      year: 1990,
      month: 5,
      day: 15,
      hour: 14,
      minute: 30,
      latitude: 39.9,
      longitude: 116.4,
      timezone: 8,
    };

    test('西洋星盘支持 koch、regiomontanus、alcabitius 等 12 种宫位制及追问', async () => {
      for (const houseSystem of ['koch', 'regiomontanus', 'alcabitius'] as const) {
        const result = await calculate('astrolabe', {
          question: '宫位制对比',
          birth,
          options: { houseSystem },
        });
        assert.equal(result.data.basis.houseSystem, houseSystem);
        assert.match(result.prompt.text, new RegExp(`${formatAstroHouseSystem(houseSystem)}宫位制`));
        const followed = await reprompt({
          method: 'astrolabe',
          result: JSON.parse(JSON.stringify(result)),
          question: '继续看事业',
        });
        assert.match(followed.prompt.text, new RegExp(`${formatAstroHouseSystem(houseSystem)}宫位制`));
      }
    });
  });
});

describe("astrolabe flow", () => {
  const birth = { year: 1990, month: 5, day: 15, hour: 14, minute: 30, latitude: 39.9, longitude: 116.4, timezone: 8 };
  const input = { birth, question: '今年如何？', flow: { reference: { kind: 'day', year: 2025, month: 5, day: 15 } } } as const;

  test('四种推运进入提示词，太阳返照与本命太阳黄经一致', async () => {
    const result = await calculate('astrolabe', input), flow = result.data.flow!;
    assert.equal(flow.reference.utcDateTime, '2025-05-15T04:00:00.000Z');
    assert.ok(flow.transit);
    assert.equal(flow.secondary!.status, 'calculated');
    assert.equal(flow.solarArc!.status, 'calculated');
    assert.equal(flow.solarReturn!.status, 'calculated');
    if (flow.solarReturn!.status !== 'calculated') throw new Error('返照不可用');
    const natalSun = result.data.points.find((point) => point.id === 'sun')!.longitude;
    for (const chart of flow.solarReturn.charts) {
      const returnSun = chart.points.find((point) => point.id === 'sun')!.longitude;
      assert.ok(Math.abs(((returnSun - natalSun + 540) % 360) - 180) < 0.00001);
    }
    assert.ok(Date.parse(flow.solarReturn.previousUtcDateTime!) <= Date.parse(flow.reference.utcDateTime));
    assert.ok(Date.parse(flow.solarReturn.nextUtcDateTime!) > Date.parse(flow.reference.utcDateTime));
    for (const name of ['行运快照', '太阳返照', '次限', '太阳弧']) assert.ok(result.prompt.text.includes(name), name);
  });

  test('年、月、日与明确瞬时的时区、边界和技术选择', async () => {
    const zoneBirth = { ...birth, timezone: undefined, timeZoneId: 'America/New_York' };
    const year = await calculate('astrolabe', { birth: zoneBirth, question: '问题', flow: { reference: { kind: 'year', year: 2025 }, techniques: ['transit'] } });
    const month = await calculate('astrolabe', { birth: zoneBirth, question: '问题', flow: { reference: { kind: 'month', year: 2025, month: 1 }, techniques: ['transit'] } });
    assert.equal(year.data.flow!.reference.utcDateTime, '2025-07-01T16:00:00.000Z');
    assert.equal(month.data.flow!.reference.utcDateTime, '2025-01-15T17:00:00.000Z');
    assert.equal(year.data.flow!.solarReturn, null); assert.equal(year.data.flow!.secondary, null);
    const exact = await calculate('astrolabe', { birth, question: '问题', flow: { reference: { kind: 'instant', at: '2025-01-15T12:34:56+08:00' }, techniques: ['secondary', 'solar-arc'] } });
    assert.equal(exact.data.flow!.reference.utcDateTime, '2025-01-15T04:34:56.000Z'); assert.equal(exact.data.flow!.transit, null);
    const earlier = await calculate('astrolabe', { birth, question: '问题', flow: { reference: { kind: 'year', year: 1980 } } });
    assert.ok(earlier.data.flow!.transit); assert.equal(earlier.data.flow!.secondary!.status, 'not-applicable'); assert.equal(earlier.data.flow!.solarReturn!.status, 'not-applicable');
    await assert.rejects(() => calculate('astrolabe', { birth, question: '问题', flow: { reference: { kind: 'day', year: 2025, month: 2, day: 30 } } }));
    await assert.rejects(() => calculate('astrolabe', { birth, question: '问题', flow: { reference: { kind: 'instant', at: '2200-01-01T00:00:00Z' } } }));
    await assert.rejects(() => calculate('astrolabe', { birth, question: '问题', flow: { reference: { kind: 'year', year: 2025 }, techniques: ['transit', 'transit'] } }));
  });

  test('推运保存追问和结果校验，以及 Worker HTTP/MCP 调用', async () => {
    const result = await calculate('astrolabe', input);
    const saved = JSON.parse(JSON.stringify(result));
    const next = await reprompt({ method: 'astrolabe', result: saved, question: '继续问', prompt: { schools: ['timing'] } });
    assert.match(next.prompt.text, /继续问/); assert.match(next.prompt.text, /推运参考/); assert.match(next.prompt.text, /行运快照/);
    saved.data.flow.solarArc.arcDegrees += 1; await assert.rejects(() => reprompt({ method: 'astrolabe', result: saved, question: '追问' }), /不一致/);
    const env = { ASSETS: { fetch: async () => new Response('asset') }, ENABLED_METHODS: 'astrolabe' };
    const send = (path: string, body: unknown) => worker.fetch(new Request(`https://local${path}`, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify(body) }), env);
    const http = await send('/api/calculate', { method: 'astrolabe', input }); assert.equal(http.status, 200);
    const mcp = await send('/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'astrolabe', arguments: input } }); assert.equal(mcp.status, 200);
    const response: any = await mcp.json(); assert.equal(response.result.structuredContent.data.flow.reference.utcDateTime, '2025-05-15T04:00:00.000Z');
  });

  test('高阶推运技法：小限法（Profection）、黄道释放（ZR）与星图地理（ACG）', async () => {
    const advanced = await calculate('astrolabe', {
      birth,
      question: '高阶流年与地理方位如何？',
      flow: {
        reference: { kind: 'day', year: 2025, month: 6, day: 15 },
        techniques: ['profection', 'zodiacal-releasing', 'astrocartography'],
      },
    });
    const flow = advanced.data.flow!;
    assert.equal(flow.profection?.status, 'calculated');
    assert.equal(flow.profection?.ageYears, 35);
    assert.equal(flow.profection?.annual.house, 12); // 35 % 12 + 1 = 12
    assert.equal(flow.zodiacalReleasing?.status, 'calculated');
    assert.ok(flow.zodiacalReleasing?.spirit.activeLevels.length);
    assert.ok(flow.zodiacalReleasing?.fortune.activeLevels.length);
    assert.equal(flow.astrocartography?.status, 'calculated');
    assert.equal(flow.astrocartography?.bodyLines.length, 10);
    assert.ok(Array.isArray(flow.astrocartography?.cityHits));
    assert.match(advanced.prompt.text, /【年月小限（Profections）】/);
    assert.match(advanced.prompt.text, /【黄道释放（Zodiacal Releasing）】/);
    assert.match(advanced.prompt.text, /【星图地理（Astrocartography）】/);
  });

  test('星图地理直接计算狭窄纬度带的端点和中点', () => {
    const [line] = calculateAstrocartographySummary(2451545, { bodies: ['sun'], latBand: [21, 24] }).bodyLines;
    assert.deepEqual(line.ascBandLonRange, { minLon: -79.79, maxLon: -78.27, sampleMidLon: -79.04, crossesAntimeridian: false });
    assert.deepEqual(line.dscBandLonRange, { minLon: 79.91, maxLon: 81.43, sampleMidLon: 80.68, crossesAntimeridian: false });
    const [single] = calculateAstrocartographySummary(2451545, { bodies: ['sun'], latBand: [22.5, 22.5] }).bodyLines;
    assert.deepEqual(single.ascBandLonRange, { minLon: -79.04, maxLon: -79.04, sampleMidLon: -79.04, crossesAntimeridian: false });
  });

  describe('astrolabe period', () => {
    const birth = { year: 1990, month: 5, day: 15, hour: 14, minute: 30, latitude: 39.9, longitude: 116.4, timezone: 8 };
    const input = { birth, question: '周期如何？', flow: { reference: { kind: 'month', year: 2025, month: 3 }, techniques: ['transit'], period: { start: '2025-02-28T16:00:00Z', end: '2025-03-31T16:00:00Z', bodies: ['jupiter', 'saturn', 'uranus', 'neptune', 'pluto', 'true_node', 'mars', 'venus', 'mercury', 'sun'] } } };
    async function pages(source: any, pageDays: number) {
      let cursor: string | undefined, events: any[] = [], last = Date.parse(source.flow.period.start), pageCount = 0;
      do {
        const result = await calculate('astrolabe', { ...source, flow: { ...source.flow, period: { ...source.flow.period, pageDays, ...(cursor ? { cursor } : {}) } } });
        const period = result.data.flow!.period!;
        assert.equal(Date.parse(period.page.start), last); assert.ok(Date.parse(period.page.end) > last); assert.ok(Date.parse(period.page.end) - last <= pageDays * 86_400_000);
        assert.ok(period.events.every((event) => event.utcTimestamp >= last && event.utcTimestamp < Date.parse(period.page.end)));
        events.push(...period.events); last = Date.parse(period.page.end); cursor = period.page.nextCursor ?? undefined; pageCount++;
      } while (cursor);
      assert.equal(last, Date.parse(source.flow.period.end));
      return { events, pageCount };
    }
    const eventKey = (x: any) => [x.kind, x.moving, x.target, x.aspect, x.direction, x.sign, x.house, x.phase, x.eclipse].join(':');

    test('单盘周期提示词可选择摘要或完整事件', async () => {
      const result = await calculate('astrolabe', { ...input, flow: { ...input.flow, period: { ...input.flow.period, bodies: undefined } }, prompt: { eventDetail: 'summary' } });
      const count = result.data.flow!.period!.events.length;
      assert.ok(count > 20); assert.match(result.prompt.text, new RegExp(`共 ${count} 项，列出 20 项`));
      const full = await reprompt({ method: 'astrolabe', result, question: '继续问', prompt: { eventDetail: 'full' } });
      assert.match(full.prompt.text, new RegExp(`共 ${count} 项，列出 ${count} 项`));
    });

    test('周期分页完整覆盖且不同分页大小不重复、不漏事件', async () => {
      const source = { ...input, flow: { ...input.flow, period: { start: '2025-03-01T00:00:00Z', end: '2025-03-15T00:00:00Z' } } };
      const one = await pages(source, 1), seven = await pages(source, 7);
      assert.equal(one.pageCount, 14); assert.equal(seven.pageCount, 2); assert.equal(one.events.length, seven.events.length);
      for (const event of one.events) assert.equal(seven.events.filter((other) => eventKey(event) === eventKey(other) && Math.abs(event.utcTimestamp - other.utcTimestamp) < 1000).length, 1, eventKey(event));
      assert.ok(one.events.some((event) => event.kind === 'station')); assert.ok(one.events.some((event) => event.kind === 'moon_phase'));
    });

    test('事件恰落分页边界时只归入后一页', async () => {
      const sample = await calculate('astrolabe', { ...input, flow: { ...input.flow, period: { start: '2025-03-01T00:00:00Z', end: '2025-03-08T00:00:00Z' } } });
      const target = sample.data.flow!.period!.events.find((event) => event.kind === 'transit_aspect')!;
      const start = new Date(target.utcTimestamp - 7 * 86_400_000).toISOString(), end = new Date(target.utcTimestamp + 7 * 86_400_000).toISOString();
      const source = { ...input, flow: { ...input.flow, period: { start, end, pageDays: 7 } } };
      const first = await calculate('astrolabe', source), page1 = first.data.flow!.period!;
      const second = await calculate('astrolabe', { ...source, flow: { ...source.flow, period: { ...source.flow.period, cursor: page1.page.nextCursor! } } });
      const page2 = second.data.flow!.period!;
      assert.equal(page1.events.filter((event) => eventKey(event) === eventKey(target) && Math.abs(event.utcTimestamp - target.utcTimestamp) <= 1000).length, 0);
      assert.equal(page2.events.filter((event) => eventKey(event) === eventKey(target) && event.utcTimestamp === target.utcTimestamp).length, 1);
    });

    test('停逆前后越过同一位置两次时保留两次相位与落宫', () => {
      const cusp = 177.5121;
      const natal = { basis: { julianDay: 2_440_587.5, utcDateTime: '1970-01-01T00:00:00.000Z', houseSystem: 'placidus' as const },
        points: [{ id: 'sun', name: '太阳', longitude: cusp }, { id: 'moon', name: '月亮', longitude: 20 }],
        derived: [], angles: [{ id: 'asc', name: '上升', longitude: 40 }],
        houses: Array.from({ length: 12 }, (_, index) => ({ house: index + 1, longitude: (cusp + index * 30) % 360 })) };
      const result = scanAstrolabePeriod({ start: '2028-01-12T00:00:00Z', end: '2028-01-13T00:00:00Z', bodies: ['jupiter'], kinds: ['transit_aspect', 'house_ingress', 'station'] }, { ...birth, timezone: 0 }, natal);
      const conjunctions = result.events.filter((event) => event.kind === 'transit_aspect' && event.target === 'sun' && event.aspect === 'conjunction');
      const houses = result.events.filter((event) => event.kind === 'house_ingress');
      const stations = result.events.filter((event) => event.kind === 'station');
      assert.equal(conjunctions.length, 2); assert.deepEqual(houses.map((event) => event.house), [1, 12]); assert.equal(stations.length, 1);
      assert.ok(Math.abs(stations[0].utcTimestamp - Date.parse('2028-01-12T08:53:41Z')) < 2 * 60_000);
      assert.ok(conjunctions[0].utcTimestamp < stations[0].utcTimestamp && stations[0].utcTimestamp < conjunctions[1].utcTimestamp);
    });

    test('夏令时、事件筛选、游标和非法范围处理', async () => {
      const ny = { ...birth, timezone: undefined, timeZoneId: 'America/New_York', latitude: 40.7, longitude: -74 };
      const period = { start: '2025-03-09T00:00:00Z', end: '2025-03-10T00:00:00Z', bodies: ['moon'], kinds: ['transit_aspect', 'house_ingress', 'sign_ingress'] };
      const result = await calculate('astrolabe', { birth: ny, question: '问题', flow: { reference: { kind: 'year', year: 2025 }, techniques: ['transit'], period } });
      const events = result.data.flow!.period!.events;
      assert.ok(events.some((event) => event.timezone === -5)); assert.ok(events.some((event) => event.timezone === -4));
      assert.ok(events.every((event) => event.moving === 'moon' && period.kinds.includes(event.kind)));
      assert.match(result.prompt.text, /周期事件/); assert.match(result.prompt.text, /本次范围已扫描完毕/);
      const bad = (value: any) => calculate('astrolabe', { ...input, flow: { ...input.flow, period: value } });
      await assert.rejects(() => bad({ ...period, end: period.start }));
      await assert.rejects(() => bad({ ...period, start: '2023-01-01T00:00:00Z' }));
      await assert.rejects(() => bad({ ...period, pageDays: 8 }));
      await assert.rejects(() => bad({ ...input.flow.period, cursor: '2025-03-02T16:00:00Z' }));
      await assert.rejects(() => bad({ ...period, kinds: ['station', 'station'] }));
    });

    test('周期结果保存追问、篡改拒绝及 HTTP/MCP', async () => {
      const source = { ...input, flow: { ...input.flow, period: { ...input.flow.period, end: '2025-03-05T16:00:00Z' } } };
      const result = await calculate('astrolabe', source), saved = JSON.parse(JSON.stringify(result));
      const next = await reprompt({ method: 'astrolabe', result: saved, question: '继续问' });
      assert.match(next.prompt.text, /继续问/); assert.match(next.prompt.text, /周期事件/);
      saved.data.flow.period.events[0].utcTimestamp += 5000;
      await assert.rejects(() => reprompt({ method: 'astrolabe', result: saved, question: '追问' }), /不一致/);
      const env = { ASSETS: { fetch: async () => new Response('asset') }, ENABLED_METHODS: 'astrolabe' };
      const send = (path: string, body: unknown) => worker.fetch(new Request(`https://local${path}`, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify(body) }), env);
      const http = await send('/api/calculate', { method: 'astrolabe', input: source }); assert.equal(http.status, 200);
      const mcp = await send('/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'astrolabe', arguments: source } }); assert.equal(mcp.status, 200);
      const json: any = await mcp.json(); assert.ok(json.result.structuredContent.data.flow.period.events.length > 0);
    });
  });

  describe('astrolabe return location', () => {
    const birth = { year: 1990, month: 5, day: 15, hour: 14, minute: 30, latitude: 39.9, longitude: 116.4, timezone: 8 };
    const flow = { reference: { kind: 'year', year: 2025 }, techniques: ['solar-return'], solarReturnLocation: { latitude: 40.7128, longitude: -74.006 } };
    const input = { birth, question: '返照盘如何？', flow };
    const calculated = (result: any) => {
      const value = result.data.flow.solarReturn;
      assert.equal(value.status, 'calculated');
      return value;
    };

    test('太阳返照在公布的毫秒时刻从下一次切换为上一次', async () => {
      const natal = { year: 2000, month: 1, day: 1, hour: 12, minute: 0, latitude: 0, longitude: 0, timezone: 0 };
      const at = async (reference: string) => calculated({ data: await calculateAstrolabeIndependentData({
        birth: natal, flow: { techniques: ['solar-return'], reference: { kind: 'instant', at: reference } },
      }) });
      const first = await at('2023-12-30T00:00:00Z');
      const boundary = first.nextUtcDateTime;
      assert.equal(boundary, '2024-01-01T07:46:13.326Z');
      const justBefore = await at(new Date(Date.parse(boundary) - 1).toISOString());
      assert.equal(justBefore.nextUtcDateTime, boundary);
      const exact = await at(boundary);
      assert.equal(exact.previousUtcDateTime, boundary);
      assert.equal(exact.charts[0].utcDateTime, boundary);
      assert.ok(Date.parse(exact.nextUtcDateTime) > Date.parse(boundary));
    });

    test('返照地点只改变返照盘的地点相关部分，保存追问沿用该地点', async () => {
      const natalLocation = await calculate('astrolabe', { ...input, flow: { ...flow, solarReturnLocation: undefined } });
      const relocated = await calculate('astrolabe', input);
      const home = calculated(natalLocation), away = calculated(relocated);
      assert.deepEqual(home.location, { latitude: birth.latitude, longitude: birth.longitude, meaning: '出生地' });
      assert.deepEqual(away.location, { ...flow.solarReturnLocation, meaning: '指定地点' });
      assert.deepEqual(away.charts.map((chart: any) => chart.utcDateTime), home.charts.map((chart: any) => chart.utcDateTime));
      assert.deepEqual(relocated.data.points, natalLocation.data.points);
      for (let i = 0; i < home.charts.length; i++) {
        const a = home.charts[i], b = away.charts[i];
        assert.deepEqual(a.points.map((p: any) => [p.id, p.longitude]), b.points.map((p: any) => [p.id, p.longitude]));
        assert.notEqual(a.angles[0].longitude, b.angles[0].longitude);
        assert.notDeepEqual(a.houses, b.houses);
      }
      assert.match(relocated.prompt.text, /地点为指定地点（纬度40\.7128°，经度-74\.006°）/);
      assert.match(relocated.prompt.text, /参考时点仍按出生地时区定位/);
      const saved = JSON.parse(JSON.stringify(relocated));
      const follow = await reprompt({ method: 'astrolabe', result: saved, question: '接下来如何？' });
      assert.match(follow.prompt.text, /指定地点（纬度40\.7128°，经度-74\.006°）/);
      saved.data.flow.solarReturn.location.latitude += 1;
      await assert.rejects(() => reprompt({ method: 'astrolabe', result: saved, question: '接下来如何？' }), /不一致/);
    });

    test('范围候选、HTTP 与 MCP 都采用所选返照地点，错误选项不会被忽略', async () => {
      const range = { start: '1990-05-15T14:30:00+08:00', end: '1990-05-15T14:30:02+08:00', pageSize: 2 };
      const result = await calculate('astrolabe-range', { ...input, range });
      for (const branch of result.data.branches) {
        assert.deepEqual(calculated({ data: branch.first }).location, { ...flow.solarReturnLocation, meaning: '指定地点' });
        assert.deepEqual(calculated({ data: branch.last }).location, { ...flow.solarReturnLocation, meaning: '指定地点' });
      }
      const follow = await reprompt({ method: 'astrolabe-range', result, question: '范围继续问' });
      assert.match(follow.prompt.text, /指定地点/);
      await assert.rejects(() => calculate('astrolabe', { ...input, flow: { ...flow, techniques: ['transit'] } }), /返照地点仅适用/);
      await assert.rejects(() => calculate('astrolabe', { ...input, flow: { ...flow, solarReturnLocation: { latitude: 91, longitude: 0 } } }));
      const env = { ASSETS: { fetch: async () => new Response('asset') }, ENABLED_METHODS: 'astrolabe' };
      const send = (path: string, body: unknown) => worker.fetch(new Request(`https://local${path}`, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify(body) }), env);
      const http = await send('/api/calculate', { method: 'astrolabe', input });
      assert.equal(http.status, 200);
      assert.deepEqual(calculated(await http.json()).location, { ...flow.solarReturnLocation, meaning: '指定地点' });
      const mcp = await send('/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'astrolabe', arguments: input } });
      assert.equal(mcp.status, 200);
      const json: any = await mcp.json();
      assert.deepEqual(calculated(json.result.structuredContent).location, { ...flow.solarReturnLocation, meaning: '指定地点' });
    });
  });

  function setGlobal(t: TestContext, name: string, value: unknown) {
    const before = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { configurable: true, value });
    t.after(() => {
      if (before) Object.defineProperty(globalThis, name, before);
      else Reflect.deleteProperty(globalThis, name);
    });
  }

  test('IndexedDB 成功读取后不复活旧版仅元数据镜像的已删除占卜记录', async (t) => {
    const deletedLegacyMirror = {
      id: 'deleted-legacy-id',
      method: 'tarot',
      question: '已从 IndexedDB 删除的旧镜像',
      inputJson: '{}',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    };
    const fallbackWithFullResult = {
      id: 'local-full-id',
      method: 'tarot',
      question: '尚未落库 IndexedDB 的本地记录',
      inputJson: '{}',
      fullResult: { method: 'tarot', data: { cards: [] } },
      createdAt: '2026-01-02T00:00:00.000Z',
      updatedAt: '2026-01-02T00:00:00.000Z',
    };

    const metadata = new Map<string, { id: string }>();
    const originals = new Map<string, { id: string; result?: unknown }>();
    const db = {
      objectStoreNames: { contains: () => true },
      transaction() {
        const tx = {
          oncomplete() {},
          onerror() {},
          onabort() {},
          objectStore(name: string) {
            assert.ok(name === HISTORY_META_STORE || name === HISTORY_RESULT_STORE);
            const store = (name === HISTORY_META_STORE ? metadata : originals) as Map<string, { id: string }>;
            const request = (result: unknown) => {
              const req = { result, onsuccess() {}, onerror() {} };
              queueMicrotask(() => req.onsuccess());
              return req;
            };
            return {
              getAll: () => request([...store.values()]),
              get: (id: string) => request(store.get(id)),
              put: (value: { id: string }) => { store.set(value.id, value); },
              delete: (id: string) => { store.delete(id); },
            };
          },
        };
        setImmediate(() => tx.oncomplete());
        return tx;
      },
    };
    setGlobal(t, 'indexedDB', {
      open() {
        const req = { result: db, onsuccess() {} };
        queueMicrotask(() => req.onsuccess());
        return req;
      },
    });
    const removedKeys: string[] = [];
    setGlobal(t, 'localStorage', {
      getItem: (key: string) => key === DIVINATION_RECORDS_STORAGE_KEY && !removedKeys.includes(key)
        ? JSON.stringify([deletedLegacyMirror, fallbackWithFullResult])
        : null,
      setItem() {},
      removeItem(key: string) { removedKeys.push(key); },
    });

    const loaded = await ensureDivinationHistoryReady();
    assert.deepEqual(loaded.map((item) => item.id), ['local-full-id']);
    assert.ok(removedKeys.includes(DIVINATION_RECORDS_STORAGE_KEY));
  });

  test('显式指定 flow.techniques 不含 firdaria 时不计算法达星限也不参与范围切分', async () => {
    const birth = { year: 1995, month: 3, day: 15, hour: 12, minute: 0, second: 0, latitude: 39.9, longitude: 116.4, timezone: 8 };
    const reference = { kind: 'day' as const, year: 2026, month: 6, day: 15 };

    const transitOnly = await calculate('astrolabe', {
      question: '仅看行运',
      birth,
      flow: { reference, techniques: ['transit'] },
    });
    const flowOnly = transitOnly.data.flow as Record<string, unknown>;
    assert.equal(Object.hasOwn(flowOnly, 'firdaria'), false);
    assert.equal(transitOnly.prompt.text.includes('【古典法达星限】'), false);

    const defaultTechs = await calculate('astrolabe', {
      question: '默认推运',
      birth,
      flow: { reference },
    });
    assert.ok((defaultTechs.data.flow as Record<string, unknown>).firdaria);
    assert.ok(defaultTechs.prompt.text.includes('【古典法达星限】'));

    const TROPICAL_YEAR_MS = 365.24219 * 86_400_000;
    const refIso = new Date(Date.UTC(1995, 2, 15, 4, 0, 0) + 10 * TROPICAL_YEAR_MS).toISOString();
    const rangeTransitOnly = await calculateAstrolabeRangeData({
      question: '法达边界仅选行运',
      birth,
      range: { start: '1995-03-15T04:00:00Z', end: '1995-03-15T04:00:02Z', pageSize: 2 },
      flow: { reference: { kind: 'instant', at: refIso }, techniques: ['transit'] },
    });
    assert.equal(rangeTransitOnly.branches.length, 1);
    assert.equal(Object.hasOwn(rangeTransitOnly.branches[0]!.first.flow ?? {}, 'firdaria'), false);

    const rangeWithFirdaria = await calculateAstrolabeRangeData({
      question: '法达边界包含法达',
      birth,
      range: { start: '1995-03-15T04:00:00Z', end: '1995-03-15T04:00:02Z', pageSize: 2 },
      flow: { reference: { kind: 'instant', at: refIso }, techniques: ['transit', 'firdaria' as unknown as 'transit'] },
    });
    assert.equal(rangeWithFirdaria.branches.length, 2);
  });
});

describe("astrolabe synastry", () => {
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
    const astroReprompt = await reprompt({ method: 'astrolabe-synastry', result: JSON.parse(JSON.stringify(sync)), question: '看2025年' });
    assert.match(astroReprompt.prompt.text, /【多年外行星行运同步（2025–2025）】/);
    assert.match(astroReprompt.prompt.text, /2025年/);
  });

  const NOW = '2026-09-20T06:00:00.000Z';
  const birth = { year: 1990, month: 5, day: 15, hour: 14, minute: 30, latitude: 39.9, longitude: 116.4, timezone: 8 };
  const person1 = { name: '甲君', gender: 'male' as const, year: 1990, month: 5, day: 15, hour: 14, minute: 30, latitude: 39.9, longitude: 116.4, timezone: 8 };
  const person2 = { name: '乙君', gender: 'female' as const, year: 1992, month: 8, day: 12, hour: 9, minute: 0, latitude: 31.2, longitude: 121.5, timezone: 8 };
  const childPerson = { name: '小宝', gender: 'male' as const, year: 2018, month: 4, day: 10, hour: 10, minute: 0, latitude: 39.9, longitude: 116.4, timezone: 8 };

  const FORBIDDEN_EASTERN_RE = /八字|紫微|奇门|六爻|用神|化禄|化忌|神煞/;
  const FORBIDDEN_ROMANCE_RE = /婚恋|伴侣|夫妻|恋爱|暧昧|性吸引|配偶|婚姻|桃花|复合|情侣|浪漫|爱慕/;

  test('单盘通用/空问题零开销零输出，未成年人婚恋主题触发护栏', async () => {
    const generic = await calculate('astrolabe', { question: '请帮我整体看下这个本命盘的特点', birth });
    assert.equal(buildAstrolabeTopicFocusBlock(generic.data, ''), '');
    assert.equal(buildAstrolabeTopicFocusBlock(generic.data, '整体看看'), '');
    assert.equal(buildAstrolabeTopicFocusBlock(generic.data, '整体看看', { topic: 'life' }), '');
    assert.equal(buildAstrolabeTopicFocusBlock(generic.data, '自由聊聊', { topic: 'chat' }), '');
    assert.doesNotMatch(generic.prompt.text, /【星盘占事专轴·/);

    const minorRes = await calculate('astrolabe', {
      question: '他以后感情桃花和婚姻怎么样？',
      birth: { ...birth, year: 2015 },
      flow: { reference: { kind: 'instant', at: NOW }, techniques: ['profection'] },
    });
    assert.doesNotMatch(minorRes.prompt.text, /【星盘占事专轴·感情婚恋】/);
    const minorBlock = buildAstrolabeTopicFocusBlock(minorRes.data, '感情婚恋', { topic: 'relationship' }, { referenceTime: NOW });
    assert.doesNotMatch(minorBlock, FORBIDDEN_ROMANCE_RE);
    assert.doesNotMatch(minorBlock, /婚姻点/);
  });

  test('单盘事业、感情和健康使用对应宫位并支持切换主题追问', async () => {
    const cases: Array<{ q: string; title: string; houseRe: RegExp; extraRe?: RegExp }> = [
      { q: '今年跳槽升职的事业发展机会怎么样？', title: '事业发展', houseRe: /第10宫[\s\S]*第6宫[\s\S]*天顶/ },
      { q: '目前单身，下半年感情婚恋正缘怎么样？', title: '感情婚恋', houseRe: /第7宫[\s\S]*第5宫[\s\S]*第8宫[\s\S]*婚姻点/ },
      { q: '最近失眠体检，需要注意什么健康养护问题？', title: '身心健康', houseRe: /第6宫[\s\S]*第1宫[\s\S]*第12宫/, extraRe: /不作医疗诊断/ },
    ];

    const base = await calculate('astrolabe', { question: '整体看看', birth });
    for (const item of cases) {
      const block = buildAstrolabeTopicFocusBlock(base.data, item.q);
      assert.ok(block.startsWith(`【星盘占事专轴·${item.title}】`), `缺少标题 ${item.title}: ${block}`);
      const lines = block.split('\n');
      assert.ok(lines.length >= 3 && lines.length <= 4, `行数应紧凑: ${lines.length}`);
      assert.match(block, item.houseRe, `${item.title} 宫位/征象未匹配`);
      if (item.extraRe) assert.match(block, item.extraRe);
      assert.doesNotMatch(block, FORBIDDEN_EASTERN_RE);
    }

    const flowRes = await calculate('astrolabe', {
      question: '2026年底事业升职和晋升节奏如何？',
      birth,
      flow: { reference: { kind: 'instant', at: NOW }, techniques: ['transit', 'profection', 'solar-return', 'firdaria'] },
    });
    assert.match(flowRes.prompt.text, /【星盘占事专轴·事业发展】[\s\S]*推运联动：年小限第\d+宫/);
    assert.ok(flowRes.prompt.text.indexOf('【相位格局与能量制衡关系】') < flowRes.prompt.text.indexOf('【星盘占事专轴·事业发展】'));

    const saved = JSON.parse(JSON.stringify(base));
    const reprompted = await reprompt({ method: 'astrolabe', result: saved, question: '今年投资财运和存款如何？' });
    assert.match(reprompted.prompt.text, /【星盘占事专轴·财富资源】/);
    assert.ok(reprompted.prompt.text.includes(buildAstrolabeTopicFocusBlock(base.data, '今年投资财运和存款如何？')));
  });

  test('双人合盘区分婚姻、亲子与合作，跳过泛问和否定关系', async () => {
    const genericSyn = await calculate('astrolabe-synastry', {
      question: '双方怎样相处？',
      person1,
      person2,
    });
    assert.equal(buildAstrolabeSynastryTopicBlock(genericSyn.data, 'general', '双方怎样相处？'), '');
    assert.equal(buildAstrolabeSynastryTopicBlock(genericSyn.data, 'general', '不看婚恋，只看双方整体互动'), '');
    assert.doesNotMatch(genericSyn.prompt.text, /【星盘关系专轴·/);
    assert.equal(resolveAstrolabeSynastryRelationship('general', '不看婚恋，随便看看'), 'general');

    const directSpecs: Array<[string, string, RegExp]> = [
      ['marriage', '婚姻伴侣', /专轴宫位\[7\/5\/8\/4宫\][\s\S]*专轴相位\(金火日月土\)[\s\S]*组合盘\[太阳\d+宫/],
      ['children', '亲子育儿', /专轴宫位\[5\/4\/3\/6宫\][\s\S]*专轴相位\(水木月日土\)/],
      ['career', '事业合伙', /专轴宫位\[10\/6\/2\/11宫\][\s\S]*专轴相位\(土水木日\)[\s\S]*权责与利益分工/],
    ];

    for (const [rel, title, bodyRe] of directSpecs) {
      const block = buildAstrolabeSynastryTopicBlock(genericSyn.data, rel, '请结合关系特点分析');
      assert.ok(block.startsWith(`【星盘关系专轴·${title}】`), `缺少标题 ${title}`);
      assert.match(block, bodyRe, `${rel} 正文未匹配`);
      assert.doesNotMatch(block, FORBIDDEN_EASTERN_RE);
      if (rel === 'career' || rel === 'children') {
        assert.doesNotMatch(block, FORBIDDEN_ROMANCE_RE, `${rel} 禁止出现婚恋/暧昧措辞`);
      }
    }

    // 显式问句端到端识别 + children 严格过滤 + reprompt 一致
    const questionCases: Array<{ q: string; title: string; p2?: typeof person2 }> = [
      { q: '我们合婚结婚适不适合长久？', title: '婚姻伴侣' },
      { q: '我和孩子亲子育儿怎么沟通教育？', title: '亲子育儿', p2: childPerson },
      { q: '我们准备合伙创业，股权和利益怎么分工？', title: '事业合伙' },
    ];

    for (const item of questionCases) {
      const res = await calculate('astrolabe-synastry', {
        question: item.q,
        person1,
        person2: item.p2 ?? person2,
        referenceTime: NOW,
      });
      assert.match(res.prompt.text, new RegExp(`【星盘关系专轴·${item.title}】`), `问句未命中 ${item.title}: ${item.q}`);
      assert.ok(
        res.prompt.text.indexOf('【相位格局与能量制衡关系】') < res.prompt.text.indexOf(`【星盘关系专轴·${item.title}】`),
        '合盘专轴须位于【相位格局与能量制衡关系】之后',
      );
      if (item.title === '亲子育儿' || item.title === '事业合伙') {
        const block = buildAstrolabeSynastryTopicBlock(res.data, undefined, item.q);
        assert.doesNotMatch(block, FORBIDDEN_ROMANCE_RE);
      }
    }

    const savedSyn = JSON.parse(JSON.stringify(genericSyn));
    const repromptSyn = await reprompt({ method: 'astrolabe-synastry', result: savedSyn, question: '合伙创业权责分工怎么样？' });
    assert.match(repromptSyn.prompt.text, /【星盘关系专轴·事业合伙】/);
  });
});
