// node --import tsx scripts/offline-generators/audit-western-node.mjs
// 独立的全历元定距差分，核对月轨校准后搜索用的经验界与停驻遗漏风险。
import assert from 'node:assert/strict';
import { embeddedEphemeris as engine } from '../../src/systems/astrology/ephemeris.ts';
import { signedDegreesDifference as signed } from '../../src/systems/astronomy/circle-math.ts';
import { maxAcceleration, nodeJerk } from '../../src/systems/astrolabe/station-search.ts';
import { stationStart, stationEnd } from '../../src/systems/astrolabe/station-format.ts';
import { DAY_MS, timestampToJulianDay } from '../../src/systems/shared/julian-day.ts';

const step = 1 / 8;
let jerk = 0, lunar = 0, node = 0, last, count = 0;
for (let t = stationStart; t <= stationEnd; t += DAY_MS * step) {
  const jd = timestampToJulianDay(t);
  const lon = engine.longitude('true_node', jd);
  const moon = engine.longitude('moon', jd);
  const speed = last ? signed(lon, last.lon) / step : undefined;
  const motion = last ? signed(moon, last.moon) / step : undefined;
  const acc = last?.speed === undefined ? undefined : (speed - last.speed) / step;
  if (last?.acc !== undefined) jerk = Math.max(jerk, Math.abs(acc - last.acc) / step);
  if (acc !== undefined) {
    node = Math.max(node, Math.abs(acc));
    lunar = Math.max(lunar, Math.abs(motion - last.motion) / step);
  }
  last = { lon, moon, speed, motion, acc };
  count++;
}
console.log({ count, jerk, node, lunar });
assert.ok(jerk < nodeJerk && node < maxAcceleration.true_node && lunar < maxAcceleration.moon);
