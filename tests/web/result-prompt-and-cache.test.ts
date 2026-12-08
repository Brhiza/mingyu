import { buildResultPageRepromptRequest } from '../../src/app/components/result/result-prompt';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { calculate } from '../../src/calculate';

import { loadGlobalRules } from '../../src/web/web-settings';
import { buildResultPageInputKey } from '../../src/app/components/result/calculate-result';
import {
  buildPromptFollowUps, buildRepromptOptions, estimatePromptTokens, formatPromptForTier,
  resolveResultQuestion, transformResultPrompt,
} from '../../src/app/components/result/result-prompt';
import { createResultState } from '../../src/app/components/result/result-state';
import { resolveInitialPromptTier } from '../../src/prompt/prompt-tiers';
import { DEFAULT_SUPPLEMENTARY_VALUES } from '../../src/web/workspace/supplementary-info';

test('result cache keys partition fortune charts by the selected timing mode', () => {
  const guidance = loadGlobalRules().prompt;
  const state = createResultState(() => '');
  const payload = { question: '未来如何', birth: { year: 1990 } };
  state.selectedTimingMode = 'auto';
  const automatic = buildResultPageInputKey('bazi', payload, guidance, state);
  const otherMethod = buildResultPageInputKey('liuyao', payload, guidance, state);

  state.selectedTimingMode = 'natal';
  const natal = buildResultPageInputKey('bazi', payload, guidance, state);
  assert.notEqual(natal, automatic);
  assert.equal(buildResultPageInputKey('liuyao', payload, guidance, state), otherMethod);

  state.selectedTimingMode = 'auto';
  assert.equal(buildResultPageInputKey('bazi', payload, guidance, state), automatic);
});

test('prompt transformations estimate tokens, filter tiers, and preserve explicit questions', () => {
  assert.equal(estimatePromptTokens(''), 0);
  assert.equal(estimatePromptTokens('字'.repeat(100)), 70);
  assert.equal(estimatePromptTokens('a'.repeat(100)), 30);

  const raw = '【盘面】\n盘面事实\n\n【岁运神煞】\n次要推导\n\n【典籍参考】\n典籍正文\n\n【问题】\n我的问题';
  const brief = formatPromptForTier(raw, 'brief', '');
  assert.match(brief, /盘面事实/);
  assert.doesNotMatch(brief, /次要推导|典籍正文|我的问题/);
  const standard = formatPromptForTier(raw, 'standard', '我的问题');
  assert.match(standard, /次要推导/);
  assert.match(standard, /我的问题/);
  assert.doesNotMatch(standard, /典籍正文/);
  assert.match(formatPromptForTier(raw, 'deep', '我的问题'), /典籍正文/);

  assert.equal(resolveResultQuestion('liuyao', { question: '原问题' }, ' 新问题 ', null), '新问题');
  assert.equal(resolveResultQuestion('liuyao', { question: '未指定具体问题' }, '',
    { mode: 'divination', activeMethod: 'liuyao', question: '上下文问题' }), '上下文问题');
});

test('prompt transformations inject a framework once and construct reprompt options and follow-ups', () => {
  const state = { currentCtx: null, questionDraft: '我适合什么职业方向？', promptDensityTier: 'standard' as const };
  const raw = '【盘面】\n盘面事实';
  const framed = transformResultPrompt(raw, 'bazi', state);
  assert.match(framed, /【指定解读框架：/);
  assert.equal(transformResultPrompt(framed, 'bazi', state).match(/【指定解读框架：/g)?.length, 1);
  assert.doesNotMatch(transformResultPrompt(raw, 'bazi', { ...state, promptDensityTier: 'brief' }), /【指定解读框架：/);
  assert.doesNotMatch(transformResultPrompt(raw, 'bazi', { ...state, promptDensityTier: 'deep' }), /【指定解读框架：/);

  const promptOptions = buildRepromptOptions('liuyao', '工作跳槽是否顺利？', DEFAULT_SUPPLEMENTARY_VALUES, true, { custom: 1 });
  assert.deepEqual(promptOptions, { custom: 1, includeClassics: true, liuyaoTemplate: 'shiye' });
  const timeBasis = { source: 'original' };
  const currentTime = '2026-06-01T00:00:00.000Z';
  const latestResult = { data: {}, timeBasis, promptOptions: { includeClassics: false } };
  const latestPayload = { outputLanguage: 'en' };
  assert.deepEqual(buildResultPageRepromptRequest('liuyao', '新问题', currentTime, { latestPayload, latestResult }, promptOptions), {
    method: 'liuyao', question: '新问题', result: {
      method: 'liuyao', currentTime, ...latestResult, outputLanguage: undefined,
    },
    outputLanguage: 'en', prompt: promptOptions,
  });
  const suggestions = buildPromptFollowUps('liuyao', latestResult, 'general', 2026);
  assert.equal(suggestions.length, 3);
  assert.deepEqual(Object.keys(suggestions[0]!), ['label', 'question', 'reason']);
  assert.deepEqual(buildPromptFollowUps('liuyao', null, 'general', 2026), []);
});

test('personal suyao prompt transformation routes directly without astrolabe-synastry remapping', () => {
  const suyaoPrompt = transformResultPrompt('【宿曜】\n本命宿资料', 'suyao', {
    currentCtx: { mode: 'personal', activeMethod: 'suyao', question: '' },
    questionDraft: '看看近况如何',
    promptDensityTier: 'standard',
  });
  assert.doesNotMatch(suyaoPrompt, /双人合盘关系/);
});

test('builtin AI mode defaults standard preset to brief without overriding explicit user presets', () => {
  assert.equal(resolveInitialPromptTier({ preset: 'standard', defaultTier: 'standard' }, true, true), 'brief');
  assert.equal(resolveInitialPromptTier({ preset: 'standard', defaultTier: 'standard' }, true, false), 'standard');
  assert.equal(resolveInitialPromptTier({ preset: 'classics', defaultTier: 'deep' }, true, true), 'deep');
  assert.equal(resolveInitialPromptTier({ preset: 'classics', defaultTier: 'deep' }, false, true), 'standard');
  assert.equal(resolveInitialPromptTier({ preset: 'custom', defaultTier: 'standard' }, true, true), 'standard');
});
