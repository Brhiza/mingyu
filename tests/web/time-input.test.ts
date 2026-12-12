import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test, type TestContext, describe } from 'node:test';
import React, { createElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { UnifiedTimeBlock } from '../../src/app/components/divination/UnifiedTimeBlock';
import { buildPickedGlobalLocation } from '../../src/app/components/divination/UnifiedDateTimeModal';
import { applyBirthPlaceSelection } from '../../src/app/components/person/usePersonFormCard';
import { WheelColumnsView } from '../../src/app/components/shared/WheelColumnsView';
import { DateTimeGlobalLocationBar, switchGlobalLocationRegion } from '../../src/components/ui/DateTimeGlobalLocationBar';
import {
  createDefaultPersonalCase,
  getActiveCaseId,
  upsertPersonalCase,
  saveTemporaryCase,
  trySaveTemporaryCase,
  savePersonalCase,
  setActiveCaseId,
} from '../../src/web/workspace/cases-store';
import { buildDivinationPayload, validateDivinationRangeWindow, type ActiveDivinationState } from '../../src/app/components/divination/divination-form-helpers';
import { inputSchemas } from '../../src/schemas/index';
import {
  resolvePlaceFromCoordinates,
  buildBirthPlaceSelectionFromGeo,
  formatCoordPair,
  formatLatitude,
  formatLongitude,
} from '../../src/web/browser-geolocation';
import { getOverseasContinentTree, findNearestCascadeDistrict } from '../../src/web/workspace/birth-place-index';
import {
  formatBeijingEquivalent,
  hourToShichenIndex,
  isOverseasZone,
  listRepeatedOffsetsForClock,
  resolveGlobalZoneOffset,
  resolveGlobalZoneOffsetAtDate,
  SHICHEN_PICKER_OPTIONS,
  shichenIndexToClockRange,
  toOffsetIso,
  toWallClockPartsFromDate,
} from '../../src/web/global-time';
import { loadGlobalRules, normalizeGlobalRules, patchGlobalTimeRules } from '../../src/web/web-settings';
import { syncShichenReverseSelfState, applyShichenPatchWithPersistence } from '../../src/app/hooks/useWorkspaceExecution';
import { normalizeAgentToolInput } from '../../src/core/tool-input-normalizer';
import { calculateAshtakoota, NAKSHATRA_YONI } from '../../src/systems/vedic/ashtakoota';
import fs from 'node:fs';
import path from 'node:path';
import { LivePromptAiDock } from '../../src/app/components/LivePromptAiDock';
import { renderLiveModeControl } from '../../src/app/components/divination/ChartTimeControls';
import { PromptBackgroundControl } from '../../src/app/components/shared/PromptBackgroundControl';
import { PersonFormCard } from '../../src/app/components/person/PersonFormCard';
import { buildBirthWheelColumns } from '../../src/app/components/person/birth-wheel-columns';
import { parseQuickDateTime } from '../../src/components/ui/date-picker';
import { evaluatePersonalMethodReadiness } from '../../src/web/workspace/birth-completeness';
import { validatePersonalCase } from '../../src/web/workspace/case-birth';
import { formatSupplementaryAppendix } from '../../src/web/workspace/supplementary-info';

describe("global time unification", () => {
  function ignoreComponentCss(t: TestContext) {
    const hook = registerHooks({
      load(url, context, nextLoad) {
        return url.endsWith('.css') ? { format: 'module', source: '', shortCircuit: true } : nextLoad(url, context);
      },
    });
    t.after(() => hook.deregister());
  }

  const noop = () => {};

  function installTempStorage(t: TestContext) {
    const entries = new Map<string, string>();
    const storage: Storage = {
      get length() { return entries.size; },
      clear: () => entries.clear(),
      getItem: (key) => entries.get(key) ?? null,
      key: (index) => [...entries.keys()][index] ?? null,
      removeItem: (key) => { entries.delete(key); },
      setItem: (key, value) => { entries.set(key, String(value)); },
    };
    const prevStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: storage });
    t.after(() => {
      if (prevStorage) Object.defineProperty(globalThis, 'localStorage', prevStorage);
      else Reflect.deleteProperty(globalThis, 'localStorage');
    });
    return storage;
  }

  test('global-time 工具准确区分国内/国外、DST 回拨、等价北京时间与十二时辰区间', () => {
    assert.equal(isOverseasZone({ timezone: 8, timeZoneId: 'Asia/Shanghai' }), false);
    assert.equal(isOverseasZone({ timezone: 8, timeZoneId: '' }), false);
    assert.equal(isOverseasZone({ timeZoneId: 'Asia/Tokyo' }), true);
    assert.equal(isOverseasZone({ timezone: -5 }), true);

    // 纽约 2026-11-01 01:30 夏令时回拨：产生 -4 与 -5 两个候选，并尊重 preferredOffset
    const dstCandidates = listRepeatedOffsetsForClock('2026-11-01', '01:30', 'America/New_York');
    assert.deepEqual(dstCandidates, [-4, -5]);
    const fallbackBefore = resolveGlobalZoneOffset('2026-11-01', '01:30', { timeZoneId: 'America/New_York' }, -4);
    assert.equal(fallbackBefore.isDstRepeated, true);
    assert.equal(fallbackBefore.offsetHours, -4);
    const fallbackAfter = resolveGlobalZoneOffset('2026-11-01', '01:30', { timeZoneId: 'America/New_York' }, -5);
    assert.equal(fallbackAfter.offsetHours, -5);

    // 等价北京时间换算 & 实时 UTC instant 墙钟换算
    assert.equal(formatBeijingEquivalent('2026-07-01', '09:00', 8), undefined);
    assert.equal(formatBeijingEquivalent('2026-07-01', '09:00', 9), '2026-07-01 08:00');
    assert.equal(formatBeijingEquivalent('2026-07-01', '23:30', -5), '2026-07-02 12:30');

    const utcInstant = new Date('2026-07-01T00:00:00Z');
    const tokyoWall = toWallClockPartsFromDate(utcInstant, resolveGlobalZoneOffsetAtDate(utcInstant, { timeZoneId: 'Asia/Tokyo' }));
    assert.equal(tokyoWall.dateStr, '2026-07-01');
    assert.equal(tokyoWall.timeStr, '09:00');

    // 时辰选择转换：含早子(00-01)、午(11-13) 与晚子(23-次日00)
    assert.equal(SHICHEN_PICKER_OPTIONS.length, 13);
    assert.equal(hourToShichenIndex(0), 0);
    assert.equal(hourToShichenIndex(12), 6);
    assert.equal(hourToShichenIndex(23), 12);

    const noonRange = shichenIndexToClockRange('2026-12-08', 6);
    assert.equal(noonRange.startTime, '11:00');
    assert.equal(noonRange.endDate, '2026-12-08');
    assert.equal(noonRange.endTime, '13:00');
    assert.equal(noonRange.midpointTime, '12:00');

    const lateZiRange = shichenIndexToClockRange('2026-12-08', 12);
    assert.equal(lateZiRange.startTime, '23:00');
    assert.equal(lateZiRange.endDate, '2026-12-09');
    assert.equal(lateZiRange.endTime, '00:00');
    assert.equal(toOffsetIso(lateZiRange.endDate, lateZiRange.endTime, 9), '2026-12-09T00:00:00+09:00');
  });

  test('全球非 +8 时区与只选时辰范围在六爻、奇门、卜卦、皇极、梅花载荷中严格通过后端 Schema 校验', () => {
    const baseShared = {
      question: '海外出行是否顺利？',
      nowYear: 2026,
      timeMode: 'custom' as const,
      customDate: '2026-07-01',
      customTime: '09:30',
      liveNowDate: new Date('2026-07-01T00:30:00Z'),
      useTrueSolar: false,
      placeLatitude: 40.7128,
      placeLongitude: -74.006,
      placeTimezone: -4,
      placeTimeZoneId: 'America/New_York',
    };

    // 1. 六爻非 +8 民用时区偏移分钟数
    const liuyaoPayload = buildDivinationPayload({
      ...baseShared,
      method: 'liuyao',
      liuyaoCastMode: 'time',
      liuyaoCoinThrows: [],
      liuyaoManualYaos: [7, 8, 7, 8, 7, 8],
      liuyaoYarrowLines: [],
    } satisfies ActiveDivinationState);
    assert.equal(liuyaoPayload.divinationTime, '2026-07-01T09:30:00-04:00');
    assert.equal((liuyaoPayload.liuyao as Record<string, unknown>).timezoneOffsetMinutes, -240);
    inputSchemas.liuyao.parse(liuyaoPayload);

    // 2. 奇门海外民用时区（civil XOR）及回拨歧义消解
    const qimenPayload = buildDivinationPayload({
      ...baseShared,
      method: 'qimen',
      qimenMethod: 'zhuanpan',
      qimenScope: 'hour',
    } satisfies ActiveDivinationState);
    assert.deepEqual(qimenPayload.qimen, {
      method: 'zhuanpan',
      scope: 'hour',
      timeStandard: 'civil',
      timeZoneId: 'America/New_York',
    });
    inputSchemas.qimen.parse(qimenPayload);

    const qimenDstRepeated = buildDivinationPayload({
      ...baseShared,
      customDate: '2026-11-01',
      customTime: '01:30',
      placeTimezone: -5,
      method: 'qimen',
      qimenMethod: 'zhuanpan',
      qimenScope: 'hour',
    } satisfies ActiveDivinationState);
    assert.deepEqual(qimenDstRepeated.qimen, {
      method: 'zhuanpan',
      scope: 'hour',
      timeStandard: 'civil',
      timezone: -5,
    });
    inputSchemas.qimen.parse(qimenDstRepeated);

    // 3. 古典卜卦（horary）单传 timeZoneId 或 timezone
    const horaryPayload = buildDivinationPayload({
      ...baseShared,
      method: 'horary',
      horaryQuesitedHouse: 7,
      horaryHouseSystem: 'regiomontanus',
    } satisfies ActiveDivinationState);
    assert.equal((horaryPayload.horary as Record<string, unknown>).timeZoneId, 'America/New_York');
    assert.equal((horaryPayload.horary as Record<string, unknown>).timezone, undefined);
    inputSchemas.horary.parse(horaryPayload);

    // 4. 皇极经世 six-day 模式传递实际时区
    const huangjiSixDay = buildDivinationPayload({
      ...baseShared,
      method: 'huangji-jingshi',
      huangjiMode: 'six-day',
      huangjiYear: '2026',
    } satisfies ActiveDivinationState);
    assert.equal((huangjiSixDay.huangji as Record<string, unknown>).timezone, -4);
    assert.equal((huangjiSixDay.huangji as Record<string, unknown>).timeZoneId, 'America/New_York');
    inputSchemas['huangji-jingshi'].parse(huangjiSixDay);

    // 5. 梅花按「只选时辰（晚子跨日）」生成范围起卦载荷并通过窗口校验
    const wanzhi = shichenIndexToClockRange('2026-07-01', 12);
    assert.equal(validateDivinationRangeWindow(wanzhi.date, wanzhi.startTime, wanzhi.endDate, wanzhi.endTime, {
      timeZoneId: 'Asia/Tokyo',
      timezone: 9,
    }), null);
    const meihuaRange = buildDivinationPayload({
      ...baseShared,
      placeTimezone: 9,
      placeTimeZoneId: 'Asia/Tokyo',
      timeMode: 'range',
      customDate: wanzhi.date,
      customTime: wanzhi.startTime,
      rangeEndDate: wanzhi.endDate,
      rangeEndTime: wanzhi.endTime,
      method: 'meihua',
      meihuaCastMode: 'time',
      meihuaNumber: '12',
      meihuaCharText: '',
      meihuaSoundCount: '3',
      meihuaDirection: 'north',
      meihuaObjectType: 'water',
    } satisfies ActiveDivinationState);
    assert.deepEqual(meihuaRange.range, {
      start: '2026-07-01T23:00:00+09:00',
      end: '2026-07-02T00:00:00+09:00',
    });
    inputSchemas.meihua.parse(meihuaRange);
  });

  test('UnifiedTimeBlock 海外模式只在主触发器内展示紧凑 UTC/真太阳短标，其余配置收进弹窗', () => {
    const overseasCivilHtml = renderToStaticMarkup(
      createElement(UnifiedTimeBlock, {
        timeMode: 'custom',
        customDate: '2026-07-01',
        customTime: '09:00',
        nowDateStr: '2026-07-01',
        nowTimeStr: '09:00',
        useTrueSolar: false,
        placeDisplayName: '东京',
        placeLongitude: 139.69,
        placeLatitude: 35.69,
        placeTimezone: 9,
        placeTimeZoneId: 'Asia/Tokyo',
        placeRegion: 'overseas',
        onRefreshCurrent: noop,
        onChangeTimeMode: noop,
        onChangeCustomDate: noop,
        onChangeCustomTime: noop,
        onChangeUseTrueSolar: noop,
        onChangePlace: noop,
      }),
    );
    assert.ok(overseasCivilHtml.includes('UTC+09:00'));
    assert.equal(overseasCivilHtml.includes('>当地时间<'), false);
    assert.equal(overseasCivilHtml.includes('true-solar-place-trigger'), false);
    assert.equal(overseasCivilHtml.includes('等价北京时间'), false);

    const overseasSolarHtml = renderToStaticMarkup(
      createElement(UnifiedTimeBlock, {
        timeMode: 'custom',
        customDate: '2026-07-01',
        customTime: '09:00',
        nowDateStr: '2026-07-01',
        nowTimeStr: '09:00',
        useTrueSolar: true,
        placeDisplayName: '东京',
        placeLongitude: 139.69,
        placeLatitude: 35.69,
        placeTimezone: 9,
        placeTimeZoneId: 'Asia/Tokyo',
        placeRegion: 'overseas',
        onRefreshCurrent: noop,
        onChangeTimeMode: noop,
        onChangeCustomDate: noop,
        onChangeCustomTime: noop,
        onChangeUseTrueSolar: noop,
        onChangePlace: noop,
      }),
    );
    assert.ok(overseasSolarHtml.includes('UTC+09:00 · 真太阳'));
    assert.equal(overseasSolarHtml.includes('等价北京时间'), false);
  });

  test('AstroCalendarPanel 与全局时间设置统一支持非 +8 月相/时间尺度与跨页习惯记忆', async (t) => {
    ignoreComponentCss(t);
    installTempStorage(t);
    const { buildAstroCalendarPayload } = await import('../../src/app/components/culture/AstroCalendarPanel');
    const ny = { displayName: '纽约', latitude: 40.71, longitude: -74.01, timeZoneId: 'America/New_York', timezone: -5 };

    const moonPayload = buildAstroCalendarPayload('moon-phase', '2026-01-15', '', '12:00', ny);
    assert.deepEqual(moonPayload?.calendar, { kind: 'moon-phase', at: '2026-01-15T12:00:00-05:00' });

    const tsDstPayload = buildAstroCalendarPayload('time-scales', '2026-11-01', '', '01:30', { ...ny, timezone: -4 });
    assert.deepEqual(tsDstPayload?.calendar, {
      kind: 'time-scales',
      time: {
        year: 2026,
        month: 11,
        day: 1,
        hour: 1,
        minute: 30,
        second: 0,
        timeZoneId: 'America/New_York',
        timezone: -4,
      },
    });

    await patchGlobalTimeRules({
      defaultTimeRegion: 'overseas',
      defaultPlaceDisplayName: '纽约',
      defaultPlaceLongitude: -74.01,
      defaultPlaceLatitude: 40.71,
      defaultPlaceTimezone: -5,
      defaultPlaceTimeZoneId: 'America/New_York',
      defaultTimeStandard: 'true-solar',
      defaultBirthUseTrueSolar: true,
    });
    const loaded = loadGlobalRules().time;
    assert.equal(loaded.defaultTimeRegion, 'overseas');
    assert.equal(loaded.defaultPlaceTimezone, -5);
    assert.equal(loaded.defaultPlaceTimeZoneId, 'America/New_York');
    assert.equal(loaded.defaultTimeStandard, 'true-solar');
    assert.equal(loaded.defaultBirthUseTrueSolar, true);

    const clamped = normalizeGlobalRules({ time: { defaultPlaceTimezone: 99, defaultTimeRegion: 'invalid' } }).time;
    assert.equal(clamped.defaultPlaceTimezone, 8);
    assert.equal(clamped.defaultTimeRegion, 'domestic');
  });

  test('六大洲海外城市树、坐标匹配、循环滚轮三段渲染与无下拉合并定位界面正确', () => {
    const tree = getOverseasContinentTree();
    assert.deepEqual(tree.map((c) => c.label), ['亚洲', '欧洲', '北美洲', '南美洲', '大洋洲', '非洲']);

    const saopaulo = resolvePlaceFromCoordinates(-23.55, -46.63, 'America/Sao_Paulo');
    assert.equal(saopaulo.displayName, '巴西 圣保罗');
    assert.equal(saopaulo.isOverseas, true);
    assert.equal(saopaulo.timeZoneId, 'America/Sao_Paulo');

    const cairo = resolvePlaceFromCoordinates(30.04, 31.24, 'Africa/Cairo');
    assert.equal(cairo.displayName, '埃及 开罗');
    assert.equal(cairo.isOverseas, true);

    // WheelColumnsView 对 >= 3 项的列渲染 3 段以支持无缝无限循环，对 < 3 项保持 1 段不重影
    const wheelHtml = renderToStaticMarkup(
      createElement(WheelColumnsView, {
        columns: [
          {
            key: 'hour',
            label: '时',
            options: [
              { value: '00', label: '00时' },
              { value: '01', label: '01时' },
              { value: '02', label: '02时' },
            ],
          },
          {
            key: 'tiny',
            label: '短列',
            options: [
              { value: 'a', label: '甲城' },
              { value: 'b', label: '乙城' },
            ],
          },
        ],
        value: ['01', 'a'],
      }),
    );
    assert.equal(wheelHtml.match(/>01时</g)?.length, 3);
    assert.equal(wheelHtml.match(/>甲城</g)?.length, 1);

    // DateTimeGlobalLocationBar 合并定位并彻底移除国外下拉菜单
    const barHtml = renderToStaticMarkup(
      createElement(DateTimeGlobalLocationBar, {
        dateStr: '2026-07-01',
        timeStr: '09:00',
        value: {
          region: 'overseas',
          placeDisplayName: '巴西 圣保罗',
          placeLongitude: -46.63,
          placeLatitude: -23.55,
          placeTimezone: -3,
          placeTimeZoneId: 'America/Sao_Paulo',
          useTrueSolar: false,
        },
        onChange: noop,
        onOpenPlacePicker: noop,
      }),
    );
    assert.equal(barHtml.includes('国外城市或时区'), false);
    assert.equal(barHtml.includes('<select'), false);
    assert.equal(barHtml.includes('>定位<'), false);
    assert.ok(barHtml.includes('巴西 圣保罗'));
    assert.ok(barHtml.includes('UTC-03:00'));

    // 切换国内/国外时对称更新地区与默认/记忆地点，不额外自动弹窗
    const domesticShanghai = {
      region: 'domestic' as const,
      placeDisplayName: '上海市',
      placeLongitude: 121.47,
      placeLatitude: 31.23,
      placeTimezone: 8,
      placeTimeZoneId: '',
      useTrueSolar: true,
    };
    const switchedOverseas = switchGlobalLocationRegion(domesticShanghai, 'overseas');
    assert.equal(switchedOverseas.region, 'overseas');
    assert.equal(switchedOverseas.placeDisplayName, '日本 东京');
    assert.equal(switchedOverseas.placeTimeZoneId, 'Asia/Tokyo');
    const switchedBackDomestic = switchGlobalLocationRegion(switchedOverseas, 'domestic', {
      placeDisplayName: domesticShanghai.placeDisplayName,
      placeLongitude: domesticShanghai.placeLongitude,
      placeLatitude: domesticShanghai.placeLatitude,
      placeTimezone: domesticShanghai.placeTimezone,
      placeTimeZoneId: domesticShanghai.placeTimeZoneId,
    });
    assert.equal(switchedBackDomestic.region, 'domestic');
    assert.equal(switchedBackDomestic.placeDisplayName, '上海市');

    // 选择地点后默认顺带勾选真太阳时（通用时间选择器 & 个人命盘出生地）
    const nextDivLoc = buildPickedGlobalLocation(
      {
        isOverseas: false,
        displayName: '四川省 成都市 武侯区',
        longitude: 104.043,
        latitude: 30.642,
        timezone: 8,
        timeZoneId: '',
      },
      { ...domesticShanghai, useTrueSolar: false },
    );
    assert.equal(nextDivLoc.useTrueSolar, true);
    assert.equal(nextDivLoc.placeDisplayName, '四川省 成都市 武侯区');

    const draftPerson = createDefaultPersonalCase({ timeIndex: 6, useTrueSolarTime: false });
    const updatedPerson = applyBirthPlaceSelection(draftPerson, {
      displayName: '四川省 成都市 武侯区',
      provinceId: '51',
      provinceName: '四川省',
      cityId: '5101',
      cityName: '成都市',
      districtId: '510107',
      districtName: '武侯区',
      longitude: 104.043,
      latitude: 30.642,
      timezone: 8,
      timeZoneId: '',
      isOverseas: false,
    });
    assert.equal(updatedPerson.useTrueSolarTime, true);
    assert.equal(updatedPerson.birthHour, '12');
    assert.equal(updatedPerson.birthMinute, '00');
  });
});

