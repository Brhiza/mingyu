import assert from 'node:assert/strict';
import test from 'node:test';
import { calculate, reprompt } from '../../src/core';
import { packRepromptToken } from '../../src/core/compact';
import { embeddedEphemeris } from '../../src/systems/astrology/ephemeris';
import { nearestLagnaChange } from '../../src/systems/vedic/lagna-boundary';
import { evaluateQizhengDingDuAndFlanking } from '../../src/systems/qizheng/tradition';
import { aspectOrbText, dingDuText } from '../../src/systems/qizheng/degree-text';
import { loadBrowserStyles, renderBoard } from '../web/render-board';

const currentTime = '2026-02-10T12:15:00+08:00';
const birth = { year: 1990, month: 5, day: 15, timezone: 0, latitude: 39.9, longitude: 116.4, hour: 1, minute: 10, second: 23 };
const question = '合作关系如何';

test('七政命主木星的近伏日不误报焦伤，命主、用星、盘面及双派追问按同一日距', async t => {
  const local = { ...birth, year: 1991, month: 8, timezone: 8, hour: 14, minute: 0, second: 0 };
  const prompt = { schools: ['qintang', 'guolao'] };
  const args = { currentTime, question: '事业如何？' };
  loadBrowserStyles(t);
  const { QizhengBoard } = await import('../../src/app/components/boards/astro/QizhengBoard');
  for (const [day, state, evidence] of [[12, '伏日', '近伏日(4.22°)'], [14, '伏日焦伤', '伏日焦伤(2.73°)']] as const) {
    const result = await calculate('qizheng', { birth: { ...local, day }, ...args });
    const sun = result.data.stars.find(s => s.key === '日')!;
    const jupiter = result.data.stars.find(s => s.key === '木')!;
    const separation = Math.abs(jupiter.longitude - sun.longitude);
    assert.equal(jupiter.solarState, state);
    assert.ok(separation < 5 && (day === 12 ? separation > 3 : separation < 3));
    const board = await renderBoard(QizhengBoard, { method: 'qizheng', data: result.data, result });
    assert.ok(board.includes(evidence));
    const repromptToken = await packRepromptToken(result);
    for (const answer of [result,
      await reprompt({ ...args, prompt, method: 'qizheng', result: JSON.parse(JSON.stringify(result)) }),
      await reprompt({ ...args, prompt, repromptToken }),
    ]) {
      assert.ok(answer.prompt.text.includes('命主岁星(木)' + evidence));
      if (day === 12) assert.doesNotMatch(answer.prompt.text, /焦伤|伤命主/u);
    }
  }
});

test('七政两秒跨日距 3°，不把临界两侧都显示为3°或合并为同一断语', async () => {
  const local = { ...birth, year: 1991, month: 8, day: 14, timezone: 8, hour: 5, minute: 23, second: 28 };
  const range = { start: '1991-08-14T05:23:28+08:00', end: '1991-08-14T05:23:30+08:00' };
  const result = await calculate('qizheng-range', { birth: local, currentTime, question, range, prompt: { schools: ['guolao', 'qintang'] } });
  assert.equal(result.data.branches.length, 2);
  for (const [index, { first, metrics }] of result.data.branches.entries()) {
    const star = first.stars.find(s => s.key === '木')!;
    const sep = Math.abs(star.longitude - first.stars.find(s => s.key === '日')!.longitude);
    assert.ok(index ? sep < 3 : sep > 3);
    assert.ok(Math.abs(metrics['stars.岁星(木).sunSeparationDeg'].first - sep) < 1e-10);
    assert.equal(star.solarState, index ? '伏日焦伤' : '伏日');
  }
  assert.match(result.prompt.text, /近伏日\(3\.0000005°\)[\s\S]+伏日焦伤\(2\.99999°\)/u);
});

