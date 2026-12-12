import assert from 'node:assert/strict';
import { test, describe } from 'node:test';
import { calculate, reprompt } from '../../src/core';
import worker from '../../src/worker';
import { calculateBaziPillars } from '../../src/systems/bazi/pillars';
import { getCivilDateTimeAtFixedOffset } from '../../src/systems/shared/civil-time';
import { buildDirectionCoverage } from '../../src/systems/bazi/direction-coverage';
import { mansionBoundaries, locateMansion } from '../../src/systems/qizheng/mansions';
import { buildResultPageRepromptRequest } from '../../src/app/components/result/result-prompt';
import { execFileSync } from 'node:child_process';
import { type CompactableCalculationResult } from '../../src/core/compact';
import { localStaticDataset } from '../../src/systems/static-data-local';
import { normalizeAgentToolInput } from '../../src/core/tool-input-normalizer';
import {
  exportAllDivinationRecordsForBackup,
  importDivinationRecords,
  loadDivinationRecordResult,
  saveDivinationRecord,
} from '../../src/web/workspace/cases-store';
import { DIVINATION_RECORDS_STORAGE_KEY } from '../../src/web/workspace/case-codec';
import { decodeDivinationHistory } from '../../src/web/workspace/divination-codec';

describe("natal api", () => {
  const input = { question: '事业如何？', currentTime: '2025-01-01T00:00:00Z', birth: { year: 1990, month: 5, day: 15, clock: { kind: 'exact', hour: 14, minute: 30, second: 0 }, timezone: 8 }, gender: 'male', referenceTime: '2026-06-15T04:00:00Z' };

  test('独立八字预览输出四柱、司权、大运、岁运事实与条件限制', async () => {
    const result = await calculate('bazi', input);
    assert.equal(result.data.chart.pillars.day.ganZhi, '庚辰');
    assert.match(result.prompt.text, /【局势要点】/);
    assert.match(result.prompt.text, /【日主旺衰条件模型】/);
    assert.match(result.prompt.text, /【调候参考】/);
    assert.match(result.prompt.text, /【格局组合与互制关系】/);
    assert.match(result.prompt.text, /【用神裁定与落位】/);
    assert.ok(result.prompt.text.includes(result.data.chart.ordinaryPattern.candidate));
    assert.ok(result.prompt.text.includes(result.data.chart.strength.status));
    assert.ok(result.data.chart.strength.roots.every((root: any) => typeof root.actionable === 'boolean'));
    assert.equal(result.data.fortune.cycles.length, 12);
    assert.equal(result.data.located.year.ganZhi, '丙午');
    for (const section of ['【四柱】', '【本命结构】', '【十神分布】', '【大运】', '【指定时刻岁运】', '事业如何？']) assert.ok(result.prompt.text.includes(section), section);
    assert.ok(result.prompt.text.includes(`日柱：${result.data.chart.pillars.day.ganZhi}`));
    const full = await calculate('bazi', { ...input, prompt: { detailMode: 'full' } });
    assert.match(full.prompt.text, /未命中所列关系/);
    for (const auditSection of ['【普通月令取格候选】', '【格局透干与根气条件】', '【司权、病药与通关候选】', '【通根与月令透干】', '【已迁移路线的格局排序】', '【取用基础取向】', '【调候条件协调】', '并非最终用神或喜忌']) {
      assert.ok(full.prompt.text.includes(auditSection), auditSection);
    }
    if (full.data.chart.climate.candidates.length) assert.match(full.prompt.text, /说明：/);
  });

  test('指定时辰与缺少性别不伪造大运，参数限制明确', async () => {
    const shichen = await calculate('bazi', { question: '问题', birth: { year: 1990, month: 5, day: 15, clock: { kind: 'shichen', index: 7 } }, gender: 'male' });
    assert.equal(shichen.data.fortune, null); assert.equal(shichen.data.located, null);
    assert.match(shichen.prompt.text, /选择当地民用钟表 13:00 至 15:00/);
    assert.doesNotMatch(shichen.prompt.text, /多候选考时：不私自选盘/);
    for (const section of ['【局势要点】', '【四柱】', '【格局组合与互制关系】', '【用神裁定与落位】', '【参考大运（区间估算，非精确起运）】']) {
      assert.ok(shichen.prompt.text.includes(section), section);
    }
    assert.match(shichen.prompt.text, /单段时辰四柱已锁定可直断/);
    const splitShichen = await calculate('bazi', { question: '问题', birth: { year: 2024, month: 2, day: 4, clock: { kind: 'shichen', index: 8 } }, gender: 'male' });
    assert.match(splitShichen.prompt.text, /多候选考时：不私自选盘/);
    const noGender = await calculate('bazi', { question: '问题', birth: input.birth });
    assert.equal(noGender.data.fortune, null);
    for (const invalid of [
      { ...input, gender: undefined },
      { ...input, birth: { ...input.birth, clock: { kind: 'shichen', index: 7 } } },
      { ...input, referenceTime: '2026-06-15T04:00:00.500Z' },
      { ...input, referenceTime: '1980-01-01T00:00:00Z' },
      { ...input, birth: { ...input.birth, timeStandard: 'true-solar' } },
    ]) await assert.rejects(() => calculate('bazi', invalid));
  });

  test('保存后追问重算核对，拒绝篡改盘面、大运和岁运关系', async () => {
    const result = JSON.parse(JSON.stringify(await calculate('bazi', input)));
    const next = await reprompt({ method: 'bazi', result, question: '感情呢？', prompt: { detailMode: 'full' } });
    assert.match(next.prompt.text, /感情呢？/);
    for (const mutate of [
      (data: any) => { data.chart.pillars.day.ganZhi = '甲子'; },
      (data: any) => { data.chart.strength.status = '伪造'; },
      (data: any) => { data.chart.usefulBaseline.favorable.push('伪造'); },
      (data: any) => { data.chart.climate.candidates.push({ id: '伪造' }); },
      (data: any) => { data.chart.climateDecision.favorable.push('伪造'); },
      (data: any) => { data.chart.usefulStrategy.favorable.push('伪造'); },
      (data: any) => { data.chart.patternEvidence.visible[0].effective = !data.chart.patternEvidence.visible[0].effective; },
      (data: any) => { data.chart.ordinaryPattern.candidate = '伪造'; },
      (data: any) => { data.fortune.cycles[0].ganZhi = '甲子'; },
      (data: any) => { data.located.evidence.comparisons[0].relations.push({ name: '伪造', values: [] }); },
    ]) {
      const altered = structuredClone(result); mutate(altered.data);
      await assert.rejects(() => reprompt({ method: 'bazi', result: altered, question: '继续问' }), /不一致/);
    }
  });

  test('Worker HTTP、MCP 与追问使用一致的独立八字', async () => {
    const env = { ASSETS: { fetch: async () => new Response('asset') }, ENABLED_METHODS: 'bazi' };
    const send = (path: string, body: unknown) => worker.fetch(new Request(`https://local${path}`, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify(body) }), env);
    const http = await send('/api/calculate', { method: 'bazi', input });
    assert.equal(http.status, 200); const saved = await http.json();
    const mcp = await send('/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'bazi', arguments: input } });
    assert.deepEqual((await mcp.json()).result.structuredContent.data, saved.data);
    assert.equal((await send('/api/prompt', { method: 'bazi', result: saved, question: '继续问' })).status, 200);
    saved.data.chart.pillars.year.gan = '伪造';
    assert.equal((await send('/api/prompt', { method: 'bazi', result: saved, question: '继续问' })).status, 400);
  });

  test('五合化气的依据进入提示词，保存追问校验反证与根气', async () => {
    const source = { ...input, birth: { ...input.birth, day: 7 } };
    const result = await calculate('bazi', source);
    const transformation = result.data.chart.transformation;
    assert.equal(transformation.pattern, '丁壬化木格');
    assert.equal(transformation.status, '合绊（合而不化）');
    assert.match(result.prompt.text, /【日干五合化气】/);
    assert.ok(result.prompt.text.includes(transformation.pattern));
    assert.ok(result.prompt.text.includes(transformation.blockers[0]));
    const saved = JSON.parse(JSON.stringify(result));
    assert.match((await reprompt({ method: 'bazi', result: saved, question: '继续问' })).prompt.text, /丁壬化木格/);
    saved.data.chart.transformation.status = '成化';
    await assert.rejects(() => reprompt({ method: 'bazi', result: saved, question: '继续问' }), /不一致/);
  });

  test('曲直条件与格局排序进入提示词，追问会核对证据', async () => {
    const source = { question: '问题', birth: { year: 1983, month: 3, day: 28, clock: { kind: 'exact', hour: 14, minute: 0, second: 0 }, timezone: 8 } };
    const result = await calculate('bazi', source);
    assert.equal(result.data.chart.quzhi.route, '亥卯未木局');
    assert.equal(result.data.chart.quzhi.status, '条件成立');
    assert.equal(result.data.chart.patternOverview.pattern, '曲直格');
    assert.match(result.prompt.text, /【曲直格条件】/);
    assert.match(result.prompt.text, /亥卯未木局.*条件成立/);
    const saved = JSON.parse(JSON.stringify(result));
    assert.match((await reprompt({ method: 'bazi', result: saved, question: '继续问' })).prompt.text, /亥卯未木局/);
    saved.data.chart.quzhi.status = '存在反证';
    await assert.rejects(() => reprompt({ method: 'bazi', result: saved, question: '继续问' }), /不一致/);
  });

  test('从儿和从财优先条件进入提示词并在追问时复核', async () => {
    const source = { question: '问题', birth: { year: 1987, month: 2, day: 23, clock: { kind: 'exact', hour: 8, minute: 0, second: 0 }, timezone: 8 } };
    const result = await calculate('bazi', source);
    assert.equal(result.data.chart.conger.route, '三会食伤成气');
    assert.equal(result.data.chart.conger.status, '条件成立');
    assert.equal(result.data.chart.patternOverview.pattern, '从儿格');
    assert.match(result.prompt.text, /【从儿与从财条件】/);
    assert.match(result.prompt.text, /三会食伤成气：条件成立/);
    const saved = JSON.parse(JSON.stringify(result));
    assert.match((await reprompt({ method: 'bazi', result: saved, question: '继续问' })).prompt.text, /三会食伤成气/);
    saved.data.chart.conger.status = '存在反证';
    await assert.rejects(() => reprompt({ method: 'bazi', result: saved, question: '继续问' }), /不一致/);
    const wealth = await calculate('bazi', { ...source, birth: { year: 2018, month: 5, day: 3, clock: { kind: 'exact', hour: 20, minute: 0, second: 0 }, timezone: 8 } });
    assert.equal(wealth.data.chart.conger.competingWealth, '四支本气皆财');
    assert.equal(wealth.data.chart.patternOverview.pattern, '从财格');
    assert.match(wealth.prompt.text, /从财优先路线：四支本气皆财/);
  });

  test('通用从格的条件进入提示词并在追问时核对', async () => {
    const source = { question: '问题', birth: { year: 1981, month: 9, day: 13, clock: { kind: 'exact', hour: 12, minute: 0, second: 0 }, timezone: 8 } };
    const result = await calculate('bazi', source);
    assert.equal(result.data.chart.extreme.candidate, '从势格');
    assert.equal(result.data.chart.extreme.status, '条件成立');
    assert.equal(result.data.chart.patternOverview.pattern, '从势格');
    assert.match(result.prompt.text, /【专旺与通用从格条件】/);
    const saved = JSON.parse(JSON.stringify(result));
    assert.match((await reprompt({ method: 'bazi', result: saved, question: '继续问' })).prompt.text, /从势格/);
    saved.data.chart.extreme.status = '存在反证';
    await assert.rejects(() => reprompt({ method: 'bazi', result: saved, question: '继续问' }), /不一致/);
  });

  test('未知时辰保留交节与夏令时的候选，追问校验且拒绝指定岁运', async () => {
    const unknown = { question: '问题', birth: { year: 2024, month: 2, day: 4, clock: { kind: 'unknown' }, timezone: 8 } };
    const result = await calculate('bazi', unknown);
    assert.equal(result.data.chart, null); assert.equal(result.data.fortune, null);
    assert.equal(result.data.unknown.common.year, null);
    const strengths = [...new Set(result.data.unknown.segments.map((segment: any) => segment.strength.status))];
    assert.deepEqual(result.data.unknown.possibleStrengths, strengths);
    assert.equal(result.data.unknown.commonStrength, strengths.length === 1 ? strengths[0] : null);
    const patterns = [...new Set(result.data.unknown.segments.map((segment: any) => segment.ordinaryPattern.candidate))];
    assert.deepEqual(result.data.unknown.possibleOrdinaryPatterns, patterns);
    assert.equal(result.data.unknown.commonOrdinaryPattern, patterns.length === 1 ? patterns[0] : null);
    for (const segment of result.data.unknown.segments) {
      if (!result.data.unknown.commonStrength) assert.ok(result.prompt.text.includes(`旺衰${segment.strength.status}`));
      assert.ok(result.prompt.text.includes(`格向${segment.patternOverview.pattern}`));
    }
    if (result.data.unknown.commonStrength) assert.ok(result.prompt.text.includes(`旺衰模型：${result.data.unknown.commonStrength}`));
    assert.ok(result.prompt.text.includes('有效透干'));
    assert.match(result.prompt.text, /多候选考时：不私自选盘/);
    const saved = JSON.parse(JSON.stringify(result));
    const next = await reprompt({ method: 'bazi', result: saved, question: '继续问', prompt: { detailMode: 'full' } });
    assert.match(next.prompt.text, /原局关系/);
    saved.data.unknown.segments[0].pillars.year.ganZhi = '伪造';
    await assert.rejects(() => reprompt({ method: 'bazi', result: saved, question: '继续问' }), /不一致/);
    await assert.rejects(() => calculate('bazi', { ...unknown, gender: 'male', referenceTime: '2026-01-01T00:00:00Z' }));
    const fall = await calculate('bazi', { question: '问题', birth: { year: 2024, month: 11, day: 3, clock: { kind: 'unknown' }, timeZoneId: 'America/New_York' } });
    assert.equal(fall.data.unknown.source.endTimestamp - fall.data.unknown.source.startTimestamp, 25 * 3_600_000);
    assert.deepEqual([...new Set(fall.data.unknown.segments.map((segment: any) => segment.timezone))], [-4, -5]);
    const solar = await calculate('bazi', { question: '问题', birth: { ...unknown.birth, timeStandard: 'true-solar', longitude: 116.4 } });
    assert.ok(solar.data.unknown.segments.some((segment: any) => segment.startTimestamp % 3_600_000 !== 0));
    const lunar = await calculate('bazi', { question: '问题', birth: { year: 2023, month: 2, day: 1, calendar: 'lunar', leapMonth: true, clock: { kind: 'unknown' }, timezone: 8 } });
    assert.equal(lunar.data.unknown.source.solarDate, '2023-03-22');
  });

  test('指定时辰跨立春时保留两种年月柱，支持真太阳时与追问', async () => {
    const input = { question: '问题', birth: { year: 2024, month: 2, day: 4, clock: { kind: 'shichen', index: 8 }, timezone: 8, timeStandard: 'true-solar', longitude: 116.4 } };
    const result = await calculate('bazi', input);
    assert.equal(result.data.chart, null);
    assert.equal(result.data.unknown.common.year, null);
    assert.ok(result.data.unknown.segments.length >= 2);
    assert.match(result.prompt.text, /真太阳时，经度 116.4°/);
    const saved = JSON.parse(JSON.stringify(result));
    assert.match((await reprompt({ method: 'bazi', result: saved, question: '继续问' })).prompt.text, /继续问/);
    saved.data.unknown.segments[0].endTimestamp++;
    await assert.rejects(() => reprompt({ method: 'bazi', result: saved, question: '继续问' }), /不一致/);
  });

  const person1 = { name: '甲', year: 1990, month: 5, day: 15, clock: { kind: 'exact', hour: 14, minute: 30, second: 0 }, timezone: 8 };
  const person2 = { name: '乙', year: 1992, month: 8, day: 12, clock: { kind: 'exact', hour: 9, minute: 0, second: 0 }, timezone: 8 };
  const base = { question: '双方如何相处？', currentTime: '2025-01-01T00:00:00Z', person1, person2 };

  test('独立双盘覆盖十种关系、双向十神及流派任务', async () => {
    for (const [relationship, label] of Object.entries({ general: '综合', marriage: '婚恋', career: '合伙', workplace: '职场', friendship: '友情', children: '子女', parents: '父母', siblings: '兄弟姐妹', mentor: '师生', inlaws: '姻亲' })) {
      const result = await calculate('bazi-synastry', { ...base, relationship, prompt: { schools: ['ziping', 'mangpai'] } });
      assert.equal(result.data.compatibility.comparisons.length, 16);
      assert.equal(result.data.compatibility.tenGodMappings.length, 8);
      assert.equal(result.data.compatibility.usefulGodCoverage.status, result.data.compatibility.finalUsefulGodCoverage.person1FromPerson2.status);
      assert.equal(result.data.compatibility.usefulGodCoverage.status, '已判定');
      assert.ok(result.data.compatibility.spousePalaceDeep);
      assert.ok(['双向喜用覆盖', '单向喜用覆盖', '未见喜用覆盖', '资料不足'].includes(result.data.compatibility.usefulGodComplementarity.level));
      assert.match(result.prompt.text, /互补等级：/);
      assert.doesNotMatch(result.prompt.text, /喜忌覆盖及双方岁运未计算/);
      for (const chart of Object.values(result.data.charts) as any[]) assert.ok(result.prompt.text.includes(`旺衰模型${chart.strength.status}`));
      assert.match(result.prompt.text, /【局势要点】/);
      assert.match(result.prompt.text, /【双方用神互补与盘面制衡】/);
      for (const chart of Object.values(result.data.charts) as any[]) assert.ok(result.prompt.text.includes(`普通取格候选${chart.ordinaryPattern.candidate}`));
      for (const text of [...(relationship === 'general' ? [] : [`【${label}重点】`]), '【双向十神】', '【跨柱关系】', '子平派', '盲派', '双方如何相处？']) assert.ok(result.prompt.text.includes(text), text);
    }
  });

  test('保存后追问重算核对双盘及跨盘证据，精确时间和时区校验', async () => {
    const original = JSON.parse(JSON.stringify(await calculate('bazi-synastry', base)));
    const next = await reprompt({ method: 'bazi-synastry', result: original, question: '如何沟通？', prompt: { schools: ['xinpai'] } });
    assert.match(next.prompt.text, /如何沟通/); assert.match(next.prompt.text, /新派/);
    for (const mutate of [
      (d: any) => { d.input.person1.year++; },
      (d: any) => { d.charts.person2.pillars.day.ganZhi = '伪造'; },
      (d: any) => { d.charts.person2.strength.status = '伪造'; },
      (d: any) => { d.charts.person2.ordinaryPattern.candidate = '伪造'; },
      (d: any) => { d.compatibility.tenGodMappings[0].stemTenGod = '伪造'; },
    ]) {
      const saved = structuredClone(original); mutate(saved.data);
      await assert.rejects(() => reprompt({ method: 'bazi-synastry', result: saved, question: '追问' }), /不一致/);
    }
    await assert.rejects(() => calculate('bazi-synastry', { ...base, compareCandidates: false, person1: { ...person1, clock: { kind: 'unknown' } } }));
    await assert.rejects(() => calculate('bazi-synastry', { ...base, compareCandidates: false, person1: { ...person1, clock: { kind: 'shichen', index: 7 } } }));
    const lunar = { year: 2023, month: 2, day: 1, calendar: 'lunar', leapMonth: true, clock: { kind: 'exact', hour: 12, minute: 0, second: 0 }, timezone: 8 };
    const solar = { ...person2, timeZoneId: 'America/New_York', timezone: -4, timeStandard: 'true-solar', longitude: -74 };
    const mixed = await calculate('bazi-synastry', { question: '问题', person1: lunar, person2: solar });
    assert.match(mixed.data.charts.person1.basis.localDateTime, /2023-03-22/);
    assert.match(mixed.prompt.text, /真太阳时/);
  });

  test('双人合盘保留各自日干化气及其状态', async () => {
    const result = await calculate('bazi-synastry', { ...base, person1: { ...person1, day: 7 } });
    const transformation = result.data.charts.person1.transformation;
    assert.equal(transformation.status, '合绊（合而不化）');
    assert.ok(result.prompt.text.includes(`${transformation.pattern}（${transformation.status}）`));
  });

  test('双盘保留双方曲直条件及格局排序', async () => {
    const first = { ...person1, year: 1983, month: 3, day: 28, clock: { kind: 'exact', hour: 14, minute: 0, second: 0 } };
    const result = await calculate('bazi-synastry', { ...base, person1: first });
    assert.equal(result.data.charts.person1.patternOverview.pattern, '曲直格');
    assert.match(result.prompt.text, /曲直亥卯未木局（条件成立）/);
  });

  test('双盘保留从财优先条件及格局排序', async () => {
    const first = { ...person1, year: 2018, month: 5, day: 3, clock: { kind: 'exact', hour: 20, minute: 0, second: 0 } };
    const result = await calculate('bazi-synastry', { ...base, person1: first });
    assert.equal(result.data.charts.person1.patternOverview.pattern, '从财格');
    assert.match(result.prompt.text, /从财优先四支本气皆财/);
  });

  test('Worker HTTP 与 MCP 共用双盘与追问', async () => {
    const env = { ASSETS: { fetch: async () => new Response('asset') }, ENABLED_METHODS: 'bazi-synastry' };
    const send = (path: string, body: unknown) => worker.fetch(new Request(`https://local${path}`, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify(body) }), env);
    const http = await send('/api/calculate', { method: 'bazi-synastry', input: base });
    assert.equal(http.status, 200); const saved = await http.json();
    const mcp = await send('/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'bazi-synastry', arguments: base } });
    assert.deepEqual((await mcp.json()).result.structuredContent.data, saved.data);
    assert.equal((await send('/api/prompt', { method: 'bazi-synastry', result: saved, question: '追问' })).status, 200);
  });

  test('双方可分别选择时辰或未知时辰候选，跨交节不能当作确定出生', async () => {
    const first = { name: '甲', year: 2024, month: 2, day: 4, timezone: 8, clock: { kind: 'shichen', index: 8 }, candidateIndex: 0 };
    const second = { name: '乙', year: 2024, month: 11, day: 3, timeZoneId: 'America/New_York', clock: { kind: 'unknown' }, candidateIndex: 0 };
    const result = await calculate('bazi-synastry', { question: '问题', person1: first, person2: second });
    assert.deepEqual(result.data.compatibility.directionCoverage.person1FromPerson2, buildDirectionCoverage(result.data.charts.person1.usefulStrategy, result.data.charts.person2.pillars));
    assert.deepEqual(result.data.compatibility.directionCoverage.person2FromPerson1, buildDirectionCoverage(result.data.charts.person2.usefulStrategy, result.data.charts.person1.pillars));
    const a = result.data.charts.person1.candidate, b = result.data.charts.person2.candidate;
    assert.ok(a.total >= 2); assert.ok(b.total >= 12);
    assert.equal(a.index, 0); assert.equal(a.nextIndex, 1);
    assert.deepEqual([...new Set(b.candidates.map((item: any) => item.timezone))], [-4, -5]);
    assert.match(result.prompt.text, /不能当作确定出生时刻或代表全部候选/);
    assert.match(result.prompt.text, /多候选时分别说明差异，不私自选盘/);
    const last = await calculate('bazi-synastry', { question: '问题', person1: { ...first, candidateIndex: a.total - 1 }, person2: second });
    assert.notEqual(result.data.charts.person1.pillars.year.ganZhi, last.data.charts.person1.pillars.year.ganZhi);
    assert.equal(last.data.charts.person1.candidate.nextIndex, null);
    const segment = last.data.charts.person1.candidate;
    const civil = getCivilDateTimeAtFixedOffset(new Date(segment.startTimestamp), 8);
    const exact = await calculateBaziPillars({ ...civil, timezone: 8, clock: { kind: 'exact', hour: civil.hour, minute: civil.minute, second: civil.second } });
    assert.deepEqual(last.data.charts.person1.pillars, exact.pillars);
    const saved = JSON.parse(JSON.stringify(result));
    assert.match((await reprompt({ method: 'bazi-synastry', result: saved, question: '继续' })).prompt.text, /多候选时分别说明差异，不私自选盘/);
    saved.data.charts.person1.candidate.candidates[0].endTimestamp++;
    await assert.rejects(() => reprompt({ method: 'bazi-synastry', result: saved, question: '追问' }), /不一致/);
    await assert.rejects(() => calculate('bazi-synastry', { question: '问题', person1: { ...first, candidateIndex: a.total }, person2: second }), /候选索引超出范围/);
    await assert.rejects(() => calculate('bazi-synastry', { ...base, person1: { ...person1, candidateIndex: 0 } }));
  });

  test('八字双盘支持双方最终用神跨盘覆盖与指定时刻双人岁运合参', async () => {
    const withGenderAndRef = {
      ...base,
      person1: { ...person1, gender: 'male' as const },
      person2: { ...person2, gender: 'female' as const },
      referenceTime: '2026-06-15T04:00:00Z',
    };
    const result = await calculate('bazi-synastry', withGenderAndRef);
    assert.ok(result.data.charts.person1.usefulGod);
    assert.ok(result.data.charts.person2.usefulGod);
    assert.ok(result.data.compatibility.finalUsefulGodCoverage.person1FromPerson2);
    assert.ok(result.data.compatibility.finalUsefulGodCoverage.person2FromPerson1);
    assert.ok(result.data.compatibility.fortuneComparison);
    assert.equal(result.data.compatibility.fortuneComparison.sharedYear, '丙午');
    assert.ok(result.data.compatibility.fortuneComparison.person1.dayun);
    assert.ok(result.data.compatibility.fortuneComparison.person2.dayun);
    assert.match(result.prompt.text, /【双方用神互补与盘面制衡】/);
    assert.match(result.prompt.text, /【双方岁运合参】/);
    const saved = JSON.parse(JSON.stringify(result));
    const followed = await reprompt({ method: 'bazi-synastry', result: saved, question: '今年合作要注意什么？' });
    assert.match(followed.prompt.text, /【双方岁运合参】/);
  });

  test('日支按结构枚举核对六合、冲、害、刑及跨柱制衡', async () => {
    const person = (month: number, day: number) => ({
      year: 2024, month, day, timezone: 8, clock: { kind: 'exact', hour: 12, minute: 0, second: 0 },
    });
    for (const fixture of [
      { dates: [person(1, 1), person(1, 26)], pillars: ['甲子', '己丑'], kinds: ['tianhe', 'liuhe'], branch: '六合', pattern: '天地德合' },
      { dates: [person(1, 1), person(1, 7)], pillars: ['甲子', '庚午'], kinds: ['tiankediChong', 'tianchong', 'liuchong'], branch: '六冲', pattern: '天克地冲' },
      { dates: [person(1, 1), person(1, 8)], pillars: ['甲子', '辛未'], kinds: ['liuhai'], branch: '相害', pattern: '日柱冲刑害' },
      { dates: [person(2, 23), person(2, 14)], pillars: ['丁巳', '戊申'], kinds: ['liuhe', 'po', 'xing'], branch: '六合', pattern: '日柱合刑并见' },
    ]) {
      const result = await calculate('bazi-synastry', { ...base, person1: fixture.dates[0], person2: fixture.dates[1] });
      const { spousePalaceDeep: spouse, synastryBalance: balance, comparisons, combinations } = result.data.compatibility;
      assert.deepEqual([spouse.person1DayGanZhi, spouse.person2DayGanZhi], fixture.pillars);
      assert.deepEqual(spouse.relations.map(({ kind }: { kind: string }) => kind), fixture.kinds);
      assert.equal(spouse.branchRelation, fixture.branch);
      assert.equal(balance.dayPillarPattern, fixture.pattern);
      if (fixture.kinds.includes('xing')) assert.match(spouse.judgment, /合刑并存/);
      assert.equal(balance.harmonyCount, combinations.length + comparisons.filter((pair: { relations: Array<{ kind: string }> }) => pair.relations.some(({ kind }: { kind: string }) => ['tianhe', 'liuhe'].includes(kind))).length);
      assert.equal(balance.clashHarmCount, comparisons.filter((pair: { relations: Array<{ kind: string }> }) => pair.relations.some(({ kind }: { kind: string }) => ['tianchong', 'liuchong', 'liuhai', 'xing'].includes(kind))).length);
      if (fixture.branch === '六冲') assert.ok(balance.crossPillarModulations.some((line: string) => /冲中有合.*地支六合/.test(line)));
    }
  });

  const birth = { year: 1990, month: 5, day: 15, hour: 14, minute: 30, latitude: 39.9, longitude: 116.4, timezone: 8 };

  test('二十八宿完整覆盖圆周，距星边界前后归属相邻宿', () => {
    for (const year of [1900, 2024, 2200]) {
      const boundaries = mansionBoundaries(new Date(Date.UTC(year, 5, 15))).sort((a, b) => a.longitude - b.longitude);
      assert.equal(new Set(boundaries.map((item) => item.mansion)).size, 28);
      assert.ok(Math.abs(boundaries.reduce((sum, item) => sum + item.widthDegrees, 0) - 360) < 1e-7);
      for (let i = 0; i < boundaries.length; i++) {
        const current = boundaries[i], previous = boundaries[(i + 27) % 28];
        assert.equal(locateMansion(current.longitude - 1e-7, boundaries).xiu, previous.mansion);
        assert.equal(locateMansion(current.longitude, boundaries).xiu, current.mansion);
        assert.equal(locateMansion(current.longitude + 1e-7, boundaries).xiu, current.mansion);
      }
    }
    assert.throws(() => locateMansion(0, []), /二十八宿/);
  });

  test('主题与原盘追问复用，出生资料及未实现范围严格校验', async () => {
    const initial = await calculate('qizheng', { question: '事业？', birth, prompt: { topicId: 'career', subtopicId: 'workplace' } });
    assert.match(initial.prompt.text, /事业（职场发展）/);
    const saved = JSON.parse(JSON.stringify(initial));
    assert.match((await reprompt({ method: 'qizheng', result: saved, question: '继续' })).prompt.text, /事业（职场发展）/);
    assert.match((await reprompt({ method: 'qizheng', result: saved, question: '婚姻？', prompt: { topicId: 'relationship', subtopicId: 'marriage' } })).prompt.text, /感情（长期关系）/);
    await assert.rejects(() => reprompt({ method: 'qizheng', result: saved, question: '问题', prompt: { topicId: 'career', subtopicId: 'marriage' } }), /子主题/);
    const tinyDrift = structuredClone(saved); tinyDrift.data.stars[0].longitude += 5e-10;
    assert.match((await reprompt({ method: 'qizheng', result: tinyDrift, question: '微小误差' })).prompt.text, /微小误差/);
    const changed = structuredClone(saved); changed.data.stars[0].longitude += 1e-7;
    await assert.rejects(() => reprompt({ method: 'qizheng', result: changed, question: '问题' }), /不一致/);
    saved.data.stars[0].longitude += 1;
    await assert.rejects(() => reprompt({ method: 'qizheng', result: saved, question: '问题' }), /不一致/);
    for (const invalid of [
      { ...birth, month: 2, day: 30 }, { ...birth, timezone: undefined }, { ...birth, longitude: undefined },
      { ...birth, timezone: undefined, timeZoneId: 'America/New_York', year: 2024, month: 11, day: 3, hour: 1, minute: 30 },
    ]) await assert.rejects(() => calculate('qizheng', { question: '问题', birth: invalid }));
    await assert.rejects(() => calculate('qizheng', { question: '问题', birth, prompt: { scope: 'yearly' } }));
    await assert.rejects(() => calculate('qizheng', { question: '问题', birth, flowYear: 2026 }));
  });

  test('HTTP 和 MCP 共享结果，保存盘篡改被拒绝', async () => {
    const env = { ASSETS: { fetch: async () => new Response('asset') }, ENABLED_METHODS: 'qizheng' };
    const send = (path: string, body: unknown) => worker.fetch(new Request(`https://local${path}`, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify(body) }), env);
    const input = { question: '问题', birth }, response = await send('/api/calculate', { method: 'qizheng', input });
    assert.equal(response.status, 200); const saved = await response.json();
    const mcp = await send('/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'qizheng', arguments: input } });
    assert.deepEqual((await mcp.json()).result.structuredContent.data, saved.data);
    assert.equal((await send('/api/prompt', { method: 'qizheng', result: saved, question: '追问' })).status, 200);
    saved.data.mansionBoundaries[0].longitude += 1;
    assert.equal((await send('/api/prompt', { method: 'qizheng', result: saved, question: '追问' })).status, 400);
  });

  describe('qimen lifetime api', () => {
    const birth = { year: 1990, month: 5, day: 15, hour: 14, minute: 30, second: 0, timezone: 8 };
    const currentTime = '2025-01-01T00:00:00Z';
    const input = { birth, gender: 'male', stagePolicy: { model: 'decadalGanzhi' }, topics: ['career', 'wealth'], question: '事业如何？', currentTime };

    test('终身局本命与全部阶段提示词使用真实盘面和所选主题', async () => {
      const result = await calculate('qimen-lifetime', { ...input, prompt: { schools: ['gongwei', 'geju'], includeClassics: true } });
      assert.equal(result.data.stages.length, 13);
      for (const text of ['命主资料', '九宫', '个人标记', '事业官禄', '资产财帛', '第8步', '八字交节起运', '宫位用神法', '格局取象法', '经典资料摘要', '事业如何？']) assert.ok(result.prompt.text.includes(text), text);
      const fullResult = await calculate('qimen-lifetime', { ...input, prompt: { detailMode: 'full', schools: ['gongwei', 'geju'], includeClassics: true } });
      for (const text of ['奇门终身局基础盘', '第12步']) assert.ok(fullResult.prompt.text.includes(text), text);
      assert.doesNotMatch(result.prompt.text, /【人生主题候选宫】\n婚恋配偶/);
      assert.ok(result.prompt.text.includes(result.data.baseChart.zhiFu));
      const natal = await calculate('qimen-lifetime', { ...input, prompt: { scope: 'natal' } });
      assert.doesNotMatch(natal.prompt.text, /【阶段运限】/);
      const stage = await calculate('qimen-lifetime', { ...input, prompt: { scope: 'stage', stageIndex: 2 } });
      assert.match(stage.prompt.text, /第2步/);
      assert.doesNotMatch(stage.prompt.text, /第3步/);
      await assert.rejects(() => calculate('qimen-lifetime', { ...input, prompt: { scope: 'stage', stageIndex: 99 } }), /阶段索引/);
    });

    test('保存后追问重算核验出生盘、阶段与证据，允许更换范围', async () => {
      const original = await calculate('qimen-lifetime', input);
      const saved = JSON.parse(JSON.stringify(original));
      const followup = await reprompt({ method: 'qimen-lifetime', result: saved, question: '感情呢？', prompt: { scope: 'stage', stageIndex: 1 } });
      assert.match(followup.prompt.text, /感情呢？/);
      assert.match(followup.prompt.text, /第1步/);
      for (const mutate of [
        (d: any) => { d.baseChart.jiuGongGe[0].tianPan.stem = '伪造'; },
        (d: any) => { d.personalMarkers[0].palace = 99; },
        (d: any) => { d.topicCandidates[0].basis = '伪造'; },
        (d: any) => { d.stages[0].calendarStart = '2000-01-01'; },
        (d: any) => { d.baseChart.evidenceAnalysis.calculationEvidenceFacts[0].promptText = '伪造'; },
      ]) {
        const modified = structuredClone(saved); mutate(modified.data);
        await assert.rejects(() => reprompt({ method: 'qimen-lifetime', result: modified, question: '继续问' }), /不一致/);
      }
    });

    test('时区、真太阳时、农历及未知输入的公开校验', async () => {
      const local = await calculate('qimen-lifetime', { question: '问题', birth: { year: 2024, month: 5, day: 15, hour: 14, minute: 30, second: 0, timeZoneId: 'America/New_York', timeStandard: 'true-solar', longitude: -74 } });
      assert.match(local.prompt.text, /America\/New_York/);
      assert.match(local.prompt.text, /真太阳时：/);
      assert.match(local.prompt.text, /经度 -74°/);
      const lunar = await calculate('qimen-lifetime', { question: '问题', birth: { ...birth, month: 4, day: 21, calendar: 'lunar' } });
      assert.equal(lunar.data.basis.birthTimestamp, Date.parse('1990-05-15T06:30:00Z'));
      await assert.rejects(() => calculate('qimen-lifetime', { ...input, periodRange: { startDate: '2024-01-01', endDate: '2055-01-01' } }));
      await assert.rejects(() => calculate('qimen-lifetime', { ...input, prompt: { scope: 'natal', stageIndex: 1 } }));
      await assert.rejects(() => calculate('qimen-lifetime', { ...input, birth: { ...birth, calendar: 'solar', leapMonth: true } }));
    });

    test('Worker HTTP、MCP 计算与追问使用同一终身局', async () => {
      const env = { ASSETS: { fetch: async () => new Response('asset') }, ENABLED_METHODS: 'qimen-lifetime' };
      const send = (path: string, body: unknown) => worker.fetch(new Request(`https://local${path}`, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify(body) }), env);
      const http = await send('/api/calculate', { method: 'qimen-lifetime', input });
      assert.equal(http.status, 200);
      const saved = await http.json();
      const mcp = await send('/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'qimen-lifetime', arguments: input } });
      assert.equal(mcp.status, 200);
      assert.deepEqual((await mcp.json()).result.structuredContent.data, saved.data);
      const followup = await send('/api/prompt', { method: 'qimen-lifetime', result: saved, question: '继续问' });
      assert.equal(followup.status, 200);
      const altered = structuredClone(saved); altered.data.stages[1].title = '伪造';
      assert.equal((await send('/api/prompt', { method: 'qimen-lifetime', result: altered, question: '继续问' })).status, 400);
    });
  });
});

