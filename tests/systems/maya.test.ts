import assert from 'node:assert/strict';
import test from 'node:test';
import { calculate, reprompt } from '../../src/core';
import worker from '../../src/worker';
import { calculateMayaData, GAP_KIN_LIST, GAP_KIN_SET, renderMayaPrompt } from '../../src/systems/maya';

test('Dreamspell 闰日出生按本命选用的替代日期换流年', () => {
  const birthday = { year: 2024, month: 2, day: 29 };
  const feb28 = { year: 2025, month: 2, day: 28 };
  const mar01 = { year: 2025, month: 3, day: 1 };
  const morning = calculateMayaData({ person1: { ...birthday, hour: 11 }, targetDate: feb28 });
  const before = calculateMayaData({ person1: { ...birthday, hour: 12 }, targetDate: feb28 });
  const after = calculateMayaData({ person1: { ...birthday, hour: 13 }, targetDate: mar01 });
  assert.equal(morning.personalYear.personalYearKin, 236);
  assert.equal(before.kin, 132);
  assert.deepEqual(before.personalYear.anchorDate, { year: 2024, month: 3, day: 1 });
  assert.equal(before.personalYear.personalYearKin, 132);
  assert.deepEqual(after.personalYear.anchorDate, mar01);
  assert.equal(after.personalYear.personalYearKin, 237);
  assert.equal(after.personalYear.personalYearKin, after.dailyTransit.dayKin);
  assert.match(renderMayaPrompt(after, '').text, /按三月一日换年/);

  const unknown = calculateMayaData({ person1: birthday, targetDate: feb28 });
  assert.deepEqual(unknown.personalYearCandidates?.map(({ timeOfDay, personalYear }) => [timeOfDay, personalYear.anchorDate, personalYear.personalYearKin]), [
    ['before-noon', feb28, 236], ['from-noon', { year: 2024, month: 3, day: 1 }, 132],
  ]);
  const birthDay = calculateMayaData({ person1: { ...birthday, hour: 13 }, targetDate: birthday });
  assert.equal(birthDay.personalYear.cycle.age, 0);
});

test('闰日时刻未知时，两段流年对照分别与午前和正午的精确本命一致', () => {
  const birth = { year: 2024, month: 2, day: 29 };
  const targetDate = { year: 2025, month: 2, day: 28 };
  const textFor = (hour?: number) => renderMayaPrompt(calculateMayaData({
    person1: hour === undefined ? birth : { ...birth, hour },
    targetDate,
  }), '看个人流年').text;
  const comparison = /流年主印记与本命：[^\n]+/gu;
  const morning = textFor(11).match(comparison)?.[0];
  const noon = textFor(12).match(comparison)?.[0];
  assert.ok(morning && noon);
  assert.notEqual(morning, noon);
  assert.match(noon, /同波符.*同.*调性.*同图腾/u);
  const candidates = textFor();
  const [beforeNoon, fromNoon] = candidates.split('正午起候选\n');
  assert.match(beforeNoon, /午前候选/u);
  assert.deepEqual(beforeNoon.match(comparison), [morning]);
  assert.deepEqual(fromNoon?.match(comparison), [noon]);
});

