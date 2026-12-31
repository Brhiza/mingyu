import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test, describe } from 'node:test';
import { westernDeltaT } from '../../src/systems/astrology/western-clock';
import { Engine, jdTT, julianDay, solarReturn, type XyzSource } from 'caelus';
import { embeddedData } from 'caelus/data-embedded';
import { calculate } from '../../src/calculate';
import { packRepromptToken, toCompactResult, unpackRepromptToken } from '../../src/core/compact';
import { type StaticDatasetName } from '../../src/data/loaders/static-data';
import { localStaticDataset } from '../../src/systems/static-data-local';
import { calculateAstrolabeIndependentData } from '../../src/systems/astrolabe';
import { EmbeddedEphemeris } from '../../src/systems/astrology/ephemeris';
import { solveDesignJulianDay } from '../../src/systems/human-design';
import { baziIndependent } from '../../src/systems/bazi';
import { calculateUnknownBaziTime, computeApproximateFortune } from '../../src/systems/bazi/unknown-time';
import { resolveBaziRules } from '../../src/systems/defaults';
import { calculateDecadalTimeline } from '../../src/systems/luck';
import { getMonthCommanderAt } from '../../src/systems/bazi/season';
import { computeMinglu } from '../../src/systems/minglu';
import {
  createTimezoneOffsetReader,
  createUtcTimestamp,
  getUtcDateTimeParts,
  HOUR_MS,
  listCivilTimeCandidates,
  shiftUtcTimestampByTimezone,
} from '../../src/systems/shared/civil-time';
import { formatPromptInstant } from '../../src/systems/shared/fixed-offset-time';
import { vedic } from '../../src/systems/vedic';
import { ziweiIndependent } from '../../src/systems/ziwei';
import {
  currentTime,
  birth,
  location,
  request,
  date,
  shanghaiSkyBirth,
  success,
  failure,
  promptBlock,
  exactClock,
  unknownBirth,
  env,
  post,
  readRebuildRecipe,
  encodeRebuildRecipe,
} from './ephemeris-fixtures';
import { type AsteroidName } from '../../src/core/runtime-context';
import worker from '../../src/worker';
import { isRemoteSnapshotContext, remoteCalculationContext, REMOTE_COMPACT_BYTES } from '../../src/core/worker-budget';

