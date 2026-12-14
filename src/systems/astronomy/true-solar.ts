import { Astronomy } from './engine';
import { inputError } from '../../core/domain-error-base';
import { trueSolarBeijingTimestamp } from '../shared/resolved-instant';

/** 真实 UTC 瞬时及经度换算为北京时间口径的真太阳时钟表。 */
export function trueSolarTime(date: Date, longitude: number) {
  if (!(date instanceof Date) || !Number.isFinite(date.getTime())) throw inputError('起局时间无效。', 'time');
  if (!Number.isFinite(longitude) || longitude < -180 || longitude > 180) throw inputError('经度必须在 -180 至 180 度之间。', 'longitude');
  const time = Astronomy.MakeTime(date);
  const geocentric = Astronomy.GeoVector(Astronomy.Body.Sun, time, true);
  const equator = Astronomy.EquatorFromVector(Astronomy.RotateVector(Astronomy.Rotation_EQJ_EQD(time), geocentric));
  const utcMinutes =
    date.getUTCHours() * 60 +
    date.getUTCMinutes() +
    date.getUTCSeconds() / 60 +
    date.getUTCMilliseconds() / 60_000;
  const difference = (Astronomy.SiderealTime(time) - equator.ra) * 60 + 720 - utcMinutes;
  const equationOfTimeMinutes = ((((difference + 720) % 1440) + 1440) % 1440) - 720;
  const longitudeCorrectionMinutes = (longitude - 120) * 4;
  const totalCorrectionMinutes = equationOfTimeMinutes + longitudeCorrectionMinutes;
  const effectiveTimestamp = trueSolarBeijingTimestamp(date.getTime(), longitude, equationOfTimeMinutes);
  return { longitude, longitudeCorrectionMinutes, equationOfTimeMinutes, totalCorrectionMinutes, effectiveTimestamp };
}
