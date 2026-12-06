import assert from 'node:assert/strict';
import test from 'node:test';

import { calculate, reprompt } from '../../src/core';
import { executeCalculate } from '../../src/core/service';
import { collectAstrolabeRange } from '../../src/core/astrolabe-range-client';
import { collectQizhengRange } from '../../src/core/qizheng-range-client';
import { calculateAstrolabeRangeData } from '../../src/systems/astrolabe-range';
import { webExamples } from '../../src/web/web-examples';
import { buildPromptGuidance, applyPromptGuidance } from '../../src/prompt/prompt-guidance';
import { distillPromptForUser, splitPromptIntoSystemAndUser } from '../../src/prompt/prompt-profile';
import { resolveInstantKind } from '../../src/prompt/prompt-topics';
import { scoreDomain } from '../../src/router-model/frameworks';
import { inputSchemas } from '../../src/schemas/index';
import pairRules from '../../src/systems/hecan/data/pair-rules.json';
import schoolDefinitions from '../../src/systems/school-algorithms/definitions.json';
import outputTerminology from '../../src/core/output-terminology.json';

const FIXED_NOW = '2026-06-15T04:00:00.000Z';
const PAST_NOW = '2020-06-15T04:00:00.000Z';
const GUIDANCE = { enableContract: true, replyStyle: 'standard' as const, topTaskAnchor: true };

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

test('P0 #4: 印度占星学业焦点仅引用引擎实算分盘（D1/D9/D10），不虚构 D24', async () => {
  const res = await calculate(
    'vedic',
    { ...webExamples.vedic, question: '今年考研学业运怎么样？', currentTime: FIXED_NOW },
    { promptGuidance: GUIDANCE },
  );
  assert.doesNotMatch(res.prompt.text, /\bD24\b/);
  assert.match(res.prompt.text, /D9\/D10/);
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
  assert.match(baziDeep.prompt.text, /与原典\/释义（明确标注待核项，未附原文不补造）/);
  const baziDeepDistilled = distillPromptForUser(baziDeep.prompt.text, { includeClassics: false });
  assert.doesNotMatch(baziDeepDistilled, /与原典\/释义（明确标注待核项/);
  assert.match(baziDeepDistilled, /与推演逻辑（未附古籍不补造）/);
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
    assert.match(res.prompt.text, /多分支时间范围：严禁私自选定某一分支/, `${method} range 应输出多分支防选盘约束`);
  }

  const br = { start: '2024-06-15T06:00:00+08:00', end: '2024-06-15T07:30:00+08:00' };
  const cn = await calculate('chinese-name', { fullName: '李知远', birthRange: br, question: '分析名字', currentTime: FIXED_NOW }, { promptGuidance: GUIDANCE });
  assert.match(cn.prompt.text, /多候选出生时段与起名实用：出生时段未定时严禁私自选定单一八字候选/);
  const cng = await calculate('chinese-naming', { surname: '李', birthRange: br, limit: 3, question: '起名建议', currentTime: FIXED_NOW }, { promptGuidance: GUIDANCE });
  assert.match(cng.prompt.text, /多候选出生时段与起名实用：出生时段未定时严禁私自选定单一八字候选/);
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
    ['suyao', webExamples.suyao],
  ] as const;

  for (const [method, input] of nonTimingCases) {
    const res = await calculate(method, { ...input, currentTime: FIXED_NOW }, { promptGuidance: GUIDANCE });
    assert.doesNotMatch(res.prompt.text, /缺时间推演数据时直说需补/, `${method} 不应误带缺时间推演提示`);
  }
});

test('P1 #9: 【顶部任务锚点】按术数区分农历正月初一 / 大寒 / 立春 / 公历年份，且 system 同步完整', () => {
  const longBody = `${'【盘面】\n示例盘面内容。\n\n'.repeat(120)}【问题】\n如何看待今年？`;

  const zw = applyPromptGuidance('ziwei', { text: longBody }, '如何看待今年？', { enableContract: true, topTaskAnchor: true }, '2024-02-05T04:00:00Z');
  assert.match(zw.text, /农历正月初一前仍属癸卯年/);
  assert.doesNotMatch(zw.text, /立春前仍属/);

  const wy = applyPromptGuidance('wuyun-liuqi', { text: longBody }, '如何看待今年？', { enableContract: true, topTaskAnchor: true }, '2026-06-15T04:00:00Z');
  assert.match(wy.text, /大寒前仍属乙巳年/);

  const bz = applyPromptGuidance('bazi', { text: longBody }, '如何看待今年？', { enableContract: true, topTaskAnchor: true }, '2026-06-15T04:00:00Z');
  assert.match(bz.text, /立春前仍属乙巳年/);

  const astro = applyPromptGuidance('astrolabe', { text: longBody }, '如何看待今年？', { enableContract: true, topTaskAnchor: true }, '2026-06-15T04:00:00Z');
  assert.match(astro.text, /（时间基准：2026年，次年为2027年）/);
  assert.doesNotMatch(astro.text, /立春前仍属/);
  const splitAstro = splitPromptIntoSystemAndUser(astro.text);
  assert.match(splitAstro.system ?? '', /（时间基准：2026年，次年为2027年）/);
});

