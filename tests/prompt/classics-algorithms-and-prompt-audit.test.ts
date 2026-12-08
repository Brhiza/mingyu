import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { calculate, reprompt } from '../../src/core';
import { createServer } from '../../src/mcp';
import { buildPromptGuidance } from '../../src/prompt/prompt-guidance';
import { distillPromptForUser } from '../../src/prompt/prompt-profile';
import worker from '../../src/worker';
import {
  formatClassicExcerpts,
  formatReferenceClassics,
  HUANGJI_SUOYIN_EDITION,
  isPublishableClassicExcerpt,
  isPublishableReferenceClassic,
  selectAlmanacClassics,
  selectBaziClassics,
  selectBazhaiClassics,
  selectHuangjiClassics,
  selectLiurenClassics,
  selectLiuyaoClassics,
  selectMeihuaClassics,
  selectQimenClassics,
  selectQizhengClassics,
  selectTaiyiClassics,
  selectWuyunClassics,
  selectXiaoliurenClassics,
  selectXuankongClassics,
  selectZiweiClassics,
  XIAOLIUREN_YUXIAJI_URL,
} from '../../src/systems/classics/index';
import { resolveClassicProvenanceTier } from '../../src/systems/classics/types';
import { calculateCycle } from '../../src/systems/huangji/cycle';
import { getLiurenGuaTiFacts } from '../../src/systems/liuren/transmission';
import { stemTombs } from '../../src/systems/qimen/palace';
import { selectZiweiClassicsForPalaces } from '../../src/systems/ziwei';
import {
  evaluateBaziZiweiCorroboration,
  formatCorroborationSection,
  formatCrossSystemBalanceSection,
} from '../../src/systems/bazi-ziwei-corroboration';
import { createDefaultPersonalCase } from '../../src/web/workspace/cases-store';
import { runMultiHecan, type HecanComputedEntry } from '../../src/web/workspace/multi-hecan';

test('八字：正格、从儿格调候反证、未知时辰边界、古籍开关与 reprompt 流派切换一致', async () => {
  const zhengGeInput = {
    question: '请看事业格局与调候用神',
    gender: 'male' as const,
    birth: { year: 1990, month: 5, day: 15, clock: { kind: 'exact' as const, hour: 10, minute: 30, second: 0 }, timezone: 8 },
    currentTime: '2026-05-15T04:00:00Z',
  };

  // 1. 关闭古籍（默认与显式 false）
  const offDefault: any = await calculate('bazi', zhengGeInput);
  const offExplicit: any = await calculate('bazi', { ...zhengGeInput, prompt: { includeClassics: false } });
  assert.equal(offDefault.prompt.text.includes('【典籍片段】'), false);
  assert.equal(offExplicit.prompt.text.includes('【典籍片段】'), false);
  assert.doesNotMatch(offDefault.prompt.text, /本次没有可核验的古籍原文/);
  assert.match(offDefault.prompt.text, /不重算盘面、不抄录内部标签、不编造出处或古籍原句/);

  // 2. 开启古籍 + 指定流派：原典节录与编者释义分层清晰
  const onRes: any = await calculate('bazi', {
    ...zhengGeInput,
    prompt: { includeClassics: true, schools: ['ziping', 'tiaohou'] },
  });
  assert.match(onRes.prompt.text, /【典籍片段】/);
  assert.match(onRes.prompt.text, /《滴天髓·论天干》庚金：原典节录：「/);
  assert.match(onRes.prompt.text, /《穷通宝鉴·庚日巳月》.*编者释义（非原文）：/);
  assert.match(onRes.prompt.text, /《子平真诠·论偏官》七杀格：原典节录：「/);
  assert.match(onRes.prompt.text, /适用口径：子平格局 \/ 穷通调候/);
  assert.match(onRes.prompt.text, /仅可引用本次已核验「原典节录」/);

  // 3. reprompt 沿用原盘切换古籍开关与流派
  const repromptOff = await reprompt({
    method: 'bazi',
    result: onRes,
    question: '只看流年事业风险，不附古籍',
    currentTime: '2026-05-15T04:00:00Z',
    prompt: { includeClassics: false },
  });
  assert.equal(repromptOff.prompt.text.includes('【典籍片段】'), false);
  assert.doesNotMatch(repromptOff.prompt.text, /本次没有可核验的古籍原文/);
  assert.match(repromptOff.prompt.text, /不重算盘面、不抄录内部标签、不编造出处或古籍原句/);

  // 4. 从儿格反证：命中从儿格原典，同时《穷通宝鉴》必须携带特殊格不径套普通调候的反证提示
  const congEr: any = await calculate('bazi', {
    question: '分析格局成败与调候边界',
    gender: 'female',
    birth: { year: 1978, month: 6, day: 22, clock: { kind: 'exact', hour: 12, minute: 0, second: 0 }, timezone: 8 },
    currentTime: '2026-05-15T04:00:00Z',
    prompt: { includeClassics: true },
  });
  assert.equal(congEr.data.chart.patternOverview.pattern, '从儿格');
  assert.match(congEr.prompt.text, /《滴天髓·顺局》从儿格：原典节录：「一出门来只见儿，吾儿成气构门闾/);
  assert.match(congEr.prompt.text, /《穷通宝鉴·乙日午月》.*互斥\/反证：/);

  // 5. 时辰不明：仍可按月支取调候，但必须标注时辰未定反证边界，且不私自定盘
  const unknownTime: any = await calculate('bazi', {
    question: '不知道出生时辰，请先看大概格局方向',
    gender: 'male',
    birth: { year: 1990, month: 5, day: 15, clock: { kind: 'unknown' }, timezone: 8 },
    currentTime: '2026-05-15T04:00:00Z',
    prompt: { includeClassics: true },
  });
  assert.equal(unknownTime.data.chart, null);
  assert.match(unknownTime.prompt.text, /【典籍片段】/);
  assert.match(unknownTime.prompt.text, /《穷通宝鉴·庚日巳月》/);
  assert.match(unknownTime.prompt.text, /出生时辰未定/);
  assert.match(unknownTime.prompt.text, /多候选考时：不私自选盘/);
});

test('六爻：空亡、月破救应、忌神明动克用与救应、伏神及六冲反证与提示词严格一致', async () => {
  // 案例 A：乾为天（六冲卦）初爻老阳发动（子水化丑土回头克），午月（2025-06-15）子爻月破
  const clashRes: any = await calculate('liuyao', {
    question: '这笔合作求财能成吗？',
    divinationTime: '2025-06-15T04:00:00Z',
    liuyao: { method: 'manual', yaos: [9, 7, 7, 7, 7, 7] },
    prompt: { includeClassics: true, schools: ['zengshanbuyi'] },
  });
  const ev = clashRes.data.evidenceAnalysis;
  assert.equal(clashRes.data.hexagramRelations.original, '六冲卦');
  assert.ok(
    ev.counterEvidenceFacts.some((f: any) => f.key === 'liuyao:counter:structure:six-clash'),
    '六冲卦应产出结构化整卦六冲反证',
  );
  assert.match(clashRes.prompt.text, /【反证条件】/);
  assert.match(clashRes.prompt.text, /六冲/);
  assert.match(clashRes.prompt.text, /编者释义（非原文）：/);
  assert.match(clashRes.prompt.text, /《增删卜易·卷二·月破章》月破与日辰动爻救应：原典节录：「/);
  assert.doesNotMatch(clashRes.prompt.text, /重放|replay|seed/i);

  // 案例 B：忌神明动克用神反证 vs 无忌神发动反例
  // 天地否（2025-01-01，子月），求合作/求财（用神妻财卯木），若兄弟申金（五爻老阳9）发动克财，且无原神同动通关
  const tabooRes: any = await calculate('liuyao', {
    question: '这笔合作求财有没有风险？',
    divinationTime: '2025-01-01T00:00:00Z',
    liuyao: { method: 'manual', yaos: [8, 8, 8, 7, 9, 7] },
    prompt: { includeClassics: true },
  });
  const tabooEv = tabooRes.data.evidenceAnalysis;
  assert.equal(tabooRes.data.hexagramRelations.original, '六合卦');
  assert.equal(
    tabooEv.counterEvidenceFacts.some((f: any) => f.key === 'liuyao:counter:structure:six-clash'),
    false,
    '六合卦不应误报六冲卦结构反证',
  );
  // 校验 selectLiuyaoClassics 精准门控：有忌神克用才出《黄金策·总断千金赋》原典，无则不出
  const withTaboo = selectLiuyaoClassics({ hasTabooClash: true, tabooMitigation: '忌神申金发动克财，无原神通关', schools: ['增删卜易派'] });
  const withoutTaboo = selectLiuyaoClassics({ hasTabooClash: false });
  assert.ok(withTaboo.some((e) => e.book === '黄金策' && e.textType === 'verbatim' && e.title === '日月主宰与原忌制化'));
  assert.equal(withoutTaboo.some((e) => e.title === '日月主宰与原忌制化'), false);

  // 案例 C：旬空命中仅在 hasVoid=true 时触发《增删卜易·旬空章》原典
  const withVoid = selectLiuyaoClassics({ hasVoid: true, voidStatus: '本爻空亡（真空倾向）' });
  const withoutVoid = selectLiuyaoClassics({ hasVoid: false });
  assert.ok(withVoid.some((e) => e.book === '增删卜易' && e.chapter === '卷二·旬空章' && e.textType === 'verbatim'));
  assert.equal(withoutVoid.some((e) => e.chapter === '卷二·旬空章'), false);
});

test('奇门遁甲：81 组十干克应方向不颠倒、释义/待考/原典严格分层、四害墓宫统一及终身局入墓校验', async () => {
  // 1. 9×9 = 81 组十干克应全覆盖 + 方向不可混同
  const stems = ['乙', '丙', '丁', '戊', '己', '庚', '辛', '壬', '癸'];
  for (const tian of stems) {
    for (const di of stems) {
      const list = selectQimenClassics({ stemPairs: [`${tian}+${di}`] });
      const entry = list.find((e) => e.title.includes(`天盘${tian}加地盘${di}`));
      assert.ok(entry, `缺失十干克应条目：天盘${tian}加地盘${di}`);
      assert.equal(entry.textType, 'paraphrase', `十干克应 ${tian}+${di} 应标为释义`);
    }
  }
  const feiNiao = selectQimenClassics({ stemPairs: ['丙+戊'] }).find((e) => e.title.includes('天盘丙加地盘戊'));
  const qingLong = selectQimenClassics({ stemPairs: ['戊+丙'] }).find((e) => e.title.includes('天盘戊加地盘丙'));
  assert.ok(feiNiao?.title.includes('飞鸟跌穴'));
  assert.ok(qingLong?.title.includes('青龙返首'));
  assert.notEqual(feiNiao?.title, qingLong?.title);

  const taoZou = selectQimenClassics({ stemPairs: ['乙+辛'] }).find((e) => e.title.includes('天盘乙加地盘辛'));
  const changKuang = selectQimenClassics({ stemPairs: ['辛+乙'] }).find((e) => e.title.includes('天盘辛加地盘乙'));
  assert.ok(taoZou?.title.includes('青龙逃走'));
  assert.ok(changKuang?.title.includes('白虎猖狂'));

  // 2. classicVerse 不得冒充原典，九星/八门/八神未核实七言歌诀标为待考，已核实规则原典仅命中触发
  const qmExcerpts = selectQimenClassics({
    zhiFu: '天蓬',
    zhiShi: '休门',
    deities: ['值符'],
    stemPairs: ['丙+戊'],
    hitPatterns: ['飞鸟跌穴'],
    hasMenPo: true,
    hasRuMu: true,
    hasJiXing: false,
    schools: ['shijia'],
  });
  const stemExcerpt = qmExcerpts.find((e) => e.title.includes('天盘丙加地盘戊'));
  assert.ok(stemExcerpt, '应按明确天地盘方向输出天盘丙加地盘戊');
  assert.equal(stemExcerpt.textType, 'paraphrase', '十干克应摘要不得冒充原典直引');
  assert.ok(
    qmExcerpts.some((e) => e.book === '遁甲演义' && e.textType === 'verbatim' && e.chapter === '卷一·九星总论'),
    '奇门星门应附已核《遁甲演义（四库全书本）·卷一》九星总论原典',
  );
  assert.ok(
    qmExcerpts.some((e) => e.book === '遁甲演义' && e.textType === 'verbatim' && e.chapter === '卷一·八门总论'),
    '奇门星门应附已核《遁甲演义（四库全书本）·卷一》八门总论原典',
  );
  assert.ok(qmExcerpts.some((e) => e.book === '烟波钓叟歌' && e.textType === 'verbatim' && e.title.includes('门迫')));
  assert.ok(qmExcerpts.some((e) => e.book === '烟波钓叟歌' && e.textType === 'verbatim' && e.title.includes('入墓')));
  assert.equal(
    qmExcerpts.some((e) => e.title.includes('六仪击刑')),
    false,
    'hasJiXing=false 时不得误触发击刑原典',
  );

  // 3. 奇门实盘：四害入墓与 palace.ts(stemTombs) 统一，提示词分层明确
  const qimenRes: any = await calculate('qimen', {
    question: '这次谈判合作能顺利落地吗？',
    divinationTime: '2024-12-22T00:00:00Z',
    qimen: { scope: 'hour', method: 'zhuanpan', juMethod: 'chaibu' },
    prompt: { includeClassics: true, schools: ['gongwei'] },
  });
  assert.match(qimenRes.prompt.text, /【典籍片段】/);
  assert.match(qimenRes.prompt.text, /编者释义（非原文）|原典节录：「/);
  assert.doesNotMatch(qimenRes.prompt.text, /待考（未核实原典直引）/);
  assert.match(qimenRes.prompt.text, /天盘[乙丙丁戊己庚辛壬癸]加地盘[乙丙丁戊己庚辛壬癸]/);
  // 校验 stemTombs 统一口径（如 乙->坤2/乾6 异说在四害口径中一致）
  assert.equal(stemTombs['丙']?.palace, 6);
  assert.equal(stemTombs['丁']?.palace, 8);
  assert.equal(stemTombs['庚']?.palace, 8);
  assert.equal(stemTombs['壬']?.palace, 4);

  // 4. 奇门终身局：开启古籍仅按焦点宫输出，支持 stage 局部范围
  const lifetimeRes: any = await calculate('qimen-lifetime', {
    question: '看事业阶段与关键阻碍',
    gender: 'male',
    birth: { year: 1990, month: 5, day: 15, hour: 10, minute: 30, second: 0, timezone: 8 },
    currentTime: '2026-05-15T04:00:00Z',
    prompt: { includeClassics: true, scope: 'stage', stageIndex: 0 },
  });
  assert.match(lifetimeRes.prompt.text, /【典籍片段】/);
  assert.match(lifetimeRes.prompt.text, /天盘[乙丙丁戊己庚辛壬癸]加地盘[乙丙丁戊己庚辛壬癸]/);
});

