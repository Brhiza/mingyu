import assert from 'node:assert/strict';
import test from 'node:test';
import { calculate, reprompt } from '../../src/core';
import { getFortuneCalendar, getMonthlyWuyunStep } from '../../src/systems/fortune/calendar';
import { scoreZiweiLayerZeroMean } from '../../src/systems/fortune/calibration';
import { buildModernActionGuide } from '../../src/systems/fortune/almanac-modern';
import { buildScenarioVerdicts } from '../../src/systems/fortune/scenarios';
import { scoreAstrolabe } from '../../src/systems/fortune/scoring/astrolabe';
import { scoreBazi } from '../../src/systems/fortune/scoring/bazi';
import { createScoreState } from '../../src/systems/fortune/scoring/state';
import { scoreZiwei } from '../../src/systems/fortune/scoring/ziwei';
import { scoreSingleCalendarDay } from '../../src/systems/fortune/timeline';

test('月运评分依据如实显示优慎净贡献和流月刑太岁', async () => {
  const getFactors = async (year: number, month: number) =>
    (await calculate('fortune', { scope: 'monthly', target: { year, month }, question: '月运如何？' })).data.overview.scoreFactors;
  const june = (await getFactors(2032, 6)).find(({ label }) => label === '本月吉凶分布均衡（优选 7 天 · 慎用 6 天）');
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
  assert.deepEqual(data.input.target, { year: 2026, month: 1, day: 15 });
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
  assert.ok(personalizedYearly.data.timeline.months.some((m: any) => Boolean(m.ziweiPalace)));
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
      ],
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
