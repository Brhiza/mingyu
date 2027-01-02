import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { extractBirthProfiles } from '../../src/router-model/birth-extractor';
import { extractSeasonalMonths, resolveYear } from '../../src/router-model/date-range-parser';
import { matchExplicitMethod } from '../../src/router-model/feature-intents';
import { inferFortuneScope } from '../../src/router-model/fortune-scope';
import { normalizeQuery } from '../../src/router-model/feature-query';
import { scoreLocalMethodHistory } from '../../src/router-model/local-preferences';
import { decodeMatrix } from '../../src/router-model/model-decode';
import { embedQuery, predictQueryMultiTask } from '../../src/router-model/neural-inference';
import { parseCalendarNumber } from '../../src/router-model/text-patterns';
import { inferFloorPlanFromRgba } from '../../src/app/components/fengshui/floorplan-vision-engine';
import { extractSlots } from '../../src/router-model/slot-ner-inference';

describe('audit regressions: router, date parsing, vision, and slot NER', () => {
  test('lunar month names 腊月/冬月/正月 are classified as lunar', () => {
    const la = extractBirthProfiles('1995年腊月十五男');
    assert.equal(la.profiles[0]?.calendarType, 'lunar');
    assert.equal(la.profiles[0]?.month, 12);
    assert.equal(la.profiles[0]?.day, 15);

    const dong = extractBirthProfiles('1995年冬月二十女');
    assert.equal(dong.profiles[0]?.calendarType, 'lunar');
    assert.equal(dong.profiles[0]?.month, 11);
    assert.equal(dong.profiles[0]?.day, 20);

    const zheng = extractBirthProfiles('1995年正月二十男');
    assert.equal(zheng.profiles[0]?.calendarType, 'lunar');
    assert.equal(zheng.profiles[0]?.month, 1);
    assert.equal(zheng.profiles[0]?.day, 20);
  });

  test('三十一 parses as day 31 instead of truncating to 30', () => {
    const p1 = extractBirthProfiles('1995年十二月三十一日男');
    assert.equal(p1.profiles[0]?.day, 31);
    const p2 = extractBirthProfiles('1995年三月三十一女');
    assert.equal(p2.profiles[0]?.day, 31);
  });

  test('single-person past-event query stays single-person and partner traits do not leak onto person 1', () => {
    const past = extractBirthProfiles('我1995年5月10日出生，2025年5月1日分手了，今年还能复合吗');
    assert.equal(past.isTwoPerson, false);
    assert.equal(past.profiles.length, 1);

    const partner = extractBirthProfiles('我1995年5月10日出生，对方97年上海女孩晚上9点');
    assert.equal(partner.profiles[0]?.gender, undefined);
    assert.equal(partner.profiles[0]?.birthPlace ?? undefined, undefined);
    assert.equal(partner.profiles[0]?.hour ?? undefined, undefined);
    assert.match(partner.profiles[0]?.summary ?? '', /性别待定/);
  });

  test('negation handling and software-word exclusions', () => {
    const check = (raw: string) => matchExplicitMethod(raw, normalizeQuery(raw));
    assert.equal(check('我非常想看bazi'), 'bazi');
    assert.equal(check('不要紧我想看八字'), 'bazi');
    assert.equal(check('别看紫微斗数，只看八字'), 'bazi');
    assert.notEqual(check('without tarot, just check my future'), 'tarot');
    assert.equal(check('排一个八字，不要用紫微'), 'bazi');
    assert.equal(check('排一个八字，不要合婚'), 'bazi');
    assert.equal(extractBirthProfiles('排一个八字，不要合婚').isTwoPerson, false);
    assert.notEqual(check('我最近用 maya 建模遇到瓶颈，帮我起一卦'), 'maya');
  });

  test('2027年初 maps to Jan-Mar', () => {
    const scope = inferFortuneScope('2027年初运势怎么样', 2027, { year: 2027, month: 1, day: 2 });
    assert.deepEqual(scope.months, [
      { year: 2027, month: 1 },
      { year: 2027, month: 2 },
      { year: 2027, month: 3 },
    ]);
  });

  test('transparent floorplan RGBA alpha-composites over white to match white background', () => {
    const size = 64;
    const whiteBg = new Uint8ClampedArray(size * size * 4);
    const transparentBg = new Uint8ClampedArray(size * size * 4);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const idx = (y * size + x) * 4;
        const isWall = (x >= 10 && x <= 53 && (y === 10 || y === 11 || y === 52 || y === 53)) ||
          (y >= 10 && y <= 53 && (x === 10 || x === 11 || x === 52 || x === 53));
        if (isWall) {
          whiteBg[idx] = whiteBg[idx + 1] = whiteBg[idx + 2] = 0;
          whiteBg[idx + 3] = 255;
          transparentBg[idx] = transparentBg[idx + 1] = transparentBg[idx + 2] = 0;
          transparentBg[idx + 3] = 255;
        } else {
          whiteBg[idx] = whiteBg[idx + 1] = whiteBg[idx + 2] = 255;
          whiteBg[idx + 3] = 255;
          transparentBg[idx] = transparentBg[idx + 1] = transparentBg[idx + 2] = 0;
          transparentBg[idx + 3] = 0;
        }
      }
    }
    const whitePred = inferFloorPlanFromRgba(whiteBg, size, size);
    const transPred = inferFloorPlanFromRgba(transparentBg, size, size);
    assert.deepEqual(transPred.structClasses, whitePred.structClasses);
    assert.deepEqual(transPred.roomClasses, whitePred.roomClasses);
  });

  test('slot NER foldChar handles emoji surrogate pairs with valid UTF-16 span offsets', () => {
    const text = '😀😂1995-05-10上海女';
    const spans = extractSlots(text);
    assert.ok(spans.length > 0);
    for (const span of spans) {
      assert.equal(text.slice(span.start, span.end), span.text);
    }
    const dateSpan = spans.find((s) => s.type === 'DATE');
    assert.equal(dateSpan?.text, '1995-05-10');
  });

  test('2-digit birth year uses dynamic pivot with elder/birth context and skips future event dates', () => {
    const elder = extractBirthProfiles('爷爷28年3月15日寅时出生，看八字');
    assert.equal(elder.profiles[0]?.year, 1928);

    const moving = extractBirthProfiles('28年3月15日搬家吉日');
    assert.equal(moving.profiles.length, 0);

    const baby = extractBirthProfiles('27年1月1日10点出生男孩');
    assert.equal(baby.profiles[0]?.year, 2027);
  });

  test('parseCalendarNumber, resolveYear, and local history ignore prototype keys', () => {
    for (const key of ['constructor', 'toString', '__proto__', 'hasOwnProperty']) {
      assert.ok(Number.isNaN(parseCalendarNumber(key)));
      assert.ok(Number.isNaN(resolveYear(key, 2026)));
      assert.equal(scoreLocalMethodHistory(key as never, {}), 0);
    }
    assert.ok(Number.isNaN(parseCalendarNumber('十十')));
    assert.ok(Number.isNaN(parseCalendarNumber('廿x')));
    assert.equal(parseCalendarNumber('正'), 1);
    assert.equal(parseCalendarNumber('腊'), 12);
    assert.equal(parseCalendarNumber('廿'), 20);
    assert.equal(parseCalendarNumber('廿五'), 25);
    assert.equal(resolveYear('明年', 2026), 2027);
  });

  test('extractSeasonalMonths bounds extreme year-end ranges', () => {
    const monthWindow = (count: number, offset = 0, start = { year: 2026, month: 1 }) =>
      Array.from({ length: count }, (_, i) => {
        const total = start.year * 12 + start.month - 1 + offset + i;
        return { year: Math.floor(total / 12), month: ((total % 12) + 12) % 12 + 1 };
      });
    const wide = extractSeasonalMonths('1000年底到2999年', { year: 2026, month: 1, day: 1 }, monthWindow);
    assert.ok(wide.length <= 2412);
    assert.deepEqual(extractSeasonalMonths('2999年底到1900年', { year: 2026, month: 1, day: 1 }, monthWindow), []);
  });

  test('decodeMatrix validates tensor dimensions and lengths', () => {
    assert.throws(() => decodeMatrix({ rows: -1, cols: 2, wInt8: '', scales: [], bias: [] }), RangeError);
    assert.throws(() => decodeMatrix({ rows: 2, cols: 2, wInt8: 'AA==', scales: [1, 1], bias: [0, 0] }), RangeError);
    assert.throws(() => decodeMatrix({ rows: 2, cols: 1, wInt8: 'AAA=', scales: [1], bias: [0, 0] }), RangeError);
    assert.throws(() => decodeMatrix({ rows: 2, cols: 1, wInt8: 'AAA=', scales: [1, 1], bias: [0] }), RangeError);
  });

  test('neural inference bounds oversized queries and isolates cached embeddings', () => {
    const huge = `${'我想看看事业和财运走向。'.repeat(400)}😀`;
    const start = performance.now();
    const pred = predictQueryMultiTask(huge);
    const emb1 = embedQuery('今年事业运势如何');
    assert.ok(Number.isFinite(pred.topic.confidence));
    assert.ok(performance.now() - start < 2000);
    const saved0 = emb1[0];
    emb1[0] = 999;
    const emb2 = embedQuery('今年事业运势如何');
    assert.equal(emb2[0], saved0);
  });

  test('matchExplicitMethod avoids slow backtracking on long non-matching inputs', () => {
    const huge = `${'周易'.repeat(5000)}普通句子${'倒推'.repeat(5000)}`;
    const start = performance.now();
    assert.equal(matchExplicitMethod(huge, normalizeQuery(huge)), null);
    assert.ok(performance.now() - start < 100);
  });
});
