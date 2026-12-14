import { ChebSeries, J2000, LIGHT_TIME_AU, mod, precessEcliptic } from 'caelus';
import series from './data/chiron-series.json';
import { kmPerAu, moonMassFraction, type lunarStateAt } from './lunar-state';
import { solarDeflectedRay, type SolarFrame } from './solar-deflection';

type Vec = [number, number, number];
type Observer = { earth: Vec; beta: Vec; sunToEarth: Vec };
export const minorFrame = series.chiron.frame;
export const chironSeries = new ChebSeries(series.chiron);
const emb = new ChebSeries(series.emb);
const moonScale = moonMassFraction / kmPerAu;

function toJ2000([x,y,z]: Vec, tt: number): Vec {
  const [l,b] = precessEcliptic(Math.atan2(y,x),Math.atan2(z,Math.hypot(x,y)),tt,J2000);
  const r = Math.hypot(x,y,z);
  return [r*Math.cos(b)*Math.cos(l),r*Math.cos(b)*Math.sin(l),r*Math.sin(b)];
}

/** DE440s 地月质心扣除同一历元的地月向量，结果为太阳系质心系地球位置及速度。
 * 月球速度已去平黄道转动，两向量应用相同的转动矩阵。
 * 太阳相对方位只用于偏折和遮掩，沿用盘内的太阳模型。 */
export function minorObserver(tt: number, moon: ReturnType<typeof lunarStateAt>, earthHelio: Vec): Observer {
  const [position,velocity] = emb.xyzVel(tt);
  const subtract = (base: Vec, lunar: Vec, scale: number): Vec => {
    const v = toJ2000(lunar,tt);
    return [(base[0]-moonScale*v[0])*scale,(base[1]-moonScale*v[1])*scale,(base[2]-moonScale*v[2])*scale];
  };
  return { earth: subtract(position,moon.xyz,1), beta: subtract(velocity,moon.velocity,LIGHT_TIME_AU),
    sunToEarth: toJ2000(earthHelio,tt) };
}

/** 发射时刻迭代、太阳有限距离偏折、洛伦兹光行差与日期真黄道。
 * 光行差只需方向，因此省略整体正比例因子 1/(1+p·β)。 */
export function minorApparent(body: string, object: ChebSeries, tt: number,
  {earth,beta,sunToEarth}: Observer, nutation: number, frame: SolarFrame): Vec {
  let distance = 0;
  const ray: Vec = [0,0,0];
  for (let i=0; i<4; i++) {
    const emission = tt-distance*LIGHT_TIME_AU;
    const p = object.xyz(emission);
    for (let j=0; j<3; j++) ray[j] = p[j]-earth[j];
    distance = Math.hypot(...ray);
    if (tt-distance*LIGHT_TIME_AU === emission) break;
  }
  const p = solarDeflectedRay(ray,sunToEarth,undefined,false,frame,body);
  const invGamma = Math.sqrt(1-beta[0]**2-beta[1]**2-beta[2]**2);
  const factor = distance+(p[0]*beta[0]+p[1]*beta[1]+p[2]*beta[2])/(1+invGamma);
  const x = invGamma*p[0]+factor*beta[0], y = invGamma*p[1]+factor*beta[1], z = invGamma*p[2]+factor*beta[2];
  const [lon,lat] = precessEcliptic(Math.atan2(y,x),Math.atan2(z,Math.hypot(x,y)),J2000,tt);
  return [mod(lon+nutation,2*Math.PI),lat,distance];
}
