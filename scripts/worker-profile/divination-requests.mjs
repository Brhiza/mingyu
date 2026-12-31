import assert from 'node:assert/strict';
import { methodExamples } from '../method-examples.mjs';

export async function checkQimenLifetime(request) {
  const lifetimeInput = { ...methodExamples['qimen-lifetime'], currentTime: '2025-01-01T00:00:00Z' };
  const lifetimeHttp = await request('/api/calculate', { method: 'qimen-lifetime', input: lifetimeInput });
  const lifetimeMcp = await request('/mcp', { jsonrpc: '2.0', id: 12, method: 'tools/call', params: { name: 'qimen-lifetime', arguments: lifetimeInput } });
  assert.equal(lifetimeHttp.status, 200);
  assert.deepEqual(lifetimeMcp.json.result.structuredContent.data, lifetimeHttp.json.data);
  const alteredLifetime = structuredClone(lifetimeHttp.json); alteredLifetime.data.stages[1].title = '伪造';
  assert.equal((await request('/api/prompt', { method: 'qimen-lifetime', result: alteredLifetime, question: '追问' })).status, 400);
  const dynamicInput = { ...lifetimeInput, periodRange: { startDate: '2026-01-01', endDate: '2026-12-31' } };
  const dynamicHttp = await request('/api/calculate', { method: 'qimen-lifetime', input: dynamicInput });
  const dynamicMcp = await request('/mcp', { jsonrpc: '2.0', id: 13, method: 'tools/call', params: { name: 'qimen-lifetime', arguments: dynamicInput } });
  assert.equal(dynamicHttp.status, 200);
  assert.ok(dynamicHttp.json.data.dynamicFacts.some((fact) => fact.kind === 'daily'));
  assert.deepEqual(dynamicMcp.json.result.structuredContent.data, dynamicHttp.json.data);
  assert.equal((await request('/api/prompt', { method: 'qimen-lifetime', result: dynamicHttp.json, question: '追问' })).status, 200);
  const birthRangeInput = { question: '问题', currentTime: '2025-01-01T00:00:00Z', birth: { year: 2024, month: 2, day: 19, hour: 11, minute: 0, second: 0, timezone: 8 }, birthRange: { start: '2024-02-19T03:00:00Z', end: '2024-02-19T05:00:00Z', index: 4392 } };
  const birthRangeHttp = await request('/api/calculate', { method: 'qimen-lifetime', input: birthRangeInput });
  const birthRangeMcp = await request('/mcp', { jsonrpc: '2.0', id: 14, method: 'tools/call', params: { name: 'qimen-lifetime', arguments: birthRangeInput } });
  assert.equal(birthRangeHttp.status, 200);
  assert.equal(birthRangeHttp.json.data.birthRange.nextIndex, 4393);
  assert.equal(birthRangeHttp.json.data.baseChart.timeInfo.solarTerm, '雨水');
  assert.deepEqual(birthRangeMcp.json.result.structuredContent.data, birthRangeHttp.json.data);
  assert.equal((await request('/api/prompt', { method: 'qimen-lifetime', result: birthRangeHttp.json, question: '追问' })).status, 200);
}

