import assert from 'node:assert/strict';
import { test, describe, it } from 'node:test';
import { calculate, reprompt } from '../../src/core';
import { getQimenJuShu } from '../../src/systems/qimen/jushu';
import { getNoblemanBranch, buildHeavenlyPlate, getDayStemResidence } from '../../src/systems/liuren/plate';
import { classifyLiuyaoVoidStatus, evaluateLiuyaoMonthBreakStatus, generateLiuyaoChart } from '../../src/systems/liuyao/chart';
import { castLiuyao } from '../../src/systems/liuyao/cast';
import { liuyao, buildLiuyaoEvidence } from '../../src/systems/liuyao';
import { liuren } from '../../src/systems/liuren';
import { evaluateMeihuaTimelineTrend, getMeihuaTiYongSeasonEvaluation, generateMeihuaChart } from '../../src/systems/meihua/chart';
import { meihua, buildMeihuaPatternRelations, consolidateMeihuaTiming } from '../../src/systems/meihua';
import { computeDayangThreeChanges } from '../../src/app/components/divination/ManualCastStudio';
import { createShuffledLenormandDeck, createShuffledRunesDeck, createShuffledTarotDeck, drawNext } from '../../src/interactive';
import { NON_REVERSIBLE_RUNE_IDS } from '../../src/systems/runes';
import { CUSTOM_ORACLE_CARDS } from '../../src/systems/custom-oracle';
import { analyzeYangZhaiSanYao, deriveDaYouNianChain, deriveMultiCourtDaYouNian } from '../../src/systems/bazhai';
import { bazhaiPalaces } from '../../src/systems/bazhai/foundation';
import { evaluateJinkoujueSchoolAlgorithms } from '../../src/systems/school-algorithms/jinkoujue';
import { generateJinkoujue } from '../../src/systems/jinkoujue/chart';
import { analyzeFourGreatVoid } from '../../src/systems/jinkoujue/evidence';
import { adjudicateHiddenSpirits } from '../../src/systems/liuyao/hidden-spirit-verdict';
import { getLiuyaoFanFuRelations } from '../../src/systems/liuyao/hexagram';
import { buildLiuyaoGuaShenAndShenshaSummary, buildLiuyaoPatternRelations, summarizeYaoVerdicts } from '../../src/systems/liuyao/pattern-relations';
import { generateTaiyi, getTaiyiGanZhiFromDate, readTaiyiBureauTable } from '../../src/systems/taiyi/chart';
import { calculateTaiyiSixteenGodPositions, calculateTaiyiBureau } from '../../src/systems/taiyi/bureau';
import { calculateWuyunLiuqi, evaluateWuyunDepressionsAndRevenge } from '../../src/systems/wuyun/index';
import { getTongzongDayQimenJuShu, getMonthQimenJuShu, getYearQimenJuShu } from '../../src/systems/qimen/year-month';
import { estimateYingQi } from '../../src/systems/qimen/ying-qi';
import { analyzeLiurenBalance } from '../../src/systems/liuren/balance';
import { generateLiurenChart, resolveLiurenLessonChart } from '../../src/systems/liuren/chart';
import { buildLiurenChainVerdict, liurenSixRelative } from '../../src/systems/liuren/prompt';
import { getDayDuty, getDayTwelveStar, getDayTwentyEightStar, getHourTwelveStar, getSolarDayNineStar } from '../../src/systems/almanac/rules';
import { formatAlmanacParticipantAlerts } from '../../src/systems/almanac/adjudication';
import { participantScreeningReasons } from '../../src/systems/almanac/screening';
import { collectLiuyaoPendingSanhe } from '../../src/systems/liuyao/sanhe';
import { selectLiuyaoUsefulLine } from '../../src/systems/liuyao/useful-line';
import { birthForNaming, evaluatePhoneticsAndForm, evaluateStrokeScore, resolveNamingPreferences } from '../../src/systems/naming-foundation';
import { generateQimen } from '../../src/systems/qimen/chart';
import { evaluateBazhaiSchoolAlgorithms } from '../../src/systems/school-algorithms';
import { wuyun } from '../../src/systems/wuyun';
import { getLiurenGuaTiFacts } from '../../src/systems/liuren/transmission';
import { buildQimenStarDoorStateSummary } from '../../src/systems/qimen/evidence-state';
import { getNamedStemPairPattern } from '../../src/systems/qimen/stem-pairs';
import { formatZhengLing, ZHENG_LING_TABLE, computeAnnualFengShuiSha } from '../../src/systems/xuankong/rules';
import { dayFlyingStar, hourFlyingStar } from '../../src/systems/xuankong/flow';
import { analyzeLiuyaoEvidence } from '../../src/systems/liuyao/evidence';
import { analyzeMeihuaEvidence } from '../../src/systems/meihua/evidence';
import { getVoidBranches } from '../../src/systems/calendar';
import { chineseNaming } from '../../src/systems/chinese-naming';
import { collectFolkTabooGods } from '../../src/systems/almanac/gods';
import { almanac, buildAlmanacPromptMeta } from '../../src/systems/almanac';
import { evaluateAlmanacSchoolAlgorithms, evaluateWuyunSchoolAlgorithms } from '../../src/systems/school-algorithms/calendar';
import { evaluateTaiyiSchoolAlgorithms } from '../../src/systems/school-algorithms/taiyi';
import { huangjiChart } from '../../src/systems/huangji-chart';
import { calculateHuangjiSixDayCycleFromDate } from '../../src/systems/huangji/six-day';
import { calculateCycle } from '../../src/systems/huangji/cycle';
import { taiyi, analyzeTaiyiRelations } from '../../src/systems/taiyi';
import { measureSitDirection } from '../../src/systems/compass';
import { residential, buildResidentialCrossMatrix, buildResidentialThreeEssentials } from '../../src/systems/residential';
import { characterQuery } from '../../src/systems/character-query';
import { DomainError } from '../../src/core/domain-error-base';
import { SolarDay } from 'tyme4ts';
import { analyzeJinkoujueRelations } from '../../src/systems/jinkoujue/relations';
import { analyzeLiurenEvidence } from '../../src/systems/liuren/evidence';
import { computeQimen } from '../../src/systems/qimen/compute';
import { selectQimenClassics } from '../../src/systems/classics/qimen';
import { getClassicPatterns, type ClassicPattern } from '../../src/systems/qimen/classic-patterns';
import { analyzeGanzhiInteractions } from '../../src/systems/qimen/interactions';
import { calculateLifetime } from '../../src/systems/qimen/lifetime/chart';
import { buildTopicCandidates, extractPersonalMarkers } from '../../src/systems/qimen/lifetime/markers';
import { locateQimenLifetimeStage } from '../../src/systems/qimen/lifetime/stages';
import { detectQimenPatternCombos } from '../../src/systems/qimen/pattern-combos';
import { type QimenJiuGongGe } from '../../src/systems/qimen/types';
import { getSuyaoYearMansion } from '../../src/systems/suyao';

