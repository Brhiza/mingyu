import assert from 'node:assert/strict';
import test from 'node:test';
import { calculate, reprompt } from '../../src/core';
import worker from '../../src/worker';
import { calculateHoraryData, CLASSICAL_PLANETS } from '../../src/systems/horary';

test('古典卜卦占星：Regiomontanus 宫位、古典七星尊贵表与多时刻审盘警示扫描', () => {
  const base = calculateHoraryData({
    divinationTime: '2026-06-15T04:00:00Z',
    horary: {
      latitude: 39.9042,
      longitude: 116.4074,
      quesitedHouse: 7,
      houseSystem: 'regiomontanus',
    },
  });

  assert.equal(base.cusps.length, 12);
  assert.deepEqual(Object.keys(base.planets), [...CLASSICAL_PLANETS]);
  assert.equal(base.houseSystem, 'regiomontanus');
  assert.ok(base.planetaryHour);

  // 扫 2026-10 月连续时辰样本，确认能稳定命中上升过早/过晚、月亮空亡、燃烧之路等审盘机制
  const seenCodes = new Set<string>();
  let sawMutual = false;
  let sawLightTransfer = false;
  const startMs = Date.parse('2026-10-12T00:00:00Z');
  for (let h = 0; h < 120; h++) {
    const iso = new Date(startMs + h * 43 * 60_000).toISOString();
    const chart = calculateHoraryData({
      divinationTime: iso,
      horary: { latitude: 39.9042, longitude: 116.4074, quesitedHouse: 7, houseSystem: 'regiomontanus' },
    });
    for (const s of chart.strictures) seenCodes.add(s.code);
    if (chart.mutualReceptions.length > 0) sawMutual = true;
    if (chart.lightTransfers.length > 0) sawLightTransfer = true;
  }

  assert.ok(seenCodes.has('asc_early'), `应扫到 asc_early，实际命中：${[...seenCodes].join(', ')}`);
  assert.ok(seenCodes.has('asc_late'), `应扫到 asc_late，实际命中：${[...seenCodes].join(', ')}`);
  assert.ok(seenCodes.has('moon_voc'), `应扫到 moon_voc，实际命中：${[...seenCodes].join(', ')}`);
  assert.ok(seenCodes.has('via_combusta_moon'), `应扫到 via_combusta_moon，实际命中：${[...seenCodes].join(', ')}`);
  assert.ok(sawMutual || sawLightTransfer, '样本中应检出互容或光线传递机制');
});

test('古典卜卦占星：典籍开关、流派切换、reprompt 防篡改与 Worker HTTP/MCP', async () => {
  const input = {
    question: '这笔商务合作能否顺利签约？',
    divinationTime: '2026-06-15T04:00:00Z',
    horary: {
      latitude: 39.9042,
      longitude: 116.4074,
      quesitedHouse: 7,
      houseSystem: 'regiomontanus' as const,
    },
    prompt: { schools: ['lilly' as const], includeClassics: false },
  };
  const res = await calculate('horary', input);
  assert.match(res.prompt.text, /【古典卜卦占星（William Lilly 体系）】/);
  assert.doesNotMatch(res.prompt.text, /【典籍片段】/);

  const saved = JSON.parse(JSON.stringify(res));
  const withClassics = await reprompt({
    method: 'horary',
    result: saved,
    question: '再补充现代实务阻碍排查',
    prompt: { schools: ['modern-horary'], includeClassics: true },
  });
  assert.match(withClassics.prompt.text, /现代实务卜卦派/);
  assert.match(withClassics.prompt.text, /【典籍片段】/);
  assert.match(withClassics.prompt.text, /基督教占星学/);

  saved.data.planets.moon.house = 12;
  await assert.rejects(() => reprompt({ method: 'horary', result: saved, question: '追问' }), /不一致/);

  const env = { ASSETS: { fetch: async () => new Response('asset') }, ENABLED_METHODS: 'horary' };
  const send = (path: string, body: unknown) =>
    worker.fetch(
      new Request(`https://local${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
        body: JSON.stringify(body),
      }),
      env,
    );
  const http = await send('/api/calculate', { method: 'horary', input });
  assert.equal(http.status, 200);
  const mcp = await send('/mcp', {
    jsonrpc: '2.0',
    id: 1,
    method: 'tools/call',
    params: { name: 'horary', arguments: input },
  });
  assert.equal(mcp.status, 200);
});
