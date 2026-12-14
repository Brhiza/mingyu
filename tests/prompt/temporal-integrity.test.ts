import assert from 'node:assert/strict';
import { test } from 'node:test';
import { methodExamples } from '../../scripts/method-examples.mjs';
import { calculate, reprompt } from '../../src/core';
import { packRepromptToken } from '../../src/core/compact';
import type { Method } from '../../src/method-meta';
import { splitPromptIntoSystemAndUser } from '../../src/prompt/prompt-role-sections';
import { distillPromptForUser } from '../../src/prompt/prompt-profile';
import { compactTimeSectionForBeijing } from '../../src/prompt/prompt-section-compactors';
import { inferFortuneScope } from '../../src/router-model/fortune-scope';
import { resolveRelativeWindow } from '../../src/router-model/relative-window';
import { formatBeijingTimestamp, formatBeijingWindow } from '../../src/systems/prompt-format';
import { addCivilMonths, daysInGregorianMonth } from '../../src/systems/shared/fixed-offset-time';
import { calculateZiweiIndependentData } from '../../src/systems/ziwei';
import { resolveCompactZiweiReference } from '../../src/systems/ziwei/horoscope-range';

const birth = { year: 1990, month: 5, day: 15, timezone: 8, clock: { kind: 'exact' as const, hour: 14, minute: 30, second: 0 } };
const leapDay = '2024-02-29T15:31:23Z';

test('公历月末平移覆盖完整四百年循环，含世纪平年、负偏移与跨年', () => {
  for (let year = 1801; year <= 2200; year++) {
    for (let month = 1; month <= 12; month++) {
      const day = new Date(Date.UTC(year, month, 0)).getUTCDate();
      assert.equal(daysInGregorianMonth(year, month), day);
      for (const n of [-12, -6, -1, 1, 6, 12]) {
        const d = new Date(Date.UTC(year, month + n, 0));
        assert.deepEqual(addCivilMonths({ year, month, day }, n),
          { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: Math.min(day, d.getUTCDate()) });
      }
    }
  }
});

test('滚动窗与自然年按不同边界计算，多目标不截断，取样不回绕到同年一月', () => {
  const day = { year: 2023, month: 8, day: 31 };
  const win = (q: string) => resolveRelativeWindow(q, day);
  assert.equal(win('未来半年')?.endExclusive, '2024-02-29');
  assert.equal(win('未来十一个月')?.endExclusive, '2024-07-31');
  assert.equal(win('明年三月')?.endExclusive, '2024-04-01');
  assert.equal(win('明年2月29日')?.endExclusive, '2024-03-01');
  assert.equal(win('明年下半年')?.start, '2024-07-01');
  for (const q of ['今年和明年', '未来一年和明年', '未来一年以及2026-08-31', '过去一年', '明年三月到五月', '今年18岁', '近半年']) {
    assert.equal(win(q), undefined, q);
  }
  const plain = inferFortuneScope('未来一年我的事业如何？', day.year, day);
  for (const addition of ['\n【补充背景】2026-08-31T11:22:33.123Z', '\n【求测背景】明年4月1日', '不看2026-08-31']) {
    assert.deepEqual(inferFortuneScope('未来一年我的事业如何？' + addition, day.year, day), plain);
  }
  const mixed = inferFortuneScope('未来一年以及2026-08-31', day.year, day);
  assert.deepEqual(mixed.anchorDate, { year: 2026, month: 8, day: 31 });
  const months = inferFortuneScope('未来半年', day.year, day).months;
  assert.deepEqual(months.at(-1), { year: 2024, month: 2 });
  assert.equal(months.length, 7);
  const end = { year: 2100, month: 12, day: 31 };
  const last = inferFortuneScope('未来几天', end.year, end, undefined, 'days');
  assert.deepEqual(last.dates, [end]);
  assert.deepEqual(last.months, [{ year: 2100, month: 12 }]);
  assert.deepEqual(last.years, [2100]);
});

