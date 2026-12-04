import test from 'node:test';
import assert from 'node:assert/strict';
import {
  deleteDivinationRecord,
  extractSummaryTitleFromResult,
  hasRenderableDivinationResult,
  loadDivinationRecordResult,
  loadDivinationRecords,
  MAX_DIVINATION_RECORDS,
  mergeDivinationRecordsIntoStore,
  saveDivinationRecord,
} from '../../src/web/workspace/cases-store';

function installMemoryLocalStorage() {
  const map = new Map<string, string>();
  const mockStorage: Storage = {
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
  (globalThis as unknown as { localStorage?: Storage }).localStorage = mockStorage;
  return mockStorage;
}

test('extractSummaryTitleFromResult 与 hasRenderableDivinationResult 正确处理边界', () => {
  assert.equal(extractSummaryTitleFromResult(undefined), undefined);
  assert.equal(extractSummaryTitleFromResult({ summary: { title: '  乾为天 → 天风姤  ' } }), '乾为天 → 天风姤');
  assert.equal(extractSummaryTitleFromResult({ summary: { title: '   ' } }), undefined);

  assert.equal(hasRenderableDivinationResult(undefined), false);
  assert.equal(hasRenderableDivinationResult({}), false);
  assert.equal(hasRenderableDivinationResult({ summary: { title: '仅有标题' } }), false);
  assert.equal(hasRenderableDivinationResult({ data: { pal: 1 } }), true);
  assert.equal(hasRenderableDivinationResult({ prompt: { text: '解盘提示词' } }), true);
});

test('saveDivinationRecord 保留摘要与本地盘面、按 id/内容去重并突破 100 条限制', async () => {
  const storage = installMemoryLocalStorage();
  assert.equal(MAX_DIVINATION_RECORDS, 5000);

  const first = await saveDivinationRecord({
    type: 'divination',
    method: 'qimen',
    question: '今天工作如何',
    inputJson: JSON.stringify({ question: '今天工作如何', qimen: { scope: 'hour' } }),
    result: {
      summary: { title: '阴遁三局 · 值符天冲' },
      data: { bigArray: new Array(200).fill('payload-data') },
      prompt: { text: '完整奇门提示词' },
    },
  });

  assert.ok(first);
  assert.equal(first.summaryTitle, '阴遁三局 · 值符天冲');
  assert.equal('result' in first, false);

  const cachedResult = await loadDivinationRecordResult(first.id);
  assert.equal(hasRenderableDivinationResult(cachedResult), true);

  // 用同一 id 更新问题，createdAt 应保留，summaryTitle 也保留
  const updated = await saveDivinationRecord({
    id: first.id,
    type: 'divination',
    method: 'qimen',
    question: '更新后的奇门问题',
    inputJson: JSON.stringify({ question: '更新后的奇门问题', qimen: { scope: 'hour' } }),
    result: {
      summary: { title: '阴遁三局 · 值符天冲' },
      data: { updated: true },
    },
  });
  assert.ok(updated);
  assert.equal(updated.id, first.id);
  assert.equal(updated.createdAt, first.createdAt);
  assert.equal(loadDivinationRecords().length, 1);

  // 连续写入超过 100 条（155 条），不应触发旧版 100 条截断
  for (let i = 0; i < 154; i++) {
    await saveDivinationRecord({
      type: 'divination',
      method: 'liuyao',
      question: `批量测算-${i}`,
      inputJson: JSON.stringify({ idx: i }),
      result: { summary: { title: `卦象-${i}` }, data: { idx: i } },
    });
  }

  const all = loadDivinationRecords();
  assert.equal(all.length, 155);

  const rawLs = JSON.parse(storage.getItem('mingyu.v2.history.records') ?? '[]') as Array<Record<string, unknown>>;
  assert.deepEqual(rawLs.find((item) => item.id === first.id)?.result, {
    summary: { title: '阴遁三局 · 值符天冲' }, data: { updated: true },
  });
  assert.equal(rawLs.every((item) => 'result' in item), true);

  // merge 去重 + delete
  const added = await mergeDivinationRecordsIntoStore([
    { id: first.id, method: 'qimen', question: '重复ID应跳过', inputJson: '{}' },
    { id: 'imported-1', method: 'tarot', question: '导入塔罗', inputJson: '{"tarot":{}}', summaryTitle: '愚人' },
  ]);
  assert.equal(added, 1);
  assert.equal(loadDivinationRecords().length, 156);

  const afterDel = await deleteDivinationRecord('imported-1');
  assert.equal(afterDel.length, 155);
});
