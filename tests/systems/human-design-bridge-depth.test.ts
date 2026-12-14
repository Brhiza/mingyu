import assert from 'node:assert/strict';
import test from 'node:test';
import { methodExamples } from '../../scripts/method-examples.mjs';
import { calculate, reprompt } from '../../src/core';
import { packRepromptToken } from '../../src/core/compact';
import { bridgeTopology } from '../../src/systems/human-design/bridges';
import { CHANNELS } from '../../src/systems/human-design/constants';
import { calculateMayaData } from '../../src/systems/maya';

const reference = '2026-06-15T04:00:00Z';
const birth = (year: number, month: number, day: number) =>
  ({ ...methodExamples['human-design'].birth, year, month, day, hour: 8, minute: 0, second: 0 });
const options = { currentTime: reference, referenceTime: reference, question: '我的本命事业如何发展？' };

test('独立补入每个未激活闸门，重建无向图验证一门桥接，二分、三分、四分不混称', async () => {
  for (const [year, month, day, count] of [[1981, 1, 4, 3], [1981, 1, 28, 4], [1981, 3, 20, 0], [1988, 7, 11, 2], [1993, 6, 15, 2]]) {
    const { data, prompt } = await calculate('human-design', { ...options, birth: birth(year, month, day) });
    assert.equal(data.definition.components.length, count);
    const active = new Set(data.activatedGates.map(g => g.gate));
    const topology = bridgeTopology(data);
    for (let gate = 1; gate <= 64; gate++) {
      if (active.has(gate)) continue;
      const links = CHANNELS.filter(ch => ch.gates.every(g => g === gate || active.has(g)));
      const linked = new Set<number>();
      for (const [i, group] of data.definition.components.entries()) {
        const reaches = new Set(group);
        for (let n = 0; n < 9; n++) {
          for (const { centers: [x, y] } of links) if (reaches.has(x) || reaches.has(y)) reaches.add(x).add(y);
        }
        if (data.definition.components.some((other, j) => i !== j && other.some(c => reaches.has(c)))) linked.add(i + 1);
      }
      assert.deepEqual(topology.bridges.find(b => b.missing === gate)?.linked ?? [], [...linked]);
    }
    if (count > 2) {
      assert.ok(prompt.text.includes((count === 3 ? '三分' : '四分') + '连通与桥接拓扑'));
      assert.doesNotMatch(prompt.text, /简单二分|广二分|二分短路/u);
    }
    if (!count) assert.match(prompt.text, /无定义（没有已定义中心/u);
    if (count === 2) assert.equal(prompt.text.includes('分属不同孤岛'), year === 1988);
    if (count === 4) {
      assert.equal(data.authority.id, 'emotional');
      assert.ok(!data.definedCenters.includes('sacral'));
      assert.doesNotMatch(prompt.text, /荐骨负责当下初始启动反应/u);
    }
    assert.doesNotMatch(prompt.text, /流日过境|过境电磁接通/u);
  }
});

test('合图以双方实激活闸门独立核四种通道，妥协方、摘要与换题过境归属一致', async () => {
  const one = birth(1981, 1, 4), two = birth(1993, 6, 1);
  const joined = await calculate('human-design', { ...options, birth: one, birth2: two });
  const partner = await calculate('human-design', { ...options, birth: two });
  const a = new Set(joined.data.activatedGates.map(g => g.gate)), b = new Set(partner.data.activatedGates.map(g => g.gate));
  const c = joined.data.composite!;
  const counts = { electromagnetic: 0, companionship: 0, dominance: 0, compromise: 0 };
  for (const { id, gates } of CHANNELS) {
    if (!gates.every(g => a.has(g) || b.has(g))) continue;
    const p = gates.filter(g => a.has(g)), q = gates.filter(g => b.has(g));
    const kind = p.length === 2 && q.length === 2 ? 'companionship' : p.length + q.length === 3 ? 'compromise'
      : p.length === q.length ? 'electromagnetic' : 'dominance';
    counts[kind]++;
    assert.ok(c.channels[kind].some(item => item.id === id));
    if (kind === 'compromise') {
      const side = p.length === 1 ? c.person1Name : c.person2Name;
      assert.ok(joined.prompt.text.includes(side + '仅有闸门' + (p.length === 1 ? p[0] : q[0])));
    }
  }
  assert.deepEqual(counts, { electromagnetic: 1, companionship: 1, dominance: 3, compromise: 4 });
  for (const k of Object.keys(counts) as (keyof typeof counts)[]) assert.equal(c.channels[k].length, counts[k]);
  assert.ok(joined.summary.lines.join('').includes('主导 ' + counts.dominance));
  const next = await reprompt({ currentTime: reference, question: '近期两人事业合作及过境如何？', repromptToken: await packRepromptToken(joined) });
  assert.ok(next.prompt.text.includes(c.person1Name + '个人流日过境'));
});

test('玛雅历 260 个 Kin 的五方关系独立递推，闰日双候选在本命专轴前分别列明', async () => {
  const seen = new Set<number>();
  const guideSteps = [0, -8, 4, -4, 8, 0, -8, 4, -4, 8, 0, -8, 4];
  const targetDate = { year: 2025, month: 2, day: 28 };
  for (let i = 0; i < 260; i++) {
    const d = new Date(Date.UTC(2023, 0, 1 + i));
    const { kin, seal, tone, oracle } = calculateMayaData({ person1: { year: 2023, month: d.getUTCMonth() + 1, day: d.getUTCDate() }, targetDate });
    seen.add(kin);
    assert.equal((oracle.analog.seal.id + seal.id) % 20, 19);
    assert.equal(Math.abs(oracle.antipode.seal.id - seal.id), 10);
    assert.equal(oracle.occult.kin + kin, 261);
    assert.equal((oracle.guide.seal.id - seal.id - guideSteps[tone.id - 1]) % 20 || 0, 0);
    for (const node of [oracle.guide, oracle.analog, oracle.antipode]) assert.equal(node.tone.id, tone.id);
  }
  assert.equal(seen.size, 260);
  const person1 = { year: 2024, month: 2, day: 29 };
  const result = await calculate('maya', { question: '我的事业如何？', person1, targetDate, currentTime: reference });
  assert.match(result.prompt.text, /闰日本命候选/u);
  assert.ok(result.prompt.text.indexOf('闰日本命候选') < result.prompt.text.indexOf('局势要点'));
  for (const hour of [11, 12]) {
    const { oracle } = calculateMayaData({ person1: { ...person1, hour }, targetDate });
    const line = result.prompt.text.split('\n').find(l => l.startsWith(hour === 11 ? '午前：主印记' : '正午起：主印记'));
    for (const child of Object.values(oracle)) assert.ok(line?.includes('Kin ' + child.kin + ' ' + child.fullName));
  }
});

test('玛雅流日与占事专轴共同核同色但不同图腾的指引位，方位不混作颜色', async () => {
  const result = await calculate('maya', {
    question: '我的事业如何？', currentTime: reference,
    person1: { year: 1990, month: 5, day: 15 }, targetDate: { year: 2026, month: 6, day: 20 },
  });
  assert.equal(result.data.dailyTransit.dayNode.seal.id, result.data.oracle.guide.seal.id);
  assert.notEqual(result.data.dailyTransit.dayNode.seal.id, result.data.seal.id);
  assert.match(result.prompt.text, /流日印记与本命：同红色系、指引位呼应/u);
  assert.match(result.prompt.text, /当日Kin .*与本命同红色系、指引位呼应/u);
  assert.doesNotMatch(result.prompt.text, /[东南西北]方?色系/u);
});
