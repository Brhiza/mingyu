import assert from 'node:assert/strict';
import test from 'node:test';
import { calculate, reprompt } from '../../src/core';
import { normalizeZhouyiResultPayload } from '../../src/app/hooks/zhouyi-result-payload';
import { calculateCivilMoonPhaseEvidence, calculateLunation, createAlmanacMoonPhaseReader } from '../../src/systems/astronomy/moon-phase-evidence';
import { buildBaziDynamicTriggers, formatBaziDynamicTriggers as format } from '../../src/systems/bazi/dynamic-triggers';
import { buildPillarFact, buildPillarFacts } from '../../src/systems/bazi/pillars';
import { flipHexagramLine, getHexagramById, getRelatedHexagrams, toBottomUpLines } from '../../src/systems/huangji/hexagram';
import { castYarrowLine } from '../../src/systems/liuyao/cast';
import { generateLiuyaoChart } from '../../src/systems/liuyao/chart';
import { calculateClassicalLongCount } from '../../src/systems/maya';
import { qizhengMoonPhase } from '../../src/systems/qizheng/moon-phase';
import { KP_249_TABLE, locateKpSubLord } from '../../src/systems/vedic/kp';
import { computeVedicPanchanga } from '../../src/systems/vedic/panchanga';
import { type VedicChartData } from '../../src/systems/vedic/adjudication';
import { isYangLine, selectChangePassages } from '../../src/systems/zhouyi-changes';
import { ensureZhouyiTextsLoaded } from '../../src/systems/zhouyi-text';
import { nasaPhases2100, principalPhaseYears } from './algorithm-phases';

test('六十四卦 × 六十四种动静组合，核对卦画、六爻本互变及主次取辞', async () => {
  const texts = new Map((await ensureZhouyiTextsLoaded()).map(h => [h.id, h]));
  assert.equal(texts.size, 64);
  const date = new Date('2026-06-15T04:00:00Z');
  const positions = [1, 2, 3, 4, 5, 6];
  for (const [id, original] of texts) {
    const base = getHexagramById(id)!;
    const bits = toBottomUpLines(base.binarySymbol);
    assert.deepEqual(positions.map(i => isYangLine(original, i) ? '1' : '0'), bits);
    const destinations = new Set<number>();
    let originalMain = 0;
    for (let mask = 0; mask < 64; mask++) {
      const moving = positions.filter(i => mask & (1 << (i - 1)));
      const fixed = positions.filter(i => !moving.includes(i));
      const changed = moving.reduce(flipHexagramLine, base);
      destinations.add(changed.id);
      const yaos = bits.map((bit, j) => bit === '1' ? (moving.includes(j + 1) ? 9 : 7) : (moving.includes(j + 1) ? 6 : 8));
      const chart = generateLiuyaoChart(date, { yaos, generation: { method: 'manual' } });
      assert.equal(chart.originalName, base.name);
      assert.equal(chart.interName, getRelatedHexagrams(base).mutual.name);
      assert.equal(chart.changedName, changed.name);
      const { primary, secondary } = selectChangePassages(original, texts.get(changed.id)!, [...moving].reverse());
      const count = moving.length;
      if (count === 3 && primary.hexagramId === id) originalMain++;
      const useOriginal = count < 3 || (count === 3 && moving.includes(1)) || (count === 6 && id <= 2);
      assert.equal(primary.hexagramId, useOriginal ? id : changed.id);
      assert.equal(primary.position, count === 1 || count === 2 ? moving.at(-1) : count === 4 || count === 5 ? fixed[0] : undefined);
      assert.equal(secondary?.position, count === 2 ? moving[0] : count === 4 ? fixed[1] : undefined);
      assert.equal(!!secondary, [2, 3, 4].includes(count));
      if (count === 3) assert.equal(secondary?.hexagramId, useOriginal ? changed.id : id);
      if (count === 6 && id <= 2) assert.equal(primary.label, id === 1 ? '用九' : '用六');
      for (const item of secondary ? [primary, secondary] : [primary]) {
        const source = texts.get(item.hexagramId)!;
        assert.equal(item.text, item.position ? source.yaos[item.position - 1].yaoCi : item.label === '卦辞' ? source.guaCi : source.yongCi);
      }
    }
    assert.equal(destinations.size, 64);
    assert.equal(originalMain, 10);
  }
});

