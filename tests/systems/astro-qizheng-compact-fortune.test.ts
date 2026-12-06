import assert from 'node:assert/strict';
import test from 'node:test';
import { calculate, reprompt } from '../../src/core';
import { packRepromptToken } from '../../src/core/compact';
import { methodExamples } from '../../scripts/method-examples.mjs';
import { getYearSixtyCycle } from '../../src/systems/ganzhi-foundation';
import { inferFortuneScope } from '../../src/router-model/fortune-scope';

const ISO_RE = /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;

function extractSection(text: string, header: string): string {
  const marker = `${header}\n`;
  const idx = text.indexOf(marker);
  assert.ok(idx >= 0, `缺少区块 ${header}`);
  const rest = text.slice(idx + marker.length);
  const nextIdx = rest.indexOf('\n\n【');
  return (nextIdx >= 0 ? rest.slice(0, nextIdx) : rest).trim();
}

const losAngelesBirth = {
  year: 1990, month: 6, day: 15, hour: 14, minute: 30,
  latitude: 34.05, longitude: -118.25, timeZoneId: 'America/Los_Angeles',
};

async function assertAstrolabeTargets(question: string, currentTime: string, expected: RegExp[]) {
  const method = 'astrolabe';
  const result = await calculate(method, { birth: losAngelesBirth, question, currentTime });
  const repromptToken = await packRepromptToken(result);
  assert.match(repromptToken, /^mingyu:v2:d1:/);
  for (const replay of [
    result,
    await reprompt({ method, result: JSON.parse(JSON.stringify(result)), question }),
    await reprompt({ repromptToken, question }),
  ]) {
    const block = extractSection(replay.prompt.text, '【小限与年运窗口（压平精要）】');
    const targets = block.split('\n').filter((line) => line.startsWith('推运目标：'));
    assert.equal(targets.length, expected.length, block);
    for (const [index, pattern] of expected.entries()) assert.match(targets[index], pattern);
  }
}

test('西洋星盘小限以洛杉矶后天为推运目标，跨过生日', async () => {
  await assertAstrolabeTargets('后天运势', '2026-06-14T19:00:00Z', [/^推运目标：2026年6月16日 36岁·1宫/]);
});

test('西洋星盘小限优先采用明示的时间戳和日期，保留生日两侧的推运目标', async () => {
  const currentTime = '2025-01-15T04:00:00Z';
  await assertAstrolabeTargets('比较2026-06-15T12:00:00-07:00与2026-06-15T19:00:00-07:00，下周三再评估', currentTime, [
    /^推运目标：2026年6月15日 35岁·12宫/,
    /^推运目标：2026年6月15日 36岁·1宫/,
  ]);
  await assertAstrolabeTargets('比较2026年6月15日与2026年6月16日，本周三再评估', currentTime, [
    /^推运目标：2026年6月15日 35岁·12宫/,
    /^推运目标：2026年6月16日 36岁·1宫/,
  ]);
});

for (const question of [
  '看公历 2026-06-16T19:00:00-07:00 运势，下周三再评估',
  '看公历2026年6月16日运势，下周三再评估',
]) {
  test(`西洋星盘小限优先采用公历日期（${question}）`, async () => {
    await assertAstrolabeTargets(question, '2026-06-15T19:00:00Z', [
      /^推运目标：2026年6月16日 36岁·1宫/,
    ]);
  });
}

test('出生日期从运势问题中剔除，带回顾动词的历史日期保留', () => {
  const refDate = { year: 2026, month: 6, day: 20 };
  const expected = inferFortuneScope('想看今年运势', undefined, refDate);
  for (const question of [
    '1990年5月15日，想看今年运势',
    '公历2010年5月15日出生，看今年运势',
    '1990年5月1日出生，和2010年5月1日，想看今年运势',
    '公历2014年5月15日上午九点出生，想看今年运势',
    '公历2014年5月15日，上午9点出生，想看今年运势',
    '农历五月初五，巳时出生，今年运势',
    '出生日期：5月15日，上午9点出生，想看今年运势',
    '2014-05-15、上午九时十五分生人，想看今年运势',
    '5月15日，十五分出生，想看今年运势',
  ]) {
    assert.deepEqual(inferFortuneScope(question, undefined, refDate), expected, question);
  }
  const history = inferFortuneScope('回顾一下公历2010年5月15日运势', undefined, refDate);
  assert.equal(history.focus, 'explicit-dates');
  assert.deepEqual(history.anchorDate, { year: 2010, month: 5, day: 15 });
});

