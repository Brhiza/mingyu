import assert from 'node:assert/strict';
import test from 'node:test';
import { calculate, reprompt } from '../../src/core';
import { applyGlobalRulesToPayload, DEFAULT_GLOBAL_RULES } from '../../src/web/web-settings';
import { getMethodSchoolRuleSections } from '../../src/web/method-school-rules';
import { createDefaultHouseProfile } from '../../src/app/components/fengshui/fengshui-store';
import { computeWorkbenchSnapshot } from '../../src/app/components/fengshui/fengshui-engine';

const base = { question: '核对原盘与流派', currentTime: '2026-06-15T04:00:00Z' };
const birth = { year: 2024, month: 2, day: 5, clock: { kind: 'exact', hour: 23, minute: 10, second: 0 }, timezone: 8 } as const;
const at = '2024-02-05T15:10:00Z';
const gender = 'male';
const baziRules = { yearBoundary: 'lunar-new-year', ziHourMode: 'split-zi' } as const;
const ziweiRules = { algorithm: 'zhongzhou', dayDivide: 'current', mutagenSchool: 'quanshu' } as const;
const combined = { baziRules, ziweiRules };
const observer = { longitude: 118, latitude: 32, timezone: 8 };
const orientation = { kind: 'mountain', sitMountain: '子' } as const;
const construction = { year: 2008 };
const person = { kind: 'birth', year: 2024, month: 2, day: 5, timezone: 8, gender } as const;
const extract = (ps: Record<string, { ganZhi: string }>) => Object.values(ps).map(p => p.ganZhi);

test('同一精确瞬时默认与自选分别比单盘、即时、八紫、运势、姓名与起名', async () => {
  for (const custom of [false, true]) {
    const params = custom ? combined : {};
    const bzOpts = custom ? { baziRules } : {};
    const bz = await calculate('bazi', { ...base, birth, gender, ...(custom && { rules: baziRules }) });
    const zw = await calculate('ziwei', { ...base, birth, gender, ...(custom && { rules: ziweiRules }) });
    const together = await calculate('bazi-ziwei', { ...base, birth, gender, ...params });
    const now = await calculate('instant', { ...base, at, type: 'bazi-ziwei', ...params });
    const fortune = await calculate('fortune', { ...base, birth, gender, ...params });
    const name = await calculate('chinese-name', { ...base, fullName: '王安', birth, ...bzOpts });
    const naming = await calculate('chinese-naming', { ...base, surname: '王', givenNameLength: 1, generationCharacter: '安', birth, ...bzOpts });
    const expected = custom ? ['癸卯', '丙寅', '己亥', '丙子'] : ['甲辰', '丙寅', '庚子', '丙子'];
    assert.deepEqual(extract(bz.data.chart.pillars), expected);
    assert.deepEqual(extract(together.data.charts.bazi.chart.pillars), expected);
    assert.deepEqual(extract(now.data.bazi.pillars), expected);
    assert.deepEqual(Object.values(fortune.data.baziSummary.natalPillars), expected);
    for (const r of [name, naming]) assert.deepEqual(r.data.birthContext.segments[0].pillars, expected);
    assert.equal(now.data.ziwei.soulBranch, zw.data.natal.soulBranch);
    assert.equal(together.data.charts.ziwei.natal.soulBranch, zw.data.natal.soulBranch);
    assert.equal(fortune.data.ziweiSummary.natalMingPalace, zw.data.natal.soulBranch);
    for (const r of [together, now, fortune, name, naming]) {
      if (custom) assert.match(r.prompt.text, /换年=正月初一，子时=早晚子分日/);
    }
    const again = await reprompt({ method: 'bazi-ziwei', result: together, question: base.question });
    assert.equal(again.prompt.text, together.prompt.text);
  }
});

test('正月、冬至与整日交节正反算闭合。正月初一零点切开跨年子时', async () => {
  const cases = [
    ['2024-02-09T23:00:00', '2024-02-10T00:00:00', '癸卯 丙寅 甲辰 甲子', { yearBoundary: 'lunar-new-year' }],
    ['2024-02-10T00:00:00', '2024-02-10T01:00:00', '甲辰 丙寅 甲辰 甲子', { yearBoundary: 'lunar-new-year' }],
    ['2023-01-25T13:00:00', '2023-01-25T15:00:00', '癸卯 癸丑 癸未 己未', { yearBoundary: 'lunar-new-year' }],
    ['2023-12-23T13:00:00', '2023-12-23T15:00:00', '甲辰 甲子 乙卯 癸未', { yearBoundary: 'dongzhi' }],
    ['2024-02-04T11:00:00', '2024-02-04T13:00:00', '甲辰 丙寅 戊戌 戊午', { solarTermMode: 'civil-day' }],
  ] as const;
  for (const [start, end, columns, rules] of cases) {
    const [year, month, day, hour] = columns.split(' ');
    const y = Number(start.slice(0, 4));
    const r = await calculate('bazi-reverse', { ...base, pillars: { year, month, day, hour }, startYear: y, endYear: y, rules });
    assert.equal(r.data.candidateCount, 1);
    const candidate = r.data.candidates[0];
    assert.equal(candidate.start, start + '+08:00');
    assert.equal(candidate.end, end + '+08:00');
    const forward = await calculate('bazi', { ...base, birthRange: candidate.birthRange });
    for (const seg of forward.data.unknown.segments) assert.deepEqual(extract(seg.pillars), columns.split(' '));
    assert.match(forward.prompt.text, /排盘口径/);
  }
});

