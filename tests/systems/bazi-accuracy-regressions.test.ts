import assert from 'node:assert/strict';
import test from 'node:test';
import { calculate } from '../../src/core';
import { calculateBaziIndependentData } from '../../src/systems/bazi';
import { alignBaziZiweiCharts } from '../../src/systems/bazi-ziwei-alignment';
import { ensureClimateRulesLoaded } from '../../src/systems/bazi/climate';
import { assessClimateRule } from '../../src/systems/bazi/climate-match';
import { buildCompactFortuneDynamics, formatCompactFortuneDynamics } from '../../src/systems/bazi/fortune-compact';
import { calculateFortuneShensha } from '../../src/systems/bazi/fortune-shensha';
import { buildNatalDirections, buildNatalPatterns } from '../../src/systems/bazi/natal-analysis';
import { buildNatalFacts } from '../../src/systems/bazi/natal-facts';
import { buildPatternEvidence } from '../../src/systems/bazi/pattern-evidence';
import { buildPatternRelations } from '../../src/systems/bazi/pattern-relations';
import { buildPillarFact, buildPillarFacts } from '../../src/systems/bazi/pillars';
import { evaluateBaziSchoolAlgorithms } from '../../src/systems/bazi/school-algorithms';
import { calculateBaziShensha } from '../../src/systems/bazi/shensha';
import { detectBaziSpecialPatterns } from '../../src/systems/bazi/special-patterns';
import { determineUsefulGod } from '../../src/systems/bazi/useful-god';
import { calculateDecadalTimeline } from '../../src/systems/luck';
import { calculateZiweiIndependentData } from '../../src/systems/ziwei';

const birth = (year: number, month: number, day: number, hour: number) => ({
  year, month, day, timezone: 8,
  clock: { kind: 'exact' as const, hour, minute: 0, second: 0 },
});

test('古代大运以真实瞬时取年月柱，覆盖儒略闰日与历法跳日', () => {
  for (const [instant, month, firstCycle] of [
    ['1500-03-01T04:00:00Z', '戊寅', '己卯'],
    ['1500-03-10T04:00:00Z', '己卯', '庚辰'],
    ['1582-10-08T04:00:00Z', '己酉', '庚戌'],
  ]) {
    const timestamp = Date.parse(instant);
    const result = calculateDecadalTimeline(timestamp, 'male');
    assert.equal(result.monthPillar, month, instant);
    assert.equal(result.cycles[0].ganZhi, firstCycle, instant);
    assert.deepEqual(calculateDecadalTimeline(timestamp, 'male', { monthPillar: month }), result);
  }
});

test('拱贵五组分别注明官贵与兼拱天乙', () => {
  for (const [day, hour, officer, includesTianyi] of [
    ['甲申', '甲戌', '酉中辛金', false], ['乙未', '乙酉', '申中庚金', true],
    ['甲寅', '甲子', '丑中辛金', true], ['戊申', '戊午', '未中乙木', true], ['辛丑', '辛卯', '寅中丙火', true],
  ] as const) {
    const match = detectBaziSpecialPatterns(buildPillarFacts({ year: '甲子', month: '丙寅', day, hour }))
      .find(({ id }) => id === 'gong-gui');
    assert.ok(match?.basis.includes(`${officer}正官贵`));
    assert.equal(match.basis.includes('天乙'), includesTianyi, day);
  }
});

test('普通格局保留年时遥合事实，有根年干仍可用', async () => {
  const { chart } = await calculateBaziIndependentData({ birth: birth(1984, 1, 12, 3) });
  assert.ok(chart);
  const { harmonies, visible, decision } = chart.patternEvidence;
  const harmony = harmonies.find(({ participants }) => participants.map(({ position }) => position).join() === 'year,hour');
  assert.deepEqual(harmony?.participants.map(({ stem }) => stem), ['癸', '戊']);
  assert.equal(harmony.adjacent, false);
  assert.equal(harmony.blocked, false);
  assert.equal(visible.find(({ position }) => position === 'year')?.effective, true);
  assert.equal(decision?.targetCondition, '满足');

  const adjacentPillars = buildPillarFacts({ year: '戊子', month: '癸亥', day: '乙巳', hour: '戊寅' });
  const adjacentEvidence = buildPatternEvidence(adjacentPillars, chart.patternOverview, '壬');
  assert.ok(adjacentEvidence.harmonies.some(({ adjacent, blocked }) => adjacent && blocked));
  const adjacentGui = adjacentEvidence.visible.find(({ position }) => position === 'month');
  assert.equal(adjacentGui?.actionable, true);
  assert.equal(adjacentGui.effective, false);
});

