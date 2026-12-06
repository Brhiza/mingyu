import assert from 'node:assert/strict';
import test from 'node:test';
import { calculate } from '../../src/core';
import { DomainError } from '../../src/core/domain-error-base';
import { astrolabeIndependent, buildAstrolabePromptMeta } from '../../src/systems/astrolabe';
import { astrolabeRange, buildAstrolabeRangePromptMeta } from '../../src/systems/astrolabe-range';
import { astrolabeSynastryIndependent, buildAstrolabeSynastryPromptMeta } from '../../src/systems/astrolabe-synastry';
import { buildHumanDesignPromptMeta, humanDesign } from '../../src/systems/human-design';
import { buildQizhengPromptMeta, qizheng } from '../../src/systems/qizheng';
import { buildQizhengRangePromptMeta, qizhengRange } from '../../src/systems/qizheng-range';
import { buildSuyaoPromptMeta, suyao } from '../../src/systems/suyao';
import { buildVedicPromptMeta, vedic } from '../../src/systems/vedic';
import { estimateDeltaTSeconds } from '../../src/systems/astronomy/delta-t';
import { trueSolarTime } from '../../src/systems/astronomy/true-solar';
import { normalizeVedicReferenceTime } from '../../src/systems/vedic/ephemeris-range';
import { embeddedEphemeris } from '../../src/systems/astrology/ephemeris';
import { westernChartAt } from '../../src/systems/astrology/geometry';
import { timestampToJulianDay } from '../../src/systems/astronomy/ephemeris';
import { positionsAt } from '../../src/systems/qizheng/positions';
import { qizhengDignityStates } from '../../src/systems/qizheng/tradition';
import { isMoolatrikona } from '../../src/systems/vedic/constants';

test('P0-1 印占尊贵：水星处女20°-30°为入庙非曜升，月亮金牛3°-30°与水星处女15°-20°为根本三方', async () => {
  // BPHS 3.51-54 boundary checks
  assert.equal(isMoolatrikona('moon', 1, 2.99), false);
  assert.equal(isMoolatrikona('moon', 1, 3.0), true);
  assert.equal(isMoolatrikona('moon', 1, 3.5), true);
  assert.equal(isMoolatrikona('mercury', 5, 14.99), false);
  assert.equal(isMoolatrikona('mercury', 5, 15.0), true);
  assert.equal(isMoolatrikona('mercury', 5, 15.5), true);
  assert.equal(isMoolatrikona('mercury', 5, 20.0), false);

  // Live ephemeris repro: 2024-10-08T12:00Z Mercury is ~27.1° sidereal Virgo -> 'own' (入庙本垣), NOT 'exalted'
  const res = await calculate('vedic', {
    question: '本命分析',
    birth: { year: 2024, month: 10, day: 8, hour: 12, minute: 0, timezone: 0, latitude: 28.61, longitude: 77.21 },
  });
  const mercury = res.data.grahas.mercury;
  assert.equal(mercury.signIndex, 5);
  assert.ok(mercury.signDeg >= 20 && mercury.signDeg < 30, `Mercury Virgo deg=${mercury.signDeg}`);
  assert.equal(mercury.dignityState, 'own');
  assert.equal(mercury.dignityZh, '入庙本垣');

  // Live ephemeris repro: 2024-09-28T12:00Z Mercury is ~10.1° sidereal Virgo -> 'exalted'
  const exaltedRes = await calculate('vedic', {
    question: '本命分析',
    birth: { year: 2024, month: 9, day: 28, hour: 12, minute: 0, timezone: 0, latitude: 28.61, longitude: 77.21 },
  });
  assert.equal(exaltedRes.data.grahas.mercury.signIndex, 5);
  assert.ok(exaltedRes.data.grahas.mercury.signDeg < 15);
  assert.equal(exaltedRes.data.grahas.mercury.dignityState, 'exalted');

  // Live ephemeris repro: 2024-10-01T18:00Z Mercury is ~15.8° sidereal Virgo -> 'moolatrikona'
  const moolaRes = await calculate('vedic', {
    question: '本命分析',
    birth: { year: 2024, month: 10, day: 1, hour: 18, minute: 0, timezone: 0, latitude: 28.61, longitude: 77.21 },
  });
  assert.equal(moolaRes.data.grahas.mercury.signIndex, 5);
  assert.ok(moolaRes.data.grahas.mercury.signDeg >= 15 && moolaRes.data.grahas.mercury.signDeg < 20);
  assert.equal(moolaRes.data.grahas.mercury.dignityState, 'moolatrikona');
});

