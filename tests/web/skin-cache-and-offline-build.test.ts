import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';

import test from 'node:test';

import { getFlowMonthDays } from '../../src/systems/bazi/flow-calendar';

test('check-worker-profile 脚本和离线规则在 Node >=22.15 兼容模式下可稳定装载', () => {
  execFileSync(
    process.execPath,
    [
      '--no-experimental-strip-types',
      '--import',
      'tsx',
      '--input-type=module',
      '-e',
      "import { checkResultPageClosure } from './scripts/check-worker-profile.mjs'; import { isCompleteOfflineCore } from './src/lib/offline-manifest-rules.ts'; if (typeof checkResultPageClosure !== 'function' || typeof isCompleteOfflineCore !== 'function') process.exit(1);",
    ],
    { cwd: process.cwd(), stdio: 'pipe' },
  );
});

test('八字流日表保留儒略历 1500-02-29 闰日且日期/起始时间戳严格连续无重叠', () => {
  const days = getFlowMonthDays(1500, 1);
  const feb28 = days.find((d) => d.key === '1500-02-28');
  const feb29 = days.find((d) => d.key === '1500-02-29');
  const mar01 = days.find((d) => d.key === '1500-03-01');
  assert.ok(feb28 && feb29 && mar01, '1500 年惊蛰月应包含 2/28、2/29、3/01 三天');
  assert.equal(feb29.segments[0]!.startTimestamp - feb28.segments[0]!.startTimestamp, 86_400_000);
  assert.equal(mar01.segments[0]!.startTimestamp - feb29.segments[0]!.startTimestamp, 86_400_000);
  assert.notEqual(feb29.ganZhi, mar01.ganZhi);
  assert.notEqual(feb28.ganZhi, feb29.ganZhi);
});
