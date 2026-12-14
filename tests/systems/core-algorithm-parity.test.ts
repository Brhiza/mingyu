import assert from 'node:assert/strict';
import test from 'node:test';
import { methodExamples } from '../../scripts/method-examples.mjs';
import type { MethodDataMap } from '../../src/calculate';
import { calculate, reprompt } from '../../src/core';
import { packRepromptToken } from '../../src/core/compact';
import { lunar2057Warning } from '../../src/systems/birth-time';
import { generateMeihuaChart } from '../../src/systems/meihua/chart';
import { buildMeihuaPatternRelations } from '../../src/systems/meihua/pattern-relations';
import { digestMeihua } from '../../src/systems/situation-digest/meihua';
import { evaluateMeihuaSchoolAlgorithms } from '../../src/systems/school-algorithms/meihua';
import { getLiuyaoSanheWithTriggerFromEntries } from '../../src/systems/liuyao/sanhe';
import { classifySancai } from '../../src/systems/naming/sancai';
import sancai from '../../src/data/characters/sancai.json';
import { getElementRelation } from '../../src/systems/ganzhi-wuxing';
import { formatZodiacDegree } from '../../src/systems/astronomy/circle-math';
import { formatSignDeg, signFromLon, SIGN_ZH } from '../../src/systems/horary/radicality-dignity';
import { describeYapaiSequence } from '../../src/systems/yapai/trend';
import { analyzeYangZhaiSanYao } from '../../src/systems/bazhai/sanyao';

const currentTime = '2026-05-15T04:00:00Z';
const question = '核对资料';
const request = { currentTime, question };

test('梅花 64 卦 × 6 爻 × 四季，独立按自下向上六位重建互变、体用及三阶段', () => {
  const names = '坤艮坎巽震离兑乾';
  const trigram = (bits: string) => names[parseInt(bits, 2)];
  const bits = (index: number) => (8 - index).toString(2).padStart(3, '0');
  const elements = '木火土金水';
  const tone = (host: string, other: string) =>
    ['support', 'drain', 'control', 'drain', 'support'][(elements.indexOf(other) - elements.indexOf(host) + 5) % 5];
  let count = 0;
  for (const month of ['02', '05', '08', '11']) {
    const date = new Date(`2026-${month}-15T04:00:00Z`);
    for (let upper = 1; upper <= 8; upper++) for (let lower = 1; lower <= 8; lower++) for (let moving = 1; moving <= 6; moving++) {
      const d = generateMeihuaChart(date, { method: 'random' }, {
        upperTrigramIndex: upper, lowerTrigramIndex: lower, movingYaoIndex: moving,
      });
      const lines = bits(lower) + bits(upper);
      const changed = [...lines].map((v, i) => i === moving - 1 ? String(1 - Number(v)) : v).join('');
      assert.deepEqual([d.changedHexagram.lower, d.changedHexagram.upper], [trigram(changed.slice(0, 3)), trigram(changed.slice(3))]);
      // 本项目梅花口径为乾坤无互，取变卦之互。
      const middle = new Set(lines).size === 1 ? changed : lines;
      assert.deepEqual([d.interHexagram.lower, d.interHexagram.upper], [trigram(middle.slice(1, 4)), trigram(middle.slice(2, 5))]);
      assert.equal(d.tiGua.name, trigram(moving > 3 ? bits(lower) : bits(upper)));
      assert.equal(d.tiGua.name, d.changedTiGua.name);
      const { trend, balance: b } = d.analysis.timelineTrend;
      const tones = [d.yongGua, d.interTiGua, d.interYongGua, d.changedYongGua].map(x => tone(d.tiGua.element, x.element));
      assert.deepEqual([b.startRel, b.interTiRel, b.interYongRel, b.endRel].map(x => x.tone), tones);
      assert.equal(b.supportCount + b.drainCount + b.controlCount, 4);
      if (tones[3] === 'control' && !['旺', '相'].includes(d.analysis.tiSeasonState)) {
        assert.equal(b.endEffectiveOk, false);
        assert.match(trend, /后耗$/);
      }
      assert.ok(digestMeihua(d).join('').includes('三阶段呈「' + trend + '」'));
      assert.ok(buildMeihuaPatternRelations(d).includes('走势定性：' + trend));
      const schools = evaluateMeihuaSchoolAlgorithms(d, ['tiyong', 'xiangshu', 'yaoci']);
      for (const school of schools) assert.ok(school.findings.join('').includes(trend));
      count++;
    }
  }
  assert.equal(count, 1536);
});

