import { buildResultPageRepromptRequest } from '../../src/app/components/result/result-prompt';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';

import test from 'node:test';

import { type CompactableCalculationResult } from '../../src/core/compact';
import { calculate, reprompt } from '../../src/core';

import { localStaticDataset } from '../../src/systems/static-data-local';
import { normalizeAgentToolInput } from '../../src/core/tool-input-normalizer';
import {
  exportAllDivinationRecordsForBackup, importDivinationRecords, loadDivinationRecordResult, saveDivinationRecord,
} from '../../src/web/workspace/cases-store';
import { DIVINATION_RECORDS_STORAGE_KEY } from '../../src/web/workspace/case-codec';
import { decodeDivinationHistory } from '../../src/web/workspace/divination-codec';
import worker from '../../src/worker';

const question = '按原盘继续追问';
const currentTime = '2025-01-24T12:00:00+08:00';
const divinationTime = '2025-01-24T11:45:00+08:00';

const env = { ASSETS: { async fetch(request: Request) {
  const name = new URL(request.url).pathname.split('/').at(-1);
  return name === 'bazi-climate-rules.json'
    ? Response.json(await localStaticDataset('bazi-climate-rules'))
    : new Response(null, { status: 404 });
} } };

function post(path: string, body: unknown) {
  return worker.fetch(new Request(`https://mingyu.example${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
    body: JSON.stringify(body),
  }), env);
}

async function router(name: string, args: object) {
  const response = await post('/mcp?mode=router', {
    jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args },
  });
  assert.equal(response.status, 200);
  const { result } = await response.json();
  assert.ok(result);
  assert.equal(result.isError, undefined, JSON.stringify(result.structuredContent));
  return result.structuredContent;
}

// Archived d1 tokens contain the complete data tree, even for bazi-ziwei.

test('P1-1 玛雅的闰日午后与过境日期在 HTTP、CLI 和 MCP Router 一致', async () => {
  const person1 = { year: 2000, month: 2, day: 29, hour: 13, minute: 30, timezone: -8 };
  const input = { person1, question, currentTime: '2025-01-01T04:00:00Z' };
  const http = await post('/api/calculate', { method: 'maya', input });
  assert.equal(http.status, 200);
  const cli = JSON.parse(execFileSync(process.execPath, ['--import', 'tsx', 'src/cli.ts', 'calculate', 'maya', JSON.stringify(input)], { encoding: 'utf8' }));
  const mcp = await router('calculate', { method: 'maya', input, responseMode: 'full' });
  for (const result of [await http.json(), cli, mcp]) {
    assert.equal(result.data.kin, 212);
    assert.equal(result.data.dailyTransit.date, '2024-12-31');
    assert.deepEqual(result.data.input.person1, person1);
  }

  const zoned = await router('calculate', {
    method: 'maya', responseMode: 'full',
    input: { ...input, person1: { name: '甲', birth: {
      year: 2000, month: 2, day: 29, clock: '13:30:45', timeZoneId: 'America/Los_Angeles',
    } } },
  });
  assert.equal(zoned.data.kin, 212);
  assert.equal(zoned.data.dailyTransit.date, '2024-12-31');
  assert.deepEqual(zoned.data.input.person1, {
    name: '甲', year: 2000, month: 2, day: 29, hour: 13, minute: 30, second: 45, timeZoneId: 'America/Los_Angeles',
  });
  assert.deepEqual(normalizeAgentToolInput('maya', { ...input, person1: '2000-02-29' }).person1, {
    year: 2000, month: 2, day: 29,
  });
});

test('P1-2 历史保存、备份导出和导入原样往返时间信封及无信封旧盘', async (t) => {
  const memoryStorage = () => {
    const data = new Map<string, string>();
    return {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => { data.set(key, value); },
    } as Storage;
  };
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: memoryStorage() });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'localStorage', original);
    else Reflect.deleteProperty(globalThis, 'localStorage');
  });
  const result = await calculate('meihua', {
    question, currentTime, divinationTime, meihua: { method: 'number', number: 135 },
  }) as CompactableCalculationResult;
  const { timeBasis, ...legacy } = result;
  assert.ok(timeBasis);
  for (const [id, snapshot] of [['modern', result], ['legacy', legacy]] as const) {
    const saved = await saveDivinationRecord({ id, method: 'meihua', question: id, inputJson: '{}', result: snapshot });
    assert.ok(saved);
    assert.deepEqual(await loadDivinationRecordResult(saved.id), JSON.parse(JSON.stringify(snapshot)));
  }
  const backup = await exportAllDivinationRecordsForBackup(undefined, { localOnly: true });
  assert.equal(backup.length, 2);
  const restoreStorage = memoryStorage();
  assert.equal((await importDivinationRecords(JSON.parse(JSON.stringify(backup)), restoreStorage)).added, 2);
  const restored = decodeDivinationHistory(restoreStorage.getItem(DIVINATION_RECORDS_STORAGE_KEY));
  assert.equal(restored.length, 2);
  for (const { meta, fullResult } of restored) {
    const snapshot = fullResult as CompactableCalculationResult;
    assert.equal(snapshot.currentTime, currentTime);
    assert.deepEqual(snapshot.timeBasis, meta.id === 'modern' ? timeBasis : undefined);
    const follow = () => reprompt({ method: 'meihua', question, result: snapshot });
    if (meta.id === 'modern') assert.match((await follow()).prompt.text, /按原盘继续追问/);
    else await assert.rejects(follow, { code: 'REPROMPT_SNAPSHOT_TAMPERED' });
  }

  const request = buildResultPageRepromptRequest('meihua', question, currentTime, {
    latestPayload: {}, latestResult: result,
  }, {});
  assert.deepEqual((request.result as typeof result).timeBasis, result.timeBasis);

});
