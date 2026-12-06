import test from 'node:test';
import assert from 'node:assert/strict';

import { astrolabeIndependent, buildAstrolabePromptMeta, calculateStandaloneNatal } from '../../src/systems/astrolabe';
import { scanAstrolabePeriod } from '../../src/systems/astrolabe-period';
import { astrolabeRange, buildAstrolabeRangePromptMeta } from '../../src/systems/astrolabe-range';
import { astrolabeSynastryIndependent } from '../../src/systems/astrolabe-synastry';
import { calculateAstrocartographySummary } from '../../src/systems/astrology/advanced';
import { timestampToJulianDay } from '../../src/systems/astronomy/ephemeris';
import { humanDesign } from '../../src/systems/human-design';
import { qizheng, buildQizhengPromptMeta } from '../../src/systems/qizheng';
import { qizhengRange, buildQizhengRangePromptMeta } from '../../src/systems/qizheng-range';
import { detectQizhengPatterns, type QizhengStarPlacement } from '../../src/systems/qizheng/patterns';
import { scanPeriodEvents } from '../../src/systems/qizheng/period-events';
import { evaluateAstrolabeSchoolAlgorithms } from '../../src/systems/school-algorithms/astrology';
import { suyao } from '../../src/systems/suyao';
import { vedic } from '../../src/systems/vedic';

test('P1-1 七政五星朝拱/四曜朝拱按逆十二宫偏移命中命/官/福/相而非田/兄/财', () => {
  const mk = (name: string, signBranch: string): QizhengStarPlacement => {
    const signIndex = '戌酉申未午巳辰卯寅丑子亥'.indexOf(signBranch);
    return { name, signBranch, palace: '', xiu: '毕', longitude: signIndex * 30 + 10, retrograde: false };
  };
  const base = {
    mingZhu: '火',
    mingDu: { duZhu: '火', xiu: '尾', signBranch: '戌' },
    palaces: [],
    daylight: false,
    transforms: [],
    shensha: [],
    voidBranches: [],
  };

  // 命宫=戌：官禄=丑(3)、福德=子(2)、相貌=亥(1) 应命中五星朝拱
  const goodStars = [mk('木星', '戌'), mk('火星', '丑'), mk('土星', '子'), mk('金星', '亥'), mk('水星', '丑')];
  const goodRes = detectQizhengPatterns({ ...base, stars: goodStars });
  assert.equal(goodRes.find((p) => p.id === 'five_planets_gathering')?.matched, true);

  // 命宫=戌：田宅=未(9)、兄弟=申(10)、财帛=酉(11) 不应误判为朝命/朝官
  const badStars = [mk('木星', '未'), mk('火星', '申'), mk('土星', '酉'), mk('金星', '未'), mk('水星', '申')];
  const badRes = detectQizhengPatterns({ ...base, stars: badStars });
  assert.equal(badRes.find((p) => p.id === 'five_planets_gathering')?.matched, false);
  assert.equal(badRes.find((p) => p.id === 'four_planets_gathering')?.matched, false);
});

test('P1-2 印占 Shadbala 月主/年主与日出日主口径一致（跨日出至06:00区间）', async () => {
  // 2024-01-01 05:50 悉尼(UTC+11)已日出(~05:47)，印占历日为周一 2024-01-01：日/月/年主均应为月亮
  const sydney = await vedic({
    question: '验证 Shadbala 日出月主年主',
    birth: { year: 2024, month: 1, day: 1, hour: 5, minute: 50, timezone: 11, latitude: -33.8688, longitude: 151.2093 },
  });
  assert.equal(sydney.data.shadbala.lords.vara, 'moon');
  assert.equal(sydney.data.shadbala.lords.masa, 'moon');
  assert.equal(sydney.data.shadbala.lords.varsha, 'moon');

  // 2024-01-01 07:30 伦敦(UTC+0)尚未日出(~08:06)，仍属周日 2023-12-31（日主太阳/月主金星/年主太阳）
  const londonPre = await vedic({
    question: '验证伦敦日出前',
    birth: { year: 2024, month: 1, day: 1, hour: 7, minute: 30, timezone: 0, latitude: 51.5074, longitude: -0.1278 },
  });
  assert.equal(londonPre.data.shadbala.lords.vara, 'sun');
  assert.equal(londonPre.data.shadbala.lords.masa, 'venus');
  assert.equal(londonPre.data.shadbala.lords.varsha, 'sun');

  // 2024-06-01 05:20 北京(UTC+8)已日出(~04:48)，印占历日为周六 2024-06-01：日主与月主均应为土星（而非五月水星）
  const beijing = await vedic({
    question: '验证北京六月初一日出后',
    birth: { year: 2024, month: 6, day: 1, hour: 5, minute: 20, timezone: 8, latitude: 39.9042, longitude: 116.4074 },
  });
  assert.equal(beijing.data.shadbala.lords.vara, 'saturn');
  assert.equal(beijing.data.shadbala.lords.masa, 'saturn');
});