test('P0-2 卜卦焦伤须同星座，日光下容许度对齐 Lilly 17°', async () => {
  const horary = { latitude: 51.5, longitude: 0 };
  // 2024-02-19T12:00Z: Mercury ~23.3° Aquarius, Sun ~0.3° Pisces (separation ~7.0°, different signs -> under_beams, NOT combust)
  const crossSign = await calculate('horary', { question: '能成吗', divinationTime: '2024-02-19T12:00:00Z', horary });
  assert.notEqual(crossSign.data.planets.mercury.signIndex, crossSign.data.planets.sun.signIndex);
  assert.equal(crossSign.data.planets.mercury.solarCondition, 'under_beams');

  // 2024-02-26T12:00Z: Mercury ~5.1° Pisces, Sun ~7.4° Pisces (same sign, separation ~2.3° -> combust)
  const sameSign = await calculate('horary', { question: '能成吗', divinationTime: '2024-02-26T12:00:00Z', horary });
  assert.equal(sameSign.data.planets.mercury.signIndex, sameSign.data.planets.sun.signIndex);
  assert.equal(sameSign.data.planets.mercury.solarCondition, 'combust');

  // 2024-03-18T12:00Z: separation ~16.59° -> under_beams under Lilly's 17° orb; 2024-03-19T12:00Z: ~17.14° -> null
  const beams16 = await calculate('horary', { question: '能成吗', divinationTime: '2024-03-18T12:00:00Z', horary });
  assert.equal(beams16.data.planets.mercury.solarCondition, 'under_beams');
  const clear17 = await calculate('horary', { question: '能成吗', divinationTime: '2024-03-19T12:00:00Z', horary });
  assert.equal(clear17.data.planets.mercury.solarCondition, null);
});

test('P0-3 & P1-2 高纬普拉西德保持恒星黄道一致，极圈以上诚实披露回退整宫制', async () => {
  const jd = timestampToJulianDay(Date.parse('2024-06-21T12:00:00Z'));
  const trop = westernChartAt(embeddedEphemeris, jd, 66.2, 20, { houseSystem: 'placidus', zodiac: 'tropical', aspects: {} });
  const sid = westernChartAt(embeddedEphemeris, jd, 66.2, 20, { houseSystem: 'placidus', zodiac: 'sidereal:lahiri', aspects: {} });
  assert.equal(trop.houseSystem, 'placidus');
  assert.equal(sid.houseSystem, 'placidus');
  const ayanamsa = (trop.angles.mc - sid.angles.mc + 360) % 360;
  assert.ok(ayanamsa > 24 && ayanamsa < 25, `expected Lahiri ayanamsa ~24.2°, got ${ayanamsa}`);
  for (let i = 0; i < 12; i++) {
    const diff = (trop.cusps[i] - sid.cusps[i] + 360) % 360;
    assert.ok(Math.abs(diff - ayanamsa) < 1e-6, `cusp ${i + 1} diff ${diff} vs ayanamsa ${ayanamsa}`);
  }

  // Above polar circle (67°N): Caelus falls back Placidus -> whole_sign, fallbackReason must be populated and surfaced
  const polar = westernChartAt(embeddedEphemeris, jd, 67.0, 20, { houseSystem: 'placidus', zodiac: 'tropical', aspects: {} });
  assert.equal(polar.houseSystem, 'whole_sign');
  assert.match(polar.fallbackReason ?? '', /普拉西德.*不可用.*整宫/);

  // Solar Return prompt must render houseFallbackReason
  const sr = await calculate('astrolabe', {
    question: '今年返照如何',
    birth: { year: 1990, month: 5, day: 15, hour: 14, minute: 30, latitude: 39.9, longitude: 116.4, timezone: 8 },
    flow: { reference: { kind: 'year', year: 2026 }, techniques: ['solar-return'], solarReturnLocation: { latitude: 68.0, longitude: 20.0 } },
  });
  assert.equal(sr.data.flow.solarReturn.status, 'calculated');
  assert.ok(sr.data.flow.solarReturn.charts.every((c: { houseFallbackReason?: string }) => Boolean(c.houseFallbackReason)));
  assert.match(sr.prompt.text, /普拉西德.*不可用.*整宫/);

  // Davison / Marks prompt must render houseSystemFallbackReason
  const syn = await calculate('astrolabe-synastry', {
    question: '合盘如何',
    person1: { year: 1990, month: 5, day: 15, hour: 12, minute: 0, latitude: 68.0, longitude: 20.0, timezone: 2 },
    person2: { year: 1991, month: 6, day: 20, hour: 12, minute: 0, latitude: 68.5, longitude: 21.0, timezone: 2 },
    options: { houseSystem: 'placidus', includeDavison: true, includeMarks: true },
  });
  assert.match(syn.data.davison.houseSystemFallbackReason ?? '', /普拉西德.*不可用.*整宫/);
  assert.match(syn.prompt.text, /【时空盘（Davison）】[\s\S]*普拉西德.*不可用.*整宫/);
});

