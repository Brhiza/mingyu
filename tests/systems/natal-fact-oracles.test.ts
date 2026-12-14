import assert from 'node:assert/strict';
import test from 'node:test';
import { methodExamples } from '../../scripts/method-examples.mjs';
import { calculate, reprompt } from '../../src/core';
import { packRepromptToken } from '../../src/core/compact';
import { schoolGroups } from '../../src/prompt/schools';
import { instantSchoolApplies } from '../../src/systems/shared/instant-schools';
import { measureSitDirection } from '../../src/systems/compass';
import { calculateAshtakoota } from '../../src/systems/vedic/ashtakoota';
import { locateKpSubLord } from '../../src/systems/vedic/kp';
import { longitudeToGateSubstructure } from '../../src/systems/human-design/bodygraph';

const reference = '2026-04-24T23:20:00+08:00';
const leapNight = '2024-02-29T23:20:00+08:00';
const leapBirth = { year: 2024, month: 2, day: 29, timezone: 8, clock: { kind: 'exact', hour: 23, minute: 20, second: 0 } };
const expected = { year: '甲辰', month: '丙寅', day: '甲子', hour: '甲子' };

function verify(method: Parameters<typeof calculate>[0], overrides: object, facts: (data: any) => RegExp[]) {
  test('数值推导与换派后保留的事实 · ' + method, async () => {
    const base = methodExamples[method];
    const currentTime = method === 'instant' ? leapNight : reference;
    const groups = schoolGroups(method).map(({ field, options }) =>
      [field, options.map(opt => opt.id).filter(id => method !== 'instant' || instantSchoolApplies(base.type, id))] as const);
    const preferences = (reverse: boolean) => groups.length ? {
      prompt: { ...base.prompt, ...Object.fromEntries(groups.map(([field, ids]) =>
        [field, reverse ? ids.toReversed() : ids.slice(0, 1)])) },
    } : {};
    const initial = await calculate(method, { ...base, currentTime, ...overrides, ...preferences(false) });
    const anchors = facts(initial.data);
    const check = (text: string, mode: string) => {
      for (const pattern of anchors) assert.ok(pattern.test(text), method + '/' + mode + ' 缺 ' + pattern);
    };
    check(initial.prompt.text, '初盘');
    const result = JSON.parse(JSON.stringify(initial));
    const repromptToken = await packRepromptToken(initial);
    for (const promptProfile of ['agent', 'ultra-compact', 'audit', 'user'] as const) {
      const request = promptProfile === 'agent' || promptProfile === 'audit' ? { method, result } : { repromptToken };
      const reply = await reprompt({ ...request, currentTime, question: '请分开说明各派依据。', ...preferences(true) }, { promptProfile });
      check(reply.prompt.text, promptProfile);
    }
  });
}

function checkPillars(pillars: Record<keyof typeof expected, {ganZhi: string}>) {
  for (const key of Object.keys(expected) as Array<keyof typeof expected>) assert.equal(pillars[key].ganZhi, expected[key]);
}
function checkZiwei(natal: {chineseDate: string; lunarDate: string}) {
  assert.equal(natal.chineseDate, '甲辰 丙寅 甲子 甲子');
  assert.equal(natal.lunarDate, '二〇二四年正月廿一');
}
// 正月初一甲辰日为2024-02-10，19日后为正月二十癸亥日，子初换日才是下一轮甲子。
verify('calendar', { calendar: { kind: 'lunar-conversion', from: 'solar', year: 2024, month: 2, day: 29 } }, d => {
  for (const table of [d.result.model, d.result.observatory])
    assert.deepEqual(table.lunar, {year: 2024, month: 1, day: 20, leapMonth: false});
  return [/正月二十/];
});
verify('bazi-reverse', {pillars: expected}, d => {
  assert.deepEqual(d.candidates.map((c: any) => [c.startTimestamp, c.endTimestamp, c.endExclusive]),
    [[Date.UTC(2024,1,29,15), Date.UTC(2024,1,29,17), true]]);
  return [/甲辰 丙寅 甲子 甲子/, /2024-02-29.{0,4}23:00/];
});
verify('instant', {}, d => {
  checkPillars(d.bazi.pillars);
  checkZiwei(d.ziwei);
  return [/甲辰 丙寅 甲子 甲子/];
});
verify('bazi', {birth: leapBirth}, d => {
  checkPillars(d.chart.pillars);
  return [/日柱：甲子/, /时柱：甲子/];
});
verify('bazi-synastry', {person1: leapBirth}, d => {
  checkPillars(d.charts.person1.pillars);
  return [/日柱甲子/, /时柱甲子/];
});
verify('ziwei', {birth: leapBirth}, d => {
  checkZiwei(d.natal);
  return [/正月廿一/, /甲辰 丙寅 甲子 甲子/];
});
verify('ziwei-synastry', {person1: {birth: leapBirth, gender: 'female'}}, d => {
  checkZiwei(d.charts.person1.natal);
  return [/甲辰 丙寅 甲子 甲子/];
});
verify('bazi-ziwei', {birth: leapBirth}, d => {
  checkPillars(d.charts.bazi.chart.pillars);
  checkZiwei(d.charts.ziwei.natal);
  return [/日甲子/, /时甲子/];
});
verify('almanac', {startDate:'2024-01-01', endDate:'2024-02-29'}, d => {
  assert.equal(d.days.length, 60);
  for (const [i, day] of d.days.entries()) {
    assert.equal(day.date, new Date(Date.UTC(2024,0,i+1)).toISOString().slice(0,10));
    assert.equal(day.ganzhi.day, '甲乙丙丁戊己庚辛壬癸'[i%10] + '子丑寅卯辰巳午未申酉戌亥'[i%12]);
  }
  return [/2024-01-01/, /2024-02-29/];
});
verify('fortune', {target:{year:2024,month:2,day:29}}, d => {
  assert.equal(d.calendar.ganzhi.day, '癸亥');
  assert.equal(d.calendar.weekday, '星期四');
  return [/癸亥/, /正月二十/];
});

