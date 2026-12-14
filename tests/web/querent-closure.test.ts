import assert from 'node:assert/strict';
import test from 'node:test';
import { loadBrowserStyles } from './render-board';

test('历史关联不隐式入题。同题保留原话，换题、取消、代问及生日冲突不回流预选', async t => {
  loadBrowserStyles(t);
  const { createResultState, hydrateResultState } = await import('../../src/app/components/result/result-state');
  const { repromptResult } = await import('../../src/app/components/result/result-calculation-flow');
  const { calculate } = await import('../../src/core');
  const state = createResultState();
  const ctx = {
    mode: 'divination', activeMethod: 'liuyao', restoredFromHistory: true,
    supplementaryInfo: JSON.stringify({ gender: '男', birthDate: '1990-01-01', birthYear: '1990' }),
  } as const;
  const q = '问关系如何';
  const compose = () => state.buildComposedQuestion('liuyao');
  hydrateResultState(state, { ...ctx, question: q });
  assert.equal(state.supplementary.pendingBackground, true);
  assert.equal(compose(), q);
  state.supplementary.pendingBackground = false;
  assert.equal(compose(), q + '\n\n【求测背景】性别：男｜出生日期：1990-01-01');
  for (const question of ['我是女，问感情好吗？', '本人男，1998年出生，问感情如何？', '替女友问婚姻']) {
    state.questionDraft = question;
    assert.equal(compose(), question);
  }
  const raw = q + '\n【求测背景】性别:女|出生年:1988年|所问对象:自己以外的人';
  hydrateResultState(state, { ...ctx, question: raw });
  assert.equal(compose(), raw);
  state.questionDraft = '丢失的护照在哪里？';
  state.supplementary.pendingBackground = true;
  assert.equal(compose(), state.questionDraft);
  const payload = { question: '工作如何', currentTime: '2026-06-01T00:00:00Z', prompt: { schools: ['bushizhengzong'] } };
  const source = await calculate('liuyao', payload);
  const ask = (question: string) => repromptResult(state, source, payload, 'liuyao', question, new AbortController().signal);
  const auto = (await ask(compose())).result;
  assert.equal(auto.readingOptions?.topicId, undefined);
  assert.deepEqual(auto.readingOptions?.schools, payload.prompt.schools);
  assert.match(auto.prompt!.text, /护照/);
  state.schoolOverride = { schools: payload.prompt.schools, topicId: 'career' };
  const specified = (await ask('感情与事业如何')).result;
  assert.equal(specified.readingOptions?.topicId, 'career');
  assert.deepEqual(specified.data, source.data);
});
