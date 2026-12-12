import assert from 'node:assert/strict';
import { test, describe } from 'node:test';
import { calculate, reprompt } from '../../src/core';
import worker from '../../src/worker';
import { solarIllumination, createSolarIlluminationCalculator } from '../../src/systems/astronomy/solar-illumination';
import {
  QIZHENG_TEN_STEM_TRANSFORMS,
  getDouBiaoBranch,
  qizhengDignityStates,
  qizhengEnNan,
  qizhengShensha,
  qizhengTenStemTransforms,
  type QizhengStarPlacement,
  QIZHENG_PALACE_RULERS,
  qizhengStarName,
} from '../../src/systems/qizheng/tradition';
import { detectQizhengPatterns } from '../../src/systems/qizheng/patterns';
import { qizhengMoonPhase, createQizhengMoonPhaseCalculator } from '../../src/systems/qizheng/moon-phase';
import { Astronomy } from '../../src/systems/astronomy/engine';
import { DAY_MS, julianDayToTimestamp, signedDegreesDifference } from '../../src/systems/astronomy/ephemeris';
import { ascendantLongitude, positionsAt, sampleLongitudes } from '../../src/systems/qizheng/positions';
import { promptForSavedQizheng, qizheng, type QizhengData, calculateQizhengData } from '../../src/systems/qizheng';
import { buildQizhengTopicFocusBlock, resolveQizhengTopicFocus, type QizhengTopicKey } from '../../src/systems/qizheng/topic-focus';
import { loadBrowserStyles, renderBoard } from '../web/render-board';
import { fileURLToPath } from 'node:url';
import { qizhengPeriodAssets, qizhengPeriodSpecs } from '../../scripts/qizheng-period-version.mjs';
import { parseQizhengPeriodShard, qizhengPeriodDataVersion, qizhengPeriodShardName, type QizhengPeriodShard } from '../../src/data/loaders/qizheng-period-data';
import { calculateFullHecan } from '../../src/systems/hecan/index';
import { resolveFlowTime, resolveFlowWindow } from '../../src/systems/qizheng/flow-time';
import { scanPeriodEvents, unpackPrecomputedYearlyWindow, createPeriodSampleCache } from '../../src/systems/qizheng/period-events';
import { hourFlyingStar } from '../../src/systems/xuankong/flow';
import { buildHecanSystemCacheKey } from '../../src/web/workspace/multi-hecan';
import { getHecanSystemAvailability } from '../../src/web/workspace/multi-hecan-meta';
import { createDefaultPersonalCase } from '../../src/web/workspace/cases-store';
import { applyGlobalRulesToPayload, DEFAULT_GLOBAL_RULES, normalizeGlobalRules } from '../../src/web/web-settings';
import { DomainError } from '../../src/core/domain-error-base';
import { suyao } from '../../src/systems/suyao';
import { vedic } from '../../src/systems/vedic';
import { astrolabeIndependent } from '../../src/systems/astrolabe';
import { readFile } from 'node:fs/promises';
import * as AstronomyEngine from 'astronomy-engine';
import { sameJsonValue } from '../../src/core/json-value';
import { createTimezoneOffsetReader, getCivilDateTimeAtFixedOffset } from '../../src/systems/shared/civil-time';

