import assert from 'node:assert/strict';
import test from 'node:test';
import { calculate, reprompt } from '../../src/core';
import { schoolGroups } from '../../src/prompt/schools';
import { matchLiurenBifaRules } from '../../src/systems/liuren/bifa-rules';
import { methodExamples } from '../../scripts/method-examples.mjs';

const common = { currentTime: '2026-05-01T15:10:00Z', question: '事业发展如何？' };
const evidence = (text: string) => text.split('【流派算法口径核验】')[1]?.split('【')[0] || '';

test('周易的变占取辞次序与查文边界，精简档不删证据', async () => {
  const method = 'zhouyi';
  const prompt = { schools: ['yili', 'xiangshu', 'jingfang'] };
  const input = { ...common, query: { kind: 'hexagram', id: 1, movingLines: [1, 4] }, prompt };
  const original = await calculate(method, input);
  const brief = await reprompt({ ...common, method, result: original }, { promptProfile: 'ultra-compact' });
  assert.ok(brief.prompt.text.length < original.prompt.text.length);
  assert.equal(evidence(brief.prompt.text), evidence(original.prompt.text));
  assert.match(evidence(brief.prompt.text), /先读本卦《乾为天》九四，兼读本卦《乾为天》初九/u);
  const wings = await calculate(method, { ...common, query: { kind: 'wings', limit: 1 }, prompt });
  assert.match(evidence(wings.prompt.text), /从《.+》.+分篇核对本页1条传文/u);
  assert.match(evidence(wings.prompt.text), /不据片段立卦/u);
});

test('金口诀分类和涉用、梅花动爻辞、小六壬隔宫报数与主占歌诀均取自本盘', async () => {
  const jin = await calculate('jinkoujue', { ...methodExamples.jinkoujue, ...common, prompt: { schools: ['wudong'] } });
  assert.ok(jin.data.movements.length);
  for (const m of jin.data.movements) {
    const involved = [m.from, m.to].includes(jin.data.yinYangUse.usePosition);
    const claim = m.category + '·' + m.name + '(' + m.trigger + ')';
    const text = evidence(jin.prompt.text);
    assert.ok(text.includes(claim));
    assert.equal(text.includes(claim + '［涉用爻］'), involved);
  }
  const mei = await calculate('meihua', { ...methodExamples.meihua, ...common, prompt: { schools: ['yaoci'], includeClassics: false } });
  assert.ok(evidence(mei.prompt.text).includes('动爻爻辞：' + mei.data.mainHexagram.movingYaoCi));
  const xiao = await calculate('xiaoliuren', { ...common, xiaoliuren: { rule: 'duoneng', numbers: [5, 7, 9] }, prompt: { schools: ['shunshu', 'gongjue'] } });
  assert.match(evidence(xiao.prompt.text), /三数起课（5、7、9），累计掌数5→12→20/u);
  assert.ok(evidence(xiao.prompt.text).includes(xiao.data.sequence.hour.verse));
});

test('六壬选毕法逐条给出已命中的课格，类神按题域核入传', async () => {
  let hits = 0;
  for (const day of [1, 3, 11, 17]) {
    const result = await calculate('liuren', {
      ...common, currentTime: new Date(Date.UTC(2026, 4, day, 12)).toISOString(),
      prompt: { schools: ['bifafu', 'leishen'], topicId: 'career' },
    });
    const text = evidence(result.prompt.text);
    const matches = matchLiurenBifaRules(result.data);
    if (!matches.length) assert.ok(text.includes('已实现的毕法条目未命中'));
    for (const match of matches) assert.ok(text.includes(match.name + '（' + match.summary + '）'));
    hits += matches.length;
    assert.ok(text.includes('题域类神：'));
  }
  assert.ok(hits);
});