test('P1-3 西洋合盘不对称容许度下保留对轴 4°–6° 拱相，且不产生同轴冗余重复', async () => {
  const syn = await astrolabeSynastryIndependent({
    person1: { year: 1990, month: 5, day: 15, hour: 10, minute: 30, timezone: 8, latitude: 39.9, longitude: 116.4 },
    person2: { year: 1992, month: 8, day: 20, hour: 14, minute: 15, timezone: 8, latitude: 31.2, longitude: 121.5 },
    options: { maxAspects: 200 },
    question: '合盘测试',
  });
  // p1.asc 与 p2.ic 夹角 ~125.18°（拱相偏差 5.18° <= 6°），而对轴 p2.mc 六合偏差 5.18° > 4°；应保留 p1.asc ↔ p2.ic 拱相
  const ascIc = syn.data.aspects.find((a) => a.person1Point === 'asc' && a.person2Point === 'ic');
  assert.ok(ascIc && ascIc.type === 'trine', '应保留 4°–6° 内的上升—天底拱相');
  // 同一轴对（如 asc vs mc/ic）不应同时出现两条等价相位
  const ascMc = syn.data.aspects.find((a) => a.person1Point === 'asc' && a.person2Point === 'mc');
  assert.equal(ascMc, undefined);
  assert.equal(syn.data.counts.evaluatedPairs, syn.data.counts.selectedPoints1 * syn.data.counts.selectedPoints2);
});

test('P1-4 西洋星盘希腊古典流派算法正确从 derived 读取福点，并暴露中文宫位制标签', async () => {
  const natal = await calculateStandaloneNatal({
    birth: { year: 1990, month: 5, day: 15, hour: 10, minute: 30, timezone: 8, latitude: 39.9042, longitude: 116.4074 },
  });
  const fortune = natal.derived.find((p) => p.id === 'fortune')!;
  const res = evaluateAstrolabeSchoolAlgorithms(natal, ['hellenistic', 'traditional']);
  const hellenistic = res.find((r) => r.school === 'hellenistic')!;
  assert.ok(
    hellenistic.findings.some((line) => line.includes(`福点落位：${fortune.sign}第${fortune.house}宫`)),
    hellenistic.findings.join('\n'),
  );
});

test('P1-5 & P2-11 人类图未满周岁婴儿太阳回归不回退至出生前年，且回归妥协通道不误标电磁', async () => {
  const infant = await humanDesign({
    question: '婴儿人类图',
    birth: { year: 2025, month: 5, day: 15, hour: 12, minute: 0, timezone: 8 },
    referenceTime: '2025-08-01T00:00:00Z',
  });
  assert.equal(infant.data.lifeReturns.solarReturn.status, 'before_first_return');
  assert.equal(infant.data.lifeReturns.solarReturn.year, 2026);
  assert.doesNotMatch(infant.prompt.text, /2024 年太阳回归/);
  assert.match(infant.prompt.text, /尚未满周岁（首次太阳回归在 2026 年）/);

  // 临近一周岁前 95 天内仍应给出首次回归前设计太阳入点
  const nearFirst = await humanDesign({
    question: '即将满周岁',
    birth: { year: 2025, month: 5, day: 15, hour: 12, minute: 0, timezone: 8 },
    referenceTime: '2026-03-01T00:00:00Z',
  });
  assert.equal(nearFirst.data.lifeReturns.solarReturn.status, 'before_first_return');
  assert.equal(nearFirst.data.lifeReturns.solarReturn.year, 2026);
  assert.equal(nearFirst.data.lifeReturns.solarReturn.upcomingDesignReturn?.year, 2026);

  // P2-11: 回归新增通道中一方 1 闸门 + 回归占满 2 闸门应标 compromise 而非 electromagnetic
  const adult = await humanDesign({
    question: '太阳回归通道',
    birth: { year: 1970, month: 3, day: 15, hour: 10, minute: 0, timezone: 8 },
    referenceTime: '2026-04-01T00:00:00Z',
  });
  const ch1034 = adult.data.lifeReturns.solarReturn.newlyBridgedChannels.find((c) => c.id === '10-34');
  assert.ok(ch1034, '应包含 10-34 通道');
  assert.equal(ch1034.kind, 'compromise');
});

