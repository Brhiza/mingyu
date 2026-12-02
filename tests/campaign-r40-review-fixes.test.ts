import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import path from 'node:path';
import test, { type TestContext } from 'node:test';

function setGlobal(t: TestContext, name: string, value: unknown) {
  const before = Object.getOwnPropertyDescriptor(globalThis, name);
  Object.defineProperty(globalThis, name, { configurable: true, value });
  t.after(() => {
    if (before) Object.defineProperty(globalThis, name, before);
    else Reflect.deleteProperty(globalThis, name);
  });
}

test('R40-1a: vite:preloadError 仅在确认触发安全刷新时阻止默认报错', () => {
  const webSource = fs.readFileSync(path.join(process.cwd(), 'src/web.ts'), 'utf8');
  assert.match(
    webSource,
    /window\.addEventListener\('vite:preloadError',\s*\(event\)\s*=>\s*\{\s*if\s*\(triggerSafeChunkReload\(\)\)\s*\{\s*event\.preventDefault\(\);\s*\}\s*\}\)/,
    '自动刷新被冷却拦截时不应调用 event.preventDefault() 吞掉分片错误',
  );
});

test('R40-1b: 动态导入返回 undefined 时不毒化 historyOpsPromise 且恢复后可重新保存', async (t) => {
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

  let resolveUndefinedChunk = true;
  const hook = registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier.includes('history-backup-ops') && resolveUndefinedChunk) {
        return {
          url: `mingyu-test://undefined-history-ops-${Date.now()}-${Math.random()}`,
          shortCircuit: true,
        };
      }
      return nextResolve(specifier, context);
    },
    load(url, context, nextLoad) {
      if (url.startsWith('mingyu-test://undefined-history-ops-')) {
        return {
          format: 'module',
          source: 'export default undefined;',
          shortCircuit: true,
        };
      }
      return nextLoad(url, context);
    },
  });
  t.after(() => hook.deregister());

  const storeMod = (await import(
    `../src/v2-ui/cases-store?r40_test=${Date.now()}_${Math.random()}`
  )) as typeof import('../src/v2-ui/cases-store');

  const firstSave = await storeMod.saveDivinationRecord({
    type: 'divination',
    method: 'liuyao',
    question: '模拟被取消的预加载返回 undefined',
    caseId: null,
    inputJson: '{}',
    result: { summary: { title: '测试', lines: [] }, prompt: { text: '测试' }, data: {} },
  });
  assert.equal(firstSave, null);
  assert.equal(await storeMod.loadDivinationRecordResult('missing-id'), undefined);
  assert.deepEqual(await storeMod.deleteDivinationRecord('missing-id'), []);

  resolveUndefinedChunk = false;
  const recoveredSave = await storeMod.saveDivinationRecord({
    type: 'divination',
    method: 'liuyao',
    question: '恢复后保存',
    caseId: null,
    inputJson: '{}',
    result: { summary: { title: '恢复', lines: [] }, prompt: { text: '恢复' }, data: {} },
  });
  assert.ok(recoveredSave && recoveredSave.id);
});

test('R40-2: package.json 声明的最低 Node 版本与测试所使用的 registerHooks 要求一致', () => {
  const pkg = JSON.parse(
    fs.readFileSync(path.join(process.cwd(), 'package.json'), 'utf8'),
  ) as { engines?: { node?: string } };
  const match = /^>=(\d+)\.(\d+)\.(\d+)$/.exec(pkg.engines?.node ?? '');
  assert.ok(match, 'engines.node 应声明明确最低版本');
  const major = Number(match[1]);
  const minor = Number(match[2]);
  assert.ok(major > 22 || (major === 22 && minor >= 15), `engines.node (${pkg.engines?.node}) 应 >= 22.15.0`);
});
