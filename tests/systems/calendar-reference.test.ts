import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { SolarDay } from 'tyme4ts';
import { packRepromptToken } from '../../src/core/compact';
import { calculate, reprompt } from '../../src/core';
import { lunarDateDiscrepancy, lunarToCivilDate } from '../../src/systems/birth-time';
import { getSolarTermBoundary } from '../../src/systems/calendar';
import { hkoCivilDate, hkoLunarDate, hkoSolarTermDate, solarTermCalendarWarning } from '../../src/systems/hko-calendar';
import { lunarBirthCivilDate, lunarBirthToCivilDate } from '../../src/systems/lunar-birth-date';
import { createLunarDateReader } from '../../src/systems/lunar-calendar';
import { formatCivilDate, getUtcDateParts } from '../../src/systems/shared/fixed-offset-time';
import { calculateTimeScales } from '../../src/systems/astronomy/time-scales';
import { westernDeltaT } from '../../src/systems/astrology/western-clock';
import { buildAstroCalendarPayload } from '../../src/app/components/culture/astro-calendar-payload';

const dayMs = 86400000;
const query = (calendar: unknown) => calculate('calendar', { calendar, question: '校核历法', currentTime: '2026-01-01T00:00:00Z' });

test('香港天文台 200 年历表逐日原文摘要、双向互查及全部 4800 个节气', t => {
  const hash = createHash('sha256'), read = createLunarDateReader();
  const differences: string[] = [], terms: string[] = [], near: string[] = [];
  let days = 0, starts = 0, termCount = 0;
  for (let year = 1901; year <= 2100; year++) {
    const events = new Map<string, number>();
    for (let i = 1; i <= 24; i++) {
      const reference = formatCivilDate(hkoSolarTermDate(year, i)!);
      events.set(reference, i);
      const { utcTimestamp, term } = getSolarTermBoundary(year, i);
      const actual = new Date(utcTimestamp + 8 * 3600000).toISOString().slice(0, 10);
      const note = solarTermCalendarWarning({ utcTimestamp, index: i % 24 });
      if (reference !== actual) {
        terms.push(reference + '/' + actual);
        assert.ok(note?.includes(reference));
      } else if (note) near.push(year + term.getName());
    }
    assert.equal(events.size, 24);
    for (let ts = Date.UTC(year, 0, 1); ts < Date.UTC(year + 1, 0, 1); ts += dayMs) {
      const civil = getUtcDateParts(new Date(ts));
      const iso = formatCivilDate(civil), actual = read(SolarDay.fromYmd(year, civil.month, civil.day));
      const lunar = hkoLunarDate(civil)!;
      const signed = lunar.leapMonth ? -lunar.month : lunar.month;
      const term = events.get(iso) ?? 0;
      hash.update([year, civil.month, civil.day, lunar.year, signed, lunar.day, term].join(',') + '\n');
      assert.deepEqual(hkoCivilDate(lunar), civil, iso);
      assert.deepEqual(lunarBirthCivilDate(actual.year, Math.abs(actual.signedMonth), actual.day, actual.signedMonth < 0), civil, iso);
      if (actual.year !== lunar.year || actual.signedMonth !== signed || actual.day !== lunar.day) differences.push(iso);
      if (term) termCount++;
      if (lunar.day === 1) starts++;
      days++;
    }
  }
  // Digest of uncompressed rows parsed independently by scripts/import-hko-calendar.mjs.
  assert.equal(hash.digest('hex'), '4c23636e3929e0712eaed0753dda95b2acc07343332bc3964319007e4f7453ba');
  assert.equal(days, 73049);
  assert.equal(termCount, 4800);
  assert.deepEqual(differences, Array.from({ length: 30 }, (_, i) => new Date(Date.UTC(2057, 8, 28 + i)).toISOString().slice(0, 10)));
  assert.deepEqual(terms, ['1912-11-23/1912-11-22', '1913-09-24/1913-09-23', '1917-12-07/1917-12-08',
    '1927-09-08/1927-09-09', '1928-06-21/1928-06-22', '1979-01-21/1979-01-20']);
  assert.deepEqual(near, ['2021冬至', '2051春分', '2083立春', '2084春分']);
  t.diagnostic(`${days} 日，${starts} 个月首，农历差异 ${differences.length} 日，节气跨日 ${terms.length} 项`);
});