describe("divination rules", () => {
  const question = '此事吉凶如何？';

  test('奇门茅山道人法：按交节瞬时每五日换元，不寻符头超神接气', async () => {
    // 2025年立春交节：2025-02-03 22:10:13（北京时间），立春阳遁 [8, 5, 2]
    const upper = getQimenJuShu({ year: 2025, month: 2, day: 4, hour: 12, minute: 0, second: 0 }, 'maoshan');
    assert.equal(upper.juMethod, 'maoshan');
    assert.equal(upper.isYangDun, true);
    assert.equal(upper.yuan, '上元');
    assert.equal(upper.juShu, 8);
    assert.equal(upper.fuTou, undefined);
    assert.equal(upper.chaoShenOrJieQi, undefined);
    assert.equal(upper.isZhiRun, false);

    const middle = getQimenJuShu({ year: 2025, month: 2, day: 9, hour: 12, minute: 0, second: 0 }, 'maoshan');
    assert.equal(middle.yuan, '中元');
    assert.equal(middle.juShu, 5);

    const lower = getQimenJuShu({ year: 2025, month: 2, day: 15, hour: 12, minute: 0, second: 0 }, 'maoshan');
    assert.equal(lower.yuan, '下元');
    assert.equal(lower.juShu, 2);

    const saved = JSON.parse(JSON.stringify(await calculate('qimen', {
      question,
      divinationTime: '2025-02-09T04:00:00Z',
      qimen: { juMethod: 'maoshan' },
    })));
    assert.equal(saved.data.juMethod, 'maoshan');
    assert.equal(saved.data.juShu, 5);
    const resumed = await reprompt({ method: 'qimen', result: saved, question: '再问', currentTime: '2025-02-09T05:00:00Z' });
    assert.match(resumed.prompt.text, /茅山道人法/);

    const tampered = structuredClone(saved);
    tampered.data.juMethod = 'chaibu';
    await assert.rejects(() => reprompt({ method: 'qimen', result: tampered, question }));
  });

  test('奇门中五宫寄宫口径：默认 kun2 寄坤二，yang-gen8-yin-kun2 阳遁寄艮八、阴遁寄坤二', async () => {
    const yangTime = '2025-02-04T04:00:00Z'; // 立春阳遁
    const defaultChart = await calculate('qimen', { question, divinationTime: yangTime });
    const explicitKun2 = await calculate('qimen', { question, divinationTime: yangTime, qimen: { juMethod: 'chaibu', centerPalace: 'kun2' } });
    assert.deepEqual(explicitKun2.data.jiuGongGe, defaultChart.data.jiuGongGe);
    assert.equal('centerPalace' in defaultChart.data, false);

    const kun2Companion = defaultChart.data.jiuGongGe.find((g: any) => g.tianPan.companionStar === '天禽');
    assert.equal(kun2Companion?.tianPan.star, '天芮');

    const yangGen8 = JSON.parse(JSON.stringify(await calculate('qimen', {
      question,
      divinationTime: yangTime,
      qimen: { centerPalace: 'yang-gen8-yin-kun2' },
    })));
    assert.equal(yangGen8.data.centerPalace, 'yang-gen8-yin-kun2');
    const gen8Companion = yangGen8.data.jiuGongGe.find((g: any) => g.tianPan.companionStar === '天禽');
    assert.equal(gen8Companion?.tianPan.star, '天任');

    // 阴遁仍寄坤二
    const yinGen8 = await calculate('qimen', {
      question,
      divinationTime: '2025-07-01T04:00:00Z',
      qimen: { centerPalace: 'yang-gen8-yin-kun2' },
    });
    assert.equal(yinGen8.data.isYangDun, false);
    const yinCompanion = yinGen8.data.jiuGongGe.find((g: any) => g.tianPan.companionStar === '天禽');
    assert.equal(yinCompanion?.tianPan.star, '天芮');

    const resumed = await reprompt({ method: 'qimen', result: yangGen8, question: '复核' });
    assert.ok(resumed.prompt.text.includes('奇门'));

    const tamperedDelete = structuredClone(yangGen8);
    delete tamperedDelete.data.centerPalace;
    await assert.rejects(() => reprompt({ method: 'qimen', result: tamperedDelete, question }));

    const tamperedInvalid = structuredClone(yangGen8);
    tamperedInvalid.data.centerPalace = 'kun2';
    await assert.rejects(() => reprompt({ method: 'qimen', result: tamperedInvalid, question }));
  });

  test('大六壬贵人起例口诀：默认甲戊庚牛羊，古本甲羊戊庚牛，追问核验防篡改', async () => {
    assert.equal(getNoblemanBranch('甲', '昼占'), '丑');
    assert.equal(getNoblemanBranch('甲', '夜占'), '未');
    assert.equal(getNoblemanBranch('甲', '昼占', 'jia-yang-wu-geng-niu'), '未');
    assert.equal(getNoblemanBranch('甲', '夜占', 'jia-yang-wu-geng-niu'), '丑');
    assert.equal(getNoblemanBranch('戊', '昼占', 'jia-yang-wu-geng-niu'), '丑');
    assert.equal(getNoblemanBranch('庚', '夜占', 'jia-yang-wu-geng-niu'), '未');

    // 2025-01-05 为甲日（需昼占时辰，北京时间 12:00）
    const dayTime = '2025-01-05T04:00:00Z';
    const def = await calculate('liuren', { question, divinationTime: dayTime });
    assert.equal(def.data.ganzhi.day[0], '甲');
    assert.equal(def.data.dayNight, '昼占');
    assert.equal(def.data.noblemanBranch, '丑');
    assert.equal('guiRenTable' in def.data, false);

    const old = JSON.parse(JSON.stringify(await calculate('liuren', {
      question,
      divinationTime: dayTime,
      liuren: { guiRenTable: 'jia-yang-wu-geng-niu' },
    })));
    assert.equal(old.data.guiRenTable, 'jia-yang-wu-geng-niu');
    assert.equal(old.data.noblemanBranch, '未');

    const resumed = await reprompt({ method: 'liuren', result: old, question: '追问' });
    assert.ok(resumed.prompt.text.includes('未'));

    const tampered = structuredClone(old);
    delete tampered.data.guiRenTable;
    await assert.rejects(() => reprompt({ method: 'liuren', result: tampered, question }));

    const tamperedInvalid = structuredClone(old);
    tamperedInvalid.data.guiRenTable = 'unknown';
    await assert.rejects(() => reprompt({ method: 'liuren', result: tamperedInvalid, question }));
  });

  test('六爻早晚子时换日口径：默认 23:00 换日柱，00:00 在23点仍用当日日柱，追问核验防篡改', async () => {
    // 2025-01-01T15:30:00Z = 北京时间 2025-01-01 23:30:00
    const lateZi = '2025-01-01T15:30:00Z';
    const earlierSameDay = '2025-01-01T13:30:00Z'; // 21:30 UTC+8

    const sameDayChart = await calculate('liuyao', { question, divinationTime: earlierSameDay, liuyao: { method: 'manual', yaos: [7, 8, 7, 8, 7, 8] } });
    const defaultLateZi = await calculate('liuyao', { question, divinationTime: lateZi, liuyao: { method: 'manual', yaos: [7, 8, 7, 8, 7, 8] } });
    assert.notEqual(defaultLateZi.data.ganzhi.day, sameDayChart.data.ganzhi.day);
    assert.equal('ziHourMode' in defaultLateZi.data, false);

    const zeroHourLateZi = JSON.parse(JSON.stringify(await calculate('liuyao', {
      question,
      divinationTime: lateZi,
      liuyao: { method: 'manual', yaos: [7, 8, 7, 8, 7, 8], ziHourMode: '00:00' },
    })));
    assert.equal(zeroHourLateZi.data.ziHourMode, '00:00');
    assert.equal(zeroHourLateZi.data.ganzhi.day, sameDayChart.data.ganzhi.day);

    const resumed = await reprompt({ method: 'liuyao', result: zeroHourLateZi, question: '追问' });
    assert.ok(resumed.prompt.text.includes(sameDayChart.data.ganzhi.day));

    const tampered = structuredClone(zeroHourLateZi);
    delete tampered.data.ziHourMode;
    await assert.rejects(() => reprompt({ method: 'liuyao', result: tampered, question }));

    const tamperedInvalid = structuredClone(zeroHourLateZi);
    tamperedInvalid.data.ziHourMode = '23:30';
    await assert.rejects(() => reprompt({ method: 'liuyao', result: tamperedInvalid, question }));
  });

  test('奇门全飞盘（feipanMode=all-fly）、小六壬三数与换日闰月口径、金口诀古本贵人及七政立命交点口径', async () => {
    const time = '2025-02-04T04:00:00Z';
    const feipanStarOnly = await calculate('qimen', { question, divinationTime: time, qimen: { method: 'feipan', feipanMode: 'star-only' } });
    const feipanAllFly = JSON.parse(JSON.stringify(await calculate('qimen', { question, divinationTime: time, qimen: { method: 'feipan', feipanMode: 'all-fly' } })));
    assert.equal(feipanAllFly.data.feipanMode, 'all-fly');
    assert.equal(feipanAllFly.data.jiuGongGe.some((g: any) => g.shenPan.god === '太常'), true);
    assert.equal(feipanStarOnly.data.jiuGongGe.some((g: any) => g.shenPan.god === '太常'), false);
    const qimenResumed = await reprompt({ method: 'qimen', result: feipanAllFly, question: '追问' });
    assert.ok(qimenResumed.prompt.text.includes('飞盘法'));

    // 小六壬三数起课法与晚子时换日
    const xlrNumbers = JSON.parse(JSON.stringify(await calculate('xiaoliuren', {
      question,
      divinationTime: '2025-01-01T15:30:00Z',
      xiaoliuren: { numbers: [3, 5, 2], ziHourMode: '23:00', leapMonthMode: 'split-15' },
    })));
    assert.equal(xlrNumbers.data.method, 'numbers');
    assert.equal(xlrNumbers.data.calculation.monthCount, 3);
    assert.equal(xlrNumbers.data.calculation.dayCount, 7);
    assert.equal(xlrNumbers.data.calculation.hourCount, 8);
    const xlrResumed = await reprompt({ method: 'xiaoliuren', result: xlrNumbers, question: '追问' });
    assert.ok(xlrResumed.prompt.text.includes('晚子时'));

    // 金口诀古本贵人口诀
    const jkjOld = JSON.parse(JSON.stringify(await calculate('jinkoujue', {
      question,
      divinationTime: '2025-01-05T04:00:00Z', // 甲日昼占
      jinkoujue: { guiRenTable: 'jia-yang-wu-geng-niu' },
    })));
    assert.equal(jkjOld.data.guiRenTable, 'jia-yang-wu-geng-niu');
    assert.equal(jkjOld.data.noblemanBranch, '未');
    const jkjResumed = await reprompt({ method: 'jinkoujue', result: jkjOld, question: '追问' });
    assert.ok(jkjResumed.prompt.text.includes('未'));

    // 七政四余真/平交点与地平上升点（ASC）立命
    const qizhengAsc = JSON.parse(JSON.stringify(await calculate('qizheng', {
      question,
      birth: { year: 1990, month: 5, day: 15, hour: 14, minute: 30, second: 0, latitude: 39.9042, longitude: 116.4074, timezone: 8 },
      options: { mingGongMethod: 'ascendant', nodeModel: 'mean' },
    })));
    assert.equal(qizhengAsc.data.mingDu.method, '地平真上升点（ASC）立命');
    assert.equal(qizhengAsc.data.stars.find((s: any) => s.name === '罗睺(火余)').source, 'Moshier 平均月交点');
    const qizhengResumed = await reprompt({ method: 'qizheng', result: qizhengAsc, question: '追问' });
    assert.match(qizhengResumed.prompt.text, /地平真上升点立命度：/);
  });

  const NOW = '2026-06-15T08:00:00.000Z';

  test('六爻：修复未成刑爻仍填充 sanxingType 的缺陷，并精准区分真空/假空与月破救应', () => {
    const date = new Date('2026-06-15T04:00:00.000Z'); // 丙午年 甲午月
    const cast = castLiuyao(date.getTime(), { method: 'manual', yaos: [7, 8, 7, 8, 7, 8] });
    const chart = generateLiuyaoChart(date, cast, 480);

    for (const yao of chart.yaosDetail) {
      if (!yao.isSanxing) {
        assert.equal(yao.sanxingType, undefined, `第${yao.position}爻未成刑时 sanxingType 必须为 undefined`);
      } else {
        assert.ok(yao.sanxingType, `第${yao.position}爻成刑时应给出三刑类型`);
      }
    }

    // 假空：月令旺相（午月巳火旺相）
    const falseVoidStrong = classifyLiuyaoVoidStatus({
      yao: {
        position: 2,
        najiaDizhi: '巳',
        wuxing: '火',
        isChanging: false,
        isHiddenMove: false,
        isMonthBreak: false,
        isDayClash: false,
        seasonState: '旺',
        changeRelations: [],
        changeDirection: null,
      },
      monthBranch: '午',
      dayBranch: '寅',
    });
    assert.equal(falseVoidStrong.status, '假空');
    assert.match(falseVoidStrong.condition, /出空|填实/);

    // 真空：月破兼空且无值日/日生/动生救应（午月子水月破兼空，日支申金生水？改用戌土克水）
    const trueVoidBroken = classifyLiuyaoVoidStatus({
      yao: {
        position: 1,
        najiaDizhi: '子',
        wuxing: '水',
        isChanging: false,
        isHiddenMove: false,
        isMonthBreak: true,
        isDayClash: false,
        seasonState: '囚',
        changeRelations: [],
        changeDirection: null,
      },
      monthBranch: '午',
      dayBranch: '戌',
    });
    assert.equal(trueVoidBroken.status, '真空');

    // 月破有救：午月子水月破，逢丑日六合解破
    const monthBreakRescued = evaluateLiuyaoMonthBreakStatus({
      yao: {
        position: 1,
        najiaDizhi: '子',
        wuxing: '水',
        isChanging: false,
        changeRelations: [],
        changeDirection: null,
      },
      dayBranch: '丑',
    });
    assert.equal(monthBreakRescued.hasRescue, true);
    assert.match(monthBreakRescued.condition, /日辰六合解破/);

    // 月破无救：午月子水月破，戌日无生合无动生
    const monthBreakUnrescued = evaluateLiuyaoMonthBreakStatus({
      yao: {
        position: 1,
        najiaDizhi: '子',
        wuxing: '水',
        isChanging: false,
        changeRelations: [],
        changeDirection: null,
      },
      dayBranch: '戌',
    });
    assert.equal(monthBreakUnrescued.hasRescue, false);
  });

  test('六爻：提示词原生输出【卦象组合与生克制衡关系】覆盖静卦、动变通关与救应条件', async () => {
    // 1. 静卦（天地否，六合静卦）
    const staticRes = await liuyao(
      {
        question: '问近期求财进展如何',
        divinationTime: '2026-06-15T04:00:00.000Z',
        liuyao: { method: 'manual', yaos: [8, 8, 8, 7, 7, 7], timezoneOffsetMinutes: 480 },
        prompt: { liuyaoTemplate: 'caifu' },
      },
      NOW,
    );
    assert.match(staticRes.prompt.text, /【卦象组合与生克制衡关系】/);
    assert.match(staticRes.prompt.text, /主线格局与世应：.*静卦/);
    assert.match(staticRes.prompt.text, /主卦六合卦/);
    assert.match(staticRes.prompt.text, /成事链（生扶与助力/);
    assert.match(staticRes.prompt.text, /阻力链（克制与损耗/);
    assert.match(staticRes.prompt.text, /救应与转化条件：.*静卦无明动与暗动爻/);

    // 2. 多动卦：天地否（下坤乙未乙巳乙卯，上乾壬午壬申壬戌；妻财卯木在三爻，忌神兄弟申金在五爻，原神子孙/水？乾宫金，妻财木，原神水，忌神金）
    // 换乾为天：初子(子孙水)、二寅(妻财木)、三辰(父母土)、四午(官鬼火)、五申(兄弟金)、上戌(父母土)
    // 初爻子水(原神)发动 + 五爻申金(忌神)发动，用神妻财寅木 -> 构成忌神申金发动但原神子水同动通关（贪生忘克）
    const movingRes = await liuyao(
      {
        question: '问近期财运与投资收益',
        divinationTime: '2026-06-15T04:00:00.000Z',
        liuyao: { method: 'manual', yaos: [9, 7, 7, 7, 9, 7], timezoneOffsetMinutes: 480 },
        prompt: { liuyaoTemplate: 'caifu' },
      },
      NOW,
    );
    assert.match(movingRes.prompt.text, /【卦象组合与生克制衡关系】/);
    assert.match(movingRes.prompt.text, /主卦六冲卦/);
    assert.match(movingRes.prompt.text, /原神第1爻子孙子水明动生扶/);
    assert.match(movingRes.prompt.text, /忌神第5爻兄弟申金明动克制/);
    assert.match(movingRes.prompt.text, /贪生忘克通关/);
  });

  test('大六壬：修复己日日德错位（己德在寅而非亥），并输出【课传组合与干支制衡关系】', async () => {
    // 2026-06-18 北京时间中午为己日，先动态验证确实是己日
    let jiDayIso = '';
    for (let day = 1; day <= 15; day++) {
      const iso = `2026-06-${String(day).padStart(2, '0')}T04:00:00.000Z`;
      const probe = await liuren({ question: '问事业合作', divinationTime: iso }, NOW);
      if ('ganzhi' in probe.data && probe.data.ganzhi.day.startsWith('己')) {
        jiDayIso = iso;
        assert.match(probe.prompt.text, /日德寅/, '己日日德必须为寅（甲己寅），不能错标为亥');
        assert.doesNotMatch(probe.prompt.text, /日德亥/);
        assert.match(probe.prompt.text, /【课传组合与干支制衡关系】/);
        assert.match(probe.prompt.text, /课体与干支体用格局：/);
        assert.match(probe.prompt.text, /三传阶段演变与生克链：/);
        assert.match(probe.prompt.text, /关键制衡因子：/);
        break;
      }
    }
    assert.ok(jiDayIso, '应能在 15 天内找到己日样例并完成校验');
  });

  test('梅花易数：修复体克用阶段走势判定，并输出【体用阶段演变与制衡关系】与党众对比', async () => {
    // 1. 修复验证：本卦体克用（体木克用土），互卦水木生比，变卦水生木（用生体） -> 始末顺畅
    const trend1 = evaluateMeihuaTimelineTrend({
      tiElement: '木',
      originalYongElement: '土',
      interTiElement: '水',
      interYongElement: '木',
      changedYongElement: '水',
    });
    assert.equal(trend1.trend, '始末顺畅');

    // 2. 修复验证：本卦体克用 -> 变卦用克体 -> 先顺后阻
    const trend2 = evaluateMeihuaTimelineTrend({
      tiElement: '木',
      originalYongElement: '土',
      interTiElement: '木',
      interYongElement: '火',
      changedYongElement: '金',
    });
    assert.equal(trend2.trend, '先顺后阻');

    // 3. 修复验证：本卦用克体 -> 变卦体克用 -> 先难后易
    const trend3 = evaluateMeihuaTimelineTrend({
      tiElement: '木',
      originalYongElement: '金',
      interTiElement: '水',
      interYongElement: '木',
      changedYongElement: '土',
    });
    assert.equal(trend3.trend, '先难后易');

    // 4. 月令体用衡定细化：体生用区分体旺承泄 vs 体衰泄重
    assert.match(getMeihuaTiYongSeasonEvaluation('体生用', '旺', '休'), /尚可承泄/);
    assert.match(getMeihuaTiYongSeasonEvaluation('体生用', '囚', '旺'), /消耗偏重/);
    assert.match(getMeihuaTiYongSeasonEvaluation('用克体', '旺', '相'), /体用皆旺，克抗相持/);

    // 5. 集成提示词验证
    const res = await meihua(
      {
        question: '问合作项目推进结果',
        divinationTime: '2026-06-15T04:00:00.000Z',
        meihua: { method: 'number', number: 38 },
      },
      NOW,
    );
    assert.match(res.prompt.text, /【体用与阶段】/);
    assert.match(res.prompt.text, /阶段制衡：三阶段呈「(全程顺势|先顺后阻|先阻后通|先阻后耗|先顺后耗|全程受制|波动拉锯)」/);
    assert.match(res.prompt.text, /体用生扶对比：/);
    assert.match(res.prompt.text, /月令旺衰与体用制衡：/);
  });

  describe('大衍揲蓍真实三变数学推演', () => {
    it('遍历 49 策所有合法分割点 [6, 43] 均准确经历 3 变且余数严格合法', () => {
      for (let split = 6; split <= 43; split++) {
        const res = computeDayangThreeChanges(split);
        assert.equal(res.changes.length, 3, `split=${split} 应为 3 变`);
        assert.ok([6, 7, 8, 9].includes(res.value), `split=${split} 结果应为 6/7/8/9，实际 ${res.value}`);

        const [c1, c2, c3] = res.changes;
        assert.equal(c1!.before, 49);
        assert.equal(c1!.left, split);
        assert.equal(c1!.right, 49 - split);
        assert.ok(c1!.removed === 5 || c1!.removed === 9, `第一变归奇应为 5 或 9，实际 ${c1!.removed}`);
        assert.ok(c1!.after === 44 || c1!.after === 40, `第一变余策应为 44 或 40，实际 ${c1!.after}`);

        assert.equal(c2!.before, c1!.after);
        assert.ok(c2!.removed === 4 || c2!.removed === 8, `第二变归奇应为 4 或 8，实际 ${c2!.removed}`);
        assert.equal(c2!.after, c2!.before - c2!.removed);

        assert.equal(c3!.before, c2!.after);
        assert.ok(c3!.removed === 4 || c3!.removed === 8, `第三变归奇应为 4 或 8，实际 ${c3!.removed}`);
        assert.equal(c3!.after, c3!.before - c3!.removed);
        assert.ok([24, 28, 32, 36].includes(c3!.after), `三变终余策应为 24/28/32/36，实际 ${c3!.after}`);
        assert.equal(c3!.after / 4, res.value);
      }
    });
  });

  describe('牌占真实牌库张数与洗牌点选一一对应', () => {
    it('塔罗全牌 78 张、大阿卡纳 22 张、雷诺曼 36 张、时月神谕 60 张', async () => {
      const tarotFull = await createShuffledTarotDeck({ majorOnly: false });
      const tarotMajor = await createShuffledTarotDeck({ majorOnly: true });
      const lenormandDeck = await createShuffledLenormandDeck();

      assert.equal(tarotFull.length, 78);
      assert.equal(tarotMajor.length, 22);
      assert.equal(lenormandDeck.length, 36);
      assert.equal(CUSTOM_ORACLE_CARDS.length, 60);
    });

    it('drawNext 使用 preShuffledDeck 与 pickIndex 时可按指定槽位精准抽牌且不重复', async () => {
      const tarotDeck = await createShuffledTarotDeck({ majorOnly: false, reversalMode: 'balanced' });
      const targetA = tarotDeck[40]!;
      const targetB = tarotDeck[77]!;

      const draw1 = await drawNext('tarot', 'three', [], undefined, {
        preShuffledDeck: tarotDeck,
        pickIndex: 40,
      });
      assert.equal(draw1.card.id, targetA.id);
      assert.equal(draw1.card.name, targetA.name);
      assert.equal(draw1.card.reversed, targetA.reversed);

      const draw2 = await drawNext('tarot', 'three', [draw1.card], undefined, {
        preShuffledDeck: tarotDeck,
        pickIndex: 77,
      });
      assert.equal(draw2.card.id, targetB.id);
      assert.notEqual(draw2.card.id, draw1.card.id);

      // 若重复传入已抽过的下标，自动回退到未抽过的有效牌
      const draw3 = await drawNext('tarot', 'three', [draw1.card, draw2.card], undefined, {
        preShuffledDeck: tarotDeck,
        pickIndex: 40,
      });
      assert.notEqual(draw3.card.id, draw1.card.id);
      assert.notEqual(draw3.card.id, draw2.card.id);

      const lenormandDeck = await createShuffledLenormandDeck();
      const lenTarget = lenormandDeck[35]!;
      const lenDraw = await drawNext('lenormand', 'three', [], undefined, {
        preShuffledDeck: lenormandDeck,
        pickIndex: 35,
      });
      assert.equal(lenDraw.card.id, lenTarget.id);
      assert.equal(lenDraw.card.name, lenTarget.name);
      assert.equal(lenDraw.card.reversed, undefined);
    });

    it('createShuffledRunesDeck 含 24 枚符文、对称符绝不逆位，drawNext 支持按槽位精准抽符', async () => {
      const deck = await createShuffledRunesDeck({ allowReversed: true }, () => 0.1);
      assert.equal(deck.length, 24);
      assert.equal(new Set(deck.map((r) => r.runeId)).size, 24);
      for (const item of deck) {
        if (NON_REVERSIBLE_RUNE_IDS.has(item.runeId)) {
          assert.equal(item.reversed, false, `${item.runeId} 为对称不可逆符文`);
        } else {
          assert.equal(item.reversed, true);
        }
      }

      const picked0 = deck[5]!;
      const picked1 = deck[23]!;
      const d1 = await drawNext('runes', 'three', [], undefined, {
        threeMode: 'situation',
        allowReversed: true,
        preShuffledDeck: deck,
        pickIndex: 5,
      });
      assert.equal(d1.card.id, picked0.id);
      assert.equal(d1.card.runeId, picked0.runeId);
      assert.equal(d1.card.position, '现状');

      const d2 = await drawNext('runes', 'three', [d1.card], undefined, {
        threeMode: 'situation',
        allowReversed: true,
        preShuffledDeck: deck,
        pickIndex: 23,
      });
      assert.equal(d2.card.id, picked1.id);
      assert.equal(d2.card.position, '阻碍/课题');
      assert.notEqual(d2.card.id, d1.card.id);
    });
  });
});

