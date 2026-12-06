import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPillarFacts } from '../../src/systems/bazi/pillars';
import { buildOrdinaryPattern } from '../../src/systems/bazi/pattern';
import { buildNatalPatterns } from '../../src/systems/bazi/natal-analysis';
import { buildPatternEvidence, formatPatternEvidence } from '../../src/systems/bazi/pattern-evidence';
import { calculate } from '../../src/calculate.ts';

const positions = ['year', 'month', 'day', 'hour'] as const;
const from = (...names: string[]) => buildPillarFacts(Object.fromEntries(positions.map((key, i) => [key, names[i]])) as Record<typeof positions[number], string>);

test('月令藏干、司权透干和禄刃优先级保留各自依据', () => {
  for (const [names, commander, expected] of [
    [['壬午', '庚戌', '壬子', '辛亥'], '戊', '杂气正印格'],
    [['壬午', '庚戌', '癸丑', '辛酉'], '戊', '杂气偏印格'],
    [['壬申', '壬寅', '壬子', '丙午'], '甲', '偏财格'],
    [['辛酉', '戊戌', '壬子', '辛亥'], '戊', '七杀格'],
    [['戊辰', '丙寅', '甲子', '庚午'], '戊', '建禄格'],
    [['庚辰', '辛巳', '丁酉', '庚子'], '庚', '劫财格'],
    [['戊辰', '乙卯', '丙子', '庚午'], '甲', '正印格'],
  ] as const) {
    const pillars = from(...names), result = buildOrdinaryPattern(pillars, commander);
    assert.equal(result.candidate, expected);
    assert.ok(result.limitation.includes('候选'));
    assert.deepEqual(result.monthHiddenStems.map((item) => item.stem), pillars.month.hiddenStems.map((item) => item.stem));
    assert.ok(result.monthHiddenStems.every((item) => item.positions.every((position) => pillars[position].gan === item.stem)));
  }
  const seasonal = buildOrdinaryPattern(from('戊辰', '乙卯', '丙子', '庚午'), '甲');
  assert.equal(seasonal.commander.isMonthHidden, false);
  assert.equal(seasonal.monthPrincipal.stem, '乙');
});

test('财格救应成立后仍须检查身承财；特殊格不套用普通模型', () => {
  const pillars = buildPillarFacts({ year: '丁丑', month: '癸巳', day: '丙子', hour: '庚午' });
  const pattern = { pattern: '偏财格', source: '普通月令取格候选', limitation: '' };
  const strong = buildPatternEvidence(pillars, pattern, '戊', '身强').decision!;
  assert.equal(strong.status, '破而复成');
  assert.equal(strong.breakers[0].label, '比劫夺财');
  assert.equal(strong.breakers[0].repairStatus, '满足');
  const weak = buildPatternEvidence(pillars, pattern, '戊', '身弱').decision!;
  assert.equal(weak.status, '格成待扶承财');
  assert.equal(weak.wealthBearing, '不满足');
  assert.match(weak.reason, /须岁运比印扶身承财/);
  assert.equal(buildPatternEvidence(pillars, { ...pattern, source: '从财优先条件模型' }, '戊', '身弱').decision, null);
});

test('无破冲的合绊与外干冲破分开，月令同神和司权均可提供门槛', () => {
  const pillars = buildPillarFacts({ year: '壬申', month: '癸丑', day: '甲午', hour: '癸酉' });
  const value = buildPatternEvidence(pillars, { pattern: '正印格', source: '普通月令取格候选', limitation: '' }, '己');
  assert.equal(value.monthGate?.status, '满足');
  assert.equal(value.visible.find((item) => item.position === 'month')?.effective, false);
  assert.equal(value.visible.find((item) => item.position === 'hour')?.effective, true);
});

test('特殊格不自动套用普通制化路径，提示词保留成败未裁定的边界', () => {
  const pillars = buildPillarFacts({ year: '壬申', month: '癸丑', day: '甲午', hour: '癸酉' });
  const value = buildPatternEvidence(pillars, { pattern: '从财格', source: '从财优先条件模型', limitation: '' }, '己');
  assert.deepEqual(value.paths, []);
  assert.match(formatPatternEvidence(value), /终局喜忌并见用神层/);
});

test('印化杀须由同一柱位的印星承接，成立时保留中间干', () => {
  const check = (names: Record<typeof positions[number], string>) => {
    const pillars = buildPillarFacts(names);
    return buildPatternEvidence(pillars, { pattern: '七杀格', source: '普通月令取格候选', limitation: '' }, pillars.month.hiddenStems[0].stem);
  };
  const connected = check({ year: '丙子', month: '己酉', day: '庚戌', hour: '丙寅' });
  const chain = connected.paths.find((path) => path.key === '印化杀')!;
  assert.equal(chain.status, '满足');
  assert.deepEqual(chain.pairs[0].via, { position: 'month', stem: '己', tenGod: '正印' });
  assert.match(formatPatternEvidence(connected), /年柱丙→月柱己→日柱庚/);
  const disconnected = check({ year: '庚戌', month: '己卯', day: '癸丑', hour: '庚寅' });
  const broken = disconnected.paths.find((path) => path.key === '印化杀')!;
  assert.equal(broken.status, '不满足');
  assert.match(broken.reason, /未由同一柱位的中间干承接/);
});

