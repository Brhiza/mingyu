import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test, { type TestContext } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { applyLocalAgentRecommendationAction, type AgentActionDeps } from '../../src/app/workspace-agent-actions';
import { calculate, reprompt } from '../../src/core';
import { listCivilTimeCandidates } from '../../src/systems/shared/civil-time';
import { createDefaultPersonalCase } from '../../src/web/workspace/cases-store';

function ignoreCss(t: TestContext) {
  const hook = registerHooks({
    load(url, context, nextLoad) {
      return url.endsWith('.css') ? { format: 'module', source: '', shortCircuit: true } : nextLoad(url, context);
    },
  });
  t.after(() => hook.deregister());
}

test('助手推荐紫微牌/牙牌/卢恩直接保留提问起占，非直占占卜通过状态透传提问', async (t) => {
  ignoreCss(t);
  const quickCalls: Array<{ itemId: string; customQuestion?: string; castNumbers?: number[] }> = [];
  const workbenchCalls: string[] = [];
  const pendingChartQuestionRef = { current: '' };
  const pendingDivinationQuestionRef: AgentActionDeps['pendingDivinationQuestionRef'] = { current: null };

  const deps: AgentActionDeps = {
    isCurrent: () => true,
    seededPerson: createDefaultPersonalCase(),
    compatRelationship: 'general',
    pendingChartQuestionRef,
    pendingDivinationQuestionRef,
    setPartnerSeed() {},
    setCompatRelationship() {},
    setCompatibilityMethod() {},
    setPreferredPersonalChartTab() {},
    openHomeTileWorkbench(itemId) { workbenchCalls.push(itemId); },
    async executeDivination() {},
    async quickExecuteHomeTile(itemId, customQuestion, castNumbers) {
      quickCalls.push({ itemId, customQuestion, castNumbers });
    },
    navigateToRoute() {},
    async openResult() {},
  };

  for (const method of ['ziwei-cards', 'yapai', 'runes'] as const) {
    await applyLocalAgentRecommendationAction(deps, {
      method,
      query: `测试问题-${method}`,
      profiles: [],
      structured: {},
      isTwoPerson: false,
    });
    assert.equal(pendingChartQuestionRef.current, '');
  }
  assert.deepEqual(
    quickCalls.map((c) => [c.itemId, c.customQuestion]),
    [
      ['ziwei-cards', '测试问题-ziwei-cards'],
      ['yapai', '测试问题-yapai'],
      ['runes', '测试问题-runes'],
    ],
  );
  assert.deepEqual(workbenchCalls, []);

  await applyLocalAgentRecommendationAction(deps, {
    method: 'horary',
    query: '我的事业何时会有转机？',
    profiles: [],
    structured: {},
    isTwoPerson: false,
  });
  assert.deepEqual(workbenchCalls, ['horary']);
  assert.equal(pendingChartQuestionRef.current, '');
  assert.deepEqual(pendingDivinationQuestionRef.current, {
    method: 'horary',
    text: '我的事业何时会有转机？',
  });

  const { DivinationFormPanel } = await import('../../src/app/components/divination/DivinationFormPanel');
  const html = renderToStaticMarkup(createElement(DivinationFormPanel, {
    method: 'horary',
    initialPayload: { question: '我的事业何时会有转机？' },
  }));
  assert.ok(html.includes('我的事业何时会有转机？'));
});

