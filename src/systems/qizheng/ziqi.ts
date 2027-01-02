import { DAY_MS, julianDayToTimestamp } from '../shared/julian-day';
import { normalizeDegrees } from '../astronomy/circle-math';

// 《七政算内篇·四余星》以至元辛巳岁前冬至为元，至后策 1256.5224 日、周积 10227.1792 日。
// 1280 年冬至为北京地方时 JD 2188925.56（Mihn et al. 2014, Table 2）；换算至世界时。
const epoch = julianDayToTimestamp(2_188_925.56 - (116 + 25 / 60) / 360);
const daysAtEpoch = 1256.5224;
const cycleDays = 10227.1792;

// 四余通轨从箕宿初度起算。《授时历》冬至在赤道箕宿十古度，周天 365.2575 古度。
// 将赤经差按历元黄赤交角投影到黄道，再从冬至点 270° 回推紫炁的计度零点。
const radians = Math.PI / 180;
const rightAscensionOffset = 10 * (360 / 365.2575) * radians;
const epochObliquity = 23.533 * radians;
const originLongitude = 270 - Math.atan(Math.tan(rightAscensionOffset) * Math.cos(epochObliquity)) / radians;

// 经核对：维持此回归连续口径在 1833-02-19（道光十三年正月初一《时宪书》）得 204.17°（角宿 2°39'，
// 较文献 2°38' 仅差 0.02°），在 2024-01-01 得 138.03°（与 Moira 1975 历元 10227.1792 日模型 137.94° 差 0.09°）；
// 若强加 1280→目标年岁差则会分别偏离《时宪书》7.7° 与 Moira 10.4°，故保留无岁差连续公式并标注为传统均速模型。
export function ziqiLongitude(timestamp: number): number {
  const elapsedDays = (timestamp - epoch) / DAY_MS + daysAtEpoch;
  return normalizeDegrees(originLongitude + (elapsedDays % cycleDays) * (360 / cycleDays));
}
