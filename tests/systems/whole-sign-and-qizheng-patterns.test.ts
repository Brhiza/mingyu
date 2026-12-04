import assert from 'node:assert/strict';
import test from 'node:test';
import type { Engine } from 'caelus';
import { calculate, reprompt } from '../../src/core';
import { packRepromptToken } from '../../src/core/compact';
import { buildDerivedChartSummary } from '../../src/systems/astrology/advanced';
import { embeddedEphemeris } from '../../src/systems/astrology/ephemeris';

test('整宫制衍生盘（Davison/Marks）消除 239.99999999999997° 宫头漂移并验证当前盘面', async () => {
  const baseChart = embeddedEphemeris.chartAt(2451545.0, 39.9, 116.4, {
    houseSystem: 'whole_sign',
    zodiac: 'tropical',
  });
  const driftingEngine: Engine = {
    ...embeddedEphemeris,
    chartAt: () => ({
      ...baseChart,
      houseSystemRequested: 'whole_sign',
      houseSystem: 'whole_sign',
      angles: { ...baseChart.angles, asc: 245 },
      cusps: [240, 270, 300, 330, 0, 30, 60, 90, 120, 150, 180, 210].map((deg) =>
        deg === 240 ? 239.99999999999997 : deg,
      ),
    }),
  };

  for (const legacyHouses of [false, true] as const) {
    const summary = buildDerivedChartSummary(
      '整宫边界盘',
      2451545.0,
      { latitude: 39.9, longitude: 116.4, isAntipodalDegenerate: false, warning: null },
      'whole_sign',
      'tropical',
      driftingEngine,
      legacyHouses,
    );
    assert.equal(summary.houses[0]?.longitude, 240);
    assert.equal(summary.houses[0]?.sign, '射手');
    assert.equal(summary.houses[0]?.degreeInSign, 0);
    for (const house of summary.houses) {
      assert.equal(house.degreeInSign, 0);
      assert.equal(house.longitude % 30, 0);
    }
  }

  const input = {
    question: '整宫制关系走向',
    person1: { year: 1990, month: 5, day: 15, hour: 14, minute: 30, latitude: 39.9, longitude: 116.4, timezone: 8 },
    person2: { year: 1992, month: 8, day: 12, hour: 9, minute: 0, latitude: 31.2, longitude: 121.5, timezone: 8 },
    options: { houseSystem: 'whole_sign' as const, includeComposite: false, includeDavison: true, includeMarks: true },
  };
  const current = await calculate('astrolabe-synastry', input);
  const currentData = current.data as {
    davison?: { houseSystemRequested?: string; houses: Array<{ degreeInSign: number; longitude: number }> };
    marks?: {
      person1ToPerson2: { houseSystemRequested?: string; houses: Array<{ degreeInSign: number; longitude: number }> };
      person2ToPerson1: { houseSystemRequested?: string; houses: Array<{ degreeInSign: number; longitude: number }> };
    };
  };
  for (const derived of [
    currentData.davison!,
    currentData.marks!.person1ToPerson2,
    currentData.marks!.person2ToPerson1,
  ]) {
    for (const house of derived.houses) {
      assert.equal(house.degreeInSign, 0);
      assert.equal(house.longitude % 30, 0);
    }
  }

  const legacySnapshot = JSON.parse(JSON.stringify(currentData)) as typeof currentData;
  delete legacySnapshot.davison?.houseSystemRequested;
  delete legacySnapshot.marks?.person1ToPerson2.houseSystemRequested;
  delete legacySnapshot.marks?.person2ToPerson1.houseSystemRequested;

  const token = await packRepromptToken(current);
  const followed = await reprompt({ method: 'astrolabe-synastry', repromptToken: token, question: '追问整宫宫头' });
  assert.ok(followed.prompt.text.includes('【问题】'));

  const tampered = JSON.parse(JSON.stringify(currentData)) as typeof currentData;
  tampered.davison!.houses[0]!.longitude = 123;
  const tamperedToken = await packRepromptToken({ ...current, data: tampered });
  await assert.rejects(() => reprompt({
    method: 'astrolabe-synastry',
    repromptToken: tamperedToken,
    question: '追问',
  }), { code: 'REPROMPT_SNAPSHOT_TAMPERED' });
});