test('P1 #10 & P1 #14: almanac 契约仅含择日文案；instant bazi-ziwei 准确识别且不提“同确切出生时刻”', async () => {
  const alm = await calculate('almanac', { ...webExamples.almanac, currentTime: FIXED_NOW }, { promptGuidance: GUIDANCE });
  assert.match(alm.prompt.text, /优选日期与可用吉时/);
  assert.doesNotMatch(alm.prompt.text, /优先安全吉位|争议位|落地的布置/);

  assert.equal(resolveInstantKind('', { instantType: 'bazi-ziwei' }), 'mixed');
  assert.equal(resolveInstantKind('', { instantType: 'both' }), 'mixed');
  const inst = await calculate('instant', { type: 'bazi-ziwei', question: '这件事近期如何？', currentTime: FIXED_NOW }, { promptGuidance: GUIDANCE });
  assert.doesNotMatch(inst.prompt.text, /同确切出生时刻/);
  assert.match(inst.prompt.text, /即时多体系证据边界/);
  assert.match(inst.prompt.text, /无法比较\/依据不足/);
});

test('P1 #11: scoreDomain 零跨体系术语串台', () => {
  assert.doesNotMatch(scoreDomain('这个名字财运怎么样？', 'chinese-name').focusPoints.join('\n'), /天医|延年|绝命|五鬼/);
  assert.doesNotMatch(scoreDomain('给宝宝起名财运怎么样？', 'chinese-naming').focusPoints.join('\n'), /天医|延年|绝命|五鬼/);
  assert.match(scoreDomain('这个手机号财运怎么样？', 'number-energy').focusPoints.join('\n'), /天医.*延年/);

  for (const m of ['lenormand', 'ziwei-cards', 'yapai'] as const) {
    assert.doesNotMatch(scoreDomain('事业升职如何？', m).focusPoints.join('\n'), /权杖|星币/);
    assert.doesNotMatch(scoreDomain('感情婚姻如何？', m).focusPoints.join('\n'), /圣杯/);
  }
  assert.match(scoreDomain('事业升职如何？', 'tarot').focusPoints.join('\n'), /权杖\/星币/);

  for (const m of ['huangji-jingshi', 'taiyi', 'fortune'] as const) {
    assert.doesNotMatch(scoreDomain('今年健康养生注意什么？', m).focusPoints.join('\n'), /五运六气/);
  }
  assert.match(scoreDomain('今年健康养生注意什么？', 'wuyun-liuqi').focusPoints.join('\n'), /五运六气/);

  for (const m of ['ssgw', 'sanshan-shengbei', 'zhuge'] as const) {
    assert.doesNotMatch(scoreDomain('钥匙丢了能找回吗？', m).focusPoints.join('\n'), /梅花易数/);
  }
  assert.match(scoreDomain('钥匙丢了能找回吗？', 'meihua').focusPoints.join('\n'), /梅花易数/);
  assert.doesNotMatch(scoreDomain('最近出差出行顺利吗？', 'xiaoliuren').focusPoints.join('\n'), /大六壬|四课三传/);
});

