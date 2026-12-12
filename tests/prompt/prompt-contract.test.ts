import assert from 'node:assert/strict';
import { test, describe } from 'node:test';
import { calculate, reprompt } from '../../src/core';
import { methodIds, inputSchemas, methodEnglishLabels } from '../../src/schemas/index';
import { methodExamples } from '../../scripts/method-examples.mjs';
import worker from '../../src/worker';
import { z } from 'zod';
import { getPromptCatalog } from '../../src/catalog';
import { renderQizhengData } from '../../src/systems/qizheng';
import { qizhengFocus } from '../../src/systems/qizheng/prompt-focus';
import topics from '../../src/systems/qizheng/prompt-topics.json';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { generateApiDocsHtml, generateApiDocsMarkdown } from '../../scripts/generate-api-docs';
import { generateOpenApiDocument } from '../../scripts/generate-openapi';
import { createServer } from '../../src/mcp';
import { OUTPUT_LANGUAGE_HEADER, normalizeOutputLanguage } from '../../src/core/output-language';
import { normalizeAgentToolInput } from '../../src/core/tool-input-normalizer';
import { baziTopicIds, baziTopics, baziSchoolIds, baziSchools } from '../../src/systems/bazi/prompt-options';
import { buildFortuneEvidence } from '../../src/systems/bazi/fortune-evidence';
import { calculateBaziShensha, formatBaziShensha, formatBaziShenshaHits, partitionBaziShensha } from '../../src/systems/bazi/shensha';
import { buildPillarFacts } from '../../src/systems/bazi/pillars';
import { buildBaziPromptMeta } from '../../src/systems/bazi';
import { formatCorroborationSection } from '../../src/systems/bazi-ziwei-corroboration-format';

