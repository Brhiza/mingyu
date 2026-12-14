import assert from 'node:assert/strict';
import test from 'node:test';
import { calculate, reprompt } from '../../src/core';
import { randomDivinationMethods } from '../../src/core/random-methods';
import { generateTaiyi } from '../../src/systems/taiyi/chart';
import { calculateTaiyiBureau } from '../../src/systems/taiyi/bureau';
import { calculateWuyunLiuqi, findLiuqiStepAt } from '../../src/systems/wuyun/index';
import { calculateCycle } from '../../src/systems/huangji/cycle';

const base = { question: '核对盘面', currentTime: '2026-05-10T04:00:00Z' };

test('随机候选逐项核对初排、同题追问和已选子盘直追，跨北京时间年度保留原时刻', async () => {
  const method = 'random-divination';
  const clock = { ...base, currentTime: '2025-12-31T16:00:00.157Z' };
  for (const selected of randomDivinationMethods) {
    const result = await calculate(method, { ...clock, methods: [selected] });
    const saved = JSON.parse(JSON.stringify(result));
    const routed = await reprompt({ ...clock, method, result: saved });
    const direct = await reprompt({ ...clock, method: selected, result: saved.data.result });
    assert.equal(routed.prompt.text, direct.prompt.text, selected);
    assert.equal(routed.prompt.text, result.prompt.text, selected);
    if (selected === 'taiyi') assert.equal(saved.data.result.data.input.year, 2026);
  }
});

test('随机占法限定默认取法，拒绝同一时刻用手工六爻整盘替换默认子盘', async () => {
  const method = 'random-divination';
  const result = await calculate(method, { ...base, methods: ['liuyao'] });
  const manual = await calculate('liuyao', { ...base, liuyao: { method: 'manual', yaos: [9, 9, 9, 9, 9, 9] } });
  const { prompt, ...substitute } = manual;
  assert.match(prompt.text, /乾为天/);
  const swapped = { ...result, data: { ...result.data, result: substitute } };
  await assert.rejects(() => reprompt({ ...base, method, result: swapped }), { code: 'REPROMPT_SNAPSHOT_TAMPERED' });
});

test('《易学启蒙通释》乾三变的否、恒、益、泰四个端点', async () => {
  for (const [positions, expected, source] of [
    [[1, 2, 3], '天地否', '本卦'],
    [[1, 5, 6], '雷风恒', '本卦'],
    [[2, 3, 4], '风雷益', '之卦'],
    [[4, 5, 6], '地天泰', '之卦'],
  ] as const) {
    const query = { kind: 'hexagram', id: 1, movingLines: [...positions] };
    const result = await calculate('zhouyi', { ...base, query });
    const change = result.data.result.change;
    assert.equal(change.changedName, expected);
    assert.equal(change.primary.source, source);
    assert.ok(result.prompt.text.includes('主取' + source));
    assert.ok(result.prompt.text.includes(expected));
    const saved = JSON.parse(JSON.stringify(result));
    saved.data.result.change.primary.text = '与原文不符';
    await assert.rejects(() => reprompt({ ...base, method: 'zhouyi', result: saved }), /不一致/);
  }
});

test('《太乙秘书》万历戊子年局，独立核对积年、入纪余数、文昌、主客算', () => {
  // 1588 年超出公开输入范围，仅校验内部年局算子。
  const c = generateTaiyi({ year: 1588, scope: 'year' });
  assert.deepEqual([c.ganZhi, c.accumulatedValue, c.entryYears, c.bureau], ['戊子', 10155505, 265, 49]);
  assert.deepEqual([c.wenChangPosition, c.lordCount, c.guestCount], ['巽', 24, 25]);
  const yin = calculateTaiyiBureau(49, '阴遁', '子');
  assert.deepEqual([yin.wenChangPosition, yin.lordCount, yin.guestCount], ['乾', 16, 1]);
});

test('六十年逐年核对重角羽主客太少及六气左闭右开边界', () => {
  for (let year = 1984; year < 2044; year++) {
    const c = calculateWuyunLiuqi({ year });
    const annual = '土金水木火'[(year - 1984) % 5];
    assert.equal(c.annualMovement.element, annual);
    assert.equal(c.annualMovement.toneStrength, year % 2 ? '少' : '太');
    assert.equal(c.movementSteps.map(s => s.hostMovement.element).join(''), '木火土金水');
    for (const { guestMovement, order } of c.movementSteps) {
      assert.equal(guestMovement.element, '木火土金水'[('木火土金水'.indexOf(annual) + order - 1) % 5]);
      const partner = c.movementSteps.find(s => s.hostMovement.element === guestMovement.element);
      assert.equal(guestMovement.toneStrength, partner?.hostMovement.toneStrength);
    }
    assert.equal(c.qiSteps[2].guestQi.name, c.sitian.name);
    assert.equal(c.qiSteps[5].guestQi.name, c.zaiquan.name);
    for (let i = 1; i < 6; i++) {
      const t = c.qiSteps[i].boundaryTime!.startTimestamp;
      assert.equal(findLiuqiStepAt(c.qiSteps, t - 1)?.order, i);
      assert.equal(findLiuqiStepAt(c.qiSteps, t)?.order, i + 1);
    }
  }
});

