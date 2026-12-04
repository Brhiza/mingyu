import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { calculate, reprompt } from '../../src/core';
import { packRepromptToken } from '../../src/core/compact';
import { openVisualResultFromAgentAction, applyLocalAgentRecommendationAction } from '../../src/app/workspace-agent-actions';
import { createDefaultPersonalCase, loadCompatibilityRecords, upsertCompatibilityRecord } from '../../src/web/workspace/cases-store';

function setGlobal(t: TestContext, name: string, value: unknown) {
  const before = Object.getOwnPropertyDescriptor(globalThis, name);
  Object.defineProperty(globalThis, name, { configurable: true, value });
  t.after(() => {
    if (before) Object.defineProperty(globalThis, name, before);
    else Reflect.deleteProperty(globalThis, name);
  });
}

function memoryStorage(blockedWrites = false): Storage {
  const entries = new Map<string, string>();
  return {
    get length() { return entries.size; },
    clear: () => entries.clear(),
    getItem: (key) => entries.get(key) ?? null,
    key: (index) => [...entries.keys()][index] ?? null,
    removeItem: (key) => { entries.delete(key); },
    setItem: (key, value) => {
      if (blockedWrites) throw new DOMException('QuotaExceededError', 'QuotaExceededError');
      entries.set(key, value);
    },
  };
}

test('合盘记录使用不透明 ID 避免在 URL 中泄露双方出生资料，并保留本地查重', (t) => {
  setGlobal(t, 'localStorage', memoryStorage());
  const first = createDefaultPersonalCase({
    name: '甲测试', year: '1992', month: '07', day: '14',
    birthHour: '09', birthMinute: '35', longitude: 116.4074, latitude: 39.9042, timeZoneId: 'Asia/Shanghai',
  });
  const second = createDefaultPersonalCase({
    name: '乙测试', year: '1994', month: '11', day: '28',
    birthHour: '21', birthMinute: '18', longitude: 121.4737, latitude: 31.2304, timeZoneId: 'Asia/Singapore',
  });
  const created = upsertCompatibilityRecord(first, second, { relationship: 'career', method: 'bazi-synastry' });
  assert.match(created.id, /^compat_/);
  for (const sensitive of ['1992', '1994', '116.4', '121.4', '39.9', '31.2', 'Shanghai', 'Singapore', 'career']) {
    assert.equal(created.id.includes(sensitive), false, `id leaked ${sensitive}: ${created.id}`);
  }
  const deduplicated = upsertCompatibilityRecord(first, second, { relationship: 'career', method: 'ziwei-synastry' });
  assert.equal(deduplicated.id, created.id);
  assert.equal(loadCompatibilityRecords().length, 1);
});

test('合盘历史写入失败时保留提示，仍允许打开合盘结果页且不写入无效 recordId', async (t) => {
  setGlobal(t, 'localStorage', memoryStorage(true));
  const routes: Array<{ page: string; recordId?: string }> = [];
  let openedCompat = false;
  const profile = {
    year: 1995, month: 3, day: 15, gender: 'male', calendarType: 'solar',
    timeIndex: 4, timeKind: 'exact', hour: 7, minute: 26,
  } as const;
  await applyLocalAgentRecommendationAction({
    isCurrent: () => true,
    seededPerson: createDefaultPersonalCase(),
    compatRelationship: 'general',
    pendingChartQuestionRef: { current: '' },
    setPartnerSeed() {},
    setCompatRelationship() {},
    setCompatibilityMethod() {},
    setPreferredPersonalChartTab() {},
    openHomeTileWorkbench() { assert.fail('不应只打开工作台'); },
    async executeDivination() { assert.fail('不应走占卜入口'); },
    async quickExecuteHomeTile() { assert.fail('不应走快占'); },
    navigateToRoute(page, options) {
      routes.push({ page, recordId: options?.resultRef?.recordId });
    },
    async openResult(request) {
      openedCompat = request.mode === 'compatibility';
    },
  }, {
    method: 'bazi-synastry',
    query: '合盘测试',
    isTwoPerson: true,
    structured: {},
    profiles: [{ ...profile, name: '甲' }, { ...profile, name: '乙' }],
  });
  assert.equal(openedCompat, true);
  assert.equal(routes.length, 1);
  assert.equal(routes[0]?.page, 'result');
  assert.equal(routes[0]?.recordId, undefined);
  assert.equal(typeof openVisualResultFromAgentAction, 'function');
});

