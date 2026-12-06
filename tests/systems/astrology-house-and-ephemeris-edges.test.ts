import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { DEG, Engine, angles, solarReturn } from 'caelus';
import { embeddedData } from 'caelus/data-embedded';
import { SolarDay } from 'tyme4ts';
import { getPromptCatalog } from '../../src/catalog';
import { calculate } from '../../src/core';
import { sameJsonValue } from '../../src/core/json-value';
import { inferFortuneScope } from '../../src/router-model/fortune-scope';
import { calculateAstrocartographySummary, calculateAstroProfection, computeLoosingOfBondTimeline } from '../../src/systems/astrology/advanced';
import { houseAt } from '../../src/systems/astrology/geometry';
import { createAstrolabePeriodCache, scanAstrolabePeriod } from '../../src/systems/astrolabe-period';
import { calculateCivilMoonPhaseEvidence, createAlmanacMoonPhaseReader } from '../../src/systems/astronomy/moon-phase-evidence';
import { resolveFlowTime } from '../../src/systems/qizheng/flow-time';
import { drawCustomOracleCards } from '../../src/systems/custom-oracle';
import { createLunarDateReader } from '../../src/systems/ziwei/calendar';

const question = '请帮我分析';
const birth = { year: 1990, month: 5, day: 15, hour: 14, minute: 30, second: 0, latitude: 39.9, longitude: 116.4, timezone: 8 };
const polar = { ...birth, year: 2026, month: 6, day: 16, hour: 0, minute: 0, latitude: 70, longitude: 0, timezone: 0 };
const day = 86_400_000, epoch = 2_440_587.5;
const jd = (utc: string) => Date.parse(utc) / day + epoch;
const stamp = (julianDay: number) => Math.round((julianDay - epoch) * day);
const engine = new Engine(embeddedData);
const hash = (data: unknown) => createHash('sha256').update(JSON.stringify(data)).digest('hex');

test('逆序宫头按逆黄道分宫，混序托波森安全回退', async () => {
  for (const [houseSystem, longitude, expected] of [['regiomontanus', 0, 9], ['campanus', 0.2, 10]] as const) {
    const { data } = await calculate('astrolabe', { question, birth: { ...polar, longitude }, options: { houseSystem } });
    const cusps = data.houses.map((house) => house.longitude);
    const sun = data.points.find((point) => point.id === 'sun')!;
    assert.ok(Math.abs(sun.longitude - 84.8903) < 0.0001);
    assert.equal(sun.house, expected);
    assert.equal(houseAt(cusps[8], cusps), 9);
    assert.equal(houseAt(cusps[8] - 1e-5, cusps), 9);
    assert.equal(houseAt(cusps[8] + 1e-5, cusps), 8);
  }
  const { data } = await calculate('astrolabe', { question, birth: polar, options: { houseSystem: 'polich_page' } });
  assert.equal(data.basis.requestedHouseSystem, 'polich_page');
  assert.equal(data.basis.houseSystem, 'whole_sign');
  assert.ok(data.limitations.some((line) => line.includes('混序宫头')));
});

test('Placidus 半弧解跨过 Caelus 的 66° 截断，返照地重新应用原始宫制', async () => {
  for (const latitude of [66.4, -66.4, 66.6, -66.6]) {
    const { data } = await calculate('astrolabe', { question, birth: { ...polar, latitude }, options: { houseSystem: 'placidus' } });
    assert.equal(data.basis.houseSystem, Math.abs(latitude) === 66.4 ? 'placidus' : 'whole_sign');
    if (data.basis.houseSystem === 'whole_sign') continue;
    const [, , armc, eps] = angles(embeddedData, data.basis.julianDay, latitude, 0);
    for (const [house, offset, fraction] of [[11, 30, 1 / 3], [12, 60, 2 / 3], [2, 120, 2 / 3], [3, 150, 1 / 3]]) {
      const lon = data.houses[house - 1].longitude * DEG;
      const ra = Math.atan2(Math.sin(lon) * Math.cos(eps), Math.cos(lon));
      const expected = armc + offset * DEG + fraction * Math.asin(Math.tan(latitude * DEG) * Math.tan(eps) * Math.sin(ra));
      assert.ok(Math.abs(Math.sin((ra - expected) / 2)) < 1e-10);
    }
  }
  const { data } = await calculate('astrolabe', { question, birth: polar, flow: {
    reference: { kind: 'year', year: 2027 }, techniques: ['solar-return'],
    solarReturnLocation: { latitude: 39.9, longitude: 116.4 },
  } });
  assert.equal(data.basis.houseSystem, 'whole_sign');
  const returns = data.flow!.solarReturn!;
  assert.equal(returns.status, 'calculated');
  if (returns.status === 'calculated') {
    assert.ok(returns.charts.length > 0);
    assert.ok(returns.charts.every((chart) => chart.houseSystem === 'placidus' && chart.houseSystemRequested === 'placidus'));
  }
});

