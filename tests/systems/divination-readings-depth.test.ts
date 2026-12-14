import assert from 'node:assert/strict';
import test from 'node:test';
import { calculate, reprompt } from '../../src/core';

const base = { question: '问事业', currentTime: '2026-06-15T10:30:00Z' };
const tampered = { code: 'REPROMPT_SNAPSHOT_TAMPERED' };

test('小六壬最大安全整数三数，首尾、累计、隔宫与复盘精度独立核对', async () => {
  const method = 'xiaoliuren';
  const n = Number.MAX_SAFE_INTEGER;
  const prompt = { schools: ['shunshu', 'gongjue'], includeClassics: true };
  for (const rule of ['common', 'duoneng'] as const) {
    const result = await calculate(method, { ...base, xiaoliuren: { rule, numbers: [n, n, n] }, prompt });
    const { monthCount, dayCount, hourCount } = result.data.calculation;
    const skip = rule === 'common' ? 0n : 1n;
    assert.deepEqual([monthCount, dayCount, hourCount], [n, String(BigInt(n)*2n - 1n + skip), String(BigInt(n)*3n - 2n + skip)]);
    assert.equal(result.data.sequence.month.name, '大安');
    assert.equal(result.data.primary.name, skip ? '留连' : '大安');
    assert.ok(result.prompt.text.includes([monthCount, dayCount, hourCount].join('→')));
    assert.doesNotMatch(result.prompt.text, /杂占篇|日上起时|谋事数/);
    assert.doesNotMatch(result.data.evidenceAnalysis.source, /玉匣记/);
    if (rule === 'common') assert.match(result.prompt.text, /不适用《玉匣记》/);
    const saved = JSON.parse(JSON.stringify(result));
    const replay = () => reprompt({ ...base, method, result: saved, prompt });
    assert.equal((await replay()).prompt.text, result.prompt.text);
    for (const key of ['monthCount', 'hourCount']) {
      const original = saved.data.calculation[key];
      saved.data.calculation[key] = String(BigInt(original) - 6n);
      await assert.rejects(replay, tampered);
      saved.data.calculation[key] = original;
    }
  }
});

test('小六壬失物取实盘掌诀，农历通行引文列异说，隔宫不套通行歌', async () => {
  const clock = { ...base, question: '问失物', prompt: { schools: ['shunshu','gongjue'], includeClassics: true } };
  const alt = await calculate('xiaoliuren', { ...clock, xiaoliuren: { rule: 'duoneng', numbers: [1,1,1] } });
  assert.match(alt.prompt.text, /本课歌诀「失物巽上见」/);
  assert.doesNotMatch(alt.prompt.text, /失物南方见|玉匣记/);
  const regular = await calculate('xiaoliuren', { ...clock, currentTime: '2026-06-15T06:00:00+08:00' });
  assert.equal(regular.data.primary.name, '留连');
  assert.match(regular.prompt.text, /本课歌诀「失物南方见」/);
  assert.match(regular.prompt.text, /属水，谋事数2\/8\/10.*本盘属土，成数2\/8/);
  const sample = await calculate('xiaoliuren', { ...clock, currentTime: '2026-04-21T08:00:00+08:00' });
  assert.deepEqual([sample.data.sequence.month.name, sample.data.sequence.day.name, sample.data.primary.name], ['速喜','大安','小吉']);
  assert.match(sample.prompt.text, /属木，谋事数1\/5\/7.*本盘属水，成数1\/6/);
});

test('闰六月廿二随机小六壬仅认默认同月，拒绝替换整盘为进月或十五日分界', async () => {
  const method = 'random-divination';
  const clock = { ...base, currentTime: '2025-08-15T15:10:00+08:00' };
  const original = await calculate(method, { ...clock, methods: ['xiaoliuren'] });
  const saved = JSON.parse(JSON.stringify(original));
  assert.equal(saved.data.result.data.sequence.month.name, '空亡');
  await reprompt({ ...clock, method, result: saved });
  for (const leapMonthMode of ['next', 'split-15'] as const) {
    const { prompt, ...chart } = await calculate('xiaoliuren', { ...clock, xiaoliuren: { leapMonthMode } });
    assert.equal(chart.data.sequence.month.name, '大安');
    assert.ok(prompt.text.includes('大安'));
    saved.data.result = chart;
    await assert.rejects(() => reprompt({ ...clock, method, result: saved }), tampered);
  }
});

test('五运六气复气双火均列，节令题先取具体步，主客法五档在交节毫秒切换', async () => {
  const method = 'wuyun-liuqi';
  const prompt = { schools: ['kezhu'] };
  const result = await calculate(method, { ...base, question: '春分前后', wuyun: { year: 2027 }, prompt });
  assert.match(result.prompt.text, /复气客气见第2、4之气/);
  assert.match(result.prompt.text, /所问季节步位：初之气[^；]*二之气[^；]*；/);
  const t = result.data.chart.qiSteps[1].boundaryTime!.startTimestamp;
  for (const promptProfile of ['standard','agent','audit','ultra-compact','user'] as const) {
    for (const offset of [-1,0]) {
      const currentTime = new Date(t + offset).toISOString();
      const text = (await reprompt({ method, result, currentTime, question: '夏至', prompt }, { promptProfile })).prompt.text;
      assert.ok(text.includes(offset ? '初之气当令、二之气未交' : '初之气已过、二之气当令'));
      assert.match(text, /所问时段聚焦：三之气\([^｜、]*?\)[。；]/);
    }
  }
});

test('签筶按本签分开典故，五钱不吉不作吉，双眼有一悬时不定趋势', async () => {
  const lot = await calculate('ssgw', { ...base, ssgw: { method:'manual', number:36 }, prompt: { schools:['diangu'] } });
  assert.match(lot.data.story, /第5签/);
  assert.doesNotMatch(lot.prompt.text, /第5签/);
  assert.doesNotMatch(lot.data.evidenceAnalysis.supplementary.story, /第5签/);
  const coin = await calculate('zhuge', { ...base, zhuge: { method:'coins', pattern:'11101' } });
  assert.match(coin.prompt.text, /第28卦.*不吉·卦等示警/);
  assert.doesNotMatch(coin.prompt.text, /卦等偏顺|宜主动显发/);
  for (const pending of [true,false]) {
    const method = 'sanshan-shengbei';
    const result = await calculate(method, { ...base, sanshanShengbei: {
      method:'manual', casts:['sacred','yin','laugh','laugh'],
      recasts:[{ slot:2, throws:['sacred'] }, { slot:3, throws: pending ? ['laugh','laugh','laugh'] : ['sacred'] }],
    } });
    assert.equal(result.data.evolution.trend, pending ? '活眼未落' : '云开见霁');
    assert.equal(result.data.climate.id === 'lian', !pending);
    const text = (await reprompt({ ...base, method, result, prompt:{ schools:['houqi','bianju'] } })).prompt.text;
    if (pending) {
      assert.match(text, /活眼未落/);
      assert.doesNotMatch(text, /同局|云开见霁|古枫生莲/);
    } else assert.match(text, /云开见霁/);
  }
});
