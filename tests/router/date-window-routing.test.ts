import assert from 'node:assert/strict';
import test from 'node:test';
import { collectAstrolabeRange } from '../../src/core/astrolabe-range-client';
import { calculate, reprompt } from '../../src/core';
import { methodIds } from '../../src/method-meta';
import { collectQizhengRange } from '../../src/core/qizheng-range-client';
import { CLASSIFIER_METHODS, recommendMethods } from '../../src/router-model/index';
import { inferFortuneScope } from '../../src/router-model/fortune-scope';
import { runLocalAgentPlan } from '../../src/router-model/local-agent';
import { calculateAstrolabeRangeData } from '../../src/systems/astrolabe-range';
import { calculateFullHecan } from '../../src/systems/hecan/index';

const currentTime = '2026-12-02T04:00:00Z';
const question = '请按盘面说明。';
const saved = <T>(result: T): T => JSON.parse(JSON.stringify(result));

test('未知时辰运势只采用跨晚子候选的共同日主、十神和柱间关系', async () => {
  const birth = { year: 1990, month: 6, day: 15, timezone: 8, clock: { kind: 'unknown' as const } };
  const bazi = await calculate('bazi', { birth, question });
  assert.equal(bazi.data.unknown!.common.day, null);
  assert.deepEqual([...new Set(bazi.data.unknown!.segments.map(({ pillars }) => pillars.day.ganZhi))], ['辛亥', '壬子']);

  const result = await calculate('fortune', { birth, question, currentTime, target: { year: 2026, month: 12, day: 3 } });
  const summary = result.data.baziSummary!;
  assert.equal(summary.dayMaster, null);
  assert.equal(summary.dayMasterElement, null);
  assert.deepEqual(summary.flowTenGods, { year: null, month: null, day: null });
  assert.ok(summary.unresolvedPillarRelations?.includes('day'));
  assert.equal(summary.pillarHits!.some((hit) => hit.kind === 'fuyin' && hit.layer === 'day'), false);
  assert.equal(result.data.overview.scoreFactors.some((factor) => factor.category === 'bazi' && /流日十神|辛亥伏吟/.test(factor.label)), false);
  assert.match(result.prompt.text, /日主 未定/);
  assert.match(result.prompt.text, /流日 辛亥（十神未定）/);
  const follow = await reprompt({ method: 'fortune', result: saved(result), question: '追问流日十神' });
  assert.match(follow.prompt.text, /流日 辛亥（十神未定）/);

  const nextDay = await calculate('fortune', { birth, question, currentTime, target: { year: 2026, month: 12, day: 4 } });
  for (const layer of ['year', 'month']) {
    assert.ok(nextDay.data.baziSummary!.pillarHits!.some((hit) => hit.layer === layer && hit.kind === 'clash'));
  }
  const stable = await calculate('fortune', { question, currentTime, birthRange: {
    start: '1990-06-15T04:00:00Z', end: '1990-06-15T04:00:02Z', timezone: 8,
  }, target: { year: 2026, month: 12, day: 3 } });
  assert.equal(stable.data.baziSummary!.dayMaster, '辛');
  assert.equal(stable.data.baziSummary!.flowTenGods.day, '比肩');
  assert.ok(stable.data.baziSummary!.pillarHits!.some((hit) => hit.kind === 'fuyin' && hit.layer === 'day'));
});

test('上海历史夏令时出生的命录和合参按原 IANA 民用生日换宫', async () => {
  const date = { year: 1990, month: 6, day: 15 };
  const clock = { hour: 0, minute: 30, second: 0 };
  const location = { longitude: 121.47, latitude: 31.23 };
  const timeZoneId = 'Asia/Shanghai';
  const birth = { ...date, clock: { kind: 'exact' as const, ...clock }, timeZoneId, timezone: 9 };
  const at = '1992-06-14T16:00:00Z';
  const independent = await calculate('astrolabe', { question, birth: { ...date, ...clock, ...location, timeZoneId }, flow: {
    reference: { kind: 'instant', at }, techniques: ['profection'],
  } });
  const minglu = await calculate('minglu', { question, birth, location, gender: 'female', referenceTime: at, include: { ziwei: false, bazhai: false } });
  const hecan = await calculateFullHecan({ question, birth, location, referenceTime: at, systems: ['astrolabe'] });
  const hecanAstro = hecan.computedMap.astrolabe!.result.data as typeof independent.data;
  assert.deepEqual(hecan.omitted, []);
  assert.equal(hecan.computedMap.astrolabe!.payload.birth.timeZoneId, timeZoneId);
  for (const chart of [independent.data, minglu.data.astrolabe!, hecanAstro]) {
    assert.equal(chart.basis.utcDateTime, '1990-06-14T15:30:00.000Z');
    assert.deepEqual(chart.flow!.profection, independent.data.flow!.profection);
    assert.equal(chart.flow!.profection!.ageYears, 1);
    assert.equal(chart.flow!.profection!.annual.house, 2);
  }
  const follow = await reprompt({ method: 'minglu', result: saved(minglu), question: '追问小限' });
  assert.match(follow.prompt.text, /追问小限/);
});

