import assert from 'node:assert/strict';
import { verifySchoolFacts } from './school-fact-checks';

// HKO: 清明 4/5，4/6 为闰二月十六。距 2024-01-01 甲子日 270 天，
// 故当日甲午、甲日午时庚午。癸年正月甲寅，交清明后丙辰。
// https://www.hko.gov.hk/en/gts/time/calendar/pdf/files/2023e.pdf
const date = { year:2023, month:4, day:6 };
const at = '2023-04-06T12:34:00+08:00', now = '2026-03-31T01:10:00Z';
const person = { ...date,hour:12,minute:34,second:0,timezone:8 };
const sky = { ...person,latitude:39.9,longitude:116.4 };
const birth = { ...date,timezone:8,clock:{kind:'exact',hour:12,minute:34,second:0} };
const pillars = { year:'癸卯',month:'丙辰',day:'甲午',hour:'庚午' }, line = Object.values(pillars).join(' ');
function verify(method: Parameters<typeof verifySchoolFacts>[2],overrides:object,evidence:(data:any)=>string[]) {
  verifySchoolFacts('闰二月十六清明后望月前',method==='instant'?at:now,method,
    { question:'请按原始历法和所选流派核盘', ...overrides },evidence);
}
function four(p:any) { for (const [k,v] of Object.entries(pillars)) assert.equal(p[k].ganZhi,v); }
function purple(p:any) {
  assert.equal(p.chineseDate,line);
  assert.equal(p.lunarDate,'二〇二三年闰二月十六');
}
verify('instant',{},d=>{ four(d.bazi.pillars); purple(d.ziwei); return [line,'闰二月十六']; });
verify('calendar',{calendar:{kind:'lunar-conversion',from:'solar',...date}},d=>{
  for (const view of [d.result.model,d.result.observatory]) {
    assert.deepEqual(view.lunar,{year:2023,month:2,day:16,leapMonth:true});
  }
  return ['2023-04-06','闰二月十六'];
});
verify('almanac',{startDate:'2023-04-05',endDate:'2023-04-06'},d=>{
  assert.deepEqual(d.days[1].ganzhi,{year:'癸卯',month:'丙辰',day:'甲午'});
  assert.equal(d.days[0].ganzhi.day,'癸巳');
  return ['2023-04-05','2023-04-06'];
});
verify('bazi-reverse',{pillars,startYear:2023,endYear:2023},d=>{
  assert.deepEqual(d.candidates.map((x:any)=>[x.startTimestamp,x.endTimestamp,x.endExclusive]),
    [[Date.UTC(2023,3,6,3),Date.UTC(2023,3,6,5),true]]);
  return [line,'11:00','13:00'];
});
verify('bazi',{birth},d=>{four(d.chart.pillars);return ['月柱：丙辰','时柱：庚午'];});
verify('bazi-synastry',{person1:birth},d=>{four(d.charts.person1.pillars);return ['月柱丙辰','时柱庚午'];});
verify('ziwei',{birth},d=>{purple(d.natal);return [line,'闰二月十六'];});
verify('ziwei-synastry',{person1:{birth,gender:'female'}},d=>{purple(d.charts.person1.natal);return [line];});
verify('bazi-ziwei',{birth},d=>{four(d.charts.bazi.chart.pillars);purple(d.charts.ziwei.natal);return ['月丙辰','时庚午'];});
verify('fortune',{target:date},d=>{
  assert.deepEqual(d.calendar.ganzhi,{year:'癸卯',month:'丙辰',day:'甲午'});
  assert.equal(d.calendar.weekday,'星期四');return ['闰二月十六','星期四'];
});

// Skyfield DE440s at JD 2460040.6910785185 TT (scripts/de440s-oracle.py directions).
// find_discrete(ts.utc(2023,4,5),ts.utc(2023,4,7),almanac.moon_phases(eph)) -> 04:34:31 UTC.
// 七政另用 Astronomy Engine，模型各自的望秒不能互相覆盖。
const sun = 16.1218449373, moon = 196.1175670815, node = 34.0166582846;
function phase(d:any) {
  assert.ok(Math.abs(d.moonPhase.phaseAngleDegrees - (moon-sun)) < .001);
  assert.ok(d.moonPhase.waxing);
  assert.ok(Math.abs(d.moonPhase.next.utcTimestamp-Date.parse('2023-04-06T04:34:31Z'))<5000);
}
verify('qizheng',{birth:sky},d=>{ phase(d);return ['真实月龄15.5']; });
verify('qizheng-range',{birth:sky,range:{start:at,end:'2023-04-06T12:34:30+08:00'}},d=>{
  assert.deepEqual(d.branches.map((b:any)=>[b.startIndex,b.endIndex]),[[0,28],[28,29],[29,30]]);
  const [before,full,after]=d.branches;
  phase(before.first);
  assert.ok(before.last.moonPhase.phaseAngleDegrees<180);
  assert.ok(full.first.moonPhase.phaseAngleDegrees>=180);
  assert.equal(full.first.moonPhase.current.name,'望');
  assert.equal(after.first.moonPhase.waxing,false);
  return ['真实月龄15.5','12:34:28','12:34:29'];
});
verify('vedic',{birth:sky},d=>{
  const g=d.grahas;
  assert.ok(Math.abs(g.moon.lon-g.sun.lon+360-(moon-sun))<.0004);
  assert.ok(Math.abs(g.rahu.lon-g.sun.lon+360-(node-sun))<.0004);
  assert.deepEqual([g.moon.nakshatra.index,g.moon.nakshatra.pada],[12,4]);
  return ['妙手宿（哈斯塔）','真交点'];
});
verify('suyao',{person1:person,options:{leapMonthPolicy:'split_15'}},d=>{
  const {siderealMansion:s,lunarDate:l}=d.person1;
  assert.deepEqual([l.year,l.rawMonth,l.day,l.effectiveMonth],[2023,-2,16,3]);
  assert.ok(Math.abs(moon-s.moonSiderealLon-24.179)<.001);
  assert.deepEqual([s.nakshatraIndex,s.pada],[12,4]);
  return ['轸宿','Pada 4'];
});
