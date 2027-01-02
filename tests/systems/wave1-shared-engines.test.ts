import assert from 'node:assert/strict';
import test from 'node:test';
import { calculate } from '../../src/core';
import { findNearestGanzhiDates, nextXunStartOffset } from '../../src/systems/shared/ganzhi-date-scan';
import { formatCappedList } from '../../src/systems/school-algorithms/shared';
import { buildCrossSchoolConsensus, formatSchoolAlgorithmSection } from '../../src/systems/school-algorithms/format';
import { previousShichenLongitude, shichenLongitudeWindow } from '../../src/systems/shared/natal-boundary';
import { ageToSolarYearSpan, normalizeAgeSystem } from '../../src/systems/shared/natal-age';
import { resolveExplicitLunarBirthToSolar } from '../../src/systems/shared/lunar-birth';
import { buildLocalRouterHintForAgent, compressApiHistoryToolOutputs, fitAgentContext } from '../../src/web/web-agent-context';
import { executeAgentToolCall } from '../../src/web/web-agent-tools';
import { resolveRelativeWindow, resolveRelativeWindows } from '../../src/router-model/relative-window';
import { inferFortuneScope } from '../../src/router-model/fortune-scope';
import { briefSectionCompactors } from '../../src/prompt/prompt-brief-compactors';
import { compactClassicsForUser } from '../../src/prompt/prompt-contract-compactor';
import { buildMethodSituationDigest } from '../../src/systems/situation-digest';
import { digestRangeBranches } from '../../src/systems/situation-digest/range-branches';
import { selectBaziClassics } from '../../src/systems/classics/bazi';
import { evaluateWuyunSchoolAlgorithms } from '../../src/systems/school-algorithms/wuyun';
import { generateChartFollowUps } from '../../src/router-model/chart-assistant';
import type { AgentApiMessage } from '../../src/ai';

test('ganzhi-date-scan: nextXunStartOffset 与 requireNextXun 跨旬起扫', () => {
  assert.equal(nextXunStartOffset('甲子'), 10);
  assert.equal(nextXunStartOffset('癸酉'), 1);
  assert.equal(nextXunStartOffset('甲戌'), 10);
  assert.throws(() => nextXunStartOffset('甲丑'), /无效的六十甲子日干支/);

  // 2024-01-01 北京中午为甲子日（旬首），nextXunStartOffset=10 → 最早 2024-01-11 甲戌日
  const baseUtc = Date.parse('2024-01-01T04:00:00Z');
  const nextXun = findNearestGanzhiDates(baseUtc, {
    branches: ['丑', '戌'],
    maxDays: 20,
    limit: 1,
    requireNextXun: true,
    dayGanZhi: '甲子',
  });
  assert.equal(nextXun.length, 1);
  assert.ok(nextXun[0]!.offsetDays >= 10, `expected offset >= 10, got ${nextXun[0]!.offsetDays}`);
  assert.equal(nextXun[0]!.date, '2024-01-11');
});

