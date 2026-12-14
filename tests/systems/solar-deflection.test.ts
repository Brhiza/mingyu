import assert from 'node:assert/strict';
import { forecastClockNote } from '../../src/systems/astronomy/clock-coverage';
import test from 'node:test';
import { Engine, jdTT } from 'caelus';
import { embeddedData } from 'caelus/data-embedded';
import { calculate, reprompt } from '../../src/core';
import { nominalSunRadius, solarDeflectedRay } from '../../src/systems/astrology/solar-deflection';
import { embeddedEphemeris as engine, solarDiskNotices } from '../../src/systems/astrology/ephemeris';
import { signedDegreesDifference } from '../../src/systems/astronomy/circle-math';
import fixture from '../fixtures/solar-deflection.json';
import { loadBrowserStyles, renderBoard } from '../web/render-board';

test('日缘偏折区分有限距离、背景恒星和前景凌日，掩内延拓在中心及两侧连续', () => {
  const limb = Math.asin(nominalSunRadius);
  const bend = (d: number, theta: number, distant = false) => {
    const [x, y] = solarDeflectedRay([-d*Math.cos(theta), d*Math.sin(theta), 0], [1,0,0], undefined, distant);
    return (Math.atan2(y, -x) - theta) * 180/Math.PI * 3600;
  };
  assert.ok(Math.abs(bend(2, limb, true) - 1.75) < 0.003);
  assert.ok(Math.abs(bend(2, limb) - 0.876) < 0.001);
  assert.ok(Math.abs(bend(0.6, limb)) < 0.0001);
  for (const d of [0.6, 2, 20]) {
    assert.equal(bend(d, 0), 0);
    for (const theta of [-limb, 0, limb]) {
      const left = bend(d, theta - 1e-8), right = bend(d, theta + 1e-8);
      assert.ok(Math.abs(right - left) < 0.00003);
      assert.ok(Math.abs(right + left - 2*bend(d,theta)) < 1e-8);
    }
  }
});

test('DE440s 与 Skyfield：同 TT 分离光行差和引力偏折，逐星复核掠日黄经纬、速度与日面投影', () => {
  const raw = new Engine(embeddedData);
  const counts = { foreground: 0, occulted: 0, outside: 0 };
  for (const [body, samples] of Object.entries(fixture.rows)) {
    for (const [tt, impact, front, lon0, lat0, lon, lat, , , v] of samples) {
      let jd = tt;
      for (let i=0; i<3; i++) jd += tt - jdTT(jd,engine.data);
      const a = engine.position(body, jd);
      const [x,y] = raw.ecliptic(body,tt).map(rad => rad * 180/Math.PI);
      const message = solarDiskNotices(jd,[body]).join('');
      const tag = body + ' at TT ' + tt;
      assert.ok(Number.isFinite(a.speed), tag);
      assert.equal(a.retrograde, !!front, tag);
      if (impact < 1 && !front) {
        // Skyfield 的点质量模型没有不透明盘，掩内仅验证延拓有界且无伪停逆。
        assert.ok(Math.abs(signedDegreesDifference(a.lon,x)*3600) < 2.5, tag);
        assert.ok(Math.abs(a.lat-y)*3600 < 2.5, tag);
        assert.match(message,/位于太阳背后.*不代表可见或实测/u);
        counts.occulted++;
        continue;
      }
      const tolerance = front ? 1e-7 : 0.004;
      assert.ok(Math.abs(signedDegreesDifference(a.lon-x, lon-lon0)*3600) < tolerance, tag);
      assert.ok(Math.abs((a.lat-y-lat+lat0)*3600) < tolerance, tag);
      assert.ok(Math.abs(signedDegreesDifference(a.lon,lon)*3600) < 2.6, tag);
      assert.ok(Math.abs((a.lat-lat)*3600) < 0.41, tag);
      assert.ok(Math.abs((a.speed-v)*3600) < 0.1, tag);
      if (front) {
        assert.match(message,/位于太阳前方，非太阳遮掩/u);
        counts.foreground++;
      } else {
        assert.equal(message, '');
        counts.outside++;
      }
    }
  }
  assert.deepEqual(counts, { foreground: 2, occulted: 8, outside: 16 });
});

