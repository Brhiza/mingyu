import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { deflateRawSync } from 'node:zlib';
import { packRepromptToken, type CompactableCalculationResult } from '../src/compact';
import { calculate, reprompt } from '../src/core';
import { chinaDstAdvisoryText, legacyChinaDstAdvisoryText } from '../src/systems/birth-time';
import { localStaticDataset } from '../src/systems/static-data-local';
import { normalizeAgentToolInput } from '../src/tool-input-normalizer';
import {
  exportAllDivinationRecordsForBackup, importDivinationRecords, loadDivinationRecordResult, saveDivinationRecord,
} from '../src/v2-ui/cases-store';
import { decodeDivinationHistory, DIVINATION_RECORDS_STORAGE_KEY } from '../src/v2-ui/history-codec';
import worker from '../src/worker';

const question = '按原盘继续追问';
const currentTime = '2025-01-24T12:00:00+08:00';
const divinationTime = '2025-01-24T11:45:00+08:00';
const tampered = { code: 'REPROMPT_SNAPSHOT_TAMPERED' };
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
function archiveToken({ version, method, currentTime, data, promptOptions }: CompactableCalculationResult) {
  const bytes = deflateRawSync(JSON.stringify({ version, method, currentTime, data, promptOptions }));
  return `mingyu:v2:d1:${bytes.toString('base64url')}`;
}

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
    name: '甲', year: 2000, month: 2, day: 29, hour: 13, minute: 30, timeZoneId: 'America/Los_Angeles',
  });
  assert.deepEqual(normalizeAgentToolInput('maya', { ...input, person1: '2000-02-29' }).person1, {
    year: 2000, month: 2, day: 29,
  });
});

test('P1-2 旧版显式占时按盘面复核，新版继续比对时间信封两端', async () => {
  const modern = await calculate('meihua', {
    question, currentTime, divinationTime, meihua: { method: 'number', number: 135 },
  }) as CompactableCalculationResult;
  const { timeBasis, ...legacy } = modern;
  assert.ok(timeBasis);
  assert.equal(legacy.data.timestamp, Date.parse(divinationTime));
  for (const source of [{ result: legacy }, { repromptToken: archiveToken(legacy as CompactableCalculationResult) }]) {
    const response = await post('/api/prompt', { ...source, method: 'meihua', question });
    assert.equal(response.status, 200, await response.clone().text());
    assert.match((await router('reprompt', { ...source, method: 'meihua', question })).prompt.text, /按原盘继续追问/);
  }
  const wrongLegacyTime = { ...legacy, data: { ...legacy.data, timestamp: Date.parse(divinationTime) - 86_400_000 } };
  await assert.rejects(reprompt({ method: 'meihua', question, result: wrongLegacyTime }), tampered);
  for (const result of [
    { ...modern, currentTime: divinationTime },
    { ...modern, timeBasis: { ...timeBasis as object, divinationTime: currentTime } },
    { ...modern, data: { ...modern.data, timestamp: Date.parse(divinationTime) + 1000 } },
  ]) {
    await assert.rejects(reprompt({ method: 'meihua', question, result }), tampered);
    await assert.rejects(reprompt({ question, repromptToken: await packRepromptToken(result) }), tampered);
  }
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
    assert.match((await reprompt({ method: 'meihua', question, result: snapshot })).prompt.text, /按原盘继续追问/);
  }

  const promptSource = readFileSync(new URL('../src/v2-ui/result-page/prompt.ts', import.meta.url), 'utf8');
  assert.match(promptSource, /buildResultPageRepromptRequest[\s\S]*?timeBasis: state\.latestResult\.timeBasis/);
  assert.match(promptSource, /const repromptReq = buildResultPageRepromptRequest\(/);
});

type SavedCycle = { index: number; startTimestamp: number; endTimestamp: number; latestStartTimestamp?: number; earliestEndTimestamp?: number };
type ApproximateFortune = {
  minStartAge: unknown; maxStartAge: unknown; cycles: SavedCycle[]; limitation: string;
};

