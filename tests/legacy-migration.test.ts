import test from 'node:test';
import assert from 'node:assert/strict';
import {
  LEGACY_HISTORY_MIGRATED_KEY,
  LEGACY_SYNC_MIGRATED_KEY,
  migrateLegacyHistoryToDb,
  migrateLegacySyncStorage,
} from '../src/v2-ui/legacy-migration';
import { loadDivinationRecords, loadPersonalCases, getActiveCaseId } from '../src/v2-ui/cases-store';
import { loadWebAiProfiles, readWebAiConfig } from '../src/web-ai';

function createMemoryStorage(initial: Record<string, string> = {}): Storage {
  const map = new Map<string, string>(Object.entries(initial));
  const storage: Storage = {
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
  return storage;
}

test('完整迁移旧版时月东方命主档案、AI 自定义接口与历史记录，且不破坏原键与幂等运行', async () => {
  const storage = createMemoryStorage({
    'shiyue-cases': JSON.stringify([
      {
        id: 'sydf-case-1',
        name: '张三',
        label: '张三（主命例）',
        gender: 'male',
        date: '1992-05-18',
        dateType: 'solar',
        isLeapMonth: false,
        time: '08:30',
        timeBasis: 'trueSolar',
        locationName: '浙江省杭州市',
        longitude: '120.15',
        latitude: '30.28',
        timezone: '8',
        isDefault: true,
      },
      {
        id: 'sydf-case-2',
        name: '李四',
        gender: 'female',
        date: '1995-08-12',
        dateType: 'lunar',
        isLeapMonth: true,
        time: '23:15',
        timeBasis: 'clock',
        locationName: '北京市',
        isDefault: false,
      },
    ]),
    'shiyue-active-case-v1': 'sydf-case-2',
    'shiyue-preferences': JSON.stringify({
      activeAiChannelId: 'custom-deepseek',
      aiChannels: [
        { id: 'builtin', name: '内置', provider: 'builtin', baseUrl: '', model: '', apiKey: '' },
        {
          id: 'custom-deepseek',
          name: '我的 DeepSeek',
          provider: 'openai-compatible',
          baseUrl: 'https://api.deepseek.com/v1',
          model: 'deepseek-chat',
          apiKey: '',
        },
      ],
    }),
    'shiyue-ai-keys-v1': JSON.stringify({
      'custom-deepseek': 'sk-legacy-123456',
    }),
    'shiyue-history': JSON.stringify([
      {
        id: 'hist-liuyao-1',
        kind: 'liuyao',
        methodLabel: '六爻',
        question: '问下半年事业变化',
        createdAt: 1735689600000,
        result: {
          originalName: '泽火革',
          changedName: '水火既济',
          yaoArray: [7, 8, 9, 7, 6, 8],
        },
      },
      {
        id: 'hist-ssgw-1',
        kind: 'ssgw',
        question: '今日签问',
        createdAt: 1735693200000,
        result: {
          number: 28,
          title: '第二十八签 上上',
        },
      },
      {
        id: 'hist-qimen-1',
        kind: 'qimen',
        question: '奇门求财',
        createdAt: 1735696800000,
        result: {
          scope: 'hour',
          layout: 'feipan',
          summary: '阴遁二局 · 值符天辅',
        },
      },
    ]),
  });

  // 注入为 globalThis.localStorage 供 cases-store 与 web-ai 读检
  (globalThis as unknown as { localStorage?: Storage }).localStorage = storage;
  (globalThis as unknown as { window?: { localStorage: Storage; dispatchEvent: () => boolean } }).window = {
    localStorage: storage,
    dispatchEvent: () => true,
  };

  const syncRes = migrateLegacySyncStorage(storage);
  assert.equal(syncRes.skipped, false);
  assert.equal(syncRes.casesAdded, 2);
  assert.equal(syncRes.activeCaseRestored, true);
  assert.equal(syncRes.aiProfilesAdded, 1);
  assert.equal(syncRes.aiConfigured, true);

  const cases = loadPersonalCases();
  assert.equal(cases.length, 2);
  const c1 = cases.find((c) => c.id === 'sydf-case-1')!;
  const c2 = cases.find((c) => c.id === 'sydf-case-2')!;
  assert.equal(c1.name, '张三');
  assert.equal(c1.useTrueSolarTime, true);
  assert.equal(c1.birthHour, '8');
  assert.equal(c1.birthMinute, '30');
  assert.equal(c1.longitude, 120.15);
  assert.equal(c1.pinned, true);
  assert.equal(c2.calendar, 'lunar');
  assert.equal(c2.isLeapMonth, true);
  assert.equal(c2.timeIndex, 12);
  assert.equal(getActiveCaseId(), 'sydf-case-2');

  const profiles = loadWebAiProfiles();
  assert.equal(profiles.length, 1);
  assert.equal(profiles[0]?.apiKey, 'sk-legacy-123456');
  const aiCfg = readWebAiConfig();
  assert.equal(aiCfg.baseUrl, 'https://api.deepseek.com/v1');
  assert.equal(aiCfg.model, 'deepseek-chat');
  assert.equal(aiCfg.apiKey, 'sk-legacy-123456');

  const histRes = await migrateLegacyHistoryToDb(storage);
  assert.equal(histRes.skipped, false);
  assert.equal(histRes.historyAdded, 3);

  const v2Records = loadDivinationRecords();
  assert.equal(v2Records.length, 3);
  const liuyaoRec = v2Records.find((r) => r.id === 'hist-liuyao-1')!;
  assert.equal(liuyaoRec.summaryTitle, '泽火革');
  assert.equal(Boolean((liuyaoRec as { result?: unknown }).result), true);
  assert.deepEqual(JSON.parse(liuyaoRec.inputJson).liuyao, {
    method: 'manual',
    yaos: [7, 8, 9, 7, 6, 8],
  });

  const ssgwRec = v2Records.find((r) => r.id === 'hist-ssgw-1')!;
  assert.deepEqual(JSON.parse(ssgwRec.inputJson).ssgw, { method: 'manual', number: 28 });

  const qimenRec = v2Records.find((r) => r.id === 'hist-qimen-1')!;
  assert.deepEqual(JSON.parse(qimenRec.inputJson).qimen, { method: 'feipan', scope: 'hour' });

  // 二次调用应幂等跳过，且旧版键完整保留（支持回滚）
  assert.equal(migrateLegacySyncStorage(storage).skipped, true);
  assert.equal((await migrateLegacyHistoryToDb(storage)).skipped, true);
  assert.equal(storage.getItem(LEGACY_SYNC_MIGRATED_KEY), '1');
  assert.equal(storage.getItem(LEGACY_HISTORY_MIGRATED_KEY), '1');
  assert.ok(storage.getItem('shiyue-cases'));
  assert.ok(storage.getItem('shiyue-history'));
  assert.ok(storage.getItem('shiyue-ai-keys-v1'));
});

test('支持 guangxing-birth 兜底且不覆盖 V2 已有 AI 配置', () => {
  const storage = createMemoryStorage({
    'guangxing-birth': JSON.stringify({
      name: '广兴老档案',
      gender: 'female',
      date: '1988-11-05',
      dateType: 'solar',
      isLeapMonth: false,
      time: '14:20',
      timeBasis: 'clock',
      locationName: '四川省成都市',
    }),
    'shiyue-preferences': JSON.stringify({
      aiConfig: {
        enabled: true,
        baseUrl: 'https://old.example.com/v1',
        model: 'old-model',
        apiKey: 'sk-old',
      },
    }),
    'mingyu.v2.ai.baseUrl': 'https://v2.example.com/v1',
    'mingyu.v2.ai.model': 'v2-model',
    'mingyu.v2.ai.apiKey': 'sk-v2-keep',
  });

  (globalThis as unknown as { localStorage?: Storage }).localStorage = storage;

  const res = migrateLegacySyncStorage(storage);
  assert.equal(res.casesAdded, 1);
  assert.equal(res.activeCaseRestored, true);
  assert.equal(res.aiProfilesAdded, 1);
  assert.equal(res.aiConfigured, false);
  assert.equal(storage.getItem('mingyu.v2.ai.baseUrl'), 'https://v2.example.com/v1');
  assert.equal(storage.getItem('mingyu.v2.ai.model'), 'v2-model');
});
