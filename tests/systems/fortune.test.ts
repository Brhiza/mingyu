import assert from 'node:assert/strict';
import { test, describe } from 'node:test';
import { calculate, reprompt } from '../../src/core';
import { getFortuneCalendar, getMonthlyWuyunStep } from '../../src/systems/fortune/calendar';
import { scoreZiweiLayerZeroMean } from '../../src/systems/fortune/calibration';
import { buildModernActionGuide } from '../../src/systems/fortune/almanac-modern';
import { buildScenarioVerdicts, buildDayPeriodRhythm, buildSevenDayBarPoints, findBestDaysForScenario } from '../../src/systems/fortune/scenarios';
import { scoreAstrolabe } from '../../src/systems/fortune/scoring/astrolabe';
import { scoreBazi } from '../../src/systems/fortune/scoring/bazi';
import { createScoreState } from '../../src/systems/fortune/scoring/state';
import { scoreZiwei } from '../../src/systems/fortune/scoring/ziwei';
import { scoreSingleCalendarDay, buildMonthlyTimeline, buildDailyHoursTimeline } from '../../src/systems/fortune/timeline';
import { buildFortuneDecisionFlow, computeSevenDayRhythm, type FortuneFlowInput } from '../../src/systems/fortune/reading-flow';
import { packRepromptToken } from '../../src/core/compact';
import { methodExamples } from '../../scripts/method-examples.mjs';
import { getYearSixtyCycle } from '../../src/systems/ganzhi-foundation';
import { inferFortuneScope } from '../../src/router-model/fortune-scope';
import { getMutagensByStem, type HeavenlyStem } from '../../src/systems/ziwei/index';
import { buildFortuneOverview } from '../../src/systems/fortune/scoring/overview';
import { buildFortuneTopicLens } from '../../src/systems/fortune/topic-focus';
import { computeMinglu } from '../../src/systems/minglu/chart-cache';
import { buildSections } from '../../src/systems/minglu/chapter-trimmer';
import { evaluateStrokeScore, nameStructure } from '../../src/systems/naming-foundation';
import { distillPromptForBrief, splitPromptIntoSystemAndUser } from '../../src/prompt/prompt-profile';
import { type CharacterDetail } from '../../src/systems/characters';
import { createHash } from 'node:crypto';
import { createElement } from 'react';
import { loadBrowserStyles, renderBoard } from '../web/render-board';
import { digestInstant } from '../../src/systems/situation-digest/calendar';
import { buildLiurenLifeYearSection } from '../../src/systems/situation-digest/liuren';
import { resolveQimenMatterFocus } from '../../src/systems/situation-digest/qimen';
import { clearAllCachedPackages, deleteCachedPackage, getCachedPackageStats, REMOTE_IMAGE_CACHE_NAME } from '../../src/web/remote-assets';

