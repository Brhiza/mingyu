import assert from 'node:assert/strict';
import test from 'node:test';
import { calculate, reprompt } from '../../src/core';
import { fortuneDataOnly } from '../../src/systems/fortune';

const target = { year: 2024, month: 8, day: 14 };
const birth = { ...target, timezone: 8, clock: { kind: 'exact' as const, hour: 12, minute: 0, second: 0 } };
const base = { scope: 'daily' as const, target, question: '核对采样时点', currentTime: '2026-10-01T02:18:00Z' };
const range = (end: string) => ({ start: '2024-08-14T03:00:00Z', end, timezone: 8 });

test('出生前或跨过正午的候选整秒只保留通用历法、时盘和评分，原盘换派仍受相同边界限制', async () => {
  const general = await calculate('fortune', base);
  for (const s of [
    { birth: { ...birth, day: 15 }, gender: 'male', location: { latitude: 38, longitude: 116 } },
    { birth: { ...birth, clock: { ...birth.clock, second: 1 } } },
    { birth: { ...birth, clock: { kind: 'unknown' } } },
    { birth: { ...birth, clock: { kind: 'shichen', index: 6 } } },
    { birthRange: range('2024-08-14T04:00:02Z') },
  ]) {
    const result = await calculate('fortune', { ...base, ...s, caseName: '测试档案' });
    const d = result.data as any;
    assert.equal(d.mode, 'general');
    for (const key of ['baziSummary','ziweiSummary','astrolabeSummary']) assert.equal(d[key], null);
    for (const key of ['calendar','qimenSummary']) assert.deepEqual(d[key], (general.data as any)[key]);
    assert.equal(d.overview.overallScore, general.data.overview.overallScore);
    const first = d.timeline.hours.find((h: any) => !h.generalOnly);
    if ('birth' in s && s.birth.day === 15) {
      assert.equal(d.mixed, false);
      assert.deepEqual(d.timeline, general.data.timeline);
      assert.deepEqual(d.overview, general.data.overview);
    } else {
      assert.equal(d.mixed, true);
      const expected = 'birthRange' in s ? '12:00:01' : s.birth.clock.kind === 'shichen' ? '12:59:59'
        : s.birth.clock.kind === 'unknown' ? '23:59:59' : '12:00:01';
      assert.equal(first.range.split('-')[0], expected);
      assert.equal(d.timelineNatal.validFromTimestamp, Date.parse('2024-08-14T' + expected + '+08:00'));
      assert.equal(d.timeline.hours.reduce((n: number, h: any) => n + h.durationSeconds, 0), 86400);
    }
    assert.match(d.omitted[0].reason, /2024-08-14T12:00:00\+08:00.*个人命盘不参与总览评分/);
    const next = await reprompt({ method: 'fortune', result, prompt: { schools: ['suiyun', 'hecan'] }, question: '再核时刻' });
    assert.match(next.prompt.text, d.mixed ? /基准时刻不推个人流运，已确认出生后的八字匹配见时间轴分段/ : /未得个人八字/);
    assert.match(next.prompt.text, /仅列通用信息/);
    assert.doesNotMatch(next.prompt.text, /个人岁运：日主|定制案例「测试档案」/);
    const legacy = structuredClone(result);
    (legacy.data as any).mode = 'personalized';
    await assert.rejects(reprompt({ method: 'fortune', result: legacy, question: '旧结果复查' }), /重新排盘/);
  }
});

test('等于出生瞬间或等于半开区间最后一秒可以评分，前段的时辰、日期和节气月只取通用值', async () => {
  for (const s of [{ birth }, { birthRange: range('2024-08-14T04:00:01Z') }]) {
    const d = await fortuneDataOnly({ ...base, ...s }, base.question);
    assert.equal(d.mode, 'personalized');
    assert.equal(d.timeline.hours?.filter(t => t.generalOnly).length, 7);
    assert.equal(d.timeline.hours?.[7]?.range, '12:00-13:00');
    assert.equal(d.timeline.hours?.[8]?.range, '13:00-15:00');
    assert.ok(d.timeline.hours?.[7]?.tenGod);
  }
  for (const scope of ['daily', 'monthly', 'yearly'] as const) {
    const source = { ...base, scope, target: scope === 'yearly' ? { year: 2024, month: 11 } : target };
    const general = await fortuneDataOnly(source, base.question);
    const d = await fortuneDataOnly({ ...source, birth, gender: 'male' }, base.question);
    const key = { daily: 'hours', monthly: 'days', yearly: 'months' } as const;
    const rows = d.timeline[key[scope]]!;
    const n = { daily: 7, monthly: 13, yearly: 6 }[scope];
    assert.equal(rows.filter(row => row.generalOnly).length, n);
    for (const [i,row] of rows.slice(0,n).entries()) {
      assert.equal(row.tenGod, undefined);
      assert.equal(row.ziweiPalace, undefined);
      assert.equal(row.score, general.timeline[key[scope]]![i]!.score);
    }
    const atBirth = rows[n]!;
    if ('segments' in atBirth) {
      assert.ok(atBirth.segments[0].generalOnly);
      assert.equal(atBirth.segments[1].startTimestamp, Date.UTC(2024, 7, 14, 4));
      assert.ok(atBirth.segments[1].tenGod);
    } else assert.ok(atBirth.tenGod);
    if (scope === 'yearly') assert.ok(d.timeline.months![n]!.segments[1].ziweiPalace);
  }
});

test('东京当地13时正值北京12时，西洋行运当地正午早于出生，不计个人行运相位', async () => {
  const d = await fortuneDataOnly({ ...base, birth: { ...birth, timezone: 9, clock: { ...birth.clock, hour: 13 } },
    location: { latitude: 35.68, longitude: 139.76 } }, base.question);
  assert.equal(d.mode, 'personalized');
  assert.ok(d.baziSummary);
  assert.equal(d.astrolabeSummary, null);
  assert.match(d.omitted.find(o => o.system === '西洋星盘行运')!.reason, /出生地的采样时刻早于出生/);
});