test('五运主客、六步加临和太乙十六神逐位核查', async () => {
  const result = await calculate('wuyun-liuqi', { ...common, wuyun: { year: 2025 }, prompt: { schools: ['kezhu'] } });
  const text = evidence(result.prompt.text);
  for (const { label, hostMovement, guestMovement } of result.data.chart.movementSteps) {
    assert.ok(text.includes(label + '主' + hostMovement.toneName + '客' + guestMovement.toneName));
  }
  for (const step of result.data.chart.qiSteps) {
    assert.ok(text.includes(step.label + '(主' + step.hostQi.name + '/客' + step.guestQi.name));
  }
  const taiyi = await calculate('taiyi', { ...methodExamples.taiyi, ...common, prompt: { schools: ['jisuan'] } });
  const data = taiyi.data.chart;
  assert.ok(evidence(taiyi.prompt.text).includes(data.accumulatedLabel + data.accumulatedValue));
  for (const position of [data.wenChangPosition, data.shiJiPosition, data.jiShenPosition]) {
    const deity = data.sixteenGods.find(row => row.branch === position);
    assert.ok(deity);
    assert.ok(evidence(taiyi.prompt.text).includes('在' + position + '（' + deity.god + '）'));
  }
});

test('命录的独读与合参各自带同题轴的实际证据，精简档保持不变', async () => {
  const method = 'minglu';
  const input = { ...methodExamples.minglu, ...common, prompt: { schools: schoolGroups(method)[0].options.map(o => o.id) } };
  const result = await calculate(method, input);
  const brief = await reprompt({ ...common, method, result }, { promptProfile: 'ultra-compact' });
  const text = evidence(result.prompt.text);
  const pair = result.data.crossSynthesis.dimensions.find(axis => axis.baziFocus && axis.ziweiFocus);
  assert.ok(pair?.baziFocus && pair.ziweiFocus);
  assert.ok(text.includes(pair.label + '并列八字（' + pair.baziFocus + '）、紫微（' + pair.ziweiFocus + '）'));
  assert.equal(evidence(brief.prompt.text), text);
  assert.ok(brief.prompt.text.length < result.prompt.text.length);
});

test('命录八宅年界从本页独立传入，男女、单盘、令牌与追问均一致', async () => {
  const { applyGlobalRulesToPayload, normalizeGlobalRules } = await import('../../src/web/web-settings');
  const { getMethodSchoolRuleSections } = await import('../../src/web/method-school-rules');
  const { toCompactResult } = await import('../../src/core/compact');
  const rules = normalizeGlobalRules({ bazhai: { yearBoundary: 'lunar-new-year' } });
  const method = 'minglu';
  const fields = getMethodSchoolRuleSections(method, { rules }).flatMap(s => s.fields);
  assert.ok(fields.some(f => f.group === 'bazhai' && f.key === 'yearBoundary'));
  const date = { year: 2024, month: 2, day: 5, timezone: 8 };
  const time = { hour: 12, minute: 0, second: 0 };
  for (const gender of ['male', 'female'] as const) {
    const base = { ...common, gender, birth: { ...date, clock: { kind: 'exact', ...time } } };
    const input = applyGlobalRulesToPayload(method, base, false, rules) as typeof base & { bazhaiYearBoundary: string };
    const explicit = applyGlobalRulesToPayload(method, { ...base, bazhaiYearBoundary: 'lichun' }, false, rules);
    assert.equal(input.bazhaiYearBoundary, 'lunar-new-year');
    const normal = await calculate(method, base);
    const lunar = await calculate(method, input);
    const lichun = await calculate(method, explicit);
    assert.equal(normal.data.bazhai?.persons[0].year, 2024);
    assert.deepEqual(lichun.data.bazhai?.persons, normal.data.bazhai?.persons);
    assert.equal(lunar.data.bazhai?.persons[0].year, 2023);
    assert.deepEqual(lunar.data.bazi, normal.data.bazi);
    const standalone = await calculate('bazhai', { ...common, person: { kind: 'birth', ...date, clock: time, gender, yearBoundary: 'lunar-new-year' } });
    assert.deepEqual(lunar.data.bazhai?.persons, standalone.data.persons);
    assert.deepEqual(lunar.data.bazhai?.mingPalaces, standalone.data.mingPalaces);
    const { repromptToken } = await toCompactResult(lunar);
    const prompt = { schools: ['duzhen', 'hecan'] };
    const direct = await reprompt({ ...common, method, result: lunar, prompt });
    const compact = await reprompt({ ...common, repromptToken, prompt });
    assert.equal(compact.prompt.text, direct.prompt.text);
    assert.match(direct.prompt.text, /八宅命卦年界：正月初一（北京时间零点）/u);
    assert.ok(direct.prompt.text.includes('命卦年份2023：' + standalone.data.persons[0].gua));
    const altered = JSON.parse(JSON.stringify(lunar));
    altered.data.input.bazhaiYearBoundary = 'lichun';
    await assert.rejects(reprompt({ ...common, method, result: altered }), /不一致/u);
  }
});

