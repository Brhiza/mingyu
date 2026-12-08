import assert from 'node:assert/strict';
import test from 'node:test';
import { calculate, reprompt } from '../../src/core';
import { selectBazhaiClassics, selectZiweiClassics } from '../../src/systems/classics/index';
import { baziIndependent } from '../../src/systems/bazi';
import { baziSynastryIndependent } from '../../src/systems/bazi-synastry';
import { ziweiIndependent } from '../../src/systems/ziwei';
import { ziweiSynastryIndependent } from '../../src/systems/ziwei-synastry';
import { qizheng } from '../../src/systems/qizheng';
import { qizhengRange } from '../../src/systems/qizheng-range';

const solarBirth = {
  calendar: 'solar' as const,
  year: 1990,
  month: 5,
  day: 15,
  timezone: 8,
  clock: { kind: 'exact' as const, hour: 10, minute: 30, second: 0 },
};

const astroBirth = {
  year: 1990,
  month: 5,
  day: 15,
  hour: 10,
  minute: 30,
  second: 0,
  latitude: 31.23,
  longitude: 121.47,
  timezone: 8,
};

test('bazi 与 bazi-synastry 按需输出【典籍片段】且默认不变', async () => {
  const without = await baziIndependent({ birth: solarBirth, gender: 'male', question: '总论' });
  assert.ok(!without.prompt.text.includes('【典籍片段】'));

  const withClassics = await baziIndependent({
    birth: solarBirth,
    gender: 'male',
    question: '总论',
    prompt: { includeClassics: true },
  });
  assert.ok(withClassics.prompt.text.includes('【典籍片段】'));
  assert.ok(withClassics.prompt.text.includes('《滴天髓·论天干》'));

  const syn = await baziSynastryIndependent({
    person1: solarBirth,
    person2: solarBirth,
    question: '合盘',
    prompt: { includeClassics: true },
  });
  assert.ok(syn.prompt.text.includes('【典籍片段】'));
  assert.equal(syn.prompt.text.match(/《滴天髓·论天干》/g)?.length, 1);
});

test('ziwei 与 ziwei-synastry 按需输出【典籍片段】', async () => {
  const without = await ziweiIndependent({ birth: solarBirth, gender: 'male', question: '总论' });
  assert.ok(!without.prompt.text.includes('【典籍片段】'));

  const withClassics = await ziweiIndependent({
    birth: solarBirth,
    gender: 'male',
    question: '总论',
    prompt: { includeClassics: true },
  });
  assert.ok(withClassics.prompt.text.includes('【典籍片段】'));
  assert.ok(withClassics.prompt.text.includes('《紫微斗数全书'));

  const syn = await ziweiSynastryIndependent({
    person1: { birth: solarBirth, gender: 'male' },
    person2: { birth: solarBirth, gender: 'female' },
    question: '合盘',
    prompt: { includeClassics: true },
  });
  assert.ok(syn.prompt.text.includes('【典籍片段】'));
});

test('bazi-ziwei 与 minglu 保留可公开八字典籍、已核紫微原典与八宅释义并去重，且绝不泄露伪引文或待核内容', async () => {
  const ziweiExcerpts = selectZiweiClassics(
    ['紫微', '天机', '太阳', '武曲', '天同', '廉贞', '天府', '太阴', '贪狼', '巨门', '天相', '天梁', '七杀', '破军'],
    14,
  );
  assert.ok(ziweiExcerpts.some((item) => item.textType === 'verbatim' && item.title.startsWith('紫微')));
  assert.ok(ziweiExcerpts.every((item) => item.textType !== 'pending'));

  const bazhaiExcerpts = selectBazhaiClassics(['生气', '延年', '天医', '伏位', '绝命', '五鬼', '六煞', '祸害']);
  assert.equal(bazhaiExcerpts.length, 10);
  assert.equal(bazhaiExcerpts.filter((item) => item.textType === 'verbatim').length, 2);
  assert.equal(bazhaiExcerpts.filter((item) => item.textType === 'paraphrase').length, 8);

  const bzZw = await calculate('bazi-ziwei', {
    birth: solarBirth,
    gender: 'male',
    question: '合参',
    prompt: { includeClassics: true },
  });
  assert.ok(bzZw.prompt.text.includes('【典籍片段】'));
  assert.equal(bzZw.prompt.text.match(/《滴天髓·论天干》/g)?.length, 1);
  assert.ok(bzZw.prompt.text.includes('《穷通宝鉴'));
  assert.ok(!bzZw.prompt.text.includes('待考（未核实原典直引）'));
  assert.ok(!bzZw.prompt.text.includes('帝座高居万象尊'));

  const bzZwFollow = await reprompt({
    method: 'bazi-ziwei',
    result: JSON.parse(JSON.stringify(bzZw)),
    question: '追问合参典籍',
    prompt: { includeClassics: true },
  });
  assert.equal(bzZwFollow.prompt.text.match(/《滴天髓·论天干》/g)?.length, 1);
  assert.ok(!bzZwFollow.prompt.text.includes('帝座高居万象尊'));

  const ml = await calculate('minglu', {
    birth: solarBirth,
    gender: 'male',
    question: '命录',
    house: { kind: 'mountain', sitMountain: '壬' },
    include: { ziwei: true, bazhai: true },
    prompt: { includeClassics: true },
  });
  assert.ok(ml.prompt.text.includes('【典籍片段】'));
  assert.equal(ml.prompt.text.match(/《滴天髓·论天干》/g)?.length, 1);
  assert.ok(ml.prompt.text.includes('《穷通宝鉴'));
  assert.ok(!ml.prompt.text.includes('待考（未核实原典直引）'));
  assert.ok(!ml.prompt.text.includes('死丧重重'));
  assert.ok(!ml.prompt.text.includes('大忌大门与主卧'));

  const mlFollow = await reprompt({
    method: 'minglu',
    result: JSON.parse(JSON.stringify(ml)),
    question: '追问命录典籍',
    prompt: { includeClassics: true },
  });
  assert.equal(mlFollow.prompt.text.match(/《滴天髓·论天干》/g)?.length, 1);
  assert.ok(!mlFollow.prompt.text.includes('死丧重重'));
});

