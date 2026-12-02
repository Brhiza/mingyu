import assert from 'node:assert/strict';
import test from 'node:test';
import { riseSet } from 'caelus';
import { calculate, reprompt } from '../src/core';
import { embeddedEphemeris } from '../src/systems/astrology/ephemeris';
import { solarDayNightArc, solarPlanetaryHour } from '../src/systems/astrology/planetary-hour';
import {
  findOuterPlanetWindows, OUTER_EPHEMERIS_TABLE, OUTER_START_MS, OUTER_END_MS,
} from '../src/systems/astronomy/outer-planet-index';
import { buildEvidenceCard, extractVedicDepth } from '../src/systems/hecan/evidence';
import { longitudeToGateSubstructure } from '../src/systems/human-design';
import { RAVE_MANDALA_ORDER } from '../src/systems/human-design/constants';
import { findExactLongitudePasses, type ReturnBody } from '../src/systems/human-design/cycles';
import { GRAHA_DIGNITY_RULES, RASHIS, YOGAKARAKA_BY_LAGNA, isMoolatrikona, type GrahaKey } from '../src/systems/vedic/constants';
import { evaluateClassicalYogas, type YogaPlacement } from '../src/systems/vedic/yogas';

const birth = { year: 1990, month: 7, day: 5, hour: 9, minute: 30, latitude: 39.9042, longitude: 116.4074, timezone: 8 };
const question = '核对排盘';
const referenceTime = '2026-06-15T12:00:00Z';
const dayMs = 86_400_000;
const jd = (ms: number) => ms / dayMs + 2_440_587.5;
const atUtc = (iso: string, latitude = 0) => {
  const date = new Date(iso);
  return {
    year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate(),
    hour: date.getUTCHours(), minute: date.getUTCMinutes(), second: date.getUTCSeconds(),
    latitude, longitude: 0, timezone: 0,
  };
};

test('印占查找表深冻结，全吉主星数组按盘复制', async () => {
  assert.ok(Object.isFrozen(YOGAKARAKA_BY_LAGNA));
  assert.ok(Object.values(YOGAKARAKA_BY_LAGNA).every(Object.isFrozen));
  assert.ok(Object.isFrozen(RASHIS[0]));
  assert.ok(Object.isFrozen(GRAHA_DIGNITY_RULES.saturn.ownSigns));
  assert.ok(Object.isFrozen(GRAHA_DIGNITY_RULES.saturn.moolatrikona));
  const request = { birth, question, referenceTime };
  const first = await calculate('vedic', request);
  const planets = first.data.yogakarakas.planets;
  assert.deepEqual(planets, ['mars']);
  planets.splice(0, 1, 'rahu');
  const second = await calculate('vedic', request);
  assert.deepEqual(second.data.yogakarakas.planets, ['mars']);
  assert.deepEqual(YOGAKARAKA_BY_LAGNA[first.data.lagna.signIndex], ['mars']);
});

test('三分力用实际昼夜弧，极昼有版本化回退，朔望近交点有独立证据', async () => {
  const read = (iso: string, latitude = 0) =>
    calculate('vedic', { birth: atUtc(iso, latitude), question, referenceTime });
  const time = '2024-06-21T09:00:00Z';
  const local = await read(time, 65);
  const natalJd = jd(Date.parse(time));
  const arc = solarDayNightArc(embeddedEphemeris, natalJd, 65, 0)!;
  assert.equal(arc.isDay, true);
  assert.ok(arc.end - arc.start > 0.75);
  // BPHS 27.12: the middle third of daylight belongs to the Sun.
  assert.equal(local.data.shadbala.tribhaga.lord, 'sun');
  assert.equal(local.data.shadbala.tribhaga.basis, 'apparent-sunrise-sunset-arc');
  const polar = await read(time, 80);
  assert.equal(polar.data.shadbala.tribhaga.basis, 'fixed-apparent-solar-06-18-fallback');
  assert.match(polar.data.shadbala.coverage.join(' '), /未判定.*近似/);
  assert.ok(polar.prompt.text.includes(polar.data.shadbala.shadbalaVersion));
  assert.match(extractVedicDepth(polar.data).shadbala, /模型估算.*未判定/);
  const eclipse = (await read('2024-04-08T18:18:00Z')).data.shadbala;
  assert.equal(eclipse.phase.eclipse?.kind, 'solar');
  assert.equal(eclipse.phase.eclipseBasis, 'global-ephemeris-contacts');
  const nearby = (await read('2024-04-08T20:55:00Z')).data.shadbala;
  assert.equal(nearby.phase.eclipse, null);
  assert.equal(nearby.phase.nodeProximity?.kind, 'solar');
  const score = (key: 'sun' | 'moon') => eclipse.ranking.find((entry) => entry.key === key)!;
  assert.equal(score('sun').components.chesta, score('sun').details.kala.ayana);
  assert.equal(score('moon').components.chesta, score('moon').details.kala.paksha);
  assert.equal(isMoolatrikona('sun', 4, 0), true);
  assert.equal(isMoolatrikona('sun', 4, 20 - 1e-8), true);
  assert.equal(isMoolatrikona('sun', 4, 20), false);
  assert.equal(isMoolatrikona('mercury', 5, 16), true);
  assert.equal(isMoolatrikona('mercury', 5, 20), false);
});