verify('character-query', {}, d => {
  const chars = d.result.characters.map(({ detail }: any) => [detail.simplified, detail.traditional, detail.kangxiStrokes]);
  assert.deepEqual(chars, [['知','知',8],['远','遠',17]]);
  return [/康熙笔画8/, /康熙笔画17/];
});
function grids(d: any) { return ['tian','ren','di','wai','zong'].map(k => d.grids[k].num); }
verify('chinese-name', {}, d => {
  assert.deepEqual(grids(d.analysis), [15+17,17+8,8+17,15+17,15+17+8+17]);
  return [/天格：32/, /总格：57/];
});
verify('chinese-naming', {}, d => {
  for (const {analysis} of d.candidates) {
    const [surname,a,b] = analysis.chars.map((x:any) => x.kangxiStrokes);
    assert.equal(surname,11);
    assert.deepEqual(grids(analysis), [12,11+a,a+b,b+1,11+a+b]);
  }
  return [/天格12/, /张/];
});

const compass = '子癸丑艮寅甲卯乙辰巽巳丙午丁未坤申庚酉辛戌乾亥壬';
test('二十四山的每条边界含两侧候选，磁偏修正前后同义', () => {
  for (let i=0; i<24; i++) for (const delta of [-1e-6, 0, 1e-6]) {
    const angle = 7.5 + i*15 + delta;
    for (const offset of [-30, 0, 30]) {
      const d = measureSitDirection({degree:(angle-offset+360)%360,northReference:'magnetic',magneticDeclinationDegrees:offset});
      const indices = delta === 0 ? [i,i+1] : [delta < 0 ? i : i+1];
      assert.deepEqual(d.candidates.map(x=>x.sitMountain+x.facingMountain).sort(),
        indices.map(j=>compass[j%24]+compass[(j+12)%24]).sort());
    }
  }
});
for (const method of ['bazhai','xuankong','residential'] as const) {
  const measure = { degree: 20, reading:'sit', northReference:'magnetic', magneticDeclinationDegrees:2.5 };
  verify(method, method === 'bazhai' ? {house:{kind:'measurement',...measure}} : {orientation:{kind:'degree',...measure}}, d => {
    assert.equal(d.measurement.correctedDegree,22.5);
    const rows = d.houses ?? d.charts;
    assert.deepEqual(rows.map((x:any)=>x.sitMountain+x.facingMountain),['癸丁','丑未']);
    if (d.links) assert.deepEqual(d.links.map((x:any)=>x.mingHouseMatch),['同组','异组']);
    if (d.charts) for (const chart of d.charts) {
      assert.equal(chart.plates.yun[4],8);
      for (const plate of Object.values(chart.plates)) assert.deepEqual([...(plate as number[])].sort(),[1,2,3,4,5,6,7,8,9]);
    }
    return [/癸山/, /丑山/, /22.5°/];
  });
}