test('七政真上升取地平东侧，明确本命范围跳过流年，整分钟偏移容忍浮点误差', async () => {
  for (const [latitude, hour, expected] of [[70, 23, 56.467527], [-70, 11, 236.742109]]) {
    const { data } = await calculate('qizheng', { question, birth: { ...polar, day: 15, hour, latitude },
      options: { mingGongMethod: 'ascendant' } });
    assert.equal(data.mingDu.longitude, expected);
  }
  const q = '2136年和2137年事业如何？';
  const flow = { kind: 'year', year: 2136 } as const;
  const natal = await calculate('qizheng', { question: q, birth, flow, gender: 'male', prompt: { scope: 'natal' } });
  assert.doesNotMatch(natal.prompt.text, /压平精要|【流曜取样】|【行限】/);
  const ungendered = await calculate('qizheng', { question: q, birth, flow });
  assert.ok(ungendered.data.timeLords);
  assert.match(ungendered.prompt.text, /流年小限：[^\n]*2136[^\n]*2137/);
  const preBirthUngendered = await calculate('qizheng', { question: q, birth, flow: { kind: 'year', year: 1989 } });
  assert.equal(preBirthUngendered.data.timeLords, null);
  assert.doesNotMatch(preBirthUngendered.prompt.text, /流年小限：/);
  const timed = await calculate('qizheng', { question: q, birth, flow, gender: 'male' });
  assert.match(timed.prompt.text, /流年小限：[^\n]*2136[^\n]*2137/);
  assert.ok(inferFortuneScope(q, 2136, Date.UTC(2136, 6), 1990, undefined, { minYear: 1900, maxYear: 2200 }).years.includes(2137));
  const timezone = 8 + 1 / 60;
  assert.ok(!Number.isInteger(timezone * 60));
  assert.equal(resolveFlowTime(flow, { ...birth, timezone }).timezone, 481 / 60);
});

test('七政真交点捕获两组短停逆，真、平交点范围复用公共窗口且与独立出生秒一致', async () => {
  const flow = { kind: 'year', year: 2026 } as const;
  const range = { start: '1990-05-15T14:30:00+08:00', end: '1990-05-15T14:30:04+08:00', pageSize: 4 };
  for (const nodeModel of ['true', 'mean'] as const) {
    const input = { question, birth, flow, periodEvents: true, options: { nodeModel } };
    const { data: scan } = await calculate('qizheng-range', { ...input, range });
    assert.equal(scan.range.endIndex, 4);
    const first = scan.branches[0].first, last = scan.branches.at(-1)!.last;
    const a = await calculate('qizheng', input), b = await calculate('qizheng', { ...input, birth: { ...birth, second: 3 } });
    assert.deepEqual(first.flowing!.period, a.data.flowing!.period);
    assert.deepEqual(last.flowing!.period, b.data.flowing!.period);
    assert.ok(sameJsonValue(first, a.data, 1e-9), `${nodeModel} 首秒单盘`);
    assert.ok(sameJsonValue(last, b.data, 1e-9), `${nodeModel} 末秒单盘`);
    const stations = a.data.flowing!.period!.events.filter((event) => event.kind === '停逆' && event.movingStar === '罗睺(火余)');
    if (nodeModel === 'mean') {
      assert.deepEqual(stations, []);
      assert.equal(hash(a.data.flowing!.period), '9ea325db6315d89e3c47760027fe6da3a3c653915721b88e48e3c22bda7b44eb');
    } else {
      const recovered = new Set<number>();
      for (const [time, direction] of [
        ['2026-05-23T10:41:23Z', '顺行'], ['2026-05-23T15:51:21Z', '逆行'],
        ['2026-11-17T10:28:08Z', '顺行'], ['2026-11-17T13:16:13Z', '逆行'],
      ]) {
        const found = stations.filter((event) => Math.abs(event.utcTimestamp - Date.parse(time)) <= 3000);
        assert.equal(found.length, 1, time);
        assert.equal(found[0].stationDirection, direction);
        recovered.add(found[0].utcTimestamp);
      }
      const priorEvents = a.data.flowing!.period!.events.filter((event) =>
        !(event.kind === '停逆' && event.movingStar === '罗睺(火余)' && recovered.has(event.utcTimestamp)));
      assert.equal(hash(priorEvents), 'fff1d4b9325fbea83e583c4567e8a64a43d208e4c52098fb6b80ff6e605380ab');
    }
  }
});