describe("ephemeris numerical parity", () => {
  test('Ziwei implicit prompt timing uses the same lunar, Lichun and birthday rules as an explicit reference', async () => {
    const heading = '【运限动态与流年四化（压平精要）】';
    const question = '今年事业如何';
    for (const [instant, rules, expectedYear, age, currentDecade] of [
      ['2023-06-15T04:00:00Z', undefined, 2023, 35, /田宅..\(35-44·当前\)/u],
      ['2023-06-15T04:00:00Z', { ageDivide: 'birthday' }, 2023, 34, /福德..\(25-34·当前\)/u],
      ['2023-01-25T04:00:00Z', { horoscopeDivide: 'normal' }, 2023, 35, /田宅..\(35-44·当前\)/u],
      ['2023-01-25T04:00:00Z', { horoscopeDivide: 'exact' }, 2022, 35, /田宅..\(35-44·当前\)/u],
    ] as const) {
      const input = { question, currentTime: instant, birth: { ...birth, month: 1 }, gender: 'female', rules };
      const implicit = await calculate('ziwei', input);
      const explicit = await calculate('ziwei', { ...input, referenceTime: instant });
      assert.equal(explicit.data.reference?.layers.age.nominalAge, age);
      const block = promptBlock(explicit.prompt.text, heading);
      assert.match(block, currentDecade);
      assert.match(block, new RegExp(`流年：(?:\\n- )?${expectedYear}`));
      assert.equal(promptBlock(implicit.prompt.text, heading), block);
      const replay = await success(await request('/api/prompt', { method: 'ziwei', result: implicit, question }));
      assert.equal(promptBlock(replay.prompt.text, heading), block);
    }
  });

  // Caelus 的默认速度差分步长较大，位置与经纬度按原始数值逐字段对照。
  // 两次独立查表取前后各一分钟，复核现行站逆、相位采用的瞬时日速。
  function atMinute(stock: Engine, body: string, jd: number, options: Parameters<Engine['position']>[2]) {
    const h = 1 / 1440;
    const a = stock.position(body, jd - h, options), b = stock.position(body, jd + h, options);
    const difference = b.lon - a.lon;
    const speed = (difference > 180 ? difference - 360 : difference <= -180 ? difference + 360 : difference) / (2 * h);
    return { ...stock.position(body, jd, options), speed, latSpeed: (b.lat - a.lat) / (2 * h), retrograde: speed < 0 };
  }

  test('embedded ephemeris matches stock Caelus across bodies, epochs and zodiac modes', () => {
    const stock = new Engine(embeddedData);
    const embedded = new EmbeddedEphemeris(embeddedData);
    for (const year of [1900, 1950, 1990, 2000, 2026, 2050, 2100]) {
      for (const month of [1, 5, 9]) {
        const jd = julianDay(year, month, 15, 14, 30);
        for (const body of stock.bodies()) {
          assert.deepEqual(embedded.ecliptic(body, jdTT(jd)), stock.ecliptic(body, jdTT(jd)), `${body} at ${jd}`);
          for (const zodiac of ['tropical', 'sidereal:lahiri'] as const) {
            const options = { zodiac };
            assert.equal(embedded.longitude(body, jd, options), stock.longitude(body, jd, options), `${body} ${zodiac} at ${jd}`);
            assert.deepEqual(embedded.position(body, jd, options), atMinute(stock, body, jd, options), `${body} ${zodiac} at ${jd}`);
          }
        }
        const sun = stock.longitude('sun', jd);
        assert.deepEqual(solveDesignJulianDay(jd, sun, embedded), solveDesignJulianDay(jd, sun, stock));
        const calibrated = new Engine({ ...embeddedData, deltaTSeconds: westernDeltaT });
        const calibratedSun = calibrated.longitude('sun', jd);
        assert.deepEqual(solveDesignJulianDay(jd, calibratedSun), solveDesignJulianDay(jd, calibratedSun, calibrated));
      }
    }
  });

  test('registering a Mercury source replaces warm tropical and Lahiri ephemeris samples and positions', () => {
    const jd = julianDay(1990, 5, 15, 14, 30);
    const data = { ...embeddedData, chebPacks: { mercury: { jd0: jd - 2, seg_days: 4, segments: [[[2], [1], [0.5]]] } } };
    const stock = new Engine(data);
    const embedded = new EmbeddedEphemeris(data);
    const checkPositions = () => {
      for (const zodiac of ['tropical', 'sidereal:lahiri'] as const) {
        const options = { zodiac };
        assert.equal(embedded.longitude('mercury', jd, options), stock.longitude('mercury', jd, options));
        assert.deepEqual(embedded.position('mercury', jd, options), atMinute(stock, 'mercury', jd, options));
      }
    };
    checkPositions();
    const replacements: XyzSource[] = [{ xyz: () => [2, 1, -0.5] }, { xyz: () => [-2, 0.5, 1] }];
    for (const source of replacements) {
      const previous = embedded.position('mercury', jd);
      assert.equal(embedded.registerSource('mercury', source), embedded);
      stock.registerSource('mercury', source);
      checkPositions();
      const replaced = embedded.position('mercury', jd);
      assert.notEqual(replaced.lon, previous.lon);
      assert.notEqual(replaced.speed, previous.speed);
    }
  });

  test('Vedic reuses isolated natal facts while selecting Dashas at the new exact instant', async () => {
    const input = { question: '请说明重点', birth: shanghaiSkyBirth };
    const initial = await vedic(input, currentTime);
    const { dashas, shadbala, ashtakavarga } = structuredClone(initial.data);
    const boundary = dashas.active!.vimshottari.antarPeriod!.endIso;
    initial.data.shadbala.ranking.length = 0;
    initial.data.ashtakavarga.savByHouse[0] = -1;
    initial.data.dashas.vimshottariTimeline[0].years = 0;
    const later = await vedic({ ...input, referenceTime: boundary });
    assert.deepEqual(later.data.shadbala, shadbala);
    assert.deepEqual(later.data.ashtakavarga, ashtakavarga);
    assert.equal(later.data.dashas.vimshottariTimeline[0].years, dashas.vimshottariTimeline[0].years);
    assert.equal(later.data.dashas.active?.vimshottari.antarPeriod?.startIso, boundary);
    assert.equal(later.data.gochara.referenceTime, boundary);
    assert.ok(later.prompt.text.includes(formatPromptInstant(boundary, { timeZoneId: shanghaiSkyBirth.timeZoneId })));
  });

  test('solar-return roots on fresh reference clocks match the Caelus daily grid exactly', async () => {
    const stock = new Engine({ ...embeddedData, deltaTSeconds: westernDeltaT });
    for (const at of ['1990-05-15T05:30:01Z', '2026-05-14T04:00:00Z', '2026-05-14T04:00:01Z',
      '2026-06-15T04:00:00Z', '2026-06-15T04:00:01Z']) {
      const data = await calculateAstrolabeIndependentData({ birth: shanghaiSkyBirth,
        flow: { reference: { kind: 'instant', at }, techniques: ['solar-return'] } });
      const reference = Date.parse(at) / 86_400_000 + 2_440_587.5;
      const natal = data.basis.julianDay;
      const hits = solarReturn(stock, natal, Math.max(natal - 1 / 86_400, reference - 370), reference + 370);
      const expected = [hits.filter((jd) => jd <= reference).at(-1), hits.find((jd) => jd > reference)]
        .filter((jd) => jd !== undefined);
      const returns = data.flow?.solarReturn;
      assert.equal(returns?.status, 'calculated');
      assert.equal(returns.charts.length, expected.length, at);
      for (const [i, chart] of returns.charts.entries()) {
        const root = chart.julianDay;
        const angle = stock.longitude('sun', natal);
        assert.ok(Math.abs(root - expected[i]) * 86_400 < 1, at);
        assert.ok(Math.abs(stock.longitude('sun', root) - angle) < 1e-9, at);
        assert.ok(stock.longitude('sun', root - 1e-8) < angle && stock.longitude('sun', root + 1e-8) > angle);
      }
    }
  });

  test('January day and month questions use the civil year before the annual pillar changes', async () => {
    const january = '2026-01-15T04:00:00Z';
    const dayQuestion = '明天运势如何';
    const monthQuestion = '明年 6 月运势如何';
    const common = { birth: { ...birth, month: 1 }, gender: 'female', currentTime: january };
    const ziweiHeading = '【运限动态与流年四化（压平精要）】';
    const baziHeading = '【岁运动态与格局引动（压平精要）】';
    for (const referenceTime of [undefined, january]) {
      const input = { ...common, referenceTime };
      const ziwei = await calculate('ziwei', { ...input, question: dayQuestion });
      assert.match(promptBlock(ziwei.prompt.text, ziweiHeading), /流年：(?:\n- )?2025乙巳[\s\S]+参考流日[^\n]*2026\/1\/16：2026-01-16 00:00–23:00（UTC\+8，终点不含）庚寅/u);
      for (const method of ['bazi', 'minglu'] as const) {
        const details = { ...input, ...(method === 'minglu' ? { prompt: { detailMode: 'full' } } : {}) };
        const day = await calculate(method, { ...details, question: dayQuestion });
        const dayBlock = promptBlock(day.prompt.text, baziHeading);
        assert.match(dayBlock, /流年：(?:\n- )?2025乙巳/u);
        assert.match(dayBlock, /流日（共10段）：\n\[北京2026-01-16 00:00:00～23:00:00\)庚寅/u);
        const month = await calculate(method, { ...details, question: monthQuestion });
        const monthBlock = promptBlock(month.prompt.text, baziHeading);
        assert.match(monthBlock, /2027\/6(?:月|，)/u);
        assert.doesNotMatch(monthBlock, /2026\/6(?:月|，)/u);
      }
    }
    const method = 'minglu';
    const args = { method, input: { ...common, referenceTime: january, question: dayQuestion, location,
      include: { all: true }, prompt: { detailMode: 'full' } } };
    const result = await success(await request('/api/calculate', args));
    const compact = await success(await request('/api/calculate', { ...args, responseMode: 'compact' }));
    assert.match(compact.repromptToken, /^mingyu:v2:d2:/u);
    for (const saved of [{ method, result }, { repromptToken: compact.repromptToken }]) {
      const followed = await success(await request('/api/prompt', { ...saved, question: monthQuestion, currentTime: january }));
      assert.match(promptBlock(followed.prompt.text, baziHeading), /2027\/6(?:月|，)/u);
    }
  });

  test('profections use the consultation date for its annual row and the native civil date for tomorrow', async () => {
    const method = 'astrolabe';
    const heading = '【小限与年运窗口（压平精要）】';
    const skyBirth = { ...date, hour: 14, minute: 30, second: 0, timezone: 8, ...location };
    const flow = { reference: { kind: 'instant', at: '2035-01-15T00:00:00Z' }, techniques: ['profection'] };
    const args = { method, input: { birth: skyBirth, flow, question: '明年 6 月', currentTime } };
    const result = await success(await request('/api/calculate', args));
    assert.match(promptBlock(result.prompt.text, heading), /推运目标：2027年6月 小限（出生地当地时间）37岁·2宫天秤·年主金星/u);
    assert.equal(result.data.flow.profection.ageYears, 44);
    const compact = await success(await request('/api/calculate', { ...args, responseMode: 'compact' }));
    for (const saved of [{ method, result }, { repromptToken: compact.repromptToken }]) {
      const month = await success(await request('/api/prompt', { ...saved, question: '明年 6 月', currentTime }));
      assert.match(promptBlock(month.prompt.text, heading), /推运目标：2027年6月 小限（出生地当地时间）37岁·2宫天秤·年主金星/u);
      const year = await success(await request('/api/prompt', { ...saved, question: '2035年事业', currentTime }));
      assert.match(promptBlock(year.prompt.text, heading), /推运目标：2035年 小限（出生地当地时间）44岁·9宫.*→ 2035-05-15T14:30:00起 45岁·10宫/u);
    }

    const laBirth = { ...skyBirth, month: 1, day: 2, timezone: undefined, latitude: 34.05, longitude: -118.25,
      timeZoneId: 'America/Los_Angeles' };
    const laInput = { birth: laBirth, currentTime: '2026-01-01T02:00:00Z' };
    for (const question of ['明天事业', '2026年1月1日事业']) {
      const chart = await success(await request('/api/calculate', { method, input: { ...laInput, question } }));
      assert.match(promptBlock(chart.prompt.text, heading), /推运目标：2026-01-01 小限（出生地当地时间）35岁·12宫/u);
    }
  });

  test('Ziwei renders the actual 2101 annual pillar once', async () => {
    const method = 'ziwei';
    const referenceTime = '2101-06-15T04:00:00Z';
    const input = { birth, gender: 'female', question: '今年运势', currentTime: referenceTime, referenceTime };
    const result = await success(await request('/api/calculate', { method, input }));
    const heading = '【运限动态与流年四化（压平精要）】';
    const block = promptBlock(result.prompt.text, heading);
    assert.match(block, /流年：2101辛酉\([^\n]+2102壬戌\([^\n]+2103癸亥/u);
    assert.equal(block.match(/2101辛酉/gu)?.length, 1);
  });

  test('same-year profection keeps flow data separate from the requested month', async () => {
    const method = 'astrolabe';
    const heading = '【小限与年运窗口（压平精要）】';
    const flow = { reference: { kind: 'instant', at: '2026-01-15T00:00:00Z' }, techniques: ['profection'] };
    const question = '明年 6 月';
    const input = { birth: { ...date, hour: 14, minute: 30, second: 0, timezone: 8, ...location }, flow, question, currentTime };
    const result = await success(await request('/api/calculate', { method, input }));
    const compact = await success(await request('/api/calculate', { method, input, responseMode: 'compact' }));
    const followed = await success(await request('/api/prompt', { repromptToken: compact.repromptToken, question, currentTime }));
    for (const text of [result.prompt.text, followed.prompt.text]) {
      const block = promptBlock(text, heading);
      assert.match(block, /推运目标：2027年6月 小限（出生地当地时间）37岁·2宫天秤·年主金星/u);
      assert.match(block, /37岁年主：金星.*引动2宫/u);
      assert.doesNotMatch(block, /2026|35岁|36岁/u);
      assert.match(text, /2026-01-15/u);
    }
    assert.equal(result.data.flow.profection.ageYears, 35);
    assert.equal(result.data.flow.profection.annual.house, 12);
  });

  test('BaZi and Ziwei include the civil target year beside the pre-boundary annual years', async () => {
    const consultation = '2026-01-15T04:00:00Z';
    const common = { birth: { ...birth, month: 1 }, gender: 'female', currentTime: consultation, referenceTime: consultation };
    for (const [method, heading] of [
      ['bazi', '【岁运动态与格局引动（压平精要）】'],
      ['ziwei', '【运限动态与流年四化（压平精要）】'],
    ] as const) {
      for (const question of ['明年 6 月', '2027年6月']) {
        const result = await calculate(method, { ...common, question });
        const block = promptBlock(result.prompt.text, heading);
        const annual = block.match(/流年：[^\n]*(?:\n- [^\n]*)*/u)?.[0];
        assert.ok(annual);
        assert.deepEqual([...new Set(annual.match(/\d{4}[甲乙丙丁戊己庚辛壬癸][子丑寅卯辰巳午未申酉戌亥]/gu))],
          ['2025乙巳', '2026丙午', '2027丁未']);
        assert.match(block, /2027(?:\/|年)(?:\d+–)?6(?:–\d+)?(?:月|，)/u);
      }
    }
  });

  test('Minglu Qizheng uses the Shanghai civil day and the same palace clock as the standalone engine', async () => {
    const place = { latitude: 31.2, longitude: 121.5 };
    const civil = { year: 1990, month: 6, day: 15, timeZoneId: 'Asia/Shanghai' };
    const clock = { kind: 'exact', hour: 0, minute: 15, second: 0 } as const;
    for (const timeStandard of ['civil', 'true-solar'] as const) {
      const question = '本命';
      const result = await calculate('minglu', { question, currentTime, location: place,
        birth: { ...civil, clock, timeStandard, ...(timeStandard === 'true-solar' ? { longitude: place.longitude } : {}) },
        include: { qizheng: true, astrolabe: false, ziwei: false, bazhai: false },
      });
      const independent = await calculate('qizheng', { question, currentTime,
        birth: { ...civil, hour: clock.hour, minute: clock.minute, second: clock.second, ...place, timeStandard },
      });
      const chart = result.data.qizheng;
      assert.ok(chart);
      assert.equal(chart.basis.utcDateTime, '1990-06-14T15:15:00.000Z');
      assert.equal(chart.basis.timezone, 8);
      assert.equal(chart.basis.civilTimezone, 9);
      assert.equal(chart.basis.timeZoneId, civil.timeZoneId);
      assert.deepEqual(chart.basis.palaceClock, independent.data.basis.palaceClock);
      assert.deepEqual(chart.illumination, independent.data.illumination);
      assert.equal(chart.illumination.window.startUtcMs, Date.parse('1990-06-14T15:00:00Z'));
      assert.equal(chart.illumination.window.endUtcMs, Date.parse('1990-06-15T15:00:00Z'));

    }
  });

  test('unknown-time BaZi preserves full JSON across fortune directions, a jie and a leap-day clamp', async () => {
    const cases = [
      [{ year: 1990, month: 6, day: 15, timezone: 8 }, 'male', 'round-day', 'f85beb8507db9f2c2a5a3576ec611ea12f2682d5e11f9942f6e391dcaf75656a'],
      [{ year: 1990, month: 6, day: 15, timezone: 8 }, 'female', 'round-day', '9391521a0798c23bf6aff1dcbc7ac8c51ff2d6e968204ec72c041bfbd109956e'],
      [{ year: 1990, month: 6, day: 6, timezone: 8 }, 'female', 'exact-3days', 'e1d2603b0bce4e14f9e836ce86edbfe608775713c5db554c4af88bb3d15434bf'],
      [{ year: 1992, month: 2, day: 29, timezone: 8 }, 'female', 'round-day', 'dd9549292da89ae2c965a1abc807f86073928ac28a91a7275cd0c50a2c7623b9'],
    ] as const;
    for (const [input, gender, fortuneRule, hash] of cases) {
      const data = await calculateUnknownBaziTime(input, gender, undefined, resolveBaziRules({ fortuneRule }));
      assert.equal(data.segments.length, input.day === 6 ? 14 : 13);
      let cursor = Date.UTC(input.year, input.month - 1, input.day, -8);
      for (const segment of data.segments) {
        assert.equal(segment.startTimestamp, cursor);
        assert.deepEqual(segment.monthCommander, getMonthCommanderAt(cursor));
        assert.deepEqual(segment.monthCommander, getMonthCommanderAt(segment.endTimestamp - 1000));
        cursor = segment.endTimestamp;
      }
      assert.equal(cursor, Date.UTC(input.year, input.month - 1, input.day + 1, -8));
      assert.equal(createHash('sha256').update(JSON.stringify(data)).digest('hex'), hash);
    }
  });

  test('unknown-time BaZi segments own their repeated pillar facts', async () => {
    const { segments } = await calculateUnknownBaziTime({ year: 1990, month: 6, day: 15, timezone: 8 });
    const [first, second] = segments;
    for (const key of ['year', 'month', 'day'] as const) {
      const a = first.pillars[key];
      const b = second.pillars[key];
      assert.deepEqual(a, b);
      assert.notStrictEqual(a, b);
      assert.notStrictEqual(a.voidBranches, b.voidBranches);
      assert.notStrictEqual(a.hiddenStems, b.hiddenStems);
      for (const [index, stem] of a.hiddenStems.entries()) assert.notStrictEqual(stem, b.hiddenStems[index]);
    }
  });

  test('unknown-time fortune samples contiguous segments together and keeps gaps out of the extrema', async () => {
    const input = { year: 1990, month: 6, day: 15, timezone: 8 };
    const data = await calculateUnknownBaziTime(input, 'male');
    const { pillars } = data.segments[0]!;
    const gender = 'male';
    const seed = data.segments[0]!.startTimestamp;
    for (const fortuneRule of ['exact-3days', 'round-day'] as const) {
      const options = { yearStem: pillars.year.gan, monthPillar: pillars.month.ganZhi, fortuneRule };
      const { term } = calculateDecadalTimeline(seed, gender, { ...options, monthCommander: getMonthCommanderAt(seed) });
      // These windows have the same supplied pillars, but straddle a real jie.
      const windows = [[-4, -2], [-2, 0], [0, 2], [3, 6]].map(([start, end]) => ({
        startTimestamp: term.timestamp + start * 1000, endTimestamp: term.timestamp + end * 1000, pillars,
        monthCommander: getMonthCommanderAt(term.timestamp + start * 1000),
      }));
      const actual = computeApproximateFortune(windows, gender, { fortuneRule });
      assert.ok(actual);
      const exhaustive = windows.flatMap(({ startTimestamp, endTimestamp }) =>
        Array.from({ length: (endTimestamp - startTimestamp) / 1000 }, (_, index) =>
          calculateDecadalTimeline(startTimestamp + index * 1000, gender, { ...options, monthCommander: getMonthCommanderAt(startTimestamp + index * 1000) })));
      for (const [index, cycle] of actual.cycles.entries()) {
        const starts = exhaustive.map((timeline) => timeline.cycles[index]!.startTimestamp);
        const ends = exhaustive.map((timeline) => timeline.cycles[index]!.endTimestamp);
        assert.deepEqual(
          [cycle.startTimestamp, cycle.latestStartTimestamp, cycle.earliestEndTimestamp, cycle.endTimestamp],
          [Math.min(...starts), Math.max(...starts), Math.min(...ends), Math.max(...ends)],
        );
      }
    }
  });

  test('IANA buckets and civil candidates match direct Intl and the original 73 probes', () => {
    const cases = {
      'Asia/Shanghai': ['1900-01-01', '1901-01-01', '1919-04-13', '1949-05-01', '1986-05-04', '1986-09-14',
        '1987-04-12', '1987-09-13', '1988-04-17', '1988-09-11', '1989-04-16', '1989-09-17',
        '1990-04-15', '1990-09-16', '1991-04-14', '1991-09-15', '2100-12-31'],
      'Pacific/Auckland': ['0001-01-01', '1900-01-01', '1946-01-01', '2024-04-07', '2024-09-29', '2100-12-31'],
      'America/Los_Angeles': ['0001-01-01', '1900-01-01', '1945-09-30', '2024-03-10', '2024-11-03', '2100-12-31'],
      'Australia/Lord_Howe': ['2024-04-07', '2024-10-06'],
      'Asia/Kathmandu': ['1920-01-01', '1986-01-01'],
      'Pacific/Apia': ['2011-12-29', '2011-12-30', '2011-12-31'],
      'Pacific/Kiritimati': ['1900-01-01', '1994-12-30', '1994-12-31', '1995-01-01'],
      'Pacific/Kwajalein': ['1900-01-01', '1969-09-30', '1969-10-01', '1993-08-21'],
      'Africa/Monrovia': ['1919-03-01', '1972-01-07'],
      'Europe/Amsterdam': ['0001-01-01', '1582-10-10', '1900-01-01', '1937-07-01'],
    };
    for (const [timeZoneId, dates] of Object.entries(cases)) {
      const format = new Intl.DateTimeFormat('en-CA', { timeZone: timeZoneId, calendar: 'gregory', numberingSystem: 'latn',
        hourCycle: 'h23', era: 'short', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
      const wallAt = (at: number) => {
        const p = Object.fromEntries(format.formatToParts(new Date(at)).map(({ type, value }) => [type, value]));
        return createUtcTimestamp(p.era === 'BC' ? 1 - Number(p.year) : Number(p.year), Number(p.month) - 1, Number(p.day),
          Number(p.hour), Number(p.minute), Number(p.second));
      };
      const directOffset = (at: number) => (wallAt(at) - Math.floor(at / 1000) * 1000) / HOUR_MS;
      const read = createTimezoneOffsetReader(` ${timeZoneId} `);
      const midnights = dates.map((date) => Date.parse(`${date}T00:00:00Z`));
      const anchorDates = new Set(midnights);
      const nearbyDates = new Set(midnights.flatMap((midnight) => [-2, -1, 0, 1, 2]
        .map((days) => midnight + days * 24 * HOUR_MS).filter((at) => at >= createUtcTimestamp(1, 0, 1))));
      for (const midnight of nearbyDates) {
        const clocks = anchorDates.has(midnight)
          ? [[0, 0, 0], [0, 15, 0], [1, 45, 0], [2, 0, 0], [2, 30, 0], [3, 0, 0], [12, 34, 56], [23, 59, 59]]
          : [[1, 45, 0], [12, 34, 56]];
        for (const [hour, minute, second] of clocks) {
          const wall = midnight + ((hour * 60 + minute) * 60 + second) * 1000;
          const offsets = new Set(Array.from({ length: 73 }, (_, index) => directOffset(wall + (index - 36) * HOUR_MS)));
          const expected = [...offsets].map((offset) => ({ offset, utcTimestamp: shiftUtcTimestampByTimezone(wall, -offset) }))
            .filter(({ utcTimestamp }) => wallAt(utcTimestamp) === wall).sort((a, b) => a.utcTimestamp - b.utcTimestamp);
          const date = new Date(wall);
          assert.deepEqual(listCivilTimeCandidates({ ...getUtcDateTimeParts(date), timeZoneId }), expected, `${timeZoneId} ${date.toISOString()}`);
        }
      }
      for (const date of dates) {
        const midnight = Date.parse(`${date}T00:00:00Z`);
        for (let at = midnight - 18 * HOUR_MS; at <= midnight + 36 * HOUR_MS; at += 15 * 60_000) {
          const offset = directOffset(at);
          assert.equal(read(at), offset, `${timeZoneId} ${new Date(at).toISOString()}`);
          for (const probe of [at - 1, at + 999, at - 0.5]) assert.equal(read(probe), directOffset(probe));
          if (offset !== directOffset(at + 15 * 60_000)) {
            for (let second = at; second < at + 15 * 60_000; second += 1000) assert.equal(read(second), directOffset(second));
          }
        }
      }
    }
  });

  test('same-year date and month profection targets use the post-birthday lord regardless of flow', async () => {
    const method = 'astrolabe';
    const heading = '【小限与年运窗口（压平精要）】';
    const input = { birth: { ...shanghaiSkyBirth, timeZoneId: undefined, timezone: 8, month: 6 }, currentTime: '2026-01-15T04:00:00Z' };
    for (const [question, day] of [['2026年9月1日事业', '1日'], ['2026年9月事业', '']]) {
      for (const flow of [undefined, { reference: { kind: 'instant', at: '2026-09-01T04:00:00Z' }, techniques: ['profection'] }]) {
        const compact = await success(await request('/api/calculate', { method, input: { ...input, question, flow }, responseMode: 'compact' }));
        assert.match(compact.repromptToken, /^mingyu:v2:d1:/u);
        const replay = await success(await request('/api/prompt', { repromptToken: compact.repromptToken, question }));
        const block = promptBlock(compact.prompt.text, heading);
        assert.doesNotMatch(block, /35岁|当前年主/u);
        assert.match(block, /36岁年主：金星.*引动1宫/u);
        assert.ok(block.includes(`推运目标：${day ? '2026-09-01' : '2026年9月'} 小限（出生地当地时间）36岁·1宫天秤·年主金星`));
        assert.equal(promptBlock(replay.prompt.text, heading), block);
      }
    }
  });

  test("Minglu explicit China DST and Shanghai use the same Qizheng civil day and birthday", async () => {
    const method = 'minglu';
    const question = '今年事业';
    const referenceTime = '2026-06-14T15:30:00Z';
    const input = { question, currentTime: referenceTime, referenceTime, gender: 'female',
      location: { latitude: 31.2, longitude: 121.5 }, include: { qizheng: true },
      birth: { year: 1990, month: 6, day: 15, clock: { kind: 'exact', hour: 0, minute: 15, second: 0 } } };
    const iana = await success(await request('/api/calculate', { method, input: { ...input, birth: { ...input.birth, timeZoneId: 'Asia/Shanghai' } } }));
    const explicit = await success(await request('/api/calculate', { method, input: { ...input, birth: { ...input.birth, timezone: 8, applyChinaDst: true } } }));
    const chart = explicit.data.qizheng;
    assert.deepEqual(chart.basis, iana.data.qizheng.basis);
    assert.deepEqual(chart.illumination, iana.data.qizheng.illumination);
    assert.equal(chart.illumination.window.startUtcMs, Date.parse('1990-06-14T15:00:00Z'));
    assert.deepEqual(chart.timeLords.currentMinorLimit, iana.data.qizheng.timeLords.currentMinorLimit);
    assert.equal(chart.timeLords.currentMinorLimit.completedAge, 35);
    assert.equal(chart.timeLords.currentMinorLimit.palace, '相貌');
  });

  test('Qizheng no-flow prompts use the Los Angeles consultation date on both sides of New Year', async () => {
    const method = 'qizheng';
    const heading = '【行限与流年小限（压平精要）】';
    const question = '明年6月事业';
    const birth = { ...shanghaiSkyBirth, month: 6, latitude: 34.05, longitude: -118.25, timeZoneId: 'America/Los_Angeles' };
    for (const [currentTime, firstYear] of [['2026-01-01T02:00:00Z', 2026], ['2026-01-01T08:00:00Z', 2027]] as const) {
      const input = { birth, question, currentTime };
      const compact = await success(await request('/api/calculate', { method, input, responseMode: 'compact' }));
      assert.match(compact.repromptToken, /^mingyu:v2:d1:/u);
      const replay = await success(await request('/api/prompt', { repromptToken: compact.repromptToken, question }));
      const block = promptBlock(compact.prompt.text, heading);
      assert.match(block, /^洞微大限：虚岁36\.55岁行午宫福德.*参考日太岁巳入相貌/mu);
      assert.match(block, new RegExp(`^流年小限：${firstYear}[^（(]+\\(${firstYear - 1991}周岁.*生日后满${firstYear - 1990}岁`, 'mu'));
      assert.equal(block.match(/\d{4}..\(\d+周岁/gu)?.length, 1);
      assert.equal(promptBlock(replay.prompt.text, heading), block);
    }
  });

  test('Minglu forwards explicit China DST rules outside summer and across spring-forward', async () => {
    const question = '今年事业';
    const referenceTime = '1990-06-14T16:00:00Z';
    for (const [year, month, day] of [[1990, 4, 15], [1980, 6, 15]]) {
      const common = { question, currentTime: referenceTime, referenceTime, gender: 'female', location, include: { qizheng: true } };
      const date = { year, month, day, clock: { kind: 'exact', hour: 0, minute: 15, second: 0 } };
      const shanghai = await calculate('minglu', { ...common, birth: { ...date, timeZoneId: 'Asia/Shanghai' } });
      const explicit = await calculate('minglu', { ...common, birth: { ...date, timezone: 8, applyChinaDst: true } });
      const chart = explicit.data.qizheng;
      assert.equal(chart.basis.timeZoneId, 'Asia/Shanghai');
      assert.deepEqual(chart.illumination, shanghai.data.qizheng.illumination);
      assert.deepEqual(chart.timeLords.currentMinorLimit, shanghai.data.qizheng.timeLords.currentMinorLimit);
      if (year === 1990) {
        assert.equal(chart.illumination.window.endUtcMs - chart.illumination.window.startUtcMs, 23 * HOUR_MS);
      } else {
        assert.equal(chart.timeLords.currentMinorLimit.completedAge, 10);
        const fixed = await calculate('minglu', { ...common, birth: { ...date, timezone: 8 } });
        assert.notEqual(chart.timeLords.currentMinorLimit.palace, fixed.data.qizheng.timeLords.currentMinorLimit.palace);
      }
      assert.equal((await success(await request('/api/prompt', { method: 'minglu', result: explicit, question, currentTime: referenceTime }))).prompt.text,
        explicit.prompt.text);
    }
    const historical = await calculate('minglu', { question, currentTime, location, include: { qizheng: true },
      birth: { ...birth, year: 1900, applyChinaDst: true } });
    assert.equal(historical.data.qizheng.basis.timeZoneId, 'Asia/Shanghai');
    assert.equal(historical.data.qizheng.basis.utcTimestamp, historical.data.bazi.chart.basis.utcTimestamp);
  });

  test('Qizheng resolves a relative date against the flow instant in the birth zone', async () => {
    const question = '1月25日的事业';
    const input = { question, gender: 'female', currentTime,
      birth: { ...shanghaiSkyBirth, latitude: 34.05, longitude: -118.25, timeZoneId: 'America/Los_Angeles' },
      flow: { kind: 'instant', at: '2026-02-01T02:00:00Z' } };
    const heading = '【行限与流年小限（压平精要）】';
    const actual = await calculate('qizheng', input);
    assert.equal(actual.data.flowing.time.localDateTime, '2026-01-31T18:00:00');
    const expected = await calculate('qizheng', { ...input, question: '2026年1月25日的事业' });
    assert.equal(promptBlock(actual.prompt.text, heading), promptBlock(expected.prompt.text, heading));
  });

  test('astrolabe keeps both same-year date targets across a birthday and deduplicates a matching flow', async () => {
    const method = 'astrolabe';
    const question = '比较2026年6月1日与2026年9月1日';
    const input = { question, currentTime: '2026-01-15T04:00:00Z',
      birth: { ...shanghaiSkyBirth, timeZoneId: undefined, timezone: 8, month: 6 },
      flow: { reference: { kind: 'instant', at: '2026-09-01T04:00:00Z' }, techniques: ['profection'] } };
    const result = await calculate(method, input);
    const block = promptBlock(result.prompt.text, '【小限与年运窗口（压平精要）】');
    assert.match(block, /35岁年主：水星.*引动12宫/u);
    assert.match(block, /36岁年主：金星.*引动1宫/u);
    assert.match(block, /推运目标：2026-06-01 小限（出生地当地时间）35岁·12宫[^\n]+年主水星/u);
    assert.match(block, /推运目标：2026-09-01 小限（出生地当地时间）36岁·1宫[^\n]+年主金星/u);
    assert.equal(block.match(/推运目标：/gu)?.length, 2);
    const repromptToken = await packRepromptToken(result);
    assert.equal((await success(await request('/api/prompt', { repromptToken, question }))).prompt.text, result.prompt.text);
  });

  test('Los Angeles profections use each timestamp across the birthday and emit a matching flow only once', async () => {
    const method = 'astrolabe';
    const input = { currentTime: '2026-01-15T04:00:00Z',
      birth: { ...shanghaiSkyBirth, month: 6, latitude: 34.05, longitude: -118.25, timeZoneId: 'America/Los_Angeles' } };
    const heading = '【小限与年运窗口（压平精要）】';
    const compared = await calculate(method, { ...input, question: '比较2026-06-16T02:00:00Z与2026-06-15T12:00:00-07:00' });
    const block = promptBlock(compared.prompt.text, heading);
    assert.match(block, /推运目标：2026-06-16T02:00:00Z（当地2026-06-15T19:00:00\.000） 小限（出生地当地时间）36岁/u);
    assert.match(block, /推运目标：2026-06-15T12:00:00-07:00（当地2026-06-15T12:00:00\.000） 小限（出生地当地时间）35岁/u);
    const beforeBirthdayYear = { ...input, currentTime: '2025-01-15T04:00:00Z' };
    const twoInstants = '比较2026-06-15T12:00:00-07:00与2026-06-15T19:00:00-07:00';
    const sameDate = await calculate(method, { ...beforeBirthdayYear, question: twoInstants });
    const lines = promptBlock(sameDate.prompt.text, heading).split('\n').filter((line) => line.startsWith('推运目标：'));
    assert.equal(lines.length, 2);
    assert.match(lines[0], /2026-06-15T12:00:00-07:00（当地2026-06-15T12:00:00\.000） 小限（出生地当地时间）35岁·12宫/u);
    assert.match(lines[1], /2026-06-15T19:00:00-07:00（当地2026-06-15T19:00:00\.000） 小限（出生地当地时间）36岁·1宫/u);
    const repromptToken = await packRepromptToken(sameDate);
    assert.equal((await success(await request('/api/prompt', { repromptToken, question: twoInstants }))).prompt.text, sameDate.prompt.text);
    const at = '2026-09-01T02:00:00Z';
    for (const question of [`${at}的运势`, '2026-08-31T19:00:00-07:00的运势', '2026年8月31日的运势']) {
      const result = await calculate(method, { ...input, question,
        flow: { reference: { kind: 'instant', at }, techniques: ['profection'] } });
      assert.equal(promptBlock(result.prompt.text, heading).match(/推运目标：/gu)?.length, 1, question);
    }
  });

  test('Minglu reuses isolated exact charts across questions and always consults custom climate loaders', async () => {
    const source = { birth, gender: 'male' as const, location, referenceTime: currentTime, include: { all: true } };
    const firstQuestion = '只看本命性格';
    const question = '明年3月事业如何';
    const first = await computeMinglu(source, firstQuestion, undefined, currentTime);
    const expected = structuredClone(first.baziResult.data);
    assert.ok(first.baziResult.data.chart);
    first.baziResult.data.chart.pillars.day.ganZhi = '甲子';
    first.baziResult.prompt.text = 'edited';
    const follow = await computeMinglu(source, question, undefined, currentTime);
    assert.deepEqual(follow.baziResult.data, expected);
    assert.equal(follow.baziResult.prompt.text, (await baziIndependent({ ...source, question }, undefined, currentTime)).prompt.text);
    assert.equal(follow.ziweiResult?.prompt.text, (await ziweiIndependent({ ...source, question }, currentTime)).prompt.text);
    assert.deepEqual((await computeMinglu(source, firstQuestion, undefined, currentTime)).baziResult.data, expected);

    let loads = 0;
    const custom = (suffix: string) => ({
      async staticDataset(name: StaticDatasetName) {
        const data = await localStaticDataset(name);
        if (name !== 'bazi-climate-rules') return data;
        loads++;
        return (structuredClone(data) as { label: string }[]).map((rule) => ({ ...rule, label: `${rule.label}${suffix}` }));
      },
    });
    for (const suffix of ['自定义甲', '自定义乙']) {
      const override = await computeMinglu(source, question, custom(suffix), currentTime);
      const labels = override.baziResult.data.chart?.climate.candidates.map(({ label }) => label);
      assert.ok(labels?.length && labels.every((label) => label.endsWith(suffix)));
    }
    assert.equal(loads, 2);

    const result = await calculate('minglu', { ...source, question, currentTime, prompt: { detailMode: 'full' } });
    result.data.sections[0].markdown += '\n篡改内容';
    await failure(await request('/api/prompt', { method: 'minglu', result, question, currentTime }), 400, 'REPROMPT_SNAPSHOT_TAMPERED');
    await assert.rejects(packRepromptToken(result, 4096), /原盘与出生资料或原解读选项不一致，无法签发追问令牌/u);
  });

  test('Minglu keeps BaZi and Ziwei byte-identical to standalone charts across advancing reference times', async () => {
    const source = { birth: { ...birth, timezone: 5.5 }, gender: 'female' as const, include: { ziwei: true } };
    const question = '今天和明天事业如何';
    for (const referenceTime of [
      '2026-06-15T18:29:58.000Z', '2026-06-15T18:29:59.000Z',
      '2026-06-15T18:30:00.000Z', '2026-06-15T18:30:01.000Z',
    ]) {
      const input = { ...source, referenceTime };
      const current = await computeMinglu(input, question, undefined, referenceTime);
      assert.equal(JSON.stringify(current.baziResult), JSON.stringify(await baziIndependent({ ...input, question }, undefined, referenceTime)));
      const standalone = await ziweiIndependent({ ...input, question }, referenceTime);
      // 1990 年生，2026 年六月在两个当地民用日均为虚岁 37。该字段只供命录合参使用。
      assert.deepEqual(Object.keys(standalone.prompt), ['text']);
      assert.equal(JSON.stringify(current.ziweiResult), JSON.stringify({
        ...standalone, prompt: { ...standalone.prompt, nominalAge: 37 },
      }));
    }
  });

  test('Minglu and BaZi leave a shared custom climate dataset mutable and use its updated labels', async () => {
    const rules = structuredClone(await localStaticDataset('bazi-climate-rules')) as { id: string; label: string }[];
    const context = { staticDataset: async () => rules };
    const source = { birth, gender: 'male' as const, referenceTime: currentTime };
    const question = '查看本命调候';
    const runMinglu = () => computeMinglu(source, question, context, currentTime);
    const runBazi = () => baziIndependent({ ...source, question }, context, currentTime);
    const initial = (await runMinglu()).baziResult.data.chart?.climate.candidates[0];
    assert.ok(initial);
    const rule = rules.find(({ id }) => id === initial.id)!;
    assert.equal(Object.isFrozen(rules), false);
    rule.label = '命录后修改';
    const getLabel = (data: Awaited<ReturnType<typeof runBazi>>['data']) =>
      data.chart?.climate.candidates.find(({ id }) => id === rule.id)?.label;
    assert.equal(getLabel((await runBazi()).data), '命录后修改');
    rule.label = '八字后修改';
    assert.equal(getLabel((await runMinglu()).baziResult.data), '八字后修改');
  });
});

describe("ephemeris snapshots", () => {
  test('Western profections retain their consultation clock and flow target across full and compact follow-ups after rollover', async (t) => {
    t.mock.timers.enable({ apis: ['Date'], now: Date.parse(currentTime) });
    const question = '近期如何？';
    const heading = '【小限与年运窗口（压平精要）】';
    const { clock, ...date } = birth;
    const skyBirth = { ...date, hour: clock.hour, minute: clock.minute, second: clock.second, ...location };
    const flow = { reference: { kind: 'year', year: 2035 }, techniques: ['profection'] };
    const cases = [
      { method: 'astrolabe', input: { birth: skyBirth, question, flow }, year: 2026, house: 1, token: /^mingyu:v2:d1:/u },
      { method: 'astrolabe', input: { birth: skyBirth, question }, year: 2026, house: 1, token: /^mingyu:v2:d1:/u },
      { method: 'minglu', input: { birth, question, gender: 'female', location, include: { all: true },
        referenceTime: '2035-07-01T04:00:00Z', prompt: { detailMode: 'full' } }, year: 2035, house: 10, token: /^mingyu:v2:d2:/u },
    ];
    for (const { method, input, year, house, token } of cases) {
      t.mock.timers.setTime(Date.parse(currentTime));
      const args = { method, input };
      const result = await success(await request('/api/calculate', args));
      assert.equal(result.currentTime, new Date(currentTime).toISOString().replace('.000Z', 'Z'));
      const compact = await success(await request('/api/calculate', { ...args, responseMode: 'compact' }));
      assert.match(compact.repromptToken, token);
      const original = promptBlock(result.prompt.text, heading);
      assert.match(original, new RegExp(`${year}\\(\\d+岁·${house}宫[^)]+·当前\\)`, 'u'));
      if (input.flow) {
        assert.match(original, /2035\(45岁·10宫[^)]+\)/u);
        assert.match(original, /2035年目标年主：[^\n]+引动10宫/u);
      }
      t.mock.timers.setTime(Date.parse('2027-06-15T04:00:00Z'));
      for (const followup of [question, '明年如何？']) {
        for (const saved of [{ method, result }, { repromptToken: compact.repromptToken }]) {
          const replay = await success(await request('/api/prompt', { ...saved, question: followup }));
          assert.equal(promptBlock(replay.prompt.text, heading), original, method);
        }
      }
    }
  });

  test('malformed Ziwei palaces, star lists and candidates return structured 400 responses', async () => {
    const question = '看本命';
    const input = { birth, question, currentTime, gender: 'female' };
    const exact = await success(await request('/api/calculate', { method: 'ziwei', input }));
    const ranged = await success(await request('/api/calculate', { method: 'ziwei', input: { ...input, birth: unknownBirth } }));
    const malformed = [
      (data: typeof exact.data) => { data.natal.palaces[0] = null; },
      (data: typeof exact.data) => { data.natal.palaces[0].adjectiveStars = 'invalid'; },
      (data: typeof exact.data) => { data.natal.palaces[0].majorStars = [null]; },
      (data: typeof exact.data) => { data.natal.palaces[0].minorStars = {}; },
      (data: typeof ranged.data) => { data.unknown.candidates[0] = null; },
      (data: typeof ranged.data) => { data.unknown.candidates[0] = { chart: data.unknown.candidates[0].chart }; },
      (data: typeof ranged.data) => { data.unknown.candidates[0].chart.natal.palaces[0] = null; },
    ];
    for (const [index, edit] of malformed.entries()) {
      const result = structuredClone(index < 4 ? exact : ranged);
      edit(result.data);
      await failure(await request('/api/prompt', { method: 'ziwei', result, question }), 400, 'REPROMPT_SNAPSHOT_TAMPERED');
    }
  });

  test('an in-place asteroid coefficient edit reaches Astrolabe, Minglu and d2 replay', async () => {
    const packs = new Map<AsteroidName, unknown>();
    for (const name of ['ceres', 'pallas', 'juno', 'vesta'] as const) {
      const response = await env.ASSETS.fetch(new Request(`https://local/asteroid-data/test/${name}.json`));
      packs.set(name, await response.json());
    }
    const ceres = packs.get('ceres') as { jd0: number; seg_days: number; scale: number; segments: number[][][] };
    // A shallow-frozen pack still has caller-owned mutable coefficient rows.
    Object.freeze(ceres);
    const context = { asteroidData: async (name: AsteroidName) => packs.get(name) };
    const astrolabe = { question: '请说明重点', currentTime, birth: shanghaiSkyBirth, options: { includeAsteroids: true } };
    const minglu = { question: astrolabe.question, currentTime, birth: {
      ...date, timeZoneId: 'Asia/Shanghai', clock: exactClock,
    }, gender: 'female', location: { latitude: 31.2, longitude: 121.5 }, include: { all: true },
    astroOptions: astrolabe.options };
    const longitude = (data: unknown) => {
      const points = (data as { points: Array<{ id: string; longitude: number }> }).points;
      const point = points.find(({ id }) => id === 'ceres');
      assert.ok(point);
      return point.longitude;
    };
    const astrology = () => calculate('astrolabe', astrolabe, context);
    const aggregate = () => calculate('minglu', minglu, context);
    const previous = longitude((await astrology()).data);
    const oldMinglu = await aggregate();
    assert.equal(longitude((oldMinglu.data as { astrolabe: unknown }).astrolabe), previous);
    const oldToken = await packRepromptToken(oldMinglu, REMOTE_COMPACT_BYTES, context);
    assert.match(oldToken, /^mingyu:v2:d2:/u);
    const segment = Math.floor((2448026.729166667 - ceres.jd0) / ceres.seg_days); // 1990-05-15 05:30 UTC
    const coefficients = ceres.segments[segment][0];
    assert.equal(Object.isFrozen(coefficients), false);
    coefficients[0] += 2 / ceres.scale;
    const updated = longitude((await astrology()).data);
    assert.notEqual(updated, previous);
    const newMinglu = await aggregate();
    assert.equal(longitude((newMinglu.data as { astrolabe: unknown }).astrolabe), updated);
    const newToken = await packRepromptToken(newMinglu, REMOTE_COMPACT_BYTES, context);
    assert.match(newToken, /^mingyu:v2:d2:/u);
    const replay = await unpackRepromptToken(newToken, REMOTE_COMPACT_BYTES, context);
    assert.deepEqual(JSON.parse(JSON.stringify(replay.data)), JSON.parse(JSON.stringify(newMinglu.data)));
    await assert.rejects(unpackRepromptToken(oldToken, REMOTE_COMPACT_BYTES, context), /重建盘面与原盘摘要不一致/u);
  });

  test('d2 issuance verifies caller-supplied data even when the same result object previously packed successfully', async () => {
    const result = await calculate('bazi-ziwei', { question: '原盘总览', birth: unknownBirth, gender: 'female', currentTime });
    const token = await packRepromptToken(result, 4096);
    assert.match(token, /^mingyu:v2:d2:/u);
    await success(await request('/api/prompt', { question: '继续', repromptToken: token }));
    assert.equal(result.data.alignment.kind, 'candidates');
    result.data.alignment.candidates.pop();
    await assert.rejects(toCompactResult(result, 4096), /原盘与出生资料或原解读选项不一致，无法签发追问令牌/u);
  });

  test('Minglu d2 round-trips between HTTP and MCP and verifies the reconstruction digest', async () => {
    const method = 'minglu';
    const input = { birth: unknownBirth, question: '今年事业如何', currentTime, gender: 'female', include: { all: true },
      location, outputLanguage: 'en' };
    const args = { method, input, responseMode: 'compact' };
    const result = await success(await request('/api/calculate', { method, input, responseMode: 'full' }));
    const { repromptToken } = await success(await request('/api/calculate', args));
    const { digest, input: savedInput, rebuildVersion, staticDataVersion, ...envelope } = readRebuildRecipe(repromptToken);
    assert.equal(rebuildVersion, 2);
    assert.equal(envelope.data, undefined);
    assert.equal(Object.hasOwn(envelope, 'timingMode'), false);
    const mcpRequest = post('/mcp?mode=router', { jsonrpc: '2.0', id: 1, method: 'tools/call',
      params: { name: 'calculate', arguments: args } });
    mcpRequest.headers.set('accept', 'application/json, text/event-stream');
    const rpc = await success(await worker.fetch(mcpRequest, env));
    assert.equal(rpc.result.structuredContent.repromptToken, repromptToken);

    const reverseKeys = (record: object) => Object.fromEntries(Object.entries(record).reverse());
    const reordered = { ...result, data: { ...reverseKeys(result.data), input: reverseKeys(result.data.input) } };
    const reorderedToken = await packRepromptToken(reordered, REMOTE_COMPACT_BYTES);
    assert.equal(readRebuildRecipe(reorderedToken).digest, digest);
    await assert.rejects(packRepromptToken({ ...result, data: { ...result.data, markdown: '已篡改' } }, REMOTE_COMPACT_BYTES),
      /原盘与出生资料或原解读选项不一致，无法签发追问令牌/u);

    const followup = { method, question: '明年三月呢？', currentTime };
    const expected = await success(await request('/api/prompt', { ...followup, result }));
    for (const token of [repromptToken, reorderedToken]) {
      const restored = await unpackRepromptToken(token, REMOTE_COMPACT_BYTES);
      assert.deepEqual(JSON.parse(JSON.stringify(restored.data)), result.data);
      assert.deepEqual(await success(await request('/api/prompt', { ...followup, repromptToken: token })), expected);
      const recipe = readRebuildRecipe(token);
      const tamperedToken = encodeRebuildRecipe({ ...recipe, input: { ...recipe.input, birth: { ...recipe.input.birth, day: 16 } } });
      await failure(await request('/api/prompt', { ...followup, repromptToken: tamperedToken }), 400,
        'REPROMPT_TOKEN_INVALID', /重建盘面与原盘摘要不一致/u);
    }
  });

  test('the first compact conversion uses a fresh remote snapshot while raw packing, copies and edits verify it', async () => {
    const method = 'bazi-ziwei';
    const input = { question: '原盘总览', birth: unknownBirth, gender: 'female', currentTime };
    let reads = 0;
    const context = remoteCalculationContext(method, { enabledMethods: [method], async staticDataset(name) {
      reads++;
      return localStaticDataset(name);
    } });
    const result = await calculate(method, input, context);
    const calculationReads = reads;
    assert.ok(calculationReads > 0);
    const fresh = await toCompactResult(result, REMOTE_COMPACT_BYTES, context);
    assert.match(fresh.repromptToken, /^mingyu:v2:d2:/u);
    assert.equal(reads, calculationReads);
    assert.equal(await packRepromptToken(result, REMOTE_COMPACT_BYTES, context), fresh.repromptToken);
    assert.equal(reads, 2 * calculationReads);
    const copy = JSON.parse(JSON.stringify(result));
    assert.equal((await toCompactResult(copy, REMOTE_COMPACT_BYTES, context)).repromptToken, fresh.repromptToken);
    assert.equal(reads, 3 * calculationReads);
    const edited = await calculate(method, input, context);
    assert.equal(edited.data.alignment.kind, 'candidates');
    edited.data.alignment.candidates.pop();
    await assert.rejects(toCompactResult(edited, REMOTE_COMPACT_BYTES, context), /原盘与出生资料或原解读选项不一致，无法签发追问令牌/u);
    assert.equal(reads, 5 * calculationReads);

    const fromHttp = await success(await request('/api/calculate', { method, input, responseMode: 'compact' }));
    assert.equal(fromHttp.repromptToken, fresh.repromptToken);
    await success(await request('/api/prompt', { repromptToken: fromHttp.repromptToken, question: '继续' }));
  });

  test('remoteCalculationContext uses explicit flags that survive shallow copies without mutating caller context', () => {
    const caller = { enabledMethods: ['minglu'] };
    const scoped = remoteCalculationContext('minglu', caller);
    assert.equal(isRemoteSnapshotContext(caller), false);
    assert.equal(isRemoteSnapshotContext(scoped), true);
    assert.equal(isRemoteSnapshotContext({ ...scoped }), true);
  });

  test('Minglu rejects object-valued synthesis topics as tampered snapshots', async () => {
    const method = 'minglu';
    const result = await success(await request('/api/calculate', { method, input: {
      birth, gender: 'female', location, question: '总览', currentTime,
    } }));
    result.data.crossSynthesis.topic = { toString: 1, valueOf: 1 };
    await failure(await request('/api/prompt', { method, result, question: '继续' }), 400, 'REPROMPT_SNAPSHOT_TAMPERED');
    await assert.rejects(packRepromptToken(result), { code: 'REPROMPT_SNAPSHOT_TAMPERED' });
  });

  test('both natal and range calculations pin omitted currentTime through d1 replay', async (t) => {
    t.mock.timers.enable({ apis: ['Date'], now: Date.parse(currentTime) });
    const skyBirth = { ...date, ...location, timezone: 8, hour: 14, minute: 30, second: 0 };
    const question = '明年1月25日的运势';
    for (const method of ['qizheng', 'qizheng-range', 'astrolabe', 'astrolabe-range'] as const) {
      const input = { birth: skyBirth, question, ...(method.endsWith('-range') ? {
        range: { start: '1990-05-15T06:30:00Z', end: '1990-05-15T06:30:01Z' },
      } : {}) };
      t.mock.timers.setTime(Date.parse(currentTime));
      const pending = calculate(method, input);
      t.mock.timers.setTime(Date.parse('2027-06-15T04:00:00Z'));
      const result = await pending;
      const expected = await calculate(method, { ...input, currentTime: result.currentTime });
      assert.equal(result.currentTime, new Date(currentTime).toISOString().replace('.000Z', 'Z'), method);
      assert.equal(result.prompt.text, expected.prompt.text, method);
      const repromptToken = await packRepromptToken(result);
      assert.match(repromptToken, /^mingyu:v2:d1:/u);
      const replay = await success(await request('/api/prompt', { repromptToken, question }));
      assert.equal(replay.prompt.text, result.prompt.text, method);
    }
  });

  test('exported computeMinglu isolates nested data on cache hits even with the obsolete JS option', async () => {
    const method = 'minglu';
    const question = '校验命录缓存隔离';
    const input = { birth, gender: 'male', location, referenceTime: currentTime, include: { all: true } };
    const initial = await calculate(method, { ...input, question, currentTime });
    const chart = initial.data.bazi.chart;
    assert.ok(chart);
    const expected = chart.pillars.day.ganZhi;
    const call = (): ReturnType<typeof computeMinglu> =>
      Reflect.apply(computeMinglu, undefined, [initial.data.input, question, undefined, currentTime, { readOnlyCache: true }]);
    const edited = await call();
    const editedChart = edited.baziResult.data.chart;
    assert.ok(editedChart);
    editedChart.pillars.day.ganZhi = '伪造干支';
    const westernLongitude = edited.astrolabeResult!.data.points[0].longitude;
    edited.astrolabeResult!.data.points[0].longitude = -1;
    assert.equal((await call()).baziResult.data.chart?.pillars.day.ganZhi, expected);
    const laterTime = '2026-06-16T04:00:00Z';
    const later = await computeMinglu({ ...initial.data.input, referenceTime: laterTime }, '只看本命性格', undefined, laterTime, { timingMode: 'natal' });
    assert.equal(later.baziResult.data.chart?.pillars.day.ganZhi, expected);
    assert.equal(later.astrolabeResult!.data.points[0].longitude, westernLongitude);
    const next = await calculate(method, { ...input, question, currentTime });
    assert.equal(next.data.bazi.chart?.pillars.day.ganZhi, expected);
    assert.deepEqual(next.data, initial.data);
  });

  test('命录本命事实不向完整响应泄露可变引用，跨秒复用仍更新各盘流运', async () => {
    const input = { birth, gender: 'female', location, include: { all: true },
      question: '今年事业如何', currentTime, referenceTime: currentTime };
    const first = await calculate('minglu', input);
    const expected = structuredClone(first.data);
    const forged = await Reflect.apply(calculate, undefined, ['minglu', input, { ephemeralCompactData: true }]);
    for (const result of [first, forged]) {
      result.data.qizheng.stars[0].longitude = -999;
      result.data.vedic.lagna.signZh = '伪造';
      result.data.humanDesign.personality[0].gate = 999;
      result.data.ziwei.natal.palaces[0].name = '伪造';
    }
    assert.deepEqual((await calculate('minglu', input)).data, expected);
    const at = Date.parse(currentTime) + 1000;
    const next = new Date(at).toISOString();
    const { data } = await calculate('minglu', { ...input, currentTime: next, referenceTime: next });
    assert.deepEqual(data.qizheng.stars, expected.qizheng.stars);
    assert.deepEqual(data.vedic.lagna, expected.vedic.lagna);
    assert.deepEqual(data.humanDesign.personality, expected.humanDesign.personality);
    assert.deepEqual(data.ziwei.natal, expected.ziwei.natal);
    assert.equal(data.vedic.dashas.active.targetUtcDateTime, next);
    assert.equal(data.qizheng.flowing.time.timestamp, at);
    assert.equal(data.ziwei.reference.utcTimestamp, at);
    assert.equal(data.humanDesign.transitOverlay.referenceTimeUtc, next);
    assert.notDeepEqual(data.humanDesign.transitOverlay.transitActivations, expected.humanDesign.transitOverlay.transitActivations);
  });

  test('warm astrolabe geometry and solar returns preserve independent snapshots and references', async () => {
    const method = 'astrolabe';
    const input = { question: '太阳返照', currentTime, birth: shanghaiSkyBirth,
      flow: { reference: { kind: 'instant', at: currentTime }, techniques: ['solar-return', 'transit'] } };
    const first = await calculate(method, input);
    const expected = structuredClone(first.data);
    first.data.points[0].dignities.push('edited');
    first.data.flow.solarReturn.charts[0].points[0].longitude = -1;
    assert.deepEqual((await calculate(method, input)).data, expected);
    const later = '2027-06-15T04:00:00Z';
    const other = await calculate(method, { ...input, flow: { ...input.flow, reference: { kind: 'instant', at: later } } });
    assert.equal(other.data.flow.reference.utcDateTime, new Date(later).toISOString());
    assert.notEqual(other.data.flow.solarReturn.previousUtcDateTime, expected.flow.solarReturn.previousUtcDateTime);
  });

  test('cold and warm solar-return warnings cannot mutate later return or natal Pluto spans', async () => {
    const method = 'astrolabe';
    const birth = { ...shanghaiSkyBirth, latitude: 35.24, longitude: 117.12 };
    const run = (at: string) => calculate(method, { question: '太阳返照', currentTime, birth,
      flow: { reference: { kind: 'instant', at }, techniques: ['solar-return'] } });
    const warnings = (result: Awaited<ReturnType<typeof run>>) => result.data.flow.solarReturn.charts.flatMap((chart: any) => chart.warnings);
    const at = '2099-06-15T04:00:00Z';
    const cold = await run(at);
    const bounds = structuredClone(warnings(cold));
    const mutate = (result: typeof cold) => {
      const warning = warnings(result).find((item) => item.kind === 'outside_validated_range' && item.body === 'pluto');
      assert.ok(warning);
      warning.validated.to = 3000;
      warning.body = 'edited';
    };
    mutate(cold);
    const warm = await run(at);
    assert.deepEqual(warnings(warm), bounds);
    mutate(warm);
    assert.deepEqual(warnings(await run(at)), bounds);
    const later = await run('2100-06-15T04:00:00Z');
    assert.ok(warnings(later).some((item) => item.body === 'pluto' && item.validated.to === 2099));
    const natal = await calculate(method, { currentTime, question: '本命', birth: { ...birth, year: 2100 } });
    assert.ok(natal.data.warnings.some((item: any) => item.body === 'pluto' && item.validated.to === 2099));
  });
});