describe("calendar and residential api", () => {
  const input = { question: '怎么比较？', topic: 'marriage', startDate: '2026-06-15', endDate: '2026-06-15' };

  test('范围、宜忌冲突、自定义事项和不支持的个人资料均明确', async () => {
    const result = await calculate('almanac', input);
    assert.deepEqual(result.data.days[0].match.support, ['嫁娶']);
    assert.ok(result.data.recommendations);
    assert.equal(result.data.recommendations.ranked.length, 1);
    assert.match(result.prompt.text, /【综合择日分级与吉时推荐】/);
    assert.deepEqual(result.data.days[0].match.caution, ['纳采', '订盟']);
    assert.match(result.prompt.text, /慎用\/避讳|纳采/);
    assert.equal(result.data.days[0].hours[0].range, '00:00-01:00');
    assert.equal(result.data.days[0].hours[12].range, '23:00-24:00');
    assert.equal(result.data.days[0].traditionalFacts.zodiac, '马');
    assert.ok(result.data.days[0].traditionalFacts.nineStar.color);
    assert.ok(result.data.days[0].traditionalFacts.nineStar.wuxing);
    assert.ok(result.prompt.text.includes(result.data.days[0].traditionalFacts.pengzu.stem));
    assert.ok(result.prompt.text.includes(result.data.days[0].traditionalFacts.pengzu.branch));
    const crossYear = await calculate('almanac', { ...input, startDate: '2024-12-31', endDate: '2025-01-02' });
    assert.deepEqual(crossYear.data.days.map((day: any) => day.date), ['2024-12-31', '2025-01-01', '2025-01-02']);
    const maxRange = await calculate('almanac', { ...input, startDate: '2026-01-01', endDate: '2026-06-29' });
    assert.equal(maxRange.data.days.length, 180);
    const selected = await calculate('almanac', { ...input, startDate: '2026-06-15', endDate: '2026-06-17', prompt: { dates: ['2026-06-16'] } });
    assert.equal(selected.data.days.length, 3);
    assert.match(selected.prompt.text, /提示词列出1天，其余2天未列入/);
    assert.match(selected.prompt.text, /2026-06-16 星期/);
    assert.doesNotMatch(selected.prompt.text, /2026-06-15 星期/);
    assert.match((await reprompt({ method: 'almanac', result: selected, question: '继续' })).prompt.text, /2026-06-16 星期/);
    const switched = await reprompt({ method: 'almanac', result: selected, question: '继续', prompt: { dates: ['2026-06-17'] } });
    assert.match(switched.prompt.text, /2026-06-17 星期/);
    assert.doesNotMatch(switched.prompt.text, /2026-06-16 星期/);
    await assert.rejects(() => reprompt({ method: 'almanac', result: selected, question: '继续', prompt: { dates: ['2026-06-18'] } }), /原始结果范围/);
    const custom = await calculate('almanac', { ...input, topic: 'custom', customKeyword: '祭祀' });
    assert.deepEqual(custom.data.days[0].match.support, ['祭祀']);
    for (const invalid of [
      { ...input, topic: 'custom' }, { ...input, customKeyword: '祭祀' }, { ...input, startDate: '2024-02-30' },
      { ...input, startDate: '2026-06-16' }, { ...input, startDate: '2026-01-01', endDate: '2026-06-30' },
      { ...input, participants: [{ name: '甲', birthYear: 1990 }] }, { ...input, prompt: { dates: ['2026-06-16'] } },
      { ...input, prompt: { dates: ['2026-06-15', '2026-06-15'] } },
    ]) await assert.rejects(() => calculate('almanac', invalid));
  });

  test('已有资料追问重算核验，HTTP 和 MCP 返回一致', async () => {
    const env = { ASSETS: { fetch: async () => new Response('asset') }, ENABLED_METHODS: 'almanac' };
    const send = (path: string, body: unknown) => worker.fetch(new Request(`https://local${path}`, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify(body) }), env);
    const http = await send('/api/calculate', { method: 'almanac', input }); assert.equal(http.status, 200);
    const saved = await http.json();
    const mcp = await send('/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'almanac', arguments: input } });
    assert.deepEqual((await mcp.json()).result.structuredContent.data, saved.data);
    assert.match((await reprompt({ method: 'almanac', result: saved, question: '继续问' })).prompt.text, /继续问/);
    saved.data.days[0].hours[0].match.support.push('伪造');
    assert.equal((await send('/api/prompt', { method: 'almanac', result: saved, question: '继续问' })).status, 400);
  });

  describe('bazhai api', () => {
    const input = { question: '住宅方向如何？', person: { kind: 'birth', year: 2024, month: 2, day: 4, gender: 'female', timezone: 8 }, house: { kind: 'measurement', reading: 'door-to-interior', degree: 22.5, northReference: 'true', uncertaintyDegrees: 1 } };

    test('出生和测量均跨边界时完整保留命宅候选并生成提示词', async () => {
      const result = await calculate('bazhai', input);
      assert.deepEqual(result.data.birth.years, [2023, 2024]);
      assert.equal(result.data.measurement.stability, '宅卦不稳定');
      assert.equal(result.data.persons.length, 2); assert.equal(result.data.houses.length, 2);
      assert.equal(result.data.comparisons.length, 4);
      assert.ok(result.data.comparisons.every((item: any) => item.directions.length === 8));
      assert.ok(result.data.housePalaces.every((item: any) => item.starPalaces.length === 8));
      assert.match(result.prompt.text, /星宫生克/);
      assert.match(result.prompt.text, /宅卦不稳定|分候选/);
    });

    test('直接命卦、磁北修正与输入错误和保存追问', async () => {
      const initial = await calculate('bazhai', { question: '问题', person: { kind: 'gua', mingGua: '坎' }, house: { kind: 'measurement', reading: 'sit', degree: 355, northReference: 'magnetic', magneticDeclinationDegrees: 10 } });
      assert.equal(initial.data.measurement.correctedDegree, 5);
      assert.equal(initial.data.houses[0].sitMountain, '子');
      const saved = JSON.parse(JSON.stringify(initial));
      assert.match((await reprompt({ method: 'bazhai', result: saved, question: '继续问' })).prompt.text, /继续问/);
      const alteredStar = structuredClone(saved); alteredStar.data.housePalaces[0].starPalaces[0].relation = '伪造';
      await assert.rejects(() => reprompt({ method: 'bazhai', result: alteredStar, question: '继续问' }), /不一致/);
      saved.data.comparisons[0].directions[0].house = '伪造';
      await assert.rejects(() => reprompt({ method: 'bazhai', result: saved, question: '继续问' }), /不一致/);
      await assert.rejects(() => calculate('bazhai', { question: '问题', person: { kind: 'gua', mingGua: '坎' }, house: { kind: 'measurement', reading: 'sit', degree: 1, northReference: 'magnetic' } }));
      await assert.rejects(() => calculate('bazhai', { question: '问题', person: { kind: 'birth', year: 2024, month: 2, gender: 'male' } }));
      await assert.rejects(() => calculate('bazhai', { question: '问题', person: { kind: 'gua', mingGua: '坎' }, house: { kind: 'mountain', sitMountain: '错' } }));
    });

    test('Worker HTTP 与 MCP 共享八宅结果和追问', async () => {
      const env = { ASSETS: { fetch: async () => new Response('asset') }, ENABLED_METHODS: 'bazhai' };
      const send = (path: string, body: unknown) => worker.fetch(new Request(`https://local${path}`, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify(body) }), env);
      const http = await send('/api/calculate', { method: 'bazhai', input }); assert.equal(http.status, 200);
      const saved = await http.json();
      const mcp = await send('/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'bazhai', arguments: input } });
      assert.deepEqual((await mcp.json()).result.structuredContent.data, saved.data);
      assert.equal((await send('/api/prompt', { method: 'bazhai', result: saved, question: '继续' })).status, 200);
    });
  });

  describe('residential api', () => {
    const input = { question: '住宅方向如何？', currentTime: '2025-01-01T00:00:00Z', person: { kind: 'birth', year: 2024, month: 2, day: 4, gender: 'female', timezone: 8 },
      construction: { year: 2024 }, orientation: { kind: 'degree', reading: 'facing', degree: 202.5, northReference: 'true', uncertaintyDegrees: 1 }, flow: { kind: 'date', year: 2026, month: 6, day: 15 } };

    test('八宅与玄空独立计算，跨立春和坐山候选按同一坐山对照', async () => {
      const result = await calculate('residential', input);
      const bazi = await calculate('bazhai', { question: '问题', person: input.person, house: { kind: 'measurement', reading: 'sit', degree: 22.5, northReference: 'true', uncertaintyDegrees: 1 } });
      const xuan = await calculate('xuankong', { question: '问题', construction: input.construction, orientation: input.orientation, flow: input.flow });
      assert.deepEqual(result.data.bazhai, bazi.data); assert.deepEqual(result.data.xuankong, xuan.data);
      assert.equal(result.data.houses.length, 2); assert.equal(result.data.xuankong.charts.length, 4); assert.equal(result.data.links.length, 8);
      for (const link of result.data.links) {
        const chart = result.data.xuankong.charts[link.xuanChartIndex];
        assert.equal(link.sitMountain, chart.sitMountain); assert.equal(link.yun, chart.period.yun); assert.equal(link.xuanFormation, chart.formation);
        const matching = result.data.bazhai.comparisons.find((row: any) => row.sitMountain === link.sitMountain && row.year === link.personYear && row.mingGua === link.mingGua);
        assert.ok(matching); assert.equal(link.directions.length, 8);
        for (const direction of link.directions) {
          const baziDirection = matching.directions.find((item: any) => item.direction === direction.direction);
          const palace = chart.palaces.find((item: any) => item.direction === direction.direction);
          assert.equal(direction.ming, baziDirection.ming); assert.equal(direction.house, baziDirection.house);
          assert.deepEqual([direction.yunStar, direction.shanStar, direction.xiangStar, direction.yearStar, direction.monthStar], [palace.period, palace.mountain, palace.water, palace.yearStar, palace.monthStar]);
        }
      }
      assert.match(result.prompt.text, /【合参要点】/);
      assert.match(result.prompt.text, /原始读数202\.5°，来源住宅朝向/);
      assert.equal((result.prompt.text.match(/【问题】/g) ?? []).length, 1);
    });

    test('缺失居住人或建造年份时仅计算有依据的层级，不静默忽略输入', async () => {
      const personOnly = await calculate('residential', { question: '问题', person: { kind: 'gua', mingGua: '坎' } });
      assert.ok(personOnly.data.bazhai); assert.equal(personOnly.data.xuankong, null);
      assert.match(personOnly.prompt.text, /未提供建造或起运年份/);
      const houseOnly = await calculate('residential', { question: '问题', orientation: { kind: 'mountain', sitMountain: '子' } });
      assert.equal(houseOnly.data.bazhai, null); assert.equal(houseOnly.data.xuankong, null);
      assert.equal(houseOnly.data.housePalaces[0].palaces.length, 8);
      assert.match(houseOnly.prompt.text, /未提供居住人命卦/);
      const houseWithYear = await calculate('residential', { question: '问题', orientation: { kind: 'mountain', sitMountain: '子' }, construction: { year: 2008 } });
      assert.equal(houseWithYear.data.bazhai, null); assert.equal(houseWithYear.data.xuankong.charts.length, 1);
      await assert.rejects(() => calculate('residential', { question: '问题', person: { kind: 'gua', mingGua: '坎' }, construction: { year: 2008 } }), /坐向/);
      await assert.rejects(() => calculate('residential', { question: '问题', orientation: { kind: 'mountain', sitMountain: '子' }, flow: { kind: 'year', year: 2026 } }), /建造年份/);
      await assert.rejects(() => calculate('residential', { question: '问题', orientation: { kind: 'degree', reading: 'sit', degree: 0, northReference: 'magnetic' } }));
    });

    test('统一结果支持追问校验，HTTP 与 MCP 内容一致', async () => {
      const env = { ASSETS: { fetch: async () => new Response('asset') }, ENABLED_METHODS: 'residential' };
      const send = (path: string, body: unknown) => worker.fetch(new Request(`https://local${path}`, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify(body) }), env);
      const response = await send('/api/calculate', { method: 'residential', input }); assert.equal(response.status, 200); const saved = await response.json();
      const mcp = await send('/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'residential', arguments: input } });
      assert.deepEqual((await mcp.json()).result.structuredContent.data, saved.data);
      assert.match((await reprompt({ method: 'residential', result: saved, question: '继续问' })).prompt.text, /继续问/);
      for (const change of [(d: any) => { d.links[0].mingHouseMatch = '伪造'; }, (d: any) => { d.xuankong.charts[0].plates.shan[0] = 99; }, (d: any) => { d.bazhai.persons[0].gua = '伪造'; }]) {
        const altered = structuredClone(saved); change(altered.data);
        assert.equal((await send('/api/prompt', { method: 'residential', result: altered, question: '追问' })).status, 400);
      }
    });
  });

  describe('xuankong api', () => {
    const input = { question: '住宅飞星如何？', construction: { year: 2008 }, orientation: { kind: 'mountain', sitMountain: '子' }, flow: { kind: 'date', year: 2026, month: 6, day: 15 } };

    test('下卦盘与流年流月叠宫进入结果', async () => {
      const result = await calculate('xuankong', input);
      const chart = result.data.charts[0];
      assert.equal(chart.castleGate.candidates.length, 2);
      assert.match(result.prompt.text, /实际可用性须结合/);
      assert.equal(chart.palaces.length, 9);
      assert.ok(chart.palaces.every((p: any) => typeof p.dayStar === 'number'));
      assert.equal(result.data.flow.hour, null);
      assert.match(result.prompt.text, /八运|8运/);
      assert.match(result.prompt.text, /住宅飞星如何/);
      assert.match(result.prompt.text, /流日/);

      const withHour = await calculate('xuankong', { ...input, flow: { ...input.flow, hour: 10 } });
      assert.ok(withHour.data.flow.hour);
      assert.ok(withHour.data.charts[0].palaces.every((p: any) => typeof p.hourStar === 'number'));
      assert.match(withHour.prompt.text, /流时（10时）/);
      const followed = await reprompt({ method: 'xuankong', result: JSON.parse(JSON.stringify(withHour)), question: '流时怎么看？' });
      assert.match(followed.prompt.text, /流时/);
    });

    test('交运年与测量跨界保留所有候选，具体日期核定运期', async () => {
      const boundary = { question: '问题', construction: { year: 2024 }, orientation: { kind: 'degree', reading: 'sit', degree: 22.5, northReference: 'true', uncertaintyDegrees: 1 } };
      const result = await calculate('xuankong', boundary);
      assert.equal(result.data.periodBoundary, '交界双候选'); assert.equal(result.data.charts.length, 4);
      assert.deepEqual([...new Set(result.data.charts.map((x: any) => x.period.yun))], [8, 9]);
      assert.deepEqual([...new Set(result.data.charts.map((x: any) => x.sitMountain))], ['癸', '丑']);
      for (const [day, expected] of [[3, [8]], [4, [8, 9]], [5, [9]]] as const) {
        const value = await calculate('xuankong', { ...boundary, construction: { year: 2024, month: 2, day } });
        assert.deepEqual([...new Set(value.data.charts.map((x: any) => x.period.yun))], expected);
      }
      const facing = await calculate('xuankong', { ...boundary, construction: { year: 2008 }, orientation: { kind: 'degree', reading: 'facing', degree: 180, northReference: 'true' } });
      assert.equal(facing.data.charts[0].sitMountain, '子');
    });

    test('替卦须确认兼向且误差完整位于外侧三度', async () => {
      const base = { question: '问题', construction: { year: 2008 }, orientation: { kind: 'degree', reading: 'sit', degree: 5.5, northReference: 'true', uncertaintyDegrees: 0.2 }, mode: '替卦', confirmJianXiang: true };
      const result = await calculate('xuankong', base);
      assert.equal(result.data.charts[0].replacementApplied, true);
      for (const invalid of [
        { ...base, confirmJianXiang: undefined },
        { ...base, orientation: { ...base.orientation, degree: 4.5 } },
        { ...base, orientation: { ...base.orientation, degree: 7.4, uncertaintyDegrees: 0.2 } },
        { ...base, orientation: { ...base.orientation, northReference: 'unspecified' } },
        { ...base, mode: '下卦' },
      ]) await assert.rejects(() => calculate('xuankong', invalid));
    });

    test('保存追问重算核对所有候选，HTTP 与 MCP 保持一致', async () => {
      const env = { ASSETS: { fetch: async () => new Response('asset') }, ENABLED_METHODS: 'xuankong' };
      const send = (path: string, body: unknown) => worker.fetch(new Request(`https://local${path}`, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify(body) }), env);
      const http = await send('/api/calculate', { method: 'xuankong', input }); assert.equal(http.status, 200); const saved = await http.json();
      const mcp = await send('/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'xuankong', arguments: input } });
      assert.deepEqual((await mcp.json()).result.structuredContent.data, saved.data);
      assert.equal((await send('/api/prompt', { method: 'xuankong', result: saved, question: '追问' })).status, 200);
      const alteredGate = structuredClone(saved); alteredGate.data.charts[0].castleGate.candidates[0].arrivalStar = 99;
      assert.equal((await send('/api/prompt', { method: 'xuankong', result: alteredGate, question: '追问' })).status, 400);
      saved.data.charts[0].plates.shan[0] = 99;
      assert.equal((await send('/api/prompt', { method: 'xuankong', result: saved, question: '追问' })).status, 400);
    });
  });
});

describe("maya and chart protocol parity", () => {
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
});
