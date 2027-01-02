import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { cleanBodyNoise } from '../../src/prompt/prompt-body-noise';
import { hasUncertainTimeSignal } from '../../src/prompt/prompt-guidance-scenarios';

describe('prompt audit regressions', () => {
  test('hasUncertainTimeSignal for bazi-reverse distinguishes single vs multiple candidates', () => {
    const single = [
      '【候选范围】',
      '共 1 段（东八区，起点含、终点不含）：',
      '1. 1990-05-15 09:00:00 至 1990-05-15 11:00:00',
      '说明：1 个候选范围，候选范围包含 2026 年对比 UTC+8',
    ].join('\n');
    assert.equal(hasUncertainTimeSignal('bazi-reverse', single), false);

    const multiple = [
      '【候选范围】',
      '共 2 段（东八区，起点含、终点不含）：',
      '1. 1990-05-15 09:00:00 至 1990-05-15 11:00:00',
      '2. 2050-05-15 09:00:00 至 2050-05-15 11:00:00',
    ].join('\n');
    assert.equal(hasUncertainTimeSignal('bazi-reverse', multiple), true);
    assert.equal(hasUncertainTimeSignal('bazi-reverse', '共 3 个候选范围'), true);
    assert.equal(hasUncertainTimeSignal('bazi-reverse', '候选 2'), true);
  });

  test('cleanBodyNoise keeps identifier-prefixed mode keys intact while removing bare mode tags', () => {
    const cleaned = cleanBodyNoise('【资料】', 'unicode_mode: utf8；mode: exact', false);
    assert.match(cleaned, /unicode_mode:\s*utf8/);
    assert.doesNotMatch(cleaned, /(?:^|[；;\s])mode:\s*exact/);
  });
});
