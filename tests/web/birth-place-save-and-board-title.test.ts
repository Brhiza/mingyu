import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { formatPersonalBoardTitle } from '../../src/app/components/boards/shared/types';
import { protectDialogLayer } from '../../src/components/ui/select-utils';
import { calculate } from '../../src/core';
import { buildSelectionFromDistrict, getBirthPlaceCascadeIndex } from '../../src/web/workspace/birth-place-index';
import { PERSONAL_CASES_STORAGE_KEY, decodePersonalCase } from '../../src/web/workspace/case-codec';
import { ensureCaseLocationResolverLoaded } from '../../src/web/workspace/case-location-loader';
import { preparePersonalCase } from '../../src/web/workspace/cases-conflict-merge';
import { getPersonalCaseById, PersonalCaseConflictError, savePersonalCase, withCaseRecordsWriteLock } from '../../src/web/workspace/cases-store';
import { loadBrowserStyles, renderBoard } from './render-board';

function replaceGlobal(t: TestContext, key: string, value: unknown) {
  const original = Object.getOwnPropertyDescriptor(globalThis, key);
  Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
  t.after(() => original ? Object.defineProperty(globalThis, key, original) : Reflect.deleteProperty(globalThis, key));
}

function setupBrowserStorage(t: TestContext) {
  const rows = new Map<string, string>();
  const storage: Storage = {
    get length() { return rows.size; },
    getItem: (key) => rows.get(key) ?? null,
    key: (index) => [...rows.keys()][index] ?? null,
    setItem: (key, value) => { rows.set(key, String(value)); },
    removeItem: (key) => { rows.delete(key); },
    clear: () => { rows.clear(); },
  };
  const win = { localStorage: storage, dispatchEvent: () => true } as unknown as Window;
  replaceGlobal(t, 'localStorage', storage);
  replaceGlobal(t, 'window', win);
  return storage;
}

