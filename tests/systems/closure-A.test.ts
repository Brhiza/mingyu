import assert from 'node:assert/strict';
import test from 'node:test';
import { calculate, reprompt } from '../../src/core';
import { getBaziFlowMonths, getFlowDayHoursForDay, getFlowMonthDays } from '../../src/systems/bazi/flow-calendar';
import { flowYearAtBeijingInstant, getBaziFortuneYearStart, type BaziFlowRules } from '../../src/systems/bazi/flow-boundaries';
import { calculateBaziPillars } from '../../src/systems/bazi/pillars';
import { calculateBaziFortune, locateBaziFortune } from '../../src/systems/bazi/fortune';
import { loadBrowserStyles, renderBoard } from '../web/render-board';

const birth = { year: 1991, month: 2, day: 4, timezone: 8, clock: { kind: 'exact', hour: 23, minute: 30, second: 0 } } as const;
const reference = '2024-02-05T08:30:00+08:00';
const question = '近三年事业有何变化？';
const rules = { yearBoundary: 'lunar-new-year', ziHourMode: 'split-zi', nightZiStemMode: 'current-day' } as const;
const profiles = ['standard', 'audit', 'user', 'ultra-compact', 'agent'] as const;

function selectFlow(t: number, policy: BaziFlowRules) {
  const contains = (v: { startTimestamp: number; endTimestamp: number }) => v.startTimestamp <= t && t < v.endTimestamp;
  const year = flowYearAtBeijingInstant(t, policy);
  const month = getBaziFlowMonths(year, policy).filter(contains);
  assert.equal(month.length, 1);
  const { year: termYear, index } = month[0];
  const days = getFlowMonthDays(termYear, index, policy, month[0]).filter(d => contains(d.monthOverlap));
  assert.equal(days.length, 1);
  const hours = getFlowDayHoursForDay(days[0]).filter(h => h.segments!.some(contains));
  assert.equal(hours.length, 1);
  return [year, month[0].ganZhi, hours[0].dayGanZhi, hours[0].ganZhi];
}

test('流年流月覆盖半开年窗，三种年界、两种交节与三种子时下 144 个瞬时联动定位', async () => {
  const points = ['02-04T15:30:00', '02-04T16:27:06', '02-04T16:27:07', '02-09T23:59:59',
    '02-10T00:00:00', '12-20T23:31:00', '12-21T00:15:00', '12-22T00:31:00'];
  for (const yearBoundary of ['lichun', 'lunar-new-year', 'dongzhi'] as const)
    for (const solarTermMode of ['exact-instant', 'civil-day'] as const) {
      const policy = { yearBoundary, solarTermMode };
      for (const year of [1901, 1949, 1987, 2000, 2021, 2022, 2023, 2024, 2025, 2026, 2033, 2057, 2099]) {
        const slots = getBaziFlowMonths(year, policy);
        let expected = getBaziFortuneYearStart(year, yearBoundary, solarTermMode);
        for (const slot of slots) {
          assert.equal(slot.startTimestamp, expected);
          assert.ok(slot.endTimestamp > expected);
          expected = slot.endTimestamp;
        }
        assert.equal(expected, getBaziFortuneYearStart(year + 1, yearBoundary, solarTermMode));
      }
      for (const zi of [{}, { ziHourMode: 'split-zi', nightZiStemMode: 'current-day' }, { ziHourMode: 'split-zi', nightZiStemMode: 'next-day' }] as const) {
        const opts = { ...policy, ...zi };
        const natal = await calculateBaziPillars(birth, 'male', opts);
        const fortune = calculateBaziFortune(natal, 'male', opts);
        for (const point of points) {
          const t = Date.parse(`2024-${point}+08:00`);
          const flow = locateBaziFortune(natal, fortune, t, opts);
          assert.deepEqual(selectFlow(t, opts), [flow.flowYear, flow.month.ganZhi, flow.day.ganZhi, flow.hour.ganZhi], JSON.stringify([point, opts]));
        }
      }
    }
  const t = Date.parse('2024-02-04T23:30:00+08:00');
  assert.deepEqual(selectFlow(t, {}), [2024, '丙寅', '己亥', '甲子']);
  assert.deepEqual(selectFlow(t, rules), [2023, '丙寅', '戊戌', '壬子']);
  assert.deepEqual(selectFlow(t, { ...rules, nightZiStemMode: 'next-day' }), [2023, '丙寅', '戊戌', '甲子']);
});