test('双向互查支持闰月、部分农历年和只有单侧有效的日期，排盘仍拦截歧义', async () => {
  const kind = 'lunar-conversion', from = 'lunar';
  for (const [year, month, day, leapMonth, status, expected, reference] of [
    [1900, 11, 11, false, 'agree', '1901-01-01', '1901-01-01'],
    [2033, 11, 1, true, 'agree', '2033-12-22', '2033-12-22'],
    [2057, 8, 30, false, 'model-only', '2057-09-28', null],
    [2057, 9, 1, false, 'different', '2057-09-29', '2057-09-28'],
    [2057, 9, 30, false, 'observatory-only', null, '2057-10-27'],
    [2100, 12, 1, false, 'agree', '2100-12-31', '2100-12-31'],
  ] as const) {
    const saved = JSON.parse(JSON.stringify(await query({ kind, from, year, month, day, leapMonth })));
    const data = saved.data.result;
    assert.equal(data.status, status);
    assert.equal(data.model && formatCivilDate(data.model.solar), expected);
    assert.equal(data.observatory && formatCivilDate(data.observatory.solar), reference);
    const follow = await reprompt({ method: 'calendar', result: saved, question: '再核对' });
    const compact = await reprompt({ repromptToken: await packRepromptToken(saved), question: '再核对' });
    assert.equal(compact.prompt.text, follow.prompt.text);
    for (const text of [data.modelText, data.observatoryText, data.note]) assert.ok(follow.prompt.text.includes(text));
    if (year === 2057) {
      for (const converter of [lunarBirthToCivilDate, lunarToCivilDate]) {
        assert.throws(() => converter(year, month, day), /不同历表.*公历/);
      }
    }
    saved.data.result.note = '更改结果';
    await assert.rejects(() => reprompt({ method: 'calendar', result: saved, question: '再核对' }), /不一致/);
  }
  const solar = await query({ kind, from: 'solar', year: 2057, month: 9, day: 28 });
  assert.match(solar.prompt.text, /农历 2057 年八月三十/);
  assert.match(solar.prompt.text, /农历 2057 年九月初一/);
  for (const input of [
    { from: 'solar', year: 2023, month: 2, day: 29 },
    { from: 'solar', year: 2024, month: 2, day: 29, leapMonth: true },
    { from, year: 2033, month: 10, day: 1, leapMonth: true },
    { from, year: 2057, month: 9, day: 31 },
    { from, year: 1900, month: 11, day: 10 },
    { from, year: 2100, month: 12, day: 2 },
  ]) await assert.rejects(() => query({ kind, ...input }));
});

test('近午夜预报标记仅覆盖相关农历月，2089 与 2097 年同日不报冲突', async () => {
  for (const date of ['2089-09-04', '2097-08-07']) {
    for (const day of [-1, 0, 1, 18, 29, 30]) {
      const civil = getUtcDateParts(new Date(Date.parse(date) + day * dayMs));
      if (day < 0 || day >= 30) assert.equal(lunarDateDiscrepancy(civil), undefined);
      else {
        const result = await query({ kind: 'lunar-conversion', from: 'solar', ...civil });
        assert.equal(result.data.result.status, 'agree');
        assert.match(result.prompt.text, /目前同日/);
        assert.doesNotMatch(result.prompt.text, /相差一天/);
      }
    }
  }
});

test('历法页忽略观测时区和钟表，农历二月可选三十，闰月标记不泄漏到公历', () => {
  const place = { latitude: 0, longitude: 0, displayName: '', timeZoneId: 'America/New_York' };
  const kind = 'lunar-conversion', draft = { from: 'lunar' as const, year: '2023', month: '02', day: '30', leapMonth: false };
  const make = (v: typeof draft | { from: 'solar'; year: string; month: string; day: string; leapMonth: boolean }) =>
    buildAstroCalendarPayload(kind, '2024-03-10', '', '02:30', place, v)?.calendar;
  assert.deepEqual(make(draft), { kind, from: 'lunar', year: 2023, month: 2, day: 30 });
  assert.equal(make({ ...draft, from: 'solar' }), undefined);
  assert.deepEqual(make({ ...draft, from: 'solar', day: '28', leapMonth: true }), { kind, from: 'solar', year: 2023, month: 2, day: 28 });
});

