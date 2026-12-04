import assert from 'node:assert/strict';
import test from 'node:test';
import { DEG, gast } from 'caelus';
import { calculate } from '../../src/core';
import { embeddedEphemeris } from '../../src/systems/astrology/ephemeris';
import { solarDayNightArc } from '../../src/systems/astrology/planetary-hour';
import { ASHTAKAVARGA_PLANETS, type AshtakavargaPlanet } from '../../src/systems/vedic/ashtakavarga';
import { calculateShadbala, type ShadbalaInput } from '../../src/systems/vedic/shadbala';

function makeShadbalaInput(overrides: Partial<ShadbalaInput> = {}): ShadbalaInput {
  return {
    planets: {
      sun: { lon: 10, speed: 1, dec: 4 },
      moon: { lon: 10, speed: 13.2, dec: 4 },
      mars: { lon: 40, speed: 0.524, dec: 12 },
      mercury: { lon: 20, speed: 1.1, dec: 8 },
      jupiter: { lon: 70, speed: 0.0831, dec: 18 },
      venus: { lon: 350, speed: 1.2, dec: -4 },
      saturn: { lon: 300, speed: 0.0335, dec: -15 },
    },
    navamshaSigns: { sun: 3, moon: 3, mars: 1, mercury: 4, jupiter: 9, venus: 8, saturn: 10 },
    ascendant: 0,
    midheaven: 270,
    julianDay: 2460409.2625,
    longitude: 0,
    apparentSolarHour: 18,
    nodes: { rahu: 10, ketu: 190 },
    moonLatitude: 0,
    solarArc: null,
    eclipseAtBirth: null,
    ...overrides,
  };
}

const drikOf = (result: ReturnType<typeof calculateShadbala>, planet: AshtakavargaPlanet) =>
  result.ranking.find((entry) => entry.key === planet)!.components.drik;

test('Shadbala 食相扣分只作用在受食曜（日食仅扣太阳，月食仅扣月亮）', () => {
  const solarBaseInput = makeShadbalaInput({ eclipseAtBirth: null });
  const solarBase = calculateShadbala(solarBaseInput);
  const solarEclipse = calculateShadbala({ ...solarBaseInput, eclipseAtBirth: 'solar' });
  assert.equal(drikOf(solarEclipse, 'sun'), drikOf(solarBase, 'sun') - 15);
  assert.ok(Math.abs(drikOf(solarEclipse, 'moon') - drikOf(solarBase, 'moon')) <= 1e-12);

  const lunarBaseInput = makeShadbalaInput({
    planets: {
      ...makeShadbalaInput().planets,
      moon: { lon: 190, speed: 13.2, dec: -4 },
    },
    navamshaSigns: { sun: 3, moon: 9, mars: 1, mercury: 4, jupiter: 9, venus: 8, saturn: 10 },
    apparentSolarHour: 0,
    eclipseAtBirth: null,
  });
  const lunarBase = calculateShadbala(lunarBaseInput);
  const lunarEclipse = calculateShadbala({ ...lunarBaseInput, eclipseAtBirth: 'lunar' });
  assert.equal(drikOf(lunarEclipse, 'moon'), drikOf(lunarBase, 'moon') - 15);
  assert.ok(Math.abs(drikOf(lunarEclipse, 'sun') - drikOf(lunarBase, 'sun')) <= 1e-12);
});

test('2024-04-08 日全食真实印占盘中月亮相位力不再被误扣 15 Virupas', async () => {
  const iso = '2024-04-08T18:18:00Z';
  const res = await calculate('vedic', {
    birth: { year: 2024, month: 4, day: 8, hour: 18, minute: 18, second: 0, latitude: 0, longitude: 0, timezone: 0 },
    question: '日全食印占六力核对',
    referenceTime: '2026-06-15T12:00:00Z',
  });
  assert.equal(res.data.shadbala.phase.eclipse?.kind, 'solar');

  const jdUt = Date.parse(iso) / 86_400_000 + 2_440_587.5;
  const chart = embeddedEphemeris.chartAt(jdUt, 0, 0, {
    houseSystem: 'whole_sign',
    zodiac: 'sidereal:lahiri',
    aspects: {},
  });
  const navamshaSigns = Object.fromEntries(
    ASHTAKAVARGA_PLANETS.map((k) => [k, res.data.grahas[k].d9SignIndex]),
  ) as Record<AshtakavargaPlanet, number>;
  const apparentSolarHour = ((((gast(embeddedEphemeris.data, jdUt) / DEG - chart.bodies.sun.ra + 180) % 360) + 360) % 360) / 15;
  const withoutEclipse = calculateShadbala({
    planets: chart.bodies,
    navamshaSigns,
    ascendant: chart.angles.asc,
    midheaven: chart.angles.mc,
    julianDay: jdUt,
    longitude: 0,
    apparentSolarHour,
    nodes: { rahu: res.data.grahas.rahu.lon, ketu: res.data.grahas.ketu.lon },
    moonLatitude: chart.bodies.moon.lat,
    solarArc: solarDayNightArc(embeddedEphemeris, jdUt, 0, 0),
    eclipseAtBirth: null,
  });

  assert.ok(Math.abs(drikOf(res.data.shadbala, 'moon') - drikOf(withoutEclipse, 'moon')) <= 1e-12);
  assert.ok(Math.abs(drikOf(res.data.shadbala, 'sun') - (drikOf(withoutEclipse, 'sun') - 15)) <= 1e-12);
});