for (const method of ['meihua', 'xiaoliuren'] as const) {
  const cast = (mode: '23:00' | '00:00', clock: object, extra = {}) => calculate(method, {
    ...request, ...clock, [method]: { ziHourMode: mode, ...extra },
  });
  test(method + ' · 晚子时换日、真太阳时与历表警示同日，追问不改变取日', async () => {
    for (const mode of ['23:00', '00:00'] as const) {
      for (const [day, starts] of [['09-27', true], ['10-27', false]] as const) {
        for (const solar of [false, true]) {
          const divinationTime = `2057-${day}T${solar ? '14' : '15'}:30:00Z`;
          const result = await cast(mode, { divinationTime }, solar ? { timeStandard: 'true-solar', longitude: 135 } : {});
          const warning = (mode === '23:00') === starts;
          assert.equal(result.prompt.text.includes(lunar2057Warning), warning);
          assert.equal(result.summary.lines.includes(lunar2057Warning), warning);
          const follow = await reprompt({ repromptToken: await packRepromptToken(result), ...request });
          assert.equal(follow.prompt.text, result.prompt.text);
        }
      }
    }
  });
  test(method + ' · 闰六月跨 23 点和午夜，历法背景与各分支取日相同', async () => {
    const range = { start: '2025-08-10T22:59:00+08:00', end: '2025-08-11T00:01:00+08:00' };
    for (const mode of ['23:00', '00:00'] as const) {
      const result = await cast(mode, { range });
      const saved = JSON.parse(JSON.stringify(result));
      const chart = result.data as MethodDataMap[typeof method];
      assert.ok('branches' in chart);
      const days = chart.branches.map(({ background, data }) => {
        assert.ok(background.lunar.isLeapMonth);
        assert.ok('lunarDay' in data ? data.isLeapMonth : data.calculation.isLeapMonth);
        assert.equal(background.lunar.day, 'lunarDay' in data ? data.lunarDay : data.calculation.day);
        return background.lunar.day;
      });
      assert.deepEqual(days, mode === '23:00' ? [17, 18, 18] : [17, 17, 18]);
      assert.match(result.prompt.text, /农历闰6月18日/);
      const follow = await reprompt({ method, result: saved, ...request });
      assert.equal(follow.prompt.text, result.prompt.text);
    }
  });
}

test('梅花晚子时零点换日须有完整起例，拒绝删去换日口径和改卦', async () => {
  const result = await calculate('meihua', { ...request, divinationTime: '2025-08-10T15:30:00Z', meihua: { method: 'time', ziHourMode: '00:00' } });
  const saved = JSON.parse(JSON.stringify(result));
  const d = saved.data;
  const replay = () => reprompt({ method: 'meihua', result: saved, ...request });
  assert.equal((await replay()).prompt.text, result.prompt.text);
  delete d.calculation.ziHourMode;
  await assert.rejects(replay, /不一致|换日|缺少/);
  d.calculation.ziHourMode = '00:00';
  d.calculation.day++;
  await assert.rejects(replay, /不一致/);
});

