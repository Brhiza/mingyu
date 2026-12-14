import assert from 'node:assert/strict';
import test from 'node:test';
import { methodExamples } from '../../scripts/method-examples.mjs';
import { calculate, reprompt } from '../../src/core';
import { packRepromptToken } from '../../src/core/compact';
import { evaluateQizhengSchoolAlgorithms } from '../../src/systems/school-algorithms/astrology';
import { wholeSignHouse } from '../../src/systems/astronomy/circle-math';

const currentTime = '2026-06-15T04:00:00Z';
const question = '请逐项核实。';
const proof = (text: string) => {
  const section = text.split('【流派算法口径核验】')[1];
  assert.ok(section, '缺少专属证据');
  return section.split(/\n【/u)[0];
};

test('号码取卦按有效数，整除取80，牌照和一般用途独立定主数', async () => {
  const prompt = { schools: ['bagua-pairs', 'numerology-80'] };
  for (const purpose of ['plate', 'general']) {
    const result = await calculate('number-energy', { question, currentTime, value: 'A80', purpose, prompt });
    const lines = proof(result.prompt.text);
    assert.match(lines, /18×1：坎→艮，中爻、上爻变化，五鬼·廉贞/u);
    assert.match(lines, /数字和8＋字母序号和1＝9/u);
    assert.match(lines, purpose === 'general' ? /主取80，八十循环得80/u : /主取9，八十循环得9/u);
  }
  const empty = await calculate('number-energy', { question, currentTime, value: '0505', prompt });
  assert.match(proof(empty.prompt.text), /不足两个卦数，无法判断八星卦变/u);
});

test('塔罗原牌直接补选马赛、黄金黎明与韦特，正逆、牌名和编号不互换', async () => {
  const tarot = { spread: 'three', manualCards: [1, 9, 12].map(id => ({ id, reversed: id === 9 })) };
  const result = await calculate('tarot', { question, currentTime, tarot });
  const original = structuredClone(result.data);
  const prompt = { schools: ['marseille', 'golden-dawn', 'rws'] };
  const follow = await reprompt({ repromptToken: await packRepromptToken(result), question, currentTime, prompt });
  const selected = await calculate('tarot', { question, currentTime, tarot, prompt });
  assert.deepEqual(selected.data, original);
  assert.equal(follow.prompt.text, selected.prompt.text);
  const lines = proof(follow.prompt.text);
  assert.match(lines, /愚者·无号正、力量·大牌11逆、正义·大牌8正；同类相邻数序：现在→未来：11→8（降3）/u);
  assert.match(lines, /愚者 0·Aleph \(א\)·Air、力量 8·Teth \(ט\)·Leo、正义 11·Lamed \(ל\)·Libra/u);
  assert.match(lines, /韦特实抽牌号与方向：愚者·大牌0正、力量·大牌8逆、正义·大牌11正/u);
  const minor = await calculate('tarot', { question, currentTime, prompt, tarot: {
    spread: 'three', manualCards: [23, 24, 33].map(id => ({ id, reversed: false })),
  } });
  assert.match(proof(minor.prompt.text), /权杖侍者·宫廷正；同类相邻数序：过去→现在：1→2（升1）；/u);
  assert.match(proof(minor.prompt.text), /全为小牌，不附主牌字母/u);
});

