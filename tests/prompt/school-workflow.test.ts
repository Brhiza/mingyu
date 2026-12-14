import assert from 'node:assert/strict';
import test from 'node:test';
import { calculate, reprompt } from '../../src/core';
import { methodIds, methodPromptSchema, randomDivinationMethods } from '../../src/schemas';
import { getPromptCatalog } from '../../src/catalog';
import { normalizeSchoolPreferences, schoolGroups, schoolMethods } from '../../src/prompt/schools';
import { applyGlobalRulesToPayload, applyPromptPresetToSettings, normalizeGlobalRules } from '../../src/web/web-settings';
import { mergeRulesDraft } from '../../src/app/components/settings/settings-drafts';
import { toggleSchool } from '../../src/app/components/settings/ReadingSchoolFields';
import { refreshLiveReading } from '../../src/app/components/divination/useLiveDivinationCalc';
import { createResultState } from '../../src/app/components/result/result-state';
import { repromptResult } from '../../src/app/components/result/result-calculation-flow';
import { workerPost } from '../fixtures/worker';
import { toCompactResult } from '../../src/core/compact';
import { methodExamples } from '../../scripts/method-examples.mjs';
import groupB from '../../src/prompt/schools/b.json';

const common = { currentTime: '2026-12-13T12:00:00Z', question: '按盘面说明依据' };
const order = (method: typeof methodIds[number]) => schoolGroups(method)[0]!.options.map(({ id }) => id).reverse();
const schoolRule = (text: string) => text.split('解读次序：')[1]?.split('\n')[0] ?? '';

test('全方法的 Web 与发布目录严格匹配初排、追问枚举，所有解读步骤均有名称与取证依据', () => {
  const catalog = getPromptCatalog(methodIds);
  assert.equal(new Set(schoolMethods).size, schoolMethods.length);
  for (const method of methodIds) {
    const shape = methodPromptSchema(method)?.unwrap().shape;
    const groups = schoolGroups(method);
    assert.deepEqual(groups.map(({ field }) => field).sort(), Object.keys(shape ?? {}).filter(f => /schools$/iu.test(f)).sort(), method);
    assert.deepEqual(catalog[method].schoolGuides ?? [], groups, method);
    for (const { field, options } of groups) {
      const ids = options.map(o => o.id);
      const fieldSchema = (shape as Record<string, { safeParse: (v: unknown) => { success: boolean }; unwrap: () => { element: { options: string[] } } }>)[field]!;
      assert.deepEqual(ids.slice().sort(), [...fieldSchema.unwrap().element.options].sort(), method);
      assert.ok(options.every(o => o.label && o.focus), method);
      assert.equal(new Set(options.map(o => o.focus)).size, options.length, method);
      assert.ok(fieldSchema.safeParse(ids).success, method);
      assert.equal(fieldSchema.safeParse([ids[0], ids[0]]).success, false, method);
      assert.equal(fieldSchema.safeParse(['__proto__']).success, false, method);
    }
  }
});

test('浏览器首次选择、跨页并发写入、预设切换与清空均隔离各自流派，显式请求优先', () => {
  const initial = normalizeGlobalRules({});
  const draft = structuredClone(initial);
  let prefs = toggleSchool({}, 'qimen', 'schools', 'zhuke');
  prefs = toggleSchool(prefs, 'qimen', 'schools', 'gongwei');
  draft.prompt.schoolSelections = prefs;
  const concurrent = normalizeGlobalRules({ prompt: { schoolSelections: { tarot: { schools: ['rws', 'rws', 'unsupported'] } } } });
  const saved = normalizeGlobalRules(mergeRulesDraft(initial, draft, concurrent));
  const expected = { tarot: { schools: ['rws'] }, qimen: { schools: ['zhuke', 'gongwei'] } };
  assert.deepEqual(saved.prompt.schoolSelections, expected);
  assert.deepEqual(applyPromptPresetToSettings(saved.prompt, 'brief').schoolSelections, expected);
  assert.deepEqual(applyGlobalRulesToPayload('qimen', {}, false, saved), { prompt: expected.qimen });
  assert.deepEqual(applyGlobalRulesToPayload('tarot', {}, false, saved), { prompt: expected.tarot });
  assert.deepEqual(applyGlobalRulesToPayload('qimen', { prompt: { schools: [] } }, false, saved), { prompt: { schools: [] } });
  assert.deepEqual(applyGlobalRulesToPayload('random-divination', {}, false, saved), {});
  assert.deepEqual(normalizeSchoolPreferences({ wrong: {}, qimen: { schools: ['rws', 'invalid'] } }), {});
  const cleared = structuredClone(saved);
  delete cleared.prompt.schoolSelections?.qimen;
  assert.deepEqual(mergeRulesDraft(saved, cleared, structuredClone(saved)).prompt.schoolSelections, { tarot: expected.tarot });
});