test('奇门范围与终身局追问拒绝缺失或篡改暗干', async () => {
  const rangeInput = {
    question: '合作推进如何？',
    currentTime: '2026-06-15T04:00:00Z',
    range: { start: '2024-02-19T03:00:00Z', end: '2024-02-19T05:00:00Z' },
    qimen: { scope: 'hour' as const },
  };
  const rangeResult = await calculate('qimen', rangeInput);
  const legacyRangeData = JSON.parse(JSON.stringify(rangeResult.data)) as {
    branches: Array<{ data: { jiuGongGe: Array<Record<string, unknown>> } }>;
  };
  for (const branch of legacyRangeData.branches) {
    for (const palace of branch.data.jiuGongGe) delete palace.anGan;
  }
  const incompleteRange = await packRepromptToken({ ...rangeResult, data: legacyRangeData });
  await assert.rejects(reprompt({ repromptToken: incompleteRange, question: '继续核对暗干' }),
    { code: 'REPROMPT_SNAPSHOT_TAMPERED' });
  const rangeToken = await packRepromptToken(rangeResult);
  const repromptedRange = await reprompt({
    method: 'qimen',
    repromptToken: rangeToken,
    question: '请分时段总结关键门星',
    currentTime: '2026-06-15T04:00:00Z',
  });
  assert.ok(repromptedRange.prompt.text.includes('【时间范围】'));

  const tamperedRangeData = JSON.parse(JSON.stringify(rangeResult.data)) as {
    branches: Array<{ data: { jiuGongGe: Array<{ anGan: { stem: string } }> } }>;
  };
  tamperedRangeData.branches[0]!.data.jiuGongGe[0]!.anGan.stem = '乙';
  const tamperedRangeToken = await packRepromptToken({ ...rangeResult, data: tamperedRangeData });
  await assert.rejects(() => reprompt({
    method: 'qimen',
    repromptToken: tamperedRangeToken,
    question: '追问',
    currentTime: '2026-06-15T04:00:00Z',
  }), { code: 'REPROMPT_SNAPSHOT_TAMPERED' });

  const lifetimeInput = {
    question: '一生事业脉络如何？',
    currentTime: '2026-06-15T04:00:00Z',
    birth: { year: 1990, month: 5, day: 15, hour: 14, minute: 30, second: 0, timezone: 8 },
  };
  const lifetimeResult = await calculate('qimen-lifetime', lifetimeInput);
  const legacyLifetimeData = JSON.parse(JSON.stringify(lifetimeResult.data)) as {
    baseChart: {
      jiuGongGe: Array<Record<string, unknown>>;
      evidenceAnalysis?: { candidates?: Array<{ palace?: Record<string, unknown> }> };
    };
  };
  for (const palace of legacyLifetimeData.baseChart.jiuGongGe) delete palace.anGan;
  for (const candidate of legacyLifetimeData.baseChart.evidenceAnalysis?.candidates ?? []) {
    if (candidate.palace) delete candidate.palace.anGan;
  }
  const incompleteLifetime = await packRepromptToken({ ...lifetimeResult, data: legacyLifetimeData });
  await assert.rejects(reprompt({ repromptToken: incompleteLifetime, question: '继续核对暗干' }),
    { code: 'REPROMPT_SNAPSHOT_TAMPERED' });
  const lifetimeToken = await packRepromptToken(lifetimeResult);
  const repromptedLifetime = await reprompt({
    method: 'qimen-lifetime',
    repromptToken: lifetimeToken,
    question: '结合阶段继续解读',
    currentTime: '2026-06-15T04:00:00Z',
  });
  assert.ok(repromptedLifetime.prompt.text.includes('【问题】'));

  const tamperedLifetimeData = JSON.parse(JSON.stringify(lifetimeResult.data)) as {
    baseChart: { jiuGongGe: Array<{ anGan: { stem: string } }> };
  };
  tamperedLifetimeData.baseChart.jiuGongGe[0]!.anGan.stem = '丙';
  const tamperedLifetimeToken = await packRepromptToken({ ...lifetimeResult, data: tamperedLifetimeData });
  await assert.rejects(() => reprompt({
    method: 'qimen-lifetime',
    repromptToken: tamperedLifetimeToken,
    question: '追问',
    currentTime: '2026-06-15T04:00:00Z',
  }), { code: 'REPROMPT_SNAPSHOT_TAMPERED' });
});