test('大六壬：绝嗣/斩关/连茹/间传四条新增课体命中与反例独立验算，及伏反吟反证与提示词一致', async () => {
  // 1. 绝嗣卦：四下贼上命中 vs 非全下贼上反例（核验四库全书本卷七無祿絶嗣課《课经集》口径与《订讹》异本/救应说明）
  const jueSiHit = getLiurenGuaTiFacts({
    transmissionBranches: ['申', '子', '辰'],
    transmissionGenerals: ['青龙', '六合', '太阴'],
    fourLessons: [
      { upper: '子', lower: '辰' }, // 辰土克子水
      { upper: '卯', lower: '申' }, // 申金克卯木
      { upper: '申', lower: '午' }, // 午火克申金
      { upper: '午', lower: '亥' }, // 亥水克午火
    ],
    patternTags: [],
  });
  const jueSiFact = jueSiHit.find((f) => f.name === '绝嗣卦');
  assert.ok(jueSiFact);
  assert.equal(jueSiFact.sourceUrl, 'https://zh.wikisource.org/zh/六壬大全_(四庫全書本)/卷07');
  assert.doesNotMatch(jueSiFact.sourceUrl, /oldid=/);
  assert.match(jueSiFact.sourceTitle, /無祿絶嗣課/);
  assert.match(jueSiFact.sourceTitle, /课经集/);
  assert.equal(jueSiFact.sourceQuoteType, 'paraphrase');
  assert.match(jueSiFact.sourceNote ?? '', /订讹/);
  assert.match(jueSiFact.sourceNote ?? '', /救应/);

  const jueSiMiss = getLiurenGuaTiFacts({
    transmissionBranches: ['申', '子', '辰'],
    transmissionGenerals: ['青龙', '六合', '太阴'],
    fourLessons: [
      { upper: '子', lower: '辰' },
      { upper: '卯', lower: '亥' }, // 亥水生卯木，非贼
      { upper: '申', lower: '午' },
      { upper: '午', lower: '亥' },
    ],
    patternTags: [],
  });
  assert.equal(jueSiMiss.some((f) => f.name === '绝嗣卦'), false);

  // 2. 斩关课（卷八斬關課）与连茹课（卷十连珠课）：命中、反例与出处核验
  const zhanGuanHit = getLiurenGuaTiFacts({
    transmissionBranches: ['戌', '亥', '子'],
    transmissionGenerals: ['贵人', '螣蛇', '朱雀'],
    initialGroundBranch: '寅',
    dayStemResidence: '寅',
    dayBranch: '午',
    patternTags: [],
  });
  const zhanGuanFact = zhanGuanHit.find((f) => f.name === '斩关课');
  const lianRuFact = zhanGuanHit.find((f) => f.name === '连茹课');
  assert.ok(zhanGuanFact);
  assert.equal(zhanGuanFact.sourceUrl, 'https://zh.wikisource.org/zh-hant/六壬大全/8');
  assert.doesNotMatch(zhanGuanFact.sourceUrl, /\/7|oldid=/);
  assert.match(zhanGuanFact.sourceTitle, /斬關課/);
  assert.match(zhanGuanFact.sourceQuote, /凡卦魁罡/);
  assert.equal(zhanGuanFact.sourceQuoteType, 'paraphrase');

  assert.ok(lianRuFact && lianRuFact.matchedConditions[0].includes('进连茹'));
  assert.equal(lianRuFact.sourceUrl, 'https://zh.wikisource.org/zh-hans/六壬大全/10');
  assert.doesNotMatch(lianRuFact.sourceUrl, /oldid=/);
  assert.match(lianRuFact.sourceTitle, /连珠课/);
  assert.equal(lianRuFact.sourceQuoteType, 'paraphrase');

  const zhanGuanMiss = getLiurenGuaTiFacts({
    transmissionBranches: ['亥', '酉', '未'], // 非魁罡，且隔位逆行 -> 逆间传
    transmissionGenerals: ['贵人', '螣蛇', '朱雀'],
    initialGroundBranch: '寅',
    dayStemResidence: '寅',
    dayBranch: '午',
    patternTags: [],
  });
  assert.equal(zhanGuanMiss.some((f) => f.name === '斩关课'), false);
  assert.equal(zhanGuanMiss.some((f) => f.name === '连茹课'), false);
  const jianChuanFact = zhanGuanMiss.find((f) => f.name === '间传课');
  assert.ok(jianChuanFact && jianChuanFact.matchedConditions[0].includes('逆间传'));
  assert.equal(jianChuanFact.sourceUrl, 'https://zh.wikisource.org/zh-hans/六壬大全/10');
  assert.doesNotMatch(jianChuanFact.sourceUrl, /oldid=/);
  assert.match(jianChuanFact.sourceTitle, /间传课/);
  assert.equal(jianChuanFact.sourceQuote, '盖间一位递作三传');
  assert.equal(jianChuanFact.sourceQuoteType, 'verbatim');

  // 3. 真实大六壬伏吟课盘：counterEvidenceFacts 与提示词【反证】、原典 vs 待考分层一致
  const fuyinRes: any = await calculate('liuren', {
    question: '当前项目卡点能否推进？',
    divinationTime: '2025-01-15T18:00:00Z',
    prompt: { includeClassics: true },
  });
  assert.ok(fuyinRes.data.patternTags.includes('伏吟'));
  assert.ok(
    fuyinRes.data.evidenceAnalysis.counterEvidenceFacts.some((c: any) => c.key === 'liuren:counter:pattern:伏吟'),
    '伏吟课盘应产出伏反吟结构反证',
  );
  assert.match(fuyinRes.prompt.text, /【反证】/);
  assert.match(fuyinRes.prompt.text, /伏吟/);
  assert.match(fuyinRes.prompt.text, /《六壬大全·九宗门》|《六壬大全·卷二·天将总论》/);
  assert.match(fuyinRes.prompt.text, /原典节录：「/);

  // 4. 古籍格式化层：绝嗣/斩关/连茹均按编者释义输出，绝嗣附《订讹》异本说明；间传仅对「盖间一位递作三传」标原典；缺失 sourceQuoteType 的 guaTiFacts 安全降级为 pending 并被过滤
  const lrExcerpts = selectLiurenClassics({
    transmissionRule: '伏吟重审法',
    generals: ['贵人'],
    lessonPatterns: ['伏吟'],
    guaTiFacts: [
      ...jueSiHit,
      ...zhanGuanHit,
      ...zhanGuanMiss,
      {
        name: '未标类型假课体',
        summary: '未标类型测试',
        matchedConditions: ['测试'],
        sourceBook: '测试古籍',
        sourceTitle: '未标类型条',
        sourceUrl: 'https://zh.wikisource.org/wiki/六壬大全',
        sourceQuote: '未标类型不得默认为原典正文',
      },
    ],
  });
  const jueSiExcerpt = lrExcerpts.find((e) => e.title === '绝嗣卦');
  const zhanGuanExcerpt = lrExcerpts.find((e) => e.title === '斩关课');
  const lianRuExcerpt = lrExcerpts.find((e) => e.title === '连茹课');
  const jianChuanExcerpt = lrExcerpts.find((e) => e.title === '间传课');
  const untypedGuaTi = lrExcerpts.find((e) => e.title === '未标类型假课体');
  assert.equal(jueSiExcerpt?.textType, 'paraphrase');
  assert.match(jueSiExcerpt?.variantNote ?? '', /订讹/);
  assert.equal(zhanGuanExcerpt?.textType, 'paraphrase');
  assert.equal(lianRuExcerpt?.textType, 'paraphrase');
  assert.equal(jianChuanExcerpt?.textType, 'verbatim');
  assert.equal(jianChuanExcerpt?.quote, '盖间一位递作三传');
  assert.match(jianChuanExcerpt?.explanation ?? '', /顺间传.*逆间传/);
  assert.equal(untypedGuaTi?.textType, 'pending', '缺失 sourceQuoteType 时必须安全降级为 pending');
  const generalExcerpt = lrExcerpts.find((e) => e.title === '贵人');
  assert.equal(generalExcerpt?.textType, 'paraphrase', '天将条目已移除伪七言诗并转为平实编者释义');

  const lrFormatted = formatClassicExcerpts(lrExcerpts, '典籍片段');
  assert.match(lrFormatted, /绝嗣卦：编者释义（非原文）：/);
  assert.match(lrFormatted, /斩关课：编者释义（非原文）：/);
  assert.match(lrFormatted, /连茹课：编者释义（非原文）：/);
  assert.match(lrFormatted, /间传课：原典节录：「盖间一位递作三传」/);
  assert.doesNotMatch(lrFormatted, /待考（未核实原典直引）/);
  assert.equal(lrFormatted.includes('未标类型不得默认为原典正文'), false, '缺失 sourceQuoteType 的待核条目不得进入公共提示词');
});

test('梅花易数：体用党众与月令抗克反证、主变反转反证、原典与类象释义分层一致', async () => {
  // 2025-01-01（子月），数字 135 -> 山风蛊（体艮土、用巽木：用克体），变卦艮为山（体用比和）
  const mhRes: any = await calculate('meihua', {
    question: '这项合作目前阻力大吗？',
    divinationTime: '2025-01-01T00:00:00Z',
    meihua: { method: 'number', number: 135 },
    prompt: { includeClassics: true },
  });
  const ev = mhRes.data.evidenceAnalysis;
  assert.ok(
    ev.counterEvidenceFacts.some((c: any) => c.key === 'meihua:counter:party-balance'),
    '梅花证据链应包含体用党众与月令平衡核验',
  );
  assert.match(mhRes.prompt.text, /【典籍片段】/);
  assert.match(mhRes.prompt.text, /《梅花易数·卷二·体用总诀》.*原典节录：「/);
  assert.match(mhRes.prompt.text, /《梅花易数·八卦万物类象》.*编者释义（非原文）：/);
  assert.match(mhRes.prompt.text, /非单一古籍逐字直引/);

  // 校验 selectMeihuaClassics 在主吉变凶反转时携带明确反证条件
  const reversed = selectMeihuaClassics({
    trigrams: ['乾', '坤'],
    relation: '用生体',
    changedRelation: '用克体',
    tiSeasonState: '囚',
    supportPartyCount: 1,
    drainPartyCount: 3,
  });
  const mainExcerpt = reversed.find((e) => e.book === '梅花易数' && e.textType === 'verbatim');
  assert.ok(mainExcerpt);
  assert.match(mainExcerpt.counterCondition ?? '', /体卦月令.*休囚死|变卦体用转为/);
});

