import assert from 'node:assert/strict';
import test from 'node:test';
import { embeddedData } from 'caelus/data-embedded';
import { calculateAstrolabeIndependentData } from '../../src/systems/astrolabe';
import { engineWithAsteroids } from '../../src/systems/astrolabe/asteroid-engine';
import { createAstrolabePeriodCache, scanAstrolabePeriod } from '../../src/systems/astrolabe-period';
import { type PeriodCell, splitRelativeCrossings } from '../../src/systems/astrolabe/period-crossing';
import { embeddedEphemeris, EmbeddedEphemeris, getEmbeddedEphemerisEpoch } from '../../src/systems/astrology/ephemeris';
import { scanReference } from './astrolabe-period-reference';
import { bracketedAngleSecond } from '../../src/systems/astrolabe/angle-brackets';

test('相对经度窄双根与相切时要么保留全部候选，要么明确退回整格速度求根', () => {
  const day = 86_400_000;
  let split = 0, retry = 0;
  for (const width of [0, 2, 200, 1_200, 60_000, 600_000, 3_600_000]) {
    for (const center of [7_123_455, 10_800_000, 11_293_145]) {
      for (const sign of [-1, 1]) {
        const acceleration = 0.275;
        const angle = (t: number) => sign * (acceleration / 2) * (((t - center) / day) ** 2 - (width / day) ** 2);
        const cells: PeriodCell[] = [];
        const end = day / 4;
        const ok = splitRelativeCrossings(cells, angle, acceleration, [0], 0, end, angle(0), angle(end));
        if (!ok) {
          retry++;
          assert.deepEqual(cells, [], '退回未裁剪路径前不能遗留半格结果');
          continue;
        }
        split++;
        const roots = new Set([center - width, center + width]);
        for (const root of roots) assert.ok(cells.some(c => c.left <= root && c.right >= root), String(root));
      }
    }
  }
  assert.ok(split > 0 && retry > 0);
});

test('内置真交点速度与同刻星历一致，外部采样严格使用其双侧黄经', () => {
  const samples = createAstrolabePeriodCache();
  const calls: number[] = [];
  const fake = createAstrolabePeriodCache((id, jd) => {
    assert.equal(id, 'true_node');
    calls.push(jd);
    return ((jd - 2451545) * 0.013) % 360;
  });
  for (const date of ['1906-08-04T23:01:24Z','2010-04-06T08:12:00Z','2059-08-16T07:32:22Z','2063-08-29T09:24:08Z']) {
    const t = Date.parse(date), jd = t / 86400000 + 2440587.5;
    const speed = samples.speed('true_node', t);
    assert.equal(speed, embeddedEphemeris.position('true_node', jd).speed);
    const position = (dt: number) => embeddedEphemeris.longitude('true_node',jd+dt);
    const delta = (dt: number) => (position(dt)-position(-dt)+540)%360-180;
    // ±15、30 分钟五点式，独立于生产的解析导数和 ±60 秒复核。
    const h = 1/96;
    assert.ok(Math.abs(speed - (8*delta(h)-delta(2*h))/(12*h)) < 1e-6);
    assert.ok(Math.abs(fake.speed('true_node',t)-0.013)<1e-7);
    assert.deepEqual(calls.splice(0).sort(),[jd-1/1440,jd+1/1440]);
  }
});

test('近停驻不受附加小行星影响，冷暖扫描均计入六阶差分实测点', async () => {
  const extended = await engineWithAsteroids();
  const samples = createAstrolabePeriodCache();
  const t = Date.parse('1998-03-11T04:55:50.500Z');
  const jd = t/86400000+2440587.5;
  const v = (embeddedEphemeris.longitude('pluto',jd+1/1440)-embeddedEphemeris.longitude('pluto',jd-1/1440))*720;
  const position = embeddedEphemeris.position('pluto',jd);
  assert.ok(v<0 && position.speed<0 && position.retrograde);
  // 新的历史时标把停驻移到第 54 毫秒左右；旧半秒样本保留，另看近根的第 120 毫秒。
  const near = Date.parse('1998-03-11T04:55:50.120Z')/86400000+2440587.5;
  assert.ok(embeddedEphemeris.longitude('pluto',near+1/1440)>embeddedEphemeris.longitude('pluto',near-1/1440));
  assert.ok(embeddedEphemeris.position('pluto',near).speed<0);
  assert.deepEqual(extended.position('pluto',near), embeddedEphemeris.position('pluto',near));
  for (const body of ['pluto','true_node','mercury']) {
    assert.deepEqual(extended.position(body,jd),embeddedEphemeris.position(body,jd));
  }
  for (let call=0; call<2; call++) {
    const extra:number[]=[];
    assert.equal(samples.speed('pluto',t,(_,at) => extra.push(at)),position.speed);
    assert.deepEqual(extra.sort(),[1,-1,2,-2,3,-3].map(n=>jd+n/6).sort());
  }
});

