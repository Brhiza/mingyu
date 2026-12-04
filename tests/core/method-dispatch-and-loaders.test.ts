import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { calculate } from '../../src/core';
import * as school from '../../src/systems/school-algorithms';
import * as digest from '../../src/systems/situation-digest';
import * as scoring from '../../src/systems/fortune/scoring';
import { getYearlyMonthWindows } from '../../src/systems/fortune/timeline';

const sha256 = (text: string) => createHash('sha256').update(text).digest('hex');

test('三个门面保留原有运行时导出，所有入口均可调用', () => {
  const facades = [
    [school, [
      'formatSchoolAlgorithmSection',
      'evaluateMeihuaSchoolAlgorithms',
      'evaluateLiurenSchoolAlgorithms',
      'evaluateQimenSchoolAlgorithms',
      'evaluateZiweiSchoolAlgorithms',
      'evaluateBazhaiSchoolAlgorithms',
      'evaluateXuankongSchoolAlgorithms',
      'evaluateAstrolabeSchoolAlgorithms',
      'evaluateTaiyiSchoolAlgorithms',
      'evaluateJinkoujueSchoolAlgorithms',
      'evaluateXiaoliurenSchoolAlgorithms',
      'evaluateTarotSchoolAlgorithms',
      'evaluateLenormandSchoolAlgorithms',
      'evaluateWuyunSchoolAlgorithms',
      'evaluateAlmanacSchoolAlgorithms',
      'evaluateQizhengSchoolAlgorithms',
      'evaluateLiuyaoSchoolAlgorithms',
    ]],
    [digest, ['buildLiurenLifeYearSection', 'buildQimenMatterFocusSection', 'buildMethodSituationDigest']],
    [scoring, ['buildFortuneOverview']],
  ] as const;
  for (const [facade, names] of facades) {
    assert.deepEqual(Object.keys(facade).sort(), [...names].sort());
    for (const [name, value] of Object.entries(facade)) {
      assert.equal(typeof value, 'function', name);
    }
  }
  assert.equal(school.formatSchoolAlgorithmSection([]), '');
  assert.deepEqual(digest.buildMethodSituationDigest('toString', {}), []);
  assert.deepEqual(digest.buildMethodSituationDigest('fortune', null), []);
});

const currentTime = '2026-06-15T04:00:00Z';
const daily = {
  currentTime,
  question: '问题',
  scope: 'daily',
  target: { year: 2026, month: 11, day: 19 },
  birth: { year: 1990, month: 5, day: 15, clock: { kind: 'exact', hour: 14, minute: 30, second: 0 }, timezone: 8 },
  gender: 'female',
  caseName: '示例',
  location: { latitude: 39.9, longitude: 116.4 },
} as const;
const yearly = { ...daily, scope: 'yearly', target: { year: 2026 } } as const;
const secondBirth = { year: 1995, month: 9, day: 12, clock: { kind: 'exact', hour: 16, minute: 30, second: 0 }, timezone: 8 } as const;
const thirdBirth = { year: 1992, month: 8, day: 12, clock: { kind: 'unknown' }, timezone: 8 } as const;

// SHA-256 includes the current 半合/拱合 scoring weights. Hash data and summary in field order, and hash the raw prompt separately.
const fortuneCases = [
  {
    name: '个人日运与 13 时辰', input: daily, timeline: { hours: 13 },
    data: 'a5b2ff157d69749cc21985f1387e43fb5326c2d472bc385eeb583db1a96fa526',
    summary: '4418ddb925ed0092fa06d3ad9300406a0b2edfb92c429b135ba5074a32b00ad6',
    prompt: 'a4c6a7df5f42a09dbfe2c172702b909c57be3f93900e869758f0973cdfc5bd45',
  },
  {
    name: '个人年运与十二流月', input: yearly, timeline: { months: 12 },
    data: 'e424de049b4a334f6708ba4526b7dea7233dc6136b5a23f175a1adbd5d550067',
    summary: 'b24f229529dbb27c667a3f9a9ee8d20f9fc6193ebeda63bee3ca9ebd23277d3f',
    prompt: '1f6c45b9163e59f642960b8238446ba0a7dfaee779ae197ad3e3392eb9ad5f8c',
  },
  {
    name: '第二个个人年运完整详批',
    input: { ...yearly, birth: secondBirth, target: { year: 2024 }, gender: 'male', prompt: { detailMode: 'full', topic: 'career' } },
    timeline: { months: 12 },
    data: 'fb78b3ef39e9ced8d31770bd4cf1fc1678c4ef9aeed1c8e70369fe4bdfea1e87',
    summary: '76a44cefd2a58054331937de2321f6b6397cf21cdb36653d2469322eb248e427',
    prompt: 'f710512e8d595361744c12e78dfe13b5bf9f94e097b55615bbbe65d80832db49',
  },
  {
    name: '个人闰年月运与全月逐日',
    input: { ...daily, birth: secondBirth, scope: 'monthly', target: { year: 2024, month: 2 }, prompt: { detailMode: 'full', topic: 'wealth' } },
    timeline: { solarTerms: 2, days: 29 },
    data: '3425effc690efd7225491687000c7500da0ac3cd97ddf01e77e9d419e8b79089',
    summary: '35525981558ada82862043c11263090344dc8a5d1bac6b0e44922652a426eada',
    prompt: 'aa5fb5186d72b82e1b7bd1e1ff7dabbc4371639dd088ad86174fb6145553100b',
  },
  {
    name: '未知时辰一月月运与全月逐日',
    input: { ...daily, birth: thirdBirth, scope: 'monthly', target: { year: 2026, month: 1 }, gender: 'male' },
    timeline: { solarTerms: 2, days: 31 },
    data: 'd139038527245e1bad4fa959956cd42b4236dd13398d5d644336a3dee4ee39e1',
    summary: '5f0410039612177e2f66f0a671bb98fb1bdfd8c5ee06cf033485bf356bad9d65',
    prompt: 'b89f804183e9adede8c1f18207a6dec4b2b06c1274e603cf2f2e15de2b054d37',
  },
  {
    name: '通用年运与十二流月',
    input: { currentTime, scope: 'yearly', target: { year: 2026 }, question: '全年节奏如何？' },
    timeline: { months: 12 },
    data: '9e753e5047f8dc1619e632c88469021894588266785b657847dad4ef2961b1b5',
    summary: '8448fd75dc67864d02cb9f8b5c52b8a538e49a71afd52288da085c63b34b0bf5',
    prompt: 'c83b8a62680d35c49c6fe16fa334001490424e77f16d6ea7296ea3a83b6f5499',
  },
];