test('P2 #15–#17 & definitions.json: 回归黄道术语统一、五运/皇极焦点、英文 cardTerms 与 school definitions 清理', async () => {
  const hd = await calculate('human-design', { ...webExamples['human-design'], currentTime: FIXED_NOW }, { promptGuidance: GUIDANCE });
  assert.doesNotMatch(hd.prompt.text, /热带黄道/);
  assert.match(hd.prompt.text, /回归黄道/);
  assert.doesNotMatch(inputSchemas['human-design'].description ?? '', /热带黄道/);
  assert.doesNotMatch(JSON.stringify(pairRules), /热带黄道/);

  const wy = buildPromptGuidance('wuyun-liuqi', '今年气候如何？', '【五运六气】', { enableContract: true });
  assert.match(wy, /年度岁运、五步主客运、司天在泉及六步主客气/);
  const hj = buildPromptGuidance('huangji-jingshi', '周期如何？', '【皇极经世】', { enableContract: true });
  assert.match(hj, /元会运世位置、周期进度与实际提供的值年卦资料/);

  assert.match(outputTerminology.languages.en.terms.cardTerms, /Tarot \(Upright\/Reversed\) and Lenormand card names/);

  // Centralized definitions.json checks
  assert.doesNotMatch(schoolDefinitions.xiaoliuren.daoliu.ruleFocus, /\$\{data\.ganzhi\.hour\}/);
  assert.equal(schoolDefinitions.taiyi.gongwei.findings[0].includes('{scopeLabel}计'), true);
  assert.equal(schoolDefinitions.astrolabe.traditional.findings[0].includes('{houseSystemLabel}宫位制'), true);
  const meihua = await calculate('meihua', { ...webExamples.meihua, prompt: { schools: ['yaoci'] }, currentTime: FIXED_NOW });
  assert.match(meihua.prompt.text, /动爻爻辞：/);
});

test('Browser E2E 收口回归: 紫微精简头部无“，；”且日/月/年家奇门契约不泄露“时干”', async () => {
  const zw = await calculate(
    'ziwei',
    {
      birth: { year: 2023, month: 4, day: 5, calendar: 'solar', clock: { kind: 'exact', hour: 12, minute: 0, second: 0 }, timezone: 8 },
      gender: 'male',
      question: '查看紫微盘。',
    },
    { promptGuidance: GUIDANCE },
  );
  const distilled = distillPromptForUser(zw.prompt.text, { includeClassics: false, mode: 'user' });
  assert.doesNotMatch(distilled, /，；/);
  assert.match(distilled, /；出生时间：2023-04-05 12:00:00/);

  for (const [scope, expectedHost] of [['day', '日干/值符/值使'], ['month', '月干/值符/值使'], ['year', '年干/值符/值使']] as const) {
    const qm = await calculate(
      'qimen',
      { qimen: { scope, timeStandard: 'civil', timezone: 8 }, question: '整体形势如何？', currentTime: FIXED_NOW },
      { promptGuidance: GUIDANCE },
    );
    assert.match(qm.prompt.text, new RegExp(`${expectedHost}/事项用神落宫`));
    assert.doesNotMatch(qm.prompt.text, /日干\/时干\/事项用神落宫/);
  }
});

test('AI Studio 实测提示词工程收口: 去离线校验/去双标点/日家去时柱互动/未知时辰紧凑化/契约去机器标签', async () => {
  // 1. 塔罗 user 精简版不漏【离线快照校验】
  const tarot = await calculate('tarot', webExamples.tarot, { promptGuidance: GUIDANCE });
  const tarotUser = distillPromptForUser(tarot.prompt.text, { includeClassics: false, mode: 'user' });
  assert.doesNotMatch(tarotUser, /【离线快照校验】/);

  // 2. 日家奇门【节令背景】不泄露时柱互动且无 。； / 。、 / 新月（新月）
  const qimenDay = await calculate('qimen', {
    qimen: { scope: 'day', method: 'zhuanpan', juMethod: 'chaibu', timeStandard: 'civil', timezone: 8 },
    question: '合作何时成？',
    currentTime: FIXED_NOW,
  }, { promptGuidance: GUIDANCE });
  assert.doesNotMatch(qimenDay.prompt.text, /四柱互动[^。\n]*时柱/);
  assert.match(qimenDay.prompt.text, /四柱互动：/);
  assert.doesNotMatch(qimenDay.prompt.text, /新月（新月）/);
  const qimenUser = distillPromptForUser(qimenDay.prompt.text, { includeClassics: false, mode: 'user' });
  assert.doesNotMatch(qimenUser, /。；|。、|；；|【反证\/制衡】/);
  assert.doesNotMatch(qimenUser, /2026-06-15T04:00:00\.000Z/);

  // 3. 命录未知时辰 user 精简版无 UTC+8 原始 Z 时间窗/UTC8 拼写/仅列71项免责/缺失输入术语
  const mingluUnknown = await calculate('minglu', {
    birth: { calendar: 'solar', year: 1990, month: 5, day: 15, clock: { kind: 'unknown' }, timezone: 8 },
    gender: 'male',
    question: '看看性格与今年事业',
    currentTime: FIXED_NOW,
  }, { promptGuidance: GUIDANCE });
  const mingluUser = distillPromptForUser(mingluUnknown.prompt.text, { includeClassics: false, mode: 'user' });
  assert.doesNotMatch(mingluUser, /时区 UTC8|仅列71项本命神煞|缺失输入|最终用神见用神裁定层|调候条件层有利/);
  assert.match(mingluUser, /1990-05-15 00:00–01:00/);
  assert.match(mingluUser, /时区 UTC\+8/);

  // 4. 印占 user 精简版剔除口径算法脚注并保留核心分值与 Vargottama
  const vedic = await calculate('vedic', webExamples.vedic, { promptGuidance: GUIDANCE });
  const vedicUser = distillPromptForUser(vedic.prompt.text, { includeClassics: false, mode: 'user' });
  assert.doesNotMatch(vedicUser, /口径：BPHS 七曜六力/);
  assert.match(vedicUser, /Vargottama/);
});

