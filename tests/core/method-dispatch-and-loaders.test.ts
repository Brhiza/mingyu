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

// SHA-256 includes the current 半合/拱合 scoring weights and 自刑 pillarHits parity. Hash data and summary in field order, and hash the raw prompt separately.
const fortuneCases = [
  {
    name: '个人日运与 13 时辰', input: daily, timeline: { hours: 13 },
    data: '8f8e59a80cef0588d0204e553d2a9ea7bdd2bb449a59fa229f2835ff1419010e',
    summary: '7e5e66f116b1c1ecd1b6b60602ebf32ee46e2a5849caf2bb8f16e1d93bee7968',
    prompt: '1e4e210440e1723cf9e868deb10815d81c989b7ea102ab937048ca722c36e8a8',
  },
  {
    name: '个人年运与十二流月', input: yearly, timeline: { months: 12 },
    data: '19a9b7d55b1fe6d07c3a72c29537266cc7c513cf0776c90eb6823fde27cbeca3',
    summary: '6fe0185cbc550a93fa252ace5f8038d1823be798247e79d6b1e47cbef90cdae4',
    prompt: '176e5f72a650988ef33bc2303af0b8b8d332ea816841e8c1c85dec50edf6a23c',
  },
  {
    name: '第二个个人年运完整详批',
    input: { ...yearly, birth: secondBirth, target: { year: 2024 }, gender: 'male', prompt: { detailMode: 'full', topic: 'career' } },
    timeline: { months: 12 },
    data: '9a19c1577fec6a0717e607d0d15e41804406474f7344909b4a2f1b5c84edca74',
    summary: '88cc97edfba856e5f813e8246d967fe48a3b56d43b00fe434742847c34092658',
    prompt: '42a62ada9c90082abba57461399324ecf31795a865342b5d309f71f901633767',
  },
  {
    name: '个人闰年月运与全月逐日',
    input: { ...daily, birth: secondBirth, scope: 'monthly', target: { year: 2024, month: 2 }, prompt: { detailMode: 'full', topic: 'wealth' } },
    timeline: { solarTerms: 2, days: 29 },
    data: 'cbce7da8e9401eec29cad88fd395ae950e3f7597b8b3af1553975fd642edb185',
    summary: 'cc2cd7e874d9ae02a7fb49e9e722e4a1022cbf521a17c98673fcfbf4adbf8717',
    prompt: 'c8a6aa972be1cb15014d670ab0e5fca693dcf951026c50b51d5cd609e48d6bcd',
  },
  {
    name: '未知时辰一月月运与全月逐日',
    input: { ...daily, birth: thirdBirth, scope: 'monthly', target: { year: 2026, month: 1 }, gender: 'male' },
    timeline: { solarTerms: 2, days: 31 },
    data: 'fa6631a1cbea0732be1d43774d8ce9542f7821cb0b0cddd7fb3d9ed270ec8b7f',
    summary: '0d64dbdc5c5be552240f7b0d81d9fbab01e6ccfa9e515f0c4f550c7af914d15a',
    prompt: '2128d8f503c673a34d1c8889d358e7234901ee215ea5f6f4e76d3188d984452b',
  },
  {
    name: '通用年运与十二流月',
    input: { currentTime, scope: 'yearly', target: { year: 2026 }, question: '全年节奏如何？' },
    timeline: { months: 12 },
    data: '9605fd1e385e3191655d4d6d44b81a29e8fe42d774a089303488bea1efe7e943',
    summary: '8448fd75dc67864d02cb9f8b5c52b8a538e49a71afd52288da085c63b34b0bf5',
    prompt: '45bb2a10ece34d228d46d884dc7e144d4c69be03f5de730e7f2ee8e785ead311',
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
  ['liuyao', { liuyao: { method: 'manual', yaos: [7, 8, 9, 7, 8, 6] } }, 4, '59392da5710a696c70197e3f5c0ad6a8f4e79cc3737d7acdaac0bac2cd09d08b'],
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