test('逗号后的历史日期用于八字和紫微流日', async () => {
  const question = '回顾一下，公历2010年5月15日运势';
  const currentTime = '2026-06-15T04:00:00Z';
  const scope = inferFortuneScope(question, undefined, { year: 2026, month: 6, day: 15 });
  assert.equal(scope.focus, 'explicit-dates');
  assert.deepEqual(scope.anchorDate, { year: 2010, month: 5, day: 15 });
  assert.deepEqual(scope.years, [2010, 2011]);

  for (const [method, header] of [
    ['bazi', '【岁运动态与格局引动（压平精要）】'],
    ['ziwei', '【运限动态与流年四化（压平精要）】'],
  ] as const) {
    const result = await calculate(method, { ...methodExamples[method], currentTime, question });
    const block = extractSection(result.prompt.text, header);
    assert.match(block, /^流年：2010庚寅.*2011辛卯/m);
    assert.match(block, /^(?:参考)?流日：5\/14甲子｜5\/15乙丑｜5\/16丙寅$/m);
  }
});

test('比较运势时保留查询动词引出的多个日期', () => {
  const refDate = { year: 2026, month: 6, day: 15 };
  const first = { year: 2010, month: 5, day: 15 };
  const second = { year: 2011, month: 6, day: 16 };
  for (const [question, dates] of [
    ['请比较公历2010年5月15日和公历2011年6月16日的运势', [first, second]],
    ['比较2010年5月15日、2011年6月16日和2012年7月17日运势', [first, second, { year: 2012, month: 7, day: 17 }]],
    ['我的公历1990年5月1日出生，请比较公历2010年5月15日和公历2011年6月16日的运势', [first, second]],
    ['请比较公历2020年5月15日和公历2011年6月16日的运势', [{ year: 2020, month: 5, day: 15 }, second]],
  ] as const) {
    const scope = inferFortuneScope(question, undefined, refDate);
    assert.equal(scope.focus, 'explicit-dates', question);
    assert.deepEqual(scope.dates, dates, question);
  }
});

test('逗号连接的三个历史日期均用于八字和紫微流日', async () => {
  const currentTime = '2026-06-15T04:00:00Z';
  const refDate = { year: 2026, month: 6, day: 15 };
  for (const [question, month, day] of [
    ['请比较公历2010年5月15日，公历2011年6月16日和公历2012年7月17日的运势', 7, 17],
    ['请比较一下：公历2010年5月15日，公历2011年6月16日和公历2012年9月10日的运势', 9, 10],
    ['请比较公历2010年5月15日, 公历2011年6月16日和公历2012年7月17日的运势', 7, 17],
  ] as const) {
    assert.deepEqual(inferFortuneScope(question, undefined, refDate).dates, [
      { year: 2010, month: 5, day: 15 },
      { year: 2011, month: 6, day: 16 },
      { year: 2012, month, day },
    ], question);

    for (const [method, header] of [
      ['bazi', '【岁运动态与格局引动（压平精要）】'],
      ['ziwei', '【运限动态与流年四化（压平精要）】'],
    ] as const) {
      const result = await calculate(method, { ...methodExamples[method], currentTime, question });
      const block = extractSection(result.prompt.text, header);
      const dayLine = block.match(/^(?:参考)?流日：(.+)$/m)?.[1] ?? '';
      assert.deepEqual(dayLine.match(/\d{1,2}\/\d{1,2}/g), ['5/15', '6/16', `${month}/${day}`], `${method} ${question}\n${block}`);
    }
  }
});