async function calcByPillars(pillars: { year: string; month: string; day: string; hour: string }, gender: 'male' | 'female' = 'male') {
  const rev = await calculate('bazi-reverse', { pillars, startYear: 1900, endYear: 2050 });
  const start = rev.data?.candidates?.[0]?.start;
  assert.ok(start, `应能反推出四柱 ${JSON.stringify(pillars)}`);
  const m = start.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/)!;
  return calculate('bazi', {
    birth: { year: +m[1], month: +m[2], day: +m[3], clock: { kind: 'exact', hour: +m[4], minute: +m[5] + 15, second: 0 }, timezone: 8 },
    gender,
    question: '格局与关系核查',
  });
}

test('bazi-pattern-relations: 土重金埋（印重身强）自动剔除生印官杀火，并输出印重成病救应链', async () => {
  const res = await calcByPillars({ year: '己巳', month: '戊辰', day: '辛酉', hour: '己亥' });
  const ug = res.data.chart!.usefulGod;
  assert.ok(!ug.favorableWuxing.includes('火'), '土重金埋绝不可把生土之火列为喜用');
  assert.ok(ug.unfavorableWuxing.includes('火'));
  assert.match(res.prompt.text, /【格局组合与互制关系】/);
  assert.match(res.prompt.text, /印重成病/);
});

test('bazi-pattern-relations: 偏印格显性枭神夺食自动剔除生枭官杀水、优先金财制枭', async () => {
  const res = await calcByPillars({ year: '乙亥', month: '己卯', day: '丁巳', hour: '乙巳' });
  const ug = res.data.chart!.usefulGod;
  assert.equal(ug.favorableWuxing[0], '金', '枭神夺食第一救命药神必为金财');
  assert.ok(!ug.favorableWuxing.includes('水'), '重枭夺食不可把生木之水列为喜用');
  assert.match(res.prompt.text, /「枭神夺食」→ 病灶/);
});

test('bazi-pattern-relations: 丙寅日主自坐本气长生印根不误判从儿格，回归伤官格佩印', async () => {
  const res = await calcByPillars({ year: '己丑', month: '辛未', day: '丙寅', hour: '己丑' });
  assert.equal(res.data.chart!.patternOverview.pattern, '伤官格');
  assert.ok(res.data.chart!.usefulGod.favorableWuxing.includes('木'));
  assert.ok(res.data.chart!.usefulGod.favorableWuxing.includes('火'));
  assert.match(res.prompt.text, /「伤官佩印」\[成格协同\]/);
});

test('bazi-pattern-relations: 曲直专旺格识别食伤顺势泄秀协同关系，不把食伤判作反向气机', async () => {
  const res = await calcByPillars({ year: '甲寅', month: '丁卯', day: '甲辰', hour: '丙寅' });
  assert.equal(res.data.chart!.patternOverview.pattern, '曲直格');
  assert.match(res.prompt.text, /「曲直格·食伤顺势泄秀」\[成格协同\]/);
  const syn = res.data.chart!.usefulGod.tradeoffAnalysis?.synthesis || '';
  assert.equal(syn.includes('丁伤官'), false, '专旺格不可把丁火伤官误标为反向气机');
  assert.equal(syn.includes('丙食神'), false, '专旺格不可把丙火食神误标为反向气机');
});

test('从儿存在反证时可取成立的通用从势格', () => {
  const { strength, conger, extreme, patternOverview } = buildNatalPatterns(from('庚子', '乙酉', '戊子', '癸亥'), '辛', 'standard');
  assert.equal(strength.status, '极弱');
  assert.equal(conger?.route, '月建食伤当权');
  assert.equal(conger.status, '存在反证');
  assert.equal(extreme?.competingStructure, false);
  assert.equal(extreme?.status, '条件成立');
  assert.equal(patternOverview.pattern, '从势格');
});

test('金会专旺允许食伤泄秀，并独立核验官杀和财星', () => {
  const output = buildNatalPatterns(from('戊申', '壬戌', '辛酉', '戊子'), '戊', 'standard');
  assert.equal(output.strength.status, '身强');
  assert.deepEqual(output.strength.tendencies, { month: '扶身', root: '扶身', structure: '扶身' });
  assert.equal(output.extreme?.specializedName, '从革格');
  assert.equal(output.extreme?.status, '条件成立');
  assert.equal(output.patternOverview.pattern, '专旺格');

  const officer = buildNatalPatterns(from('戊申', '壬戌', '辛酉', '丙子'), '戊', 'standard');
  assert.equal(officer.strength.status, '身强');
  assert.equal(officer.extreme?.status, '存在反证');
  const wealth = buildNatalPatterns(from('甲申', '壬戌', '辛酉', '乙未'), '戊', 'standard');
  assert.equal(wealth.strength.status, '身强');
  assert.equal(wealth.extreme?.status, '存在反证');
});
