import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveExplicitLunarBirthToSolar } from '../../src/systems/shared/lunar-birth';
import { findNearestGanzhiDates } from '../../src/systems/shared/ganzhi-date-scan';
import { formatCappedList } from '../../src/systems/shared/list-format';
import { shichenLongitudeWindow } from '../../src/systems/shared/natal-boundary';
import { buildCrossSchoolConsensus, formatSchoolAlgorithmSection } from '../../src/systems/school-algorithms/format';
import { extractSeasonalMonths, requestedAges } from '../../src/router-model/date-range-parser';
import { inferFortuneScope } from '../../src/router-model/fortune-scope';
import { fitAgentContext } from '../../src/web/web-agent-context';
import { compactClassicsForUser } from '../../src/prompt/prompt-contract-compactor';
import type { AgentApiMessage } from '../../src/ai';

const monthWindow = (count: number, offset = 0, start = { year: 2026, month: 6 }) =>
  Array.from({ length: count }, (_, i) => {
    const total = start.year * 12 + start.month - 1 + offset + i;
    return { year: Math.floor(total / 12), month: ((total % 12) + 12) % 12 + 1 };
  });

test('R8 P0-1 lunar-birth: 二十几完整识别、拒绝越界与非法廿十、支持繁体农历', () => {
  const day23 = resolveExplicitLunarBirthToSolar('农历1994年五月二十三');
  assert.equal(day23.ok, true);
  if (day23.ok) assert.equal(day23.lunarDay, 23);

  const day25 = resolveExplicitLunarBirthToSolar('农历1994年五月二十五日');
  assert.equal(day25.ok, true);
  if (day25.ok) assert.equal(day25.lunarDay, 25);

  const day28 = resolveExplicitLunarBirthToSolar('农历1994年五月二十八');
  assert.equal(day28.ok, true);
  if (day28.ok) assert.equal(day28.lunarDay, 28);

  const day31 = resolveExplicitLunarBirthToSolar('农历1994年五月31日');
  assert.equal(day31.ok, false);

  const day32 = resolveExplicitLunarBirthToSolar('农历1994年五月32日');
  assert.equal(day32.ok, false);

  const badNianShi = resolveExplicitLunarBirthToSolar('农历1994年冬月廿十');
  assert.equal(badNianShi.ok, false);

  const trad = resolveExplicitLunarBirthToSolar('農曆1994年正月初一');
  assert.equal(trad.ok, true);
  if (trad.ok) assert.equal(trad.solarDate, '1994-02-10');
});

test('R8 P0-4 + #468 ganzhi-date-scan: IANA 时区自动取偏移且支持 ziHourMode 晚子换日', () => {
  // 2024-06-15T02:00:00Z = 纽约夏令时 2024-06-14 22:00 (-240min)
  const nyUtc = Date.parse('2024-06-15T02:00:00Z');
  const byTzOnly = findNearestGanzhiDates(nyUtc, {
    timeZoneId: 'America/New_York',
    branches: ['戌'],
    maxDays: 20,
    limit: 1,
  });
  const byTzAndOffset = findNearestGanzhiDates(nyUtc, {
    timeZoneId: 'America/New_York',
    timezoneOffsetMinutes: -240,
    branches: ['戌'],
    maxDays: 20,
    limit: 1,
  });
  assert.deepEqual(byTzOnly, byTzAndOffset);
  assert.equal(byTzOnly[0]?.date, '2024-06-15');
  assert.equal(byTzOnly[0]?.ganZhi, '庚戌');

  const xunOnly = findNearestGanzhiDates(nyUtc, {
    timeZoneId: 'America/New_York',
    requireNextXun: true,
    branches: ['丑', '寅', '卯', '辰', '巳', '午', '未', '申', '酉', '戌', '亥', '子'],
    maxDays: 20,
    limit: 1,
  });
  const xunExplicit = findNearestGanzhiDates(nyUtc, {
    timeZoneId: 'America/New_York',
    timezoneOffsetMinutes: -240,
    requireNextXun: true,
    branches: ['丑', '寅', '卯', '辰', '巳', '午', '未', '申', '酉', '戌', '亥', '子'],
    maxDays: 20,
    limit: 1,
  });
  assert.deepEqual(xunOnly, xunExplicit);

  // 北京时间 2024-06-15 23:30 = 2024-06-15T15:30:00Z
  const lateZiUtc = Date.parse('2024-06-15T15:30:00Z');
  const mode00 = findNearestGanzhiDates(lateZiUtc, {
    timezoneOffsetMinutes: 480,
    ziHourMode: '00:00',
    startOffsetDays: 1,
    limit: 1,
  });
  const mode23 = findNearestGanzhiDates(lateZiUtc, {
    timezoneOffsetMinutes: 480,
    ziHourMode: '23:00',
    startOffsetDays: 1,
    limit: 1,
  });
  assert.equal(mode00[0]?.date, '2024-06-16');
  assert.equal(mode23[0]?.date, '2024-06-17');

  // 23:30 晚子按 '23:00' 换日时，requireNextXun 也应基于次日干支计算
  const xun00 = findNearestGanzhiDates(lateZiUtc, {
    timezoneOffsetMinutes: 480,
    ziHourMode: '00:00',
    requireNextXun: true,
    limit: 1,
  });
  const xun23 = findNearestGanzhiDates(lateZiUtc, {
    timezoneOffsetMinutes: 480,
    ziHourMode: '23:00',
    requireNextXun: true,
    limit: 1,
  });
  assert.equal(xun23[0]?.date, xun00[0]?.date);
  assert.equal(xun23[0]?.offsetDays, (xun00[0]?.offsetDays ?? 0) - 1);
});

