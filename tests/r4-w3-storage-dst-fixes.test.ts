import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { createElement, createRef } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { calculate } from '../src/calculate';
import { BirthRangeScanPanel, buildInitialRangeSeed, resolveScanEndpoints } from '../src/app/components/BirthRangeScanPanel';
import { FortunePage } from '../src/app/components/FortunePage';
import {
  buildFortuneReportKey, FORTUNE_REPORT_STORAGE_KEY, readSavedFortuneReports, writeSavedFortuneReport,
} from '../src/app/components/fortune/fortune-storage';
import { ChartInputView, type ChartInputViewProps } from '../src/app/views/ChartInputView';
import { readSavedDivinationResult } from '../src/app/workspace-result-restore';
import { listCaseBirthRepeatedOffsets, toV2BirthPayload, validatePersonalCase } from '../src/v2-ui/case-birth';
import { deleteDivinationRecord, exportAllDivinationRecordsForBackup } from '../src/v2-ui/cases-store';
import { buildPersonalChartPayload } from '../src/v2-ui/chart-payloads';
import { buildLocalDataBackup, importLocalDataBackup } from '../src/v2-ui/data-backup';
import {
  COMPATIBILITY_RECORDS_STORAGE_KEY, createDefaultPersonalCase, decodePersonalCase,
  DIVINATION_RECORDS_STORAGE_KEY, encodeBackupPayload, MAX_DIVINATION_RECORDS, PERSONAL_CASES_STORAGE_KEY,
} from '../src/v2-ui/history-codec';
import { LEGACY_HISTORY_MIGRATED_KEY, migrateLegacyHistoryToDb } from '../src/v2-ui/legacy-migration';
import { runMultiHecan } from '../src/v2-ui/multi-hecan';

function installStorage(t: TestContext): Storage {
  const values = new Map<string, string>();
  const storage: Storage = {
    get length() { return values.size; },
    key: (index) => [...values.keys()][index] ?? null,
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => { values.set(key, value); },
    removeItem: (key) => { values.delete(key); },
    clear: () => values.clear(),
  };
  for (const [name, value] of Object.entries({
    localStorage: storage,
    sessionStorage: storage,
    window: Object.assign(new EventTarget(), { localStorage: storage, sessionStorage: storage }),
  })) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { configurable: true, value });
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, name, previous);
      else Reflect.deleteProperty(globalThis, name);
    });
  }
  return storage;
}

const divinationTime = '2025-01-01T00:00:00Z';
const newYork = 'America/New_York';
const newYorkPerson = createDefaultPersonalCase({
  id: 'new-york', year: '2024', month: '11', day: '3', birthHour: '1', birthMinute: '30', birthSecond: '0',
  timeZoneId: newYork, timezone: -5, latitude: 40.7128, longitude: -74.006,
});

test('旧梅花数字 123 按原始数字起卦，不能替换成同一时刻的时间卦', async (t) => {
  const storage = installStorage(t);
  const question = '比对原始数字起卦';
  const timeChart = await calculate('meihua', { question, divinationTime, meihua: { method: 'time' } });
  assert.equal(timeChart.data.originalName, '火地晋');
  storage.setItem('shiyue-history', JSON.stringify([{
    id: 'number', kind: 'meihua', question, createdAt: divinationTime, summaryTitle: '火风鼎',
    result: {
      mainHexagram: { name: '火风鼎' }, changedName: '火山旅',
      calculation: { methodKey: 'number', number: 123, upperTrigramIndex: 3, lowerTrigramIndex: 5 },
    },
  }]));

  assert.equal((await migrateLegacyHistoryToDb(storage)).historyAdded, 1);
  const [record] = await exportAllDivinationRecordsForBackup(storage);
  assert.equal(record.summaryTitle, '火风鼎');
  assert.deepEqual(JSON.parse(record.inputJson).meihua, { method: 'number', number: 123 });
  assert.equal((await readSavedDivinationResult(record))?.data?.originalName, '火风鼎');
});