test('逗号连接的日期仍优先排除出生日期', () => {
  const refDate = { year: 2026, month: 6, day: 15 };
  assert.deepEqual(
    inferFortuneScope('1990年5月15日，2010年6月16日运势', undefined, refDate),
    inferFortuneScope('运势', undefined, refDate),
  );
  assert.deepEqual(
    inferFortuneScope('回顾公历2010年5月15日，1990年5月1日出生的人怎么看', undefined, refDate),
    inferFortuneScope('回顾公历2010年5月15日的人怎么看', undefined, refDate),
  );
});

test('普通年份与旧日期之间的连词不会引出历史日期查询', () => {
  const refDate = { year: 2026, month: 6, day: 15 };
  assert.deepEqual(
    inferFortuneScope('2025年和2010年5月1日，想看今年运势', undefined, refDate),
    inferFortuneScope('2025年，想看今年运势', undefined, refDate),
  );
});

test('无效农历日期不会作为公历流日或流月', () => {
  const refDate = { year: 2026, month: 6, day: 20 };
  const expected = inferFortuneScope('看运势', undefined, refDate);
  for (const question of [
    '看农历2026年5月31日运势',
    '看农历2026-05-31运势',
    '看阴历2026/05/31运势',
    '看农历2026.05.31运势',
  ]) {
    assert.deepEqual(inferFortuneScope(question, undefined, refDate), expected, question);
  }
});

test('西洋星盘小限与八字流日使用农历指定日期换算后的公历日期', async () => {
  const currentTime = '2026-06-20T04:00:00Z';
  const baziSection = async (question: string) => {
    const result = await calculate('bazi', { ...methodExamples.bazi, currentTime, question });
    return extractSection(result.prompt.text, '【岁运动态与格局引动（压平精要）】');
  };
  const gregorian = await baziSection('看公历2026年6月29日运势');
  assert.match(gregorian, /6\/29甲戌/);
  for (const question of [
    '看农历2026年5月15日运势',
    '看阴历2026年5月15日运势',
    '看农历2026-05-15运势',
    '看阴历 2026-05-15 运势',
    '看农历2026/05/15运势',
    '看阴历2026.05.15运势',
  ]) {
    assert.equal(await baziSection(question), gregorian, question);
    await assertAstrolabeTargets(question, currentTime, [/^推运目标：2026年6月29日 36岁·1宫/]);
  }
  const nextYear = await baziSection('看公历2027年6月19日运势');
  assert.match(nextYear, /6\/19己巳/);
  const question = '看明年的农历5月15日运势';
  assert.equal(await baziSection(question), nextYear);
  assert.deepEqual(inferFortuneScope(question, undefined, { year: 2026, month: 6, day: 20 }).anchorDate, {
    year: 2027, month: 6, day: 19,
  });
});

