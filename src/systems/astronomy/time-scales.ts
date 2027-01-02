import { dailyEndMjd, firstHistoricalMjd, forecastEndMjd, forecastEndSeconds, mjdDate, tabulatedDeltaT, predictedErrorReference } from './earth-rotation';
import observations from './time-observations.json';
import { inputError } from '../../core/domain-error-base';
import { createUtcTimestamp } from '../shared/fixed-offset-time';
import { DAY_MS, timestampToJulianDay } from '../shared/julian-day';
import { estimateDeltaTSeconds, postForecastDeltaTSeconds } from './delta-t';

const { startMjd, lastObservedMjd, throughMjd, tai } = observations;
const MJD_EPOCH = 2400000.5;
const HISTORICAL_TRANSITION_DAYS = 365 / 2;
const FIRST_HISTORICAL_OFFSET = tabulatedDeltaT(firstHistoricalMjd) - estimateDeltaTSeconds(1899);
const FORECAST_END_JD_UT = MJD_EPOCH + forecastEndMjd;
const rounded = (value: number) => Number(value.toFixed(7));

function decimalYear(timestamp: number) {
  const year = new Date(timestamp).getUTCFullYear();
  const start = createUtcTimestamp(year, 0, 1);
  return year + (timestamp - start) / (createUtcTimestamp(year + 1, 0, 1) - start);
}

// UTC frequency offsets before 1972, then whole leap seconds. Future TAI-UTC
// must not be extrapolated beyond the IERS announcement in the data import.
function taiMinusUtc(mjd: number) {
  if (mjd > throughMjd) return null;
  const segment = tai.findLast(([start]) => mjd >= start);
  if (!segment) return null;
  const [, offset, reference, rate] = segment;
  return rounded(offset + (mjd - reference) * rate);
}

function deltaT(timestamp: number, mjd: number) {
  if (mjd >= startMjd && mjd <= forecastEndMjd) {
    const seconds = tabulatedDeltaT(mjd);
    if (mjd <= lastObservedMjd) return { seconds, source: 'iers-daily', basis: '按 IERS 地球自转逐日资料插值，闰秒按公告计入。' };
    const daily = mjd <= dailyEndMjd;
    const product = daily ? 'IERS 逐日预报' : '美国海军天文台长期预报';
    return { seconds, source: daily ? 'iers-predicted' : 'usno-predicted',
      basis: `按${product}插值（至${mjdDate(daily ? dailyEndMjd : forecastEndMjd)}），预报锚点误差参考 ${predictedErrorReference(mjd)} 秒，非实际误差上限。` };
  }
  if (mjd < startMjd) {
    if (mjd < firstHistoricalMjd) {
      const raw = estimateDeltaTSeconds(decimalYear(timestamp));
      const daysBefore = firstHistoricalMjd - mjd;
      const seconds = daysBefore >= HISTORICAL_TRANSITION_DAYS
        ? raw
        : (() => {
            const u = 1 - daysBefore / HISTORICAL_TRANSITION_DAYS;
            return raw + u * u * (3 - 2 * u) * FIRST_HISTORICAL_OFFSET;
          })();
      return { seconds, source: 'polynomial',
        basis: '早于美国海军天文台 1899 年历史半年表起点，采用 Espenak–Meeus 历史分段多项式估算 ΔT（接缝前半年平滑衔接），早期地球自转存在显著不确定性。' };
    }
    const seconds = tabulatedDeltaT(mjd);
    return { seconds, source: 'usno-historical', basis: '按美国海军天文台历史半年表插值，早期授时与地球自转资料有不确定性。' };
  }
  return {
    seconds: postForecastDeltaTSeconds(MJD_EPOCH + mjd, FORECAST_END_JD_UT, forecastEndSeconds),
    source: 'polynomial',
    basis: `已超出美国海军天文台 ${mjdDate(forecastEndMjd)} 长期预报范围。采用与星历时标统一的现代长期二次外推（69.2 − 0.04·Δy + 32·(Δy/100)²，Δy = 年 − 2025）并锚定末次预报值连续外推。`,
  };
}

export function calculateTimeScales(timestamp: number) {
  if (!Number.isFinite(timestamp) || !Number.isFinite(new Date(timestamp).getTime())) throw inputError('时间尺度需要有效时刻。', 'time');
  const julianDayUtc = timestampToJulianDay(timestamp);
  const mjd = timestamp / DAY_MS + 40587;
  const taiMinusUtcSeconds = taiMinusUtc(mjd);
  const ttMinusUtcSeconds = taiMinusUtcSeconds === null ? null : rounded(taiMinusUtcSeconds + 32.184);
  const { seconds, source, basis } = deltaT(timestamp, mjd);
  const deltaTSeconds = rounded(seconds);
  const estimatedDut1Seconds = ttMinusUtcSeconds === null ? null : rounded(ttMinusUtcSeconds - deltaTSeconds);
  const deltaTDisplayDigits = source === 'iers-daily' ? 4 : source === 'usno-historical' || source === 'iers-predicted' ? 3 : 2;
  const timeBasis = basis + (estimatedDut1Seconds === null ? '该日没有可用的原子时与 UTC 对照，以 UTC 近似 UT1。' : '');
  return {
    source, timeBasis, deltaTDisplayDigits, julianDayUtc, taiMinusUtcSeconds, ttMinusUtcSeconds, deltaTSeconds, estimatedDut1Seconds,
    approximateJulianDayUt1: julianDayUtc + (estimatedDut1Seconds ?? 0) / 86400,
    approximateJulianDayTt: julianDayUtc + (ttMinusUtcSeconds ?? deltaTSeconds) / 86400,
  };
}
