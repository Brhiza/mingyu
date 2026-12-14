import assert from 'node:assert/strict';
import test from 'node:test';
import { calculate, reprompt } from '../../src/core';
import { inferFortuneScope, requestedFortuneDates } from '../../src/router-model/fortune-scope';
import { methodExamples } from '../../scripts/method-examples.mjs';
import { YAPAI_TILES } from '../../src/systems/yapai-meta';
import { evaluateYapaiPair } from '../../src/systems/yapai/pair';

const currentTime = '2026-02-03T16:05:00Z'; // 北京 2 月 4 日 00:05，尚未交立春。
const question = '核对取法';
const ymd = (year: number, month: number, day: number) => ({ year, month, day });
const chart = <M extends keyof typeof methodExamples>(method: M, input: object = {}) =>
  calculate(method, { ...methodExamples[method], currentTime, ...input });

test('相对日期并列与连续跨年，星期按周一对齐；并列日可承接闰年二月', () => {
  const scope = (text: string) => inferFortuneScope(text, 2026, ymd(2026, 12, 31));
  assert.deepEqual(scope('昨日、今日和明日').dates, [ymd(2026,12,30), ymd(2026,12,31), ymd(2027,1,1)]);
  assert.deepEqual(scope('前天到后天').dates, [ymd(2026,12,29), ymd(2026,12,30), ymd(2026,12,31), ymd(2027,1,1), ymd(2027,1,2)]);
  assert.deepEqual(scope('先天后天八卦').dates, []);
  assert.deepEqual(scope('上周三').anchorDate, ymd(2026,12,23));
  assert.deepEqual(scope('下周末').dates, [ymd(2027,1,9), ymd(2027,1,10)]);
  assert.deepEqual(scope('2028年2月27日、28日和29日').dates, [ymd(2028,2,27), ymd(2028,2,28), ymd(2028,2,29)]);
  assert.deepEqual(scope('2030年公历五月').explicitMonths, [{ year: 2030, month: 5 }]);
});

test('相对日与明示日期只在并列或连续时合并，整月逐日只给真实目标日', () => {
  const scope = (question: string) => inferFortuneScope(question, 2026, ymd(2026, 2, 3));
  const days = (...values: number[]) => values.map(day => ymd(2026, 2, day));
  const actual = (question: string) => requestedFortuneDates(scope(question));
  assert.deepEqual(actual('今天和2月5日'), days(3, 5));
  assert.deepEqual(actual('今天到2月5日'), days(3, 4, 5));
  assert.deepEqual(actual('今明后三天'), days(3, 4, 5));
  assert.deepEqual(actual('今天咨询2026年2月5日的运势'), days(5));
  assert.deepEqual(actual('比较2月4日和2月5日，下周三再评估'), days(4, 5));
  assert.deepEqual(actual('2月5日，明天再核对'), days(5));
  assert.deepEqual(actual('2月5日，明天，哪一天更好？'), days(5, 4));
  assert.deepEqual(actual('今天到2026年农历正月初一'), Array.from({ length: 15 }, (_, i) => ymd(2026, 2, i + 3)));
  assert.deepEqual(actual('这周三和下周五'), days(4, 13));
  assert.deepEqual(actual('明天到周末'), days(4, 5, 6, 7, 8));
  assert.deepEqual(actual('周末'), days(7, 8));
  assert.deepEqual(actual('明天'), days(4));
  assert.deepEqual(actual('这几天'), []);
  assert.deepEqual(actual('2028年2月全月逐日'), Array.from({ length: 29 }, (_, i) => ymd(2028, 2, i + 1)));
  assert.deepEqual(requestedFortuneDates(inferFortuneScope('今天和1月3日', 2026, ymd(2026, 12, 31))),
    [ymd(2026, 12, 31), ymd(2027, 1, 3)]);
});