test('旧盘摘要或卦象相互矛盾、参数不全时完整回放快照，备份往返保留原始记录', async (t) => {
  const storage = installStorage(t);
  const rows = [
    { id: 'mismatch', kind: 'meihua', summaryTitle: '火风鼎',
      result: { originalName: '火风鼎', calculation: { methodKey: 'time' }, unabridged: '原盘内容'.repeat(1200) } },
    { id: 'different-title', kind: 'meihua', summaryTitle: '火地晋',
      result: { originalName: '火风鼎', method: 'number', number: 123 } },
    { id: 'changed-hexagram', kind: 'meihua', summaryTitle: '火风鼎',
      result: { originalName: '火风鼎', changedName: '火地晋', method: 'number', number: 123 } },
    { id: 'earlier-heaven', kind: 'meihua', result: { originalName: '火风鼎', method: 'xiantian', upper: 3, lower: 5 } },
    { id: 'broken-lines', kind: 'liuyao', result: { originalName: '泽火革', yaoArray: [0, 7, 8, 9, 7, 6, 8] } },
    { id: 'missing-lot', kind: 'ssgw', result: { title: '旧签文' } },
    ...['xiaoliuren', 'jinkoujue', 'qimen', 'liuren', 'taiyi', 'wuyun-liuqi', 'huangji-jingshi', 'almanac']
      .map((kind) => ({ id: kind, kind, result: { summary: '旧版专属盘面' } })),
  ].map((row) => ({ ...row, createdAt: divinationTime }));
  storage.setItem('shiyue-history', JSON.stringify(rows));
  assert.equal((await migrateLegacyHistoryToDb(storage)).historyAdded, rows.length);

  const backup = buildLocalDataBackup(storage);
  storage.removeItem(DIVINATION_RECORDS_STORAGE_KEY);
  assert.equal(importLocalDataBackup(JSON.stringify(backup), storage).historyAdded, rows.length);
  const restored = await exportAllDivinationRecordsForBackup(storage);
  for (const entry of rows) {
    const record = restored.find(({ id }) => id === entry.id)!;
    assert.equal(JSON.parse(record.inputJson).legacySnapshotOnly, true);
    const result = await readSavedDivinationResult(record);
    assert.equal(result?.data, undefined);
    assert.match(result?.prompt?.text ?? '', /无法直接按参数重算/);
    assert.deepEqual(JSON.parse(result!.prompt!.text.split('原始快照：\n')[1]!), entry);
  }
});

test('旧运势报告可在未配置 AI 时查看，新版写入仅淘汰旧的带指纹报告', (t) => {
  const storage = installStorage(t);
  t.mock.timers.enable({ apis: ['Date'], now: new Date(2025, 0, 15, 12) });
  const legacyKey = 'monthly:2025-01:general';
  const legacy = {
    messages: [{ role: 'user', content: '旧版运势原问题' }, { role: 'assistant', content: '导入的旧版运势正文' }],
    status: '已完成',
    updatedAt: 1,
  };
  assert.equal(importLocalDataBackup(JSON.stringify(encodeBackupPayload({
    [FORTUNE_REPORT_STORAGE_KEY]: JSON.stringify({ [legacyKey]: legacy }),
  })), storage).settingsRestored, 1);

  const props = { cases: [], scope: 'monthly' as const, onBackHome() {} };
  const html = renderToStaticMarkup(createElement(FortunePage, props));
  assert.match(html, /旧版 AI 运势报告（只读快照）/);
  assert.match(html, /旧版运势原问题/);
  assert.match(html, /复制回复/);
  assert.doesNotMatch(html, /向 AI 提问本期运势/);
  assert.doesNotMatch(renderToStaticMarkup(createElement(FortunePage, { ...props, scope: 'yearly' })), /旧版运势原问题/);

  for (let index = 0; index < 16; index++) {
    t.mock.timers.tick(1);
    const key = buildFortuneReportKey('monthly', 2025, 1, 15, null, String(index));
    writeSavedFortuneReport(key, [{ role: 'assistant', content: '新版报告' }], '已完成');
  }
  const saved = readSavedFortuneReports(storage);
  assert.deepEqual(saved[legacyKey], legacy);
  assert.equal(Object.keys(saved).length, 16);
  assert.equal(saved[`${legacyKey}:v2:0`], undefined);
  assert.equal(saved[`${legacyKey}:v2:15`]?.messages[0]?.content, '新版报告');
});

