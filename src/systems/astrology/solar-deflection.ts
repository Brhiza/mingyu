type Vector = [number, number, number];
export type SolarDiskHit = 'foreground' | 'occulted';
export type SolarFrame = { disk?: Map<string, SolarDiskHit> };

// IAU 2015 B3 nominal radius / IAU 2012 au. SRS = 2GM☉/c² in au (ERFA).
export const nominalSunRadius = 695700 / 149597870.7;
const schwarzschildRadius = 1.97412574336e-8;
export const solarDeflectionModel = 'sun-monopole-finite-c2-v1';

// DE440s 和 DE421 全历元近太阳逐小时复核，外行星视黄经最大二阶差分约 0.040°/日²。
// 仅在远离太阳的短弧使用原慢星包络。太阳与木星以远行星相对日速保守取 2°。
export const nearSunAcceleration = 0.08;
export function solarArcAcceleration(body: string, base: number, days: number, separation: () => number) {
  if (!['jupiter','saturn','uranus','neptune','pluto'].includes(body)) return base;
  return Math.abs(separation()) > 2 + 2 * days ? base : Math.max(base, nearSunAcceleration);
}

/**
 * 地心光束的太阳单极引力偏折，方向采用 Klioner (2003) 式 70 / ERFA eraLd。
 * 坐标均为同一黄道系的 AU。ray 已含光行差时传入该光束使用的地球位置，
 * 先还原天体相对于观测时地球的方向，仅把引力增量加回原矢量。
 * 恒星无距离时取远源极限。这里不修改光程或引入第二次周年光行差。
 */
export function solarDeflectedRay(
  ray: Vector, earth: Vector, rayOrigin = earth, distant = false, frame?: SolarFrame, body?: string,
): Vector {
  const [ex, ey, ez] = earth;
  const r = Math.sqrt(ex*ex + ey*ey + ez*ez);
  const sx = ex/r, sy = ey/r, sz = ez/r;
  const x = ray[0] + (rayOrigin[0] - ex);
  const y = ray[1] + (rayOrigin[1] - ey);
  const z = ray[2] + (rayOrigin[2] - ez);
  const d = Math.sqrt(x*x + y*y + z*z);
  if (!(d > 0 && r > nominalSunRadius)) return ray;
  const px = x/d, py = y/d, pz = z/d;
  const c = sx*px + sy*py + sz*pz;
  const s2 = Math.max(0, 1 - c*c);
  // q 为太阳到目标的单位矢量。将 p×(e×q)/(1+e·q) 化为
  // (e−c p)/(sqrt(a²+sin²θ)+a)，a<0 时有理化分母以免掠日消差。
  const a = distant ? c : c + r/d;
  const h = distant ? 1 : Math.sqrt(a*a + s2);
  const limb = (nominalSunRadius / r) ** 2;
  if (frame && body && s2 < limb && c < 0) {
    (frame.disk ??= new Map()).set(body, !distant && d < -c * r ? 'foreground' : 'occulted');
  }
  let k: number;
  if (a >= 0) {
    // 含内合、凌日等前景。光程不到太阳，不得当作背景星套用日面限制。
    if (!h) return ray;
    k = 1 / (h + a);
  } else {
    const u = s2 / limb;
    // 日面内无可见光位置，仅为连续排盘延拓。令径向权重 1−(1−u)^3，
    // 在边缘与外部解的值及一、二阶导数接续，在中心偏折为零。
    k = (h - a) * (u < 1 ? (3 - 3*u + u*u) / limb : 1 / s2);
  }
  const scale = d * schwarzschildRadius / r * k;
  return [ray[0] + scale*(sx-c*px), ray[1] + scale*(sy-c*py), ray[2] + scale*(sz-c*pz)];
}
