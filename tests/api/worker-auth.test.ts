import assert from 'node:assert/strict';
import { test, describe } from 'node:test';
import worker from '../../src/worker';
import { reprompt, calculate } from '../../src/core';
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { inflateRawSync } from 'node:zlib';
import { collectAstrolabeRange } from '../../src/core/astrolabe-range-client';
import { astrolabeRangeInput } from '../../src/schemas/index';
import { buildAlmanacRecommendations } from '../../src/systems/almanac/screening';
import { calculateAstrolabeIndependentData } from '../../src/systems/astrolabe';
import { astrolabeRangeFingerprint, calculateAstrolabeRangeData } from '../../src/systems/astrolabe-range';
import { buildPatternPaths } from '../../src/systems/bazi/pattern-paths';
import { buildPatternRelations } from '../../src/systems/bazi/pattern-relations';
import { buildPillarFacts } from '../../src/systems/bazi/pillars';
import { detectBaziSpecialPatterns } from '../../src/systems/bazi/special-patterns';
import { buildDayMasterStrength } from '../../src/systems/bazi/strength';
import { calculateFullHecan, ALL_HECAN_SYSTEMS } from '../../src/systems/hecan/index';
import { evaluateHecanCorroborations } from '../../src/systems/hecan/corroboration';
import { chartTimeline } from '../../src/systems/meihua/chart';
import { calculateMayaData } from '../../src/systems/maya';
import { calculateWuyunLiuqi, findLiuqiStepAt } from '../../src/systems/wuyun/index';
import { dayFlyingStar } from '../../src/systems/xuankong/flow';
import { runAgentTurn } from '../../src/web/web-agent';

describe("worker auth", () => {
  const assets = { fetch: async () => new Response('public assets') };
  const env = { ASSETS: assets, ACCESS_TOKEN: 'example-private-token' };
  const request = (path: string, authorization?: string) => new Request(`https://example.test${path}`, {
    headers: authorization ? { authorization } : {},
  });

  test('Worker 可选择以令牌保护所有 API 和远程 MCP，静态页面仍可访问', async () => {
    for (const path of ['/api', '/api/methods', '/api/prompts', '/api/schema', '/api/calculate', '/api/prompt', '/api/unknown', '/mcp', '/mcp/unknown']) {
      for (const token of [undefined, 'Bearer wrong', 'Basic example-private-token', 'Bearer example-private-token extra']) {
        const response = await worker.fetch(request(path, token), env);
        assert.equal(response.status, 401, `${path}: ${token}`);
        assert.equal(response.headers.get('www-authenticate'), 'Bearer');
        assert.equal(response.headers.get('cache-control'), 'no-store');
        assert.ok(!(await response.text()).includes(env.ACCESS_TOKEN));
      }
    }
    assert.equal((await worker.fetch(request('/'), env)).status, 200);
    assert.equal((await worker.fetch(request('/api/methods', 'Bearer example-private-token'), env)).status, 200);
    assert.equal((await worker.fetch(request('/api/methods', 'bearer example-private-token'), env)).status, 200);
    assert.equal((await worker.fetch(request('/api/methods'), { ASSETS: assets })).status, 200);
    for (const invalid of ['', '   ', 'contains space']) {
      assert.equal((await worker.fetch(request('/api/methods'), { ...env, ACCESS_TOKEN: invalid })).status, 500);
    }
  });

  test('带令牌的 MCP 可调用工具', async () => {
    const payload = { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'xiaoliuren', arguments: { question: '工作如何', currentTime: '2025-01-01T00:00:00Z' } } };
    const response = await worker.fetch(new Request('https://example.test/mcp', {
      method: 'POST', headers: { authorization: 'Bearer example-private-token', 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
      body: JSON.stringify(payload),
    }), env);
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.result.isError, undefined);
    assert.equal(body.result.structuredContent.method, 'xiaoliuren');
  });
});

