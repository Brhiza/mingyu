import assert from 'node:assert/strict';
import { verifySchoolFacts } from './school-fact-checks';

// 香港天文台 2027 年 2 月 4 日立春、2 月 6 日正月初一。
// https://www.hko.gov.hk/en/gts/time/calendar/pdf/files/2027e.pdf
const date = { year:2027, month:2, day:5 };
const at = '2027-02-05T06:59:00+08:00', now = '2030-01-01T00:00:00+08:00';
const person = { ...date,hour:6,minute:59,second:0,timezone:8 };
const sky = { ...person,latitude:39.9,longitude:116.4 };
const birth = { ...date,timezone:8,clock:{kind:'exact',hour:6,minute:59,second:0} };
// 2024-01-01 甲子后 1131 日为乙卯，乙日子时起丙，卯时为己。
// 丁年寅月起壬；旧农历年丙午，丙年正月庚，十二月辛。
const pillars = { year:'丁未',month:'壬寅',day:'乙卯',hour:'己卯' };
const ziwei = '丙午 辛丑 乙卯 己卯';
function verify(method: Parameters<typeof verifySchoolFacts>[2],overrides:object,evidence:(data:any)=>string[]) {
  verifySchoolFacts('立春后除夕各派界点及星历时标',method==='instant'?at:now,method,
    { question:'原时刻与口径如何？', ...overrides },evidence);
}
function four(p:any) { for (const [k,v] of Object.entries(pillars)) assert.equal(p[k].ganZhi,v); }
function purple(p:any) {
  assert.equal(p.chineseDate,ziwei);
  assert.equal(p.lunarDate,'二〇二六年腊月廿九');
}
verify('instant',{},d=>{ four(d.bazi.pillars); purple(d.ziwei); return ['丁未 壬寅',ziwei]; });
verify('calendar',{calendar:{kind:'lunar-conversion',from:'solar',...date}},d=>{
  for(const view of [d.result.model,d.result.observatory])
    assert.deepEqual(view.lunar,{year:2026,month:12,day:29,leapMonth:false});
  return ['2027-02-05','十二月廿九'];
});
verify('almanac',{startDate:'2027-02-05',endDate:'2027-02-06'},d=>{
  assert.deepEqual(d.days.map((x:any)=>x.ganzhi),['乙卯','丙辰'].map(day=>({year:'丁未',month:'壬寅',day})));
  return ['2027-02-05','2027-02-06'];
});
verify('bazi-reverse',{pillars,startYear:2027,endYear:2027},d=>{
  assert.deepEqual(d.candidates.map((x:any)=>[x.startTimestamp,x.endTimestamp,x.endExclusive]),
    [[Date.UTC(2027,1,4,21),Date.UTC(2027,1,4,23),true]]);
  return ['丁未 壬寅 乙卯 己卯','05:00','07:00'];
});
verify('bazi',{birth,referenceTime:now},d=>{four(d.chart.pillars);return ['年柱：丁未','月柱：壬寅'];});
verify('bazi-synastry',{person1:birth},d=>{four(d.charts.person1.pillars);return ['年柱丁未','月柱壬寅'];});
verify('ziwei',{birth,referenceTime:now},d=>{purple(d.natal);return [ziwei,'腊月廿九'];});
verify('ziwei-synastry',{person1:{birth,gender:'female'}},d=>{purple(d.charts.person1.natal);return [ziwei];});
verify('bazi-ziwei',{birth,referenceTime:now},d=>{
  four(d.charts.bazi.chart.pillars);purple(d.charts.ziwei.natal);
  return ['年丁未','月壬寅','八字虚岁3岁','紫微虚岁4岁'];
});
verify('fortune',{target:date},d=>{
  assert.deepEqual(d.calendar.ganzhi,{year:'丁未',month:'壬寅',day:'乙卯'});
  assert.equal(d.calendar.weekday,'星期五');return ['十二月廿九','星期五'];
});
// DE440s, scripts/de440s-oracle.py directions(ts.tt_jd(...)).
// UT=2027-02-04 22:59, ΔT≈69.35 s；地心真黄道，不将未来 ΔT 当作实测值。
const lon = {sun:315.89666436,moon:297.28608070,node:320.53295481};
function phase(d:any,elapsed=0) {
  assert.ok(Math.abs(d.moonPhase.phaseAngleDegrees-(lon.moon-lon.sun+360))<0.01);
  assert.equal(d.moonPhase.waxing,false);
  // USNO https://aa.usno.navy.mil/api/moon/phases/year?year=2027 将朔列为 01-07 20:24 UT。
  // 本模型取 20:24:20 整秒，跨秒比较只核本模型的连续性。
  const age = (Date.parse(at)-Date.parse('2027-01-07T20:24:20Z'))/1000+elapsed;
  assert.ok(Math.abs(d.moonPhase.trueMoonAgeDays*86400-age)<1e-6);
}
verify('qizheng',{birth:sky},d=>{ phase(d);return ['真实月龄28.1','斗宿']; });
verify('qizheng-range',{birth:sky,range:{start:at,end:'2027-02-05T06:59:30+08:00'}},d=>{
  assert.deepEqual(d.branches.map((b:any)=>[b.startIndex,b.endIndex]),[[0,30]]);
  phase(d.branches[0].first);phase(d.branches[0].last,29);return ['真实月龄28.1','斗宿'];
});
verify('vedic',{birth:sky,referenceTime:now},d=>{
  const {sun,moon,rahu,ketu}=d.grahas;
  assert.ok(Math.abs((moon.lon-sun.lon)-(lon.moon-lon.sun))<0.0004);
  assert.ok(Math.abs((rahu.lon-sun.lon)-(lon.node-lon.sun))<0.0004);
  assert.deepEqual([moon.nakshatra.index,moon.nakshatra.pada],[20,2]);
  assert.equal(rahu.lon-ketu.lon,180);
  return ['真交点','ΔT','USNO'];
});
verify('suyao',{person1:person},d=>{
  const {siderealMansion:s,lunarDate:l}=d.person1;
  assert.deepEqual([l.year,l.rawMonth,l.day],[2026,12,29]);
  assert.ok(Math.abs(lon.moon-s.moonSiderealLon-24.239)<0.002);
  assert.deepEqual([s.nakshatraIndex,s.pada],[20,2]);
  return ['斗宿','Pada 2','ΔT','USNO'];
});