test('跨立春分日提问不取相邻日作证，梅花、五运与奇门终身各自核定目标', async () => {
  const args = { currentTime: '2026-02-03T12:00:00+08:00', question: '今天和2月5日' };
  const plum = await chart('meihua', args);
  assert.match(plum.prompt.text, /2026\/2\/3至2026\/2\/3：己丑.*2026\/2\/5至2026\/2\/5：庚寅/);
  const wuyun = await chart('wuyun-liuqi', { ...args, wuyun: { year: 2026 } });
  assert.match(wuyun.prompt.text, /所问公历：2026-02-03、2026-02-05。/);
  const lifetime = await chart('qimen-lifetime', args);
  assert.match(lifetime.prompt.text, /流月（十二节.*2026-02-03 00:00:00.*己丑月.*2026-02-05 00:00:00.*庚寅月/);
  const span = await reprompt({ method: 'meihua', result: plum, question: '今天到2月5日', currentTime: args.currentTime });
  assert.match(span.prompt.text, /2026\/2\/3至2026\/2\/5：己丑.*2026-02-04T04:02:08立春起庚寅/);
});

test('五运六气按实际春分秒定位今日，问整日保留双步；梅花明日跨立春保留两段月令', async () => {
  for (const [time, step] of [['2026-03-20T14:45:58Z', '初之气'], ['2026-03-20T14:45:59Z', '二之气']]) {
    const pre = await chart('wuyun-liuqi', {
      question: '今日', wuyun: { year: 2026 }, currentTime: time, prompt: { topicId: 'timing' },
    });
    assert.match(pre.prompt.text, new RegExp('当令坐标（2026-03-20）[^；\\n]+' + step));
    assert.match(pre.prompt.text, /所问时段：初之气.*二之气/);
    const next = await reprompt({ method: 'wuyun-liuqi', result: pre, question: '明天', currentTime: time });
    assert.match(next.prompt.text, /所问公历：2026-03-21/);
    assert.match(next.prompt.text, /所问时段：二之气/);
    assert.doesNotMatch(next.prompt.text, /所问时段：初之气/);
  }
  const plum = await chart('meihua', { currentTime: '2026-02-03T12:00:00Z', question: '明天如何' });
  assert.match(plum.prompt.text, /2026\/2\/4至2026\/2\/4：己丑.*2026-02-04T04:02:08立春起庚寅/);
});

test('随机入口所选太乙按北京时间跨年，年计七十二局与皇极三十年各守起止', async () => {
  for (const [at, year] of [['2025-12-31T15:59:59Z', 2025], ['2025-12-31T16:00:00Z', 2026]] as const) {
    const random = await chart('random-divination', { currentTime: at, methods: ['taiyi'] });
    const direct = await chart('taiyi', { currentTime: at, taiyi: { scope: 'year', year } });
    assert.equal(random.data.selectedMethod, 'taiyi');
    assert.deepEqual(random.data.result.data, direct.data);
    assert.equal(direct.data.chart.bureau, (year - 1900) % 72 + 1); // 1900 为阳遁一局
    const ask = await reprompt({ method: 'random-divination', result: random, currentTime: at, question });
    const selected = await chart('taiyi', { currentTime: at, question, taiyi: { scope: 'year', year } });
    assert.equal(ask.prompt.text, selected.prompt.text);
  }
  for (const year of [2043,2044]) {
    const { position, progress } = (await chart('huangji-jingshi', { huangji: { mode: 'year', year } })).data.chart;
    assert.equal(position.year.indexInShi, year === 2043 ? 30 : 1);
    assert.equal(progress.shi.nextCycleStartYear, year === 2043 ? 2044 : 2074);
  }
});

test('奇门终身局回到出生时刻同法同局；两壬与小六壬早子时按原口径', async () => {
  const lifetime = await chart('qimen-lifetime');
  const same = await chart('qimen', { currentTime: '1990-05-15T06:30:00Z' });
  assert.equal(lifetime.data.basis.birthTimestamp, Date.parse('1990-05-15T06:30:00Z'));
  assert.deepEqual(same.data.jiuGongGe, lifetime.data.baseChart.jiuGongGe);
  const first = (await chart('jinkoujue')).data, second = (await chart('liuren')).data;
  for (const d of [first, second]) {
    assert.equal(d.ganzhi.day, '己酉');
    assert.deepEqual(d.xunKong, ['寅','卯']); // 甲辰旬
    assert.equal(d.monthLeader, '子');
    assert.equal(d.divinationBranch, '子');
  }
  assert.ok(second.heavenlyPlate.every(item => item.under === item.branch));
  for (const [rule, palace] of [['common',3],['duoneng',4]] as const) {
    const d = (await chart('xiaoliuren', { xiaoliuren: { rule } })).data;
    assert.deepEqual([d.lunarMonth,d.lunarDay,d.hourIndex], [12,17,0]);
    assert.equal(d.primary.index, palace); // 12+17+1−2=28，从1起，隔宫多一步
  }
});