test('formatCappedList 与跨流派共识矩阵', () => {
  assert.equal(formatCappedList(['甲', '乙'], 3), '甲、乙');
  assert.equal(formatCappedList(['甲', '乙', '丙', '丁'], 2), '甲、乙（共4项，列前2项）');
  assert.equal(formatCappedList(['甲', '乙', '丙'], 2, { unit: '宫', sep: '；' }), '甲；乙（共3宫，列前2宫）');

  const items = [
    {
      school: 'a',
      label: '甲派口径',
      ruleFocus: '焦点甲',
      findings: ['事实一'],
      structuredVerdict: {
        stance: '偏吉',
        primaryFocus: '焦点甲',
        favorableSignals: ['木旺', '甲独有'],
        riskSignals: ['逢空'],
        score: 72,
        keyConclusion: '甲结。',
      },
    },
    {
      school: 'b',
      label: '乙派口径',
      ruleFocus: '焦点乙',
      findings: ['事实二'],
      structuredVerdict: {
        stance: '偏慎',
        primaryFocus: '焦点乙',
        favorableSignals: ['木旺', '乙独有'],
        riskSignals: ['逢空', '乙风险'],
        score: 54,
        keyConclusion: '乙结。',
      },
    },
  ];
  const consensus = buildCrossSchoolConsensus(items);
  assert.match(consensus, /【跨流派事实对照】/);
  assert.match(consensus, /共现支持：木旺/);
  assert.match(consensus, /共现制约：逢空/);
  assert.match(consensus, /参考分分布 54–72（极差 18，不作均分或排序）/);
  assert.doesNotMatch(consensus, /待核|待判/);

  const rendered = formatSchoolAlgorithmSection(items, '运限叠宫摘要');
  assert.match(rendered, /运限叠宫摘要/);
  assert.match(rendered, /【跨流派事实对照】/);

  const baziRendered = formatSchoolAlgorithmSection(items, '【跨流派共识与分歧研判】\n共识项：已存在。');
  assert.match(baziRendered, /【跨流派共识与分歧研判】/);
  assert.doesNotMatch(baziRendered, /【跨流派事实对照】/);

  const skipped = formatSchoolAlgorithmSection(items, undefined, { skipAutoConsensus: true });
  assert.doesNotMatch(skipped, /【跨流派事实对照】/);
});

test('natal-boundary: shichenLongitudeWindow 双侧归一化与跨日期线', () => {
  const ts = Date.parse('2024-06-15T04:00:00Z');
  const win = shichenLongitudeWindow(ts, 8, 12, 0, 0);
  const prev = previousShichenLongitude(ts, 8, 60);
  assert.ok(prev);
  assert.equal(win.west.label, prev.label);
  assert.ok(win.west.normalizedDegrees >= -180 && win.west.normalizedDegrees <= 180);
  assert.ok(win.east.normalizedDegrees >= -180 && win.east.normalizedDegrees <= 180);
  assert.equal(win.crossesDateLine, false);

  const nearDateLine = shichenLongitudeWindow(ts, 12, 12, 50, 0);
  assert.equal(nearDateLine.crossesDateLine, true);
  assert.ok(nearDateLine.dateLineNote?.includes('国际日期变更线'));
});

test('natal-age: 年龄规范化与农历出生日期歧义校验', () => {
  assert.equal(normalizeAgeSystem('周岁'), 'fullYears');
  assert.equal(normalizeAgeSystem('虚岁'), 'nominalAge');
  assert.deepEqual(ageToSolarYearSpan(1995, 30, 'nominalAge').years, [2024]);
  assert.deepEqual(ageToSolarYearSpan(1995, 30, 'fullYears').years, [2025, 2026]);

  const okNormal = resolveExplicitLunarBirthToSolar('农历1994年正月初一');
  assert.equal(okNormal.ok, true);
  if (okNormal.ok) assert.equal(okNormal.solarDate, '1994-02-10');

  const okLeap = resolveExplicitLunarBirthToSolar('农历2023年闰二月初五');
  assert.equal(okLeap.ok, true);
  if (okLeap.ok) assert.equal(okLeap.isLeapMonth, true);

  const ambiguous = resolveExplicitLunarBirthToSolar('农历2023年二月初五');
  assert.equal(ambiguous.ok, false);
  if (!ambiguous.ok) assert.match(ambiguous.reason, /闰2月.*歧义/);

  const noLeap = resolveExplicitLunarBirthToSolar('农历1994年闰二月初一');
  assert.equal(noLeap.ok, false);
  if (!noLeap.ok) assert.match(noLeap.reason, /无闰2月/);
});

