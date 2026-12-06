import assert from 'node:assert/strict';
import test from 'node:test';
import { SolarDay, SolarTerm } from 'tyme4ts';
import { calculate, reprompt } from '../../src/core';
import { getTrueSolarDayHour, projectTrueSolarClock } from '../../src/systems/shared/divination-clock';
import { getSolarTermBoundaries, getUtcSolarTermTimestamp } from '../../src/systems/calendar';
import { resolveCalendar } from '../../src/systems/huangji/datetime';
import { createLunarDateReader } from '../../src/systems/lunar-calendar';
import { createLunarDateReader as createZiweiLunarReader } from '../../src/systems/ziwei/calendar';
import { resolveNumberMethod, resolveSoundMethod, resolveTimeMethod } from '../../src/systems/meihua/methods';
import { generateQimen } from '../../src/systems/qimen/chart';
import { arrangeJiuGongGe, getZhiFuZhiShiByGanZhi } from '../../src/systems/qimen/layout';
import { buildPillarFacts, calculateBaziPillars } from '../../src/systems/bazi/pillars';
import { calculateBaziShensha } from '../../src/systems/bazi/shensha';
import { buildDayMasterStrength } from '../../src/systems/bazi/strength';
import { buildTransformation } from '../../src/systems/bazi/transformation';
import { buildShenShaFacts } from '../../src/systems/liuren/shensha';

const request = { question: '事务如何推进？', currentTime: '2024-02-10T04:00:00Z' };
const iso = (timestamp: number) => new Date(timestamp).toISOString();

test('真太阳钟表只应用经度与均时差，并分开子初时柱和午夜日柱', () => {
  const utc = Date.parse('2024-02-09T20:00:00Z');
  const clock = projectTrueSolarClock(utc, 60, -0.5);
  assert.deepEqual(clock, {
    clockTimestamp: Date.parse('2024-02-09T23:59:30Z'),
    year: 2024, month: 2, day: 9, hour: 23, minute: 59, second: 30,
  });
  assert.deepEqual(getTrueSolarDayHour(clock), { day: '甲辰', hour: '甲子' });
  assert.deepEqual(getTrueSolarDayHour(clock, '00:00'), { day: '癸卯', hour: '甲子' });
  assert.equal(projectTrueSolarClock(utc, 60, 0).day, 10);
});

test('六爻真太阳时的手工卦、范围干支和农历背景独立于民用时区', async () => {
  const start = request.currentTime, end = '2024-02-10T06:00:00Z';
  const settings = { method: 'manual', yaos: [6, 7, 8, 9, 7, 8], timeStandard: 'true-solar', longitude: 0 };
  const results = await Promise.all([480, 0].map(async (timezoneOffsetMinutes) => {
    const liuyao = { ...settings, timezoneOffsetMinutes };
    const single = await calculate('liuyao', { ...request, divinationTime: start, liuyao });
    const range = await calculate('liuyao', { ...request, range: { start, end }, liuyao });
    assert.equal(single.data.ganzhi.hour, '丙寅');
    assert.deepEqual(range.data.branches[0].data.ganzhi, single.data.ganzhi);
    assert.deepEqual(range.data.branches[0].data.yaoArray, single.data.yaoArray);
    assert.equal(range.data.branches[0].background.lunar.day, 1);
    assert.equal(range.data.branches.length, 2);
    return range.data.branches.map(({ startTimestamp, endTimestamp, background, data }: any) =>
      ({ startTimestamp, endTimestamp, background, ganzhi: data.ganzhi, yaos: data.yaoArray }));
  }));
  assert.deepEqual(results[0], results[1]);
});

test('连续 JD 在古代立春交节秒更新上下界和皇极月日序', () => {
  const term = SolarTerm.fromIndex(1500, 3);
  const boundary = Date.parse('1500-02-04T04:12:43Z');
  assert.equal(term.getJulianDay().getSolarTime().getDay(), 26);
  assert.equal(getUtcSolarTermTimestamp(term), boundary);
  for (const delta of [-1000, 0, 1000]) {
    const timestamp = boundary + delta;
    const { active, next } = getSolarTermBoundaries(timestamp);
    const chart = resolveCalendar(new Date(timestamp));
    assert.equal(active?.term.getName(), delta < 0 ? '大寒' : '立春');
    assert.equal(next?.term.getName(), delta < 0 ? '立春' : '雨水');
    assert.equal(chart.activeSolarTerm, active?.term.getName());
    if (delta >= 0) assert.equal(chart.actualDayInSolarTerm, 1);
  }
  assert.equal(getSolarTermBoundaries(boundary - 1000, 'jie').next?.utcTimestamp, boundary);
  assert.equal(getSolarTermBoundaries(boundary + 86_400_000).active?.utcTimestamp, boundary);
  assert.equal(resolveCalendar(new Date(boundary + 86_400_000)).actualDayInSolarTerm, 2);
});

