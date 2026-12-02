import assert from 'node:assert/strict';
import test from 'node:test';
import { calculate, reprompt } from '../src/core';
import { searchBaziDates } from '../src/systems/bazi-reverse';
import { calculateBaziFortune } from '../src/systems/bazi/fortune';
import { buildPillarFacts, calculateBaziPillars } from '../src/systems/bazi/pillars';
import { detectBaziSpecialPatterns } from '../src/systems/bazi/special-patterns';
import { buildDayMasterStrength } from '../src/systems/bazi/strength';
import { computeApproximateFortune } from '../src/systems/bazi/unknown-time';
import { extractCompactTimingLine } from '../src/systems/hecan/evidence';
import { chinaParts } from '../src/systems/luck';
import { calculateZiweiIndependentData, promptForSavedZiweiIndependent } from '../src/systems/ziwei';

const birth = (year: number, month: number, day: number, hour = 10, minute = 0, second = 0) => ({
  year, month, day, timezone: 8,
  clock: { kind: 'exact' as const, hour, minute, second },
});
const birthAt = (timestamp: number) => {
  const p = chinaParts(timestamp);
  return birth(p.year, p.month, p.day, p.hour, p.minute, p.second);
};
const person = (year: number, gender: 'male' | 'female') => ({ birth: birth(year, 6, 15), gender });

test('起运范围等于逐秒正排的每步交运极值，含整年、取整日、逆行及闰日加年断点', async () => {
  const cases = [
    { start: '2024-03-02T10:21:45+08:00', gender: 'male', fortuneRule: 'exact-3days' },
    { start: '2024-03-04T22:21:45+08:00', gender: 'male', fortuneRule: 'round-day' },
    { start: '2024-02-07T16:26:00+08:00', gender: 'female', fortuneRule: 'exact-3days' },
    { start: '2024-01-18T04:54:00Z', gender: 'male', fortuneRule: 'exact-3days' },
  ] as const;
  for (const { start, gender, fortuneRule } of cases) {
    const first = Date.parse(start), end = first + 121_000;
    const range = await calculate('bazi', {
      question: '算起运', gender, rules: { fortuneRule },
      birthRange: { start, end: new Date(end).toISOString(), timezone: 8 },
    });
    const exact = [];
    for (let second = first; second < end; second += 1_000) {
      const chart = await calculateBaziPillars(birthAt(second), gender);
      exact.push(calculateBaziFortune(chart, gender, fortuneRule));
    }
    const approximate = range.data.unknown?.approximateFortune;
    assert.ok(approximate);
    for (const [index, cycle] of approximate.cycles.entries()) {
      assert.equal(cycle.startTimestamp, Math.min(...exact.map((item) => item.cycles[index].startTimestamp)));
      assert.equal(cycle.latestStartTimestamp, Math.max(...exact.map((item) => item.cycles[index].startTimestamp)));
      assert.equal(cycle.earliestEndTimestamp, Math.min(...exact.map((item) => item.cycles[index].endTimestamp)));
      assert.equal(cycle.endTimestamp, Math.max(...exact.map((item) => item.cycles[index].endTimestamp)));
    }
    // Exact seconds at the two retained spans must never pull in the excluded interior.
    const segments = range.data.unknown!.segments;
    const split = [{ ...segments[0], endTimestamp: first + 1000 }, { ...segments.at(-1)!, startTimestamp: end - 1000 }];
    const disjoint = computeApproximateFortune(split, gender, { fortuneRule });
    assert.equal(disjoint?.cycles[0].startTimestamp, Math.min(exact[0].firstTimestamp, exact.at(-1)!.firstTimestamp));
  }
});