test('P1-1 七政出生范围分支差异速览输出地支命身宫与太阴落宫', async () => {
  // Crosses an hour branch boundary (12:59:59 -> 13:00:00) so at least 2 branches appear
  const res = await calculate('qizheng-range', {
    question: '范围差异',
    birth: { year: 2024, month: 2, day: 19, hour: 12, minute: 59, second: 59, latitude: 39.9, longitude: 116.4, timezone: 8 },
    range: { start: '2024-02-19T12:59:59+08:00', end: '2024-02-19T13:00:02+08:00', pageSize: 3 },
  });
  assert.ok(res.data.branches.length >= 2);
  const block = res.prompt.text.split('【分支差异速览】')[1].split(/\n\n【/)[0];
  assert.match(block, /命宫[子丑寅卯辰巳午未申酉戌亥]、身宫[子丑寅卯辰巳午未申酉戌亥]/);
  assert.doesNotMatch(block, /命宫\d+、身宫\d+/);
  assert.match(block, /太阴在[子丑寅卯辰巳午未申酉戌亥]宫/);
});

test('P1-3 & P2-2 七政洞微大限按实足年龄连续推进、无性别行限可用、交点顺逆与失陷统一', async () => {
  // Dec 31 birth -> Jan 1 next day (1 day elapsed) must NOT jump 1 full year in DongWei major limit
  const dec31 = { year: 2024, month: 12, day: 31, hour: 12, minute: 0, second: 0, latitude: 39.9, longitude: 116.4, timezone: 8 };
  const atBirth = await calculate('qizheng', { question: '看行限', birth: dec31, flow: { kind: 'instant', at: '2024-12-31T04:00:00Z' } });
  const nextDay = await calculate('qizheng', { question: '看行限', birth: dec31, flow: { kind: 'instant', at: '2025-01-01T04:00:00Z' } });
  assert.ok(atBirth.data.timeLords && nextDay.data.timeLords);
  assert.equal(atBirth.data.timeLords.elapsedAgeYears, 0);
  assert.ok(nextDay.data.timeLords.elapsedAgeYears > 0 && nextDay.data.timeLords.elapsedAgeYears < 0.01);
  assert.ok(
    Math.abs(nextDay.data.timeLords.currentMajorLimit.effectiveAge - nextDay.data.timeLords.elapsedAgeYears) < 1e-4,
    'effectiveAge should advance continuously by ~1/365 year, not jump by 1 full year on Jan 1',
  );

  // Rahu/Ketu retrograde flag populated for both mean and true node
  const meanPos = positionsAt(Date.parse('2024-01-01T00:00:00Z'), { nodeModel: 'mean' });
  assert.equal(meanPos.find((p) => p.name === '罗睺(火余)')?.retrograde, true);
  assert.equal(meanPos.find((p) => p.name === '计都(土余)')?.retrograde, true);
  const truePos = positionsAt(Date.parse('2026-05-23T12:00:00Z'), { nodeModel: 'true' });
  assert.equal(typeof truePos.find((p) => p.name === '罗睺(火余)')?.retrograde, 'boolean');
  assert.equal(
    truePos.find((p) => p.name === '罗睺(火余)')?.retrograde,
    truePos.find((p) => p.name === '计都(土余)')?.retrograde,
  );

  // Western fall signs consistently populated across all 7 classical planets
  assert.deepEqual(qizhengDignityStates('金', '巳'), ['fall']);
  assert.deepEqual(qizhengDignityStates('火', '未'), ['fall']);
  assert.deepEqual(qizhengDignityStates('木', '丑'), ['fall']);
  assert.deepEqual(qizhengDignityStates('土', '戌'), ['fall']);
});

