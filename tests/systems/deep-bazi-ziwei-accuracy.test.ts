import assert from 'node:assert/strict';
import test from 'node:test';
import { baziIndependent } from '../../src/systems/bazi';
import { buildPatternRelations } from '../../src/systems/bazi/pattern-relations';
import { buildCompactFortuneDynamics, formatCompactFortuneDynamics } from '../../src/systems/bazi/fortune-compact';
import { evaluateBaziSchoolAlgorithms } from '../../src/systems/bazi/school-algorithms';
import { baziReverse } from '../../src/systems/bazi-reverse';
import { baziSynastryIndependent, buildBaziSynastryPromptMeta } from '../../src/systems/bazi-synastry';
import { detectBaziSpecialPatterns } from '../../src/systems/bazi/special-patterns';
import { buildPillarFacts } from '../../src/systems/bazi/pillars';
import { ziweiIndependent } from '../../src/systems/ziwei';
import { STAR_BRIGHTNESS } from '../../src/systems/ziwei/constants';
import { evaluateZiweiSchoolAlgorithms } from '../../src/systems/school-algorithms/ziwei';
import { digestZiwei } from '../../src/systems/situation-digest/ziwei';
import { ziweiSynastryIndependent } from '../../src/systems/ziwei-synastry';
import { renderZiweiSynastryPrompt } from '../../src/systems/ziwei-synastry-prompt';
import { baziZiweiIndependent } from '../../src/systems/bazi-ziwei';
import { alignBaziZiweiCharts } from '../../src/systems/bazi-ziwei-alignment';
import { fortune, buildFortunePromptMeta } from '../../src/systems/fortune';
import { scoreZiwei } from '../../src/systems/fortune/scoring/ziwei';
import { scoreCalendar } from '../../src/systems/fortune/scoring/calendar';
import { scoreBazi } from '../../src/systems/fortune/scoring/bazi';
import { buildDimensions } from '../../src/systems/fortune/scoring/dimensions';
import { createScoreState } from '../../src/systems/fortune/scoring/state';
import { buildFortuneDecisionFlow } from '../../src/systems/fortune/reading-flow';
import { getFortuneCalendar } from '../../src/systems/fortune/calendar';
import almanacModern from '../../src/systems/fortune/data/almanac-modern.json';
import { minglu, promptForSavedMinglu } from '../../src/systems/minglu';
import { qimenLifetime, buildQimenLifetimePromptMeta } from '../../src/systems/qimen-lifetime';

test('P0 #1: 特殊格(专旺/从势)与金水伤官见官不触发常规破格链，不反转岁运喜忌极性', async () => {
  // 1973-01-25 02:00 壬子 癸丑 辛酉 己丑 -> 专旺格(喜土金/忌木火)
  const zw = await baziIndependent({
    birth: { year: 1973, month: 1, day: 25, clock: { kind: 'exact', hour: 2, minute: 0, second: 0 }, timezone: 8 },
    gender: 'male',
    question: '看大运走势',
    referenceTime: '2026-06-01T12:00:00+08:00',
  });
  const zwChart = zw.data.chart!;
  assert.equal(zwChart.patternOverview.pattern, '专旺格');
  const zwRel = buildPatternRelations(zwChart);
  assert.equal(zwRel.conflictChains.length, 0);
  const zwComp = buildCompactFortuneDynamics({
    chart: zwChart,
    fortune: zw.data.fortune!,
    patternRelations: zwRel,
    question: '未来几年运势和一生大运？',
    referenceTime: '2026-06-01T12:00:00+08:00',
  });
  const zwText = formatCompactFortuneDynamics(zwComp);
  assert.doesNotMatch(zwText, /甲寅.*补药救格/);
  assert.doesNotMatch(zwText, /己未.*引动病灶/);

  // 1970-05-25 02:00 庚戌 辛巳 乙巳 丁丑 -> 从势格(喜火土金/忌水木)
  const cs = await baziIndependent({
    birth: { year: 1970, month: 5, day: 25, clock: { kind: 'exact', hour: 2, minute: 0, second: 0 }, timezone: 8 },
    gender: 'male',
    question: '看大运走势',
    referenceTime: '2026-06-01T12:00:00+08:00',
  });
  const csChart = cs.data.chart!;
  assert.equal(csChart.patternOverview.pattern, '从势格');
  assert.equal(buildPatternRelations(csChart).conflictChains.length, 0);
});