test('历史夏令时同瞬的流日流时、农历换年与公历生日换岁一致，旧盘可追问', async () => {
  const civil = birth(1990, 6, 15, 23, 30);
  const { timezone: _timezone, ...clock } = civil;
  const source = { birth: { ...clock, timeZoneId: 'Asia/Shanghai' }, gender: 'male' as const, includeTimeline: true };
  for (const [referenceTime, ageDivide] of [
    ['1990-06-15T23:30:00+09:00', 'normal'],
    ['1991-02-14T23:30:00+08:00', 'normal'],
    ['1991-06-15T00:30:00+09:00', 'birthday'],
  ] as const) {
    const input = { ...source, referenceTime, rules: { ageDivide } };
    const iana = await calculateZiweiIndependentData(input);
    const fixed = await calculateZiweiIndependentData({ ...input, birth: { ...civil, applyChinaDst: true } });
    assert.ok('reference' in iana && 'reference' in fixed && iana.reference && fixed.reference);
    assert.equal(iana.reference.lunarDate, fixed.reference.lunarDate);
    for (const layer of ['daily', 'hourly', 'age'] as const) assert.deepEqual(iana.reference.layers[layer], fixed.reference.layers[layer]);
    assert.deepEqual(iana.reference.yearlyTimeline, fixed.reference.yearlyTimeline);
    if (ageDivide === 'birthday') assert.equal(iana.reference.layers.age.nominalAge, 2);
  }
  const savedSource = { ...source, referenceTime: '1990-06-15T23:30:00+09:00' };
  for (const legacyAsiaShanghaiDst of [false, true]) {
    const archived = await calculateZiweiIndependentData(savedSource, undefined, undefined, undefined,
      { legacyAsiaShanghaiDst, legacyFlowClock: true, legacyPrimaryVoidOnly: true });
    assert.ok('reference' in archived && archived.reference?.layers.hourly.earthlyBranch === '子');
    const followed = await promptForSavedZiweiIndependent(archived, savedSource, '追问流日');
    assert.match(followed.text, /追问流日/);
  }
});

test('历史反推保留儒略闰日及历法跳日，省略不可转排的机器范围', () => {
  const jump = searchBaziDates({ startYear: 1582, endYear: 1582, pillars: { year: '壬午', month: '庚戌', day: '甲戌', hour: '甲子' } }).candidates[0];
  assert.equal(jump.endTimestamp - jump.startTimestamp, 7_200_000);
  assert.match(jump.start, /^1582-10-04/);
  assert.match(jump.end, /^1582-10-15/);
  assert.deepEqual(jump.calendarLabels, { start: 'julian', end: 'gregorian' });
  const leap = searchBaziDates({ startYear: 1500, endYear: 1500, pillars: { year: '庚申', month: '己卯', day: '乙酉', hour: '庚辰' } }).candidates[0];
  assert.match(leap.start, /^1500-02-29/);
  for (const item of [jump, leap]) {
    assert.equal(item.birthRange, undefined);
    assert.match(item.transferLimitation!, /不可直接转排/);
  }
});

test('split-zi 按早晚独立反推，晚子时干规则可带回八字正排', async () => {
  for (const nightZiStemMode of ['current-day', 'next-day'] as const) {
    const rules = { ziHourMode: 'split-zi', nightZiStemMode } as const;
    const chart = await calculateBaziPillars(birth(2024, 6, 15, 23, 30), undefined, rules);
    const pillars = { year: chart.pillars.year.ganZhi, month: chart.pillars.month.ganZhi, day: chart.pillars.day.ganZhi, hour: chart.pillars.hour.ganZhi };
    const result = searchBaziDates({ startYear: 2024, endYear: 2024, pillars, rules });
    assert.deepEqual(result.candidates.map(({ start }) => start.slice(11, 13)), nightZiStemMode === 'current-day' ? ['00', '23'] : ['23']);
    for (const { birthRange, startTimestamp, endTimestamp, rules: transferRules } of result.candidates) {
      assert.ok(birthRange);
      assert.equal(Date.parse(birthRange.start), startTimestamp);
      assert.equal(Date.parse(birthRange.end), endTimestamp);
      assert.deepEqual(transferRules, rules);
      const forward = await calculate('bazi', { question: '核对四柱', birthRange, rules: transferRules });
      assert.deepEqual(forward.data.unknown?.common, pillars);
    }
  }
});

test('紫微参考流月按实盘边界列正月、旧年腊月与闰月两段', async () => {
  const input = { ...person(1995, 'male'), question: '看2026年2月运势', includeTimeline: true, referenceTime: '2026-02-15T12:00:00+08:00' };
  const result = await calculate('ziwei', input);
  const block = result.prompt.text.split('参考流月：')[1].split('\n\n')[0];
  assert.match(block, /农历12月己丑.*流月命宫叠本命.*化/);
  assert.match(block, /农历1月庚寅.*流月命宫叠本命.*化/);
  assert.match(block, /2026-02-16 15:00:00Z/);
  const follow = await reprompt({ method: 'ziwei', result, question: '看2025年8月运势' });
  const leap = follow.prompt.text.split('参考流月：')[1].split('\n\n')[0];
  assert.match(leap, /农历闰6月（初一至十五）/);
  assert.match(leap, /农历闰6月（十六至月末）/);
  assert.match(leap, /农历7月/);
  const exact = await calculate('ziwei', { ...input, rules: { horoscopeDivide: 'exact' } });
  assert.match(exact.prompt.text, /参考流月：[\s\S]*节气丑月己丑[\s\S]*节气寅月庚寅/);
});