const validRange = {
  startTimestamp: Date.parse('2024-11-03T06:30:00Z'), endTimestamp: Date.parse('2024-11-03T06:40:00Z'),
  endExclusive: true, timeStandard: 'civil', timeZoneId: newYork,
} as const;

test('严格备份逐项拒绝非法命主与区间时区，合法 IANA、回拨偏移和固定时区可导入', (t) => {
  const storage = installStorage(t);
  const badRange = { ...newYorkPerson, id: 'bad-range', timeReverseBirthRange: { ...validRange, timeZoneId: 'America/Invalid' } };
  const badZone = { ...newYorkPerson, id: 'bad-zone', timeZoneId: 'America/Invalid' };
  const badWrappedZone = { id: 'bad-wrapped', input: { year: '2024', month: '11', day: '3', timeZoneId: '+05:30' } };
  const goodRange = { ...newYorkPerson, id: 'good-range', timeReverseBirthRange: validRange };
  const fixed = { ...newYorkPerson, id: 'fixed-zone', timeZoneId: undefined, timezone: 8 };
  const rows = [badRange, badZone, badWrappedZone, goodRange, fixed];
  for (const invalid of rows.slice(0, 3)) assert.equal(decodePersonalCase(invalid, true), null);
  assert.equal(decodePersonalCase(goodRange, true)?.timeReverseBirthRange?.timeZoneId, newYork);
  assert.equal(decodePersonalCase(fixed, true)?.timezone, 8);

  const compat = [{ id: 'bad-compat', person1: badZone, person2: goodRange }];
  const summary = importLocalDataBackup(JSON.stringify(encodeBackupPayload({
    [PERSONAL_CASES_STORAGE_KEY]: JSON.stringify(rows),
    [COMPATIBILITY_RECORDS_STORAGE_KEY]: JSON.stringify(compat),
  })), storage);
  assert.equal(summary.personalCasesAdded, 2);
  assert.equal(summary.compatibilityAdded, 0);
  assert.deepEqual(new Set(summary.failedItems), new Set([PERSONAL_CASES_STORAGE_KEY, COMPATIBILITY_RECORDS_STORAGE_KEY]));
  assert.deepEqual(summary.invalidCaseRecords?.map(({ id }) => id), ['bad-range', 'bad-zone', 'bad-wrapped', 'bad-compat']);
  assert.ok(summary.invalidCaseRecords?.every(({ message }) => /无效的 IANA 时区/.test(message)));
});

test('排盘页和范围扫描可打开已落盘的坏时区档案并提示修正', () => {
  for (const bad of [
    { ...newYorkPerson, timeZoneId: 'America/Invalid' },
    { ...newYorkPerson, timeReverseBirthRange: { ...validRange, timeZoneId: 'America/Invalid' } },
  ]) {
    const person = decodePersonalCase(JSON.parse(JSON.stringify(bad)))!;
    const noop = () => {};
    const props: ChartInputViewProps = {
      isCompatibilityMode: false, isRangeMode: false, activeMethod: 'bazi', preferredPersonalChartTab: 'bazi',
      seededPerson: person, rangeScanContext: null, sharedPlaceModal: {} as ChartInputViewProps['sharedPlaceModal'],
      personWorkspaceRef: createRef(), personFormReady: true, chartError: null,
      onSelectSingleMode: noop, onSelectCompatMode: noop, onOpenSettings: noop, onBackFromRange: noop,
      onRangeScanComplete: noop, onRequestCasePicker: noop, onOpenTimeReverse: noop, onOpenRangeScan: noop,
      onPartnerSeedChange: noop, onPersonFormReady: noop, onSubmit: noop,
    };
    assert.match(renderToStaticMarkup(createElement(ChartInputView, props)), /无效时区，请重新选择出生地/);
    assert.equal(validatePersonalCase(person).ok, false);
    assert.match(buildInitialRangeSeed(person).dateError ?? '', /无效时区/);
    assert.doesNotThrow(() => renderToStaticMarkup(createElement(BirthRangeScanPanel, {
      birthPlaceModal: props.sharedPlaceModal, initialPerson: person, onScanComplete: noop,
    })));
  }
});

