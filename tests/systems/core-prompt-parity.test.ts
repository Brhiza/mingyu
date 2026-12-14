import assert from 'node:assert/strict';
import test from 'node:test';
import { methodExamples } from '../../scripts/method-examples.mjs';
import { calculate, reprompt } from '../../src/core';
import { packRepromptToken } from '../../src/core/compact';
import type { MethodDataMap } from '../../src/calculate';
import { methodIds, type Method } from '../../src/method-meta';
import { facts } from '../fixtures/plate-facts';

const variants: Partial<Record<Method, object>> = {
  calendar: { calendar: { kind: 'solar-term', year: 2025, index: 12 } },
  zhouyi: { query: { kind: 'hexagram', name: '未济' } },
  'number-energy': { value: '粤A10569' },
  'character-query': { query: { kind: 'text', text: '乾坤' } },
  'chinese-name': { fullName: '杜子腾', surnameLength: 1 },
  'chinese-naming': { surname: '李', limit: 4 },
  'bazi-reverse': { pillars: { year: '庚午', month: '辛巳', day: '庚辰', hour: '癸未' }, startYear: 1990, endYear: 1990 },
  tarot: { tarot: { spread: 'single', manualCards: [{ id: 18, reversed: true }] } },
  lenormand: { lenormand: { spread: 'single', manualCardIds: [36] } },
  xiaoliuren: { xiaoliuren: { rule: 'duoneng', ziHourMode: '23:00', leapMonthMode: 'split-15' } },
  ssgw: { ssgw: { method: 'manual', number: 28 } },
  zhuge: { zhuge: { text: '天地人' } },
  runes: { runes: { spread: 'three', threeMode: 'time', manualRunes: [{ id: 'ansuz', reversed: true }, { id: 'fehu' }, { id: 'sowilo' }] } },
  'ziwei-cards': { ziweiCards: { spread: 'three', threeMode: 'time', manualCardIds: ['tianma', 'ziwei', 'tianfu'] } },
  yapai: { yapai: { spread: 'single-set', manualTileIds: [2, 3, 4] } },
  horary: { divinationTime: '2025-08-10T15:30:00Z' },
  'wuyun-liuqi': { wuyun: { year: 2024 } },
  'huangji-jingshi': { huangji: { mode: 'year', year: 2024 } },
  jinkoujue: { jinkoujue: { method: 'branch', branch: '子' } },
  meihua: { meihua: { method: 'time', ziHourMode: '00:00' } },
  liuyao: { liuyao: { method: 'manual', yaos: [7, 8, 9, 7, 6, 6] } },
  taiyi: { taiyi: { scope: 'year', year: 2024 } },
  bazhai: { person: { kind: 'gua', mingGua: '乾' } },
  xuankong: { construction: { year: 2025 } },
  residential: { construction: { year: 2025 } },
  almanac: { startDate: '2025-08-10', endDate: '2025-08-12' },
  fortune: { target: { year: 2025, month: 8, day: 10 } },
};

function variant(method: Method) {
  type Birth = { year?: number };
  const input: { question: string; birth?: Birth; person1?: Birth & { birth?: Birth }; range?: { end: string } } =
    structuredClone(methodExamples[method]);
  const birth = input.birth ?? input.person1?.birth ?? input.person1;
  if (birth?.year && !input.range) Object.assign(birth, { year: 1988, month: 12, day: 2 });
  if (input.range) input.range.end = '2024-02-19T11:24:51+08:00';
  return { ...input, ...variants[method], currentTime: '2025-08-10T15:30:00Z' };
}

test('48 项术数均有示例和提示词盘面断言', () => {
  assert.deepEqual(Object.keys(methodExamples), methodIds);
  assert.deepEqual(Object.keys(facts).sort(), [...methodIds].sort());
});
function register<M extends Method>(method: M) {
  test('盘面 → 初排、追问、压缩复盘 · ' + method, async () => {
    for (const input of [{ ...structuredClone(methodExamples[method]), currentTime: '2026-06-15T04:00:00Z' }, variant(method)]) {
      const result = await calculate(method, input);
      const saved = JSON.parse(JSON.stringify(result));
      const repromptToken = await packRepromptToken(saved);
      const anchors = facts[method](saved.data as MethodDataMap[M]);
      assert.ok(anchors.length >= 2 && anchors.every(fact => fact && !/undefined|null/.test(fact)), JSON.stringify(anchors));
      const { currentTime, question } = input;
      assert.deepEqual(Object.keys(saved.prompt), ['text']);
      const missing = new Map<string, string[]>();
      for (const promptProfile of ['standard', 'user', 'agent', 'ultra-compact', 'audit'] as const) {
        let agentRules = '';
        const sameQuestion = await reprompt({ method, result: saved, question, currentTime }, {
          promptProfile, onAgentGuardrails: (rules) => { agentRules = rules; },
        });
        const text = sameQuestion.prompt.text;
        assert.doesNotMatch(text, /\b(?:undefined|null|NaN|Infinity|TODO)\b|\$\{|\{[A-Za-z_]+\}|待实现|占位符|请自行排盘/u);
        if (promptProfile === 'agent') {
          assert.doesNotMatch(text, /【解读与交付契约】/u);
          assert.match(agentRules, /不重算/u);
          assert.doesNotMatch(agentRules, /输出格式[（：]|上方引擎历法、经文、字库或周期事实/u);
        } else {
          assert.equal(agentRules, '');
          assert.equal(text.match(/【解读与交付契约】/gu)?.length, 1);
          assert.match(text, /不重算/u);
          assert.doesNotMatch(text, /上方引擎历法、经文、字库或周期事实/u);
        }
        // 随机入口重抽会换盘，只用同一盘复问。其余样本的牌签均已指定。
        if (promptProfile === 'standard') {
          assert.equal(text, result.prompt.text, '同题重建与初排不一致');
        } else if (method !== 'random-divination') {
          const initial = await calculate(method, input, { promptProfile });
          assert.ok(initial.prompt.text === sameQuestion.prompt.text, promptProfile + ' 同题重建与初排不一致');
        }
        const next = { question: '请按盘面核对主要依据', currentTime };
        const full = await reprompt({ method, result: saved, ...next }, { promptProfile });
        const compact = await reprompt({ repromptToken, ...next }, { promptProfile });
        if (promptProfile === 'standard') {
          assert.equal(full.method, method);
          assert.deepEqual(Object.keys(full.prompt), ['text']);
          assert.ok(full.prompt.text.includes(next.question));
        }
        assert.deepEqual(compact, full, promptProfile + ' 完整盘与压缩盘不一致');
        for (const fact of anchors) {
          if (!sameQuestion.prompt.text.includes(fact) || !full.prompt.text.includes(fact)) {
            missing.set(fact, [...missing.get(fact) ?? [], promptProfile]);
          }
        }
      }
      assert.equal(missing.size, 0, currentTime + ' ' + JSON.stringify(Object.fromEntries(missing)));
    }
  });
}
methodIds.forEach(register);
