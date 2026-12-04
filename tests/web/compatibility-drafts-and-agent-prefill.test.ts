import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test, { type TestContext } from 'node:test';

import { createDefaultPersonalCase } from '../../src/web/workspace/cases-store';
import { shouldClearCompatibilityEditSelf } from '../../src/app/hooks/useWorkspaceNavigation';
import { applyLocalAgentRecommendationAction, type AgentActionDeps } from '../../src/app/workspace-agent-actions';

function ignoreCss(t: TestContext) {
  const hook = registerHooks({
    load(url, context, nextLoad) {
      return url.endsWith('.css') ? { format: 'module', source: '', shortCircuit: true } : nextLoad(url, context);
    },
  });
  t.after(() => hook.deregister());
}

test('从已保存合盘进入配偶时辰逆推时不清空第一人草稿，离开至其他页才清理', () => {
  assert.equal(shouldClearCompatibilityEditSelf('chart-input', 'time-reverse'), false);
  assert.equal(shouldClearCompatibilityEditSelf('time-reverse', 'chart-input', 'compatibility'), false);
  assert.equal(shouldClearCompatibilityEditSelf('chart-input', 'chart-input', 'compatibility'), false);

  assert.equal(shouldClearCompatibilityEditSelf('time-reverse', 'chart-input', 'bazi'), true);
  assert.equal(shouldClearCompatibilityEditSelf('time-reverse', 'home'), true);
  assert.equal(shouldClearCompatibilityEditSelf('chart-input', 'chart-input', 'bazi'), true);
  assert.equal(shouldClearCompatibilityEditSelf('chart-input', 'result', 'compatibility'), true);

  assert.equal(shouldClearCompatibilityEditSelf('result', 'chart-input', 'compatibility'), false);
});

test('助手待预填提问按目标表单隔离，跳去黄历后不再串填到后续打开的塔罗表单', async (t) => {
  ignoreCss(t);
  const { consumePendingDivinationQuestion } = await import('../../src/app/views/DivinationInputView');

  const workbenchCalls: string[] = [];
  const pendingChartQuestionRef = { current: '' };
  const pendingDivinationQuestionRef: AgentActionDeps['pendingDivinationQuestionRef'] = { current: null };
  const deps: AgentActionDeps = {
    isCurrent: () => true,
    seededPerson: createDefaultPersonalCase(),
    compatRelationship: 'general',
    pendingChartQuestionRef,
    pendingDivinationQuestionRef,
    setPartnerSeed() {},
    setCompatRelationship() {},
    setCompatibilityMethod() {},
    setPreferredPersonalChartTab() {},
    openHomeTileWorkbench(itemId) { workbenchCalls.push(itemId); },
    async executeDivination() {},
    async quickExecuteHomeTile() {},
    navigateToRoute() {},
    async openResult() {},
  };

  await applyLocalAgentRecommendationAction(deps, {
    method: 'almanac',
    query: '下周哪天适合搬家入宅？',
    profiles: [],
    structured: {},
    isTwoPerson: false,
  });
  assert.deepEqual(workbenchCalls, ['almanac']);
  assert.equal(pendingChartQuestionRef.current, '');
  assert.equal(pendingDivinationQuestionRef.current, null);
  assert.equal(consumePendingDivinationQuestion(pendingDivinationQuestionRef, 'tarot'), null);

  await applyLocalAgentRecommendationAction(deps, {
    method: 'horary',
    query: '这笔合同能否顺利签下？',
    profiles: [],
    structured: {},
    isTwoPerson: false,
  });
  assert.deepEqual(pendingDivinationQuestionRef.current, {
    method: 'horary',
    text: '这笔合同能否顺利签下？',
  });
  assert.equal(consumePendingDivinationQuestion(pendingDivinationQuestionRef, 'tarot'), null);
  assert.equal(pendingDivinationQuestionRef.current, null);

  pendingDivinationQuestionRef.current = { method: 'horary', text: '这笔合同能否顺利签下？' };
  assert.equal(
    consumePendingDivinationQuestion(pendingDivinationQuestionRef, 'horary'),
    '这笔合同能否顺利签下？',
  );
  assert.equal(pendingDivinationQuestionRef.current, null);
});
