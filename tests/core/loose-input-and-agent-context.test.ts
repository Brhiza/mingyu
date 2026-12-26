import assert from 'node:assert/strict';
import { test, describe } from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { calculate, reprompt } from '../../src/core';
import { createServer } from '../../src/mcp';
import { createThinkTagSplitter, streamChat, type AgentApiMessage } from '../../src/ai';
import { normalizeAgentToolInput } from '../../src/core/tool-input-normalizer';
import { compressApiHistoryToolOutputs } from '../../src/web/web-agent';
import { createHash } from 'node:crypto';
import * as school from '../../src/systems/school-algorithms';
import * as digest from '../../src/systems/situation-digest';
import { buildDailyHoursTimeline } from '../../src/systems/fortune/timeline';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { staticDataAssets, staticDataSpecs } from '../../scripts/static-data-version.mjs';
import { getPromptCatalog } from '../../src/catalog';
import { toCompactResult, unpackRepromptToken } from '../../src/core/compact';
import { DomainError } from '../../src/core/domain-error';
import { executeCalculate } from '../../src/core/service';
import { astrolabeIndependentInput, qimenLifetimeInput, type Method } from '../../src/schemas/index';
import { parseSnapshotTime } from '../../src/prompt/reprompt/snapshot-verifier';
import { browserStaticDataset, parseStaticDataset, validateStaticDataset, type StaticDatasetLoader } from '../../src/data/loaders/static-data';
import { birthTimezoneMinutes } from '../../src/systems/birth-time';
import { measureSitDirection } from '../../src/systems/compass';
import { shichenFacts } from '../../src/systems/shichen-facts';
import { normalizeFixedOffsetMinutes as timezoneOffsetMinutes } from '../../src/systems/shared/resolved-instant';