test('P2-1 西洋星盘诚实披露本命与行运容许度强度阈值，且热路径缓存保持写隔离', async () => {
  const birth = { year: 1990, month: 5, day: 15, hour: 14, minute: 30, latitude: 39.9, longitude: 116.4, timezone: 8 };
  const a1 = await calculate('astrolabe', {
    question: '看本命与行运',
    birth,
    flow: { reference: { kind: 'year', year: 2026 }, techniques: ['transit', 'solar-return'] },
  });
  assert.match(a1.prompt.text, /强度 >= 30/);
  assert.match(a1.prompt.text, /强度 >= 35/);

  // Mutating returned astrolabe / solar-return arrays must NOT poison cached copy
  const origLon = a1.data.points[0].longitude;
  const origSrLon = a1.data.flow.solarReturn.charts[0].points[0].longitude;
  a1.data.points[0].longitude = -999;
  a1.data.flow.solarReturn.charts[0].points[0].longitude = -999;
  const a2 = await calculate('astrolabe', {
    question: '看本命与行运',
    birth,
    flow: { reference: { kind: 'year', year: 2026 }, techniques: ['transit', 'solar-return'] },
  });
  assert.equal(a2.data.points[0].longitude, origLon);
  assert.equal(a2.data.flow.solarReturn.charts[0].points[0].longitude, origSrLon);

  // Mutating returned qizheng natal stars must NOT poison cached natal copy
  const q1 = await calculate('qizheng', { question: '看流曜', birth, flow: { kind: 'year', year: 2026 } });
  const origStarLon = q1.data.stars[0].longitude;
  q1.data.stars[0].longitude = -999;
  const q2 = await calculate('qizheng', { question: '看流曜', birth, flow: { kind: 'year', year: 2027 } });
  assert.equal(q2.data.stars[0].longitude, origStarLon);

  // Mutating returned human-design chart must NOT poison cached single chart
  const hd1 = await calculate('human-design', { question: '人类图', birth, referenceTime: '2026-06-15T12:00:00Z' });
  const origGate = hd1.data.personality[0].gate;
  hd1.data.personality[0].gate = -1;
  const hd2 = await calculate('human-design', { question: '人类图', birth, referenceTime: '2026-06-15T12:00:01Z' });
  assert.equal(hd2.data.personality[0].gate, origGate);
});