test('地点解析异步就绪后选择精准地区保存不误报跨标签页冲突，且真实冲突仍拦截', async (t) => {
  const storage = setupBrowserStorage(t);
  const rawRow = {
    id: 'case_loc_1',
    name: '测试命主',
    gender: 'male',
    calendar: 'solar',
    year: '1995',
    month: '6',
    day: '15',
    timeIndex: 6,
    birthPlace: '北京市',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
  storage.setItem(PERSONAL_CASES_STORAGE_KEY, JSON.stringify([rawRow]));

  // 基线在地点解析器未就绪时构建（provinceId 为空、经纬度为空）
  const baseCase = decodePersonalCase(rawRow)!;
  await ensureCaseLocationResolverLoaded();
  const existingAfterLoad = getPersonalCaseById('case_loc_1')!;
  assert.equal(existingAfterLoad.provinceName, '北京市');

  const westLake = getBirthPlaceCascadeIndex().allDistricts.find((d) => d.displayName === '浙江省 杭州市 西湖区');
  assert.ok(westLake);
  const selection = buildSelectionFromDistrict(westLake);

  const saved = await withCaseRecordsWriteLock(() =>
    savePersonalCase({
      ...baseCase,
      birthPlace: selection.displayName,
      provinceId: selection.provinceId,
      provinceName: selection.provinceName,
      cityId: selection.cityId,
      cityName: selection.cityName,
      districtId: selection.districtId,
      districtName: selection.districtName,
      longitude: selection.longitude,
      latitude: selection.latitude,
      timezone: selection.timezone,
      timeZoneId: selection.timeZoneId,
    }, baseCase.id, baseCase),
  );
  assert.equal(saved.birthPlace, '浙江省 杭州市 西湖区');
  assert.equal(saved.districtId, selection.districtId);

  // 海外城市切换同样正常保存
  const tokyo = getBirthPlaceCascadeIndex().allDistricts.find((d) => d.displayName === '日本 东京');
  assert.ok(tokyo);
  const overseas = buildSelectionFromDistrict(tokyo);
  const savedOverseas = await withCaseRecordsWriteLock(() =>
    savePersonalCase({
      ...saved,
      birthPlace: overseas.displayName,
      provinceId: overseas.provinceId,
      provinceName: overseas.provinceName,
      cityId: overseas.cityId,
      cityName: overseas.cityName,
      districtId: overseas.districtId,
      districtName: overseas.districtName,
      longitude: overseas.longitude,
      latitude: overseas.latitude,
      timezone: undefined,
      timeZoneId: overseas.timeZoneId,
    }, saved.id, saved),
  );
  assert.equal(savedOverseas.timeZoneId, 'Asia/Tokyo');

  // 真实跨标签页编辑同字段仍应抛出冲突错误
  assert.throws(
    () => preparePersonalCase(
      [{ input: { ...saved, districtId: selection.districtId, longitude: 120.1 }, baseCase: saved }],
      [savedOverseas],
      savedOverseas,
    ),
    PersonalCaseConflictError,
  );
});

test('protectDialogLayer 在嵌套弹窗打开或点击嵌套弹窗时阻止基础弹窗关闭', (t) => {
  const nestedEl = {
    closest: (selector: string) => (selector === '[data-dialog-layer="nested"]' ? {} : null),
  } as unknown as Element;
  const outsideEl = { closest: () => null } as unknown as Element;
  replaceGlobal(t, 'Element', class MockElement {});
  Object.setPrototypeOf(nestedEl, (globalThis as { Element: { prototype: object } }).Element.prototype);
  Object.setPrototypeOf(outsideEl, (globalThis as { Element: { prototype: object } }).Element.prototype);

  let hasNested = true;
  replaceGlobal(t, 'document', {
    querySelector: (selector: string) => (hasNested && selector === '[data-dialog-layer="nested"]' ? {} : null),
  });

  let closed = 0;
  let prevented = 0;
  const baseOutside = protectDialogLayer(() => { closed++; }, 'base');
  baseOutside({ target: nestedEl, preventDefault: () => { prevented++; } } as unknown as Event);
  assert.equal(closed, 0);
  assert.equal(prevented, 1);

  const baseEscape = protectDialogLayer(() => { closed++; }, 'base', true);
  baseEscape({ target: outsideEl, preventDefault: () => { prevented++; } } as unknown as Event);
  assert.equal(closed, 0);
  assert.equal(prevented, 2);

  // 关闭嵌套弹窗后，基础弹窗恢复正常响应外部关闭
  hasNested = false;
  baseOutside({ target: outsideEl, preventDefault: () => { prevented++; } } as unknown as Event);
  assert.equal(closed, 1);
});

test('本命盘标题在填写实名时显示「XX 的…」，未填或自动命名时保留默认盘名', async (t) => {
  loadBrowserStyles(t);
  const [{ AstrolabeBoard }, { BaziBoard }, { ZiweiBoard }] = await Promise.all([
    import('../../src/app/components/boards/astro/AstrolabeBoard'),
    import('../../src/app/components/boards/natal-east/BaziBoard'),
    import('../../src/app/components/boards/natal-east/ZiweiBoard'),
  ]);

  assert.equal(formatPersonalBoardTitle('八字四柱盘', '李白', '八字'), '李白 的八字');
  assert.equal(formatPersonalBoardTitle('八字四柱盘', '   ', '八字'), '八字四柱盘');

  const { buildPersonalChartPayload } = await import('../../src/web/workspace/case-payload-adapters');
  const { createDefaultPersonalCase } = await import('../../src/web/workspace/case-codec');
  const sampleCase = createDefaultPersonalCase({
    name: '李白',
    gender: 'male',
    calendar: 'solar',
    year: '1995',
    month: '6',
    day: '15',
    birthHour: '12',
    birthMinute: '00',
    birthSecond: '0',
    birthPlace: '北京市',
    longitude: 116.4,
    latitude: 39.9,
    timezone: 8,
  });
  const [baziRes, ziweiRes, astroRes] = await Promise.all([
    calculate('bazi', buildPersonalChartPayload(sampleCase, 'bazi', '测试标题')),
    calculate('ziwei', buildPersonalChartPayload(sampleCase, 'ziwei', '测试标题')),
    calculate('astrolabe', buildPersonalChartPayload(sampleCase, 'astrolabe', '测试标题')),
  ]);

  const baziNamed = await renderBoard(BaziBoard, { method: 'bazi', data: baziRes.data, result: baziRes, personName: '李白' });
  const baziDefault = await renderBoard(BaziBoard, { method: 'bazi', data: baziRes.data, result: baziRes });
  assert.match(baziNamed, /李白 的八字/);
  assert.match(baziDefault, /八字四柱盘/);

  const ziweiNamed = await renderBoard(ZiweiBoard, { method: 'ziwei', data: ziweiRes.data, result: ziweiRes, personName: '李白' });
  const ziweiDefault = await renderBoard(ZiweiBoard, { method: 'ziwei', data: ziweiRes.data, result: ziweiRes });
  assert.match(ziweiNamed, /李白 的紫微斗数/);
  assert.match(ziweiDefault, /紫微十二宫方盘/);

  const astroNamed = await renderBoard(AstrolabeBoard, { method: 'astrolabe', data: astroRes.data, result: astroRes, personName: '李白' });
  const astroDefault = await renderBoard(AstrolabeBoard, { method: 'astrolabe', data: astroRes.data, result: astroRes });
  assert.match(astroNamed, /李白 的西洋星盘/);
  assert.match(astroDefault, /西洋占星星盘/);
});