describe("loose input and agent context", () => {
  test('G1 宽松入参归一化：自然日期串、中文性别与东方/星占结构自动互转并通过 calculate', async () => {
    // 1. 八字：传自然日期字符串 + 中文性别 + 规范 prompt.includeClassics
    const baziNorm = normalizeAgentToolInput('bazi', {
      question: '今年事业如何？',
      birth: '1992-05-12 10:30',
      gender: '男',
      prompt: { includeClassics: false },
    });
    const baziRes = await calculate('bazi', baziNorm);
    assert.equal(baziRes.method, 'bazi');
    assert.ok(baziRes.prompt.text.includes('今年事业如何？'));

    // 2. 七政四余：模型误传 clock 对象 + 未传 flow 时不静默吞掉 gender，交给严格校验拒绝
    const qzNorm = normalizeAgentToolInput('qizheng', {
      question: '看看本命格局',
      birth: { year: 1995, month: 8, day: 20, clock: { kind: 'exact', hour: 14, minute: 15, second: 0 } },
    });
    const qzRes = await calculate('qizheng', qzNorm);
    assert.equal(qzRes.method, 'qizheng');
    assert.ok(qzRes.prompt.text.includes('看看本命格局'));
    const mayaNorm = normalizeAgentToolInput('maya', {
      question: '玛雅保留秒数',
      person1: '1990-05-15 10:30:45',
      person2: '1992-06-01 08:15',
    });
    assert.equal((mayaNorm.person1 as Record<string, unknown>).second, 45);
    assert.equal((mayaNorm.person2 as Record<string, unknown>).second, undefined);

    // 3. 八字合盘：模型误用紫微嵌套风格 + 中文关系名
    const baziSynNorm = normalizeAgentToolInput('bazi-synastry', {
      question: '我们俩合不合财？',
      relationship: '合伙',
      person1: { name: '甲', gender: '乾造', birth: '1990-05-15 14:30' },
      person2: { name: '乙', gender: '坤造', birth: '1992-08-12 09:00' },
    });
    const baziSynRes = await calculate('bazi-synastry', baziSynNorm);
    assert.equal(baziSynRes.method, 'bazi-synastry');
    assert.ok(baziSynRes.prompt.text.includes('合不合财'));

    // 4. 紫微合盘：模型误用八字扁平风格
    const zwSynNorm = normalizeAgentToolInput('ziwei-synastry', {
      question: '看看感情契合度',
      relationship: '合婚',
      person1: { name: '甲', gender: '男', year: 1990, month: 5, day: 15, hour: 14, minute: 30 },
      person2: { name: '乙', gender: '女', year: 1992, month: 8, day: 12, hour: 9, minute: 0 },
    });
    const zwSynRes = await calculate('ziwei-synastry', zwSynNorm);
    assert.equal(zwSynRes.method, 'ziwei-synastry');
  });

  test('G1 MCP router 模式 calculate 工具原生兼容宽松入参', async () => {
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    const server = createServer(['bazi', 'astrolabe'], undefined, { mode: 'router' });
    const client = new Client({ name: 'wave1-test', version: '1.0.0' });
    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

    const res = await client.callTool({
      name: 'calculate',
      arguments: {
        method: 'bazi',
        input: {
          question: '看看流年财运',
          birth: '1993-03-18 08:20',
          gender: '女',
        },
      },
    });
    assert.equal(res.isError, undefined);
    const structured = res.structuredContent as { method?: string; prompt?: { text?: string } };
    assert.equal(structured.method, 'bazi');
    assert.ok(structured.prompt?.text?.includes('看看流年财运'));
    await Promise.all([client.close(), server.close()]);
  });

  test('L1 思考链状态机与 streamChat 支持跨分片 <think> 与 reasoning_content', async () => {
    let outText = '';
    let outReason = '';
    const splitter = createThinkTagSplitter(
      (t) => { outText += t; },
      (r) => { outReason += r; },
    );
    for (const part of ['<thi', 'nk>先看', '月令与格局</th', 'ink>最终结论：', '利求稳。']) {
      splitter.push(part);
    }
    splitter.end();
    assert.equal(outReason, '先看月令与格局');
    assert.equal(outText, '最终结论：利求稳。');

    // Mock SSE stream with reasoning_content + content
    const encoder = new TextEncoder();
    const sseBody = [
      'data: {"choices":[{"delta":{"reasoning_content":"第一步分析日主强弱。"}}]}\n\n',
      'data: {"choices":[{"delta":{"reasoning_content":"第二步核对流年。"}}]}\n\n',
      'data: {"choices":[{"delta":{"content":"核心结论：今年宜稳中求进。"},"finish_reason":"stop"}]}\n\n',
      'data: [DONE]\n\n',
    ].join('');
    const mockFetch = (async () =>
      new Response(
        new ReadableStream({
          start(controller) {
            controller.enqueue(encoder.encode(sseBody));
            controller.close();
          },
        }),
        { status: 200, headers: { 'content-type': 'text/event-stream' } },
      )) as unknown as typeof fetch;

    let streamedText = '';
    let streamedReasoning = '';
    const chatRes = await streamChat(
      { baseUrl: 'https://mock.local/v1', model: 'deepseek-reasoner' },
      [{ role: 'user', content: '测试' }],
      (t) => { streamedText += t; },
      undefined,
      mockFetch,
      (r) => { streamedReasoning += r; },
    );
    assert.equal(streamedReasoning, '第一步分析日主强弱。第二步核对流年。');
    assert.equal(streamedText, '核心结论：今年宜稳中求进。');
    assert.equal(chatRes.reasoning, '第一步分析日主强弱。第二步核对流年。');
    assert.equal(chatRes.content, '核心结论：今年宜稳中求进。');
  });

  test('G4 上下文滑动窗口折叠早期工具正文并保留 repromptToken', () => {
    const bigPrompt = '【八字命盘】\n' + '详细盘面事实数据。'.repeat(120);
    const history: AgentApiMessage[] = [
      { role: 'user', content: '第1问' },
      {
        role: 'tool',
        tool_call_id: 'c1',
        name: 'calculate',
        content: JSON.stringify({
          method: 'bazi',
          label: '八字',
          summary: { title: '八字排盘' },
          promptText: bigPrompt,
          repromptToken: 'tok_1',
        }),
      },
      { role: 'assistant', content: '第1答' },
      {
        role: 'tool',
        tool_call_id: 'c2',
        name: 'calculate',
        content: JSON.stringify({
          method: 'liuyao',
          label: '六爻',
          summary: { title: '六爻起卦' },
          promptText: bigPrompt,
          repromptToken: 'tok_2',
        }),
      },
      { role: 'assistant', content: '第2答' },
      {
        role: 'tool',
        tool_call_id: 'c3',
        name: 'calculate',
        content: JSON.stringify({
          method: 'qimen',
          label: '奇门',
          summary: { title: '奇门起局' },
          promptText: bigPrompt,
          repromptToken: 'tok_3',
        }),
      },
    ];

    const compressed = compressApiHistoryToolOutputs(history, 2);
    const firstTool = JSON.parse((compressed[1] as { content: string }).content) as Record<string, unknown>;
    const secondTool = JSON.parse((compressed[3] as { content: string }).content) as Record<string, unknown>;
    const thirdTool = JSON.parse((compressed[5] as { content: string }).content) as Record<string, unknown>;

    // 最早的 tool 被折叠，不保留大段 promptText，但保留 repromptToken 和 summary
    assert.equal(firstTool.promptText, undefined);
    assert.equal(firstTool.repromptToken, 'tok_1');
    assert.ok(typeof firstTool.compressedHistoryNote === 'string');
    // 最近 2 条 tool 保持完整 promptText
    assert.equal(secondTool.promptText, bigPrompt);
    assert.equal(thirdTool.promptText, bigPrompt);
  });

  const sha256 = (text: string) => createHash('sha256').update(text).digest('hex');

  test('流派算法与态势摘要门面对空输入和非法方法安全降级', () => {
    assert.equal(school.formatSchoolAlgorithmSection([]), '');
    assert.deepEqual(digest.buildMethodSituationDigest('toString', {}), []);
    assert.deepEqual(digest.buildMethodSituationDigest('fortune', null), []);
  });

  const currentTime = '2026-06-15T04:00:00Z';
  const daily = {
    currentTime,
    question: '问题',
    scope: 'daily',
    target: { year: 2026, month: 11, day: 19 },
    birth: { year: 1990, month: 5, day: 15, clock: { kind: 'exact', hour: 14, minute: 30, second: 0 }, timezone: 8 },
    gender: 'female',
    caseName: '示例',
    location: { latitude: 39.9, longitude: 116.4 },
  } as const;
  const yearly = { ...daily, scope: 'yearly', target: { year: 2026 } } as const;
  const secondBirth = { year: 1995, month: 9, day: 12, clock: { kind: 'exact', hour: 16, minute: 30, second: 0 }, timezone: 8 } as const;
  const thirdBirth = { year: 1992, month: 8, day: 12, clock: { kind: 'unknown' }, timezone: 8 } as const;

  const fortuneCases = [
    { input: daily, score: 76, dimensions: [79, 67, 87, 65, 83], timeline: { hours: 13 } },
    { input: yearly, score: 77, dimensions: [80, 88, 73, 65, 80], timeline: { months: 12 } },
    {
      input: { ...yearly, birth: secondBirth, target: { year: 2024 }, gender: 'male', prompt: { detailMode: 'full', topic: 'career' } },
      score: 56, dimensions: [66, 61, 62, 52, 44], timeline: { months: 12 }, focus: '事业工作',
    },
    {
      input: { ...daily, birth: secondBirth, scope: 'monthly', target: { year: 2024, month: 2 }, prompt: { detailMode: 'full', topic: 'wealth' } },
      score: 72, dimensions: [81, 62, 63, 70, 83], timeline: { solarTerms: 2, days: 29 }, focus: '财富资源',
    },
    {
      input: { ...daily, birth: thirdBirth, scope: 'monthly', target: { year: 2026, month: 1 }, gender: 'male' },
      score: 68, dimensions: [67, 74, 79, 58, 59], timeline: { solarTerms: 2, days: 31 },
    },
    {
      input: { currentTime, scope: 'yearly', target: { year: 2026 }, question: '全年节奏如何？' },
      score: 87, dimensions: [95, 94, 87, 74, 92], timeline: { months: 12 },
    },
  ] as const;

  for (const fixture of fortuneCases) {
    const { input, score, dimensions, timeline } = fixture;
    const personal = 'birth' in input;
    const subject = personal ? input.birth.clock.kind === 'unknown' ? '未知时辰' : '个人' : '通用';
    test(`运势评分与时间线 · ${subject} ${input.target.year} ${input.scope}`, async () => {
      const { data, summary, prompt } = await calculate('fortune', input);
      assert.equal(data.mode, personal ? 'personalized' : 'general');
      assert.equal(data.overview.overallScore, score);
      assert.deepEqual(data.overview.dimensions.map((d) => d.score), dimensions);
      assert.deepEqual(Object.fromEntries(Object.entries(data.timeline).map(([key, rows]) => [key, rows.length])), timeline);
      if ('months' in timeline) {
        const pillars = input.target.year === 2024 ? '丙寅丁卯戊辰己巳庚午辛未壬申癸酉甲戌乙亥丙子丁丑' : '庚寅辛卯壬辰癸巳甲午乙未丙申丁酉戊戌己亥庚子辛丑';
        assert.equal(data.timeline.months!.map((m) => m.monthGanZhi).join(''), pillars);
        if (input.target.year === 2026) {
          const expected = personal ? [78,74,68,69,80,80,63,64,71,73,65,74] : [80,75,72,77,87,83,67,62,74,65,68,78];
          for (const [i, month] of data.timeline.months!.entries()) {
            const weighted = month.segments.reduce((sum,s) => sum + (s.endTimestamp-s.startTimestamp)*s.score,0);
            assert.equal(Math.round(weighted/(month.endTimestamp-month.startTimestamp)),expected[i]);
            assert.equal(month.score,expected[i]);
          }
          const factor = data.overview.scoreFactors.find(f=>f.label.includes(personal?'旺 3 月 · 谨 0 月':'旺月较多（4 个月）'));
          assert.equal(factor?.impact,personal?1.5:2);
        }
      }
      assert.ok(summary.tags.includes(personal ? '案例：示例' : '通用运势'));
      assert.equal(summary.lines[0], data.overview.headline);
      assert.ok(prompt.text.includes(summary.lines[0]));
      assert.ok(prompt.text.includes(`关注主题：${'focus' in fixture ? fixture.focus : '综合运势'}`));
    });
  }

  test('修改年运历法后，并发重算仍返回各自独立的原始历法', async () => {
    const calendar = async () => (await calculate('fortune', yearly)).data.calendar;
    const first = await calendar();
    const expected = structuredClone(first);
    first.ganzhi.year = '改写';
    first.recommends.push('改写');
    first.gods[0].name = '改写';
    const [left, right] = await Promise.all([calendar(), calendar()]);
    assert.deepEqual(left, expected);
    assert.deepEqual(right, expected);
    assert.notStrictEqual(left.gods[0], right.gods[0]);
  });

  const digestCases = [
    ['bazi', { birth: daily.birth, gender: 'male' }, 4, 'a249256afae958e9bb5d849b37a0b0746ce7a515b98599f88472055904aaa356'],
    ['ziwei', { birth: daily.birth, gender: 'male' }, 2, '37ca4b3265ea3a1198a8efe555cd69c0a6543337e5970132ae9c4ab68a73e1e2'],
    ['qimen', { divinationTime: currentTime }, 2, '21d0026ab5acffe57abc26894e2fe3965d6b367d26037979e7bc3195c5f0b2fe'],
    ['liuyao', { liuyao: { method: 'manual', yaos: [7, 8, 9, 7, 8, 6] } }, 4, '96507e21f6242324bccb1ec733bcf68087e10bd3c0dac838c6578e66833e5acb'],
    ['liuren', { divinationTime: currentTime }, 3, '9e82ad33f695703a08ea567a213111325196b58424abdcabc30396f34fbf9210'],
    // 风雷益变风泽中孚，主用比和、两互皆被体克、变用克体，计助体 1、克泄 1、体克 2。
    ['meihua', { meihua: { method: 'time' } }, 3, '604e6fa8192a0749bdbc15f254eaf3cbbfa13734a629e226b8a0d7420220043b'],
  ] as const;

  for (const [method, input, length, expected] of digestCases) {
    test(`局势要点黄金样例 · ${method}`, async () => {
      const question = '近期工作合作能否顺利推进？';
      const { data } = await calculate(method, { ...input, currentTime, question });
      const lines = digest.buildMethodSituationDigest(method, data, question);
      if (method === 'liuyao') {
        // 庚申日属甲寅旬，旬空子丑。午月三爻亥水囚而不空，二爻丑土空另列。
        assert.equal(data.ganzhi.day, '庚申');
        assert.deepEqual(data.voidBranches, ['子', '丑']);
        assert.equal(data.yaosDetail[1].isVoid, true);
        const third = data.yaosDetail[2];
        assert.deepEqual([third.najiaDizhi, third.seasonState, third.isVoid], ['亥', '囚', false]);
        assert.equal(lines[2], '制衡要点：应生世；第3爻兄弟化回头克·化墓(失令)；第6爻官鬼化回头生。');
        assert.match(lines[3], /事业用神\(第2爻丑\)（本爻空亡/u);
      }
      assert.equal(lines.length, length);
      assert.equal(sha256(JSON.stringify(lines)), expected);
    });
  }
});