test('行星停驻近半秒的临界窗仍与独立高阶求根秒格一致', async () => {
  const birth = { year: 1920, month: 5, day: 15, hour: 14, minute: 30, longitude: 116.4, latitude: 39.9, timezone: 8 };
  const natal = await calculateAstrolabeIndependentData({ birth });
  for (const [body, at] of [
    ['neptune','1923-04-27T02:18:49.000Z'], ['saturn','1931-09-21T19:53:24.000Z'], ['uranus','2004-11-11T19:10:54.000Z'],
    ['venus','1946-12-08T09:31:54.000Z'], ['pluto','1966-12-23T15:38:12.000Z'],
    ['pluto','1984-07-09T08:23:09.000Z'], ['pluto','1998-03-11T04:55:50.000Z'],
  ] as const) {
    const edge = Date.parse(at);
    for (const shift of [-1000,0]) {
      const period = { start:new Date(edge+shift).toISOString(), end:new Date(edge+shift+1000).toISOString(),
        bodies:[body], kinds:['station' as const] };
      const { events } = scanAstrolabePeriod(period,birth,natal);
      assert.deepEqual(events,scanReference(period,birth,natal));
      assert.deepEqual(events.map(e=>e.utcDateTime), shift ? [] : [at]);
    }
  }
});

// 此文件单独进程运行，最后注册替代水星源，避免影响其他文件的内置星历。
test('独立星历不失效共享索引，替换共享星历源后全部六小时格恢复实测', async () => {
  const birth = { year: 1990, month: 5, day: 15, hour: 14, minute: 30, longitude: 116.4, latitude: 39.9, timezone: 8 };
  const natal = await calculateAstrolabeIndependentData({ birth });
  const period = { start: '2026-06-15T00:00:00Z', end: '2026-06-22T00:00:00Z',
    bodies: ['mercury' as const], kinds: ['transit_aspect' as const, 'sign_ingress' as const] };
  const samples = createAstrolabePeriodCache();
  const previous = samples.longitude('mercury', Date.parse(period.start));
  const epoch = getEmbeddedEphemerisEpoch();
  const first = Date.parse('2025-04-04T12:00:00Z'), last = first + 4 * 86400000;
  const angle = [60,-60].find(offset => bracketedAngleSecond('saturn','uranus',offset,first,last));
  assert.notEqual(angle, undefined);
  const source = { xyz: (): [number, number, number] => [2, 1, -0.5] };
  new EmbeddedEphemeris(embeddedData).registerSource('mercury', source);
  assert.equal(getEmbeddedEphemerisEpoch(), epoch);
  embeddedEphemeris.registerSource('mercury', source);
  assert.equal(bracketedAngleSecond('saturn','uranus',angle!,first,last), undefined);
  assert.equal(getEmbeddedEphemerisEpoch(), epoch + 1);
  assert.notEqual(samples.longitude('mercury', Date.parse(period.start)), previous);
  const called = new Set<number>(), read = samples.longitude;
  samples.longitude = (id, time) => { called.add(time); return read(id, time); };
  const page = scanAstrolabePeriod(period, birth, natal, samples);
  assert.deepEqual(page.events, scanReference(period, birth, natal));
  for (let t = Date.parse(period.start); t <= Date.parse(period.end); t += 21_600_000) {
    assert.ok(called.has(t), new Date(t).toISOString());
  }
});