test('跨日缘前后一秒拆分范围，不能把上一支的日面状态带进下一支', async () => {
  for (const [start,insideFirst] of [
    ['2016-05-09T11:13:58Z',false], ['2016-05-09T18:40:41Z',true],
    ['2024-06-03T17:52:51Z',false], ['2024-06-05T14:42:14Z',true],
  ] as const) {
    const d=new Date(start);
    const birth={year:d.getUTCFullYear(),month:d.getUTCMonth()+1,day:d.getUTCDate(),
      hour:d.getUTCHours(),minute:d.getUTCMinutes(),second:d.getUTCSeconds(),latitude:51.5,longitude:0,timezone:0};
    const result=await calculate('astrolabe-range',{birth,question:'主要分歧',range:{start,end:new Date(+d+2000).toISOString()}});
    const states=result.data.branches.map(b=>Boolean(b.first.basis.solarProjection?.length));
    assert.deepEqual(states,[insideFirst,!insideFirst]);
    assert.match(result.prompt.text,/地心投影在日面内/u);
    assert.equal(result.prompt.text.includes('日面投影状态已变'),insideFirst);
  }
});

test('日面内前景凌日与背景遮掩经本命、合盘、卜卦、人类图五档复盘传递，不能混用', async t => {
  loadBrowserStyles(t);
  const boards = {
    astrolabe: (await import('../../src/app/components/boards/astro/AstrolabeBoard')).AstrolabeBoard,
    'astrolabe-synastry': (await import('../../src/app/components/boards/astro/AstrolabeSynastryBoard')).AstrolabeSynastryBoard,
    'human-design': (await import('../../src/app/components/boards/astro/HumanDesignBoard')).HumanDesignBoard,
    horary: (await import('../../src/app/components/boards/astro/HoraryBoard')).HoraryBoard,
  };
  for (const [utc, expected, excluded] of [
    ['2016-05-09T15:00:00Z', /水星地心投影在日面内，位于太阳前方/u, /水星地心投影在日面内，位于太阳背后/u],
    ['2024-06-04T18:00:00Z', /金星地心投影在日面内，位于太阳背后.*不代表可见或实测/u, /金星地心投影在日面内，位于太阳前方/u],
  ] as const) {
    const t = new Date(utc);
    const location = { latitude:51.5, longitude:0, timezone:0 };
    const birth = { year:t.getUTCFullYear(), month:t.getUTCMonth()+1, day:t.getUTCDate(), hour:t.getUTCHours(), minute:0, second:0, ...location };
    for (const [method, input] of [
      ['astrolabe', {birth}], ['astrolabe-synastry', { person1:birth, person2:{...birth,year:1988} }],
      ['human-design', {birth}], ['horary', {horary:location,currentTime:utc}],
    ] as const) {
      const question = '本月合作进展';
      const result = await calculate(method, { question, currentTime:'2026-04-04T12:00:00Z', ...input });
      assert.match(JSON.stringify(result.data), expected, method);
      const board = await renderBoard(boards[method], {method, data:result.data, result});
      assert.match(board, expected, method);
      assert.ok(board.includes(forecastClockNote), method + '时标');
      assert.doesNotMatch(board, excluded);
      for (const promptProfile of ['standard','agent','user','audit','ultra-compact'] as const) {
        const {prompt} = await reprompt({ method, result:JSON.parse(JSON.stringify(result)), question }, { promptProfile });
        assert.match(prompt.text, expected, method + promptProfile);
        assert.doesNotMatch(prompt.text, excluded);
        assert.equal(prompt.text.split(forecastClockNote).length, 2, method + promptProfile + '时标仅一次');
      }
    }
  }
});
