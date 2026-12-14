import assert from 'node:assert/strict';
import test from 'node:test';
import { methodExamples } from '../../scripts/method-examples.mjs';
import { packRepromptToken } from '../../src/core/compact';
import { reprompt } from '../../src/core';
import { schoolGroups } from '../../src/prompt/schools';
import { instantSchoolApplies } from '../../src/systems/shared/instant-schools';
import { runCalculateInBackground, runRepromptInBackground } from '../../src/workers/calc-runner';
import { executeAgentToolCall } from '../../src/web/web-agent-tools';
import { deliveryMethods, post, currentTime, cli, mcp } from '../fixtures/plate-delivery';

async function agent(name: 'calculate' | 'reprompt', args: Record<string, unknown>) {
  const response = await executeAgentToolCall(
    { id: name, type: 'function', function: { name, arguments: JSON.stringify(args) } }, args,
    { allowedCaseIds: new Set(), cases: new Map(), attachedCaseId: null },
  );
  const payload = JSON.parse(response.contentForModel);
  assert.equal(response.tracePatch.status, 'success', payload.error);
  assert.doesNotMatch(payload.promptText, /【解读与交付契约】/u);
  return payload;
}

for (const method of deliveryMethods) {
  const types = method === 'instant' ? ['bazi-ziwei', 'bazi', 'ziwei', 'astrolabe', 'qizheng'] : [undefined];
  for (const type of types) test('流派在初排、压缩复盘、追问改选和各端交付一致 · ' + method + (type ? ' / ' + type : ''), async () => {
    const sample = structuredClone(methodExamples[method]);
    if (type) {
      sample.type = type;
      if (type === 'astrolabe' || type === 'qizheng') sample.observer = { latitude: 31.23, longitude: 121.47, timezone: 8 };
    }
    const groups = schoolGroups(method).map(group => ({
      ...group, options: group.options.filter(({ id }) => method !== 'instant' || instantSchoolApplies(sample.type, id)),
    }));
    const question = '请依据盘面说明。';
    if (!groups.length) {
      const res = await post('/api/calculate', {
        method, input: { ...sample, currentTime, question, prompt: { schools: ['ziping'] } },
      });
      assert.equal(res.status, 400, '未登记流派的项目不可静默接受无效选择');
      return;
    }
    for (const birth of [sample.birth, sample.birth2, sample.person1, sample.person2]) {
      if (birth?.hour !== undefined) birth.second ??= 0;
    }
    if (sample.range) sample.range.pageSize = 2;
    const reverse = groups.map(group => ({ ...group, options: group.options.slice().reverse() }));
    const single = groups.map(group => ({ ...group, options: group.options.slice(0, 1) }));
    const selection = (items: typeof groups) => ({
      ...sample.prompt, ...Object.fromEntries(items.map(g => [g.field, g.options.map(o => o.id)])),
    });
    const checkOrder = (text: string, items: typeof groups) => {
      const rules = text.split('\n').filter(line => line.includes('解读次序：'));
      assert.equal(rules.length, 1, '应保留一份选择顺序');
      const labels = [...rules[0].split('解读次序：').at(-1)!.matchAll(/「([^」]+)」/gu)].map(m => m[1]);
      assert.deepEqual(labels, items.flatMap(group => group.options.map(({ label }) =>
        (group.field === 'baziSchools' ? '八字·' : group.field === 'ziweiSchools' ? '紫微·' : '') + label)));
    };
    const prompt = selection(reverse);
    const input = { ...sample, currentTime, question, prompt };
    const http = await post('/api/calculate', { method, input, responseMode: 'full' });
    if (!http.ok) assert.fail(await http.text());
    const result = await http.json();
    for (const { field } of groups) assert.deepEqual(result.promptOptions[field], prompt[field]);
    checkOrder(result.prompt.text, reverse);
    for (const [route, chart] of [
      ['CLI', await cli(['calculate', method], input)],
      ['MCP', await mcp('full', method, input)],
      ['Web', await runCalculateInBackground(method, input)],
    ] as const) assert.ok(chart.prompt.text === result.prompt.text, route + ' 多选初排不同');
    const repromptToken = await packRepromptToken(result);
    const same = await mcp('router', 'reprompt', { repromptToken, question, currentTime });
    assert.ok(same.prompt.text === result.prompt.text, 'MCP 未保持历史选择');
    const followup = { repromptToken, question: '请按新选流派核查。', currentTime, prompt: selection(single) };
    const next = await post('/api/prompt', followup);
    if (!next.ok) assert.fail(await next.text());
    const updated = (await next.json()).prompt.text;
    checkOrder(updated, single);
    assert.ok(updated === (await cli(['reprompt', '--stdin'], followup)).prompt.text, 'CLI 追问不同');
    assert.ok(updated === (await mcp('router', 'reprompt', followup)).prompt.text, 'MCP 追问不同');
    const web = await runRepromptInBackground<{ prompt: { text: string } }>({
      method, result, question: followup.question, currentTime, prompt: followup.prompt,
    });
    assert.ok(updated === web.prompt.text, '网页追问不同');
    const initialAgent = await agent('calculate', { method, input });
    checkOrder(initialAgent.guardrails, reverse);
    const restoredAgent = await agent('reprompt', { question, currentTime, repromptToken: initialAgent.repromptToken });
    assert.ok(initialAgent.promptText === restoredAgent.promptText, 'Agent 同题复盘事实有变化');
    assert.equal(initialAgent.guardrails, restoredAgent.guardrails);
    const nextAgent = await agent('reprompt', { ...followup, repromptToken: initialAgent.repromptToken });
    checkOrder(nextAgent.guardrails, single);
    for (const promptProfile of ['user', 'agent', 'ultra-compact', 'audit'] as const) {
      let guard = '';
      const same = await reprompt({ method, result, question, currentTime }, {
        promptProfile, onAgentGuardrails: value => { guard = value; },
      });
      checkOrder(same.prompt.text + '\n' + guard, reverse);
    }
  });
}

