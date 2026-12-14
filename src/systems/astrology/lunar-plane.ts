import { ARCSEC } from 'caelus';
import { fnv1a32 } from '../shared/hash';
import series from './lunar-plane.json';

// DE440s 相对于 lunarStateAt 的地月轨道法线升交点残差，平黄道，TT。
// 只存几何黄经，不存停驻时间。位置和导数都从同一条 C³ 曲线取。
// 重建脚本 scripts/offline-generators/generate-western-plane.py。
const { page, start, count, spacing, scale } = series;
const decoded = new Map<number, Int32Array>();
const [first, second, third] = series.filters.map(row => Float64Array.from(row, v => v / 1e13));
const radius = first.length;

function tick(index: number) {
  const p = Math.floor(index/page);
  let data = decoded.get(p);
  if (!data) {
    const encoded = series.pages[p];
    if (!encoded || fnv1a32(encoded) !== series.hashes[p]) throw new Error('月球轨道法线数据不完整，请刷新星历。');
    const bytes = atob(encoded);
    data = new Int32Array(Math.min(page,count-p*page));
    if (bytes.length*2 !== data.length*5) throw new Error('月球轨道法线数据长度不符，请刷新星历。');
    for(let i=0,j=0;i<data.length;i+=2,j+=5) {
      // 每五字节为两个低位在前的有符号 20 位数，共用中间字节。
      const shared = bytes.charCodeAt(j+2);
      data[i] = (bytes.charCodeAt(j)<<12 | bytes.charCodeAt(j+1)<<20 | shared<<28)>>12;
      data[i+1] = ((shared>>4)<<12 | bytes.charCodeAt(j+3)<<16 | bytes.charCodeAt(j+4)<<24)>>12;
    }
    decoded.set(p,data);
  }
  return data[index-p*page];
}

type Knot = [number,number,number,number];
const knots = new Map<number, Knot>();
function knot(index: number) {
  const found = knots.get(index);
  if (found) return found;
  // 分别取一阶、二阶/2、三阶/6。导数以格为单位，滤波器仅依赖均匀频率网格。
  const value = tick(index);
  let slope=0, bend=0, cubic=0;
  for(let k=1;k<=radius;k++) {
    const plus=tick(index+k), minus=tick(index-k);
    slope+=first[k-1]*(plus-minus);
    bend+=second[k-1]*(plus+minus-2*value);
    cubic+=third[k-1]*(plus-minus);
  }
  const terms: Knot=[value,slope,bend,cubic];
  if (knots.size>=512) knots.clear();
  knots.set(index,terms);
  return terms;
}

export function lunarPlaneCorrection(jde: number) {
  const x=(jde-start)/spacing;
  const edge=Math.min(x,count-1-x)-radius;
  if (!(edge>0)) return { angle:0, rate:0 };
  const i=Math.floor(x), t=x-i;
  const [a,b,c,d]=knot(i), [z,v,u,y]=knot(i+1);
  // 七次 Hermite 曲线在左右共用结点精确还原数值和前三阶导数。
  const r=z-a-b-c-d, s=v-b-2*c-3*d, q=u-c-3*d, p=y-d;
  const e=35*r-15*s+5*q-p, f=-84*r+39*s-14*q+3*p;
  const g=70*r-34*s+13*q-3*p, h=-20*r+10*s-4*q+p;
  const amplitude=a+t*(b+t*(c+t*(d+t*(e+t*(f+t*(g+t*h))))));
  const slope=b+t*(2*c+t*(3*d+t*(4*e+t*(5*f+t*(6*g+t*7*h)))));
  // 边缘 32 格仅用于两端余量的 C³ 接续；1900–2100 全域恒为 1。
  const w=Math.min(1,edge/32);
  const window=w*w*w*w*(35+w*(-84+w*(70-20*w)));
  const dw=(x<(count-1)/2 ? 1 : -1)*140*(w*(1-w))**3/32;
  return { angle:amplitude*window*ARCSEC/scale, rate:(slope*window+amplitude*dw)*ARCSEC/(scale*spacing) };
}