describe("prompt contract", () => {
  test('范围盘面直接保留各分支的证据，保存追问无需重复的顶层副本', async () => {
    const currentTime = '2025-01-01T00:00:00Z';
    const range = { start: '2024-02-19T03:00:00Z', end: '2024-02-19T05:00:00Z' };
    const cases = [
      ['qimen', { qimen: { scope: 'hour' } }, 'data', 'evidenceAnalysis'],
      ['liuyao', { liuyao: { method: 'manual', yaos: [6, 7, 8, 9, 7, 8] } }, 'data', 'evidenceAnalysis'],
      ['liuren', {}, 'data', 'evidenceAnalysis'],
      ['jinkoujue', { jinkoujue: { method: 'branch', branch: '午' } }, 'data', 'evidenceAnalysis'],
      ['taiyi', { taiyi: { scope: 'hour' } }, 'chart', 'evidenceAnalysis'],
      ['huangji-jingshi', { huangji: { mode: 'datetime' } }, 'chart', 'calculationChain'],
    ] as const;
    for (const [method, settings, container, field] of cases) {
      const saved = JSON.parse(JSON.stringify(await calculate(method, { question: '原问题', currentTime, range, ...settings })));
      assert.ok(saved.data.branches.length > 0, method);
      for (const branch of saved.data.branches) assert.ok(branch[container][field], `${method}: ${field}`);
      const follow = await reprompt({ method, result: saved, currentTime, question: '原问题' });
      assert.equal(follow.prompt.text, saved.prompt.text, method);
    }
  });

  test('HTTP 与 MCP 的文本和结构化返回均可复用原牌面追问', async () => {
    const env = { ASSETS: { fetch: async () => new Response('asset') }, ENABLED_METHODS: 'tarot' };
    const send = (path: string, body: unknown) => worker.fetch(new Request(`https://local${path}`, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify(body) }), env);
    const input = { question: '原问题', currentTime: '2025-01-01T00:00:00Z', tarot: { spread: 'single', manualCards: [{ id: 1, reversed: false }] } };
    const http = await send('/api/calculate', { method: 'tarot', input }); assert.equal(http.status, 200); const a: any = await http.json();
    const mcp = await send('/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'tarot', arguments: input } });
    const body: any = await mcp.json(), b = body.result.structuredContent;
    assert.deepEqual(a, b); assert.deepEqual(JSON.parse(body.result.content[0].text), b);
    assert.deepEqual(Object.keys(a.prompt), ['text']);
    const follow = await send('/api/prompt', { method: 'tarot', result: a, question: '继续' });
    assert.equal(follow.status, 200); assert.match((await follow.json() as any).prompt.text, /愚者/);
  });

  test('子主题目录与 Schema 对齐，代表性命理和占卜可以沿用子主题追问', async () => {
    const catalog = getPromptCatalog(methodIds) as Record<string, { subtopics?: Record<string, Array<{ id: string; label: string }>> }>;
    for (const method of methodIds) {
      const fields = (z.toJSONSchema(inputSchemas[method]) as any).properties?.prompt?.properties;
      if (!fields?.subtopicId) continue;
      const groups = catalog[method].subtopics;
      assert.ok(groups && Object.keys(groups).length > 0, `${method} 缺少子主题目录`);
      for (const entries of Object.values(groups)) assert.ok(entries.length > 0, method);
      if (method !== 'qizheng' && method !== 'meihua') continue;
      const [topicId, [subtopic]] = Object.entries(groups)[0];
      const input = { ...methodExamples[method], currentTime: '2026-06-15T04:00:00Z', prompt: { topicId, subtopicId: subtopic.id } };
      const saved = await calculate(method, input);
      assert.ok(saved.prompt.text.includes(subtopic.label), `${method}/${topicId}/${subtopic.id}`);
      const next = await reprompt({ method, result: JSON.parse(JSON.stringify(saved)), question: input.question, currentTime: input.currentTime });
      assert.equal(next.prompt.text, saved.prompt.text, `${method}/${topicId}/${subtopic.id} 追问丢失子主题`);
      const mismatched = Object.entries(groups).find(([topic, entries]) => topic !== 'general' && entries.length > 0);
      if (mismatched) {
        await assert.rejects(() => calculate(method, { ...methodExamples[method], prompt: { topicId: 'general', subtopicId: mismatched[1][0].id } }), undefined, method);
      }
    }
  });

  test('流派和古籍选项保存后可沿用和重置', async () => {
    const currentTime = '2026-06-15T04:00:00Z';
    const cases = [
      ['bazi', { schools: ['mangpai'] }],
      ['liuren', { includeClassics: true }],
      ['horary', { schools: ['modern-horary'], includeClassics: true }],
    ] as const;
    for (const [method, prompt] of cases) {
      const input = { ...methodExamples[method], currentTime, prompt };
      const saved = JSON.parse(JSON.stringify(await calculate(method, input)));
      assert.deepEqual(saved.promptOptions, prompt);
      const replay = { method, result: saved, question: input.question, currentTime };
      assert.equal((await reprompt(replay)).prompt.text, saved.prompt.text, method);
      assert.notEqual((await reprompt({ ...replay, prompt: {} })).prompt.text, saved.prompt.text, method);
    }
  });

  const input = { topic: 'move', question: '安排搬家', startDate: '2024-01-01', endDate: '2024-01-08', timePreferences: ['work-hours', 'morning'] } as const;

  test('超过七天的分级非对称简版保留全部日期、展开优选/次选日并省去淘汰日时辰噪声', async () => {
    const result = await calculate('almanac', input);
    assert.doesNotMatch(result.prompt.text, /【简版说明】/);
    assert.doesNotMatch(result.prompt.text, /未展开时辰宜忌、限制原因和传统历注/);
    const expandedSet = new Set([
      ...result.data.recommendations.preferredDays.slice(0, 5),
      ...result.data.recommendations.secondaryDays.slice(0, 5),
    ].map((d: any) => d.date));
    if (expandedSet.size === 0 && result.data.recommendations.cautionDays.length > 0) {
      expandedSet.add(result.data.recommendations.cautionDays[0].date);
    }
    const lines = result.prompt.text.split('\n');
    for (const day of result.data.days) {
      const index = lines.findIndex((line) => line.startsWith(`${day.date} `));
      assert.ok(index >= 0, day.date);
      assert.ok(!lines[index + 1]?.startsWith('时辰初筛：'), day.date);
      if (expandedSet.has(day.date)) {
        assert.ok(lines[index + 1]?.startsWith('值日神煞：'), day.date);
        assert.ok(lines[index + 2]?.startsWith('时辰：'), day.date);
      }
    }
  });

  test('短范围默认完整，长范围可追问展开或选择具体日期', async () => {
    const short = await calculate('almanac', { ...input, endDate: '2024-01-07' });
    assert.doesNotMatch(short.prompt.text, /【简版说明】/);
    assert.match(short.prompt.text, /早子时00:00-01:00/); assert.match(short.prompt.text, /值日神煞/);
    const result = await calculate('almanac', input);
    const full = await reprompt({ method: 'almanac', result, question: '完整依据', prompt: { detailMode: 'full' } });
    assert.doesNotMatch(full.prompt.text, /【简版说明】/); assert.match(full.prompt.text, /早子时00:00-01:00/);
    assert.match(full.prompt.text, /值日神煞/);
    const day = await reprompt({ method: 'almanac', result, question: '只看这天', prompt: { dates: ['2024-01-08'] } });
    assert.match(day.prompt.text, /2024-01-08 星期/); assert.doesNotMatch(day.prompt.text, /2024-01-07 星期/);
    assert.doesNotMatch(day.prompt.text, /【简版说明】/); assert.match(day.prompt.text, /值日神煞/);
    const compact = await calculate('almanac', { ...input, endDate: '2024-01-01', prompt: { detailMode: 'compact' } });
    assert.doesNotMatch(compact.prompt.text, /【简版说明】/);
    assert.match(compact.prompt.text, /时辰：/);
    await assert.rejects(() => calculate('almanac', { ...input, prompt: { detailMode: 'unknown' } }));
  });

  test('长范围简版缩短提示词，完整结构化结果不变', async () => {
    const source = { ...input, endDate: '2024-01-30' };
    const compact = await calculate('almanac', source);
    const full = await calculate('almanac', { ...source, prompt: { detailMode: 'full' } });
    assert.deepEqual(compact.data.days, full.data.days);
    assert.deepEqual(compact.data.participants, full.data.participants);
    assert.ok(Buffer.byteLength(compact.prompt.text) < Buffer.byteLength(full.prompt.text) * 0.65);
    for (const day of compact.data.days) assert.ok(compact.prompt.text.includes(`${day.date} ${day.weekday}`), day.date);
  });

  test('HTTP、MCP 和发现目录支持简版与完整追问', async () => {
    const env = { ASSETS: { fetch: async () => new Response('asset') }, ENABLED_METHODS: 'almanac' };
    const send = (path: string, body: unknown) => worker.fetch(new Request(`https://local${path}`, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify(body) }), env);
    const http = await send('/api/calculate', { method: 'almanac', input }); assert.equal(http.status, 200);
    const saved: any = await http.json(); assert.doesNotMatch(saved.prompt.text, /【简版说明】/);
    const mcp = await send('/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'almanac', arguments: input } });
    const response: any = await mcp.json(); assert.equal(mcp.status, 200);
    assert.equal(response.result.structuredContent.prompt.text, saved.prompt.text);
    const follow = await send('/api/prompt', { method: 'almanac', result: saved, question: '完整依据', prompt: { detailMode: 'full' } });
    assert.equal(follow.status, 200); assert.match((await follow.json() as any).prompt.text, /彭祖传统避忌/);
    const catalog: any = await (await worker.fetch(new Request('https://local/api/prompts?method=almanac'), env)).json();
    assert.deepEqual(catalog.methods.almanac.detailModes, ['compact', 'full']);
  });

  describe('qizheng prompt focus', () => {
    const birth = { year: 1990, month: 5, day: 15, hour: 14, minute: 30, second: 0, latitude: 39.9, longitude: 116.4, timezone: 8 };
    const input = { question: '请解释这张盘。', birth };
    type TopicId = NonNullable<Parameters<typeof renderQizhengData>[2]>['topicId'];

    test('所有七政主题和子主题有对应任务，优先宫位来自真实盘面', async () => {
      const result = await calculate('qizheng', input);
      assert.deepEqual(Object.keys(qizhengFocus).sort(), [...topics.topicIds].sort());
      const subtasks = new Set<string>();
      for (const topic of topics.topicIds) {
        const focus = qizhengFocus[topic];
        const prompt = renderQizhengData(result.data, input.question, { topicId: topic as TopicId }).text;
        assert.ok(prompt.includes(focus.task), topic);
        for (const name of focus.palaces) {
          const palace = result.data.twelvePalaces.find((item) => item.palace === name)!;
          const expectStars = result.data.stars
            .filter((star) => star.palace === name)
            .map((star) => (star.dignity && star.dignity !== '—' ? `${star.name}（${star.dignity}）` : star.name));
          assert.ok(prompt.includes(`${name}${palace.signBranch}宫：${expectStars.join('、') || '无所列星曜'}`), `${topic}/${name}`);
        }
        const catalog = (topics.subtopics as Record<string, { id: string }[]>)[topic] ?? [];
        assert.deepEqual(Object.keys(focus.subtopics ?? {}).sort(), catalog.map((item) => item.id).sort(), topic);
        for (const { id } of catalog) {
          const text = renderQizhengData(result.data, input.question, { topicId: topic as TopicId, subtopicId: id }).text;
          assert.ok(text.includes(focus.subtopics![id]), `${topic}/${id}`);
          subtasks.add(focus.subtopics![id]);
        }
      }
      assert.equal(subtasks.size, 21);
      assert.match(renderQizhengData(result.data, input.question, { topicId: 'timing' }).text, /未选择流曜资料/);
      assert.throws(() => renderQizhengData(result.data, input.question, { topicId: 'career', subtopicId: 'partner' }), /不属于当前主题/);
    });

    test('保存盘面切换主题只改变任务；范围、HTTP 和 MCP 使用同一提示词', async () => {
      const saved = await calculate('qizheng', input);
      const originalData = structuredClone(saved.data);
      const followup = await reprompt({ method: 'qizheng', result: saved, question: '是否换工作？', prompt: { topicId: 'career', subtopicId: 'job-change' } });
      assert.deepEqual(saved.data, originalData);
      const timing = await calculate('qizheng', { ...input, flow: { kind: 'year', year: 2026 }, prompt: { topicId: 'timing', subtopicId: 'yearly' } });
      assert.match(timing.prompt.text, /所选年度/);
      assert.doesNotMatch(timing.prompt.text, /当前未选择流曜资料/);
      const range = await calculate('qizheng-range', { ...input, range: { start: '1990-05-15T14:30:00+08:00', end: '1990-05-15T14:30:02+08:00' }, prompt: { topicId: 'health', subtopicId: 'body' } });
      assert.match(range.prompt.text, /无法从盘面确定疾病/);
      const args = { ...input, prompt: { topicId: 'career', subtopicId: 'job-change' } };
      const env = { ASSETS: { fetch: async () => new Response('asset') }, ENABLED_METHODS: 'qizheng' };
      const send = (path: string, body: unknown) => worker.fetch(new Request(`https://local${path}`, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify(body) }), env);
      const http = await send('/api/calculate', { method: 'qizheng', input: args }); assert.equal(http.status, 200);
      const a: any = await http.json();
      const mcp = await send('/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'qizheng', arguments: args } }); assert.equal(mcp.status, 200);
      const b: any = await mcp.json();
      assert.equal(a.prompt.text, b.result.structuredContent.prompt.text);
      assert.match(a.prompt.text, /【主题】\n事业（工作变动）/);
    });
  });
});

