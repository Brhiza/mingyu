import assert from 'node:assert/strict';
import type { calculate } from '../../src/core';
import { verifySchoolFacts } from './school-fact-checks';

// 香港天文台 2024-02-09 为十二月三十，次日为正月初一，2/4 已交立春。
// https://www.hko.gov.hk/en/gts/time/calendar/pdf/files/2024e.pdf
// 美国海军天文台 2024-02-09 22:59 UT 朔，仅以分钟为外部参照。
// https://aa.usno.navy.mil/api/moon/phases/year?year=2024
const at='2024-02-10T06:59:00+08:00';
const date={year:2024,month:2,day:10};
const person={...date,hour:6,minute:59,second:0,timezone:8};
const sky={...person,latitude:39.9,longitude:116.4};
const birth={...date,timezone:8,clock:{kind:'exact',hour:6,minute:59,second:0}};
// 甲子日 1 月 1 日到 2 月 10 日相隔 40 日，即甲辰；甲日子时起甲，卯时为丁。
const pillars={year:'甲辰',month:'丙寅',day:'甲辰',hour:'丁卯'};
const line=Object.values(pillars).join(' ');
function verify(method: Parameters<typeof calculate>[0],overrides:object,evidence:(data:any)=>string[]){
  verifySchoolFacts('正月朔日的历日与真实瞬时分开取证',method==='instant'?at:'2026-02-10T12:15:00+08:00',method,overrides,evidence);
}
function four(p:any) {for(const [k,v] of Object.entries(pillars))assert.equal(p[k].ganZhi,v);}
function purple(n:any){
  assert.equal(n.chineseDate,line);
  assert.equal(n.lunarDate,'二〇二四年正月初一');
}
verify('instant',{},d=>{four(d.bazi.pillars);purple(d.ziwei);return [line];});
verify('calendar',{calendar:{kind:'lunar-conversion',from:'solar',...date}},d=>{
  for(const view of [d.result.model,d.result.observatory])
    assert.deepEqual(view.lunar,{year:2024,month:1,day:1,leapMonth:false});
  return ['正月初一','2024-02-10'];
});
verify('almanac',{startDate:'2024-02-09',endDate:'2024-02-10'},d=>{
  assert.deepEqual(d.days.map((x:any)=>x.ganzhi),['癸卯','甲辰'].map(day=>({year:'甲辰',month:'丙寅',day})));
  return ['2024-02-09','2024-02-10'];
});
verify('bazi-reverse',{pillars},d=>{
  assert.deepEqual(d.candidates.map((x:any)=>[x.startTimestamp,x.endTimestamp,x.endExclusive]),
    [[Date.UTC(2024,1,9,21),Date.UTC(2024,1,9,23),true]]);
  return [line,'05:00','07:00'];
});
verify('bazi',{birth},d=>{four(d.chart.pillars);return ['日柱：甲辰','时柱：丁卯'];});
verify('bazi-synastry',{person1:birth},d=>{four(d.charts.person1.pillars);return ['日柱甲辰','时柱丁卯'];});
verify('ziwei',{birth},d=>{purple(d.natal);return [line,'正月初一'];});
verify('ziwei-synastry',{person1:{birth,gender:'female'}},d=>{purple(d.charts.person1.natal);return [line];});
verify('bazi-ziwei',{birth},d=>{four(d.charts.bazi.chart.pillars);purple(d.charts.ziwei.natal);return ['日甲辰','时丁卯'];});
verify('fortune',{target:date},d=>{
  assert.deepEqual(d.calendar.ganzhi,{year:'甲辰',month:'丙寅',day:'甲辰'});
  assert.equal(d.calendar.weekday,'星期六');
  return ['正月初一','星期六'];
});
function phase(d:any){
  const moon=d.stars.find((x:any)=>x.name==='太阴'),sun=d.stars.find((x:any)=>x.name==='太阳');
  const diff=(moon.longitude-sun.longitude+360)%360;
  assert.ok(Math.abs(diff-d.moonPhase.phaseAngleDegrees)<1e-8);
  assert.equal(d.moonPhase.waxing,diff<180);
  const event=d.moonPhase.current??(diff>180?d.moonPhase.next:d.moonPhase.previous);
  assert.equal(event.name,'朔');
  assert.ok(Math.abs(event.utcTimestamp-Date.parse(at))<30000);
}
verify('qizheng',{birth:sky},d=>{
  phase(d);
  assert.ok(d.moonPhase.trueMoonAgeDays>29);
  return ['真实月龄29.5'];
});
verify('qizheng-range',{birth:sky,range:{start:at,end:'2024-02-10T06:59:12+08:00'}},d=>{
  // 07 秒为本模型首个非负日月差，朔的瞬时须单独列段。
  assert.deepEqual(d.branches.map((b:any)=>[b.startIndex,b.endIndex]),[[0,7],[7,8],[8,12]]);
  for(const b of d.branches){phase(b.first);phase(b.last);}
  assert.ok(d.branches[0].last.moonPhase.trueMoonAgeDays>29);
  assert.equal(d.branches[1].first.moonPhase.trueMoonAgeDays,0);
  assert.equal(d.branches[2].last.moonPhase.trueMoonAgeDays,4/86400);
  return ['真实月龄29.5','真实月龄0.0','06:59:07','06:59:08'];
});
verify('vedic',{birth:sky},d=>{
  const {sun,moon,rahu,ketu}=d.grahas;
  assert.ok(sun.lon>moon.lon&&sun.lon-moon.lon<0.006);
  assert.equal(Math.floor(moon.lon*108/360),88);
  assert.deepEqual([moon.nakshatra.index,moon.nakshatra.pada],[22,1]);
  assert.equal(Math.abs(rahu.lon-ketu.lon),180);
  assert.equal(rahu.speed,ketu.speed);
  return ['富足宿（达尼什塔）','真交点'];
});
verify('suyao',{person1:person},d=>{
  const {siderealMansion:s,lunarDate:l}=d.person1;
  assert.deepEqual([l.year,l.rawMonth,l.day],[2024,1,1]);
  assert.equal(Math.floor(s.moonSiderealLon*108/360),88);
  assert.deepEqual([s.nakshatraIndex,s.pada],[22,1]);
  return ['虚宿','Pada 1'];
});