test('周易纯乾六爻皆动之坤，签筶分别按原签序、三进位与三字笔画取数', async () => {
  const six = (await chart('liuyao', { liuyao: { method:'manual', yaos:[9,9,9,9,9,9] } })).data;
  assert.deepEqual([six.originalName, six.changedName], ['乾为天', '坤为地']);
  assert.deepEqual(six.changingYaos.map(y => y.position), [1,2,3,4,5,6]);
  const yi = (await chart('zhouyi')).data.result;
  assert.equal(yi.kind, 'hexagram');
  assert.equal(yi.hexagram.name, six.originalName);
  assert.equal(yi.hexagram.yaos[0].yaoCi, '潜龙勿用');
  const sign = await chart('ssgw', { ssgw: { method:'manual', number:92 } });
  assert.equal(sign.data.draw.poolSize, 92);
  assert.equal(sign.data.number, 92);
  assert.ok(sign.prompt.text.includes(sign.data.poem));
  const cups = (await chart('sanshan-shengbei')).data;
  assert.deepEqual([cups.base.juNumber, cups.target.juNumber], [2*27 + 1*9 + 2*3 + 2 + 1,81]);
  const zhuge = (await chart('zhuge')).data;
  assert.deepEqual(zhuge.strokes, [8,11,8]);
  assert.equal(zhuge.number, 818 - 384*2);
});

test('夹数保留原位，车牌序号、普通数字与展开后的磁场序列各自独立', async () => {
  const plate = (await chart('number-energy', { value: 'B0501Z00', purpose: 'plate' })).data;
  assert.equal(plate.primaryIndex, 2+5+1+26);
  assert.equal(plate.energySequence, '205012600');
  assert.deepEqual(plate.energyPairs.map(p => [p.pair, p.span]), [['21','20501'], ['12','12'], ['26','26']]);
  assert.deepEqual(plate.modifiers.map(m => m.placement), ['组内','组内','组内','尾部','尾部']);
  assert.match(plate.magneticChain.tailVerdict, /26落延年.*尾0/);
  const text = '987654321001234567890123456789';
  // 10000 能整除 80，末四位即可独立复核超安全整数的循环余数。
  const ordinary = (await chart('number-energy', { value: text, purpose: 'general' })).data;
  assert.equal(ordinary.primaryIndex, 6789 % 80);
});

test('塔罗大/小牌混排与逆位顺序，雷诺曼蛇形编号仍按落点格位', async () => {
  const cards = [1,22,78].map((id, i) => ({ id, reversed: i !== 1 }));
  const tarot = await chart('tarot', { tarot: { spread: 'three', manualCards: cards } });
  assert.deepEqual(tarot.data.cards.map(c => [c.name,c.reversed]), [['愚者',true],['世界',false],['钱币国王',true]]);
  const replay = await reprompt({ method:'tarot', result:tarot, question:'工作', currentTime });
  assert.match(replay.prompt.text, /愚者.*逆位[^]*世界.*正位[^]*钱币国王.*逆位/);
  const ids = [1,2,3,6,5,4,7,8,9];
  const lenormand = await chart('lenormand', { lenormand: { spread:'nine', manualCardIds:ids } });
  assert.deepEqual(lenormand.data.cards.map(c => [c.id,c.row,c.column]),
    [[1,1,1],[2,1,2],[3,1,3],[6,2,1],[5,2,2],[4,2,3],[7,3,1],[8,3,2],[9,3,3]]);
});

