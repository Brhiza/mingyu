// Near a half-second, cancellation in a single short-span difference can
// decide page ownership. Recheck with a separate 8th-order stencil averaged
// over phase offsets, and symmetric secants to suppress endpoint roundoff.
export function resolveStationRounding(at: number, longitude: (jd: number) => number) {
  const half = Math.floor(at / 1000)*1000 + 500;
  if (Math.abs(half - at) > 5) return at;
  const h = 3.5/24;
  const rate = (offset: number) => {
    const jd = (half + offset)/86400000 + 2440587.5;
    const d = (n: number) => {
      const delta = longitude(jd+n*h)-longitude(jd-n*h);
      return delta>180 ? delta-360 : delta< -180 ? delta+360 : delta;
    };
    return 672*d(1)-168*d(2)+32*d(3)-3*d(4);
  };
  const estimate = (dt: number) => {
    const a = rate(-dt), b = rate(dt);
    return a*b<0 ? -dt*(a+b)/(b-a) : NaN;
  };
  let sum=0;
  for (let i=1; i<=128; i++) {
    // Irrational spacing de-correlates the probes from whole-second JD roundoff.
    const dt = i*1000*Math.SQRT2;
    sum += (4*estimate(dt) - estimate(2*dt))/3;
  }
  return Number.isFinite(sum) ? half + sum/128 : at;
}
