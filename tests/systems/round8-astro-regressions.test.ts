import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { humanDesign } from '../../src/systems/human-design';
import { suyao } from '../../src/systems/suyao';
import { resolveSaturnCycleWindow } from '../../src/systems/vedic/gochara-events';
import { maya } from '../../src/systems/maya';

describe('Round 8 astro regressions', () => {
  it('preserves HH:MM and timezone labels in human-design gate exit notes', async () => {
    const bj = await humanDesign({
      birth: { year: 1995, month: 6, day: 15, hour: 12, minute: 0, latitude: 31.2, longitude: 121.5, timezone: 8 },
      referenceTime: '2026-05-01T12:00:00Z',
      question: '近期过境运势如何',
    });
    const bjLine = bj.prompt.text.split('\n').find((l) => l.includes('换门节点：')) ?? '';
    assert.match(bjLine, /北京时间 \d{4}-\d{2}-\d{2} \d{2}:\d{2} 换门/);

    const ny = await humanDesign({
      birth: { year: 1995, month: 6, day: 15, hour: 12, minute: 0, latitude: 40.7, longitude: -74.0, timeZoneId: 'America/New_York' },
      referenceTime: '2026-05-01T12:00:00Z',
      question: '近期过境运势如何',
    });
    const nyLine = ny.prompt.text.split('\n').find((l) => l.includes('换门节点：')) ?? '';
    assert.match(nyLine, /\d{4}-\d{2}-\d{2} \d{2}:\d{2}（America\/New_York） 换门/);
  });

  it('does not trigger next-month ryohan preview on lunar day 2 without month scope', async () => {
    const early = await suyao({
      person1: { year: 1995, month: 6, day: 15, hour: 10, minute: 0, timezone: 8, name: '甲' },
      targetDate: { year: 2026, month: 5, day: 18 }, // 农历2026年四月初二（五月有凌犯）
      question: '今天状态如何',
    });
    assert.doesNotMatch(early.prompt.text, /下个常月/);

    const late = await suyao({
      person1: { year: 1995, month: 6, day: 15, hour: 10, minute: 0, timezone: 8, name: '甲' },
      targetDate: { year: 2026, month: 6, day: 10 }, // 农历2026年四月廿五（距月末 <= 7 日）
      question: '今天状态如何',
    });
    assert.match(late.prompt.text, /下个常月/);
  });

  it('merges Saturn retrograde triple-crossings and scans full 3-year lookahead', () => {
    // 狮子座月亮（8宫=双鱼s11小土星）：2027-06-02 出白羊后于 2027-10-20 逆返双鱼至 2028-02-23
    const leo = resolveSaturnCycleWindow(Date.parse('2025-05-15T00:00:00Z'), 4, 11, 'sidereal:lahiri', false, true);
    assert.deepEqual(leo, { label: '小土星期', startDate: '2025-03-29', endDate: '2028-02-23', hasRetrogradeDip: true });

    // 天蝎座月亮（4宫=水瓶s10小土星）：2022-04-29 初入、2022-07-12 逆返摩羯、2023-01-17 再入、2025-03-29 最终离开
    const scorpEarly = resolveSaturnCycleWindow(Date.parse('2022-05-15T00:00:00Z'), 7, 10, 'sidereal:lahiri', false, true);
    const scorpLate = resolveSaturnCycleWindow(Date.parse('2023-02-15T00:00:00Z'), 7, 10, 'sidereal:lahiri', false, true);
    assert.deepEqual(scorpEarly, { label: '小土星期', startDate: '2022-04-29', endDate: '2025-03-29', hasRetrogradeDip: true });
    assert.deepEqual(scorpLate, scorpEarly);

    // 2100-12-31 土星在天秤s6（七年半s5/s6/s7）：合并 2098-05-02 逆退，起点应溯至 2097-10-11
    const edge2100 = resolveSaturnCycleWindow(Date.parse('2100-12-31T23:59:59Z'), 6, 6, 'sidereal:lahiri', true, false);
    assert.deepEqual(edge2100, { label: '土星七年半期', startDate: '2097-10-11', endDate: null, hasRetrogradeDip: true });

    // 前瞻完整 3 年：2024-12-31 看金牛座月亮（12宫=白羊s0），土星 2027-06-02 入白羊（2.42 年后）应命中
    const ahead = resolveSaturnCycleWindow(Date.parse('2024-12-31T00:00:00Z'), 1, 10, 'sidereal:lahiri', false, false);
    assert.deepEqual(ahead, { label: '下次入七年半期', startDate: '2027-06-02', endDate: null });
  });

  it('lists both leap-day partner candidates and drops duplicate wording in maya cycle lines', async () => {
    const res = await maya({
      person1: { year: 1995, month: 6, day: 15, name: '甲' },
      person2: { year: 2000, month: 2, day: 29, name: '乙' },
      targetDate: { year: 2026, month: 5, day: 1 },
      question: '合盘运势',
    });
    const text = res.prompt.text;
    assert.match(text, /乙方午前流年：/);
    assert.match(text, /乙方正午起流年：/);
    assert.match(text, /乙方午前流日合成：/);
    assert.match(text, /乙方正午起流日合成：/);
    assert.match(text, /乙方闰日未定正午前后/);
    assert.doesNotMatch(text, /与本命与本命/);
  });
});