test('全书戊庚四化覆盖生年、宫干和运限，旧表存盘仍可核验', async () => {
  for (const [year, stem, science, avoid, oldScience] of [
    [2028, '戊', '右弼', '天机', '太阳'], [2020, '庚', '太阴', '天同', '天同'],
  ] as const) {
    const source = { ...person(year, 'male'), referenceTime: `${year}-07-15T12:00:00+08:00`, rules: { mutagenSchool: 'quanshu' as const } };
    const chart = await calculateZiweiIndependentData(source);
    assert.ok('natal' in chart && chart.reference);
    const findStar = (name: string) => chart.natal.palaces.flatMap((p) => [...p.majorStars, ...p.minorStars]).find((s) => s.name === name);
    assert.equal(findStar(science)?.mutagen, '科');
    assert.equal(findStar(avoid)?.mutagen, '忌');
    assert.equal(chart.reference.layers.yearly.mutagen[2], science);
    assert.equal(chart.reference.layers.yearly.mutagen[3], avoid);
    assert.ok(chart.natal.palaces.some((p) => p.heavenlyStem === stem && p.flyingTransformations[2].star === science));
    const saved = await calculateZiweiIndependentData(source, undefined, undefined, undefined,
      { legacyQuanshu: true, legacyPrimaryVoidOnly: true });
    assert.ok('reference' in saved && saved.reference?.layers.yearly.mutagen[2] === oldScience);
    assert.match((await promptForSavedZiweiIndependent(saved, source, '旧表追问')).text, /旧表追问/);
    saved.reference!.layers.yearly.mutagen[2] = '伪造';
    await assert.rejects(() => promptForSavedZiweiIndependent(saved, source, '旧表追问'), /不一致/);
  }
});

test('金神格火制得力取火忌水，水破或缺少取用规则的外格不可抢主格', async () => {
  const result = await calculate('bazi', { question: '格局', birth: birth(2020, 5, 6, 2), rules: { patternMode: 'special-first' } });
  assert.equal(result.data.chart?.patternOverview.pattern, '金神格');
  assert.deepEqual(result.data.chart?.usefulGod.favorableWuxing, ['火']);
  assert.deepEqual(result.data.chart?.usefulGod.unfavorableWuxing, ['水']);
  assert.match(result.prompt.text, /金神格以火制得力/);
  assert.deepEqual(result.data.chart?.usefulBaseline.favorable, ['火']);
  assert.deepEqual(result.data.chart?.usefulStrategy.unfavorable, ['水']);
  const wet = buildPillarFacts({ year: '癸亥', month: '丁巳', day: '己酉', hour: '乙丑' });
  const match = detectBaziSpecialPatterns(wet, buildDayMasterStrength(wet, '丙')).find(({ id }) => id === 'jin-shen');
  assert.equal(match?.status, '成中有破');
  assert.ok(match.breakingFactors.some((line) => /火制受破/.test(line)));
  const ordinary = await calculate('bazi', { question: '格局', birth: birth(1990, 1, 3, 12), rules: { patternMode: 'special-first' } });
  assert.equal(ordinary.data.chart?.patternOverview.pattern, '正财格');
  assert.ok(ordinary.data.chart?.patternOverview.externalCompanions?.some(({ name, status }) => name === '日德格' && status === '条件成立'));
});

test('辛日寅月甲丙并透为财主官兼，保留丙司权证据', async () => {
  const { data, prompt } = await calculate('bazi', { question: '取格', birth: birth(1903, 2, 12, 16) });
  assert.equal(data.chart?.patternOverview.pattern, '正财格');
  assert.deepEqual(data.chart?.ordinaryPattern.companionPatterns, [{ pattern: '正官格', rule: '正官', stem: '丙', positions: ['hour'], isCommander: true }]);
  assert.equal(data.chart?.ordinaryPattern.commander.stem, '丙');
  assert.match(prompt.text, /正官格兼格.*丙透且司权/);
});

