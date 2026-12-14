import { resolveStationRounding } from '../../tests/systems/independent-planet-rate.ts';
import {embeddedEphemeris as engine} from '../../src/systems/astrology/ephemeris.ts';
import {stationStart,stationEnd} from '../../src/systems/astrolabe/station-format.ts';
import {westernStations} from '../../src/systems/astrolabe/station-index.ts';
import assert from 'node:assert/strict';

const day = 86400000;
for (const body of ['mercury','venus','mars','jupiter','saturn','uranus','neptune','pluto']) {
  let peak=0, failures=0;
  const roots=westernStations(body,stationStart,stationEnd-1);
  assert.ok(roots?.length);
  // Richardson extrapolation, separate from the production 4, 8 and 12 hour stencil.
  const rate = (jd) => {
    const v = h => ((x)=>x>180?x-360:x< -180?x+360:x)(engine.longitude(body,jd+h)-engine.longitude(body,jd-h))/(2*h);
    const fourth = h => (4*v(h)-v(2*h))/3;
    return (16*fourth(1/8)-fourth(1/4))/15;
  };
  for (const {at,direction} of roots) {
    const jd = at/day + 2440587.5;
    const a=rate(jd-30*1000/day), b=rate(jd+30*1000/day);
    assert.ok(a*b<0 && (b>0) === (direction==='direct'));
    let lo=at-30000,hi=at+30000;
    while (hi-lo>0.1) {
      const mid=(lo+hi)/2;
      if ((rate(mid/day+2440587.5)>0)===(a>0)) lo=mid; else hi=mid;
    }
    const expected=resolveStationRounding((lo+hi)/2, jd=>engine.longitude(body,jd));
    peak=Math.max(peak,Math.abs(at-expected));
    if(Math.round(at/1e3)!==Math.round(expected/1e3)) {
      failures++;
      if(failures<4) console.error(body, at,expected,new Date(expected).toISOString());
    }
  }
  console.log(body,roots.length,'peak ms',peak,'second mismatch',failures);
  if (failures) process.exitCode=1;
}
