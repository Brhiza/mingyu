import assert from 'node:assert/strict';
import test from 'node:test';
import { filterHistoryItems } from '../../src/app/components/history-items';
import { CUSTOM_ORACLE_LABEL } from '../../src/app/workspace-catalog';
import { normalizeDivinationAlias } from '../../src/app/workspace-router';
import {
  ACTIVE_CASE_ID_STORAGE_KEY,
  COMPATIBILITY_RECORDS_STORAGE_KEY,
  DIVINATION_RECORDS_STORAGE_KEY,
  MAX_PERSONAL_CASES,
  PERSONAL_CASES_STORAGE_KEY,
} from '../../src/web/workspace/case-codec';
import {
  LEGACY_SYDF_ACTIVE_CASE_KEY,
  LEGACY_SYDF_AI_KEYS_KEY,
  LEGACY_SYDF_CASES_KEY,
  LEGACY_SYDF_GUANGXING_BIRTH_KEY,
  LEGACY_SYDF_HISTORY_KEYS,
  LEGACY_SYDF_PREFERENCES_KEY,
  LEGACY_V1_ACTIVE_CASE_KEY,
  LEGACY_V1_AI_SETTINGS_KEY,
  LEGACY_V1_COMPAT_KEY,
  LEGACY_V1_HISTORY_KEY,
  LEGACY_V1_PERSONAL_CASES_KEY,
  detectLegacySydfStorage,
  ensureLegacySydfMigrated,
  hasAnyLegacySydfStorageKey,
  hasLegacyProfileKeys,
  importLegacySydfDataAsync,
} from '../../src/web/workspace/legacy-sydf-import';

function createMemoryStorage(initial: Record<string, string> = {}): Storage {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.has(key) ? map.get(key)! : null;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, String(value));
    },
  };
}