describe("output language across transports", () => {
  const assets = { fetch: async () => new Response('public assets') };

  test('normalizeOutputLanguage 保持默认简体中文零开销，并识别 6 大市场与任意语种', () => {
    assert.equal(normalizeOutputLanguage(undefined), undefined);
    assert.equal(normalizeOutputLanguage(''), undefined);
    assert.equal(normalizeOutputLanguage('zh-CN'), undefined);
    assert.equal(normalizeOutputLanguage('zh-Hans'), undefined);
    assert.equal(normalizeOutputLanguage('简体中文'), undefined);
    assert.equal(normalizeOutputLanguage('zh-TW'), 'zh-TW');
    assert.equal(normalizeOutputLanguage('繁體中文'), 'zh-TW');
    assert.equal(normalizeOutputLanguage('English'), 'en');
    assert.equal(normalizeOutputLanguage('en-US'), 'en-US');
    assert.equal(normalizeOutputLanguage('日本語'), 'ja');
    assert.equal(normalizeOutputLanguage('한국어'), 'ko');
    assert.equal(normalizeOutputLanguage('Tiếng Việt'), 'vi');
    assert.equal(normalizeOutputLanguage('Thai'), 'Thai');
  });

  test('默认与显式 zh-CN 不改变原提示词与结果结构，outputLanguage 不污染 data 盘面', async () => {
    const input = { ...methodExamples.bazi, currentTime: '2025-01-01T00:00:00Z' };
    const baseline = (await calculate('bazi', input)) as {
      data: unknown;
      prompt: { text: string };
      outputLanguage?: string;
    };
    const explicitZh = (await calculate('bazi', { ...input, outputLanguage: 'zh-CN' })) as {
      data: unknown;
      prompt: { text: string };
      outputLanguage?: string;
    };
    assert.equal('outputLanguage' in baseline, false);
    assert.equal('outputLanguage' in explicitZh, false);
    assert.equal(explicitZh.prompt.text, baseline.prompt.text);
    assert.equal(baseline.prompt.text.includes(OUTPUT_LANGUAGE_HEADER), false);

    const enRes = (await calculate('bazi', { ...input, outputLanguage: 'en' })) as {
      data: unknown;
      prompt: { text: string };
      outputLanguage?: string;
    };
    assert.equal(enRes.outputLanguage, 'en');
    assert.deepEqual(enRes.data, baseline.data, '加入 outputLanguage 不得改动确定性计算盘面 data');
    assert.ok(enRes.prompt.text.includes(OUTPUT_LANGUAGE_HEADER));
    assert.ok(enRes.prompt.text.includes('Day Master'));
    assert.ok(enRes.prompt.text.includes('Ten Gods'));
  });

  test('5 大重点语言与任意语种按术数家族注入主流术语且不串味', async () => {
    const tarotEn = (await calculate('tarot', {
      ...methodExamples.tarot,
      currentTime: '2025-01-01T00:00:00Z',
      outputLanguage: 'en',
    })) as { prompt: { text: string } };
    assert.ok(tarotEn.prompt.text.includes('Tarot (Upright/Reversed) and Lenormand'));
    assert.equal(tarotEn.prompt.text.includes('Day Master'), false, '塔罗英文提示词不得串入八字 Day Master');
    assert.equal(tarotEn.prompt.text.includes('Ten Gods'), false);

    const ziweiTw = (await calculate('ziwei', {
      ...methodExamples.ziwei,
      currentTime: '2025-01-01T00:00:00Z',
      outputLanguage: 'zh-TW',
    })) as { prompt: { text: string } };
    assert.ok(ziweiTw.prompt.text.includes('繁體中文'));
    assert.ok(ziweiTw.prompt.text.includes('紫微斗數'));

    const baziJa = (await calculate('bazi', {
      ...methodExamples.bazi,
      currentTime: '2025-01-01T00:00:00Z',
      outputLanguage: 'ja',
    })) as { prompt: { text: string } };
    assert.ok(baziJa.prompt.text.includes('四柱推命'));

    const baziKo = (await calculate('bazi', {
      ...methodExamples.bazi,
      currentTime: '2025-01-01T00:00:00Z',
      outputLanguage: 'ko',
    })) as { prompt: { text: string } };
    assert.ok(baziKo.prompt.text.includes('사주팔자'));

    const ziweiVi = (await calculate('ziwei', {
      ...methodExamples.ziwei,
      currentTime: '2025-01-01T00:00:00Z',
      outputLanguage: 'vi',
    })) as { prompt: { text: string } };
    assert.ok(ziweiVi.prompt.text.includes('Tử Vi Đẩu Số'));

    const liuyaoEs = (await calculate('liuyao', {
      ...methodExamples.liuyao,
      currentTime: '2025-01-01T00:00:00Z',
      outputLanguage: 'es',
    })) as { prompt: { text: string }; outputLanguage?: string };
    assert.equal(liuyaoEs.outputLanguage, 'es');
    assert.ok(liuyaoEs.prompt.text.includes('strictly in "es"'));
  });

  test('reprompt 支持继承、切换与重置 outputLanguage，random-divination 仅附加一次语言块', async () => {
    const first = (await calculate('liuyao', {
      ...methodExamples.liuyao,
      currentTime: '2025-01-01T00:00:00Z',
      outputLanguage: 'en',
    })) as { method: 'liuyao'; currentTime: string; data: Record<string, unknown>; outputLanguage?: string; prompt: { text: string } };
    assert.equal(first.outputLanguage, 'en');

    const inherited = (await reprompt({
      method: 'liuyao',
      result: first,
      question: 'When will it resolve?',
    })) as { outputLanguage?: string; prompt: { text: string } };
    assert.equal(inherited.outputLanguage, 'en');
    assert.ok(inherited.prompt.text.includes('Write the entire response in clear, natural English'));

    const switched = (await reprompt({
      method: 'liuyao',
      result: first,
      question: '時期はいつ頃ですか？',
      outputLanguage: 'ja',
    })) as { outputLanguage?: string; prompt: { text: string } };
    assert.equal(switched.outputLanguage, 'ja');
    assert.ok(switched.prompt.text.includes('自然な日本語'));

    const resetCn = (await reprompt({
      method: 'liuyao',
      result: first,
      question: '回到简体中文追问',
      outputLanguage: 'zh-CN',
    })) as { outputLanguage?: string; prompt: { text: string } };
    assert.equal('outputLanguage' in resetCn, false);
    assert.equal(resetCn.prompt.text.includes(OUTPUT_LANGUAGE_HEADER), false);

    const randomEn = (await calculate('random-divination', {
      ...methodExamples['random-divination'],
      currentTime: '2025-01-01T00:00:00Z',
      outputLanguage: 'en',
    })) as { prompt: { text: string } };
    assert.equal(randomEn.prompt.text.split(OUTPUT_LANGUAGE_HEADER).length - 1, 1);
  });

  test('HTTP API、MCP Router 与 normalizer 支持 outputLanguage 及双语入口', async () => {
    const normalized = normalizeAgentToolInput('tarot', {
      question: 'Work trend?',
      tarot: { spread: 'single' },
      lang: 'ko',
    });
    assert.equal(normalized.outputLanguage, 'ko');
    assert.equal('lang' in normalized, false);

    const env = { ASSETS: assets };
    const post = (path: string, body: unknown) =>
      worker.fetch(
        new Request(`https://example.test${path}`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body),
        }),
        env,
      );

    const calcRes = await post('/api/calculate', {
      method: 'tarot',
      input: methodExamples.tarot,
      responseMode: 'compact',
      outputLanguage: 'vi',
    });
    assert.equal(calcRes.status, 200);
    const calcJson = (await calcRes.json()) as {
      repromptToken: string;
      outputLanguage?: string;
      prompt: { text: string };
    };
    assert.equal(calcJson.outputLanguage, 'vi');
    assert.ok(calcJson.prompt.text.includes('tiếng Việt'));

    const followRes = await post('/api/prompt', {
      repromptToken: calcJson.repromptToken,
      question: 'Còn tài chính thì sao?',
    });
    assert.equal(followRes.status, 200);
    const followJson = (await followRes.json()) as { outputLanguage?: string; prompt: { text: string } };
    assert.equal(followJson.outputLanguage, 'vi');
    assert.ok(followJson.prompt.text.includes('tiếng Việt'));

    const [ct, st] = InMemoryTransport.createLinkedPair();
    const server = createServer(methodIds, undefined, { mode: 'router' });
    const client = new Client({ name: 'i18n-router-test', version: '1' });
    await Promise.all([server.connect(st), client.connect(ct)]);
    try {
      const listed = await client.callTool({ name: 'list_methods', arguments: { category: 'mingli' } });
      const listBytes = Buffer.byteLength(JSON.stringify(await client.listTools()));
      assert.ok(listBytes < 10_000, `router tools/list 必须小于 10KB，当前 ${listBytes}`);
      const mingli = (listed.structuredContent as { categories: Array<{ labelEn: string; methods: Array<{ id: string; labelEn: string }> }> }).categories[0];
      assert.equal(mingli.labelEn, 'BaZi & Natal Destiny');
      assert.ok(mingli.methods.some((m) => m.id === 'bazi' && m.labelEn.includes('BaZi')));

      const mcpCalc = await client.callTool({
        name: 'calculate',
        arguments: {
          method: 'tarot',
          input: methodExamples.tarot,
          outputLanguage: 'en',
        },
      });
      assert.equal(mcpCalc.isError, undefined);
      const mcpStructured = mcpCalc.structuredContent as { outputLanguage?: string; repromptToken: string; prompt: { text: string } };
      assert.equal(mcpStructured.outputLanguage, 'en');
      assert.ok(mcpStructured.prompt.text.includes('Tarot (Upright/Reversed) and Lenormand'));

      const mcpFollow = await client.callTool({
        name: 'reprompt',
        arguments: {
          repromptToken: mcpStructured.repromptToken,
          question: 'What about next month?',
        },
      });
      assert.equal(mcpFollow.isError, undefined);
      assert.equal((mcpFollow.structuredContent as { outputLanguage?: string }).outputLanguage, 'en');
    } finally {
      await client.close();
      await server.close();
    }
  });

  test('OpenAPI、API 文档与 5 份多语言 README 完整一致', () => {
    assert.deepEqual(Object.keys(methodEnglishLabels).sort(), [...methodIds].sort());

    const openapi = generateOpenApiDocument('https://example.com');
    assert.ok(openapi.components.schemas.CalculateRequest.properties.outputLanguage);
    assert.deepEqual(openapi['x-mingyu-method-english-labels'], methodEnglishLabels);

    const md = generateApiDocsMarkdown('https://example.com');
    assert.ok(md.includes('outputLanguage'));
    assert.ok(md.includes('BaZi (Four Pillars of Destiny)'));
    const html = generateApiDocsHtml();
    assert.ok(html.includes('Mingyu V2 API Guide'));
    assert.ok(html.includes('Zi Wei Dou Shu'));
  });
});