export async function checkDivination(request) {
  const liurenInput = { ...methodExamples.liuren, currentTime: '2025-01-01T00:00:00Z' };
  const liurenHttp = await request('/api/calculate', { method: 'liuren', input: liurenInput });
  const liurenMcp = await request('/mcp', { jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'liuren', arguments: liurenInput } });
  assert.equal(liurenMcp.status, 200);
  assert.deepEqual(liurenMcp.json.result.structuredContent.data, liurenHttp.json.data);
  const altered = structuredClone(liurenHttp.json);
  altered.data.threeTransmissions[0].branch = '伪造';
  assert.equal((await request('/api/prompt', { method: 'liuren', result: altered, question: '继续追问' })).status, 400);
  for (const meihua of [
    { method: 'time' }, { method: 'sound', soundCount: 5 },
    { method: 'character', characterText: '天地', characterStrokeCounts: [4, 6] },
    { method: 'direction', direction: 'east', objectType: 'fire' }, { method: 'random' },
  ]) {
    const computed = await request('/api/calculate', { method: 'meihua', input: { question: '问题', meihua, currentTime: '2025-01-01T00:00:00Z' } });
    assert.equal(computed.status, 200, `梅花 ${meihua.method} 计算失败`);
    const next = await request('/api/prompt', { method: 'meihua', result: computed.json, question: '继续追问' });
    assert.equal(next.status, 200, `梅花 ${meihua.method} 追问失败`);
    assert.ok(next.json.prompt.text.includes(computed.json.data.originalName));
    assert.doesNotMatch(JSON.stringify(computed.json), /"(?:seed|samples|randomTrace|randomTraceStatus)"|随机轨迹|随机种子|\breplay\b|重放/i);
  }
  const meihuaMcp = await request('/mcp', { jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'meihua', arguments: methodExamples.meihua } });
  assert.equal(meihuaMcp.status, 200);
  assert.equal(meihuaMcp.json.result.structuredContent.data.calculation.number, 135);
  for (const method of ['time', 'coins', 'yarrow']) {
    const computed = await request('/api/calculate', { method: 'liuyao', input: { question: '问题', liuyao: { method }, currentTime: '2025-01-01T00:00:00Z' } });
    assert.equal(computed.status, 200, `六爻 ${method} 计算失败`);
    const next = await request('/api/prompt', { method: 'liuyao', result: computed.json, question: '继续追问' });
    assert.equal(next.status, 200, `六爻 ${method} 追问失败`);
    assert.ok(next.json.prompt.text.includes(computed.json.data.originalName));
    assert.doesNotMatch(JSON.stringify(computed.json), /"(?:seed|samples|randomTrace|randomTraceStatus)"|随机轨迹|随机种子|\breplay\b|重放/i);
    const modified = structuredClone(computed.json);
    modified.data.yaosDetail[0].sixRelative = '伪造';
    assert.equal((await request('/api/prompt', { method: 'liuyao', result: modified, question: '追问' })).status, 400);
  }
  const liuyaoMcp = await request('/mcp', { jsonrpc: '2.0', id: 6, method: 'tools/call', params: { name: 'liuyao', arguments: methodExamples.liuyao } });
  assert.equal(liuyaoMcp.status, 200);
  assert.deepEqual(liuyaoMcp.json.result.structuredContent.data.yaoArray, methodExamples.liuyao.liuyao.yaos);
  for (const scope of ['month', 'day', 'hour']) {
    const input = { question: '问题', taiyi: { scope, date: '2024-06-21T12:00:00Z' }, currentTime: '2025-01-01T00:00:00Z' };
    const computed = await request('/api/calculate', { method: 'taiyi', input });
    assert.equal(computed.status, 200, `太乙${scope}计计算失败`);
    assert.equal(computed.json.data.chart.scope, scope);
    const next = await request('/api/prompt', { method: 'taiyi', result: computed.json, question: '继续追问' });
    assert.equal(next.status, 200, `太乙${scope}计追问失败`);
    const altered = structuredClone(computed.json); altered.data.chart.lordCount++;
    assert.equal((await request('/api/prompt', { method: 'taiyi', result: altered, question: '追问' })).status, 400);
  }
  const taiyiMcp = await request('/mcp', { jsonrpc: '2.0', id: 7, method: 'tools/call', params: { name: 'taiyi', arguments: { question: '问题', taiyi: { scope: 'hour', date: '2024-06-21T12:00:00Z' } } } });
  assert.equal(taiyiMcp.status, 200);
  assert.equal(taiyiMcp.json.result.structuredContent.data.chart.scope, 'hour');
  for (const scope of ['hour', 'day', 'month', 'year']) for (const method of ['zhuanpan', 'feipan']) {
    const input = { question: '问题', qimen: { scope, method, ...(['hour', 'day'].includes(scope) ? { juMethod: 'zhirun' } : {}) }, currentTime: '2025-01-01T00:00:00Z' };
    const computed = await request('/api/calculate', { method: 'qimen', input });
    assert.equal(computed.status, 200, `奇门 ${scope}/${method} 计算失败`);
    assert.equal(computed.json.data.scope, scope);
    assert.equal((await request('/api/prompt', { method: 'qimen', result: computed.json, question: '继续追问' })).status, 200);
    const altered = structuredClone(computed.json); altered.data.jiuGongGe[0].renPan.door = '伪造';
    assert.equal((await request('/api/prompt', { method: 'qimen', result: altered, question: '追问' })).status, 400);
  }
  const qimenMcp = await request('/mcp', { jsonrpc: '2.0', id: 8, method: 'tools/call', params: { name: 'qimen', arguments: methodExamples.qimen } });
  assert.equal(qimenMcp.status, 200);
  assert.equal(qimenMcp.json.result.structuredContent.data.scope, 'hour');
  const solarInput = { question: '问题', divinationTime: '2024-02-04T08:30:00Z', qimen: { method: 'feipan', scope: 'hour', juMethod: 'zhirun', timeStandard: 'true-solar', longitude: 116.4 } };
  const solarHttp = await request('/api/calculate', { method: 'qimen', input: solarInput });
  const solarMcp = await request('/mcp', { jsonrpc: '2.0', id: 9, method: 'tools/call', params: { name: 'qimen', arguments: solarInput } });
  assert.equal(solarHttp.status, 200);
  const solarHttpData = structuredClone(solarHttp.json.data);
  const solarMcpData = structuredClone(solarMcp.json.result.structuredContent.data);
  assert.ok(Number.isFinite(solarHttpData.timestamp));
  for (const { pointSnapshotTime } of [solarHttpData, solarMcpData]) {
    assert.equal(pointSnapshotTime.version, 1);
    assert.equal(pointSnapshotTime.divinationTime, solarInput.divinationTime);
    assert.equal(pointSnapshotTime.timestamp, solarHttpData.timestamp);
    const currentTimestamp = Date.parse(pointSnapshotTime.currentTime);
    assert.ok(Number.isFinite(currentTimestamp));
    assert.equal(pointSnapshotTime.currentTime, new Date(currentTimestamp).toISOString().replace('.000Z', 'Z'));
    delete pointSnapshotTime.currentTime;
  }
  assert.deepEqual(solarMcpData, solarHttpData);
  assert.match(solarHttp.json.prompt.text, /真太阳时/);
  assert.equal((await request('/api/prompt', { method: 'qimen', result: solarHttp.json, question: '继续追问' })).status, 200);
  const alteredSolar = structuredClone(solarHttp.json); alteredSolar.data.timeContext.longitude++;
  assert.equal((await request('/api/prompt', { method: 'qimen', result: alteredSolar, question: '追问' })).status, 400);
  const rangeInput = { question: '问题', range: { start: '2024-02-19T03:00:00Z', end: '2024-02-19T05:00:00Z' }, qimen: { method: 'feipan', scope: 'hour' } };
  const rangeHttp = await request('/api/calculate', { method: 'qimen', input: rangeInput });
  const rangeMcp = await request('/mcp', { jsonrpc: '2.0', id: 10, method: 'tools/call', params: { name: 'qimen', arguments: rangeInput } });
  assert.equal(rangeHttp.status, 200);
  assert.equal(rangeHttp.json.data.branches.length, 2);
  assert.deepEqual(rangeMcp.json.result.structuredContent.data, rangeHttp.json.data);
  assert.equal((await request('/api/prompt', { method: 'qimen', result: rangeHttp.json, question: '继续追问' })).status, 200);
  const alteredRange = structuredClone(rangeHttp.json); alteredRange.data.branches[0].data.zhiFu = '伪造';
  assert.equal((await request('/api/prompt', { method: 'qimen', result: alteredRange, question: '追问' })).status, 400);
  const solarRangeInput = { ...rangeInput, qimen: { ...rangeInput.qimen, timeStandard: 'true-solar', longitude: 116.4 } };
  const solarRange = await request('/api/calculate', { method: 'qimen', input: solarRangeInput });
  const solarRangeMcp = await request('/mcp', { jsonrpc: '2.0', id: 11, method: 'tools/call', params: { name: 'qimen', arguments: solarRangeInput } });
  assert.equal(solarRange.status, 200);
  assert.equal(solarRange.json.data.branches.length, 3);
  assert.deepEqual(solarRangeMcp.json.result.structuredContent.data, solarRange.json.data);
  assert.equal((await request('/api/prompt', { method: 'qimen', result: solarRange.json, question: '继续追问' })).status, 200);
  const civilInput = { question: '问题', range: { start: '2024-11-03T05:59:58Z', end: '2024-11-03T06:00:02Z' }, qimen: { timeStandard: 'civil', timeZoneId: 'America/New_York' } };
  const civilHttp = await request('/api/calculate', { method: 'qimen', input: civilInput });
  const civilMcp = await request('/mcp', { jsonrpc: '2.0', id: 12, method: 'tools/call', params: { name: 'qimen', arguments: civilInput } });
  assert.equal(civilHttp.status, 200);
  assert.deepEqual(civilHttp.json.data.branches.map((branch) => branch.data.timezoneOffsetMinutes), [-240, -300]);
  assert.deepEqual(civilMcp.json.result.structuredContent.data, civilHttp.json.data);
  assert.equal((await request('/api/prompt', { method: 'qimen', result: civilHttp.json, question: '继续追问' })).status, 200);
  for (const huangji of [
    { mode: 'datetime', date: '2025-12-21T15:03:05Z' },
    { mode: 'coordinate', epochYear: 500, elapsedYears: 360 },
    { mode: 'reference', table: 'historical-era', shiIndex: 2190 },
    { mode: 'six-day', calendarModel: 'six-day-seven-part', dateTime: '2026-07-01T12:00:00', timeZoneId: 'America/New_York' },
    { mode: 'six-day', calendarModel: 'six-day-explicit-epoch', dateTime: '2026-08-24T15:30:00+08:00', epochDateTime: '2026-08-20T00:00:00+08:00' },
  ]) {
    const computed = await request('/api/calculate', { method: 'huangji-jingshi', input: { question: '问题', huangji, currentTime: '2025-01-01T00:00:00Z' } });
    assert.equal(computed.status, 200, `皇极 ${huangji.mode} 计算失败`);
    const next = await request('/api/prompt', { method: 'huangji-jingshi', result: computed.json, question: '继续追问' });
    assert.equal(next.status, 200, `皇极 ${huangji.mode} 追问失败`);
  }
  for (const jinkoujue of [{ method: 'time' }, { method: 'number', number: 15 }, { method: 'random' }]) {
    const computed = await request('/api/calculate', { method: 'jinkoujue', input: { question: '问题', jinkoujue, currentTime: '2025-01-01T00:00:00Z' } });
    assert.equal(computed.status, 200, `金口诀 ${jinkoujue.method} 计算失败`);
    assert.doesNotMatch(JSON.stringify(computed.json), /"(?:seed|randomTrace|randomFacts|randomTraceFact)"/i);
    const next = await request('/api/prompt', { method: 'jinkoujue', result: computed.json, question: '继续追问' });
    assert.equal(next.status, 200, `金口诀 ${jinkoujue.method} 追问失败`);
  }
}