for (const method of deliveryMethods) {
  const sample = methodExamples[method];
  const groups = schoolGroups(method).map(g => ({
    ...g, options: g.options.filter(o => method !== 'instant' || instantSchoolApplies(sample.type, o.id)),
  }));
  if (!groups.length) continue;
  test('换题逆序、去派与旧选择隔离 · ' + method, async () => {
    const build = (fn: (ids: string[]) => string[]) => ({
      ...sample.prompt, ...Object.fromEntries(groups.map(g => [g.field, fn(g.options.map(o => o.id))])),
    });
    const all = build(ids => ids.reverse());
    const one = build(ids => ids.slice(0, 1));
    const clear = build(() => []);
    const first = '旧问题核验码9387';
    const question = '合作条件与风险如何？新问题核验码3756';
    const send = async (prompt: Record<string, unknown>) => {
      const response = await post('/api/calculate', {
        method, input: { ...sample, prompt, currentTime, question: first }, responseMode: 'full',
      });
      if (!response.ok) assert.fail(await response.text());
      return response.json();
    };
    const result = await send(all);
    const repromptToken = await packRepromptToken(result);
    const unselected = await send(clear);
    const facts = (text: string) => text.split('【问题】')[0];
    const steps = groups.flatMap(g => g.options.map(o => o.focus));
    const check = (text: string, expected: string[]) => {
      assert.ok(text.includes('新问题核验码3756'));
      assert.doesNotMatch(text, /旧问题核验码9387/u);
      const rules = facts(text).split('\n').filter(l => l.includes('解读次序：'));
      assert.equal(rules.length, expected.length ? 1 : 0);
      for (const step of steps) {
        assert.equal(facts(text).split(step).length - 1, expected.includes(step) ? 1 : 0, step);
      }
    };
    for (const profile of ['user', 'agent', 'ultra-compact', 'audit'] as const) {
      const ask = async (source: { result: typeof result } | { repromptToken: string }, prompt: Record<string, unknown>) => {
        let guard = '';
        const next = await reprompt({ ...source, method, question, currentTime, prompt }, {
          promptProfile: profile, onAgentGuardrails: value => { guard = value; },
        });
        return guard + '\n' + next.prompt.text;
      };
      const switched = await ask({ repromptToken }, one);
      check(switched, groups.map(g => g.options[0].focus));
      assert.ok(switched === await ask({ result: unselected }, one), '原先选过的流派残留在新单选证据中');
      const cancelled = await ask({ result }, clear);
      check(cancelled, []);
      assert.ok(cancelled === await ask({ result: unselected }, clear), '取消后仍有流派独占信息');
      assert.ok(cancelled === await ask({ repromptToken }, { ...sample.prompt }), '显式空选项没有清除旧选择');
    }
  });
}