test('R8 P1-2 list-format: 非法 limit/total 与 Infinity 边界防护', () => {
  assert.equal(formatCappedList(['a', 'b', 'c'], 0.5), '');
  assert.equal(formatCappedList(['a', 'b', 'c'], NaN), '');
  assert.equal(formatCappedList(['a', 'b', 'c'], 0), '');
  assert.equal(formatCappedList(['a', 'b', 'c'], -2), '');
  assert.equal(formatCappedList(['a'], 1, { total: NaN }), 'a');
  assert.equal(formatCappedList(['a', 'b', 'c'], 2, { total: NaN }), 'a、b（共3项，列前2项）');
  assert.equal(formatCappedList(['a', 'b', 'c'], Infinity), 'a、b、c');
});

test('R8 P1-3 natal-boundary: shichenLongitudeWindow 拒绝非有限值与越界时分秒', () => {
  const ts = Date.parse('2024-06-15T04:00:00Z');
  assert.throws(() => shichenLongitudeWindow(ts, 8, NaN, 0, 0), /有限数值/);
  assert.throws(() => shichenLongitudeWindow(ts, NaN, 12, 0, 0), /有限数值/);
  assert.throws(() => shichenLongitudeWindow(ts, 8, 24, 0, 0), /24 小时制/);
  assert.throws(() => shichenLongitudeWindow(ts, 8, 12, 60, 0), /24 小时制/);
  assert.throws(() => shichenLongitudeWindow(ts, 8, 12, 0, 60), /24 小时制/);
  assert.throws(() => shichenLongitudeWindow(ts, 8, -1, 0, 0), /24 小时制/);
});

test('R8 P1-1 school-algorithms/format: 空立场过滤、NaN 分数过滤、否定词不遮蔽信号、收紧共识检测', () => {
  const emptyStanceItems = [
    {
      school: 'a',
      label: '甲派',
      ruleFocus: '事业',
      findings: ['并非木旺，仍需稳守'],
      structuredVerdict: {
        stance: '   ',
        primaryFocus: '事业',
        favorableSignals: ['木旺'],
        riskSignals: ['冲克'],
        score: NaN,
        keyConclusion: '暂稳。',
      },
    },
    {
      school: 'b',
      label: '乙派',
      ruleFocus: '事业',
      findings: ['有根'],
      structuredVerdict: {
        stance: '',
        primaryFocus: '事业',
        favorableSignals: ['木旺'],
        riskSignals: ['冲克'],
        score: 60,
        keyConclusion: '偏平。',
      },
    },
  ];

  const consensus = buildCrossSchoolConsensus(emptyStanceItems);
  assert.doesNotMatch(consensus, /立场侧重|＝／|NaN/);
  assert.match(consensus, /共现支持：木旺/);

  const rendered = formatSchoolAlgorithmSection(emptyStanceItems, '注：本文不涉及跨流派共识排序。');
  assert.doesNotMatch(rendered, /量化参考：NaN/);
  assert.match(rendered, /支持条件：木旺/);
  assert.match(rendered, /【跨流派事实对照】/);
});