test('P0 #2: 金水伤官见官与身强印格见财豁免后，格局成败与格局派流派评估保持一致不再自相矛盾', async () => {
  // 金水伤官见官: 1983-12-28 02:00 癸亥 甲子 庚寅 丁丑
  const js = await baziIndependent({
    birth: { year: 1983, month: 12, day: 28, clock: { kind: 'exact', hour: 2, minute: 0, second: 0 }, timezone: 8 },
    gender: 'male',
    question: '看格局',
    prompt: { schools: ['geju'] },
  });
  const jsChart = js.data.chart!;
  assert.equal(jsChart.patternEvidence.decision?.status, '成格');
  assert.equal(jsChart.patternEvidence.decision?.breakers.some((b) => b.label === '伤官见官'), false);
  assert.equal(buildPatternRelations(jsChart).conflictChains.some((c) => c.conflict === '伤官见官'), false);
  const jsGeju = evaluateBaziSchoolAlgorithms(jsChart, ['geju'])[0]!;
  assert.doesNotMatch(jsGeju.structuredVerdict!.stance, /破格待救/);
  assert.ok((jsGeju.structuredVerdict!.score ?? 0) >= 68);

  // 身强印格见财: 1982-01-10 10:00 辛酉 辛丑 癸巳 丁巳
  const sy = await baziIndependent({
    birth: { year: 1982, month: 1, day: 10, clock: { kind: 'exact', hour: 10, minute: 0, second: 0 }, timezone: 8 },
    gender: 'male',
    question: '看格局',
    prompt: { schools: ['geju'] },
  });
  const syChart = sy.data.chart!;
  assert.equal(syChart.patternEvidence.decision?.status, '成格');
  assert.equal(syChart.patternEvidence.decision?.breakers.some((b) => b.label === '财星破印'), false);
  const syGeju = evaluateBaziSchoolAlgorithms(syChart, ['geju'])[0]!;
  assert.doesNotMatch(syGeju.structuredVerdict!.stance, /破格/);
});

test('P1 #3 & P2 #19: 盲派纯宾位墓库冲不标主位开财官库且丑未不重复计分；乙未乙酉拱贵兼拱天乙', async () => {
  // 1988-10-15 10:00 戊辰 壬戌 癸卯 丁巳 (辰戌冲仅在年月宾位)
  const guestTomb = await baziIndependent({
    birth: { year: 1988, month: 10, day: 15, clock: { kind: 'exact', hour: 10, minute: 0, second: 0 }, timezone: 8 },
    gender: 'male',
    question: '看盲派',
    prompt: { schools: ['mangpai'] },
  });
  const mp1 = evaluateBaziSchoolAlgorithms(guestTomb.data.chart!, ['mangpai'])[0]!;
  assert.doesNotMatch(mp1.structuredVerdict!.stance, /主位开财官库做功/);

  // 1985-07-15 10:00 乙丑 癸未 乙卯 辛巳 (年月丑未冲+刑不重复开库)
  const chouWei = await baziIndependent({
    birth: { year: 1985, month: 7, day: 15, clock: { kind: 'exact', hour: 10, minute: 0, second: 0 }, timezone: 8 },
    gender: 'male',
    question: '看盲派',
    prompt: { schools: ['mangpai'] },
  });
  const mp2 = evaluateBaziSchoolAlgorithms(chouWei.data.chart!, ['mangpai'])[0]!;
  const openLine = mp2.findings.find((f) => f.includes('开库：')) ?? '';
  assert.equal(openLine.split('年支丑').length - 1, 1);

  // P2 #19: 乙未日乙酉时拱申，申为乙之天乙贵人
  const gg = detectBaziSpecialPatterns(buildPillarFacts({ year: '甲子', month: '丙寅', day: '乙未', hour: '乙酉' }))
    .find((m) => m.id === 'gong-gui');
  assert.ok(gg?.basis.includes('天乙贵人'));
});

