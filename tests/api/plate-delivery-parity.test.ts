import assert from 'node:assert/strict';
import test from 'node:test';
import { methodExamples } from '../../scripts/method-examples.mjs';
import { reprompt } from '../../src/core';
import { collectQizhengRange } from '../../src/core/qizheng-range-client';
import { packRepromptToken } from '../../src/core/compact';
import { splitPromptIntoSystemAndUser } from '../../src/prompt/prompt-profile';
import { runCalculateInBackground, runRepromptInBackground } from '../../src/workers/calc-runner';
import { facts } from '../fixtures/plate-facts';

import { deliveryMethods, post, currentTime, cli, mcp } from '../fixtures/plate-delivery';

for (const method of deliveryMethods) {
  test('HTTP、MCP、CLI 排盘及网页直连与紧凑复盘 · ' + method, async () => {
    const question = '请列出原盘依据，核对编号 Q48。';
    const original = { ...methodExamples[method], currentTime, question, outputLanguage: 'en' };
    const input = structuredClone(original);
    // CLI 会补全秒，Worker 会限制远端页长。比较时显式给定一致的输入精度和范围页长。
    for (const person of [input.birth, input.birth2, input.person1, input.person2]) {
      if (person?.hour !== undefined) person.second ??= 0;
    }
    if (method === 'qizheng-range' || method === 'astrolabe-range') input.range.pageSize = 2;
    const http = await post('/api/calculate', { method, input, responseMode: 'full' });
    if (!http.ok) assert.fail(await http.text());
    const result = await http.json();
    assert.equal(result.method, method);
    const anchors = facts[method](result.data);
    const request = { question, currentTime };
    const web = await runRepromptInBackground<{ prompt: { text: string } }>(
      { method, result, ...request }, { promptProfile: 'user' },
    );
    const split = splitPromptIntoSystemAndUser(web.prompt.text);
    assert.ok(split.user.includes(question), '问题被直连分段丢弃');
    assert.ok(!split.system?.includes('Q48'), '用户提问进入系统指令');
    // 各端独立排盘。随机起卦只检查各自事实，不要求重抽后卦爻相同。
    const direct = await mcp('full', method, input);
    const local = await cli(['calculate', method], input);
    const browser = JSON.parse(JSON.stringify(await runCalculateInBackground(method, input)));
    for (const [route, chart] of [['MCP', direct], ['CLI', local], ['网页', browser]] as const) {
      assert.equal(chart.method, method);
      if (method !== 'random-divination') {
        assert.deepEqual(chart.data, result.data, route + ' 排盘字段与 HTTP 不同');
        assert.ok(chart.prompt.text === result.prompt.text, route + ' 提示词与 HTTP 不同');
      } else {
        for (const anchor of facts[method](chart.data)) assert.ok(chart.prompt.text.includes(anchor), route + ' 缺少 ' + anchor);
      }
    }
    if (['qizheng', 'astrolabe', 'astrolabe-synastry', 'vedic', 'human-design'].includes(method)) {
      const cliDefault = await cli(['calculate', method], original);
      const remote = await post('/api/calculate', { method, input: original });
      if (!remote.ok) assert.fail(await remote.text());
      const workerDefault = await remote.json();
      assert.deepEqual(cliDefault.data, result.data, 'CLI 省略秒后不等于显式零秒');
      // HTTP 保留用户原始输入形态，其余部分包含瞬时、诸星度数、相位与行限，必须完全一致。
      assert.ok(workerDefault.prompt.text === result.prompt.text && cliDefault.prompt.text === result.prompt.text);
      const expected = structuredClone(result.data);
      if (method === 'astrolabe-synastry') {
        for (const key of ['person1', 'person2']) {
          delete expected.input[key].second;
          delete expected.charts[key].input.birth.second;
        }
      } else {
        delete expected.input.birth.second;
        if (expected.input.birth2) delete expected.input.birth2.second;
      }
      assert.deepEqual(workerDefault.data, expected);
    }
    const tokenRequest = { ...request, repromptToken: await packRepromptToken(result) };
    const restored = (await mcp('router', 'reprompt', tokenRequest)).prompt.text;
    assert.ok(restored === result.prompt.text, '同题同时间 MCP 重建与 HTTP 原盘提示词不一致');
    const followup = { ...tokenRequest, question: '请再按原盘逐项核对 Q48。' };
    const response = await post('/api/prompt', followup);
    if (!response.ok) assert.fail(await response.text());
    const next = (await response.json()).prompt.text;
    assert.ok(next.includes(followup.question));
    assert.ok(next === (await cli(['reprompt', '--stdin'], followup)).prompt.text, '换题 CLI 与 HTTP 重建不一致');
    for (const anchor of anchors) {
      assert.ok(restored.includes(anchor), 'MCP 缺少 ' + anchor);
      assert.ok(next.includes(anchor), '换题后缺少 ' + anchor);
      assert.ok(split.user.includes(anchor), '浏览器用户消息缺少 ' + anchor);
    }
  });
}

test('七政默认页长有别，25 秒远端逐页收集后与 CLI 每秒分支、首末盘与指标相同', async () => {
  const method = 'qizheng-range';
  const sample = methodExamples[method];
  const input = { ...sample, currentTime, range: { start: sample.range.start, end: '2024-02-19T11:25:13+08:00' } };
  const local = await cli(['calculate', method], input);
  assert.equal(local.data.range.complete, true);
  const cursors: number[] = [];
  const merged = await collectQizhengRange(input, async request => {
    const response = await post('/api/calculate', { method, input: request });
    if (!response.ok) assert.fail(await response.text());
    const page = await response.json();
    cursors.push(page.data.range.startIndex);
    assert.equal(page.data.input.range.pageSize, 12);
    assert.equal(page.data.range.complete, false);
    assert.match(page.prompt.text, /本页不能代表完整区间/);
    assert.ok(!page.prompt.text.includes('已覆盖整个区间'));
    const replay = await post('/api/prompt', { method, result: page, question: input.question, currentTime });
    if (!replay.ok) assert.fail(await replay.text());
    assert.ok((await replay.json()).prompt.text === page.prompt.text, '分页面复盘发生变化');
    return page.data;
  });
  assert.deepEqual(cursors, [0, 12, 24]);
  assert.equal(merged.data.range.totalSeconds, 25);
  assert.deepEqual(merged.data.branches, local.data.branches);
  const followup = { method, question: input.question, currentTime };
  const again = await reprompt({ ...followup, result: merged });
  assert.ok(again.prompt.text === merged.prompt.text, '合并盘复盘与收集时提示不同');
  const throughToken = await reprompt({ repromptToken: await packRepromptToken(merged), question: input.question, currentTime });
  assert.ok(throughToken.prompt.text === merged.prompt.text, '合并盘压缩复盘与收集时提示不同');
  // 原始单页与跨页收集器按各自来源注明校验范围，盘面正文须逐字相同。
  const content = (text: string) => text.slice(text.indexOf('【局势要点】'));
  assert.ok(merged.prompt.text.includes('【局势要点】'));
  assert.ok(content(merged.prompt.text) === content(local.prompt.text), '逐页合并后的盘面正文应与单次本地排盘一致');
  for (const text of [merged.prompt.text, local.prompt.text]) assert.match(text, /共 25 秒；已覆盖整个区间/);
});
