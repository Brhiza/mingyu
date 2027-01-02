import assert from 'node:assert/strict';
import { test } from 'node:test';
import { calculate, reprompt } from '../../src/core';
import { packRepromptToken } from '../../src/core/compact';
import { formatSkyInstant } from '../../src/systems/shared/sky-clock';
import { loadBrowserStyles, renderBoard } from '../web/render-board';

const currentTime = '2026-06-14T04:00:00Z', question = '检查双人盘面和参考时刻';
const newYork = { year: 2024, month: 11, day: 3, hour: 1, minute: 30, second: 0,
  latitude: 40, longitude: -74, timeZoneId: 'America/New_York', timezone: -5 };
const yakutsk = { year: 2016, month: 6, day: 24, hour: 9, minute: 0, second: 0,
  latitude: 59.91, longitude: 133.5, timeZoneId: 'Asia/Yakutsk', timezone: 9 };

test('纽约回拨一小时、豪勋爵岛回拨半小时按实际偏移区分，同日非歧义时段保留旧格式', () => {
  for (const [timeZoneId, a, b, expected, first, last] of [
    ['America/New_York', '2024-11-03T05:30:00Z', '2024-11-03T06:30:00Z', '2024-11-03 01:30:00', '-04:00', '-05:00'],
    ['Australia/Lord_Howe', '2024-04-06T14:45:00Z', '2024-04-06T15:15:00Z', '2024-04-07 01:45:00', '+11:00', '+10:30'],
  ]) {
    assert.equal(formatSkyInstant(a, { timeZoneId }), expected + '（' + timeZoneId + '） UTC' + first);
    assert.equal(formatSkyInstant(b, { timeZoneId }), expected + '（' + timeZoneId + '） UTC' + last);
  }
  assert.equal(formatSkyInstant('2024-11-03T07:01:00Z', newYork), '2024-11-03 02:01:00（America/New_York）');
});

for (const method of ['astrolabe-range', 'qizheng-range'] as const) {
  test(method + ' 同一偏移的回拨区间也完整标识。阿皮亚跳过整日后分页仍连续逐秒', async () => {
    const folded = await calculate(method, { question, currentTime, birth: newYork,
      range: { start: '2024-11-03T06:30:00Z', end: '2024-11-03T06:30:02Z' } });
    assert.match(folded.prompt.text, /01:30:00（America\/New_York） UTC-05:00 至 .*01:30:02（America\/New_York） UTC-05:00/);
    assert.equal(folded.data.branches[0].first.basis.utcDateTime, '2024-11-03T06:30:00.000Z');
    const birth = { year: 2011, month: 12, day: 29, hour: 23, minute: 59, second: 58,
      latitude: -13.833, longitude: -171.75, timeZoneId: 'Pacific/Apia', timezone: -10 };
    const start = '2011-12-30T09:59:58Z', end = '2011-12-30T10:00:02Z';
    for (const cursor of [0, 2]) {
      const result = await calculate(method, { question, currentTime, birth, range: { start, end, cursor, pageSize: 2 } });
      const { branches, range } = result.data;
      assert.equal(range.nextCursor, cursor ? null : 2);
      assert.equal(branches[0].first.basis.utcDateTime, new Date(Date.parse(start) + cursor * 1000).toISOString());
      assert.equal(branches.at(-1)!.last.basis.utcDateTime, new Date(Date.parse(start) + (cursor + 1) * 1000).toISOString());
      const token = await packRepromptToken(result);
      const follow = await reprompt({ repromptToken: token, currentTime, question: '逐秒窗口' });
      for (const text of [result.prompt.text, follow.prompt.text]) {
        assert.match(text, /2011-12-29 23:59:58（Pacific\/Apia） UTC-10:00 至 2011-12-31 00:00:02（Pacific\/Apia） UTC\+14:00（不含终点），共 4 秒/);
        assert.match(text, /本页不能代表完整区间/);
      }
    }
  });
}