test('周易取辞遵守输入约束，校核当位、正应、三变分界及存盘防篡改', async () => {
  const query = (id: number, movingLines: number[]) => ({ kind: 'hexagram', id, movingLines });
  const staticResult = await calculate('zhouyi', { query: query(63, []) });
  for (const prompt of [{ schools: ['geju'] }, { schools: ['yili', 'yili'] }, { schools: 'yili' }, { invalid: true }]) {
    const input = { query: query(63, []), prompt };
    assert.equal(normalizeZhouyiResultPayload(input), undefined);
    await assert.rejects(calculate('zhouyi', input));
  }
  assert.match(staticResult.prompt.text, /当位\[1、2、3、4、5、6\]/);
  assert.match(staticResult.prompt.text, /正应\[1-4、2-5、3-6\]/);
  assert.match((await calculate('zhouyi', { query: query(64, []) })).prompt.text, /当位\[无\]/);
  for (const [moving, dest, main] of [[[6, 1, 5], '雷风恒', '本卦'], [[2, 3, 4], '风雷益', '之卦']] as const) {
    const input = { query: query(1, [...moving]) };
    assert.ok(normalizeZhouyiResultPayload(input));
    const saved = JSON.parse(JSON.stringify(await calculate('zhouyi', input)));
    assert.equal(saved.data.result.change.changedName, dest);
    assert.equal(saved.data.result.change.primary.source, main);
    await reprompt({ method: 'zhouyi', result: saved, question: '核对' });
    saved.data.result.change.primary.text = '篡改';
    await assert.rejects(reprompt({ method: 'zhouyi', result: saved, question: '核对' }));
  }
  for (const invalid of [query(1, [0]), query(1, [7]), query(1, [1, 1]), query(1, [2.5]), { ...query(1, []), line: 1 }]) {
    assert.equal(normalizeZhouyiResultPayload({ query: invalid }), undefined);
    await assert.rejects(calculate('zhouyi', { query: invalid }));
  }
});

test('蓍草三变等可能余数模型的老阴、少阳、少阴、老阳权重为 1:5:7:3', () => {
  const counts = [0, 0, 0, 0];
  const residues = [1, 2, 3, 4];
  for (const a of residues) for (const b of residues) for (const c of residues) counts[castYarrowLine([a, b, c]).value - 6]++;
  assert.deepEqual(counts, [4, 20, 28, 12]);
});

test('KP 249 编号各区间及 2187 个细分区间逐一检查左右边界，星座分割不重排细分主', () => {
  assert.equal(KP_249_TABLE.length, 249);
  for (const s of KP_249_TABLE) {
    for (const x of [s.startDeg, s.endDeg - 1e-8]) {
      const p = locateKpSubLord(x);
      assert.equal(p.kpNumber, s.number);
      assert.equal(p.signIndex, Math.floor(x / 30));
      assert.ok(p.lon >= s.startDeg && p.lon < s.endDeg && p.signDeg >= 0 && p.signDeg < 30);
    }
  }
  const sequence = ['ketu', 'venus', 'sun', 'moon', 'mars', 'rahu', 'jupiter', 'saturn', 'mercury'];
  const years = [7, 20, 6, 10, 7, 18, 16, 19, 17];
  let cursor = 0;
  for (let star = 0; star < 27; star++) for (let i = 0; i < 9; i++) for (let j = 0; j < 9; j++) {
    const sub = (star + i) % 9;
    const part = (sub + j) % 9;
    const end = cursor + years[sub] * years[part];
    for (const x of [cursor / 1080, end / 1080 - 1e-8]) {
      const p = locateKpSubLord(x);
      assert.deepEqual([p.starLord, p.subLord, p.subSubLord], [sequence[star % 9], sequence[sub], sequence[part]]);
      assert.ok(p.lon >= cursor / 1080 && p.lon < end / 1080);
    }
    cursor = end;
  }
  assert.equal(cursor, 360 * 1080);
  assert.equal(locateKpSubLord(360).kpNumber, 1);
  assert.equal(locateKpSubLord(-1e-8).kpNumber, 249);
  assert.throws(() => locateKpSubLord(NaN));
});