test('qizheng 与 qizheng-range 支持流派与典籍片段', async () => {
  const without = await qizheng({ birth: astroBirth, question: '本命' });
  assert.ok(!without.prompt.text.includes('【解读口径】'));
  assert.ok(!without.prompt.text.includes('【典籍片段】'));

  const withBoth = await qizheng({
    birth: astroBirth,
    question: '本命',
    prompt: { schools: ['guolao', 'qintang'], includeClassics: true },
  });
  assert.ok(withBoth.prompt.text.includes('【解读口径】'));
  assert.ok(withBoth.prompt.text.includes('果老星宗'));
  assert.ok(withBoth.prompt.text.includes('琴堂派'));
  assert.ok(withBoth.prompt.text.includes('【典籍片段】'));
  assert.ok(withBoth.prompt.text.includes('《星学大成·卷十八·三辰通载·太阳论》太阳'));
  assert.ok(withBoth.prompt.text.includes('原典节录：「太阳日宿'));

  const rangeRes = await qizhengRange({
    birth: astroBirth,
    range: { start: '1990-05-15T02:30:00Z', end: '1990-05-15T02:30:02Z' },
    question: '范围',
    prompt: { schools: ['guolao'], includeClassics: true },
  });
  assert.ok(rangeRes.prompt.text.includes('【解读口径】'));
  assert.equal(rangeRes.prompt.text.match(/【典籍片段】/g)?.length, 1);
});

test('astrolabe、astrolabe-range 与 astrolabe-synastry 规范输出编者释义典籍并拦截未分类引文，追问同样一致', async () => {
  const { formatClassicExcerpts } = await import('../../src/systems/classics/index');
  const blockedUnclassified = formatClassicExcerpts([
    { book: '四书（Tetrabiblos）', title: '未分类测试', quote: '未标注 textType 与 provenance 的测试引文。' },
  ], '典籍片段', { showEmptyNote: true, emptyNote: '当前西洋星盘暂未收录已核实底本的可公开原典引文' });
  assert.match(blockedUnclassified, /- 说明：当前西洋星盘暂未收录已核实底本的可公开原典引文/);

  const without = await calculate('astrolabe', { birth: astroBirth, question: '本命' });
  assert.ok(!without.prompt.text.includes('【典籍片段】'));

  const withClassics = await calculate('astrolabe', {
    birth: astroBirth,
    question: '本命',
    prompt: { includeClassics: true, schools: ['traditional', 'hellenistic'] },
  });
  assert.ok(withClassics.prompt.text.includes('【典籍片段】'));
  assert.match(withClassics.prompt.text, /编者释义（非原文）/);
  assert.doesNotMatch(withClassics.prompt.text, /原典节录：「/);
  assert.ok(withClassics.prompt.text.includes('《四书（Tetrabiblos）'));

  const astroFollow = await reprompt({
    method: 'astrolabe',
    result: JSON.parse(JSON.stringify(withClassics)),
    question: '追问星盘典籍',
    prompt: { includeClassics: true, schools: ['traditional'] },
  });
  assert.ok(astroFollow.prompt.text.includes('【典籍片段】'));
  assert.match(astroFollow.prompt.text, /编者释义（非原文）/);
  assert.doesNotMatch(astroFollow.prompt.text, /原典节录：「/);

  const rangeRes = await calculate('astrolabe-range', {
    birth: astroBirth,
    range: { start: '1990-05-15T02:30:00Z', end: '1990-05-15T02:30:02Z' },
    question: '范围',
    prompt: { includeClassics: true },
  });
  assert.equal(rangeRes.prompt.text.match(/【典籍片段】/g)?.length, 1);
  assert.match(rangeRes.prompt.text, /编者释义（非原文）/);

  const rangeFollow = await reprompt({
    method: 'astrolabe-range',
    result: JSON.parse(JSON.stringify(rangeRes)),
    question: '追问范围典籍',
    prompt: { includeClassics: true },
  });
  assert.match(rangeFollow.prompt.text, /编者释义（非原文）/);

  const syn = await calculate('astrolabe-synastry', {
    person1: astroBirth,
    person2: astroBirth,
    question: '合盘',
    prompt: { includeClassics: true },
  });
  assert.ok(syn.prompt.text.includes('【典籍片段】'));
  assert.match(syn.prompt.text, /编者释义（非原文）/);
  assert.doesNotMatch(syn.prompt.text, /原典节录：「/);

  const synFollow = await reprompt({
    method: 'astrolabe-synastry',
    result: JSON.parse(JSON.stringify(syn)),
    question: '追问合盘典籍',
    prompt: { includeClassics: true },
  });
  assert.match(synFollow.prompt.text, /编者释义（非原文）/);
});