// NOAA General Solar Position Calculations。2016 年 6 月 15 日，闰年第 167 日。
// 独立近似只判定日出先后，两个经度各保留 5 分钟以上余量。
function noaaRiseMinutes(longitude: number) {
  const { sin, cos, tan, acos, PI } = Math;
  const g = 2 * PI / 366 * 166, rad = PI / 180, lat = 59.91 * rad;
  const eq = 229.18 * (0.000075 + 0.001868 * cos(g) - 0.032077 * sin(g) - 0.014615 * cos(2*g) - 0.040849 * sin(2*g));
  const dec = 0.006918 - 0.399912 * cos(g) + 0.070257 * sin(g) - 0.006758 * cos(2*g)
    + 0.000907 * sin(2*g) - 0.002697 * cos(3*g) + 0.00148 * sin(3*g);
  const angle = acos(cos(90.833 * rad) / cos(lat) / cos(dec) - tan(lat) * tan(dec)) / rad;
  return 720 - 4 * (longitude + angle) - eq;
}

test('印占节入在凌晨三点前仍可能已日出。两地同刻换日不同，首日计分独立，缺日出弧须披露', async t => {
  loadBrowserStyles(t);
  const { VedicBoard } = await import('../../src/app/components/boards/astro/VedicBoard');
  for (const longitude of [133.5, 129]) {
    const method = 'vedic';
    const result = await calculate(method, { question, currentTime, birth: { ...yakutsk, longitude },
      birth2: newYork, prompt: { schools: ['timing', 'kp'] } });
    const { lords, sankrantiLords: ingress } = result.data.shadbala;
    assert.ok(ingress && !ingress.fallback);
    const minute = (ingress.masaIngressJd - 2440587.5) * 1440 - Date.UTC(2016, 5, 15) / 60_000;
    assert.ok(minute > -371 && minute < -369);
    const afterRise = minute - noaaRiseMinutes(longitude);
    assert.ok(Math.abs(afterRise) > 5);
    assert.equal(ingress.masa, afterRise > 0 ? 'mercury' : 'mars');
    assert.equal(lords.masa, ingress.masa);
    assert.equal(lords.varsha, 'mercury');
    assert.equal(ingress.varsha, 'mercury');
    const expectedMasaZh = afterRise > 0 ? '水星' : '火星';
    assert.ok(result.prompt.text.includes(`六力采用恒星太阳入座（Sankranti）：月主${expectedMasaZh}、年主水星`));
    assert.ok(result.prompt.text.includes(`月主${expectedMasaZh}（2016-06-15 02:50`));
    const board = await renderBoard(VedicBoard, { method, result, data: result.data });
    for (const text of [result.prompt.text, board]) assert.match(text, /乙方出生.*2024-11-03 01:30:00（America\/New_York） UTC-05:00/);
  }
  const polar = await calculate('vedic', { question, currentTime, birth: { ...yakutsk, latitude: 70 } });
  assert.deepEqual(polar.data.shadbala.sankrantiLords?.fallback, ['masa']);
  assert.match(polar.prompt.text, /月主火星（[^。]+缺日出弧，按当地钟表06:00近似/);
});

