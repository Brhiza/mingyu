import assert from 'node:assert/strict';
import test from 'node:test';
import { methodExamples } from '../../scripts/method-examples.mjs';
import { calculate, reprompt } from '../../src/core';
import { packRepromptToken } from '../../src/core/compact';
import { formatSlowIngresses } from '../../src/systems/qizheng/annual-ingress';
import { qizhengSolarState } from '../../src/systems/qizheng/chart-geometry';
import { QIZHENG_SOLAR_ORBS } from '../../src/systems/qizheng/solar-state';
import { positionsAt, sampleLongitudes } from '../../src/systems/qizheng/positions';
import { isSlowAnnualStar, slowSampleAt } from '../../src/systems/qizheng/transit-evidence';

const ref = '2026-01-31T00:00:00Z';
const flow = { kind: 'instant', at: ref } as const;
const sample = { ...methodExamples.qizheng, currentTime: ref };
const question = '合作条件如何？';

test('五星日距与速度临界先取原值，跨 0° 按星区分焦伤 3° 与伏日距度', () => {
  for (const [key, { burn, hidden }] of Object.entries(QIZHENG_SOLAR_ORBS)) {
    const sunLon = 358;
    const cases: Array<[number, '伏日焦伤' | '伏日' | '显明']> = [
      [burn - 2, '伏日焦伤'],
      [burn - 2 + 0.00001, '伏日'],
      [hidden - 2, '伏日'],
      [hidden - 2 + 0.00001, '显明'],
    ];
    for (const [longitude, state] of cases) {
      const actual = qizhengSolarState(key, longitude, sunLon);
      assert.equal(actual.solarState, state, `${key} lon=${longitude}`);
      assert.ok(Math.abs(actual.sunSeparationDeg! - longitude - 2) < 1e-8);
    }
  }
  for (const [minute, state] of [[20, '迟'], [25, '留']] as const) {
    const t = Date.UTC(2026, 6, 25, 20, minute);
    const lon = (ms: number) => sampleLongitudes(ms, ['镇星(土)'])[0].longitude;
    const speed = (lon(t + 432_000) - lon(t - 432_000)) * 100;
    assert.equal(Number(speed.toFixed(4)), .0017);
    assert.equal(speed > .0335 * .05 ? '迟' : '留', state);
    const saturn = positionsAt(t).find(p => p.name === '镇星(土)');
    assert.ok(saturn && 'motionState' in saturn);
    assert.equal(saturn.motionState, state);
  }
});

test('真交点跨宫后四日内折返再过宫，计都始终对宫，有无周期事件共用同一日期', async () => {
  const withEvents = async (nodeModel: 'true' | 'mean', periodEvents: boolean) => {
    const r = await calculate('qizheng', { ...sample, flow: { kind: 'year', year: 2007 }, options: { nodeModel }, periodEvents });
    const rendered = formatSlowIngresses(r.data, r.data.flowing);
    assert.ok(r.prompt.text.includes(rendered));
    return rendered;
  };
  for (const model of ['true', 'mean'] as const) {
    const annual = await withEvents(model, false);
    assert.equal(annual, await withEvents(model, true));
    if (model === 'mean') continue;
    for (const [day, rahu, ketu] of [[15, '亥→子', '巳→午'], [16, '子→亥', '午→巳'], [18, '亥→子', '巳→午']]) {
      const time = '北京时间 2007-12-' + day + ' ' + (day === 15 ? '05:43:33' : day === 16 ? '17:12:47' : '12:43:40');
      assert.ok(annual.includes(time + ' 罗睺(火余)' + rahu));
      assert.ok(annual.includes(time + ' 计都(土余)' + ketu));
    }
    assert.equal(annual.split('罗睺(火余)').length - 1, 3);
  }
});

test('立春前参考日归乙巳，六慢星与当日单盘逐项相同，使用原始吊照另列正负岁差', async () => {
  const at = await calculate('qizheng', { ...sample, flow });
  for (const year of [2025, 2026]) {
    const r = await calculate('qizheng', { ...sample, flow: { kind: 'year', year } });
    assert.equal(r.prompt.text.includes('参考日实时慢星'), year === 2025);
    const slow = slowSampleAt(r.data, Date.parse(ref));
    const names = new Set(slow.stars.map(s => '流曜' + s.name));
    assert.equal(names.size, 6);
    assert.deepEqual(slow.stars, at.data.flowing!.stars.filter(s => isSlowAnnualStar(s.name)));
    assert.deepEqual(slow.transits, at.data.flowing!.transits.filter(t => names.has(t.star1)));
  }
  for (const [year, delta] of [[1905, '+1.686'], [1990, '+0.499'], [2195, '-2.366']] as const) {
    const r = await calculate('qizheng', { ...sample, birth: { ...sample.birth, year }, flow });
    assert.ok(r.prompt.text.includes('流年太岁十干化曜（乙巳年·乙干）'));
    assert.ok(r.prompt.text.includes('Δψ=' + delta + '°（P03 总岁差标量近似'));
    for (const transit of r.data.flowing!.transits) {
      const a = r.data.flowing!.stars.find(s => '流曜' + s.name === transit.star1)!;
      const b = r.data.stars.find(s => '本命' + s.name === transit.star2)!;
      const separation = Math.abs(a.longitude - b.longitude);
      assert.ok(Math.abs(Math.min(separation, 360 - separation) - transit.actualAngle) <= .000051);
    }
  }
});

test('同一流曜参考时刻，命录、单盘与区间逐秒一致，追问保留差异并拒绝篡改指纹', async () => {
  const single = await calculate('qizheng', { ...sample, flow, gender: 'female' });
  const record = await calculate('minglu', { ...methodExamples.minglu, include: { qizheng: true }, currentTime: ref, referenceTime: ref, prompt: { detailMode: 'full' } });
  assert.deepEqual(record.data.qizheng!.flowing, single.data.flowing);
  const source = methodExamples['qizheng-range'];
  const input = { ...source, question, flow, currentTime: ref, prompt: { schools: ['guolao', 'qintang'] } };
  const range = await calculate('qizheng-range', input);
  assert.equal(range.data.branches.length, 2);
  for (const b of range.data.branches) {
    const exact = await calculate('qizheng', { ...sample, flow, birth: { ...source.birth, second: 48 + b.startIndex } });
    assert.deepEqual(b.first.flowing, exact.data.flowing);
  }
  const repromptToken = await packRepromptToken(range);
  const renewed = await reprompt({ method: 'qizheng-range', repromptToken, question, currentTime: ref });
  assert.equal(renewed.prompt.text, range.prompt.text);
  const forged = structuredClone(range);
  forged.data.branches[0].fingerprint += '0';
  await assert.rejects(reprompt({ method: 'qizheng-range', result: forged, question, currentTime: ref }));
});
