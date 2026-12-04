import assert from 'node:assert/strict';

import { registerHooks } from 'node:module';

import test, { type TestContext } from 'node:test';

function setGlobal(t: TestContext, name: string, value: unknown) {
  const before = Object.getOwnPropertyDescriptor(globalThis, name);
  Object.defineProperty(globalThis, name, { configurable: true, value });
  t.after(() => {
    if (before) Object.defineProperty(globalThis, name, before);
    else Reflect.deleteProperty(globalThis, name);
  });
}

test('history-backup-ops 分片加载失败时不阻塞保存边界且不永久毒化后续重试', async (t) => {
  const storageMap = new Map<string, string>();
  const mockStorage = {
    getItem: (key: string) => storageMap.get(key) ?? null,
    setItem: (key: string, value: string) => {
      storageMap.set(key, String(value));
    },
    removeItem: (key: string) => {
      storageMap.delete(key);
    },
  };
  setGlobal(t, 'localStorage', mockStorage);
  setGlobal(t, 'window', {
    localStorage: mockStorage,
    dispatchEvent: () => true,
  });

  let shouldFailHistoryLoad = true;
  const hook = registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier.includes('history-backup-ops') && shouldFailHistoryLoad) {
        return {
          url: `mingyu-test://failed-history-ops-${Date.now()}-${Math.random()}`,
          shortCircuit: true,
        };
      }
      return nextResolve(specifier, context);
    },
    load(url, context, nextLoad) {
      if (url.startsWith('mingyu-test://failed-history-ops-')) {
        throw new Error('Failed to fetch dynamically imported module');
      }
      return nextLoad(url, context);
    },
  });
  t.after(() => hook.deregister());

  const storeMod = (await import(
    `../../src/web/workspace/cases-store?r39_test=${Date.now()}_${Math.random()}`
  )) as typeof import('../../src/web/workspace/cases-store');

  // 1) 首轮加载失败时：saveDivinationRecord 返回 null（不 reject），读取/删除也不抛出异常
  const failedSave = await storeMod.saveDivinationRecord({
    type: 'divination',
    method: 'liuyao',
    question: '测试加载失败降级',
    caseId: null,
    inputJson: '{}',
    result: { summary: { title: '测试', lines: [] }, prompt: { text: '测试' }, data: {} },
  });
  assert.equal(failedSave, null);
  assert.equal(await storeMod.loadDivinationRecordResult('missing-id'), undefined);
  assert.deepEqual(await storeMod.deleteDivinationRecord('missing-id'), []);

  // 2) 分片恢复可用后：后续调用可重新拉起 import('./history-backup-ops') 并成功写盘
  shouldFailHistoryLoad = false;
  const recoveredSave = await storeMod.saveDivinationRecord({
    type: 'divination',
    method: 'liuyao',
    question: '测试恢复保存',
    caseId: null,
    inputJson: '{}',
    result: { summary: { title: '恢复', lines: [] }, prompt: { text: '恢复' }, data: {} },
  });
  assert.ok(recoveredSave && recoveredSave.id);
});
