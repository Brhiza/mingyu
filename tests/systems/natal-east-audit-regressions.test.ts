import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { buildSchoolChart, climateRules, evaluateChart } from '../fixtures/bazi';
import { buildPatternRelations } from '../../src/systems/bazi/pattern-relations';
import { evaluateTaiyiSchoolAlgorithms } from '../../src/systems/school-algorithms';
import { generateTaiyi } from '../../src/systems/taiyi/chart';
import { calculateDecadalRange, calculateDecadalTimeline } from '../../src/systems/luck';
import { getSolarTermBoundaries } from '../../src/systems/calendar';
import { evaluateXinpaiFacts } from '../../src/systems/bazi/school-xinpai';
import { noblemanDayNightRange } from '../../src/systems/nobleman-day-night';
import { buildDayPeriodRhythm } from '../../src/systems/fortune/scenarios';
import { pairedAgeAnchor } from '../../src/systems/shared/natal-age';
import { HEAVENLY_STEMS } from '../../src/systems/ganzhi-foundation';
import { YANG_REN_GUANDAI } from '../../src/systems/shared/shensha-tables';
import { EARTHLY_BRANCHES } from '../../src/systems/ziwei/constants';
import { fixIndex } from '../../src/systems/ziwei/calendar';
import { getLuYangTuoMaIndex } from '../../src/systems/ziwei/stars';
import { buildClimateCandidates } from '../../src/systems/bazi/climate';
import { buildPillarFact, buildPillarFacts, calculateBaziPillars } from '../../src/systems/bazi/pillars';
import { buildCongEr } from '../../src/systems/bazi/conger';
import { buildOrdinaryPattern } from '../../src/systems/bazi/pattern';
import { buildQuzhi } from '../../src/systems/bazi/quzhi';
import { buildExtremePattern, formatExtremePattern } from '../../src/systems/bazi/extreme';
import { applyTransformationToStrength, buildDayMasterStrength } from '../../src/systems/bazi/strength';
import { buildTraditionalTriadSynthesis, evaluateGejuAlgorithm } from '../../src/systems/bazi/school-traditional';
import { buildZiweiAstrolabe } from '../../src/systems/ziwei/chart';
import { buildZiweiHoroscope } from '../../src/systems/ziwei/horoscope';
import { buildZiweiFlyingTrace, formatZiweiFlyingTrace } from '../../src/systems/ziwei/flying-trace';
import { evaluateZiweiSchoolAlgorithms } from '../../src/systems/school-algorithms/ziwei';
import { scoreZiweiSynastry, type ZiweiSynastryFlyingBalance, type ZiweiSynastryJiModulation } from '../../src/systems/ziwei-synastry-balance';
import { evaluateBaziZiweiTiming } from '../../src/systems/bazi-ziwei-timing';
import { scoreZiwei } from '../../src/systems/fortune/scoring/ziwei';
import { scoreBazi } from '../../src/systems/fortune/scoring/bazi';
import { createScoreState } from '../../src/systems/fortune/scoring/state';
import { createUtcTimestamp } from '../../src/systems/shared/civil-time';