test('紫微旬空保留同阴阳主空与另一宫副空，截路两星各自保留', async () => {
  const { data } = await calculate('ziwei', { ...person(2024, 'male'), question: '旬空' });
  assert.ok('natal' in data);
  const branchOf = (name: string) => data.natal.palaces.find((p) => p.adjectiveStars.some((star) => star.name === name))?.earthlyBranch;
  assert.deepEqual(['旬空', '副旬空', '截路', '空亡'].map(branchOf), ['寅', '卯', '申', '酉']);
  const yin = await calculate('ziwei', { ...person(2025, 'male'), question: '旬空' });
  assert.ok('natal' in yin.data);
  assert.ok(yin.data.natal.palaces.find((p) => p.earthlyBranch === '卯')?.adjectiveStars.some(({ name }) => name === '旬空'));
});

test('普通极弱盘与杀破狼动局保留强弱张力', async () => {
  const { data } = await calculate('bazi-ziwei', {
    question: '两盘结构', birth: birth(1992, 10, 6, 23), gender: 'male',
  });
  assert.ok(data.corroboration?.crossSystemBalance.tensions.some(({ topic }) => topic.includes('身弱 vs 紫微杀破狼')));
});

test('紫微合盘定点、逐年与叠合保留童限类型和范围', async () => {
  const result = await calculate('ziwei-synastry', {
    question: '同步运限', person1: person(2024, 'male'), person2: person(1990, 'female'),
    referenceTime: '2024-06-16T12:00:00+08:00', syncYears: { startYear: 2024, endYear: 2024 },
  });
  const expected = { kind: 'childhood', range: [1, 1] };
  assert.deepEqual(result.data.horoscopeComparison?.person1.decadalPeriod, expected);
  assert.deepEqual(result.data.annualSync?.years[0].person1?.decadalPeriod, expected);
  assert.match(result.prompt.text, /第一人\[童限（1–1岁）/);
  assert.match(result.prompt.text, /第一人童限入第二人本命/);
  assert.match((await reprompt({ method: 'ziwei-synastry', result, question: '追问运限' })).prompt.text, /童限（1–1岁）/);
});

test('八字合盘喜忌覆盖汇总由两向最终裁定派生', async () => {
  const { data: { compatibility } } = await calculate('bazi-synastry', {
    question: '喜忌互补', person1: { ...birth(1995, 6, 15), gender: 'male' }, person2: { ...birth(1990, 6, 15), gender: 'female' },
  });
  const statuses = Object.values(compatibility.finalUsefulGodCoverage).map(({ status }) => status);
  assert.deepEqual(statuses, ['已判定', '已判定']);
  assert.equal(compatibility.usefulGodCoverage.status, '已判定');
});

test('合参八字流年直接读取该柱十神', async () => {
  const result = await calculate('bazi', { ...person(1995, 'male'), question: '岁运', referenceTime: '2025-05-15T10:00:00+08:00' });
  assert.match(extractCompactTimingLine('bazi', { systemId: 'bazi', payload: {}, result })!, /流年乙巳（偏印）/);
});

test('命录双盘岁运、家庭与身心都有实际交叉锚点', async () => {
  const input = {
    ...person(1995, 'male'), question: '命录主题', include: { astrolabe: false, bazhai: false },
    referenceTime: '2025-05-15T10:00:00+08:00',
  };
  const overview = await calculate('minglu', input);
  const timing = overview.data.crossSynthesis.dimensions.find(({ id }) => id === 'timing');
  assert.match(timing?.baziFocus ?? '', /流年乙巳（偏印）/);
  assert.match(timing?.ziweiFocus ?? '', /流年乙巳/);
  assert.ok(overview.data.crossSynthesis.baziZiweiCorroboration?.timing);
  for (const topic of ['family', 'health'] as const) {
    const result = await calculate('minglu', { ...input, prompt: { topic } });
    const dim = result.data.crossSynthesis.dimensions.find(({ id }) => id === topic);
    assert.match(dim?.baziFocus ?? '', topic === 'family' ? /年柱.*时柱/ : /月柱.*日主.*调候/);
    assert.match(dim?.ziweiFocus ?? '', topic === 'family' ? /父母宫.*兄弟宫.*子女宫.*田宅宫/ : /疾厄宫.*福德宫/);
    assert.match((await reprompt({ method: 'minglu', result, question: '再问', prompt: { topic } })).prompt.text, new RegExp(dim!.label));
  }
});