test('R8 P0-2 + P1-4 date-range-parser & fortune-scope: 混合年龄、节气/初一误匹配与多季节收集', () => {
  const ref = { year: 2026, month: 6, day: 15 };

  const mixedRange = requestedAges('28周岁至29虚岁怎么样');
  assert.equal(mixedRange.mixed, true);
  assert.deepEqual(mixedRange.entries, [
    { age: 28, system: 'fullYears' },
    { age: 29, system: 'nominalAge' },
  ]);
  const mixedRangeScope = inferFortuneScope('28周岁至29虚岁怎么样', 2026, ref, 1998);
  assert.ok((mixedRangeScope.explicitAgeSpans?.length ?? 0) >= 2);
  assert.ok(mixedRangeScope.years.length > 0);

  const mixedWithBare = inferFortuneScope('28周岁和30岁和29虚岁', 2026, ref, 1998);
  assert.ok(mixedWithBare.explicitAgeSpans?.some((s) => s.age === 30 && s.system === 'nominalAge'));
  assert.ok(mixedWithBare.explicitAgeSpans?.some((s) => s.age === 30 && s.system === 'fullYears'));

  const seqAges = requestedAges('今年28周岁明年29虚岁');
  assert.deepEqual(seqAges.ages, [28, 29]);

  assert.deepEqual(extractSeasonalMonths('2026年春分是什么时候', ref, monthWindow), []);
  assert.deepEqual(extractSeasonalMonths('今年初一运势', ref, monthWindow), []);
  assert.deepEqual(extractSeasonalMonths('2026年夏至当天', ref, monthWindow), []);

  const multiSeasons = extractSeasonalMonths('去年夏天和今年冬天', ref, monthWindow);
  assert.equal(multiSeasons.length, 6);
  assert.deepEqual(multiSeasons, [
    { year: 2025, month: 5 },
    { year: 2025, month: 6 },
    { year: 2025, month: 7 },
    { year: 2026, month: 11 },
    { year: 2026, month: 12 },
    { year: 2027, month: 1 },
  ]);
});

test('R8 P0-3 web-agent-context: 180KB guardrails 与双 50K 工具均保留有效 JSON 与追问令牌', () => {
  const hugeGuardrails = '守则明细。'.repeat(20_000);
  const gCurrent: AgentApiMessage[] = [
    { role: 'user', content: '看结果' },
    {
      role: 'assistant',
      content: null,
      tool_calls: [{ id: 'g1', type: 'function', function: { name: 'calculate', arguments: '{}' } }],
    },
    {
      role: 'tool',
      tool_call_id: 'g1',
      content: JSON.stringify({
        method: 'bazi',
        label: '八字',
        repromptToken: 'tok-guard',
        promptText: '【原盘】\n甲子乙丑。',
        guardrails: hugeGuardrails,
      }),
    },
  ];
  const gFitted = fitAgentContext('系统提示', [], gCurrent);
  const gBlob = gFitted.map((m) => ('content' in m && typeof m.content === 'string' ? m.content : '')).join('\n');
  assert.match(gBlob, /tok-guard/);
  assert.match(gBlob, /guardrailsTruncated/);
  const gJsonLine = gBlob.split('\n').find((line) => line.startsWith('{"') && line.includes('tok-guard'));
  assert.ok(gJsonLine, 'expected a valid JSON tool entry for huge guardrails');
  const gParsed = JSON.parse(gJsonLine);
  assert.equal(gParsed.repromptToken, 'tok-guard');
  assert.equal(gParsed.guardrailsTruncated, true);

  const bigBody = (tag: string) => `${tag}：` + '甲乙丙丁戊己庚辛壬癸子丑寅卯辰巳午未申酉戌亥。'.repeat(2_200);
  const mCurrent: AgentApiMessage[] = [
    { role: 'user', content: '合看两盘' },
    {
      role: 'assistant',
      content: null,
      tool_calls: [
        { id: 'c1', type: 'function', function: { name: 'calculate', arguments: '{}' } },
        { id: 'c2', type: 'function', function: { name: 'calculate', arguments: '{}' } },
      ],
    },
    {
      role: 'tool',
      tool_call_id: 'c1',
      content: JSON.stringify({
        method: 'bazi',
        label: '八字',
        repromptToken: 'tok1',
        promptText: bigBody('八字'),
      }),
    },
    {
      role: 'tool',
      tool_call_id: 'c2',
      content: JSON.stringify({
        method: 'ziwei',
        label: '紫微',
        repromptToken: 'tok2',
        promptText: bigBody('紫微'),
      }),
    },
  ];
  const mFitted = fitAgentContext('系统提示', [], mCurrent);
  const mBlob = mFitted.map((m) => ('content' in m && typeof m.content === 'string' ? m.content : '')).join('\n');
  const jsonLines = mBlob.split('\n').filter((line) => line.startsWith('{"') && line.includes('repromptToken'));
  assert.equal(jsonLines.length, 2, `expected both oversized tools preserved, got ${jsonLines.length}`);
  const parsedTokens = jsonLines.map((line) => JSON.parse(line).repromptToken).sort();
  assert.deepEqual(parsedTokens, ['tok1', 'tok2']);
  for (const line of jsonLines) {
    assert.equal(JSON.parse(line).promptTextTruncated, true);
  }
});

test('R8 P1-5 prompt-contract-compactor: 空值「互斥/反证：无」与「命中条件：暂无」不虚增评分', () => {
  const body = [
    '- 条目甲：编者释义 互斥/反证：无 命中条件：暂无',
    '- 条目乙：编者释义 互斥/反证：忌破格受克',
  ].join('\n');
  const compacted = compactClassicsForUser('【古籍参考】', body, { maxItems: 1 });
  assert.match(compacted, /条目乙/);
  assert.doesNotMatch(compacted, /条目甲/);
});
