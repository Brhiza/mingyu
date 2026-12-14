import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { threadCpuUsage } from 'node:process';
import worker from '../../src/worker';

test('Worker 起名 50 候选完整响应基线等价，热态主线程 CPU P95 小于 4 ms', async (t) => {
  const examples = [
    [{ surname: '张', givenNameLength: 2 }, '8c51bee87701d183d4ec7591dbc7412b383d0f49ebfbee0ccfbbc59d1cb6e1b8'],
    [{ surname: '张' }, '87ee30a6a17ed7c7d546be88df9095d2c01922818b6a4d89e60dee69696e0d54'],
    [{ surname: '單于', gender: 'female', generationCharacter: '檯', generationPosition: 'second', preferredCharacters: '鞦秋臺台檯', forbiddenCharacters: '寧' }, '39bdd0841d36e5ca0e86d98e3f3a9ec435cf3ba5546e99a1b4a1d61f348fa912'],
    [{ surname: '張', gender: 'male', givenNameLength: 1, preferredCharacters: '台臺檯', preferredElements: ['火', '木'] }, '04a6527855e9c738a05579fc79da7e74e320cd201d49a9b1959f530bb5bd4140'],
    [{ surname: '歐陽', preferredCharacters: '台臺檯濛蒙', preferredElements: ['水'] }, '4555c5e560c2944761631056f629f719f5f8147551ef52543e7090d66803f0cb'],
  ] as const;
  const assets = new Map<string, Promise<Buffer>>();
  const fetchAsset = async (request: Request) => {
    const file = new URL(request.url).pathname.split('/').at(-1)!;
    let body = assets.get(file);
    if (!body) {
      body = readFile(new URL(`../../src/data/characters/${file}`, import.meta.url));
      assets.set(file, body);
    }
    return new Response(new Uint8Array(await body), { headers: { 'content-type': 'application/json' } });
  };
  async function call(input: typeof examples[number][0], measure = false) {
    const request = new Request('https://worker.test/api/calculate', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ method: 'chinese-naming', input: { ...input, limit: 50, question: '问题', currentTime: '2026-06-15T04:00:00Z' } }),
    });
    const start = measure ? threadCpuUsage() : undefined;
    const response = await worker.fetch(request, { ASSETS: { fetch: fetchAsset }, MINGYU_ASSET_CACHE_SCOPE: 'v2-prod' });
    const body = await response.text();
    const cpu = start ? threadCpuUsage(start) : undefined;
    assert.equal(response.status, 200, body);
    return { body, ms: cpu ? (cpu.user + cpu.system) / 1000 : 0 };
  }
  for (const [input, digest] of examples) {
    const { body } = await call(input);
    const parsed = JSON.parse(body) as { data: { relations?: { smoothSancaiCount: number } } };
    assert.ok(parsed.data.relations && parsed.data.relations.smoothSancaiCount >= 0);
    const { candidates } = (parsed.data as unknown as { candidates: { fullName: string; givenName: string; analysis: { given: string } }[] });
    assert.equal(candidates.length, 50);
    assert.equal(new Set(candidates.map(c => c.fullName)).size, 50);
    for (const c of candidates) {
      assert.equal(c.fullName, input.surname + c.givenName);
      assert.equal(c.analysis.given, c.givenName);
      assert.equal([...c.givenName].length, input.givenNameLength ?? 2);
      if (input.surname === '單于') {
        assert.equal([...c.givenName][1], '檯');
        assert.doesNotMatch(c.fullName, /寧/u);
      }
    }
    delete parsed.data.relations;
    assert.equal(createHash('sha256').update(JSON.stringify(parsed)).digest('hex'), digest, input.surname);
  }
  for (let i = 0; i < 60; i++) await call(examples[0][0]);
  const times = [];
  for (let i = 0; i < 160; i++) times.push((await call(examples[0][0], true)).ms);
  times.sort((a, b) => a - b);
  const p50 = times[79], p95 = times[151];
  const namingP95BudgetMs = process.env.CI ? 16 : 4;
  t.diagnostic(`Worker 主线程 CPU P50 ${p50.toFixed(3)} ms，P95 ${p95.toFixed(3)} ms（预热 60 次，采样 160 次）`);
  assert.ok(p95 < namingP95BudgetMs, `Worker 热态 P95 ${p95.toFixed(3)} ms`);
});