describe("qizheng tradition", () => {
  const birth = { year: 2020, month: 8, day: 15, hour: 12, minute: 0, timezone: 8, latitude: 39.9, longitude: 116.4 };

  test('重历 47 小时民用日使用全部升落交点', async () => {
    const common = { year: 1969, month: 9, day: 30, hour: 12, minute: 0, latitude: 8.7167, longitude: 167.7333, timeZoneId: 'Pacific/Kwajalein' };
    for (const timezone of [11, -12]) {
      const result = await calculate('qizheng', { question: '问题', birth: { ...common, timezone } });
      assert.equal(result.data.illumination.window.endUtcMs - result.data.illumination.window.startUtcMs, 47 * 3_600_000);
      assert.deepEqual(result.data.illumination.sunriseSunset.crossings.map((event: any) => [event.direction, event.timezone]), [['上行', 11], ['下行', 11], ['上行', -12], ['下行', -12]]);
      assert.equal(result.data.enNan.sect, result.data.illumination.daylight ? '昼生' : '夜生');
    }
  });

  test('日光、神煞、恩难支持追问重算与 HTTP/MCP', async () => {
    const env = { ASSETS: { fetch: async () => new Response('asset') }, ENABLED_METHODS: 'qizheng' };
    const send = (path: string, body: unknown) => worker.fetch(new Request(`https://local${path}`, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify(body) }), env);
    const input = { question: '问题', birth }, response = await send('/api/calculate', { method: 'qizheng', input }); assert.equal(response.status, 200);
    const saved = await response.json(), mcp = await send('/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'qizheng', arguments: input } });
    assert.deepEqual((await mcp.json()).result.structuredContent.data.shensha, saved.data.shensha);
    assert.ok(saved.data.moonPhase.previous.name); assert.ok(saved.data.moonPhase.previous.utcTimestamp < saved.data.basis.utcTimestamp);
    assert.match((await reprompt({ method: 'qizheng', result: saved, question: '继续' })).prompt.text, /继续/);
    const altered = structuredClone(saved); altered.data.enNan.enStars.push('伪造');
    assert.equal((await send('/api/prompt', { method: 'qizheng', result: altered, question: '继续' })).status, 400);
    const alteredSun = structuredClone(saved); alteredSun.data.illumination.sunriseSunset.crossings[0].direction = '下行';
    assert.equal((await send('/api/prompt', { method: 'qizheng', result: alteredSun, question: '继续' })).status, 400);
  });

  test('跨多个地点和天文库缓存状态反复追问保持可重算', async () => {
    for (let i = 0; i < 16; i++) {
      const person = { ...birth, year: 1990 + i, month: 1 + i % 12, day: 2 + i % 26, hour: i % 24, latitude: -70 + i * 8, longitude: -150 + i * 15 };
      const saved = JSON.parse(JSON.stringify(await calculate('qizheng', { question: '问题', birth: person })));
      await calculate('qizheng', { question: '另一个盘', birth: { ...birth, year: 2000 + i, hour: (i * 3) % 24 } });
      assert.match((await reprompt({ method: 'qizheng', result: saved, question: '继续' })).prompt.text, /继续/);
    }
  });

  test('十干各行各列互异，紫气可互认，分别计算命主与度主的护命、转难和克命', () => {
    const rows = Object.values(QIZHENG_TEN_STEM_TRANSFORMS);
    assert.equal(rows.length, 10);
    assert.deepEqual(Object.values(rows[0]), ['火星', '月孛', '木星', '金星', '土星', '太阴', '水星', '紫炁', '计都', '罗睺']);
    assert.deepEqual(Object.values(rows[9]), ['罗睺', '火星', '月孛', '木星', '金星', '土星', '太阴', '水星', '紫炁', '计都']);
    for (const [index, row] of rows.entries()) {
      assert.equal(new Set(Object.values(row)).size, 10);
      assert.equal(new Set(rows.map((item) => Object.values(item)[index])).size, 10);
      assert.ok(!Object.values(row).includes('太阳'));
    }
    const input = {
      yearStem: '甲', mingZhu: '金', mingDu: { duZhu: '木', xiu: '角', signBranch: '戌' },
      palaces: [{ palace: '命宫', signBranch: '戌' }, { palace: '官禄', signBranch: '丑' }],
      stars: [placement('火星', '戌'), placement('紫气(木余)', '巳', '角'), placement('水星', '巳'), placement('土星', '丑')],
    };
    const items = qizhengTenStemTransforms(input).transforms;
    const one = (role: string) => items.find((item) => item.role === role)!;
    assert.deepEqual([one('天禄').relToMingZhu, one('天禄').relToDuZhu, one('天禄').strengthScore], ['难', '用', 2]);
    assert.equal(one('天禄').turnsDifficult, true);
    assert.equal(one('天禄').harmsMing, true);
    assert.deepEqual(one('天禄').links, [{ palace: '命宫', relation: '守' }, { palace: '官禄', relation: '刑照' }]);
    assert.equal(one('天荫').protectsMing, true);
    assert.equal(one('天印').star, '紫炁');
    assert.equal(one('天印').remainderOffends, true);
    assert.equal(one('天印').protectsMing, false);
    assert.equal(one('天印').palaceStrength, '五弱');
    assert.match(one('天刑').relToDuZhu, /^恩$/);
    assert.throws(() => qizhengTenStemTransforms({ ...input, yearStem: '无' }), /年干/);
  });

  test('扩展神煞保留七煞、采用辛年文昌戌和驾前取法，斗杓可选', () => {
    const timestamp = Date.parse('2021-06-12T03:00:00Z');
    const regular = qizhengShensha(timestamp, 8);
    assert.deepEqual(regular.stars.map(({ name }) => name), ['天乙贵人', '驿马', '劫煞', '咸池', '华盖', '孤辰', '寡宿']);
    assert.equal(regular.extendedStars.length, 15);
    const stars = Object.fromEntries(regular.extendedStars.map(({ name, value }) => [name, value]));
    assert.deepEqual(stars, { 禄勋: '酉', 阳刃: '戌', 唐符: '辰', 国印: '巳', 文昌: '戌', 天厨: '午',
      岁驾: '丑', 剑锋: '丑', 地雌: '卯', 天雄: '酉', 飞廉: '酉', 的杀: '丑', 亡神: '申', 红鸾: '寅', 天喜: '申' });
    assert.equal(getDouBiaoBranch('寅', '卯'), '未');
    assert.equal(getDouBiaoBranch('丑', '戌'), '丑');
    const withDouBiao = qizhengShensha(timestamp, 8, { monthBranch: '寅', hourBranch: '卯' });
    assert.deepEqual(withDouBiao.extendedStars.at(-1), { name: '斗杓', value: '未' });
    assert.throws(() => getDouBiaoBranch('甲', '卯'), /月建/);
  });

  test('庚年按日光取昼天乙丑、夜玉堂未，省略昼夜时沿用乙日双支', async () => {
    const timestamp = Date.parse('2020-06-01T00:00:00Z');
    assert.deepEqual(qizhengShensha(timestamp, 8).stars[0], { name: '天乙贵人', value: '子申' });
    for (const [hour, daylight, name, value] of [[8, true, '天乙贵人', '丑'], [20, false, '玉堂贵人', '未']] as const) {
      const { data } = await calculate('qizheng', { question: '问题', birth: { ...birth, month: 6, day: 1, hour } });
      assert.equal(data.illumination.daylight, daylight);
      assert.equal(data.shensha.basis.yearGanZhi, '庚子');
      assert.equal(data.shensha.basis.dayGanZhi, '乙亥');
      assert.deepEqual(data.shensha.stars[0], { name, value });
    }
  });

  function placement(name: string, signBranch: string, xiu = '毕', degrees = 10): QizhengStarPlacement {
    const signIndex = '戌酉申未午巳辰卯寅丑子亥'.indexOf(signBranch);
    const palace = signBranch === '戌' ? '命宫' : signBranch === '丑' ? '官禄' : '疾厄';
    return { name, signBranch, palace, xiu, longitude: signIndex * 30 + degrees, retrograde: false };
  }

  test('各格局有独立触发证据并覆盖解救、冲度、逆行与旬空边界', () => {
    type Input = Parameters<typeof detectQizhengPatterns>[0];
    const defaults = { mingZhu: '火', mingDu: { duZhu: '火', xiu: '尾', signBranch: '戌' },
      palaces: [], daylight: false, transforms: [], shensha: [], voidBranches: [] };
    const patterns = (stars: QizhengStarPlacement[], options: Partial<Input> = {}) => detectQizhengPatterns({ ...defaults, stars, ...options });
    const noStars = patterns([]);
    assert.equal(noStars.length, 16);
    assert.equal(new Set(noStars.map(({ id }) => id)).size, 16);
    assert.ok(noStars.every(({ matched }) => !matched));
    const hit = (name: string, stars: QizhengStarPlacement[], options?: Partial<Input>) =>
      patterns(stars, options).find((pattern) => pattern.name === name)!;
    const cases: Array<[string, QizhengStarPlacement[], Partial<Input>?]> = [
      ['日月并明', [placement('太阳', '午'), placement('太阴', '未')], { daylight: true }],
      ['五星朝拱', [placement('木星', '戌'), placement('火星', '午'), placement('土星', '辰'), placement('金星', '寅'), placement('水星', '丑')]],
      ['金水辅日', [placement('太阳', '戌'), placement('太白', '酉'), placement('辰星', '亥')]],
      ['水木清奇', [placement('水星', '午'), placement('岁星', '寅')]],
      ['木火通明', [placement('木星', '午'), placement('火星', '午')]],
      ['火罗夹命', [placement('火星', '亥'), placement('罗睺', '酉')]],
      ['土计掩月', [placement('太阴', '戌'), placement('计都', '辰', '亢', 19)]],
      ['恩星拱命', [placement('木星', '午')]],
      ['难星犯度', [placement('水星', '戌')]],
      ['双吉夹拱命宫', [placement('土星', '亥'), placement('金星', '酉')], {
        palaces: [{ palace: '官禄', signBranch: '丑' }, { palace: '福德', signBranch: '酉' }],
      }],
      ['阳刃驾杀', [placement('火星', '戌'), placement('木星', '戌')], { shensha: [{ name: '阳刃', value: '戌' }] }],
      ['禄马朝元', [placement('太阳', '午'), placement('木星', '寅')], {
        shensha: [{ name: '禄勋', value: '午' }, { name: '驿马', value: '寅' }],
      }],
    ];
    for (const [name, stars, options] of cases) {
      const result = hit(name, stars, options);
      assert.ok(result.matched && result.evidence.length, name);
    }
    assert.equal(hit('土计掩月', [placement('太阴', '戌'), placement('计都', '辰', '亢', 20)]).matched, false);
    assert.equal(hit('土计掩月', [...cases[6][1], placement('紫气', '午')]).matched, false);
    assert.equal(hit('水木清奇', [{ ...cases[3][1][0], retrograde: true }, cases[3][1][1]]).matched, false);
    assert.equal(hit('日月并明', [...cases[0][1], placement('土星', '未')], { daylight: true }).matched, false);
    assert.equal(hit('火罗夹命', [...cases[5][1], placement('太阳', '戌')]).grade, 'medium');
    assert.equal(hit('难星犯度', [...cases[8][1], placement('木星', '戌')]).matched, false);
    assert.equal(hit('难星犯度', [placement('罗睺', '申', '尾')]).matched, true);
    assert.equal(hit('禄马朝元', cases[11][1], { ...cases[11][2], voidBranches: ['午'] }).matched, false);
    const four = cases[1][1].slice(0, 4);
    assert.equal(hit('五星朝拱', four).matched, false);
    assert.equal(hit('四曜朝拱', four).matched, true);
    assert.equal(hit('四曜朝拱', cases[1][1]).matched, false);
    const otherFlank = [placement('火星', '亥'), placement('计都', '酉')];
    assert.equal(hit('火罗夹命', otherFlank).matched, false);
    assert.equal(hit('双煞夹命', otherFlank).matched, true);
    assert.equal(hit('双煞夹命', cases[5][1]).matched, false);
    const weak = placement('木星', '申');
    const dignityStates = qizhengDignityStates('木', weak.signBranch);
    assert.deepEqual(dignityStates, ['fall']);
    const weakMing = { mingDu: { ...defaults.mingDu, signBranch: weak.signBranch } };
    assert.equal(hit('恩星拱命', [weak], weakMing).matched, true);
    assert.equal(hit('恩星拱命', [{ ...weak, dignityStates }], weakMing).matched, false);
    assert.equal(hit('阳刃驾杀', [placement('水星', '巳'), placement('火星', '戌')], {
      ...cases[10][2], mingZhu: '金',
    }).category, 'malefic');
  });

  test('日月并明只取昼生，日月夹命与拱命分别取两邻宫与三合两翼', () => {
    const mingDu = { duZhu: '火', xiu: '尾', signBranch: '戌' };
    const matched = (stars: QizhengStarPlacement[], daylight: boolean, signBranch = mingDu.signBranch) =>
      detectQizhengPatterns({ stars, daylight, mingZhu: '火', mingDu: { ...mingDu, signBranch },
        palaces: [], transforms: [], shensha: [], voidBranches: [] })
        .filter(({ id, matched }) => matched && id.startsWith('sun_moon_')).map(({ id }) => id);
    const day = [placement('太阳', '午'), placement('太阴', '未')];
    assert.deepEqual(matched(day, true), ['sun_moon_bright']);
    assert.deepEqual(matched(day, false), []);
    const flank = [placement('太阳', '寅'), placement('太阴', '子')];
    assert.deepEqual(matched(flank, false, '丑'), ['sun_moon_flank']);
    assert.deepEqual(matched([...flank, placement('罗睺', '子')], true, '丑'), []);
    const trine = [placement('太阳', '午'), placement('太阴', '寅', '张')];
    assert.deepEqual(matched(trine, false), ['sun_moon_trine']);
    assert.deepEqual(matched(trine, true), ['sun_moon_bright', 'sun_moon_trine']);
    assert.deepEqual(matched([...trine, placement('计都', '午')], true), []);
  });

  test('旧恩难规则仍能识别星名附注和紫气别名', () => {
    const roles = qizhengEnNan({ daylight: true, mingZhu: '火', stars: [
      { name: '荧惑(火)', longitude: 2 }, { name: '紫气', longitude: 359 },
    ], aspects: [{ star1: '荧惑(火)', star2: '紫气', type: '同宫' }] });
    assert.deepEqual(roles.interactions, [{ role: '恩星', star: '紫气', aspect: '合相' }]);
  });

  test('神煞接受浮点小时表示的整分钟偏移', () => {
    const timestamp = Date.UTC(2024, 4, 15, 23, 45);
    const result = qizhengShensha(timestamp, 31 / 60);
    assert.equal(result.basis.dayGanZhi, qizhengShensha(timestamp + 31 * 60_000, 0).basis.dayGanZhi);
  });

  test('七政五星与月孛按黄经增减判顺逆', () => {
    const timestamp = Date.parse('2024-01-01T00:00:00Z');
    const flags = new Map(positionsAt(timestamp).map(({ name, retrograde }) => [name, retrograde]));
    assert.equal(flags.get('辰星(水)'), true);
    for (const name of ['太白(金)', '荧惑(火)', '岁星(木)', '镇星(土)', '月孛(水余)']) {
      assert.equal(flags.get(name), false, name);
    }
  });

  test('紫炁的本命与周期位置共用历元，按《时宪书》旧例校核黄经', () => {
    const name = '紫炁(木余)';
    const sample = (timestamp: number) => sampleLongitudes(timestamp, [name])[0].longitude;
    const epoch = julianDayToTimestamp(2188925.56 - (116 + 25 / 60) / 360);
    const ancientStart = epoch - 1256.5224 * DAY_MS;
    assert.ok(Math.abs(sample(ancientStart) - 260.9495) < 0.001);
    assert.ok(Math.abs(signedDegreesDifference(sample(epoch + 10227.1792 * DAY_MS), sample(epoch))) < 1e-9);
    assert.ok(Math.abs(signedDegreesDifference(sample(epoch + DAY_MS), sample(epoch)) - 360 / 10227.1792) < 1e-9);

    // 道光十三年正月初一北京子正为 1833-02-19 约 16:14 UTC；角距星黄经约 201.51°。
    const qing = Date.parse('1833-02-19T16:14:20Z');
    assert.ok(Math.abs(sample(qing) - (201.51 + 2 + 38 / 60)) < 2 / 60);
    const modern = Date.parse('2024-01-01T00:00:00Z');
    assert.ok(Math.abs(sample(modern) - 138.02) < 0.02);
    assert.equal(positionsAt(modern).find((point) => point.name === name)?.longitude, sample(modern));
  });

  test('地平真上升点拒绝南北两侧的黄道地平重合，但接受邻近时刻', () => {
    const timestamp = Date.parse('2024-01-01T00:00:00Z');
    const time = Astronomy.MakeTime(new Date(timestamp));
    const gst = Astronomy.SiderealTime(time) * 15;
    const polarCircle = 90 - Astronomy.e_tilt(time).tobl;
    for (const [latitude, longitude] of [[polarCircle, 270 - gst], [-polarCircle, 90 - gst]]) {
      assert.throws(() => ascendantLongitude(timestamp, latitude, longitude), /黄道与地平重合/);
      assert.ok(Number.isFinite(ascendantLongitude(timestamp, latitude, longitude - 1e-8)));
    }
  });

  describe('qizheng star meanings', () => {
    const birth = { year: 2024, month: 2, day: 19, hour: 11, minute: 24, second: 48, latitude: 39.9, longitude: 116.4, timezone: 8 };
    const options = { includeStarMeanings: true };
    const title = '【十一曜传统取象参考】';

    test('十一曜取象按需加入提示词，标明整理来源并支持原盘追问', async () => {
      const base = await calculate('qizheng', { question: '问题', birth });
      const withMeanings = await calculate('qizheng', { question: '问题', birth, prompt: options });
      assert.ok(!base.prompt.text.includes(title));
      assert.ok(withMeanings.prompt.text.includes(title));
      for (const star of withMeanings.data.stars) assert.ok(withMeanings.prompt.text.includes(`${star.name}：`), star.name);
      assert.match(withMeanings.prompt.text, /项目整理.*未经古籍原文校核/);
      const originalData = structuredClone(withMeanings.data);
      delete originalData.input.prompt;
      assert.deepEqual(originalData, base.data);
      const next = await reprompt({ method: 'qizheng', result: withMeanings, question: '继续问' });
      assert.match(next.prompt.text, /继续问/);
      assert.ok(next.prompt.text.includes(title));
      const reset = await reprompt({ method: 'qizheng', result: withMeanings, question: '继续问', prompt: {} });
      assert.ok(!reset.prompt.text.includes(title));
    });

    test('出生范围多分支共享一份取象参考，追问可沿用或关闭', async () => {
      const result = await calculate('qizheng-range', { question: '问题', birth,
        range: { start: '2024-02-19T03:24:48Z', end: '2024-02-19T03:24:50Z' }, prompt: options });
      assert.equal(result.data.branches.length, 2);
      assert.equal(result.prompt.text.split(title).length - 1, 1);
      const follow = await reprompt({ method: 'qizheng-range', result, question: '继续问' });
      assert.equal(follow.prompt.text.split(title).length - 1, 1);
      const reset = await reprompt({ method: 'qizheng-range', result, question: '继续问', prompt: {} });
      assert.ok(!reset.prompt.text.includes(title));
    });

    test('HTTP 和 MCP 可发现取象选项并生成同一提示词', async () => {
      const env = { ASSETS: { fetch: async () => new Response('asset') }, ENABLED_METHODS: 'qizheng' };
      const get = (path: string) => worker.fetch(new Request(`https://local${path}`), env);
      const schema = await (await get('/api/schema?method=qizheng')).json() as any;
      assert.equal(schema.methods.qizheng.properties.prompt.properties.includeStarMeanings.type, 'boolean');
      const send = (path: string, body: unknown) => worker.fetch(new Request(`https://local${path}`, {
        method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify(body),
      }), env);
      const input = { question: '问题', birth, currentTime: '2025-01-01T00:00:00Z', prompt: options };
      const http = await send('/api/calculate', { method: 'qizheng', input });
      assert.equal(http.status, 200);
      const result = await http.json() as any;
      const mcp = await send('/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'qizheng', arguments: input } });
      const message = await mcp.json() as any;
      assert.equal(message.result.structuredContent.prompt.text, result.prompt.text);
      assert.ok(result.prompt.text.includes(title));
    });
  });

  describe('qizheng time lords', () => {
    const birth = { year: 2024, month: 2, day: 19, hour: 11, minute: 24, second: 48, latitude: 39.9, longitude: 116.4, timezone: 8 };
    const at = (time: string) => ({ question: '事业如何', birth, gender: 'female', flow: { kind: 'instant', at: time } });

    test('七政行限按实际瞬时判断先后，出生当秒可用，出生前一秒不可用', async () => {
      await assert.rejects(() => calculate('qizheng', at('2024-02-19T03:24:47Z')), /不得早于出生时刻/);
      const same = await calculate('qizheng', at('2024-02-19T11:24:48+08:00'));
      assert.equal(same.data.timeLords?.nominalAge, 1);
      assert.ok(same.data.mingDu);
      assert.equal(same.data.mingDu.method, '太阳同度立命');
      assert.ok(same.data.mingDu.duZhu);
      assert.equal(same.data.timeLords?.dongweiStandard.mingGongYears, 15);
      assert.equal(same.data.timeLords?.dongweiStandard.limits.length, 12);
      assert.match(same.prompt.text, /太阳同度立命度/);
      assert.match(same.prompt.text, /实测洞微大限/);
      assert.equal(same.data.flowing?.time.timestamp, same.data.basis.utcTimestamp);
      assert.match((await reprompt({ method: 'qizheng', result: same, question: '继续问' })).prompt.text, /继续问/);
      const after = await calculate('qizheng', at('2024-02-19T03:24:49Z'));
      assert.equal(after.data.timeLords?.nominalAge, 1);
      await assert.rejects(() => calculate('qizheng', { question: '问题', birth, gender: 'female', flow: { kind: 'year', year: 2024 } }), /不得早于出生时刻/);
      const beforeWithoutLimits = await calculate('qizheng', { question: '问题', birth, flow: { kind: 'instant', at: '2024-02-19T03:24:47Z' } });
      assert.equal(beforeWithoutLimits.data.timeLords, null);
    });

    test('出生范围不能把出生前流曜当作所有候选的行限', async () => {
      const input = { question: '问题', birth, gender: 'female', flow: { kind: 'instant', at: '2024-02-19T03:24:49Z' },
        range: { start: '2024-02-19T03:24:48Z', end: '2024-02-19T03:24:51Z', pageSize: 3 } };
      await assert.rejects(() => calculate('qizheng-range', input), /不得早于出生时刻/);
      await assert.rejects(() => calculate('qizheng-range', { ...input, range: { ...input.range, pageSize: 1 } }), /所有候选/);
      const valid = await calculate('qizheng-range', { ...input, flow: { kind: 'instant', at: '2024-02-19T03:24:50Z' } });
      assert.equal(valid.data.range.endIndex, 3);
    });

    test('HTTP 与 MCP 都拒绝早于出生的行限时点', async () => {
      const env = { ASSETS: { fetch: async () => new Response('asset') }, ENABLED_METHODS: 'qizheng' };
      const send = (path: string, body: unknown) => worker.fetch(new Request(`https://local${path}`, {
        method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify(body),
      }), env);
      const input = at('2024-02-19T03:24:47Z');
      const http = await send('/api/calculate', { method: 'qizheng', input });
      assert.equal(http.status, 400);
      assert.match((await http.json() as { error: string }).error, /不得早于出生时刻/);
      const mcp = await send('/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'qizheng', arguments: input } });
      const body = await mcp.json() as any;
      assert.equal(body.result.isError, true);
      assert.match(body.result.content[0].text, /不得早于出生时刻/);
    });

    test('排盘引擎仅给性别时从出生起算十二宫，流曜仍为空', async () => {
      const { qizheng } = await import('../../src/systems/qizheng');
      for (const options of [undefined, { mingGongMethod: 'ascendant' as const }]) {
        const chart = await qizheng({ question: '看本命', birth, gender: 'male', options });
        const { timeLords: limits, mingDu, twelvePalaces, flowing } = chart.data;
        assert.equal(flowing, null);
        assert.equal(limits?.nominalAge, 1);
        assert.equal(limits?.majorLimitStatus, '按实测命度起洞微大限');
        assert.deepEqual(limits?.majorLimits.map((limit) => limit.signIndex), [twelvePalaces[0], ...twelvePalaces.slice(1).reverse()].map((palace) => palace.signIndex));
        assert.ok(Math.abs(limits!.mingYears! - 10 - mingDu.degreeInSign / 3) < 2e-7);
        assert.ok(Math.abs(limits!.currentMajorLimit!.limitLongitude - mingDu.longitude) < 1e-6);
        assert.equal(limits?.currentMajorLimit?.limitXiu, mingDu.xiu);
        assert.equal(limits?.currentMajorLimit?.limitDuZhu, mingDu.duZhu);
        assert.match(chart.prompt.text, /出生基准洞微大限.*限度主星/);
      }
    });

    test('交限瞬间进入下一宫，百岁循环归命宫，十二宫固定年分不变', async () => {
      const { resolveDongweiMajorLimit, timeLords } = await import('../../src/systems/qizheng/time-lords');
      const { qizheng } = await import('../../src/systems/qizheng');
      const chart = await qizheng({ question: '看本命', birth, gender: 'female' });
      const { basis, twelvePalaces, mansionBoundaries } = chart.data;
      const limits = timeLords({ gender: 'female', birthYear: birth.year, flowYear: birth.year,
        birthTimestamp: basis.utcTimestamp, flowTimestamp: basis.utcTimestamp, palaces: twelvePalaces,
        mingDu: { degreeInSign: 15 }, mansionBoundaries });
      assert.deepEqual(limits.majorLimits.map(({ years }) => years), [15, 10, 11, 15, 8, 7, 11, 4.5, 4.5, 4.5, 5, 5]);
      assert.equal(limits.totalCycleYears, 100.5);
      const resolve = (age: number, isNominalAge = true) => resolveDongweiMajorLimit(limits.majorLimits, 15, mansionBoundaries, age, isNominalAge);
      assert.equal(resolve(15.999).palace, '命宫');
      assert.equal(resolve(16).palace, '相貌');
      assert.equal(resolve(16).degreeInPalace, 30);
      assert.equal(resolve(15, false).palace, '相貌');
      assert.equal(resolve(21).degreeInPalace, 15);
      assert.equal(resolve(101.499).palace, '财帛');
      const next = resolve(101.5);
      assert.equal(next.cycleNumber, 2);
      assert.equal(next.isPostCycle, true);
      assert.equal(next.palace, '命宫');
      assert.equal(next.limitLongitude, resolve(1).limitLongitude);
      assert.equal(resolve(-1).limitLongitude, resolve(1).limitLongitude);
    });

    test('年份条的立春对照与生日小限分别定位', async () => {
      const { qizhengAnnualMinorLimit } = await import('../../src/systems/qizheng/time-lords');
      const input = { question: '问题', birth: { ...birth, month: 1 }, gender: 'female', flow: { kind: 'year', year: 2025 } };
      const chart = await calculate('qizheng', input);
      const { timeLords, twelvePalaces, shensha } = chart.data;
      const sample = (year: number) => qizhengAnnualMinorLimit(twelvePalaces, 2024, shensha.basis.yearGanZhi, year);
      assert.equal(sample(2024).ganZhi, '癸卯');
      assert.equal(sample(2024).palace, '命宫');
      const { ganZhi, ...minor } = sample(2025);
      assert.equal(ganZhi, '乙巳');
      assert.deepEqual(minor, timeLords.lichunMinorLimit);
      assert.equal(timeLords.currentMinorLimit.completedAge, 1);
      assert.equal(timeLords.currentMinorLimit.palace, twelvePalaces[1].palace);
      assert.notEqual(timeLords.currentMinorLimit.palace, minor.palace);
    });

    test('洞微小限在民用生日钟点换宫，生日和立春前后独立', async () => {
      const request = (timestamp: string) => calculate('qizheng', at(timestamp));
      const beforeLichun = await request('2025-01-31T03:24:48Z');
      const before = await request('2025-02-19T03:24:47Z');
      const atBirthday = await request('2025-02-19T03:24:48Z');
      const a = beforeLichun.data.timeLords, b = before.data.timeLords, c = atBirthday.data.timeLords;
      assert.notEqual(a.annualBranch, b.annualBranch);
      assert.equal(b.annualBranch, c.annualBranch);
      assert.deepEqual([a.currentMinorLimit.completedAge, b.currentMinorLimit.completedAge, c.currentMinorLimit.completedAge], [0, 0, 1]);
      assert.equal(b.currentMinorLimit.palace, '命宫');
      assert.equal(c.currentMinorLimit.palace, '财帛');
      assert.match(atBirthday.data.timeLords.minorLimitBasis, /生日及钟点换岁/);
      assert.match(atBirthday.prompt.text, /1周岁/);
    });

    test('闰日出生在平年二月末按民用钟点换宫', async () => {
      const person = { ...birth, month: 2, day: 29 };
      const calculateAt = (time: string) => calculate('qizheng', { ...at(time), birth: person });
      for (const [time, age] of [['2025-02-28T03:24:47Z', 0], ['2025-02-28T03:24:48Z', 1]] as const) {
        assert.equal((await calculateAt(time)).data.timeLords.currentMinorLimit.completedAge, age);
      }
    });

    test('生日钟点遇 IANA 回拨时，小限从第一次生日钟点起持续生效', async () => {
      const person = { ...birth, year: 2023, month: 11, day: 3, hour: 1, minute: 30, second: 0,
        timezone: -4, timeZoneId: 'America/New_York', latitude: 40.7, longitude: -74 };
      const samples = ['2024-11-03T05:29:59Z', '2024-11-03T05:30:00Z', '2024-11-03T06:15:00Z'];
      const ages = await Promise.all(samples.map(async (time) =>
        (await calculate('qizheng', { ...at(time), birth: person })).data.timeLords.currentMinorLimit.completedAge));
      assert.deepEqual(ages, [0, 1, 1]);
    });
  });

  const BIRTH = {
    year: 1991,
    month: 8,
    day: 14,
    hour: 19,
    minute: 25,
    latitude: 39.9,
    longitude: 116.4,
    timezone: 8,
  };
  const NOW = '2026-09-20T06:00:00.000Z';

  function extractSection(text: string, headerPrefix: string): string {
    const idx = text.indexOf(headerPrefix);
    assert.ok(idx >= 0, `缺少区块 ${headerPrefix}`);
    const rest = text.slice(idx);
    const next = rest.indexOf('\n\n【', headerPrefix.length);
    return (next >= 0 ? rest.slice(0, next) : rest).trim();
  }

  test('七政事业、健康和失物专轴保留宫主、恩难与化曜依据', async () => {
    const cases: ReadonlyArray<readonly [QizhengTopicKey, string, string, readonly string[]]> = [
      ['shiye', '今年事业升职与换工作前景如何？', '事业职场', ['官禄', '命宫']],
      ['guaishen', '最近总是失眠乏力调养要注意什么？', '疾厄调摄', ['疾厄', '命宫']],
      ['lost', '昨天钱包钥匙弄丢了还能找回来吗？', '失物寻觅', ['财帛', '田宅', '奴仆']],
    ];

    const base = await calculate('qizheng', {
      birth: BIRTH,
      gender: 'female',
      question: '请解释这张盘。',
      flow: { kind: 'year', year: 2026 },
      currentTime: NOW,
    });
    const data = base.data as QizhengData;
    const forbiddenRe = /日主|飞化|四化|空宫借星|合相|上升点|吉凶打分/u;

    for (const [topic, question, label, expectedPalaces] of cases) {
      assert.equal(resolveQizhengTopicFocus(question), topic, `题型识别偏差: ${question}`);
      const res = await calculate('qizheng', {
        birth: BIRTH,
        gender: 'female',
        question,
        flow: { kind: 'year', year: 2026 },
        currentTime: NOW,
      });
      const block = extractSection(res.prompt.text, `【七政占事专轴·${label}】`);
      const lines = block.split('\n');
      assert.ok(lines.length >= 2 && lines.length <= 4, `${topic} 行数应为 2–4 行，实际 ${lines.length}\n${block}`);
      assert.doesNotMatch(block, forbiddenRe, `${topic} 混入禁用术语:\n${block}`);

      for (const pName of expectedPalaces) {
        const p = data.twelvePalaces.find((item) => item.palace === pName)!;
        const ruler = qizhengStarName(QIZHENG_PALACE_RULERS[p.signBranch]!)!;
        assert.ok(block.includes(`${pName}${p.signBranch}宫主${ruler}`), `${topic} 缺少 ${pName}${p.signBranch}宫主${ruler}`);
      }
      assert.match(block, /对命(?:命主|恩|用|仇|难|比)\/命度(?:度主|恩|用|仇|难|比)|命度同主/);
      assert.match(block, /化曜(?:直落|关照)：|十干化曜未直落/);
      assert.match(block, /洞微大限[^\n]+小限飞星/);

      if (topic === 'guaishen') {
        assert.match(block, /传统体质参考，非医疗诊断/);
        assert.doesNotMatch(block, /癌症|肿瘤|确诊|开药|处方|治疗方案/);
      }
    }

    // 兼容“感情”与“伴侣”提问、且 1991-08-14 盘面含木星伏日焦伤与紫炁祥瑞校验
    assert.equal(resolveQizhengTopicFocus('近期伴侣关系相处如何？'), 'ganqing');
    assert.equal(resolveQizhengTopicFocus('最近感情运势怎么样？'), 'ganqing');
    const careerBlock = buildQizhengTopicFocusBlock(data, '今年事业晋升如何？', data.timeLords);
    assert.match(careerBlock, /伏日焦伤/);
    const houseBlock = buildQizhengTopicFocusBlock(data, '买房置业合适吗？', data.timeLords);
    assert.match(houseBlock, /紫炁祥瑞/);
  });

  test('通用/空问题零开销零输出；年度行限与 scope=natal 隔离及防罗计伪对冲', async () => {
    const res = await calculate('qizheng', {
      birth: BIRTH,
      gender: 'female',
      question: '请解释这张盘。',
      flow: { kind: 'year', year: 2026 },
      currentTime: NOW,
    });
    const data = res.data as QizhengData;

    for (const q of [
      '',
      '   ',
      '问题',
      '原问题',
      '追问',
      '请解释这张盘。',
      '请帮我整体看一下命盘',
      '整体运势如何？',
      '2026年整体运势怎么样？',
      '請解釋這張七政四餘命盤，整體運勢如何？',
    ]) {
      assert.equal(resolveQizhengTopicFocus(q), null, `应判为通用问题: ${q}`);
      assert.equal(buildQizhengTopicFocusBlock(data, q, data.timeLords), '', `通用问题应返回空串: ${q}`);
    }
    assert.doesNotMatch(res.prompt.text, /【七政占事专轴/);

    // 无 limits 时仅 3 行且不渲染行限联动
    const noLimitBlock = buildQizhengTopicFocusBlock(data, '今年事业升职怎么样？', null);
    assert.equal(noLimitBlock.split('\n').length, 3);
    assert.doesNotMatch(noLimitBlock, /行限联动/);

    // scope: 'natal' 下不渲染流年行限联动
    const natalScoped = await calculate('qizheng', {
      birth: BIRTH,
      gender: 'female',
      question: '今年事业升职怎么样？',
      flow: { kind: 'year', year: 2026 },
      prompt: { scope: 'natal' },
      currentTime: NOW,
    });
    const natalBlock = extractSection(natalScoped.prompt.text, '【七政占事专轴·事业职场】');
    assert.doesNotMatch(natalBlock, /行限联动/);

    // 年度 flow 下过滤快星与罗睺-计都伪对照（isNodeOppositionPair）
    const mutated = structuredClone(data);
    mutated.aspects.push({
      star1: '罗睺(火余)',
      star2: '计都(土余)',
      type: '对照',
      exactAngle: 180,
      actualAngle: 180,
      orb: 0,
      allowedOrb: 8,
      orbRatio: 0,
      closeness: '紧密',
      precisionClass: '同层现代天文',
    });
    mutated.flowing!.transits.unshift({
      star1: '流曜罗睺(火余)',
      star2: '本命计都(土余)',
      type: '对照',
      exactAngle: 180,
      actualAngle: 180,
      orb: 0,
      allowedOrb: 8,
      orbRatio: 0,
      closeness: '紧密',
      precisionClass: '混合模型',
    });
    const guardBlock = buildQizhengTopicFocusBlock(mutated, '今年事业升职怎么样？', mutated.timeLords);
    assert.doesNotMatch(guardBlock, /流曜罗睺.*对照|流曜(?:太阳|太阴|水星|金星|火星|辰星|太白|荧惑)/);
  });

  test('promptForSavedQizheng 重放一致、outputLanguage=zh-TW 与繁体/日常问句不冲突', async () => {
    const source = {
      birth: BIRTH,
      gender: 'female' as const,
      flow: { kind: 'year' as const, year: 2026 },
    };
    const q1 = '今年事业晋升与工作变动怎么把握？';
    const saved = await calculate('qizheng', { ...source, question: q1, currentTime: NOW });
    const savedCopy = structuredClone(saved.data);

    const rawChart = await qizheng({ ...source, question: q1, currentTime: NOW });
    const directReplay = await promptForSavedQizheng(
      structuredClone(saved.data),
      source,
      q1,
      undefined,
      undefined,
      NOW,
    );
    assert.equal(directReplay.text, rawChart.prompt.text);
    assert.deepEqual(saved.data, savedCopy);

    const replayed = await reprompt({
      method: 'qizheng',
      result: structuredClone(saved),
      question: q1,
      currentTime: NOW,
    });
    assert.equal(replayed.prompt.text, saved.prompt.text);

    // 追问切换至其他占事与通用问句
    const switched = await reprompt({
      method: 'qizheng',
      result: structuredClone(saved),
      question: '最近買房置業與裝修合適嗎？',
      currentTime: NOW,
    });
    assert.match(switched.prompt.text, /【七政占事专轴·田宅置业】/);
    assert.doesNotMatch(switched.prompt.text, /【七政占事专轴·事业职场】/);

    const switchedGeneric = await reprompt({
      method: 'qizheng',
      result: structuredClone(saved),
      question: '整体运势如何？',
      currentTime: NOW,
    });
    assert.doesNotMatch(switchedGeneric.prompt.text, /【七政占事专轴/);

    // zh-TW 问句与输出语言均正常无冲突
    const twCases: ReadonlyArray<readonly [string, QizhengTopicKey]> = [
      ['最近財運投資怎麼樣？', 'caifu'],
      ['幫我看事業升遷與換工作', 'shiye'],
      ['我和伴侶感情婚姻怎麼樣？', 'ganqing'],
      ['今年考試升學能上岸嗎？', 'academic'],
      ['買房置業裝修風水怎麼看？', 'house'],
      ['最近身體健康失眠注意什麼？', 'guaishen'],
      ['下週出差遠行出國平安嗎？', 'travel'],
      ['錢包遺失找得回來嗎？', 'lost'],
      ['打官司訴訟維權能贏嗎？', 'litigation'],
      ['父母長輩與子女關係如何？', 'family'],
      ['人際貴人與防小人怎麼看？', 'social'],
      ['二選一該怎麼做決定？', 'decision'],
    ];
    for (const [twQ, expected] of twCases) {
      assert.equal(resolveQizhengTopicFocus(twQ), expected, `繁体问句识别偏差: ${twQ}`);
    }

    const twRes = await calculate('qizheng', {
      ...source,
      question: '最近財運投資怎麼樣？',
      outputLanguage: 'zh-TW',
      currentTime: NOW,
    });
    assert.match(twRes.prompt.text, /繁體中文/);
    assert.match(twRes.prompt.text, /【七政占事专轴·财富田宅】/);

    // 日常口语问句不冲突
    const colloquialCases: ReadonlyArray<readonly [string, QizhengTopicKey]> = [
      ['老被同事穿小鞋，贵人在哪？', 'social'],
      ['跟前司扯皮仲裁能赢吗？', 'litigation'],
      ['手头紧能不能攒下钱？', 'caifu'],
      ['一直单身啥时候脱单谈恋爱？', 'ganqing'],
      ['过几天自驾出门旅游顺利吗？', 'travel'],
      ['钥匙找不到了还能找回吗？', 'lost'],
      ['老失眠没精神怎么调理？', 'guaishen'],
      ['留在这还是回去，纠结怎么选？', 'decision'],
    ];
    for (const [colQ, expected] of colloquialCases) {
      assert.equal(resolveQizhengTopicFocus(colQ), expected, `日常问句识别偏差: ${colQ}`);
    }
  });
});

describe("qizheng ephemeris and prompt settings", () => {
  const root = fileURLToPath(new URL('../..', import.meta.url));

  test('七政 1900–2100 静态周期分片与实时计算逐字段一致，并由按需加载器复用缓存', async () => {
    assert.equal(qizhengPeriodSpecs.length, 8);
    const { version, files } = qizhengPeriodAssets(root);
    assert.equal(version, qizhengPeriodDataVersion);
    assert.equal(qizhengPeriodShardName(1899), null);
    assert.equal(qizhengPeriodShardName(1900), 'shard-1900-1924');
    assert.equal(qizhengPeriodShardName(2026), 'shard-2025-2049');
    assert.equal(qizhengPeriodShardName(2100), 'shard-2075-2100');
    assert.equal(qizhengPeriodShardName(2101), null);

    const loadedShards = new Map<string, QizhengPeriodShard>();
    const getShard = async (name: string) => {
      if (!loadedShards.has(name)) {
        const parsed = await parseQizhengPeriodShard(
          new Response(files[`${name}.json`], { headers: { 'content-type': 'application/json' } }),
        );
        loadedShards.set(name, parsed);
      }
      return loadedShards.get(name)!;
    };

    const natalStars = [
      { name: '太阳', longitude: 54.25 },
      { name: '太阴', longitude: 142.8 },
      { name: '岁星(木)', longitude: 88.1 },
      { name: '镇星(土)', longitude: 292.4 },
    ];
    const palaces = Array.from({ length: 12 }, (_, idx) => ({
      palace: `宫${idx}`,
      signIndex: idx,
      signBranch: [...'戌酉申未午巳辰卯寅丑子亥'][idx]!,
    }));
    const sampleBirth = { year: 1990, month: 5, day: 15, hour: 10, minute: 30, timezone: 8, latitude: 39.9, longitude: 116.4 };

    for (const year of [1900, 1990, 2026, 2100]) {
      const flow = { kind: 'year' as const, year };
      const win = resolveFlowWindow(flow, sampleBirth, resolveFlowTime(flow, sampleBirth));
      const shard = await getShard(qizhengPeriodShardName(year)!);
      for (const nodeModel of ['true', 'mean'] as const) {
        const precomputed = unpackPrecomputedYearlyWindow(shard, year, nodeModel, win.startUtcMs, win.endUtcMs);
        assert.ok(precomputed, `${year} ${nodeModel} 应存在预计算窗口`);
        const fromShard = scanPeriodEvents({
          startUtcMs: win.startUtcMs,
          endUtcMs: win.endUtcMs,
          mode: 'yearly',
          timezone: 8,
          nodeModel,
          natalStars,
          palaces,
          precomputedWindow: precomputed,
        });
        const realtime = scanPeriodEvents({
          startUtcMs: win.startUtcMs,
          endUtcMs: win.endUtcMs,
          mode: 'yearly',
          timezone: 8,
          nodeModel,
          natalStars,
          palaces,
        });
        assert.deepEqual(fromShard, realtime, `${year} ${nodeModel} 分片输出与实时扫描一致`);
      }
    }

    let shardReads = 0;
    const cachedRes = await calculate(
      'qizheng',
      {
        question: '七政流年周期测试',
        birth: sampleBirth,
        gender: 'male',
        flow: { kind: 'year', year: 2026 },
        periodEvents: true,
      },
      {
        async qizhengPeriodData(name) {
          shardReads += 1;
          return getShard(name);
        },
      },
    );
    assert.equal(shardReads, 1);
    assert.ok((cachedRes.data as { flowing?: { period?: { events: unknown[] } } }).flowing?.period?.events.length);
  });

  test('全局流派分歧接入设置并提供默认值与按需分叉（八字/紫微/六壬/金口诀/玄空/择日/合参）', async () => {
    // 1. 八字外格优先不再抛出未知特殊格局，且与 standard 形成实际分叉
    const baziBirth = {
      year: 1990,
      month: 1,
      day: 3,
      clock: { kind: 'exact' as const, hour: 12, minute: 0, second: 0 },
      timezone: 8,
    };
    const bzStd = await calculate('bazi', { question: '看格局', birth: baziBirth, gender: 'male', rules: { patternMode: 'standard' } });
    const bzSf = await calculate('bazi', { question: '看格局', birth: baziBirth, gender: 'male', rules: { patternMode: 'special-first' } });
    assert.equal((bzStd.data as { chart: { patternOverview: { pattern: string } } }).chart.patternOverview.pattern, '正财格');
    const bzSfOverview = (bzSf.data as { chart: { patternOverview: { pattern: string; externalCompanions?: Array<{ name: string }> } } }).chart.patternOverview;
    assert.equal(bzSfOverview.pattern, '正财格');
    assert.ok(bzSfOverview.externalCompanions?.some((item) => item.name === '日德格'));
    const jinShenBirth = {
      year: 2020,
      month: 5,
      day: 6,
      clock: { kind: 'exact' as const, hour: 2, minute: 0, second: 0 },
      timezone: 8,
    };
    const jsStd = await calculate('bazi', { question: '看金神格', birth: jinShenBirth, gender: 'male', rules: { patternMode: 'standard' } });
    const jsSf = await calculate('bazi', { question: '看金神格', birth: jinShenBirth, gender: 'male', rules: { patternMode: 'special-first' } });
    assert.equal((jsStd.data as { chart: { patternOverview: { pattern: string } } }).chart.patternOverview.pattern, '伤官格');
    assert.equal((jsSf.data as { chart: { patternOverview: { pattern: string } } }).chart.patternOverview.pattern, '金神格');

    // 2. 大六壬涉害 depth vs meng-zhong-ji（2026-01-04T22:00:00Z 实测分叉）
    const lrDepth = await calculate('liuren', {
      question: '涉害测试',
      divinationTime: '2026-01-04T22:00:00Z',
      liuren: { shehaiMode: 'depth' },
    });
    const lrMzj = await calculate('liuren', {
      question: '涉害测试',
      divinationTime: '2026-01-04T22:00:00Z',
      liuren: { shehaiMode: 'meng-zhong-ji' },
    });
    assert.equal((lrDepth.data as { threeTransmissions: Array<{ branch: string }> }).threeTransmissions[0]!.branch, '亥');
    assert.equal((lrMzj.data as { threeTransmissions: Array<{ branch: string }> }).threeTransmissions[0]!.branch, '丑');

    // 3. 大六壬与金口诀昼夜贵人分界：北京冬晨 07:15 卯时（尚未日出）
    const winterMorningIso = '2026-01-05T23:15:00Z';
    const lrMaoYou = await calculate('liuren', {
      question: '昼夜分界测试',
      divinationTime: winterMorningIso,
      liuren: { dayNightMode: 'mao-you' },
    });
    const lrSun = await calculate('liuren', {
      question: '昼夜分界测试',
      divinationTime: winterMorningIso,
      liuren: { dayNightMode: 'sunrise-sunset', latitude: 39.9042, longitude: 116.4074 },
    });
    assert.equal((lrMaoYou.data as { dayNight: string }).dayNight, '昼占');
    assert.equal((lrSun.data as { dayNight: string }).dayNight, '夜占');

    const jkMaoYou = await calculate('jinkoujue', {
      question: '昼夜分界测试',
      divinationTime: winterMorningIso,
      jinkoujue: { dayNightMode: 'mao-you' },
    });
    const jkSun = await calculate('jinkoujue', {
      question: '昼夜分界测试',
      divinationTime: winterMorningIso,
      jinkoujue: { dayNightMode: 'sunrise-sunset', latitude: 39.9042, longitude: 116.4074 },
    });
    assert.equal((jkMaoYou.data as { dayNight: string }).dayNight, '昼占');
    assert.equal((jkSun.data as { dayNight: string }).dayNight, '夜占');

    // 4. 玄空流时换遁（2024-12-21 冬至当日正午）
    const xkSolstice = hourFlyingStar(2024, 12, 21, 12, 'solstice');
    const xkJiazi = hourFlyingStar(2024, 12, 21, 12, 'nearest-jiazi');
    assert.equal(xkSolstice.direction, '顺飞');
    assert.equal(xkJiazi.direction, '逆飞');
    assert.notEqual(xkSolstice.centerStar, xkJiazi.centerStar);

    // 5. 择日标准 vs 严格初筛
    const almBase = {
      question: '择日测试',
      topic: 'opening' as const,
      startDate: '2026-01-01',
      endDate: '2026-01-07',
    };
    const almStd = await calculate('almanac', { ...almBase, screeningMode: 'standard' });
    const almStrict = await calculate('almanac', { ...almBase, screeningMode: 'strict' });
    assert.equal(
      (almStrict.data as { recommendations: { preferredDays: unknown[] } }).recommendations.preferredDays.length <=
      (almStd.data as { recommendations: { preferredDays: unknown[] } }).recommendations.preferredDays.length,
      true,
    );
    assert.ok(
      (almStrict.data as { limitations: string[] }).limitations.some((l) => l.includes('严格模式')),
    );

    // 6. 合参缺出生地坐标默认跳过 vs 按默认参考地估算
    const noLocBirth = {
      year: 1990,
      month: 5,
      day: 15,
      clock: { kind: 'exact' as const, hour: 12, minute: 0, second: 0 },
      timezone: 8,
    };
    const hecanSkip = await calculateFullHecan({
      question: '合参缺坐标',
      birth: noLocBirth,
      gender: 'male',
      systems: ['bazi', 'astrolabe', 'qizheng', 'vedic'],
    });
    assert.deepEqual(hecanSkip.result.data.computedSystems, ['bazi']);
    assert.deepEqual(hecanSkip.omitted.map((x) => x.id), ['astrolabe', 'qizheng', 'vedic']);

    const hecanFallback = await calculateFullHecan({
      question: '合参估算坐标',
      birth: noLocBirth,
      gender: 'male',
      systems: ['bazi', 'astrolabe'],
      missingLocationPolicy: 'default-beijing',
    });
    assert.deepEqual(hecanFallback.result.data.computedSystems, ['bazi', 'astrolabe']);

    const caseNoLoc = createDefaultPersonalCase({
      year: '1990',
      month: '5',
      day: '15',
      timeIndex: 6,
      birthPlace: '',
      longitude: undefined,
      latitude: undefined,
    });
    assert.equal(getHecanSystemAvailability(caseNoLoc, 'astrolabe').available, false);
    assert.equal(
      getHecanSystemAvailability(caseNoLoc, 'astrolabe', { missingLocationPolicy: 'default-beijing' }).available,
      true,
    );
    assert.notEqual(
      buildHecanSystemCacheKey({ person: caseNoLoc, systemId: 'astrolabe', missingLocationPolicy: 'skip-coord-systems' }),
      buildHecanSystemCacheKey({ person: caseNoLoc, systemId: 'astrolabe', missingLocationPolicy: 'default-beijing' }),
    );

    // 7. web-settings 归一化、紫微占验派、以及新增规则注入
    const normalized = normalizeGlobalRules({
      ziwei: { mutagenSchool: 'zhanyan' },
      liuren: { dayNightMode: 'sunrise-sunset', shehaiMode: 'meng-zhong-ji' },
      jinkoujue: { dayNightMode: 'sunrise-sunset' },
      xuankong: { hourDunMode: 'nearest-jiazi' },
      almanac: { screeningMode: 'strict' },
      hecan: { missingLocationPolicy: 'default-beijing' },
    });
    assert.equal(normalized.ziwei.mutagenSchool, 'zhanyan');
    assert.equal(normalized.liuren.dayNightMode, 'sunrise-sunset');
    assert.equal(normalized.liuren.shehaiMode, 'meng-zhong-ji');
    assert.equal(normalized.xuankong.hourDunMode, 'nearest-jiazi');
    assert.equal(normalized.almanac.screeningMode, 'strict');
    assert.equal(normalized.hecan.missingLocationPolicy, 'default-beijing');
    assert.equal(DEFAULT_GLOBAL_RULES.hecan.missingLocationPolicy, 'skip-coord-systems');

    const injectedLiuren = applyGlobalRulesToPayload('liuren', { question: '占事' }, false, normalized) as {
      liuren: { dayNightMode?: string; shehaiMode?: string; latitude?: number; longitude?: number };
    };
    assert.equal(injectedLiuren.liuren.dayNightMode, 'sunrise-sunset');
    assert.equal(injectedLiuren.liuren.shehaiMode, 'meng-zhong-ji');
    assert.equal(injectedLiuren.liuren.latitude, normalized.time.defaultPlaceLatitude);

    const injectedXk = applyGlobalRulesToPayload(
      'xuankong',
      { question: '风水', construction: { year: 2024 }, orientation: { kind: 'mountain', sitMountain: '子' } },
      false,
      normalized,
    ) as { hourDunMode?: string };
    assert.equal(injectedXk.hourDunMode, 'nearest-jiazi');

    const injectedAlm = applyGlobalRulesToPayload('almanac', almBase, false, normalized) as { screeningMode?: string };
    assert.equal(injectedAlm.screeningMode, 'strict');
  });

  test("八字时辰与未知时辰输出区间参考大运，React 盘面显示候选", async (t) => {
    const unknownBazi = await calculate('bazi', {
      question: '未知时辰降级',
      birth: { year: 1990, month: 5, day: 15, clock: { kind: 'unknown' }, timezone: 8 },
      gender: 'male',
    });
    const unknownData = unknownBazi.data as {
      unknown: {
        approximateFortune?: { direction: string; minStartAge: { years: number }; maxStartAge: { years: number }; cycles: Array<{ ganZhi: string }> };
        segments: unknown[];
      };
    };
    assert.ok(unknownData.unknown.approximateFortune);
    assert.equal(unknownData.unknown.approximateFortune!.cycles.length, 12);
    assert.match(unknownBazi.prompt.text, /【参考大运（区间估算，非精确起运）】/);

    // 跨立春交换月干支时不得伪造单一参考大运
    const lichunUnknown = await calculate('bazi', {
      question: '立春跨界',
      birth: { year: 2024, month: 2, day: 4, clock: { kind: 'unknown' }, timezone: 8 },
      gender: 'male',
    });
    assert.equal(
      (lichunUnknown.data as { unknown: { approximateFortune?: unknown } }).unknown.approximateFortune,
      undefined,
    );

    // 指定单时辰
    const shichenBazi = await calculate('bazi', {
      question: '指定午时',
      birth: { year: 1990, month: 5, day: 15, clock: { kind: 'shichen', index: 6 }, timezone: 8 },
      gender: 'female',
    });
    assert.ok((shichenBazi.data as { unknown: { approximateFortune?: unknown } }).unknown.approximateFortune);

    const shichenZiwei = await calculate('ziwei', {
      question: '紫微未知时辰',
      birth: { year: 1990, month: 5, day: 15, clock: { kind: 'unknown' }, timezone: 8 },
      gender: 'male',
    });
    loadBrowserStyles(t);
    const { BaziBoard } = await import('../../src/app/components/boards/natal-east/BaziBoard');
    const { ZiweiBoard } = await import('../../src/app/components/boards/natal-east/ZiweiBoard');
    const natal = await renderBoard(BaziBoard, { method: 'bazi', data: unknownBazi.data, result: unknownBazi });
    assert.match(natal, /八字三柱盘/);
    assert.match(natal, /区间估算起运/);
    const shichen = await renderBoard(BaziBoard, { method: 'bazi', data: shichenBazi.data, result: shichenBazi });
    assert.match(shichen, /指定时辰/);
    const ziwei = await renderBoard(ZiweiBoard, { method: 'ziwei', data: shichenZiwei.data, result: shichenZiwei });
    assert.ok((ziwei.match(/role="tab"/g)?.length ?? 0) >= 2);
  });

  test('nobleman-day-night 对海外经度按当地经度时区切分日窗而非写死东八区', async () => {
    const { createNoblemanSunlight } = await import('../../src/systems/nobleman-day-night');
    const readNy = createNoblemanSunlight({ dayNightMode: 'sunrise-sunset', latitude: 40.7128, longitude: -74.006 });
    const nyResult = readNy(Date.parse('2026-06-15T16:00:00Z'));
    assert.equal(nyResult.window.startUtcMs, Date.parse('2026-06-15T05:00:00Z'));
    assert.equal(nyResult.daylight, true);
    const readDefault = createNoblemanSunlight({ dayNightMode: 'sunrise-sunset' });
    const bjResult = readDefault(Date.parse('2026-06-15T04:00:00Z'));
    assert.equal(bjResult.window.startUtcMs, Date.parse('2026-06-14T16:00:00Z'));
    assert.equal(bjResult.daylight, true);
  });

  test('Layer 5 Hardening: 七政 ascendantLongitude 极圈奇点抛出 DomainError', () => {
    // 北纬 66.56° 以上可能出现黄道地平重合，极点 ±90° 必须抛 DomainError
    assert.throws(
      () => ascendantLongitude(Date.UTC(2024, 5, 21, 12, 0, 0), 90, 120),
      (e: unknown) => e instanceof DomainError,
    );
  });

  test('Layer 5 Hardening: 宿曜非东八区时区提示词动态显示对应时区标签', async () => {
    const res = await suyao({
      person1: {
        name: 'Alice',
        year: 1995,
        month: 8,
        day: 15,
        hour: 10,
        minute: 30,
        second: 0,
        timezone: -5,
      },
      question: '看看本命宿曜',
    });
    assert.ok(res.prompt.text.includes('UTC-5口径'));
    assert.ok(!res.prompt.text.includes('UTC+8口径'));
  });

  test('Layer 5 Hardening: 印占历史夏令时未开启校正时提示', async () => {
    const res = await vedic({
      birth: {
        year: 1990,
        month: 7,
        day: 15,
        hour: 10,
        minute: 0,
        second: 0,
        timezone: 8,
        latitude: 39.9,
        longitude: 116.4,
      },
      question: '印占格局如何',
    });
    assert.ok(res.prompt.text.includes('夏令时'));
  });

  test('Layer 5 Round 2: 印占与占星补全词讼出行失物人际等主题焦点宫位映射', async () => {
    const birth = {
      year: 1992,
      month: 4,
      day: 10,
      hour: 10,
      minute: 0,
      second: 0,
      timezone: 8,
      latitude: 39.9,
      longitude: 116.4,
    };
    const vRes = await vedic({ birth, question: '官司诉讼结果如何' });
    assert.ok(vRes.prompt.text.includes('词讼博弈'));
    assert.ok(!vRes.prompt.text.includes('全盘综合'));

    const aRes = await astrolabeIndependent({ birth, question: '官司诉讼结果如何' });
    assert.ok(aRes.prompt.text.includes('6宫') || aRes.prompt.text.includes('第6宫'));
    assert.ok(aRes.prompt.text.includes('12宫') || aRes.prompt.text.includes('第12宫'));
  });
});

describe("qizheng period", () => {
  const birth = { year: 1990, month: 5, day: 15, hour: 14, minute: 30, latitude: 39.9, longitude: 116.4, timezone: 8 };
  const start = Date.UTC(2030, 0, 1), hour = 3_600_000;
  const palaces = [...'戌酉申未午巳辰卯寅丑子亥'].map((signBranch, signIndex) => ({ palace: `宫${signIndex}`, signIndex, signBranch }));
  const track = (f: (hours: number) => number) => (timestamp: number, names: readonly string[]) => names.map((name) => ({ name, longitude: name === '太阳' ? f((timestamp - start) / hour) : 200 }));
  const scan = (duration: number, f: (hours: number) => number, natalStars: Array<{ name: string; longitude: number }> = [], mode: 'yearly' | 'monthly' | 'daily' = 'daily') => scanPeriodEvents({ startUtcMs: start, endUtcMs: start + duration * hour, timezone: 0, mode, natalStars, palaces, sample: track(f) });

  test('按需采样与完整星位的黄经一致，未知星曜报错', () => {
    for (const year of [1900, 1950, 2024, 2100, 2200]) {
      const timestamp = Date.UTC(year, 5, 15, 12), positions = positionsAt(timestamp), names = positions.map((star) => star.name);
      const samples = sampleLongitudes(timestamp, names);
      assert.equal(samples.length, 11);
      for (const star of positions) assert.ok(Math.abs(star.longitude - samples.find((sample) => sample.name === star.name)!.longitude) < 1e-9, `${year}/${star.name}`);
    }
    assert.throws(() => sampleLongitudes(start, ['不存在']), /未知星曜/);
  });

  test('半开端点、内部采样点和不足一毫秒的周期末事件', () => {
    const natal = [{ name: '本命星', longitude: 330 }];
    for (const direction of [1, -1]) {
      assert.equal(scan(1, (t) => 30 + direction * (t - 1), natal).events.filter((event) => event.movingStar === '太阳').length, 0);
      const middle = scan(2, (t) => 30 + direction * (t - 1), natal).events.filter((event) => event.movingStar === '太阳');
      assert.equal(middle.filter((event) => event.kind === '换宫').length, 1);
      assert.equal(middle.filter((event) => event.kind === '精确吊照').length, 1);
      assert.ok(middle.every((event) => event.utcTimestamp === start + hour));
      const first = scan(1, (t) => 30 + direction * t, natal).events.filter((event) => event.movingStar === '太阳');
      assert.ok(first.some((event) => event.kind === '换宫' && event.utcTimestamp === start));
      assert.ok(first.some((event) => event.kind === '精确吊照' && event.utcTimestamp === start));
    }
    const almostEnd = scan(1, (t) => 29 + (t * hour) / (hour - 0.4));
    const ingress = almostEnd.events.find((event) => event.kind === '换宫' && event.movingStar === '太阳');
    assert.ok(ingress); assert.equal(ingress.utcTimestamp, start + hour - 1000);
  });

  test('毫秒级子区间按精确吊照求根归属，事件仍显示整秒', () => {
    const crossing = start + 750;
    const sample = (timestamp: number, names: readonly string[]) => names.map((name) => ({
      name, longitude: name === '太阴' ? 10 + (timestamp - crossing) / hour : 200,
    }));
    const scanInterval = (from: number, to: number, target: { longitude: number; sample?: typeof sample } = { longitude: 10, sample }) => scanPeriodEvents({
      startUtcMs: start, endUtcMs: start + hour, intervals: [{ startUtcMs: start + from, endUtcMs: start + to }],
      timezone: 0, mode: 'daily', natalStars: [{ name: '太阳', longitude: target.longitude }], palaces, sample: target.sample,
    }).events.filter(({ kind, movingStar, aspectType }) => kind === '精确吊照' && movingStar === '太阴' && aspectType === '同宫');
    assert.deepEqual(scanInterval(500, hour).map(({ utcTimestamp }) => utcTimestamp), [start]);
    assert.deepEqual(scanInterval(0, 750), []);
    assert.deepEqual(scanInterval(750, 1000).map(({ utcTimestamp }) => utcTimestamp), [start]);
    assert.deepEqual(scanInterval(751, 1000), []);
    const [realMoon] = sampleLongitudes(crossing, ['太阴']);
    assert.deepEqual(scanInterval(500, 1000, realMoon).map(({ utcTimestamp }) => utcTimestamp), [start]);
    assert.deepEqual(scanInterval(0, 500, realMoon), []);
  });

  test('停逆附近同段内两次吊照和两次换宫均保留', () => {
    const crossing = scan(12, (t) => 30.1 - 0.01 * (t - 6) ** 2, [{ name: '本命星', longitude: 29.9 }], 'monthly');
    const own = crossing.events.filter((event) => event.movingStar === '太阳');
    assert.equal(own.filter((event) => event.kind === '停逆').length, 1);
    assert.deepEqual(own.filter((event) => event.kind === '换宫').map((event) => event.signBranch), ['酉', '戌']);
    assert.equal(own.filter((event) => event.kind === '精确吊照' && event.aspectType === '同宫').length, 2);
    assert.ok(own.find((event) => event.kind === '停逆')!.utcTimestamp === start + 6 * hour);
  });

  test('停逆落在窗口或采样端点时仅记录一次，周期终点除外', () => {
    for (const mode of ['yearly', 'monthly', 'daily'] as const) for (const direction of [1, -1]) for (const position of [0, 0.5, 8, 12, 24, 48, 72, 96]) {
      const result = scan(96, (t) => (360 + direction * 0.001 * (t - position) ** 2) % 360, [], mode);
      const events = result.events.filter((event) => event.movingStar === '太阳' && event.kind === '停逆');
      assert.equal(events.length, position === 96 ? 0 : 1, `${mode}/${direction}/${position}`);
      if (position !== 96) {
        assert.ok(Math.abs(events[0].utcTimestamp - (start + position * hour)) < 2000);
        assert.equal(events[0].stationDirection, direction === 1 ? '顺行' : '逆行');
      }
    }
  });

  test('罗睺停逆与同一星历的独立六阶速度参考收敛', async () => {
    const namespace = AstronomyEngine as unknown as Record<string, unknown>;
    const astronomy = (Reflect.get(namespace, 'default') ?? AstronomyEngine) as typeof AstronomyEngine;
    const result = await calculate('qizheng', { question: '问题', birth, flow: { kind: 'year', year: 2024 }, periodEvents: true });
    const wrap = (value: number) => ((value + 540) % 360) - 180;
    const node = (timestamp: number, stepSeconds: number) => {
      const time = astronomy.MakeTime(new Date(timestamp)), step = stepSeconds / 86_400, center = astronomy.GeoMoon(time);
      const samples = [-3, -2, -1, 1, 2, 3].map((offset) => astronomy.GeoMoon(time.AddDays(offset * step)));
      const velocity = (axis: 'x' | 'y' | 'z') => (45 * (samples[3][axis] - samples[2][axis]) - 9 * (samples[4][axis] - samples[1][axis]) + samples[5][axis] - samples[0][axis]) / (60 * step);
      const vx = velocity('x'), vy = velocity('y'), vz = velocity('z');
      const momentum = new astronomy.Vector(center.y * vz - center.z * vy, center.z * vx - center.x * vz, center.x * vy - center.y * vx, time);
      const vector = astronomy.RotateVector(astronomy.Rotation_EQJ_ECT(time), momentum);
      return ((Math.atan2(vector.x, -vector.y) * 180 / Math.PI + 360) % 360);
    };
    const speed = (timestamp: number, step: number) => wrap(node(timestamp + 60_000, step) - node(timestamp - 60_000, step));
    for (const [left, right, direction] of [[Date.UTC(2024, 3, 5, 12), Date.UTC(2024, 3, 5, 20), '顺行'], [Date.UTC(2024, 8, 11, 2), Date.UTC(2024, 8, 11, 9), '逆行'], [Date.UTC(2024, 9, 10, 12), Date.UTC(2024, 9, 10, 23), '顺行']] as const) {
      const matches = result.data.flowing.period.events.filter((event: any) => event.kind === '停逆' && event.movingStar === '罗睺(火余)' && event.utcTimestamp > left && event.utcTimestamp < right);
      assert.equal(matches.length, 1); assert.equal(matches[0].stationDirection, direction);
      for (const step of [3600, 7200, 14400]) {
        let a = left, b = right, first = speed(a, step);
        for (let i = 0; i < 32; i++) { const mid = (a + b) / 2, value = speed(mid, step); if (Math.sign(value) === Math.sign(first)) { a = mid; first = value; } else b = mid; }
        assert.ok(Math.abs(matches[0].utcTimestamp - (a + b) / 2) < 10_000);
      }
    }
  });

  test('周期区间、夏令时、提示词明细及原盘重算', async () => {
    const person = { ...birth, year: 1990, month: 1, day: 15, timezone: -5, timeZoneId: 'America/New_York', latitude: 40.7, longitude: -74 };
    for (const [date, hours] of [[10, 23], [11, 24]] as const) {
      const result = await calculate('qizheng', { question: '问题', birth: person, flow: { kind: 'day', year: 2024, month: 3, day: date }, periodEvents: true });
      assert.equal(result.data.flowing.period.endUtcMs - result.data.flowing.period.startUtcMs, hours * hour);
      assert.ok(result.data.flowing.period.events.every((item: any) => item.utcTimestamp >= result.data.flowing.period.startUtcMs && item.utcTimestamp < result.data.flowing.period.endUtcMs));
    }
    const fall = await calculate('qizheng', { question: '问题', birth: person, flow: { kind: 'day', year: 2024, month: 11, day: 3 }, periodEvents: true });
    assert.equal(fall.data.flowing.period.endUtcMs - fall.data.flowing.period.startUtcMs, 25 * hour);
    const march = await calculate('qizheng', { question: '问题', birth: person, flow: { kind: 'month', year: 2024, month: 3 }, periodEvents: true });
    assert.deepEqual([...new Set<number>(march.data.flowing.period.events.map((event: any) => event.timezone))].sort((a, b) => a - b), [-5, -4]);
    const apia = { ...birth, latitude: -13.8, longitude: -171.75, timezone: undefined, timeZoneId: 'Pacific/Apia' };
    const skipped = await calculate('qizheng', { question: '问题', birth: apia, flow: { kind: 'day', year: 2011, month: 12, day: 29 }, periodEvents: true });
    assert.equal(skipped.data.flowing.period.endUtcMs - skipped.data.flowing.period.startUtcMs, 24 * hour);
    const input = { question: '问题', birth, flow: { kind: 'year', year: 2026 }, periodEvents: true };
    const result = await calculate('qizheng', input), saved = JSON.parse(JSON.stringify(result));
    assert.ok(result.data.flowing.period.events.length > 20);
    assert.match(result.prompt.text, /其余\d+项见结构化结果/);
    const full = await reprompt({ method: 'qizheng', result: saved, question: '全部', prompt: { eventDetail: 'full' } });
    const last = result.data.flowing.period.events.at(-1);
    const [date, clock] = last.localDateTime.split('T');
    const [year, month, day] = date.split('-').map(Number);
    const details = last.text.split(/^\S+ UTC\S+ /)[1];
    assert.match(full.prompt.text, /协调世界时/);
    assert.ok(full.prompt.text.includes(`${year}年${month}月${day}日 ${clock} 时区偏移`));
    assert.ok(full.prompt.text.includes(details));
    const altered = structuredClone(saved); altered.data.flowing.period.events[0].movingStar = '伪造';
    await assert.rejects(() => reprompt({ method: 'qizheng', result: altered, question: '问题' }), /不一致/);
    await assert.rejects(() => calculate('qizheng', { question: '问题', birth, periodEvents: true }));
    await assert.rejects(() => calculate('qizheng', { question: '问题', birth, flow: { kind: 'year', year: 2026 }, prompt: { eventDetail: 'full' } }), /启用周期扫描/);
  });

  test('年度静态窗口按版本、交点模型与区间复用已解码数据', async () => {
    const shard: QizhengPeriodShard = JSON.parse(await readFile(new URL('../../src/systems/qizheng/period-data/shard-2025-2049.json', import.meta.url), 'utf8'));
    const year = 2026, packed = shard.years[year];
    const unpack = (model: 'true' | 'mean', version = qizhengPeriodDataVersion) => unpackPrecomputedYearlyWindow(shard, year, model, packed.start, packed.end, version);
    const first = unpack('true');
    assert.strictEqual(unpack('true'), first);
    assert.ok(Object.isFrozen(first) && Object.isFrozen(first.segments[0]));
    assert.notStrictEqual(unpack('mean'), first);
    const otherVersion = unpack('true', 'test-version');
    assert.notStrictEqual(otherVersion, first);
    assert.deepEqual(otherVersion, first);
    assert.throws(() => unpackPrecomputedYearlyWindow(shard, year, 'true', packed.start + 1, packed.end, qizhengPeriodDataVersion), /窗口不匹配/);
    const options = { birth, flow: { kind: 'year' as const, year }, periodEvents: true, question: '查看周期' };
    const context = { qizhengPeriodData: async () => shard };
    const [a, b] = await Promise.all([calculate('qizheng', options, context), calculate('qizheng', options, context)]);
    assert.deepEqual(a.data.flowing.period, b.data.flowing.period);
  });

  // 四正时刻用于定位测试窗口，实际边界以当前七政同源模型求根结果为准。
  const events = [
    ['朔', '2024-04-08T18:21:00Z'], ['上弦', '2024-04-15T19:13:00Z'],
    ['望', '2024-04-23T23:49:00Z'], ['下弦', '2024-05-01T11:27:00Z'],
  ] as const;
  function eventAt(time: string) { return qizhengMoonPhase(Date.parse(time) - 60_000).next.utcTimestamp; }

  test('四正前后各秒与独立计算一致，当前事件只出现在交界秒', () => {
    const cached = createQizhengMoonPhaseCalculator();
    for (const [name, time] of events) {
      const event = eventAt(time);
      for (const delta of [-2000, -1000, 0, 1000, 2000]) {
        const actual = cached(event + delta), expected = qizhengMoonPhase(event + delta);
        assert.ok(sameJsonValue(actual, expected, 1e-9), `${name}/${delta}`);
        assert.equal(actual.current?.name ?? null, delta === 0 ? name : null);
        assert.ok(actual.previous.utcTimestamp < event + delta); assert.ok(actual.next.utcTimestamp > event + delta);
      }
    }
  });

  test('大范围向前、向后跳转会重新定位事件，结果不共享可变引用', () => {
    const cached = createQizhengMoonPhaseCalculator();
    for (const time of ['1900-01-01T00:00:00Z', '2024-04-08T18:21:00Z', '2100-12-31T00:00:00Z', '1969-09-30T12:00:00Z', '2024-04-08T18:21:00Z']) {
      const timestamp = Date.parse(time);
      assert.ok(sameJsonValue(cached(timestamp), qizhengMoonPhase(timestamp), 1e-9), time);
    }
    const timestamp = eventAt(events[0][1]), first = cached(timestamp), expected = qizhengMoonPhase(timestamp);
    assert.ok(first.current); assert.notStrictEqual(first.previous, first.next);
    first.previous.name = '伪造' as typeof first.previous.name;
    first.current!.residualDegrees = 999;
    first.next.utcTimestamp = 0;
    assert.ok(sameJsonValue(cached(timestamp), expected, 1e-9));
    assert.throws(() => cached(Number.NaN), /有效出生时刻/);
  });

  test('出生范围跨越四正时，交界秒单独保留并与单盘对应', async () => {
    for (const [name, time] of events) {
      const event = eventAt(time), start = event - 2000;
      const clock = (timestamp: number) => {
        const local = new Date(timestamp + 8 * 3_600_000);
        return { year: local.getUTCFullYear(), month: local.getUTCMonth() + 1, day: local.getUTCDate(), hour: local.getUTCHours(), minute: local.getUTCMinutes(), second: local.getUTCSeconds() };
      };
      const iso = (timestamp: number) => `${new Date(timestamp + 8 * 3_600_000).toISOString().slice(0, 19)}+08:00`;
      const birth = { ...clock(start), latitude: 39.9, longitude: 116.4, timezone: 8 };
      const range = await calculate('qizheng-range', { question: '问题', birth, range: { start: iso(start), end: iso(start + 5000) } });
      assert.deepEqual(range.data.branches.map((branch) => [branch.startIndex, branch.endIndex]), [[0, 2], [2, 3], [3, 5]], name);
      assert.equal(range.data.branches[1].first.moonPhase.current?.name, name);
      for (const branch of range.data.branches) for (const [chart, index] of [[branch.first, branch.startIndex], [branch.last, branch.endIndex - 1]] as const) {
        const single = await calculate('qizheng', { question: '问题', birth: { ...birth, ...clock(start + index * 1000) } });
        assert.ok(sameJsonValue(chart.moonPhase, single.data.moonPhase, 1e-9), `${name}/${index}`);
      }
    }
  });

  describe('qizheng period cache', () => {
    const birth = { year: 2024, month: 2, day: 19, hour: 11, minute: 25, second: 0, latitude: 39.9, longitude: 116.4, timezone: 8 } as const;

    test('缓存按精确时间和星曜补齐，不合并相邻时间与不同星曜', () => {
      const calls: Array<[number, readonly string[]]> = [];
      const cached = createPeriodSampleCache((timestamp, names) => {
        calls.push([timestamp, [...names]]);
        return names.map((name) => ({ name, longitude: timestamp + (name === '甲' ? 1 : 2) }));
      });
      assert.equal(cached(1000, ['甲']).get('甲'), 1001);
      assert.equal(cached(1000, ['甲', '乙']).get('乙'), 1002);
      assert.equal(cached(1000, ['甲']).get('甲'), 1001);
      assert.equal(cached(1000.5, ['甲']).get('甲'), 1001.5);
      assert.deepEqual(calls, [[1000, ['甲']], [1000, ['乙']], [1000.5, ['甲']]]);
      assert.throws(() => createPeriodSampleCache(() => [])(1000, ['缺失']), /缺少缺失的有效黄经/);
    });

    test('年、月、日扫描复用星位但分别重算不同本命盘的事件', async () => {
      const first = await calculateQizhengData({ birth });
      const second = await calculateQizhengData({ birth: { ...birth, second: 3 } });
      for (const flow of [{ kind: 'year', year: 2026 }, { kind: 'month', year: 2026, month: 6 }, { kind: 'day', year: 2026, month: 6, day: 15 }] as const) {
        const time = resolveFlowTime(flow, birth), window = resolveFlowWindow(flow, birth, time);
        const input = { ...window, timezone: 8, natalStars: first.stars, palaces: first.twelvePalaces };
        const other = { ...input, natalStars: second.stars, palaces: second.twelvePalaces };
        let calls = 0;
        const cache = createPeriodSampleCache((timestamp, names) => { calls++; return sampleLongitudes(timestamp, names); });
        const a = scanPeriodEvents(input, cache), callsAfterFirst = calls;
        const referenceA = scanPeriodEvents(input);
        assert.ok(sameJsonValue(a, referenceA, 1e-9), flow.kind);
        assert.ok(callsAfterFirst > 0);
        const b = scanPeriodEvents(other, cache), callsForSecond = calls - callsAfterFirst;
        const referenceB = scanPeriodEvents(other);
        assert.ok(sameJsonValue(b, referenceB, 1e-9), flow.kind);
        assert.ok(callsForSecond < callsAfterFirst, `${flow.kind}: ${callsForSecond} >= ${callsAfterFirst}`);
        assert.notDeepEqual(a.events, b.events, `${flow.kind} 不同出生秒应各自重算事件`);
        const before = structuredClone(b);
        if (a.events.length) a.events[0].text = '伪造';
        assert.deepEqual(b, before);
      }
    });

    test('显式注入的测试轨迹不会读取共享的真实星位缓存', () => {
      const start = Date.UTC(2030, 0, 1), hour = 3_600_000;
      const palaces = [...'戌酉申未午巳辰卯寅丑子亥'].map((signBranch, signIndex) => ({ palace: `宫${signIndex}`, signIndex, signBranch }));
      let syntheticCalls = 0;
      const sample = (timestamp: number, names: readonly string[]) => { syntheticCalls++; return names.map((name) => ({ name, longitude: name === '太阳' ? 29 + (timestamp - start) / hour : 200 })); };
      const unused = createPeriodSampleCache(() => { throw new Error('不得调用共享采样'); });
      const result = scanPeriodEvents({ startUtcMs: start, endUtcMs: start + 2 * hour, timezone: 0, mode: 'daily', natalStars: [], palaces, sample }, unused);
      assert.ok(syntheticCalls > 0);
      assert.ok(result.events.some((event) => event.kind === '换宫' && event.movingStar === '太阳' && event.utcTimestamp === start + hour));
    });
  });

  const cases = [
    { name: '日出', start: '2024-02-18T23:03:08Z', latitude: 39.9, longitude: 116.4, timezone: 8, seconds: 4 },
    { name: '午夜', start: '2024-02-19T15:59:58Z', latitude: 39.9, longitude: 116.4, timezone: 8, seconds: 5 },
    { name: '夏令时回拨', start: '2024-11-03T05:59:59Z', latitude: 40.7, longitude: -74, timezone: -4, timeZoneId: 'America/New_York', seconds: 4 },
    { name: '重历日', start: '1969-09-30T12:59:59Z', latitude: 8.7167, longitude: 167.7333, timezone: 11, timeZoneId: 'Pacific/Kwajalein', seconds: 4 },
    { name: '极昼', start: '2024-06-21T11:00:00Z', latitude: 80, longitude: 15, timezone: 1, seconds: 3 },
  ] as const;

  function sample(item: typeof cases[number], timestamp: number) {
    const timezone = 'timeZoneId' in item ? createTimezoneOffsetReader(item.timeZoneId)(timestamp) : item.timezone;
    const civil = getCivilDateTimeAtFixedOffset(new Date(timestamp), timezone);
    return { timestamp, year: civil.year, month: civil.month, day: civil.day, latitude: item.latitude, longitude: item.longitude, timezone,
      ...('timeZoneId' in item ? { timeZoneId: item.timeZoneId } : {}) };
  }

  test('按日期复用交点与每秒独立计算一致，覆盖日出、午夜、夏令时、重历日和极昼', () => {
    const cached = createSolarIlluminationCalculator();
    for (const item of cases) for (let second = 0; second < item.seconds; second++) {
      const input = sample(item, Date.parse(item.start) + second * 1000);
      assert.deepEqual(cached(input), solarIllumination(input), `${item.name}/${second}`);
    }
  });

  test('缓存返回的交点和民用日不共享可变引用，非法时刻仍被拒绝', () => {
    const cached = createSolarIlluminationCalculator();
    const input = sample(cases[0], Date.parse(cases[0].start));
    const first = cached(input), expected = solarIllumination(input), second = cached(input);
    assert.notStrictEqual(first.window, second.window);
    assert.notStrictEqual(first.sunriseSunset.crossings, second.sunriseSunset.crossings);
    first.window.startUtcMs = 0;
    first.sunriseSunset.crossings[0].localDateTime = '伪造';
    assert.deepEqual(second, expected); assert.deepEqual(cached(input), expected);
    assert.throws(() => cached({ ...input, timestamp: input.timestamp + 2 * 86_400_000 }), /不在指定当地民用日内/);
    assert.throws(() => cached({ ...input, latitude: 91 }), /有效时刻及经纬度/);
  });

  test('范围分支首末秒与独立单盘一致，且不同秒不共享交点引用', async () => {
    const birth = { year: 2024, month: 2, day: 19, hour: 11, minute: 24, second: 49, latitude: 39.9, longitude: 116.4, timezone: 8 };
    const input = { question: '问题', birth, range: { start: '2024-02-19T11:24:49+08:00', end: '2024-02-19T11:24:54+08:00' } };
    const range = await calculate('qizheng-range', input);
    assert.equal(range.data.range.complete, true);
    for (const branch of range.data.branches) for (const [chart, index] of [[branch.first, branch.startIndex], [branch.last, branch.endIndex - 1]] as const) {
      const direct = await calculate('qizheng', { question: input.question, birth: { ...birth, second: birth.second + index } });
      assert.ok(sameJsonValue(chart, direct.data, 1e-9), `第 ${index} 秒`);
    }
    const branch = range.data.branches.find((item) => item.endIndex - item.startIndex > 1)!;
    assert.ok(branch); assert.notStrictEqual(branch.first.illumination.sunriseSunset.crossings, branch.last.illumination.sunriseSunset.crossings);
    const last = structuredClone(branch.last.illumination);
    branch.first.illumination.sunriseSunset.crossings[0].localDateTime = '伪造';
    assert.deepEqual(branch.last.illumination, last);
  });

  describe('qizheng flow', () => {
    const birth = { year: 1990, month: 5, day: 15, hour: 14, minute: 30, latitude: 39.9, longitude: 116.4, timezone: 8 };

    test('IANA 夏令时按流曜目标而非出生偏移计算，重复时刻需明确选择', async () => {
      const person = { ...birth, year: 1990, month: 1, day: 15, timezone: -5, timeZoneId: 'America/New_York', latitude: 40.7, longitude: -74 };
      const summer = await calculate('qizheng', { question: '问题', birth: person, flow: { kind: 'month', year: 2026, month: 7 } });
      assert.equal(summer.data.basis.timezone, -5); assert.equal(summer.data.flowing.time.timezone, -4);
      assert.equal(summer.data.flowing.time.utcDateTime, '2026-07-15T16:00:00.000Z');
      assert.equal(summer.data.flowing.time.localDateTime, '2026-07-15T12:00:00');
      const ambiguous = { kind: 'day', year: 2024, month: 11, day: 3, clock: { hour: 1, minute: 30 } };
      await assert.rejects(() => calculate('qizheng', { question: '问题', birth: person, flow: ambiguous }), /歧义/);
      const first = await calculate('qizheng', { question: '问题', birth: person, flow: { ...ambiguous, timezone: -4 } });
      const second = await calculate('qizheng', { question: '问题', birth: person, flow: { ...ambiguous, timezone: -5 } });
      assert.equal(second.data.flowing.time.timestamp - first.data.flowing.time.timestamp, 3_600_000);
      await assert.rejects(() => calculate('qizheng', { question: '问题', birth: person, flow: { kind: 'day', year: 2024, month: 3, day: 10, clock: { hour: 2, minute: 30 } } }), /不存在/);
    });

    test('选定瞬时、本命和指定范围校验与原结果追问', async () => {
      const input = { question: '问题', birth, flow: { kind: 'instant', at: '2026-06-15T04:00:00Z' }, prompt: { scope: 'daily' } };
      const result = await calculate('qizheng', input);
      assert.equal(result.data.flowing.time.localDateTime, '2026-06-15T12:00:00');
      assert.ok(result.data.timeLords);
      assert.equal(result.data.timeLords.majorLimitStatus, '按实测命度起洞微大限');
      assert.equal(result.data.timeLords.gender, undefined);
      assert.match(result.prompt.text, /实测洞微大限/);
      const saved = JSON.parse(JSON.stringify(result));
      const natal = await reprompt({ method: 'qizheng', result: saved, question: '看本命', prompt: { scope: 'natal' } });
      assert.doesNotMatch(natal.prompt.text, /【流曜取样】/);
      assert.match((await reprompt({ method: 'qizheng', result: saved, question: '继续' })).prompt.text, /【流曜取样】/);
      await assert.rejects(() => reprompt({ method: 'qizheng', result: saved, question: '问题', prompt: { scope: 'yearly' } }), /范围/);
      const altered = structuredClone(saved); altered.data.flowing.stars[0].longitude += 1;
      await assert.rejects(() => reprompt({ method: 'qizheng', result: altered, question: '问题' }), /不一致/);
      await assert.rejects(() => calculate('qizheng', { question: '问题', birth, gender: 'male' }), /须同时提供 flow/);
      await assert.rejects(() => calculate('qizheng', { question: '问题', birth, gender: 'male', flow: { kind: 'year', year: 1989 } }), /不得早于/);
      await assert.rejects(() => calculate('qizheng', { question: '问题', birth, flow: { kind: 'day', year: 2026, month: 2, day: 30 } }));
      await assert.rejects(() => calculate('qizheng', { question: '问题', birth, flow: { kind: 'instant', at: '2026-06-15T04:00:00.123Z' } }));
    });

    test('Worker HTTP 与 MCP 返回流曜和行限，重算拒绝篡改', async () => {
      const env = { ASSETS: { fetch: async () => new Response('asset') }, ENABLED_METHODS: 'qizheng' };
      const send = (path: string, body: unknown) => worker.fetch(new Request(`https://local${path}`, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify(body) }), env);
      const input = { question: '问题', birth, gender: 'female', flow: { kind: 'year', year: 2026 } };
      const response = await send('/api/calculate', { method: 'qizheng', input }); assert.equal(response.status, 200); const saved = await response.json();
      const mcp = await send('/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'qizheng', arguments: input } });
      assert.equal((await mcp.json()).result.structuredContent.data.flowing.stars.length, 11);
      assert.equal(saved.data.timeLords.majorLimitStatus, '按实测命度起洞微大限');
      assert.equal((await send('/api/prompt', { method: 'qizheng', result: saved, question: '追问' })).status, 200);
      saved.data.timeLords.currentMinorLimit.signBranch = '伪造';
      assert.equal((await send('/api/prompt', { method: 'qizheng', result: saved, question: '追问' })).status, 400);
    });

    test('实测限度、化曜和古典格局进入摘要和局势要点，追问校验结构化数据', async () => {
      const input = { question: '事业如何', birth, gender: 'female', flow: { kind: 'year', year: 2026 } };
      const result = await calculate('qizheng', input, { promptGuidance: { enableContract: true, topTaskAnchor: true } });
      const saved = JSON.parse(JSON.stringify(result));
      const follow = await reprompt({ method: 'qizheng', result: saved, question: '再看事业' });
      assert.ok(sameJsonValue(saved.data, await calculateQizhengData(saved.data.input), 1e-9));
      assert.equal(result.data.tenStemTransforms.transforms.length, 10);
      assert.ok(result.data.patterns.every((pattern: { matched: boolean }) => pattern.matched));
      for (const text of [result.prompt.text, follow.prompt.text]) {
        const sections = [...text.matchAll(/^【([^】]+)】/gm)].map((match) => match[1]);
        assert.equal(new Set(sections).size, sections.length);
        const digest = sections.indexOf('局势要点');
        assert.ok(digest >= 0 && digest <= 2);
        const digestBody = text.split('【局势要点】')[1].split(/^【/m)[0];
        assert.match(digestBody, /干化曜.*天禄/);
        assert.match(digestBody, /古典格局/);
        assert.match(digestBody, /限度主星/);
        assert.match(text, /【十干化曜】/);
        assert.match(text, /【古典格局】/);
        assert.doesNotMatch(text, /\[object Object\]|\(\)|（）|tenStemTransforms|currentMajorLimit|limitDuZhu|auspicious|malefic/);
      }
      assert.match(result.summary.lines.join('\n'), /限度主星/);
      const altered = structuredClone(saved);
      altered.data.tenStemTransforms.transforms[0].star = '伪造';
      await assert.rejects(() => reprompt({ method: 'qizheng', result: altered, question: '继续' }), /不一致/);
      const natal = await reprompt({ method: 'qizheng', result: saved, question: '只看本命', prompt: { scope: 'natal' } });
      assert.doesNotMatch(natal.prompt.text, /实测洞微大限|流曜参考洞微大限/);
    });

    test('命度实测大限与十五年定式分歧时，提示词和摘要使用实测宫位', async () => {
      const result = await calculate('qizheng', { question: '今年行限', birth, gender: 'female', flow: { kind: 'year', year: 2005 } });
      const { currentMajorLimit: active, dongweiStandard, elapsedAgeYears } = result.data.timeLords;
      assert.notEqual(active.palace, dongweiStandard.activeLimit.palace);
      assert.equal(dongweiStandard.role, '参考');
      assert.ok(result.prompt.text.includes(`洞微大限：虚岁${(elapsedAgeYears + 1).toFixed(2)}岁行${active.signBranch}宫${active.palace}`));
      assert.ok(result.prompt.text.includes(`实测洞微大限：${active.signBranch}宫${active.palace}`));
      assert.ok(result.summary.lines.some((line: string) => line.includes(`洞微大限：${active.signBranch}宫${active.palace}`)));
      assert.match(result.data.timeLords.limitation, /近似式 10 \+ 宫内命度 \/ 3/);
    });
  });
});
