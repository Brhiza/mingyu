import assert from 'node:assert/strict';
import test from 'node:test';
import { calculate, reprompt } from '../src/core';
import { computeSanjiuRelation, merge28To27Index } from '../src/systems/suyao';
import { createDefaultPersonalCase } from '../src/v2-ui/cases-store';
import { buildPersonalChartPayload } from '../src/v2-ui/chart-payloads';
import worker from '../src/worker';

test('宿曜占星：《宿曜经》二月初五毕宿校验与二十八宿去牛归并规则', async () => {
  // 1990-03-01 为农历庚午年二月初五 → 查表二月初一奎(13) + 4 = 17(毕宿)
  const result = await calculate('suyao', {
    person1: { year: 1990, month: 3, day: 1, hour: 12, minute: 0, timezone: 8 },
    question: '本命宿曜格局如何？',
    prompt: { schools: ['lunar', 'sidereal'], includeClassics: true },
  });
  assert.equal(result.data.mode, 'single');
  assert.equal(result.data.person1.lunarDate.effectiveMonth, 2);
  assert.equal(result.data.person1.lunarDate.day, 5);
  assert.equal(result.data.person1.lunarMansion.name, '毕');
  assert.equal(result.data.person1.siderealMansion.index27 >= 0, true);
  assert.match(result.prompt.text, /【宿曜占星（《宿曜经》二十七宿）】/);
  assert.match(result.prompt.text, /宿曜经/);

  // 二十八宿牛宿 (idx=8) 归并：nv 归女(8)、dou 归斗(7)
  assert.equal(merge28To27Index(8, 'nv'), 8);
  assert.equal(merge28To27Index(8, 'dou'), 7);
  assert.equal(merge28To27Index(9, 'nv'), 8);
});

test('宿曜占星：三九秘法方向性（角0 vs 房3 近距离安坏主客）与闰月分界规则', async () => {
  // 角(0)看房(3)为安（房是安方），房(3)看角(0)为坏（角是坏方），近距离安坏
  const rel = computeSanjiuRelation(0, 3, '甲', '乙');
  assert.equal(rel.relationType, '安坏');
  assert.equal(rel.distance, '近距离');
  assert.equal(rel.aSeesB, '安');
  assert.equal(rel.bSeesA, '坏');
  assert.equal(rel.aRoleLabel, '坏方');
  assert.equal(rel.bRoleLabel, '安方');

  // 2023-04-06 为农历闰二月十六：base_month 仍归 2 月，split_15 十六日起归 3 月
  const basePolicy = await calculate('suyao', {
    person1: { year: 2023, month: 4, day: 6, timezone: 8 },
    options: { leapMonthPolicy: 'base_month' },
    question: '闰月测试',
  });
  const splitPolicy = await calculate('suyao', {
    person1: { year: 2023, month: 4, day: 6, timezone: 8 },
    options: { leapMonthPolicy: 'split_15' },
    question: '闰月测试',
  });
  assert.equal(basePolicy.data.person1.lunarDate.isLeapMonth, true);
  assert.equal(basePolicy.data.person1.lunarDate.effectiveMonth, 2);
  assert.equal(splitPolicy.data.person1.lunarDate.effectiveMonth, 3);
  assert.notEqual(basePolicy.data.person1.lunarMansion.name, splitPolicy.data.person1.lunarMansion.name);
});

test('宿曜占星：双人合盘、目标日值日宿、reprompt 防篡改、HTTP 与 MCP 调用', async () => {
  const input = {
    person1: { name: '张三', year: 1990, month: 5, day: 15, timezone: 8 },
    person2: { name: '李四', year: 1992, month: 8, day: 12, timezone: 8 },
    targetDate: { year: 2026, month: 6, day: 15 },
    question: '双方三九关系与今日相合度如何？',
  };
  const result = await calculate('suyao', input);
  assert.equal(result.data.mode, 'synastry');
  assert.ok(result.data.synastry);
  assert.ok(result.data.targetDay);
  assert.match(result.prompt.text, /【三九秘法双口径星宿关系】/);
  assert.match(result.prompt.text, /【目标日值日宿与流日关系/);

  const saved = JSON.parse(JSON.stringify(result));
  const next = await reprompt({ method: 'suyao', result: saved, question: '长期合作建议' });
  assert.match(next.prompt.text, /长期合作建议/);

  saved.data.person1.lunarMansion.index27 = (saved.data.person1.lunarMansion.index27 + 1) % 27;
  await assert.rejects(() => reprompt({ method: 'suyao', result: saved, question: '追问' }), /不一致/);

  const env = { ASSETS: { fetch: async () => new Response('asset') }, ENABLED_METHODS: 'suyao' };
  const send = (path: string, body: unknown) =>
    worker.fetch(
      new Request(`https://local${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
        body: JSON.stringify(body),
      }),
      env,
    );
  const http = await send('/api/calculate', { method: 'suyao', input });
  assert.equal(http.status, 200);
  const mcp = await send('/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'suyao', arguments: input } });
  assert.equal(mcp.status, 200);
});

test('宿曜占星：未知出生时间透传 omits 时分且正确标记 clockProvided 为 false', async () => {
  const unknownCase = createDefaultPersonalCase({
    name: '测试',
    year: '1995',
    month: '6',
    day: '18',
    timeIndex: 'unknown',
    birthHour: '',
    birthMinute: '',
  });
  const payload = buildPersonalChartPayload(unknownCase, 'suyao', '看本命宿') as {
    person1: Record<string, unknown>;
    question: string;
  };
  assert.equal(payload.person1.hour, undefined);
  assert.equal(payload.person1.minute, undefined);
  const res = await calculate('suyao', payload);
  assert.equal(res.data.person1.clockProvided, false);
});