test('容量不足部分迁入后删除的旧历史不会复活，空位用于下一条待迁记录', async (t) => {
  const storage = installStorage(t);
  const existing = Array.from({ length: MAX_DIVINATION_RECORDS - 1 }, (_, index) => ({
    id: `existing-${index}`, method: 'meihua', inputJson: '{}', createdAt: divinationTime,
  }));
  const legacy = ['first', 'second'].map((id) => ({
    id, kind: 'ssgw', createdAt: divinationTime, result: { number: 28 },
  }));
  storage.setItem(DIVINATION_RECORDS_STORAGE_KEY, JSON.stringify(existing));
  storage.setItem('shiyue-history', JSON.stringify(legacy));
  storage.setItem('sydf-history', JSON.stringify(legacy));
  assert.equal((await migrateLegacyHistoryToDb(storage)).historyAdded, 1);
  assert.notEqual(storage.getItem(`${LEGACY_HISTORY_MIGRATED_KEY}:shiyue-history`), '1');
  assert.equal((await migrateLegacyHistoryToDb(storage)).historyAdded, 0);
  await deleteDivinationRecord('first');
  assert.equal((await migrateLegacyHistoryToDb(storage)).historyAdded, 1);
  const ids = new Set((await exportAllDivinationRecordsForBackup(storage)).map(({ id }) => id));
  assert.equal(ids.size, MAX_DIVINATION_RECORDS);
  assert.equal(ids.has('first'), false);
  assert.equal(ids.has('second'), true);
  assert.equal((await migrateLegacyHistoryToDb(storage)).skipped, true);
});

test('纽约普通精确档案的两个回拨偏移在单盘、合参和扫描中各自对应同一瞬时', async () => {
  for (const [timezone, instant] of [[-4, '2024-11-03T05:30:00.000Z'], [-5, '2024-11-03T06:30:00.000Z']] as const) {
    const person = decodePersonalCase({ ...newYorkPerson, timezone }, true)!;
    assert.deepEqual(listCaseBirthRepeatedOffsets(person), [-4, -5]);
    const single = buildPersonalChartPayload(person, 'astrolabe', '核对回拨瞬时');
    assert.equal(single.birth.timezone, timezone);
    assert.equal((await calculate('astrolabe', single)).data.basis.utcDateTime, instant);
    const hecan = await runMultiHecan({ person, selectedSystems: ['astrolabe'], question: '核对回拨瞬时' });
    assert.deepEqual(hecan.omitted, []);
    assert.equal(hecan.computedMap.astrolabe?.result.data.basis.utcDateTime, instant);
    const seed = buildInitialRangeSeed(person);
    assert.equal(seed.preferredOffset, timezone);
    const endpoints = resolveScanEndpoints(seed.birthDate, seed.startTime, seed.endTime, seed.location!.zone);
    assert.equal(endpoints.start.utcDateTime, instant);
  }
});

test('无效回拨偏移无法消除歧义，非歧义海外和国内固定时区仍按原规则处理', async () => {
  for (const timezone of [undefined, -6]) {
    const person = { ...newYorkPerson, timezone };
    const birth = toV2BirthPayload(person, { method: 'astrolabe' });
    assert.equal(birth.timezone, undefined);
    await assert.rejects(calculate('astrolabe', { question: '回拨未确认', birth }), /回拨歧义/);
    const seed = buildInitialRangeSeed(person);
    assert.equal(seed.preferredOffset, undefined);
    assert.throws(() => resolveScanEndpoints(seed.birthDate, seed.startTime, seed.endTime, seed.location!.zone), /回拨歧义/);
  }
  const summer = toV2BirthPayload({ ...newYorkPerson, month: '7' }, { method: 'astrolabe' });
  assert.equal(summer.timezone, undefined);
  assert.equal((await calculate('astrolabe', { question: '夏季纽约', birth: summer })).data.basis.timezone, -4);
  const china = toV2BirthPayload({ ...newYorkPerson, timeZoneId: undefined, timezone: 8 }, { method: 'astrolabe' });
  assert.equal(china.timezone, 8);
  const shanghai = toV2BirthPayload({ ...newYorkPerson, timeZoneId: 'Asia/Shanghai', timezone: 8 }, { method: 'astrolabe' });
  assert.equal(shanghai.timezone, undefined);
  assert.equal((await calculate('astrolabe', { question: '上海时间', birth: shanghai })).data.basis.timezone, 8);
});

