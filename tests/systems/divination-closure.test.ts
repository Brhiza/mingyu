import assert from 'node:assert/strict';
import test from 'node:test';
import { methodExamples } from '../../scripts/method-examples.mjs';
import { calculate, reprompt } from '../../src/core';
import { packRepromptToken } from '../../src/core/compact';
import { randomDivinationMethods } from '../../src/core/random-methods';
import { schoolGroups } from '../../src/prompt/schools';
import bSchools from '../../src/prompt/schools/b.json';

const currentTime = '2026-06-15T04:00:00Z';
const profiles = ['standard', 'agent', 'user', 'ultra-compact', 'audit'] as const;
const next = { currentTime, question: '新问题，孩子的病情如何？' };

test('15 项固定盘在五种交付档位均可原盘改题及反选，旧问题不回流', async () => {
  assert.equal(Object.keys(bSchools).length, 15);
  for (const method of Object.keys(bSchools) as Array<keyof typeof bSchools>) {
    const schools = Object.keys(bSchools[method]);
    const init = { ...methodExamples[method], currentTime, question: '原题甲，问事业发展', prompt: { schools } };
    const r = await calculate(method, init);
    const before = JSON.stringify(r);
    const token = await packRepromptToken(r);
    const q = { ...next, prompt: { schools: schools.toReversed() } };
    for (const promptProfile of profiles) {
      const direct = await calculate(method, { ...init, ...q }, { promptProfile });
      const text = direct.prompt.text;
      assert.doesNotMatch(text, /原题甲|undefined|NaN|。。/u, method);
      for (const source of [{ method, result: JSON.parse(before) }, { repromptToken: token }]) {
        const follow = await reprompt({ ...source, ...q }, { promptProfile });
        assert.equal(follow.prompt.text, text, method + ' ' + promptProfile);
      }
    }
    assert.equal(JSON.stringify(r), before);
  }
});

test('随机 11 子盘换题、全选再撤销，与直追子盘相同，拒绝错误流派', async () => {
  const method = 'random-divination';
  assert.equal(randomDivinationMethods.length, 11);
  for (const chosen of randomDivinationMethods) {
    const result = await calculate(method, { currentTime, question: '原题甲', methods: [chosen] });
    const token = await packRepromptToken(result);
    const ids = schoolGroups(chosen).flatMap(group => group.options.map(o => o.id));
    assert.ok(ids.length > 0);
    for (const schools of [ids.reverse(), []]) {
      const q = { ...next, prompt: { schools } };
      const sameChart = await reprompt({ method: chosen, result: result.data.result, ...q });
      for (const source of [{ method, result }, { repromptToken: token }]) {
        const routed = await reprompt({ ...source, ...q });
        assert.equal(routed.prompt.text, sameChart.prompt.text, chosen);
        assert.doesNotMatch(routed.prompt.text, /原题甲/u);
      }
    }
    await assert.rejects(reprompt({ ...next, repromptToken: token, prompt: { schools: ['invalid-school'] } }));
  }
});

test('六爻同卦改题，按题中明确的关系、主体及失物类象同步正宗链、摘要与爻力', async () => {
  const method = 'liuyao', prompt = { schools: Object.keys(bSchools.liuyao) };
  const init = { ...methodExamples[method], currentTime, prompt };
  const base = await calculate(method, init);
  for (const [question, target, evidence] of [
    ['我是女，问感情如何', '官鬼', '女占取官鬼'],
    ['本人男，问感情如何', '妻财', '男占取妻财'],
    ['我男朋友何时适合结婚？', '官鬼', '按伴侣称谓取象，不推断本人性别'],
    ['我女朋友和我感情如何？', '妻财', '按伴侣称谓取象，不推断本人性别'],
    ['男性朋友近期人际关系如何？', '兄弟', '同辈人际'],
    ['女性朋友近期人际关系如何？', '兄弟', '同辈人际'],
    ['孩子的病情如何？', '子孙', '子女晚辈'],
    ['丢失的文件在哪里？', '父母', '失物用神'],
    ['我丢失了工作机会怎么办？', '官鬼', '事业用神'],
    ['走失的孩子在哪里？', '子孙', '寻人用神'],
    ['失物：丢失的文件在哪里？', '父母', '失物用神'],
    ['钱包丢了能找回吗？', '妻财', '妻财'],
    ['合作能否顺利？', '官鬼', '事业用神'],
  ]) {
    const r = await calculate(method, { ...init, question });
    const saved = await reprompt({ method, result: base, question, currentTime, prompt });
    assert.deepEqual(r.data.yaosDetail, base.data.yaosDetail);
    assert.equal(r.data.evidenceAnalysis.selectedCandidate?.relative, target, question);
    assert.ok(saved.prompt.text.includes('六亲链条：用神' + target), question);
    assert.ok(saved.prompt.text.includes(evidence), question);
    assert.equal(saved.prompt.text, r.prompt.text);
  }
  for (const question of ['寻人，走失了', '老公和孩子的病情怎么样？']) {
    const r = await calculate(method, { ...init, question });
    assert.equal(r.data.evidenceAnalysis.selectedCandidate, null);
    assert.doesNotMatch(r.prompt.text, /失物定位：|本次用神取长辈父母/u);
  }
  const proxy = await calculate(method, { ...init, question: '我替女友问婚姻，她是女，出生于1995年。\n【求测背景】性别：男' });
  assert.match(proxy.prompt.text, /代问，先核被问者/u);
  assert.doesNotMatch(proxy.prompt.text, /男占取妻财|女占取官鬼/u);
  const mixed = await calculate(method, { ...init, question: '我是女，问婚姻与工作', prompt: { ...prompt, topicId: 'career' } });
  assert.equal(mixed.data.evidenceAnalysis.selectedCandidate?.label, '事业用神');
  assert.doesNotMatch(mixed.prompt.text, /女占取官鬼/u);
});