test('Wave B：八大引擎类型化 promptMeta 准确且不泄漏至公开返回，用户输入校验抛出 DomainError(400)', async () => {
  const birth = { year: 1990, month: 5, day: 15, hour: 14, minute: 30, second: 0, latitude: 39.9, longitude: 116.4, timezone: 8 };
  const ab = await astrolabeIndependent({ question: '测试', birth, flow: { reference: { kind: 'year', year: 2026 }, techniques: ['transit'] } });
  assert.deepEqual(ab.promptMeta, buildAstrolabePromptMeta(ab.data));
  assert.equal(ab.promptMeta.hasTiming, true);
  assert.equal(ab.promptMeta.isPaginated, false);

  const abr = await astrolabeRange({
    question: '测试', birth,
    range: { start: '1990-05-15T14:30:00+08:00', end: '1990-05-15T14:30:02+08:00', pageSize: 2 },
  });
  assert.deepEqual(abr.promptMeta, buildAstrolabeRangePromptMeta(abr.data));
  assert.equal(abr.promptMeta.uncertainTime, true);
  assert.equal(abr.promptMeta.isPaginated, false);
  const abrPartial = await astrolabeRange({
    question: '测试', birth,
    range: { start: '1990-05-15T14:30:00+08:00', end: '1990-05-15T14:30:02+08:00', pageSize: 1 },
  });
  assert.equal(abrPartial.promptMeta.isPaginated, true);

  const abs = await astrolabeSynastryIndependent({ question: '测试', person1: birth, person2: { ...birth, year: 1992 }, referenceTime: '2026-06-01T00:00:00Z' });
  assert.deepEqual(abs.promptMeta, buildAstrolabeSynastryPromptMeta(abs.data));
  assert.equal(abs.promptMeta.hasTiming, true);

  const qz = await qizheng({ question: '测试', birth, flow: { kind: 'year', year: 2026 } });
  assert.deepEqual(qz.promptMeta, buildQizhengPromptMeta(qz.data));
  assert.equal(qz.promptMeta.hasTiming, true);

  const qzr = await qizhengRange({
    question: '测试', birth, flow: { kind: 'year', year: 2026 },
    range: { start: '1990-05-15T14:30:00+08:00', end: '1990-05-15T14:30:02+08:00', pageSize: 2 },
  });
  assert.deepEqual(qzr.promptMeta, buildQizhengRangePromptMeta(qzr.data));
  assert.equal(qzr.promptMeta.uncertainTime, true);
  assert.equal(qzr.promptMeta.hasTiming, true);

  const vd = await vedic({ question: '测试', birth });
  assert.deepEqual(vd.promptMeta, buildVedicPromptMeta(vd.data));
  assert.equal(vd.promptMeta.hasTiming, true);

  const hd = await humanDesign({ question: '测试', birth });
  assert.deepEqual(hd.promptMeta, buildHumanDesignPromptMeta(hd.data));
  assert.equal(hd.promptMeta.uncertainTime, false);

  const sy = await suyao({ question: '测试', person1: birth, targetDate: { year: 2026, month: 6, day: 15 } });
  assert.deepEqual(sy.promptMeta, buildSuyaoPromptMeta(sy.data));
  assert.equal(sy.promptMeta.hasTiming, true);

  // Public calculate() strips ephemeral promptMeta
  const pub = await calculate('vedic', { question: '测试', birth }) as Record<string, unknown>;
  assert.equal('promptMeta' in pub, false);

  // DomainError migration checks
  assert.throws(() => estimateDeltaTSeconds(1800), (err: unknown) => err instanceof DomainError && err.code === 'INPUT_VALIDATION_ERROR' && err.status === 400);
  assert.throws(() => trueSolarTime(new Date(), 200), (err: unknown) => err instanceof DomainError && err.code === 'INPUT_VALIDATION_ERROR' && err.status === 400);
  assert.throws(() => normalizeVedicReferenceTime('1800-01-01T00:00:00Z'), (err: unknown) => err instanceof DomainError && err.code === 'INPUT_VALIDATION_ERROR' && err.status === 400);
  await assert.rejects(
    () => vedic({ question: '测试', birth: { ...birth, latitude: 90 } }),
    (err: unknown) => err instanceof DomainError && err.code === 'INPUT_VALIDATION_ERROR' && err.status === 400,
  );
  await assert.rejects(
    () => astrolabeIndependent({ question: '测试', birth: { ...birth, latitude: 90 } }),
    (err: unknown) => err instanceof DomainError && err.code === 'INPUT_VALIDATION_ERROR' && err.status === 400,
  );
});
