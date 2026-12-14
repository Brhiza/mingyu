import assert from 'node:assert/strict';
import test from 'node:test';
import { methodExamples } from '../../scripts/method-examples.mjs';
import { calculate, reprompt } from '../../src/core';
import { packRepromptToken } from '../../src/core/compact';
import { magneticPositionScore } from '../../src/systems/number-energy/weights';
import type { AstrolabeSynastryData } from '../../src/systems/astrolabe-synastry';

const now = { question: '本盘证据是什么？', currentTime: '2026-06-15T04:00:00Z' };

test('位置加权独立枚举 1 到 8 组性质和三种尾位，以分数交叉相乘处理恰好半分', async () => {
  const natures = ['助益', '守成', '考验'] as const;
  for (let n = 1; n <= 8; n++) {
    for (let seq = 0; seq < 3 ** n; seq++) {
      const parts = Array.from({ length: n }, (_, i) => Math.floor(seq / 3 ** i) % 3);
      const pairs = parts.map(i => ({ nature: natures[i] }));
      for (const tail of [undefined, 0, 5] as const) {
        // 权重单位 1/4，星性按 50 倍取 +50、+10、-60，移项后整除。
        const weights = parts.map((_, i) => i === n - 1 && tail !== undefined ? (tail ? 12 : 5)
          : i >= n - 2 ? 10 : i < Math.floor(n / 2) ? 4 : 6);
        const total = weights.reduce<number>((a, b) => a + b, 0);
        const sum = weights.reduce<number>((acc, w, i) => acc + w * [100, 60, -10][parts[i]], 0);
        const exact = Math.max(0, Math.floor((2 * sum + total) / (2 * total)));
        assert.equal(magneticPositionScore(pairs, tail), exact);
      }
    }
  }
  const result = await calculate('number-energy', { ...now, value: '13122125' });
  assert.equal(result.data.magneticChain.positionWeightedScore, 23);
  const repromptToken = await packRepromptToken(result);
  const switched = await reprompt({ ...now, repromptToken, prompt: { schools: ['numerology-80', 'bagua-pairs'] } });
  for (const text of [result.prompt.text, switched.prompt.text]) assert.match(text, /位置加权净分 23\/100/);
  result.data.magneticChain.positionWeightedScore = 22;
  await assert.rejects(reprompt({ ...now, method: 'number-energy', result }), /不一致/);
});

function scoreByDimension(data: AstrolabeSynastryData) {
  const personal = ['sun', 'moon', 'mercury', 'venus', 'mars', 'asc', 'desc', 'mc', 'ic'];
  const bonus = data.receptions.filter(r => r.type === 'mutual')
    .reduce((sum, r) => sum + (r.mutualType === 'domicile' ? 4 : 2.5), 0);
  function dimension(ids: string[]) {
    const net = data.aspects.reduce((sum, row) => {
      const pair = [row.person1Point, row.person2Point];
      if (!pair.some(id => ids.includes(id))) return sum;
      const weight = pair.every(id => personal.includes(id)) ? 5 : 2.5;
      const amplitude = 1 - 3 * Math.abs(row.angle - row.actualAngle) / (5 * row.allowedOrb);
      return sum + ([90, 180].includes(row.angle) ? -0.85 : 1) * amplitude * weight;
    }, 0);
    return Math.min(98, Math.max(25, Math.round(60 + bonus + net)));
  }
  const emotion = dimension(['moon', 'venus']);
  const communication = dimension(['mercury', 'asc', 'mc']);
  const stability = dimension(['saturn', 'sun', 'jupiter', 'juno']);
  return { emotion, communication, stability, overall: Math.round((emotion + communication + stability) / 3) };
}

