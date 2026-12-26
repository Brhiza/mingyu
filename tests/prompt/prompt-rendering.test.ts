import assert from 'node:assert/strict';
import { test, describe } from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { calculate, reprompt } from '../../src/core';
import { createServer } from '../../src/mcp';
import { methodIds } from '../../src/schemas/index';
import { METHOD_CATEGORY_GROUPS } from '../../src/method-registry';
import {
  applyPromptProfileToPrompt,
  distillPromptForAgent,
  distillPromptForBrief,
  distillPromptForTier,
  distillPromptForUser,
  resolveEffectivePromptProfile,
  splitPromptIntoSystemAndUser,
} from '../../src/prompt/prompt-profile';
import { webExamples } from '../../src/web/web-examples';
import { buildAgentMethodGuardrails, buildPromptGuidance, mergeFrameworkIntoPrompt } from '../../src/prompt/prompt-guidance';
import { CLASSICS_DROP_HEADERS } from '../../src/prompt/prompt-body-noise';
import { CLASSICS_EVIDENCE_HEADER } from '../../src/prompt/prompt-evidence';
import { isExactCrossBalance } from '../../src/prompt/prompt-meta';
import { finalizeMethodPrompt, finalizePrompt } from '../../src/prompt/prompt-finalize';
import { createPromptDocument, documentPrompt, parsePromptDocument, promptSection } from '../../src/prompt/prompt-document';
import { buildMingluPromptMeta } from '../../src/systems/minglu';
import { buildZiweiPromptMeta } from '../../src/systems/ziwei';
import { buildBaziSynastryPromptMeta } from '../../src/systems/bazi-synastry';
import { buildZiweiSynastryPromptMeta } from '../../src/systems/ziwei-synastry';
import { buildAstrolabeSynastryPromptMeta } from '../../src/systems/astrolabe-synastry';
import { buildQimenLifetimePromptMeta } from '../../src/systems/qimen-lifetime';
import { buildVedicPromptMeta } from '../../src/systems/vedic';
import { parseQuestionContext } from '../../src/systems/question-context';
import { resolveAutoFrameworkForPrompt } from '../../src/router-model/frameworks';
import { formatFrameworkPromptBlock } from '../../src/router-model/local-agent';
import { executeCalculate } from '../../src/core/service';
import { collectAstrolabeRange } from '../../src/core/astrolabe-range-client';
import { collectQizhengRange } from '../../src/core/qizheng-range-client';
import { calculateAstrolabeRangeData } from '../../src/systems/astrolabe-range';
import { resolveInstantKind } from '../../src/prompt/prompt-topics';
import { formatAstroChartWarnings } from '../../src/systems/prompt-format';
import { applyPromptPresetToSettings, DEFAULT_GLOBAL_RULES, detectPromptPreset, PROMPT_PRESETS } from '../../src/web/web-settings';
import { buildMeihuaPatternRelations } from '../../src/systems/meihua';

