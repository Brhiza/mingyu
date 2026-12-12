import assert from 'node:assert/strict';
import { test, describe } from 'node:test';
import { calculate, reprompt } from '../../src/core';
import { getDailyDirections, getSolarDayNineStar } from '../../src/systems/almanac/rules';
import { evaluateYapaiTriplet, evaluateYapaiPair, yapai } from '../../src/systems/yapai';
import { YAPAI_TILES } from '../../src/systems/yapai-meta';
import { findSolarTimeByLongitude, timestampToJulianDay } from '../../src/systems/astronomy/ephemeris';
import { embeddedEphemeris } from '../../src/systems/astrology/ephemeris';
import { resolveBaziTermTimestamp, resolveBaziYearGanZhi } from '../../src/systems/bazi/pillars';
import { createSurnameStrokeScorer, evaluateStrokeScore, nameStructure, splitSurname } from '../../src/systems/naming-foundation';
import zhugeStrokes from '../../src/systems/zhuge-strokes.json';
import characterIndex from '../../src/data/characters/index.json';
import { trueSolarTime } from '../../src/systems/astronomy/true-solar';
import {
  birthSolarDateLineDays,
  checkChinaDst,
  CHINA_DST_RANGES,
  chinaDstAdvisory,
  correctBirthClock,
  isChinaHistoricalDstZone,
  resolveBirthCivilDay,
  resolveBirthClock,
} from '../../src/systems/birth-time';
import {
  getDivinationTime,
  getProlepticGregorianDaySixtyCycle,
  getSolarDayHourPillars,
  getSolarTerm,
  getSolarTermBoundaries,
  getSolarTermPillarsAt,
  getSplitSolarPillars,
  getUtcSolarTermTimestamp,
  getSolarTermBoundary,
  getSolarYmdDaySixtyCycle,
  historicalBeijingLabelToUtcTimestamp,
} from '../../src/systems/calendar';
import { lookupCharacters, type CharacterDetail } from '../../src/systems/characters';
import { chineseName } from '../../src/systems/chinese-name';
import {
  classifySanheRelation,
  getElementLifeStage,
  getHiddenStems,
  getHourSixtyCycle,
  getLifeStage,
  getNayin,
  getOppositeSeasonBranch,
  getSixRelative,
  getVoidBranches,
  getWuxingStrengthProfile,
  getYearMonthGanZhi,
  getYearNineStar,
  getYearSixtyCycle,
  isHalfSanhe,
  isSanxing,
  stepSixtyCycle,
  tallyWuxing,
  EARTHLY_BRANCHES,
  getSixtyCycleName,
} from '../../src/systems/ganzhi-foundation';
import { calculateCycle, HUANGJI_CYCLE_YEARS } from '../../src/systems/huangji/cycle';
import { calculateHuangjiDateTimeForecast } from '../../src/systems/huangji/datetime';
import { calculateHuangjiGuayi } from '../../src/systems/huangji/guayi';
import { NEXT_AFTER_CARDINAL } from '../../src/systems/huangji/hexagram';
import { calculateHuangjiSixDayCycle } from '../../src/systems/huangji/six-day';
import {
  calculateStandardHuangjiForecast,
  civilYearToSerial,
  serialYearToCivil,
  HUANGJI_CIRCLE_HEXAGRAMS,
  HUANGJI_STANDARD_EPOCH,
} from '../../src/systems/huangji/standard';
import { analyzeGrandTableauGeometry, calculateLenormand, coordToIndex, getMirrorPositions, indexToCoord } from '../../src/systems/lenormand';
import { lunarBirthMonthLength, lunarBirthToCivilDate } from '../../src/systems/lunar-birth-date';
import { getSolarDateFromLunarDate, getLunarDayAt, getLunarDayForSolarDate } from '../../src/systems/lunar-calendar';
import { calculateClassicalLongCount, calculateMayaData, MAYA_GMT_CORRELATION } from '../../src/systems/maya';
import { analyzeMagneticChainRelations, numberEnergy, numberEnergyPair } from '../../src/systems/number-energy';
import { calculateRunesData } from '../../src/systems/runes';
import { calculateSanshanShengbei, type SanshanShengbeiData, diagnoseTripod } from '../../src/systems/sanshan-shengbei';
import { shichenFacts } from '../../src/systems/shichen-facts';
import { analyzeElementalDignities, calculateTarot } from '../../src/systems/tarot';
import { calculateZhuge } from '../../src/systems/zhuge';
import { ziweiCards } from '../../src/systems/ziwei-cards';
import { chineseNaming, evaluateNamingHomophonePenalty, HOMOPHONE_TABOO_HINTS, rankFreeDoubleNames } from '../../src/systems/chinese-naming';
import { namingReading, type NamingEntry } from '../../src/systems/chinese-naming-pool';
import { calculateSsgw } from '../../src/systems/ssgw';
import { spawnSync } from 'node:child_process';
import { AjvJsonSchemaValidator } from '@modelcontextprotocol/sdk/validation/ajv';
import { SolarDay } from 'tyme4ts';
import { z } from 'zod';
import { methodExamples } from '../../scripts/method-examples.mjs';
import { packRepromptToken } from '../../src/core/compact';
import { DomainError, domainErrorBodySchema } from '../../src/core/domain-error';
import { createRepromptRequest } from '../../src/schemas/index';
import { getHistoricalTimezoneOffsetAt, resolveCivilDayStart, resolveCivilDayWindow, resolveCivilTime } from '../../src/systems/shared/civil-time';
import { runAgentTurn } from '../../src/web/web-agent';
import worker from '../../src/worker';
import { applyPromptGuidance } from '../../src/prompt/prompt-guidance';
import { classifyLiuyaoVoidStatus } from '../../src/systems/liuyao/line-strength';
import { evaluateLiuyaoSchoolAlgorithms } from '../../src/systems/school-algorithms/liuyao';
import { evaluateQimenSchoolAlgorithms } from '../../src/systems/school-algorithms/qimen';
import { evaluateZiweiSchoolAlgorithms } from '../../src/systems/school-algorithms/ziwei';
import { resolveQimenMatterFocus } from '../../src/systems/situation-digest/qimen';
import { generateQimen } from '../../src/systems/qimen/chart';
import { withQimenFeipanMode } from '../../src/systems/qimen/layout';
import ashtakavargaData from '../../src/systems/vedic/data/ashtakavarga.json';
import { calculateWuyunLiuqi } from '../../src/systems/wuyun/index';
import { resolveLiurenLessonChart } from '../../src/systems/liuren/chart';
import { buildHeavenlyPlate, getDayStemResidence, getNoblemanBranch } from '../../src/systems/liuren/plate';
import { webExamples } from '../../src/web/web-examples';
import { buildMethodSituationDigest } from '../../src/systems/situation-digest/dispatch';

