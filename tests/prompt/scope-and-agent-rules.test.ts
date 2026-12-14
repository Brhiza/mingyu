import assert from 'node:assert/strict';
import test from 'node:test';
import { calculate, reprompt } from '../../src/core';
import { methodExamples } from '../../scripts/method-examples.mjs';
import { executeAgentToolCall } from '../../src/web/web-agent-tools';

const currentTime = '2026-06-15T04:00:00Z';
const common = { question: '请说明依据。', currentTime };

test('短档和 Agent 不丢失查表边界，不要求从摘录补造未返回的字段', async () => {
  const samples = [
    ['zhouyi', { query: { kind: 'wings', wing: '系辞上传', limit: 1 } }, /本页篇章.*十翼文本/u],
    ['zhouyi', { query: { kind: 'search', text: '君子', limit: 1 } }, /本页摘录/u],
    ['character-query', { query: { kind: 'search', strokes: 8, limit: 1 } }, /筛选条件.*本页候选/u],
    ['calendar', { calendar: { kind: 'true-solar', birth: { year: 2024, month: 3, day: 20, hour: 8, minute: 0, timezone: -5 }, longitude: -75 } }, /按资料标注的时区、时标和精度/u],
  ] as const;
  for (const [method, input, expected] of samples) {
    const result = await calculate(method, { ...common, ...input }, { promptProfile: 'ultra-compact' });
    let rules = '';
    await reprompt({ method, result, ...common }, { promptProfile: 'agent', onAgentGuardrails: text => { rules = text; } });
    for (const output of [result.prompt.text, rules]) {
      assert.match(output, expected);
      if (method !== 'calendar') assert.match(output, /本页或所选局部范围/u);
      assert.doesNotMatch(output, /直接给准确的北京时间|先列所查卦辞与爻辞原文/u);
    }
  }
});

test('短档保留牌阵与评分口径、筛选和流派限制，阶段摘要不能替代全量大运', async () => {
  const samples = {
    tarot: /单牌不补前后牌/u, lenormand: /单牌依牌义作答/u, runes: /象征暗面不等于抽得逆位/u,
    'ziwei-cards': /只在盘面已列四化时引用/u, yapai: /不跨轮拼副/u, 'number-energy': /分值不能当概率/u,
    'chinese-name': /未提供重名统计/u, almanac: /择日取舍/u, taiyi: /年度大势推演/u,
    'wuyun-liuqi': /传统偏性不等于实测天气/u, 'huangji-jingshi': /只解释本次列出的层级与卦爻/u,
  };
  for (const [method, expected] of Object.entries(samples)) {
    const result = await calculate(method as keyof typeof samples, { ...methodExamples[method], currentTime }, { promptProfile: 'ultra-compact' });
    assert.match(result.prompt.text, expected, method);
  }
  const result = await calculate('qimen-lifetime', {
    ...common, question: '今年大运如何？', gender: 'male', stagePolicy: { model: 'decadalGanzhi' },
    birth: { year: 1990, month: 5, day: 15, hour: 14, minute: 30, second: 0, timezone: 8 },
  }, { promptProfile: 'ultra-compact' });
  assert.match(result.prompt.text, /第12步·癸巳大运/u);
});

test('真实 Web Agent 随机选单牌后换题，原盘令牌沿用选中术数与问题边界', async () => {
  async function call(name: string, args: Record<string, unknown>) {
    const result = await executeAgentToolCall(
      { id: name, type: 'function', function: { name, arguments: JSON.stringify(args) } }, args,
      { allowedCaseIds: new Set(), cases: new Map(), attachedCaseId: null },
    );
    const payload = JSON.parse(result.contentForModel);
    assert.equal(result.tracePatch.status, 'success', payload.error);
    assert.match(payload.guardrails, /单牌不补前后牌/u);
    assert.doesNotMatch(payload.promptText, /【解读与交付契约】/u);
    return payload;
  }
  const first = await call('calculate', { method: 'random-divination', input: { ...common, methods: ['tarot'] } });
  const follow = await call('reprompt', { repromptToken: first.repromptToken, question: '这副牌能判断身体是否健康吗？', currentTime });
  assert.match(follow.guardrails, /非医疗诊断/u);
  assert.doesNotMatch(first.guardrails, /非医疗诊断/u);
});

test('静态本命不把未列的岁运、小限、阶段或目标流年当作已知依据', async () => {
  const samples = {
    bazi: /四柱、原局格局与喜忌/u,
    ziwei: /命身宫与盘内四化/u,
    astrolabe: /盘主、落宫与本命相位/u,
    'qimen-lifetime': /本命九宫/u,
    'bazi-synastry': /双方原局与跨盘关系/u,
  };
  for (const [key, expected] of Object.entries(samples)) {
    const method = key as keyof typeof samples;
    const input = { ...methodExamples[method], currentTime, question: '今年事业如何？' };
    delete input.referenceTime;
    delete input.flow;
    delete input.syncYears;
    for (const promptProfile of ['standard', 'agent'] as const) {
      let agentRules = '';
      const result = await calculate(method, input, { promptProfile, onAgentGuardrails: rules => { agentRules = rules; } }, { timingMode: 'natal' });
      const rules = promptProfile === 'agent' ? agentRules : result.prompt.text.split('【解读与交付契约】')[1];
      assert.match(rules, expected, method);
      assert.match(rules, /缺时间推演数据时/u);
      assert.doesNotMatch(rules, /小限年主|流年|阶段行宫|岁运|大限|运限|行运快照/u);
    }
  }
});