test('六爻合作追问重取事业用神，正宗原神寅木休而明动，不作旺动', async () => {
  const base = { ...methodExamples.liuyao, currentTime: '2026-06-15T04:00:00Z' };
  const result = await calculate('liuyao', { ...base, question: '问感情' });
  const question = '改题后请说明合作的证据与边界。';
  const prompt = { schools: ['bushizhengzong', 'zengshanbuyi', 'huozhulin'] };
  const direct = await calculate('liuyao', { ...base, question, prompt });
  const replay = await reprompt({ method: 'liuyao', result, currentTime: base.currentTime, question, prompt });
  assert.equal(direct.data.evidenceAnalysis.topic, 'shiye');
  assert.equal(replay.prompt.text, direct.prompt.text);
  assert.match(direct.prompt.text, /用神官鬼、原神妻财\(第1爻寅·休·明动·动而休囚·日绝·日或月克\)/u);
  assert.doesNotMatch(direct.prompt.text, /原神妻财[（(]?旺动/u);
});

test('六壬与金口诀跨春节零点按实际秒分列年命，单点、原盘、切换题目与流派一致', async () => {
  const question = '我是男士，出生于1994年，问工作';
  // 香港天文台 2026 年日历 2 月 17 日正月初一。+11 与 -05 都以瞬时换算到北京时间。
  const range = { start: '2026-02-17T02:59:59+11:00', end: '2026-02-16T11:00:01-05:00' };
  const currentTime = '2026-02-16T16:00:00Z';
  for (const method of ['liuren', 'jinkoujue'] as const) {
    const schools = [method === 'liuren' ? 'bifafu' : 'wudong'];
    const settings = { timeStandard: 'true-solar', longitude: 75 };
    const prompt = { schools };
    const base = { currentTime, question, [method]: settings, prompt };
    const result = await calculate(method, { ...base, range });
    const saved = JSON.stringify(result.data);
    assert.equal(result.data.branches.length, 1);
    const times = result.prompt.text.split(/【同课时段 \d · 按北京时间零点分列】/u).slice(1);
    assert.equal(times.length, 2);
    for (const [n, divinationTime] of [range.start, currentTime].entries()) {
      const point = await calculate(method, { ...base, divinationTime });
      assert.match(times[n], n === 0 ? /虚岁32岁.*\n.*\n男命行年.*丁酉/u : /虚岁33岁.*\n.*\n男命行年.*戊戌/u);
      assert.ok(times[n].includes(n ? '2026-02-17 00:00:00（北京时间） 至 2026-02-17 00:00:01' :
        '2026-02-16 23:59:59（北京时间） 至 2026-02-17 00:00:00'));
      const facts = (text: string) => text.split('\n').filter(l => /^(?:本命|男命|行年落位)|第\d+条|本盘核验/u.test(l));
      assert.deepEqual(facts(times[n]), facts(point.prompt.text));
    }
    const replay = (question: string, schools: string[]) => reprompt({ method, currentTime, result, question, prompt: { schools } });
    const changed = await replay('我出生于1994年，问职业', method === 'liuren' ? ['keti'] : schools);
    assert.doesNotMatch(changed.prompt.text, /男命行年|逐类核空|我是男士/u);
    assert.match(changed.prompt.text, /虚岁33岁/u);
    assert.doesNotMatch((await replay('他出生于1994年，问工作', schools)).prompt.text, /同课时段|虚岁/u);
    assert.equal((await replay(question, schools)).prompt.text, result.prompt.text);
    assert.equal(JSON.stringify(result.data), saved);
    const summer = await calculate(method, { ...base, range: { start: '2026-07-01T11:59:59-04:00', end: '2026-07-01T12:00:01-04:00' } });
    assert.doesNotMatch(summer.prompt.text, /同课时段/u);
    assert.match(summer.prompt.text, /虚岁33岁/u);
  }
  const random = await calculate('jinkoujue', { currentTime, question, range, jinkoujue: { method: 'random', timeStandard: 'true-solar', longitude: 75 } });
  const repeated = await reprompt({ method: 'jinkoujue', currentTime, result: random, question });
  assert.equal(repeated.prompt.text, random.prompt.text);
  assert.match(random.prompt.text, /同课时段 2/u);
});

test('金口诀明日按实际占时的北京日历取日，原课真太阳时跨日不移用目标日', async () => {
  const question = '明天工作如何？';
  const currentTime = '2026-02-16T16:00:00Z';
  const jinkoujue = { timeStandard: 'true-solar', longitude: 75 };
  const single = await calculate('jinkoujue', { question, currentTime, jinkoujue });
  const result = await calculate('jinkoujue', {
    question, currentTime, jinkoujue,
    range: { start: '2026-02-16T15:59:59Z', end: '2026-02-16T16:00:01Z' },
  });
  assert.match(single.prompt.text, /目标日（明日）：2026-02-18/u);
  const dates = result.prompt.text.match(/目标日（明日）：[\d-]+/gu);
  assert.deepEqual(dates, ['目标日（明日）：2026-02-17', '目标日（明日）：2026-02-18']);
  const follow = await reprompt({ method: 'jinkoujue', question: '问工作', currentTime, result });
  assert.doesNotMatch(follow.prompt.text, /同课时段|目标日（明日）/u);
});

test('六壬金口诀兼容独立生年首字段，未明本人时只核本命落位，绝不据此取行年和年命救应', async () => {
  const currentTime = '2026-01-12T15:30:00+08:00';
  for (const method of ['liuren', 'jinkoujue'] as const) {
    const prompt = { schools: method === 'liuren' ? ['bifafu'] : ['fayong', 'siwei'] };
    const result = await calculate(method, { currentTime, question: '我是男士，出生于1994年，问工作', prompt });
    const saved = JSON.stringify(result.data);
    const ask = async (question: string) => (await reprompt({ method, currentTime, result, prompt, question })).prompt.text;
    for (const q of ['出生年：1994，测合作走势', '出生年: 1994, 测合作走势', '出生年:1994年;测合作走势', '出生年：1994年｜性别：男']) {
      const text = await ask(q);
      assert.match(text, /所报生年：甲戌/u);
      assert.match(text, /本命落位（戌）/u);
      assert.match(text, /主体待确认/u);
      assert.doesNotMatch(text, /男命行年|女命行年|第56条天网自裹|行年落位|行年参考/u);
    }
    for (const q of ['出生年：1994，代问朋友', '出生年:1994年,另有一位1991年生', '出生年：1994年｜所问对象：伴侣对象', '问1994年工作']) {
      assert.doesNotMatch(await ask(q), /本命落位|行年落位|第56条天网自裹/u);
    }
    assert.match(await ask('出生年：1994年｜性别：男｜所问对象：自己'), /男命行年/u);
    assert.equal(JSON.stringify(result.data), saved);
  }
});