test('六爻三合的替代路径择一即可，变爻化破保留具体条件', async () => {
  const entries = [{ position: 1, branch: '亥', changedIsBroken: true }, { position: 3, branch: '卯' }];
  assert.deepEqual(getLiuyaoSanheWithTriggerFromEntries(entries, '未', '月建')?.pendingConditions, [['变爻化破待合']]);
  assert.equal(getLiuyaoSanheWithTriggerFromEntries([...entries, { position: 4, branch: '亥' }], '未', '月建')?.pendingConditions, undefined);
  const result = await calculate('liuyao', {
    ...request, divinationTime: '2020-04-14T04:00:00Z', liuyao: { method: 'manual', yaos: [6, 8, 6, 7, 7, 8] },
  });
  const saved = JSON.parse(JSON.stringify(result));
  assert.deepEqual(saved.data.sanheInHexagramAll[0].pendingConditions, [['待未填实']]);
  assert.match(result.prompt.text, /卦内木局\(三支齐，待未填实后成局/);
  saved.data.sanheInHexagramAll[0].pendingConditions = [];
  await assert.rejects(() => reprompt({ method: 'liuyao', result: saved, ...request }), /不一致/);
  const legacy = JSON.parse(JSON.stringify(result, (key, v) => key === 'pendingConditions' ? undefined : v));
  await assert.rejects(reprompt({ method: 'liuyao', result: legacy, ...request }), { code: 'REPROMPT_SNAPSHOT_TAMPERED' });
  assert.equal((await reprompt({ method: 'liuyao', result, ...request })).prompt.text, result.prompt.text);
});

test('三才 125 种五行组合，只有天生人且人生地才能写顺生', () => {
  const elements = '木火土金水';
  let smooth = 0, forward = 0;
  for (const a of elements) for (const b of elements) for (const c of elements) {
    const entry = sancai[(a + b + c) as keyof typeof sancai];
    const link = (x: string, y: string) => x === y ? '同' : getElementRelation(x, y);
    assert.deepEqual([entry.tian_ren, entry.ren_di], [link(a, b), link(b, c)]);
    const r = classifySancai([{ relation: entry.tian_ren }, { relation: entry.ren_di }])!;
    const delta = (x: string, y: string) => (elements.indexOf(y) - elements.indexOf(x) + 5) % 5;
    const shifts = [delta(a, b), delta(b, c)];
    assert.equal(r.smooth, shifts.every(v => [0, 1, 4].includes(v)));
    assert.equal(r.flow.includes('顺生'), shifts.every(v => v === 1));
    smooth += Number(r.smooth);
    forward += Number(r.flow.includes('顺生'));
  }
  assert.deepEqual([smooth, forward], [45, 5]);
});

test('连读谐音警告与混合互容不能被摘要改写成其他事实', async () => {
  const name = await calculate('chinese-name', { ...request, fullName: '杜子腾', surnameLength: 1 });
  assert.match(name.prompt.text, /核查要点：.*肚子疼/);
  assert.doesNotMatch(name.prompt.text, /谐音无冲突/);
  const astro = await calculate('astrolabe', { ...methodExamples.astrolabe, ...request });
  assert.match(astro.prompt.text, /入庙–曜升混合互容 2 组/);
  assert.doesNotMatch(astro.prompt.text, /守护互容 2 组/);
});

test('星座十二个边界两侧，度分和十进制显示都保留实际落座', () => {
  for (let i = 1; i <= 12; i++) {
    const prev = signFromLon(i * 30 - 0.000001), next = signFromLon(i * 30);
    assert.notEqual(prev.sign, next.sign);
    assert.ok(formatSignDeg(SIGN_ZH[prev.sign], prev.signDeg).startsWith(SIGN_ZH[prev.sign]));
    assert.equal(formatSignDeg(SIGN_ZH[next.sign], next.signDeg), SIGN_ZH[next.sign] + " 0°00'");
    for (const precision of [1, 2, 4]) assert.ok(Number(formatZodiacDegree(prev.signDeg, precision)) < 30);
  }
});

test('牙牌三段九种方向与单副标题，先平后升不作逐段递增', async () => {
  const labels = new Set<string>();
  for (const a of [1, 2, 3]) for (const b of [1, 2, 3]) for (const c of [1, 2, 3]) {
    const label = describeYapaiSequence([a, b, c]);
    labels.add(label);
    assert.equal(label === '逐段递增', a < b && b < c);
    assert.equal(label === '逐段递减', a > b && b > c);
  }
  assert.equal(labels.size, 9);
  const result = await calculate('yapai', { ...request, yapai: { spread: 'classic-three', manualTileIds: [1,2,3,4,5,6,7,8,9] } });
  assert.match(result.prompt.text, /三副点数 26→18→18（先降后平）/);
  const single = await calculate('yapai', { ...methodExamples.yapai, ...request });
  assert.match(single.prompt.text, /【单副牌面】/);
  assert.doesNotMatch(single.prompt.text, /三副牌面/);
});

test('八宅跨卦复测时分别核验两组门主灶，不以理论灶口代替实测', async () => {
  const result = await calculate('bazhai', { ...methodExamples.bazhai, currentTime, question: '门主灶，大门在北，主卧在东，灶在西南。' });
  for (const [house, sit] of [['坎', '癸'], ['艮', '丑']]) {
    const actual = analyzeYangZhaiSanYao({ door: '北', master: '东', stove: '西南', house, mingGua: '坎' });
    const line = result.prompt.text.split('\n').find(l => l.startsWith(`若为坎命·${sit}山${house}宅，实测阳宅`));
    assert.ok(line && line.includes(actual.verdict.summary.slice(0, -1)));
    assert.ok(line.includes('灶口朝向未提供'));
    assert.ok(result.prompt.text.includes(`候选：坎命·${sit}山${house}宅`));
  }
});

test('号码含独立、夹入及尾部 0/5，八星净分与结构化结果相同且不越界', async () => {
  for (const value of ['0505', '1212', '1313', '01305', '15006', '8080']) {
    const result = await calculate('number-energy', { ...request, value });
    const { magneticChain: chain, energyPairs, primaryIndex } = result.data as MethodDataMap['number-energy'];
    assert.equal(energyPairs.length, Math.max(0, value.replace(/[05]/g, '').length - 1));
    assert.equal(primaryIndex, Number(value) % 80 || 80);
    if (chain.totalPairs > 0) {
      assert.ok(chain.positionWeightedScore >= 0 && chain.positionWeightedScore <= 100);
      assert.ok(result.prompt.text.includes(`位置加权净分 ${chain.positionWeightedScore}/100`));
    } else assert.doesNotMatch(result.prompt.text, /位置加权净分/);
    if (value === '1212') assert.equal(chain.positionWeightedScore, 0);
    if (value === '01305') assert.match(result.prompt.text, /末组「13」天医，另有尾数05/);
  }
});