test('玛雅历：Dreamspell 黄金锚点、2/29 闰日不递增、无时间之日与 52 GAP', () => {
  assert.equal(GAP_KIN_LIST.length, 52);
  assert.equal(GAP_KIN_SET.size, 52);

  // 1. 1987-07-26 谐波汇聚（白银河巫师 Kin 34）
  const d1987 = calculateMayaData({ person1: { year: 1987, month: 7, day: 26 } });
  assert.equal(d1987.kin, 34);
  assert.equal(d1987.tone.id, 8);
  assert.equal(d1987.seal.id, 14);
  assert.equal(d1987.fullName, '银河白巫师');
  assert.equal(d1987.thirteenMoon.moon, 1);
  assert.equal(d1987.thirteenMoon.moonDay, 1);

  // 2. 2012-12-21（蓝水晶手 Kin 207）
  const d2012 = calculateMayaData({ person1: { year: 2012, month: 12, day: 21 } });
  assert.equal(d2012.kin, 207);
  assert.equal(d2012.fullName, '水晶蓝手');

  // 3. 2024-07-26（蓝韵律风暴 Kin 19，且跨越 2024-02-29 闰日不变偏移）
  const d2024 = calculateMayaData({ person1: { year: 2024, month: 7, day: 26 } });
  assert.equal(d2024.kin, 19);
  assert.equal(d2024.fullName, '韵律蓝风暴');

  // 4. 2024-02-29（0.0 Hunab Ku 闰日不递增 Kin，与 2/28 同 Kin，3/1 再接续 +1）
  const feb28 = calculateMayaData({ person1: { year: 2024, month: 2, day: 28 } });
  const feb29 = calculateMayaData({ person1: { year: 2024, month: 2, day: 29 } });
  const mar01 = calculateMayaData({ person1: { year: 2024, month: 3, day: 1 } });
  assert.equal(feb29.isLeapDay, true);
  assert.equal(feb29.thirteenMoon.specialDay, 'hunab_ku_0');
  assert.equal(feb29.kin, feb28.kin);
  assert.equal(mar01.kin, (feb28.kin % 260) + 1);
  assert.ok(feb29.hunabKuNote?.includes('0.0 Hunab Ku'));

  // 5. 7月25日 无时间之日
  const dot = calculateMayaData({ person1: { year: 2024, month: 7, day: 25 } });
  assert.equal(dot.thirteenMoon.isDayOutOfTime, true);
  assert.equal(dot.thirteenMoon.specialDay, 'day_out_of_time');
  assert.equal(dot.thirteenMoon.moon, null);
});

