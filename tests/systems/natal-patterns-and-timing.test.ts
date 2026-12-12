import assert from 'node:assert/strict';
import { test, describe } from 'node:test';
import { baziIndependent } from '../../src/systems/bazi';
import { buildPatternRelations, buildClimateUrgencyNote } from '../../src/systems/bazi/pattern-relations';
import { buildCompactFortuneDynamics, formatCompactFortuneDynamics } from '../../src/systems/bazi/fortune-compact';
import { evaluateBaziSchoolAlgorithms } from '../../src/systems/bazi/school-algorithms';
import { baziReverse, searchBaziDates } from '../../src/systems/bazi-reverse';
import { baziSynastryIndependent, buildBaziSynastryPromptMeta } from '../../src/systems/bazi-synastry';
import { detectBaziSpecialPatterns } from '../../src/systems/bazi/special-patterns';
import { buildPillarFacts, buildPillarFact, calculateBaziPillars } from '../../src/systems/bazi/pillars';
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
import { calculate, reprompt } from '../../src/core';
import { applyBranchFormationAvoidPenalty, evaluateNatalInteractions, evaluateWuxingAlignment, type FortuneSignal } from '../../src/systems/bazi/cycle-signals';
import { evaluateSpousePalaceDeep, evaluateUsefulGodComplementarity } from '../../src/systems/bazi/direction-coverage';
import { buildBaziDynamicTriggers, formatBaziDynamicTriggers, formatBaziLayerMatrix } from '../../src/systems/bazi/dynamic-triggers';
import { buildNatalDirections, buildNatalPatterns } from '../../src/systems/bazi/natal-analysis';
import { buildPatternEvidence } from '../../src/systems/bazi/pattern-evidence';
import { determineUsefulGod, formatUsefulGod } from '../../src/systems/bazi/useful-god';
import { ensureClimateRulesLoaded } from '../../src/systems/bazi/climate';
import { buildEvidenceCard } from '../../src/systems/hecan/evidence';
import { type HecanComputedEntry } from '../../src/systems/hecan/meta';
import { enrichPersonalBaziSummary } from '../../src/systems/fortune/subsystems';
import { buildDayMasterStrength } from '../../src/systems/bazi/strength';
import { buildExtremePattern } from '../../src/systems/bazi/extreme';
import { buildZiweiAstrolabe, buildZiweiHoroscope } from '../../src/systems/ziwei/index';
import { stemTombs } from '../../src/systems/qimen/palace';
import { buildFortuneEvidence } from '../../src/systems/bazi/fortune-evidence';
import { summarizeClimateDecision } from '../../src/systems/bazi/climate-decision';
import { buildBaziTopicFocusBlock } from '../../src/systems/bazi/topic-focus';
import { webExamples } from '../../src/web/web-examples';
import { buildZiweiFocusPalaceSummary, formatZiweiFocusPalaceSummary } from '../../src/systems/ziwei-flying';
import { buildDispositorChain, formatDispositorChain, summarizeCoreHouseRulers, scoreClassicalDignity } from '../../src/systems/astrology/dignities';
import { houseDomains } from '../../src/systems/astrolabe/compact-fortune';
import { adjudicateHoraryPerfectionPath, type RenderableHoraryData } from '../../src/systems/horary/prompt';
import { summarizeYaoVerdicts } from '../../src/systems/liuyao/pattern-relations';
import { consolidateMeihuaTiming, meihua } from '../../src/systems/meihua';
import { resolveQimenMatterFocus } from '../../src/systems/situation-digest/qimen';
import { buildLiurenChainVerdict } from '../../src/systems/liuren';
import { summarizeJinkoujueActionVerdict } from '../../src/systems/jinkoujue';
import { calculateTarot, summarizeTarotCompactStructure } from '../../src/systems/tarot';
import { calculateLenormand, summarizeLenormandSpreadInsights } from '../../src/systems/lenormand';
import { analyzeRunesBalance } from '../../src/systems/runes';
import { summarizeZiweiCardsBalance, ziweiCards } from '../../src/systems/ziwei-cards';
import { summarizeYapaiTrend } from '../../src/systems/yapai';
import worker from '../../src/worker';
import { calculateAstroProfection } from '../../src/systems/astrology/advanced';
import { embeddedEphemeris } from '../../src/systems/astrology/ephemeris';
import { jdToUtcIso, shortestArcDegrees, timestampToJulianDay, zodiacSignIndex } from '../../src/systems/astronomy/ephemeris';
import { calculateAstrolabeIndependentData, renderAstrolabeIndependentData } from '../../src/systems/astrolabe';
import { calculateAstrolabeFlowHighlights } from '../../src/systems/astrolabe-flow';
import { calculateFullHecan } from '../../src/systems/hecan/index';
import { calculateHoraryData } from '../../src/systems/horary';
import { getSuyaoYearMansion } from '../../src/systems/suyao';
import { calculateVedicData } from '../../src/systems/vedic';
import { evaluateGochara, relativeHouse } from '../../src/systems/vedic/dosha';

const climateRules = await ensureClimateRulesLoaded();