test('五种提示词出口按同一盘面切换 B 组取证，禁补算，重置不残留', async () => {
  for (const method of Object.keys(groupB) as (keyof typeof groupB)[]) {
    const input = { ...methodExamples[method], ...common };
    const prompt = { schools: order(method) };
    const saved = await calculate(method, { ...input, prompt });
    const original = JSON.stringify(saved.data);
    for (const promptProfile of ['standard', 'audit', 'user', 'ultra-compact', 'agent'] as const) {
      let guardrails = '';
      const follow = await reprompt({ method, result: saved, ...common }, {
        promptProfile, onAgentGuardrails: text => { guardrails = text; },
      });
      const text = follow.prompt.text;
      const instruction = schoolRule(promptProfile === 'agent' ? guardrails : text);
      assert.match(instruction, /不换盘补算/u, method + promptProfile);
      assert.match(instruction, /不投票或合分/u, method + promptProfile);
      const labels = [...schoolGroups(method)[0]!.options].reverse().map(o => o.label);
      let position = -1;
      for (const label of labels) {
        const current = instruction.indexOf('「' + label + '」');
        assert.ok(current > position, method + '/' + promptProfile + '/' + label);
        position = current;
      }
      assert.match(text, /【流派算法口径核验】/u, method + promptProfile);
      assert.doesNotMatch(text, /undefined|NaN|null|\[object Object\]|\{[\w.]+\}/u, method + promptProfile);
    }
    const cleared = await reprompt({ method, result: saved, ...common, prompt: {} });
    assert.equal(schoolRule(cleared.prompt.text), '', method);
    assert.equal(JSON.stringify(saved.data), original, method);
  }
});

test('周易京氏八宫与经传义理、卦象爻位独立取证，六十四卦均可核查，缺失八宫事实拒绝重放', async () => {
  const observed = new Set<string>();
  const expectedWorld = [6, 1, 2, 3, 4, 5, 4, 3];
  const stages = ['首卦', '一世', '二世', '三世', '四世', '五世', '游魂', '归魂'];
  for (let id = 1; id <= 64; id++) {
    const chart = await calculate('zhouyi', { ...common, query: { kind: 'hexagram', id }, prompt: { schools: ['jingfang'] } });
    const data = chart.data.result;
    assert.equal(data.kind, 'hexagram');
    if (data.kind !== 'hexagram') throw new Error();
    const { palace, palaceStage, shiYing, lines } = data.eightPalace;
    observed.add(palace.name + palaceStage);
    assert.ok(data.hexagram.palace.includes(palace.name));
    assert.equal(shiYing.shi, expectedWorld[stages.indexOf(palaceStage)]);
    assert.equal(Math.abs(shiYing.shi - shiYing.ying), 3);
    assert.equal(lines.length, 6);
    if (id === 14) {
      assert.match(chart.prompt.text, /乾宫属金，归魂，世在3爻、应在6爻.*九三甲辰土·父母/u);
      const saved = JSON.parse(JSON.stringify(chart));
      saved.data.result.eightPalace.shiYing.shi = 1;
      await assert.rejects(reprompt({ ...common, method: 'zhouyi', result: saved }), /不一致/u);
      delete saved.data.result.eightPalace;
      await assert.rejects(reprompt({ ...common, method: 'zhouyi', result: saved }), /不一致/u);
      assert.equal((await reprompt({ ...common, method: 'zhouyi', result: chart })).prompt.text, chart.prompt.text);
    }
  }
  assert.equal(observed.size, 64);
  const line = await calculate('zhouyi', { ...common, query: { kind: 'hexagram', id: 1, line: 1 }, prompt: { schools: ['xiangshu', 'yili', 'jingfang'] } });
  assert.match(line.prompt.text, /初九甲子水·子孙/u);
  assert.doesNotMatch(line.prompt.text, /九二甲寅/u);
  const search = await calculate('zhouyi', { ...common, query: { kind: 'search', text: '元', limit: 1 }, prompt: { schools: ['jingfang'] } });
  assert.match(search.prompt.text, /不据片段立卦/u);
});

