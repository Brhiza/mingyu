import assert from 'node:assert/strict';
import test from 'node:test';
import { SolarTerm } from 'tyme4ts';
import { calculate } from '../src/calculate';
import { packRepromptToken } from '../src/compact';
import { prepareReprompt, repromptPrepared } from '../src/reprompt';
import { calculateStandaloneNatal } from '../src/systems/astrolabe';
import { trueSolarTime } from '../src/systems/astronomy/true-solar';
import { calculateBaziIndependentData } from '../src/systems/bazi';
import { evaluateBaziZiweiCorroboration } from '../src/systems/bazi-ziwei-corroboration';
import { getCivilDateTimeAtFixedOffset } from '../src/systems/huangji/civil-time';
import { calculateQizhengData, toBaselineQizhengChart } from '../src/systems/qizheng';
import { legacyQimenLifetimeStages } from '../src/systems/qimen-lifetime';
import { calculateLifetime } from '../src/systems/qimen/lifetime/chart';
import { calculateZiweiIndependentData, legacyZiweiSnapshotOptions } from '../src/systems/ziwei';
import { checkRemoteRepromptBudget, remoteCalculationContext } from '../src/worker-budget';

const currentTime = '2026-06-15T04:00:00Z';
const question = '核对本命盘';
const followup = { question: '请复核保存的盘面', currentTime };
const tampered = { code: 'REPROMPT_SNAPSHOT_TAMPERED', path: 'result.data' };
const utcDateTime = '2024-06-14T23:15:00.000Z';
const utcTimestamp = Date.parse(utcDateTime);
const dayMs = 86_400_000;
const location = { year: 2024, month: 6, day: 15, timeZoneId: 'Pacific/Wallis', longitude: -176.2 };
const local = { ...location, hour: 11, minute: 15, second: 0 };
const wallis = { ...local, timeStandard: 'true-solar' } as const;
const latitude = -13.3;

// The archived calculation expressed the solar clock relative to UTC+12 without wrapping the date.
const solar = trueSolarTime(new Date(utcTimestamp), location.longitude);
const longitudeCorrectionMinutes = solar.longitudeCorrectionMinutes - 240;
const correction = { longitude: location.longitude, longitudeCorrectionMinutes,
  equationOfTimeMinutes: solar.equationOfTimeMinutes, totalCorrectionMinutes: longitudeCorrectionMinutes + solar.equationOfTimeMinutes };
const oldWall = getCivilDateTimeAtFixedOffset(new Date(solar.effectiveTimestamp), 8);

async function remoteReprompt(request: unknown) {
  const context = {};
  const prepared = await prepareReprompt(request, undefined, { context, remote: true });
  checkRemoteRepromptBudget(prepared.method, prepared.result.data, prepared.prompt ?? prepared.result.promptOptions);
  return repromptPrepared(prepared, remoteCalculationContext(prepared.method, context));
}

function replay<T extends { method: string }>(result: T) {
  return remoteReprompt({ ...followup, method: result.method, result });
}

async function rejectsChanges<T extends { method: string }>(result: T, edits: Array<(copy: T) => void>) {
  for (const edit of edits) {
    const copy = structuredClone(result);
    edit(copy);
    await assert.rejects(replay(copy), tampered);
  }
}