test('太乙公元一年冬至的前秒、当秒和后秒共用二至起积', async () => {
  const boundary = Date.parse('0001-12-23T00:19:28Z');
  const charts = await Promise.all([-1000, 0, 1000].map(async (delta) =>
    (await calculate('taiyi', { ...request, taiyi: { scope: 'hour', date: iso(boundary + delta) } })).data.chart));
  assert.deepEqual(charts.map((chart) => [chart.yinYang, chart.hourDirectGate.solstice, chart.hourDirectGate.gate]), [
    ['阴遁', '夏至', '杜门'], ['阳遁', '冬至', '开门'], ['阳遁', '冬至', '开门'],
  ]);
  for (const chart of charts.slice(1)) {
    assert.equal(chart.hourDirectGate.startTimestamp, boundary);
    assert.equal(iso(chart.hourDirectGate.startUtcTimestamp), '0001-12-21T00:19:28.000Z');
    assert.equal(chart.hourDirectGate.accumulatedHours, 1);
  }
  const range = await calculate('taiyi', { ...request, taiyi: { scope: 'hour' },
    range: { start: iso(boundary - 1000), end: iso(boundary + 2000) } });
  assert.deepEqual(range.data.branches.map((branch: any) => [branch.startTimestamp, branch.chart.yinYang]),
    [[boundary - 1000, '阴遁'], [boundary, '阳遁']]);
});

test('中立农历读取保留闰月、年界和紫微兼容入口，梅花按农历年支取数', async () => {
  assert.equal(createZiweiLunarReader, createLunarDateReader);
  const read = createLunarDateReader();
  const dates = [[2023, 3, 22], [2023, 3, 23], [2023, 4, 20], [2024, 2, 9], [2024, 2, 10]] as const;
  assert.deepEqual(dates.map(([year, month, day]) => {
    const lunar = read(SolarDay.fromYmd(year, month, day));
    return [lunar.year, lunar.signedMonth, lunar.day, lunar.monthLength];
  }), [[2023, -2, 1, 29], [2023, -2, 2, 29], [2023, 3, 1, 29], [2023, 12, 30, 30], [2024, 1, 1, 29]]);
  const before = resolveTimeMethod({ year: '甲辰', month: '丙寅', day: '癸卯', hour: '戊午' }, SolarDay.fromYmd(2024, 2, 9));
  assert.equal(before.calculation.yearZhi, '卯');
  for (const [day, branch] of [[9, '卯'], [10, '辰']] as const) {
    const result = await calculate('meihua', { ...request, currentTime: `2024-02-${day.toString().padStart(2, '0')}T04:00:00Z` });
    assert.equal(result.data.calculation.yearZhi, branch);
  }
});

test('梅花数字和声音的安全整数边界逐项取余，保留精确求和留痕', () => {
  for (const value of [7, Number.MAX_SAFE_INTEGER - 12, Number.MAX_SAFE_INTEGER - 1, Number.MAX_SAFE_INTEGER]) {
    for (const [index, branch] of [...'子丑寅卯辰巳午未申酉戌亥'].entries()) {
      const timeIndex = index + 1;
      const sum = BigInt(value) + BigInt(timeIndex);
      const number = resolveNumberMethod(value, branch);
      const sound = resolveSoundMethod(value, branch);
      assert.equal(number.lowerTrigramIndex, timeIndex % 8 || 8);
      assert.equal(sound.lowerTrigramIndex, Number(sum % 8n) || 8);
      for (const result of [number, sound]) {
        assert.equal(result.upperTrigramIndex, value % 8 || 8);
        assert.equal(result.movingYaoIndex, Number(sum % 6n) || 6);
        assert.equal(result.calculation.totalWithTimeExact ?? String(result.calculation.totalWithTime), sum.toString());
      }
    }
  }
});