test('盲派按墓库所藏之气判十神，甲日的辰为水印库、戌为火食伤库', async () => {
  const { chart } = await calculateBaziIndependentData({ birth: birth(1984, 11, 6, 12) });
  assert.ok(chart);
  const [result] = evaluateBaziSchoolAlgorithms(chart, ['mangpai']);
  const findings = result.findings.join('\n');
  assert.match(findings, /日支辰\(主位水库\/印库\)逢六冲开库引动/);
  assert.match(findings, /月支戌\(宾位火库\/食伤库\)逢六冲开库引动/);
  assert.doesNotMatch(findings, /主位开财官库做功/);
});

test('月令本气优先时格局派按偏财格与己土取格', async () => {
  const { chart } = await calculateBaziIndependentData({ birth: birth(1984, 1, 12, 3), rules: { patternMode: 'main-qi-first' } });
  assert.ok(chart);
  assert.match(chart.ordinaryPattern.candidate, /偏印格/);
  assert.match(chart.patternOverview.pattern, /偏财格/);
  const [result] = evaluateBaziSchoolAlgorithms(chart, ['geju']);
  assert.match(result.structuredVerdict.stance, /偏财格（顺用）/);
  assert.match(result.findings.join('\n'), /偏财格（月令本气·己；顺用）/);
  assert.doesNotMatch(result.findings.join('\n'), /偏印格/);
});

test('小运虚岁与流年、流月均按指定 yearBoundary / solarTermMode 边界一致换年换月', async () => {
  for (const [yearBoundary, before, after] of [
    ['lunar-new-year', '2025-01-28T12:00:00+08:00', '2025-01-30T12:00:00+08:00'],
    ['dongzhi', '2024-12-20T12:00:00+08:00', '2024-12-22T12:00:00+08:00'],
  ] as const) {
    const source = { birth: birth(2024, 6, 15, 12), gender: 'male' as const, rules: { yearBoundary } };
    const first = await calculateBaziIndependentData({ ...source, referenceTime: before });
    const second = await calculateBaziIndependentData({ ...source, referenceTime: after });
    assert.equal(first.located?.smallFortune.nominalAge, 1);
    assert.equal(first.located?.flowYear, 2024);
    assert.equal(first.located?.year.ganZhi, '甲辰');
    assert.equal(second.located?.smallFortune.nominalAge, 2);
    assert.equal(second.located.smallFortune.pillar.ganZhi, '甲申');
    assert.equal(second.located.flowYear, 2025);
    assert.equal(second.located.year.ganZhi, '乙巳');
  }

  // 2025-02-03 22:10 交立春；civil-day 模式下当日 10:00 流年、流月与虚岁同步切换为乙巳年戊寅月
  const civilDay = await calculateBaziIndependentData({
    birth: birth(2024, 6, 15, 12),
    gender: 'male',
    referenceTime: '2025-02-03T10:00:00+08:00',
    rules: { solarTermMode: 'civil-day' },
  });
  assert.equal(civilDay.located?.flowYear, 2025);
  assert.equal(civilDay.located?.year.ganZhi, '乙巳');
  assert.equal(civilDay.located?.month.ganZhi, '戊寅');
  assert.equal(civilDay.located?.smallFortune.nominalAge, 2);
});

test('拱禄拱位见于年支或月支即填实，本命神煞不计命中', () => {
  const names = { year: '丙戌', month: '庚寅', day: '癸亥', hour: '癸丑' };
  const unfilled = calculateBaziShensha(buildPillarFacts(names));
  assert.ok(unfilled.global.some(({ name }) => name === '拱禄'));
  for (const filled of [{ ...names, year: '丙子' }, { ...names, month: '庚子' }]) {
    const pillars = buildPillarFacts(filled);
    assert.ok(!calculateBaziShensha(pillars).global.some(({ name }) => name === '拱禄'));
    assert.match(detectBaziSpecialPatterns(pillars).find(({ id }) => id === 'gong-lu')!.breakingFactors.join('、'), /子字填实/);
  }
});