test('民用年不能代替正月初一换年，精确、时辰、缺时三种精度的专轴与流年同起，立春仍换月', async () => {
  for (const clock of [birth.clock, { kind: 'shichen', index: 3 }, { kind: 'unknown' }] as const) {
    const result = await calculate('bazi', { birth: { ...birth, clock }, gender: 'male', currentTime: reference, question, rules });
    const text = result.prompt.text;
    assert.match(text, /2023癸卯/);
    assert.doesNotMatch(text, /近3年：[^\n]*2026丙午/);
    if (clock.kind === 'shichen') assert.match(text, /近期流月[^\n]*2024\/2月丙寅/);
    if (clock.kind !== 'unknown') assert.match(text, /近3年：2023癸卯/);
  }
});

test('紫微合盘显式四年范围均保留，春节前当前癸卯四化不能替代甲辰整段', async () => {
  const source = { question: '看2026年到2029年关系变化', currentTime: reference, person1: { birth, gender: 'male' },
    person2: { birth: { ...birth, year: 1992 }, gender: 'female' } };
  const multi = await calculate('ziwei-synastry', source);
  assert.match(multi.prompt.text, /公历参考年2024，[^\n]*第一人2023癸卯、第二人2023癸卯/);
  for (const year of ['2026丙午' , '2027丁未', '2028戊申', '2029己酉']) {
    assert.equal(multi.prompt.text.split('\n').filter(line => line.startsWith('  - ' + year + '[北京')).length, 2);
  }
  const sync = await calculate('ziwei-synastry', { ...source, referenceTime: reference, syncYears: { startYear: 2024, endYear: 2024 } });
  assert.match(sync.prompt.text, /2024年\[北京2024-01-01 00:00:00～02-09 23:00:00\)：[^\n]*流年癸卯[^\n]*四化见上/);
  const next = sync.prompt.text.split('\n').find(line => line.startsWith('2024年[北京2024-02-09 23:00:00～2025-01-01 00:00:00)'))!;
  assert.equal(next.match(/流年甲辰[^，]+，四化廉贞、破军、武曲、太阳/g)?.length, 2);
  assert.doesNotMatch(next, /四化见上/);
});

test('历法立春整秒、反推候选、即时合盘与岁运选择截点一致，出生前不露出可选时辰', async t => {
  loadBrowserStyles(t);
  const { BaziBoard } = await import('../../src/app/components/boards/natal-east/BaziBoard');
  const calendar = await calculate('calendar', { question, calendar: { kind: 'solar-term', year: 2024, index: 3 } });
  const t0 = Date.parse('2024-02-04T16:27:07+08:00');
  assert.equal(calendar.data.result.terms[0].utcTimestamp, t0);
  const pillars = { year: '甲辰', month: '丙寅', day: '戊戌', hour: '庚申' };
  const reverse = await calculate('bazi-reverse', { question, pillars, startYear: 2024, endYear: 2024 });
  assert.deepEqual(reverse.data.candidates.map(c => [c.startTimestamp, c.endTimestamp]), [[t0, Date.parse('2024-02-04T17:00:00+08:00')]]);
  for (const offset of [-1000, 0, 1000]) {
    const instant = await calculate('instant', { type: 'bazi-ziwei', at: new Date(t0 + offset).toISOString(), question });
    assert.deepEqual(Object.values(instant.data.bazi.pillars).map(p => p.ganZhi),
      offset < 0 ? ['癸卯', '乙丑', '戊戌', '庚申'] : Object.values(pillars));
  }
  const result = await calculate('bazi', { birth: { ...birth, year: 2024 }, gender: 'male', referenceTime: '2024-02-04T23:30:01+08:00', question, rules });
  const board = await renderBoard(BaziBoard, { method: 'bazi', data: result.data });
  assert.match(board, /时段边界[^<]*23:30:00/);
  assert.doesNotMatch(board, /交节[^<]*23:30:00/);
});

test('同一晚子时，八字按分子、紫微按自身日界，单盘、双人、合参与即时值一致', async () => {
  const subject = { birth, gender: 'male' };
  const partner = { birth: { ...birth, year: 1992 }, gender: 'female' };
  const b = await calculate('bazi', { question, ...subject, rules });
  const z = await calculate('ziwei', { question, ...subject });
  const bs = await calculate('bazi-synastry', { question, person1: birth, person2: partner.birth, rules });
  const zs = await calculate('ziwei-synastry', { question, person1: subject, person2: partner });
  const combined = await calculate('bazi-ziwei', { question, ...subject, baziRules: rules });
  const instant = await calculate('instant', { question, type: 'bazi-ziwei', at: '1991-02-04T15:30:00Z', baziRules: rules });
  for (const chart of [b.data.chart, bs.data.charts.person1, combined.data.charts.bazi.chart, instant.data.bazi]) {
    assert.deepEqual(Object.values(chart.pillars).map(p => p.ganZhi), ['庚午', '庚寅', '乙巳', '丙子']);
  }
  for (const natal of [z.data.natal, zs.data.charts.person1.natal, combined.data.charts.ziwei.natal, instant.data.ziwei]) {
    assert.deepEqual([natal.soulBranch, natal.bodyBranch, natal.chineseDate], ['丑', '丑', '庚午 己丑 丙午 戊子']);
  }
  for (const promptProfile of profiles) {
    const follow = await reprompt({ method: 'bazi-ziwei', result: combined, question, prompt: { baziSchools: ['ziping'], ziweiSchools: ['sihua'] } }, { promptProfile });
    assert.match(follow.prompt.text, /乙巳/);
    assert.match(follow.prompt.text, /生年天干「庚」/);
  }
});