test('Round 2 48 项提示词工程收口: 去瞬时与提示词时间/起卦转北京时间/大运格名折叠/去神煞与固定组合套话', async () => {
  const ql = await calculate('qimen-lifetime', { ...webExamples['qimen-lifetime'], currentTime: FIXED_NOW }, { promptGuidance: GUIDANCE });
  const qlUser = distillPromptForUser(ql.prompt.text, { includeClassics: false, mode: 'user' });
  const qlBrief = distillPromptForUser(ql.prompt.text, { includeClassics: false, mode: 'brief' });
  assert.ok(qlUser.length < 6600, `qimen-lifetime user=${qlUser.length}`);
  assert.ok(qlBrief.length < 3500, `qimen-lifetime brief=${qlBrief.length}`);
  assert.doesNotMatch(qlUser, /真实出生瞬时|提示词时间|乃虎遁之格/);
  assert.match(qlUser, /虎遁/);
  assert.match(qlUser, /丙奇升殿/);
  assert.match(qlUser, /癸击刑/);
  assert.match(qlBrief, /【阶段运限与流年落宫（压平精要）】/);

  for (const method of ['bazi', 'minglu', 'liuyao', 'meihua'] as const) {
    const res = await calculate(method, { ...webExamples[method], currentTime: FIXED_NOW }, { promptGuidance: GUIDANCE });
    const user = distillPromptForUser(res.prompt.text, { includeClassics: false, mode: 'user' });
    assert.doesNotMatch(user, /T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z/, `${method} user 应清净本地时间`);
    if (method === 'liuyao' || method === 'meihua') assert.match(user, /北京时间 2026-06-15 12:00:00/);
  }

  for (const method of ['bazi-synastry', 'bazi-ziwei'] as const) {
    const res = await calculate(method, { ...webExamples[method], currentTime: FIXED_NOW }, { promptGuidance: GUIDANCE });
    const user = distillPromptForUser(res.prompt.text, { includeClassics: false, mode: 'user' });
    assert.doesNotMatch(user, /仅列69项|最终用神见用神裁定层|调候条件层有利/);
  }

  const ss = await calculate('sanshan-shengbei', { ...webExamples['sanshan-shengbei'], currentTime: FIXED_NOW }, { promptGuidance: GUIDANCE });
  const ssUser = distillPromptForUser(ss.prompt.text, { includeClassics: false, mode: 'user' });
  assert.doesNotMatch(ssUser, /圣杯（圣杯）|北京时间 .*（北京时间|提示词时间[：:]/);

  const asy = await calculate('astrolabe-synastry', { ...webExamples['astrolabe-synastry'], currentTime: FIXED_NOW }, { promptGuidance: GUIDANCE });
  const asyUser = distillPromptForUser(asy.prompt.text, { includeClassics: false, mode: 'user' });
  assert.doesNotMatch(asyUser, /【通用综合任务】/);

  const leno = await calculate('lenormand', { ...webExamples.lenormand, currentTime: FIXED_NOW }, { promptGuidance: GUIDANCE });
  const lenoUser = distillPromptForUser(leno.prompt.text, { includeClassics: false, mode: 'user' });
  assert.doesNotMatch(lenoUser, /不视为固定组合/);
  assert.match(lenoUser, /联读/);

  for (const method of ['vedic', 'astrolabe'] as const) {
    const res = await calculate(method, { ...webExamples[method], currentTime: FIXED_NOW }, { promptGuidance: GUIDANCE });
    const user = distillPromptForUser(res.prompt.text, { includeClassics: false, mode: 'user' });
    assert.doesNotMatch(user, /^【关注主题】$/m, `${method} 不应保留孤立的【关注主题】`);
  }
});