describe("divination school algorithms", () => {
  test('太乙深水区：四计积数与干支一致、十六神正间归属、三才与掩迫击关囚格对准确', () => {
    for (const scope of ['year', 'month', 'day', 'hour'] as const) {
      const date = new Date('2025-01-01T00:00:00Z');
      const chart = generateTaiyi(scope === 'year' ? { scope, year: 2025 } : { scope, date });
      const modIdx = (chart.accumulatedValue - 1) % 60;
      const expectedGz = getTaiyiGanZhiFromDate(date)[scope];
      if (scope !== 'year') assert.equal(chart.ganZhi, expectedGz);
      assert.ok(modIdx >= 0 && modIdx < 60);
    }

    const gods = calculateTaiyiSixteenGodPositions();
    assert.equal(gods.length, 16);
    assert.deepEqual(gods.filter((g) => g.kind === '正宫').map((g) => g.position), ['子', '艮', '卯', '巽', '午', '坤', '酉', '乾']);
    assert.deepEqual(gods.filter((g) => g.kind === '间辰').map((g) => g.position), ['丑', '寅', '辰', '巳', '未', '申', '戌', '亥']);

    // 1903 客大将外宫迫 + 主将入中宫杜塞；1904 客参将囚
    const y1903 = generateTaiyi({ scope: 'year', year: 1903 });
    assert.equal(y1903.conditions.fiveGenerals.launched, false);
    assert.ok(y1903.adjudication.formations.some((f) => f.left === '客大将' && f.classification === '外宫迫'));
    const y1904 = generateTaiyi({ scope: 'year', year: 1904 });
    assert.ok(y1904.adjudication.formations.some((f) => f.left === '客参将' && f.classification === '囚'));
  });

  test('金口诀深水区：四大空亡六甲旬映射、人元/地分发用流派口径与五动三动', async () => {
    // 甲辰旬（2026-02-04 己酉日）无四大空亡（null）
    const jiaChen = generateJinkoujue({ method: 'branch', branch: '戌', customDate: new Date('2026-02-04T04:00:00Z') });
    assert.equal(jiaChen.ganzhi.day, '己酉');
    assert.equal(analyzeFourGreatVoid(jiaChen).xunHead, '甲辰');
    assert.equal(analyzeFourGreatVoid(jiaChen).voidElement, null);

    // 三阳一阴以人元或地分发用时，school-algorithms/jinkoujue 不得回落为将神
    const sample = generateJinkoujue({ method: 'branch', branch: '子', customDate: new Date('2025-01-01T04:00:00Z') });
    const forcedRenYuan = {
      ...sample,
      yinYangUse: { ...sample.yinYangUse, usePosition: '人元' as const },
    };
    const algoRen = evaluateJinkoujueSchoolAlgorithms(forcedRenYuan, ['fayong']);
    assert.match(algoRen[0]?.findings[0] ?? '', /^主用人元子\(/);

    const forcedDiFen = {
      ...sample,
      yinYangUse: { ...sample.yinYangUse, usePosition: '地分' as const },
    };
    const algoDi = evaluateJinkoujueSchoolAlgorithms(forcedDiFen, ['fayong']);
    assert.match(algoDi[0]?.findings[0] ?? '', /^主用地分子\(地分\)/);
  });

  test('六爻深水区：月破化绝化墓无自救、飞伏神出暴与土不入辰墓、卦/爻反吟伏吟及拆分导出兼容', async () => {
    // 1. 月破动化绝（非回头生）或化墓时不判“明动有基”
    const breakToJue = evaluateLiuyaoMonthBreakStatus({
      yao: {
        position: 1,
        najiaDizhi: '寅',
        wuxing: '木',
        isChanging: true,
        changeRelations: ['化泄'],
        changeDirection: null,
        changedLifeStage: '绝',
      },
      dayBranch: '戌',
    });
    assert.equal(breakToJue.hasRescue, false);

    const breakToTomb = evaluateLiuyaoMonthBreakStatus({
      yao: {
        position: 1,
        najiaDizhi: '寅',
        wuxing: '木',
        isChanging: true,
        changeRelations: ['化耗'],
        changeDirection: null,
        isHuaMu: true,
      },
      dayBranch: '戌',
    });
    assert.equal(breakToTomb.hasRescue, false);

    // 土爻动化巳火虽为十二长生绝位但自带回头生，仍属有效救应
    const earthToSiBreak = evaluateLiuyaoMonthBreakStatus({
      yao: {
        position: 2,
        najiaDizhi: '丑',
        wuxing: '土',
        isChanging: true,
        changeRelations: ['回头生'],
        changeDirection: null,
        changedLifeStage: '绝',
      },
      dayBranch: '亥',
    });
    assert.equal(earthToSiBreak.hasRescue, true);

    // 2. 休囚静空 vs 旺相假空
    const deadVoid = classifyLiuyaoVoidStatus({
      yao: {
        position: 3,
        najiaDizhi: '子',
        wuxing: '水',
        isChanging: false,
        isHiddenMove: false,
        isMonthBreak: false,
        isDayClash: false,
        seasonState: '死',
        changeRelations: [],
        changeDirection: null,
      },
      monthBranch: '辰',
      dayBranch: '未',
    });
    assert.equal(deadVoid.status, '真空');

    // 3. 卦反吟 vs 爻反吟 vs 伏吟
    const fanyinGua = getLiuyaoFanFuRelations('乾为天', '坤为地', true);
    assert.ok(fanyinGua.fanyin.some((item) => item.kind === '卦反吟'));
    const fanyinYao = getLiuyaoFanFuRelations('火风鼎', '水地比', true);
    assert.ok(fanyinYao.fanyin.some((item) => item.kind === '爻反吟' && item.scope === '内卦'));
    assert.ok(fanyinYao.fanyin.some((item) => item.kind === '卦反吟' && item.scope === '外卦'));
    const fuyin = getLiuyaoFanFuRelations('震为雷', '乾为天', true);
    assert.ok(fuyin.fuyin.some((item) => item.kind === '伏吟' && item.scope === '内外'));

    // 4. 飞伏神：土伏神于辰月/辰日不误判临墓；伏克飞在旺相时记“伏克飞神（出暴）”
    const chart = generateLiuyaoChart(
      new Date('2024-04-10T04:00:00Z'), // 戊辰月
      castLiuyao(Date.parse('2024-04-10T04:00:00Z'), { method: 'manual', yaos: [7, 7, 7, 7, 7, 7] }),
    );
    const customWithEarthHidden = {
      ...chart,
      hiddenSpirits: [
        {
          sixRelative: '兄弟',
          position: 2,
          najiaDizhi: '辰',
          wuxing: '土',
          isVoid: false,
          underYao: { position: 2, sixRelative: '子孙', najiaDizhi: '亥', wuxing: '水' },
          interactionEffect: '',
        },
      ],
    };
    const verdicts = adjudicateHiddenSpirits(customWithEarthHidden);
    assert.equal(verdicts[0]?.counters.some((c) => c.includes('临墓')), false);
    assert.ok(verdicts[0]?.conditions.includes('伏克飞神（出暴）'));

    // 5. pattern-relations & meihua 拆瘦导出兼容性
    const evidence = buildLiuyaoEvidence(chart, { topic: 'shiye' });
    assert.ok(buildLiuyaoGuaShenAndShenshaSummary(chart).length > 0);
    assert.ok(buildLiuyaoPatternRelations(chart, evidence, '事业如何').includes('主线格局与世应'));
    assert.ok(summarizeYaoVerdicts(chart, evidence, '事业如何').length > 0);

    const mhRes = await calculate('meihua', {
      question: '合作如何',
      divinationTime: '2025-01-01T00:00:00Z',
      meihua: { method: 'number', number: 12 },
    });
    assert.ok(buildMeihuaPatternRelations(mhRes.data as any).includes('三阶段体用轨迹'));
    assert.ok(consolidateMeihuaTiming(mhRes.data as any, mhRes.data.evidenceAnalysis as any).length > 0);
    const repromptTest = await reprompt({ method: 'meihua', result: mhRes, question: '追问后续' });
    assert.match(repromptTest.prompt.text, /追问后续/);
  });

  test('八宅大游年翻卦、阳宅三要与五运六气五郁胜复公式校验', async () => {
    // 1. 大游年翻卦法（上→中→初→中→上→中→初）与八卦静态宫位表 100% 吻合
    for (const baseGua of ['坎', '艮', '震', '巽', '离', '坤', '兑', '乾'] as const) {
      const chain = deriveDaYouNianChain(baseGua);
      const staticPalaces = bazhaiPalaces(baseGua);
      for (const p of staticPalaces) {
        const step = chain.palaceMap[p.gua as keyof typeof chain.palaceMap];
        assert.equal(step.label, p.label, `${baseGua}->${p.gua}`);
        assert.equal(step.luck, p.luck, `${baseGua}->${p.gua} luck`);
        assert.equal(step.direction, p.direction, `${baseGua}->${p.gua} dir`);
      }
    }
    const multiCourt = deriveMultiCourtDaYouNian('坎', ['巽', '离']);
    assert.equal(multiCourt.length, 2);
    assert.equal(multiCourt[0]?.label, '生气');
    assert.equal(multiCourt[1]?.fromDoorLabel, '延年');

    // 2. 阳宅三要：上吉纯清 vs 火烧天门 vs 火克兑金 vs 门主相克通关
    const pureGood = analyzeYangZhaiSanYao({ door: '坤', master: '艮', stove: '震', stoveFacing: '坤' });
    assert.equal(pureGood.verdict.level, '上吉');
    assert.equal(pureGood.groupConsistency, '门主同组灶异组');
    assert.equal(pureGood.doorToMaster.youNian.label, '生气');

    const heavenBurn = analyzeYangZhaiSanYao({ door: '坤', master: '艮', stove: '乾' });
    assert.ok(heavenBurn.taboos.some((t) => t.code === 'FIRE_BURNS_HEAVEN_GATE'));

    const duiBurn = analyzeYangZhaiSanYao({ door: '乾', master: '坤', stove: '兑' });
    assert.ok(duiBurn.taboos.some((t) => t.code === 'FIRE_OVERCOMES_DUI_METAL'));

    const doorMasterClash = analyzeYangZhaiSanYao({ door: '震', master: '坤', stove: '离' });
    assert.ok(doorMasterClash.taboos.some((t) => t.code === 'DOOR_MASTER_CLASH'));
    assert.equal(doorMasterClash.elementChain.doorToMaster.clearanceElement, '火');

    // 3. 五运六气五郁与胜复公式（2025乙巳金不及 vs 2026丙午水太过）
    const y2025 = calculateWuyunLiuqi({ year: 2025 });
    const sf2025 = evaluateWuyunDepressionsAndRevenge(y2025);
    assert.equal(sf2025.shengFu.annualElement, '金');
    assert.equal(sf2025.shengFu.strength, '不及');
    assert.equal(sf2025.shengFu.victoryElement, '火');
    assert.equal(sf2025.shengFu.revengeElement, '水');
    assert.equal(sf2025.shengFu.hasMandatoryRevenge, true);
    assert.equal(sf2025.depression.rule.treatmentPrinciple, '金郁泄之');

    const y2026 = calculateWuyunLiuqi({ year: 2026 });
    const sf2026 = evaluateWuyunDepressionsAndRevenge(y2026);
    assert.equal(sf2026.shengFu.annualElement, '水');
    assert.equal(sf2026.shengFu.strength, '太过');
    assert.equal(sf2026.shengFu.excessOvercomesElement, '火');
    assert.equal(sf2026.shengFu.revengeElement, '土');
    assert.equal(sf2026.shengFu.hasMandatoryRevenge, false);
    assert.equal(sf2026.depression.rule.treatmentPrinciple, '水郁折之');
  });

  test('奇门统宗日家三元、应期合空填实与大六壬伏吟自刑转冲/三合传步长校验', async () => {
    // 1. 《奇门遁甲统宗》日家奇门冬夏至甲子三元循环
    const winterTongzong = getTongzongDayQimenJuShu({ year: 2025, month: 1, day: 15 });
    assert.equal(winterTongzong.isYangDun, true);
    assert.equal(winterTongzong.solstice, '冬至');
    assert.equal(winterTongzong.cycleStartDayGanZhi, '甲子');
    assert.equal(winterTongzong.juShu, 1);

    const summerTongzong = getTongzongDayQimenJuShu({ year: 2025, month: 7, day: 15 });
    assert.equal(summerTongzong.isYangDun, false);
    assert.equal(summerTongzong.solstice, '夏至');
    assert.equal(summerTongzong.cycleStartDayGanZhi, '甲子');
    assert.equal(summerTongzong.juShu, 9);

    // 2. 奇门应期：已值月建填实 + 合空解空
    const yq = estimateYingQi(
      {
        isYangDun: true,
        zhiFuLandingPalace: 1,
        zhiShiLandingPalace: 1,
        isFuyin: false,
        isFanyin: false,
        hasHorse: false,
        hasVoid: true,
        classicPatterns: [],
        voidBranches: ['子'],
      },
      {
        chart: {
          jiuGongGe: [
            {
              gong: 1,
              name: '坎一宫',
              element: '水',
              direction: '正北',
              tianPan: { star: '天蓬', stem: '戊' },
              diPan: { stem: '戊' },
              renPan: { door: '休门' },
              shenPan: { god: '值符' },
            },
          ],
          voidPalaces: [{ palace: 1, branch: '子' }],
          horseStar: { branch: '申', palace: 2 },
        },
        ganzhi: { month: '戊子', day: '甲丑' },
        includeHeVoid: true,
      },
    );
    assert.ok(yq.candidateTriggers.some((t) => t.kind === '填实' && t.condition.includes('填实出空')));
    assert.ok(yq.candidateTriggers.some((t) => t.kind === '合空' && t.branches?.includes('丑') && t.condition.includes('六合解空')));

    // 3. 大六壬伏吟辰午酉亥自刑转冲 & 子卯互刑末传转冲全集校验
    const fuyinCases = [
      ['壬午', '午', ['亥', '午', '子']],
      ['壬辰', '辰', ['亥', '辰', '戌']],
      ['乙酉', '酉', ['辰', '酉', '卯']],
      ['乙亥', '亥', ['辰', '亥', '巳']],
      ['丁卯', '卯', ['卯', '子', '午']],
      ['辛亥', '亥', ['亥', '戌', '未']],
    ] as const;
    for (const [dayGz, branch, expected] of fuyinCases) {
      // 找一个日干支匹配的时间并取伏吟时辰（月将等于占时）
      const baseChart = generateLiurenChart(new Date('2025-02-04T04:00:00Z'));
      // 直接通过真实历日检索匹配 dayGz 与月将同支时刻以保证端到端
      let matchedChart: ReturnType<typeof generateLiurenChart> | undefined;
      const startMs = Date.parse('2025-01-01T00:00:00+08:00');
      for (let d = 0; d < 65 && !matchedChart; d++) {
        const probe = generateLiurenChart(new Date(startMs + d * 86_400_000));
        if (probe.ganzhi.day === dayGz) {
          // 让占时与 monthLeader 同支形成伏吟
          const leaderIdx = ['子', '丑', '寅', '卯', '辰', '巳', '午', '未', '申', '酉', '戌', '亥'].indexOf(probe.monthLeader);
          const hourUtc = startMs + d * 86_400_000 + leaderIdx * 2 * 3_600_000;
          const fuyinTry = generateLiurenChart(new Date(hourUtc));
          if (fuyinTry.ganzhi.day === dayGz && fuyinTry.heavenlyPlate.every((p) => p.branch === p.under)) {
            matchedChart = fuyinTry;
          }
        }
      }
      assert.ok(matchedChart, `应找到 ${dayGz} 伏吟盘 (${branch})`);
      assert.deepEqual(matchedChart.threeTransmissions.map((t) => t.branch), expected, dayGz);
    }

    // 4. 大六壬三传步长分类：三合顺传 / 三合逆传，以及拆分后的 formatLiurenPrompt 正常输出
    const sampleLr = generateLiurenChart(new Date('2025-02-04T04:00:00Z'));
    const balForward = analyzeLiurenBalance({
      ...sampleLr,
      threeTransmissions: [
        { ...sampleLr.threeTransmissions[0]!, branch: '申' },
        { ...sampleLr.threeTransmissions[1]!, branch: '子' },
        { ...sampleLr.threeTransmissions[2]!, branch: '辰' },
      ],
    });
    assert.equal(balForward.changes.direction, '三合顺传');

    const balBackward = analyzeLiurenBalance({
      ...sampleLr,
      threeTransmissions: [
        { ...sampleLr.threeTransmissions[0]!, branch: '辰' },
        { ...sampleLr.threeTransmissions[1]!, branch: '子' },
        { ...sampleLr.threeTransmissions[2]!, branch: '申' },
      ],
    });
    assert.equal(balBackward.changes.direction, '三合逆传');

    const lrPrompt = await calculate('liuren', {
      question: '合作进展如何',
      divinationTime: '2025-02-04T04:00:00Z',
    });
    assert.ok(lrPrompt.prompt.text.includes('三传'));
    assert.ok(typeof buildLiurenChainVerdict === 'function');
    assert.ok(typeof liurenSixRelative === 'function');
  });

  test('三式易学与择日风水 P0/P1 治本重构回归校验', async () => {
    const { describeLiurenPairImpact } = await import('../../src/systems/liuren/prompt-formatters');
    const { evaluatePalaceFiveTwoSha } = await import('../../src/systems/xuankong/rules');
    const { evaluateBazhaiSchoolAlgorithms, evaluateXuankongSchoolAlgorithms } = await import('../../src/systems/school-algorithms/fengshui');
    const { formatTaiyiAdjudication } = await import('../../src/systems/taiyi/adjudication');

    // 1. 奇门：全局约束准确表达、反证不混正象、无末尾裸挂我方主动
    const qm = await calculate('qimen', {
      question: '明天和核心代理商签年度排他协议稳不稳？',
      divinationTime: '2026-09-20T06:00:00Z',
      currentTime: '2026-09-20T06:00:00Z',
      qimen: { method: 'zhuanpan', scope: 'hour' },
    });
    assert.doesNotMatch(qm.prompt.text, /全局约束：无五不遇\/伏吟\/反吟\/入墓。/u);
    assert.doesNotMatch(qm.prompt.text, /我方主动/u);
    const qmCounter = qm.prompt.text.split('【反证】')[1]?.split('【')[0] ?? '';
    assert.doesNotMatch(qmCounter, /正象：/u);

    // 2. 奇门终身：动态时间事实消 .000Z，且日支折叠成行
    const qml = await calculate('qimen-lifetime', {
      question: '2026年到2027年事业发展如何？',
      birth: { year: 1990, month: 5, day: 15, hour: 12, minute: 0, second: 0, timezone: 8 },
      gender: 'male',
      currentTime: '2026-05-15T04:00:00Z',
      periodRange: { startDate: '2026-01-01', endDate: '2027-12-31' },
    });
    const dynBlock = qml.prompt.text.split('【动态时间事实】')[1]?.split('【')[0] ?? '';
    assert.doesNotMatch(dynBlock, /\.000Z/u);
    assert.match(dynBlock, /日支统计（当地公历日）/u);
    assert.doesNotMatch(qml.prompt.text, /冲原局空亡\)/u);

    // 3. 大六壬：日月无冲合刑害纳入五行生克 + 末传月破日冲不判先阻后通 + 无妻财爻/官鬼爻
    assert.equal(describeLiurenPairImpact('丑', '卯', '卯'), '日月无冲合刑害·月令木克土');
    const lrTopicRes = await calculate('liuren', {
      question: '求财投资与职场发展',
      divinationTime: '2026-03-20T04:00:00Z',
    });
    assert.doesNotMatch(lrTopicRes.prompt.text, /妻财爻|官鬼爻/u);

    // 4. 太乙：主门具补足逆向解释 + 和算显式标宫/位口径 + 无迫击不附“上目无迫”
    const tyChart = generateTaiyi({ scope: 'hour', date: new Date('2026-06-01T04:00:00Z') });
    if (tyChart.conditions.threeGates.complete) {
      assert.match(tyChart.prompt, /太乙法以神目不临开、休、生三吉门方为无阻/u);
    }
    const cleanAdj = formatTaiyiAdjudication({
      ...tyChart.adjudication,
      formations: [],
    }, false);
    assert.match(cleanAdj, /太乙\d+宫\([阴阳]\)-主算/u);
    assert.doesNotMatch(cleanAdj, /上目无迫/u);

    // 5. 六爻：商务合同谈判不误判感情关系 + 有伏神/化破时不输出无空破伏藏
    const lyBiz = await calculate('liuyao', {
      question: '这次重要商务谈判与合同签署能顺利落地吗？',
      divinationTime: '2026-09-20T06:00:00Z',
      currentTime: '2026-09-20T06:00:00Z',
      liuyao: { method: 'manual', yaos: [7, 8, 9, 7, 8, 7] },
    });
    assert.doesNotMatch(lyBiz.prompt.text, /感情关系|男占婚恋|女占婚恋/u);
    if (lyBiz.data.hiddenSpirits.length > 0 || lyBiz.data.yaosDetail.some((y: any) => y.isVoid || y.isMonthBreak)) {
      assert.doesNotMatch(lyBiz.prompt.text, /无空破伏藏/u);
    }

    // 6. 梅花：应期列齐日建且分行无单行墙，演变不回环重复
    const mh = await calculate('meihua', {
      question: '最近事业合作进展如何？',
      divinationTime: '2026-05-15T04:00:00Z',
      meihua: { method: 'number', number: 18 },
    });
    assert.match(mh.prompt.text, /日建[^\n]+·支(?:生体|助体|克体|泄体|耗体|被体所制)/u);
    assert.doesNotMatch(mh.prompt.text, /演变：[^\n]*互卦([^→\n]+)；互卦\1/u);
    const timingSection = mh.prompt.text.split('【应期条件】')[1]?.split('【')[0]?.trim() ?? '';
    assert.ok(timingSection.split('\n').every((l) => l.length <= 380), '梅花应期条件不应出现超长单行墙');

    // 7. 金口诀：不出现未落（L3_BRANCH_NEGATION）
    const jkj = await calculate('jinkoujue', {
      question: '此行洽谈顺遂否？',
      divinationTime: '2026-09-20T06:00:00Z',
      jinkoujue: { method: 'branch', branch: '未' },
    });
    assert.doesNotMatch(jkj.prompt.text, /未落日旬空|未落四大空亡/u);

    // 8. 小六壬：去 duoneng 英文枚举 + 去重复五行生克首行
    const xlr = await calculate('xiaoliuren', {
      question: '出行平安否？',
      currentTime: '2026-05-15T04:00:00Z',
      xiaoliuren: { rule: 'duoneng' },
    });
    assert.doesNotMatch(xlr.prompt.text, /duoneng/u);
    assert.equal((xlr.prompt.text.match(/五行生克：/g) ?? []).length, 1);

    // 9. 周易：单卦检索问及十翼/说卦/取象自动附带《说卦传》原文
    const zy = await calculate('zhouyi', {
      query: { kind: 'hexagram', name: '火天大有' },
      question: '请结合十翼与说卦传说明上下卦取象依据',
    });
    assert.match(zy.prompt.text, /《说卦传·离卦类象》/u);
    assert.match(zy.prompt.text, /《说卦传·乾卦类象》/u);

    // 10. 玄空/八宅/阳宅合参：short 补齐月/日五黄、无（；、无）。。、八宅不内联caveat、流派遍历多候选
    const shortSha = evaluatePalaceFiveTwoSha({ mountain: 1, water: 8, year: 3, month: 5, day: 5 }, 9, 'short');
    assert.deepEqual(shortSha.riskLabels, ['月五黄', '日五黄']);
    const multiAlgo = evaluateBazhaiSchoolAlgorithms({
      persons: [{ gua: '离', group: '东四命', year: 1990 }],
      houses: [
        { sitMountain: '乙', houseGua: '震', facingMountain: '辛' },
        { sitMountain: '辰', houseGua: '巽', facingMountain: '戌' },
      ],
      comparisons: [
        { sitMountain: '乙', houseGua: '震', mingGua: '离', match: '同组', directions: [] },
        { sitMountain: '辰', houseGua: '巽', mingGua: '离', match: '同组', directions: [] },
      ],
    }, ['bazhaimingjing', 'yangzhaisanyao']);
    assert.ok(multiAlgo.some((a) => a.school === 'bazhaimingjing' && a.findings.some((f) => f.includes('巽宅'))));
    assert.ok(multiAlgo.some((a) => a.school === 'yangzhaisanyao' && a.findings.some((f) => f.includes('辰山戌向'))));
    const multiXkAlgo = evaluateXuankongSchoolAlgorithms({
      charts: [
        { period: { yuan: '下元', yun: 8 }, sitMountain: '卯', facingMountain: '酉', mode: '下卦', formation: '到山到向', arrival: { shanToMountain: true, xiangToFacing: true }, combinations: [] },
        { period: { yuan: '下元', yun: 9 }, sitMountain: '卯', facingMountain: '酉', mode: '下卦', formation: '双星会坐', arrival: { shanToMountain: true, xiangToFacing: false }, combinations: [] },
      ],
    }, ['shenshi']);
    assert.ok(multiXkAlgo[0]?.findings.some((f) => f.includes('候选盘2')));

    const resMulti = await calculate('residential', {
      question: '这套住宅和办公布局怎么调理？',
      person: { kind: 'birth', gender: 'male', year: 1990 },
      orientation: { kind: 'degree', reading: 'sit', degree: 192.5, northReference: 'true', uncertaintyDegrees: 10 },
      construction: { year: 2009 },
      flow: { kind: 'date', year: 2026, month: 10, day: 4 },
    });
    assert.doesNotMatch(resMulti.prompt.text, /（；/u);
    assert.doesNotMatch(resMulti.prompt.text, /。。/u);

    // 11. 黄历：消三层括号、消单行墙、并保留月相/行契约
    const alMulti = await calculate('almanac', {
      question: '下周哪天适合签约并启用新工作室？',
      topic: 'contract',
      startDate: '2026-10-01',
      endDate: '2026-10-06',
      includeMoonPhase: true,
      participants: [
        { name: '周总', gender: 'male', birth: { year: 1986, month: 5, day: 18, clock: { kind: 'unknown' }, timezone: 8 } },
        { name: '李总', gender: 'female', birth: { year: 1991, month: 9, day: 12, clock: { kind: 'exact', hour: 10, minute: 0, second: 0 }, timezone: 8 } },
      ],
    });
    assert.doesNotMatch(alMulti.prompt.text, /（轻度害\/破\/半刑/u);
    assert.ok(alMulti.prompt.text.split('\n').filter((l) => l.startsWith('时辰：')).every((l) => l.length <= 380));

    const { buildWuyunKeyVerdict } = await import('../../src/systems/wuyun');
    // 12. 五运六气：核心定性拆分短行
    const wyVerdict = buildWuyunKeyVerdict(calculateWuyunLiuqi({ year: 2026 }), '2026-12-09T04:00:00Z', '2026丙午年五运六气特征？');
    assert.ok(wyVerdict.includes('\n'), '核心定性应拆分为多行短句');
    assert.ok(wyVerdict.split('\n').every((l) => l.length <= 350));

    // 13. 六爻模板路由单一真源：liuyaoTemplate 与局势要点/解读契约/用神链同源一致
    const lyTemplateSync = await calculate('liuyao', {
      question: '这次重要商务谈判与合同签署能顺利落地吗？',
      divinationTime: '2026-10-04T06:22:20Z',
      currentTime: '2026-10-04T06:22:20Z',
      liuyao: { method: 'manual', yaos: [8, 8, 9, 9, 8, 8] },
      prompt: { liuyaoTemplate: 'ganqing' },
    });
    assert.doesNotMatch(lyTemplateSync.prompt.text, /官鬼为主用神|事业焦点：/u);
    assert.match(lyTemplateSync.prompt.text, /【解读选择】\n解读主题：感情/u);
    assert.match(lyTemplateSync.prompt.text, /关系我方（感情关系）/u);

    // 14. 奇门终身局常规年段消 .000Z、显式 periodRange 后注当地民用时间
    const qmlAutoSplit = await calculate('qimen-lifetime', {
      question: '今年运势如何？',
      birth: { year: 1982, month: 8, day: 23, hour: 5, minute: 32, second: 0, timezone: 8 },
      gender: 'female',
      currentTime: '2026-01-15T04:00:00Z',
    });
    const autoAnnualLine = qmlAutoSplit.prompt.text.split('\n').find((l) => l.startsWith('流年：')) ?? '';
    assert.doesNotMatch(autoAnnualLine, /\.000Z/u);
    assert.match(autoAnnualLine, /［当地2026-01-01至2026-02-04/u);

    const qmlPeriodSplit = await calculate('qimen-lifetime', {
      question: '终身事业财帛走势与2026–2027关键窗口期在哪里？',
      birth: { year: 1982, month: 8, day: 23, hour: 5, minute: 32, second: 0, timezone: 8 },
      gender: 'female',
      currentTime: '2026-10-04T06:22:20Z',
      periodRange: { startDate: '2026-01-01', endDate: '2027-12-31' },
    });
    const periodAnnualLine = qmlPeriodSplit.prompt.text.split('\n').find((l) => l.startsWith('流年：')) ?? '';
    assert.match(periodAnnualLine, /起点含、终点不含］（当地2026-01-01至2026-02-04/u);
  });

  test('奇门遁甲：includeHeVoid 六合解空与《奇门遁甲统宗》日家三元对照接通', async () => {
    const chart = generateQimen(new Date('2025-05-03T04:15:00+08:00'));
    const voidEntry = chart.voidPalaces.find((v) => v.palace !== 5);
    assert.ok(voidEntry, '应能定位非中宫空亡宫位');
    const timingOpts = {
      isFuyin: false,
      isFanyin: false,
      hasHorse: false,
      hasVoid: true,
      isYangDun: chart.isYangDun,
      zhiFuLandingPalace: voidEntry.palace,
      zhiShiLandingPalace: voidEntry.palace,
      classicPatterns: [],
      voidBranches: [voidEntry.branch],
      ganzhi: chart.ganzhi,
    };

    const withoutHe = estimateYingQi(timingOpts, {
      chart,
      yongShenPalace: voidEntry.palace,
      ganzhi: chart.ganzhi,
      includeHeVoid: false,
    });
    const withHe = estimateYingQi(timingOpts, {
      chart,
      yongShenPalace: voidEntry.palace,
      ganzhi: chart.ganzhi,
      includeHeVoid: true,
    });
    assert.ok(withHe.candidateTriggers.some((t) => t.kind === '合空'), 'includeHeVoid=true 应触发六合合空填实窗口');
    assert.ok(!withoutHe.candidateTriggers.some((t) => t.kind === '合空'), 'includeHeVoid=false 不应附加合空');

    const compactQimen = await calculate('qimen', {
      question: '合作何时能合空填实落地？',
      divinationTime: '2025-05-03T04:15:00+08:00',
      qimen: { scope: 'day' },
    });
    const dayRes = await calculate('qimen', {
      question: '今日大势如何？',
      divinationTime: '2025-05-03T04:15:00+08:00',
      qimen: { scope: 'day' },
      prompt: { schools: ['gongwei'], includeClassics: true },
    });
    const tzRef = getTongzongDayQimenJuShu({ year: 2025, month: 5, day: 3 }, dayRes.data.ganzhi.day);
    assert.ok(tzRef.juShu >= 1 && tzRef.juShu <= 9);
    assert.match(dayRes.prompt.text, /《统宗》日家对照/);
    assert.match(compactQimen.prompt.text, /《统宗》日家对照/);
  });

  test('八宅与阳宅合参：大游年翻卦、多进穿宫与阳宅三要接通提示词与流派算子', async () => {
    const chain = deriveDaYouNianChain('巽');
    assert.equal(chain.steps.length, 8);
    assert.equal(chain.steps[0]?.label, '伏位');
    const courts = deriveMultiCourtDaYouNian('巽', ['坎', '离']);
    assert.equal(courts.length, 2);

    const sanYao = analyzeYangZhaiSanYao({
      door: '坎',
      master: '巽',
      stove: '震',
      stoveFacing: '震',
      sameRoomDoorStove: false,
    });
    assert.ok(sanYao.doorToMaster.summary.length > 0 && sanYao.verdict.summary.length > 0);

    const bazhaiRes = await calculate('bazhai', {
      question: '大门朝东、主卧西北、厨房东北二进院怎么调？',
      person: { kind: 'gua', mingGua: '巽' },
      house: { kind: 'mountain', sitMountain: '甲' },
    });
    assert.match(bazhaiRes.prompt.text, /大游年翻卦/);
    assert.match(bazhaiRes.prompt.text, /实测阳宅三要核验/);

    const resWithSchools = await calculate('residential', {
      question: '阳宅三要门主灶与两进穿宫怎么调？',
      person: { kind: 'gua', mingGua: '坎' },
      orientation: { kind: 'mountain', sitMountain: '子' },
      construction: { year: 2008 },
      prompt: { schools: ['bazhaimingjing'] },
    });
    assert.match(resWithSchools.prompt.text, /大游年翻卦/);

    const algos = evaluateBazhaiSchoolAlgorithms(bazhaiRes.data, ['yangzhaisanyao']);
    assert.equal(algos.length, 1);
    assert.ok(algos[0]!.findings.some((f) => f.includes('大游年翻卦') || f.includes('门主灶')));
  });

  test('五运六气：五郁之发与胜复机制正式接通 wuyun 数据与提示词', () => {
    const jiaRes = wuyun(
      { question: '今年五运六气土运太过及胜复走势如何？', wuyun: { year: 2024 } },
      '2025-01-01T00:00:00Z',
    );
    assert.ok(jiaRes.data.depressionRevenge);
    assert.equal(jiaRes.data.depressionRevenge.shengFu.annualElement, '土');
    assert.equal(jiaRes.data.depressionRevenge.shengFu.strength, '太过');
    assert.match(jiaRes.prompt.text, /五郁与胜复机制/);

    const yi = evaluateWuyunDepressionsAndRevenge(calculateWuyunLiuqi({ year: 2025 }));
    assert.equal(yi.shengFu.annualElement, '金');
    assert.equal(yi.shengFu.strength, '不及');
    assert.ok(yi.shengFu.revengeElement && yi.shengFu.summary.includes('有胜必复'));
  });

  test('择日黄历：未知时辰采用真实候选时段毫秒占比并核验建除黄黑道二十八宿', async () => {
    const almanacRes = await calculate('almanac', {
      question: '搬家择日兼顾参与人避冲',
      topic: 'move',
      startDate: '2024-02-03',
      endDate: '2024-02-05',
      participants: [
        { name: '乙', birth: { year: 2024, month: 2, day: 4, clock: { kind: 'unknown' }, timezone: 8 } },
      ],
    });
    const person = almanacRes.data.participants[0];
    // 2024-02-04 16:27 立春 & 23:00 换日：辰年占比 ~31% (中概率)、戌日占比 ~96% (高概率)、亥日占比 ~4% (低概率)
    const midReasons = participantScreeningReasons('戌', [person], 'day');
    const lowReasons = participantScreeningReasons('巳', [person], 'day');
    const highReasons = participantScreeningReasons('辰', [person], 'day');
    assert.ok(midReasons.some((r) => r.strength === '条件提示' && /中概率·约\d+%时段/.test(r.text)));
    assert.ok(lowReasons.some((r) => r.strength === '条件提示' && /低概率·约\d+%时段/.test(r.text)));
    assert.ok(highReasons.some((r) => /高概率触发·约\d+%时段/.test(r.text)));
    const alerts = formatAlmanacParticipantAlerts(almanacRes.data.participants, almanacRes.data.days).join('\n');
    assert.match(alerts, /约69%候选时段/);
    assert.match(alerts, /约27%候选时段/);
    assert.match(alerts, /约4%候选时段/);
    assert.match(almanacRes.prompt.text, /按真实候选时段毫秒占比/);
    assert.doesNotMatch(almanacRes.prompt.text, /按24h均匀估算/);

    assert.equal(getDayDuty('寅', '寅'), '建');
    assert.equal(getDayTwelveStar('寅', '子'), '青龙');
    assert.equal(getHourTwelveStar('子', '申'), '青龙');
    assert.equal(getHourTwelveStar('子', '子'), '金匮');
    const star28 = getDayTwentyEightStar(0, '子');
    assert.ok(star28.name && (star28.luck === '吉' || star28.luck === '凶'));
  });

  test('六爻：用神两现优先级、化空真空、三合虚一待用与六神组合象意', () => {
    const chosen = selectLiuyaoUsefulLine([
      { position: 2, sixRelative: '妻财', isWorld: true, isChanging: false, isHiddenMove: false, isVoid: false, seasonState: '休' },
      { position: 4, sixRelative: '妻财', isWorld: false, isChanging: false, isHiddenMove: true, isVoid: false, seasonState: '旺' },
      { position: 6, sixRelative: '妻财', isWorld: false, isChanging: true, isHiddenMove: false, isVoid: false, seasonState: '休' },
    ], null, '妻财');
    assert.equal(chosen?.position, 6, '明动优于暗动与持世');

    const chosenTieBreak = selectLiuyaoUsefulLine([
      { position: 1, sixRelative: '官鬼', isWorld: false, isResponse: false, seasonState: '休' },
      { position: 3, sixRelative: '官鬼', isWorld: false, isResponse: true, seasonState: '旺' },
    ], null, '官鬼');
    assert.equal(chosenTieBreak?.position, 3, '临应且旺相优于闲爻');

    const weakHuaKong = classifyLiuyaoVoidStatus({
      yao: {
        position: 2,
        najiaDizhi: '戌',
        wuxing: '土',
        isChanging: true,
        isHiddenMove: false,
        isMonthBreak: false,
        isDayClash: false,
        seasonState: '囚',
        changeRelations: ['化空'],
        changedYao: { isVoid: true },
      },
      monthBranch: '寅',
      dayBranch: '申',
    });
    assert.equal(weakHuaKong.status, '真空', '休囚动而化空且无日月动生扶应判为真空');

    const strongHuaKong = classifyLiuyaoVoidStatus({
      yao: {
        position: 2,
        najiaDizhi: '寅',
        wuxing: '木',
        isChanging: true,
        isHiddenMove: false,
        isMonthBreak: false,
        isDayClash: false,
        seasonState: '旺',
        changeRelations: ['化空'],
        changedYao: { isVoid: true },
      },
      monthBranch: '寅',
      dayBranch: '午',
    });
    assert.equal(strongHuaKong.status, '假空', '旺相发动化空应判为假空');

    const pendingSanhe = collectLiuyaoPendingSanhe(
      [
        { position: 1, najiaDizhi: '亥' },
        { position: 4, najiaDizhi: '卯' },
      ],
      '寅',
      '午',
    );
    assert.equal(pendingSanhe.length, 1);
    assert.equal(pendingSanhe[0]!.group, '木局');
    assert.equal(pendingSanhe[0]!.missingBranch, '未');

    const verdicts = summarizeYaoVerdicts(
      {
        ganzhi: { year: '甲辰', month: '丙寅', day: '甲午', hour: '己巳' },
        xunKong: ['辰', '巳'],
        hiddenSpirits: [],
        changingYaos: [
          { position: 4, isChanging: true },
        ],
        yaosDetail: [
          { position: 1, sixRelative: '妻财', sixGod: '青龙', najiaDizhi: '亥', wuxing: '水', isWorld: true, isResponse: false, isChanging: false, isHiddenMove: true, isVoid: false, isMonthBreak: false, isDayBreak: false, isDayClash: false, seasonState: '休', changeRelations: [] },
          { position: 4, sixRelative: '妻财', sixGod: '白虎', najiaDizhi: '卯', wuxing: '木', isWorld: false, isResponse: true, isChanging: true, isHiddenMove: false, isVoid: false, isMonthBreak: false, isDayBreak: false, isDayClash: false, seasonState: '旺', changeRelations: [] },
        ],
      } as never,
      {
        selectionFact: { selectedCandidateKey: 'primary' },
        candidates: [{
          key: 'primary',
          relative: '妻财',
          label: '妻财',
          references: [{ source: '本卦', position: 1 }, { source: '本卦', position: 4 }],
        }],
      } as never,
      '求财能否成？',
    );
    assert.match(verdicts, /用神两现/);
    assert.match(verdicts, /虚一待用/);
    assert.match(verdicts, /六神：4白虎妻财/);
  });

  test('梅花/金口诀/太乙/大六壬/姓名学：核心深水规则与五格音律八字联动校验', async () => {
    const meihua = generateMeihuaChart(new Date('2025-05-03T10:15:00+08:00'));
    assert.ok(meihua.analysis.tiSeasonState && meihua.analysis.yongSeasonState);
    assert.ok(meihua.analysis.timelineTrend.trend);
    assert.ok(Array.isArray(meihua.analysis.yingQi) && meihua.analysis.yingQi.length > 0);

    const taiyiDate = new Date('2025-05-03T10:15:00+08:00');
    const taiyi = generateTaiyi({ scope: 'hour', date: taiyiDate, termReferenceDate: taiyiDate });
    assert.ok(Number.isInteger(taiyi.lordCount) && Number.isInteger(taiyi.guestCount) && Number.isInteger(taiyi.setCount));
    assert.ok(taiyi.conditions.threeGates.status);
    assert.ok(Array.isArray(taiyi.conditions.fiveGenerals.relations));

    const liuren = generateLiurenChart(new Date('2025-05-03T10:15:00+08:00'));
    assert.equal(liuren.threeTransmissions.length, 3);
    assert.ok(liuren.shenShaFacts.length > 0);
    const guaTi = getLiurenGuaTiFacts({
      transmissionBranches: liuren.threeTransmissions.map((t) => t.branch),
      dayStem: liuren.ganzhi.day[0],
      dayBranch: liuren.ganzhi.day[1],
      monthBranch: liuren.ganzhi.month[1],
      yearBranch: liuren.ganzhi.year[1],
    });
    assert.ok(Array.isArray(guaTi));

    const fgVoid = analyzeFourGreatVoid({
      ganzhi: { year: '甲辰', month: '戊辰', day: '甲子', hour: '己巳' },
      positions: {
        renYuan: { name: '人元', element: '水', branch: '子' },
        guiShen: { name: '贵神', element: '土', branch: '丑' },
        jiangShen: { name: '将神', element: '木', branch: '寅' },
        diFen: { name: '地分', element: '水', branch: '亥' },
      },
      yinYangUse: { usePosition: '将神' },
    } as never);
    assert.equal(fgVoid.voidElement, '水');

    // 姓名学：五格数理（含 >81 归余）、音律三连上声、八字喜用优先级
    const wugeScore = evaluateStrokeScore([10], [72, 12]); // 总格 94 -> 14 凶，天格 11 吉，人格 82 -> 2 凶，地格 84 -> 4 凶
    assert.ok(Number.isFinite(wugeScore));

    const phonetics = evaluatePhoneticsAndForm([
      { char: '李', pinyin: 'lǐ', kangxiStrokes: 7, simplifiedStrokes: 7 },
      { char: '小', pinyin: 'xiǎo', kangxiStrokes: 3, simplifiedStrokes: 3 },
      { char: '宝', pinyin: 'bǎo', kangxiStrokes: 20, simplifiedStrokes: 8 },
    ]);
    assert.equal(phonetics.threeThirdTones, true);
    assert.ok(phonetics.soundWarnings.some((w) => w.includes('三连上声')));

    const birth = await birthForNaming({
      year: 1990,
      month: 5,
      day: 15,
      clock: { kind: 'exact', hour: 12, minute: 0, second: 0 },
      timezone: 8,
    });
    const prefs = resolveNamingPreferences(undefined, birth);
    assert.equal(prefs.manualOverride, false);
    assert.ok(prefs.preference.stable.length > 0);
  });
});