test('随机占法十一子盘切换解读，网页与 HTTP 各走原盘，不接受其他术数的选项', async () => {
  const method = 'random-divination';
  const send = workerPost([method, ...randomDivinationMethods].join(','));
  for (const chosen of randomDivinationMethods) {
    const input = { ...common, methods: [chosen] };
    const saved = await calculate(method, input);
    assert.equal(saved.data.selectedMethod, chosen);
    const origin = JSON.stringify(saved.data);
    const compact = await toCompactResult(saved);
    const schools = order(chosen);
    const state = createResultState();
    state.currentCtx = { activeMethod: method, mode: 'divination' };
    const wrong = chosen === 'tarot' ? 'gongwei' : 'rws';
    for (const ids of [schools, schools.slice(-1), []]) {
      const prompt = { schools: ids };
      state.schoolOverride = prompt;
      const web = await repromptResult(state, saved, input, method, common.question, new AbortController().signal);
      const http = await send('/api/prompt', { method, result: saved, prompt, ...common });
      assert.equal(http.status, 200, chosen);
      const actual = await http.json();
      const viaToken = await reprompt({ repromptToken: compact.repromptToken, prompt, ...common });
      assert.equal(schoolRule(web.result.prompt!.text), schoolRule(actual.prompt.text), chosen);
      assert.equal(actual.prompt.text, viaToken.prompt.text, chosen);
      assert.equal(Boolean(schoolRule(actual.prompt.text)), Boolean(ids.length), chosen);
      assert.equal(JSON.stringify(web.result.data), origin, chosen);
      assert.equal(JSON.stringify(saved.data), origin, chosen);
    }
    for (const invalid of ['unknown', wrong]) {
      const prompt = { schools: [invalid] };
      const http = await send('/api/prompt', { method, result: saved, prompt, ...common });
      assert.equal(http.status, 400, chosen);
      await assert.rejects(reprompt({ repromptToken: compact.repromptToken, prompt, ...common }));
    }
  }
});

test('实时排盘切换和取消解读，保留已抽塔罗顺序、牌面和原时刻', async () => {
  const method = 'tarot';
  const input = { ...common, tarot: { spread: 'three' } };
  const result = await calculate(method, input);
  const initial = JSON.stringify(result.data);
  const rules = normalizeGlobalRules({}).prompt;
  const changed = await refreshLiveReading(method, result, { ...input, prompt: { schools: ['narrative', 'rws'] } }, rules);
  assert.ok(changed);
  assert.equal(JSON.stringify(changed.data), initial);
  assert.match(schoolRule(changed.prompt.text), /牌阵叙事法.*RWS/u);
  const cleared = await refreshLiveReading(method, changed, input, rules);
  assert.ok(cleared);
  assert.equal(JSON.stringify(cleared.data), initial);
  assert.equal(schoolRule(cleared.prompt.text), '');
});