describe("security hardening", () => {
  const env = {
    ASSETS: {
      async fetch(request: Request) {
        return new Response(`asset:${new URL(request.url).pathname}`, { status: 200 });
      },
    },
  };

  test('Worker 对超大请求体返回 413 并为 API 响应附带安全头', async () => {
    const oversized = JSON.stringify({ method: 'zhuge', input: { question: 'a'.repeat(1024 * 1024 + 64), zhuge: { text: '定乾坤' } } });
    for (const path of ['/api/calculate', '/api/prompt', '/mcp']) {
      const response = await worker.fetch(new Request(`https://example.com${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: oversized,
      }), env);
      assert.equal(response.status, 413, path);
      assert.equal(response.headers.get('cache-control'), 'no-store');
      assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
    }

    for (const path of ['/api/health', '/api/methods', '/api/schema?method=zhuge', '/api/prompts?method=zhuge']) {
      const publicResponse = await worker.fetch(new Request(`https://example.com${path}`), env);
      assert.equal(publicResponse.status, 200, path);
      assert.equal(publicResponse.headers.get('cache-control'), 'public, max-age=300, s-maxage=3600', path);
      assert.equal(publicResponse.headers.get('x-content-type-options'), 'nosniff', path);

      const privateResponse = await worker.fetch(
        new Request(`https://example.com${path}`, { headers: { authorization: 'Bearer private-token' } }),
        { ...env, ACCESS_TOKEN: 'private-token' },
      );
      assert.equal(privateResponse.status, 200, path);
      assert.equal(privateResponse.headers.get('cache-control'), 'no-store', path);
    }

    const staticResponse = await worker.fetch(new Request('https://example.com/'), {
      ...env,
      ENABLED_METHODS: 'invalid-method',
    });
    assert.equal(staticResponse.status, 200);
    assert.equal(await staticResponse.text(), 'asset:/');
  });

  test('reprompt 拒绝畸形或缺少关键字段的占卜结果', async () => {
    const now = '2026-06-15T04:00:00Z';
    await assert.rejects(
      reprompt({ method: 'ssgw', result: { method: 'ssgw', currentTime: now, data: { number: 1, timestamp: Number.NaN, draw: { method: 'random' } } }, question: '测试' }),
      { code: 'INPUT_VALIDATION_ERROR', path: 'result.data.timestamp' },
    );
    await assert.rejects(
      reprompt({ method: 'lenormand', result: { method: 'lenormand', currentTime: now, data: { spreadType: 'single', spreadName: '单牌线索', cards: [null] } }, question: '测试' }),
      /雷诺曼牌面资料格式无效/,
    );
    await assert.rejects(
      reprompt({ method: 'xiaoliuren', result: { method: 'xiaoliuren', currentTime: now, data: { rule: 'common', timestamp: null, primary: {} } }, question: '测试' }),
      { code: 'REPROMPT_SNAPSHOT_TAMPERED', path: 'result.pointTimeInput' },
    );
    await assert.rejects(
      reprompt({ method: 'zhuge', result: { method: 'zhuge', currentTime: now, data: {} }, question: '测试' }),
      { code: 'INPUT_VALIDATION_ERROR', path: 'result.data.mode' },
    );
  });
});

describe("worker and release integration", () => {
  const question = '复核排盘依据';
  const currentTime = '2026-08-24T07:30:00Z';
  const gender = 'male' as const;
  const exact = (hour: number, minute = 0) => ({ kind: 'exact' as const, hour, minute, second: 0 });
  const shichen = (index: number) => ({ kind: 'shichen' as const, index });

  test('西占范围逐秒独立对照小限、黄道释放适用状态与星图地理跨页分支', async () => {
    const birth = { year: 2024, month: 3, day: 20, hour: 11, minute: 8, second: 6, latitude: 39.9, longitude: 116.4, timezone: 8 };
    const range = { start: '2024-03-20T03:08:06Z', end: '2024-03-20T03:08:11Z', pageSize: 2 };
    for (const { techniques, at, branches } of [
      { techniques: ['astrocartography'], at: '2025-03-20T03:08:09Z', branches: [[0, 2], [2, 5]] },
      { techniques: ['astrocartography'], at: '2025-03-20T03:08:09Z', branches: [[0, 2], [2, 24], [24, 27]] },
      { techniques: ['profection', 'zodiacal-releasing'], at: '2024-03-20T03:08:07Z', branches: [[0, 2], [2, 5]] },
    ] as const) {
      const length = branches.at(-1)![1];
      const input = astrolabeRangeInput.parse({ question, birth, range: length === 5 ? range : { ...range, end:'2024-03-20T03:08:33Z' }, flow: { reference: { kind: 'instant', at }, techniques } });
      const charts = await Promise.all(Array.from({ length }, (_, index) =>
        calculateAstrolabeIndependentData({ birth: { ...birth, second: birth.second + index }, flow: input.flow })));
      const { data } = await collectAstrolabeRange(input, (page) => calculateAstrolabeRangeData(page));
      assert.deepEqual(data.branches.map((branch) => [branch.startIndex, branch.endIndex]), branches);
      for (const branch of data.branches) {
        assert.deepEqual(branch.first, charts[branch.startIndex]);
        assert.deepEqual(branch.last, charts[branch.endIndex - 1]);
        for (const chart of charts.slice(branch.startIndex, branch.endIndex)) assert.equal(branch.fingerprint, astrolabeRangeFingerprint(chart));
      }
      if (techniques[0] === 'astrocartography') {
        const hasUranusDsc = charts.map(chart => chart.flow!.astrocartography!.cityHits.some(({city,hits}) =>
          city === '纽约' && hits.some(({body,angle}) => body === 'uranus' && angle === 'DSC')));
        assert.deepEqual(hasUranusDsc, charts.map((_, i) => i >= 2));
        const samples = charts.slice(branches.at(-1)![0]).map((chart) => chart.flow!.astrocartography!.bodyLines[0].mcLonEast);
        const metric = data.branches.at(-1)!.metrics['flow.astrocartography.bodyLines.sun.mcLonEast'];
        assert.deepEqual(metric, { first: samples[0], last: samples.at(-1), min: Math.min(...samples), max: Math.max(...samples), circularPeriod: 360 });
      } else {
        const calculated = charts[0];
        assert.equal(calculated.flow?.profection?.status, 'calculated');
        assert.equal(charts[2].flow?.zodiacalReleasing?.status, 'not-applicable');
        for (const technique of ['profection', 'zodiacalReleasing'] as const) {
          const changed = structuredClone(calculated);
          const flow = changed.flow![technique];
          if (technique === 'profection' && flow && 'monthIndex' in flow) flow.monthIndex++;
          if (technique === 'zodiacalReleasing' && flow && 'spirit' in flow) flow.spirit.activeLevels[0].signIndex++;
          assert.notEqual(astrolabeRangeFingerprint(changed), astrolabeRangeFingerprint(calculated));
        }
        assert.ok(data.branches[0].metrics['flow.profection.annual.lordNatalState.natalDegreeInSign']);
      }
    }
    const period = { start: '2025-01-01T00:00:00Z', end: '2025-01-02T00:00:00Z', pageDays: 1, kinds: ['moon_phase'] };
    assert.equal(astrolabeRangeInput.safeParse({ question, birth, range, flow: { reference: { kind: 'year', year: 2025 }, period } }).success, false);
  });

  test('八字与紫微按实际夏令时区间切段并取样，覆盖跳时和回拨', async () => {
    const count = (segments: Array<{ startTimestamp: number; endTimestamp: number }>) =>
      segments.reduce((seconds, item) => seconds + (item.endTimestamp - item.startTimestamp) / 1000, 0);
    for (const { month, day, index, hours, start, end } of [
      { month: 6, day: 1, index: 6, hours: 2, start: '1990-06-01T02:00:00Z', end: '1990-06-01T04:00:00Z' },
      { month: 4, day: 15, index: 1, hours: 1, start: '1990-04-14T17:00:00Z', end: '1990-04-14T18:00:00Z' },
      { month: 9, day: 16, index: 1, hours: 3, start: '1990-09-15T16:00:00Z', end: '1990-09-15T19:00:00Z' },
    ]) {
      const birth = { year: 1990, month, day, timezone: 8, applyChinaDst: true, clock: shichen(index) };
      const [bazi, ziwei] = await Promise.all([calculate('bazi', { question, birth }), calculate('ziwei', { question, birth, gender })]);
      assert.ok(bazi.data.unknown && 'unknown' in ziwei.data);
      const baziSegments = bazi.data.unknown.segments;
      const ziweiSegments = ziwei.data.unknown.candidates;
      for (const segments of [baziSegments, ziweiSegments]) {
        assert.equal(segments[0].startTimestamp, Date.parse(start));
        assert.equal(segments.at(-1)!.endTimestamp, Date.parse(end));
        assert.equal(count(segments), hours * 3600);
        for (const { localStart: local, timezone, startTimestamp } of segments) {
          const wall = Date.UTC(local.year, local.month - 1, local.day, local.hour, local.minute, local.second);
          assert.equal(wall - timezone * 3_600_000, startTimestamp);
        }
      }
      for (const candidate of ziweiSegments) assert.equal(Date.parse(candidate.chart.basis.utcDateTime), candidate.startTimestamp);
      if (month === 9) {
        const [first, second] = ziweiSegments;
        assert.equal(first.localStart.hour, 1);
        assert.equal(second.localStart.hour, 1);
        assert.equal(first.chart.basis.usedChinaDstCorrection, true);
        assert.equal(second.chart.basis.usedChinaDstCorrection, undefined);
      }
      if (month === 6) {
        const original = { ...birth, clock: exact(11) };
        const exactBazi = await calculate('bazi', { question, birth: original });
        const exactZiwei = await calculate('ziwei', { question, birth: original, gender });
        assert.equal(baziSegments[0].pillars.hour.ganZhi, exactBazi.data.chart!.pillars.hour.ganZhi);
        assert.ok('basis' in exactZiwei.data);
        assert.deepEqual(ziweiSegments[0].chart.natal, exactZiwei.data.natal);
      }
    }
  });

  test('候选偏移使用规范整分钟筛选，requiredTimezone 输出规范值', async () => {
    const birth = { year: 2000, month: 1, day: 1, clock: shichen(6), timeZoneId: 'Asia/Kolkata', timezone: 5.499999999999999 };
    const [bazi, ziwei] = await Promise.all([calculate('bazi', { question, birth }), calculate('ziwei', { question, birth, gender })]);
    assert.equal(bazi.data.unknown?.source.requiredTimezone, 5.5);
    assert.ok('unknown' in ziwei.data);
    assert.equal(ziwei.data.unknown.source.requiredTimezone, 5.5);
    assert.equal(ziwei.data.unknown.candidates[0].startTimestamp, Date.parse('2000-01-01T05:30:00Z'));
  });

  test('小六壬累计步数保留精确整数并进入提示词', async () => {
    const max = Number.MAX_SAFE_INTEGER;
    const { data, prompt } = await calculate('xiaoliuren', { question, currentTime, xiaoliuren: { numbers: [max, max, max] } });
    assert.equal(data.calculation.monthCount, max);
    assert.equal(data.calculation.dayCount, '18014398509481981');
    assert.equal(data.calculation.hourCount, '27021597764222971');
    assert.equal(data.evidenceAnalysis.steps[2].count, data.calculation.hourCount);
    assert.match(prompt.text, /起课方式：三数起课（9007199254740991/);
    const small = await calculate('xiaoliuren', { question, currentTime, xiaoliuren: { numbers: [1, 2, 3] } });
    assert.equal(small.data.calculation.hourCount, 4);
  });

  test('Agent 只在显式工具终止且调用全部完整有效时执行，并保留拦截正文', async (t) => {
    const valid = { id: 'call_current', type: 'function', function: { name: 'get_current_time', arguments: '{}' } };
    const blocked = [
      { finish: 'content_filter', call: valid, text: '审核前正文', error: /内容审核/ },
      { finish: 'length', call: valid, text: '截断正文' },
      { finish: 'stop', call: valid, text: '正常停止' },
      { finish: undefined, call: valid, text: '缺少工具终止帧', error: /终止状态/ },
      { finish: 'tool_calls', call: { ...valid, id: '' }, text: '缺少标识', error: /不完整/ },
      { finish: 'tool_calls', call: { ...valid, function: { ...valid.function, arguments: '{"unexpected":true}' } }, text: '额外参数', error: /参数校验/ },
      { finish: 'tool_calls', call: { ...valid, function: { ...valid.function, arguments: '{' } }, text: '半包', error: /不完整/ },
      { finish: 'content_filter', call: undefined, text: '', error: /内容审核/ },
    ];
    let modelResponse: unknown;
    let calls = 0;
    t.mock.method(globalThis, 'fetch', async () => { calls++; return modelResponse instanceof Response ? modelResponse : Response.json(modelResponse); });
    const run = () => runAgentTurn({
      userText: question, priorApiHistory: [], attachedCase: null,
      config: { baseUrl: 'https://example.test/v1', model: 'test' },
      callbacks: { onAssistantUpdate() {} },
    });
    for (const { finish, call, text, error } of blocked) {
      modelResponse = { choices: [{ message: { content: text, ...(call ? { tool_calls: [call] } : {}) }, finish_reason: finish }] };
      const previous = calls;
      const result = await run();
      assert.equal(calls - previous, 1);
      assert.equal(result.finalContent, text);
      assert.equal(result.finishReason, finish ?? 'missing_finish_reason');
      assert.deepEqual(result.toolTraces, []);
      assert.ok(result.nextApiHistory.every((message) => message.role !== 'tool'));
      if (error) assert.match(result.errorMessage ?? '', error);
    }
    const stream = [
      { choices: [{ delta: { content: '审核前流式正文', tool_calls: [{ ...valid, index: 0 }] }, finish_reason: 'tool_calls' }] },
      { choices: [{ delta: {}, finish_reason: 'content_filter' }] },
    ].map((frame) => `data: ${JSON.stringify(frame)}\n\n`).join('');
    modelResponse = new Response(stream + 'data: [DONE]\n\n', { headers: { 'content-type': 'text/event-stream' } });
    const result = await run();
    assert.equal(result.finishReason, 'content_filter');
    assert.equal(result.finalContent, '审核前流式正文');
    assert.deepEqual(result.toolTraces, []);
  });

  test('发布 Skill ZIP 原样复用显式指定的 CLI', async () => {
    const scratch = mkdtempSync(join(tmpdir(), 'mingyu-r2-skill-'));
    try {
      mkdirSync(join(scratch, 'scripts'));
      for (const script of ['build-skill-package.mjs', 'bundle-licenses.mjs']) copyFileSync(join('scripts', script), join(scratch, 'scripts', script));
      for (const file of ['LICENSE', 'src/brand-config.ts', 'src/systems/astrology/data/LICENSE', 'src/systems/astronomy/CAELUS-LICENSE', 'skills', 'node_modules']) {
        const destination = join(scratch, file);
        mkdirSync(dirname(destination), { recursive: true });
        symlinkSync(new URL(`../../${file}`, import.meta.url), destination);
      }
      const cli = Buffer.from('#!/usr/bin/env node\n// Release fixture\n');
      writeFileSync(join(scratch, 'release.mjs'), cli);
      execFileSync(process.execPath, ['scripts/build-skill-package.mjs'], { cwd: scratch, env: { ...process.env, MINGYU_SKILL_CLI_PATH: 'release.mjs' } });
      const zip = readFileSync(join(scratch, 'dist-cli/mingyu-skill.zip'));
      let payload: Buffer | undefined;
      for (let offset = 0; zip.readUInt32LE(offset) === 0x04034b50;) {
        const size = zip.readUInt32LE(offset + 18), nameLength = zip.readUInt16LE(offset + 26);
        const name = zip.toString('utf8', offset + 30, offset + 30 + nameLength);
        const start = offset + 30 + nameLength + zip.readUInt16LE(offset + 28);
        if (name === 'mingyu/scripts/mingyu.mjs') {
          const raw = zip.subarray(start, start + size);
          payload = zip.readUInt16LE(offset + 8) === 8 ? inflateRawSync(raw) : raw;
        }
        offset = start + size;
      }
      assert.deepEqual(payload, cli);
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }

  });

  test('日家紫白从已生效夏至甲子九紫逆数，跨元旦保持同一周期', async () => {
    for (const [year, month, day, star, direction] of [
      [2008, 5, 23, '九紫', '顺飞'],
      [2008, 5, 24, '九紫', '逆飞'],
      [2008, 5, 25, '八白', '逆飞'],
      [2008, 12, 31, '四绿', '逆飞'],
      [2009, 1, 1, '三碧', '逆飞'],
      [2009, 1, 19, '一白', '顺飞'],
    ] as const) {
      const result = dayFlyingStar(year, month, day);
      assert.equal(result.starName, star, `${year}-${month}-${day}`);
      assert.equal(result.direction, direction);
    }
    const { data } = await calculate('almanac', { question, topic: 'move', startDate: '2008-05-24', endDate: '2008-05-24' });
    assert.equal(data.days[0].traditionalFacts.nineStar.fullName, '九紫火');
  });

  test('全术数合参传递回拨消歧偏移，并独立核对各组合的出生瞬时', async () => {
    const birth = { year: 2024, month: 11, day: 3, clock: exact(1, 30), timeZoneId: 'America/New_York', timezone: -5 };
    const timestamp = '2024-11-03T06:30:00.000Z';
    const { result, computedMap, omitted } = await calculateFullHecan({
      question, birth, gender, systems: ALL_HECAN_SYSTEMS, currentTime,
      location: { latitude: 40.7, longitude: -74 },
    });
    assert.deepEqual(omitted, []);
    assert.equal(result.data.computedSystems.length, 8);
    for (const id of ['astrolabe', 'qizheng', 'vedic', 'human-design', 'qimen-lifetime', 'suyao'] as const) {
      const entry = computedMap[id]!;
      const payload = (entry.payload.birth ?? entry.payload.person1) as typeof birth;
      assert.equal(payload.timezone, -5, id);
      assert.equal(payload.timeZoneId, birth.timeZoneId, id);
    }
    const pairs = ['astro-trinity', 'bazi-qimen', 'bazi-qizheng', 'human-design-astrolabe', 'vedic-suyao', 'ziwei-qizheng'];
    const pairIds = (bundle: ReturnType<typeof evaluateHecanCorroborations>) => bundle.pairedCorroborations.map((item) => item.id).sort();
    assert.deepEqual(pairIds(evaluateHecanCorroborations({ computedMap, computedSystems: ALL_HECAN_SYSTEMS })), pairs);
    const incompatible = structuredClone(computedMap);
    const ziwei = incompatible.ziwei!.result.data as { basis: { utcDateTime: string }; natal: { palaces: unknown } };
    assert.equal(ziwei.basis.utcDateTime, timestamp);
    ziwei.basis.utcDateTime = '2024-11-03T05:30:00.000Z';
    const bundle = evaluateHecanCorroborations({ computedMap: incompatible, computedSystems: ALL_HECAN_SYSTEMS });
    assert.equal(bundle.alignment?.kind, 'incompatible');
    assert.deepEqual(pairIds(bundle), ['astro-trinity', 'bazi-qimen', 'bazi-qizheng', 'human-design-astrolabe', 'vedic-suyao']);
    const hd = incompatible['human-design']!.result.data as { basis: { natalUtcIso: string } };
    hd.basis.natalUtcIso = ziwei.basis.utcDateTime;
    assert.deepEqual(pairIds(evaluateHecanCorroborations({ computedMap: incompatible, computedSystems: ALL_HECAN_SYSTEMS })),
      ['astro-trinity', 'bazi-qimen', 'bazi-qizheng', 'vedic-suyao']);
    ziwei.basis.utcDateTime = timestamp;
    ziwei.natal.palaces = [null];
    const invalid = evaluateHecanCorroborations({ computedMap: incompatible, computedSystems: ALL_HECAN_SYSTEMS });
    assert.equal(invalid.alignment?.kind, 'exact');
    assert.ok(invalid.baziZiweiError);
    assert.ok(pairIds(invalid).includes('vedic-suyao'));
  });

  test('命录西占与七政共用夏令时校正，八宅按已知时辰与立春比较', async () => {
    const location = { latitude: 39.9, longitude: 116.4 };
    const birth = { year: 1988, month: 7, day: 15, clock: exact(9, 30), timezone: 8, applyChinaDst: true };
    const { data, prompt } = await calculate('minglu', { question, birth, gender, location, include: { qizheng: true } });
    assert.equal(data.bazi.chart?.basis.utcTimestamp, Date.parse('1988-07-15T00:30:00Z'));
    for (const basis of [data.astrolabe!.basis, data.qizheng!.basis]) {
      assert.equal(basis.utcDateTime, '1988-07-15T00:30:00.000Z');
      assert.ok('usedChinaDstCorrection' in basis && basis.usedChinaDstCorrection);
      assert.ok('localDateTime' in basis && basis.localDateTime === '1988-07-15T08:30:00');
    }
    assert.match(prompt.text, /历史夏令时回拨一小时/);
    const day = { year: 2024, month: 2, day: 4, timezone: 8 };
    const result = await calculate('minglu', { question, gender, birth: { ...day, clock: shichen(7) } });
    assert.deepEqual(result.data.bazhai?.persons.map(({ year }) => year), [2023]);
    const bazhai = await calculate('bazhai', { question, person: { kind: 'birth', gender, ...day, clock: shichen(8) } });
    assert.deepEqual(bazhai.data.persons.map(({ year }) => year), [2023, 2024]);
  });

  test('黄历晚子时按次日干支标出五不遇时，并从推荐排序剔除', async () => {
    const result = await calculate('almanac', { question, topic: 'move', startDate: '2026-01-15', endDate: '2026-01-15' });
    const day = result.data.days[0];
    const late = day.hours.at(-1)!;
    assert.equal(late.ganzhi, '丙子');
    assert.equal(late.effectiveDayGanZhi, '庚寅');
    assert.ok(late.hourCautions?.includes('五不遇时'));
    assert.match(result.prompt.text, /晚子时[^\n；]*五不遇时/);
    const comparisonHour = { ...late, name: '比较时段', ganzhi: '甲子' };
    const ranked = buildAlmanacRecommendations([{ ...day, hours: [late, comparisonHour] }]).ranked[0].bestHours;
    assert.equal(ranked[0].name, '比较时段');
    assert.equal(ranked.length, 1);
    assert.ok(!ranked.some(item => item.name === '晚子时'));
  });

  test('格局互制用结构化十神，六阴朝阳依据与梅花生克方向保留中文', () => {
    const pillars = buildPillarFacts({ year: '辛酉', month: '己未', day: '庚申', hour: '丁丑' });
    const strength = buildDayMasterStrength(pillars, '己');
    const check = (candidate: string, rule: '劫财' | '正财') => buildPatternRelations({
      pillars, strength, ordinaryPattern: { candidate, rule },
      patternOverview: { pattern: candidate, ordinaryRule: rule, source: '普通月令取格候选' },
      usefulGod: { favorableWuxing: [] } as Parameters<typeof buildPatternRelations>[0]['usefulGod'],
    }).synergies.some(({ name }) => name === '财旺生官');
    assert.equal(check('劫财格', '劫财'), false);
    assert.equal(check('杂气正财格', '正财'), true);
    assert.equal(check('正财格', '劫财'), false);
    const visible = [{ position: 'year' as const, stem: '辛', tenGod: '劫财', rooted: true, actionable: true, monthControlled: false, effective: true }];
    const paths = buildPatternPaths(pillars, '正财', visible, []);
    assert.ok(paths.some(({ key }) => key === '比劫泄秀生财'));
    assert.deepEqual(buildPatternPaths(pillars, '假正财格' as never, visible, []), []);
    const special = detectBaziSpecialPatterns(buildPillarFacts({ year: '辛酉', month: '己亥', day: '辛丑', hour: '戊子' }));
    assert.match(special.find(({ id }) => id === 'liu-yin-zhao-yang')?.basis ?? '', /时干戊合子中癸，戊禄在巳引出丙火正官/);
    const params = { tiElement: '木', originalYongElement: '水', changedTiElement: '木', changedYongElement: '木', interTiElement: '土' };
    const trend = (interYongElement: string) => chartTimeline({ ...params, interYongElement }, '旺', '寅').timelineTrend;
    assert.equal(trend('火').trend, '波动拉锯');
    assert.equal(trend('火').balance.midHasDrain, true);
    assert.equal(trend('火').summary, '主卦用/体：用生体；互卦：原体克体互、原体生用互；变卦用/体：比和');
    assert.equal(trend('水').trend, '全程顺势');
  });

  test('双人八字在双方有效区间内取样，空交集逐年说明', async () => {
    const common = { year: 2000, day: 1, timezone: 8, clock: exact(8) };
    const { data, prompt } = await calculate('bazi-synastry', {
      question, person1: { ...common, month: 1, gender }, person2: { ...common, month: 9, gender: 'female' },
      syncYears: { startYear: 1999, endYear: 2001 },
    });
    const [beforeBirth, birthYear, nextYear] = data.compatibility!.annualSync!.years;
    assert.equal('startTimestamp' in beforeBirth, false);
    assert.match(beforeBirth.reason ?? '', /没有共同时间区间/);
    assert.equal(birthYear.startTimestamp, Date.parse('2000-09-01T00:00:00Z'));
    assert.equal(birthYear.yearGanZhi, '庚辰');
    assert.equal(birthYear.endTimestamp, nextYear.startTimestamp);
    assert.equal(nextYear.startTimestamp, Date.parse('2001-02-04T02:28:49+08:00'));
    assert.equal(nextYear.endTimestamp, Date.parse('2002-02-04T08:24:05+08:00'));
    assert.match(prompt.text, /1999 年：该流年与双方有效岁运没有共同时间区间/);
  });

  test('玛雅地球家族逐一核对 20 印记，雷诺曼对角按列后按行读方向', async () => {
    const expected = ['Cardinal', 'Core', 'Signal', 'Gateway', 'Polar'];
    const seals = new Set<number>();
    for (let day = 1; day <= 20; day++) {
      const { seal, earthFamilyZh } = calculateMayaData({ person1: { year: 2026, month: 1, day } });
      seals.add(seal.id);
      assert.ok(earthFamilyZh.includes(expected[(seal.id - 1) % 5]), seal.nameZh);
    }
    assert.equal(seals.size, 20);
    const input = { question, currentTime, lenormand: { spread: 'nine' as const, manualCardIds: [2, 24, 3, 1, 4, 6, 7, 8, 9] } };
    const { data } = await calculate('lenormand', input);
    const diagonal = data.combinations.find(({ card1, card2 }) => card1 === '骑士' && card2 === '心');
    assert.equal(diagonal?.source, '固定组合');
    assert.equal(diagonal?.relation, '对角相邻');
    const reverse = await calculate('lenormand', { ...input, lenormand: { ...input.lenormand, manualCardIds: [2, 1, 3, 24, 4, 6, 7, 8, 9] } });
    assert.equal(reverse.data.combinations.find(({ card1, card2 }) => card1 === '心' && card2 === '骑士')?.source, '相邻牌义合读');
  });

  test('塔罗追问拒绝矛盾牌组、正逆位和抽牌顺序，卢恩手录拒绝禁用逆位', async () => {
    const card = (id: number, reversed = false) => calculate('tarot', { question, currentTime, tarot: { manualCards: [{ id, reversed }] } });
    const majorLast = await calculate('tarot', { question, currentTime, tarot: { deckScope: 'major', spread: 'single', manualCards: [{ id: 22, reversed: false }] } });
    const follow = (result: Awaited<ReturnType<typeof card>>) => reprompt({ method: 'tarot', result, currentTime, question });
    assert.match((await follow(majorLast)).prompt.text, /世界/);
    const wrongDeck = await card(23);
    wrongDeck.data.draw.deckSize = 22;
    await assert.rejects(follow(wrongDeck), /牌组/);
    const wrongReversal = await card(1, true);
    wrongReversal.data.draw.reversalMode = 'upright-only';
    await assert.rejects(follow(wrongReversal), /仅正位/);
    const lostMode = await calculate('tarot', { question, currentTime, tarot: { reversalMode: 'upright-only' } });
    delete lostMode.data.draw.reversalMode;
    await assert.rejects(follow(lostMode), /抽牌方式与牌组或正逆位配置不一致/);
    const wrongOrder = await card(1);
    wrongOrder.data.draw.order[0].cardId = 23;
    await assert.rejects(follow(wrongOrder), /抽牌记录或牌阵分析与原牌序不一致/);
    await assert.rejects(calculate('runes', { question, currentTime, runes: { spread: 'single', allowReversed: false, manualRunes: [{ id: 'fehu', reversed: true }] } }), /禁止逆位/);
  });

  test('住宅单坐山完成宅卦，出生年界双解独立于坐向', async () => {
    const orientation = { kind: 'mountain' as const, sitMountain: '子' };
    const house = await calculate('residential', { question, orientation });
    assert.equal(house.data.agreements[0].title, '已完成宅卦层');
    assert.equal(house.data.housePalaces[0].houseGua, '坎');
    for (const construction of [undefined, { year: 2020 }]) {
      const result = await calculate('residential', { question, orientation, construction, person: { kind: 'birth', year: 2023, gender } });
      assert.ok(result.data.agreements.some(({ title }) => title === '命卦随出生年界候选变化'));
      assert.doesNotMatch(result.data.agreements.map(({ detail }) => detail).join('\n'), /复测坐向/);
    }
  });

  test('起名按简体规范去重，首选字形计作一份并附异体写法', async () => {
    const { data } = await calculate('chinese-naming', { question, surname: '王', givenNameLength: 1, limit: 20, preferredCharacters: '澤泽' });
    assert.equal(data.candidates.length, 20);
    assert.ok(data.candidates.some(({ fullName, alternateSpellings }) => fullName === '王澤' && alternateSpellings?.includes('王泽')));
    assert.ok(data.candidates.every(({ fullName }) => fullName !== '王泽'));
    assert.equal(data.selectedCharacters.filter((char) => ['泽', '澤'].includes(char)).length, 1);
  });

  test('六日逐爻按地点区分历表缺前冬至锚与后冬至锚', async () => {
    const run = (dateTime: string) => calculate('huangji-jingshi', { question, currentTime,
      huangji: { mode: 'six-day', calendarModel: 'six-day-seven-part', dateTime } });
    await assert.rejects(run('0001-01-15T12:00:00+08:00'), /缺少前冬至锚/);
    await assert.rejects(run('9999-12-30T12:00:00-10:00'), /缺少后冬至锚/);
    await assert.doesNotReject(run('9999-01-07T00:00:00+08:00'));
    await assert.doesNotReject(run('2025-12-21T05:03:05-10:00'));
  });

  test('六气用交节精确半开边界，交接两步的短日期可以相同', () => {
    const result = calculateWuyunLiuqi({ year: 2026 });
    const [first, second] = result.qiSteps;
    assert.equal(first.gregorianEnd, second.gregorianStart);
    assert.equal(first.gregorianDateRole, 'display-only');
    const boundary = second.boundaryTime!.startTimestamp;
    assert.equal(first.boundaryTime!.endTimestampExclusive, boundary);
    assert.equal(findLiuqiStepAt(result.qiSteps, boundary - 1)?.order, 1);
    assert.equal(findLiuqiStepAt(result.qiSteps, boundary)?.order, 2);
    assert.equal(findLiuqiStepAt(result.qiSteps, result.qiSteps.at(-1)!.boundaryTime!.endTimestampExclusive), undefined);
    assert.ok(result.limitations.some((text) => text.includes('短日期仅供显示')));
  });
});
