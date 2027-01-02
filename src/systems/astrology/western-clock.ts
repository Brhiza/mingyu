import { deltaT, jdTT, J2000 } from 'caelus';
import { firstHistoricalMjd, forecastEndMjd, forecastEndSeconds, tabulatedDeltaT } from '../astronomy/earth-rotation';
import { postForecastDeltaTSeconds } from '../astronomy/delta-t';
import observations from '../astronomy/time-observations.json';
import { fnv1a32 } from '../shared/hash';

const mjdEpoch = 2400000.5;
const first = mjdEpoch + firstHistoricalMjd;
const anchor = mjdEpoch + forecastEndMjd;
const initialOffset = tabulatedDeltaT(firstHistoricalMjd) - deltaT(first);
const transition = 365 / 2;
export const westernClockModel = 'ut1-tt/v2/' + fnv1a32(JSON.stringify(observations));

// Caelus 接收 UT1（民用输入以 UTC 近似）。TT 仅用于星历和章动，地球自转角仍按 UT1。
// 表内使用连续的 TT−UT1，不将闰秒阶跃当作行星运动。资料首锚之前半个年段
// 只渐变模型偏置，末锚之后与 time-scales.ts 共用同一现代长期二次外推。外部引擎不应用本项目的时标。
export function westernDeltaT(jdUt: number) {
  if (jdUt > anchor) return postForecastDeltaTSeconds(jdUt, anchor, forecastEndSeconds);
  if (jdUt >= first) return tabulatedDeltaT(jdUt - mjdEpoch);
  if (jdUt <= first - transition) return deltaT(jdUt);
  const u = 1 - (first - jdUt) / transition;
  return deltaT(jdUt) + u*u*(3-2*u)*initialOffset;
}

if (jdTT(J2000, { deltaTSeconds: () => 0 }) !== J2000) {
  throw new Error('缺少 Caelus 时标补丁。请在项目目录运行 pnpm install --frozen-lockfile 后重试。');
}

export { forecastClockNote } from '../astronomy/clock-coverage';