test('起名候选重新查字并拆姓名，字典五行、康熙画数、五格与三才不变', async () => {
  const names = await calculate('chinese-naming', { question, surname: '歐陽', givenNameLength: 2, limit: 3 });
  assert.equal(names.data.candidates.length, 3);
  for (const { fullName, analysis } of names.data.candidates) {
    const checked = await calculate('chinese-name', { fullName, surnameLength: 2, question });
    const query = await calculate('character-query', { query: { kind: 'text', text: fullName }, question });
    const facts = c => [c.traditional, c.kangxiStrokes, c.wuxing];
    assert.deepEqual(analysis.chars.map(facts), query.data.result.characters.map(c => facts(c.detail)));
    for (const key of ['rawGrids', 'sancai', 'grids']) assert.deepEqual(checked.data.analysis[key], analysis[key]);
  }
});

test('黄历与未附命主的日运逐日复查春节、立春、冬至和不同年份', async () => {
  for (const date of ['1999-02-16', '2024-02-04', '2024-02-10', '2025-12-21', '2033-12-22']) {
    const [year, month, day] = date.split('-').map(Number);
    const a = await calculate('almanac', { question, topic: 'move', startDate: date, endDate: date });
    const f = await calculate('fortune', { question, scope: 'daily', target: { year, month, day } });
    assert.equal(f.data.calendar.nineStar[0], a.data.days[0].nineStar);
    for (const k of ['lunarDate','ganzhi','dayOfficer','twelveStar','twentyEightStar']) {
      assert.deepEqual(f.data.calendar[k], a.data.days[0][k], date + ' ' + k);
    }
  }
});

test('住宅合参示向与示坐相差半圈，独立八宅和玄空保留相同备选', async () => {
  const subject = { person: { kind: 'birth', year: 1990, gender: 'female' }, construction: { year: 2024 }, question };
  const compare = async (reading: 'sit' | 'facing', degree: number) => {
    const chart = await calculate('residential', { ...subject, orientation: { kind: 'degree', reading, degree, uncertaintyDegrees: 1 } });
    const b = await calculate('bazhai', { ...chart.data.bazhai.input, question });
    const x = await calculate('xuankong', { ...chart.data.xuankong.input, question });
    assert.equal(b.data.persons.length, 2);
    assert.equal(x.data.charts.length, 4);
    assert.deepEqual(b.data.comparisons, chart.data.bazhai.comparisons);
    assert.deepEqual(x.data.charts, chart.data.xuankong.charts);
    return [b.data.comparisons, x.data.charts];
  };
  assert.deepEqual(await compare('sit', 67.5), await compare('facing', 247.5));
});

test('保留同一定位快照切流日，三合引动随所选流日消长，小运按所选年而非原定位', async t => {
  loadBrowserStyles(t);
  const { selectedFortuneFormations, selectedSmallFortune } = await import('../../src/app/components/boards/natal-east/bazi-selected-fortune');
  const { data } = await calculate('bazi', { birth, gender: 'male', referenceTime: '2024-02-04T23:30:00+08:00', question, rules });
  const { chart, located, fortune } = data;
  assert.equal(located.evidence.formations[0].branches.join(''), '寅午戌');
  const months = getBaziFlowMonths(2023, rules);
  const month = months.length - 1;
  const days = getFlowMonthDays(months[month].year, months[month].index, rules, months[month]);
  const select = (day: number) => {
    const activeDay = days.find(d => d.day === day)!;
    const activeHour = getFlowDayHoursForDay(activeDay).at(-1)!;
    return { chart, located, fortune, year: 2023, birthFlowYear: 1990, months, month, activeCycle: located.cycle, inChildhood: false, activeDay, activeHour };
  };
  assert.deepEqual(selectedFortuneFormations(select(4), false), ['三合局(火) 寅午戌 · 流日引动']);
  assert.deepEqual(selectedFortuneFormations(select(5), false), []);
  assert.equal(selectedSmallFortune(select(4)), '小运 庚戌(34岁)');
  assert.equal(selectedSmallFortune({ ...select(4), year: 2024 }), '小运 辛亥(35岁)');
});
