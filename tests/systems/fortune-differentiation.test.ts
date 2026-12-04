import assert from 'node:assert/strict';
import test from 'node:test';
import { calculate } from '../../src/core';
import {
  buildDayPeriodRhythm,
  buildScenarioVerdicts,
  buildSevenDayBarPoints,
  findBestDaysForScenario,
} from '../../src/systems/fortune/scenarios';
import { buildDailyHoursTimeline } from '../../src/systems/fortune/timeline';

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
      const trends = new Set(res.data.timeline.months.map((m: any) => m.trend));
      assert.ok(Math.max(...mScores) - Math.min(...mScores) >= 18, `通用年运12流月极差应>=18，实际 ${mScores.join(',')}`);
      assert.ok(trends.has('旺') && trends.has('谨'), `通用年运12流月应同时含旺与谨，实际 ${[...trends].join(',')}`);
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