test('J2000 TT 基准、UTC 频率漂移、闰秒前后、历史与预报范围', () => {
  const at = (iso: string) => calculateTimeScales(Date.parse(iso));
  assert.equal(at('2000-01-01T11:58:55.816Z').approximateJulianDayTt, 2451545);
  assert.equal(at('1961-01-01').taiMinusUtcSeconds, 1.422818);
  assert.equal(at('1961-01-02').taiMinusUtcSeconds, 1.424114);
  assert.equal(at('1972-01-01').taiMinusUtcSeconds, 10);
  assert.ok(Math.abs(at('2000-01-01').estimatedDut1Seconds! - 0.3554779) <= 0.0000051);
  const a = at('2016-12-31T23:59:59Z'), b = at('2017-01-01T00:00:00Z');
  assert.equal(a.taiMinusUtcSeconds, 36);
  assert.equal(b.taiMinusUtcSeconds, 37);
  assert.ok(Math.abs(b.deltaTSeconds - a.deltaTSeconds) < 0.00001);
  for (const key of ['approximateJulianDayUt1', 'approximateJulianDayTt'] as const) {
    assert.ok(Math.abs((b[key] - a[key]) * 86400 - 2) < 0.0001);
  }
  assert.equal(at('1900-01-01').deltaTSeconds, -2.7);
  assert.equal(at('1900-01-01').estimatedDut1Seconds, null);
  assert.equal(at('2026-12-10').source, 'iers-daily');
  assert.equal(at('2026-12-11').source, 'iers-predicted');
  assert.equal(at('2027-01-01').ttMinusUtcSeconds, 69.184);
  assert.equal(at('2027-01-02').ttMinusUtcSeconds, null);
  assert.equal(at('2028-05-01').source, 'usno-predicted');
  assert.equal(at('2040-01-01').source, 'polynomial');
  assert.equal(at('2100-01-01').source, 'polynomial');
  for (const date of ['2034-01-01', '2040-01-01', '2050-01-01', '2100-01-01', '2202-01-01']) {
    const ms = Date.parse(date);
    const jd = ms / dayMs + 2440587.5;
    assert.ok(Math.abs(calculateTimeScales(ms).deltaTSeconds - westernDeltaT(jd)) < 0.001, date);
  }
  for (const date of ['1899-01-01', '1973-01-02', '2027-01-01', '2033-10-01', '2050-01-01']) {
    const before = calculateTimeScales(Date.parse(date) - 1000);
    const after = calculateTimeScales(Date.parse(date) + 1000);
    assert.ok(Math.abs(after.deltaTSeconds - before.deltaTSeconds) < 0.001, date);
  }
  assert.throws(() => calculateTimeScales(NaN));
  assert.equal(at('1898-12-31').source, 'polynomial');
  assert.ok(Number.isFinite(at('1898-12-31').deltaTSeconds));
  assert.equal(at('2202-01-01').source, 'polynomial');
  assert.ok(Number.isFinite(at('2202-01-01').deltaTSeconds) && at('2202-01-01').deltaTSeconds > 150);
});

test('现行节气和时间尺度完整复算后追问，旧版或篡改数据须重排', async () => {
  const old = JSON.parse(JSON.stringify(await query({ kind: 'time-scales',
    time: { year: 2000, month: 1, day: 1, hour: 0, minute: 0, timezone: 0 } })));
  const current = structuredClone(old);
  const { kind, localDateTime, timezone, timeZoneId, utcDateTime, utcTimestamp, julianDayUtc } = old.data.result;
  old.data.result = { kind, localDateTime, timezone, timeZoneId, utcDateTime, utcTimestamp, julianDayUtc,
    approximateJulianDayUt1: julianDayUtc, deltaTSeconds: 63.86, approximateJulianDayTt: julianDayUtc + 63.86 / 86400 };
  old.data.limitations = ['未读取实测 DUT1；以 UTC 近似 UT1，再使用 NASA/Espenak–Meeus 分段多项式估算 ΔT，所得 TT 仅为近似。',
    '历史日期使用推算的民用时间与 UTC；闰秒和历史授时细节未单独建模。'];
  const follow = (result: unknown) => reprompt({ method: 'calendar', result, question: '继续核对' });
  assert.match((await follow(current)).prompt.text, /TT−UTC 为 64.184 秒/);
  await assert.rejects(follow(old), { code: 'REPROMPT_SNAPSHOT_TAMPERED', message: /不一致.*重新排盘/ });
  old.data.result.deltaTSeconds += 1;
  await assert.rejects(() => follow(old), /不一致/);
  const winter = JSON.parse(JSON.stringify(await query({ kind: 'solar-term', year: 1979, index: 2 })));
  assert.match((await follow(winter)).prompt.text, /1979-01-21/);
  const missing = structuredClone(winter);
  delete missing.data.result.terms[0].calendarWarning;
  await assert.rejects(follow(missing), { code: 'REPROMPT_SNAPSHOT_TAMPERED', message: /不一致.*重新排盘/ });
  winter.data.result.terms[0].utcTimestamp += 1;
  await assert.rejects(() => follow(winter), /不一致/);
});
