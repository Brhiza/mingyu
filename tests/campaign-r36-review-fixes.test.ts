import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test, { type TestContext } from 'node:test';
import { calculate, reprompt } from '../src/core';
import { calculateHistoricalHoraryData, calculateHoraryData } from '../src/systems/horary';
import { createDefaultPersonalCase } from '../src/v2-ui/cases-store';
import { shouldClearCompatibilityEditSelf } from '../src/app/hooks/useWorkspaceNavigation';
import { applyLocalAgentRecommendationAction, type AgentActionDeps } from '../src/app/workspace-agent-actions';

function ignoreCss(t: TestContext) {
  const hook = registerHooks({
    load(url, context, nextLoad) {
      return url.endsWith('.css') ? { format: 'module', source: '', shortCircuit: true } : nextLoad(url, context);
    },
  });
  t.after(() => hook.deregister());
}

test('R36-1: 极区边界历史卜卦盘使用旧版日出求解器核验行星时并保留追问，新盘伪造 null 仍拒收', async () => {
  const input = {
    question: '极区边界行星时历史档案',
    divinationTime: '2024-07-30T00:00:00Z',
    horary: {
      latitude: 69.6492,
      longitude: 18.9553,
      quesitedHouse: 7,
      houseSystem: 'regiomontanus' as const,
    },
  };

  const current = await calculate('horary', input);
  const currentData = current.data as {
    planetaryHourWeekdayBasis?: unknown;
    planetaryHour: { hour: number } | null;
  };
  assert.ok(currentData.planetaryHourWeekdayBasis);
  assert.equal(currentData.planetaryHour?.hour, 24);

  const archivedChart = calculateHistoricalHoraryData({
    divinationTime: input.divinationTime,
    horary: { ...input.horary },
  });
  assert.equal(archivedChart.planetaryHour, null);

  const archivedResumed = await reprompt({
    method: 'horary',
    result: { ...current, data: archivedChart },
    question: '请根据原存档复核',
  });
  assert.match(archivedResumed.prompt.text, /请根据原存档复核/);

  const preUpgradePolar = { ...current, data: calculateHoraryData(current.data.input, true) } as typeof current & {
    data: {
      planetaryHourWeekdayBasis?: unknown;
      planetaryHour: unknown;
      radicality: unknown;
      strictures: unknown[];
    };
  };
  delete preUpgradePolar.data.planetaryHourWeekdayBasis;
  preUpgradePolar.data.planetaryHour = null;
  preUpgradePolar.data.radicality = archivedChart.radicality;
  preUpgradePolar.data.strictures = archivedChart.strictures;
  const modernArchivedResumed = await reprompt({
    method: 'horary',
    result: preUpgradePolar,
    question: '请核验升级前现代星历极区盘',
  });
  assert.match(modernArchivedResumed.prompt.text, /请核验升级前现代星历极区盘/);

  const tamperedCurrent = structuredClone(current) as typeof current & {
    data: { planetaryHour: unknown };
  };
  tamperedCurrent.data.planetaryHour = null;
  await assert.rejects(
    () => reprompt({ method: 'horary', result: tamperedCurrent, question: '篡改新盘行星时应拒收' }),
    /不一致|REPROMPT_SNAPSHOT_TAMPERED/,
  );
});

test('R36-2: 从已保存合盘进入配偶时辰逆推时不清空第一人草稿，离开至其他页才清理', () => {
  assert.equal(shouldClearCompatibilityEditSelf('chart-input', 'time-reverse'), false);
  assert.equal(shouldClearCompatibilityEditSelf('time-reverse', 'chart-input', 'compatibility'), false);
  assert.equal(shouldClearCompatibilityEditSelf('chart-input', 'chart-input', 'compatibility'), false);

  assert.equal(shouldClearCompatibilityEditSelf('time-reverse', 'chart-input', 'bazi'), true);
  assert.equal(shouldClearCompatibilityEditSelf('time-reverse', 'home'), true);
  assert.equal(shouldClearCompatibilityEditSelf('chart-input', 'chart-input', 'bazi'), true);
  assert.equal(shouldClearCompatibilityEditSelf('chart-input', 'result', 'compatibility'), true);

  assert.equal(shouldClearCompatibilityEditSelf('result', 'chart-input', 'compatibility'), false);
});

test('R36-3: 助手待预填提问按目标表单隔离，跳去黄历后不再串填到后续打开的塔罗表单', async (t) => {
  ignoreCss(t);
  const { consumePendingDivinationQuestion } = await import('../src/app/views/DivinationInputView');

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