describe("reverse time and unknown clock", () => {
  test('印占/人类图/宿曜/玛雅拒绝 unknown 字符串与确切时分秒混用，保留纯 unknown 用法', () => {
    for (const method of ['vedic', 'human-design', 'suyao', 'maya'] as const) {
      const birthKey = method === 'suyao' || method === 'maya' ? 'person1' : 'birth';
      for (const clock of ['unknown', '未知', ' UNKNOWN ', { kind: 'unknown' }] as const) {
        for (const extraTime of [{ hour: 10, minute: 30 }, { minute: 0 }, { second: 15 }]) {
          assert.throws(
            () => normalizeAgentToolInput(method, { [birthKey]: { year: 1995, month: 3, day: 15, ...extraTime, clock } }),
            /未知时间/,
            `${method} 应拒绝 ${JSON.stringify(clock)} 与 ${JSON.stringify(extraTime)} 混用`,
          );
        }
      }

      const valid = normalizeAgentToolInput(method, {
        [birthKey]: { year: 1995, month: 3, day: 15, clock: 'unknown' },
      })[birthKey] as Record<string, unknown>;
      assert.equal(valid.hour, undefined);
      assert.equal(valid.minute, undefined);
      assert.equal(valid.second, undefined);
    }

    assert.throws(
      () => normalizeAgentToolInput('astrolabe', { birth: { year: 1995, month: 3, day: 15, clock: 'unknown' } }),
      /未知时间/,
    );
  });

  test('逆推时辰写盘失败并选择“回填时辰”时通过内存态将选中时辰带回排盘表单', () => {
    const basePerson = createDefaultPersonalCase({ id: 'case-1', name: '甲', timeIndex: 'unknown' });
    const patchedDraft = { ...basePerson, id: 'temporary', isTemporary: true, timeIndex: 5 };

    let ephemeralSeed: typeof basePerson | null = null;
    let revision = 0;
    let compatEditSelf: typeof basePerson | undefined;

    syncShichenReverseSelfState(
      { person: patchedDraft, persisted: false },
      {
        isCompatibilityMode: false,
        setEphemeralSelfSeed: (person) => { ephemeralSeed = person; },
        setStoreRevision: (updater) => { revision = typeof updater === 'function' ? updater(revision) : updater; },
        setCompatibilityEditSelf: (person) => { compatEditSelf = person; },
      },
    );
    assert.equal(ephemeralSeed?.timeIndex, 5);
    assert.equal(ephemeralSeed?.isTemporary, true);
    assert.equal(revision, 0);
    assert.equal(compatEditSelf, undefined);

    syncShichenReverseSelfState(
      { person: patchedDraft, persisted: false },
      {
        isCompatibilityMode: true,
        setEphemeralSelfSeed: (person) => { ephemeralSeed = person; },
        setStoreRevision: (updater) => { revision = typeof updater === 'function' ? updater(revision) : updater; },
        setCompatibilityEditSelf: (person) => { compatEditSelf = person; },
      },
    );
    assert.equal(compatEditSelf?.timeIndex, 5);

    const persistedCase = { ...basePerson, timeIndex: 5 };
    syncShichenReverseSelfState(
      { person: persistedCase, persisted: true },
      {
        isCompatibilityMode: false,
        setEphemeralSelfSeed: (person) => { ephemeralSeed = person; },
        setStoreRevision: (updater) => { revision = typeof updater === 'function' ? updater(revision) : updater; },
        setCompatibilityEditSelf: (person) => { compatEditSelf = person; },
      },
    );
    assert.equal(ephemeralSeed, null);
    assert.equal(revision, 1);
  });

  function withMockWindowStorage(
    t: TestContext,
    options: { throwOnSet?: boolean } = {},
  ): Map<string, string> {
    const store = new Map<string, string>();
    const beforeWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
    const beforeLocalStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    const mockLocalStorage = {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        if (options.throwOnSet) {
          throw new Error('QuotaExceededError');
        }
        store.set(key, String(value));
      },
      removeItem: (key: string) => {
        store.delete(key);
      },
    };
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: mockLocalStorage,
    });
    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      value: {
        localStorage: mockLocalStorage,
        dispatchEvent: () => true,
      },
    });
    t.after(() => {
      if (beforeLocalStorage) Object.defineProperty(globalThis, 'localStorage', beforeLocalStorage);
      else Reflect.deleteProperty(globalThis, 'localStorage');
      if (beforeWindow) Object.defineProperty(globalThis, 'window', beforeWindow);
      else Reflect.deleteProperty(globalThis, 'window');
    });
    return store;
  }

  test('打开已保存命例时清理临时逆推草稿并选择该命例', async (t) => {
    withMockWindowStorage(t);
    const saved = upsertPersonalCase({ name: '已保存命例' });
    const reactStub = 'data:text/javascript,' + encodeURIComponent(`
    export const useRef = current => ({ current });
    export const useMemo = read => read();
    export const useState = initial => [typeof initial === 'function' ? initial() : initial, () => {}];
    export const useLayoutEffect = effect => { effect(); };
    export const useEffect = () => {};
  `);
    const loader = registerHooks({
      resolve(specifier, context, next) {
        if (specifier === 'react' && context.parentURL?.includes('/useWorkspaceExecution.ts?case-open')) {
          return { url: reactStub, shortCircuit: true };
        }
        return next(specifier, context);
      },
    });
    t.after(() => loader.deregister());
    const { useWorkspaceExecution } = await import('../../src/app/hooks/useWorkspaceExecution.ts?case-open');
    const actions: string[] = [];
    const execution = useWorkspaceExecution(
      {} as never, { personalCases: [saved], setStoreRevision() {} },
      { routeStateRef: { current: { activeRoute: 'time-reverse' } },
        navigateToRoute(route: string) { actions.push(route); } } as never,
      { preferredPersonalChartTab: 'bazi', setPreferredPersonalChartTab() {} } as never,
      { async openResult(context: { person: { id: string } }) {
        assert.equal(context.person.id, saved.id);
        assert.equal(getActiveCaseId(), saved.id);
        actions.push('open');
      } } as never,
      {} as never,
      { setEphemeralSelfSeed(person: unknown) { assert.equal(person, null); actions.push('clear'); } } as never,
    );
    await execution.openChartForCase(saved);
    assert.deepEqual(actions, ['clear', 'result', 'open']);
  });

  test('临时命例在 localStorage 写盘失败时保留内存逆推草稿并正确回传 persisted 标志', (t) => {
    withMockWindowStorage(t, { throwOnSet: true });

    const baseTemp = createDefaultPersonalCase({
      id: 'temporary',
      isTemporary: true,
      name: '临时命例',
      year: '1991',
      month: '6',
      day: '15',
      timeIndex: 'unknown',
    });

    const savedResult = trySaveTemporaryCase({ ...baseTemp, timeIndex: 7 });
    assert.equal(savedResult.persisted, false);
    assert.equal(savedResult.person.isTemporary, true);
    assert.equal(savedResult.person.year, '1991');
    assert.equal(savedResult.person.timeIndex, 7);

    // saveTemporaryCase 向后兼容，继续直接返回规范化对象
    const legacySaved = saveTemporaryCase({ ...baseTemp, timeIndex: 8 });
    assert.equal(legacySaved.timeIndex, 8);

    const applied = applyShichenPatchWithPersistence(baseTemp, { timeIndex: 7 });
    assert.equal(applied.persisted, false);
    assert.equal(applied.person.isTemporary, true);
    assert.equal(applied.person.year, '1991');
    assert.equal(applied.person.timeIndex, 7);

    let ephemeralSeed: typeof baseTemp | null = null;
    let revision = 0;
    let compatEditSelf: typeof baseTemp | undefined;
    syncShichenReverseSelfState(applied, {
      isCompatibilityMode: false,
      setEphemeralSelfSeed: (person) => {
        ephemeralSeed = person;
      },
      setStoreRevision: (updater) => {
        revision = typeof updater === 'function' ? updater(revision) : updater;
      },
      setCompatibilityEditSelf: (person) => {
        compatEditSelf = person;
      },
    });
    assert.equal(ephemeralSeed?.timeIndex, 7);
    assert.equal(ephemeralSeed?.year, '1991');
    assert.equal(revision, 0);
    assert.equal(compatEditSelf, undefined);
  });

  test('临时命例在 localStorage 可写时返回 persisted: true 并清空内存草稿', (t) => {
    const storage = withMockWindowStorage(t, { throwOnSet: false });
    const baseTemp = createDefaultPersonalCase({
      id: 'temporary',
      isTemporary: true,
      year: '1994',
      timeIndex: 'unknown',
    });

    const applied = applyShichenPatchWithPersistence(baseTemp, { timeIndex: 4 });
    assert.equal(applied.persisted, true);
    assert.equal(applied.person.timeIndex, 4);
    assert.equal(applied.person.year, '1994');
    assert.ok(storage.size >= 1);

    let ephemeralSeed: typeof baseTemp | null = baseTemp;
    let revision = 0;
    syncShichenReverseSelfState(applied, {
      isCompatibilityMode: false,
      setEphemeralSelfSeed: (person) => {
        ephemeralSeed = person;
      },
      setStoreRevision: (updater) => {
        revision = typeof updater === 'function' ? updater(revision) : updater;
      },
      setCompatibilityEditSelf: () => {},
    });
    assert.equal(ephemeralSeed, null);
    assert.equal(revision, 1);
  });

  test('修改 Ashtakoota 返回结果中的 yoni 对象不会污染模块级 NAKSHATRA_YONI 查找表', () => {
    const p1 = { rashiIndex: 0, degreeInSign: 5, nakshatraIndex: 0, pada: 2 }; // Ashwini: Horse (M)
    const p2 = { rashiIndex: 10, degreeInSign: 12, nakshatraIndex: 23, pada: 2 }; // Shatabhisha: Horse (F)

    const res1 = calculateAshtakoota(p1, p2);
    assert.equal(res1.yoni.score, 4);
    assert.notEqual(res1.yoni.p1, NAKSHATRA_YONI[0]);
    assert.notEqual(res1.yoni.p2, NAKSHATRA_YONI[23]);

    res1.yoni.p1.gender = 'F';
    res1.yoni.p1.animalIdx = 8;
    res1.yoni.p2.gender = 'M';

    assert.equal(NAKSHATRA_YONI[0].animalIdx, 0);
    assert.equal(NAKSHATRA_YONI[0].gender, 'M');
    assert.equal(NAKSHATRA_YONI[23].gender, 'F');

    const res2 = calculateAshtakoota(p1, p2);
    assert.equal(res2.yoni.score, 4);
    assert.equal(res2.yoni.p1.animalIdx, 0);
    assert.equal(res2.yoni.p1.gender, 'M');
    assert.equal(res2.yoni.p2.gender, 'F');
  });
});