test('月亮孤立格破格、双落陷和受灼解救星均不会计作成格', () => {
  const defaults = { sun: 4, moon: 2, mars: 0, mercury: 11, jupiter: 1, venus: 4, saturn: 10, rahu: 3, ketu: 9 };
  const chart = (changes: Partial<Record<GrahaKey, Partial<YogaPlacement>>> = {}) =>
    Object.fromEntries(Object.entries(defaults).map(([key, signIndex]) => [key, {
      lon: signIndex * 30 + 12, signIndex, d9SignIndex: 1, isCombust: false, ...changes[key as GrahaKey],
    }])) as Record<GrahaKey, YogaPlacement>;
  const rescue = (input: ReturnType<typeof chart>) =>
    evaluateClassicalYogas(0, input).find(({ id }) => id === 'neechabhanga_raja')!;
  const cancelled = evaluateClassicalYogas(2, chart({
    jupiter: { signIndex: 7 }, rahu: { signIndex: 8 }, ketu: { signIndex: 2 },
  })).find(({ id }) => id === 'kemadruma')!;
  assert.equal(cancelled.present, false);
  assert.equal(cancelled.cancelled, true);
  assert.equal(cancelled.status, 'suppressed');
  const oldCancelled = { ...cancelled, present: true, cancelled: undefined };
  const card = buildEvidenceCard('vedic', {
    systemId: 'vedic', payload: {}, result: { data: { yogas: { verifiedList: [oldCancelled] } } },
  });
  assert.doesNotMatch(card, /月亮孤立格/);
  const repeated = rescue(chart({ mercury: { d9SignIndex: 11 } }));
  assert.equal(repeated.present, false);
  assert.equal(repeated.counterevidence[0].code, 'vargottama_debilitation');
  const burned = rescue(chart({ sun: { lon: 13, signIndex: 0 }, jupiter: { lon: 12, signIndex: 0, isCombust: true } }));
  assert.equal(burned.present, false);
  assert.equal(burned.status, 'weakened');
  assert.ok(burned.counterevidence.some(({ text }) => text.includes('深度日灼')));
  assert.equal(rescue(chart({ jupiter: { lon: 12, signIndex: 0 } })).present, true);
});

test('无流派的旧法达快照校验主副限与摘要，追问渲染默认流派', async () => {
  const result = await calculate('astrolabe', {
    birth: { ...birth, hour: 0 },
    question,
    flow: { reference: { kind: 'year', year: 2031 }, techniques: ['firdaria'] },
  });
  const follow = (value: unknown) => reprompt({ method: 'astrolabe', question, result: value as typeof result });
  const legacy = JSON.parse(JSON.stringify(result));
  delete legacy.data.basis.dayNightBasis;
  delete legacy.data.classicalDignities.scoring;
  delete legacy.data.classicalDignities.almutenFiguris.planetaryRulers?.dayNightBasis;
  const firdaria = legacy.data.flow.firdaria;
  delete firdaria.school;
  assert.match((await follow(legacy)).prompt.text, /Al-Biruni口径/);
  firdaria.summaryText = firdaria.summaryText.replace('［Al-Biruni口径］', '');
  assert.match((await follow(legacy)).prompt.text, /Al-Biruni口径/);
  for (const tamper of [
    { majorRuler: '土星' }, { subRuler: '火星' }, { majorEndAge: 80 },
    { subEndAge: 80 }, { ageYears: 80 }, { summaryText: '伪造摘要' },
  ]) {
    const changed = structuredClone(legacy);
    Object.assign(changed.data.flow.firdaria, tamper);
    await assert.rejects(() => follow(changed), /不一致/);
  }
  firdaria.summaryText = firdaria.summaryText.replace(`，${firdaria.subStartAge}–${firdaria.subEndAge} 岁）`, '）');
  delete firdaria.subStartAge;
  delete firdaria.subEndAge;
  assert.match((await follow(legacy)).prompt.text, /Al-Biruni口径/);
});