test('印占月宿界与月日界均使用原始黄经，展示近界度数保留同一宿足', async () => {
  const result = await calculate('vedic', {
    question: '校核月宿', referenceTime: '2024-05-22T02:16:44Z',
    birth: { year: 2024, month: 5, day: 22, hour: 2, minute: 16, second: 44, latitude: 39.9, longitude: 0, timezone: 0 },
  });
  const d = result.data as VedicChartData;
  assert.equal(Number(d.grahas.moon.lon.toFixed(4)), 200);
  assert.equal(d.grahas.moon.lon, d.kp.grahas.moon.lon);
  assert.match(result.prompt.text, /天秤座19\.99997°.*独立宿（斯瓦蒂）4足/u);
  assert.ok(d.kp.grahas.moon.lon < 200);
  assert.equal(d.kp.grahas.moon.starLord, 'rahu');
  assert.deepEqual(d.grahas.moon.kp, d.kp.grahas.moon);
  for (let i = 0; i < 30; i++) for (const offset of [-1e-6, 0]) {
    const panchanga = computeVedicPanchanga(0, 12 * i + offset, 'sun');
    const state = panchanga.tithi;
    const day = offset === 0 ? i + 1 : i || 30;
    assert.equal(state.number, day);
    assert.equal(state.paksha === 'shukla', day <= 15);
    assert.equal(state.pakshaDay, (day - 1) % 15 + 1);
  }
});

for (const { year, first, minutes } of principalPhaseYears) {
  test(year + ' 年四正月相与美国海军天文台 UT 分钟表逐项对照', t => {
    const read = createAlmanacMoonPhaseReader();
    const offsets = minutes.map((minute, i) => {
      const expected = Date.UTC(year, 0, 1, 0, minute);
      const event = calculateCivilMoonPhaseEvidence(expected - 12 * 3600_000).nextPrincipalPhase;
      assert.equal(event.targetAngleDegrees, (first + 90 * i) % 360);
      const moon = calculateCivilMoonPhaseEvidence(event.utcTimestamp);
      const star = qizhengMoonPhase(event.utcTimestamp);
      assert.equal(moon.currentPrincipalPhase?.name, event.name);
      assert.equal(star.current?.name, event.name);
      assert.equal(read(event.utcTimestamp).current?.name, event.name);
      assert.equal(star.waxing, event.targetAngleDegrees < 180);
      assert.equal(moon.waxing, star.waxing);
      if (event.name === '朔') assert.equal(calculateLunation(moon).elapsedSeconds, 0);
      return Math.abs(event.utcTimestamp - expected) / 1000;
    });
    const mean = offsets.reduce((a, b) => a + b) / offsets.length;
    const peak = Math.max(...offsets);
    t.diagnostic(year + ' 年 ' + offsets.length + ' 次，平均绝对差 ' + mean.toFixed(2) + ' 秒，最大差 ' + peak + ' 秒，超过 60 秒的有 ' + offsets.filter(x => x > 60).length + ' 次');
    // 2100 年属远期预测，分别记录一分钟超限数及两分钟回归上限，不混入近代样本。
    assert.ok(peak <= (year === 2100 ? 120 : 60));
  });
}

test('2100 年四正月相同时核对 NASA 和 USNO 两份远期参考表', t => {
  const usno = principalPhaseYears.find(row => row.year === 2100)!;
  assert.equal(usno.first, 270);
  assert.equal(nasaPhases2100.length, usno.minutes.length);
  const offsets = nasaPhases2100.map((minute, i) => {
    const expected = Date.UTC(2100, 0, 1, 0, minute);
    const phase = calculateCivilMoonPhaseEvidence(expected - 12 * 3600000).nextPrincipalPhase;
    assert.equal(phase.targetAngleDegrees, (270 + 90 * i) % 360);
    assert.ok([1, 2].includes(usno.minutes[i] - minute));
    return Math.abs(phase.utcTimestamp - expected) / 1000;
  });
  t.diagnostic('NASA 平均绝对差 ' + (offsets.reduce((a,b) => a + b) / offsets.length).toFixed(2) + ' 秒，最大差 ' + Math.max(...offsets) + ' 秒');
  assert.ok(Math.max(...offsets) <= 60);
});

test('朔的发布秒按新周期计时，前后整秒、历法、黄历和七政口径一致', () => {
  const start = Date.parse('2024-04-08T18:20:50Z');
  const read = createAlmanacMoonPhaseReader();
  const next = Date.parse(calculateLunation(calculateCivilMoonPhaseEvidence(start)).nextNewMoonUtcDateTime);
  for (const t of [start, next]) for (const offset of [-1000, 0, 1000]) {
    const moon = calculateCivilMoonPhaseEvidence(t + offset);
    const cycle = calculateLunation(moon);
    const star = qizhengMoonPhase(t + offset);
    assert.equal(moon.waxing, offset >= 0);
    assert.equal(read(t + offset).waxing, moon.waxing);
    assert.equal(star.waxing, moon.waxing);
    assert.equal(cycle.elapsedSeconds + cycle.remainingSeconds, Math.round(cycle.lengthDays * 86400));
    assert.ok(cycle.elapsedFraction >= 0 && cycle.elapsedFraction < 1);
    if (offset < 0) assert.equal(cycle.remainingSeconds, 1);
    else assert.equal(cycle.elapsedSeconds, offset / 1000);
    if (offset === 0) {
      assert.equal(moon.currentPrincipalPhase?.name, '朔');
      assert.equal(moon.trueMoonAgeDays, 0);
      assert.equal(moon.approximateMoonAgeDays, 0);
      assert.equal(star.approximateMoonAgeDays, 0);
    }
  }
});

