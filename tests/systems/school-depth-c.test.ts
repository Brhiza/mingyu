import assert from 'node:assert/strict';
import test from 'node:test';
import { methodExamples } from '../../scripts/method-examples.mjs';
import { calculate, reprompt } from '../../src/core';
import { packRepromptToken } from '../../src/core/compact';
import { digestRebuildSnapshot } from '../../src/core/reprompt-token-codec';
import { repromptSnapshot } from '../../src/core/snapshot-envelope';
import { embeddedEphemeris } from '../../src/systems/astrology/ephemeris';
import { westernChartAt } from '../../src/systems/astrology/geometry';
import { siderealBirthWindows } from '../../src/systems/suyao/sidereal';
import { vedicDegree } from '../../src/systems/vedic/degree-precision';
import { locateKpSubLord } from '../../src/systems/vedic/kp';
import { SHODASHAVARGA_DIVISIONS, vargaSignIndex } from '../../src/systems/vedic/vargas';
import { encodeRebuildRecipe, readRebuildRecipe } from './ephemeris-fixtures';

const question = '请说明依据。';
const currentTime = '2027-06-15T04:00:00Z';
const shanghai = { year: 2026, month: 1, day: 2, timezone: 8 };
const ny = { year: 2026, month: 11, day: 1, timeZoneId: 'America/New_York' };

// 下列数值由独立 Swiss Ephemeris 2.10.03 计算。测试运行不加载 Swiss 库、数据或外部网络。
test('Lahiri 真宿按实际当地日搜索，沪日内两次换宿，纽约夏令时切换日分别 23 和 25 小时', () => {
  for (const [input, hours, changes] of [
    [shanghai, 24, ['2026-01-02T01:18:34+08:00', '2026-01-02T22:34:09+08:00']],
    [{ ...ny, month: 3, day: 8 }, 23, ['2026-03-08T04:01:50-04:00']],
    [ny, 25, ['2026-11-01T18:00:54-05:00']],
  ] as const) {
    const windows = siderealBirthWindows(input);
    assert.equal(windows.length, changes.length + 1);
    assert.equal(windows.at(-1)!.endUtcMs - windows[0].startUtcMs, hours * 3600_000);
    changes.forEach((iso, i) => {
      const t = windows[i].endUtcMs;
      assert.equal(t, windows[i + 1].startUtcMs);
      assert.ok(Math.abs(t - Date.parse(iso)) < 10_000);
      assert.equal((windows[i].index27 + 1) % 27, windows[i + 1].index27);
    });
  }
});

test('换宿前一秒与后一秒提示方向不同，未知时辰合盘完整列六种对应并保留双方足数', async () => {
  const result = await calculate('suyao', { currentTime, question, person1: shanghai, person2: ny });
  const repromptToken = await packRepromptToken(result);
  for (const source of [{ result }, { repromptToken }]) {
    const r = await reprompt({ ...source, method: 'suyao', currentTime, question, prompt: { schools: ['sidereal', 'synastry'] } });
    const text = r.prompt.text;
    assert.match(text, /00:00:00起毕宿 → 01:18:36起觜宿 → 22:34:10起参宿/u);
    assert.match(text, /UTC-4起鬼宿 → 18:00:53UTC-5起柳宿/u);
    assert.equal(text.match(/天文恒星月亮真宿.*Pada [1-4]/gu)?.length, 2);
    assert.match(text, /毕×鬼→近距离危成（危\/成）、毕×柳→中距离危成（成\/危）、觜×鬼→近距离安坏（安\/坏）、觜×柳→近距离危成（危\/成）、参×鬼→近距离友衰（衰\/友）、参×柳→近距离安坏（安\/坏）/u);
    assert.match(text, /勿将正午示例当成唯一关系/u);
  }
  for (const [second, name, cue] of [[35, '毕宿', /距觜宿交界.*秒后换宿/u], [36, '觜宿', /距毕宿交界.*秒前换宿/u]] as const) {
    const x = await calculate('suyao', { currentTime, question, person1: { ...shanghai, hour: 1, minute: 18, second } });
    assert.equal(x.data.person1.siderealMansion.fullName, name);
    assert.match(x.prompt.text, cue);
    assert.doesNotMatch(x.prompt.text, /未提供出生时辰|约 0 秒/u);
  }
});

