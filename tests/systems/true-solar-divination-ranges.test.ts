import assert from 'node:assert/strict';
import test from 'node:test';
import { calculate, reprompt } from '../../src/core';

test('改历前太乙时计真太阳时范围沿用盘面历史历法时钟切分且与 calculate/reprompt 一致', async () => {
  const input = {
    question: '测试 1582-09-21 太乙时计真太阳时范围',
    range: { start: '1582-09-21T09:30:00+08:00', end: '1582-09-21T11:20:00+08:00' },
    taiyi: { scope: 'hour' as const, timeStandard: 'true-solar' as const, longitude: 120 },
  };
  const result = await calculate('taiyi', input);
  assert.equal(result.data.branches.length, 2);
  assert.equal(new Date(result.data.branches[0]!.endTimestamp).toISOString(), '1582-09-21T02:49:50.000Z');
  assert.equal(result.data.branches[1]!.startTimestamp, result.data.branches[0]!.endTimestamp);
  const followed = await reprompt({ method: 'taiyi', question: '继续核对两段差异', result });
  assert.match(followed.prompt.text, /【分支 1】/);
  assert.match(followed.prompt.text, /【分支 2】/);
});