test('历法接口保留临朔的黄经差，缺字段须重排，新字段篡改被拒绝', async () => {
  const result = await calculate('calendar', { calendar: { kind: 'moon-phase', at: '2024-04-08T18:20:49Z' } });
  assert.match(result.prompt.text, /黄经差 359\.99/);
  assert.doesNotMatch(result.prompt.text, /已过 100/);
  const saved = JSON.parse(JSON.stringify(result));
  saved.data.result.lunation.remainingSeconds = 20;
  await assert.rejects(reprompt({ method: 'calendar', result: saved, question: '核对' }));
  delete saved.data.result.lunation;
  await assert.rejects(reprompt({ method: 'calendar', result: saved, question: '核对' }), { code: 'REPROMPT_SNAPSHOT_TAMPERED', message: /重新排盘/ });
  const refreshed = await reprompt({ method: 'calendar', result, question: '核对' });
  assert.match(refreshed.prompt.text, /下一朔/);
});

test('GMT 584283 古典历轮穷举 18980 日，含闰日及 52 个五日 Wayeb', () => {
  const at = (i: number) => {
    const d = new Date(Date.UTC(2012, 11, 21 + i));
    return calculateClassicalLongCount({ year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() });
  };
  const first = at(0);
  assert.equal(first.longCountText, '13.0.0.0.0');
  assert.equal(first.calendarRound.label, '4 Ahau 3 K’ank’in');
  const labels = new Set<string>();
  let wayeb = 0;
  for (let i = 0; i < 18980; i++) {
    const { haab, calendarRound, jdn } = at(i);
    assert.equal(jdn, first.jdn + i);
    assert.equal(haab.dayOfYear, (first.haab.dayOfYear - 1 + i) % 365 + 1);
    if (haab.isWayeb) { assert.ok(haab.day < 5); wayeb++; }
    labels.add(calendarRound.label);
  }
  assert.equal(labels.size, 18980);
  assert.equal(wayeb, 260);
  assert.equal(at(18980).calendarRound.label, first.calendarRound.label);
  assert.equal(at(18980).date, first.calendarRound.nextDate);
});

test('三合齐局以原局月令、当层透干和冲支逐层判断，流月不能改变流年', () => {
  const natal = buildPillarFacts({ year: '甲寅', month: '戊午', day: '乙卯', hour: '己未' });
  const dayun = buildPillarFact('庚戌', '乙'), year = buildPillarFact('丙午', '乙'), month = buildPillarFact('甲子', '乙');
  const all = buildBaziDynamicTriggers(natal, { dayun, year, month });
  assert.equal(format(all, 0), format(buildBaziDynamicTriggers(natal, { dayun }), 0));
  assert.equal(format(all, 1), format(buildBaziDynamicTriggers(natal, { dayun, year }), 1));
  assert.match(format(all, 0), /得令未透/);
  assert.match(format(all, 1), /得令透干，成化候选/);
  assert.match(format(all, 2), /齐局逢冲/);
  assert.doesNotMatch(format(all, 2), /半合/);
});

test('运年共补三刑，刑库与冲库保留各自依据，不重复计冲', () => {
  const natal = buildPillarFacts({ year: '甲子', month: '丙寅', day: '甲辰', hour: '乙丑' });
  const dayun = buildPillarFact('戊戌', '甲'), year = buildPillarFact('己未', '甲');
  const all = buildBaziDynamicTriggers(natal, { dayun, year });
  const store = all.storehouseClashes.find(item => item.position === 'hour')!;
  assert.equal(store.layer, 'year');
  assert.deepEqual(store.contributions.map(item => item.relation), ['相刑', '六冲']);
  assert.notEqual(store.clashSeverity, '过冲损根');
  assert.equal(all.triplePunishments.length, 1);
  assert.ok(!format(all, 0).includes(all.triplePunishments[0].label));
  assert.ok(format(all, 1).includes(all.triplePunishments[0].label));
  assert.equal(format(all, 0), format(buildBaziDynamicTriggers(natal, { dayun }), 0));
});