test('皇极经世通行纪年跳过零年，整数坐标独立验证元会运世进位', () => {
  assert.equal(calculateCycle({ year: 1 }).input.elapsedYears - calculateCycle({ year: -1 }).input.elapsedYears, 1);
  const anchor = calculateCycle({ year: 1984 });
  assert.equal(anchor.input.elapsedYears, 69000);
  assert.equal(anchor.forecast?.hexagrams.annual.shortName, '鼎');
  for (const elapsedYears of [0, 29, 30, 359, 360, 10799, 10800, 129599, 129600]) {
    const c = calculateCycle({ epochYear: -11, elapsedYears });
    const p = c.position;
    const reconstructed = (p.yuan.indexFromEpoch - 1) * 129600 + (p.hui.indexInYuan - 1) * 10800
      + (p.yun.indexInHui - 1) * 360 + (p.shi.indexInYun - 1) * 30 + p.year.indexInShi - 1;
    assert.equal(reconstructed, elapsedYears);
    assert.equal(c.forecast, undefined);
  }
});

test('三山圣筶四位三进制遍历，灵签首尾签号与诸葛整除回卷', async () => {
  const kinds = ['yin', 'laugh', 'sacred'] as const;
  for (let index = 0; index < 81; index++) {
    const casts = [27, 9, 3, 1].map(n => kinds[Math.floor(index / n) % 3]);
    const result = await calculate('sanshan-shengbei', { ...base, sanshanShengbei: { method: 'manual', casts } });
    assert.equal(result.data.base.juNumber, index + 1);
    assert.equal(result.data.base.tripodNumber, Math.floor(index / 3) + 1);
    assert.equal(result.data.target.juNumber, result.data.base.juNumber);
  }
  for (const number of [1, 92]) {
    const result = await calculate('ssgw', { ...base, ssgw: { method: 'manual', number } });
    assert.equal(result.data.number, number);
    assert.ok(result.prompt.text.includes(result.data.poem));
  }
  for (const [numbers, expected] of [[[3, 8, 4], 384], [[7, 6, 8], 384], [[7, 6, 9], 1]] as const) {
    const result = await calculate('zhuge', { ...base, zhuge: { method: 'numbers', numbers } });
    assert.equal(result.data.number, expected);
    assert.equal(result.data.sign.number, expected);
  }
});

test('同刻起课核对小六壬步数、梅花体用、六壬月将加时和奇门顺飞', async () => {
  const small = await calculate('xiaoliuren', base);
  const mei = await calculate('meihua', base);
  const jin = await calculate('jinkoujue', base);
  const liu = await calculate('liuren', base);
  const qi = await calculate('qimen', base);
  for (const result of [small, mei, jin, liu, qi]) {
    assert.deepEqual(result.data.ganzhi, { year: '丙午', month: '癸巳', day: '甲申', hour: '庚午' });
  }
  // 三月廿四午时，月起一，日、时都从上宫重新起一。
  const s = small.data.sequence;
  assert.deepEqual([s.month.index, s.day.index, s.hour.index], [2, (2 + 23) % 6, (2 + 23 + 6) % 6]);
  // 午年七、三月、廿四、午时七，34 取兑、41 取乾，余五动。
  assert.deepEqual([mei.data.originalName, mei.data.movingYao.position, mei.data.changedName], ['泽天夬', 5, '雷天大壮']);
  for (const result of [jin, liu]) {
    assert.equal(result.data.monthLeader, '酉');
    assert.deepEqual(result.data.xunKong, ['午', '未']);
  }
  // 酉加午顺移三位。初传申，其上亥，亥上寅。
  assert.deepEqual(liu.data.threeTransmissions.map(t => t.branch), ['申', '亥', '寅']);
  assert.equal(qi.data.juShu, 1);
  assert.equal(qi.data.jiuGongGe.map(p => p.diPan.stem).join(''), '戊己庚辛壬癸丁丙乙');
});

test('命录夏令时回拨跨晚子，与终身奇门标准钟表对应同一四柱', async () => {
  const date = { year: 1990, month: 6, day: 22, timezone: 8 };
  const clock = { hour: 23, minute: 10, second: 0 };
  const lifetime = await calculate('qimen-lifetime', { ...base, gender: 'male', birth: { ...date, ...clock, hour: 22 } });
  const total = await calculate('minglu', {
    ...base, gender: 'male', birth: { ...date, applyChinaDst: true, clock: { ...clock, kind: 'exact' } },
    include: { qimenLifetime: true },
  });
  assert.deepEqual(total.data.qimenLifetime.baseChart.ganzhi, lifetime.data.baseChart.ganzhi);
  assert.equal(total.data.bazi.chart.pillars.hour.ganZhi, '癸亥');
  assert.equal(lifetime.data.baseChart.ganzhi.hour, '癸亥');
  assert.match(total.prompt.text, /中国历史夏令时回拨一小时/);
});