test('月亮换座前的余段保留月土拱与月金刑，nextAspect 保持时间排序', async () => {
  const horary = { latitude: 39.9042, longitude: 116.4074 };
  const { data } = await calculate('horary', { question, divinationTime: '2026-02-09T18:00:00Z', horary });
  assert.equal(data.voidOfCourse.isVoid, false);
  const tail = data.voidOfCourse.finalIntervalAspects!;
  assert.deepEqual(tail.map(({ other, aspect }) => [other, aspect]), [['saturn', 'trine'], ['venus', 'square']]);
  assert.equal(data.voidOfCourse.nextAspect, tail[0].julianDay);
  assert.equal(Math.round(stamp(tail[1].julianDay) / 1000) * 1000, Date.parse('2026-02-10T07:01:02Z'));
  const later = await calculate('horary', { question, divinationTime: '2026-02-10T06:40:00Z', horary });
  assert.equal(later.data.voidOfCourse.nextAspect, tail[1].julianDay);
});

test('Vimshottari、分盘与宿界均使用展示舍入前的月亮经度', async () => {
  const utc = '2024-01-06T15:53:25Z';
  const raw = engine.longitude('moon', jd(utc), { zodiac: 'sidereal:lahiri' });
  assert.ok(raw < 200 && raw > 199.99995);
  const { data } = await calculate('vedic', { question, birth: { ...polar, latitude: 39.9, year: 2024, month: 1, day: 6, hour: 15, minute: 53, second: 25 }, referenceTime: utc });
  assert.equal(data.grahas.moon.lon, 200);
  assert.equal(data.grahas.moon.nakshatra.lord, 'rahu');
  assert.equal(data.grahas.moon.d9SignIndex, 11);
  assert.equal(data.dashas.vimshottariTimeline[0].lord, 'rahu');
  assert.ok(Date.parse(data.dashas.vimshottariTimeline[0].endIso) > Date.parse(utc));
  assert.equal(data.dashas.active?.vimshottari.mahaKey, 'rahu');
});

test('人类图用真实瞬时，Design 时区独立应用历史夏令时', async () => {
  const ny = { ...birth, month: 1, day: 15, latitude: 40.7, longitude: -74, timezone: undefined, timeZoneId: 'America/New_York' };
  const a = await calculate('human-design', { question, birth: ny }), b = await calculate('human-design', { question, birth: { ...ny, useTrueSolarTime: true } });
  assert.deepEqual(a.data.personality, b.data.personality);
  assert.deepEqual(a.data.design, b.data.design);
  assert.equal(b.data.basis.natalUtcIso, '1990-01-15T19:30:00.000Z');
  assert.match(b.data.basis.designLocalIso, /^1989-10-20T15:47:40\.\d{3}-04:00$/);
  assert.equal(Date.parse(b.data.basis.designLocalIso), Date.parse(b.data.basis.designUtcIso));
  assert.ok(b.data.basis.trueSolarTimeCorrection);
});

test('黄道释放跳父段对宫、星图地理按精确纬度、小限摘要标明回归年', () => {
  const [bond] = computeLoosingOfBondTimeline(3, epoch, 40);
  assert.deepEqual([bond.l1SignZh, bond.jumpFromSignZh, bond.jumpToSignZh], ['巨蟹', '双子', '摩羯']);
  const acg = calculateAstrocartographySummary(jd('1990-05-15T06:30Z'));
  const sf = acg.cityHits.find((city) => city.city === '旧金山')!;
  assert.deepEqual(sf.hits.map(({ body, angle }) => [body, angle]), [['uranus', 'ASC'], ['jupiter', 'DSC']]);
  const prof = calculateAstroProfection(jd('1990-05-15T06:30Z'), jd('2025-06-15T06:30Z'), 39.9, 116.4);
  assert.equal(prof.annual.house, 12);
  assert.match(prof.summaryText, /按生日周年计龄/);
});

test('时月神谕部分选牌保持未完成，拒绝重复、越界和过量 ID', () => {
  const partial = drawCustomOracleCards('three', [5, 2]);
  assert.deepEqual(partial.map((card) => card.id), [5, 2]);
  for (const ids of [[], [1, 1, 2], [0, 2, 3], [1, 2.3, 3], [1, 2, 61], [1, 2, 3, 4]]) {
    assert.deepEqual(drawCustomOracleCards('three', ids), []);
  }
  assert.deepEqual(drawCustomOracleCards('three', [5, 2, 3]).map((card) => card.id), [5, 2, 3]);
  assert.equal(new Set(drawCustomOracleCards('three').map((card) => card.id)).size, 3);
});

