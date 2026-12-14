// node --import tsx scripts/offline-generators/audit-western-turns.mjs
// 不用生产的停驻搜索和六小时格。全历元逐小时检查日速变号，贴近零时再按 1/16 小时复查。
import assert from 'node:assert/strict';
import { stationStart, stationEnd } from '../../src/systems/astrolabe/station-format.ts';
import { westernStations } from '../../src/systems/astrolabe/station-index.ts';
import { embeddedEphemeris } from '../../src/systems/astrology/ephemeris.ts';

const indexed = westernStations('true_node', stationStart, stationEnd - 1);
const arc = (a, b) => (a - b + 540) % 360 - 180;
const position = jd => embeddedEphemeris.longitude('true_node', jd);
const velocity = ms => embeddedEphemeris.position('true_node', ms / 86400000 + 2440587.5).speed;
const roots = [];
const hour = 3600000;
function inspect(a,b,x,y) {
  if (b-a === hour && (x*y<=0 || Math.min(Math.abs(x), Math.abs(y))<0.0002)) {
    const inc = hour / 16;
    for (let t=a; t<b; t+=inc) {
      const z = t+inc === b ? y : velocity(t+inc);
      inspect(t,t+inc,x,z);
      x=z;
    }
    return;
  }
  if ((x>0)===(y>0)) return;
  while(b-a>0.1){
    const mid=(a+b)/2;
    if ((velocity(mid)>0)===(x>0)) a=mid;
    else b=mid;
  }
  roots.push({at:(a+b)/2,direction:y>0?'direct':'retrograde'});
}
let a=stationStart,x=velocity(a);
for (;a<stationEnd;a+=hour) {
  const y=velocity(a+hour);
  inspect(a,a+hour,x,y);
  x=y;
}
let largest=0,shortest=Infinity;
console.log('independent',roots.length,'indexed',indexed.length);
for (const [i,root] of roots.entries()){
  const r=indexed[i];
  if (!r || Math.abs(root.at-r.at)>1) throw new Error('station #'+i+' '+new Date(root.at).toISOString()+' vs '+(r&&new Date(r.at).toISOString()));
  assert.equal(root.direction,r.direction);
  assert.equal(Math.round(root.at / 1000), Math.round(r.at / 1000), '停驻跨越半秒取整界 ' + i);
  const jd = r.at/86400000+2440587.5;
  const center = position(jd);
  const direction = r.direction === 'direct' ? 1 : -1;
  for (const d of [-1/96,1/96]) assert.ok(arc(position(jd+d),center)*direction > 0, '实测方向 '+i);
  largest=Math.max(largest,Math.abs(root.at-r.at));
  if(i)shortest=Math.min(shortest,root.at-roots[i-1].at);
}
assert.equal(roots.length,indexed.length);
console.log('peak ms difference',largest,'shortest separation min',shortest/60000);
