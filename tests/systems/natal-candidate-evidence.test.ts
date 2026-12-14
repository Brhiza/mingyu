import assert from 'node:assert/strict';
import test from 'node:test';
import { calculate, reprompt } from '../../src/core';
import { buildZiweiSynastryPromptMeta } from '../../src/systems/ziwei-synastry';
import { loadBrowserStyles, renderBoard } from '../web/render-board';

// 香港天文台 2024 年公历农历对照表，2 月 10 日为正月初一。
const lunar = {
  birth: { calendar: 'lunar', year: 2024, month: 1, day: 1, clock: { kind: 'unknown' }, timezone: 8 },
  gender: 'male',
} as const;
const parent = {
  birth: { year: 1993, month: 3, day: 7, clock: { kind: 'exact', hour: 5, minute: 21, second: 0 }, timezone: 8 },
  gender: 'female',
} as const;
const input = { question: '亲子相处', relationship: 'children', person1: { ...lunar, candidateIndex: 6 }, person2: parent,
  currentTime: '2024-02-10T12:59:58+08:00', prompt: { schools: ['sanhe', 'zhongzhou'] } } as const;

test('紫微合盘压缩候选的本命、农历对应公历、所选区间及当下运限都按末秒校验', async t => {
  loadBrowserStyles(t);
  const { ZiweiSynastryBoard } = await import('../../src/app/components/boards/natal-east/ZiweiSynastryBoard');
  const result = await calculate('ziwei-synastry', input);
  const range = '2024-02-10 11:00–13:00（UTC+8，终点不含）';
  assert.ok(result.prompt.text.includes(range));
  assert.match(result.prompt.text, /不推当下运限/);
  assert.doesNotMatch(result.prompt.text, /2024-01-01|童限·|当前虚岁/);
  assert.equal(buildZiweiSynastryPromptMeta(result.data, input.currentTime).hasTiming, false);
  const markup = await renderBoard(ZiweiSynastryBoard, { method: 'ziwei-synastry', data: result.data });
  assert.ok(markup.includes(range));
  assert.equal(markup.match(/aria-label="紫微斗数十二宫盘"/gu)?.length, 2);
  for (const promptProfile of ['standard', 'audit', 'user', 'ultra-compact', 'agent'] as const) {
    const follow = await reprompt({ method: 'ziwei-synastry', result, question: '亲子如何相处？', prompt: { schools: ['feixing'] } }, { promptProfile });
    assert.ok(follow.prompt.text.includes(range), promptProfile);
    assert.doesNotMatch(follow.prompt.text, /2024-01-01|童限·|当前虚岁/);
  }
  await assert.rejects(calculate('ziwei-synastry', { ...input, referenceTime: input.currentTime }), /最晚候选/);
  const currentTime = '2024-02-10T12:59:59+08:00';
  const ready = await calculate('ziwei-synastry', { ...input, currentTime });
  assert.equal(buildZiweiSynastryPromptMeta(ready.data, currentTime).hasTiming, true);
  assert.match(ready.prompt.text, /童限·/);
  const pending = await calculate('ziwei-synastry', { ...input, person1: lunar });
  assert.match(pending.prompt.text, /当地公历2024-02-10（候选未定）/);
  const waiting = await renderBoard(ZiweiSynastryBoard, { method: 'ziwei-synastry', data: pending.data });
  assert.match(waiting, /候选组合 13 · 未选定双盘/);
  assert.doesNotMatch(waiting, /跨盘四化 0 项/);
});

const name = { fullName: '曾长乐', surnameLength: 1, question: '五行喜用是否合适？', prompt: { schools: ['mingli'] } } as const;
const unknown = (year: number, month: number, day: number) => ({ year, month, day, timezone: 8, clock: { kind: 'unknown' } } as const);

test('手动指定为筛选偏好，不反推出生喜忌，不遮盖与命局抵触的目标', async t => {
  loadBrowserStyles(t);
  const { ChineseNameChart } = await import('../../src/app/components/boards/traditional/NamingBoards');
  const manual = { ...name, preferredElements: ['火'] } as const;
  const noBirth = await calculate('chinese-name', manual);
  assert.match(noBirth.prompt.text, /指定五行火：名字命中长（火）、乐（火）/);
  assert.doesNotMatch(noBirth.prompt.text, /补喜用|合喜用|补益喜用|净补益|涉忌神冲突：无/);
  const birth = unknown(1990, 8, 6);
  const result = await calculate('chinese-name', { ...manual, birth });
  const proof = '火：喜0/13段、忌13/13段';
  assert.ok(result.prompt.text.includes(proof));
  const board = await renderBoard(ChineseNameChart, { data: result.data });
  assert.ok(board.includes('用户指定五行') && board.includes(proof));
  const replay = await reprompt({ method: 'chinese-name', result, question: '换一种看法', prompt: { schools: ['sancai'] } });
  assert.ok(replay.prompt.text.includes(proof));
  const suggestions = await calculate('chinese-naming', { birth, surname: '曾', generationCharacter: '乐', givenNameLength: 2,
    preferredElements: ['火'], limit: 3, question: name.question, prompt: name.prompt });
  assert.ok(suggestions.prompt.text.includes(proof));
  assert.match(suggestions.prompt.text, /指定五行（火）命中候选 3\/3/);
  assert.doesNotMatch(suggestions.prompt.text, /补喜用|涉忌归零/);
});

