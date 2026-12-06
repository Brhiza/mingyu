import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { CandidateRow } from '../../src/app/components/person/BaziReverseCandidate';
import { resolveTimeReversePatch } from '../../src/app/hooks/time-reverse-persistence';
import { calculate, reprompt } from '../../src/core';
import { extractBirthProfiles } from '../../src/router-model/birth-extractor';
import { inferFortuneScope } from '../../src/router-model/fortune-scope';
import { runLocalAgentPlan } from '../../src/router-model/local-agent';
import { runAgentTurn } from '../../src/web/web-agent';
import { DEFAULT_GLOBAL_RULES } from '../../src/web/web-settings';
import { buildCompatibilityChartPayload, buildPersonalChartPayload } from '../../src/web/workspace/chart-payloads';
import { importLocalDataBackupAsync } from '../../src/web/workspace/data-backup';
import { COMPATIBILITY_RECORDS_STORAGE_KEY, createDefaultPersonalCase, decodePersonalCase, DIVINATION_RECORDS_STORAGE_KEY, PERSONAL_CASES_STORAGE_KEY } from '../../src/web/workspace/case-codec';
import { encodeBackupPayload } from '../../src/web/workspace/workspace-migrations';
import { importLegacySydfDataAsync } from '../../src/web/workspace/legacy-sydf-import';
import { normalizeCompatibilityPayload } from '../../src/web/workspace/multi-compat';
import { runMultiHecan, type HecanComputedEntry } from '../../src/web/workspace/multi-hecan';
import { computeTimeReverseCandidates, createEmptyTimeReverseDraft } from '../../src/web/workspace/time-reverse';

function memoryStorage(initial: Record<string, string> = {}): Storage {
  const values = new Map(Object.entries(initial));
  return {
    get length() { return values.size; },
    clear: () => values.clear(),
    getItem: (key) => values.get(key) ?? null,
    key: (index) => [...values.keys()][index] ?? null,
    removeItem: (key) => { values.delete(key); },
    setItem: (key, value) => { values.set(key, String(value)); },
  };
}

const date = { year: 1990, month: 6, day: 15 };
const clock = { kind: 'exact' as const, hour: 23, minute: 30, second: 0 };
const birth = { ...date, timezone: 8, clock };
const question = '请按实际盘面分析。';
const rules = { ziHourMode: 'split-zi', nightZiStemMode: 'next-day' } as const;
const person = createDefaultPersonalCase({
  id: 'r4-person', name: '林明', gender: 'female', year: '1990', month: '6', day: '15',
  timeIndex: 12, birthHour: '23', birthMinute: '30', birthSecond: '0', timezone: 8,
});

test('旧史可迁移 daily、bazi 与 type/timestamp，并按源键验证后清理', async () => {
  const daily = { id: 'daily', kind: 'daily', createdAt: '2024-02-01T12:00:00Z', result: { title: '每日运势' } };
  const bazi = { id: 'bazi', kind: 'bazi', createdAt: '2024-02-02T12:00:00Z' };
  const sydf = { id: 'tarot', type: 'tarot', timestamp: Date.parse('2024-02-03T12:00:00Z') };
  const unmapped = JSON.stringify([{ id: 'unknown', kind: 'unsupported' }]);
  const storage = memoryStorage({
    'shiyue-history': JSON.stringify([daily, bazi]),
    'sydf-history': JSON.stringify([sydf]),
    'guangxing-history': unmapped,
  });
  const report = await importLegacySydfDataAsync({ storage });
  const records = JSON.parse(storage.getItem(DIVINATION_RECORDS_STORAGE_KEY)!);
  assert.equal(report.historyAdded, 3);
  assert.deepEqual(records.map(({ method }: { method: string }) => method).sort(), ['bazi', 'fortune', 'tarot']);
  assert.equal(records.find(({ id }: { id: string }) => id === 'tarot').createdAt, '2024-02-03T12:00:00.000Z');
  assert.equal(storage.getItem('shiyue-history'), null);
  assert.equal(storage.getItem('sydf-history'), null);
  assert.equal(storage.getItem('guangxing-history'), unmapped);
});

