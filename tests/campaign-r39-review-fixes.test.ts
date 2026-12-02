import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import path from 'node:path';
import test, { type TestContext } from 'node:test';
import { calculate, reprompt } from '../src/core';
import { scanLegacyAstrolabePeriod } from '../src/systems/astrolabe-period';

function setGlobal(t: TestContext, name: string, value: unknown) {
  const before = Object.getOwnPropertyDescriptor(globalThis, name);
  Object.defineProperty(globalThis, name, { configurable: true, value });
  t.after(() => {
    if (before) Object.defineProperty(globalThis, name, before);
    else Reflect.deleteProperty(globalThis, name);
  });
}

test('R39-1: 历史星盘周期回放使用旧版角度取模算法并保持 2026-11-01 交点顺序通过追问校验', async () => {
  const periodSource = fs.readFileSync(
    path.join(process.cwd(), 'src/systems/astrolabe-period.ts'),
    'utf8',
  );
  const legacyBlockMatch = /export function scanLegacyAstrolabePeriod[\s\S]*$/.exec(periodSource);
  assert.ok(legacyBlockMatch, '应存在 scanLegacyAstrolabePeriod');
  assert.match(legacyBlockMatch[0], /const legacyNorm = \(n: number\) => \(\(n % 360\) \+ 360\) % 360;/);
  assert.match(legacyBlockMatch[0], /const wrap = \(n: number\) => legacyNorm\(n \+ 180\) - 180;/);
  assert.match(legacyBlockMatch[0], /crossing\(legacyNorm\(natalPoint\.longitude \+ offset\), true\)/);
  assert.doesNotMatch(legacyBlockMatch[0], /\bnorm\(/, '旧版回放函数内不应再混用新版 normalizeDegrees');

  const input = {
    birth: {
      year: 1990,
      month: 5,
      day: 15,
      hour: 14,
      minute: 30,
      latitude: 39.9,
      longitude: 116.4,
      timezone: 8,
    },
    question: '十一月周期如何？',
    flow: {
      reference: { kind: 'month' as const, year: 2026, month: 11 },
      techniques: ['transit' as const],
      period: {
        start: '2026-11-01T00:00:00Z',
        end: '2026-11-08T00:00:00Z',
      },
    },
  };
  const current = await calculate('astrolabe', input);
  const legacyPeriod = scanLegacyAstrolabePeriod(input.flow.period, input.birth, current.data);

  const archived = JSON.parse(JSON.stringify(current)) as typeof current & {
    data: Record<string, unknown>;
  };
  delete archived.data.classicalDignities;
  (archived.data.flow as Record<string, unknown>).period = legacyPeriod;

  const followup = await reprompt({
    method: 'astrolabe',
    result: archived,
    question: '重点看哪天？',
  });
  assert.ok(followup.prompt.text.length > 0);

  const tampered = JSON.parse(JSON.stringify(archived)) as typeof archived;
  const tamperedMoon = (tampered.data.flow as { period: typeof legacyPeriod }).period.events.find(
    (item) => item.kind === 'moon_phase',
  );
  if (tamperedMoon?.touches?.length) {
    tamperedMoon.touches[0].deviation += 1;
  } else {
    (tampered.data.flow as { period: typeof legacyPeriod }).period.events[0].utcTimestamp += 60_000;
  }
  await assert.rejects(
    () => reprompt({ method: 'astrolabe', result: tampered, question: '重点看哪天？' }),
    /不一致/,
  );
});

test('R39-2: 历史起名回放仅纳入当前性别池与通用池字符，不混入异性专用字', async () => {
  const namingSource = fs.readFileSync(
    path.join(process.cwd(), 'src/systems/chinese-naming.ts'),
    'utf8',
  );
  const legacyMatch = /async function legacyDataFor[\s\S]*?\n\}/.exec(namingSource);
  assert.ok(legacyMatch, '应存在 legacyDataFor');
  assert.doesNotMatch(legacyMatch[0], /allCurated/, 'legacyDataFor 不应合并全性别池 allCurated');
  assert.match(legacyMatch[0], /poolSets\[gender\]\.has\(key\) \|\| poolSets\.general\.has\(key\)/);

  const current = await calculate('chinese-naming', {
    surname: '欧阳',
    givenNameLength: 1,
    gender: 'general',
    question: '请帮我分析单字名候选',
  });
  assert.equal(current.data.selectedCharacters.includes('萱'), false);
  assert.equal(current.data.selectedCharacters.includes('滞'), true);

  // 构造仅含旧版多写作法的归档快照以命中 legacyDataFor 回放分支
  const archived = JSON.parse(JSON.stringify(current));
  const targetCandidate = archived.data.candidates.find(
    (item: { alternateSpellings?: string[] }) => !item.alternateSpellings,
  );
  assert.ok(targetCandidate);
  const legacyResponse = await reprompt({
    method: 'chinese-naming',
    result: archived,
    question: '再挑几个稳重的名字',
  });
  assert.ok(legacyResponse.prompt.text.includes('欧阳'));

  const polluted = JSON.parse(JSON.stringify(current));
  polluted.data.selectedCharacters = [
    ...polluted.data.selectedCharacters.filter((ch: string) => ch !== '滞'),
    '萱',
  ];
  await assert.rejects(
    () =>
      reprompt({
        method: 'chinese-naming',
        result: polluted,
        question: '再挑几个稳重的名字',
      }),
    /不一致/,
  );
});

test('R39-3: history-backup-ops 分片加载失败时不阻塞保存边界且不永久毒化后续重试', async (t) => {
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
    `../src/v2-ui/cases-store?r39_test=${Date.now()}_${Math.random()}`
  )) as typeof import('../src/v2-ui/cases-store');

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