test('2008-07-23 基础忌火，乙亥时裁定转喜火。不可把空交集当缺项，旧统计只按可复算值读取', async t => {
  loadBrowserStyles(t);
  const { ChineseNamingChart } = await import('../../src/app/components/boards/traditional/NamingBoards');
  const birth = unknown(2008, 7, 23);
  const proof = '火：喜1/13段、忌12/13段';
  const single = await calculate('chinese-name', { ...name, birth });
  const segments = single.data.birthContext!.segments;
  assert.ok(segments.every(s => s.unfavorable.includes('火')));
  assert.deepEqual(segments.filter(s => !s.usefulGod.unfavorable.includes('火')).map(s => s.pillars[3]), ['乙亥']);
  assert.equal(segments.filter(s => s.usefulGod.favorable.includes('火')).length, 1);
  assert.ok(single.prompt.text.includes(proof));
  assert.match(single.prompt.text, /条件涉忌：长·火\[12\/13时段忌\]/);
  const result = await calculate('chinese-naming', { birth, surname: '曾', generationCharacter: '乐', givenNameLength: 2,
    limit: 3, question: name.question, prompt: name.prompt });
  assert.equal(result.data.relations.avoidConflictCount, 0);
  assert.ok(result.prompt.text.includes(proof));
  assert.doesNotMatch(result.prompt.text, /涉共同忌神（火）/);
  assert.ok((await renderBoard(ChineseNamingChart, { data: result.data })).includes(proof));
  const legacy = JSON.parse(JSON.stringify(result));
  const replay = await reprompt({ method: 'chinese-naming', result: legacy, question: '核对条件喜用' });
  assert.ok(replay.prompt.text.includes(proof));
  legacy.data.relations.avoidConflictCount = 3;
  await assert.rejects(reprompt({ method: 'chinese-naming', result: legacy, question: '继续' }), {code:'REPROMPT_SNAPSHOT_TAMPERED',message:/不一致.*重新排盘/});
  legacy.data.relations.avoidConflictCount = 2;
  await assert.rejects(reprompt({ method: 'chinese-naming', result: legacy, question: '继续' }), /不一致/);
});

test('起名跨纽约回拨两次 01:30，原始端点带各自偏移，分段不误标为当地下午', async () => {
  const birthRange = { start: '2024-11-03T01:30:00-04:00', end: '2024-11-03T01:30:00-05:00', timeZoneId: 'America/New_York' };
  const result = await calculate('chinese-name', { ...name, birthRange });
  assert.match(result.prompt.text, /出生范围：2024-11-03T01:30:00-04:00 至 2024-11-03T01:30:00-05:00/);
  assert.deepEqual(result.data.birthContext?.segments.map(s => s.timezone), [-4, -5]);
});

test('四柱反推跨年界、节令、经度和子时规则，648 组以正排核候选区间首末秒与两侧', async () => {
  const { resolveBaziPillarClock } = await import('../../src/systems/bazi/pillars');
  const { searchBaziDates } = await import('../../src/systems/bazi-reverse');
  const samples = ['1900-01-01T00:10:12', '2024-01-01T00:00:00', '2024-02-04T16:27:07',
    '2024-02-04T23:59:59', '2024-02-10T00:00:00', '1991-08-20T23:30:00',
    '2025-12-21T23:50:00', '2100-12-31T23:59:59', '2027-02-05T23:59:59'];
  for (const sample of samples)
    for (const yearBoundary of ['lichun', 'lunar-new-year', 'dongzhi'] as const)
      for (const solarTermMode of ['exact-instant', 'civil-day'] as const)
        for (const [ziHourMode, nightZiStemMode] of [['23:00', 'next-day'], ['split-zi', 'next-day'], ['split-zi', 'current-day']] as const)
          for (const longitude of [undefined, 104.06, -180, 180]) {
            const rules = { yearBoundary, solarTermMode, ziHourMode, nightZiStemMode };
            const ts = Date.parse(sample + '+08:00');
            const year = Number(sample.slice(0, 4));
            const forward = async (at: number) => {
              const dt = new Date(at + 8 * 3_600_000);
              if (dt.getUTCFullYear() !== year) return; // 检索边界本身可能截断候选。
              return (await resolveBaziPillarClock({
                year, month: dt.getUTCMonth() + 1, day: dt.getUTCDate(), timezone: 8,
                clock: { kind: 'exact', hour: dt.getUTCHours(), minute: dt.getUTCMinutes(), second: dt.getUTCSeconds() },
                ...(longitude === undefined ? {} : { timeStandard: 'true-solar', longitude }),
              }, rules)).names;
            };
            const pillars = (await forward(ts))!;
            const reversed = searchBaziDates({ startYear: year, endYear: year, pillars, longitude, rules });
            const matches = reversed.candidates.filter(c => c.startTimestamp <= ts && ts < c.endTimestamp);
            const label = JSON.stringify({ sample, rules, longitude, pillars });
            assert.equal(matches.length, 1, label);
            const { startTimestamp, endTimestamp } = matches[0];
            assert.deepEqual(await forward(startTimestamp), pillars, label);
            assert.deepEqual(await forward(endTimestamp - 1000), pillars, label);
            assert.notDeepEqual(await forward(startTimestamp - 1000), pillars, label);
            assert.notDeepEqual(await forward(endTimestamp), pillars, label);
          }
});