describe('natal-east audit regressions', () => {
  test('evaluateXinpaiFacts compares wuxing elements instead of ten-god labels for clarityProfile checks', () => {
    // 甲辰旬空寅卯：新派重算（年支子生扶/日支辰比和/月干丙/时干庚）
    // 明确测试 avoidControlStatus 与 truthStatus 与 primaryUnfavorableWuxing/primaryFavorableWuxing 的五行比较
    const chartSame = buildSchoolChart(
      { year: '甲子', month: '丙寅', day: '甲午', hour: '庚午' },
      '甲',
      { strengthStatus: '身强' },
    );
    // 甲午日旬空辰巳：月支寅未落空，仍判身强 -> xinpaiFavElements = ['火','土','金']
    const baseChart = chartSame;
    const chartReversedAvoid = {
      ...baseChart,
      usefulGod: {
        ...baseChart.usefulGod,
        useful: '比劫',
        avoid: '食伤',
        favorableWuxing: ['木', '水'],
        unfavorableWuxing: ['火', '土'],
        primaryFavorableWuxing: '木',
        primaryUnfavorableWuxing: '火',
        clarityProfile: {
          truthStatus: '虚浮无根' as const,
          clarityStatus: '微浊有救' as const,
          avoidControlStatus: '忌神受制' as const,
          primaryVisiblePillars: [],
          solidRootPositions: [],
          evidence: ['测试参验'],
          summary: '测试',
        },
      },
    };
    const reversed = evaluateXinpaiFacts(chartReversedAvoid);
    assert.ok(!reversed.structuredVerdict.favorableSignals.includes('原盘主忌神受制（参验）'));
    assert.ok(!reversed.structuredVerdict.riskSignals.includes('主用神虚浮无根待岁运引实'));

    const chartAligned = {
      ...baseChart,
      usefulGod: {
        ...chartReversedAvoid.usefulGod,
        useful: '正财',
        avoid: '印星',
        favorableWuxing: ['土', '金'],
        unfavorableWuxing: ['水', '木'],
        primaryFavorableWuxing: '土',
        primaryUnfavorableWuxing: '水',
      },
    };
    const aligned = evaluateXinpaiFacts(chartAligned);
    assert.ok(aligned.structuredVerdict.favorableSignals.includes('原盘主忌神受制（参验）'));
    assert.ok(aligned.structuredVerdict.riskSignals.includes('主用神虚浮无根待岁运引实'));
  });

  test('noblemanDayNightRange rejects invalid coordinates and non-finite bounds instead of looping', () => {
    const start = Date.UTC(2026, 5, 15, 0, 0, 0);
    const end = start + 3_600_000;
    assert.throws(() => noblemanDayNightRange(start, end, { dayNightMode: 'sunrise-sunset', latitude: NaN, longitude: 116 }));
    assert.throws(() => noblemanDayNightRange(start, end, { dayNightMode: 'sunrise-sunset', latitude: 95, longitude: 116 }));
    assert.throws(() => noblemanDayNightRange(start, end, { dayNightMode: 'sunrise-sunset', latitude: 39, longitude: 181 }));
    assert.throws(() => noblemanDayNightRange(NaN, end, { dayNightMode: 'sunrise-sunset', latitude: 39, longitude: 116 }));
  });

  test('calculateDecadalRange stays bounded across leap-year February 29 boundary instants', () => {
    const birth = createUtcTimestamp(1996, 1, 29, 4, 0, 0); // 1996-02-29 12:00 CST (leap day)
    const { active, next } = getSolarTermBoundaries(birth, 'jie');
    const liChun = { name: active!.term.getName(), timestamp: active!.utcTimestamp };
    const jingZhe = { name: next!.term.getName(), timestamp: next!.utcTimestamp };
    const single = calculateDecadalTimeline(birth, 'male', {
      yearStem: '丙',
      monthPillar: '庚寅',
      monthCommander: { previousJie: liChun, nextJie: jingZhe },
      fortuneRule: 'exact-3days',
    });
    const range = calculateDecadalRange(
      [{ startTimestamp: birth - 10_000, endTimestamp: birth + 10_000, monthCommander: { previousJie: liChun, nextJie: jingZhe } }],
      'male',
      { yearStem: '丙', monthPillar: '庚寅', fortuneRule: 'exact-3days' },
    );
    assert.equal(single.cycles.length, 12);
    assert.ok(range.cycles.every((c) => Number.isFinite(c.startTimestamp) && c.startTimestamp <= c.latestStartTimestamp && c.earliestEndTimestamp <= c.endTimestamp));
  });

  test('buildDayPeriodRhythm skips zero-duration period slices instead of emitting NaN', () => {
    const periods = buildDayPeriodRhythm([
      {
        name: '辰时',
        range: '07:00-09:00',
        shichenRange: '07:00-09:00',
        ganzhi: '戊辰',
        twelveStar: '司命',
        score: 72,
        rating: '平',
        note: '零时长边界',
        durationSeconds: 0,
      },
      {
        name: '巳时',
        range: '09:00-11:00',
        shichenRange: '09:00-11:00',
        ganzhi: '己巳',
        twelveStar: '青龙',
        score: 82,
        rating: '吉',
        note: '正常时段',
        durationSeconds: 0,
      },
    ]);
    assert.deepEqual(periods, []);
  });

  test('pairedAgeAnchor retains explicit numeric zero values and formats mismatched sources', () => {
    assert.equal(pairedAgeAnchor('2026-06-15', true, 0, 0, 1), '；基准2026-06-15（0周岁/八字虚岁0岁/紫微虚岁1岁）·未成年');
    assert.equal(pairedAgeAnchor('2026-06-15', false, 1, 2, 2), '；基准2026-06-15（1周岁/虚岁2岁）');
  });

  test('Ziwei yang blade branch helper matches all 10 heavenly stems of YANG_REN_GUANDAI', () => {
    for (const stem of HEAVENLY_STEMS) {
      const ziweiBranch = EARTHLY_BRANCHES[fixIndex(getLuYangTuoMaIndex(stem, '子').yangIndex + 2)];
      assert.equal(ziweiBranch, YANG_REN_GUANDAI[stem], stem);
    }
  });

  test('buildPatternRelations checks actual month-controls-year for unseatingFood rescue blockage', () => {
    // 1. 月干壬(水)贴克年干丙(火)，财星戊仅遥透于时干 -> 遥透微救且文案标「贴克」
    const controlled = evaluateChart({ year: '丙午', month: '壬申', day: '甲寅', hour: '戊辰' });
    const controlledChain = buildPatternRelations(controlled).conflictChains.find((c) => c.conflict.includes('枭神夺食'));
    assert.ok(controlledChain, '应检出枭神夺食冲突链');
    assert.equal(controlledChain.rescueStatus, '原局遥透微救（待运补药）');
    assert.match(controlledChain.evidence, /年丙受月壬贴克/);

    // 2. 月干辛近合年干丙，月支亥本气壬为偏印 -> 遥透微救且文案标「近合」
    const combined = evaluateChart({ year: '丙午', month: '辛亥', day: '甲寅', hour: '戊辰' });
    const combinedChain = buildPatternRelations(combined).conflictChains.find((c) => c.conflict.includes('枭神夺食'));
    assert.ok(combinedChain, '应检出枭神夺食冲突链');
    assert.equal(combinedChain.rescueStatus, '原局遥透微救（待运补药）');
    assert.match(combinedChain.evidence, /年丙受月辛近合/);

    // 3. 月干乙(木)生年干丙(火)，既不合也不克年干 -> 不误标「贴克」
    const friendly = evaluateChart({ year: '丙午', month: '乙亥', day: '甲寅', hour: '戊辰' });
    const friendlyChain = buildPatternRelations(friendly).conflictChains.find((c) => c.conflict.includes('枭神夺食'));
    assert.ok(friendlyChain, '应检出枭神夺食冲突链');
    assert.equal(friendlyChain.rescueStatus, '原局明透已救');
    assert.doesNotMatch(friendlyChain.evidence, /贴克/);
  });

  test('evaluateTaiyiSchoolAlgorithms zhuke detail completes trailing wording', () => {
    const chart = generateTaiyi({ scope: 'year', year: 2026 });
    const [zhuke] = evaluateTaiyiSchoolAlgorithms(chart, ['zhuke']);
    assert.match(zhuke.findings.join('\n'), /长算取缓深入、短算取急浅为要/);
  });

  test('buildClimateCandidates clones policy fields without mutating caller rule objects', () => {
    const pillars = {
      year: buildPillarFact('甲子', '甲', false),
      month: buildPillarFact('丙寅', '甲', false),
      day: buildPillarFact('甲辰', '甲', true),
      hour: buildPillarFact('戊辰', '甲', false),
    };
    const clonedRules = structuredClone(climateRules) as Array<Record<string, unknown>>;
    const res = buildClimateCandidates(
      pillars,
      { status: '身强', formations: [] } as never,
      { source: '普通月令取格候选', pattern: '建禄格' } as never,
      '立春',
      clonedRules as never,
    );
    const hit = res.candidates.find((item) => 'source' in item && item.source && typeof item.source === 'object');
    assert.ok(hit, '应命中带 policy.source 的真实调候规则');
    const sourceRule = clonedRules.find((rule) => rule.id === hit.id)! as {
      policy: { source: Record<string, unknown>; effects: Array<Record<string, unknown>> };
    };
    const origSource = JSON.stringify(sourceRule.policy.source);
    const origEffects = JSON.stringify(sourceRule.policy.effects);
    const candidate = hit as unknown as { source: Record<string, unknown>; effects: Array<Record<string, unknown>> };
    candidate.source.__mutated = true;
    if (candidate.effects[0]) candidate.effects[0].__mutated = true;
    assert.equal(JSON.stringify(sourceRule.policy.source), origSource);
    assert.equal(JSON.stringify(sourceRule.policy.effects), origEffects);
  });

  test('Round 5 P0-11: solar-position 命宫在卯时精准落于当月将宫', async () => {
    const afterYushuiMao = { year: 2025, month: 2, day: 25, clock: { kind: 'exact' as const, hour: 6, minute: 0, second: 0 }, timezone: 8 };
    const solarPos = await calculateBaziPillars(afterYushuiMao, undefined, { mingGongMethod: 'solar-position' });
    // 雨水后月将为亥，卯时太阳正出地平东方，命宫须落亥
    assert.equal(solarPos.extraPalaces?.mingGong.zhi, '亥');
  });

  test('Round 5 P0-12: 紫微运限 monthly/daily/hourly 的 earthlyBranch 对齐落宫，干支历另存 calendarGanZhi', () => {
    const chart = buildZiweiAstrolabe({ solarDate: '1990-05-15', timeIndex: 7, gender: 'male' });
    const horo = buildZiweiHoroscope(chart, '2026-06-15', 5);
    for (const key of ['monthly', 'daily', 'hourly'] as const) {
      const layer = horo[key];
      assert.equal(layer.earthlyBranch, chart.palaces[layer.index].earthlyBranch, `${key}.earthlyBranch 须与落宫一致`);
      assert.match(layer.calendarGanZhi ?? '', /^[甲乙丙丁戊己庚辛壬癸][子丑寅卯辰巳午未申酉戌亥]$/);
    }
  });

  test('Round 5 P0-14: 偏印格无食神依印绶顺用，见食神成枭神夺食转逆用财制枭', () => {
    const withoutFood = buildSchoolChart({ year: '戊午', month: '庚申', day: '壬申', hour: '己酉' }, '庚');
    const withoutVerdict = evaluateGejuAlgorithm({
      ...withoutFood,
      patternOverview: { pattern: '偏印格', ordinaryRule: '偏印', source: '普通月令取格候选', limitation: '' },
    }, buildTraditionalTriadSynthesis(withoutFood));
    assert.match(withoutVerdict.structuredVerdict.stance, /顺用/);

    const withFood = buildSchoolChart({ year: '甲寅', month: '庚申', day: '壬申', hour: '己酉' }, '庚');
    const withVerdict = evaluateGejuAlgorithm({
      ...withFood,
      patternOverview: { pattern: '偏印格', ordinaryRule: '偏印', source: '普通月令取格候选', limitation: '' },
    }, buildTraditionalTriadSynthesis(withFood));
    assert.match(withVerdict.structuredVerdict.stance, /逆用/);
    assert.match(withVerdict.findings.join('\n'), /食神/);
  });

  test('Round 5 P0-15: scoreZiweiSynastry 叠忌承压扣分高于无明解，且核心宫叠合按吉凶净质计分', () => {
    const jiBase: ZiweiSynastryJiModulation = {
      direction: 'person1->person2', sourceType: '宫干飞忌', sourcePalace: '命', star: '巨门',
      targetPalace: '夫妻', targetBranch: '子', targetBody: false, status: '无明解', reliefFactors: [],
    };
    const baseBalance: ZiweiSynastryFlyingBalance = {
      relationship: 'marriage', luPattern: '未见核心宫位互禄', p1ToP2Lu: [], p2ToP1Lu: [], jiModulations: [], coreOverlays: [],
    };
    const unmitigated = scoreZiweiSynastry({ ...baseBalance, jiModulations: [jiBase] });
    const stacked = scoreZiweiSynastry({ ...baseBalance, jiModulations: [{ ...jiBase, status: '叠忌承压' }] });
    assert.ok(stacked.score < unmitigated.score, '叠忌承压得分须低于无明解');
    const goodOverlay = scoreZiweiSynastry({ ...baseBalance, coreOverlays: ['A叠B'], coreOverlayQuality: { 'A叠B': 5 } });
    const badOverlay = scoreZiweiSynastry({ ...baseBalance, coreOverlays: ['A叠B'], coreOverlayQuality: { 'A叠B': -2 } });
    assert.ok(goodOverlay.score > badOverlay.score);
  });

  test('Round 5 P1-1: applyTransformationToStrength 成化反哺 status 并保留 originalStatus', () => {
    const base = buildDayMasterStrength(buildPillarFacts({ year: '己酉', month: '癸酉', day: '乙丑', hour: '庚戌' }), '辛');
    const transformed = applyTransformationToStrength(base, {
      status: '成化', element: '金', dayStem: '乙', partner: '庚', partnerPosition: 'hour', adjacent: true,
    });
    assert.equal(transformed.status, '从化（化金）');
    assert.equal(transformed.transformationFeedback?.originalStatus, base.status);
  });

  test('Round 5 P1-2: 从儿五合泛化至甲己合土，普通取格主中气并透泛化且校验司权藏干', () => {
    // 丙日主食伤为土，年月甲己合土且月支未土当令
    const congerPillars = buildPillarFacts({ year: '甲辰', month: '己未', day: '丙午', hour: '戊戌' });
    const congerRes = buildCongEr(congerPillars, buildDayMasterStrength(congerPillars, '戊'), '戊');
    assert.ok(congerRes?.resolutions.some((item) => item.includes('紧贴合土')));

    // 乙日申月（主气庚正官、中气壬正印）并透：泛化出兼格
    const dualPillars = buildPillarFacts({ year: '壬子', month: '庚申', day: '乙卯', hour: '癸未' });
    const dualPat = buildOrdinaryPattern(dualPillars, '庚');
    assert.equal(dualPat.candidate, '正官格');
    assert.equal(dualPat.companionPatterns?.[0]?.pattern, '正印格');

    // 传入不属于月支藏干的虚假司权丙，不得以“司权透干”抢格
    const fakeCmd = buildOrdinaryPattern(buildPillarFacts({ year: '丙子', month: '庚子', day: '乙卯', hour: '丁亥' }), '丙');
    assert.notEqual(fakeCmd.source, '司权透干');
  });

  test('Round 5 P1-3: 三合专旺非当季月令判定存在反证，formatExtremePattern 不重复格名', () => {
    const offSeason = buildQuzhi(buildPillarFacts({ year: '癸亥', month: '戊午', day: '乙卯', hour: '癸未' }))!;
    assert.equal(offSeason.status, '存在反证');
    assert.ok(offSeason.blockers.some((b) => b.includes('当季月令')));

    const ysPillars = buildPillarFacts({ year: '甲寅', month: '丙午', day: '丙戌', hour: '甲午' });
    const ysExt = buildExtremePattern(ysPillars, buildDayMasterStrength(ysPillars, '丁'), '丁', null, null)!;
    assert.equal(ysExt.candidate, '炎上格');
    assert.doesNotMatch(formatExtremePattern(ysExt), /炎上格（炎上格）/);
  });

  test('Round 5 P1-4: 钦天四化冲我宫扣分，中州派计入 overlayDelta 并含双星评语，飞星术语统一', () => {
    const chart = buildZiweiAstrolabe({ solarDate: '1992-08-01', timeIndex: 10, gender: 'male' });
    const clonedPalaces = structuredClone(chart.palaces);
    const servants = clonedPalaces.find((p) => p.name === '仆役')!;
    const career = clonedPalaces.find((p) => p.name === '官禄')!;
    [servants.name, career.name] = [career.name, servants.name];
    const [otherScore] = evaluateZiweiSchoolAlgorithms({ natal: { ...chart, soulBranch: chart.earthlyBranchOfSoulPalace, bodyBranch: chart.earthlyBranchOfBodyPalace, patterns: [] } as never, reference: null }, ['sihua']);
    const [selfScore] = evaluateZiweiSchoolAlgorithms({ natal: { ...chart, palaces: clonedPalaces, soulBranch: chart.earthlyBranchOfSoulPalace, bodyBranch: chart.earthlyBranchOfBodyPalace, patterns: [] } as never, reference: null }, ['sihua']);
    assert.ok(selfScore.structuredVerdict!.score! < otherScore.structuredVerdict!.score!);

    const trace = buildZiweiFlyingTrace(chart.palaces.map((p) => ({ ...p, flyingTransformations: [] })), 'default');
    assert.doesNotMatch(trace.basis, /本宫向心自化/);
    assert.doesNotMatch(formatZiweiFlyingTrace(trace), /本宫向心自化/);
  });

  test('Round 5 P1-6: bazi-ziwei-timing 按流年支>大运支>流年干>大运干加权净势，不再一律塌缩为喜忌并见', () => {
    const zw = buildZiweiAstrolabe({ solarDate: '1990-05-15', timeIndex: 7, gender: 'male' });
    const evalChart = evaluateChart({ year: '庚午', month: '辛巳', day: '甲寅', hour: '庚午' });
    const ts = Date.UTC(2026, 5, 15, 4, 0, 0);
    const res = evaluateBaziZiweiTiming(
      {
        chart: { ...evalChart, basis: { civilTimezone: 8, timezone: 8 }, usefulGod: { ...evalChart.usefulGod, favorableWuxing: ['火'], unfavorableWuxing: ['水'] } } as never,
        located: {
          timestamp: ts,
          year: buildPillarFact('丙子', '甲'), // 流年干火(+2喜) vs 流年支水(-4忌)
          cycle: { pillar: buildPillarFact('壬子', '甲') }, // 大运干水(-1忌) + 大运支水(-3忌)
          month: buildPillarFact('甲午', '甲'),
          day: buildPillarFact('丙子', '甲'),
          hour: buildPillarFact('甲午', '甲'),
        } as never,
      },
      {
        natal: { ...zw, soulBranch: zw.earthlyBranchOfSoulPalace, bodyBranch: zw.earthlyBranchOfBodyPalace, patterns: [] } as never,
        reference: {
          utcTimestamp: ts,
          decadalPeriod: { kind: 'decadal', range: [32, 41] },
          layers: {
            decadal: { index: 0, heavenlyStem: '甲', earthlyBranch: '寅', palaceNames: zw.palaces.map((p) => p.name), mutagenPlacements: [{ mutagen: '禄', star: '廉贞', targetIndex: 0, natalPalace: '命宫', targetBranch: '寅', scopePalace: '命宫' }] },
            yearly: { index: 0, heavenlyStem: '丙', earthlyBranch: '子', palaceNames: zw.palaces.map((p) => p.name), mutagenPlacements: [{ mutagen: '禄', star: '天同', targetIndex: 0, natalPalace: '命宫', targetBranch: '寅', scopePalace: '命宫' }] },
          },
          horoscopeOverlays: [],
        } as never,
      },
    );
    assert.equal(res?.comparisons[0]?.relation, '有张力');
  });

  test('Round 5 P1-7: 紫微生年禄权纳入 parentLuPalaces 触发共振，八字冲忌转正而合忌转负', () => {
    const zwState = createScoreState();
    scoreZiwei({
      scope: 'yearly',
      calendar: { dayOfficer: '成', twelveStar: '青龙', mansionLuck: '吉', gods: [] } as never,
      ziwei: {
        natalMingPalace: '寅',
        periodName: '大限',
        monthLabel: '农历5月',
        natalMutagens: [{ mutagen: '禄', star: '廉贞', targetPalace: '财帛' }],
        decadalMutagens: [],
        yearlyPalace: '命宫',
        yearlyMutagens: [{ mutagen: '禄', star: '天同', targetPalace: '财帛', scopePalace: '财帛' }],
        monthlyMutagens: [],
        dailyMutagens: [],
      },
    } as never, zwState);
    assert.ok(zwState.factors.some((f) => f.label.includes('叠禄')));

    const clashState = createScoreState();
    const clashRes = scoreBazi({
      scope: 'daily',
      calendar: { dayOfficer: '成' } as never,
      bazi: {
        flowDayGanZhi: '甲子',
        flowMonthGanZhi: '戊午',
        flowYearGanZhi: '丙午',
        flowTenGods: { day: '比肩', month: '偏财', year: '食神' },
        favorableWuxing: ['木'],
        unfavorableWuxing: ['火'],
        natalPillars: { year: '庚午', month: '辛巳', day: '甲寅', hour: '庚午' },
        pillarHits: [{ kind: 'clash', layer: 'year', pillarLabel: '年柱', detail: '子午相冲' }],
        shenshaHits: [],
        isKongWang: false,
      },
    } as never, clashState);
    const clashFactor = clashState.factors.find((f) => f.label === '子午相冲')!;
    assert.ok(clashFactor.impact > 0 && clashRes.delta !== undefined);

    const harmState = createScoreState();
    scoreBazi({
      scope: 'daily',
      calendar: { dayOfficer: '成' } as never,
      bazi: {
        flowDayGanZhi: '丙午',
        flowMonthGanZhi: '甲午',
        flowYearGanZhi: '戊午',
        flowTenGods: { day: '食神', month: '比肩', year: '偏财' },
        favorableWuxing: ['木'],
        unfavorableWuxing: ['火'],
        natalPillars: { year: '庚未', month: '辛巳', day: '甲寅', hour: '庚午' },
        pillarHits: [{ kind: 'harmony', layer: 'year', pillarLabel: '年柱', detail: '午未六合' }],
        shenshaHits: [],
        isKongWang: false,
      },
    } as never, harmState);
    const harmFactor = harmState.factors.find((f) => f.label === '午未六合')!;
    assert.ok(harmFactor.impact < 0);
  });
});