test('岁运元辰缺性别时从所核对项目中排除', () => {
  const pillars = buildPillarFacts({ year: '甲子', month: '乙亥', day: '丙寅', hour: '戊辰' });
  const layers = [{ id: 'year' as const, pillar: buildPillarFact('己未', '丙') }];
  const unknown = calculateFortuneShensha(pillars, layers);
  const male = calculateFortuneShensha(pillars, layers, 'male');
  assert.equal(unknown.included.length, 49);
  assert.deepEqual(unknown.included, male.included.filter((name) => name !== '元辰'));
  assert.match(unknown.limitation, /元辰因未提供性别未计算/);
  assert.ok(male.layers[0].entries.some(({ name }) => name === '元辰'));
});

test('调候十神去重计数只剔除日干，保留他柱同字', () => {
  const rule = { id: 'companions', minTenGodCategoryVisibleDistinctCounts: { 比劫: 2 } };
  const visibleStems = ['甲', '甲', '乙', '庚'];
  const visibleStemSources = [
    { pillar: 'day' as const, stem: '甲' }, { pillar: 'year' as const, stem: '甲' },
    { pillar: 'month' as const, stem: '乙' }, { pillar: 'hour' as const, stem: '庚' },
  ];
  assert.equal(assessClimateRule(rule, { dayStem: '甲', visibleStems }).status, '满足');
  assert.equal(assessClimateRule(rule, { dayStem: '甲', visibleStems, visibleStemSources }).status, '满足');
  assert.equal(assessClimateRule(rule, { dayStem: '甲', visibleStems: ['甲', '乙', '庚'] }).status, '不满足');
});

test('同一流年可同时触发补药与病灶并显示两项', async () => {
  const { chart, fortune } = await calculateBaziIndependentData({ birth: birth(1984, 1, 12, 3), gender: 'male' });
  assert.ok(chart && fortune && chart.basis.precision === 'exact');
  const dynamics = buildCompactFortuneDynamics({
    chart, fortune, patternRelations: buildPatternRelations(chart), question: '2024年运势',
    referenceTime: '2024-06-15T04:00:00Z', referenceYear: 2024,
  });
  const year = dynamics.years.find(({ ganZhi }) => ganZhi === '甲辰');
  assert.ok(year?.triggersRemedy && year.triggersPathogen);
  assert.equal(year.remedyTag, '补药护印');
  assert.equal(year.pathogenTag, '引动坏印');
  assert.match(formatCompactFortuneDynamics(dynamics), /甲辰[^\n]*补药护印[^\n]*引动坏印/);
});

test('八字格神失效且无救应链时，合参仍保留破格结论', async () => {
  const { data } = await calculate('bazi-ziwei', { birth: birth(1990, 3, 7, 5), gender: 'male', question: '格局如何' });
  assert.equal(data.charts.bazi.chart?.patternEvidence.decision?.status, '破格');
  const balance = data.corroboration?.crossSystemBalance;
  assert.ok(balance);
  assert.ok(!balance.resonances.some(({ baziSignal }) => baziSignal.includes('清纯无破格病灶')));
  assert.ok(balance.tensions.some(({ baziSignal }) => baziSignal.includes('正财格破格（格神条件不满足）')));
});