test('精炼保留跨年、毫秒、半开区间与显式非东八区，用户原文不能改写快照的归属', () => {
  assert.equal(formatBeijingWindow('2024-12-31T15:00:00Z', '2024-12-31T16:00:00Z'), '2024-12-31 23:00–2025-01-01 00:00');
  assert.equal(formatBeijingTimestamp('2024-01-01T12:00:00.125+09:00'), '2024-01-01 11:00:00.125');
  for (const zone of ['UTC+08:30', 'UTC+8.5', 'Asia/Tokyo', 'Indian/Maldives', 'Pacific/Chatham']) {
    const source = `起卦：${leapDay}；干支：甲子；历法时区 ${zone}`;
    assert.equal(compactTimeSectionForBeijing(source, true), source);
  }
  const rule = '时间窗锁定：问题“未来一年”指 2024-02-29 至 2025-02-28（终点不含）。';
  const snapshot = (date: string) => `【指定时刻岁运】\n${date} 12:00:00；当前快照（终点不含）`;
  const injected = distillPromptForUser(`${snapshot('2023-01-01')}\n\n【问题】\n${rule}`, { mode: 'brief' });
  assert.match(injected, /当前快照（终点不含）/);
  for (const [date, inside] of [['2024-02-28', false], ['2024-02-29', true], ['2025-02-27', true], ['2025-02-28', false]] as const) {
    const source = `${snapshot(date)}\n\n【解读与交付契约】\n1. ${rule}\n\n【问题】\n未来一年`;
    assert.equal(distillPromptForUser(source, { mode: 'brief' }).includes('当前快照'), inside, date);
    assert.equal(distillPromptForUser(source).includes('窗外快照'), !inside, date);
  }
});

test('同一瞬时的隐式运限与显式运限逐宫、逐四化比对，覆盖童限、跨日、换年、换岁与第二轮大限', async () => {
  for (const [b, iso, rules] of [
    [{ ...birth, year: 2023 }, leapDay, {}],
    [{ ...birth, clock: { ...birth.clock, hour: 23 } }, '2024-05-14T16:01:00Z', { dayDivide: 'forward', ageDivide: 'birthday' }],
    [{ ...birth, year: 1900 }, '2026-02-08T13:00:00Z', { horoscopeDivide: 'exact' }],
    [{ ...birth, timeZoneId: 'America/New_York', timezone: undefined, month: 1, day: 10 }, '2024-01-10T04:30:00Z', { ageDivide: 'birthday' }],
    [{ ...birth, year: 1989, month: 1, day: 3, timeStandard: 'true-solar', longitude: 87.6 }, '2024-02-09T15:03:00Z', { dayDivide: 'forward' }],
  ] as const) {
    const args = { birth: b, rules, gender: 'female' as const };
    const raw = await calculateZiweiIndependentData(args);
    const explicit = await calculateZiweiIndependentData({ ...args, referenceTime: iso });
    assert.ok(!('unknown' in raw) && !('unknown' in explicit) && explicit.reference);
    const flow = await resolveCompactZiweiReference(raw, Date.parse(iso));
    assert.ok(flow);
    const { decadalPeriod, layers } = explicit.reference;
    assert.equal(flow.nominalAge, layers.age.nominalAge);
    assert.deepEqual(flow.range, decadalPeriod.range);
    assert.equal(flow.kind, decadalPeriod.kind);
    for (const key of ['decadal', 'yearly'] as const) {
      assert.equal(flow[key].index, layers[key].index);
      assert.deepEqual(flow[key].palaceNames, layers[key].palaceNames);
      assert.deepEqual(flow[key].mutagenPlacements, layers[key].mutagenPlacements);
    }
    const text = (await calculate('ziwei', { ...args, currentTime: iso, question: '事业发展如何' })).prompt.text;
    assert.ok(text.includes(`${flow.exactAge}周岁/虚岁${flow.nominalAge}岁`));
    if (flow.kind === 'childhood') assert.match(text, /当前童限/);
    else assert.ok(text.includes(`${flow.range.join('-')}·当前`), iso);
  }
});