test('八宅按立春或农历新年切换，住宅同口径且玄空年盘独立', async () => {
  // 2024 立春早于正月，2023 正月早于立春。年模 9 为 8、7，男命依次为 3 震、4 巽。
  for (const [year, month, day, lichun, lunar] of [
    [2024, 2, 3, 2023, 2023], [2024, 2, 5, 2024, 2023], [2024, 2, 10, 2024, 2024],
    [2023, 1, 25, 2022, 2023],
  ]) {
    const birthPerson = { ...person, year, month, day };
    const standard = await calculate('bazhai', { ...base, person: birthPerson });
    const customPerson = { ...birthPerson, yearBoundary: 'lunar-new-year' } as const;
    const alternative = await calculate('bazhai', { ...base, person: customPerson });
    assert.equal(standard.data.persons[0].year, lichun);
    assert.equal(alternative.data.persons[0].year, lunar);
    assert.match(alternative.prompt.text, /正月初一/);
    const flow = { kind: 'date', year: 2024, month: 2, day: 5 } as const;
    const residence = await calculate('residential', { ...base, person: customPerson, orientation, construction, flow });
    assert.deepEqual(residence.data.bazhai.persons, alternative.data.persons);
    assert.equal(residence.data.xuankong.flow.year.year, 2024);
    assert.match(residence.prompt.text, /正月初一/);
  }
  const boundary = await calculate('bazhai', { ...base, person: { ...person, day: 9, timezone: 0, yearBoundary: 'lunar-new-year' } });
  assert.equal(boundary.data.birth.boundary, Date.parse('2024-02-09T16:00:00Z'));
  assert.deepEqual(boundary.data.persons.map(p => p.gua), ['巽', '震']);
});

test('住宅工作台读取真实的年界和换遁设置，资料中的建造年不会遮蔽流时', () => {
  const profile = createDefaultHouseProfile({
    residents: [{ id: 'r1', name: '甲', birthYear: 2024, birthMonth: 2, birthDay: 5, gender, role: '宅主' }],
    primaryResidentId: 'r1', constructionYear: 2008, orientationKind: 'mountain', sitMountain: '子',
    flowGranularity: 'date', flowDate: '2026-06-15', flowHour: 13,
  });
  const before = computeWorkbenchSnapshot(profile);
  const after = computeWorkbenchSnapshot(profile, { bazhai: { yearBoundary: 'lunar-new-year' }, xuankong: { hourDunMode: 'nearest-jiazi' } });
  assert.equal(before.residentAnalyses[0].selectedBirthYear, 2024);
  assert.equal(after.residentAnalyses[0].selectedBirthYear, 2023);
  assert.match(after.rawResidentialResult.prompt.text, /流时（13:00:00）.*最近甲子日/);
});

test('阳宅三要解读有实测才核门主灶，缺位不把假设当实测', async () => {
  const result = await calculate('bazhai', { ...base, person: { kind: 'gua', mingGua: '坎' }, house: orientation, prompt: { schools: ['yangzhaisanyao'] } });
  assert.match(result.prompt.text, /阳宅三要禁忌待核/);
  assert.doesNotMatch(result.prompt.text, /阳宅三要禁忌：门主灶未触/);
  const again = await reprompt({ method: 'bazhai', result, question: '大门在东，主卧在南，灶位在西北' });
  assert.match(again.prompt.text, /实测阳宅三要核验/);
  assert.match(again.prompt.text, /阳宅三要禁忌（.*火烧天门/);
});

test('即时盘各子盘只读所选证据，旧安星字段保持可用，禁止混入别盘', async () => {
  for (const [type, schools, evidence] of [
    ['bazi', ['ziping', 'tiaohou'], /即时八字·子平：月柱/],
    ['ziwei', ['sanhe', 'feixing'], /即时紫微·飞星：命宫/],
    ['astrolabe', ['western-classical', 'western-modern'], /即时星盘·古典：太阳在/],
    ['qizheng', ['guolao', 'qintang'], /即时七政·琴堂：太阳躔/],
  ] as const) {
    const result = await calculate('instant', { ...base, type, at, observer, prompt: { schools: [...schools] } });
    assert.match(result.prompt.text, evidence);
    const again = await reprompt({ method: 'instant', result, question: base.question });
    assert.equal(result.prompt.text, again.prompt.text);
    const invalid = { schools: [type === 'bazi' ? 'sanhe' : 'ziping'] };
    await assert.rejects(calculate('instant', { ...base, type, at, observer, prompt: invalid }), /流派须与/);
    await assert.rejects(reprompt({ method: 'instant', result, question: base.question, prompt: invalid }), /流派须与/);
  }
  await assert.rejects(calculate('instant', { ...base, type: 'ziwei', at, ziweiAlgorithm: 'zhongzhou' }), /ziweiAlgorithm/);
  const modern = await calculate('instant', { ...base, type: 'ziwei', at, ziweiRules: { algorithm: 'zhongzhou' } });
  assert.match(modern.prompt.text, /中州安星/);
  await assert.rejects(calculate('instant', { ...base, type: 'ziwei', ziweiAlgorithm: 'beipai', ziweiRules }), /ziweiAlgorithm/);
});