test('奇门甲戌值使死门从坤二起暗己，并跟随中五寄宫和全飞盘', () => {
  const chart = generateQimen(new Date('2024-01-01T12:00:00Z'));
  assert.equal(chart.ganzhi.hour, '甲戌');
  assert.equal(chart.zhiShi, '死门');
  const gate = chart.jiuGongGe.find((palace) => palace.renPan.door === chart.zhiShi);
  assert.equal(gate?.gong, 2);
  assert.deepEqual(gate.anGan, { stem: '己', method: 'zhishi-fly' });
  assert.equal(new Set(chart.jiuGongGe.map((palace) => palace.anGan.stem)).size, 9);
  for (const [method, center, flight, expected] of [
    ['zhuanpan', 'kun2', 'star-only', 2],
    ['zhuanpan', 'yang-gen8-yin-kun2', 'star-only', 8],
    ['feipan', 'kun2', 'all-fly', 5],
  ] as const) {
    const { zhiFu, zhiShi } = getZhiFuZhiShiByGanZhi('甲戌', { isYangDun: true, juShu: 4 }, center);
    const layout = arrangeJiuGongGe(true, 4, zhiFu, zhiShi, { hour: '甲戌' }, method, center, flight);
    assert.equal(layout[expected - 1].renPan.door, zhiShi);
    assert.equal(layout[expected - 1].anGan.stem, '己');
  }
  const yin = arrangeJiuGongGe(false, 3, '天芮', '死门', { hour: '甲戌' });
  assert.equal(yin[1].anGan.stem, '己');
  assert.equal(yin[0].anGan.stem, '庚');
});

test('奇门建除与同盘立春和子初换日同步', () => {
  const snapshots = [
    ['2024-02-04T08:27:06Z', '乙丑', '戊戌', '收'],
    ['2024-02-04T08:27:07Z', '丙寅', '戊戌', '成'],
    ['2024-02-04T14:59:59Z', '丙寅', '戊戌', '成'],
    ['2024-02-04T15:00:00Z', '丙寅', '己亥', '收'],
  ];
  for (const [date, month, day, officer] of snapshots) {
    const chart = generateQimen(new Date(date));
    assert.deepEqual([chart.ganzhi.month, chart.ganzhi.day, chart.seasonality?.dayOfficer], [month, day, officer]);
  }
});

test('八字同一土行设置贯通日柱、根气、转化与神煞', async () => {
  const birth = { year: 2000, month: 1, day: 1, timezone: 8, clock: { kind: 'exact', hour: 12, minute: 0, second: 0 } } as const;
  for (const [earthRule, dayStage, hiddenStage, blade] of [
    ['follow-fire', '帝旺', '临官', '午'], ['follow-water', '胎', '绝', '子'], ['independent', '帝旺', '帝旺', '午'],
  ] as const) {
    const chart = await calculateBaziPillars(birth, undefined, { earthRule });
    assert.equal(chart.pillars.day.ganZhi, '戊午');
    assert.equal(chart.pillars.day.lifeStage, dayStage);
    assert.equal(chart.strength.roots.find((root) => root.position === 'day' && root.stem === '己')?.stage, hiddenStage);
    assert.deepEqual([...new Set(chart.shensha.entries.filter((hit) => hit.name === '羊刃').map((hit) => hit.target))], [blade]);
  }
  const pillars = buildPillarFacts({ year: '戊寅', month: '癸巳', day: '戊午', hour: '壬申' }, 'follow-water');
  const strength = buildDayMasterStrength(pillars, '丙');
  assert.deepEqual(buildTransformation(pillars, strength)?.dayRoots, strength.roots);
  const shensha = calculateBaziShensha(pillars, undefined, undefined, { shenshaBaseMode: 'day-only', xueTangMode: 'stem-changsheng' });
  assert.deepEqual(shensha.entries.filter((hit) => hit.name === '学堂').map((hit) => hit.target), ['申']);
  assert.deepEqual(shensha.entries.filter((hit) => hit.name === '禄神').map((hit) => hit.target), ['巳']);
});

test('紫微生日换岁与春节换流年的交集独立标示流年及四化', async () => {
  const referenceTime = '2024-02-01T04:00:00Z';
  const result = await calculate('ziwei', { ...request, referenceTime, gender: 'male', includeTimeline: true,
    birth: { year: 1990, month: 6, day: 1, timezone: 8, clock: { kind: 'exact', hour: 12, minute: 0, second: 0 } },
    rules: { ageDivide: 'birthday', horoscopeDivide: 'normal' } });
  const rows = result.data.reference.yearlyTimeline;
  const current = rows.filter((row: any) => row.isReferenceInterval);
  assert.deepEqual(current.map((row: any) => [row.age, row.solarYear, row.ganZhi]), [[34, 2023, '癸卯']]);
  const year35 = rows.filter((row: any) => row.age === 35);
  assert.deepEqual(year35.map((row: any) => [row.solarYear, row.ganZhi, row.mutagen]), [
    [2024, '甲辰', ['廉贞', '破军', '武曲', '太阳']], [2025, '乙巳', ['天机', '天梁', '紫微', '太阴']],
  ]);
  assert.deepEqual(year35.map((row: any) => [iso(row.startTimestamp), iso(row.endTimestamp), row.endExclusive]), [
    ['2024-05-31T16:00:00.000Z', '2025-01-28T15:00:00.000Z', true],
    ['2025-01-28T15:00:00.000Z', '2025-05-31T16:00:00.000Z', true],
  ]);
  assert.match(result.prompt.text, /2024年（虚岁35）甲辰/);
  assert.match(result.prompt.text, /2025年（虚岁35）乙巳/);
});