test('web-agent: router hint 保留日期换算、折叠保留锚点、超限保持有效 JSON 且 get_current_time 动态补干支', async () => {
  const hint = await buildLocalRouterHintForAgent('帮我看看农历2026年正月初一的运势，1995-05-10 10:00 北京出生 男');
  assert.match(hint, /已提取生辰线索/);
  assert.match(hint, /公历/);

  const bigPrompt = '【八字命盘】\n' + '明细行。\n'.repeat(600);
  const compressed = compressApiHistoryToolOutputs([
    { role: 'user', content: '问' },
    {
      role: 'tool',
      tool_call_id: 'c1',
      content: JSON.stringify({
        method: 'random-divination',
        selectedMethod: 'liuyao',
        currentTime: '2026-06-15T04:00:00Z',
        label: '随机起卦',
        summary: { title: '随机六爻' },
        promptText: bigPrompt,
        repromptToken: 'tok_rand',
      }),
    },
    { role: 'tool', tool_call_id: 'c2', content: JSON.stringify({ method: 'bazi', promptText: 'x' }) },
    { role: 'tool', tool_call_id: 'c3', content: JSON.stringify({ method: 'ziwei', promptText: 'y' }) },
  ], 2);
  const folded = JSON.parse((compressed[1] as { content: string }).content) as Record<string, unknown>;
  assert.equal(folded.selectedMethod, 'liuyao');
  assert.equal(folded.currentTime, '2026-06-15T04:00:00Z');
  assert.equal(folded.repromptToken, 'tok_rand');

  const hugePrompt = Array.from({ length: 12_000 }, (_, i) => `第${i}行盘面记录数据内容`).join('\n');
  const fit = fitAgentContext('sys', [], [
    { role: 'user', content: '测试超限' },
    { role: 'assistant', content: null, tool_calls: [{ id: 'tc1', type: 'function', function: { name: 'calculate', arguments: '{}' } }] },
    {
      role: 'tool',
      tool_call_id: 'tc1',
      content: JSON.stringify({
        method: 'bazi',
        label: '八字',
        repromptToken: 'tok_keep',
        guardrails: '严禁编造古籍原文与具体月份',
        summary: { title: '八字盘' },
        promptText: hugePrompt,
      }),
    },
  ]);
  const abridged = fit.find((m) => m.role === 'assistant' && typeof m.content === 'string' && m.content.includes('tok_keep'));
  assert.ok(abridged && typeof abridged.content === 'string');
  const jsonStart = abridged.content.indexOf('{');
  const parsed = JSON.parse(abridged.content.slice(jsonStart)) as Record<string, unknown>;
  assert.equal(parsed.repromptToken, 'tok_keep');
  assert.equal(parsed.guardrails, '严禁编造古籍原文与具体月份');
  assert.equal(parsed.promptTextTruncated, true);

  const timeRes = await executeAgentToolCall(
    { id: 't1', type: 'function', function: { name: 'get_current_time', arguments: '{}' } },
    {},
    { allowedCaseIds: new Set(), cases: new Map(), attachedCaseId: null },
  );
  const timeData = JSON.parse(timeRes.contentForModel) as Record<string, unknown>;
  assert.match(String(timeData.beijingDate), /^\d{4}-\d{2}-\d{2}$/);
  assert.match(String(timeData.weekday), /^星期[日一二三四五六]$/);
  assert.ok(typeof timeData.lunarDate === 'string' && timeData.lunarDate.length > 0);
  assert.match(String(timeData.dayGanZhi), /^[甲乙丙丁戊己庚辛壬癸][子丑寅卯辰巳午未申酉戌亥]$/);
  assert.ok(typeof timeData.currentSolarTerm === 'string' && timeData.currentSolarTerm.length > 0);
});