describe("fortune", () => {
  test('月运评分依据如实显示优慎净贡献和流月刑太岁', async () => {
    const getFactors = async (year: number, month: number) =>
      (await calculate('fortune', { scope: 'monthly', target: { year, month }, question: '月运如何？' })).data.overview.scoreFactors;
    const reported = (await getFactors(2032, 6)).find(({ label }) => label.includes('本月优选日充足'));
    const days = buildMonthlyTimeline(2032, 6).days;
    assert.deepEqual(['优选','慎用'].map(k => days.filter(d => d.rating === k).length), [7, 5]);
    assert.equal(reported?.impact, 0.5); // (7-5-1) × 0.45，标签展示至一位小数
    const state = createScoreState('monthly');
    const { scoreCalendar } = await import('../../src/systems/fortune/scoring/calendar');
    const ordinary = days.find(d => d.rating === '平' || (d.rating !== '优选' && d.rating !== '慎用'))!;
    const amended = days.map(day => day === ordinary ? { ...day, rating: '慎用' as const } : day);
    scoreCalendar({scope:'monthly',calendar:getFortuneCalendar(2032,6,15),monthlyDays:amended} as Parameters<typeof scoreCalendar>[0], state);
    const june = state.factors.find(({ label }) => label === '本月吉凶分布均衡（优选 7 天 · 慎用 6 天）');
    assert.equal(june?.impact, 0);
    assert.equal(june.sentiment, 'neutral');
    const december = (await getFactors(1903, 12)).find(({ label }) => label === '流月气机「刑太岁」');
    assert.equal(december?.impact, 1.4);
    assert.match(december.detail, /刑太岁/);
    assert.doesNotMatch(december.detail, /顺生相合/);
  });

  test('运势模块支持通用日运、月运、年运（不选案例）并输出本地算法概览与提示词', async () => {
    const daily = await calculate('fortune', {
      scope: 'daily',
      target: { year: 2026, month: 11, day: 19 },
      question: '今天适合签约或见客户吗？',
    }) as any;

    assert.equal(daily.data.scope, 'daily');
    assert.equal(daily.data.mode, 'general');
    assert.equal(daily.data.targetLabel, '2026年11月19日');
    assert.equal(daily.data.overview.dimensions.length, 5);
    assert.ok(daily.data.overview.overallScore >= 32 && daily.data.overview.overallScore <= 96);
    assert.equal(daily.data.timeline.hours.length, 13);
    assert.match(daily.prompt.text, /2026年11月19日日运/);
    assert.match(daily.prompt.text, /今天适合签约或见客户吗/);

    const monthly = await calculate('fortune', {
      scope: 'monthly',
      target: { year: 2026, month: 11 },
      question: '这个月工作和财运节奏如何？',
      prompt: { topic: 'career' },
    }) as any;

    assert.equal(monthly.data.scope, 'monthly');
    assert.equal(monthly.data.timeline.days.length, 30);
    assert.ok(monthly.data.timeline.solarTerms.length >= 1);
    assert.match(monthly.prompt.text, /2026年11月月运/);
    assert.match(monthly.prompt.text, /事业工作/);

    const yearly = await calculate('fortune', {
      scope: 'yearly',
      target: { year: 2026 },
      question: '2026 年整体运势与五运六气特征？',
      prompt: { detailMode: 'full' },
    }) as any;

    assert.equal(yearly.data.scope, 'yearly');
    assert.equal(yearly.data.timeline.months.length, 12);
    assert.ok(yearly.data.wuyunSummary);
    assert.match(yearly.prompt.text, /2026年年运/);
    assert.match(yearly.prompt.text, /五运六气/);
  });

  test('年运一月取目标立春年末的公历一月，月运仍用指定公历年', async () => {
    const input = { question: '走势如何？', target: { year: 2026, month: 1 } };
    const { data } = await calculate('fortune', { ...input, scope: 'yearly' });
    assert.equal(data.targetLabel, '2026年');
    assert.deepEqual(data.input.target, input.target);
    assert.equal(data.calendar.day, 15);
    assert.equal(data.calendar.year, 2027);
    assert.equal(data.calendar.ganzhi.year, '丙午');
    assert.equal(data.calendar.nayin.year, '天河水');
    assert.match(data.wuyunSummary ?? '', /^丙午/);
    const monthly = await calculate('fortune', { ...input, scope: 'monthly' });
    assert.equal(monthly.data.calendar.year, 2026);
    assert.equal(monthly.data.calendar.ganzhi.year, '乙巳');
    const lastYear = await calculate('fortune', { ...input, scope: 'yearly', target: { year: 2100, month: 1 } });
    assert.equal(lastYear.data.calendar.year, 2101);
    assert.equal(lastYear.data.calendar.ganzhi.year, '庚申');
  });

  test('紫微同一维度的主分和附加分先相加再做零和转换', () => {
    const calendar = getFortuneCalendar(2026, 6, 15);
    for (const [mutagen, star, targetPalace, dimension, expected] of [
      ['禄', '廉贞', '财帛', 'wealth', 4.68], ['科', '文昌', '迁移', 'decision', 2.88],
    ] as const) {
      const state = createScoreState();
      scoreZiwei({ scope: 'yearly', calendar, ziwei: {
        natalMingPalace: '子', monthlyMutagens: [], dailyMutagens: [], yearlyMutagens: [{ mutagen, star, targetPalace }],
      } }, state);
      assert.ok(Math.abs(state.dimPolar[dimension] - expected) < 1e-10);
      assert.ok(Math.abs(Object.values(state.dimPolar).reduce((sum, delta) => sum + delta, 0)) < 1e-10);
    }
  });

  test('1900 年一月月运使用大寒前的上一年终之气', async () => {
    assert.equal(getMonthlyWuyunStep(1900, Date.parse('1900-01-15T12:00:00+08:00')), '主克客');
    const { data } = await calculate('fortune', { scope: 'monthly', target: { year: 1900, month: 1 }, question: '月运如何？' });
    assert.ok(data.overview.scoreFactors.some(({ category, label }) => category === 'wuyun' && label.includes('主克客')));
  });

  test('运势模块支持选择个人案例，融合八字喜忌、紫微四化与星盘行运输出定制内容', async () => {
    const birth = {
      year: 1990,
      month: 5,
      day: 15,
      clock: { kind: 'exact', hour: 14, minute: 30, second: 0 },
      timezone: 8,
    } as const;

    const personalizedDaily = await calculate('fortune', {
      scope: 'daily',
      target: { year: 2026, month: 11, day: 19 },
      birth,
      gender: 'female',
      caseName: '测试档案甲',
      location: { latitude: 39.9, longitude: 116.4, locationName: '北京' },
      question: '今天工作与财运要注意什么？',
      prompt: { topic: 'wealth', includeClassics: true },
    }) as any;

    assert.equal(personalizedDaily.data.mode, 'personalized');
    assert.equal(personalizedDaily.data.caseName, '测试档案甲');
    assert.ok(personalizedDaily.data.baziSummary);
    assert.ok(personalizedDaily.data.ziweiSummary);
    assert.ok(personalizedDaily.data.astrolabeSummary);
    assert.ok(personalizedDaily.data.overview.scoreFactors.some((f: any) => f.category === 'bazi'));
    assert.match(personalizedDaily.prompt.text, /定制案例「测试档案甲」/);
    assert.match(personalizedDaily.prompt.text, /个人定制盘面事实/);
    assert.match(personalizedDaily.prompt.text, /典籍依据参考/);

    const personalizedYearly = await calculate('fortune', {
      scope: 'yearly',
      target: { year: 2026 },
      birth,
      gender: 'female',
      caseName: '测试档案甲',
      location: { latitude: 39.9, longitude: 116.4 },
      question: '2026 年全年走势如何？',
    }) as any;

    assert.equal(personalizedYearly.data.timeline.months.length, 12);
    for (const month of personalizedYearly.data.timeline.months) {
      assert.ok(month.segments.every((s: any) => Boolean(s.ziweiPalace)));
      const palaces = new Set(month.segments.map((s: any) => s.ziweiPalace));
      assert.equal(month.ziweiPalace, palaces.size === 1 ? month.segments[0].ziweiPalace : undefined);
    }
  });

  test('运势模块对未知时辰案例与早于出生日期的情况做优雅降级，并严格校验日期与追问篡改', async () => {
    const unknownTime = await calculate('fortune', {
      scope: 'monthly',
      target: { year: 2026, month: 11 },
      birth: {
        year: 1992,
        month: 8,
        day: 12,
        clock: { kind: 'unknown' },
        timezone: 8,
      },
      gender: 'male',
      caseName: '未知时辰示例',
      question: '本月整体需要注意什么？',
    }) as any;

    assert.equal(unknownTime.data.mode, 'personalized');
    assert.ok(unknownTime.data.baziSummary.precisionNote);
    assert.equal(unknownTime.data.ziweiSummary, null);
    assert.equal(unknownTime.data.timeline.days.length, 30);

    const beforeBirth = await calculate('fortune', {
      scope: 'yearly',
      target: { year: 1985 },
      birth: {
        year: 1990,
        month: 5,
        day: 15,
        clock: { kind: 'exact', hour: 14, minute: 30, second: 0 },
        timezone: 8,
      },
      gender: 'female',
      question: '早于出生年份的处理',
    }) as any;

    assert.ok(beforeBirth.data.omitted.some((o: any) => o.system === '流运大运对比'));

    await assert.rejects(
      () =>
        calculate('fortune', {
          scope: 'daily',
          target: { year: 2026, month: 2, day: 30 },
          question: '非法日期',
        }),
      /2026年2月没有第 30 日/,
    );

    const follow = await reprompt({
      method: 'fortune',
      result: unknownTime,
      question: '如果重点看感情人际方面呢？',
      prompt: { topic: 'relationship', detailMode: 'full' },
    });
    assert.match(follow.prompt.text, /感情人际/);
    assert.match(follow.prompt.text, /如果重点看感情人际方面呢/);

    const unknownTimeCareer = await calculate('fortune', {
      scope: 'monthly',
      target: { year: 2026, month: 11 },
      birth: {
        year: 1992,
        month: 8,
        day: 12,
        clock: { kind: 'unknown' },
        timezone: 8,
      },
      gender: 'male',
      caseName: '未知时辰示例',
      question: '切换关注主题不应该改变本地评分概览',
      prompt: { topic: 'career', detailMode: 'full' },
    }) as any;
    assert.deepEqual(unknownTimeCareer.data.overview, unknownTime.data.overview);

    const tampered = structuredClone(unknownTime);
    tampered.data.overview.overallScore = 10;
    await assert.rejects(
      () => reprompt({ method: 'fortune', result: tampered, question: '追问' }),
      /运势结果与保存的输入资料不一致/,
    );
  });

  test('月运与年运独立按月度/年度节律评分，不混用单日建除值神，且月历逐日评分与日运一致', async () => {
    const monthly = await calculate('fortune', {
      scope: 'monthly',
      target: { year: 2026, month: 11 },
      question: '查看月运独立评分',
    }) as any;

    assert.equal(typeof monthly.data.timeline.days[0].weekdayIndex, 'number');
    assert.ok(monthly.data.timeline.days[0].weekdayIndex >= 0 && monthly.data.timeline.days[0].weekdayIndex <= 6);
    assert.ok(monthly.data.overview.scoreFactors.some((f: any) => f.label.startsWith('本月')));
    assert.ok(!monthly.data.overview.scoreFactors.some((f: any) => f.label.startsWith('建除十二神')));

    const yearly = await calculate('fortune', {
      scope: 'yearly',
      target: { year: 2026 },
      question: '查看年运独立评分',
    }) as any;

    assert.ok(yearly.data.overview.scoreFactors.some((f: any) => f.label.startsWith('全年')));
    assert.ok(!yearly.data.overview.scoreFactors.some((f: any) => f.label.startsWith('建除十二神')));
    assert.doesNotMatch(yearly.prompt.text, /建除与值神/);
    assert.match(yearly.prompt.text, /全年流月分布/);
  });

  test('同一天不同喜忌命局输出差异化评分与结构化宫位/长生/旬空信号，通用宜忌已转译为现代可操作行动', async () => {
    const [generalRes, woodFavRes, metalFavRes] = (await Promise.all([
      calculate('fortune', {
        scope: 'daily',
        target: { year: 2026, month: 11, day: 19 },
        question: '今天适合怎么安排？',
      }),
      // 1986-03-10 寅月甲木生扶/喜火木
      calculate('fortune', {
        scope: 'daily',
        target: { year: 2026, month: 11, day: 19 },
        birth: { year: 1988, month: 1, day: 20, clock: { kind: 'exact', hour: 9, minute: 0, second: 0 }, timezone: 8 },
        gender: 'male',
        caseName: '案例甲',
        question: '今日运势',
      }),
      // 1995-09-12 酉月身弱或不同喜忌
      calculate('fortune', {
        scope: 'daily',
        target: { year: 2026, month: 11, day: 19 },
        birth: { year: 1995, month: 9, day: 12, clock: { kind: 'exact', hour: 16, minute: 30, second: 0 }, timezone: 8 },
        gender: 'female',
        caseName: '案例乙',
        question: '今日运势',
      }),
    ])) as any[];

    // 通用日运补充了二十八宿吉凶与现代行动转译（不含祭祀/安葬/纳畜等古奥词汇）
    assert.ok(generalRes.data.calendar.twentyEightStarLuck === '吉' || generalRes.data.calendar.twentyEightStarLuck === '凶');
    const joinedSuitable = generalRes.data.overview.actionGuide.suitable.join(' ');
    assert.equal(/祭祀|安葬|破土|纳畜|畋猎/.test(joinedSuitable), false);

    // 个人日运包含十二长生、旬空标记与四柱宫位命中明细，且两份不同案例不会产出完全相同的五维评价
    assert.ok(typeof woodFavRes.data.baziSummary.activeChangSheng === 'string' && woodFavRes.data.baziSummary.activeChangSheng.length > 0);
    assert.equal(typeof woodFavRes.data.baziSummary.isKongWang, 'boolean');
    assert.ok(Array.isArray(woodFavRes.data.baziSummary.pillarHits));
    assert.ok(woodFavRes.data.overview.dimensions.every((d: any) => typeof d.actionTip === 'string' && d.actionTip.length > 0));
    assert.notEqual(woodFavRes.data.overview.headline, metalFavRes.data.overview.headline);
  });

  test('运势页 daily/monthly/yearly 仅取对应单层岁运神煞，不混入 12:00 流时或其他层级', async () => {
    const birth = { year: 1990, month: 5, day: 15, clock: { kind: 'exact' as const, hour: 14, minute: 30, second: 0 }, timezone: 8 };
    const target = { year: 2026, month: 11, day: 19 };
    const [daily, monthly, yearly] = (await Promise.all([
      calculate('fortune', { scope: 'daily', target, birth, gender: 'female', question: '日运' }),
      calculate('fortune', { scope: 'monthly', target, birth, gender: 'female', question: '月运' }),
      calculate('fortune', { scope: 'yearly', target, birth, gender: 'female', question: '年运' }),
    ])) as any[];

    const anchor = '2026-11-19T12:00:00+08:00';
    const baziDirect = await calculate('bazi', { birth, gender: 'female', referenceTime: anchor, question: '核对' });
    const layers = baziDirect.data.located!.shensha.layers;
    const namesOf = (id: string) => [...new Set((layers.find((l) => l.id === id)?.entries ?? []).map((e) => e.name))];

    assert.deepEqual(daily.data.baziSummary.shenshaHits, namesOf('day'));
    assert.deepEqual(monthly.data.baziSummary.shenshaHits, namesOf('month'));
    assert.deepEqual(yearly.data.baziSummary.shenshaHits, namesOf('year'));
  });

  test('运势岁运柱位比较与干支公共地基一致：计入辰辰等自刑但不误判非自刑同支', async () => {
    const dragonYearBirth = { year: 1988, month: 5, day: 15, clock: { kind: 'exact' as const, hour: 10, minute: 0, second: 0 }, timezone: 8 };
    const ratYearBirth = { year: 1984, month: 5, day: 15, clock: { kind: 'exact' as const, hour: 10, minute: 0, second: 0 }, timezone: 8 };
    const [chenRes, ziRes] = (await Promise.all([
      calculate('fortune', { scope: 'yearly', target: { year: 2024 }, birth: dragonYearBirth, gender: 'male', question: '流年' }),
      calculate('fortune', { scope: 'yearly', target: { year: 2020 }, birth: ratYearBirth, gender: 'male', question: '流年' }),
    ])) as any[];

    assert.ok(chenRes.data.baziSummary.pillarHits.some((hit: any) => hit.layer === 'year' && hit.kind === 'punish'));
    assert.equal(ziRes.data.baziSummary.pillarHits.some((hit: any) => hit.layer === 'year' && hit.kind === 'punish'), false);
  });

  test('P0 #4: 紫微四化全十二宫保持禄权科非负、忌非正，且四化整层保持零均值', () => {
    const palaces = ['命宫', '兄弟', '夫妻', '子女', '财帛', '疾厄', '迁移', '仆役', '官禄', '田宅', '福德', '父母'] as const;
    let layerDeltaSum = 0;
    for (let i = 0; i < palaces.length; i += 1) {
      const res = scoreZiweiLayerZeroMean({
        mutagens: [
          { mutagen: '禄', star: '廉贞', targetPalace: palaces[i]! },
          { mutagen: '权', star: '破军', targetPalace: palaces[(i + 3) % 12]! },
          { mutagen: '科', star: '武曲', targetPalace: palaces[(i + 6) % 12]! },
          { mutagen: '忌', star: '太阳', targetPalace: palaces[(i + 9) % 12]! },
        ],
      });
      layerDeltaSum += res.delta;
      for (const detail of res.mutagenDetails) {
        if (detail.mutagen === '忌') {
          assert.ok(detail.impact < 0, `${detail.targetPalace} 化忌应严格为负，实际 ${detail.impact}`);
        } else {
          assert.ok(detail.impact > 0, `${detail.targetPalace} 化${detail.mutagen}应严格为正，实际 ${detail.impact}`);
        }
      }
    }
    assert.ok(Math.abs(layerDeltaSum / palaces.length) < 1e-10, `四化十二宫平均偏移应为 0，实际 ${layerDeltaSum / palaces.length}`);
    const coreLu = scoreZiweiLayerZeroMean({ mutagens: [{ mutagen: '禄', star: '廉贞', targetPalace: '财帛' }] }).mutagenDetails[0].impact;
    const secondaryLu = scoreZiweiLayerZeroMean({ mutagens: [{ mutagen: '禄', star: '廉贞', targetPalace: '夫妻' }] }).mutagenDetails[0].impact;
    assert.ok(coreLu > secondaryLu && secondaryLu > 0);
    const coreJi = scoreZiweiLayerZeroMean({ mutagens: [{ mutagen: '忌', star: '太阳', targetPalace: '命宫' }] }).mutagenDetails[0].impact;
    const secondaryJi = scoreZiweiLayerZeroMean({ mutagens: [{ mutagen: '忌', star: '太阳', targetPalace: '田宅' }] }).mutagenDetails[0].impact;
    assert.ok(coreJi < secondaryJi && secondaryJi < 0);
  });

  test('P1 #17: 星盘凶星合相按张力相位扣分并进入慎用建议，吉星合相保持正向', () => {
    const calendar = getFortuneCalendar(2026, 6, 15);
    const maleficState = createScoreState('daily');
    scoreAstrolabe({
      scope: 'daily',
      calendar,
      astrolabe: {
        sunSign: '金牛座', moonSign: '摩羯座', ascSign: '狮子座',
        topAspects: [{ movingName: '土星', aspectLabel: '合相', natalName: '太阳', strength: 90, phase: '入相' }],
      },
    }, maleficState);
    assert.ok(maleficState.totalDelta < 0);
    assert.equal(maleficState.factors.length, 1);
    assert.equal(maleficState.factors[0].sentiment, 'caution');
    assert.ok(maleficState.factors[0].impact < 0);
    assert.match(maleficState.factors[0].detail, /张力相位/);
    assert.ok(maleficState.dimPolar.career < 0);

    const beneficState = createScoreState('daily');
    scoreAstrolabe({
      scope: 'daily',
      calendar,
      astrolabe: {
        sunSign: '金牛座', moonSign: '摩羯座', ascSign: '狮子座',
        topAspects: [{ movingName: '木星', aspectLabel: '合相', natalName: '太阳', strength: 90, phase: '入相' }],
      },
    }, beneficState);
    assert.ok(beneficState.totalDelta > 0);
    assert.equal(beneficState.factors[0].sentiment, 'positive');
    assert.ok(beneficState.factors[0].impact > 0);
    assert.match(beneficState.factors[0].detail, /和谐共振/);

    const marsGuide = buildModernActionGuide({
      scope: 'daily',
      overallScore: 68,
      calendar,
      astrolabe: {
        sunSign: '金牛座', moonSign: '摩羯座', ascSign: '狮子座',
        topAspects: [{ movingName: '火星', aspectLabel: '合相', natalName: '月亮', strength: 95, phase: '入相' }],
      },
      seedKey: 'p1-17-mars-conj',
    });
    assert.equal(marsGuide.suitable.includes('健身出汗攻克硬活'), false);
    assert.ok(marsGuide.caution.includes('急躁顶撞擦枪走火'));
  });

  test('P1 #18: 紫微仆役归一化匹配交友维度与偏好宫位，且不出现命宫宫重复字样', () => {
    const calendar = getFortuneCalendar(2026, 6, 15);
    const state = createScoreState('yearly');
    scoreZiwei({
      scope: 'yearly',
      calendar,
      ziwei: {
        natalMingPalace: '子',
        yearlyPalace: '命宫',
        yearlyMutagens: [
          { mutagen: '禄', star: '廉贞', targetPalace: '仆役' },
          { mutagen: '忌', star: '太阳', targetPalace: '命宫' },
        ],
        monthlyMutagens: [],
        dailyMutagens: [],
      },
    }, state);
    assert.ok(state.dimPolar.relationship > 0, '仆役化禄应映射到 relationship 维度');
    for (const factor of state.factors) {
      assert.equal(factor.label.includes('命宫宫'), false, `不应出现命宫宫：${factor.label}`);
      assert.equal(factor.detail.includes('命宫宫'), false, `不应出现命宫宫：${factor.detail}`);
    }
    for (const kw of state.keywords) {
      assert.equal(kw.includes('命宫宫'), false, `关键词不应出现命宫宫：${kw}`);
    }
    assert.ok(state.factors.some((f) => f.label.includes('「命宫」')));

    const verdicts = buildScenarioVerdicts({
      scope: 'yearly',
      calendar,
      overview: {
        overallScore: 72,
        dimensions: [
          { id: 'career', label: '工作推进', score: 70, trend: '平', summary: '稳步推进' },
          { id: 'wealth', label: '钱财消费', score: 70, trend: '平', summary: '稳步推进' },
          { id: 'relationship', label: '感情社交', score: 70, trend: '平', summary: '稳步推进' },
          { id: 'decision', label: '签约决策', score: 70, trend: '平', summary: '稳步推进' },
          { id: 'health', label: '身心出行', score: 70, trend: '平', summary: '稳步推进' },
        ],
        actionGuide: { suitable: [], caution: [] },
      },
      timeline: {
        months: [
          { monthIndex: 1, jieName: '立春', startDate: '2026-02-04', endDate: '2026-03-04', monthGanZhi: '庚寅', ziweiPalace: '疾厄', score: 70, trend: '平', note: '' },
          { monthIndex: 2, jieName: '惊蛰', startDate: '2026-03-05', endDate: '2026-04-04', monthGanZhi: '辛卯', ziweiPalace: '仆役', score: 70, trend: '平', note: '' },
        ].map(m => ({ ...m, segments: [m] })),
      },
    });
    const rel = verdicts.find((v) => v.key === 'relationship')!;
    assert.match(rel.bestTiming?.label ?? '', /3月/, '仆役宫应匹配交友偏好并加分胜出');
  });

  test('P1 #19: 八字六冲按被冲本命支喜忌判定、流支喜平忌严格单调，且宏观因子极性与数值一致', () => {
    const calendar = getFortuneCalendar(2026, 6, 15);
    // 固定本命日支为午(火)、流日为丙子(子水冲午火)，对比流支水为喜/平/忌时的总分严格单调
    const runClash = (favorableWuxing: string[], unfavorableWuxing: string[]) => {
      const state = createScoreState('daily');
      scoreBazi({
        scope: 'daily',
        calendar,
        bazi: {
          dayMaster: '戊', dayMasterElement: '土', strengthStatus: '中和', pattern: '正格', useful: '水',
          favorableWuxing, unfavorableWuxing,
          natalPillars: { year: '庚辰', month: '己卯', day: '戊午', hour: '甲寅' },
          dayunGanZhi: '癸未', flowYearGanZhi: '丙午', flowMonthGanZhi: '甲午', flowDayGanZhi: '庚子',
          flowTenGods: { year: '偏印', month: '七杀', day: '食神' },
          pillarHits: [{ layer: 'day', pillarLabel: '日柱', kind: 'clash', detail: '流日庚子六冲日柱戊午' }],
          interactions: [], shenshaHits: [],
        },
      }, state);
      return state;
    };
    // 保持本命午火为平（不入喜忌），仅改变流支水在喜/平/忌之间的身份
    const favFlow = runClash(['水'], ['木']);
    const neutralFlow = runClash(['金'], ['木']);
    const unfavFlow = runClash(['金'], ['水']);
    assert.ok(favFlow.totalDelta > neutralFlow.totalDelta && neutralFlow.totalDelta > unfavFlow.totalDelta,
      `流支冲日柱应严格单调 fav(${favFlow.totalDelta.toFixed(2)}) > neutral(${neutralFlow.totalDelta.toFixed(2)}) > unfav(${unfavFlow.totalDelta.toFixed(2)})`);

    // 流支固定为平（不入喜忌），对比冲本命忌神(午火) vs 冲本命喜用(午火)
    const clashUnfavNatal = runClash(['木'], ['火']);
    const clashFavNatal = runClash(['火'], ['木']);
    const penaltyOf = (st: ReturnType<typeof createScoreState>) => st.factors.find((f) => f.label.includes('六冲'))!.impact;
    assert.ok(penaltyOf(clashUnfavNatal) > penaltyOf(clashFavNatal),
      `冲去本命忌神(${penaltyOf(clashUnfavNatal)})惩罚应轻于冲伤本命喜用(${penaltyOf(clashFavNatal)})`);

    // timeline.ts 单日打分同样保持流支喜>平>忌严格单调（2026-12-09 为壬子日，冲戊午日柱）
    const dayFav = scoreSingleCalendarDay(2026, 12, 9, { dayMaster: '戊', favorableWuxing: ['水'], unfavorableWuxing: ['木'], natalPillars: { day: '戊午' } });
    const dayNeutral = scoreSingleCalendarDay(2026, 12, 9, { dayMaster: '戊', favorableWuxing: ['金'], unfavorableWuxing: ['木'], natalPillars: { day: '戊午' } });
    const dayUnfav = scoreSingleCalendarDay(2026, 12, 9, { dayMaster: '戊', favorableWuxing: ['金'], unfavorableWuxing: ['水'], natalPillars: { day: '戊午' } });
    assert.ok(dayFav.score >= dayNeutral.score && dayNeutral.score >= dayUnfav.score && dayFav.score > dayUnfav.score,
      `单日冲日柱应单调：fav=${dayFav.score}, neutral=${dayNeutral.score}, unfav=${dayUnfav.score}`);

    // 宏观因子：流年为喜(+)、流月与大运为忌(-) 导致 macroEnvelope < 0 时，sentiment 与 detail 必须与负号一致
    const macroState = createScoreState('daily');
    scoreBazi({
      scope: 'daily',
      calendar,
      bazi: {
        dayMaster: '甲', dayMasterElement: '木', strengthStatus: '偏弱', pattern: '正格', useful: '火',
        favorableWuxing: ['火'], unfavorableWuxing: ['水', '金'],
        natalPillars: { year: '甲寅', month: '丙寅', day: '甲寅', hour: '丁卯' },
        dayunGanZhi: '壬子', flowYearGanZhi: '丙午', flowMonthGanZhi: '庚子', flowDayGanZhi: '甲寅',
        flowTenGods: { year: '食神', month: '七杀', day: '比肩' },
        pillarHits: [], interactions: [], shenshaHits: [],
      },
    }, macroState);
    const macroFactor = macroState.factors.find((f) => f.label.includes('底盘气场'));
    assert.ok(macroFactor, '应输出岁运底盘气场因子');
    assert.ok(macroFactor.impact < 0, `流月与大运皆忌时综合底盘应为负，实际 ${macroFactor.impact}`);
    assert.equal(macroFactor.sentiment, 'caution');
    assert.doesNotMatch(macroFactor.detail, /托底有力/);
  });

  test('P2 #24: 月运/年运不泄露「今天/今晚」日运措辞，通用日运值使空亡正常显示', async () => {
    const birth = { year: 1990, month: 5, day: 15, clock: { kind: 'exact' as const, hour: 14, minute: 30, second: 0 }, timezone: 8 };
    for (const scope of ['monthly', 'yearly'] as const) {
      const res = await calculate('fortune', {
        scope,
        target: { year: 2026, month: 6 },
        birth,
        gender: 'female',
        question: '阶段总览',
      });
      const ov = res.data.overview;
      const texts = [
        ov.headline,
        ov.actionGuide.luckyElements.focusTip,
        ...ov.dimensions.flatMap((d) => [d.summary, d.actionTip ?? '']),
        ...ov.scoreFactors.map((f) => f.detail),
      ];
      for (const text of texts) {
        assert.equal(/今天|今日|今晚/.test(text), false, `[${scope}] 不应含日运措辞：${text}`);
      }
    }
    // 在连续 30 天内找一个通用日运值使空亡的日期，验证奇门局象保留「·空亡」
    let checkedVoid = false;
    for (let d = 1; d <= 30; d += 1) {
      const res = await calculate('fortune', { scope: 'daily', target: { year: 2026, month: 11, day: d }, question: '今日' });
      if (res.data.qimenSummary?.zhiShiVoid) {
        assert.match(res.prompt.text, /奇门局象[\s\S]*·空亡/);
        checkedVoid = true;
        break;
      }
    }
    assert.ok(checkedVoid, '30天内应命中至少一次值使空亡并输出·空亡标记');
  });

  test('computeSevenDayRhythm returns 7 consecutive days with valid status & tone', () => {
    const days = computeSevenDayRhythm(2026, 11, 28, {
      dayMaster: '甲',
      favorableWuxing: ['水', '木'],
      unfavorableWuxing: ['金'],
    });

    assert.equal(days.length, 7);
    assert.equal(days[0]?.title, '明天');
    assert.equal(days[0]?.dateKey, '2026-11-29');
    assert.equal(days[6]?.dateKey, '2026-12-05');
    for (const item of days) {
      assert.ok(['good', 'neutral', 'caution'].includes(item.tone));
      assert.ok(['偏顺', '平稳', '宜稳'].includes(item.status));
      assert.ok(item.focus.length > 4);
    }
  });

  test('buildFortuneDecisionFlow groups daily windows and deduplicates headline phrases', () => {
    const sample: FortuneFlowInput = {
      scope: 'daily',
      mode: 'general',
      calendar: {
        year: 2026,
        month: 11,
        day: 28,
        ganzhi: { year: '丙午', month: '己亥', day: '甲辰' },
      },
      overview: {
        overallScore: 81,
        overallTier: '畅达',
        headline: '今日宜收放自如，核心事宜适合上午优先推进。',
        scoreFactors: [
          {
            label: '青龙值日',
            category: 'calendar',
            impact: 6,
            sentiment: 'positive',
            detail: '黄道主事，推动新事项阻力较小。',
          },
          {
            label: '辰戌暗冲',
            category: 'branch',
            impact: -4,
            sentiment: 'caution',
            detail: '晚间沟通容易急躁，涉及合约多核对一次。',
          },
        ],
        dimensions: [
          { id: 'career', label: '事业', score: 86, trend: '旺', summary: '今日宜收放自如，核心事宜适合上午优先推进。' },
          { id: 'wealth', label: '财运', score: 78, trend: '平', summary: '正财稳当，偏财先观望。' },
          { id: 'love', label: '感情', score: 74, trend: '平', summary: '坦诚交流可减少误解。' },
          { id: 'health', label: '身心', score: 66, trend: '谨', summary: '注意用眼与晚间休息节奏。' },
        ],
        actionGuide: {
          suitable: ['签约', '规划', '会友'],
          caution: ['熬夜', '大额冲动消费'],
          luckyElements: {
            wuxing: ['水', '木'],
            colors: ['青蓝', '墨绿'],
            directions: ['正北', '正东'],
            hours: ['巳时', '午时'],
          },
        },
      },
      timeline: {
        hours: [
          { name: '辰时', range: '07:00-09:00', ganzhi: '戊辰', twelveStar: '司命', rating: '平', note: '整理待办' },
          { name: '巳时', range: '09:00-11:00', ganzhi: '己巳', twelveStar: '青龙', rating: '吉', note: '宜对接重点' },
          { name: '午时', range: '11:00-13:00', ganzhi: '庚午', twelveStar: '明堂', rating: '吉', note: '宜决策敲定' },
          { name: '戌时', range: '19:00-21:00', ganzhi: '甲戌', twelveStar: '天刑', rating: '慎', note: '避免争执' },
        ],
      },
    };

    const flow = buildFortuneDecisionFlow(sample, { isCurrentTarget: true });
    assert.equal(flow.actionTitle, '今天先做什么');
    assert.equal(flow.actions.length, 3);
    assert.deepEqual(flow.actions.map((a) => a.badge), ['先', '辅', '查']);
    assert.ok(!flow.actions[0]!.detail.includes('今日宜收放自如，核心事宜适合上午优先推进。'));
    assert.ok(flow.keyWindows.some((w) => w.tone === 'good' && w.label === '巳时–午时' && w.range === '09:00–13:00'));
    assert.ok(flow.keyWindows.some((w) => w.tone === 'caution' && w.label.includes('戌时')));
    assert.equal(flow.rhythmCards.length, 7);
    assert.equal(flow.evidenceGroups.support[0]?.label, '青龙值日');
    assert.equal(flow.evidenceGroups.caution[0]?.label, '辰戌暗冲');
  });

  test('buildFortuneDecisionFlow synthesizes monthly weekly rhythm and yearly seasonal rhythm', () => {
    const monthly = buildFortuneDecisionFlow(
      {
        scope: 'monthly',
        calendar: { year: 2026, month: 11, day: 1, ganzhi: { year: '丙午', month: '己亥', day: '丙子' } },
        overview: {
          overallScore: 76,
          overallTier: '平稳',
          headline: '本月前稳后进。',
          scoreFactors: [],
          dimensions: [
            { id: 'career', label: '事业', score: 80, trend: '旺', summary: '团队协作为主。' },
            { id: 'wealth', label: '财运', score: 70, trend: '平', summary: '预算先行。' },
          ],
          actionGuide: {
            suitable: ['复盘'],
            caution: ['盲目扩张'],
            luckyElements: { wuxing: ['木'], colors: ['青绿'], directions: ['东'] },
          },
        },
        timeline: {
          days: Array.from({ length: 14 }, (_, i) => ({
            date: `2026-11-${String(i + 1).padStart(2, '0')}`,
            day: i + 1,
            weekday: '周一',
            lunarDate: '十月',
            dayGanZhi: '甲子',
            score: i < 7 ? 80 : 62,
            rating: i < 7 ? '优选' : '慎用',
            tag: i < 7 ? '签约' : '休整',
          })),
        },
      },
      { isCurrentTarget: false },
    );

    assert.equal(monthly.actionTitle, '该月先做什么');
    assert.equal(monthly.rhythmTitle, '该月分周节奏');
    assert.equal(monthly.rhythmCards.length, 2);
    assert.equal(monthly.rhythmCards[0]?.tone, 'good');
    assert.equal(monthly.rhythmCards[1]?.tone, 'caution');

    const yearly = buildFortuneDecisionFlow(
      {
        scope: 'yearly',
        calendar: { year: 2026, month: 1, day: 1, ganzhi: { year: '丙午', month: '己丑', day: '甲子' } },
        overview: {
          overallScore: 79,
          overallTier: '畅达',
          headline: '全年先夯实根基。',
          scoreFactors: [],
          dimensions: [{ id: 'career', label: '事业', score: 82, trend: '旺', summary: '主线明朗。' }],
          actionGuide: {
            suitable: ['蓄力'],
            caution: ['急躁'],
            luckyElements: { wuxing: ['水'], colors: ['黑'], directions: ['北'] },
          },
        },
        timeline: {
          months: Array.from({ length: 12 }, (_, idx) => ({
            monthIndex: idx + 1,
            jieName: `节${idx + 1}`,
            startDate: `2026-${String(idx + 1).padStart(2, '0')}-05`,
            endDate: `2026-${String(idx + 1).padStart(2, '0')}-28`,
            monthGanZhi: '甲寅',
            score: idx < 3 ? 82 : 70,
            trend: idx < 3 ? '旺' : '平',
            note: '稳步推进',
          })),
        },
      },
      { isCurrentTarget: true },
    );

    assert.equal(yearly.actionTitle, '今年先做什么');
    assert.equal(yearly.rhythmTitle, '今年四季节奏');
    assert.equal(yearly.rhythmCards.length, 4);
    assert.equal(yearly.rhythmCards[0]?.tone, 'good');
  });

  test('buildDailyWindows prioritizes awake hours (07:00-23:00) over midnight hours', () => {
    const flow = buildFortuneDecisionFlow(
      {
        scope: 'daily',
        mode: 'general',
        calendar: { year: 2026, month: 11, day: 28, ganzhi: { year: '丙午', month: '己亥', day: '甲辰' } },
        overview: {
          overallScore: 78,
          overallTier: '顺遂',
          headline: '今日适合按计划推进。',
          scoreFactors: [],
          dimensions: [
            { id: 'career', label: '事业学业', score: 80, trend: '旺', actionTip: '先推进核心项目', summary: '推进顺畅。' },
            { id: 'health', label: '身心节律', score: 62, trend: '平', actionTip: '注意休息', summary: '注意休息。' },
          ],
          actionGuide: {
            suitable: ['推进重点'],
            caution: ['熬夜'],
            luckyElements: { wuxing: ['木'], colors: ['翠绿'], directions: ['正东'] },
          },
        },
        timeline: {
          hours: [
            { name: '早子时', range: '00:00-01:00', ganzhi: '甲子', twelveStar: '青龙', rating: '吉', note: '青龙黄道' },
            { name: '丑时', range: '01:00-03:00', ganzhi: '乙丑', twelveStar: '明堂', rating: '吉', note: '明堂黄道' },
            { name: '巳时', range: '09:00-11:00', ganzhi: '己巳', twelveStar: '玉堂', rating: '吉', note: '玉堂黄道' },
            { name: '戌时', range: '19:00-21:00', ganzhi: '甲戌', twelveStar: '天刑', rating: '慎', note: '天刑' },
          ],
        },
      },
      { isCurrentTarget: true },
    );

    const goodWin = flow.keyWindows.find((w) => w.tone === 'good');
    assert.ok(goodWin, 'should pick an awake good window');
    assert.equal(goodWin.label, '巳时');
    assert.equal(goodWin.range, '09:00–11:00');
  });

  test('computeSevenDayRhythm uses the exact same day rating model as buildMonthlyTimeline', () => {
    const bazi = {
      dayMaster: '甲',
      dayMasterElement: '木',
      strengthStatus: '身弱',
      pattern: '正印格',
      useful: '水木',
      favorableWuxing: ['水', '木'],
      unfavorableWuxing: ['金'],
      natalPillars: { year: '庚午', month: '戊寅', day: '甲辰', hour: '丙寅' },
      dayunGanZhi: null,
      flowYearGanZhi: '丙午',
      flowMonthGanZhi: '己亥',
      flowDayGanZhi: '甲辰',
      flowTenGods: { year: '食神', month: '正财', day: '比肩' },
      interactions: [],
      shenshaHits: [],
    };
    const sevenDays = computeSevenDayRhythm(2026, 11, 20, bazi);
    const monthly = buildMonthlyTimeline(2026, 11, bazi);
    for (const card of sevenDays) {
      const dayEntry = monthly.days.find((d) => d.date === card.dateKey);
      if (!dayEntry) continue;
      const expectedStatus =
        dayEntry.rating === '优选' ? '偏顺' : dayEntry.rating === '慎用' ? '宜稳' : '平稳';
      assert.equal(card.status, expectedStatus, `rating mismatch on ${card.dateKey}`);
    }
  });

  test('buildScenarioVerdicts builds 5 scenarios with primary pick and rescheduleTip when score < 68', () => {
    const scenarios = buildScenarioVerdicts({
      scope: 'daily',
      calendar: {
        year: 2026,
        month: 11,
        day: 19,
        dayOfficer: '破',
        ganzhi: { year: '丙午', month: '己亥', day: '甲辰' },
      },
      overview: {
        overallScore: 63,
        dimensions: [
          { id: 'career', label: '事业学业', score: 77, trend: '旺', highlight: 'best', actionTip: '推进主线项目', summary: '工作条理清晰；建议推进主线项目。' },
          { id: 'wealth', label: '财富资源', score: 66, trend: '平', summary: '收支平稳。' },
          { id: 'relationship', label: '感情人际', score: 70, trend: '平', summary: '互动平和。' },
          { id: 'decision', label: '签约决策', score: 56, trend: '谨', highlight: 'watch', actionTip: '重要签约先缓一拍', summary: '破日变量多；建议重要签约先缓一拍。' },
          { id: 'health', label: '身心节律', score: 68, trend: '平', summary: '注意睡眠。' },
        ],
        actionGuide: {
          suitable: ['清理整理'],
          caution: ['签重要合同'],
        },
      },
      timeline: {
        hours: [
          { name: '早子时', range: '00:00-01:00', ganzhi: '甲子', twelveStar: '青龙', score: 85, rating: '吉', note: '青龙黄道' },
          { name: '巳时', range: '09:00-11:00', ganzhi: '己巳', twelveStar: '玉堂', score: 80, rating: '吉', note: '玉堂黄道' },
          { name: '未时', range: '13:00-15:00', ganzhi: '辛未', twelveStar: '司命', score: 74, rating: '吉', note: '司命黄道' },
          { name: '戌时', range: '19:00-21:00', ganzhi: '甲戌', twelveStar: '天刑', score: 55, rating: '慎', note: '天刑' },
        ],
      },
    });

    assert.equal(scenarios.length, 5);
    const primaries = scenarios.filter((s) => s.isPrimary);
    assert.equal(primaries.length, 1);
    assert.equal(primaries[0]!.key, 'career');

    for (const sc of scenarios) {
      assert.ok(sc.reason.length > 0);
      assert.ok(sc.doTip.length > 0);
      assert.ok(sc.avoidTip.length > 0);
    }

    const decisionScenario = scenarios.find((s) => s.key === 'decision')!;
    assert.equal(decisionScenario.verdict, '建议缓行');
    assert.ok(decisionScenario.rescheduleTip, 'low score daily scenario should recommend a better future day');
    assert.ok(decisionScenario.rescheduleTip!.score >= 72);
    assert.match(decisionScenario.rescheduleTip!.dateKey, /^\d{4}-\d{2}-\d{2}$/);
  });

  test('buildDayPeriodRhythm and buildSevenDayBarPoints return structured rhythm visualizations', () => {
    const periods = buildDayPeriodRhythm([
      { name: '早子时', range: '00:00-01:00', ganzhi: '甲子', twelveStar: '青龙', score: 90, rating: '吉', note: '半夜' },
      { name: '辰时', range: '07:00-09:00', ganzhi: '戊辰', twelveStar: '司命', score: 72, rating: '平', note: '平稳' },
      { name: '巳时', range: '09:00-11:00', ganzhi: '己巳', twelveStar: '青龙', score: 82, rating: '吉', note: '青龙黄道' },
      { name: '午时', range: '11:00-13:00', ganzhi: '庚午', twelveStar: '明堂', score: 78, rating: '吉', note: '明堂黄道' },
      { name: '申时', range: '15:00-17:00', ganzhi: '壬申', twelveStar: '金匮', score: 68, rating: '平', note: '平稳' },
      { name: '戌时', range: '19:00-21:00', ganzhi: '甲戌', twelveStar: '天刑', score: 54, rating: '慎', note: '天刑' },
    ].map(h => ({...h, shichenRange:h.range, durationSeconds:7200})));

    assert.deepEqual(periods.map((p) => p.label), ['上午', '下午', '晚间']);
    assert.equal(periods[0]!.tone, 'good');
    assert.equal(periods[2]!.tone, 'caution');

    const bars = buildSevenDayBarPoints(2026, 11, 20);
    const monthly = buildMonthlyTimeline(2026, 11);
    assert.equal(bars.length, 7);
    for (const bar of bars) {
      const match = monthly.days.find((d) => d.date === bar.dateKey);
      if (match) {
        assert.equal(bar.score, match.score);
      }
    }
  });
});

