import assert from 'node:assert/strict';
import { test, describe } from 'node:test';
import { SolarTerm, SolarTime } from 'tyme4ts';
import { calculateUnknownBaziTime, type UnknownBaziBirth } from '../../src/systems/bazi/unknown-time';
import { calculateBaziPillars, buildPillarFacts, type PillarNames } from '../../src/systems/bazi/pillars';
import { determineUsefulGod } from '../../src/systems/bazi/useful-god';
import { getCivilDateTimeAtFixedOffset, createTimezoneOffsetReader } from '../../src/systems/shared/civil-time';
import { calculate, reprompt } from '../../src/core';
import { ensureClimateRulesLoaded } from '../../src/systems/bazi/climate';
import { buildNatalDirections, buildNatalPatterns } from '../../src/systems/bazi/natal-analysis';
import { buildNatalFacts } from '../../src/systems/bazi/natal-facts';
import { calculateBaziShensha } from '../../src/systems/bazi/shensha';
import { buildBaziTopicFocusBlock, resolveBaziFocusTopic, resolveBaziFocusTopics, type BaziFocusTopic } from '../../src/systems/bazi/topic-focus';
import worker from '../../src/worker';

describe("bazi unknown time", () => {
  const keys = ['year', 'month', 'day', 'hour'] as const;
  async function verifySegments(input: UnknownBaziBirth, result: Awaited<ReturnType<typeof calculateUnknownBaziTime>>) {
    for (const segment of result.segments) {
      assert.ok(segment.startTimestamp < segment.endTimestamp);
      const middle = segment.startTimestamp + Math.floor((segment.endTimestamp - segment.startTimestamp) / 2000) * 1000;
      for (const timestamp of [segment.startTimestamp, middle, segment.endTimestamp - 1000]) {
        const civil = getCivilDateTimeAtFixedOffset(new Date(timestamp), segment.timezone);
        const exact = await calculateBaziPillars({ ...civil, clock: { kind: 'exact', hour: civil.hour, minute: civil.minute, second: civil.second }, timezone: segment.timezone, ...(input.timeZoneId ? { timeZoneId: input.timeZoneId } : {}), ...(input.timeStandard === 'true-solar' ? { timeStandard: 'true-solar', longitude: input.longitude } : {}) });
        for (const key of keys) assert.deepEqual(segment.pillars[key], exact.pillars[key], `${timestamp}/${key}`);
        assert.deepEqual(segment.natalFacts, exact.natalFacts, `${timestamp}/本命事实`);
        assert.deepEqual(segment.shensha, exact.shensha, `${timestamp}/神煞`);
        assert.deepEqual(segment.strength, exact.strength, `${timestamp}/旺衰条件`);
        assert.deepEqual(segment.ordinaryPattern, exact.ordinaryPattern, `${timestamp}/普通取格候选`);
        assert.deepEqual(segment.transformation, exact.transformation, `${timestamp}/五合化气`);
        assert.deepEqual(segment.quzhi, exact.quzhi, `${timestamp}/曲直条件`);
        assert.deepEqual(segment.conger, exact.conger, `${timestamp}/从儿条件`);
        assert.deepEqual(segment.extreme, exact.extreme, `${timestamp}/专旺与通用从格`);
        assert.deepEqual(segment.usefulBaseline, exact.usefulBaseline, `${timestamp}/基础取向`);
        assert.deepEqual(segment.climate, exact.climate, `${timestamp}/调候候选`);
        assert.deepEqual(segment.climateDecision, exact.climateDecision, `${timestamp}/调候条件协调`);
        assert.deepEqual(segment.usefulStrategy, exact.usefulStrategy, `${timestamp}/取用条件候选`);
        assert.deepEqual(segment.patternEvidence, exact.patternEvidence, `${timestamp}/格局根气依据`);
        assert.deepEqual(segment.patternOverview, exact.patternOverview, `${timestamp}/已迁移格局优先顺序`);
        assert.deepEqual(segment.usefulGod, determineUsefulGod(exact), `${timestamp}/最终用神裁定`);
        assert.deepEqual(segment.monthCommander, exact.monthCommander, `${timestamp}/月令司权`);
      }
    }
    for (const key of keys) {
      assert.deepEqual(result.possible[key], [...new Set(result.segments.map((segment) => segment.pillars[key].ganZhi))]);
      assert.equal(result.common[key], result.possible[key].length === 1 ? result.possible[key][0] : null);
    }
  }

  test('交节日按实际秒切分，晚子换日不被当成稳定日柱', async () => {
    const input = { year: 2024, month: 2, day: 4, timezone: 8 };
    const result = await calculateUnknownBaziTime(input);
    assert.equal(result.source.endTimestamp - result.source.startTimestamp, 24 * 3_600_000);
    assert.equal(result.source.excludedSeconds, 0);
    assert.equal(result.common.year, null); assert.equal(result.common.month, null); assert.equal(result.common.day, null); assert.equal(result.common.hour, null);
    assert.equal(result.segments[0].startTimestamp, result.source.startTimestamp);
    assert.equal(result.segments.at(-1)!.endTimestamp, result.source.endTimestamp);
    for (let i = 1; i < result.segments.length; i++) assert.equal(result.segments[i - 1].endTimestamp, result.segments[i].startTimestamp);
    const term = SolarTerm.fromIndex(2024, 3).getJulianDay().getSolarTime();
    const instant = Date.UTC(term.getYear(), term.getMonth() - 1, term.getDay(), term.getHour() - 8, term.getMinute(), term.getSecond());
    assert.ok(result.segments.some((segment) => segment.startTimestamp === instant));
    assert.ok(result.segments.some((segment) => segment.startTimestamp === Date.parse('2024-02-04T15:00:00Z')));
    await verifySegments(input, result);
    // Check every second, including the intervals between detected cuts.
    let index = 0;
    for (let timestamp = result.source.startTimestamp; timestamp < result.source.endTimestamp; timestamp += 1000) {
      while (timestamp >= result.segments[index].endTimestamp) index++;
      const d = new Date(timestamp + 8 * 3_600_000);
      const eight = SolarTime.fromYmdHms(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate(), d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds()).getLunarHour().getEightChar();
      const expected = [eight.getYear().getName(), eight.getMonth().getName(), eight.getDay().getName(), eight.getHour().getName()];
      for (let k = 0; k < keys.length; k++) assert.equal(result.segments[index].pillars[keys[k]].ganZhi, expected[k], `${timestamp}/${keys[k]}`);
    }
  });

  test('多年十二交节前后秒及各候选段与精确排盘一致', async () => {
    for (const year of [1986, 2024, 2100]) for (let index = 1; index < 24; index += 2) {
      const term = SolarTerm.fromIndex(year, index).getJulianDay().getSolarTime();
      const instant = Date.UTC(term.getYear(), term.getMonth() - 1, term.getDay(), term.getHour() - 8, term.getMinute(), term.getSecond());
      const input = { year: term.getYear(), month: term.getMonth(), day: term.getDay(), timezone: 8 };
      const result = await calculateUnknownBaziTime(input);
      await verifySegments(input, result);
      for (const shift of [-1000, 0, 1000]) {
        const timestamp = instant + shift;
        const segment = result.segments.find((s) => s.startTimestamp <= timestamp && timestamp < s.endTimestamp);
        if (!segment) continue;
        const civil = getCivilDateTimeAtFixedOffset(new Date(timestamp), 8);
        const exact = await calculateBaziPillars({ ...civil, timezone: 8, clock: { kind: 'exact', hour: civil.hour, minute: civil.minute, second: civil.second } });
        assert.deepEqual(segment.pillars, exact.pillars, `${year}/${index}/${shift}`);
      }
    }
  });

  test('夏令时跳时与回拨保留真实 23、25 小时，指定偏移只保留匹配时刻', async () => {
    const springInput = { year: 2024, month: 3, day: 10, timeZoneId: 'America/New_York' };
    const spring = await calculateUnknownBaziTime(springInput);
    assert.equal(spring.source.endTimestamp - spring.source.startTimestamp, 23 * 3_600_000);
    assert.deepEqual([...new Set(spring.segments.map((segment) => segment.timezone))], [-5, -4]);
    await verifySegments(springInput, spring);
    const fallInput = { year: 2024, month: 11, day: 3, timeZoneId: 'America/New_York' };
    const fall = await calculateUnknownBaziTime(fallInput);
    assert.equal(fall.source.endTimestamp - fall.source.startTimestamp, 25 * 3_600_000);
    assert.deepEqual([...new Set(fall.segments.map((segment) => segment.timezone))], [-4, -5]);
    const first = await calculateUnknownBaziTime({ ...fallInput, timezone: -4 });
    assert.equal(first.source.excludedSeconds, 23 * 3600);
    assert.ok(first.segments.every((segment) => segment.timezone === -4));
    const second = await calculateUnknownBaziTime({ ...fallInput, timezone: -5 });
    assert.equal(second.source.excludedSeconds, 2 * 3600);
    assert.ok(second.segments.every((segment) => segment.timezone === -5));
    await verifySegments(fallInput, fall);
  });

  test('重复民用日保留两个偏移及完整真实时段', async () => {
    const input = { year: 1969, month: 9, day: 30, timeZoneId: 'Pacific/Kwajalein' };
    const result = await calculateUnknownBaziTime(input);
    assert.equal(result.source.endTimestamp - result.source.startTimestamp, 47 * 3_600_000);
    assert.equal(result.source.excludedSeconds, 0);
    assert.deepEqual([...new Set(result.segments.map((segment) => segment.timezone))], [11, -12]);
    await verifySegments(input, result);
  });

  test('真太阳时时辰边界与明确时刻结果一致，农历闰月换算保留当地日', async () => {
    const input = { year: 2024, month: 2, day: 4, timezone: 8, timeStandard: 'true-solar' as const, longitude: 116.4 };
    const solar = await calculateUnknownBaziTime(input);
    await verifySegments(input, solar);
    assert.ok(solar.segments.some((segment) => segment.startTimestamp % 3_600_000 !== 0));
    const lunar = await calculateUnknownBaziTime({ year: 2023, month: 2, day: 1, calendar: 'lunar', leapMonth: true, timezone: 8 });
    assert.equal(lunar.source.solarDate, '2023-03-22');
    assert.match(lunar.limitation, /起运时刻/);
  });

  test('十三个民用钟表时辰覆盖整日，交节、夏令时与真太阳时不取单一中点', async () => {
    let sum = 0;
    for (let index = 0; index <= 12; index++) {
      const result = await calculateUnknownBaziTime({ year: 2024, month: 2, day: 4, timezone: 8, shichenIndex: index });
      const duration = result.segments.reduce((total, segment) => total + (segment.endTimestamp - segment.startTimestamp) / 1000, 0);
      assert.equal(duration, index === 0 || index === 12 ? 3600 : 7200);
      assert.equal(result.source.excludedSeconds + duration, 86400);
      assert.equal(result.source.shichen?.index, index);
      if (index === 8) { assert.equal(result.common.year, null); assert.equal(result.common.month, null); }
      sum += duration;
    }
    assert.equal(sum, 86400);
    const fall = await calculateUnknownBaziTime({ year: 2024, month: 11, day: 3, timeZoneId: 'America/New_York', shichenIndex: 1 });
    assert.equal(fall.segments.reduce((total, segment) => total + segment.endTimestamp - segment.startTimestamp, 0), 3 * 3_600_000);
    assert.deepEqual([...new Set(fall.segments.map((segment) => segment.timezone))], [-4, -5]);
    const spring = await calculateUnknownBaziTime({ year: 2024, month: 3, day: 10, timeZoneId: 'America/New_York', shichenIndex: 1 });
    assert.equal(spring.segments.reduce((total, segment) => total + segment.endTimestamp - segment.startTimestamp, 0), 3_600_000);
    const solar = await calculateUnknownBaziTime({ year: 2024, month: 2, day: 4, timezone: 8, shichenIndex: 8, timeStandard: 'true-solar', longitude: 116.4 });
    assert.ok(solar.segments.some((segment) => segment.startTimestamp % 3_600_000 !== 0));
    await verifySegments({ year: 2024, month: 2, day: 4, timezone: 8, timeStandard: 'true-solar', longitude: 116.4 }, solar);
  });

  test('无效日期、跳过的整日和不可匹配偏移均明确拒绝', async () => {
    await assert.rejects(() => calculateUnknownBaziTime({ year: 2024, month: 2, day: 30 }));
    await assert.rejects(() => calculateUnknownBaziTime({ year: 2011, month: 12, day: 30, timeZoneId: 'Pacific/Apia' }), /不存在/);
    await assert.rejects(() => calculateUnknownBaziTime({ year: 2024, month: 1, day: 1, timeZoneId: 'America/New_York', timezone: 8 }), /没有有效候选/);
    await assert.rejects(() => calculateUnknownBaziTime({ year: 2024, month: 1, day: 1, timeStandard: 'true-solar' }), /经度/);
  });

  test('中气实际交接秒切分调候候选，即使四柱与司权不变', async () => {
    for (let index = 0; index < 24; index += 2) {
      const term = SolarTerm.fromIndex(2024, index).getJulianDay().getSolarTime();
      const timestamp = Date.UTC(term.getYear(), term.getMonth() - 1, term.getDay(), term.getHour() - 8, term.getMinute(), term.getSecond());
      const result = await calculateUnknownBaziTime({ year: term.getYear(), month: term.getMonth(), day: term.getDay(), timezone: 8 });
      const before = result.segments.find((s) => s.startTimestamp <= timestamp - 1000 && timestamp - 1000 < s.endTimestamp);
      const after = result.segments.find((s) => s.startTimestamp <= timestamp && timestamp < s.endTimestamp);
      assert.ok(before && after, `中气 ${index}`);
      assert.equal(after.startTimestamp, timestamp, `中气 ${index}`);
      assert.notEqual(before.climate.currentJieqi, after.climate.currentJieqi, `中气 ${index}`);
      for (const t of [timestamp - 1000, timestamp]) {
        const local = getCivilDateTimeAtFixedOffset(new Date(t), 8);
        const exact = await calculateBaziPillars({ ...local, timezone: 8, clock: { kind: 'exact', hour: local.hour, minute: local.minute, second: local.second } });
        const segment = t === timestamp ? after : before;
        assert.deepEqual(segment.climate, exact.climate, `中气 ${index}/${t}`);
      }
    }
  });

  async function buildSyntheticChart(
    names: PillarNames,
    gender: 'male' | 'female' = 'male',
    commanderStem?: string,
  ) {
    await ensureClimateRulesLoaded();
    const pillars = buildPillarFacts(names);
    const commander = commanderStem ?? pillars.month.hiddenStems[0]!.stem;
    const patterns = buildNatalPatterns(pillars, commander, 'traditional');
    const directions = buildNatalDirections(
      pillars,
      { strength: patterns.strength, patternOverview: patterns.patternOverview, usefulBaseline: patterns.usefulBaseline },
      commander,
      undefined,
      undefined,
    );
    const natalFacts = buildNatalFacts(pillars, commander);
    const shensha = calculateBaziShensha(pillars, gender);
    const usefulGod = determineUsefulGod({
      pillars,
      strength: patterns.strength,
      patternOverview: patterns.patternOverview,
      patternEvidence: {
        candidate: patterns.ordinaryPattern.candidate,
        source: patterns.patternOverview.source,
        decision: { status: '成格', reason: 'test' },
        items: [],
        limitation: '',
      } as Parameters<typeof determineUsefulGod>[0]['patternEvidence'],
      transformation: patterns.transformation,
      climate: directions.climate,
      climateDecision: directions.climateDecision,
      monthCommander: { stem: commander },
    });
    return { pillars, natalFacts, shensha, climate: directions.climate, climateDecision: directions.climateDecision, usefulGod, strength: patterns.strength, gender };
  }

  test('11 类 BaziFocusTopic 与 EXPLICIT_TOPIC_ALIASES / TOPIC_MAP / 未成年屏蔽 / 通用空返回', async () => {
    const aliasCases: Array<[string, BaziFocusTopic]> = [
      ['relationships', 'ganqing'],
      ['family', 'family'],
      ['mobility', 'travel'],
      ['travel', 'travel'],
      ['litigation', 'litigation'],
      ['social', 'social'],
      ['decision', 'decision'],
      ['wellbeing', 'guaishen'],
      ['career', 'shiye'],
      ['wealth', 'caifu'],
      ['academic', 'academic'],
      ['house', 'house'],
    ];
    for (const [alias, expected] of aliasCases) {
      assert.equal(resolveBaziFocusTopic('你好', alias), expected, `alias ${alias} -> ${expected}`);
    }

    // 自然语言问句命中新增 5 类 TOPIC_MAP
    assert.equal(resolveBaziFocusTopic('下个月出差远行迁居调动顺利吗？'), 'travel');
    assert.equal(resolveBaziFocusTopic('最近有官非诉讼合同纠纷能打赢官司吗？'), 'litigation');
    assert.equal(resolveBaziFocusTopic('父母长辈和亲子育儿关系怎么相处？'), 'family');
    assert.equal(resolveBaziFocusTopic('这段时间人际贵人运和朋友合作怎么样？'), 'social');
    assert.equal(resolveBaziFocusTopic('这两个选择纠结，如何抉择取舍定方向？'), 'decision');

    // 通用/总览返回空
    assert.deepEqual(resolveBaziFocusTopics('你好'), []);
    assert.deepEqual(resolveBaziFocusTopics('请综合分析一下此命盘'), []);
    assert.deepEqual(resolveBaziFocusTopics('你好', 'general'), []);
    assert.deepEqual(resolveBaziFocusTopics('你好', 'overview'), []);

    // 未成年屏蔽 ganqing | caifu | shiye，但放行其他主题
    for (const blocked of ['ganqing', 'caifu', 'shiye', 'relationships', 'wealth', 'career']) {
      assert.deepEqual(resolveBaziFocusTopics('问事', blocked, true), []);
    }
    assert.deepEqual(resolveBaziFocusTopics('问事', 'academic', true), ['academic']);
    assert.deepEqual(resolveBaziFocusTopics('问事', 'family', true), ['family']);
    assert.deepEqual(resolveBaziFocusTopics('问事', 'travel', true), ['travel']);

    const chart = await buildSyntheticChart({ year: '庚午', month: '辛巳', day: '庚辰', hour: '癸未' }, 'male');
    assert.equal(buildBaziTopicFocusBlock({ chart, question: '请综合分析命盘' }), '');
    assert.equal(buildBaziTopicFocusBlock({ chart, question: '感情和财运如何？', isMinor: true }), '');
    const minorFam = buildBaziTopicFocusBlock({ chart, question: '亲子关系如何？', explicitTopic: 'family', isMinor: true });
    assert.match(minorFam, /【问事专轴聚焦·家庭亲子】/);
    assert.doesNotMatch(minorFam, /婚恋|子女缘|职场晋升|资产配置|现金流|跳槽|配偶性格/);
  });

  test('深化 ganqing：配偶星落空亡、女命官杀混杂、男命比劫夺财、日支夫妻宫空亡或自刑', async () => {
    // 1. 女命官杀混杂 + 日支自刑 (丙午日 + 丙午年 -> 午午自刑) + 甲辰旬空寅卯 (寅木为官杀? 用戊土女命: 甲木七杀在年支寅? 换壬水日主: 戊辰/己巳官杀混杂)
    // 甲辰旬空寅卯；庚午年(寅午戌? 不，看日柱)：壬辰日(甲申旬空午未) -> 戊巳?
    // 设女命：年戊寅(七杀·甲午旬空辰巳) 月己未(正官) 日壬午(甲戌旬空申酉，年戊寅甲戌旬空申酉) 时庚午(午午自刑!)
    const femaleChart = await buildSyntheticChart({ year: '戊寅', month: '己未', day: '壬午', hour: '丙午' }, 'female');
    const femaleOut = buildBaziTopicFocusBlock({ chart: femaleChart, question: '婚姻感情如何？', referenceTime: '2026-06-15T12:00:00+08:00' });
    assert.match(femaleOut, /【问事专轴聚焦·感情婚恋】/);
    assert.match(femaleOut, /女命官杀混杂/);
    assert.match(femaleOut, /夫妻宫「午」见自刑/);

    // 2. 日支夫妻宫落年柱空亡 + 配偶星落空亡：甲子年(旬空戌亥) 丙寅月 甲戌日(日支戌落年旬空) 戊辰时(日柱甲戌旬空申酉)
    // 男命甲戌日，配偶星为戊己土(财星)，若时柱辛申(申落甲戌日旬空，且申中藏戊土偏财!) -> 配偶星落空亡!
    const maleVoidChart = await buildSyntheticChart({ year: '甲子', month: '丙寅', day: '甲戌', hour: '壬申' }, 'male');
    const maleVoidOut = buildBaziTopicFocusBlock({ chart: maleVoidChart, question: '婚姻感情如何？', referenceTime: '2026-06-15T12:00:00+08:00' });
    assert.match(maleVoidOut, /配偶星落空亡/);
    assert.match(maleVoidOut, /夫妻宫「戌」落空亡/);

    // 3. 男命比劫夺财：甲木日主，月干甲/乙透出，日/时见财，身强比劫旺
    const maleRobChart = await buildSyntheticChart({ year: '甲寅', month: '乙亥', day: '甲辰', hour: '戊辰' }, 'male');
    const maleRobOut = buildBaziTopicFocusBlock({ chart: maleRobChart, question: '感情婚姻如何？', referenceTime: '2026-06-15T12:00:00+08:00' });
    assert.match(maleRobOut, /比劫夺财/);
  });

  test('深化 caifu 与 shiye：身强任财/身弱财多/财库空亡冲开闭库；官印相生/杀印相生/食伤配印/伤官见官/食神制杀与官杀喜忌', async () => {
    // 财库：甲木日主财库为戌(严禁出现辰字在财库句)；甲戌年(旬空申酉) 丁卯月 甲戌日(年戌原局闭库) 戊辰时? 不，用丙寅时保闭库
    const closedTreasuryChart = await buildSyntheticChart({ year: '甲寅', month: '丁卯', day: '甲戌', hour: '丙寅' }, 'male');
    const closedOut = buildBaziTopicFocusBlock({ chart: closedTreasuryChart, question: '财运积蓄如何？', referenceTime: '2026-06-15T12:00:00+08:00' });
    assert.match(closedOut, /【问事专轴聚焦·财运积蓄】/);
    assert.match(closedOut, /身强任财/);
    assert.match(closedOut, /财库日戌\(不空·原局闭库\)/);
    assert.doesNotMatch(closedOut, /财库[^。\n]*辰/);

    // 财库空亡且冲开：甲子日(旬空戌亥) 年柱庚戌(戌落日旬空！) 月柱丙辰(辰戌冲开!)
    const openVoidTreasury = await buildSyntheticChart({ year: '庚戌', month: '庚辰', day: '甲子', hour: '丙寅' }, 'male');
    const openVoidOut = buildBaziTopicFocusBlock({ chart: openVoidTreasury, question: '财运如何？', referenceTime: '2026-06-15T12:00:00+08:00' });
    assert.match(openVoidOut, /财库年戌\(空亡·原局已冲开\)/);
    assert.doesNotMatch(openVoidOut, /财库[^。\n]*辰/);

    // 身弱财多：甲木生于申月，透戊己财多
    const weakRichChart = await buildSyntheticChart({ year: '戊戌', month: '庚申', day: '甲申', hour: '己巳' }, 'male');
    const weakRichOut = buildBaziTopicFocusBlock({ chart: weakRichChart, question: '财运如何？', referenceTime: '2026-06-15T12:00:00+08:00' });
    assert.match(weakRichOut, /身弱财多须印比助身/);

    // 事业：伤官见官 + 官印相生 + 食神制杀 + 官杀属喜用/忌神标注
    // 甲木日主：辛正官 庚七杀 癸正印 丙食神 丁伤官
    const shiyeChart = await buildSyntheticChart({ year: '丁卯', month: '辛亥', day: '甲寅', hour: '丙寅' }, 'male');
    const shiyeOut = buildBaziTopicFocusBlock({ chart: shiyeChart, question: '事业仕途如何？', referenceTime: '2026-06-15T12:00:00+08:00' });
    assert.match(shiyeOut, /【问事专轴聚焦·事业仕途】/);
    assert.match(shiyeOut, /官印相生/);
    assert.match(shiyeOut, /食伤配印/);
    assert.match(shiyeOut, /伤官见官/);
    assert.match(shiyeOut, /官杀\(金\)属(?:喜用五行|忌神五行|中性调衡)/);
  });

  test('guaishen / house / academic 补齐近 3 年三合/三会忌神局检测（传入 pillars）', async () => {
    // 甲木身弱忌火：原局年寅 月戌，2026丙午年补全寅午戌三合火局(忌火)！
    const chart = await buildSyntheticChart({ year: '庚寅', month: '丙戌', day: '甲申', hour: '庚午' }, 'male');
    // 去掉原局午以确保流年才补全 -> 用 庚寅 丙戌 甲申 辛未
    const chart2 = await buildSyntheticChart({ year: '庚寅', month: '丙戌', day: '甲申', hour: '辛未' }, 'male');
    // 强制确保火在 unfavorableWuxing 中以便验证三合忌神局扫描（申月甲木身弱用印比水木，忌火土）
    assert.ok(chart2.usefulGod.unfavorableWuxing.includes('火'), `expected 火 in unfavorableWuxing, got ${chart2.usefulGod.unfavorableWuxing}`);
    for (const topic of ['guaishen', 'house', 'academic'] as const) {
      const out = buildBaziTopicFocusBlock({
        chart: chart2,
        question: '问事',
        explicitTopic: topic,
        referenceTime: '2026-06-15T12:00:00+08:00',
      });
      assert.match(out, /2026丙午\([^)\n]*寅午戌三合局忌火/, `${topic} missing 寅午戌三合局忌火`);
    }
    assert.ok(chart.pillars.hour.zhi === '午');
  });

  test('新增 5 类真算子：travel / litigation / family / social / decision 逻辑与端到端 calculate + reprompt 一致性', async () => {
    // 1. travel：含四马地寅申巳亥对冲 + 2026丙午（寅午戌驿马在申，若年/日为寅午戌且2028戊申值驿马）
    const travelChart = await buildSyntheticChart({ year: '丙寅', month: '庚申', day: '甲巳' as unknown as string, hour: '癸亥' }, 'male').catch(() => null);
    assert.equal(travelChart, null); // 甲巳非六十甲子，换有效日柱 己巳
    const validTravelChart = await buildSyntheticChart({ year: '丙寅', month: '庚申', day: '己巳', hour: '乙亥' }, 'male');
    const travelOut = buildBaziTopicFocusBlock({ chart: validTravelChart, question: '出行迁移方位与流年如何？', referenceTime: '2026-06-15T12:00:00+08:00' });
    assert.match(travelOut, /【问事专轴聚焦·出行迁移】/);
    assert.match(travelOut, /年马「申」\/日马「亥」/);
    assert.match(travelOut, /四马地\(寅申巳亥\)：年寅、月申、日巳、时亥/);
    assert.match(travelOut, /马星冲动：年月冲、日时冲/);
    assert.match(travelOut, /方位喜忌：利[^｜\n]+｜忌/);
    assert.match(travelOut, /2028戊申\([^)\n]*值驿马/);

    // 2. litigation：寅巳申三刑 + 伤官见官 + 羊刃/劫煞等神煞
    const litChart = await buildSyntheticChart({ year: '辛卯', month: '丁巳', day: '甲申', hour: '丙寅' }, 'male');
    const litOut = buildBaziTopicFocusBlock({ chart: litChart, question: '近期会遇到官非诉讼吗？', referenceTime: '2026-06-15T12:00:00+08:00' });
    assert.match(litOut, /【问事专轴聚焦·官非是非】/);
    assert.match(litOut, /寅巳申三刑/);
    assert.match(litOut, /伤官见官/);
    assert.match(litOut, /警示神煞：[^。\n]*羊刃/);

    // 3. family：六亲星旺衰 + 时支空亡冲合 + 近3年宫位冲合
    const famChart = await buildSyntheticChart({ year: '戊午', month: '甲子', day: '甲戌', hour: '癸酉' }, 'male');
    const famOut = buildBaziTopicFocusBlock({ chart: famChart, question: '父母与孩子家庭关系如何？', referenceTime: '2026-06-15T12:00:00+08:00' });
    assert.match(famOut, /【问事专轴聚焦·家庭亲子】/);
    assert.match(famOut, /父\(偏财·[^)]+\).*母\(正印·[^)]+\).*手足\(比劫·[^)]+\).*子女星\(官杀\)·/);
    assert.match(famOut, /时支「酉」落空亡/);
    assert.match(famOut, /2026丙午\([^)\n]*冲月兄弟宫/);
    assert.match(famOut, /2027丁未\([^)\n]*合年父母宫/);

    // 4. social：比劫喜忌 + 贵人禄神空亡受冲 + 原局三合六合 + 近3年贵人窗口
    const socChart = await buildSyntheticChart({ year: '庚寅', month: '乙酉', day: '甲子', hour: '辛未' }, 'male');
    const socOut = buildBaziTopicFocusBlock({ chart: socChart, question: '人际贵人运如何？', referenceTime: '2026-06-15T12:00:00+08:00' });
    assert.match(socOut, /【问事专轴聚焦·人际贵人】/);
    assert.match(socOut, /比劫\(木\)/);
    assert.match(socOut, /原局三合六合：/);
    assert.match(socOut, /贵人禄神：.*天乙贵人@时未/);
    assert.match(socOut, /2027丁未\([^)\n]*逢天乙/);

    // 5. decision：端到端 calculate('bazi', ...) 测试大运交脱与岁运天克地冲/伏吟反吟承压
    const adultBirth = { year: 1990, month: 5, day: 15, clock: { kind: 'exact' as const, hour: 14, minute: 30, second: 0 }, timezone: 8 };
    for (const [q, expectedHeader] of [
      ['最近想出差迁居去外地发展，适合往哪个方位？', '【问事专轴聚焦·出行迁移】'],
      ['合作方违约，我要不要起诉打官司处理纠纷？', '【问事专轴聚焦·官非是非】'],
      ['两个offer不知怎么选，帮我做个抉择取舍建议。', '【问事专轴聚焦·抉择取舍】'],
    ] as const) {
      const res = await calculate('bazi', {
        birth: adultBirth,
        gender: 'male',
        referenceTime: '2026-06-15T12:00:00+08:00',
        question: q,
      });
      assert.ok(res.prompt.text.includes(expectedHeader), `missing ${expectedHeader} for ${q}`);
      const saved = JSON.parse(JSON.stringify(res));
      const follow = await reprompt({ method: 'bazi', result: saved, question: q });
      assert.equal(follow.prompt.text, res.prompt.text);
    }

    // 验证 1990-05-15 男命在 2026-2028 年间包含 2027/8月甲申→乙酉大运交脱
    const decRes = await calculate('bazi', {
      birth: adultBirth,
      gender: 'male',
      referenceTime: '2026-06-15T12:00:00+08:00',
      question: '这两个选择怎么抉择取舍？',
    });
    assert.match(decRes.prompt.text, /大运交脱\(2027\/8月 甲申→乙酉/);
    assert.match(decRes.prompt.text, /承压(?:高|平)/);

    // 验证 decision 伏吟与岁冲克承压高、litigation 枭神夺食、shiye 杀印相生/食神制杀
    const fuyinTkdcChart = await buildSyntheticChart({ year: '丙午', month: '壬子', day: '甲寅', hour: '庚午' }, 'male');
    const decStressOut = buildBaziTopicFocusBlock({ chart: fuyinTkdcChart, question: '如何抉择取舍？', referenceTime: '2026-06-15T12:00:00+08:00' });
    assert.match(decStressOut, /2026丙午\([^)\n]*(?:伏吟|岁冲克)[^)\n]*承压高/);

    const xiaoChart = await buildSyntheticChart({ year: '壬子', month: '丙午', day: '甲寅', hour: '丁卯' }, 'male');
    const xiaoLitOut = buildBaziTopicFocusBlock({ chart: xiaoChart, question: '官非是非如何？', referenceTime: '2026-06-15T12:00:00+08:00' });
    assert.match(xiaoLitOut, /枭神夺食/);

    const shaShiyeOut = buildBaziTopicFocusBlock({ chart: fuyinTkdcChart, question: '事业发展如何？', referenceTime: '2026-06-15T12:00:00+08:00' });
    assert.match(shaShiyeOut, /杀印相生/);
    assert.match(shaShiyeOut, /食神制杀/);
  });
});