const mod = (a:number) => (a % 360 + 360) % 360;
function near(a:number,b:number) {
  assert.ok(Math.abs(a-b)<1e-9, a + ' ≠ ' + b);
}
const night = { ...methodExamples.astrolabe.birth, hour: 0 };
function checkConstantLot(d:any) {
  const lon = (points:any[], id:string) => points.find(p=>p.id===id).longitude;
  const fortune = lon(d.derived,'fortune');
  const delta = lon(d.points,'moon')-lon(d.points,'sun');
  const asc = lon(d.angles,'asc');
  near(fortune,mod(asc+delta));
  assert.equal(Math.floor(fortune/30),6);
  near(lon(d.derived,'spirit'),fortune); // 夜盘只切福点公式，精神点保持夜式
}
verify('astrolabe', {birth:night, options:{houseSystem:'whole_sign',lotOfFortuneMode:'ptolemy-constant'}}, d=>{
  checkConstantLot(d);
  const fortune = d.derived.find((p:any)=>p.id==='fortune');
  assert.equal(fortune.house,9);
  return [/恒定昼式福点/,/福点天秤1.08°，第9宫/];
});
verify('astrolabe-synastry', {person1:night,options:{points:['sun','moon','fortune','asc'],lotOfFortuneMode:'ptolemy-constant'}}, d=>{
  checkConstantLot(d.charts.person1);
  // 不从经度差求中点，直接将双方单位向量相加。
  for(const pt of d.composite.points) {
    const [a,b] = [d.charts.person1,d.charts.person2].map(chart =>
      [...chart.points,...chart.angles,...chart.derived].find(p=>p.id===pt.id).longitude*Math.PI/180);
    near(pt.longitude,mod(Math.atan2(Math.sin(a)+Math.sin(b),Math.cos(a)+Math.cos(b))*180/Math.PI));
  }
  return [/恒定昼式福点/,/福点天秤1.1°/,/太阳巨蟹6.59°/];
});
verify('horary',{divinationTime:'1990-05-14T16:30:00Z',horary:{latitude:39.9,longitude:116.4,quesitedHouse:7}}, d=>{
  const lot = d.partOfFortune;
  assert.equal(lot.dayFormulaApplied,false);
  near(lot.longitude,mod(d.asc.lon+d.planets.sun.lon-d.planets.moon.lon));
  assert.equal(Math.floor(lot.longitude/30),2);
  return [/卜卦福点.*双子13.92°/];
});
function checkMansions(d:any) {
  const bounds = [...d.mansionBoundaries].sort((a,b)=>a.longitude-b.longitude);
  assert.equal(bounds.length,28);
  near(bounds.reduce((s,b)=>s+b.widthDegrees,0),360);
  for(const body of [...d.stars,d.mingDu]) {
    const boundary=bounds.findLast(b=>b.longitude<=body.longitude) ?? bounds.at(-1);
    assert.equal(body.xiu,boundary.mansion);
    near(body.xiuDegree,mod(body.longitude-boundary.longitude));
    assert.ok(body.xiuDegree<boundary.widthDegrees);
  }
}
verify('qizheng',{},d=>{
  checkMansions(d);
  return [/太阳：胃宿7.4°/,/翼宿0.61°/];
});
verify('qizheng-range',{},d=>{
  assert.deepEqual(d.branches.map((b:any)=>[b.startIndex,b.endIndex]),[[0,1],[1,2]]);
  for (const b of d.branches) { checkMansions(b.first); checkMansions(b.last); }
  return [/太阳：虚宿6.2°/,/11:24:48/,/11:24:49/];
});