test('雷诺曼互斥路线不串读，无主题牌不代设，男女牌并见均定位', async () => {
  const ask = (manualCardIds: number[]) => calculate('lenormand', {
    question, currentTime, lenormand: { spread: 'decision', manualCardIds }, prompt: { schools: ['eventline', 'significator'] },
  });
  const lines = proof((await ask([1, 2, 3, 4, 5, 6])).prompt.text);
  assert.match(lines, /A线 骑士\(#1\) → 三叶草\(#2\) → 船\(#3\) → 云\(#6\)；B线 骑士\(#1\) → 房子\(#4\) → 树\(#5\) → 云\(#6\)/u);
  assert.match(lines, /未见人物或所问主题牌/u);
  assert.match(proof((await ask([1, 28, 3, 29, 5, 6])).prompt.text), /指示牌落位：.*#28.*#29/u);
});

test('卢恩逐符方向、紫微牌四化开关、牙牌同副点数还原', async () => {
  const runes = await calculate('runes', { question, currentTime, runes: {
    spread: 'three', manualRunes: [{ id: 'fehu', reversed: true }, { id: 'sowilo' }, { id: 'tiwaz' }],
  }, prompt: { schools: ['elder-futhark', 'aettir'] } });
  assert.match(proof(runes.prompt.text), /Fehu·逆位.*Sowilo·对称正向/u);
  assert.match(proof(runes.prompt.text), /三埃特各1枚齐备均衡/u);
  const cards = await calculate('ziwei-cards', { question, currentTime, ziweiCards: {
    ...methodExamples['ziwei-cards'].ziweiCards, enableSihua: false,
  }, prompt: { schools: ['sihua-geju'] } });
  const lines = proof(cards.prompt.text);
  assert.match(lines, /关闭四化.*不补取日干；实成组合1组：紫府同会/u);
  assert.doesNotMatch(lines, /北京占日/u);
  const pair = await calculate('yapai', { question, currentTime, yapai: { spread: 'pair', manualTileIds: [2, 1] },
    prompt: { schools: ['fushu', 'xiangyi'] } });
  assert.match(proof(pair.prompt.text), /文对，未合十，无杠，去十余4/u);
  assert.match(proof(pair.prompt.text), /文2武0，红12黑12，上下同点2张/u);
});

test('黄道与地平重合时古典与现代卜卦两派均说明缺证，现代不继承古典扣分', async () => {
  const prompt = { schools: ['lilly', 'modern-horary'] };
  const result = await calculate('horary', { question, currentTime, prompt, divinationTime: '2024-01-01T00:00:00Z',
    horary: { quesitedHouse: 7, houseSystem: 'whole_sign', latitude: 66.56159081410838, longitude: 169.84873659211394 } });
  assert.equal(result.data.houseSystem, null);
  const lines = proof(result.prompt.text);
  assert.equal(lines.match(/宫制与宫主不可用/gu)?.length, 2);
  assert.doesNotMatch(lines, /雷格蒙塔努斯|量化参考/u);
  const normal = await calculate('horary', { ...methodExamples.horary, currentTime, prompt });
  const notes = proof(normal.prompt.text);
  assert.equal(notes.match(/量化参考/gu)?.length, 1);
  assert.match(notes, /月亮上一出相：.*太阳；未见月亮出座前下一入相/u);
});

test('整宫按上升星座起算，原宫制另列，夜盘固定昼式仅适用于福点', async () => {
  for (let asc = 0; asc < 12; asc++) for (let house = 1; house <= 12; house++) {
    assert.equal(wholeSignHouse((asc + house - 1) % 12, asc), house);
  }
  const base = methodExamples.astrolabe;
  const result = await calculate('astrolabe', { ...base, currentTime, birth: { ...base.birth, hour: 0 },
    options: { lotOfFortuneMode: 'ptolemy-constant' }, prompt: { schools: ['hellenistic'] } });
  const lines = proof(result.prompt.text);
  assert.match(lines, /原盘福点落位：天秤第8宫/u);
  assert.match(lines, /夜盘福点固定昼式.*精神点天秤第8宫\[夜式\]/u);
  assert.match(lines, /上升水瓶为一宫，宫主土星；太阳第4宫、月亮第12宫、福点第9宫、精神点第9宫/u);
});

test('西洋双人整宫投射、满量相位与年度采样不依赖界面明细上限', async () => {
  const result = await calculate('astrolabe-synastry', { ...methodExamples['astrolabe-synastry'], currentTime,
    syncYears: { startYear: 2024, endYear: 2026 }, options: { maxAspects: 1 },
    prompt: { schools: ['modern', 'traditional', 'hellenistic', 'timing'] } });
  const lines = proof(result.prompt.text);
  assert.match(lines, /全量跨盘相位59条，接口返回1条，省略58条/u);
  assert.match(lines, /庙旺互容1组.*第一人接纳第二人共0条、第二人接纳第一人共3条/u);
  assert.match(lines, /上升处女为一宫，第二人日月互落：太阳第12宫、月亮第6宫/u);
  assert.match(lines, /上升天秤为一宫，第一人日月互落：太阳第8宫、月亮第4宫/u);
  assert.match(lines, /无双人行运快照；年度同步：2024–2026年中3年有有效问期；按双方同时入限取38段同步窗口/u);
  assert.doesNotMatch(result.prompt.text, /本次仅静态合盘|未提供参考时刻计算动态运限/u);
});

test('宿曜旧盘无时辰补选真宿，农历凌犯期跨月，真宿同日不逆转', async () => {
  const person1 = { year: 1994, month: 9, day: 5, timezone: 8 };
  for (const [date, active] of [['06-22', false], ['06-23', true], ['07-13', true], ['07-14', true], ['07-19', true], ['07-20', false]] as const) {
    const input = { person1, currentTime: '2026-' + date + 'T04:00:00Z', question };
    const result = await calculate('suyao', input);
    assert.equal(result.data.timing.day.isRyohan, active, date);
    if (date !== '06-23') continue;
    assert.equal(result.data.timing.day.relation.isReversed, true);
    const prompt = { schools: ['sidereal', 'synastry'] };
    const follow = await reprompt({ repromptToken: await packRepromptToken(result), currentTime: input.currentTime, question, prompt });
    assert.equal(follow.prompt.text, (await calculate('suyao', { ...input, prompt })).prompt.text);
    assert.match(follow.prompt.text, /真宿流日\(轸宿\)安 · 近距离 · 传统吉象/u);
    const lines = proof(follow.prompt.text);
    assert.match(lines, /出生时刻未知，正午估算/u);
    assert.match(lines, /参考日当地正午月亮真宿轸宿，同源三九为安，不套凌犯/u);
    assert.match(lines, /未提供乙方/u);
    assert.doesNotMatch(lines, /处凌犯期内|唐密农历查表派/u);
  }
});

test('宿曜合盘农历命之星与真宿荣亲主客各自保留，演禽独立启用', async () => {
  const ask = (schools: string[]) => calculate('suyao', { ...methodExamples.suyao, currentTime, question: '我们合作如何？', prompt: { schools } });
  const lunar = (await ask(['lunar'])).prompt.text;
  assert.doesNotMatch(lunar, /真宿流日\(/u);
  const sidereal = (await ask(['sidereal'])).prompt.text;
  assert.match(sidereal, /恒星（甲亲方 × 乙荣方）：荣亲/u);
  assert.doesNotMatch(sidereal, /合参仍以农历查表定主关系|命之星主思维同频/u);
  const dual = (await ask(['sidereal', 'lunar', 'synastry', 'yanqin'])).prompt.text;
  assert.match(dual, /农历（甲命方 × 乙命方）：命之星.*恒星（甲亲方 × 乙荣方）：荣亲/u);
  assert.match(dual, /参考日当地正午月亮真宿觜宿，同源三九为衰，乙方同刻为荣/u);
  assert.match(dual, /出生值日：甲翼火蛇（蛇·土），乙箕水豹（豹·金）/u);
  assert.match(dual, /出生演禽值日/u);
});

test('古典历轮校准与十三月亮闰日分支分开，双人午前午后均有神谕', async () => {
  const prompt = { schools: ['oracle', 'classic-calendar', 'dreamspell'] };
  const result = await calculate('maya', { question, currentTime, person1: { year: 2012, month: 12, day: 21 }, prompt });
  assert.match(proof(result.prompt.text), /2456283－584283＝1872000日，长纪历 13\.0\.0\.0\.0，历轮 4 Ahau 3 K’ank’in/u);
  const pair = await calculate('maya', { question, currentTime, prompt,
    person1: { year: 2000, month: 2, day: 29 }, person2: { year: 2004, month: 2, day: 29 } });
  const lines = proof(pair.prompt.text);
  for (const kin of [211, 212, 111, 112]) assert.ok(lines.includes(`${kin}＋${261 - kin}＝261`));
  assert.match(lines, /甲方 2000-02-29：JDN 2451604/u);
  assert.match(lines, /乙方 2004-02-29：JDN 2453065/u);
});

test('果老流派核验对五星同逆的反例逐星计数，不用明细条数限制计分', async () => {
  const { data } = await calculate('qizheng', { ...methodExamples.qizheng, currentTime });
  const chart = structuredClone(data);
  const five = chart.stars.filter(star => /辰星|太白|荧惑|岁星|镇星/u.test(star.name));
  assert.equal(five.length, 5);
  for (const star of five) star.retrograde = true;
  const [item] = evaluateQizhengSchoolAlgorithms(chart, ['guolao']);
  const risks = item.structuredVerdict!.riskSignals;
  for (const star of five) assert.ok(risks.some(line => line.startsWith(star.name + '[逆')), star.name);
});

test('印占按七曜实际D9落座核落陷，双重过境须含运主，五要历不得漏月宿', async () => {
  const sample = methodExamples.vedic;
  const natal = await calculate('vedic', {
    ...sample, birth: { ...sample.birth, day: 1 }, prompt: { schools: ['parashari'] },
  });
  assert.equal(natal.data.grahas.jupiter.d9SignIndex, 9);
  assert.ok(!natal.data.vargottama.matches.some(m => m.key === 'jupiter'));
  const lines = proof(natal.prompt.text);
  assert.match(lines, /七曜D9落陷：木星摩羯座/);
  assert.match(lines, /五要历\(Panchanga\).*月宿.*足｜常瑜伽.*｜半月相/);
  assert.doesNotMatch(lines, /整体稳健/);
  const timing = await calculate('vedic', {
    ...sample, referenceTime: '2027-06-15T00:00:00Z', prompt: { schools: ['timing'] },
  });
  const targets = timing.data.gochara.dasha.doubleTransitTargets;
  assert.ok(!targets.houses.some(h => h.active));
  for (const target of [targets.maha, targets.antar]) {
    assert.equal(target?.aspectFromSaturn, 10);
    assert.equal(target?.aspectFromJupiter, 7);
  }
  assert.match(proof(timing.prompt.text), /木土双重过境照临：大运主星罗睺、分运主星月亮/);
});

test('合盘行运全量用两组黄经独立复算，初排与追问区分全量、快照上限和本段展示', async () => {
  const initial = await calculate('astrolabe-synastry', {
    ...methodExamples['astrolabe-synastry'], question, currentTime, referenceTime: '2026-01-15T04:00:00Z',
    syncYears: { startYear: 2026, endYear: 2026 }, prompt: { schools: ['timing'] },
  });
  const { transits, settings, charts } = initial.data;
  assert.ok(transits);
  const counts = [charts.person1, charts.person2].map(chart => {
    const points = [...chart.points, ...chart.angles, ...chart.derived].filter(point => settings.points.includes(point.id));
    return transits.skyPoints.flatMap(body => [...new Set(points.filter(point => {
      const distance = Math.abs(body.longitude - point.longitude);
      const shortArc = Math.min(distance, 360 - distance);
      return [0, 60, 90, 120, 180].some(angle => Math.abs(shortArc - angle) <= 3);
    }).map(point => ({ desc: 'asc', ic: 'mc', south_node: 'true_node' } as Record<string, string>)[point.id] ?? point.id))]).length;
  });
  assert.deepEqual(counts, [26, 12]);
  assert.equal(transits.toPerson1.length, 20);
  assert.equal(transits.toPerson2.length, 12);
  const text = initial.prompt.text;
  assert.match(text, /全量26条，返回并列前20条/);
  assert.match(text, /同刻行运全量：第一人26条、第二人12条/);
  assert.match(text, /2026年（同引动：.*全量15、返回8、列5.*全量17、返回8、列5/);
  const follow = await reprompt({ repromptToken: await packRepromptToken(initial), question, currentTime });
  assert.equal(follow.prompt.text, text);
});

test('静态合盘不补行运；缺失完整证据拒绝，显式推运参考时刻优先于追问时钟', async () => {
  const method = 'astrolabe-synastry';
  const sample = methodExamples[method];
  const request = { method, question, currentTime: '2029-01-01T00:00:00Z', prompt: { schools: ['timing'] } };
  const natal = await calculate(method, { ...sample, currentTime, question });
  const fresh = await reprompt({ ...request, result: natal });
  assert.match(fresh.prompt.text, /本次仅静态合盘，不推断具体应期/);
  const timed = await calculate(method, { ...sample, question, currentTime, referenceTime: '2026-01-15T04:00:00Z' });
  const old = JSON.parse(JSON.stringify(timed));
  delete old.data.scores;
  delete old.data.composite.patterns;
  old.data.limitations[2] = '守护互溶只判定不同古典七政交换入庙；单向接纳须伴随已命中相位，按入庙或曜升判断，基于全部命中相位而非截断列表。';
  const full = await reprompt({ ...request, result: timed });
  await assert.rejects(reprompt({ ...request, result: old }));
  await assert.rejects(async () => reprompt({ ...request, repromptToken: await packRepromptToken(old) }));
  for (const original of [{ result: structuredClone(timed) }, { repromptToken: await packRepromptToken(timed) }]) {
    const reply = await reprompt({ ...request, ...original });
    assert.equal(reply.prompt.text, full.prompt.text);
    assert.match(reply.prompt.text, /同刻行运全量：第一人26条、第二人12条/);
  }
  old.data = structuredClone(timed.data);
  const replay = () => reprompt({ ...request, result: old });
  old.data.transits.toPerson1.pop();
  await assert.rejects(replay());
  delete old.data.input.referenceTime;
  await assert.rejects(replay());
  delete old.data.input;
  await assert.rejects(replay());
});
