import assert from 'node:assert/strict';
import test from 'node:test';
import { calculate, reprompt } from '../../src/core';
import worker from '../../src/worker';
import { solarIllumination } from '../../src/systems/astronomy/solar-illumination';
import { QIZHENG_TEN_STEM_TRANSFORMS, getDouBiaoBranch, qizhengDignityStates, qizhengEnNan, qizhengShensha, qizhengTenStemTransforms, type QizhengStarPlacement } from '../../src/systems/qizheng/tradition';
import { detectQizhengPatterns } from '../../src/systems/qizheng/patterns';
import { qizhengMoonPhase } from '../../src/systems/qizheng/moon-phase';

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
  assert.match(saved.prompt.text, /前一四正/); assert.ok(saved.data.moonPhase.previous.utcTimestamp < saved.data.basis.utcTimestamp);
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