test('shiyue-oracle 路由别名归一及历史卡片保留「时月神谕」名称', () => {
  assert.equal(normalizeDivinationAlias('shiyue-oracle'), 'custom-oracle');
  assert.equal(normalizeDivinationAlias('custom-oracle'), 'custom-oracle');

  const items = filterHistoryItems(
    [
      {
        id: 'legacy-oracle-1',
        type: 'divination',
        method: 'shiyue-oracle',
        methodLabel: '',
        question: '今日行动指引',
        inputJson: '{"spreadId":"three","cardIds":[1,2,3]}',
        pinned: false,
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
    ],
    [],
    [],
    'all',
    '',
  );
  assert.equal(items.length, 1);
  assert.equal(items[0]?.badgeText, CUSTOM_ORACLE_LABEL);
});

test('一次性旧版 sydf 数据导入支持档案、活跃命主、历史回放、无效行跳过与明文 AI 密钥清理', async () => {
  const storage = createMemoryStorage({
    [LEGACY_SYDF_CASES_KEY]: JSON.stringify([
      {
        id: 'old-case-1',
        name: '林深',
        gender: 'female',
        dateType: 'lunar',
        isLeapMonth: false,
        date: '1994-08-15',
        time: '14:30',
        timeBasis: 'trueSolar',
        locationName: '浙江省 杭州市 西湖区',
        longitude: 120.13,
        latitude: 30.26,
        timezone: 8,
        isDefault: true,
      },
      {
        id: 'bad-case-1',
        name: '损坏日期',
        date: '1790-02-31',
      },
    ]),
    [LEGACY_SYDF_ACTIVE_CASE_KEY]: 'old-case-1',
    'shiyue-history': JSON.stringify([
      {
        id: 'old-hist-1',
        kind: 'shiyue-oracle',
        question: '事业方向抉择',
        summaryTitle: '三牌阵',
        spreadId: 'three',
        cardIds: [3, 9, 15],
        createdAt: '2026-02-01T10:00:00.000Z',
      },
      {
        id: 'old-hist-2',
        kind: 'liuyao',
        question: '近期求职',
        createdAt: '2026-02-02T10:00:00.000Z',
        result: { summary: { title: '山天大畜之泰' } },
      },
    ]),
    [LEGACY_SYDF_AI_KEYS_KEY]: JSON.stringify({ ch1: 'sk-old-key' }),
    [LEGACY_SYDF_PREFERENCES_KEY]: JSON.stringify({
      theme: 'yue',
      aiConfig: { baseUrl: 'https://api.example.com', apiKey: 'sk-legacy-inline' },
      aiChannels: [{ id: 'c1', apiKey: 'sk-chan-secret', model: 'gpt-4o' }],
    }),
  });

  const detectedBefore = detectLegacySydfStorage(storage);
  assert.equal(detectedBefore.hasLegacyData, true);
  assert.equal(detectedBefore.casesCount, 2);
  assert.equal(detectedBefore.historyCount, 2);
  assert.equal(detectedBefore.hasLegacyAiKeys, true);

  const summary = await importLegacySydfDataAsync({ storage });
  assert.equal(summary.personalCasesAdded, 1);
  assert.equal(summary.invalidCasesSkipped, 1);
  assert.equal(summary.historyAdded, 2);
  assert.equal(summary.legacyAiKeysCleared, true);

  // 因存在 1 条损坏档案，保留旧档案键防止误删，其余旧历史与密钥均已安全清理
  assert.ok(storage.getItem(LEGACY_SYDF_CASES_KEY) !== null);
  assert.equal(storage.getItem(LEGACY_SYDF_AI_KEYS_KEY), null);
  for (const key of LEGACY_SYDF_HISTORY_KEYS) {
    assert.equal(storage.getItem(key), null);
  }

  const sanitizedPrefs = JSON.parse(storage.getItem(LEGACY_SYDF_PREFERENCES_KEY) ?? '{}') as {
    theme?: string;
    aiConfig?: Record<string, unknown>;
    aiChannels?: Array<Record<string, unknown>>;
  };
  assert.equal(sanitizedPrefs.theme, 'yue');
  assert.equal('apiKey' in (sanitizedPrefs.aiConfig ?? {}), false);
  assert.equal('apiKey' in (sanitizedPrefs.aiChannels?.[0] ?? {}), false);

  assert.equal(storage.getItem(ACTIVE_CASE_ID_STORAGE_KEY), 'old-case-1');
  const importedCases = JSON.parse(storage.getItem(PERSONAL_CASES_STORAGE_KEY) ?? '[]') as Array<{
    id: string;
    name: string;
    calendar: string;
    useTrueSolarTime: boolean;
  }>;
  assert.equal(importedCases.length, 1);
  assert.equal(importedCases[0]?.name, '林深');
  assert.equal(importedCases[0]?.calendar, 'lunar');
  assert.equal(importedCases[0]?.useTrueSolarTime, true);

  const importedHistory = JSON.parse(storage.getItem(DIVINATION_RECORDS_STORAGE_KEY) ?? '[]') as Array<{
    id: string;
    method: string;
    methodLabel: string;
    inputJson: string;
  }>;
  assert.equal(importedHistory.length, 2);
  const oracleRec = importedHistory.find((r) => r.id === 'old-hist-1');
  assert.equal(oracleRec?.method, 'custom-oracle');
  assert.equal(oracleRec?.methodLabel, CUSTOM_ORACLE_LABEL);
  assert.deepEqual(JSON.parse(oracleRec?.inputJson ?? '{}'), { spreadId: 'three', cardIds: [3, 9, 15] });
});

test('旧版 guangxing-birth 回退导入并在无失效行时清理旧键；档案满容时保留旧键', async () => {
  const cleanStorage = createMemoryStorage({
    [LEGACY_SYDF_GUANGXING_BIRTH_KEY]: JSON.stringify({
      name: '观星旧档',
      gender: 'male',
      date: '1991-03-12',
      time: '08:15',
    }),
  });
  const cleanSummary = await importLegacySydfDataAsync({ storage: cleanStorage });
  assert.equal(cleanSummary.personalCasesAdded, 1);
  assert.equal(cleanStorage.getItem(LEGACY_SYDF_GUANGXING_BIRTH_KEY), null);
  assert.equal(detectLegacySydfStorage(cleanStorage).hasLegacyData, false);

  const fullCases = Array.from({ length: MAX_PERSONAL_CASES }, (_, i) => ({
    id: `existing-${i}`,
    name: `已有${i}`,
    year: '1990',
    month: '1',
    day: '1',
  }));
  const fullStorage = createMemoryStorage({
    [PERSONAL_CASES_STORAGE_KEY]: JSON.stringify(fullCases),
    [ACTIVE_CASE_ID_STORAGE_KEY]: 'existing-0',
    [LEGACY_SYDF_CASES_KEY]: JSON.stringify([{ id: 'extra-1', name: '溢出旧档', date: '1995-05-05' }]),
  });
  const fullSummary = await importLegacySydfDataAsync({ storage: fullStorage });
  assert.equal(fullSummary.personalCasesAdded, 0);
  assert.equal(fullSummary.personalCasesSkippedCapacity, 1);
  assert.ok(fullStorage.getItem(LEGACY_SYDF_CASES_KEY) !== null);
  assert.equal(fullStorage.getItem(ACTIVE_CASE_ID_STORAGE_KEY), 'existing-0');
});

test('兼容旧版 sydf.cc 字符串时区、数字区县键与 React V1 本地档案/合盘/占卜自动迁移', async () => {
  const storage = createMemoryStorage({
    [LEGACY_SYDF_CASES_KEY]: JSON.stringify([
      {
        id: 'vue-str-tz',
        label: '张若虚',
        gender: '女',
        dateType: 'solar',
        date: '1993/04/09T08:00:00',
        time: '09:15',
        timeBasis: 'trueSolar',
        locationName: '北京市 海淀区',
        provinceId: '110000',
        cityId: '110100',
        regionId: '110108',
        timezone: '+08:00',
      },
      {
        id: 'vue-tokyo',
        name: '东京旧档',
        gender: 'male',
        dateType: 'solar',
        year: 1998,
        month: 11,
        day: 2,
        time: '12:30',
        locationName: '日本 东京',
        timezone: 'Asia/Tokyo',
      },
    ]),
    [LEGACY_V1_PERSONAL_CASES_KEY]: JSON.stringify([
      {
        id: 'v1-case-1',
        type: 'single',
        name: '旧版一期档案',
        gender: 'female',
        chartType: 'bazi',
        birthText: '公历 1996-05-18',
        updatedAt: '2026-03-01T00:00:00.000Z',
        input: {
          analysisMode: 'single',
          chartType: 'bazi',
          name: '旧版一期档案',
          gender: 'female',
          year: '1996',
          month: '5',
          day: '18',
          dateType: 'solar',
          isLeapMonth: false,
          timeIndex: 4,
          birthHour: '08',
          birthMinute: '20',
          birthSecond: '0',
          birthPlace: '上海市 黄浦区',
          birthLongitude: '121.47',
          birthLatitude: '31.23',
          useTrueSolarTime: true,
        },
      },
    ]),
    [LEGACY_V1_COMPAT_KEY]: JSON.stringify([
      {
        id: 'v1-compat-1',
        type: 'compatibility',
        name: '一期合盘',
        primaryName: '甲',
        partnerName: '乙',
        updatedAt: '2026-03-02T00:00:00.000Z',
        input: {
          chartType: 'bazi',
          gender: 'male',
          year: '1992',
          month: '3',
          day: '4',
          dateType: 'solar',
          isLeapMonth: false,
          timeIndex: 5,
          partnerGender: 'female',
          partnerYear: '1994',
          partnerMonth: '7',
          partnerDay: '9',
          partnerDateType: 'lunar',
          partnerIsLeapMonth: false,
          partnerTimeIndex: 6,
        },
      },
    ]),
    [LEGACY_V1_HISTORY_KEY]: JSON.stringify([
      {
        id: 'v1-hist-1',
        type: 'divination',
        method: 'meihua',
        question: '旧版梅花记录',
        updatedAt: '2026-03-03T00:00:00.000Z',
        draft: { num1: 3, num2: 5 },
      },
    ]),
    [LEGACY_V1_ACTIVE_CASE_KEY]: 'v1-case-1',
  });

  assert.equal(hasAnyLegacySydfStorageKey(storage), true);
  const detected = detectLegacySydfStorage(storage);
  assert.equal(detected.casesCount, 3);
  assert.equal(detected.compatibilityCount, 1);
  assert.equal(detected.historyCount, 1);

  const summary = await ensureLegacySydfMigrated(storage);
  assert.ok(summary);
  assert.equal(summary.personalCasesAdded, 3);
  assert.equal(summary.compatibilityAdded, 1);
  assert.equal(summary.historyAdded, 1);
  assert.equal(summary.invalidCasesSkipped, 0);
  assert.equal(storage.getItem(ACTIVE_CASE_ID_STORAGE_KEY), 'v1-case-1');
  assert.equal(hasAnyLegacySydfStorageKey(storage), false);

  const cases = JSON.parse(storage.getItem(PERSONAL_CASES_STORAGE_KEY) ?? '[]') as Array<{
    id: string;
    name: string;
    gender: string;
    districtId: string;
    timezone?: number;
    timeZoneId?: string;
    longitude?: number;
  }>;
  const haidian = cases.find((c) => c.id === 'vue-str-tz');
  assert.ok(haidian);
  assert.equal(haidian.name, '张若虚');
  assert.equal(haidian.gender, 'female');
  assert.equal(haidian.districtId, '北京市__北京市__海淀区');
  assert.equal(haidian.timezone, 8);
  assert.ok(typeof haidian.longitude === 'number');

  const tokyo = cases.find((c) => c.id === 'vue-tokyo');
  assert.equal(tokyo?.timeZoneId, 'Asia/Tokyo');
  assert.equal(tokyo?.timezone, undefined);

  const compat = JSON.parse(storage.getItem(COMPATIBILITY_RECORDS_STORAGE_KEY) ?? '[]') as Array<{ id: string }>;
  assert.equal(compat.length, 1);
  assert.equal(compat[0]?.id, 'v1-compat-1');
});

test('旧版迁移精准识别无效占位键、24:00/timeIndex、DST 消歧及历史别名与即时盘元数据', async () => {
  // 仅含空白 apiKey 或无有效日期的 guangxing-birth 时，不应误触迁移与横幅
  const noopStorage = createMemoryStorage({
    [LEGACY_SYDF_CASES_KEY]: '[]',
    [LEGACY_SYDF_GUANGXING_BIRTH_KEY]: JSON.stringify({ gender: 'male' }),
    [LEGACY_V1_AI_SETTINGS_KEY]: JSON.stringify({ apiKey: '   ', baseUrl: 'https://example.com' }),
  });
  assert.equal(hasLegacyProfileKeys(noopStorage), false);
  assert.equal(hasAnyLegacySydfStorageKey(noopStorage), false);
  assert.equal(detectLegacySydfStorage(noopStorage).hasLegacyData, false);

  // 仅历史记录或密钥时，hasAnyLegacySydfStorageKey 为 true 但 hasLegacyProfileKeys 为 false
  const historyOnly = createMemoryStorage({
    'shiyue-name-number-history': JSON.stringify([
      {
        id: 'nn-1',
        kind: 'kongming',
        question: '问前程',
        createdAt: '2026-03-04T08:00:00.000Z',
      },
    ]),
  });
  assert.equal(hasLegacyProfileKeys(historyOnly), false);
  assert.equal(hasAnyLegacySydfStorageKey(historyOnly), true);

  // 混合：24:00、timeIndex 回退、Asia/Shanghai 归一、V1 空 timeZoneId、DST 重复小时与不存在钟点、huangji/wuyun/instant 及 V1 AI 密钥
  const richStorage = createMemoryStorage({
    [LEGACY_SYDF_CASES_KEY]: JSON.stringify([
      {
        id: 'vue-2400',
        name: '夜半测试',
        date: '1995-07-10',
        time: '24:00',
        timezone: 'PRC',
      },
      {
        id: 'vue-time-idx',
        name: '时辰测试',
        date: '1991-06-01',
        timeIndex: 4,
        timezone: 'Asia/Shanghai',
      },
      {
        id: 'vue-dst-fold',
        name: '纽约回拨',
        date: '2023-11-05',
        time: '01:30',
        timezone: 'America/New_York',
      },
      {
        id: 'vue-dst-gap',
        name: '纽约春跳无效',
        date: '2023-03-12',
        time: '02:30',
        timezone: 'America/New_York',
      },
    ]),
    [LEGACY_V1_PERSONAL_CASES_KEY]: JSON.stringify([
      {
        id: 'v1-null-tz',
        name: '一期空时区',
        updatedAt: '2026-03-01T00:00:00.000Z',
        timeZoneId: null,
        input: {
          year: '1996',
          month: '5',
          day: '18',
          dateType: 'solar',
          timeIndex: 6,
          timeZoneId: '',
        },
      },
    ]),
    'shiyue-name-number-history': JSON.stringify([
      {
        id: 'h-kongming',
        kind: 'kongming',
        question: '问功名',
        createdAt: '2026-03-04T08:00:00.000Z',
      },
      {
        id: 'h-huangji',
        kind: 'huangji',
        question: '流年运势',
        createdAt: '2026-03-05T08:00:00.000Z',
      },
      {
        id: 'h-wuyun',
        kind: 'wuyun',
        question: '岁运调养',
        createdAt: '2026-03-06T08:00:00.000Z',
      },
      {
        id: 'h-instant',
        type: 'instant',
        instantType: 'qimen',
        timeStandard: 'true-solar',
        date: '2026-03-07',
        time: '10:15',
        createdAt: '2026-03-07T02:15:00.000Z',
      },
    ]),
    [LEGACY_V1_AI_SETTINGS_KEY]: JSON.stringify({
      enabled: true,
      baseUrl: 'https://api.example.com/v1',
      apiKey: 'sk-v1-secret-123',
      model: 'gpt-4o-mini',
    }),
  });

  const summary = await importLegacySydfDataAsync({ storage: richStorage });
  assert.equal(summary.personalCasesAdded, 4);
  assert.equal(summary.invalidCasesSkipped, 1);
  assert.equal(summary.historyAdded, 4);
  assert.equal(summary.legacyAiKeysCleared, true);

  const importedCases = JSON.parse(richStorage.getItem(PERSONAL_CASES_STORAGE_KEY) ?? '[]') as Array<{
    id: string;
    birthHour: string;
    birthMinute: string;
    timeIndex: number | string;
    timezone?: number;
    timeZoneId?: string;
  }>;
  const case2400 = importedCases.find((c) => c.id === 'vue-2400');
  assert.equal(case2400?.birthHour, '23');
  assert.equal(case2400?.birthMinute, '59');
  assert.equal(case2400?.timeIndex, 12);
  assert.equal(case2400?.timezone, 8);
  assert.equal(case2400?.timeZoneId, undefined);

  const caseIdx = importedCases.find((c) => c.id === 'vue-time-idx');
  assert.equal(caseIdx?.timeIndex, 4);
  assert.equal(caseIdx?.timezone, 8);

  const caseFold = importedCases.find((c) => c.id === 'vue-dst-fold');
  assert.equal(typeof caseFold?.timezone, 'number');
  assert.equal(caseFold?.timeZoneId, 'America/New_York');

  assert.ok(importedCases.some((c) => c.id === 'v1-null-tz'));
  assert.equal(richStorage.getItem('shiyue-name-number-history'), null);

  const history = JSON.parse(richStorage.getItem(DIVINATION_RECORDS_STORAGE_KEY) ?? '[]') as Array<{
    id: string;
    type: string;
    method: string;
    methodLabel: string;
    timeStandard?: string;
    inputJson: string;
  }>;
  assert.equal(history.find((r) => r.id === 'h-kongming')?.methodLabel, '孔明神数');
  assert.equal(history.find((r) => r.id === 'h-huangji')?.method, 'huangji-jingshi');
  assert.equal(history.find((r) => r.id === 'h-wuyun')?.method, 'wuyun-liuqi');
  const instantRow = history.find((r) => r.id === 'h-instant');
  assert.equal(instantRow?.type, 'instant');
  assert.equal(instantRow?.timeStandard, 'true-solar');
  assert.equal(JSON.parse(instantRow?.inputJson ?? '{}').date, '2026-03-07');

  const sanitizedAi = JSON.parse(richStorage.getItem(LEGACY_V1_AI_SETTINGS_KEY) ?? '{}') as Record<string, unknown>;
  assert.equal('apiKey' in sanitizedAi, false);
  assert.equal(sanitizedAi.model, 'gpt-4o-mini');
});
