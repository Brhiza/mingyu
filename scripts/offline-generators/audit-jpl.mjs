// node --import tsx scripts/offline-generators/audit-jpl.mjs [additional fixture paths]
import { readFileSync } from 'node:fs';
import { compareKernel } from '../../tests/fixtures/jpl-ephemeris.ts';

for (const file of process.argv.length > 2 ? process.argv.slice(2)
  : ['de440s','de421'].map(name=>new URL('../../tests/fixtures/'+name+'.json',import.meta.url))) {
  const report = compareKernel(JSON.parse(readFileSync(file,'utf8')));
  console.log(report.model,report.n,'samples: RMS/max. Aligned TT longitude, latitude (arcsec), longitude speed (arcsec/day), UT1 longitude, stock lunar longitude.');
  const format = ({rms,max}) => rms.toFixed(3)+'/'+max.toFixed(3);
  for (const [body, values] of Object.entries(report.stats)) {
    console.log(body,values.map(format).join(' '),'worst longitude TT',values[0].worstTT);
  }
  console.log('Original and calibrated minus Skyfield ΔT seconds',format(report.stockDeltaT),format(report.deltaT));
  for (const [key,{count,maxLongitude,maxSpeed}] of Object.entries(report.byRay))
    console.log('Solar geometry:',key,count,'max longitude/speed',maxLongitude.toFixed(4),maxSpeed.toFixed(4));
}