test('起名、姓名与运势换解读时保留原盘，逐法展示原始证据与资料缺口', async () => {
  const p = { schools: ['wuge', 'sancai', 'yinxingyi', 'mingli'] };
  for (const [method, params] of [
    ['chinese-name', { fullName: '王安' }],
    ['chinese-naming', { surname: '王', givenNameLength: 1, generationCharacter: '安' }],
  ] as const) {
    const r = await calculate(method, { ...base, ...params });
    const rp = await reprompt({ method, result: r, question: base.question, prompt: p });
    assert.match(rp.prompt.text, /人格4 \+ 6 = 10/);
    assert.match(rp.prompt.text, /尾数0属水/);
    assert.match(rp.prompt.text, /音形义取证/);
    assert.match(rp.prompt.text, /未提供出生资料，不能推定命局喜忌/);
  }
  const f = await calculate('fortune', { ...base, prompt: { schools: ['huangli', 'suiyun', 'hecan'] } });
  assert.match(f.prompt.text, /黄历择时：基准日2026-06-15/);
  assert.match(f.prompt.text, /未得个人八字/);
  assert.match(f.prompt.text, /多盘合参：已列评分因子/);
});

test('全局设置按有效子项注入，显式选择优先于全局，未选保持原请求', () => {
  const settings = structuredClone(DEFAULT_GLOBAL_RULES);
  Object.assign(settings.bazi, baziRules, { fortuneRule: 'round-day' });
  Object.assign(settings.ziwei, ziweiRules, { includeTimeline: true, ageDivide: 'birthday' });
  settings.bazhai.yearBoundary = 'lunar-new-year';
  settings.prompt.schoolSelections = { instant: { schools: ['sanhe', 'tiaohou', 'guolao'] } };
  const apply = (type: Parameters<typeof applyGlobalRulesToPayload>[0], input: object) =>
    applyGlobalRulesToPayload(type, input, false, settings);
  const request = { birth, gender };
  assert.deepEqual(applyGlobalRulesToPayload('bazi-ziwei', request, false, DEFAULT_GLOBAL_RULES), request);
  assert.deepEqual(apply('bazi-ziwei', request), { ...request, baziRules: { ...baziRules, fortuneRule: 'round-day' }, ziweiRules: { ...ziweiRules, ageDivide: 'birthday' } });
  assert.deepEqual(apply('instant', { type: 'bazi' }), { type: 'bazi', baziRules, prompt: { schools: ['tiaohou'] } });
  assert.deepEqual(apply('instant', { type: 'qizheng' }), { type: 'qizheng', prompt: { schools: ['guolao'] } });
  assert.deepEqual(apply('instant', { type: 'ziwei', ziweiRules: { algorithm: 'beipai' } }), { type: 'ziwei', ziweiRules: { ...ziweiRules, algorithm: 'beipai' }, prompt: { schools: ['sanhe'] } });
  assert.deepEqual(apply('fortune', {}), {});
  assert.deepEqual(apply('residential', { person }), { person: { ...person, yearBoundary: 'lunar-new-year' } });
  assert.deepEqual(apply('residential', { person: { kind: 'gua', mingGua: '坎' } }), { person: { kind: 'gua', mingGua: '坎' } });
  for (const method of ['bazi-ziwei', 'ziwei-synastry', 'instant', 'fortune'] as const) {
    assert(!getMethodSchoolRuleSections(method).flatMap(s => s.fields).some(f => f.key === 'includeTimeline'));
  }
});

test('八宅交界候选逐年写明命宅配对，灶座与灶口分开核验', async () => {
  const result = await calculate('bazhai', {
    ...base, person: { ...person, day: 9, timezone: 0, yearBoundary: 'lunar-new-year' },
    house: orientation, prompt: { schools: ['bazhaimingjing', 'yangzhaisanyao'] },
  });
  assert.match(result.prompt.text, /2023年命卦巽（东四）与子山坎宅「同组」/);
  assert.match(result.prompt.text, /2024年命卦震（东四）与子山坎宅「同组」/);
  assert.match(result.prompt.text, /宅卦四吉方（门、主房及灶口朝向参考，灶座另核压凶）/);
  assert.doesNotMatch(result.prompt.text, /宜门\/主\/灶/);
});