test('P1-3 八字未知时辰与合参旧交运区间支持完整和 d1 追问', async () => {
  const birth = { year: 1990, month: 6, day: 15, timezone: 8, clock: { kind: 'unknown' } };
  for (const method of ['bazi', 'bazi-ziwei'] as const) {
    const modern = await calculate(method, { birth, gender: 'female', currentTime, question }) as CompactableCalculationResult;
    const saved = structuredClone(modern);
    const bazi = (method === 'bazi' ? saved.data : (saved.data.charts as { bazi: unknown }).bazi) as {
      unknown: { approximateFortune: ApproximateFortune };
    };
    const fortune = bazi.unknown.approximateFortune;
    assert.equal(typeof fortune.cycles[0].latestStartTimestamp, 'number');
    // 起运岁数及首步交运端点取自 a791a181 的 1990-06-15 女命未知时辰盘。
    fortune.minStartAge = { years: 2, months: 10, days: 26, hours: 3, minutes: 24 };
    fortune.maxStartAge = { years: 3, months: 2, days: 26, hours: 3, minutes: 22 };
    fortune.limitation = '按候选时段首尾估算起运岁数区间，未定精确交运时刻；十二步大运干支仅依赖年干与月柱。';
    for (const cycle of fortune.cycles) {
      delete cycle.latestStartTimestamp;
      delete cycle.earliestEndTimestamp;
      cycle.startTimestamp = Date.UTC(1993 + cycle.index * 10, 4, 10, 19, 24);
      cycle.endTimestamp = Date.UTC(2003 + cycle.index * 10, 8, 10, 19, 21, 59);
    }
    const modernPrompt = (await reprompt({ method, question, result: modern })).prompt.text;
    if (method === 'bazi') assert.match(modernPrompt, /折算、公历进位边界/);
    assert.equal((await reprompt({ method, question, result: saved })).prompt.text, modernPrompt);
    assert.equal((await reprompt({ question, repromptToken: archiveToken(saved) })).prompt.text, modernPrompt);
    fortune.cycles[0].startTimestamp += 1000;
    await assert.rejects(reprompt({ method, question, result: saved }), tampered);
    await assert.rejects(reprompt({ question, repromptToken: archiveToken(saved) }), tampered);
  }
});

type Palace = { earthlyBranch: string; adjectiveStars: Array<{ name: string }> };
function removeSecondaryVoid(palaces: Palace[]) {
  for (const palace of palaces) {
    palace.adjectiveStars = palace.adjectiveStars.filter((star) => star.name !== '副旬空');
  }
}

test('P1-5 紫微即时旧盘只含主旬空，复问恢复当前盘面并拦截改动', async () => {
  const saved = await calculate('instant', { type: 'ziwei', currentTime, question }) as CompactableCalculationResult;
  const { palaces } = saved.data.ziwei as { palaces: Palace[] };
  assert.equal(palaces.flatMap((p) => p.adjectiveStars).filter((s) => s.name === '副旬空').length, 1);
  removeSecondaryVoid(palaces);
  const full = await reprompt({ method: 'instant', question, result: saved });
  assert.match(full.prompt.text, /副旬空/);
  assert.equal((await reprompt({ question, repromptToken: archiveToken(saved) })).prompt.text, full.prompt.text);
  palaces[0].earthlyBranch = '篡改';
  await assert.rejects(reprompt({ question, repromptToken: archiveToken(saved) }), tampered);
});

test('P1-5 紫微双盘兼容旧主旬空与夏令时提示并核验双方盘面', async () => {
  const birth = (year: number, month: number, day: number, hour: number, minute: number) => ({
    year, month, day, timezone: 8, clock: { kind: 'exact', hour, minute, second: 0 },
  });
  const saved = await calculate('ziwei-synastry', {
    question, currentTime,
    person1: { birth: birth(1990, 5, 15, 14, 30), gender: 'female' },
    person2: { birth: birth(1992, 8, 12, 9, 0), gender: 'male' },
  }) as CompactableCalculationResult;
  type Chart = { basis: { chinaDstWarning?: string }; limitations: string[]; natal: { palaces: Palace[] } };
  const { person1, person2 } = saved.data.charts as { person1: Chart; person2: Chart };
  assert.equal(person1.basis.chinaDstWarning, chinaDstAdvisoryText);
  person1.basis.chinaDstWarning = legacyChinaDstAdvisoryText;
  person1.limitations = person1.limitations.map((line) => line === chinaDstAdvisoryText ? legacyChinaDstAdvisoryText : line);
  const { natal } = saved.data.selected as { natal: Record<'person1' | 'person2', Chart['natal']> };
  for (const chart of [person1.natal, person2.natal, natal.person1, natal.person2]) removeSecondaryVoid(chart.palaces);
  const full = await reprompt({ method: 'ziwei-synastry', question, result: saved });
  assert.match(full.prompt.text, /按原盘继续追问/);
  assert.equal((await router('reprompt', { question, repromptToken: archiveToken(saved) })).prompt.text, full.prompt.text);
  person2.natal.palaces[0].earthlyBranch = '篡改';
  await assert.rejects(reprompt({ method: 'ziwei-synastry', question, result: saved }), tampered);
});