test('未知时辰合参校验时制及真太阳时经度，缺省民用时仍可对齐', async () => {
  const day = { year: 1990, month: 5, day: 15, timezone: 8, clock: { kind: 'unknown' as const } };
  const solar = { ...day, timeStandard: 'true-solar' as const, longitude: 75 };
  const [baziSolar, baziCivil, ziweiSolar, ziweiCivil] = await Promise.all([
    calculateBaziIndependentData({ birth: solar }), calculateBaziIndependentData({ birth: day }),
    calculateZiweiIndependentData({ birth: solar, gender: 'male' }), calculateZiweiIndependentData({ birth: day, gender: 'male' }),
  ]);
  assert.equal(baziSolar.unknown?.source.timeStandard, 'true-solar');
  assert.equal(baziSolar.unknown.source.longitude, 75);
  assert.equal(alignBaziZiweiCharts(baziSolar, ziweiSolar).kind, 'candidates');
  assert.equal(alignBaziZiweiCharts(baziCivil, ziweiCivil).kind, 'candidates');
  for (const result of [alignBaziZiweiCharts(baziSolar, ziweiCivil), alignBaziZiweiCharts(baziCivil, ziweiSolar)]) {
    assert.equal(result.kind, 'incompatible');
    assert.equal(result.code, 'unknown-range-mismatch');
  }
  assert.ok('unknown' in ziweiSolar);
  const { startTimestamp, endTimestamp, excludedSeconds } = ziweiSolar.unknown.source;
  const legacyZiwei = { ...ziweiSolar, unknown: { ...ziweiSolar.unknown, source: { startTimestamp, endTimestamp, excludedSeconds } } };
  assert.equal(alignBaziZiweiCharts(baziSolar, legacyZiwei).kind, 'candidates');
  const differentLongitude = { ...legacyZiwei, unknown: { ...legacyZiwei.unknown, source: { ...legacyZiwei.unknown.source, longitude: 76 } } };
  assert.deepEqual(alignBaziZiweiCharts(baziSolar, differentLongitude), {
    kind: 'incompatible', code: 'unknown-range-mismatch', reason: '八字与紫微采用的真太阳时经度不一致。',
  });
});

test('八字合盘日柱总览保留子酉相破', async () => {
  const { data } = await calculate('bazi-synastry', {
    person1: birth(2024, 1, 13, 12), person2: birth(2024, 2, 15, 12), question: '日柱关系如何',
  });
  const balance = data.compatibility?.synastryBalance;
  assert.equal(balance?.dayPillarPattern, '日支相破');
  assert.ok(balance.dayPillarRelations.some((relation) => relation.includes('相破')));
});

