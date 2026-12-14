// node --import tsx scripts/offline-generators/audit-western-period.mjs
// Full cold Worker requests, never an unlimited build. The position hook observes cache misses
// inside the period scanner, separately from the production budget counter.
import assert from 'node:assert/strict';
import { isDeepStrictEqual } from 'node:util';
import { fileURLToPath } from 'node:url';
import { calculateAstrolabeIndependentData } from '../../src/systems/astrolabe.ts';
import { DEFAULT_ASTROLABE_PERIOD_BODIES as bodies } from '../../src/core/worker-budget.ts';
import { scanReference, kinds, loadMinifiedWorker } from '../../tests/systems/astrolabe-period-reference.ts';
import { env, post } from '../../tests/systems/ephemeris-fixtures.ts';

process.chdir(fileURLToPath(new URL('../../', import.meta.url)));
const day = 86400000;
const costs = { sun: 12, moon: 15, mercury: 30, venus: 19, mars: 80, jupiter: 43,
  saturn: 67, uranus: 70, neptune: 40, pluto: 20, true_node: 19 };
assert.deepEqual(Object.keys(costs).sort(), [...bodies].sort());
const locations = [
  ['placidus', 1924, 39.9, 116.4, 8, 'Asia/Shanghai'],
  ['whole_sign', 1946, -36.85, 174.76, 12, 'Pacific/Auckland'],
  ['equal', 1977, 27.71, 85.32, 5.75, 'Asia/Kathmandu'],
  ['koch', 2000, 40.71, -74.01, -5, 'America/New_York'],
  ['porphyry', 1993, -34.61, -58.38, -3, 'America/Argentina/Buenos_Aires'],
  ['regiomontanus', 1900, 51.5, -0.12, 0, 'Europe/London'],
  ['campanus', 2012, -13.83, -171.75, 13, 'Pacific/Apia'],
  ['alcabitius', 2050, 0.02, 37.07, 3, 'Africa/Nairobi'],
  ['morinus', 2100, 1.87, -157.43, 14, 'Pacific/Kiritimati'],
  ['meridian', 1955, 64.14, -21.94, 0, 'Atlantic/Reykjavik'],
  ['polich_page', 1980, -31.55, 159.08, 10.5, 'Australia/Lord_Howe'],
  ['vehlow', 2020, 69.65, 18.96, 1, 'Europe/Oslo'],
];
const dates = [
  '2025-04-04T12:00', '1946-03-10T22:10', '2010-04-06T06:10', '1998-03-04T12:00',
  '2025-03-09T06:59', '2025-11-02T05:59', '2024-10-05T15:29', '2011-12-30T09:59',
  '1939-01-05T12:00', '1941-05-10T12:00', '1974-03-05T22:10', '2011-10-24T22:10',
  '1900-01-01T00:00', '2100-12-24T23:59', '2024-02-29T00:00', '2066-08-20T12:00',
];
const all = (1 << bodies.length) - 1;
const modes = ['fixed', 'iana', 'asteroids', 'iana-asteroids', 'solar-return'];
const worker = (await loadMinifiedWorker(true)).default;
globalThis.freshPeriodBenchmark = true;
const profiles = new Map();
const profile = async (mode, i) => {
  const key = mode + ':' + i;
  if (profiles.has(key)) return profiles.get(key);
  const [houseSystem, year, latitude, longitude, timezone, timeZoneId] = locations[i];
  const birth = { year, month: year === 2000 ? 2 : 5, day: year === 2000 ? 29 : 15,
    hour: [0, 12, 23, 14][i % 4], minute: (i * 19) % 60, second: (i * 7) % 60,
    latitude, longitude, ...(mode.includes('iana') ? { timeZoneId } : { timezone }) };
  const options = { houseSystem, includeAsteroids: mode.includes('asteroids'),
    termsMode: i % 2 ? 'egyptian' : 'ptolemaic', lotOfFortuneMode: i % 3 ? 'sect-reversed' : 'ptolemy-constant' };
  const source = await calculateAstrolabeIndependentData({ birth, options });
  const entry = { birth, options, source };
  profiles.set(key, entry);
  return entry;
};
function cap(mode, lunar) {
  return mode === 'iana-asteroids' ? 2600 : mode.includes('iana') || mode.includes('asteroids') ? 4200 : lunar ? 6200 : 7000;
}