test('三十二张牙牌全部496种双牌，文武至尊与天地杠分型，互换不改变结论', () => {
  const types = new Map<string, number>();
  for (const a of YAPAI_TILES) for (const b of YAPAI_TILES) if (a.id < b.id) {
    const pair = evaluateYapaiPair([a, b]);
    assert.deepEqual(pair, evaluateYapaiPair([b, a]));
    const total = a.topPip + a.bottomPip + b.topPip + b.bottomPip;
    assert.equal(pair.tenCount * 10 + pair.remainderPips, total);
    assert.equal(pair.isHeShi, total % 10 === 0);
    assert.equal(a.redPips + a.blackPips + b.redPips + b.blackPips, total);
    types.set(pair.nameZh, (types.get(pair.nameZh) ?? 0) + 1);
  }
  assert.deepEqual(Object.fromEntries(types), {
    文对: 11, 杂九对: 1, 杂八对: 1, 杂七对: 1, 杂五对: 1, 至尊对: 1,
    天杠: 8, 地杠: 8, 合十: 32, 点数合参: 432,
  });
});

test('卢恩对称符无倒置，紫微牌手定乙干与占时己干分列，双天牌同型异号可成对', async () => {
  const gebo = (reversed: boolean) => chart('runes', { runes: { spread:'single', manualRunes:[{id:'gebo',reversed}] } });
  assert.match((await gebo(false)).prompt.text, /Gebo.*对称无逆位/);
  await assert.rejects(() => gebo(true), /不可逆|无逆位/);
  const single = { spread:'single', manualCardIds:['ziwei'] };
  const automatic = (await chart('ziwei-cards', { ziweiCards: single })).data;
  const manual = await chart('ziwei-cards', { ziweiCards: { ...single, siHuaStem:'乙' } });
  assert.equal(automatic.siHuaStem, '己');
  assert.ok(!automatic.drawn[0].siHua);
  assert.equal(manual.data.drawn[0].siHua, '化科');
  assert.match(manual.prompt.text, /乙（手定）.*紫微化科/);
  const pair = await chart('yapai', { yapai: { spread: 'pair', manualTileIds:[1,2] } });
  assert.deepEqual([pair.data.redPips,pair.data.blackPips,pair.data.totalPips], [12,12,24]);
  assert.equal(pair.data.groups[0].result.nameZh, '文对');
  assert.match(pair.prompt.text, /文对/);
});

test('命录与玛雅独立按钟表半日划定闰日候选，不填时分，不用校正后的真太阳时支', async () => {
  const birthday = ymd(2000,2,29);
  const person = { ...birthday, timezone:8 };
  const include = { maya:true, ziwei:false, bazhai:false, astrolabe:false };
  for (const index of [0,5,6,7,12]) {
    const birth = { ...person, clock:{kind:'shichen',index}, timeStandard:'true-solar', longitude:75 };
    const book = await chart('minglu', { birth, include });
    const single = await chart('maya', { person1: { ...person, shichenIndex:index } });
    const expected = index === 6 ? [211,212] : [index < 6 ? 211 : 212];
    for (const data of [book.data.maya!,single.data]) {
      assert.deepEqual(data.natalKinCandidates?.map(item => item.kin) ?? [data.kin], expected);
      assert.equal(data.input.person1.hour, undefined);
      assert.equal(data.input.person1.shichenIndex, index);
    }
    assert.ok(book.prompt.text.includes(single.data.hunabKuNote!));
    assert.ok(book.data.markdown.includes(single.data.hunabKuNote!));
    if (index === 6) {
      assert.match(book.prompt.text, /午前候选·Kin 211/);
      assert.match(book.prompt.text, /正午起：主印记 Kin 212/);
    }
    const followup = await reprompt({ method:'maya', result:single, currentTime, question:'今年', prompt:{schools:['dreamspell','oracle']} });
    for (const kin of expected) assert.ok(followup.prompt.text.includes('Kin ' + kin));
  }
  await assert.rejects(() => chart('maya', { person1:{...person, shichenIndex:6, hour:11} }), /择一/);
});