test('R5回归：旧梅花变卦/数字冲突保留快照、进度键配额失败后删记录不复活、八宅单盘保留回拨偏移', async (t) => {
  const storage = installStorage(t);

  // 1. 本卦相同但变卦与数字冲突（input.meihua=131 vs result=123 火风鼎->火山旅）必须回落只读快照
  storage.setItem('shiyue-history', JSON.stringify([
    {
      id: 'meihua-changed-mismatch',
      kind: 'meihua',
      createdAt: '2025-01-01T00:00:00Z',
      question: '变卦冲突测试',
      input: { meihua: { method: 'number', number: 131 } },
      result: { number: 123, mainHexagram: { name: '火风鼎' }, changedHexagram: { name: '火山旅' } },
    },
  ]));
  await migrateLegacyHistoryToDb(storage);
  const migrated = JSON.parse(storage.getItem(DIVINATION_RECORDS_STORAGE_KEY) ?? '[]') as Array<Record<string, unknown>>;
  const meihuaRec = migrated.find((r) => r.id === 'meihua-changed-mismatch');
  assert.ok(meihuaRec);
  assert.match(String((meihuaRec.result as { summary?: { lines?: string[] } })?.summary?.lines?.[0] ?? ''), /无法直接按参数重算/);

  // 2. 迁移截断 + 进度键配额失败后，删除已迁入记录并在后续恢复时不会复活
  const storage2 = installStorage(t);
  const markerKey = `${LEGACY_HISTORY_MIGRATED_KEY}:shiyue-history`;
  const existingRows = Array.from({ length: MAX_DIVINATION_RECORDS - 1 }, (_, i) => ({
    id: `keep-${i}`, type: 'divination', method: 'meihua', methodLabel: '梅花易数',
    question: `旧${i}`, inputJson: '{}', createdAt: '2024-01-01T00:00:00Z', updatedAt: '2024-01-01T00:00:00Z',
  }));
  storage2.setItem(DIVINATION_RECORDS_STORAGE_KEY, JSON.stringify(existingRows));
  storage2.setItem('shiyue-history', JSON.stringify([
    { id: 'first', kind: 'meihua', createdAt: '2025-01-01T00:00:00Z', question: '第一条', result: { summary: '快照一' } },
    { id: 'second', kind: 'meihua', createdAt: '2025-01-02T00:00:00Z', question: '第二条', result: { summary: '快照二' } },
  ]));
  const rawSetItem = storage2.setItem;
  let blockMarker = true;
  storage2.setItem = (key: string, value: string) => {
    if (blockMarker && key === markerKey) throw new DOMException('quota', 'QuotaExceededError');
    rawSetItem(key, value);
  };
  const firstRun = await migrateLegacyHistoryToDb(storage2);
  assert.equal(firstRun.historyAdded, 1);
  assert.equal(storage2.getItem(markerKey), null);
  blockMarker = false;
  await deleteDivinationRecord('first');
  const secondRun = await migrateLegacyHistoryToDb(storage2);
  assert.equal(secondRun.historyAdded, 1);
  const afterIds = (JSON.parse(storage2.getItem(DIVINATION_RECORDS_STORAGE_KEY) ?? '[]') as Array<{ id: string }>).map((r) => r.id);
  assert.equal(afterIds.includes('first'), false);
  assert.equal(afterIds.includes('second'), true);

  // 3. 八宅单盘载荷保留纽约回拨已选偏移 -5 并成功排盘
  const nyPerson = createDefaultPersonalCase({
    name: '纽约八宅',
    year: '2024',
    month: '11',
    day: '3',
    birthTimeKind: 'exact',
    birthHour: '1',
    birthMinute: '30',
    birthSecond: '0',
    gender: 'male',
    timeZoneId: 'America/New_York',
    timezone: -5,
    birthPlace: 'New York',
    latitude: 40.7128,
    longitude: -74.006,
  });
  const bazhaiPayload = buildPersonalChartPayload(nyPerson, 'bazhai', '八宅回拨测试');
  assert.equal((bazhaiPayload.person as { timezone?: number }).timezone, -5);
  const bazhaiRes = await calculate('bazhai', bazhaiPayload);
  assert.ok(bazhaiRes.prompt.text.includes('命卦'));
});
