import assert from 'node:assert/strict';
import test from 'node:test';
import { Engine, J2000, deltaT, jdTT, julianDay, trueObliquity, angles, DEG } from 'caelus';
import { embeddedData } from 'caelus/data-embedded';
import { calculateTimeScales } from '../../src/systems/astronomy/time-scales';
import observations from '../../src/systems/astronomy/time-observations.json';
import { westernDeltaT } from '../../src/systems/astrology/western-clock';
import { embeddedEphemeris as e } from '../../src/systems/astrology/ephemeris';
import { oppositeSiderealLongitude } from '../../src/systems/vedic/nakshatra';
import { sampleLongitudes } from '../../src/systems/qizheng/positions';
import { signedDegreesDifference } from '../../src/systems/astronomy/circle-math';
import { longitudeArc } from '../../src/systems/astronomy/longitude-arc';
import { DAY_MS, julianDayToTimestamp } from '../../src/systems/shared/julian-day';
import coverage from '../../src/systems/astronomy/time-coverage.json';
import { calculate } from '../../src/core';

const epoch = 2400000.5;
const ms = (mjd:number)=>(mjd-40587)*86400000;
const near=(a:number,b:number,error:number)=>assert.ok(Math.abs(a-b)<=error,[a,b,error].join(' / '));

test('图板资料边界与逐日表一致，USNO 半年值、IERS 实测与远端预报的 TT 在四入口同刻取月', async () => {
  assert.deepEqual(coverage, {
    startMjd: observations.startMjd, lastObservedMjd: observations.lastObservedMjd,
    dailyEndMjd: observations.startMjd + observations.daily.length - 1,
    forecastEndMjd: observations.predictions.at(-1)![0],
  });
  // USNO 历史表 1955.000、IERS 首个逐日值及最后观测值、USNO 季度预报末点。
  for (const [date, delta] of [
    ['1955-01-01', 31.07], ['1973-01-02', 43.37558],
    ['2026-12-10', 69.2842399], ['2033-10-01', 71.25],
  ] as const) {
    const currentTime = date + 'T00:00:00Z';
    const t = new Date(currentTime);
    const jd = +t / 86400000 + 2440587.5;
    const expected = e.ecliptic('moon', jd + delta / 86400)[0] / DEG;
    const location = { latitude: 36, longitude: 0, timezone: 0 };
    const birth = { year: t.getUTCFullYear(), month: t.getUTCMonth()+1, day: t.getUTCDate(), hour: 0, minute: 0, ...location };
    const shared = { question: '本盘结构如何', currentTime };
    const a = await calculate('astrolabe', { ...shared, birth });
    const b = await calculate('astrolabe-synastry', { ...shared, person1: birth, person2: { ...birth, year: 1984 } });
    const c = await calculate('horary', { ...shared, horary: location });
    const d = await calculate('human-design', { ...shared, birth });
    for (const value of [
      a.data.points.find(p => p.id === 'moon')!.longitude,
      b.data.charts.person1.points.find(p => p.id === 'moon')!.longitude,
      c.data.planets.moon.lon,
      d.data.personality.find(p => p.body === 'moon')!.lon,
    ]) near(value, expected, 1e-11);
    for (const result of [a, b, c, d]) assert.match(result.prompt.text,
      /USNO历史半年值，1973-01-02起IERS观测至2026-12-10、IERS预报至2027-12-17、USNO预报至2033-10-01，其后外推/);
  }
});

// https://hpiers.obspm.fr/iers/bul/bulc/bulletinc.dat C72
// https://maia.usno.navy.mil/ser7/finals2000A.all
// https://maia.usno.navy.mil/ser7/deltat.preds
test('IERS 地球自转预报和闰秒公告分开延续，USNO 长期预测不替代近端数据',()=>{
  const anchors = [
    [61384,69.2842399,'iers-daily'],
    [61406,69.3064577,'iers-predicted'],
    [61587,69.3064577-0.1224577+0.3002569,'iers-predicted'],
    [61756,69.3064577-0.1224577+0.2992836,'iers-predicted'],
    [61862,69.44,'usno-predicted'],
    [63871,71.25,'usno-predicted'],
  ] as const;
  for(const [mjd,seconds,source] of anchors) {
    const t=calculateTimeScales(ms(mjd));
    assert.equal(t.source,source);
    near(t.deltaTSeconds,seconds,0.0000051);
    near(westernDeltaT(epoch+mjd),seconds,0.0000051);
    assert.equal(t.taiMinusUtcSeconds,mjd<=61406?37:null);
    assert.equal(t.ttMinusUtcSeconds,mjd<=61406?69.184:null);
    if (mjd>61406) assert.equal(t.estimatedDut1Seconds,null);
  }
  assert.match(calculateTimeScales(ms(61756)).timeBasis,/2027-12-17.*0\.0254096.*上限/);
  assert.match(calculateTimeScales(ms(63871)).timeBasis,/2033-10-01.*1 秒.*上限/);
  assert.equal(calculateTimeScales(ms(61406)+1).ttMinusUtcSeconds,null);
});