test('P1-6 & P2-12 宿曜 split_15 闰月提示词不捏造闰7月，且凌犯区间裁剪至有效半月', async () => {
  const person1 = { year: 1990, month: 5, day: 15, hour: 12, minute: 0, timezone: 8 };
  // 2025-08-15 = 农历乙巳年闰六月廿二
  const lateHalf = await suyao({
    question: '闰月后半月流日',
    person1,
    targetDate: { year: 2025, month: 8, day: 15 },
    options: { leapMonthPolicy: 'split_15' },
  });
  assert.doesNotMatch(lateHalf.prompt.text, /闰7月/);
  assert.match(lateHalf.prompt.text, /闰6月（宿曜按七月起例）/);
  assert.deepEqual(lateHalf.data.timing.month.ryohan, { startLunarDay: 16, endLunarDay: 29 });
  assert.equal(lateHalf.data.timing.day.isRyohan, true);

  // 2025-07-28 = 农历乙巳年闰六月初四
  const earlyHalf = await suyao({
    question: '闰月前半月流日',
    person1,
    targetDate: { year: 2025, month: 7, day: 28 },
    options: { leapMonthPolicy: 'split_15' },
  });
  assert.deepEqual(earlyHalf.data.timing.month.ryohan, { startLunarDay: 7, endLunarDay: 15 });
  assert.equal(earlyHalf.data.timing.day.isRyohan, false);
});

test('P2-7 西洋周期扫描在编程直调 pageDays >= 13 时不因月相角回绕漏掉交食', async () => {
  const natal = await calculateStandaloneNatal({
    birth: { year: 1990, month: 5, day: 15, hour: 10, minute: 30, timezone: 8, latitude: 39.9, longitude: 116.4 },
  });
  for (const pageDays of [13, 30]) {
    let cursor: string | null = '2024-01-01T00:00:00.000Z';
    const found: Array<{ eclipse?: string; utcDateTime: string }> = [];
    while (cursor) {
      const page = scanAstrolabePeriod(
        { start: '2024-01-01T00:00:00.000Z', end: '2025-01-01T00:00:00.000Z', cursor, pageDays, kinds: ['eclipse'], bodies: ['sun', 'moon'] },
        natal.input.birth,
        natal,
      );
      found.push(...page.events);
      cursor = page.page.nextCursor;
    }
    assert.equal(found.length, 4, `pageDays=${pageDays} 应完整检出 2024 年 4 次交食`);
    assert.ok(found.some((e) => e.eclipse === 'solar_total' && e.utcDateTime.startsWith('2024-04-08')));
  }
});

test('P2-8 & P2-9 七政压缩洞微大限虚岁落在所列区间内，且月度周期事件涵盖月孛', async () => {
  const qz = await qizheng({
    question: '2011年运势',
    birth: { year: 2000, month: 11, day: 23, hour: 12, minute: 0, timezone: 8, latitude: 39.9, longitude: 116.4 },
    gender: 'male',
    flow: { kind: 'year', year: 2011 },
  });
  const limits = qz.data.timeLords!;
  const ageVal = Number((limits.elapsedAgeYears + 1).toFixed(2));
  assert.ok(ageVal >= limits.currentMajorLimit.startNominalAge && ageVal < limits.currentMajorLimit.endNominalAge);
  assert.ok(qz.prompt.text.includes(`洞微大限：${ageVal.toFixed(2)}虚岁行${limits.currentMajorLimit.signBranch}宫${limits.currentMajorLimit.palace}`));

  // 月度扫描包含月孛(水余)
  const monthly = scanPeriodEvents({
    mode: 'monthly',
    startUtcMs: Date.UTC(2024, 0, 1),
    endUtcMs: Date.UTC(2024, 1, 1),
    timezone: 8,
    nodeModel: 'true',
    natalStars: qz.data.stars.map(({ name, longitude }) => ({ name, longitude })),
    palaces: qz.data.twelvePalaces.map(({ palace, signIndex, signBranch }) => ({ palace, signIndex, signBranch })),
  });
  assert.ok(monthly.events.some((e) => e.movingStar === '月孛(水余)'), '月度扫描应产出月孛(水余)相位/换宫事件');
});