test('交点轴与四轴两个对端同样命中时，互换双方不改变取点和评分，裁剪不计入分母', async () => {
  const method = 'astrolabe-synastry', base = methodExamples[method];
  for (const [day, month, minute, axis, comm, overall] of [
    [14, 2, 13, 'asc', 86, 92], [17, 5, 28, 'mc', 76, 80], [22, 10, 33, 'asc', 88, 81],
  ] as const) {
    const a = { ...base.person1, day }, b = { ...base.person2, minute, month };
    const run = (swap: boolean, maxAspects: number) => calculate(method, {
      ...now, person1: swap ? b : a, person2: swap ? a : b, options: { maxAspects },
    });
    const forward = (await run(false, 200)).data, inverse = (await run(true, 200)).data;
    assert.equal(forward.counts.omittedAspects, 0);
    const rows = (data: AstrolabeSynastryData, reverse: boolean) => data.aspects.map(({ person1Point: x, person2Point: y, type }) =>
      (reverse ? y + '/' + x : x + '/' + y) + '/' + type).sort();
    assert.deepEqual(rows(inverse, true), rows(forward, false));
    assert.ok(rows(forward, false).includes('south_node/' + axis + '/trine'));
    assert.deepEqual(inverse.scores, forward.scores);
    assert.deepEqual(forward.scores, scoreByDimension(forward));
    assert.equal(forward.scores.communication, comm);
    assert.equal(forward.scores.overall, overall);
    const small = await run(false, 1);
    assert.equal(small.data.aspects.length, 1);
    assert.deepEqual(small.data.scores, forward.scores);
    assert.ok(small.prompt.text.includes('沟通默契 ' + comm));
    assert.match(small.prompt.text, /同等命中优先保留上升、天顶、北交点/);
    const follow = await reprompt({ ...now, repromptToken: await packRepromptToken(small), prompt: { schools: ['modern'] } });
    assert.ok(follow.prompt.text.includes('综合 ' + overall + '/100'));
  }
});

test('宿曜参考日跳过或重历正午时，补选恒星派保留历表和所有可用瞬时，取消后无残留', async () => {
  const method = 'suyao';
  for (const [timeZoneId, year, month, day] of [
    ['Africa/Khartoum', 2000, 1, 15], ['Pacific/Kwajalein', 1969, 9, 30],
  ] as const) {
    const input = { ...now, person1: { year: 1966, month: 1, day: 2, hour: 13, timeZoneId },
      targetDate: { year, month, day } };
    const result = await calculate(method, { ...input, prompt: { schools: ['lunar'] } });
    const repromptToken = await packRepromptToken(result);
    const prompt = { schools: ['sidereal', 'lunar'] };
    const direct = await calculate(method, { ...input, prompt });
    for (const source of [{ method, result }, { repromptToken }]) {
      const { text } = (await reprompt({ ...now, ...source, prompt })).prompt;
      assert.equal(text, direct.prompt.text);
      if (year === 2000) {
        assert.match(text, /无当地民用正午，不以历表代替；参考日真宿分段（出生地当地整秒）：00:00:00UTC\+2起娄宿·亲 → 16:03:24UTC\+3起胃宿·命/);
        assert.doesNotMatch(text, /同源流日对照：真宿流日/);
      } else {
        assert.match(text, /正午重复（UTC\+11）[^\n]*真宿流日\(昴宿\)衰/);
        assert.match(text, /正午重复（UTC-12）[^\n]*真宿流日\(毕宿\)安/);
        assert.match(text, /按二十七宿环的最短距离计差（本例相差 5 宿）/);
        assert.doesNotMatch(text, /实际可差 1–4 宿（本例相差 5 宿）/);
      }
      const cleared = await reprompt({ ...now, ...source, prompt: { schools: [] } });
      assert.doesNotMatch(cleared.prompt.text, /解读次序：|正午重复|缺恒星真宿流日证据/);
    }
  }
});

test('宿曜黄经四舍五入不能改变星宿或足，秒界两侧与同源印占分宿一致', async () => {
  for (const iso of ['2024-01-03T09:16:12Z', '2024-01-03T22:42:54Z', '2024-01-05T01:16:17Z']) {
    const positions = [];
    for (const ms of [0, 1000]) {
      const at = new Date(Date.parse(iso) + ms);
      const person1 = { year: 2024, month: 1, day: at.getUTCDate(), hour: at.getUTCHours(),
        minute: at.getUTCMinutes(), second: at.getUTCSeconds(), timezone: 0 };
      const birth = { ...person1, latitude: 0, longitude: 0 };
      const moon = (await calculate('vedic', { ...now, birth })).data.grahas.moon;
      const result = await calculate('suyao', { ...now, person1 });
      const star = result.data.person1.siderealMansion;
      const index = Math.floor(star.moonSiderealLon * 108 / 360);
      assert.equal(star.nakshatraIndex * 4 + star.pada - 1, index);
      assert.equal(star.pada, moon.nakshatra.pada);
      assert.equal(star.fullName, moon.nakshatra.suyaoZh);
      const printed = /黄经 ([\d.]+)° · Pada (\d)/u.exec(result.prompt.text)!;
      assert.equal(Math.floor(Number(printed[1]) * 108 / 360), index);
      assert.equal(Number(printed[2]), star.pada);
      positions.push(index);
    }
    assert.equal(positions[1], positions[0] + 1);
  }
});
