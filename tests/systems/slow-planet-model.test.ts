import assert from 'node:assert/strict';
import test from 'node:test';
import { embeddedEphemeris } from '../../src/systems/astrology/ephemeris';
import { westernStations } from '../../src/systems/astrolabe/station-index';
import { OUTER_COUNT } from '../../src/systems/astronomy/outer-planet-format';
import { findOuterPlanetWindows, OUTER_EPHEMERIS_TABLE, OUTER_START_MS, OUTER_STEP_MS, OUTER_END_MS } from '../../src/systems/astronomy/outer-planet-index';
import { calculateHumanDesignData } from '../../src/systems/human-design';
import { findExactLongitudePasses } from '../../src/systems/human-design/return-passes';

const jd = (time: number) => time / 86400000 + 2440587.5;
const bodies = ['saturn', 'uranus', 'chiron'] as const;

test('土天凯全部十五日格按实际星历复算端点，微小黄经校准也必须同步重建', () => {
  for (const body of bodies) {
    const { longitudes } = OUTER_EPHEMERIS_TABLE[body];
    const data = Buffer.from(longitudes, 'base64');
    assert.equal(data.length, OUTER_COUNT + 2);
    let fixed = data.readUInt16LE(), delta = 0;
    for (let i = 0; i <= OUTER_COUNT; i++) {
      if (i) {
        delta += data.readInt8(i + 1);
        fixed = (fixed + delta + 2880) % 2880;
      }
      const at = Math.min(OUTER_START_MS + OUTER_STEP_MS * i, OUTER_END_MS);
      const actual = embeddedEphemeris.longitude(body, jd(at));
      assert.equal(fixed, Math.round(actual * 8) % 2880, body + ' endpoint ' + i);
      const windows = findOuterPlanetWindows(body, at, at, actual);
      assert.equal(windows.length, 1);
      assert.ok(!windows[0]!.scanRequired);
    }
  }
});

test('损坏已解码过的索引必须停用剪枝，恢复源数据后可再次复用', () => {
  const packed = OUTER_EPHEMERIS_TABLE.uranus as { stations: string };
  const original = packed.stations;
  const time = Date.UTC(2025, 0, 1);
  const query = () => findOuterPlanetWindows('uranus', time, time, 0);
  assert.deepEqual(query(), []);
  try {
    packed.stations = (original[0] === 'A' ? 'B' : 'A') + original.slice(1);
    assert.deepEqual(query(), [{ startMs: time, endMs: time, stationSeedMs: null, scanRequired: true }]);
  } finally {
    packed.stations = original;
  }
  assert.deepEqual(query(), []);
});

test('人类图 15 日索引与独立 6 小时西占表全域停驻数相符，土星、天王星无极值被筛掉', () => {
  for (const [body, expected] of [['saturn', 388], ['uranus', 398]] as const) {
    const turns = westernStations(body, OUTER_START_MS, OUTER_END_MS)!;
    const seeds = findOuterPlanetWindows(body, OUTER_START_MS, OUTER_END_MS, 0, 360)
      .flatMap(w => w.stationSeedMs === null ? [] : [w.stationSeedMs]);
    assert.equal(turns.length, expected);
    assert.equal(seeds.length, expected);
    for (const [i, turn] of turns.entries()) {
      assert.ok(Math.abs(turn.at - seeds[i]!) < OUTER_STEP_MS / 508 + 1000);
      const angle = embeddedEphemeris.longitude(body, jd(turn.at));
      assert.equal(findOuterPlanetWindows(body, turn.at, turn.at, angle).length, 1);
    }
  }
});

test('凯龙全域 394 处停驻，索引定位的前后各一小时实测黄经转向且极值落在包络内', () => {
  // 1900–2100 另以六小时网格、前后各一小时黄经差巡查发生变号的格，共 394 处。
  const seeds = findOuterPlanetWindows('chiron', OUTER_START_MS, OUTER_END_MS, 0, 360)
    .flatMap(w => w.stationSeedMs === null ? [] : [w.stationSeedMs]);
  assert.equal(seeds.length, 394);
  const hour = 3600000;
  const angle = (t: number) => embeddedEphemeris.longitude('chiron', jd(t));
  const displacement = (t: number) => (angle(t + hour) - angle(t - hour) + 540) % 360 - 180;
  for (const [i, seed] of seeds.entries()) {
    if (i) assert.ok(seed - seeds[i - 1]! > 128 * 86400000);
    let lower = seed - hour, upper = seed + hour;
    const before = displacement(lower);
    assert.ok(before * displacement(upper) < 0);
    while (upper - lower > 1000) {
      const mid = (lower + upper) / 2;
      if (displacement(mid) * before > 0) lower = mid;
      else upper = mid;
    }
    assert.ok(Math.abs(lower - seed) < OUTER_STEP_MS / 508 + 1000);
    for (const time of [lower, upper]) {
      assert.equal(findOuterPlanetWindows('chiron', time, time, angle(time)).length, 1);
    }
  }
});