test('历法面板在夏令时回拨重复时刻提供并保留消歧偏移，普通日期继续移除陈旧偏移', async (t) => {
  ignoreCss(t);
  const {
    buildAstroCalendarPayload,
    getRepeatedCivilTimeOffsets,
  } = await import('../../src/app/components/culture/AstroCalendarPanel');

  const nyCandidates = listCivilTimeCandidates({
    year: 2024, month: 11, day: 3, hour: 1, minute: 30, second: 0, timeZoneId: 'America/New_York',
  });
  assert.deepEqual(nyCandidates.map((item) => item.offset), [-4, -5]);
  assert.deepEqual(getRepeatedCivilTimeOffsets('2024-11-03', '01:30', 'America/New_York'), [-4, -5]);
  assert.deepEqual(getRepeatedCivilTimeOffsets('2009-11-01', '00:00', 'America/St_Johns'), [-2.5, -3.5]);
  assert.deepEqual(getRepeatedCivilTimeOffsets('2024-07-01', '12:00', 'America/New_York'), []);

  const nyPlace = { displayName: '纽约', latitude: 40.71, longitude: -74.01, timeZoneId: 'America/New_York' };
  const trueSolarEarly = buildAstroCalendarPayload('true-solar', '2024-11-03', '', '01:30', { ...nyPlace, timezone: -4 });
  const trueSolarLate = buildAstroCalendarPayload('true-solar', '2024-11-03', '', '01:30', { ...nyPlace, timezone: -5 });
  assert.ok(trueSolarEarly && trueSolarLate);
  assert.equal((trueSolarEarly.calendar as { birth: { timezone?: number } }).birth.timezone, -4);
  assert.equal((trueSolarLate.calendar as { birth: { timezone?: number } }).birth.timezone, -5);

  const earlyRes = await calculate('calendar', trueSolarEarly);
  const lateRes = await calculate('calendar', trueSolarLate);
  assert.equal((earlyRes.data as { result: { utcDateTime: string } }).result.utcDateTime, '2024-11-03T05:30:00.000Z');
  assert.equal((lateRes.data as { result: { utcDateTime: string } }).result.utcDateTime, '2024-11-03T06:30:00.000Z');

  const illumEarly = buildAstroCalendarPayload('solar-illumination', '2024-11-03', '', '01:30', { ...nyPlace, timezone: -4 });
  const illumLate = buildAstroCalendarPayload('solar-illumination', '2024-11-03', '', '01:30', { ...nyPlace, timezone: -5 });
  assert.ok(illumEarly && illumLate);
  const illumEarlyRes = await calculate('calendar', illumEarly);
  const illumLateRes = await calculate('calendar', illumLate);
  assert.equal((illumEarlyRes.data as { result: { utcDateTime: string } }).result.utcDateTime, '2024-11-03T05:30:00.000Z');
  assert.equal((illumLateRes.data as { result: { utcDateTime: string } }).result.utcDateTime, '2024-11-03T06:30:00.000Z');

  const summerStale = buildAstroCalendarPayload('true-solar', '2024-07-01', '', '12:00', { ...nyPlace, timezone: -5 });
  assert.ok(summerStale);
  assert.equal((summerStale.calendar as { birth: { timezone?: number } }).birth.timezone, undefined);
  const summerRes = await calculate('calendar', summerStale);
  assert.equal((summerRes.data as { result: { timezone: number } }).result.timezone, -4);
});

test('太阳光照在回拨间隔跨阈值时检查全部区间，不再误报极昼极夜', async (t) => {
  ignoreCss(t);
  const { solarIlluminationFacts } = await import('../../src/app/components/culture/AstroCalendarPanel');

  const nightGap = await calculate('calendar', {
    calendar: {
      kind: 'solar-illumination',
      time: { year: 2009, month: 11, day: 1, hour: 0, minute: 0, second: 30, timeZoneId: 'America/St_Johns', timezone: -3.5 },
      latitude: 76.08,
      longitude: 137,
    },
  });
  const nightData = (nightGap.data as {
    result: Parameters<typeof solarIlluminationFacts>[0] & {
      daylight: boolean;
      sunriseSunset: { status: string; crossings: unknown[] };
    };
  }).result;
  assert.equal(nightData.daylight, false);
  assert.equal(nightData.sunriseSunset.crossings.length, 0);
  assert.equal(nightData.sunriseSunset.status, '交点位于回拨间隔');

  const nightFacts = new Map(solarIlluminationFacts(nightData).map((row) => [row.label, row.values]));
  assert.deepEqual(nightFacts.get('昼夜'), ['夜间']);
  assert.deepEqual(nightFacts.get('日出日落'), ['交点位于回拨间隔']);

  const dayGap = await calculate('calendar', {
    calendar: {
      kind: 'solar-illumination',
      time: { year: 2009, month: 11, day: 1, hour: 0, minute: 0, second: 30, timeZoneId: 'America/St_Johns', timezone: -2.5 },
      latitude: 76.08,
      longitude: 137,
    },
  });
  const dayData = (dayGap.data as {
    result: Parameters<typeof solarIlluminationFacts>[0] & {
      daylight: boolean;
      sunriseSunset: { status: string; crossings: unknown[] };
    };
  }).result;
  assert.equal(dayData.daylight, true);
  assert.equal(dayData.sunriseSunset.crossings.length, 0);
  assert.equal(dayData.sunriseSunset.status, '交点位于回拨间隔');

  const dayFacts = new Map(solarIlluminationFacts(dayData).map((row) => [row.label, row.values]));
  assert.deepEqual(dayFacts.get('昼夜'), ['昼间']);
  assert.deepEqual(dayFacts.get('日出日落'), ['交点位于回拨间隔']);

  const reprompted = await reprompt({
    method: 'calendar',
    result: nightGap,
    question: '说明交点状态',
  });
  assert.ok(reprompted.prompt.text.includes('交点位于回拨间隔'));
});