describe("fortune compaction", () => {
  const ISO_RE = /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;

  function extractSection(text: string, header: string): string {
    const marker = `${header}\n`;
    const idx = text.indexOf(marker);
    assert.ok(idx >= 0, `缺少区块 ${header}`);
    const rest = text.slice(idx + marker.length);
    const nextIdx = rest.indexOf('\n\n【');
    return (nextIdx >= 0 ? rest.slice(0, nextIdx) : rest).trim();
  }

  const losAngelesBirth = {
    year: 1990, month: 6, day: 15, hour: 14, minute: 30,
    latitude: 34.05, longitude: -118.25, timeZoneId: 'America/Los_Angeles',
  };

  async function assertAstrolabeTargets(question: string, currentTime: string, expected: RegExp[]) {
    const method = 'astrolabe';
    const result = await calculate(method, { birth: losAngelesBirth, question, currentTime });
    const repromptToken = await packRepromptToken(result);
    assert.match(repromptToken, /^mingyu:v2:d1:/);
    for (const replay of [
      result,
      await reprompt({ method, result: JSON.parse(JSON.stringify(result)), question }),
      await reprompt({ repromptToken, question }),
    ]) {
      const block = extractSection(replay.prompt.text, '【小限与年运窗口（压平精要）】');
      const targets = block.split('\n').filter((line) => line.startsWith('推运目标：'));
      assert.equal(targets.length, expected.length, block);
      for (const [index, pattern] of expected.entries()) assert.match(targets[index], pattern);
    }
  }

  test('西洋星盘小限以洛杉矶后天为推运目标，跨过生日', async () => {
    await assertAstrolabeTargets('后天运势', '2026-06-14T19:00:00Z', [/^推运目标：2026-06-16 小限（出生地当地时间）36岁·1宫天秤·年主金星$/]);
  });

  test('西洋星盘小限优先采用明示的时间戳和日期，保留生日两侧的推运目标', async () => {
    const currentTime = '2025-01-15T04:00:00Z';
    await assertAstrolabeTargets('比较2026-06-15T12:00:00-07:00与2026-06-15T19:00:00-07:00，下周三再评估', currentTime, [
      /^推运目标：2026-06-15T12:00:00-07:00（当地2026-06-15T12:00:00\.000） 小限（出生地当地时间）35岁·12宫处女·年主水星$/,
      /^推运目标：2026-06-15T19:00:00-07:00（当地2026-06-15T19:00:00\.000） 小限（出生地当地时间）36岁·1宫天秤·年主金星$/,
    ]);
    await assertAstrolabeTargets('比较2026年6月15日与2026年6月16日，本周三再评估', currentTime, [
      /^推运目标：2026-06-15 小限（出生地当地时间）35岁·12宫处女·年主水星 → 2026-06-15T14:30:00起 36岁·1宫天秤·年主金星$/,
      /^推运目标：2026-06-16 小限（出生地当地时间）36岁·1宫天秤·年主金星$/,
    ]);
  });

  for (const question of [
    '看公历 2026-06-16T19:00:00-07:00 运势，下周三再评估',
    '看公历2026年6月16日运势，下周三再评估',
  ]) {
    test(`西洋星盘小限优先采用公历日期（${question}）`, async () => {
      await assertAstrolabeTargets(question, '2026-06-15T19:00:00Z', [
        question.includes('T19:00') ? /^推运目标：2026-06-16T19:00:00-07:00（当地2026-06-16T19:00:00\.000） 小限（出生地当地时间）36岁·1宫天秤·年主金星$/ : /^推运目标：2026-06-16 小限（出生地当地时间）36岁·1宫天秤·年主金星$/,
      ]);
    });
  }

  test('出生日期从运势问题中剔除，带回顾动词的历史日期保留', () => {
    const refDate = { year: 2026, month: 6, day: 20 };
    const expected = inferFortuneScope('想看今年运势', undefined, refDate);
    for (const question of [
      '1990年5月15日，想看今年运势',
      '公历2010年5月15日出生，看今年运势',
      '1990年5月1日出生，和2010年5月1日，想看今年运势',
      '公历2014年5月15日上午九点出生，想看今年运势',
      '公历2014年5月15日，上午9点出生，想看今年运势',
      '农历五月初五，巳时出生，今年运势',
      '出生日期：5月15日，上午9点出生，想看今年运势',
      '2014-05-15、上午九时十五分生人，想看今年运势',
      '5月15日，十五分出生，想看今年运势',
    ]) {
      assert.deepEqual(inferFortuneScope(question, undefined, refDate), expected, question);
    }
    const history = inferFortuneScope('回顾一下公历2010年5月15日运势', undefined, refDate);
    assert.equal(history.focus, 'explicit-dates');
    assert.deepEqual(history.anchorDate, { year: 2010, month: 5, day: 15 });
  });

  test('逗号后的历史日期用于八字和紫微流日', async () => {
    const question = '回顾一下，公历2010年5月15日运势';
    const currentTime = '2026-06-15T04:00:00Z';
    const scope = inferFortuneScope(question, undefined, { year: 2026, month: 6, day: 15 });
    assert.equal(scope.focus, 'explicit-dates');
    assert.deepEqual(scope.anchorDate, { year: 2010, month: 5, day: 15 });
    assert.deepEqual(scope.years, [2010, 2011]);

    for (const [method, header] of [
      ['bazi', '【岁运动态与格局引动（压平精要）】'],
      ['ziwei', '【运限动态与流年四化（压平精要）】'],
    ] as const) {
      const result = await calculate(method, { ...methodExamples[method], currentTime, question });
      const block = extractSection(result.prompt.text, header);
      assert.match(block, /^流年：2010庚寅.*2011辛卯/m);
      for (const [day, branch] of [[14, '甲子'], [15, '乙丑'], [16, '丙寅']] as const) {
        assert.match(block, new RegExp('2010-05-' + day + ' 00:00(?::00)?[～–]23:00[^）)]*[）)]' + branch));
      }
    }
  });

  test('比较运势时保留查询动词引出的多个日期', () => {
    const refDate = { year: 2026, month: 6, day: 15 };
    const first = { year: 2010, month: 5, day: 15 };
    const second = { year: 2011, month: 6, day: 16 };
    for (const [question, dates] of [
      ['请比较公历2010年5月15日和公历2011年6月16日的运势', [first, second]],
      ['比较2010年5月15日、2011年6月16日和2012年7月17日运势', [first, second, { year: 2012, month: 7, day: 17 }]],
      ['我的公历1990年5月1日出生，请比较公历2010年5月15日和公历2011年6月16日的运势', [first, second]],
      ['请比较公历2020年5月15日和公历2011年6月16日的运势', [{ year: 2020, month: 5, day: 15 }, second]],
    ] as const) {
      const scope = inferFortuneScope(question, undefined, refDate);
      assert.equal(scope.focus, 'explicit-dates', question);
      assert.deepEqual(scope.dates, dates, question);
    }
  });

  test('逗号连接的三个历史日期均用于八字和紫微流日', async () => {
    const currentTime = '2026-06-15T04:00:00Z';
    const refDate = { year: 2026, month: 6, day: 15 };
    for (const [question, month, day] of [
      ['请比较公历2010年5月15日，公历2011年6月16日和公历2012年7月17日的运势', 7, 17],
      ['请比较一下：公历2010年5月15日，公历2011年6月16日和公历2012年9月10日的运势', 9, 10],
      ['请比较公历2010年5月15日, 公历2011年6月16日和公历2012年7月17日的运势', 7, 17],
    ] as const) {
      assert.deepEqual(inferFortuneScope(question, undefined, refDate).dates, [
        { year: 2010, month: 5, day: 15 },
        { year: 2011, month: 6, day: 16 },
        { year: 2012, month, day },
      ], question);

      for (const [method, header] of [
        ['bazi', '【岁运动态与格局引动（压平精要）】'],
        ['ziwei', '【运限动态与流年四化（压平精要）】'],
      ] as const) {
        const result = await calculate(method, { ...methodExamples[method], currentTime, question });
        const block = extractSection(result.prompt.text, header);
        const dayLine = block.slice(block.lastIndexOf('流日')).split('：').slice(1).join('：');
        const dates = [...dayLine.matchAll(/(\d{4})-(\d\d)-(\d\d) 00:00(?::00)?[～–]/g)].map(([,y,m,d]) => [Number(y), Number(m), Number(d)]);
        assert.deepEqual(dates, [[2010, 5, 15], [2011, 6, 16], [2012, month, day]], method + ' ' + question);
      }
    }
  });

  test('逗号连接的日期仍优先排除出生日期', () => {
    const refDate = { year: 2026, month: 6, day: 15 };
    assert.deepEqual(
      inferFortuneScope('1990年5月15日，2010年6月16日运势', undefined, refDate),
      inferFortuneScope('运势', undefined, refDate),
    );
    assert.deepEqual(
      inferFortuneScope('回顾公历2010年5月15日，1990年5月1日出生的人怎么看', undefined, refDate),
      inferFortuneScope('回顾公历2010年5月15日的人怎么看', undefined, refDate),
    );
  });

  test('普通年份与旧日期之间的连词不会引出历史日期查询', () => {
    const refDate = { year: 2026, month: 6, day: 15 };
    assert.deepEqual(
      inferFortuneScope('2025年和2010年5月1日，想看今年运势', undefined, refDate),
      inferFortuneScope('2025年，想看今年运势', undefined, refDate),
    );
  });

  test('无效农历日期不会作为公历流日或流月', () => {
    const refDate = { year: 2026, month: 6, day: 20 };
    for (const question of [
      '看农历2026年5月31日运势',
      '看农历2026-05-31运势',
      '看阴历2026/05/31运势',
      '看农历2026.05.31运势',
    ]) {
      const invalid = inferFortuneScope(question, undefined, refDate);
      assert.deepEqual([invalid.dates, invalid.months, invalid.years, invalid.calendarPeriods?.ranges], [[],[],[],[]]);
      assert.match(invalid.calendarPeriods!.note, /未取用.*核实农历年/);
    }
  });

  test('西洋星盘小限与八字流日使用农历指定日期换算后的公历日期', async () => {
    const currentTime = '2026-06-20T04:00:00Z';
    const baziSection = async (question: string) => {
      const result = await calculate('bazi', { ...methodExamples.bazi, currentTime, question });
      return extractSection(result.prompt.text, '【岁运动态与格局引动（压平精要）】');
    };
    const gregorian = await baziSection('看公历2026年6月29日运势');
    assert.match(gregorian, /北京2026-06-29 00:00:00～23:00:00\)甲戌/);
    for (const question of [
      '看农历2026年5月15日运势',
      '看阴历2026年5月15日运势',
      '看农历2026-05-15运势',
      '看阴历 2026-05-15 运势',
      '看农历2026/05/15运势',
      '看阴历2026.05.15运势',
    ]) {
      assert.equal(await baziSection(question), gregorian, question);
      await assertAstrolabeTargets(question, currentTime, [/^推运目标：2026-06-29 小限（出生地当地时间）36岁·1宫天秤·年主金星$/]);
    }
    const nextYear = await baziSection('看公历2027年6月19日运势');
    assert.match(nextYear, /北京2027-06-19 00:00:00～23:00:00\)己巳/);
    const question = '看明年的农历5月15日运势';
    assert.equal(await baziSection(question), nextYear);
    assert.deepEqual(inferFortuneScope(question, undefined, { year: 2026, month: 6, day: 20 }).anchorDate, {
      year: 2027, month: 6, day: 19,
    });
  });

  test('西洋星盘明确年份给出当地生日换限及两侧年主；只选择行运时不补小限', async () => {
    const birth = { year: 1992, month: 6, day: 15, hour: 10, minute: 30, latitude: 31.23, longitude: 121.47, timezone: 8 };
    const natal = await calculate('astrolabe', {
      birth,
      currentTime: '2026-09-20T04:00:00Z', question: '我2026年事业和感情怎么样？',
    });
    const block = extractSection(natal.prompt.text, '【小限与年运窗口（压平精要）】');
    const lines = block.split('\n');
    assert.ok(lines.length >= 2 && lines.length <= 3, '小限与年运窗口应保持 2–3 行紧凑输出');
    assert.ok(block.length >= 80 && block.length <= 280, `区块长度应紧凑（实际 ${block.length}）`);
    assert.equal(lines[0], '推运目标：2026年 小限（出生地当地时间）33岁·10宫双子·年主水星 → 2026-06-15T10:30:00起 34岁·11宫巨蟹·年主月亮');

    // 生日两侧的整宫年主独立列示，明确单年不混入下一年的 35 岁。
    const h10 = natal.data.houses[9];
    const h11 = natal.data.houses[10];

    assert.ok(lines[0].includes(`33岁·10宫${h10.sign}·年主`), lines[0]);
    assert.ok(lines[0].includes(`起 34岁·11宫${h11.sign}·年主`), lines[0]);
    assert.doesNotMatch(block, /35岁·12宫/);
    assert.match(lines[1], /^33岁年主：水星.*引动10宫/);
    assert.match(lines[2], /^34岁年主：月亮.*引动11宫/);

    // 追问未来五年应自动扩窗至 5 年且不破坏 reprompt 校验
    const fiveYear = await reprompt({
      method: 'astrolabe',
      result: JSON.parse(JSON.stringify(natal)),
      question: '未来五年事业走势如何？',
    });
    const fiveBlock = extractSection(fiveYear.prompt.text, '【小限与年运窗口（压平精要）】');
    const yearHeaders = fiveBlock.split('\n')[0].match(/\b20\d{2}\(/g) ?? [];
    assert.equal(yearHeaders.length, 5, '未来五年提问应输出 5 个目标年份');
    assert.equal(ISO_RE.test(fiveBlock.split('\n')[0]), false);

    // 用户只选行运时须保留行运快照，不应另做年主。
    const withFlow = await calculate('astrolabe', {
      birth,
      question: '今年运势如何？', currentTime: '2026-09-20T04:00:00Z',
      flow: { reference: { kind: 'year', year: 2026 }, techniques: ['transit'] },
    });
    assert.ok(withFlow.data.flow?.transit);
    assert.doesNotMatch(withFlow.prompt.text, /【小限与年运窗口|年主：/u);
    assert.match(withFlow.prompt.text, /行运|过境/u);
    const both = await calculate('astrolabe', {
      birth, question: '2026年运势如何？', currentTime: '2026-09-20T04:00:00Z',
      flow: { reference: { kind: 'year', year: 2026 }, techniques: ['transit', 'profection'] },
    });
    assert.equal(extractSection(both.prompt.text, '【小限与年运窗口（压平精要）】'), block);
    assert.ok(both.data.flow?.transit);
    assert.equal(both.data.flow?.profection?.status, 'calculated');
  });

  test('七政四余原生输出超紧凑 2 行行限与流年小限块，含精准干支与恩用仇难标注', async () => {
    const birth = { year: 1990, month: 5, day: 15, hour: 14, minute: 30, second: 0, latitude: 39.9, longitude: 116.4, timezone: 8 };
    const natal = await calculate('qizheng', {
      birth,
      currentTime: '2026-09-20T04:00:00Z', question: '我2026年到2028年事业财运走势？',
    });
    const block = extractSection(natal.prompt.text, '【行限与流年小限（压平精要）】');
    const [scopeNote, ...lines] = block.split('\n');
    assert.equal(scopeNote, '仅列参考行限与出生后有效问期所涉公历年的年度背景，不作所问月或逐日断语。');
    assert.equal(lines.length, 2, '七政行限压平数据应严格为 2 行');
    assert.ok(block.length >= 90 && block.length <= 260, `区块长度应紧凑（实际 ${block.length}）`);
    assert.equal(ISO_RE.test(block), false, '压平小限块不应包含 ISO 时间戳');
    assert.match(lines[0], /^洞微大限：/);
    assert.match(lines[1], /^流年小限：/);

    // 年度取立春，五月生日尚未到，2026 年为 35 周岁，2027 年为 36 周岁。
    const p0 = natal.data.twelvePalaces[0];
    const p11 = natal.data.twelvePalaces[11];
    assert.ok(lines[1].includes(`2026${getYearSixtyCycle(2026)}(35周岁·小限${p11.signBranch}${p11.palace}·主星`), lines[1]);
    assert.ok(lines[1].includes(`2027${getYearSixtyCycle(2027)}(36周岁·小限${p0.signBranch}${p0.palace}·主星`), lines[1]);
    assert.match(lines[1], /\[(恩|用|仇|难|命主|比)\]/);

    // 带 flow + gender 时，按咨询基准时刻统一行限与流年小限，且支持 reprompt
    const withFlow = await calculate('qizheng', {
      birth,
      gender: 'male',
      flow: { kind: 'year', year: 2026 },
      question: '今年整体运势如何？',
    });
    const atLichun = await reprompt({
      method: 'qizheng',
      result: JSON.parse(JSON.stringify(withFlow)),
      currentTime: new Date(withFlow.data.flowing!.time.timestamp).toISOString(),
      question: '今年整体运势如何？',
    });
    const flowBlock = extractSection(atLichun.prompt.text, '【行限与流年小限（压平精要）】');
    const flowLines = flowBlock.split('\n');
    assert.equal(flowLines.length, 2);
    assert.ok(flowLines[0].includes(`洞微大限：虚岁${(withFlow.data.timeLords!.elapsedAgeYears + 1).toFixed(2)}岁行${withFlow.data.timeLords!.currentMajorLimit.signBranch}宫${withFlow.data.timeLords!.currentMajorLimit.palace}`), flowLines[0]);
    assert.ok(flowLines[0].includes(`流年太岁${withFlow.data.timeLords!.annualBranch}入${withFlow.data.timeLords!.annualPalace.palace}`), flowLines[0]);
    assert.equal(ISO_RE.test(flowBlock), false);

    const postBirthdayCheck = await reprompt({
      method: 'qizheng',
      result: JSON.parse(JSON.stringify(withFlow)),
      currentTime: '2026-09-20T04:00:00Z',
      question: '今年整体运势如何？',
    });
    const postBirthdayBlock = extractSection(postBirthdayCheck.prompt.text, '【行限与流年小限（压平精要）】');
    assert.ok(postBirthdayBlock.includes(`2026${getYearSixtyCycle(2026)}(36周岁·小限${p0.signBranch}${p0.palace}`), postBirthdayBlock);

    const postBirthdayFlow = await calculate('qizheng', {
      birth,
      gender: 'male',
      currentTime: '2026-09-20T04:00:00Z',
      flow: { kind: 'year', year: 2026 },
      question: '今年整体运势如何？',
    });
    const postBlock = extractSection(postBirthdayFlow.prompt.text, '【行限与流年小限（压平精要）】');
    assert.ok(postBlock.includes(`2026${getYearSixtyCycle(2026)}(36周岁·小限${p0.signBranch}${p0.palace}`), postBlock);

    const follow = await reprompt({
      method: 'qizheng',
      result: JSON.parse(JSON.stringify(withFlow)),
      question: '2029年和2030年怎么样？',
    });
    const followBlock = extractSection(follow.prompt.text, '【行限与流年小限（压平精要）】');
    assert.ok(followBlock.includes(`2029${getYearSixtyCycle(2029)}`), followBlock);
    assert.ok(followBlock.includes(`2030${getYearSixtyCycle(2030)}`), followBlock);
  });

  test('八字默认精简模式无损去重瘦身，保留全部核心标题与盘面事实，完整模式不受影响', async () => {
    const input = { ...methodExamples.bazi, question: '我2026年事业运势如何？' };
    const compact = await calculate('bazi', input);
    const compactNoContract = await calculate('bazi', input, { promptGuidance: { enableContract: false } });
    const full = await calculate('bazi', { ...input, prompt: { detailMode: 'full' } });

    // 默认模式应显著短于完整模式（源头去冗余后更紧凑，同时完整模式保留全部审计中间段）
    assert.ok(compact.prompt.text.length < full.prompt.text.length * 0.65, `默认模式(${compact.prompt.text.length})应显著短于完整模式(${full.prompt.text.length})`);
    assert.ok(compactNoContract.prompt.text.length < 4000, `默认八字盘面正文应源头瘦身（不含契约当前 ${compactNoContract.prompt.text.length} 字）`);
    assert.ok(compact.prompt.text.length < 4700, `默认八字提示词含契约应保持紧凑（当前 ${compact.prompt.text.length} 字）`);

    for (const heading of [
      '【命主资料】',
      '【局势要点】',
      '【四柱】',
      '【本命神煞】',
      '【本命结构】',
      '【日主旺衰条件模型】',
      '【格局组合与互制关系】',
      '【调候参考】',
      '【用神裁定与落位】',
      '【十神分布】',
      '【大运】',
      '【岁运动态与格局引动（压平精要）】',
      '【指定时刻岁运】',
      '【岁运神煞】',
    ]) {
      assert.ok(compact.prompt.text.includes(heading), `默认模式缺少标题 ${heading}`);
    }
    for (const auditHeading of ['【通根与月令透干】', '【已迁移路线的格局排序】', '【取用基础取向】', '【调候条件协调】']) {
      assert.equal(compact.prompt.text.includes(auditHeading), false, `默认模式应源头省去冗余中间段：${auditHeading}`);
      assert.equal(full.prompt.text.includes(auditHeading), true, `完整模式应保留审计中间段：${auditHeading}`);
    }

    // 默认模式已去除中段重复的冗长 limitation 套话
    for (const redundant of [
      '不同文献的分日口径可能不同',
      '不可单凭命中推断现实结果',
      '不可直接作为最终用神',
      '不是最终用神',
      '不替换本命年柱',
    ]) {
      assert.equal(compact.prompt.text.includes(redundant), false, `默认模式不应保留重复套话：${redundant}`);
      assert.equal(full.prompt.text.includes(redundant), true, `完整模式应保留明细说明：${redundant}`);
    }

    // 追问重算校验正常
    const follow = await reprompt({
      method: 'bazi',
      result: JSON.parse(JSON.stringify(compact)),
      question: '2027年财运如何？',
    });
    assert.ok(follow.prompt.text.includes('2027丁未'));
  });

  describe('ziwei qimen compact fortune', () => {
    const ziweiBirth = {
      year: 1990,
      month: 5,
      day: 15,
      clock: { kind: 'exact', hour: 14, minute: 30, second: 0 },
      timezone: 8,
    } as const;

    const qimenBirth = {
      year: 1990,
      month: 5,
      day: 15,
      hour: 14,
      minute: 30,
      second: 0,
      timezone: 8,
    } as const;

    function extractSection(text: string, header: string): string {
      const start = text.indexOf(header);
      assert.ok(start >= 0, `缺少区块 ${header}`);
      const rest = text.slice(start);
      const next = rest.indexOf('\n\n【', header.length);
      return next >= 0 ? rest.slice(0, next) : rest;
    }

    test('紫微斗数精确盘原生输出压平大限（含·当前）与流年四化链，且保持紧凑无 ISO 时间戳', async () => {
      const result = await calculate('ziwei', {
        question: '整体事业财运走势如何？',
        birth: ziweiBirth,
        gender: 'male',
        referenceTime: '2026-05-15T04:00:00Z',
      });

      const block = extractSection(result.prompt.text, '【运限动态与流年四化（压平精要）】');
      const lines = block.split('\n');
      assert.equal(lines.length, 3); // 标题 + 大限 + 流年
      assert.match(lines[1], /^大限：/);
      assert.match(lines[2], /^流年：/);

      // 覆盖全部十二步大限，且精确标出 1 处 ·当前
      const decadalItems = lines[1].replace(/^大限：/, '').split('｜');
      assert.equal(decadalItems.length, 12);
      const currentMarks = decadalItems.filter((item) => item.includes('·当前'));
      assert.equal(currentMarks.length, 1);

      const nominalAge = result.data.reference!.layers.age.nominalAge!;
      const expectedCurrentPalace = result.data.natal.palaces.find(
        (p: any) => nominalAge >= p.decadal.range[0] && nominalAge <= p.decadal.range[1],
      );
      assert.ok(expectedCurrentPalace);
      assert.ok(
        currentMarks[0].includes(`${expectedCurrentPalace.name}${expectedCurrentPalace.heavenlyStem}${expectedCurrentPalace.earthlyBranch}(${expectedCurrentPalace.decadal.range[0]}-${expectedCurrentPalace.decadal.range[1]}·当前)`),
        currentMarks[0],
      );

      // 默认 3 年流年（2026丙午、2027丁未、2028戊申），验证落宫与四化禄忌
      const yearItems = lines[2].replace(/^流年：/, '').split('｜');
      assert.equal(yearItems.length, 3);
      for (const [idx, year] of [2026, 2027, 2028].entries()) {
        const gz = getYearSixtyCycle(year);
        const stem = gz[0] as HeavenlyStem;
        const branch = gz[1];
        const palace = result.data.natal.palaces.find((p: any) => p.earthlyBranch === branch);
        const mutagens = getMutagensByStem(stem, 'default');
        assert.ok(yearItems[idx].includes(`${year}${gz}`), yearItems[idx]);
        assert.ok(yearItems[idx].includes(`落${palace.name}${branch}`), yearItems[idx]);
        assert.ok(yearItems[idx].includes(`禄${mutagens[0]}/忌${mutagens[3]}`), yearItems[idx]);
      }

      // 零 ISO 时间戳，极度紧凑
      assert.doesNotMatch(block, /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/);
      assert.ok(block.length >= 120 && block.length * 11 <= 460 * (decadalItems.length + yearItems.length), `长度异常: ${block.length}`);
    });

    test('紫微斗数随问题动态切换中期多年/流月/流日，支持 reprompt，未知时辰不编造', async () => {
      const medium = await calculate('ziwei', {
        question: '未来五年哪年机会最好？',
        birth: ziweiBirth,
        gender: 'female',
        referenceTime: '2026-05-15T04:00:00Z',
      });
      const mediumBlock = extractSection(medium.prompt.text, '【运限动态与流年四化（压平精要）】');
      for (const y of ['2026丙午', '2027丁未', '2028戊申', '2029己酉', '2030庚戌']) {
        assert.ok(mediumBlock.includes(y), y);
      }

      const monthFollow = await reprompt({
        method: 'ziwei',
        result: medium,
        question: '最近几个月适合跳槽吗？',
      });
      const monthBlock = extractSection(monthFollow.prompt.text, '【运限动态与流年四化（压平精要）】');
      assert.match(monthBlock, /参考流月：/);
      assert.doesNotMatch(monthBlock, /\d{4}-\d{2}-\d{2}T/);

      const dayFollow = await reprompt({
        method: 'ziwei',
        result: medium,
        question: '这几天哪一天适合签约？',
      });
      const dayBlock = extractSection(dayFollow.prompt.text, '【运限动态与流年四化（压平精要）】');
      assert.match(dayBlock, /参考流日（出生地民用日期，按排盘钟分段）：/);
      assert.deepEqual(dayBlock.match(/2026\/5\/\d+：/g), [15,16,17,18,19].map(d => '2026/5/' + d + '：'));

      // 未知时辰候选汇总不强行编造压平运限块
      const unknown = await calculate('ziwei', {
        question: '今年运势如何？',
        birth: { ...ziweiBirth, clock: { kind: 'unknown' } },
        gender: 'male',
        referenceTime: '2026-05-15T04:00:00Z',
      });
      assert.doesNotMatch(unknown.prompt.text, /【运限动态与流年四化（压平精要）】/);
    });

    test('奇门终身局紧邻【阶段运限】输出压平阶段（含·当前）与流年天盘真实落宫', async () => {
      const forecast = (day: number) => calculate('qimen-lifetime', {
        birth: { ...qimenBirth, day }, gender: 'male',
        stagePolicy: { model: 'decadalGanzhi' }, topics: ['career', 'wealth'],
        question: '未来三年事业财运如何？', currentTime: '2026-05-15T04:00:00Z',
      });
      const result = await forecast(15);

      // 紧邻【阶段运限】之后出现
      const idxStage = result.prompt.text.indexOf('【阶段运限】');
      const idxCompact = result.prompt.text.indexOf('【阶段运限与流年落宫（压平精要）】');
      assert.ok(idxStage >= 0 && idxCompact > idxStage);

      const block = extractSection(result.prompt.text, '【阶段运限与流年落宫（压平精要）】');
      const lines = block.split('\n');
      assert.equal(lines.length, 8); // 标题、阶段、起始年立春前及五个立春后窗口
      assert.match(lines[1], /^阶段：/);
      assert.match(lines[2], /^流年：/);

      // 精确标出 1 处 ·当前
      const stageItems = lines[1].replace(/^阶段：/, '').split('｜');
      const currentStages = stageItems.filter((item) => item.includes('·当前'));
      assert.equal(currentStages.length, 1);

      // 校验流年天盘干落宫、门星及空亡/门迫/击刑标注
      assert.match(lines[2], /2026年立春前（乙巳）.*至2026-02-04 04:02:08/);
      const yearItems = lines.slice(3);
      assert.equal(yearItems.length, 5); // "未来三年" 触发 medium-term 5 年窗
      const expected = [
        /2026年立春后–2027年立春前（丙午）.*天盘丙落离九宫·景门天芮/,
        /2027年立春后–2028年立春前（丁未）.*天盘丁落乾六宫·开门天蓬/,
        /2028年立春后–2029年立春前（戊申）.*天盘戊落震三宫·伤门天辅·击刑/,
        /2029年立春后–2030年立春前（己酉）.*天盘己落离九宫·景门天禽/,
        /2030年立春后（庚戌）.*天盘庚落兑七宫·惊门天心·空亡/,
      ];
      for (const [index, pattern] of expected.entries()) assert.match(yearItems[index], pattern);
      assert.doesNotMatch(yearItems.join(''), /门迫/);
      const previous = await forecast(14);
      const other = extractSection(previous.prompt.text, '【阶段运限与流年落宫（压平精要）】');
      assert.match(other, /2028年立春后–2029年立春前（戊申）.*落兑七宫·景门天辅·门迫/);

      assert.doesNotMatch(block, /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/);
      assert.ok(yearItems.every(row => row.includes('起点含、终点不含') && row.length <= 140), `长度异常: ${block.length}`);
    });

    test('奇门终身局支持甲年遁仪、四柱四限、scope=natal 省略与 reprompt 动态切窗', async () => {
      const result = await calculate('qimen-lifetime', {
        birth: qimenBirth,
        gender: 'female',
        stagePolicy: { model: 'pillarFourLimits' },
        question: '2024年和2026年运势如何？',
        currentTime: '2026-05-15T04:00:00Z',
      });

      const block = extractSection(result.prompt.text, '【阶段运限与流年落宫（压平精要）】');
      assert.match(block, /·当前/);
      // 2024甲辰 -> 甲辰遁壬
      assert.match(block, /2024年立春后（甲辰）\(天盘甲遁壬落/);
      assert.match(block, /2026年立春后（丙午）\(天盘丙落/);

      // reprompt 校验数据一致性并切换目标年份
      const followup = await reprompt({
        method: 'qimen-lifetime',
        result,
        question: '2029年怎么样？',
      });
      const followBlock = extractSection(followup.prompt.text, '【阶段运限与流年落宫（压平精要）】');
      assert.match(followBlock, /2029年立春后（己酉）\(天盘己落/);

      // scope: natal 不输出阶段运限压平块
      const natalOnly = await calculate('qimen-lifetime', {
        birth: qimenBirth,
        gender: 'female',
        stagePolicy: { model: 'pillarFourLimits' },
        question: '只看本命盘',
        currentTime: '2026-05-15T04:00:00Z',
        prompt: { scope: 'natal' },
      });
      assert.doesNotMatch(natalOnly.prompt.text, /【阶段运限与流年落宫（压平精要）】/);
    });
  });
});

describe("fortune differentiation", () => {
  test('通用模式连续 14 天在分数、定调、主打场景与避坑文案上具备高区分度且无黑话拼接', async () => {
    const scores: number[] = [];
    const headlines = new Set<string>();
    const primaryCounts = new Map<string, number>();
    const avoidTips = new Set<string>();
    const checkTips = new Set<string>();

    for (let d = 1; d <= 14; d += 1) {
      const res = (await calculate('fortune', {
        scope: 'daily',
        target: { year: 2026, month: 12, day: d },
        question: '今日行动建议',
      })) as any;

      const ov = res.data.overview;
      scores.push(ov.overallScore);
      headlines.add(ov.headline);

      assert.ok(ov.archetype && ov.archetype.length >= 2 && ov.archetype.length <= 6);
      assert.equal(
        /主事\(|值日宜留白|逢.{1,4}黄道助力|建除|十神/.test(ov.headline),
        false,
        `headline 不应含术数黑话拼接：${ov.headline}`,
      );

      const scenarios = buildScenarioVerdicts(res.data);
      const primary = scenarios.find((s) => s.isPrimary)!;
      primaryCounts.set(primary.key, (primaryCounts.get(primary.key) ?? 0) + 1);
      avoidTips.add(primary.avoidTip);
      checkTips.add(primary.checkTip);
      assert.ok(primary.checkTip.length >= 8);
    }

    const spread = Math.max(...scores) - Math.min(...scores);
    const maxPrimaryCount = Math.max(...primaryCounts.values());

    assert.ok(spread >= 16, `14 天分数极差应 >= 16，实际 ${spread} (${scores.join(',')})`);
    assert.ok(headlines.size >= 11, `14 天不重复定调应 >= 11，实际 ${headlines.size}`);
    assert.ok(maxPrimaryCount <= 8, `不应由单一场景霸榜 > 8 天，实际分布：${JSON.stringify([...primaryCounts.entries()])}`);
    assert.ok(avoidTips.size >= 7, `主打场景避坑文案应 >= 7 条不重复，实际 ${avoidTips.size}`);
    assert.ok(checkTips.size >= 6, `主打场景核对点应 >= 6 条不重复，实际 ${checkTips.size}`);
  });

  test('同一天 5 组不同出生档案输出显著差异化的评分与定调', async () => {
    const profiles = [
      { year: 1986, month: 2, day: 10, hour: 8, gender: 'male' as const, name: '档案A' },
      { year: 1990, month: 5, day: 15, hour: 14, gender: 'female' as const, name: '档案B' },
      { year: 1993, month: 8, day: 22, hour: 21, gender: 'male' as const, name: '档案C' },
      { year: 1996, month: 11, day: 3, hour: 5, gender: 'female' as const, name: '档案D' },
      { year: 1982, month: 1, day: 18, hour: 11, gender: 'male' as const, name: '档案E' },
    ];

    const scores = new Set<number>();
    const headlines = new Set<string>();

    for (const p of profiles) {
      const res = (await calculate('fortune', {
        scope: 'daily',
        target: { year: 2026, month: 12, day: 5 },
        birth: {
          year: p.year,
          month: p.month,
          day: p.day,
          clock: { kind: 'exact', hour: p.hour, minute: 0, second: 0 },
          timezone: 8,
        },
        gender: p.gender,
        caseName: p.name,
        question: '今日运势',
      })) as any;
      scores.add(res.data.overview.overallScore);
      headlines.add(res.data.overview.headline);
    }

    assert.ok(scores.size >= 4, `5 组不同档案应至少产出 4 个不同评分，实际 ${scores.size}`);
    assert.ok(headlines.size >= 4, `5 组不同档案应至少产出 4 个不同定调，实际 ${headlines.size}`);
  });

  test('奇门局象接入、五不遇时判定与近 14 天场景挑好日正常工作', async () => {
    const daily = (await calculate('fortune', {
      scope: 'daily',
      target: { year: 2026, month: 12, day: 7 },
      question: '今日细节',
    })) as any;

    assert.ok(daily.data.qimenSummary);
    assert.match(daily.data.qimenSummary.juLabel, /^[阴阳]\d局$/);
    assert.ok(daily.data.qimenSummary.zhiFu);
    assert.ok(daily.data.qimenSummary.zhiShi);

    // 2026-12-01 为甲申日（查看其午时是否为庚午五不遇时），或找一个甲日验证
    // 先找到 2026-12 月的一个甲日
    let jiaDay = 0;
    for (let d = 1; d <= 15; d += 1) {
      const hours = buildDailyHoursTimeline(2026, 12, d);
      const gWu = hours.find((h) => h.ganzhi === '庚午');
      if (gWu && gWu.note.includes('五不遇时')) {
        jiaDay = d;
        assert.equal(gWu.rating, '慎');
        break;
      }
    }
    assert.ok(jiaDay > 0, '应在 12 月前半月命中甲日庚午五不遇时');

    const picks = findBestDaysForScenario('decision', 2026, 12, 1, null, 14);
    assert.equal(picks.bestDays.length, 3);
    for (const item of picks.bestDays) {
      assert.match(item.dateKey, /^\d{4}-\d{2}-\d{2}$/);
      assert.ok(item.score >= 35 && item.score <= 95);
    }
  });

  test('前台白话内容（定调、场景建议、择时改期、近14天挑好日）严格不含术数黑话', async () => {
    const jargonPattern =
      /(?:比肩|劫财|食神|伤官|偏财|正财|七杀|正官|偏印|正印)为[喜忌]|黄道|黑道|建除|十神|值使|值符|空亡|旬空|冲日支|合日支|喜用日|忌神|五不遇时|杨公忌|十恶大败|三娘煞|破日|成日|建日|除日|满日|定日|执日|危日|收日|开日|闭日|(?:早|晚)?[子丑寅卯辰巳午未申酉戌亥]时|[甲乙丙丁戊己庚辛壬癸][子丑寅卯辰巳午未申酉戌亥](?:日|月|年|时)/;

    const collectAndAssert = (label: string, texts: Array<string | undefined>) => {
      for (const text of texts) {
        if (!text) continue;
        assert.equal(
          jargonPattern.test(text),
          false,
          `[${label}] 前台白话文案内含未转换术数黑话：${text}`,
        );
      }
    };

    // 1. 通用模式连续 14 天
    for (let d = 1; d <= 14; d += 1) {
      const res = (await calculate('fortune', {
        scope: 'daily',
        target: { year: 2026, month: 12, day: d },
        question: '今日行动建议',
      })) as any;

      const ov = res.data.overview;
      const scenarios = buildScenarioVerdicts(res.data);
      const periods = buildDayPeriodRhythm(res.data.timeline.hours);
      const bars = buildSevenDayBarPoints(2026, 12, d, res.data.baziSummary);

      collectAndAssert(`general-daily-${d}`, [
        ov.archetype,
        ov.headline,
        ...(ov.actionGuide?.suitable ?? []),
        ...(ov.actionGuide?.caution ?? []),
        ov.actionGuide?.luckyElements?.focusTip,
        ...(ov.actionGuide?.luckyElements?.hours ?? []),
        ...ov.dimensions.map((dim: any) => dim.summary),
        ...scenarios.flatMap((sc) => [
          sc.reason,
          sc.doTip,
          sc.avoidTip,
          sc.checkTip,
          sc.bestTiming?.label,
          sc.bestTiming?.subLabel,
          sc.rescheduleTip?.label,
          sc.rescheduleTip?.reason,
        ]),
        ...periods.flatMap((p) => [p.highlightHour, p.summary]),
        ...bars.map((b) => b.tag),
      ]);
    }

    // 2. 个人模式连续 7 天 + 月度 + 年度
    const birth = {
      year: 1990,
      month: 5,
      day: 15,
      clock: { kind: 'exact' as const, hour: 14, minute: 0, second: 0 },
      timezone: 8,
    };
    for (let d = 1; d <= 7; d += 1) {
      const res = (await calculate('fortune', {
        scope: 'daily',
        target: { year: 2026, month: 12, day: d },
        birth,
        gender: 'female',
        caseName: '白话检测档案',
        question: '今日运势',
      })) as any;

      const ov = res.data.overview;
      const scenarios = buildScenarioVerdicts(res.data);
      const periods = buildDayPeriodRhythm(res.data.timeline.hours);
      const bars = buildSevenDayBarPoints(2026, 12, d, res.data.baziSummary);

      collectAndAssert(`personal-daily-${d}`, [
        ov.archetype,
        ov.headline,
        ...(ov.actionGuide?.suitable ?? []),
        ...(ov.actionGuide?.caution ?? []),
        ov.actionGuide?.luckyElements?.focusTip,
        ...(ov.actionGuide?.luckyElements?.hours ?? []),
        ...ov.dimensions.map((dim: any) => dim.summary),
        ...scenarios.flatMap((sc) => [
          sc.reason,
          sc.doTip,
          sc.avoidTip,
          sc.checkTip,
          sc.bestTiming?.label,
          sc.bestTiming?.subLabel,
          sc.rescheduleTip?.label,
          sc.rescheduleTip?.reason,
        ]),
        ...periods.flatMap((p) => [p.highlightHour, p.summary]),
        ...bars.map((b) => b.tag),
      ]);
    }

    for (const scKey of ['career', 'wealth', 'relationship', 'decision', 'health'] as const) {
      const picks = findBestDaysForScenario(scKey, 2026, 12, 1, null, 14);
      collectAndAssert(`picker-${scKey}`, [
        ...picks.bestDays.flatMap((p) => [p.label, p.tag]),
        picks.avoidDay?.label,
        picks.avoidDay?.tag,
      ]);
    }

    for (const scope of ['monthly', 'yearly'] as const) {
      const res = (await calculate('fortune', {
        scope,
        target: { year: 2026, month: 12, day: 1 },
        birth,
        gender: 'female',
        caseName: '白话检测档案',
        question: '运势总览',
      })) as any;

      const ov = res.data.overview;
      const scenarios = buildScenarioVerdicts(res.data);
      collectAndAssert(scope, [
        ov.archetype,
        ov.headline,
        ...(ov.actionGuide?.suitable ?? []),
        ...(ov.actionGuide?.caution ?? []),
        ...ov.dimensions.map((dim: any) => dim.summary),
        ...scenarios.flatMap((sc) => [
          sc.reason,
          sc.doTip,
          sc.avoidTip,
          sc.checkTip,
          sc.bestTiming?.label,
          sc.bestTiming?.subLabel,
        ]),
      ]);
    }
  });

  test('通用模式日/月/年运势评分分布健康（均分70左右、高低分明、五维极差>=14、流月有旺有谨、100%确定性）', async () => {
    // 1. 全年跨季抽样 60 天（每 6 天取 1 天）日运均值、极差、五维区分度与一致性护栏
    const dailyScores: number[] = [];
    const dimSpreads: number[] = [];
    for (let i = 0; i < 60; i += 1) {
      const dt = new Date(Date.UTC(2026, 0, 1 + i * 6));
      const res = (await calculate('fortune', {
        scope: 'daily',
        target: { year: dt.getUTCFullYear(), month: dt.getUTCMonth() + 1, day: dt.getUTCDate() },
        question: '分布检测',
      })) as any;
      const ov = res.data.overview;
      dailyScores.push(ov.overallScore);
      const dims = ov.dimensions.map((x: any) => x.score);
      dimSpreads.push(Math.max(...dims) - Math.min(...dims));
      if (ov.overallScore < 62) {
        assert.ok(Math.max(...dims) <= 73, `总分<62(${ov.overallScore})时不应出现虚高维度：${dims.join(',')}`);
      }
    }
    const dailyMean = dailyScores.reduce((a, b) => a + b, 0) / dailyScores.length;
    const avgDimSpread = dimSpreads.reduce((a, b) => a + b, 0) / dimSpreads.length;
    assert.ok(dailyMean >= 68 && dailyMean <= 77, `全年跨季60天通用日运均分应落在[68,77]，实际 ${dailyMean.toFixed(1)}`);
    assert.ok(Math.max(...dailyScores) >= 84, `60天样本内应出现大吉日(>=84)，实际最高 ${Math.max(...dailyScores)}`);
    assert.ok(Math.min(...dailyScores) <= 58, `60天样本内应出现谨慎日(<=58)，实际最低 ${Math.min(...dailyScores)}`);
    assert.ok(avgDimSpread >= 14, `单日五维平均极差应 >= 14，实际 ${avgDimSpread.toFixed(1)}`);

    // 2. 全年 12 个月月运均分与高低差
    const monthlyScores: number[] = [];
    for (let m = 1; m <= 12; m += 1) {
      const res = (await calculate('fortune', {
        scope: 'monthly',
        target: { year: 2026, month: m },
        question: '月运分布检测',
      })) as any;
      monthlyScores.push(res.data.overview.overallScore);
    }
    const monthlyMean = monthlyScores.reduce((a, b) => a + b, 0) / monthlyScores.length;
    assert.ok(monthlyMean >= 68 && monthlyMean <= 79, `全年通用月运均分应落在[68,79]，实际 ${monthlyMean.toFixed(1)}`);
    assert.ok(Math.max(...monthlyScores) - Math.min(...monthlyScores) >= 20, `12个月极差应>=20，实际 ${monthlyScores.join(',')}`);

    // 3. 连续 10 年年运（不再死锁在 55~61）& 通用 12 流月走势起伏
    const yearlyScores: number[] = [];
    for (let y = 2021; y <= 2030; y += 1) {
      const res = (await calculate('fortune', {
        scope: 'yearly',
        target: { year: y },
        question: '年运分布检测',
      })) as any;
      yearlyScores.push(res.data.overview.overallScore);
      if (y === 2026) {
        const mScores = res.data.timeline.months.map((m: any) => m.score);
        const trends = new Set(res.data.timeline.months.flatMap((m: any) => m.segments.map((s: any) => s.trend)));
        for (const month of res.data.timeline.months) {
          const weighted = month.segments.reduce((sum: number, s:any) => sum + s.score * (s.endTimestamp - s.startTimestamp), 0);
          assert.equal(month.score, Math.round(weighted / (month.endTimestamp - month.startTimestamp)));
          assert.equal(month.trend, month.score >= 78 ? '旺' : month.score >= 62 ? '平' : '谨');
        }
        assert.ok(Math.max(...mScores) - Math.min(...mScores) >= 18, `通用年运12流月极差应>=18，实际 ${mScores.join(',')}`);
        assert.ok(trends.has('旺') && trends.has('谨'), `通用年运12流月各细段应同时含旺与谨，实际 ${[...trends].join(',')}`);
      }
    }
    const yearlyMean = yearlyScores.reduce((a, b) => a + b, 0) / yearlyScores.length;
    assert.ok(yearlyMean >= 67 && yearlyMean <= 78, `10年通用年运均分应落在[67,78]，实际 ${yearlyMean.toFixed(1)}`);
    assert.ok(Math.max(...yearlyScores) - Math.min(...yearlyScores) >= 18, `10年年运极差应>=18，实际 ${yearlyScores.join(',')}`);

    // 4. 100% 确定性
    const a = (await calculate('fortune', { scope: 'daily', target: { year: 2026, month: 12, day: 5 }, question: '一致' })) as any;
    const b = (await calculate('fortune', { scope: 'daily', target: { year: 2026, month: 12, day: 5 }, question: '一致' })) as any;
    assert.deepEqual(a.data.overview, b.data.overview);
  });

  test('选择个人案例后，幸运色与顺手方向随日/月/年流运动态变化且保持规范无黑话', async () => {
    const birth = {
      year: 1990,
      month: 5,
      day: 15,
      clock: { kind: 'exact' as const, hour: 14, minute: 30, second: 0 },
      timezone: 8,
    };
    const location = { latitude: 31.2, longitude: 121.5 };
    const validDirs = new Set(['正东', '正南', '正西', '正北', '东南', '西南', '东北', '西北']);

    // 连续 14 天日运
    const dailyColors = new Set<string>();
    const dailyDirs = new Set<string>();
    for (let d = 1; d <= 14; d += 1) {
      const res = (await calculate('fortune', {
        scope: 'daily',
        target: { year: 2026, month: 11, day: d },
        birth,
        gender: 'female',
        location,
        caseName: '幸运元素动态验证',
        question: '今日幸运色与方向',
      })) as any;
      const le = res.data.overview.actionGuide.luckyElements;
      dailyColors.add(le.colors.slice(0, 2).join('/'));
      dailyDirs.add(le.directions.slice(0, 2).join('/'));
      assert.ok(le.directions.every((dir: string) => validDirs.has(dir)), `日运方位应为规范八方：${le.directions.join(',')}`);
    }
    assert.ok(dailyColors.size >= 5, `个人日运 14 天幸运色组合应 >= 5 种，实际 ${dailyColors.size}`);
    assert.ok(dailyDirs.size >= 4, `个人日运 14 天顺手方向组合应 >= 4 种，实际 ${dailyDirs.size}`);

    // 全年 12 个月月运
    const monthlyColors = new Set<string>();
    const monthlyDirs = new Set<string>();
    for (let m = 1; m <= 12; m += 1) {
      const res = (await calculate('fortune', {
        scope: 'monthly',
        target: { year: 2026, month: m },
        birth,
        gender: 'female',
        location,
        caseName: '幸运元素动态验证',
        question: '本月幸运色与方向',
      })) as any;
      const le = res.data.overview.actionGuide.luckyElements;
      monthlyColors.add(le.colors.slice(0, 2).join('/'));
      monthlyDirs.add(le.directions.slice(0, 2).join('/'));
      assert.ok(le.directions.every((dir: string) => validDirs.has(dir)), `月运方位应为规范八方：${le.directions.join(',')}`);
    }
    assert.ok(monthlyColors.size >= 4, `个人月运 12 个月幸运色组合应 >= 4 种，实际 ${monthlyColors.size}`);
    assert.ok(monthlyDirs.size >= 4, `个人月运 12 个月顺手方向组合应 >= 4 种，实际 ${monthlyDirs.size}`);

    // 连续 5 年年运
    const yearlyColors = new Set<string>();
    const yearlyDirs = new Set<string>();
    for (let y = 2024; y <= 2028; y += 1) {
      const res = (await calculate('fortune', {
        scope: 'yearly',
        target: { year: y },
        birth,
        gender: 'female',
        location,
        caseName: '幸运元素动态验证',
        question: '当年幸运色与方向',
      })) as any;
      const le = res.data.overview.actionGuide.luckyElements;
      yearlyColors.add(le.colors.slice(0, 2).join('/'));
      yearlyDirs.add(le.directions.slice(0, 2).join('/'));
      assert.ok(le.directions.every((dir: string) => validDirs.has(dir)), `年运方位应为规范八方：${le.directions.join(',')}`);
    }
    assert.ok(yearlyColors.size >= 3, `个人年运 5 年幸运色组合应 >= 3 种，实际 ${yearlyColors.size}`);
    assert.ok(yearlyDirs.size >= 3, `个人年运 5 年顺手方向组合应 >= 3 种，实际 ${yearlyDirs.size}`);
  });

  test('现代黄历宜忌输出具体生活事项，具备高多样性、零古奥词且随周期与档案变化', async () => {
    const archaicRe = /祭祀|开光|塑绘|齐醮|斋醮|酬神|造庙|祀灶|焚香|谢土|出火|修坟|启钻|破土|安葬|立碑|成服|除服|开生坟|合寿木|入殓|移柩|普渡|安香|起基|动土|上梁|竖柱|开井|作陂|伐木|纳畜|牧养|捕捉|畋猎|教牛马|取渔|结网|割蜜|鼓铸|行丧|断蚁|归岫|诸事不宜|馀事勿取|余事勿取|安机械|词讼/;
    const birthA = { year: 1990, month: 5, day: 15, clock: { kind: 'exact' as const, hour: 14, minute: 30, second: 0 }, timezone: 8 };
    const birthB = { year: 1993, month: 8, day: 22, clock: { kind: 'exact' as const, hour: 21, minute: 0, second: 0 }, timezone: 8 };

    const genSuit = new Set<string>();
    const genCaut = new Set<string>();
    const perSuit = new Set<string>();
    const perCaut = new Set<string>();

    for (let d = 1; d <= 14; d += 1) {
      const gen = (await calculate('fortune', { scope: 'daily', target: { year: 2026, month: 12, day: d }, question: '宜忌' })) as any;
      const per = (await calculate('fortune', { scope: 'daily', target: { year: 2026, month: 12, day: d }, birth: birthA, gender: 'female', question: '宜忌' })) as any;
      for (const [label, guide] of [['general', gen.data.overview.actionGuide], ['personal', per.data.overview.actionGuide]] as const) {
        assert.ok(guide.suitable.length >= 5 && guide.suitable.length <= 6, `${label} 宜条数应为 5~6`);
        assert.ok(guide.caution.length >= 5 && guide.caution.length <= 6, `${label} 忌条数应为 5~6`);
        for (const item of [...guide.suitable, ...guide.caution]) {
          assert.ok(item.length >= 3 && item.length <= 10, `事项长度应精炼：${item}`);
          assert.equal(archaicRe.test(item), false, `不应含未转译古奥词：${item}`);
        }
        // 语义不左右互搏：同一天不应同时既推荐签合同又忌签合同
        const suitSign = guide.suitable.some((s: string) => /签.*合同|签约/.test(s));
        const cautSign = guide.caution.some((s: string) => /签.*合同|签.*长约/.test(s));
        assert.equal(suitSign && cautSign, false, `同一天不应宜忌互搏：${guide.suitable.join(',')} | ${guide.caution.join(',')}`);
      }
      for (const s of gen.data.overview.actionGuide.suitable) genSuit.add(s);
      for (const c of gen.data.overview.actionGuide.caution) genCaut.add(c);
      for (const s of per.data.overview.actionGuide.suitable) perSuit.add(s);
      for (const c of per.data.overview.actionGuide.caution) perCaut.add(c);
    }

    assert.ok(genSuit.size >= 18, `通用14天宜事项种类应>=18，实际 ${genSuit.size}`);
    assert.ok(genCaut.size >= 18, `通用14天忌事项种类应>=18，实际 ${genCaut.size}`);
    assert.ok(perSuit.size >= 18, `个人14天宜事项种类应>=18，实际 ${perSuit.size}`);
    assert.ok(perCaut.size >= 18, `个人14天忌事项种类应>=18，实际 ${perCaut.size}`);

    // 同一天不同档案宜忌应不同
    const ra = (await calculate('fortune', { scope: 'daily', target: { year: 2026, month: 12, day: 5 }, birth: birthA, gender: 'female', question: '宜忌' })) as any;
    const rb = (await calculate('fortune', { scope: 'daily', target: { year: 2026, month: 12, day: 5 }, birth: birthB, gender: 'male', question: '宜忌' })) as any;
    assert.notDeepEqual(ra.data.overview.actionGuide.caution, rb.data.overview.actionGuide.caution);

    // 月运与年运宜忌随时间变化
    const mSets = new Set<string>();
    for (let m = 1; m <= 12; m += 1) {
      const r = (await calculate('fortune', { scope: 'monthly', target: { year: 2026, month: m }, birth: birthA, gender: 'female', question: '宜忌' })) as any;
      mSets.add(r.data.overview.actionGuide.suitable.join('/'));
    }
    assert.ok(mSets.size >= 4, `月运12个月宜事项组合应>=4种，实际 ${mSets.size}`);

    const ySets = new Set<string>();
    for (let y = 2024; y <= 2028; y += 1) {
      const r = (await calculate('fortune', { scope: 'yearly', target: { year: y }, birth: birthA, gender: 'female', question: '宜忌' })) as any;
      ySets.add(r.data.overview.actionGuide.suitable.join('/'));
    }
    assert.ok(ySets.size >= 3, `年运5年宜事项组合应>=3种，实际 ${ySets.size}`);
  });

  function makePoDayCalendar(dayGanZhi = '甲寅') {
    const base = getFortuneCalendar(2026, 6, 15);
    return {
      ...base,
      dayOfficer: '破',
      twelveStar: '青龙',
      twentyEightStar: '房',
      twentyEightStarLuck: '吉' as const,
      ganzhi: { ...base.ganzhi, day: dayGanZhi },
      gods: [],
    };
  }

  function makeChar(char: string, strokes: number): CharacterDetail {
    return {
      char,
      simplified: char,
      traditional: char,
      kangxiStrokes: strokes,
      simplifiedStrokes: strokes,
      traditionalStrokes: strokes,
      wuxing: '木',
      common: true,
      structure: '左右',
      pinyin: 'xīn',
      radical: '木',
      kangxiVolume: null,
      kangxiSection: null,
    };
  }

  test('1. 破日+惊/死门：纯喜用且无冲无伏吟时不再误封顶 58，仅真实风险才压到 58', () => {
    const favBazi = {
      dayMaster: '甲',
      dayMasterElement: '木',
      strengthStatus: '身弱',
      pattern: '正印格',
      useful: '水木',
      favorableWuxing: ['水', '木'],
      unfavorableWuxing: ['金', '火'],
      natalPillars: { year: '壬子', month: '癸卯', day: '甲寅', hour: '乙亥' },
      dayunGanZhi: '壬子',
      flowYearGanZhi: '甲寅',
      flowMonthGanZhi: '癸卯',
      flowDayGanZhi: '甲寅',
      flowTenGods: { year: '比肩', month: '正印', day: '正印' },
      interactions: [],
      shenshaHits: ['天乙贵人', '禄神'],
      activeChangSheng: '临官',
      isKongWang: false,
      pillarHits: [],
    };
    const qimen = {
      juLabel: '阳遁三局',
      zhiFu: '天辅',
      zhiShi: '惊门',
      zhiShiPalace: '震三宫',
      zhiShiDirection: '正东',
      zhiShiGod: '六合',
      zhiShiVoid: false,
      goodPalaceCount: 6,
      riskPalaceCount: 0,
      goodPatternCount: 2,
      badPatternCount: 0,
    };

    // 纯喜用且无冲无伏吟：hasPersonalBreakRisk 为 false，只封顶到 62（非 58）
    const favOverview = buildFortuneOverview({
      scope: 'daily',
      calendar: makePoDayCalendar('甲寅'),
      bazi: favBazi,
      qimen,
    });
    assert.equal(favOverview.overallScore, 62);

    // 存在日柱冲或伏吟：hasPersonalBreakRisk 为 true，封顶到 58
    const clashOverview = buildFortuneOverview({
      scope: 'daily',
      calendar: makePoDayCalendar('甲寅'),
      bazi: {
        ...favBazi,
        pillarHits: [{ layer: 'day', pillarLabel: '日柱', kind: 'clash', detail: '流日冲日支' }],
      },
      qimen,
    });
    assert.equal(clashOverview.overallScore, 58);

    // 当日干支落入忌神且 baziScore.delta < 0：hasPersonalBreakRisk 为 true，封顶到 58
    const unfavOverview = buildFortuneOverview({
      scope: 'daily',
      calendar: makePoDayCalendar('庚申'),
      bazi: {
        ...favBazi,
        flowDayGanZhi: '庚申',
        flowTenGods: { year: '比肩', month: '正印', day: '七杀' },
        shenshaHits: [],
        activeChangSheng: '绝',
        isKongWang: true,
      },
      qimen,
    });
    assert.equal(unfavOverview.overallScore, 58);
  });

  test('2. 八字岁运并临/三自刑表里扣分一致均为 -1.2', () => {
    const calendar = getFortuneCalendar(2026, 6, 15);
    const state = createScoreState('yearly');
    const result = scoreBazi({
      scope: 'yearly',
      calendar,
      bazi: {
        dayMaster: '甲',
        dayMasterElement: '木',
        strengthStatus: '中和',
        pattern: '正官格',
        useful: '水',
        favorableWuxing: ['水'],
        unfavorableWuxing: ['土'],
        natalPillars: { year: '甲辰', month: '戊辰', day: '甲子', hour: '乙亥' },
        dayunGanZhi: '丙午',
        flowYearGanZhi: '丙午',
        flowMonthGanZhi: '己未',
        flowDayGanZhi: '甲子',
        flowTenGods: { year: '食神', month: '正财', day: '比肩' },
        interactions: [],
        shenshaHits: [],
      },
    }, state);

    const factor = state.factors.find((f) => f.label.includes('岁运并临'));
    assert.ok(factor, '应记录岁运并临因子');
    assert.equal(factor.impact, -1.2);
    assert.equal(typeof result.delta, 'number');
  });

  test('3. 运势身心健康专轴明确包含非医疗声明', async () => {
    const res = await calculate('fortune', {
      scope: 'daily',
      target: { year: 2026, month: 6, day: 15 },
      question: '最近睡眠差、身体疲惫，养生作息要注意什么？',
    });
    const lens = buildFortuneTopicLens(res.data, '最近睡眠差、身体疲惫，养生作息要注意什么？', { topic: 'health' }, false);
    assert.ok(lens, 'health 专题应返回焦点块');
    assert.match(lens.text, /【问事专轴聚焦·身心健康】/);
    assert.match(lens.text, /（仅作传统节气作息与养生参考·非医疗诊断）/);
    assert.match(res.prompt.text, /（仅作传统节气作息与养生参考·非医疗诊断）/);
  });

  test('4. 姓名五格外格通用公式兼容 1/2 字名并正确计算三字及以上名字', () => {
    // 1字名/2字名完全等价原口径
    const chars1 = { 张: makeChar('张', 11), 一: makeChar('一', 1) };
    assert.equal(nameStructure('张', '一', chars1, [], []).rawGrids.wai, 2);

    const chars2 = { 范: makeChar('范', 11), 冰: makeChar('冰', 6) };
    assert.equal(nameStructure('范', '冰冰', chars2, [], []).rawGrids.wai, 7);

    // 单姓 + 三字名 (s=[8], g=[10, 3, 19]) => total=40, ren=18 => wai = 40 - 18 + 1 = 23 (1+3+19)
    const chars3Single = { 易: makeChar('易', 8), 烊: makeChar('烊', 10), 千: makeChar('千', 3), 玺: makeChar('玺', 19) };
    const s3Single = nameStructure('易', '烊千玺', chars3Single, [], []);
    assert.equal(s3Single.rawGrids.zong, 40);
    assert.equal(s3Single.rawGrids.ren, 18);
    assert.equal(s3Single.rawGrids.wai, 23);
    assert.equal(evaluateStrokeScore([8], [10, 3, 19]) > -100, true);

    // 复姓 + 三字名 (s=[5, 10], g=[4, 6, 8]) => total=33, ren=14 => wai = 33 - 14 + 0 = 19 (5+6+8)
    const chars3Compound = {
      司: makeChar('司', 5), 马: makeChar('马', 10),
      文: makeChar('文', 4), 竹: makeChar('竹', 6), 林: makeChar('林', 8),
    };
    const s3Compound = nameStructure('司马', '文竹林', chars3Compound, [], []);
    assert.equal(s3Compound.rawGrids.zong, 33);
    assert.equal(s3Compound.rawGrids.ren, 14);
    assert.equal(s3Compound.rawGrids.wai, 19);
  });

  test('5. prompt-profile 专轴/合参/双盘互证归入 adjudication 且 brief 档正确剥离', () => {
    const sample = [
      '【解读与交付契约】\n保持专业客观。',
      '【问事锚点】\n所问：合婚与事业怎么推进？',
      '【占事专轴核验】\n世应同旺。',
      '【宿曜占事专轴·事业】\n宿曜事业取用。',
      '【奇门专轴用神生克】\n开门生宫。',
      '【星盘关系专轴·婚恋】\n金木和谐。',
      '【关系专轴计算·婚恋合婚】\n双方干支互补。',
      '【关系专轴合参·夫妻】\n夫妻宫会照。',
      '【双盘同题互证·事业仕途】\n八字紫微同向。',
      '【八字命盘】\n甲子 乙丑 丙寅 丁卯',
      '【问题】\n请分析。',
    ].join('\n\n');

    const split = splitPromptIntoSystemAndUser(sample);
    const adjBlock = split.user.match(/<adjudication>([\s\S]*?)<\/adjudication>/)?.[1] ?? '';
    for (const h of [
      '【占事专轴核验】',
      '【宿曜占事专轴·事业】',
      '【奇门专轴用神生克】',
      '【星盘关系专轴·婚恋】',
      '【关系专轴计算·婚恋合婚】',
      '【关系专轴合参·夫妻】',
      '【双盘同题互证·事业仕途】',
    ]) {
      assert.ok(adjBlock.includes(h), `${h} 应归入 <adjudication>`);
    }

    const brief = distillPromptForBrief(sample);
    assert.doesNotMatch(brief, /【关系专轴计算·婚恋合婚】/);
    assert.doesNotMatch(brief, /【关系专轴合参·夫妻】/);
    assert.doesNotMatch(brief, /【双盘同题互证·事业仕途】/);
    assert.doesNotMatch(brief, /【宿曜占事专轴·事业】/);
    assert.match(brief, /【八字命盘】/);
  });

  test('6. 紧凑命录剥离【宿曜占事专轴】而完整详批保留', async () => {
    const computed = await computeMinglu(
      {
        birth: { year: 1990, month: 5, day: 15, clock: { kind: 'exact', hour: 14, minute: 30, second: 0 }, timezone: 8 },
        gender: 'female',
        location: { latitude: 39.9, longitude: 116.4, locationName: '北京' },
        referenceTime: '2026-06-15T04:00:00Z',
        include: { all: true },
      },
      '今年事业升迁怎么样？',
      undefined,
      '2026-06-15T04:00:00Z',
      'auto',
    );

    const compactSuyao = buildSections(computed, 'compact', '今年事业升迁怎么样？', '今年事业升迁怎么样？').find((s) => s.id === 'suyao');
    const fullSuyao = buildSections(computed, 'full', '今年事业升迁怎么样？', '今年事业升迁怎么样？').find((s) => s.id === 'suyao');
    assert.ok(compactSuyao && fullSuyao, '命录应包含宿曜章节');
    assert.match(fullSuyao.markdown, /【宿曜占事专轴/);
    assert.doesNotMatch(compactSuyao.markdown, /【宿曜占事专轴/);
  });
});

describe("fortune and divination evidence", () => {
  const birth = {
    year: 1990, month: 5, day: 15, timezone: 8,
    clock: { kind: 'exact', hour: 14, minute: 30, second: 0 },
  } as const;

  test('奇门摘要分别按日时柱取遁干，允许飞盘天干落中五', async () => {
    const question = '我想求职，机会如何？';
    const { prompt } = await calculate('qimen', {
      question, divinationTime: '2026-01-09T20:00:00Z',
      qimen: { method: 'zhuanpan', juMethod: 'chaibu', scope: 'hour' },
    });
    assert.match(prompt.text, /求测人\/日干（甲）落兑/);
    const { text } = resolveQimenMatterFocus(question, [
      { gong: 5, tianPan: { stem: '庚' } },
      { gong: 6, tianPan: { stem: '壬', star: '天任' } },
    ], [], '天任', { day: '甲申', hour: '甲辰' });
    assert.match(text, /日干（甲）落5宫/);
    assert.match(text, /时干（甲）落6宫/);
  });

  test('六壬行年在农历正月初一换岁，并分别标出天地盘落位', async () => {
    const question = '我是男士，出生于1990年，问工作';
    const { prompt } = await calculate('liuren', { question, divinationTime: '2026-01-20T12:00:00+08:00' });
    assert.match(prompt.text, /庚午（虚岁36岁）/);
    assert.match(prompt.text, /男命行年[^\n]*辛丑/);
    assert.match(prompt.text, /地盘午上见天盘子乘螣蛇；天盘午乘白虎临子/);
    for (const [time, age, expected] of [
      ['2026-02-16T23:59:59+08:00', 36, '辛丑'],
      ['2026-02-17T00:00:00+08:00', 37, '壬寅'],
    ] as const) {
      const section = buildLiurenLifeYearSection(question, Date.parse(time), []);
      assert.ok(section.includes(`虚岁${age}岁`));
      assert.ok(section.includes(expected));
    }
  });

  test('即时七政摘要从星座索引取宫支，包含索引零', () => {
    for (const [mingGong, branch, ruler] of [[10, '子', '土'], [0, '戌', '火']] as const) {
      const lines = digestInstant({ qizheng: {
        mingGong, mingZhu: ruler,
        twelvePalaces: [{ signIndex: 10, signBranch: '子' }, { signIndex: 0, signBranch: '戌' }],
      } });
      assert.ok(lines.some((line) => line.includes(`即时七政命宫${branch}宫（命主${ruler}）`)));
    }
  });

  test('八字看板在交运前后都保留同一流年', async (t) => {
    loadBrowserStyles(t);
    const { extractBaziPayload } = await import('../../src/app/components/boards/natal-east/bazi-data');
    const { BaziFortuneFlow, useBaziFortune } = await import('../../src/app/components/boards/natal-east/BaziFortuneFlow');
    for (const [referenceTime, cycleIndex] of [
      ['2007-08-05T15:05:59Z', 0], ['2007-08-05T15:06:00Z', 1],
    ] as const) {
      const { data } = await calculate('bazi', { question: '交运如何？', birth, gender: 'male', referenceTime });
      const payload = extractBaziPayload(data);
      assert.ok(payload);
      function Probe({ chart }: { chart: NonNullable<typeof payload> }) {
        const flow = useBaziFortune(chart);
        assert.equal(flow.activeCycle?.index, cycleIndex);
        assert.equal(flow.year, 2007);
        assert.equal(flow.yearRange[cycleIndex === 0 ? 1 : 0], 2007);
        return createElement(BaziFortuneFlow, { flow });
      }
      await renderBoard(Probe, { chart: payload });
    }
  });

  test('紫微看板保留童限，并把小限年龄标成小限虚岁', async (t) => {
    loadBrowserStyles(t);
    const { extractZiweiBundle, formatZiweiAgeRange } = await import('../../src/app/components/boards/natal-east/ziwei-data');
    const { ZiweiPalaceDetail } = await import('../../src/app/components/boards/natal-east/ZiweiPalace');
    const { data } = await calculate('ziwei', {
      question: '核对童限', birth, gender: 'male', referenceTime: '1990-06-15T04:00:00Z',
    });
    const bundle = extractZiweiBundle(data);
    assert.ok(bundle);
    const palace = bundle.natal.palaces.find(({ name }) => name === '命宫');
    assert.ok(palace);
    assert.equal(formatZiweiAgeRange(palace), '大限 5–14岁');
    const ageRangeLabel = formatZiweiAgeRange(palace, bundle.decadalPeriod);
    assert.equal(ageRangeLabel, '童限 1–4岁');
    const html = await renderBoard(ZiweiPalaceDetail, {
      palace, ageRangeLabel, prefix: '限', layerTitle: '大限盘', trines: '', scope: new Map(), onSelect: () => {},
    });
    assert.match(html, /童限 1–4岁/);
    assert.match(html, /小限虚岁/);
  });

  test('奇门看板按盘式显示中五寄宫或飞布', async (t) => {
    loadBrowserStyles(t);
    const { QimenBoard } = await import('../../src/app/components/boards/traditional/QimenBoard');
    for (const [method, feipanMode, label] of [
      ['zhuanpan', undefined, '寄艮八'], ['feipan', 'star-only', '九星飞布'], ['feipan', 'all-fly', '九宫全飞'],
    ] as const) {
      const { data } = await calculate('qimen', {
        question: '核对中宫', divinationTime: '2026-01-05T00:00:00Z',
        qimen: { method, scope: 'hour', juMethod: 'chaibu', centerPalace: 'yang-gen8-yin-kun2', feipanMode },
      });
      const html = await renderBoard(QimenBoard, { method: 'qimen', data });
      assert.ok(html.includes(label), label);
      assert.doesNotMatch(html, /寄坤二/);
    }
  });

  test('宿曜看板沿用参考年值宿与牛宿归并规则，关系距离取最短弧', async (t) => {
    loadBrowserStyles(t);
    const { SuyaoBoard, describeSanjiuStep } = await import('../../src/app/components/boards/astro/SuyaoBoard');
    assert.deepEqual(describeSanjiuStep(0, 5), { shortChar: '成', fullLabel: '中距离 · 危成（成宿）' });
    for (const [oxMergeRule, expected] of [['nv', '女宿'], ['dou', '斗宿']] as const) {
      for (const year of [2010, 2011]) {
        const { data } = await calculate('suyao', {
          question: '核对牛宿归并', person1: { year: 1990, month: 5, day: 15, timezone: 8 },
          targetDate: { year, month: 6, day: 1 }, options: { oxMergeRule },
        });
        const html = await renderBoard(SuyaoBoard, { method: 'suyao', data });
        if (year === 2010) {
          assert.equal(data.timing.year.mansion.fullName, expected);
          const value = html.match(/2010 流年值宿<\/dt><dd[^>]*><strong>([^<]+)/)?.[1];
          assert.ok(value?.startsWith(expected), value);
        }
        assert.equal(html.match(/2010年<\/small><strong>([^<]+)/)?.[1], expected);
      }
    }
  });

  test('印占看板裁剪出生前中运，并用有效区间计算时长', async (t) => {
    loadBrowserStyles(t);
    const { VedicBoard } = await import('../../src/app/components/boards/astro/VedicBoard');
    const { data } = await calculate('vedic', {
      question: '核对出生时中运', referenceTime: '1990-05-16T00:00:00Z',
      birth: { year: 1990, month: 5, day: 15, hour: 14, minute: 30, timezone: 8, latitude: 39.9, longitude: 116.4 },
    });
    const html = await renderBoard(VedicBoard, { method: 'vedic', data });
    assert.match(html, /1990-05-15T06:30:00\.000Z 至 1990-08-23T17:55:16\.520Z（UTC，不含终点）/);
    // 太阳大运剩余比例扣除尚未到来的木、土、水、计、金五段。
    const years = 6 * (21 - data.grahas.moon.lon * 3/40 - (16 + 19 + 17 + 7 + 20)/120);
    assert.equal(new Date(Date.UTC(1990,4,15,6,30) + Math.round(years * 365.25 * 86400000)).toISOString(),
      '1990-08-23T17:55:16.520Z');
    assert.match(html, /0\.28 年/);
    assert.doesNotMatch(html, /1989-09/);
  });

  test('玛雅看板用所选流年的年龄显示第二次银河回归', async (t) => {
    loadBrowserStyles(t);
    const { MayaBoard } = await import('../../src/app/components/boards/astro/MayaBoard');
    const { data } = await calculate('maya', {
      question: '核对回归年龄', person1: { year: 1920, month: 6, day: 15 },
      targetDate: { year: 2024, month: 6, day: 15 },
    });
    const html = await renderBoard(MayaBoard, { method: 'maya', data });
    assert.match(html, / · 104岁银河回归/);
    assert.match(html, /满 104 岁银河回归本命能量点/);
  });

  test('月运和年运建议可重复计算，追问拒绝篡改盘面分值', async () => {
    const sampleMonthlyInput = {
      question: '问题',
      scope: 'monthly' as const,
      target: { year: 2024, month: 1 },
      birth: {
        year: 1990,
        month: 5,
        day: 15,
        clock: { kind: 'exact' as const, hour: 14, minute: 30, second: 0 },
        timezone: 8,
      },
      gender: 'female' as const,
      caseName: '示例',
      location: { latitude: 39.9, longitude: 116.4 },
      currentTime: '2024-01-06T00:26:10Z',
    };

    const monthlyBefore = await calculate('fortune', sampleMonthlyInput);
    // 连续调用不同分数、不同十神与奇门值神，确认不会跨请求修改模块内权重常量
    const { calendar } = monthlyBefore.data as { calendar: Parameters<typeof buildModernActionGuide>[0]['calendar'] };
    for (const overallScore of [48, 92, 55, 88]) {
      buildModernActionGuide({
        scope: 'daily',
        overallScore,
        calendar,
        qimen: { zhiShi: '开', zhiShiGod: '太阴', zhiShiVoid: false },
        activeTenGod: '正财',
        tenGodTone: 'unfav',
        seedKey: `probe:${overallScore}`,
      });
    }
    const monthlyAfter = await calculate('fortune', sampleMonthlyInput);
    assert.deepEqual(
      (monthlyAfter.data as { overview: { actionGuide: { suitable: string[] } } }).overview.actionGuide.suitable,
      (monthlyBefore.data as { overview: { actionGuide: { suitable: string[] } } }).overview.actionGuide.suitable,
    );

    // 模拟 HEAD 顺序漂移后的月运 & 年运历史快照：其余全盘事实完全一致，仅 actionGuide.suitable 顺序不同
    const yearlyInput = {
      ...sampleMonthlyInput,
      scope: 'yearly' as const,
      target: { year: 2025 },
    };
    const yearly = await calculate('fortune', yearlyInput);

    for (const [label, res] of [
      ['monthly', monthlyBefore],
      ['yearly', yearly],
    ] as const) {
      const cloned = structuredClone(res) as typeof res & {
        data: {
          overview: { overallScore: number; actionGuide: { suitable: string[]; caution: string[] } };
        };
      };
      cloned.data.overview.actionGuide.suitable = [...cloned.data.overview.actionGuide.suitable].reverse();
      const followed = await reprompt({ method: 'fortune', result: res, question: `${label} 追问` });
      assert.match(followed.prompt.text, new RegExp(`${label} 追问`));

      const invalidCaution = structuredClone(res);
      invalidCaution.data.overview.actionGuide.caution = [];
      await assert.rejects(
        () => reprompt({ method: 'fortune', result: invalidCaution, question: '再问' }),
        /不一致|REPROMPT_SNAPSHOT_TAMPERED/,
      );

      const tamperedScore = structuredClone(res);
      tamperedScore.data.overview.overallScore += 1;
      await assert.rejects(
        () => reprompt({ method: 'fortune', result: tamperedScore, question: '再问' }),
        /不一致|REPROMPT_SNAPSHOT_TAMPERED/,
      );
    }
  });

  test('太乙时计提示词明确标明 240 周对照直使与《金镜式经》卷一时节直使各自口径，不混淆主客三门判据', async () => {
    const res = await calculate('taiyi', {
      question: '夏至后时计直使辨析',
      taiyi: { scope: 'hour', date: '2026-06-22T01:00:00Z' },
    });
    assert.match(res.prompt.text, /门将阴阳和（240周积数对照，主客宫位与三门判据依此口径）/);
    assert.match(res.prompt.text, /【时计直门（卷一时节法）】/);
    assert.match(res.prompt.text, /时节法按杜门直使/);
    assert.match(res.prompt.text, /上文盘面与下文三门具否判据均依积数240周对照直使（休门），两法并列对照/);
  });

  test('设置中心皮肤缓存统计、单项清理与清空全部均覆盖按需图片桶 mingyu-remote-images-v1', async () => {
    const origin = 'https://assets.example';
    const buckets = new Map<string, Map<string, Response>>();
    const keyFor = (req: RequestInfo | URL) => (typeof req === 'string' ? req : req instanceof URL ? req.href : req.url);
    const cacheStorage = {
      async has(name: string) {
        return buckets.has(name);
      },
      async open(name: string) {
        let bucket = buckets.get(name);
        if (!bucket) buckets.set(name, bucket = new Map());
        return {
          async match(req: RequestInfo | URL) {
            return bucket!.get(keyFor(req))?.clone();
          },
          async put(req: RequestInfo | URL, res: Response) {
            bucket!.set(keyFor(req), res.clone());
          },
          async delete(req: RequestInfo | URL) {
            return bucket!.delete(keyFor(req));
          },
          async keys() {
            return [...bucket!.keys()].map((u) => new Request(u));
          },
        };
      },
      async delete(name: string) {
        return buckets.delete(name);
      },
    } as unknown as CacheStorage;

    const yueBody = 'yue-img';
    const shiBody = 'shi-img';
    const yueHash = createHash('sha256').update(yueBody).digest('hex');
    const shiHash = createHash('sha256').update(shiBody).digest('hex');
    const yueUrl = `${origin}/divination-themes/yue/banner.webp?asset=${yueHash}`;
    const shiUrl = `${origin}/divination-themes/shi/logo.webp?asset=${shiHash}`;

    const manifest = {
      version: 1,
      skins: [
        { id: 'yue', label: '月影', swatches: ['#111111', '#222222', '#333333'] },
        { id: 'shi', label: '时序', swatches: ['#444444', '#555555', '#666666'] },
      ],
      packages: {
        'theme:yue': { fingerprint: yueHash, bytes: yueBody.length, files: [{ path: '/divination-themes/yue/banner.webp', bytes: yueBody.length, hash: yueHash }] },
        'theme:shi': { fingerprint: shiHash, bytes: shiBody.length, files: [{ path: '/divination-themes/shi/logo.webp', bytes: shiBody.length, hash: shiHash }] },
      },
    };
    const fetcher = (async () => Response.json(manifest)) as typeof fetch;

    const imageCache = await cacheStorage.open(REMOTE_IMAGE_CACHE_NAME);
    await imageCache.put(yueUrl, new Response(yueBody, { headers: { 'content-type': 'image/webp', 'x-mingyu-verified-asset-sha256': yueHash } }));
    await imageCache.put(shiUrl, new Response(shiBody, { headers: { 'content-type': 'image/webp', 'x-mingyu-verified-asset-sha256': shiHash } }));

    const statsBefore = await getCachedPackageStats({ origin, fetcher, cacheStorage });
    assert.deepEqual(statsBefore.map((s) => s.packageId).sort(), ['theme:shi', 'theme:yue']);

    const removedYue = await deleteCachedPackage('theme:yue', { origin, fetcher, cacheStorage });
    assert.equal(removedYue, 1);
    assert.equal(await imageCache.match(yueUrl), undefined);
    assert.ok(await imageCache.match(shiUrl));

    assert.equal(await clearAllCachedPackages({ cacheStorage }), true);
    assert.equal(buckets.has(REMOTE_IMAGE_CACHE_NAME), false);
    assert.equal((await getCachedPackageStats({ origin, fetcher, cacheStorage })).length, 0);
  });
});