test('立春秒界六法同源，单点、范围与独立干支预期逐一对齐', async () => {
  const start = '2026-02-03T20:02:07Z', end = '2026-02-03T20:02:09Z';
  const expected = [
    { year: '乙巳', month: '己丑', day: '己酉', hour: '丙寅' },
    { year: '丙午', month: '庚寅', day: '己酉', hour: '丙寅' },
  ];
  for (const method of ['liuyao','meihua','xiaoliuren','liuren','jinkoujue','qimen'] as const) {
    const init = { ...methodExamples[method], currentTime: start };
    const r = await calculate(method, { ...init, range: { start, end } });
    assert.equal(r.data.branches.length, 2);
    for (const [i, branch] of r.data.branches.entries()) {
      assert.equal(branch.startTimestamp, Date.parse(start) + i * 1000, method);
      assert.deepEqual(branch.data.ganzhi, expected[i], method);
      const point = await calculate(method, { ...init, currentTime: new Date(branch.startTimestamp).toISOString() });
      assert.deepEqual(point.data.ganzhi, expected[i], method);
    }
  }
});

test('晚子零点换日保留当日与次日起时的分歧，23 时换日统一次日干支', async () => {
  for (const method of ['liuyao','meihua','xiaoliuren'] as const) {
    for (const ziHourMode of ['00:00', '23:00']) {
      const r = await calculate(method, { currentTime: '2026-02-15T15:30:00Z', question: '核对晚子', [method]: { ziHourMode } });
      const same = method === 'liuyao' && ziHourMode === '00:00';
      assert.equal(r.data.ganzhi.day, ziHourMode === '00:00' ? '庚申' : '辛酉');
      assert.equal(r.data.ganzhi.hour, same ? '丙子' : '戊子');
      if (ziHourMode === '00:00') assert.match(r.prompt.text, same ? /时干取当日/u : /时干取次日/u);
    }
  }
});

test('本人生年换序与第三方资料在大六壬、金口诀两端取舍一致', async () => {
  for (const method of ['liuren','jinkoujue'] as const) {
    const r = await calculate(method, { ...methodExamples[method], currentTime, question: '本人男，1990年出生，问事业' });
    assert.match(r.prompt.text, /本命年柱：庚午（虚岁37岁）/u);
    assert.match(r.prompt.text, /1岁丙寅顺行）：壬寅/u);
    for (const question of ['我替女友问事业\n【求测背景】性别：男｜出生年：1990年', '本人女，问事业\n【求测背景】性别：女｜出生年：1990年｜所问对象：自己以外的人']) {
      const other = await reprompt({ method, result: r, currentTime, question });
      assert.doesNotMatch(other.prompt.text, /本命年柱：|男命行年（|女命行年（/u);
      assert.match(other.prompt.text, /年命未取：第三方/u);
    }
  }
});

test('时干与值使吉凶相反或主克客，不得仅凭一宫或生比口号断顺', async () => {
  for (const day of [13,20]) {
    const r = await calculate('qimen', {
      currentTime: `2026-06-${day}T04:00:00Z`, question: '办理是否顺利？',
      qimen: { scope: 'hour', method: 'zhuanpan', juMethod: 'chaibu' }, prompt: { schools: ['gongwei','geju','zhuke'] },
    });
    if (day === 13) {
      assert.equal(r.data.zhiShi, '生门');
      assert.equal(r.data.ganzhi.hour[0], '戊');
      assert.equal(r.data.jiuGongGe.find(p => p.tianPan.stem === '戊')?.renPan.door, '伤门');
      assert.match(r.prompt.text, /吉凶门分见：值使临生门，时干临伤门/u);
      assert.doesNotMatch(r.prompt.text, /偏顺可进/u);
    } else {
      assert.match(r.prompt.text, /日干宫\[6宫金\]克时干宫\[3宫木\]/u);
      assert.match(r.prompt.text, /日干宫克时干宫（我方主导可控·需亲力推促）/u);
      assert.match(r.prompt.text, /吉凶门分见：时干临生门，值使临惊门/u);
      assert.doesNotMatch(r.prompt.text, /日时生比可控/u);
    }
  }
});

test('隔宫起日留连月死又逢用支空，不以体克用单断可成', async () => {
  const r = await calculate('xiaoliuren', {
    currentTime: '2026-02-16T15:20:00Z', question: '工作有何变化？',
    xiaoliuren: { rule: 'duoneng', ziHourMode: '23:00', leapMonthMode: 'split-15' },
    prompt: { schools: ['gongjue'] },
  });
  assert.match(r.prompt.text, /留连土\(寅月死\)/u);
  assert.match(r.prompt.text, /用支子落日空/u);
  assert.match(r.prompt.text, /有制用之象，尚须核体旺衰与空亡/u);
  assert.doesNotMatch(r.prompt.text, /体克用可成/u);
});