test('回归窗裁剪至单点，三个慢星逆行不因两端重合而改成顺行', () => {
  const at = Date.UTC(2025, 9, 23);
  const longitude = (body: string, time: number) => embeddedEphemeris.longitude(body, jd(time));
  for (const body of bodies) {
    const current = longitude(body, at);
    assert.ok(longitude(body, at - 3600000) > current && current > longitude(body, at + 3600000));
    for (const indexed of [true, false]) {
      const result = findExactLongitudePasses(body, current, at, at, (id, time) => longitude(id, time), 1, indexed);
      assert.deepEqual(result.passes.map(p => [p.exactTimeMs, p.direction]), [[at, 'retrograde']]);
    }
  }
});

test('索引不可用时，日格接缝接近切点不能额外报告一次穿越，真实双根仍独立', () => {
  const day = 86400000;
  for (const [body, edge, turn, sign] of [
    ['uranus', '2024-01-27T07:34:46.251Z', '2024-01-27T07:34:42.623Z', -1],
    ['chiron', '2024-07-26T13:59:03.205Z', '2024-07-26T13:58:55.609Z', 1],
    ['chiron', '2024-07-26T13:58:55.205Z', '2024-07-26T13:58:55.609Z', 1],
  ] as const) {
    const center = Date.parse(edge), pivot = Date.parse(turn);
    const longitude = (id: string, ms: number) => embeddedEphemeris.longitude(id, jd(ms));
    const target = longitude(body, pivot);
    const packed = OUTER_EPHEMERIS_TABLE[body] as { hash: number };
    const saveHash = packed.hash;
    try {
      for (const hash of [saveHash, saveHash ^ 1]) {
        packed.hash = hash;
        const scan = (value: number) =>
          findExactLongitudePasses(body, value, center - day, center + day, longitude, 1, true).passes;
        const tangent = scan(target);
        assert.deepEqual(tangent.map(pass => pass.direction), ['stationary']);
        assert.ok(Math.abs(tangent[0]!.exactTimeMs - pivot) < 100);
        const crossings = scan(target - sign * 1e-6);
        assert.deepEqual(crossings.map(p => p.direction), sign === 1 ? ['direct', 'retrograde'] : ['retrograde', 'direct']);
        assert.ok(crossings[0]!.exactTimeMs < pivot && crossings[1]!.exactTimeMs > pivot);
        assert.equal(scan(target + sign * 1e-6).length, 0);
      }
    } finally {
      packed.hash = saveHash;
    }
  }
});

test('共享土星换源后，本命、设计、过境与回归同时换源且不套用原模型的停驻窗口', async () => {
  const birth = { year: 1990, month: 5, day: 15, hour: 14, minute: 30, timezone: 8, longitude: 116.4, latitude: 39.9 };
  const source = { birth, referenceTime: '2026-06-15T04:00:00Z' };
  const first = await calculateHumanDesignData(source);
  embeddedEphemeris.registerSource('saturn', { xyz: () => [2, 1, -0.5] });
  const updated = await calculateHumanDesignData(source);
  const saturn = (arr: typeof first.personality) => arr.find(a => a.body === 'saturn')!.lon;
  for (const key of ['personality', 'design'] as const) {
    const t = key === 'personality' ? updated.basis.natalJdUt : updated.basis.designJdUt;
    assert.notEqual(saturn(first[key]), saturn(updated[key]));
    assert.equal(saturn(updated[key]), embeddedEphemeris.longitude('saturn', t));
  }
  const transit = updated.transitOverlay.transitActivations.find(a => a.body === 'saturn')!;
  assert.equal(transit.lon, embeddedEphemeris.longitude('saturn', jd(Date.parse(source.referenceTime))));
  for (const pass of updated.lifeReturns.saturnReturns) {
    assert.equal(pass.targetLongitude, saturn(updated.personality));
    const direct = findExactLongitudePasses('saturn', pass.targetLongitude, Date.parse(pass.windowStartUtc), Date.parse(pass.windowEndUtc),
      (body, time) => embeddedEphemeris.longitude(body, jd(time)), 1, false);
    assert.ok(direct.passes.length >= 4);
    assert.deepEqual(pass.passes, direct.passes);
  }
});
