import assert from 'node:assert/strict';
import test from 'node:test';
import type { Engine } from 'caelus';
import { calculate, reprompt } from '../src/core';
import { packRepromptToken } from '../src/compact';
import { buildDerivedChartSummary } from '../src/systems/astrology/advanced';
import { embeddedEphemeris } from '../src/systems/astrology/ephemeris';
import { toBaselineQizhengChart } from '../src/systems/qizheng';
import { detectQizhengPatterns } from '../src/systems/qizheng/patterns';

test('R7-1: 整宫制衍生盘（Davison/Marks）消除 239.99999999999997° 宫头漂移并兼容旧版追问', async () => {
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

  const token = await packRepromptToken({ ...current, data: legacySnapshot });
  const followed = await reprompt({ method: 'astrolabe-synastry', repromptToken: token, question: '追问整宫宫头' });
  assert.ok(followed.prompt.text.includes('【问题】'));

  const tampered = JSON.parse(JSON.stringify(legacySnapshot)) as typeof legacySnapshot;
  tampered.davison!.houses[0]!.longitude = 123;
  const tamperedToken = await packRepromptToken({ ...current, data: tampered });
  await assert.rejects(() => reprompt({
    method: 'astrolabe-synastry',
    repromptToken: tamperedToken,
    question: '追问',
  }), { code: 'REPROMPT_SNAPSHOT_TAMPERED' });
});

test('R7-2: 七政旧版基线快照恢复恩星拱命/五星朝拱/火罗夹命历史格局规则并拒绝篡改', async () => {
  const birth = {
    year: 1933, month: 4, day: 16, hour: 6, minute: 30, second: 0,
    latitude: 43, longitude: -90, timezone: -9,
  };
  const current = await calculate('qizheng', { question: '格局特征', birth });
  const currentData = current.data as Awaited<ReturnType<typeof calculate<'qizheng'>>>['data'] & {
    patterns: Array<{ id: string; name: string; matched: boolean; evidence: string[] }>;
  };
  assert.equal(currentData.patterns.some((p) => p.id === 'en_star_guard_ming'), false);

  const baselineData = JSON.parse(JSON.stringify(toBaselineQizhengChart(currentData))) as typeof currentData;
  assert.equal(baselineData.patterns.some((p) => p.id === 'en_star_guard_ming' && p.name === '恩星拱命'), true);

  const token = await packRepromptToken({ ...current, data: baselineData });
  const followed = await reprompt({ method: 'qizheng', repromptToken: token, question: '复核格局' });
  assert.ok(followed.prompt.text.includes('【问题】'));

  const tampered = JSON.parse(JSON.stringify(baselineData)) as typeof baselineData;
  tampered.patterns = tampered.patterns.filter((p) => p.id !== 'en_star_guard_ming');
  const tamperedToken = await packRepromptToken({ ...current, data: tampered });
  await assert.rejects(() => reprompt({
    method: 'qizheng',
    repromptToken: tamperedToken,
    question: '复核格局',
  }), { code: 'REPROMPT_SNAPSHOT_TAMPERED' });

  // 另验五星朝拱（4 星）与火罗夹命（非火罗双煞）的旧版兼容性
  const syntheticPalaces = [
    { palace: '命宫', signBranch: '午' },
    { palace: '相貌', signBranch: '未' },
    { palace: '官禄', signBranch: '卯' },
    { palace: '福德', signBranch: '申' },
    { palace: '兄弟', signBranch: '巳' },
  ];
  const syntheticStars = [
    { name: '太阳', longitude: 120, signBranch: '午', palace: '命宫', xiu: '柳', retrograde: false },
    { name: '木星', longitude: 122, signBranch: '午', palace: '命宫', xiu: '柳', retrograde: false },
    { name: '金星', longitude: 125, signBranch: '午', palace: '命宫', xiu: '柳', retrograde: false },
    { name: '水星', longitude: 128, signBranch: '午', palace: '命宫', xiu: '柳', retrograde: false },
    { name: '土星', longitude: 130, signBranch: '午', palace: '命宫', xiu: '柳', retrograde: false },
    { name: '火星', longitude: 275, signBranch: '丑', palace: '疾厄', xiu: '斗', retrograde: false },
    { name: '计都', longitude: 95, signBranch: '未', palace: '相貌', xiu: '井', retrograde: false },
    { name: '月孛', longitude: 155, signBranch: '巳', palace: '兄弟', xiu: '张', retrograde: false },
  ];
  const basePatternInput = {
    stars: syntheticStars,
    palaces: syntheticPalaces,
    daylight: true,
    mingZhu: '太阳',
    mingDu: { duZhu: '太阳', xiu: '柳', signBranch: '午' },
    transforms: [],
    shensha: [],
    voidBranches: ['戌', '亥'] as const,
  };
  const legacyPatterns = detectQizhengPatterns({ ...basePatternInput, legacy: true }).filter((p) => p.matched);
  assert.equal(legacyPatterns.some((p) => p.id === 'five_planets_gathering' && p.grade === 'medium'), true);
  assert.equal(legacyPatterns.some((p) => p.id === 'four_planets_gathering'), false);
  assert.equal(
    legacyPatterns.some((p) => p.id === 'fire_rahu_flank_ming' && p.evidence[0] === '煞曜分占命宫两邻'),
    true,
  );
  assert.equal(legacyPatterns.some((p) => p.id === 'double_malefics_flank_ming'), false);
});
