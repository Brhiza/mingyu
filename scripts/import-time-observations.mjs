// USNO Earth Orientation products. Run with [--write] [directory] to refresh
// or verify. Never extend UTC coverage without checking the next IERS Bulletin C.
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';

const dir = process.argv.slice(2).find(arg => !arg.startsWith('--'));
async function read(name, file) {
  if (dir) return readFile(dir + '/' + file, 'utf8');
  const response = await fetch('https://maia.usno.navy.mil/ser7/' + name, { signal: AbortSignal.timeout(60000) });
  if (!response.ok) throw Error(name + ' HTTP ' + response.status);
  return response.text();
}
const lines = text => text.trimEnd().split(/\r?\n/);
const rows = text => lines(text).map(line => line.trim().split(/\s+/).map(Number));
const destination = new URL('../src/systems/astronomy/time-observations.json', import.meta.url);
// Bulletin C 72, 2026-07-06. The last sample is also the right interpolation endpoint.
const throughMjd = 61406; // 2027-01-01 00:00 UTC
const tai = lines(await read('tai-utc.dat', 'tai')).map(line => {
  const match = line.match(/=JD\s*([\d.]+)\s+TAI-UTC=\s*([\d.]+)\s+S \+ \(MJD - (\d+)\.\) X ([\d.]+)/);
  assert.ok(match, `无法解析 tai-utc.dat 行：${line}`);
  const [, jd, seconds, reference, rate] = match;
  return [+jd - 2400000.5, +seconds, +reference, +rate];
});
assert.equal(tai[0][0], 37300);
assert.deepEqual(tai.at(-1).slice(0, 2), [57754, 37]);
for (let i = 1; i < tai.length; i++) assert.ok(tai[i][0] > tai[i-1][0]);

const historical = rows(await read('historic_deltat.data', 'historic')).filter(([year]) => year >= 1899 && year <= 1973)
  .map(([year, dt], i) => {
    assert.equal(year, 1899 + i / 2);
    assert.ok(Number.isFinite(dt));
    return dt;
  });
assert.equal(historical.length, 149);

// Store differences of independently rounded daily TT-UT1 in units of 10 µs.
// Removing TAI−UTC steps first avoids smearing a leap second across the preceding day.
const daily = [], startMjd = 41684;
// Bulletin A cols 58–78. The UT1 forecast extends beyond the leap-second
// bulletin. Retain its published uncertainty separately; it is not a UTC offset.
const predictedErrors = [];
let lastObservedMjd, previous = 0, lastPublishedDeltaT, lastPublishedDut;
let ended = false;
for (const line of lines(await read('finals2000A.all', 'finals'))) {
  const mjd = Number(line.slice(7, 15));
  const flag = line[57], dut = line.slice(58, 68).trim();
  if (!dut && !flag?.trim()) { ended = true; continue; }
  assert.ok(!ended, 'Gap in UT1 data');
  assert.equal(mjd, startMjd + daily.length);
  assert.match(dut, /^-?\d\.\d+$/);
  if (flag === 'I') {
    assert.ok(!predictedErrors.length);
    lastObservedMjd = mjd;
  } else {
    assert.equal(flag, 'P');
    const error = Number(line.slice(68,78));
    assert.ok(error > 0 && error < 1);
    predictedErrors.push(Math.round(error*1e7));
  }
  if (mjd <= throughMjd) {
    lastPublishedDut = Number(dut);
    lastPublishedDeltaT = tai.findLast(([start]) => mjd >= start)[1] + 32.184 - lastPublishedDut;
  }
  // Outside Bulletin C coverage propagate only the continuous variation from
  // the predicted Earth rotation. Never extend the TAI−UTC table or interpret
  // a jump as an inferred leap second. A discontinuity aborts this import.
  const current = Math.round((lastPublishedDeltaT + (lastPublishedDut - Number(dut))) * 100000);
  if (previous) assert.ok(Math.abs(current - previous) < 1000, 'Check leap second near MJD ' + mjd);
  daily.push(current - previous);
  previous = current;
}
const dailyEnd = startMjd + daily.length - 1;
assert.ok(lastObservedMjd <= throughMjd, 'Check new IERS Bulletin C and tai-utc.dat');
assert.ok(dailyEnd >= throughMjd && predictedErrors.length >= 360);
assert.ok(lastObservedMjd >= 61314);
// Allow at least one month to bridge the two products. A quarterly estimate
// can be several tenths of a second away from the daily prediction.
const predictions = rows(await read('deltat.preds', 'preds')).filter(([mjd]) => mjd >= dailyEnd + 31)
  .map(row => [row[0], row[2], row.at(-1)]);
assert.ok(predictions.length);
let prev = dailyEnd;
for (const [mjd, dt, error] of predictions) {
  assert.ok(mjd > prev && mjd - prev < (prev === dailyEnd ? 125 : 94) && Number.isFinite(dt) && error > 0 && error < 10);
  prev = mjd;
}

const monthly = rows(await read('deltat.data', 'deltat'));
let max = 0, total = 0, value = 0, cursor = 0;
for (const [year, month, day, dt] of monthly) {
  const index = Date.UTC(year, month - 1, day) / 86400000 + 40587 - startMjd;
  if (index >= daily.length) break;
  while (cursor <= index) value += daily[cursor++];
  const error = Math.abs(value / 100000 - dt);
  max = Math.max(max, error);
  total += error;
}
console.log('USNO monthly check', { count: monthly.length, max, mean: total / monthly.length, lastObservedMjd });
assert.ok(max < 0.01 && monthly.length >= 645);
const content = '{\n' + Object.entries({ throughMjd, startMjd, lastObservedMjd, tai, historical, predictions, predictedErrors, daily })
  .map(([key, v]) => `  "${key}": ${JSON.stringify(v)}`).join(',\n') + '\n}\n';
// 前端面板仅需资料分界，无需装载逐日观测或天文引擎。
const dates = { startMjd, lastObservedMjd, dailyEndMjd: dailyEnd, forecastEndMjd: predictions.at(-1)[0] };
for (const [path, datum] of [[destination, content],
  [new URL('./time-coverage.json', destination), JSON.stringify(dates) + '\n']]) {
  if (process.argv.includes('--write')) await writeFile(path, datum);
  else assert.equal(await readFile(path, 'utf8'), datum, '请核对 USNO 新数据与预报范围。');
}