test('晨昏窄窗分别采用太阳中心和视太阳上缘，高纬保持昼夜盘与缺弧状态', async () => {
  const equinox = jd(Date.parse('2026-03-20T00:00:00Z'));
  const toIso = (time: number) => new Date(Math.round((time - 2_440_587.5) * dayMs)).toISOString();
  const dawn = riseSet(embeddedEphemeris, 'sun', equinox, 0, 0, 'rise')! + 1 / 1440;
  const dusk = riseSet(embeddedEphemeris, 'sun', equinox, 0, 0, 'set')! - 1 / 1440;
  for (const time of [dawn, dusk]) {
    const { data, summary } = await calculate('astrolabe', { birth: atUtc(toIso(time)), question });
    assert.deepEqual(JSON.parse(JSON.stringify(summary)).dayNightBasis, {
      natal: 'geometric-sun-center', planetaryHour: 'apparent-sun-upper-limb',
    });
    assert.equal(data.basis.dayChart, false);
    assert.equal(data.basis.dayNightBasis, 'geometric-sun-center');
    assert.equal(solarPlanetaryHour(embeddedEphemeris, time, 0, 0)?.kind, 'day');
    assert.equal(data.classicalDignities.almutenFiguris.planetaryRulers?.dayNightBasis, 'apparent-sun-upper-limb');
    assert.equal(data.classicalDignities.scoring.weights.peregrine, -5);
  }
  for (const [iso, day] of [['2026-06-21T12:00:00Z', true], ['2026-12-21T12:00:00Z', false]] as const) {
    const { data } = await calculate('astrolabe', { birth: atUtc(iso, 80), question });
    assert.equal(data.basis.dayChart, day);
    assert.equal(data.classicalDignities.almutenFiguris.planetaryRulers, null);
  }
});

test('精确有理数网格覆盖全部 Tone 边界及其最近左右值', () => {
  const expected = (index: number) => {
    const tone = (index + 64 * 216) % (64 * 216);
    return `${RAVE_MANDALA_ORDER[Math.floor(tone / 216)]}.${Math.floor(tone / 36) % 6 + 1}.${Math.floor(tone / 6) % 6 + 1}.${tone % 6 + 1}`;
  };
  const bits = new DataView(new ArrayBuffer(8));
  const neighbor = (value: number, direction: bigint) => {
    if (value === 0) return Number(direction) * Number.MIN_VALUE;
    bits.setFloat64(0, value);
    bits.setBigUint64(0, bits.getBigUint64(0) + direction);
    return bits.getFloat64(0);
  };
  for (let i = 0; i < 64 * 216; i++) {
    const angle = ((302 * 192 + i * 5) % (360 * 192)) / 192;
    for (const [longitude, toneIndex] of [[angle, i], [neighbor(angle, -1n), i - 1], [neighbor(angle, 1n), i]]) {
      const { gate, line, color, tone } = longitudeToGateSubstructure(longitude);
      assert.equal(`${gate}.${line}.${color}.${tone}`, expected(toneIndex), `边界 ${i}，黄经 ${longitude}`);
    }
    assert.equal(longitudeToGateSubstructure(angle).base, 1);
  }
});

const realLongitude = (body: ReturnBody, time: number) => embeddedEphemeris.longitude(body, jd(time));

test('土星停驻的数秒双穿越在索引和逐段扫描中均保留', () => {
  const station = Date.parse('2024-06-29T19:06:38.834Z');
  const target = realLongitude('saturn', station) - 1.2e-11;
  const from = station - 20_000, to = station + 20_000;
  assert.ok(realLongitude('saturn', from) < target && realLongitude('saturn', to) < target);
  assert.ok(realLongitude('saturn', station) > target);
  for (const indexed of [false, true]) {
    const { passes } = findExactLongitudePasses('saturn', target, from, to, realLongitude, 1, indexed);
    assert.deepEqual(passes.map(({ direction }) => direction), ['direct', 'retrograde']);
    assert.ok(passes[0].exactTimeMs < station && passes[1].exactTimeMs > station);
    assert.ok(passes.every(({ longitude }) => Math.abs(longitude - target) < 1e-12));
  }
});

test('没有包络依据的索引格交给逐段扫描，首尾索引格有审计覆盖', () => {
  for (const time of [OUTER_START_MS, OUTER_END_MS]) {
    const windows = findOuterPlanetWindows('saturn', time, time, realLongitude('saturn', time));
    assert.equal(windows.length, 1);
    assert.equal(windows[0].scanRequired, undefined);
  }
  // Simulate a generated cell whose envelope byte is explicitly unverified.
  const packed = OUTER_EPHEMERIS_TABLE.chiron as { envelopes?: string };
  const savedEnvelope = packed.envelopes;
  packed.envelopes = 'AA==';
  try {
    const from = Date.UTC(2024, 0, 1), to = from + 3 * dayMs;
    const target = realLongitude('chiron', from + dayMs);
    const windows = findOuterPlanetWindows('chiron', from, to, target);
    assert.ok(windows.length > 0 && windows.every(({ scanRequired }) => scanRequired === true));
    assert.deepEqual(findExactLongitudePasses('chiron', target, from, to, realLongitude, 1, true),
      findExactLongitudePasses('chiron', target, from, to, realLongitude));
  } finally {
    if (savedEnvelope === undefined) delete packed.envelopes;
    else packed.envelopes = savedEnvelope;
  }
});
