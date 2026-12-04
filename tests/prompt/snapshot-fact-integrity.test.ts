import assert from 'node:assert/strict';
import test from 'node:test';
import { methodExamples } from '../../scripts/method-examples.mjs';
import { calculate, reprompt } from '../../src/core';
import { packRepromptToken } from '../../src/core/compact';
import type { Method } from '../../src/schemas/index';

const currentTime = '2026-06-15T04:00:00Z';
const question = '请基于原盘继续追问';
const tampered = { code: 'REPROMPT_SNAPSHOT_TAMPERED' };

// Saved inputs can be replayed only when the calculation facts match.
const coreFacts = {
  instant: ['bazi.pillars.day.ganZhi', 'bazi.natalFacts.relations.0.values.0'],
  horary: ['asc.lon', 'planets.moon.lon', 'input.divinationTime', 'moonFlow.lastAspect.orbDeg'],
  'wuyun-liuqi': ['chart.qiSteps.0.guestQi.name', 'chart.movementSteps.0.guestMovement.tone'],
  taiyi: ['chart.accumulatedValue', 'chart.bureau', 'chart.sixteenGods.0.branch', 'chart.lordCount'],
  'bazi-synastry': ['charts.person1.pillars.day.ganZhi', 'compatibility.synastryBalance.harmonyCount'],
  'bazi-ziwei': ['charts.bazi.chart.pillars.day.ganZhi', 'charts.ziwei.natal.palaces.0.decadal.range.0'],
  bazhai: ['measurement.correctedDegree', 'measurement.primary.mountain', 'comparisons.0.directions.0.ming'],
  residential: ['measurement.primary.mountain', 'houses.0.houseGua', 'xuankong.charts.0.palaces.0.mountain', 'bazhai.comparisons.0.directions.0.house'],
  almanac: ['days.0.gods.0.name', 'days.0.dayOfficer', 'days.0.recommends.0', 'days.0.hours.4.effectiveDayGanZhi'],
  qizheng: ['stars.0.longitude', 'stars.1.dignity'],
  'qizheng-range': ['branches.0.startIndex', 'branches.0.first.stars.0.longitude', 'branches.0.fingerprint'],
  minglu: ['bazi.chart.pillars.day.ganZhi', 'ziwei.natal.soulBranch', 'astrolabe.points.0.longitude', 'markdown', 'sections.0.markdown'],
  fortune: ['overview.overallScore', 'overview.actionGuide.suitable.0', 'overview.actionGuide.caution.0'],
  'chinese-name': ['analysis.chars.0.kangxiStrokes'],
} satisfies Partial<Record<Method, string[]>>;

function changeFact(data: Record<string, unknown>, path: string) {
  const keys = path.split('.');
  const key = keys.pop()!;
  let parent = data;
  for (const field of keys) {
    assert.ok(parent[field] && typeof parent[field] === 'object', path);
    parent = parent[field] as Record<string, unknown>;
  }
  assert.ok(Object.hasOwn(parent, key), path);
  const value = parent[key];
  parent[key] = typeof value === 'number' ? value + 1
    : path === 'input.divinationTime' ? '2026-06-15T05:00:00Z' : '篡改字段';
}

for (const [method, facts] of Object.entries(coreFacts) as [keyof typeof coreFacts, string[]][]) {
  test(`${method} verifies current saved facts in full and compact reprompts`, async () => {
    const input = { ...methodExamples[method], currentTime };
    const result = JSON.parse(JSON.stringify(await calculate(method, input)));
    const repromptToken = await packRepromptToken(result);
    const expected = await reprompt({ method, result, question, currentTime });
    assert.ok(expected.prompt.text.includes(question));
    assert.deepEqual(await reprompt({ method, repromptToken, question, currentTime }), expected);
    for (const path of facts) {
      const altered = structuredClone(result);
      changeFact(altered.data, path);
      await assert.rejects(reprompt({ method, result: altered, question, currentTime }), tampered, path);
      const alteredToken = await packRepromptToken(altered);
      await assert.rejects(reprompt({ method, repromptToken: alteredToken, question, currentTime }), tampered, path);
    }
  });
}

test('Minglu verifies the section contents even when the combined report agrees with a forged section', async () => {
  const result = await calculate('minglu', { ...methodExamples.minglu, currentTime });
  const section = result.data.sections.find(({ id }) => id === 'astrolabe');
  assert.ok(section);
  const original = section.markdown;
  section.markdown = original + '\n伪造西洋星盘内容';
  result.data.markdown = result.data.markdown.replace(original, section.markdown);
  assert.ok(result.data.markdown.includes(section.markdown));
  await assert.rejects(reprompt({ method: 'minglu', result, question, currentTime }), tampered);
});

test('Qizheng range verifies the complete saved fingerprint', async () => {
  const result = await calculate('qizheng-range', { ...methodExamples['qizheng-range'], currentTime });
  const branch = result.data.branches[0];
  assert.ok(branch?.fingerprint);
  const original = JSON.parse(branch.fingerprint);
  assert.ok(original.stars?.length);
  const changed = structuredClone(original);
  changed.stars[0].retrograde = !changed.stars[0].retrograde;
  for (const fingerprint of [JSON.stringify(changed), '{']) {
    branch.fingerprint = fingerprint;
    await assert.rejects(reprompt({ method: 'qizheng-range', result, question, currentTime }), tampered);
  }
});