test('旧史部分失败、相同 ID 内容冲突及零新增均保留源键', async () => {
  const existing = { id: 'shared', kind: 'bazi', createdAt: '2024-02-01T12:00:00Z', question };
  const storage = memoryStorage({ 'shiyue-history': JSON.stringify([existing]) });
  assert.equal((await importLegacySydfDataAsync({ storage, cleanupLegacy: false })).historyAdded, 1);
  const identical = await importLegacySydfDataAsync({ storage });
  assert.equal(identical.historyAdded, 0);
  assert.equal(identical.legacyKeysCleaned, false);
  assert.equal(storage.getItem('shiyue-history'), JSON.stringify([existing]));

  const conflict = JSON.stringify([{ ...existing, result: { title: '另一份盘面' } }, { ...existing, id: 'new' }]);
  const partial = JSON.stringify([null, { ...existing, id: 'partial' }]);
  storage.setItem('sydf-history', conflict);
  storage.setItem('guangxing-history', partial);
  const report = await importLegacySydfDataAsync({ storage });
  assert.equal(report.historyAdded, 2);
  assert.equal(report.historyConflicts, 1);
  assert.equal(storage.getItem('shiyue-history'), null);
  assert.equal(storage.getItem('sydf-history'), conflict);
  assert.equal(storage.getItem('guangxing-history'), partial);
});

test('同一旧史键内重复 ID 的不同内容不会随成功写入的首条被清理', async () => {
  const row = { id: 'duplicate', kind: 'daily', timestamp: Date.parse('2024-02-03T12:00:00Z') };
  const raw = JSON.stringify([row, { ...row, payload: '另一份原盘' }]);
  const storage = memoryStorage({ 'shiyue-history': raw });
  const report = await importLegacySydfDataAsync({ storage });
  assert.equal(report.historyAdded, 1);
  assert.equal(report.historyConflicts, 1);
  assert.equal(storage.getItem('shiyue-history'), raw);
});

test('历史写入失败时保留源键', async () => {
  const raw = JSON.stringify([{ id: 'write-fail', kind: 'bazi' }]);
  const storage = memoryStorage({ 'shiyue-history': raw });
  const setItem = storage.setItem;
  storage.setItem = (key, value) => {
    if (key === DIVINATION_RECORDS_STORAGE_KEY) throw new Error('storage full');
    setItem(key, value);
  };
  const report = await importLegacySydfDataAsync({ storage });
  assert.equal(report.historyAdded, 0);
  assert.ok(report.failedItems.includes(DIVINATION_RECORDS_STORAGE_KEY));
  assert.equal(storage.getItem('shiyue-history'), raw);
});

test('四柱反推候选通过回填与存档保留分子时规则，旧候选仍可生成载荷', async () => {
  const natal = await calculate('bazi', { birth, question, rules });
  const chart = natal.data.chart!;
  const pillars = {
    year: chart.pillars.year.ganZhi, month: chart.pillars.month.ganZhi,
    day: chart.pillars.day.ganZhi, hour: chart.pillars.hour.ganZhi,
  };
  const reversed = await calculate('bazi-reverse', { pillars, startYear: 1990, endYear: 1990, rules });
  const candidate = reversed.data.candidates.find(({ start }) => start.startsWith('1990-06-15T23:'));
  assert.ok(candidate?.birthRange);
  const selections: Array<Parameters<Parameters<typeof CandidateRow>[0]['onSelect']>[0]> = [];
  const row = CandidateRow({ item: candidate, index: 0, pillars, onSelect: (selection) => selections.push(selection) });
  row.props.children[1].props.onClick();
  const selected = selections[0]!;
  const saved = decodePersonalCase(JSON.parse(JSON.stringify({ ...person, ...selected, reverseSource: selected.source })), true);
  assert.ok(saved);
  const payload = buildPersonalChartPayload(saved, 'bazi');
  assert.deepEqual((payload.birthRange as { rules?: unknown }).rules, rules);
  const result = await calculate('bazi', payload);
  assert.ok(result.data.unknown!.segments.every(({ pillars: actual }) => actual.day.ganZhi === pillars.day));

  const legacySource = { ...selected.source, rules: undefined };
  const legacy = buildPersonalChartPayload({ ...saved, reverseSource: legacySource }, 'bazi');
  assert.equal(Object.hasOwn(legacy.birthRange as object, 'rules'), false);
});