test('西洋星盘原生输出超紧凑 2 行小限年运块，支持 Annual Profection 与推运附注', async () => {
  const birth = { year: 1992, month: 6, day: 15, hour: 10, minute: 30, latitude: 31.23, longitude: 121.47, timezone: 8 };
  const natal = await calculate('astrolabe', {
    birth,
    question: '我2026年事业和感情怎么样？',
  });
  const block = extractSection(natal.prompt.text, '【小限与年运窗口（压平精要）】');
  const lines = block.split('\n');
  assert.equal(lines.length, 2, '小限与年运窗口应严格为 2 行');
  assert.ok(block.length >= 80 && block.length <= 260, `区块长度应紧凑（实际 ${block.length}）`);
  assert.equal(ISO_RE.test(block), false, '压平小限块不应包含 ISO 时间戳');

  // 1992年生在2026年为34周岁，34 % 12 + 1 = 11 宫；2025年33岁为10宫，2027年35岁为12宫
  const h10 = natal.data.houses[9];
  const h11 = natal.data.houses[10];
  const h12 = natal.data.houses[11];
  assert.ok(lines[0].includes(`2025(33岁·10宫${h10.sign}·年主`), lines[0]);
  assert.ok(lines[0].includes(`2026(34岁·11宫${h11.sign}·年主`), lines[0]);
  assert.ok(lines[0].includes(`2027(35岁·12宫${h12.sign}·年主`), lines[0]);
  assert.match(lines[1], /^当前年主：/);
  assert.ok(lines[1].includes('未附行运快照'));

  // 追问未来五年应自动扩窗至 5 年且不破坏 reprompt 校验
  const fiveYear = await reprompt({
    method: 'astrolabe',
    result: JSON.parse(JSON.stringify(natal)),
    question: '未来五年事业走势如何？',
  });
  const fiveBlock = extractSection(fiveYear.prompt.text, '【小限与年运窗口（压平精要）】');
  const yearItems = fiveBlock.split('\n')[0].replace(/^小限年运：/, '').split('｜');
  assert.equal(yearItems.length, 5, '未来五年提问应输出 5 个目标年份');
  assert.equal(ISO_RE.test(fiveBlock), false);

  // 带推运快照时，以推运参考年为准并在第 2 行附注行运焦点
  const withFlow = await calculate('astrolabe', {
    birth,
    question: '今年运势如何？',
    flow: { reference: { kind: 'year', year: 2026 }, techniques: ['transit'] },
  });
  const flowBlock = extractSection(withFlow.prompt.text, '【小限与年运窗口（压平精要）】');
  const flowLines = flowBlock.split('\n');
  assert.equal(flowLines.length, 2);
  assert.ok(flowLines[0].includes('2026(34岁·11宫') && flowLines[0].includes('·当前)'), flowLines[0]);
  assert.match(flowLines[1], /行运焦点：|行运快照已附/);
  assert.equal(ISO_RE.test(flowBlock), false);
});

test('七政四余原生输出超紧凑 2 行行限与流年小限块，含精准干支与恩用仇难标注', async () => {
  const birth = { year: 1990, month: 5, day: 15, hour: 14, minute: 30, second: 0, latitude: 39.9, longitude: 116.4, timezone: 8 };
  const natal = await calculate('qizheng', {
    birth,
    question: '我2026年到2028年事业财运走势？',
  });
  const block = extractSection(natal.prompt.text, '【行限与流年小限（压平精要）】');
  const lines = block.split('\n');
  assert.equal(lines.length, 2, '七政行限压平块应严格为 2 行');
  assert.ok(block.length >= 90 && block.length <= 260, `区块长度应紧凑（实际 ${block.length}）`);
  assert.equal(ISO_RE.test(block), false, '压平小限块不应包含 ISO 时间戳');
  assert.match(lines[0], /^洞微大限：/);
  assert.match(lines[1], /^流年小限：/);

  // 年度取立春，五月生日尚未到，2026 年为 35 周岁，2027 年为 36 周岁。
  const p0 = natal.data.twelvePalaces[0];
  const p11 = natal.data.twelvePalaces[11];
  assert.ok(lines[1].includes(`2026${getYearSixtyCycle(2026)}(35周岁·小限${p11.signBranch}${p11.palace}·主星`), lines[1]);
  assert.ok(lines[1].includes(`2027${getYearSixtyCycle(2027)}(36周岁·小限${p0.signBranch}${p0.palace}·主星`), lines[1]);
  assert.match(lines[1], /\[(恩|用|仇|难|命主|比)\]/);

  // 带 flow + gender 时，直接压平标出当前洞微大限与太岁，且支持 reprompt
  const withFlow = await calculate('qizheng', {
    birth,
    gender: 'male',
    flow: { kind: 'year', year: 2026 },
    question: '今年整体运势如何？',
  });
  const flowBlock = extractSection(withFlow.prompt.text, '【行限与流年小限（压平精要）】');
  const flowLines = flowBlock.split('\n');
  assert.equal(flowLines.length, 2);
  assert.ok(flowLines[0].includes(`洞微大限：${(withFlow.data.timeLords!.elapsedAgeYears + 1).toFixed(2)}虚岁行${withFlow.data.timeLords!.currentMajorLimit.signBranch}宫${withFlow.data.timeLords!.currentMajorLimit.palace}`), flowLines[0]);
  assert.ok(flowLines[0].includes(`流年太岁${withFlow.data.timeLords!.annualBranch}入${withFlow.data.timeLords!.annualPalace.palace}`), flowLines[0]);
  assert.equal(ISO_RE.test(flowBlock), false);

  const follow = await reprompt({
    method: 'qizheng',
    result: JSON.parse(JSON.stringify(withFlow)),
    question: '2029年和2030年怎么样？',
  });
  const followBlock = extractSection(follow.prompt.text, '【行限与流年小限（压平精要）】');
  assert.ok(followBlock.includes(`2029${getYearSixtyCycle(2029)}`), followBlock);
  assert.ok(followBlock.includes(`2030${getYearSixtyCycle(2030)}`), followBlock);
});