test('Wallis archived Qimen uses the unwrapped birth date and seven-day civil term lead', async (t) => {
  const current = await calculate('qimen-lifetime', { question, currentTime, birth: wallis, juMethod: 'zhirun' });
  const termSteps = t.mock.method(SolarTerm.prototype, 'next');
  const savedStageStart = '2024-06-14';
  const unwrapped = await calculateLifetime(current.data.input, { legacyUnwrappedClock: true, savedStageStart });
  const solarTermSteps = termSteps.mock.callCount();
  const data = await calculateLifetime(current.data.input, {
    legacyUnwrappedClock: true, legacyTermClock: true, savedStageStart,
  });
  const twoCharts = termSteps.mock.callCount();
  const fewerThanThreeCharts = twoCharts + Math.min(solarTermSteps, twoCharts - solarTermSteps);
  assert.equal(data.basis.birthTimestamp, utcTimestamp);
  assert.equal(data.baseChart.termReferenceTimestamp, utcTimestamp);
  assert.equal(data.baseChart.timestamp + dayMs, current.data.baseChart.timestamp);
  assert.equal(data.stages[0].calendarStart, savedStageStart);
  assert.match(unwrapped.baseChart.timeInfo.juMethodNote!, /交节6个整日/);
  assert.match(data.baseChart.timeInfo.juMethodNote!, /交节7个整日/);

  const saved = { ...current, data: { ...data, stages: legacyQimenLifetimeStages(data) } };
  const verified = await replay(saved);
  assert.match(verified.prompt.text, /交节7个整日/);
  assert.deepEqual(await remoteReprompt({ ...followup, repromptToken: await packRepromptToken(saved) }), verified);

  termSteps.mock.resetCalls();
  await rejectsChanges(saved, [(copy) => { copy.data.baseChart.termReferenceTimestamp! += 1000; }]);
  assert.equal(termSteps.mock.callCount(), 0);
  await rejectsChanges(saved, [(copy) => { copy.data.baseChart.timeInfo.juMethodNote += '、改动'; }]);
  assert.ok(termSteps.mock.callCount() < fewerThanThreeCharts);
  await rejectsChanges(saved, [(copy) => { copy.data.stages[0].calendarStart = '2024-06-13'; }]);
});

test('Wallis archived astrolabe verifies the old correction and historical house geometry at the same UTC instant', async () => {
  const current = await calculate('astrolabe', { question, currentTime, birth: { ...local, latitude, useTrueSolarTime: true },
    options: { houseSystem: 'regiomontanus' } });
  const old = await calculateStandaloneNatal(current.data.input, undefined, { legacyGeometry: true });
  const { classicalDignities: _dignities, ...data } = old;
  data.basis.trueSolarTimeCorrection = correction;
  assert.equal(data.basis.utcDateTime, utcDateTime);
  assert.ok(Math.abs(correction.longitudeCorrectionMinutes + 1424.8) < 1e-9);
  assert.equal(current.data.basis.trueSolarTimeCorrection!.longitudeCorrectionMinutes - correction.longitudeCorrectionMinutes, 1440);

  const saved = { ...current, data };
  const verified = await replay(saved);
  assert.match(verified.prompt.text, /2024-06-14T23:15:00\.000Z/);
  assert.deepEqual(await remoteReprompt({ ...followup, repromptToken: await packRepromptToken(saved) }), verified);
  await rejectsChanges(saved, [
    (copy) => { copy.data.basis.utcDateTime = '2024-06-13T23:15:00.000Z'; },
    (copy) => { copy.data.basis.trueSolarTimeCorrection!.equationOfTimeMinutes += 1; },
    (copy) => { copy.data.points[0].longitude += 1; },
  ]);
});

test('Wallis archived Qizheng verifies the unwrapped palace date with legacy day-window facts', async () => {
  const current = await calculate('qizheng', { question, currentTime, birth: { ...wallis, latitude } });
  const data = toBaselineQizhengChart(await calculateQizhengData(current.data.input, undefined, { legacyDayWindow: true }));
  data.basis = { ...data.basis, palaceClock: oldWall, trueSolarCorrection: correction };
  assert.equal(data.basis.utcTimestamp, utcTimestamp);
  assert.equal(data.basis.palaceClock.day, 14);
  assert.equal(current.data.basis.palaceClock.day, 15);
  assert.equal(data.basis.timeBranchIndex, current.data.basis.timeBranchIndex);

  const saved = { ...current, data };
  const verified = await replay(saved);
  assert.deepEqual(verified, await replay(current));
  assert.deepEqual(await remoteReprompt({ ...followup, repromptToken: await packRepromptToken(saved) }), verified);
  await rejectsChanges(saved, [
    (copy) => { copy.data.basis.utcTimestamp -= dayMs; },
    (copy) => { copy.data.basis.palaceClock.minute++; },
    (copy) => { copy.data.basis.trueSolarCorrection!.totalCorrectionMinutes += 1; },
    (copy) => { copy.data.stars[0].longitude += 1; },
  ]);
});

