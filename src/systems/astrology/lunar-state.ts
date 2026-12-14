import { DEG, J2000, LIGHT_TIME_AU, precessEcliptic } from 'caelus';
import { embeddedData } from 'caelus/data-embedded';
import harmonics from './lunar-harmonics.json';

// 基准为 Caelus 的 Meeus 47 几何月球，另叠加 DE440s 同 TT、同平黄道下的全域谐波。
// 规则与重建见 scripts/offline-generators/generate-western-moon.py。仅内置星历使用。
type Vec = [number, number, number];
const century = 36525;
export const kmPerAu = 149597870.7;
// JPL DE440 gravitational parameters (km³/s²).
const moonGm = 4902.800118;
const combinedGm = 398600.435507 + moonGm;
export const earthMoonGm = combinedGm * 86400 ** 2; // km³/TT-day²
export const moonMassFraction = moonGm / combinedGm;
const waves = Float64Array.from(harmonics.flat());
const lr = Float64Array.from(embeddedData.moonMeeus.ta.flat());
const b = Float64Array.from(embeddedData.moonMeeus.tb.flat());
const microDegree = DEG / 1e6;
const rate = DEG / century;
// 每个谐波只做一次象限内小角展开。余角绝对值至多 π/256，截到
// cos 六次、sin 七次时，泰勒余项分别低于 1.3e-20 与 1.8e-23。
const phaseStep = Math.PI / 128;
const cosine = Float64Array.from({length:256}, (_,i)=>Math.cos(i*phaseStep));
const sine = Float64Array.from({length:256}, (_,i)=>Math.sin(i*phaseStep));

function sineSecond(phase: number, speed: number, acceleration = 0) {
  return acceleration*Math.cos(phase)-speed*speed*Math.sin(phase);
}

// 平黄道坐标轴的转动会混入逐日导数。用相同的岁差模型求转动率，
// 并在相邻儒略年之间插值；不在年界更改实际参考系。
const rates = new Map<number, Vec>();
function frameRate(year: number): Vec {
  let cached = rates.get(year);
  if (cached) return cached;
  const t = J2000 + year * 365.25;
  const [x0, y0] = precessEcliptic(0, 0, t, t - 1);
  const [x1, y1] = precessEcliptic(0, 0, t, t + 1);
  const [, z0] = precessEcliptic(Math.PI / 2, 0, t, t - 1);
  const [, z1] = precessEcliptic(Math.PI / 2, 0, t, t + 1);
  cached = [(z1-z0)/2, (y0-y1)/2, Math.atan2(Math.sin(x1-x0),Math.cos(x1-x0))/2];
  if (rates.size >= 320) rates.clear();
  rates.set(year, cached);
  return cached;
}