test('紫微结构门控、黄历局部/分页范围契约、风水焦点、无命中边界、1333ceb4 输出语言与 MCP 一致性', async () => {
  // 1. 紫微结构门控：仅传入星名且未满足夹忌结构时，绝不误报羊陀夹忌；真正满足时才命中
  const zwFalse = selectZiweiClassics(['紫微', '禄存', '擎羊', '陀罗'], 6, {
    hasZiFuSamePalace: false,
    hasHuoTanSamePalace: false,
    hasChangQuOrFuBiFocus: false,
    hasYangTuoJiaJi: false,
  });
  assert.equal(zwFalse.some((e) => e.title.includes('羊陀夹忌')), false, '无化忌夹持不得误报羊陀夹忌');
  assert.ok(
    zwFalse.some((e) => e.title.startsWith('紫微') && e.textType === 'verbatim' && e.quote.includes('乃中天之尊星为帝座')),
    '紫微主星应使用已核维基文库《紫微斗数全书》原典节录',
  );
  assert.ok(
    zwFalse.some((e) => e.title.startsWith('擎羊') && e.textType === 'verbatim' && e.quote.includes('擎羊北斗之助星')),
    '已核《紫微斗数全书·卷一·诸星问答论》的擎羊应标为 verbatim 原典',
  );
  assert.ok(
    zwFalse.some((e) => e.title.startsWith('禄存') && e.textType === 'paraphrase'),
    '未核逐字原文的辅煞星应标为编者释义（非原文）',
  );

  const zwTrue = selectZiweiClassics(['紫微', '天府', '文昌', '文曲'], 8, {
    hasZiFuSamePalace: true,
    hasChangQuOrFuBiFocus: true,
    hasYangTuoJiaJi: true,
  });
  const changQuEntry = zwTrue.find((e) => e.title === '文星与辅弼会照' && e.chapter === '太微赋');
  assert.ok(changQuEntry);
  assert.equal(changQuEntry.textType, 'paraphrase', '文昌文曲与底本《太微赋》文曲武曲不逐字一致，必须标为释义');
  assert.match(changQuEntry.variantNote ?? '', /文曲武曲/);
  assert.match(changQuEntry.explanation ?? '', /文曲武曲，为人多学多能/);
  assert.ok(zwTrue.some((e) => e.title === '羊陀夹忌'));

  // 2. 黄历局部日期与分页：仅筛选本页/所选日期建除 + 附四库《钦定协纪辨方书·卷四》原典总论 + 契约明确局部范围约束
  const almPage: any = await calculate('almanac', {
    question: '这几天哪天适合签约？',
    topic: 'contract',
    startDate: '2026-06-01',
    endDate: '2026-06-10',
    page: { offset: 0, limit: 2 },
    prompt: { includeClassics: true, schools: ['xiejibianfang'] },
  });
  assert.match(almPage.prompt.text, /【典籍片段】/);
  assert.doesNotMatch(almPage.prompt.text, /待考（未核实原典直引）/);
  assert.match(almPage.prompt.text, /原典节录：「按建者一月之主/);
  assert.match(almPage.prompt.text, /编者释义（非原文）：/);
  assert.match(almPage.prompt.text, /只就已列条目作答，不推演范围外条目/);
  const almSingle = selectAlmanacClassics(['建'], { scopeNote: '所选局部日期（1天）' });
  assert.equal(almSingle.length, 2);
  assert.equal(almSingle[0].textType, 'verbatim');
  assert.equal(almSingle[1].textType, 'paraphrase');

  // 3. 风水（默认返回已核《阳宅十书》/《青囊》/《天玉经》verbatim 原典 + 平实编者释义）
  const bzExcerpts = selectBazhaiClassics(['生气', '绝命']);
  assert.equal(bzExcerpts.length, 4);
  assert.equal(bzExcerpts.filter((e) => e.textType === 'verbatim').length, 2);
  assert.equal(bzExcerpts.filter((e) => e.textType === 'paraphrase').length, 2);
  const xkExcerpts = selectXuankongClassics([8, 5]);
  assert.equal(xkExcerpts.length, 5);
  assert.equal(xkExcerpts.filter((e) => e.textType === 'verbatim').length, 3);
  assert.equal(xkExcerpts.filter((e) => e.textType === 'paraphrase').length, 2);

  // 4. 无命中边界：showEmptyNote=true 时输出明确“本次没有可核验的古籍原文”说明，不虚构古籍
  const emptyBlock = formatClassicExcerpts([], '典籍片段', { showEmptyNote: true });
  assert.match(emptyBlock, /【典籍片段】/);
  assert.match(emptyBlock, /本次没有可核验的古籍原文/);

  // 5. 1333ceb4 新特性兼容：outputLanguage='en' 与 includeClassics=true 协同，不改变 data，reprompt 保持一致
  const baziEn: any = await calculate('bazi', {
    question: 'Career outlook?',
    gender: 'male',
    birth: { year: 1990, month: 5, day: 15, clock: { kind: 'exact', hour: 10, minute: 30, second: 0 }, timezone: 8 },
    currentTime: '2026-05-15T04:00:00Z',
    outputLanguage: 'en',
    prompt: { includeClassics: true },
  });
  assert.equal(baziEn.outputLanguage, 'en');
  assert.match(baziEn.prompt.text, /【典籍片段】/);
  assert.match(baziEn.prompt.text, /【Output Language \/ 输出语言】/);
  const baziEnFollow = await reprompt({
    method: 'bazi',
    result: baziEn,
    question: 'Wealth outlook?',
    currentTime: '2026-05-15T04:00:00Z',
  });
  assert.equal(baziEnFollow.outputLanguage, 'en');
  assert.match(baziEnFollow.prompt.text, /【Output Language \/ 输出语言】/);
  assert.match(baziEnFollow.prompt.text, /【典籍片段】/);

  // 6. 真实 MCP 入口与 calculate 输出完全一致（含 includeClassics 与 reprompt）
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const server = createServer();
  const client = new Client({ name: 'classics-audit-test', version: '1.0.0' });
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  try {
    const qimenInput = {
      question: '谈判合作前景如何？',
      divinationTime: '2024-12-22T00:00:00Z',
      currentTime: '2026-05-15T04:00:00Z',
      qimen: { scope: 'hour' as const, method: 'zhuanpan' as const, juMethod: 'chaibu' as const },
      prompt: { includeClassics: true, schools: ['gongwei' as const] },
    };
    const direct: any = await calculate('qimen', qimenInput);
    const mcpCall = await client.callTool({ name: 'qimen', arguments: qimenInput });
    const mcpStructured = mcpCall.structuredContent as { prompt: { text: string }; data: unknown };
    assert.equal(mcpStructured.prompt.text, direct.prompt.text);
    assert.deepEqual(mcpStructured.data, direct.data);
  } finally {
    await Promise.all([client.close(), server.close()]);
  }
});

test('formatClassicExcerpts 严格过滤 pending、缺分类与缺出处条目，全过滤时按选项省略或给中性说明', () => {
  const suspicious = [
    {
      book: '待考古籍',
      title: '待考条目',
      quote: '绝不能泄露的待考正文甲',
      textType: 'pending' as const,
      edition: '某待核版本',
    },
    {
      book: '缺分类古籍',
      title: '未分类条目',
      quote: '绝不能泄露的未分类正文乙',
      edition: '某已知版本',
    },
    {
      book: '缺出处古籍',
      title: '无出处原典',
      quote: '绝不能泄露的缺出处正文丙',
      textType: 'verbatim' as const,
    },
    {
      book: '空白出处古籍',
      title: '空白出处释义',
      quote: '绝不能泄露的空白出处正文丁',
      textType: 'paraphrase' as const,
      edition: '   ',
    },
  ];

  for (const item of suspicious) {
    assert.equal(isPublishableClassicExcerpt(item), false);
  }

  // 全被筛掉且未启用 showEmptyNote -> 返回空串
  assert.equal(formatClassicExcerpts(suspicious, '典籍片段'), '');
  assert.equal(formatClassicExcerpts(suspicious, '典籍片段', { showEmptyNote: false }), '');

  // 全被筛掉且 showEmptyNote=true -> 仅输出简短中性说明，绝不泄露可疑正文
  const neutral = formatClassicExcerpts(suspicious, '典籍片段', { showEmptyNote: true });
  assert.match(neutral, /^【典籍片段】\n- 说明：/);
  for (const item of suspicious) {
    assert.equal(neutral.includes(item.quote), false);
  }
  assert.doesNotMatch(neutral, /待考（未核实原典直引）/);

  // 混入已核原典与可追溯释义 -> 仅输出合格条目，过滤其余条目
  const mixed = formatClassicExcerpts(
    [
      ...suspicious,
      {
        book: '皇极经世索隐',
        chapter: '经世观物总要',
        title: '世 · 三十年',
        quote: '三十年为一世，则一运得三百六十年，一会得一万八百年，一元得一十二万九千六百年。',
        textType: 'verbatim',
        edition: HUANGJI_SUOYIN_EDITION,
        provenance: {
          status: 'verified',
          edition: HUANGJI_SUOYIN_EDITION,
          sourceUrl: 'https://www.shidianguji.com/zh/book/SK1574/chapter/1l9mfbfej5tm0',
        },
      },
      {
        book: '穷通宝鉴',
        chapter: '甲日寅月',
        title: '甲木寅月调候要义',
        quote: '初春余寒未尽，先取丙火暖局，次配癸水润泽。',
        textType: 'paraphrase',
        edition: '《穷通宝鉴》（清·余春台编订，通行本整理释义）',
      },
    ],
    '典籍片段',
  );
  assert.match(mixed, /原典节录：「三十年为一世，则一运得三百六十年，一会得一万八百年，一元得一十二万九千六百年。」/);
  assert.match(mixed, /编者释义（非原文）：初春余寒未尽，先取丙火暖局，次配癸水润泽。/);
  assert.match(mixed, /出处\/版本：/);
  for (const item of suspicious) {
    assert.equal(mixed.includes(item.quote), false);
  }
});

