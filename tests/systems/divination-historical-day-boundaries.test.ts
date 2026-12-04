import assert from 'node:assert/strict';
import test from 'node:test';
import { calculate, reprompt } from '../../src/core';

import {
  buildDivinationPayload,
  createRunesDraw,
  createYapaiDraw,
  type DivinationFormStateSnapshot,
} from '../../src/app/components/divination/divination-form-helpers';
import { runesInput, yapaiInput } from '../../src/schemas/divination';

const preReformIso = '1500-03-03T10:00:00.000Z';

test("小六壬按零点换日规则在晚子时取庚申日", async () => {
  const input = {
    question: '今晚事情如何？',
    divinationTime: '2026-06-15T15:30:00Z',
    xiaoliuren: { rule: 'common' as const, ziHourMode: '00:00' as const },
  };
  const current = await calculate('xiaoliuren', input);
  const currentData = current.data as {
    ganzhi: { year: string; month: string; day: string; hour: string };
  };
  assert.deepEqual(currentData.ganzhi, {
    year: '丙午',
    month: '甲午',
    day: '庚申',
    hour: '戊子',
  });
});

test("1582 年前小六壬新盘采用外推格里历", async () => {
  const input = {
    question: '古历时刻推演',
    divinationTime: preReformIso,
    xiaoliuren: { rule: 'common' as const },
  };
  const current = await calculate('xiaoliuren', input);
  const currentData = current.data as {
    lunarMonth: number;
    lunarDay: number;
    hourIndex: number;
    ganzhi: { day: string };
    calculation: { stepsText: string };
    sequence: { hour: { name: string } };
    primary: { name: string };
  };
  assert.equal(currentData.lunarMonth, 1);
  assert.equal(currentData.lunarDay, 23);
  assert.equal(currentData.ganzhi.day, '戊寅');

  // a791a181 按儒略历 1500-03-03 18:00（农历二月初四、酉时/戊子日）推导：月2、日5、时14
});

test('卢恩与牙牌抽满时锁定完成时刻，修改问题不改时刻、重抽刷新时刻且追问一致', async (t) => {
  const t0 = '2026-08-24T15:59:59.000Z';
  const t1 = '2026-08-24T16:00:01.000Z';
  const t2 = '2026-08-25T16:00:01.000Z';
  t.mock.timers.enable({ apis: ['Date'], now: new Date(t0) });

  // 1. 卢恩
  const runesBase = {
    method: 'runes',
    question: '工作走向如何？',
    timeMode: 'current',
    liveNowDate: new Date(),
    runesSpread: 'three',
    runesThreeMode: 'time',
    runesAllowReversed: true,
    runesDrawMode: 'interactive',
    runesDrawnCards: [],
  } as DivinationFormStateSnapshot;
  const runeCards = [
    { id: 1, runeId: 'fehu', name: 'Fehu', position: '过去', reversed: false },
    { id: 2, runeId: 'uruz', name: 'Uruz', position: '现在', reversed: true },
    { id: 3, runeId: 'ansuz', name: 'Ansuz', position: '未来', reversed: false },
  ];
  const runesPartial = createRunesDraw('three', 'time', runeCards.slice(0, 2));
  assert.equal(runesPartial.runesDrawnAt, undefined);

  t.mock.timers.setTime(Date.parse(t1));
  const runesDone = { ...runesBase, ...createRunesDraw('three', 'time', runeCards) };
  const runesPayload = runesInput.parse(buildDivinationPayload(runesDone));
  assert.equal(runesPayload.currentTime, t1);
  const runesRes = await calculate('runes', runesPayload);
  assert.equal((runesRes.data as { timestamp: number }).timestamp, Date.parse(t1));

  t.mock.timers.setTime(Date.parse(t2));
  const runesEdited = runesInput.parse(buildDivinationPayload({ ...runesDone, question: '换一个问法' }));
  assert.equal(runesEdited.currentTime, t1);
  assert.deepEqual(runesEdited, { ...runesPayload, question: '换一个问法' });

  const runesReset = createRunesDraw('three', 'time', []);
  assert.equal(runesReset.runesDrawnAt, undefined);
  assert.equal(runesInput.parse(buildDivinationPayload({ ...runesDone, ...runesReset })).currentTime, undefined);

  const runesRedrawn = runesInput.parse(buildDivinationPayload({
    ...runesDone,
    ...createRunesDraw('three', 'time', runeCards),
  }));
  assert.equal(runesRedrawn.currentTime, t2);
  assert.ok((await reprompt({ method: 'runes', result: runesRes, question: '补充追问' })).prompt.text.includes('【问题】'));

  // 2. 牙牌
  t.mock.timers.setTime(Date.parse(t0));
  const yapaiBase = {
    method: 'yapai',
    question: '此事可成否？',
    timeMode: 'current',
    liveNowDate: new Date(),
    yapaiSpread: 'single-set',
    yapaiDrawMode: 'interactive',
    yapaiDrawnCards: [],
  } as DivinationFormStateSnapshot;
  const yapaiCards = [
    { id: 1, name: '天牌一' },
    { id: 2, name: '天牌二' },
    { id: 3, name: '地牌三' },
  ];
  const yapaiPartial = createYapaiDraw('single-set', yapaiCards.slice(0, 2));
  assert.equal(yapaiPartial.yapaiDrawnAt, undefined);

  t.mock.timers.setTime(Date.parse(t1));
  const yapaiDone = { ...yapaiBase, ...createYapaiDraw('single-set', yapaiCards) };
  const yapaiPayload = yapaiInput.parse(buildDivinationPayload(yapaiDone));
  assert.equal(yapaiPayload.currentTime, t1);
  const yapaiRes = await calculate('yapai', yapaiPayload);
  assert.equal((yapaiRes.data as { timestamp: number }).timestamp, Date.parse(t1));

  t.mock.timers.setTime(Date.parse(t2));
  const yapaiEdited = yapaiInput.parse(buildDivinationPayload({ ...yapaiDone, question: '再问细节' }));
  assert.equal(yapaiEdited.currentTime, t1);
  assert.deepEqual(yapaiEdited, { ...yapaiPayload, question: '再问细节' });

  const yapaiReset = createYapaiDraw('single-set', []);
  assert.equal(yapaiReset.yapaiDrawnAt, undefined);
  assert.equal(yapaiInput.parse(buildDivinationPayload({ ...yapaiDone, ...yapaiReset })).currentTime, undefined);

  const yapaiRedrawn = yapaiInput.parse(buildDivinationPayload({
    ...yapaiDone,
    ...createYapaiDraw('single-set', yapaiCards),
  }));
  assert.equal(yapaiRedrawn.currentTime, t2);
  assert.ok((await reprompt({ method: 'yapai', result: yapaiRes, question: '补充追问' })).prompt.text.includes('【问题】'));
});