test('半年、季度和季节共用绑定年份，八字流月提示沿用解析结果', async () => {
  const scope = (query: string) => inferFortuneScope(query, undefined, Date.parse(currentTime));
  const pairs = (query: string) => scope(query).months.map(({ year, month }) => [year, month]);
  assert.deepEqual(pairs('后年上半年运势'), [1, 2, 3, 4, 5, 6].map((month) => [2028, month]));
  assert.deepEqual(pairs('2027 年下半年运势'), [7, 8, 9, 10, 11, 12].map((month) => [2027, month]));
  assert.deepEqual(pairs('今年开春运势'), [[2026, 2], [2026, 3], [2026, 4]]);
  assert.deepEqual(pairs('后年第三季度流月'), [[2028, 7], [2028, 8], [2028, 9]]);
  assert.deepEqual(pairs('2027 年冬季流月'), [[2027, 11], [2027, 12], [2028, 1]]);
  assert.deepEqual(pairs('提到明年只是背景，主要看今年夏天的运势'), [[2026, 5], [2026, 6], [2026, 7]]);

  const result = await calculate('bazi', {
    question: '后年上半年运势', currentTime, gender: 'female',
    birth: { year: 1990, month: 6, day: 15, timezone: 8, clock: { kind: 'exact', hour: 12, minute: 0, second: 0 } },
  });
  const monthLine = result.prompt.text.split('\n').find((line) => line.startsWith('流月('))!;
  assert.deepEqual(monthLine.match(/\d{4}\/\d{1,2}月/g), [1, 2, 3, 4, 5, 6].map((month) => `2028/${month}月`));
});

test('整周从周一开始，具体星期和周末优先，年月来自目标窗口', () => {
  const scope = (query: string, at = currentTime) => inferFortuneScope(query, undefined, Date.parse(at));
  const dates = (query: string, at?: string) => scope(query, at).dates.map(({ month, day }) => [month, day]);
  assert.deepEqual(dates('本周每天运势'), [[11, 30], [12, 1], [12, 2], [12, 3], [12, 4], [12, 5], [12, 6]]);
  assert.deepEqual(dates('未来一周每天运势')[0], [12, 2]);
  for (const [query, expected] of [
    ['周末运势', [[12, 5], [12, 6]]],
    ['这周末运势', [[12, 5], [12, 6]]],
    ['下周末运势', [[12, 12], [12, 13]]],
  ] as const) assert.deepEqual(dates(query), expected);
  assert.deepEqual(scope('本周安排，主要看本周五').anchorDate, { year: 2026, month: 12, day: 4 });
  const crossYear = scope('本周每天', '2027-01-01T04:00:00Z');
  assert.deepEqual(crossYear.dates[0], { year: 2026, month: 12, day: 28 });
  assert.deepEqual(crossYear.years, [2026, 2027]);
  assert.deepEqual(crossYear.months, [{ year: 2026, month: 12 }, { year: 2027, month: 1 }]);
});

test('喀土穆正午跳时仅省略无法起盘的宿曜，保留未知时辰八字和紫微', async () => {
  const birth = { year: 2000, month: 1, day: 15, timeZoneId: 'Africa/Khartoum', clock: { kind: 'unknown' as const } };
  const result = await calculateFullHecan({ birth, question, gender: 'female', systems: ['bazi', 'ziwei', 'suyao'] });
  assert.deepEqual(result.result.data.computedSystems, ['bazi', 'ziwei']);
  assert.equal(result.result.data.alignment?.kind, 'candidates');
  assert.equal(result.omitted.length, 1);
  assert.equal(result.omitted[0].id, 'suyao');
  assert.match(result.omitted[0].reason, /不存在|跳时|正午/);
});

const rangeSource = {
  question, currentTime,
  birth: { year: 2024, month: 6, day: 15, hour: 17, minute: 24, second: 30, timezone: 0, longitude: 0, latitude: 40 },
  range: { start: '2024-06-15T17:24:30Z', end: '2024-06-15T17:24:32Z', pageSize: 2 },
};
const astroRangeSource = { ...rangeSource, flow: {
  reference: { kind: 'instant' as const, at: currentTime }, techniques: ['astrocartography' as const],
} };

