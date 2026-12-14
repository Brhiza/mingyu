import { DAY_MS } from '../shared/julian-day';
import { fnv1a32 } from '../shared/hash';
import harmonics from '../astrology/lunar-harmonics.json';
import plane from '../astrology/lunar-plane.json';
import { solarDeflectionModel } from '../astrology/solar-deflection';
import { stationVelocityModel } from '../astrology/planet-motion';

import { westernClockModel } from '../astrology/western-clock';

const clock = `caelus-0.24.1/${westernClockModel}`;
const lunarModel = `de440s-${fnv1a32(JSON.stringify(harmonics))}`;

// UTC 六小时格，两端额外覆盖半开窗计算所需的差分与分页探针。
export const stationStep = DAY_MS / 4;
export const stationStart = Date.UTC(1900, 0, 1) - DAY_MS;
export const stationEnd = Date.UTC(2101, 0, 1) + DAY_MS;
export const stationModel = `${clock}/${lunarModel}/${plane.version}/${solarDeflectionModel}/geocentric-tropical/utc-central-60s/${stationVelocityModel}/node-analytic-arc-15min/v6`;
// 六小时二分至 1 ms 后取中点，最多 26 层。保存求根路径而不是舍入后的时间戳。
export const pathSize = 2 ** 26;
export const stationBytes = 5;
export function restoreStation(cell: number, path: number) {
  let lo = stationStart + cell * stationStep;
  if (!path) return lo;
  let hi = lo + stationStep;
  for (let bit = pathSize >>> 1; bit; bit >>>= 1) {
    const mid = lo + (hi - lo) / 2;
    if (path === bit) return mid;
    if (path > bit) {
      lo = mid;
      path -= bit;
    } else hi = mid;
  }
  throw new Error('停驻索引二分位置无效。');
}

// 食甚取 Caelus 的地心全球几何，原始 tMax 是 UT 儒略日；仅供周期事件，不含接触或地方可见性。
export const eclipseModel = `${clock}/${lunarModel}/global-maximum/jd-ut/v2`;
export const eclipseKinds = ['solar_partial', 'solar_total', 'solar_annular', 'solar_hybrid',
  'lunar_penumbral', 'lunar_partial', 'lunar_total'] as const;
export const eclipseBytes = 9;

// 地心视黄经朔弦望相差 90°。1900–2100 每个可表示的 UTC 儒略日在 2^-31 日格上。
// 以等间隔作整数压缩的原点，实际交界值只由星历求根给出。
export const phaseModel = `${clock}/${lunarModel}/geocentric-tropical/quarter/jd-ut-first-positive/v2`;
export const phaseTicks = 2 ** 31;
export const phaseSpacing = Math.round(29.53058886 / 4 * phaseTicks);

// 地心行星黄经差跨过指定角的 UTC 夹根，左右各留 12ms 以上至半秒门槛。
export const angleModel = `${clock}/${solarDeflectionModel}/geocentric-tropical/degree-bracket/utc/v1`;
export const angleOffsets = [0, 60, 90, 120, 180, -120, -90, -60];
export const angleSpan = 2 ** 29 - 1;
export const angleMargin = 488;