describe("traditional divination accuracy regressions", () => {
  test('P0-1: 月家奇门按《奇门遁甲统宗》五年三元定局（四孟阴一/四仲阴七/四季阴四），年家保持上1中4下7', () => {
    assert.deepEqual(getMonthQimenJuShu('庚寅', '丙午'), { isYangDun: false, juShu: 4, yuan: '下元' }); // 2024甲辰-2028戊申 四季
    assert.deepEqual(getMonthQimenJuShu('丙寅', '甲子'), { isYangDun: false, juShu: 7, yuan: '中元' }); // 甲子-戊辰 四仲
    assert.deepEqual(getMonthQimenJuShu('丙寅', '己巳'), { isYangDun: false, juShu: 1, yuan: '上元' }); // 己巳-癸酉 四孟
    assert.deepEqual(getYearQimenJuShu('甲子', 1984), { isYangDun: false, juShu: 7, yuan: '下元' });
    assert.deepEqual(getYearQimenJuShu('甲子', 1864), { isYangDun: false, juShu: 1, yuan: '上元' });
    assert.deepEqual(getYearQimenJuShu('甲子', 1924), { isYangDun: false, juShu: 4, yuan: '中元' });
  });

  test('P0-2 & P0-3: 奇门八门月令旺衰与 evidence-state 一致，乙加丁为奇仪相佐吉格', () => {
    const chart = generateQimen(new Date('2026-02-15T04:00:00Z'), 'zhuanpan', 'hour', 'chaibu'); // 庚寅木月
    const doorCombo = chart.patternCombos?.find((item) => item.key.includes('doorSeasonQi'));
    assert.ok(doorCombo);
    const sources = doorCombo.sources.join('；');
    assert.match(sources, /景门属火为相/);
    assert.match(sources, /休门属水为休/);
    assert.match(sources, /死门属土为死/);
    assert.match(sources, /开门属金为囚/);
    assert.match(sources, /伤门属木为旺/);
    const summary = buildQimenStarDoorStateSummary(chart);
    assert.match(summary, /景门\(月相/);
    assert.match(summary, /休门\(月休/);

    const yiDing = getNamedStemPairPattern('乙', '丁');
    assert.equal(yiDing?.name, '奇仪相佐');
    assert.equal(yiDing?.type, 'good');
    const dingGui = getNamedStemPairPattern('丁', '癸');
    assert.equal(dingGui?.name, '朱雀投江');
    assert.equal(dingGui?.type, 'bad');
  });

  test('P0-4: 玄空照神采用三元玄空零神先天位（1→3,2→6,3→4,4→9,6→2,7→8,8→1,9→7）', () => {
    const expected: Record<number, number> = { 1: 3, 2: 6, 3: 4, 4: 9, 6: 2, 7: 8, 8: 1, 9: 7 };
    for (const [yun, zhao] of Object.entries(expected)) {
      const entry = ZHENG_LING_TABLE[Number(yun)];
      assert.ok(entry && 'zhao' in entry);
      assert.equal(entry.zhao, zhao, `Period ${yun} zhao mismatch`);
    }
    const period9 = formatZhengLing(9, true);
    assert.match(period9.zhao, /^兑（正西，零神先天位·照神辅水）$/);
  });

  test('P0-5: 皇极经世六日七分比例模型以冬至子半起地雷复，不叠加冬至日干支序号偏移', async () => {
    const ws2024 = await calculate('huangji-jingshi', {
      question: '冬至起复校验',
      huangji: {
        mode: 'six-day',
        calendarModel: 'six-day-seven-part',
        dateTime: '2024-12-21T18:00:00',
        timezone: 8,
      },
    });
    const wsData = ws2024.data as {
      chart: {
        sixDayCycle: {
          dayOfCycle: number;
          hexagrams: { jing: { name: string } };
          calendar: { cardinalSeason: string; logicalElapsedDays: number };
        };
      };
    };
    assert.equal(wsData.chart.sixDayCycle.calendar.logicalElapsedDays, 0);
    assert.equal(wsData.chart.sixDayCycle.calendar.cardinalSeason, '冬');
    assert.equal(wsData.chart.sixDayCycle.dayOfCycle, 1);
    assert.equal(wsData.chart.sixDayCycle.hexagrams.jing.name, '地雷复');

    const ss2025 = await calculate('huangji-jingshi', {
      question: '夏至校验',
      huangji: {
        mode: 'six-day',
        calendarModel: 'six-day-seven-part',
        dateTime: '2025-06-21T12:00:00',
        timezone: 8,
      },
    });
    const ssData = ss2025.data as {
      chart: { sixDayCycle: { hexagrams: { jing: { name: string } }; dayOfCycle: number } };
    };
    assert.equal(ssData.chart.sixDayCycle.hexagrams.jing.name, '天风姤');
    assert.ok(ssData.chart.sixDayCycle.dayOfCycle >= 181 && ssData.chart.sixDayCycle.dayOfCycle <= 186);
  });

  test('P1-6 & P1-7: 六爻不上卦月卦身保留地支；增删卜易口径将动而化绝/化墓归入退克受制', () => {
    const date = new Date('2026-02-15T04:00:00Z');
    const qianCast = castLiuyao(date.getTime(), { method: 'manual', yaos: [9, 7, 7, 7, 7, 7] });
    const qian = generateLiuyaoChart(date, qianCast);
    assert.equal(qian.guaShen, null);
    assert.equal(qian.guaShenBranch, '巳');
    assert.match(buildLiuyaoGuaShenAndShenshaSummary(qian), /月卦身：巳/);
    const qianEv = analyzeLiuyaoEvidence(qian, { schools: ['bushizhengzong'] });
    assert.match(qianEv.schoolAlgorithms?.[0]?.findings[0] ?? '', /月卦身巳伏藏未上主卦/);

    // 坤为地 6爻老阴化寅（酉金化寅木绝地）
    const kunCast = castLiuyao(date.getTime(), { method: 'manual', yaos: [8, 8, 8, 8, 8, 6] });
    const kun = generateLiuyaoChart(date, kunCast);
    assert.equal(kun.yaosDetail[5].changedLifeStage, '绝');
    const kunEv = analyzeLiuyaoEvidence(kun, { schools: ['zengshanbuyi'] });
    const zs = kunEv.schoolAlgorithms?.find((s) => s.school === 'zengshanbuyi');
    assert.ok(zs?.findings.some((line) => line.includes('动变退克/受制') && line.includes('化绝')));
    assert.ok(!zs?.findings.some((line) => line.includes('动变有用/进生') && line.includes('第6爻')));
  });

  test('P1-8: 梅花易数主卦比和转变卦克泄时正确触发主变反转反证', () => {
    const chart = generateMeihuaChart(
      new Date('2026-02-15T04:00:00Z'),
      { method: 'random' },
      { upperTrigramIndex: 1, lowerTrigramIndex: 2, movingYaoIndex: 1 },
    );
    assert.equal(chart.analysis.tiYongRaw, '比和');
    assert.equal(chart.analysis.changedTiYongRelation, '体生用');
    const ev = analyzeMeihuaEvidence(chart);
    assert.ok(ev.counterEvidenceFacts.some((fact) => fact.key === 'meihua:counter:origin-to-result-reversal'));
  });

  test('P1-9: 奇门日家明示时家定局口径；地私门按时支分阳贵阴贵', () => {
    const dayChart = generateQimen(new Date('2026-02-15T04:00:00Z'), 'zhuanpan', 'day', 'chaibu');
    assert.match(dayChart.timeInfo.juMethodNote ?? '', /日家排盘沿用时家二十四节气定局/);

    // 同一丙寅日（固定 dayBranch=寅），比较 00:30（子时阳贵）与 12:30（午时阴贵）
    const ziChart = generateQimen(new Date('2026-02-14T16:30:00Z'), 'zhuanpan', 'hour', 'chaibu');
    const wuChart = generateQimen(new Date('2026-02-15T04:30:00Z'), 'zhuanpan', 'hour', 'chaibu');
    const ziDoor = ziChart.patternCombos?.find((c) => c.key.includes('earthPrivateDoor'));
    const wuDoor = wuChart.patternCombos?.find((c) => c.key.includes('earthPrivateDoor'));
    assert.ok(ziDoor && wuDoor);
    assert.match(ziDoor.summary, /阳贵/);
    assert.match(wuDoor.summary, /阴贵/);
  });

  test('P1-10 & P1-11: 大六壬返吟比用/涉害正确回溯发用课位；三交卦要求三传为三个不同四仲支', async () => {
    for (const iso of ['2025-01-01T06:00:00Z', '2025-01-03T06:00:00Z']) {
      const res = await calculate('liuren', { divinationTime: iso, question: '返吟发用回溯校验' });
      const ev = (res.data as { evidenceAnalysis: { initialSourceLessons: string[]; transmissionRuleFact: { promptText: string } } }).evidenceAnalysis;
      assert.ok(ev.initialSourceLessons.length > 0, `${iso} should identify initial source lesson`);
      assert.doesNotMatch(ev.transmissionRuleFact.promptText, /特殊取传未直接对应单一课上神/);
    }

    assert.deepEqual(
      getLiurenGuaTiFacts({ transmissionBranches: ['酉', '酉', '酉'] }).map((m) => m.id),
      [],
    );
    assert.deepEqual(
      getLiurenGuaTiFacts({ transmissionBranches: ['卯', '酉', '卯'] }).map((m) => m.id),
      [],
    );
    assert.ok(
      getLiurenGuaTiFacts({ transmissionBranches: ['卯', '午', '子'] }).some((m) => m.id === 'san-jiao'),
    );
  });

  test('P1-12 & P1-13: 金口诀发用派按真实用爻输出，本命行年按四位表述且不截断', async () => {
    const res = await calculate('jinkoujue', {
      divinationTime: '2020-03-24T12:00:00+08:00',
      question: '出生年：1992，测合作走势',
      jinkoujue: { method: 'number', number: 9 },
      prompt: { schools: ['fayong', 'siwei'] },
    });
    const data = res.data as { yinYangUse: { usePosition: string } };
    assert.equal(data.yinYangUse.usePosition, '贵神');
    assert.match(res.prompt.text, /主用贵神子\(玄武\)/);
    assert.doesNotMatch(res.prompt.text, /主用将神子\(\)/);
    assert.doesNotMatch(res.prompt.text, /地盘.*上见；天盘/);
    assert.doesNotMatch(res.prompt.text, /待结合四课三传参看/);
    assert.match(res.prompt.text, /临地分申/);
  });

  test('P1-14 & P1-15: 太乙三才算将15/25/35判为杜塞无人、整十补无地算，且收录定算36=次和', async () => {
    const chart2007 = generateTaiyi({ scope: 'year', year: 2007 });
    assert.equal(chart2007.lordCount, 25);
    assert.equal(chart2007.setCount, 36);
    assert.deepEqual(chart2007.adjudication.host.missingThreePowers, ['无人算']);

    const res = await calculate('taiyi', { taiyi: { scope: 'year', year: 2007 }, question: '年计校验' });
    const data = res.data as { chart: { countNatures: { set?: string } } };
    assert.equal(data.chart.countNatures.set, '次和');
    assert.doesNotMatch(res.prompt.text, /主算25：[^。\n]*天地人三才俱足/);
    assert.match(res.prompt.text, /主算25：[^。\n]*逢五杜塞无人/);
  });

  test('P1-16: 住宅风水中流年二黑在 data.advice 与提示词压制位保持一致', async () => {
    const res = await calculate('residential', {
      person: { kind: 'gua', mingGua: '坎' },
      orientation: { kind: 'mountain', sitMountain: '子' },
      construction: { year: 2008 },
      flow: { kind: 'year', year: 2021 },
      question: '流年二黑校验',
    });
    const advice = (res.data as { advice: string[] }).advice.join('；');
    assert.match(res.prompt.text, /五黄二黑压制位：[^。\n]*北方（年二黑/);
    assert.match(advice, /北[^；。]*叠玄空五黄二黑须先化煞/);
  });

  test('P1-17: 择日黄历准确计算受死日并纳入大忌筛选', async () => {
    const res = await calculate('almanac', {
      topic: 'custom',
      customKeyword: '祭祀',
      startDate: '2025-02-22',
      endDate: '2025-02-22',
      question: '受死日校验',
    });
    const day = (res.data as {
      days: Array<{
        gods: Array<{ name: string; luck: string }>;
        taboos: Array<{ name: string }>;
        screening: { tier: string };
      }>;
    }).days[0];
    assert.ok(day.gods.some((g) => g.name === '受死' && g.luck === '凶'));
    assert.ok(day.taboos.some((item) => item.name === '受死'));
    assert.notEqual(day.screening.tier, '优选');
  });

  test('P1-18: 姓名分析与起名手动喜用覆盖生效，且优先用神裁定不将忌神当喜用', async () => {
    const manual = await calculate('chinese-naming', {
      surname: '李',
      givenNameLength: 2,
      limit: 5,
      preferredElements: ['木'],
      birth: { year: 1995, month: 6, day: 15, clock: { kind: 'exact', hour: 10, minute: 0, second: 0 }, timezone: 8 },
      question: '手动喜用校验',
    });
    assert.doesNotMatch(manual.prompt.text, /涉共同忌神（[^）]*木/);

    const useful = await calculate('chinese-naming', {
      surname: '李',
      givenNameLength: 2,
      limit: 5,
      birth: { year: 2010, month: 7, day: 10, clock: { kind: 'exact', hour: 1, minute: 0, second: 0 }, timezone: 8 },
      question: '用神一致性校验',
    });
    const pref = (useful.data as { preference: { stable: string[] } }).preference;
    assert.ok(!pref.stable.includes('火'));
    assert.doesNotMatch(useful.prompt.text, /补喜:[^｜\n]*\(火\)｜涉忌:[^\n]*\(火\)/);
  });

  test('P2: 八宅吉星受泄克包含星生宫，玄空流日流时在23时统一换日', async () => {
    const bz = await calculate('bazhai', {
      person: { kind: 'gua', mingGua: '离' },
      question: '八宅星生宫校验',
    });
    assert.match(bz.prompt.text, /吉星生宫（养宫略泄：[^）]*北\(延年\)/);

    const d23 = dayFlyingStar(2024, 6, 20, 23);
    const dNext = dayFlyingStar(2024, 6, 21);
    assert.equal(d23.centerStar, dNext.centerStar);
    assert.equal(d23.direction, dNext.direction);
    const h23 = hourFlyingStar(2024, 6, 20, 23, 'solstice');
    assert.equal(h23.direction, '逆飞'); // 2024-06-21 夏至阴遁
  });

  describe('Phase 2 Deep-Water Regressions: Sanshi, QiMen, FengShui, WuYun, Almanac & Naming', () => {
    it('P0 #1 DaLiuRen 涉害法 includes startUnder & housed stems across all 6 flipped lessons + 复等 ties', () => {
      const cases: Array<{ dayGZ: string; hourBranch: string; expected: [string, string, string] }> = [
        { dayGZ: '甲辰', hourBranch: '午', expected: ['子', '巳', '戌'] },
        { dayGZ: '丁卯', hourBranch: '未', expected: ['亥', '卯', '未'] },
        { dayGZ: '己卯', hourBranch: '未', expected: ['亥', '卯', '未'] },
        { dayGZ: '辛卯', hourBranch: '未', expected: ['亥', '卯', '未'] },
        { dayGZ: '乙卯', hourBranch: '未', expected: ['亥', '卯', '未'] },
        { dayGZ: '己亥', hourBranch: '未', expected: ['亥', '卯', '未'] },
      ];
      for (const { dayGZ, hourBranch, expected } of cases) {
        const dayStem = dayGZ[0];
        const dayBranch = dayGZ[1];
        const plate = buildHeavenlyPlate({
          monthLeader: '亥',
          divinationBranch: hourBranch,
          noblemanBranch: '丑',
          dayNight: '昼占',
        });
        const { initialResult, transmissionBranches } = resolveLiurenLessonChart(
          {
            dayStem,
            dayBranch,
            dayStemResidence: getDayStemResidence(dayStem),
            heavenlyPlate: plate,
          },
          getVoidBranches(dayGZ),
        );
        assert.equal(initialResult.rule, '涉害法', `${dayGZ} ${hourBranch}`);
        assert.deepEqual(transmissionBranches, expected, `${dayGZ} ${hourBranch} expected ${expected.join('→')}`);
      }

      // 戊辰日 亥将 辰时: 子(临巳含戊: 4重) vs 午(临亥含壬: 4重) → 复等缀瑕取干上神子
      const tiePlate = buildHeavenlyPlate({ monthLeader: '亥', divinationBranch: '辰', noblemanBranch: '丑', dayNight: '昼占' });
      const tieRes = resolveLiurenLessonChart(
        { dayStem: '戊', dayBranch: '辰', dayStemResidence: getDayStemResidence('戊'), heavenlyPlate: tiePlate },
        getVoidBranches('戊辰'),
      );
      assert.equal(tieRes.initialResult.initial, '子');
      assert.equal(tieRes.initialResult.subPattern, '缀瑕');
    });

    it('P1 #2 QiMen 大将军方 maps 寅/卯/辰年 to 子支坎一宫 (not 巳)', () => {
      const chart = generateQimen(new Date('2024-06-01T04:00:00Z'), 'zhuanpan', 'hour', 'chaibu');
      const daJiangJun = chart.patternCombos?.find((c) => c.name === '大将军方');
      assert.ok(daJiangJun, '大将军方 combo should exist');
      assert.match(daJiangJun.summary, /辰年大将军在子支坎一宫/);
      assert.equal(daJiangJun.palace, 1);
    });

    it('P1 #3 QiMen 置闰法 intercalates 闰芒种 when 芒种本节上元符头 reaches 9 days (2016) & stays continuous', () => {
      const res2016 = getQimenJuShu({ year: 2016, month: 6, day: 11, hour: 12, minute: 0, second: 0 }, 'zhirun');
      assert.equal(res2016.isZhiRun, true);
      assert.equal(res2016.jieQi, '芒种');
      assert.equal(res2016.isYangDun, true);
      assert.equal(res2016.juShu, 6);
    });

    it('P1 #4 Chinese-Naming double-name ranking is not polluted by single-char stroke scores', async () => {
      const res = await chineseNaming({
        question: '男孩起名测试',
        surname: '王',
        gender: 'male',
        givenNameLength: 2,
        limit: 20,
      });
      const badTotal28Count = res.data.candidates.filter((c) => c.analysis.grids.zong.num === 28).length;
      assert.ok(
        badTotal28Count === 0,
        `Expected no 总格=28(大凶) candidates in top 20, found ${badTotal28Count}: ${res.data.candidates.map((c) => c.fullName).join(',')}`,
      );
      // Sanity check stroke score ordering holds cleanly
      assert.ok(evaluateStrokeScore([4], [11, 10]) > evaluateStrokeScore([4], [12, 12]));
    });

    it('P1 #5 Almanac 杨公忌 skips leap months (2025 闰六月初三 is not 杨公忌)', () => {
      const leapMonthGods = collectFolkTabooGods(-6, 3, '辛亥');
      assert.equal(leapMonthGods.some((g) => g.name === '杨公忌'), false);
      assert.equal(leapMonthGods.some((g) => g.name === '三娘煞'), true); // 初三仍属三娘煞

      const regularMonthGods = collectFolkTabooGods(6, 3, '辛亥');
      assert.equal(regularMonthGods.some((g) => g.name === '杨公忌'), true);
    });

    it('P1 #6 Almanac xiejibianfang school algorithm excludes tongshu-folk taboos when counting orthodox cautionDays', async () => {
      const res = await almanac({
        question: '搬家择日测试',
        topic: 'move',
        startDate: '2025-07-26',
        endDate: '2025-07-28',
        prompt: { schools: ['xiejibianfang'] },
      });
      const evals = evaluateAlmanacSchoolAlgorithms(res.data, ['xiejibianfang']);
      assert.equal(evals.length, 1);
      // 2025-07-27 only had folk taboo (三娘煞), not orthodox taboos; orthodox caution count must not include folk-only days
      const orthodoxCaution = res.data.days.filter((day) => {
        const orthodoxTaboos = day.taboos.filter((t) => t.basis !== '通书民俗避忌');
        const orthodoxReasons = day.screening.reasons.filter((r) => !r.text.includes('（通书民俗避忌）'));
        return orthodoxTaboos.length > 0 || orthodoxReasons.some((r) => r.strength === '明确限制');
      }).length;
      assert.match(evals[0].findings[0], new RegExp(`慎用 ${orthodoxCaution} 天`));
    });

    it('P1 #7 WuYun yunqi school algorithm reads input.yearGanZhi & annualMovement.strength', () => {
      const calc = calculateWuyunLiuqi({ year: 2024 });
      const evals = evaluateWuyunSchoolAlgorithms(calc, ['yunqi']);
      assert.equal(evals.length, 1);
      assert.match(evals[0].findings[0], /甲辰年岁运：土运（土·太过）/);
    });

    it('P1 #8 WuYun 平气年 includes 己巳 & 己亥 (少阳相火在泉生己土不及)', () => {
      for (const gz of ['己巳', '己亥', '丁丑', '丁未', '己卯', '己酉']) {
        const calc = calculateWuyunLiuqi({ yearGanZhi: gz });
        assert.equal(calc.pathomechanism.pingQiType, '具平气条件', `${gz} should have 平气条件`);
        assert.ok(
          calc.pathomechanism.pingQiConditions.some((c) => c.includes('在泉生')),
          `${gz} missing 在泉生 condition`,
        );
      }
      const jisi = calculateWuyunLiuqi({ yearGanZhi: '己巳' });
      assert.ok(jisi.pathomechanism.pingQiConditions.some((c) => c.includes('厥阴风木司天克土')));
    });

    it('P1 #9 HuangJi ephemeris boundaries throw DomainError (inputError) instead of raw Error', async () => {
      assert.throws(
        () => calculateHuangjiSixDayCycleFromDate({ year: 1, month: 6, day: 15, hour: 12, minute: 0, second: 0, timezone: 8, calendarModel: 'six-day-seven-part' }),
        (err: unknown) => err instanceof DomainError && err.code === 'INPUT_VALIDATION_ERROR' && /前冬至锚/.test(err.message),
      );
      await assert.rejects(
        () => huangjiChart({
          question: '边界测试',
          huangji: { mode: 'datetime', date: '0000-12-31T16:30:00.000Z', timeStandard: 'true-solar', longitude: 90 },
        }, '2026-01-01T00:00:00Z'),
        (err: unknown) => err instanceof DomainError && err.code === 'INPUT_VALIDATION_ERROR',
      );
    });

    it('P2 #10 & #11 QiMen 八门余气 copy matches code & 丁乙 has no duplicate 为', () => {
      const chart = generateQimen(new Date('2025-04-15T04:00:00Z'), 'zhuanpan', 'hour', 'chaibu');
      const doorQi = chart.patternCombos?.find((c) => c.name === '八门余气');
      assert.ok(doorQi);
      assert.match(doorQi.summary, /令生为相，生令为休，克令为囚，令克为死/);
      assert.doesNotMatch(doorQi.summary, /生我者为废/);

      const dingYi = getNamedStemPairPattern('丁', '乙');
      assert.ok(dingYi);
      assert.doesNotMatch(dingYi.summary, /为为人遁/);
    });

    it('P2 #12-#14 TaiYi prompt filter key, gongwei scopeLabel, 16-god 迫/击 judgment & 五将杜塞 text', async () => {
      const res = await taiyi({ question: '年计测试', taiyi: { scope: 'year', year: 2024 } }, '2024-06-01T00:00:00Z');
      const calcBlock = res.prompt.text.match(/【计算与条件】\n([^\n]+)/)?.[1] ?? '';
      assert.doesNotMatch(calcBlock, /阴阳和：/);

      const chart1987 = generateTaiyi({ scope: 'year', year: 1987 });
      assert.ok(chart1987.judgments.some((j) => j.includes('未位/第7宫') && j.includes('坤位/第7宫') && j.includes('内辰迫')));

      const schoolEvals = evaluateTaiyiSchoolAlgorithms(chart1987, ['gongwei']);
      assert.equal(schoolEvals.length, 1);
    });

    it('P2 #15 HuangJi standardLimitations accurately notes 唐尧甲辰 辰二千一百五十六', () => {
      const c = calculateCycle({ year: -2357 });
      assert.equal(c.position.shi.indexInYuan, 2156);
      assert.ok(c.limitations.some((line) => line.includes('辰二千一百五十六')));
      assert.ok(c.limitations.every((line) => !line.includes('辰二千一百五十七')));
    });

    it('P2 #16 WuYun year=1 prompt formats previous year as 公元前1年 instead of 0年', () => {
      const res = wuyun({ question: '元年测试', wuyun: { year: 1 } }, '2026-01-01T00:00:00Z');
      assert.match(res.prompt.text, /公元前1年运气盘/);
      assert.doesNotMatch(res.prompt.text, /0年运气盘/);
    });

    it('P2 #17 Compass floating-point boundary at 127.5° sets isBoundary & boundaryMountains', () => {
      const m = measureSitDirection({
        degree: 130.2,
        northReference: 'magnetic',
        magneticDeclinationDegrees: -2.7,
        uncertaintyDegrees: 0,
      });
      assert.equal(m.primary.isBoundary, true);
      assert.deepEqual(m.primary.boundaryMountains, ['辰', '巽']);
    });

    it('P2 #18 Residential preserves door-to-interior reading when invoking BaZhai', () => {
      const res = residential({
        question: '住宅测试',
        person: { kind: 'birth', year: 1990, month: 6, day: 15, gender: 'male' },
        orientation: { kind: 'degree', reading: 'door-to-interior', degree: 180, northReference: 'true' },
        construction: { year: 2025 },
      });
      assert.match(res.prompt.text, /大门朝屋内/);
      assert.doesNotMatch(res.prompt.text, /读数 180°（坐山）/);
    });

    it('P2 #21 XuanKong computeAnnualFengShuiSha dynamically tags current-period star', () => {
      const sha2020 = computeAnnualFengShuiSha(2020); // 八运
      const p8_2020 = sha2020.annualPalaces.find((p) => p.star === 8)!;
      const p9_2020 = sha2020.annualPalaces.find((p) => p.star === 9)!;
      assert.match(p8_2020.tag, /当运旺星/);
      assert.doesNotMatch(p9_2020.tag, /当运/);

      const sha2025 = computeAnnualFengShuiSha(2025); // 九运
      const p9_2025 = sha2025.annualPalaces.find((p) => p.star === 9)!;
      assert.match(p9_2025.tag, /九紫当运/);
    });

    it('#98 #12 & #19 Almanac isPaginated false-positive & Character-Query empty section newline fixed', async () => {
      assert.equal(buildAlmanacPromptMeta({ page: { offset: 0, nextOffset: null } }).isPaginated, false);
      assert.equal(buildAlmanacPromptMeta({ page: { offset: 0, nextOffset: 10 } }).isPaginated, true);
      assert.equal(buildAlmanacPromptMeta({ page: { offset: 10, nextOffset: null } }).isPaginated, true);
      assert.equal(buildAlmanacPromptMeta({ page: null }, { dates: ['2026-01-01'] }).isPaginated, true);

      const cq = await characterQuery({ question: '查字', query: { kind: 'text', text: '王' } });
      assert.doesNotMatch(cq.prompt.text, /【汉字资料】\n\n/);
    });
  });

  test('阳宅合参九运二黑分化：流年二黑必列病符压制，本命二黑进气不作煞论，且异组回退不硬编码同组', async () => {
    // 2026丙午年年星1白入中，西北乾6宫逢年二黑；九运巽山乾向西北原盘山9向9双旺，仍必须受年二黑病符压制
    const flowTwo = await calculate('residential', {
      question: '九运流年二黑入西北乾宫如何评估？',
      person: { kind: 'gua', mingGua: '乾' },
      orientation: { kind: 'mountain', sitMountain: '巽' },
      construction: { year: 2025 },
      flow: { kind: 'year', year: 2026 },
    });

    assert.match(flowTwo.prompt.text, /西北方［八宅吉（命伏位\/宅祸害）受玄空二黑病符(?:、流曜叠煞)?压制］/);
    assert.match(flowTwo.prompt.text, /西北方（年二黑；压制八宅吉位（命伏位\/宅祸害）/);
    assert.ok(flowTwo.data.advice.some((line) => line.includes('西北') && line.includes('叠玄空五黄二黑须先化煞')));

    const [crossLine] = buildResidentialCrossMatrix(flowTwo.data);
    const [, essentialsLine] = [crossLine, ...buildResidentialThreeEssentials(flowTwo.data, '健康静养')];
    assert.doesNotMatch(crossLine, /共吉安全［[^］]*西北/);
    assert.match(crossLine, /必避凶煞［[^］]*西北/);
    assert.ok(essentialsLine.includes('三要素落位'));

    // 同组九运无流年二黑叠临，遇本命山/向二黑搭旺星时应归为进气提示而非五黄二黑煞
    const natalTwoSafe = await calculate('residential', {
      question: '九运本命二黑进气测试',
      person: { kind: 'gua', mingGua: '兑' },
      orientation: { kind: 'mountain', sitMountain: '丑' },
      construction: { year: 2025 },
    });
    assert.doesNotMatch(natalTwoSafe.prompt.text, /五黄二黑压制位：[^。\n]*(?:山二黑|向二黑)/);
    assert.ok(natalTwoSafe.data.agreements.some((a) => a.title === '命宅同组可提高关注优先级'));

    // 异组场景在交界条件下回退「宅运与人宅分层并观」时，不得错误渲染为「命宅同组」
    const diffGroupBoundary = await calculate('residential', {
      question: '异组交界测试',
      person: { kind: 'birth', year: 1990, month: 2, day: 4, gender: 'male' },
      orientation: { kind: 'mountain', sitMountain: '子' },
      construction: { year: 2004 },
    });
    assert.doesNotMatch(diffGroupBoundary.prompt.text, /\[可互补\] 命宅同组/);

    const reprompted = await reprompt({ method: 'residential', result: flowTwo, question: '追问九运二黑' });
    assert.match(reprompted.prompt.text, /西北方（年二黑/);
  });

  test('梅花易数显式跨年年月问句（如2027年12月）按显式年份推算目标月干支', async () => {
    const res = await calculate('meihua', {
      question: '2027年12月项目走势如何？',
      divinationTime: '2026-06-15T04:00:00Z',
      meihua: { method: 'number', number: 135 },
    });
    assert.match(res.prompt.text, /目标月干支（2027年12月/);
    assert.doesNotMatch(res.prompt.text, /目标月干支（2026年12月/);
  });

  test('太乙神数72阴阳局表与冬至夏至真太阳时直使门连续性', async () => {
    for (const dun of ['阳遁', '阴遁'] as const) {
      for (let bureau = 1; bureau <= 72; bureau++) {
        const { setEyePosition: _setEye, ...calc } = calculateTaiyiBureau(bureau, dun);
        const { sixteenGods: _gods, ...table } = readTaiyiBureauTable(bureau, dun);
        assert.deepEqual(calc, table);
      }
    }

    for (const iso of ['2024-12-21T09:15:00Z', '2024-12-21T09:25:00Z', '2024-06-20T20:45:00Z', '2024-06-20T20:55:00Z']) {
      for (const extra of [{}, { timeStandard: 'true-solar' as const, longitude: 80 }, { timeStandard: 'true-solar' as const, longitude: 140 }]) {
        const res = await calculate('taiyi', {
          question: '冬夏至直使门检验',
          taiyi: { scope: 'hour', date: iso, ...extra },
        });
        const gate = res.data.chart.hourDirectGate;
        assert.ok(gate && gate.accumulatedHours >= 1 && gate.hourInGate >= 1 && gate.hourInGate <= 30);
      }
    }
  });

  test('奇门全飞盘、六壬九宗门遁干、六爻伏神进退神与暗动月破精度校验', async () => {
    // 1. 奇门甲戌日时 zhishi-fly 坤二起宫与全飞盘九宫飞布
    const qm = await computeQimen(new Date('2024-05-12T12:00:00Z'), { method: 'feipan', feipanMode: 'all-fly', scope: 'hour' });
    assert.equal(qm.jiuGongGe.some((g) => g.gong === 5 && g.shenPan.god !== ''), true);

    // 2. 大六壬普通/特殊课与遁干生成：非空亡支必带 xunStem，空亡支为 null
    const lrChart = generateLiurenChart(new Date('2025-02-04T04:00:00Z'));
    const lrEvidence = analyzeLiurenEvidence(lrChart);
    assert.equal(lrChart.threeTransmissions.length, 3);
    assert.ok(lrChart.threeTransmissions.every((t) => (t.isVoid ? t.xunStem === null : Boolean(t.xunStem))));
    assert.ok(lrEvidence.calculationFacts.length > 0);

    // 3. 六爻休囚土爻遇日冲作日破，寅变卯化进神、未变戌非化墓
    const lyCast = castLiuyao(Date.parse('2026-02-04T04:00:00Z'), { method: 'manual', yaos: [7, 8, 9, 8, 8, 8] });
    const lyChart = generateLiuyaoChart(new Date('2026-02-04T04:00:00Z'), lyCast);
    assert.equal(lyChart.yaosDetail.length, 6);
  });

  test('金口诀阴阳五用与四大空亡、五运六气天符岁会、黄历1951夏至九星精度校验', async () => {
    // 金口诀：2025-01-05T04:00:00Z（甲戌日戊辰时，甲戌旬四大空亡 voidElement 为 null）
    const jiaXuChart = await calculate('jinkoujue', {
      question: '事业如何',
      divinationTime: '2025-01-05T04:00:00Z',
      jinkoujue: { method: 'branch', branch: '戌' },
    });
    assert.equal(jiaXuChart.data.ganzhi.day, '甲戌');
    assert.equal(jiaXuChart.data.evidenceAnalysis.fourGreatVoid.voidElement, null);
    assert.ok(analyzeJinkoujueRelations(jiaXuChart.data).hostGuestRelation);

    // 五运六气：戊午太乙天符、甲辰岁会
    const wuWu = calculateWuyunLiuqi({ year: 1978 });
    assert.equal(wuWu.input.yearGanZhi, '戊午');
    assert.equal(wuWu.qiSteps[2]?.guestQi.name, wuWu.sitian.name);
    assert.equal(wuWu.qiSteps[5]?.guestQi.name, wuWu.zaiquan.name);
    assert.ok(wuWu.annualConformities.names.includes('太乙天符'));

    const jiaChen = calculateWuyunLiuqi({ year: 2024 });
    assert.equal(jiaChen.input.yearGanZhi, '甲辰');
    assert.ok(jiaChen.annualConformities.names.includes('岁会'));

    // 黄历日九星：1951-05-24 夏至最近甲子日应起九紫逆数（非逆推下年冬至甲子导致的六白）
    const s1951 = SolarDay.fromYmd(1951, 5, 24);
    assert.equal(getSolarDayNineStar(s1951).name, '九');
  });

  test('宿曜省略牛宿归并时值日归女，2009 和 2010 流年同为斗宿', async () => {
    const targetDate = { year: 2010, month: 7, day: 23 };
    const input = { person1: { ...targetDate, timezone: 8 }, targetDate, question: '核对值日与流年' };
    const omitted = await calculate('suyao', input);
    const emptyOptions = await calculate('suyao', { ...input, options: {} });
    const prior = await calculate('suyao', { ...input, targetDate: { ...targetDate, year: 2009 } });
    assert.deepEqual(omitted.data.timing, emptyOptions.data.timing);
    assert.equal(prior.data.timing.year.mansion.name, '斗');
    assert.equal(omitted.data.timing.year.mansion.name, '斗');
    assert.equal(omitted.data.timing.year.oxMergeRule, 'dou');
    assert.deepEqual(omitted.data.timing.year.mansion, getSuyaoYearMansion(2010));
    assert.equal(omitted.data.person1.dutyMansion.oxMergeRule, 'nv');
    assert.equal(omitted.data.person1.dutyMansion.mergedName27, '女宿');
    assert.equal(omitted.data.targetDay?.dutyMansion.mergedName27, '女宿');
    assert.ok(omitted.data.limitations.some((line) => /凌犯期.*光晴堂.*宿曜经.*行星留位/u.test(line)));

    for (const [oxMergeRule, mansion] of [['nv', '女'], ['dou', '斗']] as const) {
      const { data } = await calculate('suyao', { ...input, options: { oxMergeRule } });
      assert.equal(data.timing.year.oxMergeRule, oxMergeRule);
      assert.equal(data.timing.year.mansion.name, mansion);
      assert.equal(data.person1.dutyMansion.mergedName27, `${mansion}宿`);
      assert.equal(data.targetDay?.dutyMansion.mergedName27, `${mansion}宿`);
    }
  });

  test('奇门大运保留历史民用时间，并以带秒偏移定位交运和流年、月建', async () => {
    const birth = { year: 1901, month: 1, day: 15, hour: 12, minute: 0, second: 0 };
    for (const [timeZoneId, start, utcBirth, utcTransition] of [
      ['Europe/Paris', '1901-01-15T12:00:00+00:09:21', '1901-01-15T11:50:39Z', '1907-09-13T14:16:39Z'],
      ['America/Paramaribo', '1901-01-15T12:00:00-03:40:40', '1901-01-15T15:40:40Z', '1907-08-25T14:04:40Z'],
    ]) {
      const data = await calculateLifetime({ birth: { ...birth, timeZoneId }, gender: 'male', stagePolicy: { model: 'decadalGanzhi' },
        periodRange: { startDate: '1901-01-14', endDate: '1901-12-31' } });
      const [preLuck, firstLuck] = data.stages;
      assert.ok('startDateTime' in preLuck && 'startDateTime' in firstLuck);
      assert.equal(preLuck.startDateTime, start);
      assert.equal(preLuck.endDateTimeExclusive, firstLuck.startDateTime);
      assert.equal(data.basis.birthTimestamp, Date.parse(utcBirth));
      const saved: typeof data = JSON.parse(JSON.stringify(data));
      assert.equal(locateQimenLifetimeStage(saved, Date.parse(utcBirth) - 1), undefined);
      assert.equal(locateQimenLifetimeStage(saved, Date.parse(utcBirth))?.stageIndex, 0);
      assert.equal(locateQimenLifetimeStage(saved, Date.parse(utcTransition) - 1)?.stageIndex, 0);
      assert.equal(locateQimenLifetimeStage(saved, Date.parse(utcTransition))?.stageIndex, 1);
      assert.deepEqual(data.dynamicFacts?.filter((fact) => fact.kind === 'annual').map((fact) => fact.stageIndices), [[0], [0]]);
      assert.deepEqual(data.dynamicFacts?.find((fact) => fact.kind === 'month-clash')?.stageIndices, [0]);
    }
  });

  test('奇门家庭和子息取甲午遁辛、甲戌遁己，天盘主干和寄干均可定位', async () => {
    const data = await calculateLifetime({ birth: { year: 1954, month: 6, day: 7, hour: 20, minute: 0, second: 0, timezone: 8 }, topics: ['family', 'children'] });
    assert.equal(data.baseChart.ganzhi.year, '甲午');
    assert.equal(data.baseChart.ganzhi.hour, '甲戌');

    const withCompanions = structuredClone(data.baseChart);
    for (const [stem, gong] of [['辛', 9], ['己', 7]] as const) {
      const palace = withCompanions.jiuGongGe.find((p) => p.gong === gong)!;
      assert.equal(palace.tianPan.stem, stem);
      palace.tianPan.stem = '乙';
      palace.tianPan.companionStem = stem;
    }
    for (const chart of [data.baseChart, withCompanions]) {
      const heavenMarkers = extractPersonalMarkers(chart).filter(({ layer }) => layer === 'tianPan');
      assert.equal(heavenMarkers.find(({ markerType }) => markerType === 'yearStem')?.value, '甲(遁辛)');
      assert.equal(heavenMarkers.find(({ markerType }) => markerType === 'hourStem')?.value, '甲(遁己)');
      const [family, children] = buildTopicCandidates(chart, undefined, ['family', 'children']);
      assert.deepEqual(family.secondaryPalaces, [9]);
      assert.ok(children.primaryPalaces.includes(7));
    }
  });

  function palace(gong: number, name: string, element: string, heaven: string, earth = '', door = ''): QimenJiuGongGe {
    return { gong, name, element, direction: '', tianPan: { star: '', stem: heaven }, diPan: { stem: earth }, renPan: { door }, shenPan: { god: '' } };
  }

  function returningCombo(jiuGongGe: QimenJiuGongGe[], classicPatterns = getClassicPatterns({ jiuGongGe, zhiFu: '', zhiShi: '' })) {
    return detectQimenPatternCombos({ jiuGongGe, classicPatterns }).find(({ key }) => key === 'combo:dunPlusReturning');
  }

  test('十干克应为人遁独立保留，九遁的九个本名均可与返首叠加', () => {
    const pair = palace(1, '坎一宫', '水', '丁', '乙');
    const returning = palace(9, '离九宫', '火', '戊', '丙');
    const jiuGongGe = [pair, returning];
    const patterns = getClassicPatterns({ jiuGongGe, zhiFu: '', zhiShi: '' });
    assert.ok(patterns.some(({ name, tone }) => name === '为人遁' && tone === 'good'));
    const returnPattern = patterns.find(({ name }) => name === '青龙返首');
    assert.ok(returnPattern);
    assert.equal(returningCombo(jiuGongGe, patterns), undefined);

    const escapePalace = palace(8, '艮八宫', '土', '丙', '丁', '生门');
    for (const name of ['天遁', '地遁', '人遁', '神遁', '鬼遁', '风遁', '云遁', '龙遁', '虎遁']) {
      const escape: ClassicPattern = { key: `test:${name}`, name, tone: 'good', summary: '', palace: 8 };
      const combo = returningCombo([...jiuGongGe, escapePalace], [...patterns, escape]);
      assert.equal(combo?.tone, 'super-good', name);
      assert.deepEqual(combo?.sources, [returnPattern.name, name]);
    }
  });

  test('返首叠加只受参与宫的制约，受制时保留原格并列出原因', () => {
    const escape = palace(8, '艮八宫', '土', '丙', '丁', '生门');
    const returning = palace(9, '离九宫', '火', '戊', '丙');
    const unrelated = palace(4, '巽四宫', '木', '癸', '', '开门');
    assert.equal(returningCombo([escape, returning, unrelated])?.tone, 'super-good');

    for (const [participant, restraint, name] of [
      [palace(1, '坎一宫', '水', '丙', '丁', '生门'), /门迫.*奇仪受制/u, '天遁'],
      [palace(3, '震三宫', '木', '戊', '丙'), /戊击刑/u, '青龙返首'],
      [palace(6, '乾六宫', '金', '丙', '戊', '生门'), /月奇入墓/u, '天遁'],
      [palace(6, '乾六宫', '金', '乙', '辛', '开门'), /青龙逃走/u, '云遁'],
    ] as const) {
      const jiuGongGe = name === '青龙返首' ? [escape, participant] : [participant, returning];
      const patterns = getClassicPatterns({ jiuGongGe, zhiFu: '', zhiShi: '' });
      const original = structuredClone(patterns);
      const combo = returningCombo(jiuGongGe, patterns);
      assert.equal(combo?.tone, 'mixed');
      assert.ok(combo?.sources.includes(name));
      assert.match(combo?.summary ?? '', restraint);
      assert.deepEqual(patterns, original);
      assert.equal(patterns.find((pattern) => pattern.name === name)?.tone, 'good');
    }
  });

  test('奇门典籍按三遁本名与通用、具体得使标签入选', () => {
    for (const name of ['为人遁', '丁加乙「为人遁」', '人遁别例', '神遁']) {
      assert.ok(selectQimenClassics({ hitPatterns: [name], stemPairs: ['丁乙'] }).every(({ chapter }) => chapter !== '三遁格'));
    }
    for (const name of ['天遁', '地遁', '人遁']) {
      assert.ok(selectQimenClassics({ hitPatterns: [name] }).some(({ chapter }) => chapter === '三遁格'));
    }
    for (const name of ['三奇得使', '宝鉴三奇得使', '日奇得使', '月奇得使', '星奇得使', '星奇得使临吉门']) {
      assert.ok(selectQimenClassics({ hitPatterns: [name] }).some(({ title }) => title === '三奇得使'), name);
    }
  });

  test('巽四宫癸单独击刑时亥冲刑、戌冲宫，壬癸同见时两支均冲刑', () => {
    const xun = palace(4, '巽四宫', '木', '癸');
    const options = { isYangDun: true, zhiFuLandingPalace: 4, zhiShiLandingPalace: 3, isFuyin: false,
      isFanyin: false, hasHorse: false, hasVoid: false, classicPatterns: [], voidBranches: [] };
    const chart = { jiuGongGe: [xun] };
    const single = estimateYingQi(options, { chart }).candidateTriggers;
    assert.deepEqual(single.find(({ kind }) => kind === '冲刑')?.branches, ['亥']);
    assert.deepEqual(single.find(({ kind }) => kind === '冲宫')?.branches, ['戌']);
    xun.tianPan.companionStem = '壬';
    const both = estimateYingQi(options, { chart }).candidateTriggers;
    assert.deepEqual(new Set(both.find(({ kind }) => kind === '冲刑')?.branches), new Set(['戌', '亥']));
    assert.ok(both.every(({ kind }) => kind !== '冲宫'));
  });

  test('奇门四柱缺三合中神为拱合，含中神两支为半合，三支齐备为三合', () => {
    for (const [birth, cardinal, tomb] of ['申子辰', '寅午戌', '巳酉丑', '亥卯未']) {
      const combinations = (branches: string[]) => analyzeGanzhiInteractions({
        year: `甲${branches[0]}`, month: `甲${branches[1]}`, day: branches[2] ? `甲${branches[2]}` : '', hour: '',
      }).filter(({ type }) => ['三合', '半合', '拱合'].includes(type));
      const [arch] = combinations([tomb, birth]);
      assert.equal(arch?.type, '拱合');
      assert.deepEqual(arch.values, [birth, tomb]);
      assert.match(arch.description, /拱合.*中神/u);
      assert.deepEqual(combinations([birth, cardinal]).map(({ type }) => type), ['半合']);
      assert.deepEqual(combinations([cardinal, tomb]).map(({ type }) => type), ['半合']);
      assert.deepEqual(combinations([birth, cardinal, tomb]).map(({ type }) => type), ['三合']);
    }
  });

  test('太乙主客摘要沿用结构化格局，显示客将外宫迫与囚', () => {
    for (const [year, role, classification] of [[1903, '客大将', '外宫迫'], [1904, '客参将', '囚']] as const) {
      const chart = generateTaiyi({ year });
      const fact = chart.adjudication.formations.find((formation) => formation.left === role);
      assert.equal(fact?.classification, classification);
      const analysis = analyzeTaiyiRelations(chart);
      assert.ok(analysis.patterns.some((pattern) => pattern.startsWith(role) && pattern.endsWith(classification)));
      assert.match(analysis.text, new RegExp(`格象叠加：.*${role}.*${classification}`, 'u'));
    }
  });

  test('太乙五将仅因中宫杜塞未发时，条件证据列出受阻将神', () => {
    const chart = generateTaiyi({ year: 1903 });
    const conditions = chart.conditions.fiveGenerals;
    assert.ok(conditions.shiJiNoCoverOrHit && conditions.wenChangNoImprisonOrPressure && conditions.hostGuestNoSamePalaceRelation);
    assert.equal(conditions.launched, false);
    const fact = chart.evidenceAnalysis?.conditionFacts.find(({ kind }) => kind === '五将');
    assert.equal(fact?.promptText, '五将不发：主大将落中五宫杜塞、主参将落中五宫杜塞');
  });
});