test('逆推计算与档案回填保留明确关闭的真太阳时设置', async () => {
  const civilPerson = { ...person, longitude: 104.0665, latitude: 30.5728, birthPlace: '四川省 成都市', useTrueSolarTime: false };
  const { known } = createEmptyTimeReverseDraft(civilPerson);
  assert.equal(known.useTrueSolarTime, false);
  const result = await computeTimeReverseCandidates(known);
  assert.ok(result?.candidates.length);
  assert.equal(result.known?.useTrueSolarTime, false);
  assert.ok(result.candidates.every(({ birthRange }) => birthRange.timeStandard === 'civil'));
  const selectedCandidate = result.candidates[0]!;
  const patch = await resolveTimeReversePatch(civilPerson, { ...result.known!, selectedCandidate }, selectedCandidate.shichenIndex);
  assert.equal(patch.useTrueSolarTime, false);
  assert.equal(patch.longitude, civilPerson.longitude);

  const solarResult = await computeTimeReverseCandidates({ ...known, useTrueSolarTime: true });
  assert.ok(solarResult?.candidates.length);
  assert.ok(solarResult.candidates.every(({ birthRange }) => birthRange.timeStandard === 'true-solar'));
});

test('外貌、事件和补充说明均接入提示词修订检查', async () => {
  const page = await readFile(new URL('../../src/app/components/TimeReversePage.tsx', import.meta.url), 'utf8');
  assert.match(page, /promptRevision\.current\+\+/);
  assert.match(page, /updateDraft = [\s\S]*?setDraft\([^\n]+\n\s*invalidatePrompt\(\)/);
  assert.match(page, /updateProfile=\{\(patch\) => updateDraft\('profile', patch\)\}/);
  assert.match(page, /updateMilestones = .*updateDraft\('milestones', patch\)/);
  assert.match(page, /extraNote: event\.target\.value[^\n]*\n\s*invalidatePrompt\(\)/);
  assert.match(page, /const submitPromptRevision = promptRevision\.current/);
  assert.match(page, /setIsDirtySinceGenerate\(submitPromptRevision !== promptRevision\.current\)/);
  assert.match(page, /reusePrompt && !isDirtySinceGenerate/);
});

test('玛雅个人盘和合盘均保留已知时分秒及时区并区分闰日正午', async () => {
  const morning = createDefaultPersonalCase({
    ...person, year: '2000', month: '2', day: '29', timeIndex: 4,
    birthHour: '8', birthMinute: '12', birthSecond: '34', timezone: 8,
  });
  const afternoon = { ...morning, timeIndex: 7, birthHour: '13', timeZoneId: 'Asia/Shanghai' };
  const time = { hour: 8, minute: 12, second: 34 };
  const morningPayload = buildPersonalChartPayload(morning, 'maya', question, { flowYear: 2026 });
  assert.deepEqual(morningPayload.person1, { name: person.name, year: 2000, month: 2, day: 29, ...time, timezone: 8 });
  assert.equal((await calculate('maya', morningPayload)).data.kin, 211);
  assert.equal((await calculate('maya', buildPersonalChartPayload(afternoon, 'maya'))).data.kin, 212);
  const pair = buildCompatibilityChartPayload(morning, afternoon, 'maya', question, { flowYear: 2026 });
  assert.deepEqual(pair.person2, {
    name: person.name, year: 2000, month: 2, day: 29, ...time, hour: 13, timeZoneId: 'Asia/Shanghai',
  });
  const synastry = await calculate('maya', pair);
  assert.equal(synastry.data.composite?.partnerKin, 212);
  const unknown = await calculate('maya', buildPersonalChartPayload({ ...morning, timeIndex: 'unknown' }, 'maya'));
  assert.deepEqual(unknown.data.natalKinCandidates?.map(({ kin }) => kin), [211, 212]);
});

test('八字合盘将显式与全局规则贯穿精确盘、候选组合及追问', async () => {
  const settings = structuredClone(DEFAULT_GLOBAL_RULES);
  settings.bazi.ziHourMode = 'split-zi';
  settings.bazi.nightZiStemMode = 'current-day';
  const raw = buildCompatibilityChartPayload(person, person, 'bazi-synastry', question, {
    flowYear: null, syncYears: null, referenceTime: '2026-06-15T12:00:00+08:00',
  });
  const payload = normalizeCompatibilityPayload('bazi-synastry', { ...raw, rules: { nightZiStemMode: 'next-day' } }, false, settings);
  assert.deepEqual(payload.rules, rules);
  const exact = await calculate('bazi-synastry', payload);
  const single = await calculate('bazi', { birth, question, rules });
  assert.deepEqual(exact.data.input.rules, rules);
  assert.deepEqual(exact.data.charts.person1?.pillars, single.data.chart?.pillars);

  const unknown = { ...birth, clock: { kind: 'shichen' as const, index: 12 } };
  const inRange = await calculate('bazi', { birth: unknown, question, rules });
  const ranged = await calculate('bazi-synastry', { question, person1: unknown, person2: unknown, rules });
  assert.ok(ranged.data.candidateComparison?.total);
  assert.deepEqual(ranged.data.candidates.person1.map(({ pillars }) => pillars.day),
    inRange.data.unknown?.segments.map(({ pillars }) => pillars.day.ganZhi));
  const followup = await reprompt({ method: 'bazi-synastry', result: JSON.parse(JSON.stringify(ranged)), question: '追问双方候选。' });
  assert.match(followup.prompt.text, /追问双方候选/);
});

test('合参跳过无法定位或越界的出生地，地点可解析时沿用真实坐标', async () => {
  const systems = ['astrolabe', 'qizheng', 'vedic'] as const;
  const missing = await runMultiHecan({
    person: { ...person, birthPlace: 'UnresolvedTownQZX' }, selectedSystems: systems, question,
    options: { missingLocationPolicy: 'skip-coord-systems' },
  });
  assert.deepEqual(missing.omitted.map(({ id }) => id).sort(), [...systems].sort());
  const invalid = await runMultiHecan({
    person: { ...person, latitude: 91, longitude: 181 }, selectedSystems: ['astrolabe'], question,
  });
  assert.equal(invalid.omitted[0]?.id, 'astrolabe');
  const valid = await runMultiHecan({
    person: { ...person, birthPlace: '四川省 成都市' }, selectedSystems: ['astrolabe'], question,
    options: { missingLocationPolicy: 'skip-coord-systems' },
  });
  assert.equal(valid.omitted.length, 0);
  const chartBirth = valid.computedMap.astrolabe?.payload.birth as { longitude: number };
  assert.ok(chartBirth.longitude > 103 && chartBirth.longitude < 105);
});

test('同盘换问题时合参重新计算八字流日与子提示词', async () => {
  const cache = new Map<string, HecanComputedEntry>();
  const config = {
    person, selectedSystems: ['bazi', 'ziwei'] as const,
    options: { cache, referenceTime: '2026-02-01T12:00:00+08:00' },
  };
  const first = await runMultiHecan({ ...config, question: '3月1日到3月5日每天运势' });
  const second = await runMultiHecan({ ...config, question: '4月1日到4月5日每天运势' });
  assert.equal(cache.size, 4);
  for (const method of config.selectedSystems) {
    assert.match(second.computedMap[method]!.result.prompt!.text, /4月1日到4月5日每天运势/);
    assert.notEqual(first.computedMap[method], second.computedMap[method]);
    assert.equal(second.computedMap[method]!.result.data, first.computedMap[method]!.result.data);
  }
  const march = first.computedMap.bazi!.result.prompt!.text;
  const april = second.computedMap.bazi!.result.prompt!.text;
  assert.match(march.split('\n').find((line) => line.startsWith('流日：')) ?? '', /3\/5/);
  const aprilDays = april.split('\n').find((line) => line.startsWith('流日：')) ?? '';
  assert.match(aprilDays, /4\/5/);
  assert.doesNotMatch(aprilDays, /3\/5/);
  const repeated = await runMultiHecan({ ...config, selectedSystems: ['bazi'], question: '4月1日到4月5日每天运势' });
  assert.equal(repeated.computedMap.bazi, second.computedMap.bazi);
  assert.equal(cache.size, 4);
});

test('连续日期优先于整月，去年和明年按指定参考年锚定', () => {
  const reference = { year: 2026, month: 2, day: 1 };
  const scope = (text: string) => inferFortuneScope(text, undefined, reference);
  const range = scope('3月1日到3月5日每天运势');
  assert.equal(range.focus, 'explicit-dates');
  assert.deepEqual(range.dates, [1, 2, 3, 4, 5].map((day) => ({ year: 2026, month: 3, day })));
  assert.deepEqual(scope('明年12月30日到1月2日每天运势').dates, [
    { year: 2027, month: 12, day: 30 }, { year: 2027, month: 12, day: 31 },
    { year: 2028, month: 1, day: 1 }, { year: 2028, month: 1, day: 2 },
  ]);
  assert.deepEqual(scope('2027-03-01至2027-03-05每日运势').dates, [1, 2, 3, 4, 5].map((day) => ({ year: 2027, month: 3, day })));
  assert.deepEqual(scope('去年10月31日财运').anchorDate, { year: 2025, month: 10, day: 31 });
  assert.deepEqual(scope('明年运势').explicitYears, [2027]);
  assert.deepEqual(scope('去年运势').explicitYears, [2025]);
  assert.equal(scope('3月每天运势').dates.length, 31);
});

test('问事日期不识别为双人，明确的生时段路由到星盘和七政区间', async () => {
  const retrospective = '复盘2020年3月4日和2021年4月5日的运势';
  for (const query of [retrospective, retrospective.slice(2)]) {
    assert.deepEqual(extractBirthProfiles(query).profiles, []);
    const plan = await runLocalAgentPlan(query, { referenceYear: 2026 });
    assert.equal(plan.analysis.extractedBirth.isTwoPerson, false);
    assert.equal(plan.routing.recommendations[0]?.method, 'fortune');
    assert.deepEqual(plan.analysis.fortuneScope.explicitYears, [2020, 2021]);
  }
  const mixed = extractBirthProfiles(`本人1990年6月15日出生，${retrospective}`);
  assert.deepEqual(mixed.profiles.map(({ year }) => year), [1990]);
  assert.equal(extractBirthProfiles('男1990年6月15日，女1991年7月15日，合盘').profiles.length, 2);
  for (const [method, expected] of [['西洋星盘', 'astrolabe-range'], ['七政四余', 'qizheng-range']]) {
    const plan = await runLocalAgentPlan(`女，1990年6月15日上午9-11点出生于成都，请用${method}排盘`);
    const profile = plan.analysis.extractedBirth.profiles[0]!;
    assert.equal(profile.timeKind, 'range');
    assert.equal(profile.timeIndex, 5);
    assert.equal(plan.routing.recommendations[0]?.method, expected);
  }
  assert.equal(extractBirthProfiles('查看1990年6月15日11点的八字').profiles[0]?.timeKind, 'exact');
  assert.equal(extractBirthProfiles('查看1990年6月15日9-11点的星盘').profiles[0]?.timeKind, 'range');
  assert.equal(extractBirthProfiles('1990年6月15日23-24点出生').profiles[0]?.timeIndex, 12);
});

test('Agent 使用附加案例计算个性化运势并应用显式 scope 与 target', async (context) => {
  const target = { year: 2027, month: 4 };
  const toolCall = {
    index: 0, id: 'attached-fortune', type: 'function',
    function: { name: 'calculate', arguments: JSON.stringify({
      method: 'fortune', input: { caseId: person.id, question, scope: 'monthly', target },
    }) },
  };
  const stream = (delta: object, finish_reason: string) => new Response(
    `data: ${JSON.stringify({ choices: [{ delta, finish_reason }] })}\n\ndata: [DONE]\n\n`,
    { headers: { 'content-type': 'text/event-stream' } },
  );
  const fetch = context.mock.method(globalThis, 'fetch', async (_url, init) => {
    const { messages } = JSON.parse(String(init?.body));
    return messages.some(({ role }: { role: string }) => role === 'tool')
      ? stream({ content: '已分析。' }, 'stop') : stream({ tool_calls: [toolCall] }, 'tool_calls');
  });
  const agent = await runAgentTurn({
    userText: '请看附加档案的四月运势', attachedCase: person, priorApiHistory: [],
    config: { baseUrl: 'https://mock.local/v1', apiKey: 'k', model: 'mock-agent' },
    callbacks: { onAssistantUpdate() {} },
  });
  assert.equal(fetch.mock.callCount(), 2);
  const trace = agent.toolTraces[0]!;
  assert.equal(trace.status, 'success');
  assert.deepEqual(trace.payload?.target, target);
  const data = trace.fullResult?.data as { mode: string; scope: string; targetLabel: string; caseName: string };
  assert.equal(data.mode, 'personalized');
  assert.equal(data.scope, 'monthly');
  assert.equal(data.targetLabel, '2027年4月');
  assert.equal(data.caseName, person.name);
});

test('备份拒绝 DST 跳时落空的个人与合盘档案，并在预检时保留现有历史', async () => {
  const nonexistent = createDefaultPersonalCase({
    ...person, id: 'dst-gap', year: '2024', month: '3', day: '10', timeIndex: 1, birthHour: '2',
    birthMinute: '30', timeZoneId: 'America/New_York', timezone: -5,
  });
  const valid = { ...nonexistent, id: 'valid-clock', birthHour: '3' };
  const asBackup = (items: Record<string, string>) => JSON.stringify(encodeBackupPayload(items));
  const cases = JSON.stringify([nonexistent, valid]);
  const local = memoryStorage();
  const direct = await importLocalDataBackupAsync(asBackup({ [PERSONAL_CASES_STORAGE_KEY]: cases }), local);
  assert.equal(direct.personalCasesAdded, 1);
  assert.equal(direct.invalidCaseRecords?.[0]?.id, 'dst-gap');
  assert.match(direct.invalidCaseRecords?.[0]?.message ?? '', /不存在/);

  const compatibility = JSON.stringify([{ id: 'compat-dst-gap', person1: valid, person2: nonexistent }]);
  const raw = asBackup({
    [PERSONAL_CASES_STORAGE_KEY]: cases,
    [COMPATIBILITY_RECORDS_STORAGE_KEY]: compatibility,
    [DIVINATION_RECORDS_STORAGE_KEY]: JSON.stringify([{ id: 'history', method: 'bazi', question }]),
  });
  const storage = memoryStorage();
  const result = await importLocalDataBackupAsync(raw, storage);
  assert.deepEqual(result.invalidCaseRecords?.map(({ id, index }) => [id, index]), [['dst-gap', 0], ['compat-dst-gap', 0]]);
  assert.deepEqual(result.failedItems, [PERSONAL_CASES_STORAGE_KEY, COMPATIBILITY_RECORDS_STORAGE_KEY]);
  assert.equal(result.historyAdded, 0);
  assert.equal(storage.length, 0);
});