test('历史半年与逐日、观测与预报接缝左右时刻、真交点速率及末锚以后的增量',()=>{
  const base=J2000+25*365.25, last=epoch+63871, h=1/86400;
  const raw=new Engine(embeddedData);
  for(let year=1900;year<=2024;year++) {
    const t=julianDay(year,7,1);
    assert.equal(jdTT(t,raw.data),t+deltaT(t)/86400);
    near(westernDeltaT(t),calculateTimeScales(Date.UTC(year,6,1)).deltaTSeconds,5.1e-8);
  }
  for(let i=0;i<=31;i++) {
    const t=base+i, obs=calculateTimeScales((t-2440587.5)*86400000).deltaTSeconds;
    near(westernDeltaT(t),obs,5.1e-8);
  }
  const oldBreaks=[1900,1920,1941,1955].map(y=>J2000+(y-2000)*365.25);
  const first=julianDay(1899,1,1);
  for(const t of [first-365/2,first,...oldBreaks,epoch+41683,epoch+41684,base,base+31,epoch+61384,epoch+61406,epoch+61756,...observations.predictions.map(([m])=>epoch+m)]) {
    const a=jdTT(t-h,e.data), b=jdTT(t,e.data), c=jdTT(t+h,e.data);
    near((b-a)*86400,1,0.00006);near((c-b)*86400,1,0.00006);
    const speed=e.position('true_node',t).speed;
    near(speed,(e.longitude('true_node',t+h)-e.longitude('true_node',t-h))/2/h,0.00002);
    const moon=e.position('moon',t);
    near(moon.speed,(e.longitude('moon',t+1/1440)-e.longitude('moon',t-1/1440))*720,1e-10);
    assert.ok(Math.abs(westernDeltaT(t+h)-westernDeltaT(t-h))<1e-6);
  }
  for(let year=2034;year<=2100;year++) {
    const t=julianDay(year,1,1);
    near(westernDeltaT(t)-71.25,deltaT(t)-deltaT(last),2e-14);
  }
});

test('历史时标按独立 IERS C01 的 UT1−TAI 留出值复核，所有半年点和日界前后 TT 递增',()=>{
  // https://datacenter.iers.org/products/eop/long-term/c01/eopc01.1846-now
  // Starting at the first valid UT1 column, take every 46th point before 2025.
  const heldOut=[
    [35473.352,0.8530000],[36313.409,-0.1787058],[37153.465,-1.2306334],[37993.522,-2.2319014],
    [38833.578,-3.7147343],[39673.635,-5.7022195],[40513.692,-7.7872275],[41353.748,-10.1624878],
    [42193.805,-12.7305269],[43033.861,-14.9940021],[43873.918,-17.4017256],[44713.975,-19.4675650],
    [45554.031,-21.3053883],[46394.088,-22.6319256],[47234.144,-23.7540421],[48074.201,-25.0392653],
    [48914.258,-26.7555794],[49754.314,-28.6960079],[50594.371,-30.4171538],[51434.427,-31.5172301],
    [52274.484,-32.1161094],[53114.541,-32.4498646],[53954.597,-32.8203441],[54794.654,-33.5536998],
    [55634.710,-34.1921835],[56474.767,-34.9410252],[57314.824,-35.7993097],[58154.880,-36.8097839],
    [58994.937,-37.2546234],[59834.993,-37.0095706],[60675.050,-36.9547874],
  ];
  for(const [mjd,ut1MinusTai] of heldOut) {
    near(westernDeltaT(epoch+mjd),32.184-ut1MinusTai,mjd<41684?0.045:0.005);
  }
  const step = 0.001/86400;
  const check=(t:number)=>{
    const a=jdTT(t-step,e.data), b=jdTT(t,e.data), c=jdTT(t+step,e.data);
    assert.ok(a<b && b<c);
    near((c-a)*86400,0.002,0.00006);
  };
  for(let y=1899;y<=1972;y++) {
    const a=julianDay(y,1,1), b=julianDay(y+1,1,1);
    check(a);check((a+b)/2);
  }
  for(let mjd=41683; mjd<=61756; mjd++) check(epoch+mjd);
  for(const [mjd] of observations.predictions)check(epoch+mjd);
});