for (const fixture of fortuneCases) {
  test(`运势黄金样例 · ${fixture.name}`, async () => {
    const result = await calculate('fortune', fixture.input);
    const actual = result.data as { timeline: Record<string, unknown[]> };
    const lengths = Object.fromEntries(Object.entries(actual.timeline).map(([key, entries]) => [key, entries.length]));
    assert.deepEqual(lengths, fixture.timeline);
    assert.equal(sha256(JSON.stringify(result.data)), fixture.data, '完整 data JSON 与时间线');
    assert.equal(sha256(JSON.stringify(result.summary)), fixture.summary, '完整 summary JSON');
    assert.equal(sha256(result.prompt.text), fixture.prompt, '提示词 UTF-8');
  });
}

test('重复与并发请求不会复用可变的历法响应或节气窗口', async () => {
  const before = await calculate('fortune', yearly);
  const expected = sha256(JSON.stringify(before.data));
  const data = before.data as {
    calendar: { ganzhi: { year: string }; recommends: string[]; gods: { name: string }[] };
  };
  data.calendar.ganzhi.year = '改写';
  data.calendar.recommends.push('改写');
  data.calendar.gods[0].name = '改写';

  const windows = getYearlyMonthWindows(2026);
  windows[0].midTs = 0;
  windows.pop();
  const freshWindows = getYearlyMonthWindows(2026);
  assert.equal(freshWindows.length, 12);
  assert.notEqual(freshWindows[0].midTs, 0);

  const [left, right] = await Promise.all([calculate('fortune', yearly), calculate('fortune', yearly)]);
  assert.equal(sha256(JSON.stringify(left.data)), expected);
  assert.equal(sha256(JSON.stringify(right.data)), expected);
});

const digestCases = [
  ['bazi', { birth: daily.birth, gender: 'male' }, 4, '955480a6e85f162247dcef519ecb236b70976b77af6ec36002800d1e6acef6ab'],
  ['ziwei', { birth: daily.birth, gender: 'male' }, 2, '7464479715e704e42698f6ef4e541b5b17161791c1a9b2254cad4c6596931982'],
  ['qimen', { divinationTime: currentTime }, 3, 'd8898d5d6724de6d64fc10491c0a2cb530e23b64113ee42eb517f73261fb4cb2'],
  ['liuyao', { liuyao: { method: 'manual', yaos: [7, 8, 9, 7, 8, 6] } }, 4, '7001d9d4d5dafa2b2eb9d1a13d8c32f3c2e015200fc581532e38c6d7840e2ee7'],
  ['liuren', { divinationTime: currentTime }, 3, '7468f6ea3c9acc93afb56d82feee0df058718b1cca348d77ae5cf2d535396371'],
  ['meihua', { meihua: { method: 'time' } }, 3, 'af7b3ccec1bee86f1bbe1bfa10d85ae98a46b8dd5bde5ca4d90f7aa271b50bad'],
] as const;

for (const [method, input, length, expected] of digestCases) {
  test(`局势要点黄金样例 · ${method}`, async () => {
    const question = '近期工作合作能否顺利推进？';
    const { data } = await calculate(method, { ...input, currentTime, question });
    const lines = digest.buildMethodSituationDigest(method, data, question);
    assert.equal(lines.length, length);
    assert.equal(sha256(JSON.stringify(lines)), expected);
  });
}