test('迁移线端点和中点按相同经度分支展开，逐秒与跨页一致', async () => {
  const page = await calculate('astrolabe-range', astroRangeSource);
  const merged = await collectAstrolabeRange({ ...astroRangeSource, range: { ...rangeSource.range, pageSize: 1 } }, (input) => calculateAstrolabeRangeData(input));
  assert.equal(page.data.branches.length, 1);
  assert.deepEqual(merged.data.branches, page.data.branches);
  const branch = page.data.branches[0];
  const first = branch.first.flow!.astrocartography!.bodyLines.find(({ body }) => body === 'sun')!.ascBandLonRange!;
  const last = branch.last.flow!.astrocartography!.bodyLines.find(({ body }) => body === 'sun')!.ascBandLonRange!;
  assert.ok(Math.abs(first.minLon - last.minLon) > 359);
  const shift = Math.round((first.sampleMidLon - last.sampleMidLon) / 360) * 360;
  for (const key of ['minLon', 'maxLon', 'sampleMidLon'] as const) {
    const metric = branch.metrics[`flow.astrocartography.bodyLines.sun.ascBandLonRange.${key}`];
    assert.equal(metric.first, first[key]);
    assert.equal(metric.last, last[key] + shift);
    assert.ok(metric.max - metric.min < 0.1);
  }
  const archived = await calculateAstrolabeRangeData(astroRangeSource, undefined, { legacyBandMetrics: true });
  const follow = await reprompt({ method: 'astrolabe-range', result: saved({ ...page, data: archived }), question: '追问迁移线' });
  assert.match(follow.prompt.text, /追问迁移线/);
});

test('晚子时反推范围可以原样进入八字、姓名分析和起名，且支持保存后追问', async () => {
  const pillars = { year: '庚午', month: '壬午', day: '辛亥', hour: '庚子' };
  const rules = { ziHourMode: 'split-zi' as const, nightZiStemMode: 'next-day' as const };
  const reverse = await calculate('bazi-reverse', { pillars, rules, startYear: 1990, endYear: 1990, question });
  const birthRange = reverse.data.candidates[0].birthRange!;
  assert.match(birthRange.start, /^1990-06-15T23:00:00/);
  assert.deepEqual(birthRange.rules, rules);
  assert.match(reverse.prompt.text, /用于八字、姓名分析或起名的出生范围/);
  const bazi = await calculate('bazi', { birthRange, question });
  assert.equal(bazi.data.unknown!.common.day, '辛亥');

  const name = await calculate('chinese-name', { birthRange, fullName: '张知远', question });
  const naming = await calculate('chinese-naming', { birthRange, surname: '张', limit: 3, question });
  for (const result of [name, naming]) {
    assert.deepEqual(result.data.birthContext!.rangeInput!.rules, rules);
    for (const segment of result.data.birthContext!.segments) assert.deepEqual(segment.pillars, Object.values(pillars));
    const follow = await reprompt({ method: result.method, result: saved(result), question: '追问用字' });
    assert.match(follow.prompt.text, /追问用字/);
  }
  const currentDay = await calculate('bazi-reverse', {
    pillars: { ...pillars, hour: '戊子' }, rules: { ...rules, nightZiStemMode: 'current-day' },
    startYear: 1990, endYear: 1990, question,
  });
  const currentDayRange = currentDay.data.candidates.find(({ start }) => start.includes('T23:00:00'))!.birthRange!;
  const currentDayName = await calculate('chinese-name', { birthRange: currentDayRange, fullName: '张知远', question });
  assert.equal(currentDayName.data.birthContext!.segments[0].pillars[3], '戊子');

  const { rules: _rules, ...oldRange } = birthRange;
  await assert.rejects(() => calculate('chinese-name', { birthRange: oldRange, fullName: '张知远', question }), /不一致/);
  const legacyReverse = saved(reverse);
  delete legacyReverse.data.candidates[0].birthRange!.rules;
  assert.match((await reprompt({ method: 'bazi-reverse', result: legacyReverse, question })).prompt.text, /重排沿用/);
});