test('P0/P1 八字领域精度回归：格局派破格待救、冬令中和不取水、七杀救贪财坏印、纯食伤不误判从势、井栏叉日支与填实、合盘透传排盘口径', async () => {
  const climateRules = await ensureClimateRulesLoaded();

  // 1. P0 #1: 格局派未救破格（repairStatus === '不满足'）必须定为「破格待救」而非「破格有救」
  {
    const pillars = buildPillarFacts({ year: '丁卯', month: '辛酉', day: '甲午', hour: '癸酉' });
    const nat = buildNatalPatterns(pillars, '辛', 'standard');
    const ev = buildPatternEvidence(pillars, nat.patternOverview, '辛', nat.strength.status);
    const dir = buildNatalDirections(pillars, nat, '辛', '秋分', climateRules);
    const ug = determineUsefulGod({ pillars, ...nat, ...dir, patternEvidence: ev, monthCommander: { stem: '辛' } });
    assert.equal(ev.decision?.status, '破格');
    const [geju] = evaluateBaziSchoolAlgorithms({
      pillars, ...nat, ...dir, patternEvidence: ev, usefulGod: ug,
      monthCommander: { stem: '辛', branch: '酉' }, natalFacts: buildNatalFacts(pillars, '辛'),
    }, ['geju']);
    assert.equal(geju.structuredVerdict?.signals?.patternGrade, '破格待救');
  }

  // 2. P0 #2: 冬令中和庚金（丙戌 丙子 庚申 戊戌）先取火木调候流通，不可反以冬水作首选并清空忌神
  {
    const pillars = buildPillarFacts({ year: '丙戌', month: '丙子', day: '庚申', hour: '戊戌' });
    const nat = buildNatalPatterns(pillars, '癸', 'standard');
    const ev = buildPatternEvidence(pillars, nat.patternOverview, '癸', nat.strength.status);
    const dir = buildNatalDirections(pillars, nat, '癸', '冬至', climateRules);
    const ug = determineUsefulGod({ pillars, ...nat, ...dir, patternEvidence: ev, monthCommander: { stem: '癸' } });
    assert.equal(nat.strength.status, '中和');
    assert.equal(ug.favorableWuxing[0], '火');
    assert.ok(!ug.favorableWuxing.includes('水'));
    assert.ok(ug.unfavorableWuxing.includes('水'));
  }

  // 3. P1 #8: 贪财坏印有明透七杀通关时，evidence 须明确给出七杀通关而非“缺比劫或官星护印”
  {
    const pillars = buildPillarFacts({ year: '戊申', month: '庚申', day: '甲子', hour: '癸酉' });
    const nat = buildNatalPatterns(pillars, '庚', 'standard');
    const ev = buildPatternEvidence(pillars, nat.patternOverview, '庚', nat.strength.status);
    const dir = buildNatalDirections(pillars, nat, '庚', '白露', climateRules);
    const ug = determineUsefulGod({ pillars, ...nat, ...dir, patternEvidence: ev, monthCommander: { stem: '庚' } });
    const rel = buildPatternRelations({
      pillars, strength: nat.strength, patternOverview: nat.patternOverview,
      ordinaryPattern: nat.ordinaryPattern, usefulGod: ug,
    });
    const chain = rel.conflictChains.find((c) => c.conflict === '贪财坏印');
    assert.ok(chain);
    assert.equal(chain.rescueStatus, '原局明透已救');
    assert.match(chain.evidence, /明透.*七杀.*通关/);
  }

  // 4. P1 #9: 纯食伤无财（壬子 壬子 庚子 壬子）不得落入从势格（条件成立）
  {
    const pillars = buildPillarFacts({ year: '壬子', month: '壬子', day: '庚子', hour: '壬子' });
    const nat = buildNatalPatterns(pillars, '癸', 'standard');
    assert.equal(nat.conger?.status, '存在反证');
    assert.notEqual(nat.extreme?.status, '条件成立');
    assert.notEqual(nat.patternOverview.pattern, '从势格');
  }

  // 5. P1 #10: 井栏叉格须为庚申/庚子/庚辰日，且寅/戌填实须判成中有破
  {
    const wrongDay = detectBaziSpecialPatterns(buildPillarFacts({ year: '壬申', month: '壬子', day: '庚寅', hour: '庚辰' }));
    assert.ok(!wrongDay.some((m) => m.id === 'jing-lan-cha'));
    const filled = detectBaziSpecialPatterns(buildPillarFacts({ year: '壬寅', month: '壬子', day: '庚申', hour: '庚辰' }));
    const jlc = filled.find((m) => m.id === 'jing-lan-cha');
    assert.ok(jlc);
    assert.equal(jlc.status, '成中有破');
    assert.ok(jlc.breakingFactors.some((b) => b.includes('寅') && b.includes('填实')));
  }

  // 6. P1 #7: 八字合盘大运起运须透传 fortuneRule 与 solarTermMode，与单盘完全一致
  {
    const p1 = { ...birth(1990, 2, 4, 8), gender: 'male' as const };
    const p2 = { ...birth(1992, 6, 15, 12), gender: 'female' as const };
    const rules = { fortuneRule: 'round-day' as const, solarTermMode: 'civil-day' as const };
    const [solo, syn] = await Promise.all([
      calculateBaziIndependentData({ birth: birth(1990, 2, 4, 8), gender: 'male', rules }),
      calculate('bazi-synastry', { person1: p1, person2: p2, rules, question: '合盘大运校验' }),
    ]);
    assert.deepEqual((syn.data.charts.person1 as { fortune?: { startAge: unknown } }).fortune?.startAge, solo.fortune?.startAge);
  }

  // 7. P2 #21: 岁运德秀贵人保留本命时干，不因替换 target 漏检
  {
    // 寅月德为丙丁，秀为戊癸；原局年丙（德）+ 时戊（秀之一），岁运癸补齐戊癸秀对
    const pillars = buildPillarFacts({ year: '丙寅', month: '庚寅', day: '甲子', hour: '戊辰' });
    const layers = [{ id: 'year' as const, pillar: buildPillarFact('癸亥', '甲') }];
    const fs = calculateFortuneShensha(pillars, layers, 'male');
    assert.ok(fs.layers[0].entries.some((e) => e.name === '德秀贵人'));
  }
});
