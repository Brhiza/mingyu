import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { calculate, reprompt } from '../src/core';
import { packRepromptToken } from '../src/compact';
import { openVisualResultFromAgentAction, applyLocalAgentRecommendationAction } from '../src/app/workspace-agent-actions';
import { createDefaultPersonalCase, loadCompatibilityRecords, upsertCompatibilityRecord } from '../src/v2-ui/cases-store';
import { toHistoricalSitMeasurement } from '../src/systems/compass';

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

test('R3-1: 合盘记录使用不透明 ID 避免在 URL 中泄露双方出生资料，并保留本地查重', (t) => {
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

test('R3-2: 合盘历史写入失败时保留提示，仍允许打开合盘结果页且不写入无效 recordId', async (t) => {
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

test('R3-3: 奇门范围与终身局兼容无暗干旧快照，并拒绝篡改过的有暗干或旧快照', async () => {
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
  const rangeToken = await packRepromptToken({ ...rangeResult, data: legacyRangeData });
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
  const lifetimeToken = await packRepromptToken({ ...lifetimeResult, data: legacyLifetimeData });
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

test('R3-4: 住宅风水旧快照在单一命卦无玄空时保留分号吉方分隔并拒绝篡改', async () => {
  const input = {
    question: '厨房与主卧方位如何取舍？',
    person: { kind: 'gua' as const, mingGua: '震' as const },
    orientation: { kind: 'mountain' as const, sitMountain: '子' },
  };
  const result = await calculate('residential', input);
  const legacyData = JSON.parse(JSON.stringify(result.data)) as {
    advice: string[];
    bazhai: Record<string, unknown>;
  };
  legacyData.advice = legacyData.advice.map((line) =>
    line.startsWith('再看人宅：')
      ? line.replace(/命卦较利方位可参考 ([^。]+)/u, (_all, dirs: string) => `命卦较利方位可参考 ${dirs.replaceAll('、', '；')}`)
      : line,
  );
  const token = await packRepromptToken({ ...result, data: legacyData });
  const followed = await reprompt({ method: 'residential', repromptToken: token, question: '重点看伏位' });
  assert.ok(followed.prompt.text.includes('【合参要点】'));

  const tampered = JSON.parse(JSON.stringify(legacyData)) as { advice: string[] };
  tampered.advice[0] = '篡改后的建议。';
  const tamperedToken = await packRepromptToken({ ...result, data: tampered });
  await assert.rejects(() => reprompt({
    method: 'residential',
    repromptToken: tamperedToken,
    question: '追问',
  }), { code: 'REPROMPT_SNAPSHOT_TAMPERED' });
});

test('R3-5: 独立玄空旧度数快照兼容缺省 jianXiang/isCenterReading，且拒绝篡改度数', async () => {
  const input = {
    question: '正北坐山九运走势如何？',
    construction: { year: 2024 },
    orientation: { kind: 'degree' as const, reading: 'sit' as const, degree: 0, northReference: 'true' as const },
  };
  const result = await calculate('xuankong', input);
  const current = result.data as {
    measurement: Parameters<typeof toHistoricalSitMeasurement>[0];
    charts: Array<Record<string, unknown>>;
    limitation: string;
  };
  const legacyData = JSON.parse(JSON.stringify(current)) as typeof current;
  legacyData.measurement = toHistoricalSitMeasurement(current.measurement);
  for (const chart of legacyData.charts) delete chart.isCenterReading;

  const token = await packRepromptToken({ ...result, data: legacyData });
  const followed = await reprompt({ method: 'xuankong', repromptToken: token, question: '九运财位在哪' });
  assert.ok(followed.prompt.text.includes('【玄空飞星】'));

  const tampered = JSON.parse(JSON.stringify(legacyData)) as { measurement: { correctedDegree: number } };
  tampered.measurement.correctedDegree = 15;
  const tamperedToken = await packRepromptToken({ ...result, data: tampered });
  await assert.rejects(() => reprompt({
    method: 'xuankong',
    repromptToken: tamperedToken,
    question: '追问',
  }), { code: 'REPROMPT_SNAPSHOT_TAMPERED' });
});

test('R3-6: 西洋星盘旧天象 sky_aspect 快照允许省略日月相位，新快照缺少日月相位仍拒收', async () => {
  const input = {
    question: '近期日月天象节奏如何？',
    birth: { year: 1995, month: 3, day: 15, hour: 12, minute: 0, second: 0, latitude: 39.9, longitude: 116.4, timezone: 8 },
    flow: {
      reference: { kind: 'day' as const, year: 2026, month: 8, day: 1 },
      period: {
        start: '2026-08-01T00:00:00.000Z',
        end: '2026-08-07T00:00:00.000Z',
        bodies: ['sun' as const, 'moon' as const],
        kinds: ['sky_aspect' as const],
      },
    },
  };
  const result = await calculate('astrolabe', input);
  const modern = JSON.parse(JSON.stringify(result.data)) as {
    classicalDignities?: unknown;
    flow: { period: { events: Array<{ kind: string; moving?: string; target?: string }> } };
  };
  assert.ok(modern.flow.period.events.length >= 1, '2026-08-01..07 应包含至少 1 个日月 sky_aspect 事件');

  const legacyData = JSON.parse(JSON.stringify(modern)) as typeof modern;
  delete legacyData.classicalDignities;
  legacyData.flow.period.events = legacyData.flow.period.events.filter(
    (e) => !(e.kind === 'sky_aspect' && ((e.moving === 'moon' && e.target === 'sun') || (e.moving === 'sun' && e.target === 'moon'))),
  );
  const legacyToken = await packRepromptToken({ ...result, data: legacyData });
  const followed = await reprompt({ method: 'astrolabe', repromptToken: legacyToken, question: '回顾天象窗口' });
  assert.ok(followed.prompt.text.includes('【问题】'));

  const tamperedModern = JSON.parse(JSON.stringify(modern)) as typeof modern;
  tamperedModern.flow.period.events = [];
  const tamperedToken = await packRepromptToken({ ...result, data: tamperedModern });
  await assert.rejects(() => reprompt({
    method: 'astrolabe',
    repromptToken: tamperedToken,
    question: '追问',
  }), { code: 'REPROMPT_SNAPSHOT_TAMPERED' });
});