test('同一瞬间相隔一个民用日期，星体、合盘和卜卦轨迹保持不变，宿曜历表仍按各地日期', async () => {
  // 两个写法均是 1990-05-14T11:10:23Z，故意保留经纬和民用时区的差别。
  const east = { ...birth, timezone: 14 }, west = { ...birth, day: 14, timezone: -10 };
  const partner = { ...birth, year: 1992, month: 8, day: 12, hour: 9, timezone: 8 };
  const facts = async (local: typeof birth, instant: string) => {
    const input = { currentTime, question, birth: local };
    const qz = (await calculate('qizheng', input)).data;
    const vedic = (await calculate('vedic', input)).data;
    const western = (await calculate('astrolabe', input)).data;
    const pair = (await calculate('astrolabe-synastry', { currentTime, question, person1: local, person2: partner })).data;
    const hd = (await calculate('human-design', input)).data;
    const horary = (await calculate('horary', { currentTime, question, divinationTime: instant,
      horary: { latitude: 39.9, longitude: 116.4, quesitedHouse: 7, houseSystem: 'regiomontanus' } })).data;
    const { year, month, day, hour, minute, second, timezone } = local;
    const suyao = (await calculate('suyao', { currentTime, question, person1: { year, month, day, hour, minute, second, timezone } })).data;
    for (const utc of [qz.basis.utcDateTime, vedic.basis.utcDateTime, western.basis.utcDateTime, hd.basis.natalUtcIso,
      horary.utcIso, suyao.person1.utcDateTime]) assert.equal(Date.parse(utc!), Date.UTC(1990, 4, 14, 11, 10, 23));
    const designArc = (hd.personality.find(x => x.body === 'sun')!.lon - hd.design.find(x => x.body === 'sun')!.lon + 360) % 360;
    assert.ok(Math.abs(designArc - 88) < 1e-8);
    return {
      day: suyao.person1.lunarDate.day,
      lunar: suyao.person1.lunarMansion.name,
      celestial: [
        qz.stars, qz.aspects, vedic.grahas, vedic.lagna, western.points, western.angles, western.aspects,
        pair.scores, pair.aspects, pair.overlays, pair.marks, hd.personality, hd.design, hd.definedChannels,
        horary.planets, horary.moonEvents, horary.planetaryHour, suyao.person1.siderealMansion,
      ],
    };
  };
  const a = await facts(east, '1990-05-15T01:10:23+14:00');
  const b = await facts(west, '1990-05-14T01:10:23-10:00');
  assert.deepEqual(a.celestial, b.celestial);
  assert.deepEqual([a.day, b.day, a.lunar, b.lunar], [21, 20, '危', '虚']);
});

test('七政小数不先舍入，紧贴内外排序及显示均不并作一度', () => {
  const factors = { signBranch: '子', palace: '命宫', xiu: '虚' };
  const { dingDuHits: hits } = evaluateQizhengDingDuAndFlanking({
    mingZhu: '土星', mingDu: { longitude: 15, duZhu: '木星', signBranch: '子' },
    stars: [
      { ...factors, name: '金星', longitude: 16.00001 },
      { ...factors, name: '水星', longitude: 15.99999 },
      { ...factors, name: '太阳', longitude: 18.00001 },
    ],
  });
  assert.deepEqual(hits.map(hit => [hit.star, hit.tightness]), [['水星', 'exact'], ['金星', 'close']]);
  assert.match(dingDuText(hits[0]), /0\.99999°/u);
  assert.match(dingDuText(hits[1]), /1\.00001°/u);
  assert.equal(aspectOrbText(0.0001, 6, 1), '0.0001');
  assert.equal(aspectOrbText(2.0001, 6, 1), '2.0001');
});

test('七政 ASC 顶度跨 1° 或 3°，逐秒原盘、跨页合并、渲染和双派追问一致', async t => {
  const { collectQizhengRange } = await import('../../src/core/qizheng-range-client');
  loadBrowserStyles(t);
  const { QizhengBoard } = await import('../../src/app/components/boards/astro/QizhengBoard');
  const { readBoardDensity, writeBoardDensity } = await import('../../src/app/components/boards/shared/board-density');
  const previous = readBoardDensity();
  t.after(() => { writeBoardDensity(previous); });
  writeBoardDensity('detailed');
  for (const [minute, second, before, after] of [
    [0, 15, '土星近度(≤3°)命度(2.9996°', '命度及度主3°内无星'],
    [35, 27, '罗睺近度(≤3°)命度(1.002°', '罗睺紧贴(≤1°)命度(0.997°'],
  ] as const) {
    const local = { ...birth, timezone: 8, hour: 0, minute, second };
    const start = new Date(Date.UTC(1990, 4, 14, 16, minute, second));
    const source = { birth: local, options: { mingGongMethod: 'ascendant' as const }, currentTime, question,
      range: { start: start.toISOString(), end: new Date(+start + 2000).toISOString(), pageSize: 1 } };
    const direct = await calculate('qizheng-range', { ...source, range: { ...source.range, pageSize: 2 } });
    const collected = await collectQizhengRange(source, async (v) => (await calculate('qizheng-range', v)).data);
    assert.deepEqual(direct.data.branches.map(b => [b.startIndex, b.endIndex]), [[0, 1], [1, 2]]);
    assert.deepEqual(direct.data.branches, collected.data.branches);
    for (const [index, { first, metrics }] of direct.data.branches.entries()) {
      const result = await calculate('qizheng', { birth: { ...local, second: second + index }, options: source.options, currentTime, question });
      assert.deepEqual(first.dingDuFlanking, result.data.dingDuFlanking);
      const board = await renderBoard(QizhengBoard, { method: 'qizheng', data: result.data, result });
      assert.ok(board.includes(index ? after : before));
      for (const hit of first.dingDuFlanking.dingDuHits) {
        const metric = metrics[`dingDu.${hit.star}.${hit.target}.orbDeg`];
        assert.equal(metric.min, hit.orbDeg);
        assert.equal(metric.max, hit.orbDeg);
      }
    }
    const args = { currentTime, question: '换派看事业', prompt: { schools: ['guolao', 'qintang'] } };
    for (const r of [direct, collected,
      await reprompt({ ...args, method: 'qizheng-range', result: JSON.parse(JSON.stringify(direct)) }),
      await reprompt({ ...args, repromptToken: await packRepromptToken(direct) }),
    ]) {
      assert.ok(r.prompt.text.includes(before));
      assert.ok(r.prompt.text.includes(after));
    }
  }
});