test('calendar-tool 文案、relative-window、fortune-scope 混合年龄与 prompt 压缩', async () => {
  const cal = await calculate('calendar', { question: '2026年节气', calendar: { kind: 'solar-term', year: 2026, index: 3 } });
  assert.doesNotMatch(cal.data.limitations.join('\n'), /低阶模型/);
  assert.match(cal.data.limitations.join('\n'), /Astronomy Engine/);

  const ref = { year: 2026, month: 6, day: 15 };
  assert.equal(resolveRelativeWindow('未来2年走势', ref), undefined);
  assert.equal(resolveRelativeWindows('未来2年走势', ref)[0]?.endExclusive, '2028-06-15');
  assert.equal(resolveRelativeWindows('过去一年复盘', ref)[0]?.start, '2025-06-15');
  assert.equal(resolveRelativeWindows('今年上半年和明年3月', ref).length, 2);

  const mixedScope = inferFortuneScope('28周岁和29虚岁怎么样', 2026, ref, 1995);
  assert.equal(mixedScope.explicitAgeSpans?.length, 2);
  assert.ok(mixedScope.years.includes(2023) && mixedScope.years.includes(2024));

  const compactPattern = briefSectionCompactors.get('vedic-classical-yogas' as never)
    ?? [...briefSectionCompactors.entries()].find(([k]) => String(k).includes('yoga') || String(k).includes('classical'))?.[1];
  if (compactPattern) {
    const out = compactPattern('格1｜反证 受克严重；详见次段\n格2\n格3\n格4\n格5', '【古典格局实证】');
    assert.match(out, /反证：受克严重/);
    assert.match(out, /共5格，列前4格/);
  }

  const dedupedClassics = compactClassicsForUser(
    '【典籍片段】',
    '- 《甲书》条一：原典节录：「子」 互斥/反证：忌破格\n- 《乙书》条二：原典节录：「丑」 互斥/反证：忌破格',
    { maxItems: 6 },
  );
  assert.equal((dedupedClassics.match(/互斥\/反证：忌破格/g) ?? []).length, 2);
});

test('instant 互证、digest 分发与 range-branches 降级、bazi 兼格与 wuyun 缺因', async () => {
  const inst = await calculate('instant', {
    type: 'bazi-ziwei',
    at: '2025-01-01T04:00:00Z',
    question: '即时核对',
  });
  assert.match(inst.prompt.text, /生年禄权科：/);
  assert.match(inst.prompt.text, /生年化忌：/);

  const zhouyiDigest = buildMethodSituationDigest('zhouyi', { mode: 'search', result: { total: 5 } });
  assert.match(zhouyiDigest[0] ?? '', /命中 5 条/);
  const randDigest = buildMethodSituationDigest('random-divination', {
    selectedMethod: 'zhouyi',
    result: { mode: 'search', result: { total: 2 } },
  });
  assert.match(randDigest[0] ?? '', /命中 2 条/);

  const partial = digestRangeBranches(
    [
      { startTimestamp: Date.parse('2026-01-01T00:00:00Z'), endTimestamp: Date.parse('2026-01-01T02:00:00Z'), data: { tag: 'A' } },
      { startTimestamp: NaN, endTimestamp: 0, data: {} },
      { startTimestamp: Date.parse('2026-01-01T02:00:00Z'), endTimestamp: Date.parse('2026-01-01T04:00:00Z'), data: { tag: 'B' } },
    ],
    (chart) => [`格局：${String(chart.tag)}`],
  );
  assert.match(partial[0] ?? '', /1 个异常分支未计入/);
  assert.match(partial[1] ?? '', /跨分支差异字段：格局/);

  const withSecondary = selectBaziClassics('甲', '正官格', '酉', { secondaryPatterns: ['七杀格'] });
  assert.ok(withSecondary.some((c) => /七杀|偏官/.test(c.condition ?? '') || /七杀|偏官/.test(c.title)));

  const wuyunEval = evaluateWuyunSchoolAlgorithms(
    {
      input: { yearGanZhi: '甲辰' },
      annualMovement: { name: '土运太过', element: '土', strength: '太过' },
      sitian: { name: '太阳寒水', element: '水' },
      zaiquan: { name: '太阴湿土', element: '土' },
      qiSteps: [{ label: '初之气', hostQi: { name: '厥阴风木' }, guestQi: { name: '少阳相火' }, hostGuestRelation: { kind: '相生' } } as never],
    },
    ['kezhu'],
    Date.parse('2024-06-01T00:00:00Z'),
  );
  assert.match(wuyunEval[0]?.findings.join('\n') ?? '', /纯干支输入未定公历年/);

  const followUps = generateChartFollowUps('bazi', { data: { located: { flowYear: 2026 } } });
  const yearSuggestion = followUps.find((f) => f.id === 'bazi-year-2026');
  assert.match(yearSuggestion?.question ?? '', /不自行推估/);
});