describe("bazi birth range", () => {
  const question = '分析出生范围';
  const cases = [
    { start: '2024-02-04T16:20:00+08:00', end: '2024-02-04T16:35:00+08:00', timezone: 8 },
    { start: '2024-06-15T22:45:00+08:00', end: '2024-06-15T23:15:00+08:00', timezone: 8 },
    { start: '2024-06-15T23:59:30+08:00', end: '2024-06-16T00:00:30+08:00', timezone: 8 },
    { start: '2024-06-15T22:45:00+08:00', end: '2024-06-15T23:15:00+08:00', timezone: 8, timeStandard: 'true-solar' as const, longitude: 121.5 },
    { start: '2024-11-03T05:30:00Z', end: '2024-11-03T07:00:00Z', timeZoneId: 'America/New_York' },
    { start: '2024-03-10T06:30:00Z', end: '2024-03-10T08:00:00Z', timeZoneId: 'America/New_York' },
    { start: '2011-12-30T09:59:58Z', end: '2011-12-30T10:00:02Z', timeZoneId: 'Pacific/Apia' },
    { start: '2024-01-01T00:00:00Z', end: '2024-01-01T00:00:01Z', timezone: 8 },
  ];

  test('指定范围逐段覆盖交节、换日、夏令时和真太阳时，并与精确排盘核对', async () => {
    for (const birthRange of cases) {
      const result = await calculate('bazi', { birthRange, gender: 'female', question });
      const unknown = result.data.unknown!, segments = unknown.segments;
      assert.equal(result.data.chart, null); assert.equal(result.data.fortune, null); assert.equal(result.data.located, null);
      assert.equal(segments[0].startTimestamp, Date.parse(birthRange.start));
      assert.equal(segments.at(-1)!.endTimestamp, Date.parse(birthRange.end));
      assert.match(result.prompt.text, /指定出生范围/); assert.match(result.prompt.text, /终点不含/);
      assert.match(result.prompt.text, /起运时刻及依赖具体出生秒的分析仍须明确候选时刻/);
      const offsetAt = birthRange.timeZoneId ? createTimezoneOffsetReader(birthRange.timeZoneId) : () => birthRange.timezone ?? 8;
      for (const [index, segment] of segments.entries()) {
        if (index) assert.equal(segments[index - 1].endTimestamp, segment.startTimestamp);
        assert.equal(segment.shensha.included.length, 71);
        for (const timestamp of new Set([segment.startTimestamp, segment.endTimestamp - 1000, segment.startTimestamp + Math.floor((segment.endTimestamp - segment.startTimestamp) / 2000) * 1000])) {
          const offset = offsetAt(timestamp), local = getCivilDateTimeAtFixedOffset(new Date(timestamp), offset);
          const exact = await calculateBaziPillars({ year: local.year, month: local.month, day: local.day, clock: { kind: 'exact', hour: local.hour, minute: local.minute, second: local.second }, timezone: offset,
            ...(birthRange.timeStandard === 'true-solar' ? { timeStandard: 'true-solar', longitude: birthRange.longitude } : {}) }, 'female');
          assert.deepEqual(segment.pillars, exact.pillars, `${birthRange.start}/${timestamp}`);
          assert.deepEqual(segment.shensha, exact.shensha, `${birthRange.start}/${timestamp}`);
        }
      }
      const reply = await reprompt({ method: 'bazi', result: JSON.parse(JSON.stringify(result)), question: '继续比较' });
      assert.match(reply.prompt.text, /继续比较/);
    }
  });

  test('反推候选可直接用于八字并核对来源，错误范围和岁运参数明确拒绝', async () => {
    const pillars = { year: '甲辰', month: '丙寅', day: '戊戌', hour: '庚申' };
    const reverse = await calculate('bazi-reverse', { pillars, startYear: 2024, endYear: 2024 });
    const birthRange = reverse.data.candidates[0].birthRange;
    const result = await calculate('bazi', { birthRange, question });
    assert.ok(result.data.unknown!.segments.every((segment) => Object.entries(pillars).every(([key, value]) => segment.pillars[key as keyof typeof pillars].ganZhi === value)));
    assert.match(result.prompt.text, /四柱来源已核对所有分段/);
    assert.match(reverse.prompt.text, /【四柱反推】/);
    await assert.rejects(() => calculate('bazi', { birthRange: { ...birthRange, pillars: { ...pillars, hour: '甲子' } }, question }), /不一致/);
    for (const invalid of [
      { question }, { question, birthRange, birth: { year: 2024, month: 2, day: 4, clock: { kind: 'unknown' } } },
      { question, birthRange, gender: 'female', referenceTime: '2025-01-01T00:00:00Z' },
      { question, birthRange, prompt: { scope: 'year' } },
      { question, birthRange: { ...birthRange, end: birthRange.start } },
      { question, birthRange: { ...birthRange, timezone: 9 } },
      { question, birthRange: { ...birthRange, timeZoneId: 'Asia/Shanghai' } },
      { question, birthRange: { ...birthRange, timeStandard: 'true-solar' } },
      { question, birthRange: { start: '2100-12-31T23:59:59+08:00', end: '2101-01-01T00:00:01+08:00', timezone: 8 } },
      { question, birthRange: { start: '1899-12-31T23:59:59+08:00', end: '1900-01-01T00:00:01+08:00', timezone: 8 } },
    ]) await assert.rejects(() => calculate('bazi', invalid));
    const bad = structuredClone(result); bad.data.unknown!.segments[0].pillars.day.ganZhi = '伪造';
    await assert.rejects(() => reprompt({ method: 'bazi', result: bad, question }), /不一致/);
  });

  test('出生范围的 HTTP、MCP 和保存追问返回一致结果', async () => {
    const input = { birthRange: cases[0], gender: 'male', question, currentTime: '2025-01-01T00:00:00Z' };
    const env = { ASSETS: { fetch: async () => new Response('asset') }, ENABLED_METHODS: 'bazi' };
    const send = (path: string, body: unknown) => worker.fetch(new Request(`https://local${path}`, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify(body) }), env);
    const http = await send('/api/calculate', { method: 'bazi', input }); assert.equal(http.status, 200); const saved = await http.json();
    const mcp = await send('/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'bazi', arguments: input } });
    assert.deepEqual((await mcp.json()).result.structuredContent.data, saved.data);
    assert.equal((await send('/api/prompt', { method: 'bazi', result: saved, question: '追问' })).status, 200);
  });
});