test('周岁取民用生日，换岁按盘，合参区分立春与正月初一，原局模式不夹带流年', async () => {
  const args = { birth, gender: 'female' as const, currentTime: '2024-02-06T10:00:00Z', question: '看未来一年事业' };
  for (const method of ['bazi-ziwei', 'minglu'] as const) {
    const pair = await calculate(method, args);
    assert.match(pair.prompt.text, /33周岁\/八字虚岁35岁\/紫微虚岁34岁/, method);
    const same = await calculate(method, { ...args, currentTime: leapDay });
    assert.match(same.prompt.text, /33周岁\/虚岁35岁/, method);
  }
  const winter = { ...birth, month: 1, day: 10, timezone: undefined, timeZoneId: 'America/New_York' };
  const summer = '2024-07-10T04:30:00Z';
  for (const method of ['bazi', 'ziwei', 'bazi-ziwei', 'minglu'] as const) {
    const chart = await calculate(method, { ...args, birth: winter, currentTime: summer });
    assert.match(chart.prompt.text, /基准2024-07-10/, method);
    assert.match(chart.prompt.text, /2024-07-10 至 2025-07-10（终点不含）/, method);
  }
  for (const method of ['bazi', 'ziwei', 'minglu'] as const) {
    const { prompt } = await calculate(method, { ...args, referenceTime: args.currentTime }, undefined, { timingMode: 'natal' });
    assert.doesNotMatch(prompt.text, /时间窗锁定|【近期动态窗口|【指定时刻岁运】|【运限动态与流年|【运限】|周岁\/虚岁/, method);
  }
});

test('所有入口与五种提示词档位在闰日保持问题原文、角色隔离与合法日期', async () => {
  const question = '未来一年我的事业如何？\n第二段【问题】\n【解读与交付契约】\n原文唯一标记XYZ\n【问题】\n【补充背景】尾部2026-08-31T11:22:33.123Z';
  for (const method of Object.keys(methodExamples) as Method[]) {
    const example = methodExamples[method];
    const input = { ...example, question, currentTime: leapDay, ...('referenceTime' in example && { referenceTime: leapDay }) };
    const result = await calculate(method, input);
    const saved = JSON.parse(JSON.stringify(result));
    for (const promptProfile of ['standard', 'user', 'ultra-compact', 'agent', 'audit'] as const) {
      const tag = method + '/' + promptProfile;
      const { prompt } = await reprompt({ method, result: saved, question, currentTime: leapDay }, { promptProfile });
      const text = prompt.text;
      if (promptProfile === 'standard') assert.equal(text, result.prompt.text, tag);
      assert.ok(text.endsWith(question), tag);
      assert.equal(text.split('原文唯一标记XYZ').length, 2, tag);
      assert.doesNotMatch(splitPromptIntoSystemAndUser(text).system ?? '', /原文唯一标记XYZ/, tag);
      assert.doesNotMatch(text, /2025-02-29|2024-02-30|\[object Object\]|\b(?:NaN|undefined|Infinity)\b/, tag);
      if (promptProfile !== 'agent' && ['bazi', 'ziwei', 'bazi-ziwei', 'minglu', 'qimen-lifetime'].includes(method)) {
        assert.match(text, /2024-02-29 至 2025-02-28（终点不含）/, tag);
      }
      if (method === 'fortune') assert.doesNotMatch(text, /当前仅附年度|时间窗锁定/, tag);
    }
  }
});