test('P1 #4: bazi-reverse 中国历史夏令时说明正确插值起止钟表，不泄露字面量变量名', () => {
  const rev = baziReverse({
    pillars: { year: '丙寅', month: '甲午', day: '庚寅', hour: '辛巳' },
    startYear: 1986,
    endYear: 1986,
    applyChinaDst: true,
  });
  const dst = rev.data.candidates[0]?.chinaDst;
  assert.ok(dst?.inDst);
  assert.doesNotMatch(dst.note, /dstWallStart|dstWallEnd/);
  assert.ok(dst.note.includes(dst.dstWallStart));
  assert.ok(dst.note.includes(dst.dstWallEnd));
  assert.doesNotMatch(rev.prompt.text, /dstWallStart|dstWallEnd/);
});

test('P1 #5, #6 & #98 #12/#13: bazi-synastry 岁运提示展示干支与综合喜忌、日柱前缀正确、PromptMeta 精准', async () => {
  const syn = await baziSynastryIndependent({
    person1: { year: 1990, month: 5, day: 15, clock: { kind: 'exact', hour: 10, minute: 0, second: 0 }, timezone: 8, gender: 'male', name: '甲男' },
    person2: { year: 1992, month: 8, day: 20, clock: { kind: 'exact', hour: 14, minute: 0, second: 0 }, timezone: 8, gender: 'female', name: '乙女' },
    relationship: 'general',
    referenceTime: '2026-06-01T12:00:00+08:00',
    syncYears: { startYear: 2026, endYear: 2028 },
    question: '看合盘',
  });
  assert.match(syn.prompt.text, /地支金属忌神，综合中性/);
  assert.doesNotMatch(syn.prompt.text, /日支天干同干/);
  assert.match(syn.prompt.text, /日柱天干同干/);
  assert.equal(syn.promptMeta.uncertainTime, false);
  assert.equal(syn.promptMeta.isPaginated, false);

  const synUnknown = await baziSynastryIndependent({
    person1: { year: 1990, month: 5, day: 15, clock: { kind: 'unknown' }, timezone: 8, gender: 'male' },
    person2: { year: 1992, month: 8, day: 20, clock: { kind: 'exact', hour: 14, minute: 0, second: 0 }, timezone: 8, gender: 'female' },
    relationship: 'general',
    question: '看合盘',
  });
  assert.equal(synUnknown.promptMeta.uncertainTime, true);
  assert.equal(synUnknown.promptMeta.isPaginated, false);
  assert.equal(buildBaziSynastryPromptMeta(synUnknown.data).isPaginated, false);
});