test('12 宫制各查独立前三宫头，五种岁差各查月亮和上升；混序明示退整宫', () => {
  const cusps = {
    placidus: [135.431181, 161.201928, 190.691962], whole_sign: [120, 150, 180], equal: [135.431181, 165.431181, 195.431181],
    koch: [135.431181, 164.372002, 193.910627], porphyry: [135.431181, 164.589670, 193.748159],
    regiomontanus: [135.431181, 161.809604, 190.380585], campanus: [135.431181, 163.877687, 192.621865],
    alcabitius: [135.431181, 164.166079, 194.054711], morinus: [132.906648, 161.960854, 189.611088],
    meridian: [128.040522, 158.849424, 191.373900], polich_page: [135.431181, 161.201284, 190.692066],
    vehlow: [120.431181, 150.431181, 180.431181],
  };
  for (const houseSystem of Object.keys(cusps) as (keyof typeof cusps)[]) {
    const chart = westernChartAt(embeddedEphemeris, 2451545, 24, 120, { houseSystem });
    assert.equal(chart.houseSystem, houseSystem);
    cusps[houseSystem].forEach((v, i) => assert.ok(Math.abs(chart.cusps[i] - v) < 0.001, houseSystem));
  }
  for (const [name, moon, asc] of [
    ['lahiri', 199.470553, 113.782737], ['raman', 200.916854, 115.229038], ['krishnamurti', 199.567405, 113.879589],
    ['fagan_bradley', 198.587345, 112.899529], ['yukteshwar', 200.848842, 115.161026],
  ] as const) {
    const c = westernChartAt(embeddedEphemeris, 2451545, 31, 120, { zodiac: `sidereal:${name}`, houseSystem: 'placidus' });
    assert.ok(Math.abs(c.bodies.moon.lon - moon) < 0.001, name);
    assert.ok(Math.abs(c.angles.asc - asc) < 0.001, name);
  }
  const mixed = westernChartAt(embeddedEphemeris, 2448188.785, 65.9, 120, { houseSystem: 'polich_page' });
  assert.equal(mixed.houseSystem, 'whole_sign');
  assert.match(mixed.fallbackReason ?? '', /混序/u);
});

test('印占分盘与 KP 临界不越级舍入，七八星共职逐项比较，罗睺补 PiK 时其余不变', async () => {
  for (const n of SHODASHAVARGA_DIVISIONS) for (let i = 1; i < 12 * n; i++) {
    for (const delta of [-0.00002, 0.00002]) {
      const raw = i * 30 / n + delta;
      const kp = locateKpSubLord(raw);
      const displayed = kp.signIndex * 30 + Number(vedicDegree(kp, 4, kp));
      assert.equal(vargaSignIndex(displayed, n), vargaSignIndex(raw, n));
      assert.deepEqual(locateKpSubLord(displayed), { ...kp, lon: displayed, signDeg: displayed % 30 });
    }
  }
  const birth = { year: 2026, month: 1, day: 1, hour: 19, minute: 17, second: 14, timezone: 8, latitude: 31, longitude: 120 };
  const cusp = await calculate('vedic', { currentTime, question: '事业如何', birth, prompt: { schools: ['kp'] } });
  assert.ok(cusp.data.lagna.lon < 105 && cusp.data.lagna.lon > 104.9999);
  assert.equal(cusp.data.lagna.d10SignZh, '巨蟹座');
  assert.match(cusp.prompt.text, /上升：巨蟹座14\.99998°.*D10 巨蟹座/u);
  for (const year of [1990, 1992]) {
    const result = await calculate('vedic', { currentTime, question, birth: { ...methodExamples.vedic.birth, year }, prompt: { schools: ['jaimini'] } });
    const j = result.data.jaimini;
    assert.equal(j.charakarakas7[0].key, j.charakarakas8[0].key);
    assert.equal(j.charakarakas7[6].key, j.charakarakas8[7].key);
    assert.equal(j.eightKarakaDiffersFromSeven, year === 1992);
    assert.match(result.prompt.text, year === 1992 ? /BK 月亮→罗睺、MK 火星→月亮/u : /仅增PiK，七个共有职分不变/u);
  }
});