export function lunarStateAt(jde: number) {
  const days = jde - J2000, t = days / century;
  // 月平黄经、日月距角、太阳平近点角、月平近点角、月纬度参数及各自的弧度/日。
  const L = (218.3164477 + t*(481267.88123421 + t*(-0.0015786 + t*(1/538841-t/65194000))))*DEG;
  const D = (297.8501921 + t*(445267.1114034 + t*(-0.0018819 + t*(1/545868-t/113065000))))*DEG;
  const M = (357.5291092 + t*(35999.0502909 + t*(-0.0001535 + t/24490000)))*DEG;
  const P = (134.9633964 + t*(477198.8675055 + t*(0.0087414 + t*(1/69699-t/14712000))))*DEG;
  const F = (93.272095 + t*(483202.0175233 + t*(-0.0036539 + t*(-1/3526000+t/863310000))))*DEG;
  const l1 = (481267.88123421 + t*(-0.0031572 + t*(3/538841-4*t/65194000)))*rate;
  const d1 = (445267.1114034 + t*(-0.0037638 + t*(3/545868-4*t/113065000)))*rate;
  const m1 = (35999.0502909 + t*(-0.000307 + 3*t/24490000))*rate;
  const p1 = (477198.8675055 + t*(0.0174828 + t*(3/69699-4*t/14712000)))*rate;
  const f1 = (483202.0175233 + t*(-0.0073078 + t*(-3/3526000+4*t/863310000)))*rate;
  const l2 = (-0.0031572 + t*(6/538841-12*t/65194000))*rate/century;
  const d2 = (-0.0037638 + t*(6/545868-12*t/113065000))*rate/century;
  const m2 = (-0.000307 + 6*t/24490000)*rate/century;
  const p2 = (0.0174828 + t*(6/69699-12*t/14712000))*rate/century;
  const f2 = (-0.0073078 + t*(-6/3526000+12*t/863310000))*rate/century;
  const E = 1 - t*(0.002516+0.0000074*t), e1 = -(0.002516+0.0000148*t)/century;
  const e2 = -0.0000148 / (century*century);
  const A = (119.75+131.849*t)*DEG, B = (53.09+479264.29*t)*DEG, C = (313.45+481266.484*t)*DEG;
  const a1 = 131.849*rate, b1 = 479264.29*rate, c1 = 481266.484*rate;
  let dl = 3958*Math.sin(A) + 1962*Math.sin(L-F) + 318*Math.sin(B);
  let vl = 3958*Math.cos(A)*a1 + 1962*Math.cos(L-F)*(l1-f1) + 318*Math.cos(B)*b1;
  let al = 3958*sineSecond(A,a1) + 1962*sineSecond(L-F,l1-f1,l2-f2) + 318*sineSecond(B,b1);
  let db = -2235*Math.sin(L)+382*Math.sin(C)+175*(Math.sin(A-F)+Math.sin(A+F))+127*Math.sin(L-P)-115*Math.sin(L+P);
  let vb = -2235*Math.cos(L)*l1+382*Math.cos(C)*c1+175*(Math.cos(A-F)*(a1-f1)+Math.cos(A+F)*(a1+f1))
    +127*Math.cos(L-P)*(l1-p1)-115*Math.cos(L+P)*(l1+p1);
  let ab = -2235*sineSecond(L,l1,l2) + 382*sineSecond(C,c1)
    +175*(sineSecond(A-F,a1-f1,-f2)+sineSecond(A+F,a1+f1,f2))
    +127*sineSecond(L-P,l1-p1,l2-p2)-115*sineSecond(L+P,l1+p1,l2+p2);
  let dr = 0, vr = 0;
  for (let i=0;i<lr.length;i+=6) {
    const phase=lr[i]*D+lr[i+1]*M+lr[i+2]*P+lr[i+3]*F;
    const speed=lr[i]*d1+lr[i+1]*m1+lr[i+2]*p1+lr[i+3]*f1;
    const acc=lr[i]*d2+lr[i+1]*m2+lr[i+2]*p2+lr[i+3]*f2;
    const n=Math.abs(lr[i+1]), amp=n===0 ? 1 : n===1 ? E : E*E, drift=n===0 ? 0 : n===1 ? e1 : 2*E*e1;
    const bend=n===0 ? 0 : n===1 ? e2 : 2*(E*e2+e1*e1);
    const s=Math.sin(phase), c=Math.cos(phase);
    dl+=lr[i+4]*amp*s; vl+=lr[i+4]*(drift*s+amp*c*speed);
    al+=lr[i+4]*((bend-amp*speed*speed)*s+(2*drift*speed+amp*acc)*c);
    dr+=lr[i+5]*amp*c; vr+=lr[i+5]*(drift*c-amp*s*speed);
  }
  for (let i=0;i<b.length;i+=5) {
    const phase=b[i]*D+b[i+1]*M+b[i+2]*P+b[i+3]*F;
    const speed=b[i]*d1+b[i+1]*m1+b[i+2]*p1+b[i+3]*f1;
    const acc=b[i]*d2+b[i+1]*m2+b[i+2]*p2+b[i+3]*f2;
    const n=Math.abs(b[i+1]), amp=n===0 ? 1 : n===1 ? E : E*E, drift=n===0 ? 0 : n===1 ? e1 : 2*E*e1;
    const bend=n===0 ? 0 : n===1 ? e2 : 2*(E*e2+e1*e1);
    const s=Math.sin(phase), c=Math.cos(phase);
    db+=b[i+4]*amp*s; vb+=b[i+4]*(drift*s+amp*c*speed);
    ab+=b[i+4]*((bend-amp*speed*speed)*s+(2*drift*speed+amp*acc)*c);
  }
  let lon = L+dl*microDegree, lat = db*microDegree, r = 385000.56 + dr*0.001;
  let lonRate = l1+vl*microDegree, latRate = vb*microDegree, rRate = vr*0.001;
  let lonAcc = l2+al*microDegree, latAcc = ab*microDegree;
  // 保留 1900–2100 前后余量。训练窗以外不延拓修正，过渡带的权重及其导数同时参与。
  const dist = Math.abs(days), u = Math.min(1,(46000-dist)/6000);
  if (u>0) {
    const w=u*u*(3-2*u), dw=-Math.sign(days)*6*u*(1-u)/6000;
    const ddw = dist>40000 ? (6-12*u)/36000000 : 0;
    let x=0,y=0,z=0,vx=0,vy=0,vz=0,ax=0,ay=0;
    for (let i=0;i<waves.length;i+=7) {
      const f=waves[i], a=f*days, nearest=Math.round(a/phaseStep), j=nearest&255;
      const delta=a-nearest*phaseStep, q=delta*delta;
      const c0=1-q*(1/2-q*(1/24-q/720)), s0=delta*(1-q*(1/6-q*(1/120-q/5040)));
      const c=cosine[j]*c0-sine[j]*s0, s=sine[j]*c0+cosine[j]*s0;
      const dx=waves[i+1]*c+waves[i+4]*s, dy=waves[i+2]*c+waves[i+5]*s;
      x+=dx; vx+=f*(waves[i+4]*c-waves[i+1]*s); ax-=f*f*dx;
      y+=dy; vy+=f*(waves[i+5]*c-waves[i+2]*s); ay-=f*f*dy;
      z+=waves[i+3]*c+waves[i+6]*s; vz+=f*(waves[i+6]*c-waves[i+3]*s);
    }
    lon+=x*w*1e-6; lat+=y*w*1e-6; r+=z*w;
    lonRate+=(vx*w+x*dw)*1e-6; latRate+=(vy*w+y*dw)*1e-6; rRate+=vz*w+z*dw;
    lonAcc+=(ax*w+2*vx*dw+x*ddw)*1e-6; latAcc+=(ay*w+2*vy*dw+y*ddw)*1e-6;
  }

  const sl=Math.sin(lon), cl=Math.cos(lon), sb=Math.sin(lat), cb=Math.cos(lat);
  const x=r*cb*cl, y=r*cb*sl, z=r*sb, xyRate=rRate*cb-r*sb*latRate;
  const yr=days/365.25, k=Math.floor(yr), weight=yr-k, left=frameRate(k), right=frameRate(k+1);
  const wx=left[0]+weight*(right[0]-left[0]), wy=left[1]+weight*(right[1]-left[1]), wz=left[2]+weight*(right[2]-left[2]);
  // 惯性速度沿黄经、黄纬基矢投影后除以半径分别为 P、Q。
  // 升交点 Ω=λ−atan2(P sin β, Q)，径向速度完全消去；直接求导，
  // 避免停驻附近两次差分相减丢失有效位。单位为弧度/TT 日。
  const dwx=(right[0]-left[0])/365.25, dwy=(right[1]-left[1])/365.25, dwz=(right[2]-left[2])/365.25;
  const parallel=wx*cl+wy*sl, transverse=wy*cl-wx*sl;
  const along=cb*(lonRate-wz)+sb*parallel, north=latRate+transverse;
  const alongRate=cb*(lonAcc-dwz)-sb*latRate*(lonRate-wz)
    +cb*latRate*parallel+sb*(dwx*cl+dwy*sl+lonRate*transverse);
  const northRate=latAcc+dwy*cl-dwx*sl-lonRate*parallel;
  const projected=sb*along, projectedRate=cb*latRate*along+sb*alongRate;
  const nodeRate=lonRate-(north*projectedRate-projected*northRate)/(north*north+projected*projected);
  const xyz: Vec = [x,y,z];
  const velocity: Vec = [
    xyRate*cl-y*lonRate-(wy*z-wz*y),
    xyRate*sl+x*lonRate-(wz*x-wx*z),
    rRate*sb+r*cb*latRate-(wx*y-wy*x),
  ];
  // 地心视月：地球在光程内的位移与周年光行差一阶抵消，保留月球自身约 1.3 秒光程。
  // 轨道法线、远地点使用同瞬时的几何位置和速度，不受观测光程修正。
  const delay = LIGHT_TIME_AU * r/kmPerAu;
  const apparent: Vec = [lon-lonRate*delay,lat-latRate*delay,r-rRate*delay];
  return {xyz,velocity,apparent,nodeRate};
}
