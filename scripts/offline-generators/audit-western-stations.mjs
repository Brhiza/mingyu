// node --import tsx scripts/offline-generators/audit-western-stations.mjs
// 独立查缺：只比较黄经相邻位移，不调用生成器、速度函数、求根函数或历表剪枝。
import assert from 'node:assert/strict';
import { westernStations } from '../../src/systems/astrolabe/station-index.ts';
import { embeddedEphemeris as sky } from '../../src/systems/astrology/ephemeris.ts';

const minute = 60_000, hour = minute * 60, day = hour * 24;
const first = Date.UTC(1900, 0, 1) - day, last = Date.UTC(2101, 0, 1) + day;
const delta = (a, b) => ((b - a + 540) % 360) - 180;

function reference(body) {
  const node = body === 'true_node';
  const span = node ? hour : day;
  const position = t => sky.longitude(body, 2440587.5 + t / day);
  const roots = [];
  let previous = 0;
  const visit = (from, a, b) => {
    const moving = Math.sign(delta(a, b));
    if (moving && previous && moving !== previous) roots.push({ at: from, direction: moving > 0 ? 'direct' : 'retrograde' });
    if (moving) previous = moving;
  };
  let anchor = position(first);
  for (let t = first; t < last; t += span) {
    const value = position(t + span);
    // 极慢的小时弧再分为 5 分钟，避免两次反向抵消。此判据独立于生产端的速度零点。
    if (node && Math.abs(delta(anchor, value)) < 1.2e-5) {
      for (let i = 0; i < 12; i++) {
        const at = t + i * 5 * minute;
        const right = i === 11 ? value : position(at + 5 * minute);
        visit(at, anchor, right);
        anchor = right;
      }
    } else visit(t, anchor, value);
    anchor = value;
  }
  // 极小振幅时原始位置亦会受双重差分噪声影响。独立复核所有相隔不足两小时的组，
  // 用每两分钟一点、每点前后五分钟线性拟合的斜率，排除单样点的来回毛刺。
  if (node) {
    const trend = t => {
      let sum = 0;
      for (let i = 1; i <= 30; i++) sum += i * delta(position(t - i * 10000), position(t + i * 10000));
      return Math.sign(sum);
    };
    for (let i = roots.length - 1; i > 0; i--) {
      let from = i;
      while (from > 0 && roots[from].at - roots[from - 1].at < 2 * hour) from--;
      if (i === from) continue;
      const begin = roots[from].at - hour, end = roots[i].at + hour;
      const neighbors = roots.splice(from, i - from + 1);
      const mark = roots.length;
      previous = trend(begin);
      for (let t = begin + 2 * minute; t < end; t += 2 * minute) {
        const sign = trend(t);
        if (sign !== previous) roots.push({ at: t - minute, direction: sign > 0 ? 'direct' : 'retrograde' });
        previous = sign;
      }
      const checked = roots.splice(mark);
      assert.ok(checked.length <= neighbors.length + 2);
      roots.splice(from, 0, ...checked);
      i = from;
    }
  }
  return roots;
}

for (const body of ['true_node', 'mercury', 'venus', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune', 'pluto']) {
  const independent = reference(body);
  const indexed = westernStations(body, first, last - 1);
  assert.equal(indexed.length, independent.length, body);
  let maxOffset = 0;
  for (const [i, expected] of independent.entries()) {
    assert.equal(indexed[i].direction, expected.direction, body + ' ' + new Date(expected.at).toISOString());
    maxOffset = Math.max(maxOffset, Math.abs(indexed[i].at - expected.at));
  }
  // 只检查每个转向有无对应解，位置位移网格不能确定停驻秒。
  assert.ok(maxOffset < (body === 'true_node' ? hour : day), body);
  console.log(body, indexed.length, 'matched, max grid offset (min)', (maxOffset / minute).toFixed(3));
}