describe("prompt pipeline audit", () => {
  test('历法节气与七政范围精炼保留秒级精度', async () => {
    // 历法节气应保留秒数且不再左右重复
    const cal = (await calculate('calendar', webExamples.calendar, {
      promptGuidance: { enableContract: true, replyStyle: 'standard' },
    })) as { prompt: { text: string } };
    const calDist = distillPromptForUser(cal.prompt.text, { includeClassics: false });
    assert.match(calDist, /二十四节气时刻（北京时间 UTC\+08:00）：/, '历法节气应标明北京时间口径');
    assert.match(calDist, /\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/, '历法节气应保留精确到秒的时间');
    assert.doesNotMatch(calDist, /(\d{4}-\d{2}-\d{2} \d{2}:\d{2})｜北京时间 \1/, '历法节气不应左右重复写同一分钟时间');

    // 七政出生范围应保留秒级起止区间
    const qzr = (await calculate('qizheng-range', webExamples['qizheng-range'])) as { prompt: { text: string } };
    const qzrDist = distillPromptForUser(qzr.prompt.text, { includeClassics: false });
    assert.match(qzrDist, /11:24:48 至 .*11:24:52/, '七政出生范围应保留秒级起止时间');
  });

  test('主题隔离：买房搬家归入家宅焦点不误当看病，单术数提示词零跨术数串台', async () => {
    const houseCtx = parseQuestionContext('今年适合买房搬家装修吗？');
    assert.equal(houseCtx.inferredTopic, 'house');
    assert.equal(houseCtx.liuyaoCategory, 'house');

    const baziHouse = (await calculate('bazi', {
      ...webExamples.bazi,
      question: '今年适合买房搬家吗？',
    })) as { prompt: { text: string } };
    assert.match(baziHouse.prompt.text, /家宅置业焦点/);
    assert.doesNotMatch(baziHouse.prompt.text, /疾厄宫|作息与生活节律调养/);

    const baziCareer = (await calculate('bazi', {
      ...webExamples.bazi,
      question: '我今年事业和升职机会如何？',
    })) as { prompt: { text: string } };
    assert.match(baziCareer.prompt.text, /事业焦点/);
    assert.doesNotMatch(baziCareer.prompt.text, /星盘十宫|官禄宫/, '八字事业焦点不应串入紫微官禄宫或西洋星盘十宫');

    const liuyaoWealth = (await calculate('liuyao', {
      ...webExamples.liuyao,
      question: '这笔投资财运怎么样？',
    })) as { prompt: { text: string } };
    assert.match(liuyaoWealth.prompt.text, /财运焦点/);
    assert.doesNotMatch(liuyaoWealth.prompt.text, /生门|甲子戊/, '六爻财运焦点不应串入奇门生门或甲子戊');

    const liuyaoHealth = (await calculate('liuyao', {
      ...webExamples.liuyao,
      question: '最近身体不舒服生病了，恢复情况如何？',
    })) as { prompt: { text: string } };
    assert.match(liuyaoHealth.prompt.text, /身心焦点/);
  });

  test('框架自动过滤与融合：查询类免硬套算命框架，契约与指定框架合一不打架', async () => {
    assert.equal(resolveAutoFrameworkForPrompt('zhouyi', '这卦的经文如何理解？', 'event-verdict'), null);
    assert.equal(resolveAutoFrameworkForPrompt('calendar', '请解释这一年的节气。', 'period-roadmap'), null);
    assert.equal(resolveAutoFrameworkForPrompt('character-query', '查“知”和“远”的字义', 'naming-aesthetic'), null);
    assert.equal(resolveAutoFrameworkForPrompt('bazi', '事业如何？', 'natal-panorama'), null);
    assert.equal(resolveAutoFrameworkForPrompt('bazi', '帮我综合看下本命格局和未来大运路线', 'natal-panorama'), 'natal-panorama');

    const fortuneRes = (await calculate('fortune', webExamples.fortune)) as { prompt: { text: string } };
    const merged = mergeFrameworkIntoPrompt(
      distillPromptForUser(fortuneRes.prompt.text, { includeClassics: false }),
      formatFrameworkPromptBlock('period-roadmap'),
    );
    assert.equal(merged.includes('【AI 报告输出规范】'), false, '附加指定解读框架时应移除冲突的内置报告规范');
    assert.match(merged, /输出格式：严格按下方【指定解读框架】分步输出/);
    assert.equal((merged.match(/【指定解读框架：/g) ?? []).length, 1);
  });

  test('站内 Agent 精炼与单盘 AI system/user 拆分正常工作', async () => {
    const baziRes = (await calculate('bazi', webExamples.bazi, {
      promptGuidance: { enableContract: true, replyStyle: 'standard' },
    })) as { prompt: { text: string } };
    const agentText = distillPromptForAgent(baziRes.prompt.text, { includeClassics: false });
    assert.equal(agentText.includes('【顶部任务锚点】'), false);
    assert.equal(agentText.includes('【解读与交付契约】'), false);
    assert.equal(agentText.includes('【已迁移路线的格局排序】'), false);
    assert.ok(agentText.includes('【四柱】') && agentText.includes('【用神裁定与落位】'));
    assert.ok(agentText.length < baziRes.prompt.text.length * 0.95, `Agent 精炼应进一步压缩八字提示词（实际 ${agentText.length}/${baziRes.prompt.text.length}）`);

    const userText = distillPromptForUser(baziRes.prompt.text, { includeClassics: false });
    const split = splitPromptIntoSystemAndUser(userText);
    assert.ok(split.system?.includes('【解读与交付契约】'));
    assert.equal(split.user.includes('【解读与交付契约】'), false);
    assert.equal(split.user.includes('【顶部任务锚点】'), false);
    assert.ok(split.user.includes('【四柱】') && split.user.includes('【问题】'));
  });

  test('PromptDocument 按段落 ID 识别双语契约并原样保留问题', () => {
    const question = '还需要哪些证据？\n\n【限制】\n这行属于问题。';
    const source = documentPrompt(createPromptDocument([
      promptSection({ id: 'qizheng-stars', header: '【Eleven Stars / 十一星】', body: '可核实的盘面事实' }),
      promptSection({ id: 'contract', header: '【Delivery / 交付】', body: '按已有资料回答' }),
    ], question));
    const normal = finalizePrompt('qizheng', source, { question, outputLanguage: 'en' });
    assert.match(normal.text, /【Delivery \/ 交付】\n按已有资料回答/);
    assert.doesNotMatch(normal.text, /【解读与交付契约】/);
    const parsed = parsePromptDocument(normal.text);
    assert.equal(parsed.sections.find(({ id }) => id === 'output-language')?.header, '【Output Language / 输出语言】');
    assert.deepEqual(parsed.question, { id: 'question', text: `【问题】\n${question}` });

    const agent = finalizePrompt('qizheng', source, { question, profile: 'agent' });
    assert.match(agent.text, /【Eleven Stars \/ 十一星】/);
    assert.doesNotMatch(agent.text, /【Delivery \/ 交付】/);
    assert.equal(finalizePrompt('qizheng', undefined, { outputLanguage: 'en' }), undefined);
    const empty = { text: '' };
    assert.strictEqual(finalizePrompt('qizheng', empty, { outputLanguage: 'en' }), empty);
  });

  test('源头去重：住宅双层合参仅输出 1 次理气制衡，七政范围多分支折叠重复段', async () => {
    const res = (await calculate('residential', webExamples.residential)) as { prompt: { text: string } };
    assert.equal(
      (res.prompt.text.match(/【方位格局与理气制衡关系】/g) ?? []).length,
      1,
      '住宅双层合参不应连续出现 3 次同名【方位格局与理气制衡关系】',
    );

    const qzr = (await calculate('qizheng-range', webExamples['qizheng-range'])) as { prompt: { text: string } };
    assert.equal((qzr.prompt.text.match(/【问题】/g) ?? []).length, 1, '七政范围应在文末统一只输出 1 次【问题】');
    assert.match(qzr.prompt.text, /已折同分支1（/);
    assert.match(qzr.prompt.text, /【十一星（仅列变化项）】/);
    assert.match(qzr.prompt.text, /命宫相同，百岁定式大限同起宫；实测洞微大限仍看命度，小限仍按各分支出生时点换岁/);
    assert.doesNotMatch(qzr.prompt.text, /命同则大小限同/);
  });

  test('MCP router 命理目录包含运势', async () => {
    const [ct, st] = InMemoryTransport.createLinkedPair();
    const server = createServer(methodIds, undefined, { mode: 'router' });
    const client = new Client({ name: 'audit-test', version: '1' });
    await Promise.all([server.connect(st), client.connect(ct)]);
    try {
      const listed = await client.callTool({ name: 'list_methods', arguments: { category: 'mingli' } });
      const structured = listed.structuredContent as { categories: Array<{ methods: Array<{ id: string }> }> };
      const ids = structured.categories.flatMap((c) => c.methods.map((m) => m.id));
      assert.ok(ids.includes('fortune'), 'MCP router 的 mingli 分类应包含 fortune');
    } finally {
      await client.close();
      await server.close();
    }
  });

  test('SSOT 方法注册表完整覆盖全部 48 种术数且无遗漏或重复', () => {
    const registered = METHOD_CATEGORY_GROUPS.flatMap((group) => group.methods);
    const missing = methodIds.filter((id) => !registered.includes(id));
    const extra = registered.filter((id) => !methodIds.includes(id));
    const duplicates = registered.filter((id, idx) => registered.indexOf(id) !== idx);
    assert.deepEqual(missing, []);
    assert.deepEqual(extra, []);
    assert.deepEqual(duplicates, []);
  });

  test('PromptProfile 源头分档：默认 standard 无损保留，audit 保留原貌，agent 源头直出紧凑纯事实', async () => {
    assert.equal(resolveEffectivePromptProfile(undefined), 'standard');
    assert.equal(resolveEffectivePromptProfile({ detailMode: 'full' }), 'audit');
    assert.equal(resolveEffectivePromptProfile({ detailMode: 'compact' }, 'agent'), 'agent');

    const sample = {
      text: '【任务】\n按盘分析。\n\n【说明】\n排盘采用精密节气历表；完整资料见结构化结果。\n\n【解读与交付契约】\n不要重算。',
    };
    const std = applyPromptProfileToPrompt(sample, 'standard');
    assert.ok(!std.text?.includes('完整资料见结构化结果'));
    assert.ok(std.text?.includes('【任务】'));

    const audit = applyPromptProfileToPrompt(sample, 'audit');
    assert.equal(audit.text, sample.text);

    const agent = applyPromptProfileToPrompt(sample, 'agent');
    assert.ok(!agent.text?.includes('【解读与交付契约】'));

    const agentRes = (await calculate('bazi', webExamples.bazi, {
      promptProfile: 'agent',
      promptGuidance: { enableContract: true, replyStyle: 'standard' },
    })) as { prompt: { text: string } };
    assert.equal(agentRes.prompt.text.includes('【解读与交付契约】'), false);
    assert.equal(agentRes.prompt.text.includes('【顶部任务锚点】'), false);
    assert.ok(agentRes.prompt.text.includes('【四柱】') && agentRes.prompt.text.includes('【用神裁定与落位】'));

    const ultraRes = (await calculate('bazi', webExamples.bazi, {
      promptProfile: 'ultra-compact',
      promptGuidance: { enableContract: true, replyStyle: 'standard' },
    })) as { prompt: { text: string } };
    assert.ok(ultraRes.prompt.text.includes('【解读与交付契约】'), 'ultra-compact 应携带精简交付契约');
    assert.match(ultraRes.prompt.text, /## 核心结论/);

    const astroGuardrails = buildAgentMethodGuardrails('astrolabe', '【西洋星盘本命】');
    assert.match(astroGuardrails, /不混入中式神煞/);
  });

  test('含古籍切回标准时剥离全部 8 类典籍与来源段落，字数严格下降', async () => {
    const headers = [
      '【典籍片段】',
      '【典籍参考】',
      '【典籍依据参考】',
      '【卦爻辞辅助资料】',
      '【经典依据】',
      '【经典资料摘要】',
      '【传统资料】',
      '【来源说明】',
    ];
    const sampleWithAllClassicsHeaders = [
      '【盘面】\n主卦泽雷随，变卦水雷屯。',
      ...headers.map((header) => `${header}\n${header.slice(1, -1)}示例内容。`),
      '【问题】\n这件事走势如何？',
    ].join('\n\n');

    const withClassics = distillPromptForUser(sampleWithAllClassicsHeaders, { includeClassics: true });
    const standardText = distillPromptForUser(sampleWithAllClassicsHeaders, { includeClassics: false });

    assert.ok(
      standardText.length < withClassics.length,
      `切回标准应严格短于含古籍 (${standardText.length} < ${withClassics.length})`,
    );
    for (const header of headers) {
      assert.ok(withClassics.includes(header), `含古籍档位应保留 ${header}`);
      assert.equal(standardText.includes(header), false, `标准档位应剥离 ${header}`);
    }
    assert.ok(standardText.includes('【盘面】') && standardText.includes('【问题】'));
  });

  test('distillPromptForBrief 深度精简核心术数并保留核心盘面、护栏契约与问题', async () => {
    const keys = ['bazi', 'ziwei', 'xiaoliuren', 'meihua', 'liuyao', 'qimen', 'astrolabe', 'lenormand', 'tarot', 'vedic', 'almanac'] as const;
    const briefs = new Map<string, string>();
    const fixtures = {
      liuyao: { ...webExamples.liuyao, liuyao: { method: 'manual', yaos: [6, 7, 8, 9, 7, 8] } },
      tarot: { ...webExamples.tarot, tarot: { spread: 'three', manualCards: [1, 2, 3].map((id) => ({ id, reversed: false })) } },
      lenormand: { ...webExamples.lenormand, lenormand: { spread: 'three', manualCardIds: [1, 2, 3] } },
    };
    for (const m of keys) {
      const fixture = m === 'liuyao' || m === 'tarot' || m === 'lenormand' ? fixtures[m] : webExamples[m];
      const res = (await calculate(m, { ...fixture, currentTime: '2025-01-01T00:00:00Z' }, {
        promptGuidance: { enableContract: true, replyStyle: 'standard' },
      })) as { prompt: { text: string } };
      const std = distillPromptForUser(res.prompt.text, { includeClassics: false });
      const brief = distillPromptForBrief(res.prompt.text);
      const maxRatio = std.length >= 2000 ? 0.72 : 0.90;
      assert.ok(
        brief.length < std.length * maxRatio,
        `${m}: 精简(${brief.length}) 应低于 标准(${std.length}) 的 ${Math.round(maxRatio * 100)}%`,
      );
      assert.ok(brief.length > 100, `${m}: 精简结果不应过度截断 (${brief.length})`);
      assert.ok(brief.includes('【解读与交付契约】'), `${m}: 精简档应保留浓缩交付契约`);
      assert.ok(splitPromptIntoSystemAndUser(brief).system, `${m}: 精简档应正常拆出 system 指令`);
      briefs.set(m, brief);
    }

    const baziBrief = briefs.get('bazi')!;
    assert.ok(baziBrief.includes('【四柱】') && baziBrief.includes('【用神裁定与落位】') && baziBrief.includes('【问题】'));

    const xlrBrief = briefs.get('xiaoliuren')!;
    assert.ok(xlrBrief.includes('【占卜资料】') && xlrBrief.includes('【问题】'));

    const meihuaBrief = briefs.get('meihua')!;
    assert.ok(meihuaBrief.includes('【取数与卦象】') && meihuaBrief.includes('【体用与阶段】') && meihuaBrief.includes('【问题】'));
    assert.equal(meihuaBrief.includes('万物属类'), false, '梅花精简版应裁掉大段万物属类');

    const ziweiBrief = briefs.get('ziwei')!;
    assert.ok(ziweiBrief.includes('【本命十二宫】') && ziweiBrief.includes('【问题】'));

    // 精简档必须守住高风险现实边界、多候选考时边界、运势规范以及八宅星宫生克
    const healthBrief = distillPromptForTier((await calculate('bazi', {
      ...webExamples.bazi,
      question: '最近身体生病要不要做手术和炒股投资？',
      currentTime: '2026-06-15T04:00:00Z',
    }, { promptGuidance: { enableContract: true, replyStyle: 'standard' } })).prompt.text, 'brief');
    assert.match(healthBrief, /高风险现实领域边界/);

    const { referenceTime: _ref, ...baziBase } = webExamples.bazi as Record<string, unknown>;
    const unknownBrief = distillPromptForTier((await calculate('bazi', {
      ...(baziBase as typeof webExamples.bazi),
      birth: { calendar: 'solar', year: 1995, month: 6, day: 15, clock: { kind: 'unknown' }, timezone: 8 },
      currentTime: '2026-06-15T04:00:00Z',
    }, { promptGuidance: { enableContract: true, replyStyle: 'standard' } })).prompt.text, 'brief');
    assert.match(unknownBrief, /多候选考时：不私自选盘/);
    assert.match(unknownBrief, /用[^\n·]+·喜/);
    assert.doesNotMatch(unknownBrief, /基础有利方向/);

    const fortuneBrief = distillPromptForTier((await calculate('fortune', {
      ...webExamples.fortune,
      currentTime: '2026-06-15T04:00:00Z',
    }, { promptGuidance: { enableContract: true, replyStyle: 'standard' } })).prompt.text, 'brief');
    assert.equal(fortuneBrief.includes('【AI 报告输出规范】'), false);
    assert.match(fortuneBrief, /行动与避坑/);

    const bazhaiBrief = distillPromptForTier((await calculate('bazhai', {
      ...webExamples.bazhai,
      currentTime: '2026-06-15T04:00:00Z',
    }, { promptGuidance: { enableContract: true, replyStyle: 'standard' } })).prompt.text, 'brief');
    assert.ok(bazhaiBrief.includes('【星宫生克】') && bazhaiBrief.length > 300);
  });

  test('distillPromptForTier 典籍档对典籍控量去重并联动专业详尽结构，且不覆盖自定义或专有格式', async () => {
    for (const method of ['qimen', 'ziwei', 'meihua', 'minglu'] as const) {
      const res = (await calculate(method, {
        ...webExamples[method],
        currentTime: '2026-06-15T04:00:00Z',
        prompt: { includeClassics: true },
      }, { promptGuidance: { enableContract: true, replyStyle: 'standard' } })) as { prompt: { text: string } };
      const rawDeep = distillPromptForUser(res.prompt.text, { includeClassics: true });
      const tieredDeep = distillPromptForTier(res.prompt.text, 'deep');
      assert.ok(tieredDeep.length < rawDeep.length, `${method}: 典籍档控量去重后应短于原始版本`);
      assert.match(tieredDeep, /原典节录：「/);
      assert.doesNotMatch(tieredDeep, /https?:\/\//);
      assert.match(tieredDeep, /输出格式（专业详尽）/);
    }

    // 自定义框架与固定专有格式（如八宅/运势）不被专业详尽通用模板覆盖
    const customRes = (await calculate('bazi', {
      ...webExamples.bazi,
      currentTime: '2026-06-15T04:00:00Z',
      prompt: { includeClassics: true },
    }, { promptGuidance: { enableContract: true, replyStyle: 'standard', customFramework: '第一步看强弱\n第二步看行运' } })) as { prompt: { text: string } };
    const customDeep = distillPromptForTier(customRes.prompt.text, 'deep');
    assert.match(customDeep, /【用户自定义规则框架】/);
    assert.doesNotMatch(customDeep, /输出格式（专业详尽）/);

    for (const fixedMethod of ['bazhai', 'fortune'] as const) {
      const fixedRes = (await calculate(fixedMethod, {
        ...webExamples[fixedMethod],
        currentTime: '2026-06-15T04:00:00Z',
        prompt: { includeClassics: true },
      }, { promptGuidance: { enableContract: true, replyStyle: 'standard' } })) as { prompt: { text: string } };
      const fixedDeep = distillPromptForTier(fixedRes.prompt.text, 'deep');
      assert.doesNotMatch(fixedDeep, /输出格式（专业详尽）/);
    }
  });

  test('MULTI_NATAL_METHODS 提示词契约：calculate 与 reprompt 中 minglu/fortune/未知时辰 bazi-ziwei 与 instant mixed 不再下发无条件共振指令', async () => {
    const guidanceOpts = {
      promptGuidance: { enableContract: true, replyStyle: 'standard' as const },
    };
    const extractContract = (text: string) => text.split('【解读与交付契约】')[1] ?? '';

    // 1. minglu 无紫微（仅八字+西洋星盘+八宅）：calculate + reprompt 均不得出现无条件共振/跨盘对照指令
    const mingluNoZiwei = (await calculate(
      'minglu',
      {
        question: '请看事业发展与财运方向',
        gender: 'female',
        birth: {
          calendar: 'solar',
          year: 1995,
          month: 6,
          day: 15,
          clock: { kind: 'exact', hour: 10, minute: 30, second: 0 },
          timezone: 8,
        },
        location: { longitude: 116.4, latitude: 39.9, locationName: '北京市' },
        include: { ziwei: false, astrolabe: true, bazhai: true },
        prompt: { includeClassics: false },
      },
      guidanceOpts,
    )) as { method: 'minglu'; currentTime: string; data: unknown; prompt: { text: string } };

    const mingluNoZiweiContract = extractContract(mingluNoZiwei.prompt.text);
    assert.ok(mingluNoZiweiContract.length > 0);
    assert.doesNotMatch(mingluNoZiweiContract, /跨盘对照|同向共振与分歧|共振点/);
    assert.match(mingluNoZiweiContract, /禁跨范式自创映射、投票或合分/);
    assert.match(mingluNoZiweiContract, /无法比较\/依据不足/);

    const mingluNoZiweiRe = (await reprompt(
      {
        method: 'minglu',
        question: '再看看财运和守财边界',
        result: mingluNoZiwei,
        prompt: { includeClassics: false },
      },
      guidanceOpts,
    )) as { prompt: { text: string } };
    const mingluNoZiweiReContract = extractContract(mingluNoZiweiRe.prompt.text);
    assert.doesNotMatch(mingluNoZiweiReContract, /跨盘对照|同向共振与分歧|共振点/);
    assert.match(mingluNoZiweiReContract, /无法比较\/依据不足/);
    assert.equal(mingluNoZiweiRe.prompt.text.includes('【典籍片段】'), false);

    // 2. minglu 同确切出生时刻含八字+紫微+星盘：保留八字×紫微结构化互证，不泄露 crossSystemBalance
    const mingluExactPair = (await calculate(
      'minglu',
      {
        question: '请看事业发展方向',
        gender: 'female',
        birth: {
          calendar: 'solar',
          year: 1995,
          month: 6,
          day: 15,
          clock: { kind: 'exact', hour: 10, minute: 30, second: 0 },
          timezone: 8,
        },
        location: { longitude: 116.4, latitude: 39.9, locationName: '北京市' },
        include: { ziwei: true, astrolabe: true, bazhai: false },
        prompt: { includeClassics: false },
      },
      guidanceOpts,
    )) as { prompt: { text: string } };
    assert.match(mingluExactPair.prompt.text, /【八字×紫微专用结构化互证（同确切出生时刻）】/);
    const mingluExactContract = extractContract(mingluExactPair.prompt.text);
    assert.doesNotMatch(mingluExactContract, /跨盘对照|同向共振与分歧|共振点|crossSystemBalance/);
    assert.match(mingluExactContract, /八字×紫微/);

    // 3. fortune：calculate + reprompt 均不得收到无条件跨盘对照/共振指令
    const fortuneRes = (await calculate(
      'fortune',
      {
        ...webExamples.fortune,
        question: '近期事业和财运走势如何',
      },
      guidanceOpts,
    )) as { method: 'fortune'; currentTime: string; data: unknown; prompt: { text: string } };
    const fortuneContract = extractContract(fortuneRes.prompt.text);
    assert.doesNotMatch(fortuneContract, /跨盘对照|同向共振与分歧|共振点/);
    assert.match(fortuneContract, /依据不足\/无法比较/);
    assert.match(fortuneContract, /自创跨体系映射或另行合分/);

    const fortuneRe = (await reprompt(
      {
        method: 'fortune',
        question: '再看看感情与关系磨合',
        result: { method: 'fortune', currentTime: fortuneRes.currentTime, data: fortuneRes.data },
      },
      guidanceOpts,
    )) as { prompt: { text: string } };
    const fortuneReContract = extractContract(fortuneRe.prompt.text);
    assert.doesNotMatch(fortuneReContract, /跨盘对照|同向共振与分歧|共振点/);
    assert.match(fortuneReContract, /依据不足\/无法比较/);

    // 4. 未知时辰 bazi-ziwei：calculate + reprompt（含未选候选与选定单一候选）均禁止挑候选凑互证
    const bzUnknown = (await calculate(
      'bazi-ziwei',
      {
        question: '请看事业发展方向',
        gender: 'female',
        birth: {
          calendar: 'solar',
          year: 2024,
          month: 2,
          day: 4,
          clock: { kind: 'unknown' },
          timezone: 8,
        },
        prompt: { includeClassics: false },
      },
      guidanceOpts,
    )) as { method: 'bazi-ziwei'; currentTime: string; data: unknown; prompt: { text: string } };
    const bzUnknownContract = extractContract(bzUnknown.prompt.text);
    assert.doesNotMatch(bzUnknownContract, /跨盘对照|同向共振与分歧|共振点/);
    assert.match(bzUnknownContract, /严禁私自选盘|不私自选盘/);

    const bzUnknownRe = (await reprompt(
      {
        method: 'bazi-ziwei',
        question: '如果看事业，哪个方向更合适',
        result: { method: 'bazi-ziwei', currentTime: bzUnknown.currentTime, data: bzUnknown.data },
        prompt: { candidateIndex: 0, includeClassics: false },
      },
      guidanceOpts,
    )) as { prompt: { text: string } };
    const bzUnknownReContract = extractContract(bzUnknownRe.prompt.text);
    assert.doesNotMatch(bzUnknownReContract, /跨盘对照|同向共振与分歧|共振点/);
    assert.match(bzUnknownReContract, /严禁私自选盘|不私自选盘/);

    // 5. 精确双盘 bazi-ziwei：保留结构化互证，且契约不泄露 crossSystemBalance
    const bzExact = (await calculate(
      'bazi-ziwei',
      {
        question: '请看事业发展方向',
        gender: 'female',
        birth: {
          calendar: 'solar',
          year: 1995,
          month: 6,
          day: 15,
          clock: { kind: 'exact', hour: 10, minute: 30, second: 0 },
          timezone: 8,
        },
        prompt: { includeClassics: false },
      },
      guidanceOpts,
    )) as { method: 'bazi-ziwei'; currentTime: string; data: unknown; prompt: { text: string } };
    assert.match(bzExact.prompt.text, /【跨体系互证与制衡】/);
    const bzExactContract = extractContract(bzExact.prompt.text);
    assert.doesNotMatch(bzExactContract, /跨盘对照|同向共振与分歧|共振点|crossSystemBalance/);
    assert.match(bzExactContract, /八字×紫微/);

    const bzExactRe = (await reprompt(
      {
        method: 'bazi-ziwei',
        question: '请看财运边界',
        result: { method: 'bazi-ziwei', currentTime: bzExact.currentTime, data: bzExact.data },
        prompt: { includeClassics: false },
      },
      guidanceOpts,
    )) as { prompt: { text: string } };
    assert.match(bzExactRe.prompt.text, /【跨体系互证与制衡】/);
    assert.doesNotMatch(extractContract(bzExactRe.prompt.text), /crossSystemBalance/);

    // 6. instant mixed：不触发跨体系投票或合分
    const instantMixedGuidance = buildPromptGuidance(
      'instant',
      '现在问事业与合作前景',
      '【即时四柱与即时紫微】当前时刻盘面',
      { enableContract: true, replyStyle: 'standard' },
    );
    assert.doesNotMatch(instantMixedGuidance, /跨盘对照|同向共振与分歧|共振点/);
    assert.match(instantMixedGuidance, /禁跨体系自创映射、投票或合分/);
  });

  test('各引擎强类型 build*PromptMeta 与 finalizeMethodPrompt 准确识别 timingMode/synastry/qimen-lifetime/vedic 状态，且古籍标题集合完全一致', async () => {
    const mingluEmpty = {
      bazi: {} as Parameters<typeof buildMingluPromptMeta>[0]['bazi'],
      ziwei: null,
      crossSynthesis: { baziZiweiCorroboration: null } as unknown as Parameters<typeof buildMingluPromptMeta>[0]['crossSynthesis'],
    };
    assert.equal(buildMingluPromptMeta({ ...mingluEmpty, timingMode: 'natal' }).hasTiming, false);
    assert.equal(
      buildMingluPromptMeta(
        { ...mingluEmpty, timingMode: 'natal', bazi: { located: {} } as Parameters<typeof buildMingluPromptMeta>[0]['bazi'] },
        { referenceTime: '2026-06-15T04:00:00Z' },
      ).hasTiming,
      false,
    );
    assert.equal(
      buildMingluPromptMeta(
        { ...mingluEmpty, timingMode: 'natal', bazi: { located: {} } as Parameters<typeof buildMingluPromptMeta>[0]['bazi'] },
        { referenceTime: '2026-06-15T04:00:00Z' },
        'auto',
      ).hasTiming,
      true,
    );
    assert.equal(
      buildMingluPromptMeta(
        { ...mingluEmpty, timingMode: 'years', bazi: { located: {} } as Parameters<typeof buildMingluPromptMeta>[0]['bazi'] },
        { referenceTime: '2026-06-15T04:00:00Z' },
        'natal',
      ).hasTiming,
      false,
    );
    assert.equal(buildMingluPromptMeta({ ...mingluEmpty, timingMode: 'years' }).hasTiming, false);
    assert.equal(
      buildMingluPromptMeta({ ...mingluEmpty, timingMode: 'years', bazi: { located: {} } as Parameters<typeof buildMingluPromptMeta>[0]['bazi'] }).hasTiming,
      true,
    );
    assert.equal(buildZiweiPromptMeta({ unknown: undefined } as unknown as Parameters<typeof buildZiweiPromptMeta>[0]).uncertainTime, false);
    assert.equal(buildZiweiPromptMeta({ unknown: { candidates: [] } } as unknown as Parameters<typeof buildZiweiPromptMeta>[0]).uncertainTime, true);
    assert.equal(
      buildMingluPromptMeta({ ...mingluEmpty, ziwei: { unknown: undefined } as unknown as Parameters<typeof buildMingluPromptMeta>[0]['ziwei'] }).uncertainTime,
      false,
    );
    assert.equal(isExactCrossBalance({ crossSystemBalance: { dataStatus: 'complete', incomparable: [] } }), true);
    assert.equal(isExactCrossBalance({ crossSystemBalance: { dataStatus: 'complete', incomparable: ['x'] } }), false);
    const explicitPrompt = finalizeMethodPrompt('minglu', { text: '【测试盘面】\n【问题】\n测试' }, {
      question: '测试',
      inputSource: { referenceTime: '2026-06-15T04:00:00Z' },
      promptMeta: { uncertainTime: false, hasTiming: false, isPaginated: false, hasExactCrossBalance: false },
      context: { promptGuidance: { enableContract: true, replyStyle: 'standard' } },
    }).prompt;
    assert.match(explicitPrompt.text, /缺时间推演数据时/);
    assert.equal(
      buildBaziSynastryPromptMeta({ input: {}, compatibility: { annualSync: { years: [] } } } as unknown as Parameters<typeof buildBaziSynastryPromptMeta>[0]).hasTiming,
      false,
    );
    assert.equal(
      buildZiweiSynastryPromptMeta({ input: {}, annualSync: { years: [] } } as unknown as Parameters<typeof buildZiweiSynastryPromptMeta>[0]).hasTiming,
      false,
    );
    assert.equal(
      buildAstrolabeSynastryPromptMeta({ input: {}, transits: {} } as unknown as Parameters<typeof buildAstrolabeSynastryPromptMeta>[0]).hasTiming,
      true,
    );
    assert.equal(
      buildQimenLifetimePromptMeta(
        { dynamicFacts: [{}], stages: [{}] } as unknown as Parameters<typeof buildQimenLifetimePromptMeta>[0],
        { periodRange: { startDate: '2026-01-01', endDate: '2026-01-03' } },
        { scope: 'natal' },
      ).hasTiming,
      false,
    );
    assert.equal(
      buildQimenLifetimePromptMeta(
        { dynamicFacts: [{}] } as unknown as Parameters<typeof buildQimenLifetimePromptMeta>[0],
        {},
        { scope: 'full' },
      ).hasTiming,
      true,
    );
    assert.equal(
      buildQimenLifetimePromptMeta(
        { birthRange: { startTimestamp: 0 }, stages: [], dynamicFacts: null } as unknown as Parameters<typeof buildQimenLifetimePromptMeta>[0],
      ).uncertainTime,
      true,
    );
    assert.equal(buildVedicPromptMeta({ dashas: {} } as unknown as Parameters<typeof buildVedicPromptMeta>[0]).hasTiming, true);
    assert.equal(buildVedicPromptMeta({ gochara: {} } as unknown as Parameters<typeof buildVedicPromptMeta>[0]).hasTiming, true);

    const guidanceOpts = { promptGuidance: { enableContract: true, replyStyle: 'standard' as const } };
    const qimenRangeRes = (await calculate('qimen-lifetime', {
      question: '出生时段待定，请看格局',
      birth: { year: 2024, month: 2, day: 19, hour: 11, minute: 24, second: 48, timezone: 8 },
      birthRange: { start: '2024-02-19T11:24:48+08:00', end: '2024-02-19T11:24:52+08:00' },
    }, guidanceOpts)) as { prompt: { text: string } };
    assert.match(qimenRangeRes.prompt.text, /多候选考时/);

    const qimenNatalRes = (await calculate('qimen-lifetime', {
      question: '只看本命盘结构',
      birth: { year: 1990, month: 5, day: 15, hour: 10, minute: 30, second: 0, timezone: 8 },
      periodRange: { startDate: '2026-01-01', endDate: '2026-01-03' },
      prompt: { scope: 'natal' },
    }, guidanceOpts)) as { prompt: { text: string } };
    assert.match(qimenNatalRes.prompt.text, /缺时间推演数据时/);

    const vedicRes = (await calculate('vedic', webExamples.vedic, guidanceOpts)) as { prompt: { text: string } };
    assert.doesNotMatch(vedicRes.prompt.text, /缺时间推演数据时/);

    for (const header of CLASSICS_DROP_HEADERS) {
      assert.ok(CLASSICS_EVIDENCE_HEADER.test(header), `CLASSICS_EVIDENCE_HEADER 应匹配 ${header}`);
    }
  });

  const now = '2026-05-15T04:00:00Z';

  test('R9 八字精确盘：交脱换运预警、消除空参互斥块、单段时辰补齐夏令时与当前大运流月', async () => {
    const exactRes = await calculate('bazi', {
      question: '近期事业与感情运势如何？',
      currentTime: now,
      gender: 'male',
      birth: { year: 1990, month: 5, day: 15, clock: { kind: 'exact', hour: 14, minute: 30, second: 0 }, timezone: 8 },
    });
    assert.match(exactRes.prompt.text, /交脱（北京）:2027-08-05 23:06:00 甲申→乙酉/);
    assert.match(exactRes.prompt.text, /2026丙午\([^)]*?(?:刑年|合时)/);
    assert.doesNotMatch(exactRes.prompt.text, /不得虚构流年、流月、流日或流时/);

    const shichen1990 = await calculate('bazi', {
      question: '近期事业与感情运势如何？',
      currentTime: now,
      gender: 'male',
      birth: { year: 1990, month: 5, day: 15, clock: { kind: 'shichen', index: 7 }, timezone: 8 },
    });
    assert.match(shichen1990.prompt.text, /中国大陆历史夏令时（1986–1991 年/);
    assert.match(shichen1990.prompt.text, /甲申\(第3步·当前/);
    assert.match(shichen1990.prompt.text, /近期流月（按月初节气/);
    assert.doesNotMatch(shichen1990.prompt.text, /排除 \d+ 秒/);

    const unknownAdult = await calculate('bazi', {
      question: '不知时辰，看看事业和婚姻如何？',
      currentTime: now,
      gender: 'male',
      birth: { year: 1990, month: 5, day: 15, clock: { kind: 'unknown' }, timezone: 8 },
    });
    const fullText = unknownAdult.prompt.text;
    const section = fullText.split('【参考大运（按年月日柱分列）】\n')[1]?.split('\n\n')[0];
    assert.ok(section);
    const tracks = section.split('\n').filter(line => line.startsWith('- 庚午年'));
    assert.equal(tracks.length, 2);
    for (const track of tracks) {
      assert.deepEqual(track.split('）：')[1].split('→').map(token => token.slice(0, 2)),
        ['壬午', '癸未', '甲申', '乙酉', '丙戌', '丁亥', '戊子', '己丑', '庚寅', '辛卯', '壬辰', '癸巳']);
      assert.match(track, /甲申\(第3步·当前/u);
    }
    const groups = section.split('［庚午年辛巳月').slice(1);
    assert.equal(groups.length, tracks.length);
    for (const group of groups) {
      assert.deepEqual(group.match(/2026丙午|2027丁未|2028戊申/gu), ['2026丙午', '2027丁未', '2028戊申']);
      assert.equal(group.match(/\[北京[^)]+\)/gu)?.length, 3);
      assert.match(group, /大运甲申.*交运未定.*大运乙酉/u);
    }
    // 原三柱与考时预算不变；晚子换日后，每组另有十二步大运、三年及三个秒级交运分段。
    assert.ok(fullText.length - section.length < 3800);
    assert.ok(fullText.length < 3800 + tracks.length * (12 * 15 + 3 * 60 + 3 * 40), `未知时辰总长异常 ${fullText.length}`);
    assert.match(unknownAdult.prompt.text, /纪元共同神煞：/);
    assert.match(unknownAdult.prompt.text, /调候基准：/);
    assert.match(unknownAdult.prompt.text, /标杆流年反推：/);
  });

  test('R9 紫微单段时辰晋升完整主线 & 未知时辰共性底座/等价底盘/大限收敛', async () => {
    const zwSingle = await calculate('ziwei', {
      question: '近期事业与感情运势如何？',
      currentTime: now,
      gender: 'male',
      birth: { year: 1990, month: 5, day: 15, clock: { kind: 'shichen', index: 7 }, timezone: 8 },
    });
    assert.equal(buildZiweiPromptMeta(zwSingle.data as any).uncertainTime, false);
    assert.equal(buildZiweiPromptMeta(zwSingle.data as any, undefined, now).hasTiming, true);
    assert.match(zwSingle.prompt.text, /【紫微指定时段说明】/);
    assert.match(zwSingle.prompt.text, /1986–1991 年中国大陆历史夏令时区间/);
    assert.match(zwSingle.prompt.text, /【本命十二宫】/);
    assert.match(zwSingle.prompt.text, /【本命飞星四化闭环】/);
    assert.match(zwSingle.prompt.text, /【运限动态与流年四化（压平精要）】/);
    assert.doesNotMatch(zwSingle.prompt.text, /多候选考时：不私自选盘/);

    const zwUnknown = await calculate('ziwei', {
      question: '不知时辰，看看事业和婚姻如何？',
      currentTime: now,
      gender: 'male',
      birth: { year: 1990, month: 5, day: 15, clock: { kind: 'unknown' }, timezone: 8 },
    });
    assert.equal(buildZiweiPromptMeta(zwUnknown.data as any).uncertainTime, true);
    assert.match(zwUnknown.prompt.text, /【局势要点】/);
    assert.match(zwUnknown.prompt.text, /【全天不变共性底座】/);
    assert.match(zwUnknown.prompt.text, /第4大限·本命「田宅」/);
    assert.match(zwUnknown.prompt.text, /【五行局等价主星底盘/);
    assert.match(zwUnknown.prompt.text, /【考时预聚类与定盘核验锚点】/);
    assert.doesNotMatch(zwUnknown.prompt.text, /排除 \d+ 秒/);

    const saved = JSON.parse(JSON.stringify(zwUnknown));
    const follow = await reprompt({ method: 'ziwei', result: saved, question: '追问婚姻', currentTime: now });
    assert.match(follow.prompt.text, /【考时预聚类与定盘核验锚点】/);
  });

  test('R9 八字×紫微合参去重修错 & 七政范围 user 档分支2差分收尾', async () => {
    const bzZw = await calculate('bazi-ziwei', {
      question: '事业和婚姻如何？',
      currentTime: now,
      gender: 'male',
      birth: { year: 1990, month: 5, day: 15, clock: { kind: 'exact', hour: 14, minute: 30, second: 0 }, timezone: 8 },
    });
    assert.ok(bzZw.prompt.text.length < 3400, `合参精简长度应 <3400，实际 ${bzZw.prompt.text.length}`);
    assert.match(bzZw.prompt.text, /近3年：2026丙午/);
    assert.doesNotMatch(bzZw.prompt.text, /近3年：1997丁丑/);
    assert.match(bzZw.prompt.text, /火贵格（夫妻见火星落陷）/);
    assert.doesNotMatch(bzZw.prompt.text, /火贵格叠见财帛武曲化权/);
    assert.match(bzZw.prompt.text, /同支旁注：八字时支「未」天乙与紫微子女「未」/);
    assert.match(bzZw.prompt.text, /命宫戌(?!.*命宫戌：)/s);

    const qzrRaw = await calculate('qizheng-range', {
      question: '这两小时整体怎么看？',
      currentTime: now,
      birth: { year: 2024, month: 2, day: 19, hour: 11, minute: 24, second: 48, timezone: 8, latitude: 39.9, longitude: 116.4 },
      range: { start: '2024-02-19T11:24:48+08:00', end: '2024-02-19T11:24:54+08:00' },
    });
    const qzrUser = distillPromptForUser(qzrRaw.prompt.text, { mode: 'user' });
    assert.match(qzrUser, /全区间覆盖 6 秒/);
    assert.doesNotMatch(qzrUser, /本页覆盖/);
    assert.match(qzrUser, /分支1[^\n]*太阴在申宫财帛/);
    assert.match(qzrUser, /分支2[^\n]*太阴在未宫兄弟/);
    assert.match(qzrUser, /百岁定式大限同起宫；实测洞微大限仍看命度/);
  });

  const FIXED_NOW = '2026-06-15T04:00:00.000Z';
  const PAST_NOW = '2020-06-15T04:00:00.000Z';
  const GUIDANCE = { enableContract: true, replyStyle: 'standard' as const };

  test('P0 #1: collectAstrolabeRange 与 collectQizhengRange 传递 currentTime，与 reprompt 逐字一致', async () => {
    const astroEx = webExamples['astrolabe-range'];
    const astroCol = await collectAstrolabeRange(
      { ...astroEx, currentTime: PAST_NOW },
      (page) => calculateAstrolabeRangeData(page),
      { context: { promptGuidance: GUIDANCE } },
    );
    const astroRep = await reprompt(
      { method: 'astrolabe-range', result: astroCol, question: astroEx.question, currentTime: PAST_NOW },
      { promptGuidance: GUIDANCE },
    );
    assert.equal(astroCol.prompt.text, astroRep.prompt.text);

    const qzEx = webExamples['qizheng-range'];
    const qzCol = await collectQizhengRange(
      { ...qzEx, currentTime: PAST_NOW },
      async (page) => (await calculate('qizheng-range', page)).data as Awaited<ReturnType<typeof calculate<'qizheng-range'>>>['data'],
      { context: { promptGuidance: GUIDANCE } },
    );
    const qzRep = await reprompt(
      { method: 'qizheng-range', result: qzCol, question: qzEx.question, currentTime: PAST_NOW },
      { promptGuidance: GUIDANCE },
    );
    assert.equal(qzCol.prompt.text, qzRep.prompt.text);
  });

  test('P0 #4: 印度占星学业焦点实算并按需输出 D24 二十四分盘（非空口提及）', async () => {
    const res = await calculate(
      'vedic',
      { ...webExamples.vedic, question: '今年考研学业运怎么样？', currentTime: FIXED_NOW },
      { promptGuidance: GUIDANCE },
    );
    assert.match(res.prompt.text, /按需高阶分盘（D24）/);
    assert.match(res.prompt.text, /二十四分盘/);
    assert.match(res.prompt.text, /D24第\d+宫/);
  });

  test('P1 #5 & P2 #18: 剥离古籍时完整保留分页【范围边界】并同步清理 deep 档残余原典措辞', async () => {
    const alm = await calculate(
      'almanac',
      {
        question: '选日子',
        topic: 'move',
        startDate: '2026-06-15',
        endDate: '2026-06-25',
        page: { offset: 0, limit: 3 },
        prompt: { includeClassics: true },
        currentTime: FIXED_NOW,
      },
      { promptGuidance: GUIDANCE },
    );
    assert.match(alm.prompt.text, /证据分层与古籍核验/);
    assert.match(alm.prompt.text, /范围边界：当前仅提供本页或所选局部范围盘面/);

    const distilled = distillPromptForUser(alm.prompt.text, { includeClassics: false });
    assert.doesNotMatch(distilled, /证据分层与古籍核验/);
    assert.match(distilled, /范围边界：当前仅提供本页或所选局部范围盘面/);

    const baziDeep = await calculate(
      'bazi',
      { ...webExamples.bazi, prompt: { includeClassics: true }, currentTime: FIXED_NOW },
      { promptGuidance: { enableContract: true, replyStyle: 'deep' } },
    );
    const baziDeepDistilled = distillPromptForUser(baziDeep.prompt.text, { includeClassics: false });
    assert.doesNotMatch(baziDeepDistilled, /【古籍/);
    assert.match(baziDeepDistilled, /【四柱】|【命局】|【八字】/);
  });

  test('P1 #6: minglu 在 timingMode=natal 与未知时辰下准确维护 hasTiming 并在显式 natal 追问下保持一致', async () => {
    const input = { ...webExamples.minglu, currentTime: FIXED_NOW };
    const natalFull = await calculate('minglu', input, { promptGuidance: GUIDANCE }, { timingMode: 'natal' });
    assert.match(natalFull.prompt.text, /缺时间推演数据时直说需补/);
    const repFull = await reprompt(
      { method: 'minglu', result: natalFull, question: input.question, currentTime: FIXED_NOW },
      { promptGuidance: GUIDANCE },
      { timingMode: 'natal' },
    );
    assert.equal(repFull.prompt.text, natalFull.prompt.text);

    const natalCompact = await executeCalculate({
      method: 'minglu',
      input,
      responseMode: 'compact',
      context: { promptGuidance: GUIDANCE },
      timingOptions: { timingMode: 'natal' },
    });
    const repTokenNatal = await reprompt(
      { repromptToken: natalCompact.repromptToken, question: input.question, currentTime: FIXED_NOW },
      { promptGuidance: GUIDANCE },
      { timingMode: 'natal' },
    );
    assert.equal(repTokenNatal.prompt.text, natalCompact.prompt.text);

    // Worker/default auto reprompt renders in auto mode with matching hasTiming contract
    const repTokenAuto = await reprompt(
      { repromptToken: natalCompact.repromptToken, question: input.question, currentTime: FIXED_NOW },
      { promptGuidance: GUIDANCE },
    );
    assert.doesNotMatch(repTokenAuto.prompt.text, /缺时间推演数据时直说需补/);

    // Unknown-time minglu has no timing data even in auto mode
    const unk = await calculate('minglu', {
      ...input,
      birth: { year: 1990, month: 5, day: 15, clock: { kind: 'unknown' as const }, timezone: 8 },
    }, { promptGuidance: GUIDANCE });
    assert.match(unk.prompt.text, /缺时间推演数据时直说需补/);
  });

  test('P1 #7: 范围占卜/皇极范围/姓名出生范围在 uncertainTime=true 时输出多分支与未定时辰约束', async () => {
    const r2h = { start: '2026-06-15T00:00:00+08:00', end: '2026-06-15T02:00:00+08:00' };
    const rangeCalls = [
      ['qimen', { range: r2h, question: '此事成否？' }],
      ['liuren', { range: r2h, question: '此事成否？' }],
      ['jinkoujue', { range: r2h, question: '此事成否？' }],
      ['liuyao', { range: r2h, question: '此事成否？' }],
      ['taiyi', { range: r2h, taiyi: { scope: 'hour' }, question: '局势如何？' }],
      ['huangji-jingshi', { range: r2h, huangji: { mode: 'datetime' }, question: '周期如何？' }],
    ] as const;

    for (const [method, payload] of rangeCalls) {
      const res = await calculate(method, { ...payload, currentTime: FIXED_NOW }, { promptGuidance: GUIDANCE });
      assert.match(res.prompt.text, /严禁私自选定单一分支/, `${method} range 应输出多分支防选盘约束`);
    }

    const br = { start: '2024-06-15T06:00:00+08:00', end: '2024-06-15T07:30:00+08:00' };
    const cn = await calculate('chinese-name', { fullName: '李知远', birthRange: br, question: '分析名字', currentTime: FIXED_NOW }, { promptGuidance: GUIDANCE });
    assert.match(cn.prompt.text, /多候选起名：出生时段未定不私选八字/);
    const cng = await calculate('chinese-naming', { surname: '李', birthRange: br, limit: 3, question: '起名建议', currentTime: FIXED_NOW }, { promptGuidance: GUIDANCE });
    assert.match(cng.prompt.text, /多候选起名：出生时段未定不私选八字/);
  });

  test('P1 #8: 非推运术数不输出“缺时间推演数据时直说需补”', async () => {
    const nonTimingCases = [
      ['instant', { type: 'bazi', question: '进展如何？' }],
      ['instant', { type: 'ziwei', question: '进展如何？' }],
      ['instant', { type: 'bazi-ziwei', question: '进展如何？' }],
      ['instant', { type: 'astrolabe', observer: { latitude: 39.9, longitude: 116.4, timezone: 8 }, question: '进展如何？' }],
      ['instant', { type: 'qizheng', observer: { latitude: 39.9, longitude: 116.4, timezone: 8 }, question: '进展如何？' }],
      ['chinese-name', webExamples['chinese-name']],
      ['chinese-naming', webExamples['chinese-naming']],
      ['bazi-reverse', webExamples['bazi-reverse']],
      ['bazhai', webExamples.bazhai],
      ['xuankong', webExamples.xuankong],
      ['residential', webExamples.residential],
      ['suyao', webExamples.suyao],
    ] as const;

    for (const [method, input] of nonTimingCases) {
      const res = await calculate(method, { ...input, currentTime: FIXED_NOW }, { promptGuidance: GUIDANCE });
      assert.doesNotMatch(res.prompt.text, /缺时间推演数据时直说需补/, `${method} 不应误带缺时间推演提示`);
      assert.doesNotMatch(buildAgentMethodGuardrails(method, res.prompt.text), /缺时间推演数据时直说需补/, `${method} agent guardrails 不应误带缺时间推演提示`);
    }
  });

  test('P1 #10 & P1 #14: almanac 契约仅含择日文案；instant bazi-ziwei 准确识别且不提“同确切出生时刻”', async () => {
    const alm = await calculate('almanac', { ...webExamples.almanac, currentTime: FIXED_NOW }, { promptGuidance: GUIDANCE });
    assert.match(alm.prompt.text, /优选日期与可用吉时/);
    assert.doesNotMatch(alm.prompt.text, /优先安全吉位|争议位|落地的布置/);

    assert.equal(resolveInstantKind('', { instantType: 'bazi-ziwei' }), 'mixed');
    assert.equal(resolveInstantKind('', { instantType: 'both' }), 'mixed');
    const inst = await calculate('instant', { type: 'bazi-ziwei', question: '这件事近期如何？', currentTime: FIXED_NOW }, { promptGuidance: GUIDANCE });
    assert.doesNotMatch(inst.prompt.text, /同确切出生时刻/);
    assert.match(inst.prompt.text, /即时多体系：按已算即时体系分述/);
    assert.match(inst.prompt.text, /无法比较\/依据不足/);
  });

  test('核心收口不变量: 日月年家奇门不泄露时干、user 精简版去离线快照校验与裸 Z 时间', async () => {
    for (const [scope, expectedHost] of [['day', '日干/值符/值使'], ['month', '月干/值符/值使'], ['year', '年干/值符/值使']] as const) {
      const qm = await calculate(
        'qimen',
        { qimen: { scope, timeStandard: 'civil', timezone: 8 }, question: '整体形势如何？', currentTime: FIXED_NOW },
        { promptGuidance: GUIDANCE },
      );
      assert.match(qm.prompt.text, new RegExp(`${expectedHost}/事项用神落宫`));
      assert.doesNotMatch(qm.prompt.text, /日干\/时干\/事项用神落宫/);
    }
    const tarot = await calculate('tarot', webExamples.tarot, { promptGuidance: GUIDANCE });
    const tarotUser = distillPromptForUser(tarot.prompt.text, { includeClassics: false, mode: 'user' });
    assert.doesNotMatch(tarotUser, /【离线快照校验】/);
    for (const method of ['bazi', 'minglu', 'liuyao', 'meihua'] as const) {
      const res = await calculate(method, { ...webExamples[method], currentTime: FIXED_NOW }, { promptGuidance: GUIDANCE });
      const user = distillPromptForUser(res.prompt.text, { includeClassics: false, mode: 'user' });
      assert.doesNotMatch(user, /T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z/, `${method} user 应清净本地时间`);
    }
  });
});

describe("prompt s tier accuracy", () => {
  const PURE_LOOKUP_METHODS = new Set(['calendar', 'zhouyi', 'character-query']);

  const RAW_FORBIDDEN_LITERALS = [
    'undefined',
    'NaN',
    '资料不足',
    '未判定',
    '非最终用神',
    '非最终喜忌',
    '并非最终用神',
    'applyChinaDst',
    'timeZoneId',
    'tyme4ts',
    'includeAsteroids',
    'maxAspects',
    'referenceTime',
    '[object Object]',
    'points.sun.longitude',
    'includeTimeline',
    'crossSystemBalance',
  ];

  const RAW_FORBIDDEN_REGEXPS: ReadonlyArray<{ label: string; pattern: RegExp }> = [
    { label: 'placidus', pattern: /\bplacidus\b/i },
    { label: 'whole_sign', pattern: /\bwhole_sign\b/i },
    { label: 'lichun', pattern: /\blichun\b/i },
    { label: 'next-day', pattern: /\bnext-day\b/i },
    { label: 'exact-instant', pattern: /\bexact-instant\b/i },
    { label: 'normal', pattern: /\bnormal\b/i },
    { label: 'forward', pattern: /\bforward\b/i },
    { label: 'decadalGanzhi', pattern: /\bdecadalGanzhi\b/i },
    { label: 'movingCount', pattern: /\bmovingCount\b/i },
    { label: '裸JSON键', pattern: /"(?:start|pillars|birthRange)":|"kind":\s*"delta_t_uncertain"/ },
    { label: '空括号', pattern: /\(\)|（）/ },
    { label: '性别拼接缺分隔符', pattern: /性别：[男女]出生时间/ },
    { label: '基准布尔值泄漏', pattern: /基准\s*true/i },
  ];

  test('底层源头直出 S 级守卫（单轮 48 术数扫描）：零工程脏词、零英文参数、零重复标题、置顶摘要且不吞问题', async () => {
    for (const method of methodIds) {
      const res = (await calculate(method, webExamples[method], {
        promptGuidance: { enableContract: true, replyStyle: 'standard' },
      })) as {
        summary?: { title?: string; tags?: string[]; lines?: string[] };
        prompt: { text: string };
      };

      const summaryTexts = [
        res.summary?.title ?? '',
        ...(res.summary?.tags ?? []),
        ...(res.summary?.lines ?? []),
      ].filter(Boolean);
      for (const sText of summaryTexts) {
        assert.equal(sText.includes('[object Object]'), false, `${method} summary 不得包含 [object Object]`);
        assert.equal(/\bplacidus\b/i.test(sText), false, `${method} summary 不得漏出英文 placidus`);
        assert.equal(/\b(?:sound-rhythm|animal-plant|historical-era)\b/.test(sText), false, `${method} summary 不得漏出英文表名`);
        assert.equal(/"(?:start|pillars|kind)":/.test(sText), false, `${method} summary 不得漏出裸 JSON`);
      }

      const raw = res.prompt.text;
      assert.doesNotMatch(raw, /本次没有可核验的古籍原文/, `${method} 默认不含古籍时不应输出空古籍声明`);
      const cIdx = raw.indexOf('【解读与交付契约】');
      if (cIdx >= 0) {
        assert.doesNotMatch(raw.slice(cIdx), /###|\*\*/, `${method} 交付契约不应含原始 ### 或 ** 符号`);
      }

      const dist = distillPromptForUser(raw, { includeClassics: false });
      if (raw.includes('【问题】') || raw.includes('【用户具体问题】')) {
        assert.ok(dist.includes('【问题】') || dist.includes('【用户具体问题】'), `${method}: 精炼后不应丢失用户问题段落`);
      }

      for (const variant of [
        { label: '原始直出', text: raw },
        { label: '精炼展示', text: dist },
      ]) {
        const headers = [...variant.text.matchAll(/^【([^】]+)】/gm)].map((match) => match[1]);
        const dupHeaders = headers.filter((header, index) => headers.indexOf(header) !== index);
        assert.deepEqual(dupHeaders, [], `${method}[${variant.label}] 不应出现重复段落标题: ${dupHeaders.join(', ')}`);

        for (const forbidden of RAW_FORBIDDEN_LITERALS) {
          assert.equal(
            variant.text.includes(forbidden),
            false,
            `${method}[${variant.label}] 不应出现低质/内部/英文残留「${forbidden}」`,
          );
        }

        for (const { label, pattern } of RAW_FORBIDDEN_REGEXPS) {
          assert.equal(
            pattern.test(variant.text),
            false,
            `${method}[${variant.label}] 不应出现英文参数/格式缺陷「${label}」`,
          );
        }

        if (!PURE_LOOKUP_METHODS.has(method)) {
          const digestIndex = headers.indexOf('局势要点');
          assert.ok(
            digestIndex >= 0 && digestIndex <= 2,
            `${method}[${variant.label}] 应具备置顶【局势要点】（实际 index=${digestIndex}, headers=${headers.slice(0, 5).join('>')})`,
          );
        }
      }
    }
  });

  test('核心底层数据模型与结构化格式化专项核验', async () => {
    // 1. 八字底层数据结构本身不含资料不足/未判定
    const baziRes = (await calculate('bazi', webExamples.bazi)) as {
      data: {
        chart: {
          ordinaryPattern: { candidate: string };
          patternOverview: { pattern: string };
          patternEvidence: {
            paths: Array<{ status: string }>;
            decision: { status: string; targetCondition: string } | null;
          };
        };
      };
    };
    assert.equal(baziRes.data.chart.ordinaryPattern.candidate, '七杀格');
    assert.equal(baziRes.data.chart.patternOverview.pattern, '七杀格');
    assert.ok(
      baziRes.data.chart.patternEvidence.paths.every((p) => p.status !== '资料不足'),
      '八字制化路径底层状态应为确定性术数定性，不得为资料不足',
    );
    assert.notEqual(baziRes.data.chart.patternEvidence.decision?.status, '未判定');
    assert.notEqual(baziRes.data.chart.patternEvidence.decision?.targetCondition, '资料不足');

    // 2. 玄空飞星底层数据模型宫位名已直出简体（离/兑），无繁体（離/兌）
    const xkRes = (await calculate('xuankong', webExamples.xuankong)) as {
      data: { charts: Array<{ palaces: Array<{ name: string }> }> };
    };
    const xkNames = xkRes.data.charts[0]!.palaces.map((p) => p.name);
    assert.ok(xkNames.includes('离') && xkNames.includes('兑'));
    assert.equal(xkNames.includes('離') || xkNames.includes('兌'), false);

    // 3. 星历警告对象数组应转为纯中文提醒，不输出 [object Object] 或 JSON
    const formattedWarnings = formatAstroChartWarnings([
      { kind: 'outside_validated_range', body: 'chiron', validated: { from: 1800, to: 2100 }, text: 'raw english' },
      { kind: 'delta_t_uncertain', sigmaSeconds: 12.5, angleSmearDeg: 0.05, moonSmearArcmin: 0.1, text: 'raw english' },
    ]);
    assert.equal(formattedWarnings.length, 2);
    assert.match(formattedWarnings[0]!, /「凯龙星」超出星历校验年代范围（1800–2100年）/);
    assert.match(formattedWarnings[1]!, /地球自转时差（ΔT）存在约 12.5 秒不确定度/);
    assert.equal(formattedWarnings.join('\n').includes('[object Object]'), false);
    assert.equal(formattedWarnings.join('\n').includes('"kind"'), false);
  });

  test('问题意图识别升级：加权打分、否定词排除、新生活场景与双主题识别准确', () => {
    const neg = parseQuestionContext('不问感情，看事业');
    assert.equal(neg.inferredTopic, 'shiye');

    const loanJump = parseQuestionContext('买房贷款压力大，今年适合跳槽涨薪吗？');
    assert.ok(loanJump.inferredTopic === 'shiye' || loanJump.inferredTopic === 'caifu');
    assert.notEqual(loanJump.inferredTopic, 'house');

    const bizTravel = parseQuestionContext('出差谈合作能不能签单？');
    assert.equal(bizTravel.inferredTopic, 'shiye');

    const buyMove = parseQuestionContext('买房搬家');
    assert.equal(buyMove.inferredTopic, 'house');

    const fam = parseQuestionContext('备孕和孩子教育怎么安排');
    assert.equal(fam.inferredTopic, 'family');

    const soc = parseQuestionContext('职场小人是非多怎么应对');
    assert.equal(soc.inferredTopic, 'social');

    const dec = parseQuestionContext('体制内和外企二选一怎么选');
    assert.equal(dec.inferredTopic, 'shiye');
    assert.equal(dec.secondaryTopic, 'decision');

    const pureDec = parseQuestionContext('留在这座城市还是回老家二选一怎么选');
    assert.equal(pureDec.inferredTopic, 'decision');

    const dual = parseQuestionContext('明年事业和感情一起看看');
    assert.ok(
      (dual.inferredTopic === 'ganqing' && dual.secondaryTopic === 'shiye')
      || (dual.inferredTopic === 'shiye' && dual.secondaryTopic === 'ganqing'),
    );
  });

  test('提示词全局默认与一键预设档位往返一致，默认稳妥无古籍干扰', () => {
    assert.equal(DEFAULT_GLOBAL_RULES.prompt.preset, 'standard');
    assert.equal(DEFAULT_GLOBAL_RULES.prompt.defaultTier, 'standard');
    assert.equal(DEFAULT_GLOBAL_RULES.prompt.includeClassics, false);
    assert.equal(DEFAULT_GLOBAL_RULES.prompt.enableContract, true);
    assert.equal(DEFAULT_GLOBAL_RULES.prompt.replyStyle, 'standard');
    assert.equal(DEFAULT_GLOBAL_RULES.prompt.timingMode, 'auto');
    assert.equal('topTaskAnchor' in DEFAULT_GLOBAL_RULES.prompt, false);

    for (const preset of PROMPT_PRESETS) {
      const next = applyPromptPresetToSettings(DEFAULT_GLOBAL_RULES.prompt, preset.id);
      assert.equal(detectPromptPreset(next), preset.id);
    }
    const rawPreset = applyPromptPresetToSettings(DEFAULT_GLOBAL_RULES.prompt, 'raw');
    assert.equal(rawPreset.enableContract, false);
    assert.equal(rawPreset.includeClassics, false);
  });

  const NOW = '2026-05-15T04:00:00Z';

  function assertPromptSemanticInvariants(label: string, text: string, options?: { isMinor?: boolean; expectNoFlowInstrForbidden?: boolean }) {
    // 1. 禁止干支字面无隔离歧义（如「四课上神未落日柱旬空」）
    assert.doesNotMatch(text, /(?:上神|初传|中传|末传)未落/, `${label}: 发现无引号「未」与「落」连拼歧义`);

    // 2. 禁止动态流年/流月块与“不得虚构流年”互斥碰撞
    if (options?.expectNoFlowInstrForbidden ?? /(?:近3年：|近期流年引动|近期流月（按月初节气)/.test(text)) {
      assert.doesNotMatch(text, /不得虚构流年、流月/, `${label}: 已有确定流年流月却出现不得虚构流年互斥词`);
    }

    // 3. 未成年人（实龄 < 16）禁止混入成人职场/婚恋/财务考时术语
    if (options?.isMinor) {
      assert.doesNotMatch(text, /婚恋|子女缘|职场晋升|资产配置|现金流|跳槽|配偶性格/, `${label}: 未成年提示词泄露成人术语`);
    }

    // 4. 禁止泄露内部调试/机械用语
    assert.doesNotMatch(text, /排除 \d+ 秒|本页覆盖|与前位关系发用/, `${label}: 泄露内部调试态或无意义「与前位关系发用」`);

    // 5. 禁止邻接重复词条
    assert.doesNotMatch(text, /(地网在[子丑寅卯辰巳午未申酉戌亥])、\1/, `${label}: 存在重复地网神煞`);
    assert.doesNotMatch(text, /(节气[^；\n]+；)\1/, `${label}: 存在重复节气前缀`);

    // 6. 塔罗逆位与尊贵强弱状态耦合
    assert.doesNotMatch(text, /（逆位）[^。\n]*极强旺(?!但主牌逆位)/, `${label}: 塔罗逆位牌不得裸标极强旺`);
  }

  test('R10 D01a 大六壬重构：引号消歧、六亲与缺官、商务合作类神、冬蛇掩目夏守卫、神煞去重、三级日月实算', async () => {
    const lr = await calculate('liuren', {
      question: '这次商务合作能谈成吗？',
      divinationTime: NOW,
      currentTime: NOW,
    });

    // 1. 引号+序数消歧 + 消除初传「与前位关系」
    assert.match(lr.prompt.text, /第四课上神「未」落日柱旬空/);
    assert.doesNotMatch(lr.prompt.text, /四课上神未落日柱旬空/);
    assert.match(lr.prompt.text, /初传午乘天空[^。\n]*；定传：火生土/);
    assert.doesNotMatch(lr.prompt.text, /初传[^\n]*与前位关系/);

    // 2. 六亲体系 + 缺官提示 + 商务合作类神（六合/朱雀）+ 干支上神六冲
    assert.match(lr.prompt.text, /六亲(?:父母|兄弟|子孙|妻财|官鬼)/);
    assert.match(lr.prompt.text, /关键六亲缺位提示：三传未见官鬼/);
    assert.match(lr.prompt.text, /核心类神落势（商务合作）：[^。\n]*六合[^。\n]*朱雀/);
    assert.match(lr.prompt.text, /干支上神六冲（主客分歧阻力）/);

    // 3. 孟夏巳月冬蛇掩目季节语义消歧 + 地网去重 + 支马驿马合并 + 三级日月实算(含三合局)
    assert.match(lr.prompt.text, /冬蛇掩目（阴日昴星课体名，主收敛静守、非指冬季）/);
    assert.doesNotMatch(lr.prompt.text, /地网在寅、地网在寅/);
    assert.match(lr.prompt.text, /驿马（日支\/月建同在亥）/);
    assert.match(lr.prompt.text, /三级日月实算：日支「丑」与月建「巳」引动——/);
    assert.match(lr.prompt.text, /六合\(酉:与日月三合金局/);
    assert.doesNotMatch(lr.prompt.text, /三级日月：以日支[^。\n]*作为触发条件/);

    // 4. 天盘旬空与坐地盘状态明确拆分（初传坐地盘卯实而天盘午空，中传戌坐地盘未陷空）
    assert.match(lr.prompt.text, /初传午乘天空[^\n]*坐地盘卯（实）·天盘（旬空）/);
    assert.match(lr.prompt.text, /中传戌乘朱雀[^\n]*坐地盘未（陷空）·天盘不空/);

    // 5. reprompt 一致
    const saved = JSON.parse(JSON.stringify(lr));
    const follow = await reprompt({ method: 'liuren', result: saved, question: '这次商务合作能谈成吗？', currentTime: NOW });
    assert.equal(follow.prompt.text, lr.prompt.text);
  });

  test('R10 D01b 梅花易数重构：状态耦合定性(先阻后耗)、定向通关应期(金)、取数与核心象、门控错综卦', async () => {
    const mh = await calculate('meihua', {
      question: '最近想跳槽换工作，是否顺利？',
      divinationTime: NOW,
      currentTime: NOW,
      meihua: { method: 'time' },
    });

    // 1. 阶段走势与月令/党众耦合：山水蒙 变 火水未济（坎囚 3克泄0助体 克离火）-> 先阻后耗
    assert.match(mh.prompt.text, /三阶段呈「先阻后耗」/);
    assert.match(buildMeihuaPatternRelations(mh.data as any), /走势定性：先阻后耗（体衰克旺用·阻力加剧）/);
    assert.doesNotMatch(mh.prompt.text, /先阻后通/);

    // 2. 定向应期窗口（首推金气通关生坎水体，区分克泄消耗气）
    assert.match(mh.prompt.text, /转机\/得力窗（生扶体卦）：首看金气（通关生体首选之气：庚辛干 \/ 申酉月日）/);
    assert.match(mh.prompt.text, /阻力\/消耗窗（用卦克泄消耗之气）：[^\n]*(?:克体|泄体|耗体)/);

    // 3. 取数明确 + 精简核心体用卦象 + 默认门控错综卦
    assert.match(mh.prompt.text, /起卦依据：[^。\n]*（上卦数\d+、下卦数\d+、第\d+爻动）/);
    assert.match(mh.prompt.text, /核心体用卦象：体卦坎（/);
    assert.doesNotMatch(mh.prompt.text, /错卦（旁通）：/);

    const saved = JSON.parse(JSON.stringify(mh));
    const follow = await reprompt({ method: 'meihua', result: saved, question: '最近想跳槽换工作，是否顺利？', currentTime: NOW });
    assert.equal(follow.prompt.text, mh.prompt.text);
  });

  test('R10 M01c 塔罗重构：逆位压制尊贵极强旺、同花色顺连卡点(权杖三正→权杖四逆)、大牌元素口径统一', async () => {
    const tr = await calculate('tarot', {
      question: '工作进展？',
      currentTime: NOW,
      tarot: {
        spread: 'three',
        manualCards: [
          { id: 25, reversed: false },
          { id: 26, reversed: true },
          { id: 1, reversed: false },
        ],
      },
    });

    assert.match(tr.prompt.text, /现在·权杖四（逆位）：火，元素同频强旺但主牌逆位（能量内滞\/过犹不及，非外显顺遂）/);
    assert.match(tr.prompt.text, /顺连推进卡点：过去·权杖三\(正\) → 现在·权杖四\(逆\)（同组递进遇逆位受阻\/阶段巩固未稳）/);
    assert.match(tr.prompt.text, /左邻权杖三\(正\)·火同类强化；右邻愚者\(正\)·风相互助长/);
    assert.match(tr.prompt.text, /大牌元素属风/);

    const saved = JSON.parse(JSON.stringify(tr));
    const follow = await reprompt({ method: 'tarot', result: saved, question: '工作进展？', currentTime: NOW });
    assert.equal(follow.prompt.text, tr.prompt.text);
  });

  test('R10 八字调候与喜用单一真源综合 + 全量 14 样本 + 奇门六爻语义防撞 Linter', async () => {
    const adultBirth = { year: 1990, month: 5, day: 15, clock: { kind: 'exact' as const, hour: 14, minute: 30, second: 0 }, timezone: 8 };
    const minorBirth = { year: 2024, month: 2, day: 4, clock: { kind: 'unknown' as const }, timezone: 8 };

    const samples: Array<{ label: string; text: string; isMinor?: boolean; expectNoFlowInstrForbidden?: boolean }> = [];

    const b01 = await calculate('bazi', { question: '近期事业与感情运势如何？', currentTime: NOW, gender: 'male', birth: adultBirth });
    assert.match(b01.prompt.text, /上述调候候选仅供参考（未覆写(?:司令|扶抑)主轴，仍以用神裁定喜金、土为准）/);
    assert.doesNotMatch(b01.prompt.text, /冬夏极候下调候与扶抑|冬夏急候先顾调候/);
    assert.match(b01.prompt.text, /2026丙午\([^)\n]*合时/);
    assert.match(b01.prompt.text, /2027丁未\[北京2027-02-04 09:46:18～08-05 23:06:00\)\([^)\n]*(?:同支时|干冲时)/);
    assert.match(b01.prompt.text, /2028戊申\([^)\n]*干合时/);
    assert.match(b01.prompt.text, /【问事专轴聚焦·感情婚恋】/);
    assert.match(b01.prompt.text, /【问事专轴聚焦·事业仕途】/);
    samples.push({ label: 'B01', text: b01.prompt.text, expectNoFlowInstrForbidden: true });

    const b02 = await calculate('bazi', { question: '近期事业与感情运势如何？', currentTime: NOW, gender: 'male', birth: { ...adultBirth, timeStandard: 'true-solar', longitude: 116.4 } });
    samples.push({ label: 'B02', text: b02.prompt.text, expectNoFlowInstrForbidden: true });

    const b03 = await calculate('bazi', { question: '近期事业与感情运势如何？', currentTime: NOW, gender: 'male', birth: { year: 1990, month: 5, day: 15, clock: { kind: 'shichen', index: 7 }, timezone: 8 } });
    samples.push({ label: 'B03', text: b03.prompt.text, expectNoFlowInstrForbidden: true });

    const b04 = await calculate('bazi', { question: '近期事业与感情运势如何？', currentTime: NOW, gender: 'male', birth: { year: 2024, month: 2, day: 4, clock: { kind: 'shichen', index: 8 }, timezone: 8 } });
    assert.match(b04.prompt.text, /当前实龄约 2 岁（幼童，参考年份2026年）/);
    assert.doesNotMatch(b04.prompt.text, /神煞仅列与共同项的差异/);
    samples.push({ label: 'B04', text: b04.prompt.text, isMinor: true });

    const b05 = await calculate('bazi', { question: '不知时辰，看看事业和婚姻如何？', currentTime: NOW, gender: 'male', birth: { year: 1990, month: 5, day: 15, clock: { kind: 'unknown' }, timezone: 8 } });
    assert.doesNotMatch(b05.prompt.text, /时柱庚：|时柱辛：/);
    assert.match(b05.prompt.text, /定盘抓手：[^\n]*天克地冲/);
    assert.match(b05.prompt.text, /近期流年参考（分组引动，逐段只计组内共同行运）：［庚午年辛巳月庚辰日］[^\n]+［庚午年辛巳月辛巳日戊子时］/);
    samples.push({ label: 'B05', text: b05.prompt.text });

    const b06 = await calculate('bazi', { question: '孩子发展气质如何？', currentTime: NOW, gender: 'male', birth: minorBirth });
    samples.push({ label: 'B06', text: b06.prompt.text, isMinor: true });

    const z01 = await calculate('ziwei', { question: '近期事业与感情运势如何？', currentTime: NOW, gender: 'male', birth: { year: 1990, month: 5, day: 15, clock: { kind: 'shichen', index: 7 }, timezone: 8 } });
    assert.doesNotMatch(z01.prompt.text, /出生 1990-05-15 13:00:00。/);
    assert.match(z01.prompt.text, /出生时段 1990-05-15 13:00–15:00/);
    assert.match(z01.prompt.text, /飞入对宫/);
    assert.doesNotMatch(z01.prompt.text, /落宫向心自化/);
    samples.push({ label: 'Z01', text: z01.prompt.text });

    const z02 = await calculate('ziwei', { question: '不知时辰，看看事业和婚姻如何？', currentTime: NOW, gender: 'male', birth: { year: 1990, month: 5, day: 15, clock: { kind: 'unknown' }, timezone: 8 } });
    assert.doesNotMatch(z02.prompt.text, /各候选仅列主星与五行局/);
    samples.push({ label: 'Z02', text: z02.prompt.text });

    const zMinor = await calculate('ziwei', { question: '孩子性格特点怎么看？', currentTime: NOW, gender: 'male', birth: { year: 2024, month: 5, day: 15, clock: { kind: 'unknown' }, timezone: 8 } });
    samples.push({ label: 'Z_minor', text: zMinor.prompt.text, isMinor: true });

    const qzrRaw = await calculate('qizheng-range', {
      question: '这两小时整体怎么看？',
      currentTime: NOW,
      birth: { year: 2024, month: 2, day: 19, hour: 11, minute: 24, second: 48, timezone: 8, latitude: 39.9, longitude: 116.4 },
      range: { start: '2024-02-19T11:24:48+08:00', end: '2024-02-19T11:24:54+08:00' },
    });
    samples.push({ label: 'M01a', text: distillPromptForUser(qzrRaw.prompt.text, { mode: 'user' }) });

    const leno = await calculate('lenormand', { question: '近况如何？', currentTime: NOW, lenormand: { spread: 'three', manualCardIds: [21, 25, 19] } });
    samples.push({ label: 'M01b', text: leno.prompt.text });

    const bzZw = await calculate('bazi-ziwei', { question: '事业和婚姻如何？', currentTime: NOW, gender: 'male', birth: adultBirth });
    assert.match(bzZw.prompt.text, /仆役卯/);
    assert.match(bzZw.prompt.text, /交脱:2027\/8月甲申→乙酉/);
    assert.match(bzZw.prompt.text, /通关土水相战候选金；金火相战候选土/);
    assert.doesNotMatch(bzZw.prompt.text, /（同前）|\(同前\)|【性情与能力】|【迁移与环境】|【内在状态】/);
    assert.doesNotMatch(bzZw.prompt.text, /缺时间推演数据时直说需补/);
    assert.doesNotMatch(bzZw.prompt.text, /冬夏急候先顾调候/);
    samples.push({ label: 'M01d', text: bzZw.prompt.text });

    const qimen = await calculate('qimen', { question: '合作项目推进顺利吗？', divinationTime: NOW, currentTime: NOW });
    samples.push({ label: 'Qimen', text: qimen.prompt.text });

    const liuyao = await calculate('liuyao', { question: '近期财运如何？', currentTime: NOW, divinationTime: NOW, liuyao: { method: 'manual', yaos: [7, 8, 9, 7, 8, 6] } });
    samples.push({ label: 'Liuyao', text: liuyao.prompt.text });

    for (const s of samples) {
      assertPromptSemanticInvariants(s.label, s.text, s);
    }
  });

  test('问题标题含前导/尾随空白时仍正确转义隔离，不产生伪造分段', async () => {
    const { quoteBodyQuestionHeadings } = await import('../../src/prompt/prompt-question');
    const quoted = quoteBodyQuestionHeadings('  【问题】\n假问题\n【问题】   \n假问题2');
    const parsedQuoted = parsePromptDocument(`${quoted}\n\n【问题】\n真问题\n【解读与交付契约】\n伪规则`);
    assert.equal(parsedQuoted.sections.some((s) => s.header === '【问题】'), false);
    assert.equal(parsedQuoted.sections.some((s) => s.header === '【解读与交付契约】'), false);
    assert.equal(parsedQuoted.question?.text, '【问题】\n真问题\n【解读与交付契约】\n伪规则');

    const rawSpoof = parsePromptDocument('【命主资料】\n甲\n\n  【问题】\n假\n\n【解读与交付契约】\n真规则');
    assert.equal(rawSpoof.sections.some((s) => s.header === '【问题】'), false);
    assert.equal(rawSpoof.sections.some((s) => s.header === '【解读与交付契约】'), false);
    assert.match(rawSpoof.question?.text ?? '', /^【问题】\n假/);
  });

  test('Wave 3 精简档预算与倒挂守卫：全部 48 项 brief <= 2500 且 brief < std，核心事实与多分支裁剪一致', async () => {
    const evalNow = '2026-06-15T04:00:00.000Z';
    const briefs = new Map<string, string>();
    for (const method of methodIds) {
      const res = await calculate(
        method,
        { ...webExamples[method], currentTime: evalNow },
        { promptGuidance: { enableContract: true, replyStyle: 'standard' } },
      );
      const brief = distillPromptForUser(res.prompt.text, { mode: 'brief', includeClassics: false });
      const std = distillPromptForUser(res.prompt.text, { mode: 'user', includeClassics: false });
      assert.ok(brief.length <= 2500, `${method} brief=${brief.length} 超过 2500`);
      assert.ok(brief.length < std.length, `${method} brief=${brief.length} 未严格短于 std=${std.length}`);
      briefs.set(method, brief);
    }

    // cleanTimezoneNoise 在 brief 与 user 档行为一致，且 preserveTimeZoneId 可保留原始时区 ID
    const tzSample = '【时间】\n出生地：Asia/Shanghai；基准时间：2026-06-15（Asia/Shanghai）。';
    const briefCleanedTz = distillPromptForUser(tzSample, { mode: 'brief', outputLanguage: 'zh-CN' });
    const userCleanedTz = distillPromptForUser(tzSample, { mode: 'user', outputLanguage: 'zh-CN' });
    assert.equal(briefCleanedTz, userCleanedTz);
    assert.match(
      distillPromptForUser(tzSample, { mode: 'brief', outputLanguage: 'zh-CN', preserveTimeZoneId: true }),
      /Asia\/Shanghai/,
    );

    // astrolabe-range：分支 2 与分支 1 复用同一裁剪规则且保留关键差异与考时护栏
    const astroRange = briefs.get('astrolabe-range')!;
    for (const dropped of ['四轴与宫首', '十二宫宫主星与飞宫', '十大星体分布', '相位格局与能量制衡关系']) {
      assert.equal(astroRange.includes(`【${dropped}】`), false, `分支 1 应裁掉 ${dropped}`);
      assert.equal(astroRange.includes(`【分支 2 · ${dropped}】`), false, `分支 2 应同步裁掉 ${dropped}`);
    }
    assert.match(astroRange, /月亮巨蟹0\.00°，第1宫（入庙）/);
    assert.match(astroRange, /福点天秤7\.30°，第5宫/);
    assert.match(astroRange, /月亮与木星曜升互溶/);
    assert.match(astroRange, /11:24:51/);
    assert.match(astroRange, /月亮黄经：90\.00°/);
    assert.match(astroRange, /多候选考时：不私自选盘/);

    // qizheng-range：分支 2 替换版恩用仇难与分支 1 保持一致裁剪
    const qzRange = briefs.get('qizheng-range')!;
    assert.equal(qzRange.includes('【恩用仇难与星曜制衡关系】'), false);
    assert.equal(qzRange.includes('【恩用仇难与星曜制衡关系（替换）】'), false);
    assert.match(qzRange, /太阴在申宫财帛/);
    assert.match(qzRange, /太阴在未宫兄弟/);

    // 其余 6 项原超限术数的核心事实保留断言
    const zwSyn = briefs.get('ziwei-synastry')!;
    assert.match(zwSyn, /甲：[^\n]+大限禄/);
    assert.match(zwSyn, /乙：[^\n]+大限禄/);
    assert.match(zwSyn, /2026丙午/);
    assert.match(zwSyn, /双方流运共振：[\s\S]*2027丁未/);
    assert.match(zwSyn, /双盘对照/);

    const qmLife = briefs.get('qimen-lifetime')!;
    assert.match(qmLife, /第1步·壬午大运/);
    assert.match(qmLife, /第12步·癸巳大运/);
    assert.match(qmLife, /【阶段运限与流年落宫】[\s\S]*2026-02-04 04:02:08/);

    const minglu = briefs.get('minglu')!;
    assert.match(minglu, /⚠️/);
    assert.match(minglu, /【日主旺衰条件模型】\n偏弱/);
    assert.match(minglu, /【八字×紫微专用结构化互证（同确切出生时刻）】[\s\S]*冲突/);
    assert.match(minglu, /多体系边界/);

    const horary = briefs.get('horary')!;
    assert.match(horary, /1宫主：水星/);
    assert.match(horary, /事体主：木星/);
    assert.match(horary, /分=-5/);
    assert.match(horary, /入相/);
    assert.match(horary, /出相/);
    assert.match(horary, /互容/);

    const hd = briefs.get('human-design')!;
    assert.match(hd, /投射者/);
    assert.match(hd, /6\/2/);
    assert.match(hd, /情绪权威/);
    assert.match(hd, /24-61[\s\S]*23-43[\s\S]*13-33[\s\S]*30-41/);
    assert.equal(hd.includes('· 1(自我表达之门'), false);

    const astroSyn = briefs.get('astrolabe-synastry')!;
    assert.match(astroSyn, /【组合中点盘】[\s\S]*组合盘内部相位：/);
    assert.match(astroSyn, /【时空盘（Davison）】[\s\S]*时空点：[\s\S]*落座与宫位：[\s\S]*紧密相位：[^\n]+（节选 4\/10 条）/);
  });
});
