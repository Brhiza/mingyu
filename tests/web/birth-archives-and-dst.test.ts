import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { createElement, createRef } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { calculate } from '../../src/calculate';
import { BirthRangeScanPanel, buildInitialRangeSeed, resolveScanEndpoints } from '../../src/app/components/BirthRangeScanPanel';
import { FortunePage } from '../../src/app/components/FortunePage';
import {
  buildFortuneReportKey, FORTUNE_REPORT_STORAGE_KEY, readSavedFortuneReports, writeSavedFortuneReport,
} from '../../src/web/workspace/fortune-storage';
import { ChartInputView, type ChartInputViewProps } from '../../src/app/views/ChartInputView';

import { listCaseBirthRepeatedOffsets, toV2BirthPayload, validatePersonalCase } from '../../src/web/workspace/case-birth';

import { buildPersonalChartPayload } from '../../src/web/workspace/chart-payloads';
import { importLocalDataBackupAsync } from '../../src/web/workspace/data-backup';
import { COMPATIBILITY_RECORDS_STORAGE_KEY, createDefaultPersonalCase, decodePersonalCase, PERSONAL_CASES_STORAGE_KEY } from '../../src/web/workspace/case-codec';
import { encodeBackupPayload } from '../../src/web/workspace/workspace-migrations';
import { runMultiHecan } from '../../src/web/workspace/multi-hecan';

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

const newYork = 'America/New_York';
const newYorkPerson = createDefaultPersonalCase({
  id: 'new-york', year: '2024', month: '11', day: '3', birthHour: '1', birthMinute: '30', birthSecond: '0',
  timeZoneId: newYork, timezone: -5, latitude: 40.7128, longitude: -74.006,
});

test('旧运势报告可在未配置 AI 时查看，新版写入仅淘汰旧的带指纹报告', async (t) => {
  const storage = installStorage(t);
  t.mock.timers.enable({ apis: ['Date'], now: new Date(2025, 0, 15, 12) });
  const legacyKey = 'monthly:2025-01:general';
  const legacy = {
    messages: [{ role: 'user', content: '旧版运势原问题' }, { role: 'assistant', content: '导入的旧版运势正文' }],
    status: '已完成',
    updatedAt: 1,
  };
  assert.equal((await importLocalDataBackupAsync(JSON.stringify(encodeBackupPayload({
    [FORTUNE_REPORT_STORAGE_KEY]: JSON.stringify({ [legacyKey]: legacy }),
  })), storage)).settingsRestored, 1);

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

test('严格备份逐项拒绝非法命主与区间时区，合法 IANA、回拨偏移和固定时区可导入', async (t) => {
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
  const summary = await importLocalDataBackupAsync(JSON.stringify(encodeBackupPayload({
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