let failures = 0;
const coverage = {};
async function run(mode, i, subset, start, pageDays, tag = mode, stop = start + pageDays * day) {
  const { birth, options, source } = await profile(mode, i);
  const period = { start: new Date(start).toISOString(), end: new Date(stop).toISOString(),
    bodies: subset, pageDays };
  const flow = { techniques: ['transit'], reference: { kind: 'instant', at: period.start }, period };
  if (mode === 'solar-return') {
    flow.techniques.push('solar-return');
    period.kinds = kinds.filter(k => k !== 'eclipse');
  }
  const input = { birth, options, flow, question: '请核实入宫、相位和停驻的实际时刻', prompt: { eventDetail: 'full' } };
  let charged = 0;
  const seen = new Set();
  delete globalThis.lastPeriodWeight;
  globalThis.auditColdPosition = (body, jd) => {
    const key = body + ':' + jd;
    if (!seen.has(key)) { seen.add(key); charged += costs[body]; }
  };
  const response = await worker.fetch(post('/api/calculate', { method: 'astrolabe', input }), env);
  const out = await response.json();
  const stats = coverage[tag] ??= { pages: 0, hits: 0, seconds: new Set(), systems: new Set(), peak: 0 };
  stats.pages++;
  stats.seconds.add(new Date(start).getUTCSeconds());
  stats.systems.add(options.houseSystem);
  const expected = scanReference(period, birth, source);
  const actual = out.data?.flow?.period?.events;
  const failed = reason => {
    if (failures++ < 30) console.error(JSON.stringify({ reason, mode, i, subset, start: period.start, pageDays, charged }));
  };
  if (response.status !== 200) return failed(out.code + ' ' + out.message);
  if (!isDeepStrictEqual(actual, expected)) {
    const k = expected.findIndex((row, j) => !isDeepStrictEqual(row, actual[j]));
    return failed({ expected: expected[k], actual: actual[k < 0 ? expected.length : k] });
  }
  // The cold charge includes phases refined inside the scanner's 60s page probes.
  const phaseSource = tag === 'edges' ? scanReference({
    start: new Date(start - 60000).toISOString(), end: new Date(stop + 60000).toISOString(),
    kinds: ['moon_phase'], pageDays: 2,
  }, birth, source) : expected;
  charged += 400 * phaseSource.filter(row => row.kind === 'moon_phase').length;
  if (charged !== globalThis.lastPeriodWeight) return failed({ metered: globalThis.lastPeriodWeight });
  assert.ok(charged <= cap(mode, subset.includes('moon')));
  stats.peak = Math.max(stats.peak, charged);
  stats.hits += actual.length;
  return expected;
}