test('禁用全部自动分类时返回空推荐，明确指定仍有效', async () => {
  for (const disabledMethods of [CLASSIFIER_METHODS, methodIds]) {
    for (const query of ['我想了解整体事业走向', '我出生于1990年6月15日13:20，想了解事业', '13800138000']) {
      const routing = recommendMethods({ query, disabledMethods });
      assert.deepEqual(routing.recommendations, []);
      assert.equal(routing.recommendedFramework, null);
      assert.match(routing.noRecommendationReason!, /没有启用/);
      const plan = await runLocalAgentPlan(query, { disabledMethods });
      assert.deepEqual(plan.routing.recommendations, []);
      assert.equal(plan.analysis.recommendedFramework, null);
      assert.equal(plan.routing.calibrationSuggested, false);
    }
  }
  const query = '请用六爻看看面试。';
  assert.deepEqual(recommendMethods({ query, disabledMethods: methodIds }).recommendations.map(({ method }) => method), ['liuyao']);
  assert.deepEqual((await runLocalAgentPlan(query, { disabledMethods: methodIds })).routing.recommendations.map(({ method }) => method), ['liuyao']);
});

test('9 项新增术数的中文规则与方法名在分类入口和本地助手均可命中', async () => {
  for (const [method, alias] of [
    ['sanshan-shengbei', '掷筶'],
    ['runes', '卢恩'],
    ['ziwei-cards', '紫微抽牌'],
    ['yapai', '参禅图谱'],
    ['horary', '卜卦占星'],
    ['vedic', '印占'],
    ['suyao', '二十七宿'],
    ['human-design', '人类图'],
    ['maya', '玛雅印记'],
  ] as const) {
    assert.ok(methodIds.includes(method));
    assert.ok(!CLASSIFIER_METHODS.includes(method));
    for (const query of [`请用${alias}看看事业走向`, `使用 ${method} 看事业`]) {
      assert.equal(recommendMethods({ query, disabledMethods: methodIds }).recommendations[0]?.method, method, query);
      assert.equal((await runLocalAgentPlan(query)).routing.recommendations[0]?.method, method, query);
    }
  }
});

test('即时星盘与七政保留香港历史秒级偏移，即时和追问输出星盘尊贵', async () => {
  const at = '1900-06-15T04:00:00Z';
  const observer = { latitude: 22.3, longitude: 114.2, timeZoneId: 'Asia/Hong_Kong' };
  const birth = { ...observer, year: 1900, month: 6, day: 15, hour: 11, minute: 36, second: 42 };
  const astro = await calculate('astrolabe', { question, birth });
  const qizheng = await calculate('qizheng', { question, birth });
  for (const type of ['astrolabe', 'qizheng'] as const) {
    const result = await calculate('instant', { question, type, at, observer });
    assert.equal(result.data.basis.localDateTime, '1900-06-15T11:36:42');
    assert.equal(result.data.basis.timezone * 3600, 7 * 3600 + 36 * 60 + 42);
    assert.equal(result.data.astrolabe?.basis.utcDateTime ?? result.data.qizheng!.basis.utcTimestamp,
      type === 'astrolabe' ? astro.data.basis.utcDateTime : qizheng.data.basis.utcTimestamp);
  }
  await assert.rejects(() => calculate('instant', {
    question, type: 'astrolabe', at, observer: { latitude: 22.3, longitude: 114.2, timezone: 7 + 2202 / 3600 },
  }), /整分钟/);
  const result = await calculate('instant', { question, type: 'astrolabe', at: '2024-06-15T04:00:00Z',
    observer: { latitude: 39.9, longitude: 116.4, timezone: 8 } });
  const follow = await reprompt({ method: 'instant', result: saved(result), question });
  for (const { text } of [result.prompt, follow.prompt]) {
    assert.match(text, /^水星 .*入庙/m);
    assert.match(text, /^火星 .*失势/m);
    assert.match(text, /^木星 .*失势/m);
  }
});

test('两类完整范围与单页和保存追问共用解读与交付契约', async () => {
  const astroPage = await calculate('astrolabe-range', rangeSource);
  const qizhengPage = await calculate('qizheng-range', rangeSource);
  const paginated = { ...rangeSource, range: { ...rangeSource.range, pageSize: 1 } };
  const astro = await collectAstrolabeRange(paginated, async (input) => (await calculate('astrolabe-range', input)).data);
  const qizheng = await collectQizhengRange(paginated, async (input) => (await calculate('qizheng-range', input)).data);
  for (const result of [astroPage, qizhengPage, astro, qizheng]) {
    assert.match(result.prompt.text, /【解读与交付契约】/);
    const follow = await reprompt({ method: result.method, result: saved(result), question: '追问范围' });
    assert.match(follow.prompt.text, /【解读与交付契约】/);
  }
});