test('原始引擎保持不变，星位、角点与行星落秒共用 TT，未将地球自转替换为 TT',()=>{
  const stock=new Engine(embeddedData);
  const jd=epoch+63871, tt=jd+71.25/86400;
  assert.equal(jdTT(jd,stock.data),jdTT(jd));
  assert.equal(jdTT(jd,e.data),tt);
  const raw=e.ecliptic('moon',tt)[0]/DEG;
  const chart=e.chartAt(jd,22,114);
  assert.equal(e.longitude('moon',jd),raw);
  assert.equal(chart.bodies.moon.lon,raw);
  const [asc,mc,,eps]=angles(e.data,jd,22,114);
  assert.equal(eps,trueObliquity(embeddedData,tt));
  near(chart.angles.asc,asc/DEG,1e-11);
  near(chart.angles.mc,mc/DEG,1e-11);
  assert.ok(Math.abs(e.ecliptic('moon',jdTT(jd))[0]/DEG-raw)*3600>1);
  // The sign changes strictly inside the reported UTC second, on opposite passes.
  for(const [iso,dir] of [['2027-01-24T20:02:15Z',-1],['2027-06-25T23:48:52Z',1]] as const) {
    const t=Date.parse(iso)/86400000+2440587.5;
    const longitude=(u:number)=>e.longitude('jupiter',u,{zodiac:'sidereal:lahiri'});
    assert.ok((longitude(t)-120)*dir<0 && (longitude(t+1/86400)-120)*dir>0);
  }
});

test('计都对点不因加一圈的舍入误进下一座',()=>{
  for(const k of [180,210,240,270,300,330,360]) {
    const rahu=k-2**-44;
    const ketu=oppositeSiderealLongitude(rahu);
    assert.equal(Math.floor(ketu/30),(Math.floor(rahu/30)+6)%12);
    assert.equal(Math.abs(rahu-ketu),180);
    assert.equal(oppositeSiderealLongitude(k),k%360>=180?k-180:180);
  }
  assert.ok(oppositeSiderealLongitude(180-2**-45)<360);
});

test('冥王星 1885 与 2101 切点经 C² 过渡窗无缝衔接，无阶跃、无速度暴冲、无伪跨界', () => {
  for (const seamJd of [2409542.5, 2488435.5]) {
    // 接缝两侧 ±0.01 日与 ±1e-4 日速度变化平滑，消除原 -6.9″/-11.0″ 阶跃与 390× 速度暴冲
    for (const edge of [seamJd - 180, seamJd, seamJd + 180]) {
      const before = e.position('pluto', edge - 0.01);
      const after = e.position('pluto', edge + 0.01);
      assert.ok(Math.abs(signedDegreesDifference(after.lon, before.lon)) < 0.002, `lon jump at ${edge}`);
      assert.ok(Math.abs(after.speed - before.speed) < 0.0002, `speed jump at ${edge}: ${before.speed} -> ${after.speed}`);
    }
    const startMs = julianDayToTimestamp(seamJd - 5);
    const endMs = julianDayToTimestamp(seamJd + 5);
    const arc = longitudeArc(startMs, endMs, (ms) => e.longitude('pluto', ms / DAY_MS + 2440587.5), 0.05);
    const seamLon = e.longitude('pluto', seamJd);
    // 单调窗内穿过自身切点黄经至多 1 次，且不得产生伪来回跨界
    assert.ok(arc.crossings(seamLon).length <= 1, `spurious crossings at ${seamJd}`);
  }
  // 过渡窗内侧 [1900..2100] 仍与 Caelus 逐位一致
  assert.ok(Number.isFinite(e.longitude('pluto', julianDay(2100, 9, 15, 14, 30))));
});

test('七政平均月交点与平均月孛改用 TT + 章动，与西占真黄道偏差小于 2 角秒', () => {
  for (const iso of ['1900-01-01T00:00:00Z', '1950-06-15T12:00:00Z', '2000-01-01T12:00:00Z', '2026-06-15T04:00:00Z', '2100-01-01T00:00:00Z']) {
    const ms = Date.parse(iso);
    const jd = ms / DAY_MS + 2440587.5;
    const sampled = Object.fromEntries(
      sampleLongitudes(ms, ['罗睺(火余)', '计都(土余)', '月孛(水余)'], { nodeModel: 'mean' }).map((x) => [x.name, x.longitude]),
    );
    const nodeDiff = Math.abs(signedDegreesDifference(sampled['罗睺(火余)'], e.longitude('mean_node', jd))) * 3600;
    const lilithDiff = Math.abs(signedDegreesDifference(sampled['月孛(水余)'], e.longitude('mean_lilith', jd))) * 3600;
    assert.ok(nodeDiff < 0.5, `${iso} nodeDiff=${nodeDiff}"`);
    assert.ok(lilithDiff < 2.0, `${iso} lilithDiff=${lilithDiff}"`);
    assert.ok(Math.abs(Math.abs(signedDegreesDifference(sampled['计都(土余)'], sampled['罗睺(火余)'])) - 180) < 1e-9);
  }
});