test('Wallis archived Bazi-Ziwei verifies both unwrapped natal charts and their reference layers', async () => {
  const birth = { ...location, timeStandard: 'true-solar', clock: { kind: 'exact', hour: 11, minute: 15, second: 0 } } as const;
  const current = await calculate('bazi-ziwei', { question, currentTime, birth, gender: 'male', referenceTime: currentTime,
    ziweiRules: { ageDivide: 'birthday' } });
  const { charts, input } = current.data;
  assert.ok(charts.bazi.chart && !('unknown' in charts.ziwei));
  const { timeZoneId: _zone, ...birthFields } = input.birth;
  const unwrappedBirth = { ...birthFields, timezone: 11, clock: { ...birth.clock, hour: 10 } };
  const bazi = await calculateBaziIndependentData({ birth: unwrappedBirth, gender: input.gender, referenceTime: input.referenceTime });
  const ziwei = await calculateZiweiIndependentData({ birth: unwrappedBirth, gender: input.gender, referenceTime: input.referenceTime,
    rules: input.ziweiRules }, undefined, undefined, undefined, legacyZiweiSnapshotOptions);
  assert.ok(bazi.chart && !('unknown' in ziwei) && ziwei.reference && charts.ziwei.reference);
  assert.equal(bazi.chart.basis.utcTimestamp, utcTimestamp);
  assert.equal(ziwei.basis.utcDateTime, utcDateTime);
  assert.deepEqual(bazi.chart.basis.calculationClock, oldWall);
  assert.notEqual(bazi.chart.pillars.day.ganZhi, charts.bazi.chart.pillars.day.ganZhi);
  assert.notEqual(ziwei.natal.solarDate, charts.ziwei.natal.solarDate);
  assert.notEqual(ziwei.reference.layers.daily.earthlyBranch, charts.ziwei.reference.layers.daily.earthlyBranch);

  const archivedBazi = { ...bazi, input: { ...bazi.input, birth: input.birth },
    chart: { ...bazi.chart, input: birth, basis: { ...charts.bazi.chart.basis, calculationClock: oldWall, trueSolar: correction } } };
  const { decadalPeriod: _period, monthLabel: _label, ...reference } = ziwei.reference;
  const archivedZiwei = { ...ziwei, input: { ...ziwei.input, birth: input.birth },
    basis: { ...ziwei.basis, timezone: 12, localDateTime: charts.ziwei.basis.localDateTime, trueSolarCorrection: correction },
    reference: { ...reference, timezone: 12, localDateTime: charts.ziwei.reference.localDateTime } };
  const corroboration = evaluateBaziZiweiCorroboration(bazi.chart, ziwei);
  const saved = { ...current, data: { ...current.data, charts: { bazi: archivedBazi, ziwei: archivedZiwei }, corroboration } };
  const verified = await replay(saved);
  assert.ok(verified.prompt.text.includes(`日柱${bazi.chart.pillars.day.ganZhi}`));
  await rejectsChanges(saved, [
    (copy) => { copy.data.charts.bazi.chart.basis.utcTimestamp -= dayMs; },
    (copy) => { copy.data.charts.bazi.chart.basis.calculationClock.minute++; },
    (copy) => { copy.data.charts.bazi.chart.pillars.day.ganZhi = '甲子'; },
    (copy) => { copy.data.charts.ziwei.natal.palaces[0].name = '改动'; },
    (copy) => { copy.data.charts.ziwei.reference.layers.daily.index++; },
  ]);
});