describe("natal patterns and timing", () => {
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
    assert.match(adultDigest, /虚岁32岁/);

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


  function evaluateChart(
    names: { year: string; month: string; day: string; hour: string },
    commanderStem: string,
    currentJieqi: string,
  ) {
    const pillars = buildPillarFacts(names);
    const nat = buildNatalPatterns(pillars, commanderStem, 'standard');
    const patternEvidence = buildPatternEvidence(pillars, nat.patternOverview, commanderStem, nat.strength.status);
    const dir = buildNatalDirections(pillars, nat, commanderStem, currentJieqi, climateRules);
    const usefulGod = determineUsefulGod({
      pillars,
      ...nat,
      ...dir,
      patternEvidence,
      monthCommander: { stem: commanderStem },
    });
    return { pillars, ...nat, ...dir, patternEvidence, usefulGod };
  }

  test('八字深层算法：四库墓/库区分、开闭状态、用神真假神清浊与忌神受制', () => {
    // 1) 库 vs 墓区分与闭库/透干自开/刑冲开库/过冲损根
    // 1990-05-15 14:30: 庚午 辛巳 庚辰 癸未 (辰为水库/戊己湿土，未为木库/乙木；时透癸水->辰透干自开；巳月水休囚未透则按墓/库区分)
    const treasuryChart = evaluateChart(
      { year: '庚午', month: '辛巳', day: '庚辰', hour: '癸未' },
      '丙',
      '立夏',
    );
    assert.ok(treasuryChart.usefulGod.storehouseProfile, '应生成四库墓库剖面');
    const chenEntry = treasuryChart.usefulGod.storehouseProfile.entries.find((e) => e.position === 'day' && e.branch === '辰');
    assert.ok(chenEntry, '日支辰应记录在四库墓库剖面');
    assert.equal(chenEntry.role, '库', '时干癸水透干且水入辰库，应定为库');
    assert.equal(chenEntry.openState, '透干自开', '辰藏癸透于时干且原局无戌冲，应为透干自开');

    // 过冲损根：日时逢辰戌双冲（原局辰被两戌夹冲/多处刑冲）
    const overClashed = evaluateChart(
      { year: '甲戌', month: '壬申', day: '甲辰', hour: '甲戌' },
      '庚',
      '立秋',
    );
    const chenOver = overClashed.usefulGod.storehouseProfile?.entries.find((e) => e.position === 'day' && e.branch === '辰');
    assert.equal(chenOver?.openState, '过冲损根', '两戌冲一辰（>=2 处冲）应判为过冲损根');

    // 2) 用神真假神、清浊与忌神受制
    assert.ok(treasuryChart.usefulGod.clarityProfile, '应生成用神成色（真假/清浊/忌神受制）剖面');
    const fullText = formatUsefulGod(treasuryChart.usefulGod);
    const compactText = formatUsefulGod(treasuryChart.usefulGod, { compact: true });
    assert.match(fullText, /用神成色：/u);
    assert.match(fullText, /四库墓库：/u);
    assert.doesNotMatch(compactText, /用神成色：/u, 'compact 模式不应破坏压缩比');
    assert.doesNotMatch(compactText, /四库墓库：/u);

    // 虚浮无根 vs 真神得用对比
    const rootedChart = evaluateChart(
      { year: '甲寅', month: '丙寅', day: '戊戌', hour: '丁巳' },
      '甲',
      '立春',
    );
    assert.equal(rootedChart.usefulGod.clarityProfile?.truthStatus, '真神得用');
  });

  test('八字辅助宫位三口径（传统/过宫/紫微同步）精度与 full/compact 门控', async () => {
    const birth = {
      calendar: 'solar' as const,
      year: 1990,
      month: 5,
      day: 15,
      clock: { kind: 'exact' as const, hour: 14, minute: 30, second: 0 },
      timezone: 8,
    };
    const [trad, solarPos, ziweiSync, compactRes, fullRes] = await Promise.all([
      calculateBaziPillars(birth, 'male', { mingGongMethod: 'traditional' }),
      calculateBaziPillars(birth, 'male', { mingGongMethod: 'solar-position' }),
      calculateBaziPillars(birth, 'male', { mingGongMethod: 'ziwei-sync' }),
      calculate('bazi', { birth, gender: 'male', question: '辅助宫位三口径核验', prompt: { detailMode: 'compact' } }),
      calculate('bazi', { birth, gender: 'male', question: '辅助宫位三口径核验', prompt: { detailMode: 'full' } }),
    ]);

    assert.ok(trad.extraPalaces.mingGongCalibers);
    assert.equal(trad.extraPalaces.mingGong.ganZhi, trad.extraPalaces.mingGongCalibers.traditional.ganZhi);
    assert.equal(solarPos.extraPalaces.mingGong.ganZhi, trad.extraPalaces.mingGongCalibers.solarPosition.ganZhi);
    assert.equal(ziweiSync.extraPalaces.mingGong.ganZhi, trad.extraPalaces.mingGongCalibers.ziweiSync.ganZhi);
    assert.equal(ziweiSync.extraPalaces.shenGong.ganZhi, trad.extraPalaces.mingGongCalibers.ziweiSyncShenGong.ganZhi);
    assert.match(fullRes.prompt.text, /【辅助宫位（命宫\/身宫\/胎元\/胎息）】/u);
    assert.match(fullRes.prompt.text, /命宫三口径对照/u);
    assert.doesNotMatch(compactRes.prompt.text, /【辅助宫位（命宫\/身宫\/胎元\/胎息）】/u);
  });

  test('岁运动态作用：双向三合/三会喜忌翻转、岁运天克地冲与四库开闭定性', () => {
    const pillars = buildPillarFacts({ year: '戊戌', month: '戊午', day: '甲辰', hour: '癸酉' });
    const evalSig = (gz: string, favList: string[], unfavList: string[], dayunBranch?: string): FortuneSignal => {
      const pillar = buildPillarFact(gz, '甲');
      const fav = new Set(favList);
      const unfav = new Set(unfavList);
      const { tag, score } = evaluateWuxingAlignment(pillar, fav, unfav);
      const clashTags = evaluateNatalInteractions(pillar, pillars, fav, unfav, true, true, true, dayunBranch);
      const signal: FortuneSignal = {
        ganZhi: gz,
        tenGod: pillar.tenGod,
        wuxingTag: tag,
        favorableScore: score,
        triggersRemedy: false,
        triggersPathogen: false,
        remedyTag: '',
        pathogenTag: '',
        clashTags,
      };
      applyBranchFormationAvoidPenalty(signal, pillar, fav, unfav, true);
      return signal;
    };

    // 情景A（喜支合忌）：喜木、忌火 -> 甲寅年木喜(+2)，与原局午、戌三合忌神火局，应标注合忌火且分数扣减
    const sigA = evalSig('甲寅', ['木', '水'], ['火', '土']);
    assert.match(sigA.wuxingTag, /合忌火/u);
    assert.ok(sigA.favorableScore < 2, `喜支合忌分值应 < 2，实际 ${sigA.favorableScore}`);
    assert.ok(sigA.clashTags.some((t) => t.includes('天干透喜·地支合忌')));

    // 情景B（忌支合喜）：忌木、喜火 -> 戊寅年全忌(-2)，与原局午、戌三合喜神火局，应标注合喜火且分数回升
    const sigB = evalSig('戊寅', ['火'], ['木', '土']);
    assert.match(sigB.wuxingTag, /合喜火/u);
    assert.ok(sigB.favorableScore > -2, `忌支合喜分值应 > -2，实际 ${sigB.favorableScore}`);
    assert.ok(sigB.clashTags.some((t) => t.includes('忌支合化喜局')));

    // 岁运天克地冲 + 四库开闭定性（库适度开库 vs 过冲损根 vs 墓逢冲受制）
    const pillarsStore = buildPillarFacts({ year: '庚午', month: '辛巳', day: '庚辰', hour: '癸未' });
    const triggers = buildBaziDynamicTriggers(
      pillarsStore,
      {
        dayun: buildPillarFact('壬戌', '庚'),
        year: buildPillarFact('丙辰', '庚'),
        month: buildPillarFact('戊戌', '庚'),
      },
      { favorableWuxing: ['金', '土'], unfavorableWuxing: ['水', '木', '火'] },
    );
    assert.ok(triggers.cycleYearOpposition, '壬戌大运与丙辰流年应检出岁运天克地冲/反吟');
    assert.equal(triggers.cycleYearOpposition.heavenlyControlEarthlyClash, true);
    assert.equal(triggers.cycleYearOpposition.fanyin, true);
    const chenClash = triggers.storehouseClashes.find((c) => c.position === 'day' && c.storehouse === '辰');
    assert.equal(chenClash?.tombOrTreasury, '库');
    assert.equal(chenClash?.clashSeverity, '过冲损根', '大运壬戌与流月戊戌双冲日支辰（>=2 处冲）应判过冲损根');
    const trigText = formatBaziDynamicTriggers(triggers, 2);
    assert.match(trigText, /岁运天克地冲（反吟）/u);
    assert.match(trigText, /叠冲过冲损根/u);
  });

  test('八字合盘深层能力：实根喜用互补、日支半合/暗拱与大运流年同步动婚/冲克窗口', async () => {
    // 1) 实根互补 vs 虚浮/对冲降级（p1 喜土火忌水金，p2Rooted 喜木水火 -> p1 提供 rooted 木火；p2Floating 喜水金木但 p1 忌水金且重火土 -> p2Downgraded=true 且实根互补分为负）
    const p1 = evaluateChart({ year: '丙午', month: '甲午', day: '甲寅', hour: '戊辰' }, '丁', '芒种');
    const p2Rooted = evaluateChart({ year: '壬子', month: '庚戌', day: '庚申', hour: '丙子' }, '辛', '寒露');
    const p2Floating = evaluateChart({ year: '癸巳', month: '丙午', day: '己未', hour: '壬午' }, '丁', '芒种');
    const compRooted = evaluateUsefulGodComplementarity(p1.usefulGod, p1.pillars, p2Rooted.usefulGod, p2Rooted.pillars);
    const compFloating = evaluateUsefulGodComplementarity(p1.usefulGod, p1.pillars, p2Floating.usefulGod, p2Floating.pillars);
    assert.equal(compRooted.person2Downgraded, false);
    assert.ok(compRooted.person2RootedSupplyScore > 0, '第一人对第二人应有实根正向补益');
    assert.equal(compFloating.person2Downgraded, true, '喜忌对冲且己方忌神偏重时应降级为无效互补');
    assert.ok(compFloating.person2RootedSupplyScore < compRooted.person2RootedSupplyScore);
    assert.match(compRooted.person1SupplyQuality, /有实根补益/u);

    // 2) 日支半合（申子、亥卯等）识别
    const spBanhe = evaluateSpousePalaceDeep(
      buildPillarFacts({ year: '庚午', month: '辛巳', day: '庚申', hour: '壬午' }),
      buildPillarFacts({ year: '癸酉', month: '甲子', day: '甲子', hour: '丙寅' }),
    );
    assert.equal(spBanhe.banhe?.name, '生地半合');
    assert.equal(spBanhe.banhe?.element, '水');
    assert.match(spBanhe.judgment, /生地半合/u);

    // 3) 完整合盘流年共振窗口
    const syn = await calculate('bazi-synastry', {
      person1: {
        calendar: 'solar', year: 1990, month: 5, day: 15,
        clock: { kind: 'exact', hour: 14, minute: 30, second: 0 }, timezone: 8, gender: 'male',
      },
      person2: {
        calendar: 'solar', year: 1992, month: 8, day: 12,
        clock: { kind: 'exact', hour: 10, minute: 0, second: 0 }, timezone: 8, gender: 'female',
      },
      relationship: 'marriage',
      question: '双方合盘与流年共振窗口核验',
      syncYears: { startYear: 2024, endYear: 2030 },
    });
    const annualSync = (syn.data.compatibility as { annualSync?: { years: Array<{ resonanceWindow?: string }>; syncWindowsSummary?: string } }).annualSync;
    assert.ok(annualSync);
    assert.equal(annualSync.years.length, 7);
  });

  test('四柱反推：1986–1991 中国夏令时回拨重复时段标注与立春边界精确性', () => {
    const fallbackRev = searchBaziDates({
      pillars: { year: '庚午', month: '乙酉', day: '甲申', hour: '乙丑' },
      startYear: 1990,
      endYear: 1990,
      applyChinaDst: true,
    });
    const hit = fallbackRev.candidates.find((c) => c.start.startsWith('1990-09-16'));
    assert.ok(hit, '应找到 1990-09-16 丑时候选');
    assert.equal(hit.chinaDst?.ambiguousFallback, true, '1990-09-16 01:00–02:00 跨夏令时回拨窗口应标记 ambiguousFallback');
    const rendered = baziReverse({
      pillars: { year: '庚午', month: '乙酉', day: '甲申', hour: '乙丑' },
      startYear: 1990,
      endYear: 1990,
      applyChinaDst: true,
    });
    assert.match(rendered.prompt.text, /夏令时回拨提示/u);

    // 立春秒级临界：2024 甲辰年 丙寅月 戊戌日 庚申时
    const lichunRev = searchBaziDates({
      pillars: { year: '甲辰', month: '丙寅', day: '戊戌', hour: '庚申' },
      startYear: 2024,
      endYear: 2024,
    });
    assert.ok(lichunRev.candidates.length >= 1);
    assert.equal(lichunRev.candidates[0]?.startBoundary, '节气交接');
  });

  test('多术数合参与综合运势：精要卡深层指标提取、破日封顶护栏与 CPU 预算 <10ms', async () => {
    const baziRes = await calculate('bazi', {
      birth: {
        calendar: 'solar', year: 1990, month: 5, day: 15,
        clock: { kind: 'exact', hour: 14, minute: 30, second: 0 }, timezone: 8,
      },
      gender: 'male',
      question: '八字精要卡核验',
      referenceTime: '2026-06-15T04:00:00Z',
    });
    const baziCard = buildEvidenceCard('bazi', {
      id: 'bazi',
      payload: { referenceTime: '2026-06-15T04:00:00Z' },
      result: baziRes as HecanComputedEntry['result'],
    });
    assert.match(baziCard, /用神成色：/u);
    assert.match(baziCard, /四库：/u);
    assert.match(baziCard, /三垣：/u);

    const vedicRes = await calculate('vedic', {
      birth: {
        year: 1990, month: 5, day: 15, hour: 14, minute: 30, second: 0,
        timezone: 8, latitude: 39.9, longitude: 116.4,
      },
      question: '印占精要卡核验',
      referenceTime: '2026-06-15T04:00:00Z',
    });
    const vedicCard = buildEvidenceCard('vedic', {
      id: 'vedic',
      payload: { referenceTime: '2026-06-15T04:00:00Z' },
      result: vedicRes as HecanComputedEntry['result'],
    });
    assert.match(vedicCard, /当前大运：[^｜\n]*\/[^｜\n]*\/[^｜\n]*\//u);
    assert.match(vedicCard, /八分盘强度：/u);

    // 破日高分时 capUp >= overallScore 护栏（避免五维全部反超整体分被死压在66）
    const state = createScoreState();
    state.dimPolar.career = 10;
    const { dimensions } = buildDimensions(68, state, true, undefined, '破');
    const maxDim = Math.max(...dimensions.map((d) => d.score));
    assert.ok(maxDim >= 68, `overallScore=68 的破日最高维度应 >= 68，实际 ${maxDim}`);

    // 热路径 CPU 预算 < 10ms（连跑 10 次八字单盘计算平均 < 10ms）
    const t0 = performance.now();
    for (let i = 0; i < 10; i++) {
      await calculate('bazi', {
        birth: {
          calendar: 'solar', year: 1990, month: 5, day: 15,
          clock: { kind: 'exact', hour: 14, minute: 30, second: 0 }, timezone: 8,
        },
        gender: 'male',
        question: '性能核验',
        referenceTime: '2026-06-15T04:00:00Z',
      });
    }
    const avgMs = (performance.now() - t0) / 10;
    assert.ok(avgMs < 10, `八字热态单次计算应 < 10 ms，实际 ${avgMs.toFixed(2)} ms`);

    // enrichPersonalBaziSummary 导出兼容
    const enriched = enrichPersonalBaziSummary({
      dayMaster: '庚',
      dayMasterElement: '金',
      strengthStatus: '偏弱',
      pattern: '七杀格',
      useful: '比劫',
      favorableWuxing: ['金', '土'],
      unfavorableWuxing: ['水', '木', '火'],
      natalPillars: { year: '庚午', month: '辛巳', day: '庚辰', hour: '癸未' },
      dayunGanZhi: '丁丑',
      flowYearGanZhi: '丙午',
      flowMonthGanZhi: '己亥',
      flowDayGanZhi: '丁酉',
      flowTenGods: { dayun: '正官', year: '七杀', month: '正印', day: '正官' },
      interactions: [],
      shenshaHits: [],
    }, 'daily');
    assert.equal(enriched.dayunElementMatch, 'neutral');
    assert.equal(enriched.isKongWang, true);
  });

  test('八字修复：经典炎上格/曲直格/润下格/从杀格不再被地支中余气误判为普通格', () => {
    // 经典炎上格：甲寅 丙午 丙午 甲午
    const yanShangPillars = buildPillarFacts({ year: '甲寅', month: '丙午', day: '丙午', hour: '甲午' });
    const ysStrength = buildDayMasterStrength(yanShangPillars, '丁');
    assert.equal(ysStrength.status, '极强');
    const ysExt = buildExtremePattern(yanShangPillars, ysStrength, '丁', null, null);
    assert.equal(ysExt?.candidate, '专旺格');

    // 经典润下格：壬子 辛亥 壬子 庚子
    const runXiaPillars = buildPillarFacts({ year: '壬子', month: '辛亥', day: '壬子', hour: '庚子' });
    const rxStrength = buildDayMasterStrength(runXiaPillars, '壬');
    assert.equal(rxStrength.status, '极强');

    // 经典从杀格：庚申 庚申 甲戌 庚午
    const congShaPillars = buildPillarFacts({ year: '庚申', month: '庚申', day: '甲戌', hour: '庚午' });
    const csStrength = buildDayMasterStrength(congShaPillars, '庚');
    assert.equal(csStrength.status, '极弱');
  });

  test('八字修复：立春前出生者小运虚岁按立春干支年换岁，不再少算1岁', async () => {
    const res: any = await calculate('bazi', {
      birth: {
        calendar: 'solar', year: 2000, month: 1, day: 15, timezone: 8, timeStandard: 'civil',
        clock: { kind: 'exact', hour: 12, minute: 0, second: 0 },
      },
      gender: 'male',
      referenceTime: '2000-02-10T12:00:00+08:00',
      question: '看小运虚岁',
    });
    // 2000-01-15 在立春前属 1999 己卯年；2000-02-10 在立春后属 2000 庚辰年 -> 虚岁应为 2
    assert.equal(res.data.located.smallFortune.nominalAge, 2);
  });

  test('紫微修复：闰月十六晚子时不倒退回本月、流月忠实遵循 leapMonthMode=same、春节前压平流年与运限一致', async () => {
    // 1. 闰二月十六早子 vs 晚子（split-15 + forward）
    const earlyZi = buildZiweiAstrolabe({
      solarDate: { year: 2023, month: 4, day: 6 },
      timeIndex: 0,
      gender: 'male',
      rules: { leapMonthMode: 'split-15', dayDivide: 'forward' },
    });
    const lateZi = buildZiweiAstrolabe({
      solarDate: { year: 2023, month: 4, day: 6 },
      timeIndex: 12,
      gender: 'male',
      rules: { leapMonthMode: 'split-15', dayDivide: 'forward' },
    });
    assert.equal(lateZi.earthlyBranchOfSoulPalace, earlyZi.earthlyBranchOfSoulPalace);

    // 2. leapMonthMode=same 与 split-15 的流月斗君保持各自口径一致、不强行覆盖
    const chartSame = buildZiweiAstrolabe({
      solarDate: { year: 2023, month: 4, day: 6 },
      timeIndex: 5,
      gender: 'male',
      rules: { leapMonthMode: 'same' },
    });
    const chartSplit = buildZiweiAstrolabe({
      solarDate: { year: 2023, month: 4, day: 6 },
      timeIndex: 5,
      gender: 'male',
      rules: { leapMonthMode: 'split-15' },
    });
    const hSame = buildZiweiHoroscope(chartSame, { year: 2024, month: 6, day: 15 }, 5);
    const hSplit = buildZiweiHoroscope(chartSplit, { year: 2024, month: 6, day: 15 }, 5);
    assert.notEqual(hSame.monthly.index, hSplit.monthly.index);

    // 3. 春节前（2025-01-20 属甲辰年）压平流年块首年应为 2024甲辰，与【运限】一致
    const preSpring = await calculate('ziwei', {
      birth: {
        calendar: 'solar', year: 1995, month: 6, day: 15, timezone: 8, timeStandard: 'civil',
        clock: { kind: 'exact', hour: 10, minute: 0, second: 0 },
      },
      gender: 'male',
      referenceTime: '2025-01-20T12:00:00+08:00',
      question: '今年运势怎么样',
    });
    assert.match(preSpring.prompt.text, /流年：2024甲辰/);
  });

  test('奇门修复：stemTombs 天干入墓表 庚/己/癸 与 layout.ts 口径 100% 统一', () => {
    assert.deepEqual(stemTombs['庚'], { branch: '丑', palace: 8 });
    assert.deepEqual(stemTombs['己'], { branch: '丑', palace: 8 });
    assert.deepEqual(stemTombs['癸'], { branch: '未', palace: 2 });
  });
});

describe("natal astro precompute", () => {
  test('bazi: formatBaziLayerMatrix 输出干支十神引动+刑冲合害+三合补全+墓库逢冲，buildClimateUrgencyNote 区分急迫度', () => {
    const natal = buildPillarFacts({ year: '甲辰', month: '戊辰', day: '丙寅', hour: '己亥' });
    const dayunPillar = buildPillarFact('甲戌', natal.day.gan);
    const yearPillar = buildPillarFact('庚申', natal.day.gan);
    const activeLayers = [
      { id: 'dayun' as const, ganZhi: dayunPillar.ganZhi, pillar: dayunPillar },
      { id: 'year' as const, ganZhi: yearPillar.ganZhi, pillar: yearPillar },
    ];
    const evidence = buildFortuneEvidence(natal, activeLayers);
    const matrix = formatBaziLayerMatrix(natal, activeLayers, evidence, {
      favorableWuxing: ['木', '火'],
      unfavorableWuxing: ['金', '水'],
    });
    assert.match(matrix, /大运甲戌［干甲偏印\(喜用\)\/支戌食神/);
    assert.match(matrix, /冲年柱水库|冲月柱水库/);
    assert.match(matrix, /流年庚申［干庚偏财\(忌\)\/支申偏财\(忌\)·引动财星］：.*原局日柱丙寅\[.*六冲/);

    const urgent = buildClimateUrgencyNote({
      climate: { applicability: '普通格调候候选', currentJieqi: '小寒', candidates: [{ label: '冬水寒木喜丙火暖局', status: '满足' }] },
      climateDecision: { conflicts: [] },
      usefulGod: { primaryReason: '调候', favorableWuxing: ['火'] },
    });
    assert.match(urgent, /调候急迫度：高（小寒，冬夏急候先顾调候/);

    const balanced = buildClimateUrgencyNote({
      climate: { applicability: '普通格调候候选', currentJieqi: '春分', candidates: [] },
      climateDecision: { conflicts: [] },
      usefulGod: { primaryReason: '扶抑', favorableWuxing: ['水'] },
    });
    assert.match(balanced, /调候急迫度：低\/平（春分/);
  });

  test('ziwei: buildZiweiFocusPalaceSummary 精准汇聚三方四正主吉煞、夹宫与飞入忌冲，不改 result.data', () => {
    const names = ['命宫', '兄弟', '夫妻', '子女', '财帛', '疾厄', '迁移', '仆役', '官禄', '田宅', '福德', '父母'];
    const branches = ['寅', '卯', '辰', '巳', '午', '未', '申', '酉', '戌', '亥', '子', '丑'];
    const palaces = names.map((name, index) => ({
      index,
      name,
      heavenlyStem: index === 0 ? '甲' : index === 4 ? '戊' : '丙',
      earthlyBranch: branches[index],
      isBodyPalace: index === 8,
      majorStars: index === 0 ? [{ name: '紫微', mutagen: '科' }] : index === 4 ? [{ name: '天府' }] : index === 6 ? [{ name: '破军' }] : index === 8 ? [{ name: '武曲', mutagen: '禄' }] : [],
      minorStars: index === 1 ? [{ name: '擎羊' }] : index === 11 ? [{ name: '陀罗' }] : index === 8 ? [{ name: '左辅' }] : [],
      adjectiveStars: index === 4 ? [{ name: '天马' }] : [],
      flyingTransformations: [
        { mutagen: '禄', star: '武曲', targetIndex: 8, targetName: '官禄', targetBranch: '戌', relation: index === 8 ? 'self' : 'normal' },
        { mutagen: '权', star: '破军', targetIndex: 6, targetName: '迁移', targetBranch: '申', relation: 'normal' },
        { mutagen: '科', star: '紫微', targetIndex: 0, targetName: '命宫', targetBranch: '寅', relation: index === 0 ? 'self' : 'normal' },
        { mutagen: '忌', star: '天府', targetIndex: index === 4 ? 6 : 1, targetName: index === 4 ? '迁移' : '兄弟', targetBranch: index === 4 ? '申' : '卯', relation: 'normal' },
      ],
    }));

    const items = buildZiweiFocusPalaceSummary(palaces, ['命宫', '身宫', '夫妻']);
    assert.equal(items.length, 3);
    const ming = items[0]!;
    assert.deepEqual(ming.flanking, ['羊陀夹']);
    assert.ok(ming.sanFangMajors.some((s) => s.includes('紫微化科')));
    assert.ok(ming.sanFangMajors.some((s) => s.includes('武曲化禄(合)')));
    assert.ok(ming.sanFangMajors.some((s) => s.includes('破军(对)')));
    assert.ok(ming.goodStars.some((s) => s.includes('左辅(合)')));
    assert.ok(ming.goodStars.some((s) => s.includes('天马(合)')));
    assert.ok(ming.incomingFlying.some((s) => s === '财帛忌冲(天府)'));
    assert.ok(ming.outgoingFlying.includes('自化科紫微'));

    const text = formatZiweiFocusPalaceSummary(palaces, ['命宫']);
    assert.match(text, /夹\[羊陀夹\]/);
    assert.match(text, /财帛忌冲\(天府\)/);
  });

  test('astrolabe & horary: 定位星链与互容闭环、核心宫主飞宫及卜卦成事路径裁定', () => {
    // 白羊(0):Mars(dom), 金牛(1):Venus(dom), 双子(2):Mercury, 巨蟹(3):Moon, 狮子(4):Sun, 处女(5):Mercury, 摩羯(9):Saturn, 射手(8):Jupiter
    const points = [
      { id: 'sun', name: '太阳', signIndex: 1, sign: '金牛', house: 10 },       // ruled by venus
      { id: 'moon', name: '月亮', signIndex: 4, sign: '狮子', house: 1 },       // ruled by sun -> venus
      { id: 'mercury', name: '水星', signIndex: 2, sign: '双子', house: 11 },   // domicile
      { id: 'venus', name: '金星', signIndex: 1, sign: '金牛', house: 10 },     // domicile (final)
      { id: 'mars', name: '火星', signIndex: 8, sign: '射手', house: 5 },       // ruled by jupiter
      { id: 'jupiter', name: '木星', signIndex: 0, sign: '白羊', house: 9 },    // ruled by mars -> mutual cycle mars↔jupiter
      { id: 'saturn', name: '土星', signIndex: 9, sign: '摩羯', house: 6 },     // domicile
    ];
    const names = Object.fromEntries(points.map((p) => [p.id, p.name]));
    const chain = buildDispositorChain(points)!;
    assert.deepEqual(chain.finalDispositors, []);
    assert.deepEqual(chain.selfRulers, ['mercury', 'venus', 'saturn']);
    assert.equal(chain.cycles.length, 1);
    assert.deepEqual(chain.cycles[0], ['jupiter', 'mars']);
    assert.deepEqual(chain.moonPath, ['moon', 'sun', 'venus']);
    const chainLine = formatDispositorChain(points, names);
    assert.match(chainLine, /无单一终局定位星（多中心分流：独立入庙 水星、金星、土星）/);
    assert.match(chainLine, /互容闭环：木星→火星→木星/);

    const houses = [
      { house: 1, sign: '狮子', signIndex: 4 },
      { house: 2, sign: '处女', signIndex: 5 },
      { house: 5, sign: '射手', signIndex: 8 },
      { house: 7, sign: '水瓶', signIndex: 10 },
      { house: 10, sign: '金牛', signIndex: 1 },
    ];
    const rulerSummary = summarizeCoreHouseRulers(
      houses,
      points,
      [{ first: 'sun', second: 'saturn', name: '刑相', type: 'square', deviation: 1.5 }],
      [{ planet: 'sun', score: -5, details: [{ kind: 'peregrine' }] }],
      houseDomains,
    );
    assert.match(rulerSummary, /第1宫（.*·狮子）：太阳飞第10宫（金牛）［游离；受土星刑相克\(1\.5°\)］/);

    const horarySample = {
      significatorAspects: {
        querentToQuesited: {
          from: 'venus', to: 'mars', aspect: 'trine', orb: 1.2, phase: 'applying',
          perfection: { status: 'perfects', julianDay: 2460000 },
        },
        moonToQuesited: null,
        moonToQuerent: null,
      },
      lightTransfers: [],
      mutualReceptions: [{ planetA: 'venus', planetB: 'mars', descriptionZh: '互容' }],
      voidOfCourse: { isVoid: false },
    } as unknown as RenderableHoraryData;
    const verdict = adjudicateHoraryPerfectionPath(horarySample);
    assert.match(verdict, /1宫主↔事体主有入相成事路径/);
    assert.match(verdict, /含1组互容缓和/);
  });

  test('qizheng, vedic, human-design, suyao, maya: 渲染期新增确定性前置计算准确落地且保持 reprompt 一致', async () => {
    const birth = { year: 1990, month: 5, day: 15, hour: 14, minute: 30, latitude: 39.9, longitude: 116.4, timezone: 8 } as const;
    const qz = await calculate('qizheng', { question: '今年大限与事业运势', birth, flow: { kind: 'year', year: 2026 } });
    assert.match(qz.prompt.text, /\[(?:恩|用|仇|难|命主|比)/);
    assert.doesNotMatch(qz.prompt.text, /【恩难仇用】/);
    assert.match(qz.prompt.text, /【恩用仇难与星曜制衡关系】/);

    const vd = await calculate('vedic', { question: '今年大运走势', birth, referenceTime: '2026-06-15T04:00:00Z' });
    assert.doesNotMatch(vd.prompt.text, /【主题】/);
    assert.match(vd.prompt.text, /运主定性：大运主.*中运主.*相对\d+位/);
    assert.match(vd.prompt.text, /强宫\(≥30\)：/);
    assert.equal((await reprompt({ method: 'vedic', result: JSON.parse(JSON.stringify(vd)), question: '今年大运走势' })).prompt.text, vd.prompt.text);

    const hd = await calculate('human-design', { question: '能量中心与过境通道', birth, referenceTime: '2026-06-15T04:00:00Z' });
    assert.match(hd.prompt.text, /悬空与待接通配对/);
    assert.match(hd.prompt.text, /过境电磁接通：/);

    const sy = await calculate('suyao', {
      question: '今日值日宿与本命生克',
      person1: { year: 1990, month: 5, day: 15, hour: 14, minute: 30, timezone: 8 },
      targetDate: { year: 2026, month: 6, day: 15 },
    });
    assert.match(sy.prompt.text, /演禽值日生扶定性：本命/);

    const my = await calculate('maya', {
      question: '今年流年能量同频',
      person1: { year: 1990, month: 5, day: 15, hour: 14, minute: 30, timezone: 8 },
      targetDate: { year: 2026, month: 6, day: 15 },
    });
    assert.match(my.prompt.text, /流年主印记与本命：/);
    assert.match(my.prompt.text, /流日印记与本命：/);
  });

  test('R3: 修复调候急迫度自相矛盾、神煞同柱归并、星盘重复注与多体系问事专轴聚焦', async () => {
    const fixedNow = '2026-06-15T04:00:00.000Z';
    const birth = webExamples.bazi.birth;

    // 1. 巳月偏候调候不再报低/平矛盾，且不复读【调候参考】规则名
    const siUrgency = buildClimateUrgencyNote({
      monthBranch: '巳',
      climate: { currentJieqi: '立夏', applicability: '适用', candidates: [{ label: '癸水调候', status: '已有调候' }] },
      climateDecision: { conflicts: [] },
      usefulGod: { favorableWuxing: ['水', '木'], unfavorableWuxing: ['火', '土'], tradeoffAnalysis: { synthesis: '先取壬癸水润局' } },
    });
    assert.match(siUrgency, /中高（立夏属寒暖偏候月令/);
    assert.doesNotMatch(siUrgency, /^低\/平/);
    assert.doesNotMatch(siUrgency, /已命中/);

    // 2. 八字五类专轴聚焦（纯函数 & 端到端 & 通用留空）
    const bzGeneric = await calculate('bazi', { question: '请综合分析此命盘', birth, gender: 'male', referenceTime: fixedNow });
    assert.doesNotMatch(bzGeneric.prompt.text, /【问事专轴聚焦/);
    assert.doesNotMatch(bzGeneric.prompt.text, /月令(?:死|绝|休|囚)(?:助身|泄耗)/);

    for (const [q, expected] of [
      ['今年正缘感情婚姻怎么样？', '【问事专轴聚焦·感情婚恋】'],
      ['近期财运积蓄投资如何？', '【问事专轴聚焦·财运积蓄】'],
      ['明年事业升迁工作怎么走？', '【问事专轴聚焦·事业仕途】'],
      ['最近身体调养健康需要注意什么？', '【问事专轴聚焦·健康调养】'],
      ['今年考研考证学业如何？', '【问事专轴聚焦·学业考运】'],
    ] as const) {
      const r = await calculate('bazi', { question: q, birth, gender: 'male', referenceTime: fixedNow });
      assert.ok(r.prompt.text.includes(expected), `missing ${expected} for ${q}`);
      assert.equal(
        (await reprompt({ method: 'bazi', result: JSON.parse(JSON.stringify(r)), question: q })).prompt.text,
        r.prompt.text,
      );
    }
    assert.equal(buildBaziTopicFocusBlock({ chart: bzGeneric.data.chart!, question: '你好' }), '');

    // 3. 紫微、星盘、七政、印占随问题动态切换焦点宫位
    const zwLove = await calculate('ziwei', { ...webExamples.ziwei, prompt: { scope: 'yearly', topic: 'life' }, question: '今年正缘婚姻感情如何？', currentTime: fixedNow });
    const zwCareer = await calculate('ziwei', { ...webExamples.ziwei, prompt: { scope: 'yearly', topic: 'life' }, question: '明年事业官禄升迁如何？', currentTime: fixedNow });
    assert.match(zwLove.prompt.text, /夫妻[甲乙丙丁戊己庚辛壬癸]干：/);
    assert.match(zwCareer.prompt.text, /官禄[甲乙丙丁戊己庚辛壬癸]干：/);
    assert.equal((zwLove.prompt.text.match(/格局制衡：/g) ?? []).length, 0);

    const astroLove = await calculate('astrolabe', { ...webExamples.astrolabe, prompt: undefined, question: '今年感情婚恋如何？', currentTime: fixedNow });
    assert.match(astroLove.prompt.text, /第7宫/);
    assert.doesNotMatch(astroLove.prompt.text, /强度 >=/);
    assert.ok((astroLove.prompt.text.match(/不要求各星体形成合相/g) ?? []).length <= 1);

    const qzWealth = await calculate('qizheng', { ...webExamples.qizheng, prompt: undefined, question: '今年求财投资偏财如何？', currentTime: fixedNow });
    assert.match(qzWealth.prompt.text, /优先核对：财帛/);

    const vdCareer = await calculate('vedic', { ...webExamples.vedic, prompt: { topic: 'life' }, question: '今年事业晋升工作如何？', currentTime: fixedNow });
    assert.match(vdCareer.prompt.text, /焦点\(事业仕途\)：/);

    // 4. R3 预算收敛门禁
    const qzr = await calculate('qizheng-range', { ...webExamples['qizheng-range'], currentTime: fixedNow });
    assert.ok(qzr.prompt.text.length <= 3200, `qizheng-range too long: ${qzr.prompt.text.length}`);

    const ml = await calculate('minglu', { ...webExamples.minglu, currentTime: fixedNow });
    assert.ok(ml.prompt.text.length <= 2900, `minglu too long: ${ml.prompt.text.length}`);
  });

  test('R3.5: 八字1986–1991夏令时双轨四柱核验、紫微流月本地时间窗、七政范围默认去通用主题段', async () => {
    const fixedNow = '2026-06-15T04:00:00.000Z';

    // 1a. 八字夏令时四柱不变（1990-05-15 14:30 -> 13:30 仍属未时，癸未不变）
    const sameDst = await calculate('bazi', {
      question: '事业如何？',
      birth: { year: 1990, month: 5, day: 15, clock: { kind: 'exact', hour: 14, minute: 30, second: 0 }, timezone: 8 },
      gender: 'male',
      referenceTime: fixedNow,
    });
    assert.match(sameDst.prompt.text, /已核验：若按夏令时减 1 小时为 13:30，四柱完全不变（仍为癸未时），仅交运微差数日，可直接按原盘直断/);

    // 1b. 八字夏令时跨时辰变动（1990-05-15 13:30 -> 12:30 癸未变壬午）
    const changedDst = await calculate('bazi', {
      question: '事业如何？',
      birth: { year: 1990, month: 5, day: 15, clock: { kind: 'exact', hour: 13, minute: 30, second: 0 }, timezone: 8 },
      gender: 'male',
      referenceTime: fixedNow,
    });
    assert.match(changedDst.prompt.text, /已核验：若按夏令时减 1 小时为 12:30，四柱由「[^」]*癸未」变为「[^」]*壬午」（变动：时柱癸未→壬午），解读须分述两盘差异/);

    // 2. 紫微流月时间窗本地化、跨公历月按农历月合并去重且不含原始 UTC Z 与终点不含
    const zwMonthly = await calculate('ziwei', {
      ...webExamples.ziwei,
      question: '2025年1月流月运势如何？',
      prompt: { scope: 'yearly', topic: 'career-wealth' },
      currentTime: '2025-01-10T04:00:00.000Z',
    });
    assert.match(zwMonthly.prompt.text, /公历2024\/12–2025\/1月（2024-12-30 23:00–2025-01-28 23:00）农历12月丁丑/);
    assert.doesNotMatch(zwMonthly.prompt.text, /\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}Z 至/);

    // 3. qizheng-range 默认 general+natal 不再输出通用【主题】段，显式指定主题时保留
    const qzrDefault = await calculate('qizheng-range', { ...webExamples['qizheng-range'], currentTime: fixedNow });
    assert.doesNotMatch(qzrDefault.prompt.text, /【主题】/);
    assert.doesNotMatch(qzrDefault.prompt.text, /先概括命主、十二宫、星曜与吊照/);

    const qzrFocused = await calculate('qizheng-range', {
      ...webExamples['qizheng-range'],
      prompt: { topicId: 'career', subtopicId: 'workplace' },
      currentTime: fixedNow,
    });
    assert.match(qzrFocused.prompt.text, /【主题】\n事业（职场发展）/);
  });

  test('R5: 七政口径消歧、范围去工程日志、合参13候选折叠与调候纠偏、八字月令五行与命录星盘夏令时联动', async () => {
    const fixedNow = '2026-06-15T04:00:00.000Z';

    // 1a. 七政流年小限立春 vs 生日后周岁衔接
    const qzMinor = await calculate('qizheng', {
      question: '2026年运势如何？',
      birth: { year: 2024, month: 6, day: 15, hour: 12, minute: 0, second: 0, latitude: 31.23, longitude: 121.47, timezone: 8 },
      currentTime: fixedNow,
    });
    assert.match(qzMinor.prompt.text, /2026丙午\(1周岁·小限[^)]+\/生日后满2周?岁→/);

    // 1b. 日月并明宫陷躔度 & 恩难严格以命主为准（仇星木星不再误判恩星拱命，太阳实克命主呈难星犯度），不改 data.patterns
    const qzPat = await calculate('qizheng', {
      question: '格局如何？',
      birth: { year: 2024, month: 2, day: 19, hour: 11, minute: 24, second: 50, latitude: 31.23, longitude: 121.47, timezone: 8 },
      currentTime: fixedNow,
    });
    assert.match(qzPat.prompt.text, /日月并明[^。\n]*。.*注：太阳宫陷但躔本度/);
    assert.doesNotMatch(qzPat.prompt.text, /恩星拱命/);
    assert.match(qzPat.prompt.text, /难星犯度[^。\n]*：太阳在子宫克命主（难星）/);
    assert.ok(!qzPat.data.patterns.some((p: any) => JSON.stringify(p).includes('度主之恩')));

    // 1c. qizheng-range 顶部去采样工程日志，data.limitation 不变
    const qzr = await calculate('qizheng-range', { ...webExamples['qizheng-range'], currentTime: fixedNow });
    assert.doesNotMatch(qzr.prompt.text, /逐秒采样仅覆盖本页|可能超出 0–360/);
    assert.match(qzr.data.limitation, /逐秒采样仅覆盖本页/);

    // 2a. summarizeClimateDecision 未覆写扶抑时不报“调候有利”
    const noOverride = summarizeClimateDecision({
      referenceOrder: ['水', '火'],
      selected: [],
      applied: [],
      conflicts: [],
      issues: [],
      favorable: ['土', '金'],
      unfavorable: ['水', '木'],
      conditionalFavorableStems: [],
      conditionalUnfavorableStems: [],
      conditionalFavorableElements: [],
      limitation: '',
    });
    assert.match(noOverride, /^调候参看水、火（未覆写扶抑：基础仍以土、金为主）$/);
    assert.doesNotMatch(noOverride, /调候有利/);

    // 2b. bazi-ziwei 13 候选未知时辰折叠（<= 10000 字），去重共同调候/日柱神煞/紫微宫干四化，reprompt 一致
    const bzUnknown = await calculate('bazi-ziwei', {
      question: '今年事业运势如何？',
      birth: { year: 1990, month: 5, day: 15, clock: { kind: 'unknown' }, timezone: 8 },
      gender: 'male',
      prompt: { topic: 'career' },
      currentTime: fixedNow,
    });
    assert.ok(bzUnknown.prompt.text.length <= 10000, `bazi-ziwei 13-cand unknown too long: ${bzUnknown.prompt.text.length}`);
    assert.doesNotMatch(bzUnknown.prompt.text, /【紫微相关宫位的本命宫干四化】/);
    assert.match(bzUnknown.prompt.text, /候选 0–11（庚午\/辛巳\/庚辰）共同：/);
    assert.match(bzUnknown.prompt.text, /多数候选\(12\/13\)共同调候基准：/);
    assert.equal(
      (await reprompt({ method: 'bazi-ziwei', result: JSON.parse(JSON.stringify(bzUnknown)), question: '今年事业运势如何？', prompt: { topic: 'career' } })).prompt.text,
      bzUnknown.prompt.text,
    );

    // 3a. 八字明确“月令五行死/休/囚...”
    const bzSi = await calculate('bazi', {
      question: '事业如何？',
      birth: { year: 1990, month: 5, day: 15, clock: { kind: 'exact', hour: 14, minute: 30, second: 0 }, timezone: 8 },
      gender: 'male',
      referenceTime: fixedNow,
    });
    assert.match(bzSi.prompt.text, /月令五行死·司权/);

    // 3b. minglu 在 1986-1991 未启用夏令时校正时向西洋星盘子节注入上升点偏移提醒
    const mlDst = await calculate('minglu', {
      question: '综合分析',
      birth: { year: 1990, month: 5, day: 15, clock: { kind: 'exact', hour: 14, minute: 30, second: 0 }, timezone: 8 },
      gender: 'male',
      location: { latitude: 31.23, longitude: 121.47 },
      include: { astrolabe: true },
      currentTime: fixedNow,
    });
    assert.match(mlDst.prompt.text, /【三、西洋星盘资料】\n⚠️ 当前未启用历史夏令时校正.*上升点与十二宫宫首将明显偏移/);
  });

  const NOW = '2026-06-15T04:00:00.000Z';

  test('R2 前置纯函数：六爻四轴可用度裁定（化绝/回头生/暗动/真空假空/三合方向）', async () => {
    const res = await calculate('liuyao', {
      currentTime: NOW,
      question: '工作变动如何？',
      liuyao: { method: 'manual', yaos: [6, 7, 8, 9, 7, 6] },
      prompt: { liuyaoTemplate: 'shiye' },
    });
    const text = summarizeYaoVerdicts(res.data as any, res.data.evidenceAnalysis as any);
    assert.match(text, /爻力裁定：/);
    assert.match(text, /世爻/);
    assert.match(text, /→(?:失用受阻|待冲填\/出月可用|有力可用|平势静守)/);
    assert.ok(res.prompt.text.includes(text));
    assert.doesNotMatch(res.prompt.text, /【起卦方式】/);
  });

  test('R2 前置纯函数：奇门十二长生、四害、内外盘与值符值使宫间生克对决', async () => {
    const res = await calculate('qimen', {
      currentTime: NOW,
      question: '这次跳槽入职顺利吗？',
      divinationTime: NOW,
      qimen: { scope: 'hour', method: 'zhuanpan', juMethod: 'chaibu' },
    });
    const focus = resolveQimenMatterFocus(
      '这次跳槽入职顺利吗？',
      res.data.jiuGongGe,
      res.data.voidBranches,
      res.data.zhiFu,
      res.data.ganzhi,
      res.data.horseStar?.palace,
      res.data.scope,
      { isYangDun: res.data.isYangDun, zhiShi: res.data.zhiShi },
    );
    assert.match(focus.text, /长生:/);
    assert.match(focus.text, /(?:内盘快近|外盘慢远)/);
    assert.match(focus.text, /主客与用神生克链：.*值使/);
    assert.doesNotMatch(res.prompt.text, /^【时间】$/m);
    assert.doesNotMatch(res.prompt.text, /^【候选宫间关系】$/m);
    assert.doesNotMatch(res.prompt.text, /^【方位条件】$/m);
  });

  test('R2 前置纯函数：大六壬传日总链与核心类神落势、金口诀动象总断、梅花应期收敛', async () => {
    const lr = await calculate('liuren', { currentTime: NOW, question: '升职机会大吗？' });
    const chain = buildLiurenChainVerdict(lr.data as any, '升职机会大吗？');
    assert.match(chain, /传日生克总链（日干/);
    assert.match(chain, /→/);
    assert.ok(lr.prompt.text.includes(chain));
    assert.doesNotMatch(lr.prompt.text, /^【时间】$/m);
    assert.doesNotMatch(lr.prompt.text, /^【起课】$/m);

    const jkj = await calculate('jinkoujue', { currentTime: NOW, question: '合作谈判能否成？', jinkoujue: { method: 'branch', branch: '申' } });
    const jkjVerdict = summarizeJinkoujueActionVerdict(jkj.data as any, jkj.data.evidenceAnalysis.fourGreatVoid);
    assert.match(jkjVerdict, /动象总断：/);
    assert.ok(jkj.prompt.text.includes(jkjVerdict));
    assert.doesNotMatch(jkj.prompt.text, /^【五动三动】$/m);

    const mh = await meihua({ question: '合作如何', meihua: { method: 'number', number: 135 } }, NOW);
    const timing = consolidateMeihuaTiming(mh.data as any, mh.data.evidenceAnalysis as any);
    assert.match(timing, /体卦/);
    assert.match(timing, /用卦/);
    assert.ok(mh.prompt.text.includes(timing));
  });

  test('R2 前置纯函数：塔罗/雷诺曼/卢恩/紫微牌/牙牌确定性计算且保留 reprompt 幂等', async () => {
    const tr = calculateTarot({
      question: '近期进展',
      tarot: { spread: 'three', manualCards: [{ id: 23, reversed: false }, { id: 24, reversed: true }, { id: 1, reversed: false }] },
    }, NOW);
    const trLine = summarizeTarotCompactStructure(tr.data.cards);
    assert.match(trLine, /首尾 权杖王牌\(正\)→愚者\(正\)/);
    assert.ok(tr.prompt.text.includes(trLine));
    assert.doesNotMatch(tr.prompt.text, /^【时间】$/m);

    const lnm = calculateLenormand({
      question: '九宫整体如何？',
      lenormand: { spread: 'nine', manualCardIds: [11, 34, 30, 5, 27, 35, 12, 36, 23] },
    }, NOW);
    const lnmInsights = summarizeLenormandSpreadInsights('nine', lnm.data.cards, lnm.data.combinations);
    assert.equal(lnmInsights.nineLineTags.length, 9); // 3 rows + 3 cols + 2 diagonals + 4-corner
    assert.match(lnm.prompt.text, /【牌阵结构与牌间呼应关系】/);
    assert.match(lnm.prompt.text, /四角总势：/);

    const rn = await calculate('runes', {
      question: '突破点',
      runes: { spread: 'three', threeMode: 'situation', manualRunes: [{ id: 'fehu', reversed: false }, { id: 'isa', reversed: false }, { id: 'thurisaz', reversed: true }] },
    });
    const rnLine = analyzeRunesBalance(rn.data.drawn);
    assert.match(rnLine, /埃特重心：弗雷\(行动资源\)×2/);
    assert.match(rnLine, /火遇冰\/水相激/);
    assert.ok(rn.prompt.text.includes(rnLine));

    const zw = await ziweiCards({
      question: '人际助力',
      divinationTime: NOW,
      ziweiCards: { spread: 'three', manualCardIds: ['taiyang', 'tianji', 'ziwei'] },
    }, NOW);
    const zwVerdict = summarizeZiweiCardsBalance(zw.data as any);
    assert.match(zwVerdict, /牌阵总断：/);
    assert.ok(zw.prompt.text.includes(zwVerdict));
    assert.match(zw.prompt.text, /占时：/);

    const yp = await calculate('yapai', { currentTime: NOW, question: '整体走势', yapai: { spread: 'classic-three', manualTileIds: [1, 3, 5, 7, 9, 11, 13, 23, 25] } });
    const ypTrend = summarizeYapaiTrend(yp.data as any);
    assert.match(ypTrend, /三副点数/);
    assert.ok(yp.prompt.text.includes(ypTrend));
    assert.doesNotMatch(yp.prompt.text, /^【抽牌时间】$/m);
    const ypReply = await reprompt({ method: 'yapai', result: JSON.parse(JSON.stringify(yp)), question: '整体走势', currentTime: NOW });
    assert.equal(ypReply.prompt.text, yp.prompt.text);
  });

  test('奇门事项用神同宫合并、日干消歧和避方数量', async () => {
    const topics: Array<[string, RegExp]> = [
      ['最近工作事业和换岗发展如何？', /官禄就业（开门）/],
      ['最近身体不适健康怎么看？', /病神所在（天芮星）/],
      ['钥匙丢了失物还能找回来吗？', /寻物执事（/],
    ];
    for (const [question, expected] of topics) {
      const res = await calculate('qimen', {
        currentTime: NOW,
        divinationTime: NOW,
        question,
        qimen: { scope: 'hour', method: 'zhuanpan', juMethod: 'chaibu' },
      });
      assert.match(res.prompt.text, expected, question);
      assert.doesNotMatch(res.prompt.text, /（日干落宫）/, question);
      const avoidMatch = res.prompt.text.match(/避方：([^\n]+)/);
      if (avoidMatch) {
        assert.ok(avoidMatch[1].split('、').length <= 3, `避方应不超过3个: ${avoidMatch[1]}`);
      }
      if (question.includes('工作事业')) {
        assert.match(res.prompt.text, /官禄就业（开门）落巽四宫：同宫:上级主事（天蓬）/);
        assert.ok(res.prompt.text.length <= 2100, `qimen 事业长度应<=2100，实际 ${res.prompt.text.length}`);
      }
    }
    const defaultQm = await calculate('qimen', {
      currentTime: NOW,
      question: '问题',
      qimen: { scope: 'hour', method: 'zhuanpan', juMethod: 'chaibu' },
    });
    assert.ok(defaultQm.prompt.text.length <= 2000, `qimen 默认长度应<=2000，实际 ${defaultQm.prompt.text.length}`);
  });

  test('R3 问题感知与精简：奇门终身局日干消歧、非焦点收紧与全详略切换', async () => {
    const baseInput = {
      question: '人生整体趋势如何？',
      birth: { year: 1990, month: 5, day: 15, hour: 14, minute: 30, second: 0, timezone: 8 },
      gender: 'male' as const,
      stagePolicy: { model: 'decadalGanzhi' as const },
      currentTime: NOW,
    };
    const compact = await calculate('qimen-lifetime', baseInput);
    assert.doesNotMatch(compact.prompt.text, /（日干落宫）/);
    assert.match(compact.prompt.text, /天盘日干|地盘日干/);
    assert.ok(compact.prompt.text.length <= 2500, `qimen-lifetime 默认长度应<=2500，实际 ${compact.prompt.text.length}`);

    const full = await calculate('qimen-lifetime', { ...baseInput, prompt: { detailMode: 'full' } });
    assert.match(full.prompt.text, /先天祖业沉淀/);
  });

  test('六爻事项用神、反吟与临爻神煞区分简版和完整版', async () => {
    const topics: Array<[string, RegExp]> = [
      ['今年工作事业升职机会如何？', /事业用神/],
      ['家人最近身体生病健康如何？', /健康病神/],
      ['钱包丢了失物还能找回吗？', /失物用神/],
    ];
    for (const [question, expected] of topics) {
      const res = await calculate('liuyao', {
        currentTime: NOW,
        divinationTime: NOW,
        question,
        liuyao: { method: 'manual', yaos: [6, 7, 8, 9, 7, 6] },
      });
      assert.match(res.prompt.text, /爻力裁定：/);
      assert.match(res.prompt.text, expected, question);
      assert.doesNotMatch(res.prompt.text, /用神事业用神/, question);
      assert.doesNotMatch(res.prompt.text, /按乾巽、坎离/, question);
      const maxLen = question.includes('事业') || question.includes('财运') ? 1350 : 1500;
      assert.ok(res.prompt.text.length <= maxLen, `liuyao 长度应<=${maxLen}(${question})，实际 ${res.prompt.text.length}`);
    }

    // 默认模式仅列临爻神煞，full 模式完整输出未临爻神煞
    const defaultRes = await calculate('liuyao', {
      currentTime: NOW,
      divinationTime: NOW,
      question: '事业如何？',
      liuyao: { method: 'manual', yaos: [7, 8, 9, 7, 8, 7] },
    });
    const shenshaDefault = defaultRes.prompt.text.match(/常用神煞：([^\n]+)/)?.[1] ?? '';
    assert.ok(shenshaDefault.split('；').every((seg) => seg.includes('［临')), `默认神煞应仅含临爻项: ${shenshaDefault}`);

    const fullRes = await calculate('liuyao', {
      currentTime: NOW,
      divinationTime: NOW,
      question: '事业如何？',
      liuyao: { method: 'manual', yaos: [7, 8, 9, 7, 8, 7] },
      prompt: { includeClassics: true },
    });
    assert.match(fullRes.prompt.text, /常用神煞：/);
    assert.ok(fullRes.prompt.text.length > defaultRes.prompt.text.length);
  });

  test('大六壬事项类神与三传裁定在提示词保留同一依据', async () => {
    const topics: Array<[string, RegExp]> = [
      ['今年工作事业合作前景如何？', /核心类神落势（事业职场）：/],
      ['丢了的笔记本失物能找回吗？', /核心类神落势（失物寻人）：/],
      ['官司诉讼纠纷怎么判？', /核心类神落势（官非纠纷）：/],
    ];
    for (const [question, expected] of topics) {
      const res = await calculate('liuren', { currentTime: NOW, divinationTime: NOW, question });
      const verdict = buildLiurenChainVerdict(res.data as any, question);
      assert.match(verdict, expected, question);
      assert.ok(res.prompt.text.includes(verdict), question);
    }
  });

  const question = '2026年阶段运势如何？';
  const birth = { year: 1990, month: 5, day: 15, hour: 12, minute: 0, second: 0, timezone: 0, latitude: 39.9, longitude: 0 };
  const referenceTime = '2026-07-15T04:00:00Z';
  const tampered = { code: 'REPROMPT_SNAPSHOT_TAMPERED' };
  const jd = (iso: string) => timestampToJulianDay(Date.parse(iso));

  test('B2 Vedic double transit requires both aspects, scores Saturn Vedha and exposes the nodal axis and seven Karakas', async () => {
    const data = await calculateVedicData({ birth, referenceTime });
    const { charakarakas, karakamshaLagna, grahas, ashtakavarga } = data;
    assert.deepEqual(charakarakas.map(({ role }) => role), ['AK', 'AmK', 'BK', 'MK', 'PK', 'GK', 'DK']);
    assert.equal(new Set(charakarakas.map(({ key }) => key)).size, 7);
    assert.ok(charakarakas.every(({ signDeg }, i) => i === 0 || signDeg <= charakarakas[i - 1].signDeg));
    assert.equal(karakamshaLagna.signIndex, grahas[charakarakas[0].key].d9SignIndex);
    assert.equal(data.gochara.dasha.antarLord, data.dashas.active!.vimshottari.antarKey);

    const natal = { ...grahas, moon: { ...grahas.moon, signIndex: 6 }, sun: { ...grahas.sun, signIndex: 11 }, venus: { ...grahas.venus, signIndex: 3 } };
    const transit = evaluateGochara(natal, 11, ashtakavarga, { referenceTime, dashaLord: 'sun', antarKey: 'venus' });
    assert.equal(transit.saturn.houseFromMoon, 6);
    assert.equal(transit.saturn.vedhaHouse, 9);
    assert.equal(transit.saturn.vedhaActive, true);
    assert.equal(transit.saturn.vedhaPlanets.includes('sun'), false); // Sun is in the blocking sign, but exempt.
    assert.equal(zodiacSignIndex(embeddedEphemeris.longitude('sun', jd(referenceTime), { zodiac: 'sidereal:lahiri' })), 2);
    assert.equal(transit.dasha.doubleTransit, true);
    assert.deepEqual(transit.dasha.doubleTransitTargets.maha,
      { lord: 'sun', signIndex: 11, aspectFromSaturn: 1, aspectFromJupiter: 9, active: true });
    assert.equal(transit.dasha.doubleTransitTargets.antar?.active, false);
    assert.deepEqual(transit.dasha.doubleTransitTargets.houses.map(({ active }) => active), [true, false, false]);
    assert.equal(evaluateGochara(natal, 0, ashtakavarga, { referenceTime }).dasha.doubleTransit, false);
    assert.equal(relativeHouse(transit.nodes.ketu.signIndex, transit.nodes.rahu.signIndex), 7);
    assert.equal(transit.nodes.rahu.houseFromMoon, relativeHouse(transit.nodes.rahu.signIndex, 6));
    assert.equal(transit.nodes.ketu.houseFromLagna, relativeHouse(transit.nodes.ketu.signIndex, 11));
    assert.equal(evaluateGochara({ ...natal, moon: { ...natal.moon, signIndex: 3 } }, 11, ashtakavarga, { referenceTime }).saturn.vedhaKind, 'reverse');
  });

  test('B2 Western compact profection follows the exact birthday and Whole Sign model', async () => {
    const polarCircleBirth = { ...birth, latitude: 63 };
    for (const [at, age] of [['2026-05-15T11:59:59Z', 35], ['2026-05-15T12:00:00Z', 36]] as const) {
      const data = await calculateAstrolabeIndependentData({
        birth: polarCircleBirth, flow: { reference: { kind: 'instant', at }, techniques: ['profection'] },
      });
      const report = data.flow?.profection;
      assert.equal(report?.status, 'calculated');
      if (report?.status !== 'calculated') assert.fail('profection unavailable');
      const asc = data.angles.find(({ id }) => id === 'asc')!;
      assert.equal(report.annual.signIndex, (asc.signIndex + age % 12) % 12);
      assert.equal(report.ageYears, age);
      assert.equal(report.annual.house, age % 12 + 1);
      assert.deepEqual(report.annual, calculateAstroProfection(data.basis.julianDay, jd(at), polarCircleBirth.latitude, polarCircleBirth.longitude).annual);
      const compact = renderAstrolabeIndependentData({ ...data, flow: data.flow && { ...data.flow, profection: null } }, question);
      assert.ok(compact.text.includes(`2026(${age}岁·${report.annual.house}宫${report.annual.signZh}·年主${report.annual.lordZh}·当前)`));
    }
    assert.equal(jdToUtcIso(jd('2026-05-15T11:59:59.123Z')), '2026-05-15T11:59:59.123Z');
    assert.equal(zodiacSignIndex(-30), 11);
    assert.equal(zodiacSignIndex(360), 0);
  });

  test('Solar Return highlights select the active chart and verify its saved time', async () => {
    const flow = { reference: { kind: 'instant' as const, at: '2026-05-17T12:00:00Z' }, techniques: ['solar-return', 'profection'] as Array<'solar-return' | 'profection'> };
    const input = { birth, flow, question };
    const result = await calculate('astrolabe', input);
    const returns = result.data.flow.solarReturn;
    assert.equal(returns.charts.length, 2);
    assert.deepEqual(returns.charts.map(({ utcDateTime }) => utcDateTime), [returns.previousUtcDateTime, returns.nextUtcDateTime]);

    const data = result.data;
    const natalPoints = [...data.points.filter(({ id }) => !id.includes('lilith') && id !== 'chiron'),
      ...data.derived.filter(({ id }) => id === 'south_node'), ...data.angles.filter(({ id }) => id === 'asc' || id === 'mc')];
    const active = returns.charts[0].natalAspects.slice(0, 4).map((x) => `返照${x.movingName}${x.label}本命${x.natalName}`);
    assert.deepEqual(calculateAstrolabeFlowHighlights(flow, birth, data.basis.julianDay, natalPoints).solarReturnHighlights, active);
    assert.match((await reprompt({ method: 'astrolabe', result, question })).prompt.text, /太阳返照/);
    const snapshot = structuredClone(result);
    snapshot.data.flow.solarReturn.charts[0].julianDay += 1;
    await assert.rejects(() => reprompt({ method: 'astrolabe', result: snapshot, question }), tampered);
  });

  const horaryAt = (divinationTime: string, quesitedHouse: number) => ({
    divinationTime, horary: { latitude: 39.9, longitude: 116.4, houseSystem: 'regiomontanus' as const, quesitedHouse },
  });

  test('B2 Horary verifies exact perfection, prohibition, frustration, reversal and ingress', () => {
    for (const [at, house, status, blocker] of [
      ['2026-01-02T01:00:00Z', 2, 'perfects', null],
      ['2026-01-05T04:00:00Z', 5, 'prohibited', 'venus'],
      ['2026-01-10T09:00:00Z', 10, 'frustrated', 'jupiter'],
      ['2026-02-07T13:00:00Z', 2, 'sign_exit_before_perfection', 'moon'],
      ['2029-01-04T19:00:00Z', 8, 'refranation', 'mercury'],
    ] as const) {
      const data = calculateHoraryData(horaryAt(at, house));
      const leg = Object.values(data.significatorAspects).find((x) => x?.perfection?.status === status);
      assert.ok(leg?.perfection, at);
      const event = leg.perfection;
      assert.ok(event.julianDay > data.jdUt);
      assert.equal('blocker' in event ? event.blocker : null, blocker);
      const longitude = (body: string) => embeddedEphemeris.longitude(body, event.julianDay);
      if (event.status === 'perfects') assert.ok(Math.abs(shortestArcDegrees(longitude(leg.from), longitude(leg.to)) - leg.aspectDeg) < 1e-4);
      if (event.status === 'sign_exit_before_perfection') assert.ok(shortestArcDegrees(longitude(event.blocker), Math.round(longitude(event.blocker) / 30) * 30) < 1e-4);
      if (event.status === 'refranation') {
        assert.ok(event.stationJulianDay);
        assert.ok(shortestArcDegrees(embeddedEphemeris.longitude(event.blocker, event.stationJulianDay - 0.001),
          embeddedEphemeris.longitude(event.blocker, event.stationJulianDay + 0.001)) < 1e-6);
      }
      for (const [planet, placement] of Object.entries(data.planets)) {
        const score = scoreClassicalDignity(planet as keyof typeof data.planets, placement.lon, data.sect === 'day');
        assert.equal(placement.dignityBreakdown.total, score.score);
        if (score.peregrine) assert.equal(score.details.find(({ kind }) => kind === 'peregrine')?.points, -5);
      }
    }
  });

  test('B2 Horary Collection requires reception and verified perfection of both applying legs', async () => {
    const at = '2027-02-07T18:00:00Z';
    const input = { ...horaryAt(at, 7), question };
    const result = await calculate('horary', input);
    const collection = result.data.lightTransfers.find(({ kind }) => kind === 'collection');
    assert.ok(collection?.collectionEvidence);
    const { planetAJulianDay, planetBJulianDay, receptions } = collection.collectionEvidence;
    for (const [applicant, julianDay, angle] of [[collection.planetA, planetAJulianDay, 180], [collection.planetB, planetBJulianDay, 120]] as const) {
      assert.ok(julianDay > result.data.jdUt);
      const delta = shortestArcDegrees(embeddedEphemeris.longitude(applicant, julianDay), embeddedEphemeris.longitude(collection.carrier, julianDay));
      assert.ok(Math.abs(delta - angle) < 1e-4);
      assert.ok(receptions.some((reception) => reception.from === applicant && reception.to === collection.carrier && reception.totalWeight > 0));
    }
    for (const [time, house, rejectedCarrier] of [
      ['2026-01-03T02:00:00Z', 3, 'sun'],
      ['2026-01-11T10:00:00Z', 11, 'saturn'],
    ] as const) {
      const unsuitable = calculateHoraryData(horaryAt(time, house));
      assert.ok(unsuitable.lightTransfers.every(({ kind, carrier }) => kind !== 'collection' || carrier !== rejectedCarrier));
    }
    collection.collectionEvidence.planetAJulianDay += 1;
    await assert.rejects(() => reprompt({ method: 'horary', result, question }), tampered);
  });

  test('B2 civil timing uses the natal zone and Minglu and Hecan carry Western timing', async () => {
    const native = { year: 1990, month: 5, day: 15, timeZoneId: 'Asia/Shanghai' };
    const now = '2026-01-01T01:00:00+08:00';
    const suyao = await calculate('suyao', { person1: native, currentTime: now, question });
    const maya = await calculate('maya', { person1: native, currentTime: now, question });
    assert.deepEqual(suyao.data.timing.referenceDate, { year: 2026, month: 1, day: 1 });
    assert.deepEqual(maya.data.dailyTransit.targetDate, suyao.data.timing.referenceDate);
    const west = await calculate('maya', { person1: { ...native, timeZoneId: 'America/Los_Angeles' }, currentTime: now, question });
    assert.deepEqual(west.data.dailyTransit.targetDate, { year: 2025, month: 12, day: 31 });
    assert.equal(getSuyaoYearMansion(2010, 'nv').name, '女');
    assert.equal(getSuyaoYearMansion(2010, 'dou').name, '斗');
    const oxYear = await calculate('suyao', { person1: native, targetDate: { year: 2010, month: 7, day: 1 }, options: { oxMergeRule: 'nv' }, question });
    assert.equal(oxYear.data.timing.year.mansion.name, '女');

    const civilBirth = { ...native, clock: { kind: 'exact' as const, hour: 12, minute: 0, second: 0 } };
    const location = { latitude: 39.9, longitude: 116.4 };
    const hecan = await calculateFullHecan({ question, birth: civilBirth, location, flowYear: 2026, referenceTime: now, systems: ['astrolabe', 'suyao'] });
    assert.ok(hecan.computedMap.astrolabe?.result.data.flow.firdaria.majorRuler);
    assert.deepEqual(hecan.computedMap.suyao?.result.data.timing.referenceDate, { year: 2026, month: 1, day: 1 });
    const minglu = await calculate('minglu', { question, birth: civilBirth, gender: 'female', location, referenceTime: now,
      include: { astrolabe: true, ziwei: false, bazhai: false, qizheng: false, maya: true } });
    assert.equal(minglu.data.astrolabe.flow.profection.status, 'calculated');
    assert.deepEqual(minglu.data.maya.dailyTransit.targetDate, { year: 2026, month: 1, day: 1 });
    assert.match(minglu.data.crossSynthesis.dimensions.find(({ id }) => id === 'timing').astrolabeFocus, /年小限.*太阳返照/);
    assert.match((await reprompt({ method: 'minglu', result: minglu, question })).prompt.text, /太阳返照/);
  });

  test('B2 warm Worker horary requests stay below 10 ms mean CPU', async (t) => {
    const env = { ASSETS: { fetch: async () => new Response('asset') }, ENABLED_METHODS: 'horary' };
    const run = async (index: number) => {
      const at = new Date(Date.UTC(2027, 1, 7, 18, index)).toISOString();
      const response = await worker.fetch(new Request('https://local/api/calculate', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ method: 'horary', input: { ...horaryAt(at, 7), question } }),
      }), env);
      assert.equal(response.status, 200);
      await response.arrayBuffer();
    };
    for (let i = 0; i < 12; i++) await run(i);
    const start = process.cpuUsage(), count = 24;
    for (let i = 0; i < count; i++) await run(i + 12);
    const elapsed = process.cpuUsage(start);
    const mean = (elapsed.user + elapsed.system) / (1000 * count);
    const meanCpuBudgetMs = process.env.CI ? 30 : 10;
    t.diagnostic(`mean Worker CPU ${mean.toFixed(2)} ms`);
    assert.ok(mean < meanCpuBudgetMs, `mean Worker CPU ${mean.toFixed(2)} ms`);
  });
});
