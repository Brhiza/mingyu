import assert from 'node:assert/strict';
import test from 'node:test';
import { calculate, reprompt } from '../src/core';
import { calculateBaziIndependentData } from '../src/systems/bazi';

// 2000-01-01 12:00:00 UTC+8 为戊午日，follow-water 与 independent 下藏干长生及羊刃/学堂与火土同宫存在真实差异。
const earthDayBirth = {
  year: 2000,
  month: 1,
  day: 1,
  clock: { kind: 'exact' as const, hour: 12, minute: 0, second: 0 },
  timezone: 8,
};

test('R29-1a: 保留非默认 earthRule（follow-water / independent）旧八字精确盘追问，并拒绝篡改', async () => {
  for (const earthRule of ['follow-water', 'independent'] as const) {
    const input = {
      question: `核对 ${earthRule} 旧八字快照`,
      birth: earthDayBirth,
      gender: 'male' as const,
      referenceTime: '2026-06-15T12:00:00Z',
      timelineYear: 2026,
      rules: {
        earthRule,
        yangRenMode: 'all-stems-guandai' as const,
        xueTangMode: 'stem-changsheng' as const,
      },
    };

    const current = await calculate('bazi', input);
    const legacyData = await calculateBaziIndependentData(input, undefined, true);

    assert.equal((current.data.chart!.pillars.day as Record<string, unknown>).earthRule, earthRule);
    assert.equal(Object.hasOwn(legacyData.chart!.pillars.day as Record<string, unknown>, 'earthRule'), false);
    assert.equal(legacyData.chart!.basis.earthRule, earthRule);

    if (earthRule === 'follow-water') {
      const modernJiStage = current.data.chart!.strength.roots.find((r) => r.position === 'day' && r.stem === '己')?.stage;
      const legacyJiStage = legacyData.chart!.strength.roots.find((r) => r.position === 'day' && r.stem === '己')?.stage;
      assert.notEqual(modernJiStage, legacyJiStage);
    }

    const followed = await reprompt({
      method: 'bazi',
      question: '继续追问旧盘旺衰与神煞',
      result: { ...current, data: legacyData },
    });
    assert.match(followed.prompt.text, /【问题】/);

    const tampered = JSON.parse(JSON.stringify(legacyData)) as {
      chart: { strength: { roots: Array<{ stage: string }> }; pillars: { day: Record<string, unknown> } };
    };
    tampered.chart.strength.roots[0]!.stage = '篡改阶段';
    await assert.rejects(
      () => reprompt({ method: 'bazi', question: '追问', result: { ...current, data: tampered } }),
      /不一致/,
    );

    const strippedCurrent = JSON.parse(JSON.stringify(current.data)) as {
      chart: { pillars: { day: Record<string, unknown> } };
    };
    delete strippedCurrent.chart.pillars.day.earthRule;
    if (earthRule === 'follow-water') {
      await assert.rejects(
        () => reprompt({ method: 'bazi', question: '追问', result: { ...current, data: strippedCurrent } }),
        /不一致/,
      );
    }
  }
});

test('R29-1b: 保留非默认 earthRule（follow-water / independent）旧八字未知时辰与出生范围追问，并拒绝篡改', async () => {
  for (const earthRule of ['follow-water', 'independent'] as const) {
    const shichenInput = {
      question: `核对 ${earthRule} 时辰旧快照`,
      birth: {
        year: 2000,
        month: 1,
        day: 1,
        clock: { kind: 'shichen' as const, index: 6 },
        timezone: 8,
      },
      gender: 'female' as const,
      rules: { earthRule, xueTangMode: 'stem-changsheng' as const },
    };
    const shichenCurrent = await calculate('bazi', shichenInput);
    const shichenLegacy = await calculateBaziIndependentData(shichenInput, undefined, true);
    assert.equal(Object.hasOwn(shichenLegacy.unknown!.segments[0]!.pillars.day as Record<string, unknown>, 'earthRule'), false);
    const shichenFollow = await reprompt({
      method: 'bazi',
      question: '继续追问时辰候选',
      result: { ...shichenCurrent, data: shichenLegacy },
    });
    assert.match(shichenFollow.prompt.text, /【问题】/);

    const tamperedShichen = JSON.parse(JSON.stringify(shichenLegacy)) as {
      unknown: { segments: Array<{ shensha: { entries: unknown[] } }> };
    };
    tamperedShichen.unknown.segments[0]!.shensha.entries = [];
    await assert.rejects(
      () => reprompt({ method: 'bazi', question: '追问', result: { ...shichenCurrent, data: tamperedShichen } }),
      /不一致/,
    );

    const rangeInput = {
      question: `核对 ${earthRule} 范围旧快照`,
      birthRange: {
        start: '2000-01-01T03:00:00Z',
        end: '2000-01-01T05:00:00Z',
        timezone: 8,
      },
      gender: 'male' as const,
      rules: { earthRule },
    };
    const rangeCurrent = await calculate('bazi', rangeInput);
    const rangeLegacy = await calculateBaziIndependentData(rangeInput, undefined, true);
    assert.equal(Object.hasOwn(rangeLegacy.unknown!.segments[0]!.pillars.day as Record<string, unknown>, 'earthRule'), false);
    const rangeFollow = await reprompt({
      method: 'bazi',
      question: '继续追问范围候选',
      result: { ...rangeCurrent, data: rangeLegacy },
    });
    assert.match(rangeFollow.prompt.text, /【问题】/);
  }
});