test('P1 #7, #8, #9, #10 & P2 #22, #23: 紫微太阳午庙酉平、飞星对宫化忌扣分、局势摘要虚岁与童限、中性盘不输出0-0岁大限', async () => {
  // #7: 太阳午=庙, 太阳酉=平
  assert.equal(STAR_BRIGHTNESS.太阳[4], '庙');
  assert.equal(STAR_BRIGHTNESS.太阳[7], '平');
  const sunYou = await ziweiIndependent({
    birth: { year: 1990, month: 5, day: 16, clock: { kind: 'exact', hour: 16, minute: 0, second: 0 }, timezone: 8 },
    gender: 'male',
    question: '看命盘',
  });
  const ming = 'natal' in sunYou.data ? sunYou.data.natal.palaces.find((p) => p.name === '命宫') : undefined;
  assert.equal(ming?.majorStars.find((s) => s.name === '太阳')?.brightness, '平');

  // #8: 飞星派不再给对宫化忌加分
  const fxChart = await ziweiIndependent({
    birth: { year: 1990, month: 5, day: 1, clock: { kind: 'exact', hour: 0, minute: 0, second: 0 }, timezone: 8 },
    gender: 'male',
    question: '飞星派',
    prompt: { schools: ['feixing'] },
  });
  assert.ok('natal' in fxChart.data);
  const fxEval = evaluateZiweiSchoolAlgorithms(fxChart.data, ['feixing'])[0]!;
  assert.ok(fxEval.structuredVerdict!.riskSignals.some((s) => s.includes('对宫化忌冲本宫')));
  assert.match(fxEval.structuredVerdict!.stance, /对宫化忌冲本宫/);
  assert.ok((fxEval.structuredVerdict!.score ?? 100) < 80);

  // #9 & #22: 局势摘要正确输出虚岁及童限标签，流派算法在童限标「童限」
  const adult = await ziweiIndependent({
    birth: { year: 1995, month: 6, day: 15, clock: { kind: 'exact', hour: 12, minute: 0, second: 0 }, timezone: 8 },
    gender: 'male',
    referenceTime: '2026-06-15T12:00:00+08:00',
    question: '看流年',
  });
  const adultDigest = digestZiwei(adult.data as any).join('\n');
  assert.match(adultDigest, /32虚岁/);

  const child = await ziweiIndependent({
    birth: { year: 2025, month: 6, day: 15, clock: { kind: 'exact', hour: 12, minute: 0, second: 0 }, timezone: 8 },
    gender: 'male',
    referenceTime: '2025-07-01T12:00:00+08:00',
    question: '看童限',
  });
  const childDigest = digestZiwei(child.data as any).join('\n');
  assert.match(childDigest, /童限/);
  assert.doesNotMatch(childDigest, /大限/);
  assert.ok('natal' in child.data);
  const childSchool = evaluateZiweiSchoolAlgorithms(child.data, ['sanhe'])[0]!;
  assert.ok(childSchool.findings.some((f) => f.includes('童限(')));

  // #10: 无性别中性盘开启 includeTimeline 不生成 0-0 岁大限
  const neutral = await ziweiIndependent({
    birth: { year: 1995, month: 6, day: 15, clock: { kind: 'exact', hour: 12, minute: 0, second: 0 }, timezone: 8 },
    includeTimeline: true,
    question: '看命盘',
  });
  assert.ok('natal' in neutral.data);
  assert.equal(neutral.data.decadalTimeline, undefined);
  assert.doesNotMatch(neutral.prompt.text, /0–0岁/);

  // #98 #12/#13: ziwei-synastry uncertainTime & isPaginated (single-page shichen -> nextOffset === null -> isPaginated === false)
  const zwSyn = await ziweiSynastryIndependent({
    person1: { birth: { year: 1990, month: 5, day: 15, clock: { kind: 'shichen', index: 5 }, timezone: 8 }, gender: 'male' },
    person2: { birth: { year: 1992, month: 8, day: 20, clock: { kind: 'exact', hour: 14, minute: 0, second: 0 }, timezone: 8 }, gender: 'female' },
    question: '合盘',
  });
  assert.equal(zwSyn.promptMeta.uncertainTime, true);
  assert.equal(zwSyn.data.comparison?.page.nextOffset, null);
  assert.equal(zwSyn.promptMeta.isPaginated, false);

  // #23: ziwei-synastry-prompt respects sameBranch=false
  const zwExact = await ziweiSynastryIndependent({
    person1: { birth: { year: 1990, month: 5, day: 15, clock: { kind: 'exact', hour: 10, minute: 0, second: 0 }, timezone: 8 }, gender: 'male' },
    person2: { birth: { year: 1992, month: 8, day: 20, clock: { kind: 'exact', hour: 14, minute: 0, second: 0 }, timezone: 8 }, gender: 'female' },
    syncYears: { startYear: 2026, endYear: 2026 },
    question: '合盘',
  });
  const mutated = structuredClone(zwExact.data);
  if (mutated.annualSync?.years[0]?.status === 'ok') {
    mutated.annualSync.years[0].yearlyOverlap.sameBranch = false;
  }
  const renderedDiffBranch = renderZiweiSynastryPrompt(mutated, '合盘', undefined).text;
  assert.doesNotMatch(renderedDiffBranch, /太岁同临/);
  assert.match(renderedDiffBranch, /流年互落/);
});

