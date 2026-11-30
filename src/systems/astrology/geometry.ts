import { DEG, angles, housesWholeSign, type Engine } from 'caelus';

const norm = (value: number) => ((value % 360) + 360) % 360;

function cuspDirection(cusps: readonly number[]) {
  let span = 0;
  for (let i = 0; i < cusps.length; i++) {
    const arc = norm(cusps[(i + 1) % cusps.length] - cusps[i] + 180) - 180;
    if (Math.abs(arc) < 1e-9 || (span !== 0 && Math.sign(arc) !== Math.sign(span))) return 0;
    span += arc;
  }
  return Math.abs(Math.abs(span) - 360) < 1e-8 ? Math.sign(span) : 0;
}

/** House cusps are left-closed; snap numerical noise at an exact cusp. */
export function houseAt(longitude: number, cusps: readonly number[]) {
  if (cusps.length !== 12 || !Number.isFinite(longitude) || !cusps.every(Number.isFinite)) throw new Error('宫位计算需要有效的十二宫头与黄经。');
  const boundary = cusps.findIndex((cusp) => Math.abs(norm(longitude - cusp + 180) - 180) < 1e-9);
  if (boundary >= 0) return boundary + 1;
  const direction = cuspDirection(cusps) || 1;
  const index = cusps.findIndex((cusp, i) => norm(direction * (longitude - cusp)) < norm(direction * (cusps[(i + 1) % 12] - cusp)));
  if (index < 0) throw new Error('无法确定星体所在宫位。');
  return index + 1;
}

/** Near the polar circle, bracket the Placidus semi-arc equation in right ascension. */
function placidusCusps(asc: number, mc: number, armc: number, latitude: number, eps: number) {
  const cusp = (offset: number, fraction: number) => {
    const base = armc + offset * DEG;
    let lo = base - fraction * Math.PI / 2, hi = base + fraction * Math.PI / 2;
    for (let i = 0; i < 50; i++) {
      const ra = (lo + hi) / 2;
      const ascensionalDifference = Math.asin(Math.tan(latitude) * Math.tan(eps) * Math.sin(ra));
      if (ra - base - fraction * ascensionalDifference < 0) lo = ra;
      else hi = ra;
    }
    const ra = (lo + hi) / 2;
    return norm(Math.atan2(Math.sin(ra), Math.cos(ra) * Math.cos(eps)) / DEG);
  };
  const h2 = cusp(120, 2 / 3), h3 = cusp(150, 1 / 3), h11 = cusp(30, 1 / 3), h12 = cusp(60, 2 / 3);
  return [asc, h2, h3, norm(mc + 180), norm(h11 + 180), norm(h12 + 180),
    norm(asc + 180), norm(h2 + 180), norm(h3 + 180), mc, h11, h12];
}

export function westernChartAt(engine: Engine, jd: number, latitude: number, longitude: number, options: NonNullable<Parameters<Engine['chartAt']>[3]>) {
  const chart = engine.chartAt(jd, latitude, longitude, options);
  let revised = false;
  let fallbackReason: string | undefined;
  if (chart.houseSystemRequested === 'placidus' && chart.houseSystem === 'whole_sign') {
    const [, , armc, eps] = angles(engine.data, jd, latitude, longitude);
    if (Math.abs(latitude) < 90 - eps / DEG) {
      chart.cusps = placidusCusps(chart.angles.asc, chart.angles.mc, armc, latitude * DEG, eps);
      chart.houseSystem = 'placidus';
      revised = true;
    }
  } else if (chart.houseSystem === 'polich_page' && !cuspDirection(chart.cusps)) {
    chart.cusps = housesWholeSign(chart.angles.asc * DEG).map((value) => value / DEG);
    chart.houseSystem = 'whole_sign';
    fallbackReason = '波利希-佩奇宫制在该时刻与纬度产生混序宫头，已改用整宫制。';
    revised = true;
  }
  if (revised || cuspDirection(chart.cusps) === -1) {
    for (const point of Object.values(chart.bodies)) if (point) point.house = houseAt(point.lon, chart.cusps);
  }
  return { ...chart, fallbackReason };
}