test('皇极经世：SK1574 原典核对、epochYear=2000 世运手算切换边界、古籍开关、原盘追问与现代换算来源边界', async () => {
  // 1. 核对 src/systems/classics/huangji.ts 全部五条元会运世年短引均带已核版本与 verbatim 标识
  const hjExcerpts = selectHuangjiClassics();
  assert.equal(hjExcerpts.length, 5);
  for (const ex of hjExcerpts) {
    assert.equal(ex.textType, 'verbatim');
    assert.equal(ex.edition, HUANGJI_SUOYIN_EDITION);
    assert.match(ex.edition ?? '', /https:\/\/www\.shidianguji\.com\/zh\/book\/SK1574\/chapter\/1l9mfbfej5tm0/);
    assert.equal(isPublishableClassicExcerpt(ex), true);
  }
  const formattedHj = formatClassicExcerpts(hjExcerpts, '典籍片段');
  assert.match(formattedHj, /原典节录：「总一元有十二会、三百六十运、四千三百二十世。」/);
  assert.match(formattedHj, /原典节录：「月为会，自子至亥分十二会。星为运，自甲至癸凡三周，得三十运，为一会。」/);
  assert.match(formattedHj, /原典节录：「辰为世，自子至亥一周得十二世为一运。」/);
  assert.match(formattedHj, /原典节录：「三十年为一世，则一运得三百六十年，一会得一万八百年，一元得一十二万九千六百年。」/);
  assert.match(formattedHj, /原典节录：「会之用至年，故以会经运，始书年。」/);

  // 2. 独立手算边界：epochYear=2000，elapsedYears=29/30（世切换）与 359/360（运切换）
  const s29 = calculateCycle({ epochYear: 2000, elapsedYears: 29 });
  const s30 = calculateCycle({ epochYear: 2000, elapsedYears: 30 });
  assert.equal(s29.input.year, 2029);
  assert.equal(s29.position.yun.indexInHui, 1);
  assert.equal(s29.position.shi.indexInYun, 1);
  assert.equal(s29.position.shi.startYear, 2000);
  assert.equal(s29.position.shi.endYear, 2029);
  assert.equal(s29.position.year.indexInShi, 30);
  assert.equal(s29.progress.shi.remainingYearsAfterCurrent, 0);
  assert.equal(s29.progress.shi.nextCycleStartYear, 2030);

  assert.equal(s30.input.year, 2030);
  assert.equal(s30.position.yun.indexInHui, 1);
  assert.equal(s30.position.shi.indexInYun, 2);
  assert.equal(s30.position.shi.startYear, 2030);
  assert.equal(s30.position.shi.endYear, 2059);
  assert.equal(s30.position.year.indexInShi, 1);
  assert.equal(s30.progress.shi.remainingYearsAfterCurrent, 29);
  assert.equal(s30.progress.shi.nextCycleStartYear, 2060);

  const y359 = calculateCycle({ epochYear: 2000, elapsedYears: 359 });
  const y360 = calculateCycle({ epochYear: 2000, elapsedYears: 360 });
  assert.equal(y359.input.year, 2359);
  assert.equal(y359.position.yun.indexInHui, 1);
  assert.equal(y359.position.yun.startYear, 2000);
  assert.equal(y359.position.yun.endYear, 2359);
  assert.equal(y359.position.shi.indexInYun, 12);
  assert.equal(y359.position.year.indexInShi, 30);
  assert.equal(y359.progress.yun.remainingYearsAfterCurrent, 0);
  assert.equal(y359.progress.yun.nextCycleStartYear, 2360);

  assert.equal(y360.input.year, 2360);
  assert.equal(y360.position.yun.indexInHui, 2);
  assert.equal(y360.position.yun.startYear, 2360);
  assert.equal(y360.position.yun.endYear, 2719);
  assert.equal(y360.position.shi.indexInYun, 1);
  assert.equal(y360.position.year.indexInShi, 1);
  assert.equal(y360.progress.yun.remainingYearsAfterCurrent, 359);
  assert.equal(y360.progress.yun.nextCycleStartYear, 2720);

  // 3. 经真实入口验证：自定义纪元（无值年卦边界）、古籍开关与原盘追问切换
  const customOff: any = await calculate('huangji-jingshi', {
    question: '验证世运切换边界',
    currentTime: '2026-06-15T04:00:00Z',
    huangji: { mode: 'coordinate', epochYear: 2000, elapsedYears: 360 },
    prompt: { includeClassics: false },
  });
  assert.equal(customOff.data.chart.position.yun.indexInHui, 2);
  assert.equal(customOff.data.chart.position.shi.indexInYun, 1);
  assert.equal(customOff.data.chart.forecast, undefined);
  assert.equal(customOff.prompt.text.includes('【经典依据】'), false);
  assert.equal(customOff.prompt.text.includes('【典籍片段】'), false);
  assert.match(customOff.prompt.text, /自定义纪元只计算周期坐标，没有通行值年卦，不得虚构卦象/);

  const customOn: any = await calculate('huangji-jingshi', {
    question: '验证世运切换边界并附古籍',
    currentTime: '2026-06-15T04:00:00Z',
    huangji: { mode: 'coordinate', epochYear: 2000, elapsedYears: 360 },
    prompt: { includeClassics: true },
  });
  assert.match(customOn.prompt.text, /【经典依据】/);
  assert.match(customOn.prompt.text, /编者释义（非原文·资料提要）：/);
  assert.match(customOn.prompt.text, /【典籍片段】/);
  assert.match(customOn.prompt.text, /原典节录：「三十年为一世/);
  assert.match(customOn.prompt.text, /SK1574\/chapter\/1l9mfbfej5tm0/);

  // 原盘追问保持盘面一致并可动态关闭/开启古籍
  const followOff = await reprompt({
    method: 'huangji-jingshi',
    result: JSON.parse(JSON.stringify(customOn)),
    question: '追问：不附古籍只看下一世起点',
    currentTime: '2026-06-15T04:00:00Z',
    prompt: { includeClassics: false },
  });
  assert.equal(followOff.prompt.text.includes('【经典依据】'), false);
  assert.equal(followOff.prompt.text.includes('【典籍片段】'), false);
  assert.match(followOff.prompt.text, /2390/);

  // 4. 现代换算来源边界：六日逐爻模式明确列出资料来源且保留传统与现代换算区分
  const sixDayRes: any = await calculate('huangji-jingshi', {
    question: '核对现代换算口径来源',
    currentTime: '2026-06-15T04:00:00Z',
    huangji: { mode: 'six-day', dateTime: '2026-08-24T15:30:00+08:00', calendarModel: 'six-day-seven-part' },
    prompt: { includeClassics: true },
  });
  assert.match(sixDayRes.prompt.text, /资料来源：/);
  assert.match(sixDayRes.prompt.text, /【六日逐爻】/);
  assert.match(sixDayRes.prompt.text, /原典节录：「会之用至年，故以会经运，始书年。」/);
});

test('第三轮：reference.classics 统一门控与 formatClassicExcerpts 严防待考/缺出处/不匹配外泄', () => {
  const mixed = [
    {
      id: 'valid-summary',
      book: '遁甲演义',
      chapter: '卷一·烟波钓叟赋',
      summary: '依节气与阴阳遁定局，在九宫布列三奇六仪。',
      application: '适用于已明确阴阳遁与九宫的奇门盘。',
      sourceUrl: 'https://www.shidianguji.com/book/SK1616/chapter/1l9lop9pxu33o',
      textType: 'summary' as const,
    },
    {
      id: 'pending-summary',
      book: '待考秘本',
      chapter: '卷一',
      summary: '待考秘本绝密口诀正文绝不可泄漏。',
      application: '仅待考测试。',
      sourceUrl: 'https://example.com/pending',
      textType: 'pending' as const,
    },
    {
      id: 'missing-url',
      book: '无链接书',
      chapter: '卷二',
      summary: '缺少可追溯链接的资料提要绝不可泄漏。',
      application: '测试缺出处拦截。',
      textType: 'summary' as const,
    },
    {
      id: 'missing-chapter',
      book: '缺篇目书',
      chapter: '',
      summary: '缺少篇目的资料提要绝不可泄漏。',
      application: '测试缺篇目拦截。',
      sourceUrl: 'https://example.com/no-chapter',
      textType: 'summary' as const,
    },
    {
      id: 'mismatched-summary',
      book: '不匹配书',
      chapter: '卷三',
      summary: '当前盘面不匹配时绝不可输出的提要。',
      application: '仅用于特定未命中条件。',
      sourceUrl: 'https://example.com/mismatch',
      textType: 'summary' as const,
    },
  ];

  assert.equal(isPublishableReferenceClassic(mixed[0]), true);
  assert.equal(isPublishableReferenceClassic(mixed[1]), false);
  assert.equal(isPublishableReferenceClassic(mixed[2]), false);
  assert.equal(isPublishableReferenceClassic(mixed[3]), false);

  const matched = formatReferenceClassics(
    mixed,
    (entry) => ({
      matched: entry.id === 'valid-summary',
      matchedCondition: '实盘已确定阳遁一局与九宫',
    }),
    '经典依据',
  );
  assert.match(matched, /^【经典依据】\n- 《遁甲演义·卷一·烟波钓叟赋》：编者释义（非原文·资料提要）：/);
  assert.match(matched, /出处\/版本：https:\/\/www\.shidianguji\.com\/book\/SK1616\/chapter\/1l9lop9pxu33o/);
  assert.match(matched, /命中条件：实盘已确定阳遁一局与九宫/);
  assert.equal(matched.includes('待考秘本'), false);
  assert.equal(matched.includes('无链接书'), false);
  assert.equal(matched.includes('缺篇目书'), false);
  assert.equal(matched.includes('不匹配书'), false);
  assert.equal(matched.includes('待考'), false);

  // 全部不匹配时仅输出中性说明，不泄漏任何条目正文或“待考”字样
  const emptyMatched = formatReferenceClassics(mixed, () => false, '经典依据');
  assert.match(emptyMatched, /^【经典依据】\n- 说明：/);
  assert.equal(emptyMatched.includes('遁甲演义'), false);
  assert.equal(emptyMatched.includes('待考'), false);

  // ClassicExcerpt 即使在 verificationNote 带“待考”也不会向提示词输出“待考”
  const safeExcerptBlock = formatClassicExcerpts(
    [
      {
        book: '滴天髓',
        chapter: '论天干',
        title: '甲木',
        quote: '甲木参天，脱胎要火。',
        textType: 'verbatim',
        edition: '《滴天髓·论天干》（维基文库公开转录本）',
        provenance: {
          status: 'verified',
          edition: '《滴天髓·论天干》（维基文库公开转录本）',
          sourceUrl: 'https://zh.wikisource.org/w/index.php?title=%E6%BB%B4%E5%A4%A9%E9%AB%93/02&oldid=3211656',
        },
        verificationNote: '此注含待考字样不得泄入提示词',
      },
      {
        book: '待考旧录',
        title: '待考条',
        quote: '待考旧录正文不可泄漏。',
        textType: 'pending',
        edition: '待考版本',
      },
    ],
    '典籍片段',
    { showEmptyNote: true },
  );
  assert.match(safeExcerptBlock, /原典节录：「甲木参天，脱胎要火。」/);
  assert.equal(safeExcerptBlock.includes('待考'), false);
  assert.equal(safeExcerptBlock.includes('待考旧录正文不可泄漏'), false);
});

test('第三轮：小六壬歌诀据维基文库《玉匣记》逐字校订并移除未经核实的《多能鄙事》卷八归属', async () => {
  // 1. 核对六宫逐字底本与转录本说明，彻底清除 1946《大杂字万事不求人》
  const expectedVerbs: Record<string, string> = {
    大安: '求谋在神方',
    留连: '求谋日示明',
    速喜: '田定六畜吉',
    赤口: '赤日主口舌',
    小吉: '小吉最吉昌',
    空亡: '官事有刑场',
  };
  for (const [palace, needle] of Object.entries(expectedVerbs)) {
    const excerpts = selectXiaoliurenClassics(palace);
    assert.equal(excerpts.length, 1);
    assert.equal(excerpts[0].textType, 'verbatim');
    assert.equal(excerpts[0].book, '玉匣记');
    assert.ok(excerpts[0].quote.includes(needle), `${palace} 应包含维基文库原文 ${needle}`);
    assert.match(excerpts[0].edition ?? '', /维基文库转录本，未据特定刻本校勘/);
    assert.ok(excerpts[0].edition?.includes(XIAOLIUREN_YUXIAJI_URL));
  }
  assert.ok(selectXiaoliurenClassics('赤口')[0].quote.includes('更须访咒诅'));

  // 2. 通行掌诀时间起课：calculate + reprompt 命中《玉匣记》起法提要与逐字原典，且无 1946 本或《多能鄙事》卷八
  const commonOn: any = await calculate('xiaoliuren', {
    question: '今日出行顺利吗',
    currentTime: '2025-01-01T00:00:00Z',
    xiaoliuren: { rule: 'common' },
    prompt: { includeClassics: true },
  });
  assert.match(commonOn.prompt.text, /【经典依据】/);
  assert.match(commonOn.prompt.text, /《玉匣记·杂占篇·李淳风六壬时课》：编者释义（非原文·资料提要）：/);
  assert.match(commonOn.prompt.text, /维基文库转录本，未据特定刻本校勘/);
  assert.match(commonOn.prompt.text, /【典籍片段】/);
  assert.match(commonOn.prompt.text, /原典节录：「/);
  assert.equal(commonOn.prompt.text.includes('大杂字万事不求人'), false);
  assert.equal(commonOn.prompt.text.includes('1946'), false);
  assert.equal(commonOn.prompt.text.includes('多能鄙事'), false);

  const commonFollowOff = await reprompt({
    method: 'xiaoliuren',
    result: JSON.parse(JSON.stringify(commonOn)),
    question: '关闭古籍追问',
    prompt: { includeClassics: false },
  });
  assert.equal(commonFollowOff.prompt.text.includes('【经典依据】'), false);
  assert.equal(commonFollowOff.prompt.text.includes('【典籍片段】'), false);

  // 3. duoneng 隔宫起日口径：保留算法结果，不冒用《多能鄙事》卷八作为已核古籍依据
  const duonengOn: any = await calculate('xiaoliuren', {
    question: '合作是否顺利',
    currentTime: '2025-01-01T00:00:00Z',
    xiaoliuren: { rule: 'duoneng' },
    prompt: { includeClassics: true },
  });
  assert.equal(duonengOn.data.rule, 'duoneng');
  assert.equal(duonengOn.prompt.text.includes('《多能鄙事》卷八'), false);
  assert.match(duonengOn.prompt.text, /【经典依据】\n- 说明：.*duoneng.*不作古籍原典归属/);
  assert.match(duonengOn.prompt.text, /【典籍片段】/);
  assert.match(duonengOn.prompt.text, /维基文库转录本，未据特定刻本校勘/);

  const duonengFollowOn = await reprompt({
    method: 'xiaoliuren',
    result: JSON.parse(JSON.stringify(duonengOn)),
    question: '继续追问隔宫起日口径',
    prompt: { includeClassics: true },
  });
  assert.equal(duonengFollowOn.prompt.text.includes('《多能鄙事》卷八'), false);
  assert.match(duonengFollowOn.prompt.text, /【经典依据】\n- 说明：.*duoneng/);

  // 4. prompt-profile 在 includeClassics: true 时保留古籍出处 URL，关闭时剥离古籍段落
  const distilledOn = distillPromptForUser(commonOn.prompt.text, { includeClassics: true });
  assert.ok(distilledOn.includes(XIAOLIUREN_YUXIAJI_URL));
  const distilledOff = distillPromptForUser(commonOn.prompt.text, { includeClassics: false });
  assert.equal(distilledOff.includes('【经典依据】'), false);
  assert.equal(distilledOff.includes('【典籍片段】'), false);
});