test('P1 #11-#15 & P2 #24-#27 & #98 #13: Fortune 极性/单调性/证据分层/周节奏/阈值与元数据全部修复', async () => {
  // #11: 紫微流日入疾厄宫(palaceScore=-2)对 health 维度为负向极化
  const dailyCal = getFortuneCalendar(2026, 6, 15);
  const zwState = createScoreState('daily');
  scoreZiwei({
    scope: 'daily',
    calendar: dailyCal,
    ziwei: {
      dailyPalace: '疾厄',
      dailyMutagens: [],
      monthlyPalace: '命宫',
      monthlyMutagens: [],
      yearlyPalace: '官禄',
      yearlyMutagens: [],
    },
  }, zwState);
  assert.ok(zwState.dimPolar.health < 0);

  // #12: 年运 4旺+6谨 (offset=-1) 不落入 good 分支
  const calState = createScoreState('yearly');
  const yearlyCal = getFortuneCalendar(2026, 1, 1);
  const fakeMonths = [
    ...Array.from({ length: 4 }, (_, i) => ({ monthIndex: i + 1, jieName: '立春', sampleTime: '', startDate: '', endDate: '', monthGanZhi: '庚寅', score: 82, trend: '旺' as const, note: '' })),
    ...Array.from({ length: 6 }, (_, i) => ({ monthIndex: i + 5, jieName: '小暑', sampleTime: '', startDate: '', endDate: '', monthGanZhi: '乙未', score: 55, trend: '谨' as const, note: '' })),
    ...Array.from({ length: 2 }, (_, i) => ({ monthIndex: i + 11, jieName: '大雪', sampleTime: '', startDate: '', endDate: '', monthGanZhi: '庚子', score: 70, trend: '平' as const, note: '' })),
  ];
  scoreCalendar({ scope: 'yearly', calendar: yearlyCal, yearlyMonths: fakeMonths }, calState);
  const lpFactor = calState.factors.find((f) => f.label.includes('全年'));
  assert.ok(lpFactor);
  assert.equal(lpFactor.sentiment, 'caution');
  assert.match(lpFactor.label, /波动转折月较多/);

  // #13: 2026-06-05 (牛宿凶) 归入 caution，不落入 support
  const oxDay = await fortune({ scope: 'daily', target: { year: 2026, month: 6, day: 5 }, question: '今日运势' });
  const oxFactor = oxDay.data.overview.scoreFactors.find((f) => f.label.includes('牛宿'));
  assert.equal(oxFactor?.sentiment, 'caution');
  const flow = buildFortuneDecisionFlow(oxDay.data, { isCurrentTarget: true });
  assert.equal(flow.evidenceGroups.support.some((g) => g.label.includes('牛宿')), false);
  const flowOnlyOx = buildFortuneDecisionFlow(
    { ...oxDay.data, overview: { ...oxDay.data.overview, scoreFactors: [oxFactor!] } },
    { isCurrentTarget: true },
  );
  assert.ok(flowOnlyOx.evidenceGroups.caution.some((g) => g.label.includes('牛宿')));
  assert.equal(flowOnlyOx.evidenceGroups.support.some((g) => g.label.includes('牛宿')), false);

  // #14: 月运周节奏 tone='caution' 不配正向 focus 文案
  const jan2026 = await fortune({ scope: 'monthly', target: { year: 2026, month: 1 }, question: '本月运势' });
  const janFlow = buildFortuneDecisionFlow(jan2026.data, { isCurrentTarget: false });
  for (const card of janFlow.rhythmCards) {
    if (card.tone === 'caution') {
      assert.doesNotMatch(card.focus, /适合集中安排重点/);
    }
  }

  // #15: BaZi shensha 单调性：命中吉神/中性神煞不再低于空数组
  const runBaziScore = (shenshaHits: string[]) => {
    const st = createScoreState('daily');
    scoreBazi({
      scope: 'daily',
      calendar: dailyCal,
      bazi: {
        natalPillars: { year: '庚午', month: '辛巳', day: '甲寅', hour: '己巳' },
        dayMaster: '甲',
        dayMasterElement: '木',
        strengthStatus: '中和',
        pattern: '正印格',
        useful: '火',
        favorableWuxing: ['火', '木'],
        unfavorableWuxing: ['金'],
        flowYearGanZhi: '丙午',
        flowMonthGanZhi: '甲午',
        flowDayGanZhi: '丙寅',
        flowTenGods: { year: '食神', month: '比肩', day: '食神' },
        interactions: [],
        pillarHits: [],
        shenshaHits,
      },
    }, st);
    return st.totalDelta;
  };
  const baseDelta = runBaziScore([]);
  const neutralDelta = runBaziScore(['华盖']);
  const yimaDelta = runBaziScore(['驿马']);
  assert.ok(neutralDelta >= baseDelta);
  assert.ok(yimaDelta > baseDelta);

  // #24: dimensions score===62 一致落入「平」与中性文案
  const dims62 = buildDimensions(62, createScoreState('daily'), false).dimensions;
  assert.equal(dims62[0]!.trend, '平');
  assert.doesNotMatch(dims62[0]!.summary, /偏多|压力|易有波动|防/);

  // #27: almanac-modern.json 不含虚构星宿「文」
  assert.equal(almanacModern.starActions[0]!.stars.includes('文'), false);

  // #25 & #98 #13: fortune 未知时辰 promptMeta.uncertainTime=true 且无重复「时辰未定，时辰未定」
  const unkFortune = await fortune({
    scope: 'daily',
    target: { year: 2026, month: 6, day: 15 },
    birth: { year: 1990, month: 5, day: 15, clock: { kind: 'unknown' }, timezone: 8 },
    question: '今天运势',
  });
  assert.equal(unkFortune.promptMeta.uncertainTime, true);
  assert.equal(buildFortunePromptMeta({ birth: { year: 1990, month: 5, day: 15, clock: { kind: 'unknown' }, timezone: 8 } }).uncertainTime, true);
  assert.doesNotMatch(unkFortune.prompt.text, /时辰未定（按多候选参考），时辰未定/);
});