test('玛雅历：五方神谕守恒、双人合盘 Kin、reprompt 防篡改与 Worker HTTP/MCP', async () => {
  const input = {
    question: '两人合作与天赋互补在哪里？',
    person1: { name: '甲', year: 1990, month: 5, day: 15 },
    person2: { name: '乙', year: 1992, month: 8, day: 12 },
    prompt: { schools: ['dreamspell' as const] },
  };
  const res = await calculate('maya', input);
  assert.equal(res.data.mode, 'synastry');
  assert.equal(res.data.oracle.destiny.kin + res.data.oracle.occult.kin, 261);
  assert.ok(res.data.composite);
  assert.equal(
    res.data.composite.compositeKin,
    ((res.data.kin + res.data.composite.partnerKin - 1) % 260) + 1,
  );
  assert.match(res.prompt.text, /【五方神谕（Oracle）】/);
  assert.match(res.prompt.text, /【双人合盘 Kin】/);

  const saved = JSON.parse(JSON.stringify(res));
  const next = await reprompt({
    method: 'maya',
    result: saved,
    question: '再看五方神谕突破口',
    prompt: { schools: ['oracle'] },
  });
  assert.match(next.prompt.text, /五方神谕动力派/);
  assert.notEqual(next.prompt.text, res.prompt.text);

  saved.data.kin = ((saved.data.kin % 260) + 1);
  await assert.rejects(() => reprompt({ method: 'maya', result: saved, question: '追问' }), /不一致/);

  const env = { ASSETS: { fetch: async () => new Response('asset') }, ENABLED_METHODS: 'maya' };
  const send = (path: string, body: unknown) =>
    worker.fetch(
      new Request(`https://local${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
        body: JSON.stringify(body),
      }),
      env,
    );
  const http = await send('/api/calculate', { method: 'maya', input });
  assert.equal(http.status, 200);
  const mcp = await send('/mcp', {
    jsonrpc: '2.0',
    id: 1,
    method: 'tools/call',
    params: { name: 'maya', arguments: input },
  });
  assert.equal(mcp.status, 200);
});

test('玛雅历：闰日生日换年、五十二年银河回归与流年神谕', () => {
  const person1 = { year: 1992, month: 2, day: 29 };
  const before = calculateMayaData({ person1, targetDate: { year: 2044, month: 2, day: 27 } });
  assert.equal(before.personalYear.cycle.age, 51);
  assert.equal(before.personalYear.cycle.castleColor, 'yellow');
  assert.equal(before.personalYear.cycle.yearInWavespell13, 13);
  assert.equal(before.personalYear.cycle.isGalacticReturnYear, false);

  const birthday = calculateMayaData({ person1, targetDate: { year: 2044, month: 2, day: 28 } });
  assert.deepEqual(birthday.personalYear.anchorDate, { year: 2044, month: 2, day: 28 });
  assert.equal(birthday.personalYear.personalYearKin, birthday.kin);
  assert.equal(birthday.personalYear.cycle.castleColor, 'red');
  assert.equal(birthday.personalYear.cycle.isGalacticReturnYear, true);
  assert.equal(birthday.personalYear.oracle.destiny.kin + birthday.personalYear.oracle.occult.kin, 261);
  const leapDay = calculateMayaData({ person1, targetDate: { year: 2044, month: 2, day: 29 } });
  assert.equal(leapDay.dailyTransit.isHunabKuDay, true);
  assert.equal(leapDay.dailyTransit.dayKin, birthday.dailyTransit.dayKin);
  assert.equal(leapDay.dailyTransit.compositeKin, ((leapDay.kin + leapDay.dailyTransit.dayKin - 1) % 260) + 1);

  for (const age of [1, 13, 26, 39, 52]) {
    const targetDate = { year: person1.year + age, month: 2, day: 28 };
    const annual = calculateMayaData({ person1, targetDate }).personalYear;
    assert.equal(annual.personalYearKin, calculateMayaData({ person1: targetDate }).kin);
    assert.equal(annual.cycle.castleNumber, Math.floor((age % 52) / 13) + 1);
  }
});

test('玛雅历：七月二十六日切换年主，默认参考日可跨日复算', async () => {
  const person1 = { year: 1990, month: 10, day: 1 };
  const before = calculateMayaData({ person1, targetDate: { year: 2026, month: 7, day: 25 } });
  assert.equal(before.dailyTransit.yearBearerStartYear, 2025);
  assert.equal(before.dailyTransit.yearBearerKin, 124);
  const result = await calculate('maya', {
    person1, currentTime: '2026-07-26T00:00:00Z', question: '看流年', prompt: { schools: ['dreamspell'] },
  });
  assert.equal(result.data.personalYear.anchorYear, 2025);
  assert.equal(result.data.dailyTransit.yearBearerKin, 229);
  assert.deepEqual(result.data.input, { person1, prompt: { schools: ['dreamspell'] } });
  const saved = JSON.parse(JSON.stringify(result));
  const next = await reprompt({ method: 'maya', result: saved, question: '看年主', currentTime: '2027-07-26T00:00:00Z' });
  assert.match(next.prompt.text, /印记 229 银河红月/);
  saved.data.personalYear.oracle.guide.kin = 0;
  await assert.rejects(() => reprompt({ method: 'maya', result: saved, question: '追问' }), /不一致/);
});

test('个人流年以真实出生日期为下限，闰日出生的二月二十八日不能提前起算', async () => {
  const person1 = { year: 2000, month: 2, day: 29 };
  for (const targetDate of [{ year: 1999, month: 8, day: 1 }, { year: 2000, month: 2, day: 28 }]) {
    const result = await calculate('maya', { person1, targetDate, question: '看流年' });
    assert.deepEqual(result.data.personalYear, { status: 'before_birth' });
    assert.match(result.prompt.text, /早于出生日期，个人流年尚未开始/);
    const next = await reprompt({ method: 'maya', result, question: '再看流年' });
    assert.doesNotMatch(next.prompt.text, /生日换年|流年五方神谕/);
  }
  const annual = calculateMayaData({ person1, targetDate: person1 }).personalYear;
  assert.equal(annual.status, 'active');
  assert.equal(annual.cycle?.age, 0);
});