const first = {year:1990,month:1,day:5,hour:6,minute:0,timezone:0};
const second = {year:1992,month:1,day:20,hour:18,minute:0,timezone:0};
const location = {latitude:39.9,longitude:116.4};
verify('suyao',{person1:first,person2:second},d=>{
  const [one,two] = [d.person1,d.person2].map(x=>x.siderealMansion);
  assert.deepEqual([one,two].map(x=>Math.floor(x.moonSiderealLon*3/10)), [0,32]);
  assert.equal(d.synastry.siderealRelation.stepDistance,8);
  assert.equal(d.synastry.siderealRelation.minDistance,8);
  return [/娄宿/,/柳宿/,/中距离荣亲/];
});
verify('vedic',{birth:{...first,...location},birth2:{...second,...location}},d=>{
  const {symmetric,p1_as_groom:a,p2_as_groom:b}=d.synastry.perspectiveBreakdown;
  assert.deepEqual([symmetric,a,b].map(x=>[x.totalScore,x.varna,x.gana]),[[26,1,0],[26,0,1],[26,1,0]]);
  return [/26\/36/, /三口径总分相同，分项有别/,/月座等级0、月宿性情1/,/月座等级1、月宿性情0/];
});
test('八部合婚的108×108月足组合：双向分数、合计与豁免，分项不同不代表总分必不同',()=>{
  const pos=Array.from({length:108},(_,i)=>({
    rashiIndex:Math.floor(i/9),degreeInSign:((i%9)+0.5)*10/3,
    nakshatraIndex:Math.floor(i/4),pada:i%4+1,d9RashiIndex:i%12,
  }));
  let equalButDifferent=0;
  for (const p of pos) for(const q of pos) {
    const f=calculateAshtakoota(p,q), r=calculateAshtakoota(q,p);
    const {symmetric,p1_as_groom:a,p2_as_groom:b}=f.perspectiveBreakdown;
    assert.equal(f.kootas.reduce((n,k)=>n+k.score,0),symmetric.totalScore);
    assert.equal(f.totalScore,r.totalScore);
    assert.equal(f.maxScore,36);
    assert.equal(a.totalScore,r.p2AsGroomTotalScore);
    assert.equal(a.totalScore-b.totalScore,a.varna-b.varna+a.gana-b.gana);
    assert.equal(f.nadi.cancelled,r.nadi.cancelled);
    assert.equal(f.bhakoot.cancelled,r.bhakoot.cancelled);
    if (a.totalScore===b.totalScore && a.totalScore===symmetric.totalScore && a.varna!==b.varna) equalButDifferent++;
  }
  assert.equal(equalButDifferent,882);
});
test('KP 27宿×9分主×9细分主全部交界按弧秒计算，分主跨宫不重起细分',()=>{
  const order=['ketu','venus','sun','moon','mars','rahu','jupiter','saturn','mercury'];
  const years=[7,20,6,10,7,18,16,19,17];
  const numbers=new Set<number>();
  // 每宿48000弧秒，细分终点在1/3弧秒的整数格。左右各取1/3弧秒。
  let ticks=0;
  for(let star=0;star<27;star++) for(let sub=0;sub<9;sub++) for(let fine=0;fine<9;fine++) {
    const s=(star+sub)%9,f=(s+fine)%9, next=ticks+10*years[s]*years[f];
    for(const t of [ticks,ticks+1,next-1]) {
      const v=locateKpSubLord(t/10800);
      assert.deepEqual([v.nakshatraIndex,v.starLord,v.subLord,v.subSubLord,v.signIndex],
        [star,order[star%9],order[s],order[f],Math.floor(t/324000)]);
      numbers.add(v.kpNumber);
    }
    ticks=next;
  }
  assert.equal(ticks,360*10800);
  assert.equal(numbers.size,249);
});

verify('human-design',{},d=>{
  for(const layer of [d.personality,d.design]) {
    const sun=layer.find((x:any)=>x.body==='sun'),earth=layer.find((x:any)=>x.body==='earth');
    near(mod(sun.lon-earth.lon),180);
    assert.equal(sun.fullCode.split('.').slice(1).join('.'),earth.fullCode.split('.').slice(1).join('.'));
  }
  assert.equal(d.profile.code,'6/2');
  return [/6\/2/,/23-43/];
});
test('人类图 69120 个基底边界逐格进位，192 格/度，反向点的爻色音基相同',()=>{
  const order=[41,19,13,49,30,55,37,63,22,36,25,17,21,51,42,3,27,24,2,23,8,20,16,35,45,12,15,52,39,53,62,56,31,33,7,4,29,59,40,64,47,6,46,18,48,57,32,50,28,44,1,43,14,34,9,5,26,11,10,58,38,54,61,60];
  let slot=302*192;
  for(const gate of order) for(let line=1;line<=6;line++) for(let color=1;color<=6;color++) for(let tone=1;tone<=6;tone++) for(let base=1;base<=5;base++) {
    const target=[gate,line,color,tone,base].join('.');
    assert.equal(longitudeToGateSubstructure((slot%69120)/192).fullCode,target);
    assert.equal(longitudeToGateSubstructure((slot%69120+0.999)/192).fullCode,target);
    slot++;
  }
});

test('七政区间：水星由疾转顺时其余星位同类，两个分支不能折成同一条', async () => {
  const input = {
    birth:{year:2024,month:3,day:22,hour:19,minute:51,second:31,latitude:39.9,longitude:116.4,timezone:8},
    range:{start:'2024-03-22T19:51:31+08:00',end:'2024-03-22T19:51:33+08:00'},
    currentTime:reference,question:'两个时刻有何变化？',
  };
  const result = await calculate('qizheng-range',input);
  const stars = result.data.branches.map(branch=>branch.first.stars.find(s=>s.key==='水')!);
  assert.equal(stars.length,2);
  const threshold=0.9856*1.25;
  assert.ok(stars[0].speedDegPerDay! > threshold && stars[1].speedDegPerDay! < threshold);
  assert.deepEqual(stars.map(s=>s.motionState),['疾','顺']);
  const repromptToken = await packRepromptToken(result);
  for (const reply of [result, await reprompt({repromptToken,currentTime:reference,question:input.question,prompt:{schools:['qintang','guolao']}},{promptProfile:'ultra-compact'})]) {
    const [first,second]=reply.prompt.text.split('【区间分支 2】');
    assert.match(first,/辰星\(水\)：[^\n]*·疾/);
    assert.match(second,/首秒19:51:32/);
    assert.match(second,/辰星\(水\)：[^\n]*·顺/);
  }
});