describe("true solar location and toolbar", () => {
  const ROOT = path.resolve(import.meta.dirname, '../..');
  const noop = () => {};

  test('经纬度最近区县匹配、格式化与远洋兜底逻辑正确', () => {
    assert.equal(formatLongitude(116.416, 2), '116.42°E');
    assert.equal(formatLongitude(-74.006, 2), '74.01°W');
    assert.equal(formatLatitude(39.9042, 2), '39.90°N');
    assert.equal(formatLatitude(-33.8688, 2), '33.87°S');
    assert.equal(formatCoordPair(116.416, 39.9042, 2), '东经 116.42° · 北纬 39.90°');
    assert.equal(formatCoordPair(-74.006, -33.8688, 1), '西经 74.0° · 南纬 33.9°');
    assert.equal(formatCoordPair(116.416, undefined, 2), '东经 116.42°');

    const bj = findNearestCascadeDistrict(39.9042, 116.4074);
    assert.ok(bj && bj.distanceKm < 20);
    assert.match(bj.district.displayName, /北京/);

    const sh = resolvePlaceFromCoordinates(31.2304, 121.4737, 'Asia/Shanghai');
    assert.match(sh.displayName, /上海/);
    assert.equal(sh.timezone, 8);
    assert.ok(sh.district);

    const tokyo = resolvePlaceFromCoordinates(35.6762, 139.6503, 'Asia/Tokyo');
    assert.match(tokyo.displayName, /东京/);
    assert.equal(tokyo.isOverseas, true);
    assert.equal(buildBirthPlaceSelectionFromGeo(tokyo).districtId, tokyo.district?.id);

    const ocean = resolvePlaceFromCoordinates(0, -150, 'Pacific/Tahiti');
    assert.equal(ocean.displayName, '当前定位（150.0°W, 0.0°N）');
    assert.equal(ocean.district, undefined);
    assert.equal(ocean.timeZoneId, 'Pacific/Tahiti');
    const oceanSelection = buildBirthPlaceSelectionFromGeo(ocean);
    assert.equal(oceanSelection.provinceId, 'geo');
    assert.equal(oceanSelection.districtId, 'geo');
    assert.equal(oceanSelection.timeZoneId, 'Pacific/Tahiti');

    assert.equal(findNearestCascadeDistrict(Number.NaN, 116), null);
    assert.throws(() => resolvePlaceFromCoordinates(95, 116));
  });

  test('parseQuickDateTime 解析多种日期时间快捷输入并校验润月与边界', () => {
    assert.deepEqual(parseQuickDateTime('2026-12-08 14:30'), ['2026', '12', '08', '14', '30']);
    assert.deepEqual(parseQuickDateTime('202612081430'), ['2026', '12', '08', '14', '30']);
    assert.deepEqual(parseQuickDateTime('2026年12月8日 9时5分'), ['2026', '12', '08', '09', '05']);
    assert.deepEqual(parseQuickDateTime('2024-02-29 00:00'), ['2024', '02', '29', '00', '00']);
    assert.equal(parseQuickDateTime('2025-02-29 00:00'), null);
    assert.equal(parseQuickDateTime('2026-13-01 12:00'), null);
    assert.equal(parseQuickDateTime('2026-12-08 24:00'), null);
  });

  test('UnifiedTimeBlock 收紧为单一时间触发框与口径微标，不再外露分段与地点气泡', () => {
    const inlineHtml = renderToStaticMarkup(
      createElement(UnifiedTimeBlock, {
        timeMode: 'custom',
        customDate: '2025-05-01',
        customTime: '09:30',
        nowDateStr: '2026-12-08',
        nowTimeStr: '17:00',
        useTrueSolar: true,
        placeDisplayName: '北京市 东城区',
        placeLongitude: 116.416,
        placeLatitude: 39.9042,
        onRefreshCurrent: noop,
        onChangeTimeMode: noop,
        onChangeCustomDate: noop,
        onChangeCustomTime: noop,
        onChangeUseTrueSolar: noop,
        onChangePlace: noop,
      }),
    );

    assert.equal(inlineHtml.includes('>此刻<'), false, '行内工具栏不应保留「此刻」分段按钮');
    assert.equal(inlineHtml.includes('>自定<'), false, '行内工具栏不应保留「自定」分段按钮');
    assert.equal(inlineHtml.includes('>北京时间<'), false, '行内工具栏不再外露北京时间/真太阳时分段开关');
    assert.equal(inlineHtml.includes('>真太阳时<'), false, '行内工具栏不再外露真太阳时分段开关');
    assert.equal(inlineHtml.includes('true-solar-place-trigger'), false, '行内工具栏不再外露独立地点气泡图标');
    assert.equal(inlineHtml.includes('utb-solar-group'), false, '行内工具栏不再外露独立时制分组');
    assert.equal(inlineHtml.includes('divination-time-panel'), false, '不再展开第二行独立日期时间面板');
    assert.ok(inlineHtml.includes('data-testid="unified-time-picker-trigger"'));
    assert.ok(inlineHtml.includes('data-testid="unified-time-now-btn"'));
    assert.ok(inlineHtml.includes('2025-05-01 09:30'));
    assert.ok(inlineHtml.includes('真太阳'));
    assert.equal(inlineHtml.includes('unified-place-pill'), false, '行内工具栏不应暴露宽地点药丸');
    assert.equal(inlineHtml.includes('>更换<'), false, '行内工具栏不应直接裸露「更换」文本');

    const sheetHtml = renderToStaticMarkup(
      createElement(UnifiedTimeBlock, {
        layout: 'sheet',
        timeMode: 'current',
        customDate: '2025-05-01',
        customTime: '09:30',
        nowDateStr: '2026-12-08',
        nowTimeStr: '17:00',
        useTrueSolar: true,
        placeDisplayName: '北京市 东城区',
        placeLongitude: 116.416,
        placeLatitude: 39.9042,
        onRefreshCurrent: noop,
        onChangeTimeMode: noop,
        onChangeCustomDate: noop,
        onChangeCustomTime: noop,
        onChangeUseTrueSolar: noop,
        onChangePlace: noop,
      }),
    );
    assert.equal(sheetHtml.includes('>此刻<'), false, '抽屉表单也不应保留「此刻」分段按钮');
    assert.equal(sheetHtml.includes('>自定<'), false, '抽屉表单也不应保留「自定」分段按钮');
    assert.equal(sheetHtml.includes('>更换<'), false, '抽屉表单也不再平铺单独更换地点卡片');
    assert.ok(sheetHtml.includes('2026-12-08 17:00'));
    assert.ok(sheetHtml.includes('真太阳时 · 北京市 东城区'));

    const headers = fs.readFileSync(path.join(ROOT, 'public/_headers'), 'utf8');
    assert.match(headers, /Permissions-Policy:[^\n]*geolocation=\(self\)/);
  });

  function installPromptDockEnv(t: TestContext) {
    const entries = new Map<string, string>();
    const localStorage: Storage = {
      get length() { return entries.size; },
      clear: () => entries.clear(),
      getItem: (key) => entries.get(key) ?? null,
      key: (index) => [...entries.keys()][index] ?? null,
      removeItem: (key) => { entries.delete(key); },
      setItem: (key, value) => { entries.set(key, String(value)); },
    };
    const setGlobal = (name: string, value: unknown) => {
      const prev = Object.getOwnPropertyDescriptor(globalThis, name);
      Object.defineProperty(globalThis, name, { configurable: true, value });
      t.after(() => {
        if (prev) Object.defineProperty(globalThis, name, prev);
        else Reflect.deleteProperty(globalThis, name);
      });
    };
    setGlobal('localStorage', localStorage);
    setGlobal('window', {
      localStorage,
      innerWidth: 740,
      innerHeight: 800,
      matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
      addEventListener() {},
      removeEventListener() {},
      dispatchEvent() { return true; },
    });
    return localStorage;
  }

  test('LivePromptAiDock 选中案例时只显示案例选择器，无案例时只显示手动性别与日期', (t) => {
    const storage = installPromptDockEnv(t);

    const renderDock = () => renderToStaticMarkup(
      createElement(LivePromptAiDock, {
        method: 'liuyao',
        rawPromptText: '【事实】\n测试卦象\n\n【解读与交付契约】\n测试契约',
        question: '',
        onChangeQuestion: noop,
        promptTier: 'standard',
        onChangePromptTier: noop,
        supportsClassics: true,
        isUpdatingPrompt: false,
        boardSignature: 'sig-case-1',
      }),
    );

    // 1. 无保存案例时：只显示手动性别与日期，不显示案例下拉和多余清除按钮
    const noCaseHtml = renderDock();
    assert.equal(noCaseHtml.includes('live-dock-case-select'), false);
    assert.equal(noCaseHtml.includes('>清除<'), false);
    assert.ok(noCaseHtml.includes('live-dock-gender-group'));
    assert.ok(noCaseHtml.includes('live-dock-date-input'));

    // 2. 存在并选中激活案例时：只显示案例选择器（包含「案例 · 张三」），隐藏性别、日期与清除按钮
    const saved = savePersonalCase({ name: '张三', gender: 'male', year: '1995', month: '5', day: '1' });
    setActiveCaseId(saved.id);
    const withCaseHtml = renderDock();
    assert.ok(withCaseHtml.includes('data-testid="live-dock-case-select"'));
    assert.ok(withCaseHtml.includes('案例 · 张三'));
    assert.equal(withCaseHtml.includes('live-dock-date-input'), false);
    assert.equal(withCaseHtml.includes('live-dock-gender-group'), false);
    assert.equal(withCaseHtml.includes('live-dock-bg-clear'), false);
    assert.equal(withCaseHtml.includes('>清除<'), false);
    storage.clear();
  });

  test('PromptBackgroundControl 在 inline 与 rows 布局下均支持案例互斥与 birthDate/birthYear 回退', () => {
    const sampleCase = createDefaultPersonalCase({
      id: 'case_bg_test',
      name: '测试档案',
      gender: 'female',
      year: '1996',
      month: '8',
      day: '12',
    });

    for (const layout of ['inline', 'rows'] as const) {
      const selectedHtml = renderToStaticMarkup(
        createElement(PromptBackgroundControl, {
          layout,
          cases: [sampleCase],
          selectedCaseId: sampleCase.id,
          onSelectCaseId: noop,
          gender: '女',
          birthDate: '1996-08-12',
          onChangeGender: noop,
          onChangeBirthDate: noop,
          testIdPrefix: 'result-prompt',
        }),
      );
      assert.ok(selectedHtml.includes('data-testid="result-prompt-case-select"'));
      assert.ok(selectedHtml.includes('案例 · 测试档案'));
      assert.equal(selectedHtml.includes('live-dock-gender-group'), false);
      assert.equal(selectedHtml.includes('live-dock-date-input'), false);

      const unselectedHtml = renderToStaticMarkup(
        createElement(PromptBackgroundControl, {
          layout,
          cases: [sampleCase],
          selectedCaseId: '',
          onSelectCaseId: noop,
          gender: '',
          birthDate: '',
          birthYearFallback: '1996',
          onChangeGender: noop,
          onChangeBirthDate: noop,
          testIdPrefix: 'result-prompt',
        }),
      );
      assert.ok(unselectedHtml.includes('不使用案例'));
      assert.ok(unselectedHtml.includes('live-dock-gender-group'));
      assert.ok(unselectedHtml.includes('live-dock-date-input'));
      assert.ok(unselectedHtml.includes('1996年'));
    }

    assert.match(formatSupplementaryAppendix({ gender: '女', birthDate: '1996-08-12', birthYear: '1996' }), /出生日期：1996-08-12/);
    assert.match(formatSupplementaryAppendix({ gender: '女', birthDate: '', birthYear: '1998' }), /出生年：1998年/);
  });

  test('renderLiveModeControl 从单份声明统一渲染 toolbar 与 sheet 形态', () => {
    const segmentedToolbar = renderToStaticMarkup(
      createElement('div', null, renderLiveModeControl({
        label: '排盘层级',
        value: 'hour',
        labels: { hour: '时家', day: '日家', month: '月家', year: '年家' },
        onChange: noop,
      }, 'toolbar')),
    );
    assert.ok(segmentedToolbar.includes('live-chart-mode-row'));
    assert.ok(segmentedToolbar.includes('workspace-ui-segmented is-compact'));
    assert.ok(segmentedToolbar.includes('时家'));

    const segmentedSheet = renderToStaticMarkup(
      createElement('div', null, renderLiveModeControl({
        label: '排盘层级',
        value: 'hour',
        labels: { hour: '时家', day: '日家', month: '月家', year: '年家' },
        onChange: noop,
      }, 'sheet')),
    );
    assert.equal(segmentedSheet.includes('live-chart-mode-row'), false);
    assert.ok(segmentedSheet.includes('workspace-ui-segmented w-full'));

    const selectToolbar = renderToStaticMarkup(
      createElement('div', null, renderLiveModeControl({
        kind: 'select',
        label: '事体宫位',
        value: 7,
        options: [{ value: 1, label: '1宫 · 自身处境' }, { value: 7, label: '7宫 · 伴侣合作' }],
        onChange: noop,
      }, 'toolbar')),
    );
    assert.ok(selectToolbar.includes('live-chart-mode-row'));
    assert.ok(selectToolbar.includes('7宫 · 伴侣合作'));

    const selectSheet = renderToStaticMarkup(
      createElement('div', null, renderLiveModeControl({
        kind: 'select',
        label: '事体宫位',
        value: 7,
        options: [{ value: 1, label: '1宫 · 自身处境' }, { value: 7, label: '7宫 · 伴侣合作' }],
        onChange: noop,
      }, 'sheet')),
    );
    assert.equal(selectSheet.includes('live-chart-mode-row'), false);
    assert.ok(selectSheet.includes('w-full'));
    assert.ok(selectSheet.includes('7宫 · 伴侣合作'));
  });

  function findElementProps(tree: unknown, match: (props: Record<string, any>) => boolean): Record<string, any> | undefined {
    if (Array.isArray(tree)) {
      for (const child of tree) {
        const found = findElementProps(child, match);
        if (found) return found;
      }
    } else if (tree && typeof tree === 'object' && 'props' in tree) {
      const props = (tree as { props: Record<string, any> }).props;
      return match(props) ? props : findElementProps(props.children, match);
    }
  }

  test('PersonFormCard 默认仅选时辰，勾选精准时间与出生地后再展开精准时分、出生地与回拨偏移', () => {
    const blankCase = createDefaultPersonalCase({
      id: 'default_shichen',
      name: '默认时辰命主',
      gender: 'male',
      year: '1995',
      month: '8',
      day: '12',
      timeIndex: 7,
    });

    const solarCols = buildBirthWheelColumns(blankCase, ['1995', '8', '12'], false);
    assert.deepEqual(solarCols.map((col) => col.key), ['year', 'month', 'day']);
    const lunarCols = buildBirthWheelColumns(blankCase, ['1995', '8', '12'], true);
    assert.deepEqual(lunarCols.map((col) => col.key), ['year', 'month', 'day']);

    // 1. 默认按时辰空白档案：只展示出生日期、出生时辰与「精准时间与出生地」开关
    const defaultHtml = renderToStaticMarkup(createElement(PersonFormCard, {
      role: 'self',
      initialCase: blankCase,
      birthPlaceModal: { open: noop, destroy: noop },
    }));

    assert.ok(defaultHtml.includes('data-testid="self-wheel-picker-trigger"'));
    assert.ok(defaultHtml.includes('公历 1995-08-12'));
    assert.ok(defaultHtml.includes('id="self-time-index-input"'));
    assert.ok(defaultHtml.includes('id="self-precise-birth-mode-input"'));
    assert.equal(defaultHtml.includes('id="self-birth-time-input"'), false);
    assert.equal(defaultHtml.includes('id="self-birth-place-input"'), false);
    assert.equal(defaultHtml.includes('id="self-true-solar-time-input"'), false);
    assert.equal(defaultHtml.includes('手动输入'), false);
    assert.equal(defaultHtml.includes('切回滚轮'), false);

    // 2. 含精准时分与纽约夏令时档案（即使 useTrueSolarTime 为 false）自动进入精准态
    const dstSample = createDefaultPersonalCase({
      id: 'ny_dst',
      name: '测试命主',
      gender: 'male',
      year: '2024',
      month: '11',
      day: '3',
      birthHour: '01',
      birthMinute: '30',
      birthSecond: '00',
      timeZoneId: 'America/New_York',
      timezone: -5,
      latitude: 40.7128,
      longitude: -74.006,
      useTrueSolarTime: false,
    });
    const preciseHtml = renderToStaticMarkup(createElement(PersonFormCard, {
      role: 'self',
      initialCase: dstSample,
      birthPlaceModal: { open: noop, destroy: noop },
    }));
    assert.ok(preciseHtml.includes('id="self-precise-birth-mode-input"'));
    assert.ok(preciseHtml.includes('id="self-birth-time-input"'));
    assert.ok(preciseHtml.includes('id="self-birth-place-input"'));
    assert.ok(preciseHtml.includes('出生地（选填）'));
    assert.ok(preciseHtml.includes('id="self-true-solar-time-input"'));
    assert.ok(preciseHtml.includes('id="self-dst-offset-input"'));
    assert.ok(preciseHtml.includes('出生时间夏令时回拨偏移'));
    assert.equal(preciseHtml.includes('id="self-time-index-input"'), false);

    const trueSolarNoPlace = createDefaultPersonalCase({
      id: 'ts_no_place',
      name: '缺出生地',
      gender: 'male',
      year: '1995',
      month: '8',
      day: '12',
      birthHour: '14',
      birthMinute: '00',
      birthSecond: '00',
      useTrueSolarTime: true,
    });
    const tsHtml = renderToStaticMarkup(createElement(PersonFormCard, {
      role: 'self',
      initialCase: trueSolarNoPlace,
      birthPlaceModal: { open: noop, destroy: noop },
    }));
    assert.ok(tsHtml.includes('出生地（必填）'));
    assert.ok(tsHtml.includes('请选择城市'));
    assert.equal(tsHtml.includes('>清除<'), false);
    const tsVal = validatePersonalCase(trueSolarNoPlace);
    assert.equal(tsVal.ok, false);
    if (!tsVal.ok) assert.match(tsVal.message, /选择出生地/);
    for (const method of ['bazi', 'minglu'] as const) {
      const readiness = evaluatePersonalMethodReadiness(trueSolarNoPlace, method);
      assert.equal(readiness.status, 'limited');
      assert.deepEqual(readiness.missing, ['birthPlace']);
      assert.equal(readiness.bannerText, '已开启真太阳时，请先补充出生地。');
    }

    // 3. 交互状态联动：勾精准默认自动开启真太阳时并沿用时辰时刻；单取消真太阳时留在精准态；取消精准退回时辰并清理地点与钟点
    const slots: any[] = [];
    let cursor = 0;
    const hooks = {
      useState: <T,>(initial: T | (() => T)) => {
        const idx = cursor++;
        if (!(idx in slots)) slots[idx] = typeof initial === 'function' ? (initial as () => T)() : initial;
        return [slots[idx], (next: T | ((cur: T) => T)) => {
          slots[idx] = typeof next === 'function' ? (next as (cur: T) => T)(slots[idx]) : next;
        }];
      },
      useRef: <T,>(initial: T) => {
        const idx = cursor++;
        if (!(idx in slots)) slots[idx] = { current: initial };
        return slots[idx];
      },
      useMemo: <T,>(fn: () => T) => {
        cursor++;
        return fn();
      },
      useEffect() {},
      useImperativeHandle() {},
    };
    const dispatcher = (React as unknown as { __CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE: { H: unknown } })
      .__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE;
    let latestPerson = blankCase;
    const renderCard = (): ReactElement => {
      cursor = 0;
      const prev = dispatcher.H;
      dispatcher.H = hooks;
      try {
        return (PersonFormCard as unknown as { render(props: Record<string, unknown>, ref: unknown): ReactElement }).render({
          role: 'self',
          initialCase: blankCase,
          birthPlaceModal: { open: noop, destroy: noop },
          onChange: (next: typeof blankCase) => { latestPerson = next; },
        }, null);
      } finally {
        dispatcher.H = prev;
      }
    };

    let tree = renderCard();
    assert.equal(findElementProps(tree, (p) => p.id === 'self-precise-birth-mode-input')?.checked, false);
    findElementProps(tree, (p) => p.id === 'self-precise-birth-mode-input')!.onChange({ target: { checked: true } });
    tree = renderCard();
    assert.equal(latestPerson.useTrueSolarTime, true);
    assert.equal(latestPerson.birthHour, '14');
    assert.equal(latestPerson.birthMinute, '00');
    assert.ok(findElementProps(tree, (p) => p.id === 'self-birth-time-input'));
    assert.ok(findElementProps(tree, (p) => p.id === 'self-birth-place-input'));
    assert.equal(findElementProps(tree, (p) => p.id === 'self-true-solar-time-input')?.checked, true);

    findElementProps(tree, (p) => p.id === 'self-true-solar-time-input')!.onChange({ target: { checked: false } });
    tree = renderCard();
    assert.equal(latestPerson.useTrueSolarTime, false);
    assert.ok(findElementProps(tree, (p) => p.id === 'self-birth-time-input'));

    findElementProps(tree, (p) => p.id === 'self-precise-birth-mode-input')!.onChange({ target: { checked: false } });
    tree = renderCard();
    assert.equal(latestPerson.birthHour, '');
    assert.equal(latestPerson.birthMinute, '');
    assert.equal(latestPerson.timeIndex, 7);
    assert.equal(latestPerson.birthPlace, '');
    assert.equal(findElementProps(tree, (p) => p.id === 'self-birth-time-input'), undefined);
    assert.ok(findElementProps(tree, (p) => p.id === 'self-time-index-input'));
  });
});