describe("bazi prompt options", () => {
  const input = { question: '希望了解具体情况', birth: { year: 1990, month: 5, day: 15, clock: { kind: 'exact', hour: 14, minute: 30, second: 0 }, timezone: 8 } };

  test('八字总览、事业、健康的任务切换保留盘面', async () => {
    const baseline = await calculate('bazi', input);
    for (const topic of ['general', 'career', 'health'] as const) {
      const result = await calculate('bazi', { ...input, prompt: { topic } });
      assert.deepEqual(result.data, baseline.data);
      assert.ok(result.prompt.text.includes(`【主题：${baziTopics[topic].label}】`), topic);
      assert.ok(result.prompt.text.includes(baziTopics[topic].focus), topic);
      assert.ok(result.prompt.text.includes(baziTopics[topic].task), topic);
      assert.match(result.prompt.text, /【解读与交付契约】/);
    }
    const catalog = getPromptCatalog(['bazi'])['bazi'];
    assert.deepEqual(catalog.topics.map((x) => x.id), [...baziTopicIds]);
    assert.deepEqual(catalog.schools.map((x) => x.id), [...baziSchoolIds]);
  });

  test('多流派与主题在精确盘、时辰候选和追问中切换，不修改保存盘面', async () => {
    const initial = await calculate('bazi', { ...input, prompt: { topic: 'career', schools: [...baziSchoolIds] } });
    for (const school of baziSchoolIds) assert.ok(initial.prompt.text.includes(baziSchools[school].task));
    const result = JSON.parse(JSON.stringify(initial));
    const next = await reprompt({ method: 'bazi', result, question: '关系如何？', prompt: { topic: 'relationship', schools: ['mangpai'] } });
    assert.match(next.prompt.text, /【主题：关系】/); assert.match(next.prompt.text, /盲派/);
    assert.doesNotMatch(next.prompt.text, /【主题：事业】|子平派：|新派：/);
    const singleShichen = await calculate('bazi', { ...input, birth: { ...input.birth, clock: { kind: 'shichen', index: 8 } }, gender: 'male', prompt: { topic: 'children', schools: ['ziping'] } });
    assert.match(singleShichen.prompt.text, /【主题：子女】/); assert.match(singleShichen.prompt.text, /子平派/);
    assert.doesNotMatch(singleShichen.prompt.text, /多候选考时：不私自选盘/);
    const uncertain = await calculate('bazi', { ...input, birth: { ...input.birth, clock: { kind: 'unknown' } }, gender: 'male', prompt: { topic: 'children', schools: ['ziping'] } });
    assert.match(uncertain.prompt.text, /【主题：子女】/); assert.match(uncertain.prompt.text, /子平派/);
    assert.match(uncertain.prompt.text, /多候选考时：不私自选盘/);
    await assert.rejects(() => calculate('bazi', { ...input, prompt: { topic: '不存在' } }));
    await assert.rejects(() => calculate('bazi', { ...input, prompt: { schools: ['不存在'] } }));
  });

  describe('bazi prompt scope', () => {
    const input = { question: '问题', birth: { year: 1990, month: 5, day: 15, clock: { kind: 'exact', hour: 14, minute: 30, second: 0 }, timezone: 8 }, gender: 'male', referenceTime: '2026-06-15T04:00:00Z' };
    const order = ['dayun', 'year', 'month', 'day', 'hour'] as const;
    const labels = ['大运', '流年', '流月', '流日', '流时'];

    test('本命和各岁运范围只使用选定层级及上层资料', async () => {
      const original = await calculate('bazi', input);
      const natal = await reprompt({ method: 'bazi', result: original, question: '本命', prompt: { scope: 'natal' } });
      assert.doesNotMatch(natal.prompt.text, /【指定时刻岁运】|【大运】/);
      for (let index = 0; index < order.length; index++) {
        const next = await reprompt({ method: 'bazi', result: original, question: '逐层分析', prompt: { scope: order[index], detailMode: 'full' } });
        const dynamic = next.prompt.text.split('【指定时刻岁运】')[1].split(/【(?:解读与交付契约|问题|解读口径|主题：)/)[0];
        assert.doesNotMatch(next.prompt.text, /【大运】/);
        for (let k = 0; k < labels.length; k++) {
          if (k <= index) assert.ok(dynamic.includes(labels[k]), `${order[index]}/${labels[k]}`);
          else assert.ok(!dynamic.includes(labels[k]), `${order[index]}不应出现${labels[k]}`);
        }
        const located = original.data.located, chart = original.data.chart;
        const layers = [{ id: 'dayun' as const, pillar: located.cycle.pillar }, { id: 'year' as const, pillar: located.year }, { id: 'month' as const, pillar: located.month }, { id: 'day' as const, pillar: located.day }, { id: 'hour' as const, pillar: located.hour }].slice(0, index + 1).map((x) => ({ ...x, ganZhi: x.pillar.ganZhi }));
        const evidence = buildFortuneEvidence(chart.pillars, layers);
        for (const formation of evidence.formations) assert.ok(dynamic.includes(`${formation.branches.join('')} ${formation.name}${formation.element}`));
        assert.equal((dynamic.match(/；补全来源：/g) ?? []).length, evidence.formations.length);
      }
    });

    test('没有参考时刻或出生不精确时不得选择具体岁运；童限不虚构大运', async () => {
      await assert.rejects(() => calculate('bazi', { ...input, referenceTime: undefined, prompt: { scope: 'year' } }), /参考时刻/);
      const uncertain = await calculate('bazi', { question: '问题', birth: { ...input.birth, clock: { kind: 'unknown' } } });
      await assert.rejects(() => reprompt({ method: 'bazi', result: uncertain, question: '继续', prompt: { scope: 'dayun' } }), /参考时刻/);
      const early = await calculate('bazi', { ...input, referenceTime: '1990-05-15T06:30:00Z', prompt: { scope: 'dayun' } });
      assert.match(early.prompt.text, /童限，尚无大运/);
      assert.doesNotMatch(early.prompt.text.split('【指定时刻岁运】')[1].split(/【(?:解读与交付契约|问题|解读口径|主题：)/)[0], /流年|流月|流日|流时/);
    });
  });

  const birth = { year: 1990, month: 5, day: 15, clock: { kind: 'exact', hour: 14, minute: 30, second: 0 }, timezone: 8 } as const;
  const person1 = { ...birth, name: '甲' };
  const person2 = { year: 1992, month: 8, day: 12, clock: { kind: 'exact', hour: 9, minute: 0, second: 0 }, timezone: 8, name: '乙' } as const;

  test('未知时辰的完整提示词为每个实际候选保留神煞起例', async () => {
    const input = { birth: { ...birth, clock: { kind: 'unknown' } }, gender: 'female', question: '问题', prompt: { detailMode: 'full' } };
    const result = await calculate('bazi', input);
    const parts = partitionBaziShensha(result.data.unknown!.segments.map((segment) => segment.shensha));
    assert.ok(result.prompt.text.includes(formatBaziShenshaHits(parts.common, true, '没有共同命中项')));
    for (const [index, part] of parts.differences.entries()) {
      assert.ok(result.prompt.text.includes(formatBaziShenshaHits(part, true, '无额外命中')));
      const original = result.data.unknown!.segments[index].shensha;
      assert.deepEqual([...parts.common.entries, ...part.entries].map((item) => JSON.stringify(item)).sort(), original.entries.map((item) => JSON.stringify(item)).sort());
      assert.deepEqual([...parts.common.global, ...part.global].map((item) => JSON.stringify(item)).sort(), original.global.map((item) => JSON.stringify(item)).sort());
    }
    const repeated = result.data.unknown!.segments.map((segment) => formatBaziShenshaHits(segment.shensha, true)).join('\n');
    const compact = [formatBaziShenshaHits(parts.common, true), ...parts.differences.map((value) => formatBaziShenshaHits(value, true))].join('\n');
    assert.ok(compact.length < repeated.length);
    assert.match(result.prompt.text, /多候选考时：不私自选盘/);
    const reply = await reprompt({ method: 'bazi', result, question: '继续', prompt: { detailMode: 'full' } });
    assert.ok(reply.prompt.text.includes(formatBaziShenshaHits(parts.common, true, '没有共同命中项')));
  });

  test('候选命中名称相同但起例不同时不合并成共同事实', () => {
    const a = calculateBaziShensha(buildPillarFacts({ year: '甲子', month: '丙寅', day: '丙申', hour: '己亥' }));
    const b = calculateBaziShensha(buildPillarFacts({ year: '庚子', month: '丙寅', day: '丙申', hour: '己亥' }));
    const parts = partitionBaziShensha([a, b]);
    const isMatch = (entry: { name: string; position: string }) => entry.name === '福星贵人' && entry.position === 'month';
    assert.ok(a.entries.some(isMatch)); assert.ok(b.entries.some(isMatch));
    assert.ok(!parts.common.entries.some(isMatch));
    assert.ok(parts.differences.every((item) => item.entries.some(isMatch)));
  });

  test('八字双盘分别展示双方实际神煞，缺性别时标明元辰未计算', async () => {
    const input = { person1, person2, relationship: 'marriage', question: '双方如何相处？', prompt: { detailMode: 'full' } };
    const result = await calculate('bazi-synastry', input);
    for (const [person, id] of [['甲', 'person1'], ['乙', 'person2']] as const) {
      const facts = result.data.charts[id].shensha;
      assert.equal(facts.included.length, 69);
      assert.ok(result.prompt.text.includes(`${person}：${formatBaziShenshaHits(facts, true)}`));
    }
    assert.match(result.prompt.text, /元辰、铁扫帚因未提供性别未计算/);
    const reply = await reprompt({ method: 'bazi-synastry', result, question: '工作合作？', prompt: { detailMode: 'full' } });
    assert.ok(reply.prompt.text.includes(formatBaziShenshaHits(result.data.charts.person1.shensha, true)));
    const altered = structuredClone(result); altered.data.charts.person1.shensha.entries.pop();
    await assert.rejects(() => reprompt({ method: 'bazi-synastry', result: altered, question: '问题' }), /不一致/);
  });

  test('八字双盘的性别独立填写，未提供者不推测且不影响四柱', async () => {
    const question = '合作如何？';
    const base = await calculate('bazi-synastry', { person1, person2, question });
    const input = { person1: { ...person1, gender: 'female' }, person2, question, prompt: { detailMode: 'full' } };
    const mixed = await calculate('bazi-synastry', input);
    assert.deepEqual(mixed.data.charts.person1.pillars, base.data.charts.person1.pillars);
    assert.deepEqual(mixed.data.charts.person2.pillars, base.data.charts.person2.pillars);
    assert.equal(mixed.data.charts.person1.shensha.included.length, 71);
    assert.deepEqual(mixed.data.charts.person1.shensha.unavailable, []);
    assert.equal(mixed.data.charts.person2.shensha.included.length, 69);
    assert.deepEqual(mixed.data.charts.person2.shensha.unavailable.map((item) => item.name), ['元辰', '铁扫帚']);
    assert.match(mixed.prompt.text, /甲：仅列71项本命神煞/);
    assert.match(mixed.prompt.text, /乙：仅列69项本命神煞（元辰、铁扫帚因未提供性别未计算）/);
    const reply = await reprompt({ method: 'bazi-synastry', result: mixed, question: '继续' });
    assert.match(reply.prompt.text, /甲：仅列71项本命神煞/);
    assert.match(reply.prompt.text, /乙：仅列69项本命神煞/);
    const sensitive = await calculate('bazi-synastry', { ...input, person1: { ...person1, gender: 'female', clock: { kind: 'exact', hour: 21, minute: 0, second: 0 } } });
    const altered = structuredClone(sensitive); altered.data.input.person1.gender = 'male';
    await assert.rejects(() => reprompt({ method: 'bazi-synastry', result: altered, question: '继续' }), /不一致/);
    const uncertain = await calculate('bazi-synastry', { ...input, person1: { ...person1, gender: 'female', clock: { kind: 'shichen', index: 8 }, candidateIndex: 0 }, person2: { ...person2, gender: 'male' } });
    assert.equal(uncertain.data.charts.person1.shensha.included.length, 71);
    assert.equal(uncertain.data.charts.person2.shensha.included.length, 71);
    const first = uncertain.data.charts.person1;
    assert.deepEqual(first.shensha, calculateBaziShensha(first.pillars, 'female'));
  });

  test('八字双盘选择出生候选时只展示该候选的神煞', async () => {
    const input = { person1: { ...person1, clock: { kind: 'shichen', index: 8 }, candidateIndex: 0 }, person2, question: '双方如何相处？', prompt: { detailMode: 'full' } };
    const result = await calculate('bazi-synastry', input);
    assert.equal(result.data.charts.person1.candidate?.index, 0);
    assert.ok(result.prompt.text.includes(`甲：${formatBaziShenshaHits(result.data.charts.person1.shensha, true)}`));
    assert.match(result.prompt.text, /不能当作确定出生时刻或代表全部候选/);
    const reply = await reprompt({ method: 'bazi-synastry', result, question: '继续问', prompt: { detailMode: 'full' } });
    assert.ok(reply.prompt.text.includes(formatBaziShenshaHits(result.data.charts.person1.shensha, true)));
  });

  test('八字紫微合参按精确盘或出生时间交集使用对应神煞', async () => {
    const exact = await calculate('bazi-ziwei', { birth, gender: 'female', question: '问题' });
    assert.ok(exact.prompt.text.includes(formatBaziShenshaHits(exact.data.charts.bazi.chart!.shensha, false, undefined, { commonOnly: true, pillars: exact.data.charts.bazi.chart!.pillars })));
    const exactPro = await calculate('bazi-ziwei', { birth, gender: 'female', question: '问题', prompt: { detailLevel: 'professional' } });
    assert.ok(exactPro.prompt.text.includes(formatBaziShensha(exactPro.data.charts.bazi.chart!.shensha)));
    const uncertainInput = { birth: { year: 2024, month: 2, day: 4, clock: { kind: 'shichen', index: 8 }, timezone: 8 }, gender: 'female', question: '问题' };
    const all = await calculate('bazi-ziwei', uncertainInput);
    assert.equal(all.data.alignment.kind, 'candidates');
    const parts = partitionBaziShensha(all.data.alignment.candidates.map((item) => all.data.charts.bazi.unknown!.segments[item.baziIndex].shensha));
    assert.ok(all.prompt.text.includes(`各候选共同：${formatBaziShenshaHits(parts.common, false, '没有共同命中项', { excludeRomantic: true })}`));
    for (const [index, facts] of parts.differences.entries()) {
      const pillars = all.data.charts.bazi.unknown!.segments[all.data.alignment.candidates[index]!.baziIndex]!.pillars;
      const ymdKey = `${pillars.year.ganZhi}/${pillars.month.ganZhi}/${pillars.day.ganZhi}`;
      assert.ok(all.prompt.text.includes(`候选 ${index}（${ymdKey}）：${formatBaziShenshaHits(facts, false, '无额外命中', { commonOnly: true, pillars, excludeRomantic: true })}`));
    }
    const chosen = all.data.alignment.candidates.at(-1)!;
    const index = all.data.alignment.candidates.length - 1;
    const reply = await reprompt({ method: 'bazi-ziwei', result: all, question: '继续', prompt: { candidateIndex: index } });
    const selectedSeg = all.data.charts.bazi.unknown!.segments[chosen.baziIndex]!;
    assert.ok(reply.prompt.text.includes(formatBaziShenshaHits(selectedSeg.shensha, false, undefined, { commonOnly: true, pillars: selectedSeg.pillars, excludeRomantic: true })));
    const replyPro = await reprompt({ method: 'bazi-ziwei', result: all, question: '继续', prompt: { candidateIndex: index, detailLevel: 'professional' } });
    assert.ok(replyPro.prompt.text.includes(formatBaziShensha(selectedSeg.shensha)));
    assert.match(reply.prompt.text, /该区间并非确定出生时刻/);
  });

  test('双盘提示词通过 HTTP 和远程 MCP 使用相同性别与神煞事实', async () => {
    const input = { person1: { ...person1, gender: 'female' }, person2, question: '双方如何相处？' };
    const env = { ASSETS: { fetch: async () => new Response('asset') }, ENABLED_METHODS: 'bazi-synastry' };
    const send = (path: string, body: unknown) => worker.fetch(new Request(`https://local${path}`, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify(body) }), env);
    const http = await send('/api/calculate', { method: 'bazi-synastry', input });
    assert.equal(http.status, 200); const first: any = await http.json();
    const mcp = await send('/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'bazi-synastry', arguments: input } });
    assert.equal(mcp.status, 200); const second: any = await mcp.json();
    assert.equal(first.prompt.text, second.result.structuredContent.prompt.text);
    assert.match(first.prompt.text, /双方本命神煞/);
    assert.equal(first.data.charts.person1.shensha.included.length, 71);
    assert.equal(first.data.charts.person2.shensha.included.length, 69);
  });

  const civilExact = {
    question: '近期事业和财运怎样？',
    currentTime: '2026-05-15T04:00:00Z',
    gender: 'male' as const,
    birth: { year: 1990, month: 5, day: 15, clock: { kind: 'exact' as const, hour: 14, minute: 30, second: 0 }, timezone: 8 },
  };

  test('精确民用与精确真太阳时共用本命结构，且真太阳时清晰标注经度与校正钟表', async () => {
    const civilRes = await calculate('bazi', civilExact);
    const solarRes = await calculate('bazi', {
      ...civilExact,
      birth: { ...civilExact.birth, timeStandard: 'true-solar', longitude: 116.4 },
    });
    assert.equal(buildBaziPromptMeta(civilRes.data as any).uncertainTime, false);
    assert.equal(buildBaziPromptMeta(solarRes.data as any).uncertainTime, false);
    assert.match(civilRes.prompt.text, /1990-05-15 14:30:00 UTC\+8·民用/);
    assert.match(solarRes.prompt.text, /真太阳\(东经116\.4°\/经[+-]\d+\.\d分均时[+-]\d+\.\d分=[+-]\d+\.\d分→\d{2}:\d{2}\)/);
    assert.doesNotMatch(solarRes.prompt.text, /多候选考时/);
  });

  test('单段确定时辰合并入完整本命管线并输出近期流年与区间大运，不误触发多候选考时', async () => {
    const res = await calculate('bazi', {
      question: '婚姻与事业如何？',
      currentTime: '2026-05-15T04:00:00Z',
      gender: 'female',
      birth: { year: 1990, month: 5, day: 15, clock: { kind: 'shichen', index: 7 }, timezone: 8 },
      prompt: { schools: ['ziping'] },
    });
    assert.equal(res.data.chart, null);
    assert.equal(res.data.fortune, null);
    const meta = buildBaziPromptMeta(res.data as any);
    assert.equal(meta.uncertainTime, false);
    assert.equal(meta.hasTiming, true);
    assert.doesNotMatch(res.prompt.text, /多候选考时：不私自选盘/);
    assert.match(res.prompt.text, /单段时辰四柱已锁定可直断/);
    for (const heading of [
      '【八字出生时段】',
      '【局势要点】',
      '【四柱】',
      '【本命神煞】',
      '【本命结构】',
      '【日主旺衰条件模型】',
      '【格局组合与互制关系】',
      '【调候参考】',
      '【用神裁定与落位】',
      '【问事专轴聚焦·感情婚恋】',
      '【十神分布】',
      '【参考大运（区间估算，非精确起运）】',
      '近期流年引动',
      '【流派算法口径核验】',
      '【解读口径】',
    ]) {
      assert.ok(res.prompt.text.includes(heading), `缺少段落：${heading}`);
    }
    const saved = JSON.parse(JSON.stringify(res));
    const follow = await reprompt({ method: 'bazi', result: saved, question: '那财运呢？' });
    assert.match(follow.prompt.text, /【问事专轴聚焦·财运积蓄】/);
  });

  test('跨节气多段时辰留在多候选考时分支，明确标出换月不伪造单一参考大运', async () => {
    const split = await calculate('bazi', {
      question: '事业走势如何？',
      currentTime: '2026-05-15T04:00:00Z',
      gender: 'male',
      birth: { year: 2024, month: 2, day: 4, clock: { kind: 'shichen', index: 8 }, timezone: 8 },
    });
    assert.equal(split.data.chart, null);
    assert.equal(split.data.unknown.segments.length, 2);
    assert.equal(buildBaziPromptMeta(split.data as any).uncertainTime, true);
    assert.match(split.prompt.text, /多候选考时：不私自选盘/);
    assert.match(split.prompt.text, /【参考大运（按交节纪元分列）】/);
  });

  test('全天未知时辰强化：常规日去重固定三柱、输出局势要点/基盘/预聚类与固定三柱近期流年', async () => {
    const unkNormal = await calculate('bazi', {
      question: '不知时辰，看看事业和婚姻如何？',
      currentTime: '2026-05-15T04:00:00Z',
      gender: 'male',
      birth: { year: 1990, month: 5, day: 15, clock: { kind: 'unknown' }, timezone: 8 },
    });
    assert.equal(buildBaziPromptMeta(unkNormal.data as any).uncertainTime, true);
    for (const heading of [
      '【局势要点】',
      '【稳定与候选】',
      '【考时预聚类与定盘核验锚点】',
      '【纪元 1（',
      '【参考大运（区间估算，非精确起运）】',
      '近期流年参考（仅计与固定柱之确定引动',
    ]) {
      assert.ok(unkNormal.prompt.text.includes(heading), `缺少未知时辰强化块：${heading}`);
    }
    assert.match(unkNormal.prompt.text, /三柱骨架：主流三柱/);
    assert.match(unkNormal.prompt.text, /【纪元 2（候13/);
    assert.match(unkNormal.prompt.text, /定盘抓手：/);
    assert.match(unkNormal.prompt.text, /标杆流年反推：/);
    assert.match(unkNormal.prompt.text, /1｜[^\n]*时柱丙子/);
    assert.doesNotMatch(unkNormal.prompt.text, /1｜[^\n]*年柱庚午、月柱辛巳、日柱庚辰/);
    assert.match(unkNormal.prompt.text, /多候选考时：不私自选盘/);

    const unkFixedThree = await calculate('bazi', {
      question: '不知时辰，子正换日测试',
      currentTime: '2026-05-15T04:00:00Z',
      gender: 'male',
      birth: { year: 1990, month: 5, day: 15, clock: { kind: 'unknown' }, timezone: 8 },
      rules: { ziHourMode: 'split-zi' },
    });
    assert.match(unkFixedThree.prompt.text, /【固定三柱基盘（/);
    assert.match(unkFixedThree.prompt.text, /三柱骨架：已定三柱/);

    const unkCross = await calculate('bazi', {
      question: '立春出生不知时辰，看整体走势',
      currentTime: '2026-05-15T04:00:00Z',
      gender: 'female',
      birth: { year: 2024, month: 2, day: 4, clock: { kind: 'unknown' }, timezone: 8 },
    });
    assert.match(unkCross.prompt.text, /【考时定盘观察锚点（幼童专属）】/);
    assert.doesNotMatch(unkCross.prompt.text, /婚恋|子女缘|职场晋升|现金流/);
    assert.match(unkCross.prompt.text, /【参考大运（按交节纪元分列）】/);
    const saved = JSON.parse(JSON.stringify(unkNormal));
    const follow = await reprompt({ method: 'bazi', result: saved, question: '财运补充看看' });
    assert.match(follow.prompt.text, /问事锚点（财运）/);
  });

  test('R8 提示词轻量收口回归校验（不改变数据层）', async () => {
    // 1. qizheng-range 折叠列表不泄漏（压平精要）
    const qzr = await calculate('qizheng-range', {
      question: '这两小时整体怎么看？',
      currentTime: '2026-05-15T04:00:00Z',
      birth: { year: 2024, month: 2, day: 19, hour: 11, minute: 24, second: 48, timezone: 8, latitude: 39.9, longitude: 116.4 },
      range: { start: '2024-02-19T11:24:48+08:00', end: '2024-02-19T11:24:54+08:00' },
    });
    assert.doesNotMatch(qzr.prompt.text, /已折同分支1（[^）]*（压平精要）/);

    // 2. lenormand 不再出现三层嵌套括号
    const leno = await calculate('lenormand', {
      question: '近况如何？',
      currentTime: '2026-05-15T04:00:00Z',
      lenormand: { spread: 'three', manualCardIds: [21, 25, 19] },
    });
    assert.doesNotMatch(leno.prompt.text, /（[^（）]*（[^（）]*（[^（）]*）））/);

    // 3. bazi-ziwei 单盘探针显示［单盘独立线索］且与 0 项互补自洽
    const bzZw = await calculate('bazi-ziwei', {
      question: '婚姻与事业整体如何？',
      currentTime: '2026-05-15T04:00:00Z',
      birth: civilExact.birth,
      gender: 'male',
    });
    assert.doesNotMatch(bzZw.prompt.text, /［互补\/单盘线索］/);
    const mockCorr = formatCorroborationSection({
      shaYao: { judgment: '［互补/单盘线索］八字羊刃见于日支酉', kind: 'complement' },
      guiRen: { judgment: '［互补/单盘线索］紫微命宫见天魁', kind: 'complement' },
      timing: undefined,
      crossSystemBalance: { dataStatus: '双盘格局资料完整', resonances: [], complements: [], tensions: [], incomparable: [] },
    } as any);
    assert.match(mockCorr, /［单盘独立线索］/);
    assert.doesNotMatch(mockCorr, /［互补\/单盘线索］/);

    // 4. tarot 正逆位数字牌均不再出现冗余「数字X的发展阶段」
    const tarotRes = await calculate('tarot', {
      question: '工作进展？',
      currentTime: '2026-05-15T04:00:00Z',
      tarot: { spread: 'three', manualCards: [{ id: 25, reversed: false }, { id: 26, reversed: true }, { id: 1, reversed: false }] },
    });
    assert.doesNotMatch(tarotRes.prompt.text, /牌阶：数字/);
  });
});