test('紫微立春换流年可在同一农历虚岁中切出交节秒', async () => {
  const boundary = Date.parse('2024-02-04T08:27:07Z');
  const base = { ...request, gender: 'male', includeTimeline: true,
    birth: { year: 1990, month: 6, day: 1, timezone: 8, clock: { kind: 'exact', hour: 12, minute: 0, second: 0 } },
    rules: { ageDivide: 'normal', horoscopeDivide: 'exact' } };
  for (const delta of [-1000, 0]) {
    const { data } = await calculate('ziwei', { ...base, referenceTime: iso(boundary + delta) });
    const current = data.reference.yearlyTimeline.find((row: any) => row.isReferenceInterval);
    assert.equal(current.age, 34);
    assert.equal(current.ganZhi, delta < 0 ? '癸卯' : '甲辰');
    assert.equal(delta < 0 ? current.endTimestamp : current.startTimestamp, boundary);
  }
});

test('大六壬月德取德庆课天干，逐月表的巳落点单独注明', () => {
  const months = [...'寅卯辰巳午未申酉戌亥子丑'];
  for (const [index, month] of months.entries()) {
    const [fact, ...rest] = buildShenShaFacts(month, '子', '甲').filter((item) => item.name === '月德');
    assert.equal(rest.length, 0);
    assert.equal(fact.target, '丙甲壬庚'[index % 4]);
    assert.equal(fact.targetType, '天干');
    assert.deepEqual(fact.sources, ['《六壬大全》卷八“德庆课”月德诀']);
    assert.match(fact.rule, /卷一逐月表正月巳为地支读法/);
  }
});

test('梅花公开入口支持最大安全整数数字与声音起卦并保持证据完整与追问一致', async () => {
  for (const [subKey, payload] of [
    ['number', { number: Number.MAX_SAFE_INTEGER }],
    ['sound', { soundCount: Number.MAX_SAFE_INTEGER }],
  ] as const) {
    const res = await calculate('meihua', {
      question: '此事可行否？',
      divinationTime: '2024-02-10T04:00:00Z',
      meihua: { method: subKey, ...payload },
    });
    assert.equal(res.data.calculation.totalWithTime, undefined);
    assert.match(String(res.data.calculation.totalWithTimeExact), /^\d+$/);
    const followed = await reprompt({ method: 'meihua', question: '再确认一次', result: res });
    assert.match(followed.prompt.text, /取数/);
  }
});

test('奇门追问核验暗干存在且与盘面一致', async () => {
  const res = await calculate('qimen', {
    question: '明日出行如何？',
    divinationTime: '2024-01-01T12:00:00Z',
  });
  const legacySaved = {
    ...res,
    data: {
      ...res.data,
      jiuGongGe: res.data.jiuGongGe.map((palace: Record<string, unknown>) => {
        const { anGan: _anGan, ...rest } = palace;
        return rest;
      }),
    },
  };
  const ok = await reprompt({ method: 'qimen', question: '再问方位', result: res });
  await assert.rejects(reprompt({ method: 'qimen', question: '再问方位', result: legacySaved }), { code: 'REPROMPT_SNAPSHOT_TAMPERED' });
  assert.match(ok.prompt.text, /甲戌/);
  const tampered = {
    ...res,
    data: {
      ...res.data,
      jiuGongGe: res.data.jiuGongGe.map((palace: Record<string, unknown>, idx: number) =>
        idx === 1 ? { ...palace, anGan: { stem: '戊', method: 'zhishi-fly' } } : palace,
      ),
    },
  };
  await assert.rejects(
    reprompt({ method: 'qimen', question: '篡改后', result: tampered }),
    /奇门盘面与起局时间和排盘设置不一致/,
  );
});
