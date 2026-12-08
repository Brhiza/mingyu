import assert from 'node:assert/strict';
import test from 'node:test';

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
import { buildPromptGuidance, mergeFrameworkIntoPrompt } from '../../src/prompt/prompt-guidance';
import { CLASSICS_DROP_HEADERS } from '../../src/prompt/prompt-body-noise';
import { CLASSICS_EVIDENCE_HEADER } from '../../src/prompt/prompt-evidence';
import { isExactCrossBalance } from '../../src/prompt/prompt-meta';
import { finalizeMethodPrompt } from '../../src/prompt/prompt-finalize';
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

test('全量 48 术数精炼器无吞问题、无病句截断、无英文字段漏网、保留秒级精度', async () => {
  for (const method of methodIds) {
    const ex = webExamples[method];
    const res = (await calculate(method, ex, {
      promptGuidance: { enableContract: true, replyStyle: 'standard', topTaskAnchor: true },
    })) as { prompt: { text: string } };
    const raw = res.prompt.text;
    const dist = distillPromptForUser(raw, { includeClassics: false });

    if (raw.includes('【问题】') || raw.includes('【用户具体问题】')) {
      assert.ok(
        dist.includes('【问题】') || dist.includes('【用户具体问题】'),
        `${method}: 精炼后不应丢失用户问题段落`,
      );
    }
    assert.equal(dist.includes('并或喜忌'), false, `${method}: 不应截断成病句“并或喜忌”`);
    assert.equal(dist.includes('applyChinaDst'), false, `${method}: 不应漏出英文键 applyChinaDst`);
    assert.equal(/基准\s*true/i.test(dist), false, `${method}: 不应漏出 基准true`);
    assert.equal(/\bplacidus\b/i.test(dist), false, `${method}: 不应漏出英文宫位制 placidus`);
    assert.equal(/\btyme4ts\b/i.test(dist), false, `${method}: 不应漏出内部库名 tyme4ts`);
    assert.equal(/属公版（）/.test(dist), false, `${method}: 删链接后不应残留空括号`);
    assert.equal(/性别：[男女]出生时间/.test(dist), false, `${method}: 性别与出生时间之间不应缺少分隔符`);
  }

  // 历法节气应保留秒数且不再左右重复
  const cal = (await calculate('calendar', webExamples.calendar, {
    promptGuidance: { enableContract: true, replyStyle: 'standard' },
  })) as { prompt: { text: string } };
  const calDist = distillPromptForUser(cal.prompt.text, { includeClassics: false });
  assert.match(calDist, /二十四节气时刻（北京时间 UTC\+08:00）：/, '历法节气应标明北京时间口径');
  assert.match(calDist, /\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/, '历法节气应保留精确到秒的时间');
  assert.doesNotMatch(calDist, /(\d{4}-\d{2}-\d{2} \d{2}:\d{2})｜北京时间 \1/, '历法节气不应左右重复写同一分钟时间');
  assert.doesNotMatch(calDist, /【顶部任务锚点】|（时间基准：/);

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

test('源头去重：住宅双层合参仅输出 1 次理气制衡，七政范围多分支折叠重复段', async () => {
  const res = (await calculate('residential', webExamples.residential)) as { prompt: { text: string } };
  assert.equal(
    (res.prompt.text.match(/【方位格局与理气制衡关系】/g) ?? []).length,
    1,
    '住宅双层合参不应连续出现 3 次同名【方位格局与理气制衡关系】',
  );

  const qzr = (await calculate('qizheng-range', webExamples['qizheng-range'])) as { prompt: { text: string } };
  assert.equal((qzr.prompt.text.match(/【问题】/g) ?? []).length, 1, '七政范围应在文末统一只输出 1 次【问题】');
  assert.match(qzr.prompt.text, /与分支 1 相同项已折叠/);
  assert.match(qzr.prompt.text, /【十一星（仅列变化项）】/);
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
    promptGuidance: { enableContract: true, replyStyle: 'standard', topTaskAnchor: true },
  })) as { prompt: { text: string } };
  assert.equal(agentRes.prompt.text.includes('【解读与交付契约】'), false);
  assert.equal(agentRes.prompt.text.includes('【顶部任务锚点】'), false);
  assert.ok(agentRes.prompt.text.includes('【四柱】') && agentRes.prompt.text.includes('【用神裁定与落位】'));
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
    const maxRatio = std.length >= 1000 ? 0.72 : 0.90;
    assert.ok(
      brief.length < std.length * maxRatio,
      `${m}: 精简(${brief.length}) 应低于 标准(${std.length}) 的 ${Math.round(maxRatio * 100)}%`,
    );
    assert.ok(brief.length > 100, `${m}: 精简结果不应过度截断 (${brief.length})`);
    assert.ok(brief.includes('【解读与交付契约】'), `${m}: 精简档应保留浓缩交付契约`);
    assert.match(
      brief,
      m === 'almanac' ? /输出格式[：:]/ : /输出格式（精简直白）：按「### 核心结论」「### (?:关键依据与变数|关键线索与盲区)」「### 眼下建议」三段输出/,
      `${m}: 精简档应保留强骨架输出格式要求`,
    );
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
  assert.ok(
    healthBrief.indexOf('输出格式（精简直白）') < healthBrief.indexOf('高风险现实领域边界'),
    '高风险边界护栏应置底以强化小模型尾部注意力',
  );

  const { referenceTime: _ref, ...baziBase } = webExamples.bazi as Record<string, unknown>;
  const unknownBrief = distillPromptForTier((await calculate('bazi', {
    ...(baziBase as typeof webExamples.bazi),
    birth: { calendar: 'solar', year: 1995, month: 6, day: 15, clock: { kind: 'unknown' }, timezone: 8 },
    currentTime: '2026-06-15T04:00:00Z',
  }, { promptGuidance: { enableContract: true, replyStyle: 'standard' } })).prompt.text, 'brief');
  assert.match(unknownBrief, /多候选考时：不私自选盘/);
  assert.ok(
    unknownBrief.indexOf('输出格式（精简直白）') < unknownBrief.indexOf('多候选考时'),
    '多候选考时护栏应置底',
  );
  assert.match(unknownBrief, /基础有利五行/);
  assert.doesNotMatch(unknownBrief, /基础有利方向/);

  const fortuneBrief = distillPromptForTier((await calculate('fortune', {
    ...webExamples.fortune,
    currentTime: '2026-06-15T04:00:00Z',
  }, { promptGuidance: { enableContract: true, replyStyle: 'standard' } })).prompt.text, 'brief');
  assert.ok(fortuneBrief.includes('【AI 报告输出规范】'));

  const bazhaiBrief = distillPromptForTier((await calculate('bazhai', {
    ...webExamples.bazhai,
    currentTime: '2026-06-15T04:00:00Z',
  }, { promptGuidance: { enableContract: true, replyStyle: 'standard' } })).prompt.text, 'brief');
  assert.ok(bazhaiBrief.includes('【星宫生克】') && bazhaiBrief.length > 500);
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
    assert.match(tieredDeep, /https?:\/\//);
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

test('distillPromptForUser 标准档也自动剥离完全重复的重述段落并保留真实深层分析', async () => {
  const xlrRes = (await calculate('xiaoliuren', webExamples.xiaoliuren)) as { prompt: { text: string } };
  const xlrStd = distillPromptForUser(xlrRes.prompt.text, { includeClassics: false });
  assert.equal(xlrStd.includes('【三宫递进与体用制衡关系】'), false, '标准版小六壬应去掉完全重复的三宫制衡重述');
  assert.equal(xlrStd.includes('历法口径：'), false, '标准版应去掉占卜资料末尾泛用历法口径说明');
  assert.ok(xlrStd.includes('【三宫与体用生克】'));

  const mhRes = (await calculate('meihua', webExamples.meihua)) as { prompt: { text: string } };
  const mhStd = distillPromptForUser(mhRes.prompt.text, { includeClassics: false });
  assert.equal(mhStd.includes('【体用阶段演变与制衡关系】'), false, '标准版梅花应去掉重复的阶段演变重述');
  assert.ok(mhStd.includes('【体用与阶段】') && mhStd.includes('万物属类'));

  for (const cardMethod of ['tarot', 'lenormand'] as const) {
    const res = (await calculate(cardMethod, webExamples[cardMethod])) as { prompt: { text: string } };
    const std = distillPromptForUser(res.prompt.text, { includeClassics: false });
    assert.equal(std.includes('【牌阵结构与牌间呼应关系】'), false, `标准版 ${cardMethod} 应去掉重复的牌阵结构重述`);
    assert.ok(std.includes('【占卜资料】'));
  }

  const bzRes = (await calculate('bazi', webExamples.bazi)) as { prompt: { text: string } };
  const bzStd = distillPromptForUser(bzRes.prompt.text, { includeClassics: false });
  for (const h of ['【普通月令取格候选】', '【格局透干与根气条件】', '【司权、病药与通关候选】']) {
    assert.equal(bzStd.includes(h), false, `标准版八字应去掉重复中间段落 ${h}`);
  }
  assert.ok(bzStd.includes('【日主旺衰条件模型】') && bzStd.includes('【用神裁定与落位】'));

  const qmRes = (await calculate('qimen', webExamples.qimen)) as { prompt: { text: string } };
  assert.ok(distillPromptForUser(qmRes.prompt.text, { includeClassics: false }).includes('【格局叠加与吉凶制衡关系】'));

  const astroRes = (await calculate('astrolabe', webExamples.astrolabe)) as { prompt: { text: string } };
  assert.ok(distillPromptForUser(astroRes.prompt.text, { includeClassics: false }).includes('【相位格局与能量制衡关系】'));
});

test('MULTI_NATAL_METHODS 提示词契约：calculate 与 reprompt 中 minglu/fortune/未知时辰 bazi-ziwei 与 instant mixed 不再下发无条件共振指令', async () => {
  const guidanceOpts = {
    promptGuidance: { enableContract: true, replyStyle: 'standard' as const, topTaskAnchor: false },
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
      result: { method: 'minglu', currentTime: mingluNoZiwei.currentTime, data: mingluNoZiwei.data },
      prompt: { includeClassics: false },
    },
    guidanceOpts,
  )) as { prompt: { text: string } };
  const mingluNoZiweiReContract = extractContract(mingluNoZiweiRe.prompt.text);
  assert.doesNotMatch(mingluNoZiweiReContract, /跨盘对照|同向共振与分歧|共振点/);
  assert.match(mingluNoZiweiReContract, /无法比较\/依据不足/);
  assert.equal(mingluNoZiweiRe.prompt.text.includes('【典籍片段】'), false);

  // 2. minglu 同确切出生时刻含八字+紫微+星盘：保留八字×紫微结构化互证，且契约限定仅复述该对象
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
  assert.doesNotMatch(mingluExactContract, /跨盘对照|同向共振与分歧|共振点/);
  assert.match(mingluExactContract, /仅可复述已提供的同确切出生时刻八字×紫微结构化互证/);
  assert.doesNotMatch(mingluExactContract, /crossSystemBalance/);
  assert.match(mingluExactContract, /其余标“无法比较\/依据不足”/);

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
  assert.match(fortuneContract, /禁自创跨体系映射或另行合分/);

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
  assert.match(bzUnknownContract, /严禁私自选盘凑互证/);
  assert.match(bzUnknownContract, /无法比较\/依据不足/);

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
  assert.match(bzUnknownReContract, /严禁私自选盘凑互证/);
  assert.match(bzUnknownReContract, /无法比较\/依据不足/);

  // 5. 精确双盘 bazi-ziwei：保留既有【跨体系同向共振与分歧制衡】结构化互证，且契约限定只复述已提供对象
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
  assert.doesNotMatch(bzExactContract, /跨盘对照|同向共振与分歧|共振点/);
  assert.match(bzExactContract, /仅可复述已提供的同确切出生时刻八字×紫微结构化互证/);
  assert.doesNotMatch(bzExactContract, /crossSystemBalance/);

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
  assert.match(extractContract(bzExactRe.prompt.text), /仅可复述已提供的同确切出生时刻八字×紫微结构化互证/);
  assert.doesNotMatch(extractContract(bzExactRe.prompt.text), /crossSystemBalance/);

  // 6. instant mixed：即使落入 MULTI_NATAL_METHODS 主题路由，也不得下发无条件跨盘对照/共振指令
  const instantMixedGuidance = buildPromptGuidance(
    'instant',
    '现在问事业与合作前景',
    '【即时四柱与即时紫微】当前时刻盘面',
    { enableContract: true, replyStyle: 'standard' },
  );
  assert.doesNotMatch(instantMixedGuidance, /跨盘对照|同向共振与分歧|共振点/);
  assert.match(instantMixedGuidance, /禁跨体系自创映射、投票或合分/);
  assert.match(instantMixedGuidance, /无法比较\/依据不足/);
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
    referenceFallbackTime: '2026-06-15T04:00:00Z',
    promptMeta: { uncertainTime: false, hasTiming: false, isPaginated: false, hasExactCrossBalance: false },
    context: { promptGuidance: { enableContract: true, replyStyle: 'standard' } },
  }).prompt;
  assert.match(explicitPrompt.text, /缺时间推演数据时/);
  assert.equal(
    buildBaziSynastryPromptMeta({ input: {}, compatibility: { annualSync: { years: [] } } } as unknown as Parameters<typeof buildBaziSynastryPromptMeta>[0]).hasTiming,
    true,
  );
  assert.equal(
    buildZiweiSynastryPromptMeta({ input: {}, annualSync: { years: [] } } as unknown as Parameters<typeof buildZiweiSynastryPromptMeta>[0]).hasTiming,
    true,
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