test('跨日界线的时空盘与双马盘保留分秒、球面中点、三种计数和双地日期，取消流派后不沿用旧派', async t => {
  loadBrowserStyles(t);
  const { AstrolabeSynastryBoard } = await import('../../src/app/components/boards/astro/AstrolabeSynastryBoard');
  const method = 'astrolabe-synastry';
  const person1 = { year: 2024, month: 2, day: 29, hour: 5, minute: 0, second: 0, latitude: 0, longitude: 179, timezone: 12 };
  const person2 = { ...person1, month: 3, day: 1, second: 1, longitude: -179, timezone: -12 };
  const result = await calculate(method, { question, currentTime, person1, person2, referenceTime: '2024-11-03T06:30:00Z',
    prompt: { schools: ['modern', 'timing'] } });
  const { davison, marks } = result.data;
  assert.ok(davison && marks);
  const a = Date.parse('2024-02-28T17:00:00Z'), b = Date.parse('2024-03-01T17:00:01Z');
  for (const [chart, expected, longitude, total] of [
    [davison, (a + b) / 2, -180, 16],
    [marks.person1ToPerson2, (3*a + b) / 4, 179.5, 11],
    [marks.person2ToPerson1, (a + 3*b) / 4, -179.5, 17],
  ] as const) {
    assert.equal(chart.utcDateTime, new Date(expected).toISOString());
    assert.equal(chart.coordinates.longitude, longitude);
    const stamp = new Date(expected + 8 * 3600_000).toISOString().slice(0, -1).replace('T', ' ');
    assert.ok(result.prompt.text.includes('时空点：北京时间 ' + stamp));
    const hits = chart.points.flatMap((x, i) => chart.points.slice(i + 1).filter(y => {
      if ([x, y].every(p => ['uranus', 'neptune', 'pluto'].includes(p.id))) return false;
      const d = Math.abs(x.longitude - y.longitude), gap = Math.min(d, 360 - d);
      return [[0, 8], [60, 4], [90, 6], [120, 6], [180, 8]].some(([angle, orb]) => Math.abs(gap - angle) <= orb);
    }));
    assert.equal(hits.length, total);
    assert.equal(chart.tightAspects.length, Math.min(15, total));
    assert.ok(result.prompt.text.includes('全量' + total + '条，返回' + Math.min(15, total) + '条，本段列8条'));
  }
  const board = await renderBoard(AstrolabeSynastryBoard, { method, result, data: result.data });
  const dualTime = /第一人出生地 2024-11-03 18:30:00（UTC\+12:00）；同一瞬时在第二人出生地 2024-11-02 18:30:00（UTC-12:00）/;
  assert.match(result.prompt.text, dualTime);
  assert.match(board.replace(/命主一/g, '第一人').replace(/命主二/g, '第二人'), dualTime);
  const repromptToken = await packRepromptToken(result);
  for (const schools of [['timing', 'modern'], []]) {
    const query = { question: '追问双人参考日期', currentTime, prompt: { schools } };
    const full = await reprompt({ ...query, method, result });
    const compact = await reprompt({ ...query, repromptToken });
    assert.equal(full.prompt.text, compact.prompt.text);
    assert.match(full.prompt.text, dualTime);
    assert.match(full.prompt.text, /时空点：北京时间 2024-03-01 01:00:00\.500/);
    if (schools.length) assert.match(full.prompt.text, /解读次序：「双人推运时机法」.*「现代关系占星」/);
    else assert.doesNotMatch(full.prompt.text, /双人推运时机法·本盘核验|现代关系占星·本盘核验|解读次序：/);
  }
});

test('2024-01-20 时空盘冥王星在摩羯末度，不得舍成摩羯30°', async () => {
  const common = { year: 2024, month: 1, hour: 10, minute: 0, second: 0, latitude: 0 };
  const result = await calculate('astrolabe-synastry', { question, currentTime,
    person1: { ...common, day: 20, longitude: 179, timezone: 12 },
    person2: { ...common, day: 21, longitude: -179, timezone: -12 },
  });
  const pluto = result.data.davison?.points.find(p => p.id === 'pluto');
  assert.ok(pluto && pluto.longitude > 299.995 && pluto.longitude < 300);
  assert.equal(pluto.sign, '摩羯');
  assert.equal(Number(pluto.degreeInSign.toFixed(3)), 29.996);
  assert.ok(pluto.degreeInSign > 29.996 && pluto.degreeInSign < 29.9965);
  assert.match(result.prompt.text, /冥王星摩羯29\.996°/);
});

test('出生盘和问事盘同名时刻的早晚两次，完整与紧凑追问均可区别', async () => {
  const { timeZoneId, latitude, longitude } = newYork;
  for (const method of ['astrolabe', 'qizheng', 'human-design', 'vedic', 'horary'] as const) {
    for (const timezone of [-4, -5]) {
      const expected = '2024-11-03 01:30:00（America/New_York） UTC-0' + -timezone + ':00';
      const divinationTime = timezone === -4 ? '2024-11-03T05:30:00Z' : '2024-11-03T06:30:00Z';
      const input = method === 'horary'
        ? { divinationTime, horary: { latitude, longitude, timeZoneId, quesitedHouse: 7 } }
        : { birth: { ...newYork, timezone } };
      const result = await calculate(method, { question, currentTime, ...input });
      assert.ok(result.prompt.text.includes(expected), method + ' ' + expected);
      const repromptToken = await packRepromptToken(result);
      const full = await reprompt({ method, result, question: '核实冬令时', currentTime });
      const compact = await reprompt({ repromptToken, question: '核实冬令时', currentTime });
      assert.ok(full.prompt.text.includes(expected), method);
      assert.equal(full.prompt.text, compact.prompt.text);
    }
  }
});