test('第三轮：taiyi、meihua、wuyun、qimen、liuyao 实盘 calculate + reprompt 统一门控与不匹配反例', async () => {
  // 1. 太乙：岁计命中上元积年提要；时计不得注入岁计积年提要；未核《太乙淘金歌》pending 不得泄漏
  const taiyiYear: any = await calculate('taiyi', {
    question: '年度局势如何',
    currentTime: '2025-01-01T00:00:00Z',
    taiyi: { scope: 'year', year: 2025 },
    prompt: { includeClassics: true },
  });
  assert.match(taiyiYear.prompt.text, /【经典依据】/);
  assert.match(taiyiYear.prompt.text, /卷一·推上元积年/);
  assert.match(taiyiYear.prompt.text, /编者释义（非原文·资料提要）：/);
  assert.match(taiyiYear.prompt.text, /出处\/版本：https?:\/\//);
  assert.match(taiyiYear.prompt.text, /原典节录：「五将者，太乙监将/);
  assert.equal(taiyiYear.prompt.text.includes('太乙淘金歌'), false);

  const taiyiHour: any = await calculate('taiyi', {
    question: '此刻时计局势',
    currentTime: '2025-05-01T08:00:00Z',
    taiyi: { scope: 'hour', date: '2025-05-01T08:00:00Z' },
    prompt: { includeClassics: true },
  });
  assert.equal(taiyiHour.prompt.text.includes('卷一·推上元积年'), false);
  assert.match(taiyiHour.prompt.text, /推五将所主法》：编者释义（非原文·资料提要）：/);
  const taiyiHourFollow = await reprompt({
    method: 'taiyi',
    result: JSON.parse(JSON.stringify(taiyiHour)),
    question: '时计追问',
    prompt: { includeClassics: true },
  });
  assert.equal(taiyiHourFollow.prompt.text.includes('卷一·推上元积年'), false);
  assert.match(taiyiHourFollow.prompt.text, /推五将所主法》：编者释义（非原文·资料提要）：/);

  // 2. 梅花：传统报数起卦命中触机取数+体用；随机起卦不得注入“为人占/物卦起例”触机提要
  const meihuaNum: any = await calculate('meihua', {
    question: '项目合作前景',
    currentTime: '2025-01-01T00:00:00Z',
    meihua: { method: 'number', number: 135 },
    prompt: { includeClassics: true },
  });
  assert.match(meihuaNum.prompt.text, /卷一·为人占、自己占、物卦起例》：编者释义（非原文·资料提要）：/);
  assert.match(meihuaNum.prompt.text, /卷二·体用总诀》：编者释义（非原文·资料提要）：/);

  const meihuaRand: any = await calculate('meihua', {
    question: '随机一占看走势',
    currentTime: '2025-01-01T00:00:00Z',
    meihua: { method: 'random' },
    prompt: { includeClassics: true },
  });
  assert.equal(meihuaRand.prompt.text.includes('为人占、自己占、物卦起例'), false);
  assert.match(meihuaRand.prompt.text, /卷二·体用总诀》：编者释义（非原文·资料提要）：/);

  const meihuaRandOff = await reprompt({
    method: 'meihua',
    result: JSON.parse(JSON.stringify(meihuaRand)),
    question: '关闭古籍追问',
    prompt: { includeClassics: false },
  });
  assert.equal(meihuaRandOff.prompt.text.includes('【经典依据】'), false);
  assert.equal(meihuaRandOff.prompt.text.includes('【卦爻辞辅助资料】'), false);
  assert.equal(meihuaRandOff.prompt.text.includes('【典籍片段】'), false);

  // 3. 五运六气：开启古籍仅输出已核 DZ1018《天元纪大论》，不泄未核《至真要大论》《气交变大论》《三因》
  const wuyunOff: any = await calculate('wuyun-liuqi', {
    question: '2025 运气如何',
    currentTime: '2025-01-01T00:00:00Z',
    wuyun: { year: 2025 },
    prompt: { includeClassics: false },
  });
  assert.equal(wuyunOff.prompt.text.includes('至真要大论'), false);
  assert.equal(wuyunOff.prompt.text.includes('气交变大论'), false);
  assert.equal(wuyunOff.prompt.text.includes('【经典依据】'), false);

  const wuyunOn: any = await calculate('wuyun-liuqi', {
    question: '2025 运气与古籍依据',
    currentTime: '2025-01-01T00:00:00Z',
    wuyun: { year: 2025 },
    prompt: { includeClassics: true },
  });
  assert.match(wuyunOn.prompt.text, /《黄帝内经素问·天元纪大论》：编者释义（非原文·资料提要）：/);
  assert.match(wuyunOn.prompt.text, /DZ1018\/chapter\/1k85j5ct44fmu/);
  assert.match(wuyunOn.prompt.text, /原典节录：「乙庚之岁，金运统之。」/);
  assert.equal(wuyunOn.prompt.text.includes('至真要大论'), false);
  assert.equal(wuyunOn.prompt.text.includes('气交变大论'), false);

  // 4. 奇门与六爻：每条【经典依据】均含资料提要标注、出处 URL 与命中条件
  const qimenOn: any = await calculate('qimen', {
    question: '洽谈合作是否顺利',
    currentTime: '2025-01-01T04:00:00Z',
    prompt: { includeClassics: true },
  });
  const qimenClassicsBlock = qimenOn.prompt.text.split('【经典依据】\n')[1]?.split('\n\n')[0] ?? '';
  assert.ok(qimenClassicsBlock.length > 0);
  for (const line of qimenClassicsBlock.split('\n')) {
    assert.match(line, /编者释义（非原文·资料提要）：/);
    assert.match(line, /出处\/版本：https?:\/\//);
    assert.match(line, /命中条件：/);
  }

  // 六爻静卦（无动爻、且校验每条经典依据均带统一标注）
  const liuyaoOn: any = await calculate('liuyao', {
    question: '求职结果如何',
    currentTime: '2025-01-01T04:00:00Z',
    liuyao: { method: 'manual', yaos: [7, 8, 7, 8, 7, 8] },
    prompt: { includeClassics: true },
  });
  const liuyaoClassicsBlock = liuyaoOn.prompt.text.split('【经典依据】\n')[1]?.split('\n\n')[0] ?? '';
  assert.ok(liuyaoClassicsBlock.length > 0);
  for (const line of liuyaoClassicsBlock.split('\n')) {
    assert.match(line, /编者释义（非原文·资料提要）：/);
    assert.match(line, /出处\/版本：https?:\/\//);
    assert.match(line, /命中条件：/);
  }
});

test('第三轮：Worker HTTP (/api/calculate, /api/prompt) 与 MCP (tools/call) 共享同一古籍筛选门控', async () => {
  const env = {
    ASSETS: { fetch: async () => new Response('asset') },
    ENABLED_METHODS: 'xiaoliuren,taiyi',
  };
  const post = (path: string, body: unknown) =>
    worker.fetch(
      new Request(`https://local${path}`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'application/json, text/event-stream',
        },
        body: JSON.stringify(body),
      }),
      env,
    );

  const xlrInput = {
    question: '问近况',
    currentTime: '2025-01-01T00:00:00Z',
    xiaoliuren: { rule: 'common' as const },
    prompt: { includeClassics: true },
  };
  const httpCalc = await post('/api/calculate', { method: 'xiaoliuren', input: xlrInput });
  assert.equal(httpCalc.status, 200);
  const httpResult: any = await httpCalc.json();
  assert.match(httpResult.prompt.text, /《玉匣记·杂占篇·李淳风六壬时课》：编者释义（非原文·资料提要）：/);
  assert.equal(httpResult.prompt.text.includes('多能鄙事'), false);
  assert.equal(httpResult.prompt.text.includes('大杂字万事不求人'), false);

  const httpPrompt = await post('/api/prompt', {
    method: 'xiaoliuren',
    result: httpResult,
    question: 'HTTP 追问古籍',
    prompt: { includeClassics: true },
  });
  assert.equal(httpPrompt.status, 200);
  const httpFollow: any = await httpPrompt.json();
  assert.match(httpFollow.prompt.text, /维基文库转录本，未据特定刻本校勘/);
  assert.equal(httpFollow.prompt.text.includes('多能鄙事'), false);

  const mcpTaiyi = await post('/mcp', {
    jsonrpc: '2.0',
    id: 1,
    method: 'tools/call',
    params: {
      name: 'taiyi',
      arguments: {
        question: 'MCP 时计核验',
        currentTime: '2025-05-01T08:00:00Z',
        taiyi: { scope: 'hour', date: '2025-05-01T08:00:00Z' },
        prompt: { includeClassics: true },
      },
    },
  });
  assert.equal(mcpTaiyi.status, 200);
  const mcpPayload: any = await mcpTaiyi.json();
  const mcpPromptText: string = mcpPayload.result.structuredContent.prompt.text;
  assert.equal(mcpPromptText.includes('卷一·推上元积年'), false);
  assert.match(mcpPromptText, /推五将所主法》：编者释义（非原文·资料提要）：/);
  assert.equal(mcpPromptText.includes('太乙淘金歌'), false);
});

test('第四轮·方向1：古籍关闭/reprompt去promptOptions/缓存切换/残留假出处均严密拦截', async () => {
  // 1. reprompt 剥离 result.promptOptions 且不传 request.prompt 时，不得从 data.input.prompt 复活 includeClassics: true
  const ziweiOn: any = await calculate('ziwei', {
    question: '事业格局如何',
    gender: 'male',
    birth: { year: 1990, month: 5, day: 15, clock: { kind: 'exact', hour: 10, minute: 30, second: 0 }, timezone: 8 },
    currentTime: '2026-05-15T04:00:00Z',
    prompt: { includeClassics: true },
  });
  const ziweiStripped = JSON.parse(JSON.stringify(ziweiOn));
  delete ziweiStripped.promptOptions;
  const ziweiReOff = await reprompt({
    method: 'ziwei',
    result: ziweiStripped,
    question: '关闭古籍追问紫微',
    currentTime: '2026-05-15T04:00:00Z',
  });
  assert.equal(ziweiReOff.prompt.text.includes('【典籍片段】'), false);

  const qizhengOn: any = await calculate('qizheng', {
    question: '事业如何',
    birth: {
      year: 1990,
      month: 5,
      day: 15,
      hour: 10,
      minute: 30,
      second: 0,
      timezone: 8,
      longitude: 116.4,
      latitude: 39.9,
    },
    currentTime: '2026-05-15T04:00:00Z',
    prompt: { includeClassics: true },
  });
  const qizhengStripped = JSON.parse(JSON.stringify(qizhengOn));
  delete qizhengStripped.promptOptions;
  const qizhengReOff = await reprompt({
    method: 'qizheng',
    result: qizhengStripped,
    question: '关闭古籍追问七政',
    currentTime: '2026-05-15T04:00:00Z',
  });
  assert.equal(qizhengReOff.prompt.text.includes('【典籍片段】'), false);

  const almOn: any = await calculate('almanac', {
    question: '签约择日',
    topic: 'contract',
    startDate: '2026-06-01',
    endDate: '2026-06-03',
    prompt: { includeClassics: true },
  });
  const almStripped = JSON.parse(JSON.stringify(almOn));
  delete almStripped.promptOptions;
  const almReOff = await reprompt({
    method: 'almanac',
    result: almStripped,
    question: '关闭古籍追问黄历',
    currentTime: '2026-06-01T00:00:00Z',
  });
  assert.equal(almReOff.prompt.text.includes('【典籍片段】'), false);

  // 2. 小六壬 duoneng：data.ruleLabel、evidenceAnalysis.limitations 与 prompt 均不得残留《多能鄙事》
  const duonengRes: any = await calculate('xiaoliuren', {
    question: '出行平安否',
    currentTime: '2025-01-01T00:00:00Z',
    xiaoliuren: { rule: 'duoneng' },
    prompt: { includeClassics: true },
  });
  assert.equal(duonengRes.data.ruleLabel.includes('多能鄙事'), false);
  assert.equal(JSON.stringify(duonengRes.data.evidenceAnalysis).includes('多能鄙事'), false);
  assert.equal(duonengRes.prompt.text.includes('多能鄙事'), false);
  assert.equal(duonengRes.prompt.text.includes('大杂字万事不求人'), false);

  // 3. 梅花关闭古籍时，保留万物属类语义但不强冠《梅花易数·万物属类》假书名
  const mhOff: any = await calculate('meihua', {
    question: '项目推进阻力',
    divinationTime: '2025-01-01T00:00:00Z',
    meihua: { method: 'number', number: 135 },
    prompt: { includeClassics: false },
  });
  assert.equal(mhOff.prompt.text.includes('《梅花易数·万物属类》'), false);
  assert.equal(mhOff.prompt.text.includes('【典籍片段】'), false);
  assert.equal(mhOff.prompt.text.includes('【经典依据】'), false);
  assert.match(mhOff.prompt.text, /万物属类/);

  // 4. 紫微结构化门控：紫微与天府分居不同宫位时，selectZiweiClassicsForPalaces 绝不误触发「紫府同宫」
  const separatedPalaces = [
    { name: '命宫', majorStars: [{ name: '紫微' }], minorStars: [] },
    { name: '财帛', majorStars: [{ name: '天府' }], minorStars: [] },
  ];
  const samePalaces = [
    { name: '命宫', majorStars: [{ name: '紫微' }, { name: '天府' }], minorStars: [] },
  ];
  assert.equal(
    selectZiweiClassicsForPalaces(separatedPalaces, 8).some((e) => e.title === '紫府同宫'),
    false,
    '紫微与天府不同宫时不得误触发紫府同宫',
  );
  assert.equal(
    selectZiweiClassicsForPalaces(samePalaces, 8).some((e) => e.title === '紫府同宫'),
    true,
    '紫微与天府同宫时应触发紫府同宫',
  );

  // 5. 多术数合参共享 cache 从 includeClassics: true 切到 false，不得泄露典籍段落
  const person = createDefaultPersonalCase({
    id: 'r4-cache-test',
    name: '缓存切换测试',
    gender: 'male',
    calendar: 'solar',
    year: '1990',
    month: '5',
    day: '15',
    timeIndex: 5,
    birthHour: '10',
    birthMinute: '30',
    birthSecond: '0',
    useTrueSolarTime: false,
    birthPlace: '北京市东城区',
    longitude: 116.4,
    latitude: 39.9,
    timezone: 8,
  });
  const sharedCache = new Map<string, HecanComputedEntry>();
  const hecanOn = await runMultiHecan({
    person,
    selectedSystems: ['bazi', 'ziwei'],
    question: '事业格局如何',
    options: { includeClassics: true, cache: sharedCache, applyGlobalRules: false },
  });
  assert.match(hecanOn.result.prompt.text, /【典籍参考】/);
  const hecanOff = await runMultiHecan({
    person,
    selectedSystems: ['bazi', 'ziwei'],
    question: '事业格局如何',
    options: { includeClassics: false, cache: sharedCache, applyGlobalRules: false },
  });
  assert.equal(hecanOff.result.prompt.text.includes('【典籍参考】'), false);
  assert.equal(hecanOff.result.prompt.text.includes('【典籍片段】'), false);
});

test('第四轮·方向2：合参区分相互印证/互补/冲突/输入不足无法比较，禁止落陷化忌强说成共振、重复计数或未选术数串味', async () => {
  // 1. 紫微煞曜/贵人落陷或化忌时，必须判为 conflict 而非正面同向共振
  const conflictBazi = {
    pillars: {
      year: { zhi: '丑' },
      month: { zhi: '卯' },
      day: { zhi: '子' },
      hour: { zhi: '寅' },
    },
    shensha: {
      entries: [
        { name: '羊刃', position: 'month' as const, branch: '卯' },
        { name: '天乙贵人', position: 'year' as const, branch: '丑' },
      ],
    },
    strength: { status: '偏强' },
    patternOverview: { pattern: '七杀格', source: '月令' },
  };
  const palaceNames = ['命宫', '兄弟', '夫妻', '子女', '财帛', '疾厄', '迁移', '仆役', '官禄', '田宅', '福德', '父母'];
  const constrainedZiwei = {
    natal: {
      palaces: palaceNames.map((name, index) => ({
        index,
        name,
        isBodyPalace: name === '命宫',
        majorStars:
          name === '命宫'
            ? [{ name: '七杀', type: 'major', brightness: '陷' }]
            : name === '官禄'
              ? [{ name: '紫微', type: 'major', mutagen: '忌' }]
              : [],
        minorStars:
          name === '命宫'
            ? [
                { name: '擎羊', type: 'tough', brightness: '陷' },
                { name: '左辅', type: 'soft', mutagen: '忌' },
              ]
            : [],
        adjectiveStars: [],
      })),
    },
  };
  const corrConflict = evaluateBaziZiweiCorroboration(conflictBazi, constrainedZiwei);
  assert.equal(corrConflict.shaYao.isHarmonized, false);
  assert.equal(corrConflict.shaYao.relation, 'conflict');
  assert.match(corrConflict.shaYao.judgment, /冲突|落陷|化忌/);
  assert.equal(corrConflict.guiRen.isDoubleBlessed, false);
  assert.equal(corrConflict.guiRen.relation, 'conflict');
  assert.match(corrConflict.guiRen.judgment, /冲突|落陷|化忌/);
  // 验证 crossSystemBalance 不再重复计入 shaYao/guiRen 底层证据
  assert.equal(
    corrConflict.crossSystemBalance.resonances.some((r) => r.topic.includes('煞曜') || r.topic.includes('贵人')),
    false,
  );
  assert.equal(
    corrConflict.crossSystemBalance.tensions.some((t) => t.topic.includes('煞曜') || t.topic.includes('贵人')),
    false,
  );
  const corrSection = formatCorroborationSection(corrConflict);
  assert.match(corrSection, /冲突/);

  // 2. 缺时辰三柱八字不得判作「资料完整」，必须归入「因输入不足无法比较」
  const threePillarCorr = evaluateBaziZiweiCorroboration(
    { ...conflictBazi, isThreePillars: true },
    constrainedZiwei,
  );
  assert.equal(threePillarCorr.crossSystemBalance.dataStatus, '部分格局资料缺项');
  assert.ok(threePillarCorr.crossSystemBalance.incomparable.length > 0);
  const balText = formatCrossSystemBalanceSection(threePillarCorr);
  assert.match(balText, /因输入不足无法比较/);
  assert.equal(balText.includes('未检出显著结构张力'), false);

  // 3. 验证硬编码跨体系映射模块 src/systems/minglu-resonance.ts 已被彻底删除，命录不再输出投票共振
  assert.equal(
    existsSync(path.resolve(process.cwd(), 'src/systems/minglu-resonance.ts')),
    false,
    'src/systems/minglu-resonance.ts 及其硬编码跨体系映射必须彻底删除',
  );
  const mingluExact: any = await calculate('minglu', {
    question: '综合看看事业与财运',
    gender: 'male',
    birth: { year: 1990, month: 5, day: 15, clock: { kind: 'exact', hour: 10, minute: 30, second: 0 }, timezone: 8 },
    location: { longitude: 116.4, latitude: 39.9 },
    currentTime: '2026-05-15T04:00:00Z',
    prompt: { includeClassics: false },
  });
  assert.equal(mingluExact.prompt.text.includes('【跨体系自动共振与分歧核验】'), false);
  assert.equal(mingluExact.prompt.text.includes('火风外拓倾向'), false);
  assert.equal(mingluExact.prompt.text.includes('土水沉稳内聚'), false);
  assert.equal(mingluExact.prompt.text.includes('【典籍片段】'), false);
  assert.match(mingluExact.prompt.text, /【八字×紫微专用结构化互证（同确切出生时刻）】/);
  assert.match(mingluExact.prompt.text, /无共同量纲（无法比较\/依据不足）/);

  const mingluUnknown: any = await calculate('minglu', {
    question: '未知时辰综合参看',
    gender: 'male',
    birth: { year: 1990, month: 5, day: 15, clock: { kind: 'unknown' }, timezone: 8 },
    currentTime: '2026-05-15T04:00:00Z',
    prompt: { includeClassics: false },
  });
  assert.equal(mingluUnknown.data.crossSynthesis.baziZiweiCorroboration, null);
  assert.equal(mingluUnknown.prompt.text.includes('【八字×紫微专用结构化互证（同确切出生时刻）】'), false);
  assert.match(mingluUnknown.prompt.text, /无法比较\/依据不足/);

  // 4. 自选合参严格按所选体系呈现：不同体系相似标签不得得出共振/投票；八字+紫微+星盘并选时显式声明仅限八字×紫微配对
  const exactPerson = createDefaultPersonalCase({
    id: 'r4-select-test',
    name: '自选合参测试',
    gender: 'female',
    calendar: 'solar',
    year: '1990',
    month: '5',
    day: '15',
    timeIndex: 7,
    birthHour: '14',
    birthMinute: '30',
    birthSecond: '0',
    useTrueSolarTime: false,
    birthPlace: '北京市东城区',
    longitude: 116.4,
    latitude: 39.9,
    timezone: 8,
  });
  const selectedOnly = await runMultiHecan({
    person: exactPerson,
    selectedSystems: ['bazi', 'astrolabe'],
    question: '事业发展方向',
    options: { includeClassics: false, applyGlobalRules: false },
  });
  assert.deepEqual(selectedOnly.result.data.computedSystems, ['bazi', 'astrolabe']);
  assert.equal(selectedOnly.result.data.corroboration, undefined);
  assert.equal(selectedOnly.result.data.crossResonance, undefined);
  assert.match(selectedOnly.result.prompt.text, /无法比较\/依据不足/);
  assert.equal(selectedOnly.result.prompt.text.includes('紫微斗数精要'), false);
  assert.equal(selectedOnly.result.prompt.text.includes('七政四余精要'), false);
  assert.equal(selectedOnly.result.prompt.text.includes('奇门终身局精要'), false);
  assert.equal(selectedOnly.result.prompt.text.includes('火风外拓倾向'), false);
  assert.equal(selectedOnly.result.prompt.text.includes('【典籍参考】'), false);

  const threeSysExact = await runMultiHecan({
    person: exactPerson,
    selectedSystems: ['bazi', 'ziwei', 'astrolabe'],
    question: '事业与财务走向',
    options: { includeClassics: false, applyGlobalRules: false },
  });
  assert.deepEqual(threeSysExact.result.data.computedSystems, ['bazi', 'ziwei', 'astrolabe']);
  assert.match(threeSysExact.result.prompt.text, /仅适用于同一确切出生时刻的八字×紫微专用结构化互证/);
  assert.match(threeSysExact.result.prompt.text, /其余已选体系边界（西洋星盘）.*无共同量纲（无法比较\/依据不足）/);
  assert.equal(threeSysExact.result.prompt.text.includes('七政四余精要'), false);
  assert.equal(threeSysExact.result.prompt.text.includes('奇门终身局精要'), false);

  const unknownPerson = createDefaultPersonalCase({
    id: 'r4-unknown-test',
    name: '未知时辰合参',
    gender: 'male',
    calendar: 'solar',
    year: '1992',
    month: '8',
    day: '20',
    timeIndex: 'unknown',
    birthHour: '',
    birthMinute: '',
    birthSecond: '',
    useTrueSolarTime: false,
  });
  const unknownHecan = await runMultiHecan({
    person: unknownPerson,
    selectedSystems: ['bazi', 'ziwei'],
    question: '事业格局',
    options: { includeClassics: false, applyGlobalRules: false },
  });
  assert.equal(unknownHecan.result.data.corroboration, undefined);
  assert.equal(unknownHecan.result.data.crossResonance, undefined);
  assert.match(unknownHecan.result.prompt.text, /因出生时辰未定（输入不足\/无法比较）/);
});

test('第四轮·方向3：逐条核实增删卜易、梅花、奇门、滴天髓、大六壬直引与释义底本出处', () => {
  // 1. 六爻《增删卜易》卷二月破章与旬空章原典校订与公开出处
  const lyExcerpts = selectLiuyaoClassics({
    hasVoid: true,
    hasMonthBreak: true,
    hasTabooClash: true,
    hasFuShen: true,
  });
  const xunKong = lyExcerpts.find((e) => e.chapter === '卷二·旬空章');
  const yuePo = lyExcerpts.find((e) => e.chapter === '卷二·月破章');
  assert.equal(xunKong?.textType, 'verbatim');
  assert.match(xunKong?.quote ?? '', /有卦不动为空/);
  assert.match(xunKong?.edition ?? '', /https:\/\/zh\.wikisource\.org\/wiki\/增刪卜易\/卷二/);
  assert.match(xunKong?.edition ?? '', /简体转写未逐字校勘刻本/);
  assert.equal(yuePo?.textType, 'verbatim');
  assert.equal(
    yuePo?.quote,
    '既动则有祸福之基，目下虽破，出月则不破，今日虽破，实破之日则不破，合之日则不破。',
  );
  assert.match(yuePo?.edition ?? '', /https:\/\/zh\.wikisource\.org\/wiki\/增刪卜易\/卷二/);

  // 2. 梅花《体用论》校订与公开出处
  const mhExcerpts = selectMeihuaClassics({
    relation: '用生体',
    supportPartyCount: 3,
    drainPartyCount: 1,
  });
  const tiYongLun = mhExcerpts.find((e) => e.chapter === '卷二·体用论');
  assert.equal(tiYongLun?.textType, 'verbatim');
  assert.equal(tiYongLun?.quote, '生体多者则愈吉，克体多者则愈凶。');
  assert.match(tiYongLun?.edition ?? '', /https:\/\/zh\.wikisource\.org\/wiki\/梅花易數/);

  // 3. 奇门《三奇入墓》降级为释义、《玉女守门》裁剪至经核原句、《烟波钓叟歌》带公开链接
  const qmExcerpts = selectQimenClassics({
    hasRuMu: true,
    hitPatterns: ['日奇入墓', '玉女守门'],
  });
  const sanQiRuMu = qmExcerpts.find((e) => e.title === '三奇入墓宫位');
  const yuNv = qmExcerpts.find((e) => e.title === '玉女守门');
  const ruMu = qmExcerpts.find((e) => e.title === '天干入墓总诀');
  assert.equal(sanQiRuMu?.textType, 'paraphrase');
  assert.equal(yuNv?.textType, 'verbatim');
  assert.equal(yuNv?.quote, '地盘六丁守直使之门也。');
  assert.match(yuNv?.edition ?? '', /https:\/\/ctext\.org\/wiki\.pl\?if=gb&res=413913/);
  assert.match(ruMu?.edition ?? '', /https:\/\/zh\.wikisource\.org\/wiki\/煙波釣叟歌/);

  // 4. 八字《从儿格》归属《滴天髓·顺局》并作「构门闾」
  const bzExcerpts = selectBaziClassics('乙', '从儿格');
  const congEr = bzExcerpts.find((e) => e.title === '从儿格');
  assert.equal(congEr?.textType, 'verbatim');
  assert.equal(congEr?.chapter, '顺局');
  assert.match(congEr?.quote ?? '', /吾儿成气构门闾/);
  assert.match(congEr?.variantNote ?? '', /从象.*构樊篱/);
  assert.match(congEr?.edition ?? '', /https:\/\/zh\.wikisource\.org\/wiki\/滴天髓/);

  // 5. 大六壬九宗门与天将总论带四库全书本维基文库链接与转录说明
  const lrExcerpts = selectLiurenClassics({
    transmissionRule: '元首课',
    generals: ['贵人'],
  });
  const jzm = lrExcerpts.find((e) => e.chapter === '卷一·起例·九宗门');
  const tjzl = lrExcerpts.find((e) => e.chapter === '卷二·天将总论');
  assert.match(jzm?.edition ?? '', /https:\/\/zh\.wikisource\.org\/wiki\/六壬大全_\(四庫全書本\)\/卷01/);
  assert.match(tjzl?.edition ?? '', /https:\/\/zh\.wikisource\.org\/wiki\/六壬大全_\(四庫全書本\)\/卷02/);
});

test('第五轮：三层古籍出处模型防伪引文/虚构页码与版本、全库禁用词清零及提示词防编造与高风险边界', () => {
  // 1. 格式化器严防伪引文、无 URL 原典、虚构页码/扫描页与伪托版本/卷次
  const blockedSamples = [
    {
      book: '伪原典无链接',
      title: '无链接不可作原典',
      quote: '绝不能作为原典节录输出甲',
      textType: 'verbatim' as const,
      edition: '明刊本《某书》',
    },
    {
      book: '虚构扫描页码',
      title: '扫描页伪出处',
      quote: '绝不能输出虚构页码乙',
      textType: 'verbatim' as const,
      edition: '《大杂字万事不求人》1946年本，扫描第21—22页 https://example.com/fake',
    },
    {
      book: '伪托卷次',
      title: '协纪卷十伪归属',
      quote: '绝不能输出伪托卷次丙',
      textType: 'paraphrase' as const,
      edition: '协纪辨方书·卷十',
    },
    {
      book: '显式未核验',
      title: 'unverified 状态',
      quote: '绝不能输出未核验内容丁',
      textType: 'verbatim' as const,
      edition: 'https://zh.wikisource.org/wiki/test',
      provenance: { status: 'unverified' as const, sourceUrl: 'https://zh.wikisource.org/wiki/test' },
    },
    {
      book: '虚构页码英文',
      title: '英文页码',
      quote: '绝不能输出虚构页码戊',
      textType: 'paraphrase' as const,
      edition: '某整理本 p. 45',
    },
    {
      book: '缺失出处模型',
      title: '旧数据无分类',
      quote: '绝不能默认降级为原典己',
      edition: '旧数据未标注',
    },
  ];
  for (const sample of blockedSamples) {
    assert.equal(isPublishableClassicExcerpt(sample), false, `${sample.title} 必须被过滤`);
  }

  // 编者释义即使原字段带引号，格式化器也剥除外层引号，不得伪装成原典直引
  const editorialWithQuotes = formatClassicExcerpts(
    [
      {
        book: '测试典籍',
        title: '带引号释义',
        quote: '「这是一句编者释义」',
        textType: 'paraphrase',
        edition: '编者整理释义（非原文）',
        provenance: { status: 'editorial', edition: '编者整理释义（非原文）' },
      },
    ],
    '典籍片段',
  );
  assert.match(editorialWithQuotes, /编者释义（非原文）：这是一句编者释义/);
  assert.equal(editorialWithQuotes.includes('原典节录：「'), false);

  // 2. 全术数 classics 模块清零伪押韵、伪版本与高风险/确定性措辞
  const allExcerpts = [
    ...selectZiweiClassics(
      ['紫微', '天机', '太阳', '武曲', '天同', '廉贞', '天府', '太阴', '贪狼', '巨门', '天相', '天梁', '七杀', '破军', '左辅', '右弼', '文昌', '文曲', '擎羊', '陀罗', '火星', '铃星'],
      30,
      { hasZiFuSamePalace: true, hasHuoTanSamePalace: true, hasChangQuOrFuBiFocus: true, hasYangTuoJiaJi: true },
    ),
    ...selectAlmanacClassics(['建', '除', '满', '平', '定', '执', '破', '危', '成', '收', '开', '闭']),
    ...selectBazhaiClassics(['生气', '延年', '天医', '伏位', '绝命', '五鬼', '六煞', '祸害']),
    ...selectXuankongClassics([1, 2, 3, 4, 5, 6, 7, 8, 9]),
    ...selectQimenClassics({
      zhiFu: '天蓬',
      zhiShi: '生门',
      deities: ['值符', '腾蛇', '太阴', '六合', '白虎', '玄武', '九地', '九天'],
      stemPairs: ['丙+戊', '戊+丙', '乙+庚'],
      hitPatterns: ['青龙返首', '飞鸟跌穴'],
      hasMenPo: true,
      hasRuMu: true,
      hasJiXing: true,
    }),
    ...selectLiurenClassics({
      transmissionRule: '伏吟重审法',
      generals: ['贵人', '螣蛇', '朱雀', '六合', '勾陈', '青龙', '天空', '白虎', '太常', '玄武', '太阴', '天后'],
      lessonPatterns: ['伏吟', '反吟', '涉害'],
    }),
    ...selectLiuyaoClassics({
      category: 'health',
      movingCount: 2,
      isSixClash: true,
      isSixHarmony: true,
      fanFuYin: '反吟伏吟',
      hasVoid: true,
      hasMonthBreak: true,
      hasTabooClash: true,
      hasFuShen: true,
    }),
    ...selectQizhengClassics(['太阳', '太阴', '木星', '火星', '土星', '金星', '水星', '紫炁', '月孛', '罗睺', '计都']),
    ...selectXiaoliurenClassics('大安'),
  ];
  const serialized = allExcerpts
    .map((e) => `${e.book}|${e.chapter ?? ''}|${e.title}|${e.quote}|${e.edition ?? ''}|${e.explanation ?? ''}`)
    .join('\n');
  const bannedPatterns = [
    /大杂字万事不求人/,
    /1946年本/,
    /扫描第\d/,
    /协纪辨方书·卷十/,
    /帝座高居万象尊/,
    /火贪格成主暴发/,
    /死丧重重/,
    /大忌大门与主卧/,
    /万事皆吉/,
    /谋事必成/,
    /必有厚报/,
    /大额投资/,
    /医疗手术/,
    /金融投机/,
    /霍然愈/,
    /日进斗金/,
    /我必胜/,
    /血光之灾/,
  ];
  for (const pattern of bannedPatterns) {
    assert.doesNotMatch(serialized, pattern, `classics 输出不得包含已清理词条: ${pattern}`);
  }
  // 所有标为 verbatim 的条目均必须通过 isPublishableClassicExcerpt（含可核验 URL）
  for (const item of allExcerpts.filter((e) => e.textType === 'verbatim')) {
    assert.equal(isPublishableClassicExcerpt(item), true, `verbatim 条目必须满足可核验出处门槛: ${item.book}/${item.title}`);
  }

  // 3. prompt-guidance 强制防编造（关闭古籍时不发多余“无古籍原文”声明；仅有释义时严禁冒充原句）与高风险现实领域边界
  const noClassicsGuidance = buildPromptGuidance('bazi', '我该不该满仓买入股票，顺便看看体检指标？', '【排盘数据】甲子年');
  assert.doesNotMatch(noClassicsGuidance, /本次没有可核验的古籍原文/);
  assert.match(noClassicsGuidance, /不重算盘面、不抄录内部标签、不编造出处或古籍原句/);
  assert.match(noClassicsGuidance, /高风险现实领域边界/);
  assert.match(noClassicsGuidance, /投资理财、医疗健康、法律诉讼或人身安全/);

  const editorialOnlyPrompt = '【排盘数据】\n【典籍片段】\n- 《果老星宗》太阳：编者释义（非原文）：示例';
  const editorialOnlyGuidance = buildPromptGuidance('qizheng', '看看事业', editorialOnlyPrompt);
  assert.match(editorialOnlyGuidance, /上方典籍区仅含编者释义或未命中已核原典/);
  assert.match(editorialOnlyGuidance, /严禁将编者释义当作古籍原句引用/);

  const withVerbatimPrompt = '【排盘数据】\n【典籍片段】\n- 《紫微斗数全书》紫微：原典节录：「紫微属土」';
  const withVerbatimGuidance = buildPromptGuidance('ziwei', '看看事业', withVerbatimPrompt);
  assert.match(withVerbatimGuidance, /仅可引用本次已核验「原典节录」/);
  assert.match(withVerbatimGuidance, /严禁将「编者释义（非原文）」冒充古籍原句/);

  // 多体系非投票边界仍在 prompt-guidance 中保持生效
  const multiGuidance = buildPromptGuidance('minglu', '事业与财务', '【八字】...【西洋星盘】...');
  assert.match(multiGuidance, /禁跨范式自创映射、投票或合分/);
  assert.match(multiGuidance, /同确切出生时刻互证/);
  assert.doesNotMatch(multiGuidance, /crossSystemBalance/);
});

test('第六轮：严控原典节录显式 verified provenance 门槛与 reference.classics 提要禁输出原典引号', () => {
  const verifiedUrl = 'https://zh.wikisource.org/wiki/%E7%B4%AB%E5%BE%AE%E6%96%97%E6%95%B8%E5%85%A8%E6%9B%B8';
  const verifiedEdition = '明·罗洪先《紫微斗数全书》（维基文库公开转录本）';

  // 1. 仅有 textType='verbatim' + edition URL（无显式 provenance.status==='verified'）不得作为原典节录输出
  const verbatimWithOnlyEditionUrl = {
    book: '紫微斗数全书',
    chapter: '诸星问答论',
    title: '缺显式 verified 的原典声明',
    quote: '紫微属土，乃中天之尊星。',
    textType: 'verbatim' as const,
    edition: `${verifiedEdition} ${verifiedUrl}`,
  };
  assert.equal(resolveClassicProvenanceTier(verbatimWithOnlyEditionUrl), 'pending');
  assert.equal(isPublishableClassicExcerpt(verbatimWithOnlyEditionUrl), false);
  const formattedMissingStatus = formatClassicExcerpts([verbatimWithOnlyEditionUrl], '典籍片段', { showEmptyNote: true });
  assert.equal(formattedMissingStatus.includes('原典节录：「'), false);
  assert.equal(formattedMissingStatus.includes(verbatimWithOnlyEditionUrl.quote), false);

  // 2. provenance.status==='verified' 但缺少 provenance.edition、edition 仅为裸 URL、或缺少/非法 provenance.sourceUrl 均不得作为原典通过
  const verifiedIncompleteCases = [
    {
      book: '紫微斗数全书',
      title: '缺 provenance.edition',
      quote: '缺具体版本不可输出甲。',
      textType: 'verbatim' as const,
      edition: verifiedEdition,
      provenance: { status: 'verified' as const, sourceUrl: verifiedUrl },
    },
    {
      book: '紫微斗数全书',
      title: 'provenance.edition 仅为裸 URL',
      quote: '裸链接不可充当版本说明乙。',
      textType: 'verbatim' as const,
      provenance: { status: 'verified' as const, edition: verifiedUrl, sourceUrl: verifiedUrl },
    },
    {
      book: '紫微斗数全书',
      title: '缺 provenance.sourceUrl',
      quote: '缺底本链接不可输出丙。',
      textType: 'verbatim' as const,
      edition: `${verifiedEdition} ${verifiedUrl}`,
      provenance: { status: 'verified' as const, edition: verifiedEdition },
    },
    {
      book: '紫微斗数全书',
      title: '非法非 http/https sourceUrl',
      quote: '非法协议链接不可输出丁。',
      textType: 'verbatim' as const,
      provenance: { status: 'verified' as const, edition: verifiedEdition, sourceUrl: 'ftp://example.com/book' },
    },
    {
      book: '紫微斗数全书',
      title: '含空白的非严格 sourceUrl',
      quote: '带空格非严格 URL 不可输出戊。',
      textType: 'verbatim' as const,
      provenance: { status: 'verified' as const, edition: verifiedEdition, sourceUrl: 'https://example.com/a b' },
    },
  ];
  for (const sample of verifiedIncompleteCases) {
    assert.equal(resolveClassicProvenanceTier(sample), 'pending', `${sample.title} 必须判为 pending`);
    assert.equal(isPublishableClassicExcerpt(sample), false, `${sample.title} 必须被过滤`);
    const out = formatClassicExcerpts([sample], '典籍片段');
    assert.equal(out, '', `${sample.title} 不得产生任何输出`);
  }

  // 3. 真正同时具备 textType==='verbatim' + provenance.status==='verified' + 非空具体 edition + 严格 http/https sourceUrl 正常输出原典节录
  const trueVerbatim = {
    book: '紫微斗数全书',
    chapter: '诸星问答论',
    title: '紫微星',
    quote: '紫微属土，乃中天之尊星，为帝座。',
    textType: 'verbatim' as const,
    provenance: {
      status: 'verified' as const,
      edition: verifiedEdition,
      sourceUrl: verifiedUrl,
    },
  };
  assert.equal(resolveClassicProvenanceTier(trueVerbatim), 'verbatim');
  assert.equal(isPublishableClassicExcerpt(trueVerbatim), true);
  const formattedTrueVerbatim = formatClassicExcerpts([trueVerbatim], '典籍片段');
  assert.match(formattedTrueVerbatim, /原典节录：「紫微属土，乃中天之尊星，为帝座。」/);
  assert.ok(formattedTrueVerbatim.includes(verifiedEdition));
  assert.ok(formattedTrueVerbatim.includes(verifiedUrl));

  // 4. ReferenceClassicEntry 的 summary 即使误标 textType='verbatim'（或带 verified provenance）也被拒绝，永不输出「原典节录：「...」」；
  //    合法 summary/paraphrase 提要恒定输出「编者释义（非原文·资料提要）」并保留可追溯 sourceUrl
  const mislabeledRefVerbatim = {
    id: 'bad-ref-verbatim',
    book: '遁甲演义',
    chapter: '卷一',
    summary: '这是资料提要，绝不能套上原典节录引号。',
    application: '仅用于回归测试。',
    sourceUrl: 'https://www.shidianguji.com/book/SK1616/chapter/1l9lop9pxu33o',
    edition: '四库全书本《遁甲演义》',
    textType: 'verbatim' as const,
    provenance: {
      status: 'verified' as const,
      edition: '四库全书本《遁甲演义》',
      sourceUrl: 'https://www.shidianguji.com/book/SK1616/chapter/1l9lop9pxu33o',
    },
  };
  const validRefParaphrase = {
    id: 'ok-ref-paraphrase',
    book: '遁甲演义',
    chapter: '卷一·烟波钓叟赋',
    summary: '「依节气与阴阳遁定局，在九宫布列三奇六仪。」',
    application: '适用于已明确阴阳遁与九宫的奇门盘。',
    sourceUrl: 'https://www.shidianguji.com/book/SK1616/chapter/1l9lop9pxu33o',
    edition: '四库全书本《遁甲演义》',
    textType: 'paraphrase' as const,
    provenance: {
      status: 'editorial' as const,
      edition: '四库全书本《遁甲演义》',
      sourceUrl: 'https://www.shidianguji.com/book/SK1616/chapter/1l9lop9pxu33o',
    },
  };
  assert.equal(isPublishableReferenceClassic(mislabeledRefVerbatim), false);
  assert.equal(isPublishableReferenceClassic(validRefParaphrase), true);
  const formattedRefs = formatReferenceClassics(
    [mislabeledRefVerbatim, validRefParaphrase],
    () => ({ matched: true, matchedCondition: '当前盘面命中测试条件' }),
    '经典依据',
  );
  assert.equal(formattedRefs.includes('原典节录：「'), false);
  assert.equal(formattedRefs.includes(mislabeledRefVerbatim.summary), false);
  assert.match(
    formattedRefs,
    /《遁甲演义·卷一·烟波钓叟赋》：编者释义（非原文·资料提要）：依节气与阴阳遁定局，在九宫布列三奇六仪。/,
  );
  assert.ok(formattedRefs.includes('https://www.shidianguji.com/book/SK1616/chapter/1l9lop9pxu33o'));

  // 5. 元数据冲突：provenance.status==='editorial' 与 textType==='verbatim' 冲突时按出处待核过滤，绝不静默降级为 editorial 输出
  const conflictedExcerpt = {
    book: '果老星宗',
    chapter: '论十一曜',
    title: '状态冲突条目',
    quote: '元数据冲突的正文绝不可静默降级放行。',
    textType: 'verbatim' as const,
    edition: `${verifiedEdition} ${verifiedUrl}`,
    provenance: {
      status: 'editorial' as const,
      edition: verifiedEdition,
      sourceUrl: verifiedUrl,
    },
  };
  assert.equal(resolveClassicProvenanceTier(conflictedExcerpt), 'pending');
  assert.equal(isPublishableClassicExcerpt(conflictedExcerpt), false);
  const formattedConflicted = formatClassicExcerpts([conflictedExcerpt], '典籍片段', { showEmptyNote: true });
  assert.equal(formattedConflicted.includes(conflictedExcerpt.quote), false);
  assert.equal(formattedConflicted.includes('原典节录'), false);
  assert.equal(formattedConflicted.includes('编者释义'), false);
});

test('第七轮：bazi/huangji/meihua/taiyi/wuyun 一手底本逐字核验、勘误及待核条目门控回归', () => {
  // 1. bazi.ts：偏官格/七杀格归正 bg_035.htm，从财格归入假从，化气格校正“化得真者”，释义格局走 editorial
  const pianguan = selectBaziClassics('甲', '偏官格').find((e) => e.title === '偏官格');
  const qisha = selectBaziClassics('甲', '七杀格').find((e) => e.title === '七杀格');
  assert.equal(pianguan?.provenance?.status, 'verified');
  assert.equal(pianguan?.provenance?.sourceUrl, 'https://www.ncc.com.tw/fate/paleo/bg/bg_035.htm');
  assert.equal(qisha?.provenance?.sourceUrl, 'https://www.ncc.com.tw/fate/paleo/bg/bg_035.htm');

  const congcai = selectBaziClassics('甲', '从财格').find((e) => e.title === '从财格');
  assert.equal(congcai?.chapter, '假从');
  assert.equal(congcai?.provenance?.status, 'verified');
  assert.equal(congcai?.provenance?.sourceUrl, 'https://zh.wikisource.org/wiki/%E6%BB%B4%E5%A4%A9%E9%AB%93%E9%97%A1%E5%BE%AE');

  const huaqi = selectBaziClassics('甲', '化气格').find((e) => e.title === '化气格');
  assert.equal(huaqi?.quote, '化得真者只论化，化神还有几般话。');
  assert.equal(huaqi?.provenance?.status, 'verified');
  assert.equal(resolveClassicProvenanceTier(huaqi!), 'verbatim');

  for (const editorialPattern of ['从杀格', '从势格', '专旺格']) {
    const entry = selectBaziClassics('甲', editorialPattern).find((e) => e.title === editorialPattern);
    assert.equal(entry?.textType, 'paraphrase');
    assert.equal(entry?.provenance?.status, 'editorial');
    assert.equal(resolveClassicProvenanceTier(entry!), 'editorial');
  }

  // 2. 五模块全部 verbatim 条目均具显式 verified provenance + 非裸 URL edition + 严格 http/https sourceUrl
  const verifiedCandidates = [
    ...selectBaziClassics('庚', '正官格'),
    ...selectHuangjiClassics(),
    ...selectMeihuaClassics({ relation: '体克用', changedRelation: '用生体', supportPartyCount: 3, drainPartyCount: 1 }),
    ...selectTaiyiClassics(['太乙', '文昌', '始击', '主将', '客将']),
    ...selectWuyunClassics(['甲己化土', '乙庚化金', '丙辛化水', '丁壬化木', '戊癸化火']),
  ].filter((e) => e.textType === 'verbatim');
  assert.ok(verifiedCandidates.length >= 18);
  for (const item of verifiedCandidates) {
    assert.equal(item.provenance?.status, 'verified', `${item.book}/${item.title} 须显式 verified`);
    assert.ok(item.provenance?.edition && !/^https?:\/\//i.test(item.provenance.edition), `${item.book}/${item.title} edition 不得为裸 URL`);
    assert.match(item.provenance?.sourceUrl ?? '', /^https?:\/\/\S+$/i, `${item.book}/${item.title} sourceUrl 须为严格 URL`);
    assert.equal(resolveClassicProvenanceTier(item), 'verbatim');
  }

  // 3. 未核一手底本的《太乙淘金歌》与《素问·至真要大论》保持 pending + unverified 并被门控过滤
  const unverifiedTaiyi = selectTaiyiClassics(['主参', '客参', '计神']);
  assert.equal(unverifiedTaiyi.length, 3);
  for (const item of unverifiedTaiyi) {
    assert.equal(item.textType, 'pending');
    assert.equal(item.provenance?.status, 'unverified');
    assert.equal(isPublishableClassicExcerpt(item), false);
  }
  const unverifiedWuyun = selectWuyunClassics(['少阴君火司天', '厥阴风木在泉']);
  assert.equal(unverifiedWuyun.length, 2);
  for (const item of unverifiedWuyun) {
    assert.equal(item.textType, 'pending');
    assert.equal(item.provenance?.status, 'unverified');
    assert.equal(isPublishableClassicExcerpt(item), false);
  }
});




