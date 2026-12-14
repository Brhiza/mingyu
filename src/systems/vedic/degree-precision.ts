import { formatZodiacDegree } from '../astronomy/circle-math';
import { locateKpSubLord, type KpPointInfo } from './kp';
import { SHODASHAVARGA_DIVISIONS, vargaSignIndex } from './vargas';

type Degree = { signDeg: number; signIndex: number; lon: number; kp?: KpPointInfo };

/** 只给靠近分界的星体补位数，显示度数可回查同一宿足、各分盘 和指定的 KP 层级。 */
export function vedicDegree(point: Degree, digits: number, kp?: KpPointInfo): string {
  const lon = point.lon;
  for (let n = digits; n <= 8; n++) {
    const text = formatZodiacDegree(point.signDeg, n);
    const rounded = point.signIndex * 30 + Number(text);
    if (SHODASHAVARGA_DIVISIONS.some(n => vargaSignIndex(lon, n) !== vargaSignIndex(rounded, n))) continue;
    if (kp) {
      const displayed = locateKpSubLord(rounded);
      if (displayed.kpNumber !== kp.kpNumber || displayed.subSubLord !== kp.subSubLord) continue;
    }
    return text;
  }
  return String(point.signDeg);
}