test('八字默认精简模式无损去重瘦身，保留全部核心标题与盘面事实，完整模式不受影响', async () => {
  const input = { ...methodExamples.bazi, question: '我2026年事业运势如何？' };
  const compact = await calculate('bazi', input);
  const compactNoContract = await calculate('bazi', input, { promptGuidance: { enableContract: false } });
  const full = await calculate('bazi', { ...input, prompt: { detailMode: 'full' } });

  // 默认模式应显著短于完整模式（源头去冗余后更紧凑，同时完整模式保留全部审计中间段）
  assert.ok(compact.prompt.text.length < full.prompt.text.length * 0.65, `默认模式(${compact.prompt.text.length})应显著短于完整模式(${full.prompt.text.length})`);
  assert.ok(compactNoContract.prompt.text.length < 4000, `默认八字盘面正文应源头瘦身（不含契约当前 ${compactNoContract.prompt.text.length} 字）`);
  assert.ok(compact.prompt.text.length < 4700, `默认八字提示词含契约应保持紧凑（当前 ${compact.prompt.text.length} 字）`);

  for (const heading of [
    '【八字命盘】',
    '【局势要点】',
    '【四柱】',
    '【本命神煞（71项）】',
    '【本命结构】',
    '【日主旺衰条件模型】',
    '【普通月令取格候选】',
    '【格局组合与互制关系】',
    '【格局透干与根气条件】',
    '【调候条件候选】',
    '【司权、病药与通关候选】',
    '【用神裁定与落位】',
    '【十神分布】',
    '【大运】',
    '【岁运动态与格局引动（压平精要）】',
    '【指定时刻岁运】',
    '【岁运神煞】',
  ]) {
    assert.ok(compact.prompt.text.includes(heading), `默认模式缺少标题 ${heading}`);
  }
  for (const auditHeading of ['【通根与月令透干】', '【已迁移路线的格局排序】', '【取用基础取向】', '【调候条件协调】']) {
    assert.equal(compact.prompt.text.includes(auditHeading), false, `默认模式应源头省去冗余中间段：${auditHeading}`);
    assert.equal(full.prompt.text.includes(auditHeading), true, `完整模式应保留审计中间段：${auditHeading}`);
  }

  // 默认模式已去除中段重复的冗长 limitation 套话
  for (const redundant of [
    '不同文献的分日口径可能不同',
    '不可单凭命中推断现实结果',
    '不可直接作为最终用神',
    '不是最终用神',
    '不替换本命年柱',
  ]) {
    assert.equal(compact.prompt.text.includes(redundant), false, `默认模式不应保留重复套话：${redundant}`);
    assert.equal(full.prompt.text.includes(redundant), true, `完整模式应保留明细说明：${redundant}`);
  }

  // 追问重算校验正常
  const follow = await reprompt({
    method: 'bazi',
    result: JSON.parse(JSON.stringify(compact)),
    question: '2027年财运如何？',
  });
  assert.ok(follow.prompt.text.includes('2027丁未'));
});