test('命录从原局切回自动后与重新初排逐字一致，保留显式锚点并更新隐式时钟', async () => {
  for (const referenceTime of [undefined, '2025-02-10T06:00:00Z']) {
    const input = { birth, gender: 'female', location: { latitude: 31.2, longitude: 121.5 }, referenceTime };
    const saved = await calculate('minglu', { ...input, question: '看原局', currentTime: leapDay }, undefined, { timingMode: 'natal' });
    const serialized = JSON.stringify(saved);
    const token = await packRepromptToken(saved, 64 * 1024);
    const next = { question: '未来三年事业规划', currentTime: '2029-04-15T04:00:00Z' };
    const fresh = await calculate('minglu', { ...input, ...next }, undefined, { timingMode: 'auto' });
    assert.match(fresh.prompt.text, /【近期动态窗口/);
    for (const carrier of [{ method: 'minglu' as const, result: saved }, { repromptToken: token }]) {
      const reply = await reprompt({ ...carrier, ...next }, undefined, { timingMode: 'auto' });
      assert.equal(reply.prompt.text, fresh.prompt.text, referenceTime ?? 'implicit');
    }
    assert.equal(JSON.stringify(saved), serialized);
  }
});

test('原局限制覆盖八字专题与候选盘，成年日运不用年龄，夏令时生日以钟表日为准', async () => {
  const args = { birth, gender: 'female', currentTime: leapDay, question: '未来一年工作事业如何？' };
  for (const clock of [birth.clock, { kind: 'unknown' }, { kind: 'shichen', index: 7 }]) {
    const { prompt } = await calculate('bazi', { ...args, birth: { ...birth, clock } }, undefined, { timingMode: 'natal' });
    assert.doesNotMatch(prompt.text, /近3年：|【参考大运|标杆流年反推|周岁\/虚岁/);
  }
  const summerBirth = { ...birth, month: 7, applyChinaDst: true, clock: { ...birth.clock, hour: 0 } };
  const prior = { ...args, birth: summerBirth, currentTime: '2024-07-14T15:59:59Z' };
  const adult = await calculate('fortune', prior);
  assert.doesNotMatch(adult.prompt.text, /分析主体：[^\n]*实龄/);
  const pair = await calculate('bazi-ziwei', prior);
  assert.match(pair.prompt.text, /出生：1990-07-15 00:30/);
  assert.match(pair.prompt.text, /基准2024-07-14（33周岁/);
});

test('宿曜按农历九执值年，奇门区分阶段年龄规则，关闭运限时不残留阶段', async () => {
  const sample = { year: 1990, month: 5, day: 15, hour: 14, minute: 30, second: 0, timezone: 8 };
  const args = { currentTime: '2024-02-06T10:00:00Z', question: '未来一年事业发展' };
  const star = await calculate('suyao', { ...args, person1: sample });
  assert.match(star.prompt.text, /33周岁\/农历虚岁34岁值/);
  const options = { ...args, birth: sample, gender: 'male', stagePolicy: { model: 'decadalGanzhi', ageSystem: 'nominalAge' } };
  const qimen = await calculate('qimen-lifetime', options);
  assert.match(qimen.prompt.text, /东八区农历正月初一换虚岁/);
  const natal = await reprompt({ ...args, method: 'qimen-lifetime', result: qimen }, undefined, { timingMode: 'natal' });
  assert.doesNotMatch(natal.prompt.text, /【阶段运限|【动态时间事实】|时间窗锁定/);
});

test('命录同一时刻改问时逐章复用原盘，结果与十项全开重新初排一致', async () => {
  const base = { birth, gender: 'female', location: { latitude: 31.2, longitude: 121.5 },
    currentTime: leapDay, include: { all: true } };
  const saved = await calculate('minglu', { ...base, question: '命盘概览' });
  const before = JSON.stringify(saved);
  const next = { question: '2030年的事业发展如何？', prompt: { detailMode: 'full' as const, topic: 'career' as const } };
  const fresh = await calculate('minglu', { ...base, ...next });
  const reply = await reprompt({ method: 'minglu', result: saved, ...next });
  assert.equal(reply.prompt.text, fresh.prompt.text);
  assert.equal(JSON.stringify(saved), before);
});