test('凯尔特十字中心与右杖分开，分季、分支与十二宫不强连抽牌次序，双逆不跳项', async () => {
  for (const [spread, n, required, excluded] of [
    ['celtic', 10, [[4, 0], [3, 0], [1, 0], [0, 2], [0, 5], [6, 7]], [[1, 2], [2, 3], [5, 6]]],
    ['love', 5, [[0, 2], [1, 2]], [[0, 1]]],
    ['wealth', 5, [[0, 3], [2, 4]], [[1, 2], [2, 3]]],
    ['career', 6, [[0, 3], [2, 4]], [[1, 2], [2, 3]]],
    ['year', 12, [[1, 2], [3, 4], [0, 5], [0, 11]], [[4, 5], [5, 6], [10, 11]]],
    ['hexagram', 7, [[0, 1], [3, 6], [4, 6]], [[2, 3], [3, 4]]],
    ['universal', 5, [[0, 2], [2, 3], [3, 4]], [[1, 2]]],
    ['twelveHouses', 12, [[0, 1], [11, 0]], [[0, 2]]],
  ] as const) {
    const manualCards = Array.from({ length: n }, (_, i) => ({ id: i + 23, reversed: i < 3 }));
    const result = await calculate('tarot', { currentTime, question, tarot: { spread, manualCards } });
    const { cards, evidenceAnalysis } = result.data;
    const repromptToken = await packRepromptToken(result);
    const r = await reprompt({ repromptToken, currentTime, question, prompt: { schools: ['marseille', 'narrative', 'golden-dawn'] } });
    for (const [a, b] of [...required, ...excluded]) {
      const linked = required.some(([i, j]) => i === a && j === b);
      const first = cards[a].position, second = cards[b].position;
      assert.equal(evidenceAnalysis!.adjacent.some(e => e.first === first && e.second === second), linked);
      assert.equal(evidenceAnalysis!.elementalDignities[b].neighbors.some(e => e.index === a), linked);
      const card = (i: number) => cards[i].position + '[' + cards[i].name + (cards[i].reversed ? '逆' : '') + ']';
      assert.equal(r.prompt.text.includes(card(a) + ' → ' + card(b)), linked, spread + first + second);
      if (a < 10 && b < 10) assert.equal(r.prompt.text.includes(first + '→' + second + '：'), linked);
    }
    if (spread === 'year') assert.match(r.prompt.text, /双逆顺连：1-3月.*4-6月/u);
    if (spread === 'celtic') {
      assert.match(r.prompt.text, /右杖由下往上读/u);
      assert.match(r.prompt.text, /挑战\/阻碍·火：单侧参考/u);
      assert.doesNotMatch(r.prompt.text, /近期未来\[.*?\] → 你的态度\[/u);
    }
    if (spread === 'twelveHouses') assert.doesNotMatch(r.prompt.text, /顺连推进|双逆顺连/u);
  }
});

test('命录完整盘与 d2 换题保留三宿分段，旧单宿说明、伪造文字或混用修订号均被拒', async () => {
  const input = {
    ...methodExamples.minglu, birth: { ...shanghai, clock: { kind: 'unknown' } },
    include: { suyao: true }, currentTime, question,
  };
  const result = await calculate('minglu', input);
  const saved = JSON.parse(JSON.stringify(result));
  const { schoolEvidence, ...recipe } = readRebuildRecipe(await packRepromptToken(result));
  assert.equal(schoolEvidence, 1);
  const project = (text: string) => text.replace(' · Pada 3', '')
    .replace(/未提供出生时辰：当地日内真宿[^｜\n]+/u, '⚠️ 未提供出生时辰：月亮每日行约 13.2°，按正午 12:00 推算之真宿仅供参考。');
  saved.data.markdown = project(saved.data.markdown);
  for (const section of saved.data.sections) section.markdown = project(section.markdown);
  assert.match(saved.data.markdown, /13\.2°/u);
  const oldToken = async () => encodeRebuildRecipe({
    ...recipe, digest: await digestRebuildSnapshot(JSON.stringify(repromptSnapshot(saved)), recipe.timingMode),
  });
  const next = '请核实出生时刻。';
  await assert.rejects(reprompt({ method:'minglu', result:saved, question:next, currentTime }), /不一致/u);
  await assert.rejects(reprompt({ repromptToken:await oldToken(), question:next, currentTime }), /不一致/u);
  const full = await reprompt({ method: 'minglu', result, question: next, currentTime });
  const compact = await reprompt({ repromptToken: await packRepromptToken(result), question: next, currentTime });
  assert.equal(full.prompt.text, compact.prompt.text);
  assert.match(compact.prompt.text, /起毕宿.*起觜宿.*起参宿/u);
  await assert.rejects(reprompt({ repromptToken: encodeRebuildRecipe(recipe), question, currentTime }), /不一致/u);
  saved.data.markdown = saved.data.markdown.replace('13.2°', '12.5°');
  await assert.rejects(reprompt({ method: 'minglu', result: saved, question, currentTime }), /不一致/u);
  await assert.rejects(reprompt({ repromptToken: await oldToken(), question, currentTime }), /不一致/u);
});