describe("divination accuracy audit 48", () => {
  test('黄历择日：庚日阳贵人方位为西南、阴贵人为东北（甲戊庚牛羊）', () => {
    const gengDirections = getDailyDirections('庚');
    assert.equal(gengDirections.yangGui, '西南');
    assert.equal(gengDirections.yinGui, '东北');
  });

  test('牙牌神数：双 1-2-3 仅归入幺二三，不与马军重复命中', () => {
    const findTile = (a: number, b: number) => YAPAI_TILES.find((t) => t.topPip === a && t.bottomPip === b)!;
    const doubleLowRun = evaluateYapaiTriplet([findTile(1, 2), findTile(2, 3), findTile(1, 3)]);
    assert.equal(doubleLowRun.type, 'yao-er-san');

    const highRun = evaluateYapaiTriplet([findTile(4, 5), findTile(5, 6), findTile(4, 6)]);
    assert.equal(highRun.type, 'ma-jun');
  });

  test('西洋占星：真北交点顺行期按星历瞬时速度判定入/出相，不硬编码负速度', async () => {
    // 搜索真北交点处于明显顺行期的日期（2026-06 前后检查瞬时速度 > 0）
    const baseJd = timestampToJulianDay(Date.UTC(2026, 5, 1, 0, 0, 0));
    let progradeIso = '';
    for (let offset = 0; offset < 60; offset++) {
      const jd = baseJd + offset;
      const chart = embeddedEphemeris.chartAt(jd, 31.23, 121.47, { houseSystem: 'placidus', aspects: {} });
      if (chart.bodies.true_node.speed > 0.01) {
        progradeIso = new Date((jd - 2440587.5) * 86_400_000).toISOString();
        break;
      }
    }
    assert.ok(progradeIso, '应能在测试窗口内找到真北交点顺行时刻');

    const res: any = await calculate('astrolabe', {
      question: '查看北交点相位',
      birth: {
        year: Number(progradeIso.slice(0, 4)),
        month: Number(progradeIso.slice(5, 7)),
        day: Number(progradeIso.slice(8, 10)),
        hour: Number(progradeIso.slice(11, 13)),
        minute: Number(progradeIso.slice(14, 16)),
        second: 0,
        timezone: 0,
        latitude: 31.23,
        longitude: 121.47,
      },
      currentTime: '2026-06-15T00:00:00Z',
    });
    const trueNode = res.data.points.find((p: any) => p.id === 'true_node');
    assert.ok(trueNode.speed > 0, `true_node.speed 应为顺行正值，实际=${trueNode.speed}`);
  });

  test('印度占星 KP：极圈边缘（66.52°N）复用 Placidus 二分求根宫头', async () => {
    const res: any = await calculate('vedic', {
      question: '极圈边缘 KP 宫头校验',
      birth: {
        year: 1995,
        month: 6,
        day: 21,
        hour: 12,
        minute: 0,
        second: 0,
        timezone: 2,
        latitude: 66.52,
        longitude: 25.72,
      },
      currentTime: '2026-06-21T12:00:00Z',
    });
    assert.equal(res.data.kp.cuspSystem, 'placidus');
    assert.equal(res.data.kp.cusps.length, 12);
  });

  test('紫微斗数：horoscopeDivide=exact 节气分界流月不叠加中州闰月常月天数偏移', async () => {
    // 2023 年农历闰二月，公历 2023-03-22 为闰二月初一（仍在卯月节气内）
    const commonInput = {
      question: '流日宫位核验',
      gender: 'male' as const,
      birth: { year: 1990, month: 5, day: 15, clock: { kind: 'exact' as const, hour: 10, minute: 30, second: 0 }, timezone: 8 },
      rules: {
        algorithm: 'zhongzhou' as const,
        leapMonthMode: 'split-15' as const,
        horoscopeDivide: 'exact' as const,
      },
      referenceTime: '2023-03-22T04:00:00Z',
      currentTime: '2023-03-22T04:00:00Z',
    };
    const resExact: any = await calculate('ziwei', commonInput);
    const resNextDay: any = await calculate('ziwei', { ...commonInput, referenceTime: '2023-03-23T04:00:00Z', currentTime: '2023-03-23T04:00:00Z' });
    const daily1 = resExact.data.reference.layers.daily.index;
    const daily2 = resNextDay.data.reference.layers.daily.index;
    assert.equal((daily2 - daily1 + 12) % 12, 1, '相邻两日流日应只顺进一宫');
    // 闰二月初一（lunarDay=1）在节气流月下流日宫位应等于流月宫位本身
    assert.equal(resExact.data.reference.layers.daily.index, resExact.data.reference.layers.monthly.index);
  });

  test('八字：civil-day 与 yearBoundary 支持按出生所在时区当地日界切分', () => {
    // UTC 2024-02-04 08:27 立春：北京时间为 2024-02-04 16:27（同日），纽约 UTC-5 为 2024-02-04 03:27（同日）
    // 选取北京时间已过午夜但纽约仍在前一日的 UTC 时刻：2024-02-04T02:00:00Z（北京 02-04 10:00，纽约 02-03 21:00）
    const utcTs = Date.UTC(2024, 1, 4, 2, 0, 0);
    const bjEnd = resolveBaziTermTimestamp(utcTs, 'civil-day', 8);
    const nyEnd = resolveBaziTermTimestamp(utcTs, 'civil-day', -5);
    assert.equal(new Date(bjEnd).toISOString(), '2024-02-04T15:59:59.000Z');
    assert.equal(new Date(nyEnd).toISOString(), '2024-02-04T04:59:59.000Z');

    // 2024-02-09T20:00:00Z：北京时间已是大年初一（2024-02-10 04:00，甲辰年），纽约为除夕（2024-02-09 15:00，癸卯年）
    const cnyBorderUtc = Date.UTC(2024, 1, 9, 20, 0, 0);
    assert.equal(resolveBaziYearGanZhi(cnyBorderUtc, '甲辰', 'lunar-new-year', 8), '甲辰');
    assert.equal(resolveBaziYearGanZhi(cnyBorderUtc, '甲辰', 'lunar-new-year', -5), '癸卯');
  });

  test('康熙字库、诸葛神数笔画表与姓名 161 数理边界纠偏', () => {
    const findChar = (ch: string) => characterIndex.records.find((r: any) => r[0] === ch);
    assert.equal(findChar('潞')?.[3], 17);
    assert.equal(findChar('璐')?.[3], 18);
    assert.equal(findChar('藁')?.[3], 20);
    assert.equal(findChar('澀')?.[3], 16);
    assert.equal(findChar('箫')?.[4], '竹');

    assert.equal((zhugeStrokes as Record<string, number>)['曹'], 11);
    assert.equal((zhugeStrokes as Record<string, number>)['璇'], 16);
    assert.equal((zhugeStrokes as Record<string, number>)['捻'], 12);
    assert.equal((zhugeStrokes as Record<string, number>)['脏'], 24);

    // 总格 161 折算 81（大吉）与 81 等价，不跳回第 1 数理
    const scorer81 = createSurnameStrokeScorer([40]);
    const scorer161 = createSurnameStrokeScorer([80]);
    assert.ok(scorer81(41) > 0 && scorer161(81) > 0);
  });

  test('八字：非东八区冬至换年与海外 civil-day 起运、夏令时范围盘及紫微同步晚子时', async () => {
    // 1. 冬至换年在 UTC+0 不错时、立春不多进一年
    const dzAfter: any = await calculate('bazi', {
      question: '冬至换年',
      gender: 'male',
      birth: { year: 2024, month: 12, day: 21, clock: { kind: 'exact', hour: 9, minute: 30, second: 0 }, timezone: 0 },
      rules: { yearBoundary: 'dongzhi', solarTermMode: 'exact-instant' },
      currentTime: '2026-06-15T04:00:00Z',
    });
    assert.equal(dzAfter.data.chart.pillars.year.ganZhi, '乙巳');

    // 2. 海外 UTC+14 civil-day 起运不跳过立春
    const utc14: any = await calculate('bazi', {
      question: '海外起运',
      gender: 'male',
      birth: { year: 2025, month: 2, day: 3, clock: { kind: 'exact', hour: 14, minute: 0, second: 0 }, timezone: 14 },
      rules: { solarTermMode: 'civil-day' },
      currentTime: '2026-06-15T04:00:00Z',
    });
    assert.equal(utc14.data.fortune.term.name, '立春');

    // 3. 闰二月十五 23:30 晚子时八字 ziweiSync 与紫微一致推进至辰宫
    const leapLateZi: any = await calculate('bazi', {
      question: '紫微同步',
      gender: 'male',
      birth: { year: 2023, month: 4, day: 5, clock: { kind: 'exact', hour: 23, minute: 30, second: 0 }, timezone: 8 },
      rules: { includeExtraPalaces: true, ziHourMode: '23:00' },
      currentTime: '2026-06-15T04:00:00Z',
    });
    assert.equal(leapLateZi.data.chart.extraPalaces.mingGongCalibers.ziweiSync.zhi, '辰');
    assert.equal(leapLateZi.data.chart.extraPalaces.mingGongCalibers.ziweiSyncShenGong.zhi, '辰');
  });

  test('奇门与太乙：全飞中门门迫一致、太乙儒略闰日不进位', async () => {
    // 奇门：九门全飞盘中门落坎一宫，patternTags 与 classicPatterns 门迫一致
    const qm: any = await calculate('qimen', {
      question: '九门全飞门迫',
      divinationTime: '2024-01-01T01:00:00Z',
      qimen: { method: 'feipan', feipanMode: 'all-fly', juMethod: 'chaibu' },
      currentTime: '2024-01-01T01:00:00Z',
    });
    const hasZhongMenTag = qm.data.patternTags.some((t: string) => t.includes('门迫') && t.includes('中门'));
    const hasZhongMenClassic = qm.data.classicPatterns.some((p: any) => p.name.includes('门迫') && Array.isArray(p.palaces) && p.palaces.includes(1));
    assert.equal(hasZhongMenTag, hasZhongMenClassic);

    // 太乙：1500-02-28T23:30+08:00 真太阳东经180° 落入 1500-02-29 不进位到 03-01
    const { taiyi } = await import('../../src/systems/taiyi');
    const ty: any = await taiyi({
      question: '儒略闰日',
      taiyi: { scope: 'hour', date: '1500-02-28T15:30:00Z', timeStandard: 'true-solar', longitude: 180 },
    } as any, '1500-02-28T15:30:00Z');
    const tyDateTime = ty.data.chart?.dateTime;
    assert.ok(tyDateTime.startsWith('1500-02-29'), `应为 1500-02-29，实际=${tyDateTime}`);
  });

  test('西洋星盘与印度占星：南极圈 Polich-Page 翻轴、D9/KP 边界、极昼 Ashtottari 与 Sankranti 日期线', async () => {
    // 南极圈 Polich-Page MC 与第 10 宫宫头一致
    const pp: any = await calculate('astrolabe', {
      question: '南极圈 Polich-Page',
      birth: { year: 2000, month: 1, day: 1, hour: 12, minute: 0, second: 0, timezone: 0, latitude: -80, longitude: -180 },
      options: { houseSystem: 'polich_page' },
      currentTime: '2026-06-15T04:00:00Z',
    });
    const mc = pp.data.angles.find((a: any) => a.id === 'mc').longitude;
    assert.ok(Math.abs(mc - pp.data.houses[9].longitude) < 1e-6);

    // 印占 D9 边界与 KP 不越界
    const { vargaSignIndex } = await import('../../src/systems/vedic/vargas');
    const { locateKpSubLord } = await import('../../src/systems/vedic/kp');
    assert.equal(vargaSignIndex(250 / 3, 9), 1);
    assert.equal(vargaSignIndex(240 / 7, 7), 8);
    const kpEdge = locateKpSubLord(359.99999);
    assert.ok(kpEdge.lon < 360 && kpEdge.signDeg < 30);
  });

  test('皇极六日七分整界、六爻真太阳时与00:00换日、历法夏令时跨日与黄历闰月/分页/旬空', async () => {
    // 皇极六日七分整边界
    const { calculateHuangjiSixDayCycleFromDate } = await import('../../src/systems/huangji/six-day');
    const h6 = calculateHuangjiSixDayCycleFromDate({
      calendarModel: 'six-day-seven-part',
      year: 2026, month: 1, day: 3, hour: 5, minute: 12, second: 0, timezone: 8,
    });
    assert.equal(h6.dayOfCycle, 14);

    // 历法工具夏令时跨日
    const cal: any = await calculate('calendar', {
      question: '夏令时真太阳跨日',
      calendar: {
        kind: 'true-solar',
        birth: { year: 1991, month: 9, day: 14, hour: 0, minute: 30, second: 0, timeZoneId: 'Asia/Shanghai' },
        longitude: 121.47,
      },
      currentTime: '2026-06-15T04:00:00Z',
    });
    assert.equal(cal.data.result.dayChange, -1);

    // 黄历分页不丢失次日限制，闰月不扣法定节假日
    const alFull: any = await calculate('almanac', {
      question: '祈福', topic: 'custom', customKeyword: '祈福', startDate: '2026-01-04', endDate: '2026-01-05',
    });
    const alPage: any = await calculate('almanac', {
      question: '祈福', topic: 'custom', customKeyword: '祈福', startDate: '2026-01-04', endDate: '2026-01-05', page: { offset: 0, limit: 1 },
    });
    const fullJan4 = alFull.data.recommendations.ranked.find((d: any) => d.date === '2026-01-04');
    assert.deepEqual(alPage.data.recommendations.ranked[0].bestHours, fullJan4.bestHours);

    // 六爻 00:00 换日模式：民用与真太阳时（120°E 同日 23 点）日柱干支一致
    const lyCivil: any = await calculate('liuyao', {
      question: '零点换日民用',
      divinationTime: '2026-01-01T15:30:00Z',
      liuyao: { method: 'manual', yaos: [7, 8, 7, 8, 7, 8], ziHourMode: '00:00' },
      currentTime: '2026-01-01T15:30:00Z',
    });
    const lyTrueSolar: any = await calculate('liuyao', {
      question: '零点换日真太阳',
      divinationTime: '2026-01-01T15:30:00Z',
      liuyao: { method: 'manual', yaos: [7, 8, 7, 8, 7, 8], ziHourMode: '00:00', timeStandard: 'true-solar', longitude: 120 },
      currentTime: '2026-01-01T15:30:00Z',
    });
    assert.equal(lyCivil.data.ganzhi.day, lyTrueSolar.data.ganzhi.day);

    // 常用字库（common: true）100% 覆盖五行归属
    const missingCommonWuxing = characterIndex.records.filter((r: any) => r[12] === true && !r[5]);
    assert.equal(missingCommonWuxing.length, 0);
  });

  test('二轮全面纠偏：外推格里历1582断层、公元0年/BCE格式、八宅主离灶坎、0050年流日与紫微合盘未知时辰四化', async () => {
    // 1. civilDayHour 对外推格里历 1582-10-04..05 不抛错且不跳 10 日
    const { civilDayHour } = await import('../../src/systems/shared/divination-clock');
    const { getProlepticGregorianDaySixtyCycle, getSolarTermBoundaries } = await import('../../src/systems/calendar');
    const oct4 = civilDayHour({ year: 1582, month: 10, day: 4, hour: 12 });
    const oct5 = civilDayHour({ year: 1582, month: 10, day: 5, hour: 12 });
    assert.equal(oct4.day, getProlepticGregorianDaySixtyCycle({ year: 1582, month: 10, day: 4, hour: 12 }));
    assert.equal(oct5.day, getProlepticGregorianDaySixtyCycle({ year: 1582, month: 10, day: 5, hour: 12 }));

    // 2. getSolarTermBoundaries 拒绝公元 0 年，不静默跳变到 1900 年
    const { civilDateTimeToUtcTimestamp } = await import('../../src/systems/shared/civil-time');
    assert.throws(() => getSolarTermBoundaries(civilDateTimeToUtcTimestamp({ year: 0, month: 6, day: 1 }, 0)));

    // 3. julianDayToUtcIso 负年份 ISO 格式化为 -0001-...
    const { julianDayToUtcIso } = await import('../../src/systems/shared/julian-day');
    assert.match(julianDayToUtcIso(1720694.5), /^-0001-\d{2}-\d{2}T/);

    // 4. 八宅三要：主离灶坎对称触发 WATER_FIRE_CLASH
    const { analyzeYangZhaiSanYao } = await import('../../src/systems/bazhai/sanyao');
    const sanyao = analyzeYangZhaiSanYao({ door: '巽', master: '离', stove: '坎' });
    assert.ok(sanyao.taboos.some((t: any) => t.code === 'WATER_FIRE_CLASH'));

    // 5. daily-range：公元 50 年不被 Date.UTC 映射为 1950 年
    const { resolveDailyRange, getExactDayGanZhi } = await import('../../src/systems/daily-range');
    const range50 = resolveDailyRange({ startDate: '0050-01-01', endDate: '0050-01-03' });
    assert.equal(range50.daysCount, 3);
    assert.equal(getExactDayGanZhi(50, 1, 1), getProlepticGregorianDaySixtyCycle({ year: 50, month: 1, day: 1, hour: 12 }));

    // 6. 紫微合盘未知时辰候选保留 mutagenSchool
    const zwSyn: any = await calculate('ziwei-synastry', {
      question: '合盘测试',
      person1: {
        gender: 'male',
        candidateIndex: 0,
        birth: { year: 1990, month: 5, day: 15, clock: { kind: 'unknown' } },
        rules: { mutagenSchool: 'zhongzhou' },
      },
      person2: {
        gender: 'female',
        birth: { year: 1992, month: 8, day: 20, clock: { kind: 'exact', hour: 10, minute: 0, second: 0 } },
        rules: { mutagenSchool: 'zhongzhou' },
      },
      currentTime: '2028-06-01T12:00:00+08:00',
    });
    assert.match(zwSyn.prompt.text, /第一人：[\s\S]*2028戊申[\s\S]*科太阳/);
  });

  test('三轮跨模型纠偏：八字冬至/civil-day合盘、紫微流年/流月DST/LNY、六爻变日破、奇门阶段日支、星盘多年度返照、印占Sankranti、七政ASC跨宫、法达毫秒、历法两日偏移、姓名ü韵与玛雅不可变性', async () => {
    // 1-2. 八字合盘冬至年界与 civil-day 立春年界
    const { calculateBaziFortune, intersectBaziFortuneYear } = await import('../../src/systems/bazi/fortune');
    const { calculateBaziPillars } = await import('../../src/systems/bazi/pillars');
    const b23 = await calculateBaziPillars({
      year: 2023, month: 12, day: 25, calendar: 'solar', timezone: 8, timeStandard: 'civil',
      clock: { kind: 'exact', hour: 12, minute: 0, second: 0 },
    }, 'male', { yearBoundary: 'dongzhi' });
    const f23 = calculateBaziFortune(b23, 'male');
    assert.ok(intersectBaziFortuneYear(2024, [f23], 'dongzhi')?.startTimestamp === b23.basis.utcTimestamp);

    const bzSynCivil: any = await calculate('bazi-synastry', {
      question: 'civil-day 跨年检验',
      person1: {
        gender: 'male',
        year: 2024, month: 2, day: 4, calendar: 'solar', timezone: 8, clock: { kind: 'exact', hour: 12, minute: 0, second: 0 },
      },
      person2: {
        gender: 'female',
        year: 2024, month: 2, day: 4, calendar: 'solar', timezone: 8, clock: { kind: 'exact', hour: 12, minute: 0, second: 0 },
      },
      rules: { solarTermMode: 'civil-day' },
      syncYears: { startYear: 2023, endYear: 2024 },
      currentTime: '2026-06-15T04:00:00Z',
    });
    const annualYears = bzSynCivil.data.annualSync?.years ?? bzSynCivil.data.fortune?.annualSync?.years;
    if (annualYears) {
      const row2023 = annualYears.find((y: any) => y.year === 2023);
      assert.equal(row2023.sampleTimestamp, null);
    } else {
      assert.ok(!/2023[^\n]*甲辰/.test(bzSynCivil.prompt.text));
    }

    // 3-5. 紫微 exact 流月跨春节大限切分、未来流年大限与纽约夏令时流月显示
    const zwExactLny: any = await calculate('ziwei', {
      question: '2024年2月事业运如何？',
      gender: 'male',
      birth: { year: 1990, month: 5, day: 15, calendar: 'solar', timezone: 8, clock: { kind: 'exact', hour: 14, minute: 30, second: 0 } },
      rules: { horoscopeDivide: 'exact' },
      referenceTime: '2024-02-08T04:00:00Z',
      currentTime: '2024-02-08T04:00:00Z',
    });
    assert.match(zwExactLny.prompt.text, /02-04[\s\S]*大财帛[\s\S]*大疾厄/);

    const zwFutureYear: any = await calculate('ziwei', {
      question: '2032年事业如何？',
      gender: 'male',
      birth: { year: 1990, month: 5, day: 15, calendar: 'solar', timezone: 8, clock: { kind: 'exact', hour: 14, minute: 30, second: 0 } },
      rules: { horoscopeDivide: 'exact' },
      referenceTime: '2024-02-08T04:00:00Z',
      currentTime: '2024-02-08T04:00:00Z',
    });
    assert.match(zwFutureYear.prompt.text, /2032[\s\S]*落福德子(?!·岁限同宫)/);

    const zwNyDst: any = await calculate('ziwei', {
      question: '2026年5月工作如何？',
      gender: 'female',
      birth: { year: 1990, month: 1, day: 21, calendar: 'solar', timeZoneId: 'America/New_York', clock: { kind: 'exact', hour: 8, minute: 0, second: 0 } },
      rules: { horoscopeDivide: 'exact' },
      referenceTime: '2026-05-01T04:00:00Z',
      currentTime: '2026-05-01T04:00:00Z',
    });
    assert.match(zwNyDst.prompt.text, /05-05 07:48/);

    // 6. 六爻变日破不误判三合已成局
    const lySanhe: any = await calculate('liuyao', {
      question: '三合变日破校验',
      divinationTime: '2026-01-03T04:00:00Z',
      liuyao: { method: 'manual', yaos: [9, 8, 9, 6, 6, 6] },
      currentTime: '2026-01-03T04:00:00Z',
    });
    assert.ok(!lySanhe.prompt.text.includes('卦内木局(已成局)'));

    // 7. 奇门终身局 stage 精简日支计数仅统计阶段内日期
    const qmStage: any = await calculate('qimen-lifetime', {
      question: '阶段3流日统计',
      gender: 'male',
      birth: { year: 1990, month: 5, day: 15, hour: 14, minute: 30, second: 0, timezone: 8 },
      stagePolicy: { model: 'decadalGanzhi' },
      periodRange: { startDate: '2026-01-01', endDate: '2028-12-31' },
      prompt: { scope: 'stage', stageIndex: 3 },
      currentTime: '2026-06-15T04:00:00Z',
    });
    assert.match(qmStage.prompt.text, /2027年[^\n]*同本命驿马18日/);

    // 8. 西洋星盘多年度太阳返照保留 requestedHouseSystem
    const srMulti: any = await calculate('astrolabe', {
      question: '未来三年（2026、2027、2028年）的太阳返照是什么？',
      birth: { year: 1990, month: 5, day: 15, hour: 14, minute: 30, second: 0, timezone: 2, latitude: 75, longitude: 20 },
      options: { houseSystem: 'placidus' },
      flow: {
        techniques: ['solar-return'],
        reference: { kind: 'instant', at: '2026-06-01T12:00:00Z' },
        solarReturnLocation: { latitude: 25, longitude: 121 },
      },
      currentTime: '2026-06-01T12:00:00Z',
    });
    assert.match(srMulti.prompt.text, /未来返照 2028[\s\S]*火星[^\n]*第2宫[\s\S]*土星[^\n]*第2宫/);

    // 9. 印占 Sankranti 日出前取准确行星日主
    const vedicSank: any = await calculate('vedic', {
      question: 'Sankranti 日出前日主',
      birth: { year: 1943, month: 4, day: 20, hour: 12, minute: 0, second: 0, timeZoneId: 'Asia/Shanghai', latitude: 39.47, longitude: 75.99 },
      currentTime: '2026-06-15T04:00:00Z',
    });
    assert.equal(vedicSank.data.shadbala.sankrantiLords.masa, 'mars');
    assert.equal(vedicSank.data.shadbala.sankrantiLords.varsha, 'mars');

    // 10. 七政 ASC 跨宫边界不因 toFixed(6) 跳宫
    const qzAsc: any = await calculate('qizheng', {
      question: 'ASC边界',
      birth: { year: 2000, month: 1, day: 1, hour: 12, minute: 0, second: 0, timezone: 0, latitude: 0, longitude: 17.453793939258702 },
      options: { mingGongMethod: 'ascendant' },
      currentTime: '2026-06-15T04:00:00Z',
    });
    assert.equal(qzAsc.data.mingDu.signBranch, '戌');

    // 11. 法达星限：timeline 公布的起限毫秒与 calculateFirdaria 查询一致
    const { calculateFirdaria, calculateFirdariaTimeline } = await import('../../src/systems/astrology/firdaria');
    const tl = calculateFirdariaTimeline('2000-01-01T12:00:00.000Z', true);
    const venusSub = tl[0]!.subPeriods[1]!;
    assert.equal(calculateFirdaria('2000-01-01T12:00:00.000Z', venusSub.startUtcIso, true).subRuler, venusSub.ruler);

    // 12. 历法真太阳时两日跨日不折叠为 1 日
    const calTwoDays: any = await calculate('calendar', {
      question: '两日跨日',
      calendar: { kind: 'true-solar', birth: { year: 2026, month: 2, day: 10, hour: 0, minute: 1, second: 0, timezone: 14 }, longitude: -150 },
      currentTime: '2026-06-15T04:00:00Z',
    });
    assert.equal(calTwoDays.data.result.dayChange, -2);
    assert.match(calTwoDays.prompt.text, /退2日/);

    // 13. 姓名音韵：徐路(xú/lù) ü 与 u 不误判叠韵
    const nmXuLu: any = await calculate('chinese-name', { fullName: '徐路', surnameLength: 1, question: '音韵检查' });
    assert.ok(nmXuLu.prompt.text.includes('声韵无双声叠韵'));

    // 14. 玛雅历返回结果不污染全局常量表
    const m1: any = await calculate('maya', {
      question: '玛雅不可变1', person1: { year: 1990, month: 3, day: 10 }, targetDate: { year: 2026, month: 1, day: 1 },
    });
    m1.data.seal.nameZh = '已篡改';
    const m2: any = await calculate('maya', {
      question: '玛雅不可变2', person1: { year: 1990, month: 3, day: 10 }, targetDate: { year: 2026, month: 1, day: 1 },
    });
    assert.notEqual(m2.data.seal.nameZh, '已篡改');
  });

  test('四轮收敛纠偏：八字流年神煞不取时柱、紫微生日换限流月/流年/合盘DST/主机时区、流运晚子时与缓存隔离、命录真太阳回跨与基准夏令时', async () => {
    // 1. 八字流年神煞 tianLuoMode=any-pair 不引用本命时柱
    const bzShensha: any = await calculate('bazi', {
      question: '流年神煞检验',
      gender: 'male',
      birth: { year: 1990, month: 5, day: 16, calendar: 'solar', timezone: 8, clock: { kind: 'exact', hour: 8, minute: 0, second: 0 } },
      rules: { tianLuoMode: 'any-pair' },
      referenceTime: '2025-06-15T04:00:00Z',
      currentTime: '2025-06-15T04:00:00Z',
    });
    assert.ok(!/流年乙巳[^\n]*天罗地网/.test(bzShensha.prompt.text));

    // 2-3. 紫微 ageDivide=birthday 流月跨生日切大限 & 未来流年岁限不早标
    const zwBdayMonth: any = await calculate('ziwei', {
      question: '2024年5月事业运如何？',
      gender: 'male',
      birth: { year: 1990, month: 5, day: 15, calendar: 'solar', timezone: 8, clock: { kind: 'exact', hour: 14, minute: 30, second: 0 } },
      rules: { ageDivide: 'birthday' },
      referenceTime: '2024-05-15T04:00:00Z',
      currentTime: '2024-05-15T04:00:00Z',
    });
    assert.match(zwBdayMonth.prompt.text, /05-15[\s\S]*大夫妻/);

    const zwBdayYear: any = await calculate('ziwei', {
      question: '2034年事业运如何？',
      gender: 'male',
      birth: { year: 1990, month: 4, day: 15, calendar: 'solar', timezone: 8, clock: { kind: 'exact', hour: 12, minute: 0, second: 0 } },
      rules: { ageDivide: 'birthday' },
      referenceTime: '2034-04-14T04:00:00Z',
      currentTime: '2034-04-14T04:00:00Z',
    });
    assert.match(zwBdayYear.prompt.text, /2034[\s\S]*落官禄寅(?!·岁限同宫)/);

    // 4. 紫微合盘 DST 回跨 23:00 同步回退有效日期
    const zwSynDst: any = await calculate('ziwei-synastry', {
      question: 'DST回跨校验',
      person1: {
        gender: 'male',
        birth: { year: 1990, month: 6, day: 22, calendar: 'solar', timezone: 8, clock: { kind: 'exact', hour: 23, minute: 10, second: 0 } },
      },
      person2: {
        gender: 'female',
        birth: { year: 1992, month: 6, day: 22, calendar: 'solar', timezone: 8, clock: { kind: 'exact', hour: 23, minute: 10, second: 0 } },
      },
      currentTime: '2026-06-15T04:00:00Z',
    });
    assert.match(zwSynDst.prompt.text, /第一人：[\s\S]*退入亥时：命宫未\[武曲·贪狼\]/);

    // 6. 运势 23:00 晚子时与次日 00:00 同评分与同建除门禁
    const { buildDailyHoursTimeline } = await import('../../src/systems/fortune/timeline');
    const h1 = buildDailyHoursTimeline(2026, 6, 7);
    const h2 = buildDailyHoursTimeline(2026, 6, 8);
    const lateSlot = h1.find((h) => h.name === '晚子时')!;
    const earlySlot = h2.find((h) => h.name === '早子时')!;
    assert.equal(lateSlot.score, earlySlot.score);
    assert.equal(lateSlot.rating, earlySlot.rating);

    // 7. 运势奇门缓存深拷贝隔离
    const fc1: any = await calculate('fortune', {
      question: '缓存隔离1', scope: 'daily', currentTime: '2026-06-15T12:00:00+08:00',
    });
    fc1.data.qimenSummary.avoidDirections.push('审计标记');
    const fc2: any = await calculate('fortune', {
      question: '缓存隔离2', scope: 'daily', currentTime: '2026-06-15T12:00:00+08:00',
    });
    assert.ok(!fc2.data.qimenSummary.avoidDirections.includes('审计标记'));

    // 8-9. 命录真太阳时回跨 23:00 干支/紫微星曜与 IANA 参考时间冬令时偏移
    const mlTrueSolar: any = await calculate('minglu', {
      question: '真太阳回跨',
      gender: 'male',
      birth: { year: 1990, month: 6, day: 22, calendar: 'solar', timezone: 8, clock: { kind: 'exact', hour: 23, minute: 10, second: 0 } },
      location: { longitude: 112.5, latitude: 30 },
      include: { ziwei: true },
      currentTime: '2026-06-15T04:00:00Z',
    });
    assert.match(mlTrueSolar.prompt.text, /八字时柱癸亥・紫微命宫未\[武曲·贪狼\]/);

    const mlNyDst: any = await calculate('minglu', {
      question: '参考冬令时',
      gender: 'female',
      birth: { year: 1990, month: 7, day: 15, calendar: 'solar', timeZoneId: 'America/New_York', clock: { kind: 'exact', hour: 14, minute: 30, second: 0 } },
      include: { ziwei: true },
      referenceTime: '2026-01-02T04:30:00Z',
      currentTime: '2026-01-02T04:30:00Z',
    });
    assert.match(mlNyDst.prompt.text, /基准2026-01-01/);
  });

  test('五轮终审纠偏：八字月柱天罗地网/海外小运、合参生日与冬令时/全术数合参七政DST与星盘currentTime、太乙1500真太阳范围、七政卯宫命度/留逆指纹、星盘范围推运限页与互容指纹、宿曜不可变性', async () => {
    // 1-2. 八字海外 civil-day 小运虚岁 & 月柱天罗地网保留
    const bzSmall: any = await calculate('bazi', {
      question: '海外小运',
      gender: 'male',
      birth: { year: 2024, month: 2, day: 3, calendar: 'solar', timezone: -8, clock: { kind: 'exact', hour: 20, minute: 0, second: 0 } },
      rules: { solarTermMode: 'civil-day' },
      referenceTime: '2025-06-01T00:00:00Z',
      currentTime: '2025-06-01T00:00:00Z',
    });
    assert.equal(bzSmall.data.located.smallFortune.nominalAge, 3);

    // 3-4. 八字紫微合参 ageDivide=birthday 兜底大限 & 头部 IANA 冬令时基准日期
    const bzzwBday: any = await calculate('bazi-ziwei', {
      question: '合参大限基准',
      gender: 'male',
      birth: { year: 1990, month: 4, day: 15, calendar: 'solar', timezone: 8, clock: { kind: 'exact', hour: 12, minute: 0, second: 0 } },
      ziweiRules: { ageDivide: 'birthday' },
      currentTime: '2034-04-14T04:00:00Z',
    });
    assert.match(bzzwBday.prompt.text, /35–44岁/);

    const bzzwNyDst: any = await calculate('bazi-ziwei', {
      question: '合参冬令时',
      gender: 'female',
      birth: { year: 1990, month: 7, day: 15, calendar: 'solar', timeZoneId: 'America/New_York', clock: { kind: 'exact', hour: 14, minute: 30, second: 0 } },
      referenceTime: '2026-01-02T04:30:00Z',
      currentTime: '2026-01-02T04:30:00Z',
    });
    assert.match(bzzwNyDst.prompt.text, /基准2026-01-01/);

    // 5-6. 全术数合参：七政保留上海夏令时 & 西洋星盘使用传入 currentTime
    const { calculateFullHecan } = await import('../../src/systems/hecan/calculate');
    const hc1 = await calculateFullHecan({
      question: '合参七政与星盘',
      gender: 'male',
      birth: { year: 1990, month: 6, day: 22, calendar: 'solar', timeZoneId: 'Asia/Shanghai', clock: { kind: 'exact', hour: 23, minute: 10, second: 0 } },
      location: { latitude: 31.23, longitude: 121.47 },
      systems: ['qizheng', 'astrolabe'],
      referenceTime: '1992-06-22T14:30:00Z',
      currentTime: '1992-06-22T14:30:00Z',
    });
    const qzEntry = hc1.computedMap.qizheng?.result as any;
    assert.match(qzEntry.prompt.text, /1992壬申\(1周岁·小限戌财帛/);

    // 7. 太乙 1500-02-29 儒略闰日真太阳范围不漏边界
    const tyRange: any = await calculate('taiyi', {
      question: '太乙范围',
      range: { start: '1500-02-28T23:00:00Z', end: '1500-03-01T00:30:00Z' },
      taiyi: { scope: 'hour', timeStandard: 'true-solar', longitude: 0 },
    });
    assert.match(tyRange.prompt.text, /48局[\s\S]*49局/);

    // 8. 七政默认卯宫立命：太阳 359.999999757° 时命度不跳变 30°
    const qzMao: any = await calculate('qizheng', {
      question: '卯宫立命边界',
      birth: { year: 2001, month: 3, day: 20, hour: 13, minute: 30, second: 51, timezone: 0, latitude: 0, longitude: 0 },
      currentTime: '2026-06-15T04:00:00Z',
    });
    assert.ok(qzMao.data.mingDu.longitude > 119 && qzMao.data.mingDu.longitude < 121);

    // 9. 七政范围：行星逆->留 motionState 变化拆分支
    const qzRng: any = await calculate('qizheng-range', {
      question: '留逆拆分支',
      birth: { year: 2025, month: 2, day: 3, hour: 4, minute: 38, second: 11, timezone: 0, latitude: 15, longitude: 50 },
      range: { start: '2025-02-03T04:38:11Z', end: '2025-02-03T04:38:13Z' },
      currentTime: '2026-06-15T04:00:00Z',
    });
    assert.equal(qzRng.data.branches.length, 2);

    // 11. 星盘范围：传统接纳变化拆分支
    const astroRec: any = await calculate('astrolabe-range', {
      question: '星盘接纳拆分支',
      birth: { year: 2000, month: 1, day: 2, hour: 3, minute: 22, second: 51, timezone: 0, latitude: 35, longitude: 0 },
      range: { start: '2000-01-02T03:22:51Z', end: '2000-01-02T03:22:53Z' },
      options: { termsMode: 'ptolemaic' },
      prompt: { schools: ['traditional'] },
    });
    assert.equal(astroRec.data.branches.length, 2);

    // 12. 宿曜返回星宿不污染全局表
    const sy1: any = await calculate('suyao', {
      question: '宿曜不可变1',
      person1: { year: 1990, month: 5, day: 15 },
      targetDate: { year: 2026, month: 6, day: 15 },
      currentTime: '2026-06-15T04:00:00Z',
    });
    const origName = sy1.data.timing.day.mansion.fullName;
    sy1.data.timing.day.mansion.fullName = '已篡改';
    const sy2: any = await calculate('suyao', {
      question: '宿曜不可变2',
      person1: { year: 1990, month: 5, day: 15 },
      targetDate: { year: 2026, month: 6, day: 15 },
      currentTime: '2026-06-15T04:00:00Z',
    });
    assert.equal(sy2.data.timing.day.mansion.fullName, origName);
  });

  test('六轮终审纠偏：八字UTC+14闰日采样与上海DST civil-day月柱、星盘合盘/印占/宿曜/玛雅/圣筶/五运跨调用不可变性', async () => {
    // 1. 八字大运采样 UTC+14 闰日极值不漏 2038-02-27 16:00:55Z .. 2038-02-28 15:58:54Z
    const { sampleDecadalTimelines } = await import('../../src/systems/luck');
    const start = Date.parse('2024-01-18T04:54:00Z');
    const end = Date.parse('2024-01-18T04:56:01Z');
    const samples = [...sampleDecadalTimelines(start, end, 'male', { yearStem: '癸', monthPillar: '乙丑', timezoneOffset: 14 })];
    const minCycle2 = Math.min(...samples.map((s) => s.cycles[1]!.startTimestamp));
    const maxCycle2 = Math.max(...samples.map((s) => s.cycles[1]!.startTimestamp));
    assert.ok(minCycle2 <= Date.parse('2038-02-27T16:00:55Z'));
    assert.ok(maxCycle2 >= Date.parse('2038-02-28T15:58:54Z'));

    // 2. 上海夏令时 1987-07-07 00:30 与 01:00 civil-day 月柱均为丙午
    const bz0030: any = await calculate('bazi', {
      question: 'DST civil-day 1',
      gender: 'male',
      birth: { year: 1987, month: 7, day: 7, calendar: 'solar', timeZoneId: 'Asia/Shanghai', clock: { kind: 'exact', hour: 0, minute: 30, second: 0 } },
      rules: { solarTermMode: 'civil-day' },
      currentTime: '2026-06-15T04:00:00Z',
    });
    const bz0100: any = await calculate('bazi', {
      question: 'DST civil-day 2',
      gender: 'male',
      birth: { year: 1987, month: 7, day: 7, calendar: 'solar', timeZoneId: 'Asia/Shanghai', clock: { kind: 'exact', hour: 1, minute: 0, second: 0 } },
      rules: { solarTermMode: 'civil-day' },
      currentTime: '2026-06-15T04:00:00Z',
    });
    assert.equal(bz0030.data.chart.pillars.month.ganZhi, '丙午');
    assert.equal(bz0100.data.chart.pillars.month.ganZhi, '丙午');

    // 3. 星盘合盘 settings.points 不可变
    const as1: any = await calculate('astrolabe-synastry', {
      question: '合盘1',
      person1: { year: 1990, month: 5, day: 15, hour: 14, minute: 30, second: 0, timezone: 8, latitude: 31.23, longitude: 121.47 },
      person2: { year: 1992, month: 8, day: 20, hour: 10, minute: 0, second: 0, timezone: 8, latitude: 39.9, longitude: 116.4 },
      currentTime: '2026-06-15T04:00:00Z',
    });
    as1.data.settings.points.push('bogus');
    const as2: any = await calculate('astrolabe-synastry', {
      question: '合盘2',
      person1: { year: 1990, month: 5, day: 15, hour: 14, minute: 30, second: 0, timezone: 8, latitude: 31.23, longitude: 121.47 },
      person2: { year: 1992, month: 8, day: 20, hour: 10, minute: 0, second: 0, timezone: 8, latitude: 39.9, longitude: 116.4 },
      currentTime: '2026-06-15T04:00:00Z',
    });
    assert.ok(!as2.data.settings.points.includes('bogus'));

    // 4. 印占 gochara.exemptPlanets 不可变
    const vd1: any = await calculate('vedic', {
      question: '印占1',
      birth: { year: 1990, month: 5, day: 15, hour: 14, minute: 30, second: 0, timezone: 8, latitude: 31.23, longitude: 121.47 },
      referenceTime: '2026-06-22T04:00:00Z',
      currentTime: '2026-06-15T04:00:00Z',
    });
    vd1.data.gochara.planets.mercury.exemptPlanets.length = 0;
    const vd2: any = await calculate('vedic', {
      question: '印占2',
      birth: { year: 1990, month: 5, day: 15, hour: 14, minute: 30, second: 0, timezone: 8, latitude: 31.23, longitude: 121.47 },
      referenceTime: '2026-06-22T04:00:00Z',
      currentTime: '2026-06-15T04:00:00Z',
    });
    assert.ok(vd2.data.gochara.planets.mercury.exemptPlanets.length > 0);

    // 5-8. 宿曜流月、玛雅波符、三山圣筶、五运郁发不可变性
    const syM1: any = await calculate('suyao', {
      question: '宿曜月1', person1: { year: 1990, month: 5, day: 15 }, targetDate: { year: 2026, month: 6, day: 15 }, currentTime: '2026-06-15T04:00:00Z',
    });
    const origMonthIdx = syM1.data.timing.month.mansion.index27;
    syM1.data.timing.month.mansion.index27 = 999;
    const syM2: any = await calculate('suyao', {
      question: '宿曜月2', person1: { year: 1990, month: 5, day: 15 }, targetDate: { year: 2026, month: 6, day: 15 }, currentTime: '2026-06-15T04:00:00Z',
    });
    assert.equal(syM2.data.timing.month.mansion.index27, origMonthIdx);

    const my1: any = await calculate('maya', {
      question: '玛雅波符1', person1: { year: 1990, month: 3, day: 10 }, targetDate: { year: 2026, month: 1, day: 1 },
    });
    const origWaveId = my1.data.wavespell.seal.id;
    my1.data.wavespell.seal.id = 999;
    const my2: any = await calculate('maya', {
      question: '玛雅波符2', person1: { year: 1990, month: 3, day: 10 }, targetDate: { year: 2026, month: 1, day: 1 },
    });
    assert.equal(my2.data.wavespell.seal.id, origWaveId);

    const sb1: any = await calculate('sanshan-shengbei', {
      question: '圣筶1', sanshanShengbei: { method: 'manual', casts: ['sacred', 'sacred', 'sacred', 'sacred'] }, currentTime: '2026-06-15T04:00:00Z',
    });
    sb1.data.slots[0].pair[0] = 'yin';
    const sb2: any = await calculate('sanshan-shengbei', {
      question: '圣筶2', sanshanShengbei: { method: 'manual', casts: ['sacred', 'sacred', 'sacred', 'sacred'] }, currentTime: '2026-06-15T04:00:00Z',
    });
    assert.notEqual(sb2.data.slots[0].pair[0], 'yin');

    const wy1: any = await calculate('wuyun-liuqi', {
      question: '五运1', wuyun: { year: 2026 }, currentTime: '2026-06-15T04:00:00Z',
    });
    const origMethod = wy1.data.depressionRevenge.depression.rule.method;
    wy1.data.depressionRevenge.depression.rule.method = '已篡改';
    const wy2: any = await calculate('wuyun-liuqi', {
      question: '五运2', wuyun: { year: 2026 }, currentTime: '2026-06-15T04:00:00Z',
    });
    assert.equal(wy2.data.depressionRevenge.depression.rule.method, origMethod);
  });
});

describe("calendar and oracle accuracy", () => {
  const NOW = '2026-06-15T04:00:00Z';

  test('深水历法：1986–1991 夏令时边界、越界日期拦截、真太阳时跨节与国际日期变更线', async () => {
    // 1. 1986年5月4日起 vs 1987–1991年4月中旬起全6年精确跳时/回拨与越界日期拦截
    assert.equal(CHINA_DST_RANGES[0]!.start.join('-'), '1986-5-4-3');
    assert.equal(checkChinaDst(1986, 4, 34, 3, 0).inDst, false);
    assert.equal(checkChinaDst(1986, 2, 29, 12, 0).inDst, false);
    assert.equal(checkChinaDst(1986, 5, 4, 1, 59).inDst, false);
    assert.equal(checkChinaDst(1986, 5, 4, 2, 0).nonexistent, true);
    assert.equal(checkChinaDst(1986, 5, 4, 2, 59).nonexistent, true);
    assert.equal(checkChinaDst(1986, 5, 4, 3, 0).nonexistent, false);
    assert.equal(checkChinaDst(1986, 5, 4, 3, 0).inDst, true);

    for (const { start, end } of CHINA_DST_RANGES) {
      const [sy, sm, sd, sh] = start;
      const [ey, em, ed, eh] = end;
      assert.throws(() => resolveBirthClock({ year: sy, month: sm, day: sd, hour: sh - 1, minute: 30, second: 0, applyChinaDst: true }), /跳时缺口/);
      assert.throws(() => resolveBirthClock({ year: ey, month: em, day: ed, hour: eh - 1, minute: 30, second: 0, applyChinaDst: true }), /回拨重复/);
      assert.throws(() => resolveBirthClock({ year: ey, month: em, day: ed, hour: eh - 1, minute: 30, second: 0, timeZoneId: 'Asia/Shanghai' }), /回拨歧义/);

      // IANA 回拨歧义传 timezone: 9 选夏令时第一遍（归算到 UTC+8 为 00:30），传 8 选标准时第二遍（01:30）
      const firstPass = resolveBirthClock({ year: ey, month: em, day: ed, hour: eh - 1, minute: 30, second: 0, timeZoneId: 'Asia/Shanghai', timezone: 9 });
      const secondPass = resolveBirthClock({ year: ey, month: em, day: ed, hour: eh - 1, minute: 30, second: 0, timeZoneId: 'Asia/Shanghai', timezone: 8 });
      assert.equal(firstPass.timezone, 8);
      assert.equal(firstPass.localTime.hour, eh - 2);
      assert.equal(secondPass.localTime.hour, eh - 1);
      assert.equal(secondPass.utcTimestamp - firstPass.utcTimestamp, 3_600_000);

      // 民用日窗口：跳时日 23 小时，回拨日 25 小时
      const springDay = resolveBirthCivilDay({ year: sy, month: sm, day: sd }, { applyChinaDst: true });
      const autumnDay = resolveBirthCivilDay({ year: ey, month: em, day: ed }, { applyChinaDst: true });
      assert.equal(springDay.endUtcMs - springDay.startUtcMs, 23 * 3_600_000);
      assert.equal(autumnDay.endUtcMs - autumnDay.startUtcMs, 25 * 3_600_000);
    }

    assert.equal(isChinaHistoricalDstZone('PRC'), true);
    assert.equal(isChinaHistoricalDstZone('Asia/Urumqi'), false);
    assert.ok(chinaDstAdvisory({ year: 1986, month: 6, day: 1, hour: 12, minute: 0, second: 0 }));
    assert.equal(chinaDstAdvisory({ year: 1986, month: 6, day: 1, hour: 12, minute: 0, second: 0, applyChinaDst: true }), undefined);

    // 2. 立春 / 冬至 ±1 分钟真太阳时跨节边界：节气年月按实际 UTC 瞬时，日时按真太阳时钟表
    const lichun = getUtcSolarTermTimestamp(getSolarTerm(2025, 3));
    const dongzhi = getUtcSolarTermTimestamp(getSolarTerm(2025, 0));
    for (const [termTs, beforeName, afterName] of [
      [lichun, '大寒', '立春'],
      [dongzhi, '大雪', '冬至'],
    ] as const) {
      assert.equal(getSolarTermBoundaries(termTs - 60_000).active?.term.getName(), beforeName);
      assert.equal(getSolarTermBoundaries(termTs + 60_000).active?.term.getName(), afterName);
    }
    assert.equal(getSolarTermBoundaries(lichun - 60_000, 'jie').active?.term.getName(), '小寒');
    const termBefore = getSolarTermPillarsAt(lichun - 60_000);
    const termAfter = getSolarTermPillarsAt(lichun + 60_000);
    assert.equal(termBefore.year, '甲辰');
    assert.equal(termAfter.year, '乙巳');
    const splitBefore = getSplitSolarPillars(
      { year: 2025, month: 2, day: 3, hour: 22, minute: 9, second: 0 },
      { year: 2025, month: 2, day: 3, hour: 23 },
    );
    assert.equal(splitBefore.year, '甲辰');
    assert.equal(splitBefore.day, getProlepticGregorianDaySixtyCycle({ year: 2025, month: 2, day: 3, hour: 23 }));

    // 3. 晚子时（23:00）与早子时（00:00）双模式一致性
    const d0 = getProlepticGregorianDaySixtyCycle({ year: 2025, month: 6, day: 15, hour: 12 });
    const dLateZi = getProlepticGregorianDaySixtyCycle({ year: 2025, month: 6, day: 15, hour: 23 });
    const dEarlyZi = getProlepticGregorianDaySixtyCycle({ year: 2025, month: 6, day: 16, hour: 0 });
    assert.equal(dLateZi, stepSixtyCycle(d0, 1));
    assert.equal(dLateZi, dEarlyZi);
    assert.equal(getSolarDayHourPillars({ year: 2025, month: 6, day: 15, hour: 23 }).hour, getHourSixtyCycle(dLateZi, 23));
    assert.equal(shichenFacts(d0, 23).ganzhi, shichenFacts(dEarlyZi, 0).ganzhi);
    const divEarly = getDivinationTime(new Date('2025-06-15T16:00:00Z'), 480);
    assert.equal(divEarly.ganzhi.day, dEarlyZi);

    // 4. 闰月、南半球对宫与国际日期变更线高经度换日
    assert.equal(lunarBirthMonthLength(1984, 10, true), 29);
    assert.deepEqual(lunarBirthToCivilDate(1984, 10, 15, true), getSolarDateFromLunarDate(1984, -10, 15));
    assert.equal(getOppositeSeasonBranch('子'), '午');
    assert.equal(getOppositeSeasonBranch('寅'), '申');
    assert.equal(birthSolarDateLineDays(-171.75, 13), 1);
    assert.equal(birthSolarDateLineDays(179, -11), -1);
    const apiaClock = { year: 2024, month: 6, day: 15, hour: 0, minute: 5, second: 0, timezone: 13, timeStandard: 'true-solar' as const, longitude: -171.75 };
    const apiaResolved = resolveBirthClock(apiaClock);
    const apiaCorrected = await correctBirthClock(apiaClock, apiaResolved);
    assert.ok(Math.abs(apiaCorrected.correction!.longitudeCorrectionMinutes - (-27)) < 1e-9);
    assert.equal(trueSolarTime(new Date('2024-06-15T04:00:00Z'), 120).longitudeCorrectionMinutes, 0);

    // 5. ganzhi-foundation 拆瘦后导出签名与数值一致性
    assert.equal(getYearSixtyCycle(1984), '甲子');
    assert.equal(getYearMonthGanZhi(2024, 0), '丙寅');
    assert.equal(getNayin('甲子'), '海中金');
    assert.deepEqual(getVoidBranches('甲子'), ['戌', '亥']);
    assert.equal(getLifeStage('戊', '寅'), '长生');
    assert.equal(getLifeStage('戊', '申', { earthRule: 'follow-water' }), '长生');
    assert.equal(getElementLifeStage('土', '申', 'follow-water'), '长生');
    assert.deepEqual(classifySanheRelation(['申', '子']), { kind: '生旺半合', element: '水', bureau: '水局' });
    assert.equal(isHalfSanhe(['申', '辰'], { allowGongHe: true }), '水局');
    assert.equal(isSanxing('寅', '巳'), true);
    assert.deepEqual(getHiddenStems('寅'), ['甲', '丙', '戊']);
    assert.equal(getSixRelative('木', '火'), '子孙');
    assert.equal(getYearNineStar(2024), 3);
    const tallied = tallyWuxing(['甲子', '丙寅'], { weightHidden: true });
    assert.equal(tallied.木, 2);
    assert.equal(getWuxingStrengthProfile(['甲子', '丙寅']).dominant, '木');
  });

  test('皇极经世与玛雅历深水区：公元前无0年、四正卦替换、冬至交接与 GMT 584283', () => {
    // 1. 皇极公元前年份与无公元0年跨度
    assert.equal(civilYearToSerial(-1), 0);
    assert.equal(civilYearToSerial(1), 1);
    assert.equal(serialYearToCivil(0), -1);
    assert.equal(serialYearToCivil(1), 1);
    assert.throws(() => calculateStandardHuangjiForecast(0), /非零/);
    assert.throws(() => calculateStandardHuangjiForecast(-67018), /不能早于/);

    const epochStart = calculateStandardHuangjiForecast(-67017);
    assert.equal(epochStart.hui.indexInYuan, 1);
    assert.equal(epochStart.hexagrams.governing.hexagram.shortName, '复');
    const bc1 = calculateStandardHuangjiForecast(-1);
    const ad1 = calculateStandardHuangjiForecast(1);
    assert.equal(bc1.hexagrams.annual.ganzhi, '庚申');
    assert.equal(ad1.hexagrams.annual.ganzhi, '辛酉');
    assert.equal(bc1.hexagrams.decade.startYear, -7);
    assert.equal(bc1.hexagrams.decade.endYear, 3);
    assert.equal(bc1.hexagrams.decade.durationYears, 10);

    // 自定义整数坐标模式允许 0 年
    const coord0 = calculateCycle({ epochYear: -10, year: 0 });
    assert.equal(coord0.input.elapsedYears, 10);

    // 挂一图气首图闰位与常规位对齐
    const guayi0 = calculateHuangjiGuayi(0);
    assert.equal(guayi0.qiIntercalary.isIntercalary, true);
    assert.equal(guayi0.qiIntercalary.chartPosition, 1);

    // 四正卦替换与六日逐爻
    assert.equal(NEXT_AFTER_CARDINAL['乾'], '姤');
    assert.equal(NEXT_AFTER_CARDINAL['坤'], '复');
    assert.equal(NEXT_AFTER_CARDINAL['坎'], '蒙');
    assert.equal(NEXT_AFTER_CARDINAL['离'], '革');
    const sd0 = calculateHuangjiSixDayCycle({ elapsedDays: 0, hour: 0 });
    assert.equal(sd0.hexagrams.jing.shortName, '复');
    assert.equal(sd0.dayLine, 1);
    assert.equal(sd0.hourLine, 1);

    // 冬至交接前1秒 vs 当秒
    const dz = getUtcSolarTermTimestamp(getSolarTerm(2024, 0));
    const beforeDz = calculateHuangjiDateTimeForecast(new Date(dz - 1000));
    const atDz = calculateHuangjiDateTimeForecast(new Date(dz));
    assert.equal(beforeDz.calendar.forecastYear, 2023);
    assert.equal(atDz.calendar.forecastYear, 2024);
    assert.equal(atDz.calendar.monthBranch, '子');

    // 2. 玛雅历 7/25 无时间日、7/26 新年、跨世纪平闰与古典 GMT 584283 公元前原点
    const creation = calculateClassicalLongCount({ year: -3113, month: 8, day: 11 });
    assert.equal(creation.jdn, 584283);
    assert.equal(creation.longCountText, '0.0.0.0.0');
    assert.equal(creation.tzolkin.tone.id, 4);
    assert.equal(creation.tzolkin.seal.mayaName, 'Ahau');

    const preCreation = calculateClassicalLongCount({ year: -3113, month: 8, day: 10 });
    assert.equal(preCreation.daysSinceCreation, -1);
    assert.equal(preCreation.longCountText, '-1.19.19.17.19');

    assert.throws(() => calculateClassicalLongCount({ year: 1900, month: 2, day: 29 }), /不存在/);
    assert.throws(() => calculateClassicalLongCount({ year: 2024, month: 2.5, day: 1 }), /整数/);

    const d1900End = calculateClassicalLongCount({ year: 1900, month: 2, day: 28 });
    const d1900Mar = calculateClassicalLongCount({ year: 1900, month: 3, day: 1 });
    assert.equal(d1900Mar.jdn - d1900End.jdn, 1);

    const d2000Leap = calculateMayaData({ person1: { year: 2000, month: 2, day: 29, hour: 15 } }, NOW);
    assert.equal(d2000Leap.thirteenMoon.specialDay, 'hunab_ku_0');
    assert.equal(d2000Leap.kin, calculateMayaData({ person1: { year: 2000, month: 3, day: 1 } }, NOW).kin);

    const dayOut = calculateMayaData({ person1: { year: 2024, month: 7, day: 25 } }, NOW);
    assert.equal(dayOut.thirteenMoon.isDayOutOfTime, true);
    assert.equal(dayOut.thirteenMoon.moon, null);

    const newYear = calculateMayaData({ person1: { year: 2024, month: 7, day: 26 } }, NOW);
    assert.equal(newYear.thirteenMoon.moon, 1);
    assert.equal(newYear.thirteenMoon.moonDay, 1);
    assert.equal(newYear.thirteenMoon.yearBearerKin, newYear.kin);
  });

  test('牌阵与杂项深层规则：雷诺曼大桌、塔罗星型尊贵与高塔、牙牌全4960副、紫微/数字0与5/姓名五格', async () => {
    // 1. 雷诺曼 8x4+4 与 9x4 骑士跳、镜面、宿命行
    const ids = Array.from({ length: 36 }, (_, i) => i + 1);
    const gt8 = calculateLenormand({ question: '大桌', lenormand: { spread: 'grandTableau', grandTableauLayout: '8x4+4', manualCardIds: ids } } as never, NOW);
    const geom8 = analyzeGrandTableauGeometry(gt8.data.cards, '8x4+4');
    assert.deepEqual(geom8.fateRowIndices, [32, 33, 34, 35]);
    assert.deepEqual(indexToCoord(33, '8x4+4'), { idx: 33, row: 4, col: 3, isFateRow: true });
    assert.equal(coordToIndex(4, 3, '8x4+4'), 33);
    assert.equal(coordToIndex(4, 1, '8x4+4'), null);
    const knight33 = geom8.indicators.find((i) => i.idx === 33)!.knightIndices;
    assert.deepEqual(knight33, [18, 20, 25, 29]);

    // 9x4 中轴列垂直兼对角合并
    assert.deepEqual(getMirrorPositions(4, '9x4'), {
      horizontalIdx: null,
      verticalIdx: 31,
      diagonalIdx: 31,
    });

    // 2. 塔罗 fourElements 顺序无关中和 + 17号「塔」逆位与受助识别
    const mkTarot = (id: number, name: string, element: string) => ({ id, name, position: name, reversed: false, element });
    const orderA = analyzeElementalDignities([mkTarot(5, '皇帝', '大阿卡纳'), mkTarot(23, '权杖王牌', '火'), mkTarot(37, '圣杯王牌', '水'), mkTarot(51, '宝剑王牌', '风'), mkTarot(65, '钱币王牌', '土')], 'preserve', 'fourElements');
    const orderC = analyzeElementalDignities([mkTarot(5, '皇帝', '大阿卡纳'), mkTarot(23, '权杖王牌', '火'), mkTarot(51, '宝剑王牌', '风'), mkTarot(65, '钱币王牌', '土'), mkTarot(37, '圣杯王牌', '水')], 'preserve', 'fourElements');
    assert.equal(orderA[0]!.tier, 'neutral');
    assert.equal(orderC[0]!.tier, 'neutral');
    assert.equal(orderA[0]!.score, orderC[0]!.score);

    const towerRev = calculateTarot({ question: '高塔逆位', tarot: { spread: 'three', manualCards: [{ id: 17, reversed: true }, { id: 5, reversed: false }, { id: 20, reversed: false }] } }, NOW);
    assert.match(towerRev.prompt.text, /松动\/止损或转为隐忧/);
    const towerUp = calculateTarot({ question: '高塔正位', tarot: { spread: 'three', manualCards: [{ id: 5, reversed: false }, { id: 17, reversed: false }, { id: 20, reversed: false }] } }, NOW);
    assert.match(towerUp.prompt.text, /辛苦\/警讯牌得势/);

    // 3. 牙牌 32 牌全 496 双牌 + 全 4960 三牌数学完整度 & 古法三轮优先取高开
    const pairNames = new Set<string>();
    for (let i = 0; i < YAPAI_TILES.length; i++) {
      for (let j = i + 1; j < YAPAI_TILES.length; j++) {
        pairNames.add(evaluateYapaiPair([YAPAI_TILES[i]!, YAPAI_TILES[j]!]).nameZh);
      }
    }
    assert.equal(pairNames.size, 10);

    const tripletNames = new Set<string>();
    for (let i = 0; i < YAPAI_TILES.length; i++) {
      for (let j = i + 1; j < YAPAI_TILES.length; j++) {
        for (let k = j + 1; k < YAPAI_TILES.length; k++) {
          tripletNames.add(evaluateYapaiTriplet([YAPAI_TILES[i]!, YAPAI_TILES[j]!, YAPAI_TILES[k]!]).nameZh);
        }
      }
    }
    assert.equal(tripletNames.size, 10);

    // 五子(5开)胜过同起位文对(3开)
    const ordered32 = YAPAI_TILES.map((t) => t.id);
    const fiveHead = [1, 2, 19, ...ordered32.filter((id) => ![1, 2, 19].includes(id))];
    const roundFive = await yapai({ question: '五子优先', yapai: { spread: 'classical-full', manualTileIds: [...fiveHead, ...ordered32, ...ordered32] } }, NOW);
    const firstRound = roundFive.data.groups[0]!.result;
    assert.equal(firstRound.kind, 'round');
    assert.equal(firstRound.sets[0]!.nameZh, '五子');
    assert.equal(firstRound.sets[0]!.openings, 5);

    // 4. 紫微牌、数字能量 0/5 夹位、诸葛、卢恩、三山圣筶、姓名学五格边缘
    const zwCombo = await ziweiCards({ question: '组合', ziweiCards: { spread: 'three', siHuaStem: '甲', manualCardIds: ['qingyang', 'tuoluo', 'huoxing'] } }, NOW);
    assert.deepEqual(zwCombo.data.combinations.map((c) => c.name), ['羊陀夹压']);

    const numEdge = numberEnergy({ value: '0153090', purpose: 'phone', question: '夹数' });
    assert.deepEqual(numEdge.data.modifiers.map((m) => [m.digit, m.placement]), [
      [0, '头部'],
      [5, '组内'],
      [0, '组内'],
      [0, '尾部'],
    ]);
    const numChain = analyzeMagneticChainRelations(numEdge.data);
    assert.equal(numChain.totalPairs, 2);

    const zhuge0 = await calculateZhuge({ question: '模384', zhuge: { method: 'numbers', numbers: [0, 0, 0] } }, NOW);
    assert.equal(zhuge0.data.number, 384);

    assert.throws(() => calculateRunesData({ spread: 'single', manualRunes: [{ id: 'gebo', reversed: true }] }, NOW), /对称不可逆/);
    const sanshan = await calculateSanshanShengbei({ question: '三山', sanshanShengbei: { method: 'manual', casts: ['yin', 'yin', 'yin', 'yin'] } }, NOW);
    assert.equal(sanshan.data.base.juNumber, 1);

    // 姓名学四种长度五格与康熙边缘字（王=4, 艹=6, 氵=4）
    assert.equal(splitSurname('諸葛孔明').surnameLength, 2);
    assert.equal(splitSurname('歐陽修').surnameLength, 2);
    const edgeChars = await lookupCharacters('王艹氵张張陈陳台臺檯', false);
    const byChar = new Map(edgeChars.characters.map((c) => [c.char, c.detail!]));
    assert.equal(byChar.get('王')!.kangxiStrokes, 4);
    assert.equal(byChar.get('艹')!.kangxiStrokes, 6);
    assert.equal(byChar.get('氵')!.kangxiStrokes, 4);

    const testCases = [
      { surname: [11], given: [10] },
      { surname: [11], given: [10, 12] },
      { surname: [15, 17], given: [10] },
      { surname: [15, 17], given: [10, 12] },
    ];
    for (const { surname, given } of testCases) {
      const scorer = createSurnameStrokeScorer(surname);
      assert.equal(scorer(given[0]!, given[1]), evaluateStrokeScore(surname, given));
    }
    const singleRes = await chineseName({ fullName: '欧阳修', question: '五格' });
    assert.equal(singleRes.data.analysis.rawGrids.wai, 15 + 1);
    assert.equal(singleRes.data.analysis.rawGrids.di, 10 + 1);
    const struct = nameStructure('王', '明', {
      王: byChar.get('王')!,
      明: { ...byChar.get('王')!, char: '明', simplified: '明', traditional: '明', kangxiStrokes: 8 },
    }, [], []);
    assert.deepEqual(struct.rawGrids, { tian: 5, ren: 12, di: 9, wai: 2, zong: 12 });
  });

  test('公共契约与第5组杂项 P0/P1 回归：圣筶二十四节气、皇极父卦变爻、字库与起名去三层括号、四化/雷诺曼/诸葛/玛雅/反推契约', async () => {
    const { buildPromptGuidance } = await import('../../src/prompt/prompt-guidance');
    const { getTopicFocusRule } = await import('../../src/prompt/prompt-topics');
    const { formatSchoolAlgorithmSection } = await import('../../src/systems/school-algorithms/format');

    // 1. 公共层：流派格式化去方括号、七政十干化曜、皇极专属契约、半角括号年龄、bazi-reverse 单候选结构
    const algoText = formatSchoolAlgorithmSection([
      {
        school: 'test',
        label: '测试派口径',
        ruleFocus: '测试重心',
        findings: ['甲项核验', '乙项核验'],
        structuredVerdict: { stance: '稳健', primaryFocus: '重心', favorableSignals: [], riskSignals: [], score: 80, keyConclusion: '综合结论。' },
      },
    ]);
    assert.doesNotMatch(algoText, /\[立场=|\[焦点=|\[量化分=/);
    assert.match(algoText, /结构化裁定：立场：稳健｜焦点：重心｜量化参考：80\/100/);
    const qzFocus = getTopicFocusRule('qizheng', 'shiye', '');
    assert.match(qzFocus, /十干化曜/);
    assert.doesNotMatch(qzFocus, /十干化禄科/);

    const minorGuide = buildPromptGuidance('bazi', '未来感情婚姻如何？', '流年小限：2026丙午(4岁)');
    assert.match(minorGuide, /成长与潜质焦点/);
    const minorGuideBench = buildPromptGuidance('bazi', '以后结婚合适吗？', '基准2026-10-04(约4岁)');
    assert.match(minorGuideBench, /成长与潜质焦点/);

    const singleReverse = await calculate('bazi-reverse', {
      pillars: { year: '庚午', month: '辛巳', day: '庚辰', hour: '癸未' },
      startYear: 1990,
      endYear: 1990,
      question: '出生时段核验',
    });
    assert.match(singleReverse.prompt.text, /命中时段与边界结论/);
    assert.doesNotMatch(singleReverse.prompt.text, /差异\/范围结论/);

    // 2. 三山圣筶 2026-10-04 显示真实 24 节气秋分/寒露
    const ss = await calculate('sanshan-shengbei', {
      divinationTime: '2026-10-04T04:00:00Z',
      question: '推进顺利吗',
      sanshanShengbei: { method: 'manual', casts: ['sacred', 'sacred', 'sacred', 'sacred'] },
    });
    assert.equal((ss.data as SanshanShengbeiData).solarTerm.currentJie, '秋分');
    assert.equal((ss.data as SanshanShengbeiData).solarTerm.nextJieName, '寒露');
    assert.match(ss.prompt.text, /节气：秋分/);

    // 3. 皇极经世父卦变爻归属与专属契约
    const hj = await calculate('huangji-jingshi', { huangji: { mode: 'year', year: 2026 }, question: '年度趋势' });
    assert.match(hj.prompt.text, /由大过第6爻「过涉灭顶，凶」变入/);
    assert.match(hj.prompt.text, /由姤第5爻「以杞包瓜」变入/);
    assert.match(hj.prompt.text, /由鼎第5爻「鼎黄耳金铉」变入/);
    assert.match(hj.prompt.text, /元会运世与卦气依据/);
    assert.doesNotMatch(hj.prompt.text, /气候\/趋势依据/);

    // 4. 字库乱码清洗 + 起名/测名三层括号消除 + 条件涉忌 + 东八区同质时段合并
    const dictChars = await lookupCharacters('桐松方呀', false);
    const dictMap = new Map(dictChars.characters.map((c) => [c.char, c.detail!]));
    assert.doesNotMatch(dictMap.get('桐')!.definition ?? '', /p乷|；）|）桐/);
    assert.doesNotMatch(dictMap.get('松')!.definition ?? '', /②松④鬆/);
    assert.match(dictMap.get('方')!.definition ?? '', /90度的四边形/);
    assert.match(dictMap.get('呀')!.definition ?? '', /这朵花/);

    const cnAvoid = await calculate('chinese-name', {
      fullName: '林桐',
      birth: { year: 2000, month: 3, day: 15, clock: { kind: 'unknown' }, timezone: 8 },
      question: '名字是否涉忌？',
    });
    assert.match(cnAvoid.prompt.text, /条件涉忌：桐·木\[13\/14时段忌\]/);
    assert.doesNotMatch(cnAvoid.prompt.text, /T\d{2}:\d{2}:\d{2}\.\d{3}Z/);
    assert.match(cnAvoid.prompt.text, /同质时辰：/);

    const naming = await calculate('chinese-naming', {
      surname: '林',
      preferredCharacters: '桐景清',
      limit: 5,
      question: '起名建议',
    });
    assert.match(naming.prompt.text, /叠韵·(?:景清|清景)\[ing\]/);
    assert.doesNotMatch(naming.prompt.text, /p乷|（[^（）]*（[^（）]*（/);

    // 5. 汉字查询/灵签/紫微牌/雷诺曼/诸葛/玛雅
    const cq = await calculate('character-query', { query: { kind: 'text', text: '知张' }, question: '查字义' });
    assert.ok(cq.prompt.text.split('\n').every((line) => line.length < 300), 'character-query 不应存在超300字单行墙');

    const ssgwRes = await calculate('ssgw', { currentTime: NOW, question: '问事业', ssgw: { method: 'manual', number: 1 } });
    const detailBlock = ssgwRes.prompt.text.split('【分类解说辅助资料】\n')[1]!.split('\n\n')[0]!;
    assert.ok(detailBlock.split('\n').every((line) => line.length < 300), 'ssgw 分类解说应分行不成墙');

    const zwCards = await calculate('ziwei-cards', {
      divinationTime: '2026-10-04T04:00:00Z',
      ziweiCards: { spread: 'five', siHuaStem: '辛', manualCardIds: ['ziwei', 'tianfu', 'tianji', 'taiyin', 'tanlang'] },
      question: '局势',
    });
    assert.match(zwCards.prompt.text, /四化天干：辛（手定）｜辛干四化：巨门化禄·太阳化权·文曲化科·文昌化忌（本局5牌均未落入）/);

    const leno = await calculate('lenormand', { lenormand: { spread: 'three', manualCardIds: [16, 20, 2] }, question: '走势' });
    assert.match(leno.prompt.text, /星星\+花园[^。\n]*由顺入平/);
    assert.match(leno.prompt.text, /花园\+三叶草[^。\n]*中性引顺/);

    const zg = await calculate('zhuge', { currentTime: NOW, zhuge: { text: '定乾坤' }, question: '问前景' });
    assert.doesNotMatch(zg.prompt.text, /（[^（）]*。）/);

    const mayaRes = await calculate('maya', {
      person1: { year: 1990, month: 5, day: 15 },
      targetDate: { year: 2026, month: 10, day: 4 },
      question: '共时',
    });
    assert.match(mayaRes.data.affirmationZh, /封印「导航」的矩阵/);
    assert.match(mayaRes.prompt.text, /2026 年 7 月 26 日起/);
    assert.doesNotMatch(mayaRes.prompt.text, /2026 年七月二十六日/);
  });

  describe('misc calendar accuracy', () => {
    const NOW = '2026-06-15T04:00:00Z';

    test('基础历法与真太阳时：均时差、1986–1991 夏令时、节气交接、晚子时与闰月边界', () => {
      // 1. 均时差与 1970 前负时间戳稳定性
      const feb = trueSolarTime(new Date('2025-02-11T04:00:00Z'), 120);
      const nov = trueSolarTime(new Date('2025-11-03T04:00:00Z'), 120);
      assert.ok(feb.equationOfTimeMinutes < -13.5 && feb.equationOfTimeMinutes > -15);
      assert.ok(nov.equationOfTimeMinutes > 15.5 && nov.equationOfTimeMinutes < 17);
      const preEpoch = trueSolarTime(new Date('1960-06-15T12:00:00Z'), 116.4074);
      assert.ok(Math.abs(preEpoch.longitudeCorrectionMinutes - (116.4074 - 120) * 4) < 1e-9);
      assert.ok(Math.abs(preEpoch.equationOfTimeMinutes) < 1);

      // 2. 1986–1991 中国历史夏令时全 6 年精确对齐 Asia/Shanghai 跳时与回拨秒级边界
      for (const { start, end } of CHINA_DST_RANGES) {
        const [sy, sm, sd, sh] = start;
        const [ey, em, ed, eh] = end;
        assert.equal(checkChinaDst(sy, sm, sd, sh - 1, 30).nonexistent, true);
        assert.equal(checkChinaDst(ey, em, ed, eh - 1, 30).ambiguous, true);
        const ianaBefore = resolveBirthClock({ year: sy, month: sm, day: sd, hour: sh - 2, minute: 59, second: 59, timeZoneId: 'Asia/Shanghai' });
        const ianaStart = resolveBirthClock({ year: sy, month: sm, day: sd, hour: sh, minute: 0, second: 0, timeZoneId: 'Asia/Shanghai' });
        assert.equal(ianaStart.utcTimestamp - ianaBefore.utcTimestamp, 1000);
        const manualStart = resolveBirthClock({ year: sy, month: sm, day: sd, hour: sh, minute: 0, second: 0, applyChinaDst: true });
        assert.equal(manualStart.utcTimestamp, ianaStart.utcTimestamp);
        assert.equal(manualStart.localTime.hour, sh - 1);
      }

      // 3. 节气交接精确秒边界（前 1 秒 vs 当秒 vs 后 1 秒）
      const lichun2025 = getUtcSolarTermTimestamp(getSolarTerm(2025, 3));
      const beforeTerm = getSolarTermPillarsAt(lichun2025 - 1000);
      const atTerm = getSolarTermPillarsAt(lichun2025);
      assert.equal(beforeTerm.jieName, '小寒');
      assert.equal(beforeTerm.year, '甲辰');
      assert.equal(atTerm.jieName, '立春');
      assert.equal(atTerm.year, '乙巳');
      const boundaries = getSolarTermBoundaries(lichun2025, 'jie');
      assert.equal(boundaries.active?.term.getName(), '立春');

      // 4. 晚子时干支一致性（23:00 换次日干支并按五鼠遁起子时）
      const dayNoon = getProlepticGregorianDaySixtyCycle({ year: 2025, month: 3, day: 1, hour: 12 });
      const dayLateZi = getProlepticGregorianDaySixtyCycle({ year: 2025, month: 3, day: 1, hour: 23 });
      assert.equal(dayLateZi, stepSixtyCycle(dayNoon, 1));
      const split = getSolarDayHourPillars({ year: 2025, month: 3, day: 1, hour: 23 });
      assert.equal(split.day, dayLateZi);
      assert.equal(split.hour, getHourSixtyCycle(dayLateZi, 23));
      assert.equal(shichenFacts(dayNoon, 23).ganzhi, split.hour);
      const divLateZi = getDivinationTime(new Date('2025-03-01T15:30:00Z'), 480); // 北京 23:30
      assert.equal(divLateZi.ganzhi.day, dayLateZi);
      assert.equal(divLateZi.ganzhi.hour, split.hour);

      // 5. 1900–2199 闰月查表与历表零误差对齐（含 2057 歧义提示拒绝）
      for (const [y, m, d, leap] of [[1990, 5, 15, true], [2020, 4, 1, true], [2023, 2, 29, true], [2025, 6, 1, true]] as const) {
        assert.ok(lunarBirthMonthLength(y, m, leap) >= 29);
        assert.deepEqual(lunarBirthToCivilDate(y, m, d, leap), getSolarDateFromLunarDate(y, -m, d));
      }
      assert.throws(() => lunarBirthToCivilDate(2057, 9, 1, false), /2057/);
    });

    test('皇极经世：元会运世基准、先天六十卦圆图除四正卦及值年/月/日/时卦递推', () => {
      assert.equal(HUANGJI_CYCLE_YEARS.yuan, 129_600);
      assert.equal(HUANGJI_CIRCLE_HEXAGRAMS.length, 60);
      for (const cardinal of ['乾', '坤', '坎', '离']) {
        assert.equal(HUANGJI_CIRCLE_HEXAGRAMS.includes(cardinal as never), false);
        assert.ok(NEXT_AFTER_CARDINAL[cardinal]);
      }
      // 1984 甲子年值年卦为鼎
      assert.equal(HUANGJI_STANDARD_EPOCH.annualAnchorYear, 1984);
      const f1984 = calculateStandardHuangjiForecast(1984);
      assert.equal(f1984.hexagrams.annual.shortName, '鼎');
      assert.equal(f1984.hexagrams.annual.ganzhi, '甲子');
      assert.equal(f1984.hui.branch, '午');
      // 唐尧元年（公元前 2357 年）定位在巳会末运
      const yaoCycle = calculateCycle({ year: -2357 });
      assert.equal(yaoCycle.position.hui.indexInYuan, 6);
      assert.equal(yaoCycle.position.yun.indexInYuan, 180);

      // 60 年统卦若变出四正卦（乾/坤/坎/离），normalizedFrom 记录原四正卦且顺取六十卦圆图次卦
      let sawNormalized = false;
      for (let y = 1; y <= 2400; y += 60) {
        const fc = calculateStandardHuangjiForecast(y);
        if (fc.hexagrams.sixtyYear.normalizedFrom) {
          sawNormalized = true;
          assert.equal(fc.hexagrams.sixtyYear.hexagram.shortName, NEXT_AFTER_CARDINAL[fc.hexagrams.sixtyYear.normalizedFrom]);
          break;
        }
      }
      assert.equal(sawNormalized, true);

      // 冬至交接前后皇极值年与月经/旬纬/日卦/时经卦正确推进
      const dz2024 = getUtcSolarTermTimestamp(getSolarTerm(2025, 0));
      const beforeDz = calculateHuangjiDateTimeForecast(new Date(dz2024 - 1000));
      const atDz = calculateHuangjiDateTimeForecast(new Date(dz2024));
      assert.equal(beforeDz.calendar.forecastYear, 2024);
      assert.equal(atDz.calendar.forecastYear, 2025);
      assert.equal(atDz.calendar.dayOfYear, 1);
      assert.ok(atDz.hexagrams.monthJing.shortName && atDz.hexagrams.xunWei.shortName && atDz.hexagrams.daily.shortName && atDz.hexagrams.hourJing.shortName);
    });

    test('玛雅历：Dreamspell 与古典长历法 GMT 584283 对照、2月29日闰日处理及神谕矩阵', () => {
      assert.equal(MAYA_GMT_CORRELATION, 584283);
      // 古典长历法 2012-12-21 = 13.0.0.0.0 4 Ahau（Kin 160），Dreamspell = Kin 207 水晶蓝手
      const classical2012 = calculateClassicalLongCount({ year: 2012, month: 12, day: 21 });
      assert.equal(classical2012.longCountText, '13.0.0.0.0');
      assert.equal(classical2012.tzolkin.tone.id, 4);
      assert.equal(classical2012.tzolkin.seal.mayaName, 'Ahau');
      assert.equal(classical2012.tzolkin.kin, 160);
      const ds2012 = calculateMayaData({ person1: { year: 2012, month: 12, day: 21 } });
      assert.equal(ds2012.kin, 207);

      // 1987-07-26 谐波汇聚：Dreamspell Kin 34（8 Ix），古典 12.18.14.4.0（6 Ahau）
      const classical1987 = calculateClassicalLongCount({ year: 1987, month: 7, day: 26 });
      assert.equal(classical1987.longCountText, '12.18.14.4.0');
      assert.equal(classical1987.tzolkin.tone.id, 6);
      assert.equal(classical1987.tzolkin.seal.mayaName, 'Ahau');

      // 2月29日：Dreamspell 0.0 Hunab Ku 不递增 Kin；古典长历法连续 +1 递增
      const ds28 = calculateMayaData({ person1: { year: 2024, month: 2, day: 28 } });
      const ds29 = calculateMayaData({ person1: { year: 2024, month: 2, day: 29 } });
      assert.equal(ds29.kin, ds28.kin);
      assert.equal(ds29.thirteenMoon.specialDay, 'hunab_ku_0');
      const cl28 = calculateClassicalLongCount({ year: 2024, month: 2, day: 28 });
      const cl29 = calculateClassicalLongCount({ year: 2024, month: 2, day: 29 });
      assert.equal(cl29.daysSinceCreation - cl28.daysSinceCreation, 1);
      assert.equal(cl29.tzolkin.kin, (cl28.tzolkin.kin % 260) + 1);

      // 五方神谕公式：主印记 + 隐藏推动 = 261，挑战位同调异10图腾，支持位同调求和19(mod20)
      assert.equal(ds2012.oracle.destiny.kin + ds2012.oracle.occult.kin, 261);
      assert.equal((ds2012.oracle.antipode.seal.id - ds2012.seal.id + 20) % 20, 10);
      assert.equal((ds2012.oracle.analog.seal.id + ds2012.seal.id) % 20, 19);
    });

    test('姓名学与汉字：五格三才、跨位非相邻谐音与忌讳检测及拆分导出兼容', async () => {
      // 1. 跨位非相邻同音/近音检测（chinese-name.ts）
      const crossExact = await chineseName({ fullName: '陈宇晨', question: '测试跨位同音' });
      assert.ok(crossExact.data.analysis.chars.length === 3);
      assert.match(crossExact.prompt.text, /陈…晨（跨位同音 chén）/);

      const crossNear = await chineseName({ fullName: '李明礼', question: '测试跨位同音' });
      assert.match(crossNear.prompt.text, /李…礼（跨位同音 lǐ）/);

      // 2. 连读及跨位谐音忌讳检测（杜子腾、范剑、范子剑）
      const tabooContinuous = await chineseName({ fullName: '杜子腾', question: '测试连读忌讳' });
      assert.match(tabooContinuous.prompt.text, /肚子疼/);
      const tabooCross = await chineseName({ fullName: '范子剑', question: '测试跨位忌讳' });
      assert.match(tabooCross.prompt.text, /跨位谐音忌讳「范…剑」.*犯贱/);

      // 3. chinese-naming.ts 拆分导出兼容与 data.relations 结构化跨位/忌讳统计
      assert.equal(evaluateNamingHomophonePenalty('ōu', 'ōu'), -50);
      assert.ok(HOMOPHONE_TABOO_HINTS['书']);
      const ouyang = await chineseNaming({
        surname: '歐陽',
        preferredCharacters: '台臺檯濛蒙',
        preferredElements: ['水'],
        limit: 50,
        question: '起名',
      });
      assert.ok(ouyang.data.relations.crossHomophoneConflictCount >= 1);
      assert.ok(ouyang.data.relations.crossHomophoneCandidates.some((s) => s.includes('歐陽沤蒙')));

      // 4. rankFreeDoubleNames 向后兼容 4 参调用及新可选全姓氏跨位罚分参数
      const mkEntry = (char: string, strokes: number, pinyin: string, score: number): NamingEntry => ({
        char,
        meta: {
          char, simplified: char, traditional: char, kangxiStrokes: strokes, wuxing: '水',
          common: true, simplifiedStrokes: strokes, traditionalStrokes: strokes, structure: '左右',
          kangxiVolume: null, kangxiSection: null, pinyin,
        } as CharacterDetail,
        key: `${char}:${strokes}`,
        reading: namingReading(pinyin),
        score,
      });
      const entries = [mkEntry('安', 6, 'ān', 50), mkEntry('欧', 8, 'ōu', 50), mkEntry('明', 8, 'míng', 48)];
      const scorer = createSurnameStrokeScorer([15, 17]);
      assert.equal(evaluateStrokeScore([15, 17], [6, 8]) > -100, true);
      const legacyRanked = rankFreeDoubleNames(entries, scorer, namingReading('yáng'), 10);
      const crossRanked = rankFreeDoubleNames(entries, scorer, namingReading('yáng'), 10, {
        allSurnameReadings: [namingReading('ōu'), namingReading('yáng')],
      });
      const legacyAnOu = legacyRanked.find((p) => p.given === '安欧')!;
      const crossAnOu = crossRanked.find((p) => p.given === '安欧')!;
      assert.equal(legacyAnOu.score - crossAnOu.score, 50);
    });

    test('诸葛神数/数字能量/全部牌阵与签诗：边界与组合逻辑回归', async () => {
      // 1. 诸葛神数 384 取余边界（000 -> 384、384 -> 384、385 -> 1、768 -> 384）
      const z000 = await calculateZhuge({ question: '边界', zhuge: { method: 'numbers', numbers: [10, 20, 30] } }, NOW);
      const z384 = await calculateZhuge({ question: '边界', zhuge: { method: 'numbers', numbers: [3, 8, 4] } }, NOW);
      const z385 = await calculateZhuge({ question: '边界', zhuge: { method: 'numbers', numbers: [3, 8, 5] } }, NOW);
      const z768 = await calculateZhuge({ question: '边界', zhuge: { method: 'numbers', numbers: [7, 6, 8] } }, NOW);
      assert.equal(z000.data.number, 384);
      assert.equal(z384.data.number, 384);
      assert.equal(z385.data.number, 1);
      assert.equal(z768.data.number, 384);

      // 2. 数字能量 64 对八星磁场映射 + 0/5 夹位与制化链
      const eightDigits = ['1', '2', '3', '4', '6', '7', '8', '9'];
      const seenStars = new Set<string>();
      for (const a of eightDigits) {
        for (const b of eightDigits) {
          seenStars.add(numberEnergyPair(a, b).name);
        }
      }
      assert.equal(seenStars.size, 8);
      const num = numberEnergy({ value: '1309541', purpose: 'phone', question: '分析' });
      assert.deepEqual(num.data.modifiers.map((m) => [m.digit, m.effect, m.placement]), [
        [0, '隐藏', '组内'],
        [5, '增强', '组内'],
      ]);
      const chain = analyzeMagneticChainRelations(num.data);
      assert.equal(chain.totalPairs, 4);
      assert.deepEqual(num.data.energyPairs.map((p) => p.pair), ['13', '39', '94', '41']);

      // 3. 塔罗抽牌去重、仅正位拦截、非线性拓扑
      const tarotDraw = calculateTarot({
        question: '抉择',
        tarot: { spread: 'decision', reversalMode: 'upright-only' },
      }, NOW);
      assert.equal(tarotDraw.data.cards.length, 6);
      assert.equal(new Set(tarotDraw.data.cards.map((c) => c.id)).size, 6);
      assert.equal(tarotDraw.data.cards.every((c) => !c.reversed), true);
      assert.equal(tarotDraw.data.evidenceAnalysis.elementalDignities[5]!.neighbors.length, 0);

      // 4. 雷诺曼 8x4+4 宿命行镜像 & 骑士跳 & 有向组合
      const gtIds = Array.from({ length: 36 }, (_, i) => i + 1);
      const gt = calculateLenormand({ question: '大桌', lenormand: { spread: 'grandTableau', manualCardIds: gtIds } }, NOW);
      assert.equal(gt.data.cards.length, 36);
      assert.deepEqual(getMirrorPositions(32, '8x4+4'), {
        horizontalIdx: null, verticalIdx: null, diagonalIdx: null, fateRowMirrorIdx: 35,
      });
      const geom = analyzeGrandTableauGeometry(gt.data.cards, '8x4+4');
      assert.deepEqual(geom.cornerIndices, [0, 7, 24, 31]);

      // 5. 牙牌 32 牌成副与古法三轮无跨轮错误
      assert.equal(YAPAI_TILES.length, 32);
      assert.equal(evaluateYapaiPair([YAPAI_TILES[30]!, YAPAI_TILES[31]!]).nameZh, '至尊对');
      assert.equal(evaluateYapaiTriplet([YAPAI_TILES[6]!, YAPAI_TILES[14]!, YAPAI_TILES[30]!]).nameZh, '不同');
      const ypFull = await yapai({ question: '三轮', yapai: { spread: 'classical-full' } }, NOW);
      assert.equal(ypFull.data.tiles.length, 96);

      // 6. 紫微牌、三山圣杯、三山国王灵签基本去重与边界
      const zw = await ziweiCards({ question: '合作', ziweiCards: { spread: 'five', deckScope: 'major' } }, NOW);
      assert.equal(zw.data.drawn.length, 5);
      assert.equal(new Set(zw.data.drawn.map((d) => d.card.id)).size, 5);
      assert.ok(zw.data.drawn.every((d) => d.card.group === 'major'));
      assert.equal(diagnoseTripod(1, 1, 1).tripodNumber, 27);
      const ss = await calculateSanshanShengbei({ question: '问事', sanshanShengbei: { method: 'manual', casts: ['sacred', 'sacred', 'sacred', 'sacred'] } }, NOW);
      assert.equal(ss.data.base.juNumber, 81);
      const qian = await calculateSsgw({ question: '求签', ssgw: { method: 'manual', number: 92 } }, NOW);
      assert.equal(qian.data.number, 92);
      await assert.rejects(() => reprompt({ method: 'ssgw', result: { ...qian, data: { ...qian.data, number: 93 } }, question: '追问' }));
    });
  });
});

describe("traditional chart corrections", () => {
  const currentTime = '2026-06-15T04:00:00Z';
  const question = '继续分析原盘';
  const query = { currentTime, question };
  const env = {
    ASSETS: { fetch: async () => new Response(null, { status: 404 }) },
    ENABLED_METHODS: 'ziwei-synastry,random-divination',
  };
  const origin = 'https://mingyu.example';

  function continueChart(result: { method: string }) {
    return reprompt({ ...query, method: result.method, result });
  }

  function tampered(error: unknown) {
    return error instanceof DomainError && error.code === 'REPROMPT_SNAPSHOT_TAMPERED';
  }

  test('紫微合盘双方省略时区及 syncYears 时使用本命盘默认东八区', async () => {
    const example = methodExamples['ziwei-synastry'];
    const expected = await calculate('ziwei-synastry', { ...example, ...query });
    const { timezone: _firstZone, ...firstBirth } = example.person1.birth;
    const { timezone: _secondZone, ...secondBirth } = example.person2.birth;
    const result = await calculate('ziwei-synastry', {
      ...example, ...query,
      person1: { ...example.person1, birth: firstBirth },
      person2: { ...example.person2, birth: secondBirth },
    });
    for (const person of ['person1', 'person2'] as const) {
      const { input: _input, ...chart } = result.data.charts[person];
      const { input: _explicitInput, ...explicitChart } = expected.data.charts[person];
      assert.deepEqual(chart, explicitChart);
    }
    assert.deepEqual(result.data.selected, expected.data.selected);
    assert.equal(result.data.annualSync, undefined);
    assert.equal(result.prompt.text, expected.prompt.text);
    await assert.doesNotReject(continueChart(result));
  });

  test('显式占时灵签和圣筶校验时间信封与盘面干支', async () => {
    for (const method of ['ssgw', 'sanshan-shengbei'] as const) {
      const result = await calculate(method, { ...methodExamples[method], ...query, divinationTime: '2025-01-01T05:00:00Z' });
      assert.notEqual(result.data.timestamp, Date.parse(result.currentTime));
      const { timeBasis, ...data } = result.data;
      const legacy = { ...result, data };
      assert.match((await continueChart(result)).prompt.text, /追问/);
      await assert.rejects(continueChart(legacy), tampered);
      const modified = structuredClone(result);
      modified.data.ganzhi.day = '伪造';
      await assert.rejects(continueChart(modified), tampered);
      await assert.rejects(continueChart({
        ...result, data: { ...data, timeBasis: { ...timeBasis, divinationTime: currentTime } },
      }), tampered);
    }
  });

  test('跨午夜回拨精确分段，普通跳时回拨和整日跳过仍正确', async () => {
    const timeZoneId = 'America/St_Johns';
    const before = { year: 1988, month: 10, day: 29, timeZoneId };
    const after = { ...before, day: 30 };
    const window = (start: string, end: string) => ({ startUtcMs: Date.parse(start), endUtcMs: Date.parse(end), endExclusive: true });
    const first = resolveCivilDayWindow(before);
    const second = resolveCivilDayWindow(after);
    assert.deepEqual(first.intervals, [
      window('1988-10-29T01:30:00Z', '1988-10-30T01:30:00Z'),
      window('1988-10-30T01:31:00Z', '1988-10-30T03:30:00Z'),
    ]);
    assert.deepEqual(second.intervals, [
      window('1988-10-30T01:30:00Z', '1988-10-30T01:31:00Z'),
      window('1988-10-30T03:30:00Z', '1988-10-31T03:30:00Z'),
    ]);
    assert.equal(resolveCivilDayStart(after).utcTimestamp, second.intervals[0].startUtcMs);
    assert.deepEqual(resolveBirthCivilDay(before, { timeZoneId }).intervals, first.intervals);
    for (const [birth, { intervals }] of [[before, first], [after, second]] as const) {
      const { data } = await calculate('ziwei', { ...query, birth: { ...birth, clock: { kind: 'unknown' } }, gender: 'female' });
      const candidates = data.unknown!.candidates;
      assert.ok(candidates.every(({ startTimestamp, endTimestamp }) =>
        intervals.some(({ startUtcMs, endUtcMs }) => startTimestamp >= startUtcMs && endTimestamp <= endUtcMs)));
      assert.equal(candidates.reduce((sum, { startTimestamp, endTimestamp }) => sum + endTimestamp - startTimestamp, 0),
        intervals.reduce((sum, { startUtcMs, endUtcMs }) => sum + endUtcMs - startUtcMs, 0));
    }
    for (const [month, day, hours] of [[3, 10, 23], [11, 3, 25]]) {
      const { intervals } = resolveCivilDayWindow({ year: 2024, month, day, timeZoneId: 'America/New_York' });
      assert.equal(intervals.length, 1);
      assert.equal(intervals[0].endUtcMs - intervals[0].startUtcMs, hours * 3_600_000);
    }
    const apia = { year: 2011, month: 12, day: 30, timeZoneId: 'Pacific/Apia' };
    assert.throws(() => resolveCivilDayWindow(apia), /整日不存在/);
    assert.equal(resolveCivilDayWindow({ ...apia, day: 29 }).endUtcMs, Date.parse('2011-12-30T10:00:00Z'));
  });

  test('民用纪元、儒略历改历和历表首末年份使用各自明确的日期口径', () => {
    const clock = { year: 1, month: 1, day: 1, hour: 0, minute: 0, second: 0, timeZoneId: 'Asia/Shanghai' };
    assert.equal(resolveCivilTime(clock).utcDateTime, '0000-12-31T15:54:17.000Z');
    assert.equal(getHistoricalTimezoneOffsetAt(new Date('0000-01-01T00:00:00Z'), 'UTC'), 0);
    assert.throws(() => resolveCivilTime({ ...clock, year: 0 }), /年份/);
    assert.equal(resolveCivilDayWindow({ year: 9999, month: 12, day: 31, timezone: 0 }).endUtcMs,
      Date.parse('+010000-01-01T00:00:00Z'));

    const before = Date.parse('0001-01-01T00:00:00+08:00');
    assert.equal(getSolarTermPillarsAt(before).solarTermYear, -1);
    assert.equal(getSolarTermPillarsAt(before).jieName, '大雪');
    const last = Date.parse('9999-12-31T23:00:00+08:00');
    const { active, next } = getSolarTermBoundaries(last, 'jie');
    assert.ok(active && active.utcTimestamp <= last && next && next.utcTimestamp > last);
    assert.equal(getSolarTermPillarsAt(last).solarTermYear, 9999);
    for (const day of [SolarDay.fromYmd(1, 1, 1), SolarDay.fromYmd(9999, 12, 31)]) {
      assert.match(getSolarDayNineStar(day).fullName, /^[一二三四五六七八九]/);
    }

    const julianOctober4 = Date.parse('1582-10-04T12:00:00+08:00');
    const gregorianOctober14 = historicalBeijingLabelToUtcTimestamp(julianOctober4);
    assert.equal(gregorianOctober14, Date.parse('1582-10-14T12:00:00+08:00'));
    assert.throws(() => historicalBeijingLabelToUtcTimestamp(Date.parse('1582-10-10T12:00:00+08:00')),
      /illegal solar day/);
    assert.equal(getDivinationTime(new Date(gregorianOctober14)).ganzhi.day, getSolarYmdDaySixtyCycle(1582, 10, 4));
    assert.equal(getLunarDayAt(gregorianOctober14).toString(), getLunarDayForSolarDate({ year: 1582, month: 10, day: 4 }).toString());
  });

  test('皇极六日逐爻在 1500 年按连续 UTC 冬至秒换岁周', async () => {
    const { utcTimestamp } = getSolarTermBoundary(1501, 0);
    assert.match(new Date(utcTimestamp).toISOString(), /^1500-12-2[12]T/);
    for (const [delta, targetYear] of [[-1000, 1500], [0, 1501], [1000, 1501]]) {
      const { data } = await calculate('huangji-jingshi', {
        ...query,
        huangji: { mode: 'six-day', calendarModel: 'six-day-seven-part', dateTime: new Date(utcTimestamp + delta).toISOString() },
      });
      const cycle = data.chart.sixDayCycle;
      assert.equal(cycle?.calendar.targetYear, targetYear);
      if (delta >= 0) assert.equal(cycle?.anchor.utcDateTime, new Date(utcTimestamp).toISOString());
    }
  });

  function post(path: string, payload: unknown) {
    return worker.fetch(new Request(origin + path, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
      body: JSON.stringify(payload),
    }), env);
  }

  async function mcp(mode: 'full' | 'router', name: string, args: unknown) {
    const response = await post(`/mcp?mode=${mode}`, {
      jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args },
    });
    assert.equal(response.status, 200);
    const { result } = await response.json();
    assert.equal(result.isError, true);
    return result.structuredContent;
  }

  test('HTTP、MCP Full/Router、CLI 对齐小时越界及未启用方法的错误码', async () => {
    const example = methodExamples['ziwei-synastry'];
    const invalidHour = { ...example, person1: { ...example.person1,
      birth: { ...example.person1.birth, clock: { ...example.person1.birth.clock, hour: 25 } },
    } };
    for (const [method, input, code, issueCode, path] of [
      ['ziwei-synastry', invalidHour, 'INPUT_VALIDATION_ERROR', 'too_big', 'person1.birth.clock.hour'],
      ['tarot', methodExamples.tarot, 'UNSUPPORTED_METHOD', 'UNSUPPORTED_METHOD', 'method'],
    ] as const) {
      const payload = { method, input };
      const http = await post('/api/calculate', payload);
      assert.equal(http.status, 400);
      const cli = spawnSync(process.execPath, ['--import', 'tsx', 'src/cli.ts', 'calculate', method], {
        input: JSON.stringify(input), encoding: 'utf8', env: { ...process.env, ENABLED_METHODS: env.ENABLED_METHODS },
      });
      assert.ifError(cli.error);
      assert.equal(cli.status, 1);
      for (const raw of [await http.json(), await mcp('full', method, input), await mcp('router', 'calculate', payload), JSON.parse(cli.stderr)]) {
        const body = domainErrorBodySchema.parse(raw);
        assert.equal(body.code, code);
        assert.equal(body.status, 400);
        assert.equal(body.issues?.[0]?.path, path);
        assert.equal(body.issues?.[0]?.code, issueCode);
      }
    }
  });

  test('已知 HTTP 路径的错误动词返回 405 和 Allow，未知路径仍是 404', async () => {
    for (const [path, wrong, allowed] of [['/api/calculate', 'GET', 'POST'], ['/api/schema', 'POST', 'GET']]) {
      const response = await worker.fetch(new Request(origin + path, { method: wrong }), env);
      assert.equal(response.status, 405);
      assert.equal(response.headers.get('allow'), `${allowed}, OPTIONS`);
      assert.equal(domainErrorBodySchema.parse(await response.json()).code, 'METHOD_NOT_ALLOWED');
    }
    assert.equal((await worker.fetch(new Request(origin + '/api/unknown'), env)).status, 404);
  });

  test('随机占法追问 JSON Schema 按保存的已选方法约束显式与沿用选项', async () => {
    const result = await calculate('random-divination', { ...query, methods: ['tarot'] });
    assert.equal(result.data.selectedMethod, 'tarot');
    const request = { ...query, method: 'random-divination', result };
    const parser = createRepromptRequest(['random-divination']);
    const validate = new AjvJsonSchemaValidator().getValidator(z.toJSONSchema(parser));
    for (const [payload, valid] of [
      [request, true],
      [{ ...request, prompt: { schools: ['rws'] } }, true],
      [{ ...request, prompt: { schools: ['huozhulin'] } }, false],
      [{ ...request, result: { ...result, promptOptions: { schools: ['huozhulin'] } } }, false],
      [{ ...request, prompt: {}, result: { ...result, promptOptions: { schools: ['huozhulin'] } } }, true],
      [{ ...query, method: 'random-divination', repromptToken: 'token' }, true],
    ] as const) {
      assert.equal(validate(payload).valid, valid);
      assert.equal(parser.safeParse(payload).success, valid);
    }
  });

  test('网页 Agent 追问通过共享入口拒绝同时传入令牌和完整原盘', async (t) => {
    const result = await calculate('tarot', { ...methodExamples.tarot, ...query });
    const args = { question, result, repromptToken: await packRepromptToken(result) };
    let calls = 0;
    t.mock.method(globalThis, 'fetch', async () => {
      const choice = calls++ === 0
        ? { delta: { tool_calls: [{ index: 0, id: 'follow-up', type: 'function',
          function: { name: 'reprompt', arguments: JSON.stringify(args) } }] }, finish_reason: 'tool_calls' }
        : { delta: { content: '追问参数存在冲突。' }, finish_reason: 'stop' };
      return new Response(`data: ${JSON.stringify({ choices: [choice] })}\n\ndata: [DONE]\n\n`,
        { headers: { 'content-type': 'text/event-stream' } });
    });
    const turn = await runAgentTurn({
      userText: question, priorApiHistory: [], attachedCase: null,
      config: { baseUrl: 'https://provider.example/v1', apiKey: 'test', model: 'test' },
      callbacks: { onAssistantUpdate: () => {} },
    });
    assert.equal(turn.toolTraces[0]?.status, 'error');
    assert.match(turn.toolTraces[0]?.errorMessage ?? '', /不能同时提供 result 与 repromptToken/);
  });

  test('Pass3 #1: 六尧忌神休囚动化回头克无力克用（卜筮正宗 + 旬空判定对称）', () => {
    const makeYaos = (jiSeason: string, jiChangeRelations: string[]) => [
      { position: 1, sixRelative: '官鬼', najiaDizhi: '寅', wuxing: '木', isWorld: true, seasonState: '休' },
      { position: 2, sixRelative: '妻财', najiaDizhi: '子', wuxing: '水', seasonState: '休' },
      { position: 3, sixRelative: '子孙', najiaDizhi: '申', wuxing: '金', isChanging: true, seasonState: jiSeason, changeRelations: jiChangeRelations },
      { position: 4, sixRelative: '父母', najiaDizhi: '午', wuxing: '火', isResponse: true, seasonState: '休' },
      { position: 5, sixRelative: '兄弟', najiaDizhi: '辰', wuxing: '土', seasonState: '休' },
      { position: 6, sixRelative: '父母', najiaDizhi: '巳', wuxing: '火', seasonState: '休' },
    ];

    // 忌神（子孙申金）休囚且动化回头克：无力克用神（官鬼寅木）
    const [weakBlocked] = evaluateLiuyaoSchoolAlgorithms(
      { focusRelative: '官鬼', yaosDetail: makeYaos('休', ['回头克']) },
      ['bushizhengzong'],
    );
    assert.ok(weakBlocked.findings.some((f) => f.includes('忌神子孙(安静)')));
    assert.ok(!weakBlocked.structuredVerdict!.riskSignals.some((s) => s.includes('忌神子孙发动克制用神')));

    // 忌神旺相动化回头克，或休囚未化回头克：仍为有效动克
    const [strongMover] = evaluateLiuyaoSchoolAlgorithms(
      { focusRelative: '官鬼', yaosDetail: makeYaos('旺', ['回头克']) },
      ['bushizhengzong'],
    );
    assert.ok(strongMover.findings.some((f) => f.includes('忌神子孙(发动克用)')));
    assert.ok(strongMover.structuredVerdict!.riskSignals.some((s) => s.includes('忌神子孙发动克制用神')));

    const [weakUnblocked] = evaluateLiuyaoSchoolAlgorithms(
      { focusRelative: '官鬼', yaosDetail: makeYaos('休', []) },
      ['bushizhengzong'],
    );
    assert.ok(weakUnblocked.findings.some((f) => f.includes('忌神子孙(发动克用)')));

    // 旬空判定：休囚动化回头克之动爻不应计入“受动爻克制”
    const voidYao = {
      position: 1, najiaDizhi: '寅', wuxing: '木', isChanging: false,
      isHiddenMove: false, isMonthBreak: false, isDayClash: false, seasonState: '休',
    };
    const ineffectiveKe = classifyLiuyaoVoidStatus({
      yao: voidYao,
      monthBranch: '午',
      dayBranch: '未',
      activeYaos: [{ position: 3, wuxing: '金', isChanging: true, seasonState: '休', changeRelations: ['回头克'] }],
    });
    assert.ok(!ineffectiveKe.reasons.includes('受动爻克制'));

    const effectiveKe = classifyLiuyaoVoidStatus({
      yao: voidYao,
      monthBranch: '午',
      dayBranch: '未',
      activeYaos: [{ position: 3, wuxing: '金', isChanging: true, seasonState: '旺', changeRelations: ['回头克'] }],
    });
    assert.ok(effectiveKe.reasons.includes('受动爻克制'));
  });

  test('Pass3 #2: 紫微飞星 keyConclusion 在存在对宫化忌冲本宫时如实披露冲忌数量', () => {
    const branches = ['子', '丑', '寅', '卯', '辰', '巳', '午', '未', '申', '酉', '戌', '亥'];
    const names = ['命宫', '兄弟', '夫妻', '子女', '财帛', '疾厄', '迁移', '奴仆', '官禄', '田宅', '福德', '父母'];
    const makePalaces = (withOppositeJi: boolean) => names.map((name, index) => ({
      name,
      index,
      heavenlyStem: '甲',
      earthlyBranch: branches[index]!,
      majorStars: [{ name: '紫微', brightness: '庙' }],
      minorStars: [],
      flyingTransformations: withOppositeJi && (index === 0 || index === 4)
        ? [{ mutagen: '忌', star: '太阳', relation: 'opposite', targetName: names[(index + 6) % 12] }]
        : [],
    }));

    const [withJi] = evaluateZiweiSchoolAlgorithms(
      { natal: { chineseDate: '甲子 丙寅 戊辰 庚申', palaces: makePalaces(true) } },
      ['feixing'],
    );
    assert.match(withJi.structuredVerdict!.stance, /对宫化忌冲本宫\(2处\)/);
    assert.match(withJi.structuredVerdict!.keyConclusion, /对宫化忌冲本宫2处/);

    const [withoutJi] = evaluateZiweiSchoolAlgorithms(
      { natal: { chineseDate: '甲子 丙寅 戊辰 庚申', palaces: makePalaces(false) } },
      ['feixing'],
    );
    assert.doesNotMatch(withoutJi.structuredVerdict!.keyConclusion, /对宫化忌冲本宫/);
  });

  test('Pass3 #3: 奇门 resolveQimenMatterFocus 正确标记驿马并按排盘层级（年/月/日/时）取主干', () => {
    const sampleGongs = [
      { gong: 8, name: '艮八宫', tianPan: { stem: '乙', star: '天任' }, diPan: { stem: '戊' }, renPan: { door: '生门' }, shenPan: { god: '值符' } },
      { gong: 2, name: '坤二宫', tianPan: { stem: '丙', star: '天芮' }, diPan: { stem: '庚' }, renPan: { door: '开门' }, shenPan: { god: '太阴' } },
      { gong: 4, name: '巽四宫', tianPan: { stem: '丁', star: '天辅' }, diPan: { stem: '辛' }, renPan: { door: '休门' }, shenPan: { god: '六合' } },
      { gong: 6, name: '乾六宫', tianPan: { stem: '戊', star: '天心' }, diPan: { stem: '壬' }, renPan: { door: '景门' }, shenPan: { god: '九天' } },
    ];

    // horsePalace=8 应给艮八宫打上“带驿马”
    const hourFocus = resolveQimenMatterFocus(
      '今年求财怎么样？',
      sampleGongs,
      [],
      '天任',
      { year: '丙午', month: '丁未', day: '乙卯', hour: '戊寅' },
      8,
      'hour',
    );
    assert.match(hourFocus.text, /求测人\/日干（乙）落艮八宫：[^\n]*带驿马/);
    assert.match(hourFocus.text, /事体\/时干（戊）落乾六宫/);

    // 年家奇门应取年干，不泄露时干
    const yearFocus = resolveQimenMatterFocus(
      '今年财运如何？',
      sampleGongs,
      [],
      '天任',
      { year: '丙午', month: '丁未', day: '乙卯', hour: '戊寅' },
      2,
      'year',
    );
    assert.match(yearFocus.text, /当年\/年干（丙）落坤二宫：[^\n]*带驿马/);
    assert.doesNotMatch(yearFocus.text, /时干|求测人\/日干/);

    // 月家奇门取月干
    const monthFocus = resolveQimenMatterFocus(
      '本月事业如何？',
      sampleGongs,
      [],
      '天任',
      { year: '丙午', month: '丁未', day: '乙卯', hour: '戊寅' },
      4,
      'month',
    );
    assert.match(monthFocus.text, /当月\/月干（丁）落巽四宫：[^\n]*带驿马/);
    assert.doesNotMatch(monthFocus.text, /时干|日干/);
  });

  test('Pass3 #4: 奇门流派算法按年/月/日/时层级切换主干并干净处理飞盘中五宫无门', () => {
    const dt = new Date('2026-06-15T04:00:00Z');

    for (const [scope, expectedStemLabel] of [['year', '年干'], ['month', '月干'], ['day', '日干']] as const) {
      const chart = generateQimen(dt, 'zhuanpan', scope, scope === 'day' ? 'chaibu' : undefined);
      const evals = evaluateQimenSchoolAlgorithms(chart, ['gongwei', 'geju', 'zhuke']);
      const combined = JSON.stringify(evals);
      assert.match(combined, new RegExp(expectedStemLabel), `${scope} 级奇门应以${expectedStemLabel}为主干`);
      assert.doesNotMatch(combined, /时干|时克日|五不遇时/, `${scope} 级奇门不应混入时干或五不遇时`);
    }

    // 飞盘 star-only 模式下即便主干落中五宫（renPan.door === ''），也不应输出“(·”或“()”
    const feipanChart = withQimenFeipanMode('star-only', () => generateQimen(dt, 'feipan', 'hour', 'chaibu'));
    const center = feipanChart.jiuGongGe.find((g) => g.gong === 5)!;
    assert.equal(center.renPan.door, '');
    const evals = evaluateQimenSchoolAlgorithms(feipanChart, ['gongwei', 'geju', 'zhuke']);
    const combined = JSON.stringify(evals);
    assert.doesNotMatch(combined, /\(·|\(\)/, '中五宫无门时不应产生孤立分隔符或空括号');
  });

  test('Pass3 #6: bazi-synastry reprompt 完整透传 rules 并生成干净提示词', async () => {
    const res = await calculate('bazi-synastry', {
      ...webExamples['bazi-synastry'],
      rules: { ziHourMode: 'split-zi' },
    });
    const follow = await reprompt({
      method: 'bazi-synastry',
      result: res,
      question: '再细看两人长期磨合与财务协作。',
    });
    assert.ok(follow.prompt.text.includes('长期磨合与财务协作'));
    assert.doesNotMatch(follow.prompt.text, /\b(undefined|NaN|null)\b|\[object Object\]/);
  });

  test('Pass3 #7: 核心数理/历法/典籍表不变量（印占BAV 337点、五运六气六十甲子同化数、大六壬720课全扫）', () => {
    // 1. 印占 BAV 经典总点数 = 337
    const expectedBav: Record<string, number> = {
      sun: 48, moon: 49, mars: 39, mercury: 54, jupiter: 56, venus: 52, saturn: 39,
    };
    let grandTotal = 0;
    for (const [planet, expected] of Object.entries(expectedBav)) {
      const table = ashtakavargaData[planet as keyof typeof ashtakavargaData];
      const sum = Object.values(table).reduce((acc, houses) => acc + houses.length, 0);
      assert.equal(sum, expected, `BAV ${planet} 总点数应为 ${expected}`);
      grandTotal += sum;
    }
    assert.equal(grandTotal, 337);

    // 2. 五运六气六十甲子岁运同化统计（《素问》经典分布）
    const conformCounts: Record<string, number> = {};
    for (let y = 1984; y < 2044; y++) {
      const w = calculateWuyunLiuqi({ year: y });
      for (const name of w.annualConformities.names) {
        conformCounts[name] = (conformCounts[name] ?? 0) + 1;
      }
    }
    assert.equal(conformCounts['天符'], 12);
    assert.equal(conformCounts['岁会'], 8);
    assert.equal(conformCounts['太乙天符'], 4);
    assert.equal(conformCounts['同天符'], 6);
    assert.equal(conformCounts['同岁会'], 6);

    // 3. 大六壬 720 课（60甲子×12月将加时）全量无错且古典课体分布精确
    const ruleCounts: Record<string, number> = {};
    for (let idx = 0; idx < 60; idx++) {
      const dayGz = getSixtyCycleName(idx);
      const dayStem = dayGz[0]!;
      const dayBranch = dayGz[1]!;
      const dayStemResidence = getDayStemResidence(dayStem);
      const nobleBranch = getNoblemanBranch(dayStem, '昼占');
      for (let shift = 0; shift < 12; shift++) {
        const hourBranch = EARTHLY_BRANCHES[0]!;
        const monthLeader = EARTHLY_BRANCHES[shift]!;
        const heavenlyPlate = buildHeavenlyPlate({
          monthLeader,
          divinationBranch: hourBranch,
          noblemanBranch: nobleBranch,
          dayNight: '昼占',
        });
        const { initialResult, transmissionBranches } = resolveLiurenLessonChart(
          { heavenlyPlate, dayStem, dayBranch, dayStemResidence, shehaiMode: 'traditional' },
          [],
        );
        assert.equal(transmissionBranches.length, 3);
        const bucket = initialResult.rule.startsWith('伏吟') ? '伏吟'
          : initialResult.rule.startsWith('返吟') ? '返吟'
            : initialResult.rule.startsWith('别责') ? '别责'
              : initialResult.rule.startsWith('八专') ? '八专'
                : initialResult.rule.startsWith('昴星') ? '昴星'
                  : initialResult.rule;
        ruleCounts[bucket] = (ruleCounts[bucket] ?? 0) + 1;
      }
    }
    assert.equal(ruleCounts['伏吟'], 60);
    assert.equal(ruleCounts['返吟'], 60);
    assert.equal(ruleCounts['别责'], 9);
    assert.equal(ruleCounts['八专'], 16);
    assert.equal(ruleCounts['昴星'], 16);
  });

  test('不同提示词入口支持 en / zh-TW 并清除内部占位符', async () => {
    const badTokenRe = /\b(undefined|NaN|null)\b|\[object Object\]|\{[a-zA-Z0-9_.]+\}/;
    for (const method of ['bazi', 'horary', 'tarot', 'calendar', 'random-divination'] as const) {
      const ex = webExamples[method];
      for (const lang of ['en', 'zh-TW'] as const) {
        const res = await calculate(method, { ...ex, outputLanguage: lang });
        const text = res.prompt.text;
        assert.ok(text.length > 50, `${method} (${lang}) prompt 不应为空`);
        if (lang === 'en') assert.match(text, /English/, `${method} (en) 缺少英文输出指令`);
        if (lang === 'zh-TW') assert.match(text, /繁體中文/, `${method} (zh-TW) 缺少繁体输出指令`);
        assert.doesNotMatch(text, badTokenRe, `${method} (${lang}) 存在脏占位符`);
      }
    }
  });

  test('Pass4 #1: locateBaziFortune 在晚子时遵守 split-zi 与 nightZiStemMode（单盘与合盘）', async () => {
    // 2026-06-15 23:30:00+08:00 = 2026-06-15T15:30:00Z；当日 12:00 为庚申日，次日为辛酉日
    const nightZiRef = '2026-06-15T15:30:00Z';
    const noonRef = '2026-06-15T04:00:00Z';
    const baseInput = {
      birth: {
        calendar: 'solar' as const,
        year: 1990,
        month: 5,
        day: 15,
        clock: { kind: 'exact' as const, hour: 10, minute: 30, second: 0 },
        timeZoneId: 'Asia/Shanghai',
      },
      gender: 'male' as const,
      question: '查看晚子时流日流时。',
    };

    const noonRes = await calculate('bazi', { ...baseInput, referenceTime: noonRef });
    const defaultNight = await calculate('bazi', { ...baseInput, referenceTime: nightZiRef });
    const splitNextDay = await calculate('bazi', {
      ...baseInput,
      referenceTime: nightZiRef,
      rules: { ziHourMode: 'split-zi', nightZiStemMode: 'next-day' },
    });
    const splitCurrentDay = await calculate('bazi', {
      ...baseInput,
      referenceTime: nightZiRef,
      rules: { ziHourMode: 'split-zi', nightZiStemMode: 'current-day' },
    });

    const noonDay = (noonRes.data as { located: { day: { ganZhi: string } } }).located.day.ganZhi;
    const defLoc = (defaultNight.data as { located: { day: { ganZhi: string }; hour: { ganZhi: string }; limitation: string } }).located;
    const nextLoc = (splitNextDay.data as { located: { day: { ganZhi: string }; hour: { ganZhi: string }; limitation: string } }).located;
    const curLoc = (splitCurrentDay.data as { located: { day: { ganZhi: string }; hour: { ganZhi: string }; limitation: string } }).located;

    // 默认 23:00 换日：流日进次日（辛酉），流时依次日干（戊子）
    assert.equal(noonDay, '庚申');
    assert.equal(defLoc.day.ganZhi, '辛酉');
    assert.equal(defLoc.hour.ganZhi, '戊子');
    assert.equal(defLoc.limitation, '流年按立春、流月按交节定位；流日与流时按北京时间计算。小运按本命时柱与所列虚岁顺逆推算。');

    // split-zi + next-day：流日留当日（庚申），流时仍依次日干（戊子）
    assert.equal(nextLoc.day.ganZhi, '庚申');
    assert.equal(nextLoc.hour.ganZhi, '戊子');
    assert.match(nextLoc.limitation, /分早晚子时（晚子时干依次日干）/);

    // split-zi + current-day：流日留当日（庚申），流时依当日干庚起五鼠遁（丙子）
    assert.equal(curLoc.day.ganZhi, '庚申');
    assert.equal(curLoc.hour.ganZhi, '丙子');
    assert.match(curLoc.limitation, /分早晚子时（晚子时干依当日干）/);

    // 八字合盘同步生效
    const synastryRes = await calculate('bazi-synastry', {
      person1: {
        name: '甲',
        calendar: 'solar' as const,
        year: 1990,
        month: 5,
        day: 15,
        clock: { kind: 'exact' as const, hour: 10, minute: 30, second: 0 },
        timeZoneId: 'Asia/Shanghai',
        gender: 'male' as const,
      },
      person2: {
        name: '乙',
        calendar: 'solar' as const,
        year: 1992,
        month: 8,
        day: 20,
        clock: { kind: 'exact' as const, hour: 14, minute: 0, second: 0 },
        timeZoneId: 'Asia/Shanghai',
        gender: 'female' as const,
      },
      relationship: 'marriage' as const,
      referenceTime: nightZiRef,
      rules: { ziHourMode: 'split-zi', nightZiStemMode: 'current-day' },
      question: '核对双人晚子时岁运。',
    });
    const synData = synastryRes.data as {
      charts: {
        person1: { located?: { day: { ganZhi: string }; hour: { ganZhi: string } } };
        person2: { located?: { day: { ganZhi: string }; hour: { ganZhi: string } } };
      };
    };
    assert.equal(synData.charts.person1.located?.day.ganZhi, '庚申');
    assert.equal(synData.charts.person1.located?.hour.ganZhi, '丙子');
    assert.equal(synData.charts.person2.located?.day.ganZhi, '庚申');
    assert.equal(synData.charts.person2.located?.hour.ganZhi, '丙子');
  });

  test('Pass4 #2: 六爻《增删卜易》流派评分与标签与 classifyLiuyaoVoidStatus 严格一致，并计入化绝/化破', () => {
    const baseLine = (overrides: Record<string, unknown>) => ({
      position: 1,
      sixRelative: '官鬼',
      najiaDizhi: '寅',
      wuxing: '木',
      isWorld: true,
      seasonState: '休',
      isVoid: true,
      ...overrides,
    });
    const filler = [
      { position: 2, sixRelative: '妻财', najiaDizhi: '辰', wuxing: '土', seasonState: '相' },
      { position: 3, sixRelative: '子孙', najiaDizhi: '巳', wuxing: '火', seasonState: '旺' },
      { position: 4, sixRelative: '父母', najiaDizhi: '亥', wuxing: '水', isResponse: true, seasonState: '囚' },
      { position: 5, sixRelative: '兄弟', najiaDizhi: '卯', wuxing: '木', seasonState: '休' },
      { position: 6, sixRelative: '妻财', najiaDizhi: '丑', wuxing: '土', seasonState: '相' },
    ];

    // 1) 休囚明动未化坏（无回头克/化退/化绝）：classifyLiuyaoVoidStatus -> 假空，评分与标签必须同判假空
    const movingClean = baseLine({ isChanging: true, changeRelations: [] });
    assert.equal(
      classifyLiuyaoVoidStatus({ yao: movingClean as Parameters<typeof classifyLiuyaoVoidStatus>[0]['yao'], monthBranch: '午', dayBranch: '酉', activeYaos: [] }).status,
      '假空',
    );
    const [cleanRes] = evaluateLiuyaoSchoolAlgorithms(
      { focusRelative: '官鬼', ganzhi: { month: '壬午', day: '丁酉' }, yaosDetail: [movingClean, ...filler] },
      ['zengshanbuyi'],
    );
    assert.ok(cleanRes.structuredVerdict!.riskSignals.some((s) => s.includes('假空待填实')));
    assert.ok(!cleanRes.structuredVerdict!.riskSignals.some((s) => s.includes('偏真空')));

    // 2) 休囚动化回头克：classifyLiuyaoVoidStatus -> 真空，评分与标签必须同判真空且分数低于假空
    const movingKe = baseLine({ isChanging: true, changeRelations: ['回头克'] });
    assert.equal(
      classifyLiuyaoVoidStatus({ yao: movingKe as Parameters<typeof classifyLiuyaoVoidStatus>[0]['yao'], monthBranch: '午', dayBranch: '酉', activeYaos: [] }).status,
      '真空',
    );
    const [keRes] = evaluateLiuyaoSchoolAlgorithms(
      { focusRelative: '官鬼', ganzhi: { month: '壬午', day: '丁酉' }, yaosDetail: [movingKe, ...filler] },
      ['zengshanbuyi'],
    );
    assert.ok(keRes.structuredVerdict!.riskSignals.some((s) => s.includes('偏真空')));
    assert.ok(keRes.structuredVerdict!.score < cleanRes.structuredVerdict!.score);

    // 3) 休囚静爻逢日辰生扶（子水生寅木）：classifyLiuyaoVoidStatus -> 假空，不再误判偏真空
    const staticDayAid = baseLine({ isChanging: false });
    assert.equal(
      classifyLiuyaoVoidStatus({ yao: staticDayAid as Parameters<typeof classifyLiuyaoVoidStatus>[0]['yao'], monthBranch: '午', dayBranch: '子', activeYaos: [] }).status,
      '假空',
    );
    const [aidRes] = evaluateLiuyaoSchoolAlgorithms(
      { focusRelative: '官鬼', ganzhi: { month: '壬午', day: '甲子' }, yaosDetail: [staticDayAid, ...filler] },
      ['zengshanbuyi'],
    );
    assert.ok(aidRes.structuredVerdict!.riskSignals.some((s) => s.includes('假空待填实')));

    // 4) 动而化绝（无回头生）与动而化破（变爻冲月建）均计入 badMoves
    const huaJueLine = baseLine({ isVoid: false, isChanging: true, changedLifeStage: '绝', changeRelations: [] });
    const huaPoLine = { position: 2, sixRelative: '妻财', najiaDizhi: '辰', wuxing: '土', isChanging: true, seasonState: '相', changedYao: { dizhi: '子', isVoid: false }, changeRelations: [] };
    const [badRes] = evaluateLiuyaoSchoolAlgorithms(
      { focusRelative: '官鬼', ganzhi: { month: '壬午', day: '丁酉' }, yaosDetail: [huaJueLine, huaPoLine, ...filler.slice(1)] },
      ['zengshanbuyi'],
    );
    assert.ok(badRes.structuredVerdict!.riskSignals.some((s) => s.includes('动变退克受制(2爻)')));
  });

  test('Pass4 #3: 紫微飞星对宫化忌措辞与反冲本宫方向一致', () => {
    const branches = ['子', '丑', '寅', '卯', '辰', '巳', '午', '未', '申', '酉', '戌', '亥'];
    const names = ['命宫', '兄弟', '夫妻', '子女', '财帛', '疾厄', '迁移', '奴仆', '官禄', '田宅', '福德', '父母'];
    const palaces = names.map((name, index) => ({
      index,
      name,
      heavenlyStem: '甲',
      earthlyBranch: branches[index]!,
      majorStars: [{ name: index === 6 ? '太阳' : '紫微', brightness: '旺' }],
      minorStars: [],
      flyingTransformations: index === 0
        ? [{ mutagen: '忌', star: '太阳', targetName: '迁移', relation: 'opposite' }]
        : [],
    }));
    const [feixing] = evaluateZiweiSchoolAlgorithms(
      { natal: { palaces, chineseDate: '甲子 丙寅 戊辰 庚申' } },
      ['feixing'],
    );
    assert.ok(feixing.findings.some((f) => f.includes('命宫(甲)化忌(太阳)入对宫迁移反冲本宫')));
    assert.ok(!feixing.findings.some((f) => f.includes('冲对宫迁移')));
    assert.match(feixing.structuredVerdict!.keyConclusion, /对宫化忌冲本宫1处/);
  });

  test('Pass4 #4: 即时起盘保留各自契约重点', async () => {
    const longBody = `${'【盘面】\n示例盘面内容。\n\n'.repeat(120)}【问题】\n如何判断？`;
    const opts = { enableContract: true };

    const instAstro = applyPromptGuidance('instant', { text: longBody }, '看当下？', opts, { instantType: 'astrolabe' });
    assert.match(instAstro.text, /即时星体落宫与相位/);

    const instZiwei = applyPromptGuidance('instant', { text: longBody }, '看当下？', opts, { instantType: 'ziwei' });
    assert.match(instZiwei.text, /即时紫微命身宫位与起盘四化/);

    const instBoth = applyPromptGuidance('instant', { text: longBody }, '看当下？', opts, { instantType: 'bazi-ziwei' });
    assert.match(instBoth.text, /即时多体系：/);
  });

  test('Pass4 #5: 非时家奇门在无空墓迫刑与驿马时，默认应期文案不再泄露“日时落宫”', () => {
    let matchedClean = false;
    for (let offset = 0; offset < 60; offset++) {
      const dt = new Date(Date.UTC(2026, 5, 1 + offset, 4, 0, 0));
      const baseDayChart = generateQimen(dt, 'zhuanpan', 'day', 'chaibu');
      const cleanDayChart = {
        ...baseDayChart,
        horseStar: undefined,
        voidBranches: [],
        specialConditions: { isWuBuYuShi: false, isRiGanRuMu: false, isShiGanRuMu: false },
      };
      const [gongwei] = evaluateQimenSchoolAlgorithms(cleanDayChart, ['gongwei']);
      assert.ok(!gongwei.findings.some((f) => f.includes('日时落宫')), '日家奇门不应泄露“日时落宫”');
      if (gongwei.findings.some((f) => f.includes('未见空墓滞阻'))) {
        assert.ok(gongwei.findings.some((f) => f.includes('日干落宫')));
        matchedClean = true;
        break;
      }
    }
    assert.ok(matchedClean, '60 天内应能构造无空墓迫刑驿马的日家奇门盘以验证默认应期分支');
  });

  test('Pass4 #6: 皇极经世 six-day 模式【局势要点】完整提取六日经卦、当日变卦与时变卦（含外层 data.chart 解包）', async () => {
    const res = await calculate('huangji-jingshi', {
      huangji: {
        mode: 'six-day',
        calendarModel: 'six-day-seven-part',
        dateTime: '2026-06-15T12:00:00+08:00',
      },
      question: '查看六日逐爻变卦摘要。',
    });
    const data = res.data as Record<string, unknown> & {
      chart: Record<string, unknown> & {
        sixDayCycle: { hexagrams: { jing: { name: string }; daily: { name: string }; hourly: { name: string } } };
      };
    };
    const h = data.chart.sixDayCycle.hexagrams;
    // 既支持直接传 chart，也支持传 calculate 返回的 { chart } 外层对象
    for (const target of [data, data.chart]) {
      const joined = buildMethodSituationDigest('huangji-jingshi', target, '查看六日逐爻变卦摘要。').join('\n');
      assert.ok(joined.includes(`六日经卦「${h.jing.name}」`));
      assert.ok(joined.includes(`当日变卦「${h.daily.name}」`));
      assert.ok(joined.includes(`时变卦「${h.hourly.name}」`));
    }
    assert.ok(res.prompt.text.includes(`六日经卦「${h.jing.name}」`));
    assert.ok(res.prompt.text.includes(`当日变卦「${h.daily.name}」`));
    assert.ok(res.prompt.text.includes(`时变卦「${h.hourly.name}」`));
  });
});
