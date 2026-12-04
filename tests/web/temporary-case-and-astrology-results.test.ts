import assert from 'node:assert/strict';
import test from 'node:test';
import { calculate, reprompt } from '../../src/core';
import { persistOptionalPersonCase } from '../../src/app/components/person/person-form-helpers';
import { createDefaultPersonalCase } from '../../src/web/workspace/cases-store';

const birth = { year: 1995, month: 3, day: 15, hour: 12, minute: 0, second: 0, latitude: 39.9, longitude: 116.4, timezone: 8 };
const reference = { kind: 'year' as const, year: 2031 };

test('保存已有命例档案失败时降级为临时资料，避免 URL 继续绑定原 caseId', () => {
  const editedDraft = createDefaultPersonalCase({
    id: 'case-existing-1',
    name: '已修改草稿',
    year: '1992',
    isTemporary: false,
  });

  const downgraded = persistOptionalPersonCase({
    shouldSaveToCase: () => true,
    saveToCasesStore: () => {
      throw new Error('QuotaExceededError');
    },
    getPerson: () => ({ ...editedDraft }),
  });
  assert.equal(downgraded.id, 'temporary');
  assert.equal(downgraded.isTemporary, true);
  assert.equal(downgraded.name, '已修改草稿');
  assert.equal(downgraded.year, '1992');

  const savedResult = createDefaultPersonalCase({
    id: 'case-existing-1',
    name: '已保存档案',
    isTemporary: false,
  });
  const persisted = persistOptionalPersonCase({
    shouldSaveToCase: () => true,
    saveToCasesStore: () => savedResult,
    getPerson: () => editedDraft,
  });
  assert.equal(persisted.id, 'case-existing-1');
  assert.equal(persisted.isTemporary, false);

  let saveCalled = false;
  const skippedSave = persistOptionalPersonCase({
    shouldSaveToCase: () => false,
    saveToCasesStore: () => {
      saveCalled = true;
      return savedResult;
    },
    getPerson: () => ({ ...editedDraft }),
  });
  assert.equal(saveCalled, false);
  assert.equal(skippedSave.id, 'case-existing-1');
});

test("当前快照追问要求已计算的法达星限与古典证据", async () => {
  const onlyFirdaria = await calculate('astrolabe', {
    question: '仅看古典法达',
    birth,
    flow: { reference, techniques: ['firdaria'] },
  });
  const strippedCurrent = JSON.parse(JSON.stringify(onlyFirdaria.data)) as Record<string, unknown>;
  delete (strippedCurrent.flow as Record<string, unknown>).firdaria;
  await assert.rejects(
    () => reprompt({ method: 'astrolabe', question: '追问', result: { ...onlyFirdaria, data: strippedCurrent } }),
    /不一致/,
  );

  // Even when classicalDignities is also stripped, explicit techniques: ['firdaria'] still requires flow.firdaria.
  const strippedBoth = JSON.parse(JSON.stringify(strippedCurrent)) as Record<string, unknown>;
  delete strippedBoth.classicalDignities;
  await assert.rejects(
    () => reprompt({ method: 'astrolabe', question: '追问', result: { ...onlyFirdaria, data: strippedBoth } }),
    /不一致/,
  );

  const defaultFlowRes = await calculate('astrolabe', {
    question: '默认推运核对',
    birth,
    flow: { reference },
  });
  const strippedDefault = JSON.parse(JSON.stringify(defaultFlowRes.data)) as Record<string, unknown>;
  delete (strippedDefault.flow as Record<string, unknown>).firdaria;
  await assert.rejects(
    () => reprompt({ method: 'astrolabe', question: '追问', result: { ...defaultFlowRes, data: strippedDefault } }),
    /不一致/,
  );
});

test('省略 flow.techniques 时 flow.selected 包含 firdaria，按 selected 重算结果一致', async () => {
  const first = await calculate('astrolabe', {
    question: '默认推运列表核对',
    birth,
    flow: { reference },
  });
  assert.deepEqual(first.data.flow?.selected, ['transit', 'solar-return', 'secondary', 'solar-arc', 'firdaria']);
  assert.ok(first.data.flow?.firdaria);

  const second = await calculate('astrolabe', {
    question: '默认推运列表核对',
    birth,
    flow: { reference, techniques: first.data.flow!.selected },
  });
  assert.deepEqual(second.data.flow, first.data.flow);
});
