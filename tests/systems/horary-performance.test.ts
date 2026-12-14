import assert from 'node:assert/strict';
import { test } from 'node:test';
import { embeddedEphemeris } from '../../src/systems/astrology/ephemeris';
import { CLASSICAL_PLANETS, scanHoraryMoonEvents } from '../../src/systems/horary';

// 进程 CPU 包含并行编译和垃圾回收开销，随其它性能用例在独立批次测量。
const jd = (iso: string) => Date.parse(iso) / 86_400_000 + 2_440_587.5;

test('月亮精确事件热态性能冒烟（不同起盘时刻）', (t) => {
  const epoch = jd('2026-02-01T00:00:00Z');
  const timings: number[] = [];
  for (let i = 0; i < 145; i++) {
    const time = epoch + i / 2;
    const raw = Object.fromEntries(CLASSICAL_PLANETS.map((body) => [body, embeddedEphemeris.position(body, time)])) as
      Parameters<typeof scanHoraryMoonEvents>[2];
    const start = process.cpuUsage();
    const result = scanHoraryMoonEvents(embeddedEphemeris, time, raw);
    const { user, system } = process.cpuUsage(start);
    if (i >= 25) timings.push((user + system) / 1000);
    assert.ok(result.events.length >= 2);
  }
  timings.sort((a, b) => a - b);
  const p95 = timings[Math.ceil(0.95 * timings.length) - 1];
  t.diagnostic(`事件扫描 CPU P95 ${p95.toFixed(3)} ms`);
  const p95BudgetMs = process.env.CI ? 10 : 3;
  assert.ok(p95 < p95BudgetMs, `事件扫描 P95 为 ${p95.toFixed(3)} ms`);
});