test('P1 #16, #17, #18 & P2 #28, #29 & #98 #6/#13: bazi-ziwei / minglu / qimen-lifetime 全部修复', async () => {
  // #16: ziweiSynergy 互补分支可达（不再被 patternResonance 吞掉）
  const bz1990 = await baziZiweiIndependent({
    birth: { year: 1990, month: 5, day: 15, clock: { kind: 'exact', hour: 23, minute: 30, second: 0 }, timezone: 8 },
    gender: 'male',
    referenceTime: '1991-06-15T12:00:00+08:00',
    question: '合参分析',
  });
  // #18: 童限不被误标为大限
  assert.doesNotMatch(bz1990.prompt.text, /紫微大限[甲乙丙丁戊己庚辛壬癸]/);
  assert.match(bz1990.prompt.text, /紫微童限/);
  assert.match(bz1990.prompt.text, /紫微运限定位：童限（1991-06-15）/);
  assert.doesNotMatch(bz1990.prompt.text, /大限（1991-06-15）/);

  // #16: direct check on crossSystemBalance
  const bal = bz1990.data.corroboration?.crossSystemBalance;
  assert.ok(bal);
  assert.ok(bal.complements.some((c) => c.topic.includes('紫微成格')));

  // #28: bazi-ziwei unknown time + referenceTime -> hasTiming: true
  const bzUnk = await baziZiweiIndependent({
    birth: { year: 1990, month: 5, day: 15, clock: { kind: 'unknown' }, timezone: 8 },
    gender: 'male',
    referenceTime: '2026-06-15T12:00:00+08:00',
    question: '合参',
  });
  assert.equal(bzUnk.promptMeta.hasTiming, true);

  // #29: exact-birth alignment rejects civil vs true-solar mismatch
  const alignedMismatch = alignBaziZiweiCharts(
    { chart: { basis: { utcTimestamp: Date.parse('1990-05-15T04:00:00Z'), timeStandard: 'civil' } } },
    { basis: { utcDateTime: '1990-05-15T04:00:00.000Z', timeStandard: 'true-solar', longitude: 116.4 } },
  );
  assert.equal(alignedMismatch.kind, 'incompatible');

  // #17: minglu 不重复输出同瞬岁运
  const ml = await minglu({
    birth: { year: 1990, month: 5, day: 15, clock: { kind: 'exact', hour: 10, minute: 30, second: 0 }, timezone: 8 },
    gender: 'male',
    referenceTime: '2026-06-15T12:00:00+08:00',
    question: '看综合运势',
    currentTime: '2026-06-15T04:00:00.000Z',
  });
  assert.equal(ml.prompt.text.split('同瞬岁运 北京时间 2026-06-15 12:00:00：').length - 1, 1);

  // #98 #6: minglu unknown-time -> hasTiming: false; timingMode='natal' preserved across saved reprompt
  const mlUnk = await minglu({
    birth: { year: 1990, month: 5, day: 15, clock: { kind: 'unknown' }, timezone: 8 },
    gender: 'male',
    question: '看命盘',
    currentTime: '2026-06-15T04:00:00.000Z',
  });
  assert.equal(mlUnk.promptMeta.uncertainTime, true);
  assert.equal(mlUnk.promptMeta.hasTiming, false);

  const mlNatalInput = {
    birth: { year: 1990, month: 5, day: 15, clock: { kind: 'exact' as const, hour: 10, minute: 30, second: 0 }, timezone: 8 },
    gender: 'male' as const,
    question: '看本命性格',
    currentTime: '2026-06-15T04:00:00.000Z',
  };
  const mlNatal = await minglu(mlNatalInput, undefined, { timingMode: 'natal' });
  assert.equal(mlNatal.promptMeta.hasTiming, false);
  const { question: _q, currentTime: ct, ...mlSource } = mlNatalInput;
  const mlReplayed = await promptForSavedMinglu(mlNatal.data, mlSource, '看本命性格', undefined, undefined, ct);
  assert.equal(mlReplayed.promptMeta.hasTiming, false);

  // #98 #13: qimen-lifetime timingMode='natal' -> hasTiming: false
  const ql = await qimenLifetime(
    {
      birth: { year: 1990, month: 5, day: 15, hour: 10, minute: 30, second: 0, timezone: 8 },
      gender: 'male',
      question: '看本命终身局',
    },
    '2026-06-15T04:00:00.000Z',
    { timingMode: 'natal' },
  );
  assert.equal(ql.promptMeta.hasTiming, false);
  assert.equal(buildQimenLifetimePromptMeta(ql.data, undefined, undefined, 'natal').hasTiming, false);
  assert.equal(buildQimenLifetimePromptMeta(ql.data, undefined, undefined, 'auto').hasTiming, true);
});