// --cross 每个星体子集保留原输入，再把两个不同出生地点与两个不同起始秒完整交叉。
const cross = process.argv.includes('--cross');
const layer = process.argv.slice(2).find(a => a !== '--cross');
if (layer) assert.ok([...modes, 'edges','stress'].includes(layer));
for (const [n, mode] of modes.entries()) {
  if (layer && layer !== mode) continue;
  const headroom = mode.includes('iana') || mode.includes('asteroids');
  for (let mask = 1; mask <= all; mask++) {
    const selected = bodies.filter((_, j) => mask & (1 << j));
    if (mode === 'solar-return' && selected.length > 3) continue;
    const moon = selected.includes('moon');
    const max = moon ? (headroom ? 12 : 24) : headroom ? 24 : 50;
    const days = mode === 'solar-return' ? 1 : Math.min(moon ? 5 : 7, Math.floor(max / selected.length));
    const date = dates[(mask * 7 + n * 5 + Math.floor(mask / 16)) % dates.length];
    const second = (mask * 13 + n * 17) % 60;
    const start = Date.parse(date + ':00Z') + second * 1000;
    const i = (mask * 11 + n + Math.floor(mask / 60)) % locations.length;
    await run(mode, i, selected, start, days);
    if (cross) {
      const another = (i + 7) % locations.length;
      const otherStart = Date.parse(date + ':00Z') + (59 - second) * 1000;
      await run(mode, i, selected, otherStart, days);
      await run(mode, another, selected, start, days);
      await run(mode, another, selected, otherStart, days);
    }
  }
  assert.equal(coverage[mode].pages, (mode === 'solar-return' ? 231 : all) * (cross ? 4 : 1));
  if (mode === 'solar-return') {
    const originalSeconds = new Set();
    for (let mask = 1; mask <= all; mask++) {
      if (bodies.filter((_, j) => mask & (1 << j)).length <= 3) originalSeconds.add((mask * 13 + n * 17) % 60);
    }
    for (let second = 0; second < 60; second++) {
      if (originalSeconds.has(second)) continue;
      await run(mode, second % locations.length, ['moon', 'venus', 'mars'], Date.UTC(2025, 3, 4, 12, 0, second), 1);
    }
  }
  const { seconds, systems, ...stats } = coverage[mode];
  assert.equal(seconds.size, 60);
  assert.equal(systems.size, locations.length);
  console.log(mode, { ...stats, seconds: seconds.size, systems: systems.size, cumulativeFailures: failures });
}
if (!layer || layer === 'edges') {
  // 每行保留地点、基准时刻和五个旧模型的实测请求秒偏移。只保留输入，按现行星历重算全部事件。
  const windows = (await import('./western-period-seconds.json', { with: { type: 'json' } })).default;
  assert.deepEqual([2,3,4,5,6].map(k => windows.flatMap(w => w[k]).length), [86,122,138,180,191]);
  for (const [i,date,...groups] of windows) for (const sec of groups.flat()) {
    const t = Date.parse(date) + sec*1000;
    for (const delta of [-1000,0,1000]) {
      await run('iana',i,bodies,t-90000,1,'edges',t+delta);
      await run('iana',i,bodies,t+delta,1,'edges',t+90000);
    }
  }
  // Two close reversals, global eclipses, a lunar quarter and dense relative crossings.
  const covered = new Set();
  let boundaries = 0;
  for (const [i, date] of windows) {
    const start = Date.parse(date);
    const rows = await run('iana', i, bodies, start, 1, 'edges');
    for (const row of rows ?? []) {
      const t = row.utcTimestamp;
      covered.add(row.kind); boundaries++;
      for (const delta of [-1000, 0, 1000]) {
        const cut = t + delta;
        const first = await run('iana', i, bodies, t - 90000, 1, 'edges', cut);
        const last = await run('iana', i, bodies, cut, 1, 'edges', t + 90000);
        const isHit = e => e.kind === row.kind && e.utcTimestamp === t && e.target === row.target &&
          e.moving === row.moving && e.direction === row.direction && e.aspect === row.aspect;
        if (first && last && (first.filter(isHit).length !== Number(delta > 0) ||
            last.filter(isHit).length !== Number(delta <= 0))) {
          if (failures++ < 30) console.error(JSON.stringify({ reason: 'partition', delta, row }));
        }
      }
    }
  }
  assert.deepEqual(covered, new Set(kinds));
  // Local midnight, clock changes by 30 and 60 minutes, and a missing civil day in Apia.
  for (const [i, stamp] of [
    [0, '2025-01-01T16:00:00Z'], [3, '2025-03-09T07:00:00Z'], [3, '2025-11-02T06:00:00Z'],
    [6, '2011-12-30T10:00:00Z'], [10, '2024-10-05T15:30:00Z'], [10, '2024-04-06T15:00:00Z'],
  ]) for (const delta of [-1000, 0, 1000]) {
    await run('iana', i, bodies, Date.parse(stamp) + delta, 1, 'edges');
  }
  const { pages, hits, peak } = coverage.edges;
  console.log('edges', { pages, hits, peak, boundaries, cumulativeFailures: failures });
}
if (layer === 'stress' || (!layer && cross)) {
  const mode = 'iana-asteroids';
  const heavy = ['mars','saturn','uranus','jupiter','neptune','mercury'];
  const configs = [
    [1980,1,14,0,0,0,64.15,-21.94,'Atlantic/Reykjavik','porphyry'],
    [1976,3,28,14,29,1,48.85,2.35,'Europe/Paris','porphyry'],
    [2008,12,22,3,9,15,69.65,18.96,'Europe/Oslo','placidus'],
    [2000,2,29,23,59,59,78.22,15.65,'Arctic/Longyearbyen','koch'],
  ];
  for (const [k, args] of configs.entries()) {
    const [year,month,date,hour,minute,second,latitude,longitude,timeZoneId,houseSystem] = args;
    const birth = {year,month,day:date,hour,minute,second,latitude,longitude,timeZoneId,useTrueSolarTime:k>=2};
    const options = {houseSystem,includeAsteroids:true,termsMode:'ptolemaic',lotOfFortuneMode:'ptolemy-constant'};
    const source = await calculateAstrolabeIndependentData({birth,options});
    const i = k + locations.length;
    profiles.set(mode+':'+i,{birth,options,source});
    for (const stamp of ['2025-04-04T12:00:00Z','2066-08-20T12:00:00Z','1974-03-05T22:10:00Z']) {
      for (let sec = 0; sec < 60; sec++) {
        const start = Date.parse(stamp)+sec*1000;
        const selected = sec%2 ? heavy : [...heavy].reverse();
        await run(mode,i,selected,start,4,'stress');
        await run(mode,i,bodies,start,1,'stress');
        await run(mode,i,selected.slice(0,3),start,7,'stress');
        await run(mode,i,['moon',...selected.slice(0,5)],start,2,'stress');
      }
      for (let days = 1; days <= 7; days++) {
        await run(mode,i,['jupiter','uranus','true_node'],Date.parse(stamp)-1000,days,'stress');
      }
    }
  }
  const { pages, hits, peak, seconds } = coverage.stress;
  assert.equal(seconds.size,60);
  assert.equal(pages,configs.length*3*(60*4+7));
  console.log('stress',{pages,hits,peak,cumulativeFailures:failures});
}
assert.equal(failures, 0, 'Worker/未裁剪扫描/冷样本计量不一致');
