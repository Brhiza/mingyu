import assert from 'node:assert/strict';
import test from 'node:test';
import { calculate, reprompt } from '../src/core';
import worker from '../src/worker';

const birth = {
  year: 1990,
  month: 5,
  day: 15,
  hour: 14,
  minute: 30,
  latitude: 39.9042,
  longitude: 116.4074,
  timezone: 8,
  coordinateAccuracy: 'user-provided' as const,
};

test('印度占星：恒星黄道 D1/D9/D10、Rahu/Ketu 180° 对冲、九大运 120 年与格局计算', async () => {
  const result = await calculate('vedic', {
    birth,
    referenceTime: '2026-06-15T12:00:00Z',
    question: '事业格局与当前大运如何？',
    prompt: { schools: ['parashari', 'timing'], includeClassics: true },
  });

  const data = result.data;
  assert.equal(data.basis.ayanamsa, 'lahiri');
  assert.equal(data.basis.houseSystem, 'whole_sign');
  assert.equal(data.houses.length, 12);

  // Rahu 与 Ketu 恒差 180°
  const rahuLon = data.grahas.rahu.lon;
  const ketuLon = data.grahas.ketu.lon;
  const diff = Math.abs(Math.abs(ketuLon - rahuLon) - 180);
  assert.ok(diff < 0.01, `Rahu=${rahuLon}, Ketu=${ketuLon}`);

  // 所有 9 颗 Graha 都具备 D1/D9/D10 与 Nakshatra
  for (const key of ['sun', 'moon', 'mars', 'mercury', 'jupiter', 'venus', 'saturn', 'rahu', 'ketu'] as const) {
    const g = data.grahas[key];
    assert.ok(g.houseD1 >= 1 && g.houseD1 <= 12);
    assert.ok(g.d9House >= 1 && g.d9House <= 12);
    assert.ok(g.d10House >= 1 && g.d10House <= 12);
    assert.ok(g.nakshatra.index >= 0 && g.nakshatra.index < 27);
    assert.ok(g.nakshatra.pada >= 1 && g.nakshatra.pada <= 4);
  }

  // 120 年 Vimshottari 大运时间线：9 段且覆盖 120 年周期
  assert.equal(data.dashas.vimshottariTimeline.length, 9);
  const totalYears = data.dashas.vimshottariTimeline.reduce((sum, item) => sum + item.years, 0);
  assert.ok(totalYears >= 100 && totalYears <= 120.5, `totalYears=${totalYears}`);
  assert.ok(data.dashas.active);
  assert.ok(data.dashas.active.vimshottari.maha);
  assert.ok(data.dashas.active.vimshottari.antar);

  // Yogas 与 Graha Drishti 网络
  assert.ok(Array.isArray(data.yogas.verifiedList) && data.yogas.verifiedList.length > 0);
  assert.ok(Array.isArray(data.drishtiNetwork) && data.drishtiNetwork.length > 0);
  assert.match(result.prompt.text, /【印度占星（Jyotish）命盘】/);
  assert.match(result.prompt.text, /【Vimshottari 120年大运时间线】/);
  assert.match(result.prompt.text, /波罗奢罗/);
});

test('印度占星：切换岁差口径改变黄经、防篡改 reprompt、Worker HTTP 与 MCP 调用', async () => {
  const lahiri = await calculate('vedic', { birth, question: '岁差对照', options: { ayanamsa: 'lahiri' } });
  const raman = await calculate('vedic', { birth, question: '岁差对照', options: { ayanamsa: 'raman' } });
  assert.notEqual(lahiri.data.grahas.sun.lon, raman.data.grahas.sun.lon);
  assert.equal(raman.data.basis.ayanamsa, 'raman');

  const saved = JSON.parse(JSON.stringify(lahiri));
  const next = await reprompt({ method: 'vedic', result: saved, question: '感情大运如何？' });
  assert.match(next.prompt.text, /感情大运如何？/);

  saved.data.grahas.sun.lon += 1;
  await assert.rejects(() => reprompt({ method: 'vedic', result: saved, question: '追问' }), /不一致/);

  const env = { ASSETS: { fetch: async () => new Response('asset') }, ENABLED_METHODS: 'vedic' };
  const send = (path: string, body: unknown) =>
    worker.fetch(
      new Request(`https://local${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
        body: JSON.stringify(body),
      }),
      env,
    );
  const http = await send('/api/calculate', { method: 'vedic', input: { birth, question: '测试' } });
  assert.equal(http.status, 200);
  const mcp = await send('/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'vedic', arguments: { birth, question: '测试' } } });
  assert.equal(mcp.status, 200);
  const payload: any = await mcp.json();
  assert.equal(payload.result.structuredContent.data.basis.ayanamsa, 'lahiri');
});
