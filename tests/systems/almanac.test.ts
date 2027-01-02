import { assertCalculationParity, workerPost } from '../fixtures/worker';
import assert from 'node:assert/strict';
import { test, describe } from 'node:test';
import { SolarDay, SolarTime } from 'tyme4ts';
import { calculate, reprompt } from '../../src/core';
import { getAlmanacSolarDayGods } from '../../src/systems/almanac/gods';
import { getDayTaboos } from '../../src/systems/almanac/rules';
import { buildAlmanacRecommendations, screenAlmanac } from '../../src/systems/almanac/screening';
import { almanacTradition } from '../../src/systems/almanac/tradition';
import { calculateBaziPillars } from '../../src/systems/bazi/pillars';
import { buildAlmanacTopDigest, calculateAlmanacData, formatAlmanacParticipantAlerts, resolveAlmanacQuestionFocus } from '../../src/systems/almanac';
import { createParticipationReader } from '../../src/systems/almanac/participation';
import { participantBranchConflicts } from '../../src/systems/almanac/participants';

describe("almanac evidence", () => {
  test('初筛保留明确和条件限制，不将缺少证据视为适宜', async () => {
    const empty = { support: [], caution: [], restriction: null };
    assert.equal(screenAlmanac(empty, '子', [], { scope: 'day' }).status, '需要核对');
    assert.equal(screenAlmanac(empty, '子', [], { scope: 'hour' }).status, '未见已列限制');
    assert.ok(screenAlmanac({ ...empty, support: ['入宅'] }, '子', [], { scope: 'day', noUsableHours: true }).reasons.some((reason) => reason.source === '时段限制'));
    assert.equal(screenAlmanac({ ...empty, caution: ['嫁娶'] }, '子', [], { scope: 'hour' }).status, '有明确限制');
    const result = await calculate('almanac', { question: '问题', topic: 'move', startDate: '2024-02-03', endDate: '2024-02-04', participants: [{ name: '甲', birth: { year: 2024, month: 2, day: 4, clock: { kind: 'unknown' }, timezone: 8 } }] });
    const conditional = screenAlmanac(empty, '子', result.data.participants, { scope: 'hour' });
    assert.equal(conditional.status, '需要核对');
    assert.equal(conditional.reasons.find((reason) => reason.source === '参与人关系')?.strength, '条件提示');
    assert.equal(result.data.days[0].screening.reasons.some((reason: any) => reason.source === '四离四绝'), true);
    assert.equal(result.data.days[1].screening.reasons.some((reason: any) => reason.source === '交节'), true);
    assert.match(result.prompt.text, /【黄历择日基础资料】/);
    assert.match(result.prompt.text, /慎用日期/);
    const saved = JSON.parse(JSON.stringify(result)); saved.data.days[0].gods[0].luck = '伪造';
    await assert.rejects(() => reprompt({ method: 'almanac', result: saved, question: '继续' }), /不一致/);
  });

  test('周末和时段偏好相互独立并明确标记', async () => {
    const base = { question: '问题', topic: 'move', startDate: '2024-02-03', endDate: '2024-02-05' };
    const result = await calculate('almanac', { ...base, weekendPreference: 'avoid', timePreferences: ['work-hours', 'morning'] });
    assert.equal(result.data.preferences.weekendPreference, 'avoid');
    assert.deepEqual(result.data.days.map((day: any) => day.preference.matchesWeekend), [false, false, true]);
    const hours = result.data.days[0].hours;
    assert.deepEqual(hours.filter((hour: any) => hour.preference.withinWorkHours).map((hour: any) => hour.name), ['巳时', '午时', '未时', '申时']);
    assert.deepEqual(hours.filter((hour: any) => hour.preference.preferredTime).map((hour: any) => hour.name), ['辰时', '巳时', '午时']);
    const weekendWork = await calculate('almanac', { ...base, weekendPreference: 'prefer', timePreferences: ['work-hours'] });
    assert.deepEqual(weekendWork.data.days.map((day: any) => day.preference.matchesWeekend), [true, true, false]);
    assert.equal(weekendWork.data.days[0].hours[5].preference.withinWorkHours, true);
  });

  test('寅月不将采用己干，土王用事保留夏季母仓并增巳午且补出神煞提示', async () => {
    const afterLichun = SolarTime.fromYmdHms(2022, 2, 4, 18, 0, 0);
    assert.ok(!getAlmanacSolarDayGods(afterLichun.getSolarDay(), afterLichun).some(({ name }) => name === '不将'));
    assert.ok(getAlmanacSolarDayGods(SolarDay.fromYmd(2022, 2, 5)).some(({ name }) => name === '不将'));
    const motherCount = (day: number) => getAlmanacSolarDayGods(SolarDay.fromYmd(2026, 7, day))
      .filter(({ name }) => name === '母仓').length;
    assert.equal(motherCount(18), 0);
    assert.equal(motherCount(28), 1);
    assert.equal(motherCount(30), 1);
    assert.ok(!getAlmanacSolarDayGods(SolarDay.fromYmd(2026, 7, 18)).some(({ name }) => name === '土王用事'));
    assert.ok(getAlmanacSolarDayGods(SolarDay.fromYmd(2026, 7, 28)).some(({ name }) => name === '土王用事'));
    const { assessAlmanacTaboos } = await import('../../src/systems/almanac/gods');
    const july28 = getAlmanacSolarDayGods(SolarDay.fromYmd(2026, 7, 28));
    assert.ok(assessAlmanacTaboos(july28, false, ['动土']).some((t) => t.name === '土王用事' && t.appliesTo === '动土修造'));
    assert.ok(!assessAlmanacTaboos(july28, false, ['嫁娶']).some((t) => t.name === '土王用事'));
    const reno = await calculate('almanac', { question: '动土修造', topic: 'renovation', startDate: '2026-07-28', endDate: '2026-07-28' });
    assert.match(reno.prompt.text, /土王用事/);
  });

  test('无可用吉时且命中民俗大煞或主忌神时不得穿透进次选', async () => {
    const { data } = await calculate('almanac', {
      question: '查询出行', topic: 'travel', startDate: '2026-04-08', endDate: '2026-04-08',
    });
    const base = data.days[0];
    const common = {
      ...base,
      dayOfficer: '成',
      gods: [],
      match: { support: ['出行'], caution: [], restriction: null },
      hours: [],
      screening: { status: '需要核对' as const, reasons: [], limitation: '' },
    };
    const withFolk = buildAlmanacRecommendations([{
      ...common,
      taboos: [{ name: '三娘煞', appliesTo: '全部事项' as const, source: '主要大煞' as const, strength: '条件提示' as const, basis: '通书民俗避忌' }],
    }]);
    assert.equal(withFolk.secondaryDays.length, 0);
    assert.equal(withFolk.cautionDays.length, 1);

    const withPrimaryClash = buildAlmanacRecommendations([{
      ...common,
      taboos: [],
      baziMatch: {
        stemElement: '火', branchElement: '火', scoreDelta: -5, minPersonDelta: -5,
        hasPrimaryUnfavorable: true, participants: [], summary: '触及主忌神',
      },
    }]);
    assert.equal(withPrimaryClash.secondaryDays.length, 0);
    assert.equal(withPrimaryClash.cautionDays.length, 1);
  });

  test('三格具体宜项保留且没有混入诸事不宜', async () => {
    for (const [branch, day, item] of [['辰', '丙子', '祈福'], ['卯', '庚辰', '塞穴'], ['卯', '壬辰', '解除']]) {
      const { recommends, avoids } = getDayTaboos(branch, day);
      assert.ok(recommends.includes(item));
      assert.ok(![...recommends, ...avoids].includes('诸事不宜'));
    }
    assert.deepEqual(getDayTaboos('辰', '丁亥').recommends, ['诸事不宜']);
    const { data } = await calculate('almanac', {
      question: '查询祈福', topic: 'custom', customKeyword: '祈福', startDate: '2026-05-02', endDate: '2026-05-02',
    });
    const [day] = data.days;
    assert.deepEqual(day.match, { support: ['祈福'], caution: [], restriction: null });
    assert.ok(day.taboos.some(({ name }) => name === '岁破'));
  });

  test('月破和大耗合扣一次，壬日彭祖忌作汲水', async () => {
    const { data } = await calculate('almanac', {
      question: '查询出行', topic: 'travel', startDate: '2026-04-06', endDate: '2026-04-06',
    });
    const [day] = data.days;
    const [ranked] = data.recommendations.cautionDays;
    assert.ok(ranked.majorTabooGods.includes('月破') && ranked.majorTabooGods.includes('大耗'));
    const withoutClash = buildAlmanacRecommendations([{
      ...day, taboos: day.taboos.filter(({ name }) => name !== '月破' && name !== '大耗'),
    }]);
    const [baseline] = [...withoutClash.preferredDays, ...withoutClash.secondaryDays, ...withoutClash.cautionDays];
    assert.equal(ranked.rankScore - baseline.rankScore, -20);
    assert.match(almanacTradition('午', '壬午').pengzu.stem, /^壬不汲水/);
  });

  test('almanac includeBaziMatch 结合精确出生八字喜用五行比对候选日与时辰并参与排序', async () => {
    const result = await calculate('almanac', {
      topic: 'opening',
      startDate: '2026-11-10',
      endDate: '2026-11-14',
      includeBaziMatch: true,
      participants: [
        {
          name: '甲方',
          gender: 'male',
          birth: {
            year: 1990,
            month: 1,
            day: 15,
            timezone: 8,
            clock: { kind: 'exact', hour: 8, minute: 0, second: 0 },
          },
        },
        {
          name: '乙方',
          birth: {
            year: 1994,
            month: 8,
            day: 20,
            timezone: 8,
            clock: { kind: 'unknown' },
          },
        },
      ],
      question: '这几天哪天更适合开业？',
    });

    const data = result.data as {
      participants: Array<{
        name: string;
        baziUsefulGod?: { favorable: string[]; primaryUnfavorable: string[]; unfavorable: string[] };
        baziUsefulGodNote?: string;
      }>;
      days: Array<{
        date: string;
        baziMatch?: { scoreDelta: number; summary: string };
        hours: Array<{ baziMatch?: { scoreDelta: number; summary: string } }>;
      }>;
      recommendations: { ranked: Array<{ date: string; baziMatchSummary?: string }> };
    };

    assert.ok(data.participants[0].baziUsefulGod, '精确出生参与人应计算八字喜用五行');
    assert.ok(data.participants[0].baziUsefulGod!.favorable.length > 0, '应包含喜用五行');
    assert.equal(data.participants[1].baziUsefulGod, undefined, '未知时辰不应强行定喜用');
    assert.ok(data.participants[1].baziUsefulGodNote?.includes('出生时刻未精确'));

    assert.equal(data.days.length, 5);
    for (const day of data.days) {
      assert.ok(day.baziMatch, `${day.date} 应包含八字喜忌比对结果`);
      assert.equal(typeof day.baziMatch!.scoreDelta, 'number');
      assert.ok(day.hours.every((h) => h.baziMatch !== undefined), '每个时辰也应包含八字喜忌比对');
    }
    assert.ok(data.recommendations.ranked.some((r) => typeof r.baziMatchSummary === 'string'));
    assert.match(result.prompt.text, /八字喜忌/);
  });

  const input = { question: '搬家如何安排？', topic: 'move', startDate: '2024-04-08', endDate: '2024-04-09', includeMoonPhase: true } as const;

  test('可选正午月相跨朔日保留真实时刻，不改变择日初筛', async () => {
    const withPhase = await calculate('almanac', input);
    const withoutPhase = await calculate('almanac', { ...input, includeMoonPhase: false });
    assert.equal(withPhase.data.days.length, 2);
    for (const [index, day] of withPhase.data.days.entries()) {
      assert.equal(day.moonPhase!.utcDateTime, `${day.date}T04:00:00.000Z`);
      assert.ok(day.moonPhase!.illuminationFraction >= 0 && day.moonPhase!.illuminationFraction <= 1);
      assert.deepEqual(day.screening, withoutPhase.data.days[index].screening);
      assert.deepEqual(day.hours, withoutPhase.data.days[index].hours);
      assert.ok(!('moonPhase' in withoutPhase.data.days[index]));
    }
    const [before, after] = withPhase.data.days.map((day) => day.moonPhase!);
    assert.equal(before.waxing, false); assert.equal(after.waxing, true);
    assert.equal(before.next.name, '朔'); assert.deepEqual(before.next, after.previous);
    // USNO 以分钟列出 2024-04-08 18:21 UTC 朔；这里容许一分钟，避免把参考表精度当成秒级精度。
    assert.ok(Math.abs(Date.parse(before.next.utcDateTime) - Date.parse('2024-04-08T18:21:00Z')) <= 60_000);
    assert.match(withPhase.prompt.text, /北京时间正午月相背景/);
    assert.doesNotMatch(withoutPhase.prompt.text, /北京时间正午月相背景/);
  });

  test('朔弦望四正时刻与美国海军天文台分钟表对照', async () => {
    // https://aa.usno.navy.mil/calculated/moon/phases?date=2024-04-06&nump=4
    for (const [date, name, event] of [
      ['2024-04-08', '朔', '2024-04-08T18:21:00Z'],
      ['2024-04-15', '上弦', '2024-04-15T19:13:00Z'],
      ['2024-04-23', '望', '2024-04-23T23:49:00Z'],
      ['2024-05-01', '下弦', '2024-05-01T11:27:00Z'],
    ] as const) {
      const result = await calculate('almanac', { ...input, startDate: date, endDate: date });
      const actual = result.data.days[0].moonPhase!.next;
      assert.equal(actual.name, name);
      assert.ok(Math.abs(Date.parse(actual.utcDateTime) - Date.parse(event)) <= 60_000, `${name}/${actual.utcDateTime}`);
    }
  });

  test('日期筛选与追问沿用月相，伪造月相被拒绝', async () => {
    const result = await calculate('almanac', { ...input, prompt: { dates: ['2024-04-08'] } });
    assert.equal(result.data.days.length, 2);
    assert.equal((result.prompt.text.match(/北京时间正午月相背景/g) ?? []).length, 1);
    const next = await reprompt({ method: 'almanac', result, question: '只看九号', prompt: { dates: ['2024-04-09'] } });
    assert.match(next.prompt.text, /2024-04-09 星期二/);
    assert.doesNotMatch(next.prompt.text, /2024-04-08 星期一/);
    assert.match(next.prompt.text, /北京时间正午月相背景/);
    const altered = structuredClone(result); altered.data.days[0].moonPhase!.illuminationFraction = 0.9;
    await assert.rejects(() => reprompt({ method: 'almanac', result: altered, question: '追问' }), /不一致/);
  });

  test('180 天按需计算都有各日正午月相和前后事件', async () => {
    const result = await calculate('almanac', { ...input, startDate: '2024-01-01', endDate: '2024-06-28', prompt: { dates: ['2024-01-01'] } });
    assert.equal(result.data.days.length, 180);
    for (const day of result.data.days) {
      const phase = day.moonPhase!;
      assert.equal(phase.utcDateTime, `${day.date}T04:00:00.000Z`);
      assert.ok(Date.parse(phase.previous.utcDateTime) < Date.parse(phase.utcDateTime));
      assert.ok(Date.parse(phase.next.utcDateTime) > Date.parse(phase.utcDateTime));
    }
    assert.equal((result.prompt.text.match(/北京时间正午月相背景/g) ?? []).length, 1);
  });

  test('HTTP 与 MCP 返回相同月相，追问沿用原始选项', async () => {
    const send = workerPost('almanac');
    const http = await send('/api/calculate', { method: 'almanac', input }); assert.equal(http.status, 200);
    const saved: any = await http.json();
    const mcp = await send('/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'almanac', arguments: input } }); assert.equal(mcp.status, 200);
    const body: any = await mcp.json();
    assert.deepEqual(body.result.structuredContent.data.days.map((day: any) => day.moonPhase), saved.data.days.map((day: any) => day.moonPhase));
    const follow = await send('/api/prompt', { method: 'almanac', result: saved, question: '继续问' });
    assert.equal(follow.status, 200); assert.match((await follow.json() as any).prompt.text, /北京时间正午月相背景/);
  });

  // 臺北市立天文科學教育館《2024 天文年鑑》曆象表，東經 120° 平均太陽時（UTC+8），只提供到分鐘。
  // https://www-ws.gov.taipei/001/Upload/439/relfile/21703/3425086/d6082728-c8bb-4be4-a15f-e507264ee47a.pdf
  // 月支为传统节令对应关系；中气不切换八字月柱。
  const terms = [
    ['小寒', '01-06T04:49', '丑'], ['大寒', '01-20T22:07'],
    ['立春', '02-04T16:27', '寅'], ['雨水', '02-19T12:13'],
    ['惊蛰', '03-05T10:23', '卯'], ['春分', '03-20T11:06'],
    ['清明', '04-04T15:02', '辰'], ['谷雨', '04-19T22:00'],
    ['立夏', '05-05T08:10', '巳'], ['小满', '05-20T21:00'],
    ['芒种', '06-05T12:10', '午'], ['夏至', '06-21T04:51'],
    ['小暑', '07-06T22:20', '未'], ['大暑', '07-22T15:44'],
    ['立秋', '08-07T08:09', '申'], ['处暑', '08-22T22:55'],
    ['白露', '09-07T11:11', '酉'], ['秋分', '09-22T20:44'],
    ['寒露', '10-08T03:00', '戌'], ['霜降', '10-23T06:15'],
    ['立冬', '11-07T06:20', '亥'], ['小雪', '11-22T03:56'],
    ['大雪', '12-06T23:17', '子'], ['冬至', '12-21T17:21'],
  ] as const;

  const instant = (time: string) => Date.parse(`2024-${time}:00+08:00`);

  async function pillarsAt(timestamp: number) {
    const date = new Date(timestamp + 8 * 3_600_000);
    return (await calculateBaziPillars({ year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate(), timezone: 8,
      clock: { kind: 'exact', hour: date.getUTCHours(), minute: date.getUTCMinutes(), second: date.getUTCSeconds() } })).pillars;
  }

  test('2024 全年二十四节气与外部天文年鉴公布的分钟时刻相符', async () => {
    const result = await calculate('calendar', { question: '核验节气', calendar: { kind: 'solar-term', year: 2024 } });
    const actual = result.data.result;
    assert.equal(actual.kind, 'solar-term');
    if (actual.kind !== 'solar-term') throw new Error('节气结果类型错误');
    assert.equal(actual.terms.length, terms.length);
    for (const [index, [name, time, branch]] of terms.entries()) {
      const term = actual.terms[index];
      assert.equal(term.name, name);
      assert.equal(term.isJie, !!branch, name);
      assert.ok(Math.abs(term.utcTimestamp - instant(time)) < 60_000, `${name}: ${term.utcDateTime} vs ${time} UTC+8`);
    }
  });

  test('外部年鉴各节气前后两分钟的八字年柱与月柱符合节令', async () => {
    for (const [index, [name, time, branch]] of terms.entries()) {
      const reference = instant(time);
      const before = await pillarsAt(reference - 120_000), after = await pillarsAt(reference + 120_000);
      if (branch) {
        const previousBranch = terms[(index + terms.length - 2) % terms.length][2];
        assert.equal(before.month.zhi, previousBranch, `${name}之前`);
        assert.equal(after.month.zhi, branch, `${name}之后`);
        assert.notEqual(before.month.ganZhi, after.month.ganZhi, name);
      } else {
        assert.equal(before.month.ganZhi, after.month.ganZhi, name);
      }
      assert.equal(before.year.ganZhi, index <= 2 ? '癸卯' : '甲辰', `${name}之前`);
      assert.equal(after.year.ganZhi, index < 2 ? '癸卯' : '甲辰', `${name}之后`);
    }
  });
});

describe("almanac pagination", () => {
  const input = { currentTime: '2025-01-01T00:00:00Z', topic: 'move', question: '如何安排', startDate: '2024-01-01', endDate: '2024-06-28' } as const;

  test('180 天分七天逐页读取，与完整结果逐日一致', async () => {
    const whole = await calculate('almanac', input);
    const collected: typeof whole.data.days = [];
    let offset: number | null = 0;
    while (offset !== null) {
      const result = await calculate('almanac', { ...input, page: { offset, limit: 7 } });
      const page = result.data.page!;
      assert.equal(page.offset, offset); assert.equal(page.limit, 7); assert.equal(page.total, 180);
      assert.equal(result.data.days[0].date, whole.data.days[offset].date);
      assert.match(result.prompt.text, /只比较本页所列日期/);
      if (page.nextOffset !== null) assert.ok(result.prompt.text.includes(`page.offset=${page.nextOffset}`));
      collected.push(...result.data.days); offset = page.nextOffset;
    }
    assert.deepEqual(collected, whole.data.days);
    assert.equal(new Set(collected.map((day) => day.date)).size, 180);
    assert.equal('page' in whole.data, false);
  });

  test('分页复用相同参与人、月相、跨年及交节资料', async () => {
    const request = { ...input, startDate: '2024-12-30', endDate: '2025-01-07', includeMoonPhase: true,
      participants: [{ name: '甲', birth: { year: 1990, month: 5, day: 15, clock: { kind: 'exact', hour: 14, minute: 30, second: 0 }, timezone: 8 } }] };
    const whole = await calculate('almanac', request);
    const a = await calculate('almanac', { ...request, page: { limit: 5 } });
    const b = await calculate('almanac', { ...request, page: { offset: a.data.page!.nextOffset!, limit: 5 } });
    assert.deepEqual([...a.data.days, ...b.data.days], whole.data.days);
    assert.deepEqual(a.data.participants, whole.data.participants); assert.deepEqual(b.data.participants, whole.data.participants);
    assert.equal(b.data.page!.nextOffset, null); assert.equal(b.data.days.length, 4);
    assert.ok(b.data.days.some((day) => day.jieBoundary?.name === '小寒'));
    assert.ok(b.data.days.every((day) => day.moonPhase));
  });

  test('默认页长、边界、日期选择与原页追问', async () => {
    const base = { ...input, startDate: '2024-01-01', endDate: '2024-01-10' };
    const first = await calculate('almanac', { ...base, page: {} });
    assert.deepEqual(first.data.page, { offset: 0, limit: 7, total: 10, nextOffset: 7 });
    const last = await calculate('almanac', { ...base, page: { offset: 7 } });
    assert.deepEqual(last.data.page, { offset: 7, limit: 7, total: 10, nextOffset: null });
    assert.equal(last.data.days.length, 3); assert.match(last.prompt.text, /已到最后一页/);
    const follow = await reprompt({ method: 'almanac', result: first, question: '只看第二天', prompt: { dates: ['2024-01-02'] } });
    assert.match(follow.prompt.text, /2024-01-02 星期/); assert.doesNotMatch(follow.prompt.text, /2024-01-01 星期/);
    await assert.rejects(() => reprompt({ method: 'almanac', result: first, question: '跨页', prompt: { dates: ['2024-01-08'] } }), /当前结果页/);
    for (const page of [{ offset: 10 }, { offset: 0, limit: 0 }, { offset: -1 }, { offset: 1.5 }, { offset: 180 }, { limit: 181 }]) {
      await assert.rejects(() => calculate('almanac', { ...base, page }));
    }
    const altered = structuredClone(first); altered.data.page!.nextOffset = 8;
    await assert.rejects(() => reprompt({ method: 'almanac', result: altered, question: '继续' }), /不一致/);
  });

  test('HTTP 和 MCP 分页结果一致，文本结果完整可用于追问', async () => {
    const send = workerPost('almanac');
    const args = { ...input, page: { offset: 7, limit: 7 }, includeMoonPhase: true };
    const http = await send('/api/calculate', { method: 'almanac', input: args }); assert.equal(http.status, 200);
    const saved: any = await http.json();
    const mcp = await send('/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'almanac', arguments: args } }); assert.equal(mcp.status, 200);
    const body: any = await mcp.json();
    assert.deepEqual(body.result.structuredContent, saved);
    assert.deepEqual(JSON.parse(body.result.content[0].text), saved);
    const follow = await send('/api/prompt', { method: 'almanac', result: JSON.parse(body.result.content[0].text), question: '追问' });
    assert.equal(follow.status, 200); assert.match((await follow.json() as any).prompt.text, /只比较本页/);
  });

  describe('almanac participants', () => {
    test('丑未两支单独相遇记冲，三刑不可缺支', () => {
      const conflicts = participantBranchConflicts('丑', '未');
      assert.equal(conflicts.some(({ type }) => type === '冲'), true);
      assert.equal(conflicts.some(({ type }) => type === '刑'), false);
    });

    const input = { question: '如何安排？', topic: 'move', startDate: '2024-02-03', endDate: '2024-02-04', participants: [{ name: '甲', birth: { year: 1990, month: 5, day: 15, clock: { kind: 'exact', hour: 14, minute: 30, second: 0 }, timezone: 8 } }] };

    test('出生时段跨立春与换日保留条件，真实时刻和真太阳时可用', async () => {
      const boundary = await calculate('almanac', { ...input, participants: [{ name: '乙', birth: { year: 2024, month: 2, day: 4, clock: { kind: 'unknown' }, timezone: 8 } }] });
      const person = boundary.data.participants[0];
      assert.deepEqual(person.variants.map((x: any) => [x.yearBranch, x.dayBranch]), [['卯', '戌'], ['辰', '戌'], ['辰', '亥']]);
      assert.equal(person.relationsByBranch.find((x: any) => x.candidateBranch === '子').stability, '有条件');
      assert.ok(person.variants.every((x: any) => x.intervals.every((interval: any) => interval.endExclusive)));
      assert.match(boundary.prompt.text, /无全员已出生的完整候选时辰.*不作应急推荐/);
      const after = await calculate('almanac', { ...input, startDate: '2024-02-05', endDate: '2024-02-08',
        participants: [{ name: '乙', birth: { year: 2024, month: 2, day: 4, clock: { kind: 'unknown' }, timezone: 8 } }] });
      assert.match(after.prompt.text, /有条件/);
      const precise = await calculate('almanac', { ...input, participants: [{ name: '丙', birth: { year: 2024, month: 2, day: 4, clock: { kind: 'exact', hour: 16, minute: 27, second: 7 }, timezone: 8, timeStandard: 'true-solar', longitude: 116.4 } }] });
      assert.equal(precise.data.participants[0].variants.length, 1);
      const shichen = await calculate('almanac', { ...input, participants: [{ name: '丁', birth: { year: 2024, month: 2, day: 4, clock: { kind: 'shichen', index: 8 }, timezone: 8 } }] });
      assert.ok(shichen.data.participants[0].variants.length > 1);
      await assert.rejects(() => calculate('almanac', { ...input, participants: [{ name: '戊', birth: { year: 2024, month: 2, day: 4, clock: { kind: 'exact', hour: 1, minute: 0, second: 0 }, timeStandard: 'true-solar' } }] }));
    });

    test('交节与四绝列出实际日期及时间', async () => {
      const current = await calculate('almanac', input);
      const before = current.data.days[0], onTerm = current.data.days[1];
      assert.equal(before.fourTermination, '立春');
      assert.deepEqual(onTerm.jieBoundary, { name: '立春', time: '16:27:07', before: { year: '癸卯', month: '乙丑' }, after: { year: '甲辰', month: '丙寅' } });
      assert.match(current.prompt.text, /四绝/); assert.match(current.prompt.text, /交节/);
    });

    test('有参与人时重算追问并校验 HTTP、MCP', async () => {
      const send = workerPost('almanac');
      const saved = await assertCalculationParity(send, 'almanac', input);
      assert.match((await reprompt({ method: 'almanac', result: saved, question: '继续' })).prompt.text, /继续/);
      saved.data.participants[0].relationsByBranch[0].outcomes[0].yearBranch = '伪造';
      assert.equal((await send('/api/prompt', { method: 'almanac', result: saved, question: '继续' })).status, 400);
    });

    test('R2 前置纯函数：参与人冲合清单过滤阴性支并直出 Top 优选日时', async () => {
      const res = await calculate('almanac', input);
      const alerts = formatAlmanacParticipantAlerts(res.data.participants, res.data.days);
      assert.equal(alerts.length, 1);
      assert.match(alerts[0]!, /命中冲刑害破地支：/);
      assert.doesNotMatch(alerts[0]!, /未见直接刑冲破害/);
      const topDigest = buildAlmanacTopDigest(res.data.recommendations, res.data.days, res.data.topicLabel, '想挑下周搬家入宅最佳两小时窗');
      assert.match(topDigest, /【搬家入宅】.*Top 优选直出|【搬家入宅】.*次选折中Top|全段均属慎用/);
      assert.equal(resolveAlmanacQuestionFocus('自定义事项', '近期签合同立券顺不顺？').focusLabel, '自定义事项·签约立券');
    });

    test('直调择日拒绝不存在的公历日期，且无可用时段时不产生 NaN 排除', async () => {
      await assert.rejects(
        () => calculateAlmanacData({ topic: 'move', startDate: '2026-02-30', endDate: '2026-03-01' }),
        /不存在的公历日期/,
      );
      const reader = createParticipationReader(
        [{ id: 'p1', basis: { utcTimestamp: Date.parse('2026-06-01T00:00:00Z') }, variants: [], relationsByBranch: [] } as any],
        false,
        Array.from({ length: 13 }, () => ({ withinWorkHours: false })),
      );
      const day = reader(Date.UTC(2026, 0, 1));
      assert.deepEqual(day.day.people, []);
      assert.deepEqual(day.window?.excludedIds, ['p1']);
    });
  });
});