test('P2-10 印占水星处女座 15°–30° 伟人格判为入本垣(own_sign_kendra)而非曜升', async () => {
  const res = await vedic({
    question: '水星伟人格验证',
    birth: { year: 2024, month: 10, day: 5, hour: 6, minute: 0, timezone: 8, latitude: 39.9042, longitude: 116.4074 },
  });
  const mercury = res.data.grahas.mercury;
  assert.equal(mercury.dignityState, 'own');
  const bhadra = res.data.yogas.verifiedList.find((y) => y.id === 'mahapurusha_mercury')!;
  assert.equal(bhadra.present, true);
  assert.equal(bhadra.triggers[0].rule, 'own_sign_kendra');
  assert.doesNotMatch(bhadra.triggers[0].evidence, /曜升/);
});

test('P2-13 星图地理南半球纬度带输出 °S 而非硬编码 °N', () => {
  const jd = timestampToJulianDay(Date.UTC(1990, 4, 15, 2, 30, 0));
  const acg = calculateAstrocartographySummary(jd, { latBand: [-40, -20], maxOrbDeg: 0.0001 });
  assert.match(acg.summaryText, /40°–20°S/);
  assert.doesNotMatch(acg.summaryText, /°N/);
});

test('#98 #2/#3/#12 西洋星盘与七政四余 PromptMeta 准确反映分页与 timingMode', async () => {
  const birth = { year: 1990, month: 5, day: 15, hour: 14, minute: 30, second: 0, latitude: 39.9, longitude: 116.4, timezone: 8 };

  // astrolabe: 单页完整 period -> isPaginated=false；多页 period -> isPaginated=true；timingMode=natal 无 flow -> hasTiming=false
  const abOnePage = await astrolabeIndependent({
    question: '本命与短周期',
    birth,
    flow: { reference: { kind: 'day', year: 2026, month: 6, day: 1 }, period: { start: '2026-06-01T00:00:00Z', end: '2026-06-01T12:00:00Z', pageDays: 7 } },
  });
  assert.equal(abOnePage.promptMeta.isPaginated, false);

  const abMultiPage = await astrolabeIndependent({
    question: '多页周期',
    birth,
    flow: { reference: { kind: 'day', year: 2026, month: 6, day: 1 }, period: { start: '2026-06-01T00:00:00Z', end: '2026-06-20T00:00:00Z', pageDays: 7 } },
  });
  assert.equal(abMultiPage.promptMeta.isPaginated, true);

  const abNatalAuto = await astrolabeIndependent({ question: '本命', birth });
  assert.equal(abNatalAuto.promptMeta.hasTiming, true);
  assert.equal(buildAstrolabePromptMeta(abNatalAuto.data, 'natal').hasTiming, false);
  const abNatalOnly = await astrolabeIndependent({ question: '本命', birth }, undefined, { timingMode: 'natal' });
  assert.equal(abNatalOnly.promptMeta.hasTiming, false);

  // astrolabe-range & qizheng-range: 完整区间 isPaginated=false；不完整分页 isPaginated=true；timingMode 控制 hasTiming
  const abrComplete = await astrolabeRange({
    question: '测试', birth,
    range: { start: '1990-05-15T14:30:00+08:00', end: '1990-05-15T14:30:02+08:00', pageSize: 2 },
  });
  assert.equal(abrComplete.promptMeta.isPaginated, false);
  assert.equal(abrComplete.promptMeta.hasTiming, true);
  assert.equal(buildAstrolabeRangePromptMeta(abrComplete.data, 'natal').hasTiming, false);

  const qzNatalAuto = await qizheng({ question: '本命', birth });
  assert.equal(qzNatalAuto.promptMeta.hasTiming, true);
  assert.equal(buildQizhengPromptMeta(qzNatalAuto.data, 'natal').hasTiming, false);
  const qzNatalOnly = await qizheng({ question: '本命', birth }, undefined, { timingMode: 'natal' });
  assert.equal(qzNatalOnly.promptMeta.hasTiming, false);

  const qzrComplete = await qizhengRange({
    question: '测试', birth,
    range: { start: '1990-05-15T14:30:00+08:00', end: '1990-05-15T14:30:02+08:00', pageSize: 2 },
  });
  assert.equal(qzrComplete.promptMeta.isPaginated, false);
  assert.equal(qzrComplete.promptMeta.hasTiming, true);
  assert.equal(buildQizhengRangePromptMeta(qzrComplete.data, 'natal').hasTiming, false);

  const qzrPartial = await qizhengRange({
    question: '测试', birth,
    range: { start: '1990-05-15T14:30:00+08:00', end: '1990-05-15T14:30:02+08:00', pageSize: 1 },
  });
  assert.equal(qzrPartial.promptMeta.isPaginated, true);
});
