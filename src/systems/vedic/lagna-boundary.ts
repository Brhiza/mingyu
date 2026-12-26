import { DEG, angles, ayanamsa, jdTT, mod, nutation } from 'caelus';
import { timestampToJulianDay } from '../astronomy/ephemeris';
import { canonicalMeridian, zodiacSignIndex } from '../astronomy/circle-math';
import { embeddedEphemeris } from '../astrology/ephemeris';
import { type AyanamsaSchool } from './constants';
import { isVedicEphemerisYear } from './ephemeris-range';

/** 核对出生前后半日内紧挨上升换座、且已在另一座的可输入整秒。
 * 在黄道与地平的交点处求解，避开高纬上升经度折返及跨 0° 的角度差。 */
export function nearestLagnaChange(
  timestamp: number, latitude: number, longitude: number, school: AyanamsaSchool,
  natalSign: number,
) {
  const { data } = embeddedEphemeris;
  const phi = latitude * DEG, cosPhi = Math.cos(phi), sinPhi = Math.sin(phi);
  const at = (seconds: number) => {
    const jd = timestampToJulianDay(timestamp + seconds * 1000);
    const [asc, , ramc, eps] = angles(data, jd, latitude, canonicalMeridian(longitude));
    const tt = jdTT(jd, data);
    // 与 Caelus chartAt 的恒星黄道同一时刻、同一岁差和章动。
    const shift = mod(nutation(data, tt)[0] / DEG + ayanamsa(tt, school), 360);
    const lambda = (natalSign * 30 + shift) * DEG;
    const x = cosPhi * Math.cos(ramc);
    const y = cosPhi * Math.sin(ramc) * Math.cos(eps) + sinPhi * Math.sin(eps);
    return {
      seconds,
      limits: [
        x * Math.cos(lambda) + y * Math.sin(lambda),
        x * Math.cos(lambda + Math.PI / 6) + y * Math.sin(lambda + Math.PI / 6),
        // 黄道地平交线的东向分量过零时，极圈内可能切换到对跖点。
        cosPhi * Math.cos(eps) + sinPhi * Math.sin(eps) * Math.sin(ramc),
      ],
      sign: Math.hypot(x, y) < 1e-12 ? -1 : zodiacSignIndex(mod(asc / DEG - shift, 360)),
    };
  };
  type Probe = ReturnType<typeof at>;
  const origin = at(0);
  if (origin.sign !== natalSign) return undefined;
  const hits: Array<{ delta: number; nextSign: number; axisFlip: boolean }> = [];
  const visit = (a: Probe, b: Probe) => {
    const span = b.seconds - a.seconds;
    if (span === 1) {
      const [inside, outside] = b.seconds > 0 ? [a, b] : [b, a];
      if (inside.sign === natalSign && outside.sign >= 0 && outside.sign !== natalSign) {
        hits.push({ delta: outside.seconds, nextSign: outside.sign,
          axisFlip: Math.sign(inside.limits[2]) !== Math.sign(outside.limits[2]) });
      }
      return;
    }
    // 正弦高度以恒星日转动为主，二阶项约 (2π×1.003)^2 cosφ/日²。
    // 保守放大并留出黄赤交角、岁差和章动变化量，弦误差内同号也继续折半。
    const tolerance = 52 * (span / 86400) ** 2 / 8 + 1e-12;
    if (a.sign === b.sign && a.limits.every((v, i) => Math.sign(v) === Math.sign(b.limits[i])
      && Math.min(Math.abs(v), Math.abs(b.limits[i])) > tolerance)) return;
    const mid = at(a.seconds + Math.floor(span / 2));
    visit(a, mid);
    visit(mid, b);
  };
  visit(at(-43200), origin);
  visit(origin, at(43200));
  const hit = hits.sort((a, b) => Math.abs(a.delta) - Math.abs(b.delta))[0];
  if (!hit) return undefined;
  const time = timestamp + hit.delta * 1000;
  if (isVedicEphemerisYear(new Date(time).getUTCFullYear())) return { time, ...hit };
  return undefined;
}