test('印占同地相隔一秒上升换座，实盘、双向对照、界面和换派追问同秒', async t => {
  const result = await calculate('vedic', { birth, birth2: { ...birth, second: 24 }, currentTime, question });
  const main = result.data, partner = main.partner!;
  const next = main.sandhi!.neighbor!, prev = partner.sandhi!.neighbor!;
  assert.deepEqual([main.lagna.signZh, next.signZh, partner.lagna.signZh, prev.signZh], ['双子座', '巨蟹座', '巨蟹座', '双子座']);
  assert.equal(next.deltaSeconds, 1);
  assert.equal(prev.deltaSeconds, -1);
  assert.equal(next.d9SignZh, partner.lagna.d9SignZh);
  assert.equal(prev.d9SignZh, main.lagna.d9SignZh);
  assert.deepEqual(next.manglik, partner.doshas.manglik);
  assert.deepEqual(prev.manglik, main.doshas.manglik);
  assert.deepEqual(next.previousFirstHouse, [{ planet: '木星', house: 12 }]);
  const args = { question: '合作中需要注意什么？', currentTime, prompt: { schools: ['kp', 'jaimini'] } };
  const full = await reprompt({ ...args, method: 'vedic', result: JSON.parse(JSON.stringify(result)) });
  const compact = await reprompt({ ...args, repromptToken: await packRepromptToken(result) });
  loadBrowserStyles(t);
  const { VedicBoard } = await import('../../src/app/components/boards/astro/VedicBoard');
  const board = await renderBoard(VedicBoard, { method: 'vedic', data: main, result });
  for (const text of [result.prompt.text, full.prompt.text, compact.prompt.text, board]) {
    assert.ok(text.includes('推迟1秒，1990-05-15T01:10:24.000Z'));
    assert.ok(text.includes('提前1秒，1990-05-15T01:10:23.000Z'));
  }
  const corrupt = structuredClone(result);
  corrupt.data.sandhi!.neighbor!.deltaSeconds = 60;
  await assert.rejects(reprompt({ ...args, method: 'vedic', result: corrupt }), { code: 'REPROMPT_SNAPSHOT_TAMPERED' });
});

test('高纬上升轴切到对跖点，不能假设只跨一座或仅把原一宫星移到二、十二宫', async () => {
  const polar = { ...birth, longitude: 0, latitude: 88, hour: 8, second: 19 };
  const result = await calculate('vedic', { birth: polar, birth2: { ...polar, second: 20 },
    options: { ayanamsa: 'fagan_bradley' }, currentTime, question });
  const next = result.data.sandhi!.neighbor!;
  assert.equal(next.axisFlip, true);
  assert.equal(next.deltaSeconds, 1);
  assert.equal(next.signZh, '处女座');
  assert.equal(next.signZh, result.data.partner!.lagna.signZh);
  assert.equal(next.d9SignZh, '摩羯座');
  assert.deepEqual(next.previousFirstHouse, [{ planet: '金星', house: 7 }]);
  assert.match(result.prompt.text, /高纬上升轴翻转首个整秒（推迟1秒/u);
});

test('五个岁差表与南北半球的换座，在直接星历逐秒核实的两侧互相命中', () => {
  const epoch = Date.UTC(1990, 4, 15);
  for (const [lat, lon] of [[39.9, 116.4], [69.65, 18.95], [-64.5, -10], [0, 0], [88, 0]]) {
    for (const mode of ['lahiri', 'raman', 'fagan_bradley', 'yukteshwar', 'krishnamurti'] as const) {
      const sign = (s: number) => Math.floor(embeddedEphemeris.chartAt(2440587.5 + (epoch + s * 1000) / 86400000,
        lat, lon, { houseSystem: 'whole_sign', zodiac: `sidereal:${mode}`, aspects: {} }).angles.asc / 30);
      const first = sign(0);
      let lo = 0, hi = 1800;
      while (hi < 86400 && sign(hi) === first) hi += 1800;
      assert.notEqual(sign(hi), first);
      while (hi - lo > 1) {
        const mid = (lo + hi) >> 1;
        if (sign(mid) === first) lo = mid;
        else hi = mid;
      }
      for (const [from, to] of [[lo, hi], [hi, lo]]) {
        const change = nearestLagnaChange(epoch + from * 1000, lat, lon, mode, sign(from));
        assert.equal(change?.delta, to - from, `${mode} @ ${lat} ${lon}`);
        assert.equal(change?.nextSign, sign(to));
      }
    }
  }
});
