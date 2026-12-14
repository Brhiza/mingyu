import { ascendantLongitude } from './positions';
import { normalizeLongitude, zodiacSignIndex } from '../astronomy/circle-math';

// 本命与夏令时备选盘共用同一立命法。只改变钟表口径时，日躔和 ASC 仍取原瞬时。
export function resolveMingGong(
  timestamp: number, location: { latitude: number; longitude: number },
  sunLongitude: number, branchIndex: number, useAscendant: boolean,
) {
  const longitude = useAscendant ? ascendantLongitude(timestamp, location.latitude, location.longitude) : sunLongitude;
  const normalized = normalizeLongitude(longitude);
  const sign = zodiacSignIndex(normalized);
  const mingGong = useAscendant ? sign : (sign - 3 + branchIndex + 12) % 12;
  const mingDuDegreeInSign = useAscendant ? normalized % 30 : sunLongitude % 30;
  const mingDuLongitude = useAscendant ? normalized : (mingGong * 30 + mingDuDegreeInSign) % 360;
  return { mingGong, mingDuDegreeInSign, mingDuLongitude };
}

export { hourBranchIndex as qizhengBranchIndex } from '../shared/shichen';