test('仅提供年度同步运限的合盘保留动态说明', async () => {
  const { data } = await calculate('astrolabe-synastry', { question, person1: birth, person2: { ...birth, year: 1991 },
    syncYears: { startYear: 2026, endYear: 2026 } });
  const note = getPromptCatalog(['astrolabe-synastry'])['astrolabe-synastry'].note;
  assert.match(note, /referenceTime.*syncYears/);
  assert.ok(data.annualSync);
  assert.ok(data.limitations.some((line) => line.includes('未计算双人行运快照')));
  assert.ok(data.limitations.every((line) => !line.includes('仅比较静态')));
});

test('西洋星历公共缓存与独立扫描一致，七日周期和返照保留旧精度', async () => {
  const techniques = ['transit'] as const, reference = { kind: 'year', year: 2026 } as const;
  const period = { start: '2026-06-15T00:00:00Z', end: '2026-06-22T00:00:00Z' };
  const ab = await calculate('astrolabe', { question, birth, flow: { reference, techniques, period } });
  const { classicalDignities, ...legacyData } = ab.data;
  assert.equal(hash(legacyData), 'fcdc90a0c2d2a7b878bf70413e7ad1c7e7f838c1c5a330f44396f3fc17c1665e');
  assert.equal(hash(ab.data), 'd31fbb0a4dfd2cfc24ac9a44db5e6934b2950422944b46b050fccd652203038e');
  const shifted = await calculate('astrolabe', { question, birth: { ...birth, second: 1 } });
  const cache = createAstrolabePeriodCache();
  assert.deepEqual(scanAstrolabePeriod(period, birth, ab.data, cache), ab.data.flow!.period);
  assert.deepEqual(scanAstrolabePeriod(period, birth, shifted.data, cache), scanAstrolabePeriod(period, birth, shifted.data));
  const leapBirth = { ...birth, year: 2000, month: 2, day: 29 };
  const rr = await calculate('astrolabe', { question, birth: leapBirth, flow: { reference, techniques: ['solar-return'] } });
  const returns = rr.data.flow!.solarReturn!;
  assert.equal(returns.status, 'calculated');
  if (returns.status === 'calculated') {
    const natal = rr.data.basis.julianDay, ref = jd(rr.data.flow!.reference.utcDateTime);
    const legacy = solarReturn(engine, natal, Math.max(natal - 1 / 86400, ref - 370), ref + 370);
    assert.deepEqual(returns.charts.map((chart) => chart.julianDay),
      [legacy.filter((hit) => hit <= ref).at(-1), legacy.find((hit) => hit > ref)].filter((hit) => hit !== undefined));
  }
});

test('黄历 180 天回归快照，朔弦望舍入边缘和闰月切换复核', async () => {
  const { data } = await calculate('almanac', { question, topic: 'move', startDate: '2026-01-01', endDate: '2026-06-29', includeMoonPhase: true });
  assert.equal(hash(data), '99ef41d46fa3e076863919bc83f91ff2775805cc4a1d82737fa906eb3801e162');
  const reader = createAlmanacMoonPhaseReader();
  const timestamp = Date.parse(data.days[0].moonPhase!.next.utcDateTime);
  for (const offset of [-day, -500, -1, 0, 1, 500, day]) {
    const cached = reader(timestamp + offset), reference = calculateCivilMoonPhaseEvidence(timestamp + offset);
    assert.equal(cached.previous.utcDateTime, reference.previousPrincipalPhase.utcDateTime);
    assert.equal(cached.current?.utcDateTime, reference.currentPrincipalPhase?.utcDateTime);
    assert.equal(cached.next.utcDateTime, reference.nextPrincipalPhase.utcDateTime);
    assert.equal(cached.illuminationFraction, reference.illuminationFraction);
  }
  const lunarAt = createLunarDateReader();
  const start = SolarDay.fromYmd(2025, 7, 1);
  for (let i = 0; i < 65; i++) {
    const solar = start.next(i), uncached = solar.getLunarDay(), cached = lunarAt(solar);
    assert.equal(cached.label, uncached.toString());
    assert.equal(cached.signedMonth, uncached.getMonth());
    assert.equal(cached.monthLength, uncached.getLunarMonth().getDayCount());
  }
});

test('起名字库预计算保留逐项排名、笔画和提示证据数据', async () => {
  const { data } = await calculate('chinese-naming', { question, surname: '张', limit: 50 });
  assert.ok(data.relations && data.relations.smoothSancaiCount > 0);
  const { relations: _relations, ...dataWithoutRelations } = data;
  const baselineFields = { ...dataWithoutRelations, candidates: data.candidates.map(({ alternateSpellings: _spellings, ...candidate }) => candidate) };
  assert.equal(hash(baselineFields), '42a51e150558edd889065d79eb9cd912322610b8c7dca770faea78578cfddf8d');
});