describe("protocol normalization and static data", () => {
  const question = '如何核对这些资料？';
  const currentTime = '2026-06-15T04:00:00.125Z';
  const later = '2026-06-16T04:00:00.125Z';

  test('整分钟时差按同一容差归整，即时盘保留 245 分钟及秒数', async () => {
    const timezone = 245 / 60;
    assert.equal(timezoneOffsetMinutes(timezone), 245);
    assert.equal(birthTimezoneMinutes(-timezone), -245);
    assert.equal(timezoneOffsetMinutes((245 + 5e-7) / 60), 245);
    assert.throws(() => timezoneOffsetMinutes((245 + 2e-6) / 60), /整分钟/);
    assert.throws(() => timezoneOffsetMinutes(Infinity), /UTC-12/);
    const result = await calculate('instant', { question, type: 'astrolabe', at: '2025-01-01T00:00:01Z',
      observer: { timezone, longitude: 60, latitude: 35 } });
    assert.equal(result.data.basis.timezone, timezone);
    assert.equal(result.data.basis.localDateTime, '2025-01-01T04:05:01');
    assert.match((await reprompt({ method: 'instant', result, question })).prompt.text, /2025-01-01 04:05:01/);
  });

  test('早晚子时、五不遇、日破、黄黑道与纳音均以有效日柱为依据', async () => {
    const { data } = await calculate('almanac', { question, topic: 'move', startDate: '2024-01-06', endDate: '2024-01-06' });
    const day = data.days[0], late = shichenFacts(day.ganzhi.day, 23), early = shichenFacts(day.ganzhi.day, 0);
    assert.equal(day.ganzhi.day, '己巳');
    assert.deepEqual([late.effectiveDayGanZhi, late.ganzhi, late.twelveStar, late.huangdao, late.wuBuYu, late.dayBreak],
      ['庚午', '丙子', '金匮', true, true, true]);
    assert.equal(early.effectiveDayGanZhi, '己巳');
    assert.equal(early.wuBuYu, false);
    assert.deepEqual(late.nayin, { dayElement: '土', hourElement: '水', relation: '日克时' });
    assert.deepEqual(day.hours.at(-1)?.nayin, late.nayin);
    assert.deepEqual(day.hours.at(-1)?.hourCautions, ['日破时', '五不遇时']);
    const fortune = buildDailyHoursTimeline(2024, 1, 6);
    assert.deepEqual(fortune.map(({ ganzhi, twelveStar }) => [ganzhi, twelveStar]), day.hours.map(({ ganzhi, twelveStar }) => [ganzhi, twelveStar]));
    assert.equal(fortune.at(-1)?.rating, '慎');
    assert.equal(fortune.at(-1)?.score, 48);
    assert.match(fortune.at(-1)!.note, /五不遇时/);
  });

  test('罗盘标出中心读数，每个坐山和交界运期都有对应盘与建议', async () => {
    const orientation = { kind: 'degree', reading: 'sit', degree: 8, uncertaintyDegrees: 1, northReference: 'true' } as const;
    const { candidates } = measureSitDirection(orientation);
    assert.deepEqual(candidates.map(({ sitMountain, isCenterReading }) => [sitMountain, isCenterReading]), [['子', false], ['癸', true]]);
    const result = await calculate('residential', { question, orientation, construction: { year: 2024 }, person: { kind: 'gua', mingGua: '坎' } });
    assert.deepEqual(result.data.xuankong?.charts.map((chart) => [chart.period.yun, chart.sitMountain, chart.isCenterReading]),
      [[8, '子', false], [8, '癸', true], [9, '子', false], [9, '癸', true]]);
    for (const period of [8, 9]) {
      assert.ok(result.data.advice.some((line) => new RegExp(`先看宅运：.*${period}运.*坐癸向丁.*中心读数盘`).test(line)));
      assert.ok(result.data.advice.some((line) => new RegExp(`先看宅运：.*${period}运.*坐子向午.*误差范围候选盘`).test(line)));
    }
    assert.match(result.prompt.text, /癸山丁向[^\n]*中心读数盘/);
    assert.doesNotMatch(result.prompt.text, /(?:子山午向|坐子向午)[^\n；]*中心读数盘/);
    const small = { ...orientation, degree: 4.4, uncertaintyDegrees: 0.2 };
    const cases = [
      [small, /超过 4\.5°/],
      [{ ...small, degree: 5.8 }, /至少 6°/],
    ] as const;
    for (const [orientation, warning] of cases) {
      const source = { question, construction: { year: 2025 }, orientation };
      const [xuan, house] = await Promise.all([calculate('xuankong', source), calculate('residential', source)]);
      assert.deepEqual(house.data.measurement, xuan.data.measurement);
      assert.match(xuan.prompt.text, warning);
      assert.match(house.prompt.text, warning);
    }
    assert.equal(measureSitDirection({ degree: 4.4, uncertaintyDegrees: 0.1 }).jianXiang.extendsBeyondLowerPlate, false);
    const noConstruction = await calculate('residential', { question, orientation: small });
    assert.match(noConstruction.prompt.text, /超过 4\.5°/);
    assert.equal(measureSitDirection({ degree: 5, uncertaintyDegrees: 0.5 }).jianXiang.whollyWithinSubstituteBand, false);
  });

  test('四离四绝用于自定义事项的初筛与综合分级，依据为实际节气', async () => {
    for (const [date, god, basis] of [['2025-06-20', '四离', '夏至前一日'], ['2025-11-06', '四绝', '立冬前一日']]) {
      const { data } = await calculate('almanac', { question, topic: 'custom', customKeyword: '出行', startDate: date, endDate: date });
      const day = data.days[0];
      assert.deepEqual(day.match.support, ['出行']);
      assert.equal(day.screening.status, '有明确限制');
      assert.ok(day.screening.reasons.some((reason) => reason.source === '四离四绝' && reason.text.includes(basis)));
      assert.deepEqual(day.taboos.find((entry) => entry.name === god), { name: god, basis, appliesTo: '全部事项', source: '四离四绝', strength: '明确限制' });
      assert.equal(data.recommendations.ranked[0].tier, '慎用');
      assert.ok(data.recommendations.ranked[0].majorTabooGods.includes(god));
    }
  });

  test('选定日期贯穿择日提示词，完整页与请求下一页的游标仍保留', async () => {
    const input = { question, topic: 'move', startDate: '2024-01-01', endDate: '2024-01-15', page: { offset: 2, limit: 5 } };
    const prompt = { dates: ['2024-01-05'], schools: ['xiejibianfang', 'tongshu'], includeClassics: true };
    const saved = await calculate('almanac', { ...input, prompt });
    assert.equal(saved.data.days.length, 5);
    assert.equal(saved.data.recommendations.ranked.length, 5);
    assert.equal(saved.data.page?.nextOffset, 7);
    for (const text of [saved.prompt.text, (await reprompt({ method: 'almanac', result: saved, question, prompt })).prompt.text]) {
      assert.match(text, /2024-01-05/);
      assert.doesNotMatch(text, /2024-01-0[3467]/);
      assert.match(text, /page.offset=7/);
      assert.match(text, /范围共 1 天/);
    }
    await assert.rejects(reprompt({ method: 'almanac', result: saved, question, prompt: { dates: ['2024-01-08'] } }), /当前结果页/);
  });

  test('发与髮按实际字形核算，等笔画的發可以作为发的附带写法', async () => {
    for (const [glyph, strokes] of [['髮', 15], ['发', 12]] as const) {
      const { data } = await calculate('chinese-naming', { question, surname: '王', givenNameLength: 1, generationCharacter: glyph,
        preferredCharacters: '髮发發', limit: 2 });
      const candidate = data.candidates[0];
      const exact = await calculate('chinese-name', { question, fullName: '王' + glyph });
      assert.equal(candidate.fullName, '王' + glyph);
      assert.equal(candidate.analysis.chars[1].kangxiStrokes, strokes);
      assert.deepEqual(candidate.analysis.rawGrids, { tian: 5, ren: 4 + strokes, di: strokes + 1, wai: 2, zong: 4 + strokes });
      assert.deepEqual(candidate.analysis.gridDerivations, exact.data.analysis.gridDerivations);
      assert.deepEqual(candidate.alternateSpellings ?? [], glyph === '发' ? ['王發'] : []);
    }
    const { data } = await calculate('chinese-naming', { question, surname: '王', givenNameLength: 1, preferredCharacters: '髮发' });
    assert.ok(data.selectedCharacters.includes('髮') && data.selectedCharacters.includes('发'));
  });

  test('并发周易查询、十翼与追问按加载器隔离，且同一数据集复用加载', { timeout: 5000 }, async () => {
    const releases: Array<() => void> = [];
    const loadingCalls: string[] = [];
    const allStarted = Promise.withResolvers<void>();
    function loader(edition: string): StaticDatasetLoader {
      return async (name) => {
        loadingCalls.push(edition + name);
        await new Promise<void>((resolve) => {
          releases.push(resolve);
          if (releases.length === 4) allStarted.resolve();
        });
        if (name === 'zhouyi-texts') return [{ id: 1, name: '乾', shortName: '乾', guaCi: edition + '卦辞', yaos: [], sourceRevision: edition === '甲' ? 1 : 2 }];
        return [{ id: 'test-wing', wing: '文言传', chapter: '乾文言', title: '乾文言', text: edition + '十翼' }];
      };
    }
    const contexts = ['甲', '乙'].map((edition) => ({ staticDataset: loader(edition) }));
    const pending = contexts.map((context) => [
      calculate('zhouyi', { question, query: { kind: 'hexagram', id: 1 } }, context),
      calculate('zhouyi', { question, query: { kind: 'hexagram', name: '乾' } }, context),
      calculate('zhouyi', { question, query: { kind: 'wings', wing: '文言' } }, context),
    ]);
    await allStarted.promise;
    releases.forEach((release) => release());
    const [a, b] = await Promise.all(pending.map((group) => Promise.all(group)));
    assert.deepEqual([...loadingCalls].sort(), ['乙zhouyi-texts', '乙zhouyi-wings', '甲zhouyi-texts', '甲zhouyi-wings'].sort());
    for (const [index, [byId, byName, wings]] of [a, b].entries()) {
      const edition = index === 0 ? '甲' : '乙';
      assert.match(byId.prompt.text, new RegExp(edition + '卦辞'));
      assert.match(byName.prompt.text, new RegExp(edition + '卦辞'));
      assert.match(wings.prompt.text, new RegExp(edition + '十翼'));
      assert.match((await reprompt({ method: 'zhouyi', result: byId, question }, contexts[index])).prompt.text, new RegExp(edition + '卦辞'));
    }
    await assert.rejects(reprompt({ method: 'zhouyi', result: a[0], question }, contexts[1]), /不一致/);
  });

  test('精简响应按查询与候选比较投影游标，目录列出十翼模式', async () => {
    const { zhouyi } = getPromptCatalog(['zhouyi']);
    assert.ok('modes' in zhouyi);
    assert.deepEqual(zhouyi.modes, ['hexagram', 'search', 'wings']);
    for (const result of [
      await calculate('zhouyi', { question, query: { kind: 'search', text: '利', limit: 1 } }),
      await calculate('zhouyi', { question, query: { kind: 'wings', wing: '系辞', limit: 1 } }),
      await calculate('character-query', { question, query: { kind: 'search', pinyin: 'an', limit: 1 } }),
    ]) {
      const compact = await toCompactResult(result);
      assert.equal(compact.pagination?.page?.nextOffset, 1);
      assert.ok('total' in result.data.result && 'items' in result.data.result);
      assert.equal(compact.pagination?.page?.total, result.data.result.total);
      assert.equal('items' in compact.pagination!.page!, false);
      assert.deepEqual((await unpackRepromptToken(compact.repromptToken)).data, JSON.parse(JSON.stringify(result.data)));
    }
    const person = (gender: 'male' | 'female', index: number) => ({
      gender, birth: { year: 1990, month: 5, day: 15, clock: { kind: 'shichen', index }, timezone: 8, timeStandard: 'true-solar', longitude: 87.6 },
    });
    const synastry = await calculate('ziwei-synastry', { question, person1: person('female', 7), person2: person('male', 5), comparisonPage: { limit: 1 } });
    const comparison = synastry.data.comparison!;
    const compact = await toCompactResult(synastry, 1_000_000);
    assert.equal(comparison.page.nextOffset, 1);
    assert.deepEqual(compact.pagination?.comparison, { ...comparison.page, total: comparison.variableTotal });
    const last = await calculate('zhouyi', { question, query: { kind: 'wings', wing: '文言', chapter: '乾文言', limit: 1 } });
    assert.equal((await toCompactResult(last)).pagination?.page?.nextOffset, null);
  });

  test('三个占法分别核验外层原计算时间与盘内占时，追问参考时间可独立变化', async () => {
    const divinationTime = '2025-01-01T12:01:02+08:00';
    assert.throws(() => parseSnapshotTime('2025-01-01T00:00:00', '无效时刻'), /无效时刻/);
    assert.throws(() => parseSnapshotTime('2025-02-29T00:00:00Z', '无效时刻'), /无效时刻/);
    for (const method of ['ssgw', 'sanshan-shengbei', 'ziwei-cards'] as const) {
      for (const anchor of [undefined, divinationTime]) {
        const saved = await calculate(method, { question, currentTime, divinationTime: anchor });
        const payload = { method, question, currentTime: later };
        const response = await reprompt({ ...payload, result: saved });
        assert.equal(response.currentTime, later);
        const expectedAnchor = anchor ?? currentTime;
        assert.equal(saved.data.timestamp, Date.parse(expectedAnchor));
        assert.equal(saved.data.timeBasis.currentTime, new Date(currentTime).toISOString());
        assert.equal(saved.data.timeBasis.divinationTime, expectedAnchor);
        if (method === 'ssgw') {
          assert.doesNotMatch(response.prompt.text, /【时间】/);
          assert.match(response.prompt.text, /【签面】/);
        } else {
          assert.match(response.prompt.text, /2025-01-01[T ](?:04:01:02|12:01:02)|2026-06-15[T ](?:04:00:00|12:00:00)/, method);
        }
        const sameInstant = { ...saved, currentTime: '2026-06-15T12:00:00.125+08:00' };
        await reprompt({ ...payload, result: sameInstant });
        await assert.rejects(reprompt({ ...payload, result: { ...saved, currentTime: later } }), /原计算时间资料不一致/);
        const tampered = structuredClone(saved);
        tampered.data.timeBasis.divinationTime = later;
        await assert.rejects(reprompt({ ...payload, result: tampered }), /原计算时间资料不一致/);
        const { timeBasis: _basis, ...stripped } = saved.data;
        await assert.rejects(reprompt({ ...payload, result: { ...saved, data: stripped } }), {code:'INPUT_VALIDATION_ERROR', path:'result.data.timeBasis'});
      }
    }
    const saved = await calculate('random-divination', { question, currentTime, methods: ['ssgw'] });
    await assert.rejects(reprompt({ method: 'random-divination', question, result: { ...saved, currentTime: later } }), /原计算时间/);
  });

  test('所有静态表校验必需字段，静态资源打包入口调用相同校验', async () => {
    const root = mkdtempSync(join(tmpdir(), 'mingyu-static-validation-'));
    try {
      for (const spec of staticDataSpecs) {
        const path = join(root, spec.relativePath);
        mkdirSync(dirname(path), { recursive: true });
        cpSync(spec.relativePath, path);
        const data = JSON.parse(readFileSync(path, 'utf8'));
        const name = spec.name;
        assert.doesNotThrow(() => validateStaticDataset(data, name));
        const invalid = structuredClone(data);
        switch (name) {
          case 'yilin': invalid.hexagrams[1] = invalid.hexagrams[0]; break;
          case 'zhuge-signs': delete invalid[0].interpretation; break;
          case 'zhuge-strokes': invalid[Object.keys(invalid)[0]] = 0; break;
          case 'zhuge-coins': invalid[1].symbol = invalid[0].symbol; break;
          case 'ssgw-data': invalid[0].details = {}; break;
          case 'bazi-climate-rules': delete invalid[0].months; break;
          case 'bazi-climate-details': delete invalid[Object.keys(invalid)[0]].description; break;
          case 'zhouyi-texts': invalid[1].name = invalid[0].name; break;
          case 'zhouyi-wings': delete invalid[0].text; break;
        }
        const message = new RegExp(`格式无效.*${name}`);
        await assert.rejects(parseStaticDataset(Response.json(invalid), name), message);
      }
      assert.equal(Object.keys(staticDataAssets(root).files).length, staticDataSpecs.length);
      const zhuge = JSON.parse(readFileSync(join(root, 'src/systems/zhuge-signs.json'), 'utf8'));
      [zhuge[0], zhuge[1]] = [zhuge[1], zhuge[0]];
      assert.throws(() => validateStaticDataset(zhuge, 'zhuge-signs'), /格式无效/);
      for (const [name, key] of [['zhuge-signs', 'number'], ['zhouyi-texts', 'id']] as const) {
        const spec = staticDataSpecs.find((spec) => spec.name === name)!;
        const path = join(root, spec.relativePath);
        const data = JSON.parse(readFileSync(path, 'utf8'));
        data[1][key] = data[0][key];
        writeFileSync(path, JSON.stringify(data));
        assert.throws(() => staticDataAssets(root), new RegExp(`格式无效.*${name}`));
        cpSync(spec.relativePath, path);
      }
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test('browserStaticDataset 遇到非 JSON 或损坏响应时触发一次 reload 重试', async (t) => {
    const validSsgw = JSON.parse(readFileSync('src/systems/ssgw-data.json', 'utf8'));
    const calls: Array<{ cache: RequestCache | undefined }> = [];
    t.mock.method(globalThis, 'fetch', async (_input: RequestInfo | URL, init?: RequestInit) => {
      calls.push({ cache: init?.cache });
      if (calls.length === 1) {
        return new Response('<html>SPA fallback</html>', { status: 200, headers: { 'content-type': 'text/html' } });
      }
      return Response.json(validSsgw);
    });
    const loaded = await browserStaticDataset('ssgw-data');
    assert.equal(Array.isArray(loaded), true);
    assert.equal(calls.length, 2);
    assert.equal(calls[0]?.cache, undefined);
    assert.equal(calls[1]?.cache, 'reload');
  });

  test('Schema 整秒/时区校验与 calculate/executeCalculate 非法输入边界一致', async () => {
    const subMsQimen = qimenLifetimeInput.safeParse({
      question: '边界核对',
      birth: { year: 2024, month: 2, day: 19, hour: 11, minute: 24, second: 48, timezone: 8 },
      birthRange: { start: '2024-02-19T03:24:48.0001Z', end: '2024-02-19T03:24:50Z' },
    });
    assert.equal(subMsQimen.success, false, 'qimenLifetimeInput.birthRange 应拒绝亚毫秒非零小数秒');

    const blankZoneAstro = astrolabeIndependentInput.safeParse({
      question: '边界核对',
      birth: { year: 2000, month: 5, day: 15, hour: 10, minute: 30, latitude: 39.9, longitude: 116.4, timeZoneId: '   ' },
    });
    assert.equal(blankZoneAstro.success, false, 'astroBirth.timeZoneId 应裁剪并拒绝纯空白字符串');

    await assert.rejects(
      calculate('unknown-method' as Method, {}),
      (err: unknown) => err instanceof DomainError && err.code === 'UNSUPPORTED_METHOD',
    );

    await assert.rejects(
      executeCalculate({ method: 'tarot', input: null as unknown as Record<string, unknown>, outputLanguage: 'en' }),
      (err: unknown) => !(err instanceof TypeError),
    );
  });

  test('normalizeAgentToolInput 归一化空格带偏移 ISO 与 currentTime，并防御原型属性与工具累积器重置', async () => {
    const { isPlainRecord } = await import('../../src/core/clock-parser');
    const { mergeDualPersonBirth } = await import('../../src/core/birth-shape-adapter');
    const { createToolCallAccumulator } = await import('../../src/lib/ai-completion-tools');

    const normalized = normalizeAgentToolInput('qimen', {
      question: '测试时间归一化',
      currentTime: '2026-06-15 12:00:00+08:00',
      divinationTime: '2026-06-15 04:00Z',
      referenceTime: '2026-06-15 12:00:00.5+08:00',
    });
    assert.equal(normalized.currentTime, '2026-06-15T12:00:00+08:00');
    assert.equal(normalized.divinationTime, '2026-06-15T04:00:00Z');
    assert.equal(normalized.referenceTime, '2026-06-15T12:00:00.5+08:00');
    assert.equal(normalizeAgentToolInput('qimen', { currentTime: '2026-06-15 12:00' }).currentTime, '2026-06-15 12:00');
    assert.equal(normalizeAgentToolInput('qimen', { divinationTime: '2026-06-15 12:00:00+0800' }).divinationTime, '2026-06-15T12:00:00+08:00');
    assert.equal(normalizeAgentToolInput('qimen', { divinationTime: '2026-06-15 12:00' }).divinationTime, '2026-06-15T12:00:00+08:00');

    assert.equal(isPlainRecord({}), true);
    assert.equal(isPlainRecord(Object.create(null)), true);
    assert.equal(isPlainRecord(new Date()), false);

    const poisonedClock = JSON.parse('{"kind":"exact","hour":10,"minute":0,"__proto__":{"polluted":true}}');
    const merged = mergeDualPersonBirth({ year: 1990, month: 5, day: 15, birth: { clock: poisonedClock }, clock: { kind: 'exact', hour: 10 } });
    assert.equal(({} as Record<string, unknown>).polluted, undefined);
    assert.equal(Object.hasOwn(merged, 'clock'), true);

    const acc = createToolCallAccumulator(true);
    assert.equal(acc.consume([{ index: 0, id: 'c1', type: 'function', function: { name: 'fn', arguments: 'x'.repeat(200_000) } }], false).changed, 1);
    acc.clear();
    assert.equal(acc.consume([{ index: 0, id: 'c2', type: 'function', function: { name: 'fn', arguments: 'y'.repeat(100_000) } }], false).changed, 1);
  });
});
