import assert from 'node:assert/strict';
import test from 'node:test';
import { calculate } from '../../src/core';
import {
  YILIN_HEXAGRAM_ORDER,
  ensureYilinLoaded,
  getYilinEntry,
  normalizeYilinHexagramName,
  queryYilinEntry,
  selectLiuyaoClassics,
  selectMeihuaClassics,
} from '../../src/systems/classics/index';
import { ensureZhouyiLoaded } from '../../src/systems/zhouyi-text';
import {
  METAPHYSICS_TERMS,
  TERM_CATEGORIES,
  listTermsByCategory,
  lookupMetaphysicsTerm,
  searchMetaphysicsTerms,
} from '../../src/systems/terms';

test('《焦氏易林》覆盖 4,096 卦变林辞并支持简繁异体与全名查询', async () => {
  await ensureYilinLoaded();
  assert.equal(YILIN_HEXAGRAM_ORDER.length, 64);

  let nonEmptyCount = 0;
  for (const base of YILIN_HEXAGRAM_ORDER) {
    for (const target of YILIN_HEXAGRAM_ORDER) {
      const entry = getYilinEntry(base, target);
      assert.ok(entry && entry.text.length > 0, `${base}→${target} 应有林辞`);
      nonEmptyCount += 1;
    }
  }
  assert.equal(nonEmptyCount, 4096);

  const qianKun = queryYilinEntry('乾', '坤');
  assert.equal(qianKun.key, '乾之坤');
  assert.equal(qianKun.text, '招殃來螫害我邦國病傷手足不得安息');

  const qianQian = queryYilinEntry('乾', '乾');
  assert.equal(qianQian.key, '乾之乾');
  assert.match(qianQian.text, /^道陟多阪/);

  assert.equal(normalizeYilinHexagramName('乾为天'), '乾');
  assert.equal(normalizeYilinHexagramName('归妹'), '歸妹');
  assert.equal(normalizeYilinHexagramName('讼卦'), '訟');
  assert.equal(queryYilinEntry('乾为天', '坤为地').key, '乾之坤');

  assert.throws(() => queryYilinEntry('无效卦', '坤'), /不是有效的六十四卦名/);
  assert.throws(() => queryYilinEntry('乾', ''), /不是有效的六十四卦名/);
});

test('梅花与六爻仅在开启 includeClassics 时附带《焦氏易林》片段，默认输出不变', async () => {
  await Promise.all([ensureYilinLoaded(), ensureZhouyiLoaded()]);
  const meihuaDirect = selectMeihuaClassics({
    trigrams: ['乾'],
    relation: '体用比和',
    originalHexagram: '乾为天',
    changedHexagram: '坤为地',
  });
  assert.ok(meihuaDirect.some((item) => item.book === '焦氏易林' && item.title === '乾之坤'));

  const liuyaoDirect = selectLiuyaoClassics({
    movingCount: 1,
    originalHexagram: '乾为天',
    changedHexagram: '天风姤',
  });
  assert.ok(liuyaoDirect.some((item) => item.book === '焦氏易林' && item.title === '乾之姤'));

  const currentTime = '2025-01-01T00:00:00Z';
  const meihuaDefault = await calculate('meihua', {
    question: '合作如何',
    currentTime,
    meihua: { method: 'number', number: 135 },
  });
  assert.ok(!meihuaDefault.prompt.text.includes('焦氏易林'));

  const meihuaWithClassics = await calculate('meihua', {
    question: '合作如何',
    currentTime,
    meihua: { method: 'number', number: 135 },
    prompt: { includeClassics: true },
  });
  assert.ok(meihuaWithClassics.prompt.text.includes('《焦氏易林》'));

  const liuyaoDefault = await calculate('liuyao', {
    question: '求财如何',
    currentTime,
    liuyao: { method: 'manual', yaos: [9, 7, 7, 7, 7, 7] },
  });
  assert.ok(!liuyaoDefault.prompt.text.includes('焦氏易林'));

  const liuyaoWithClassics = await calculate('liuyao', {
    question: '求财如何',
    currentTime,
    liuyao: { method: 'manual', yaos: [9, 7, 7, 7, 7, 7] },
    prompt: { includeClassics: true },
  });
  assert.ok(liuyaoWithClassics.prompt.text.includes('《焦氏易林》'));
});

test('术数术语百科词典覆盖全站 16 个分类、零空分类且消除跨类短字误匹配', () => {
  assert.ok(METAPHYSICS_TERMS.length >= 500);
  assert.equal(TERM_CATEGORIES.length, 16);

  // 每个分类均不得为空，5 大抽牌体系单牌全覆盖
  for (const cat of TERM_CATEGORIES) {
    assert.ok(listTermsByCategory(cat).length > 0, `分类不应为空：${cat}`);
  }
  assert.ok(listTermsByCategory('塔罗').length >= 78);
  assert.ok(listTermsByCategory('雷诺曼').length >= 36);
  assert.ok(listTermsByCategory('卢恩').length >= 24);
  assert.ok(listTermsByCategory('紫微').length >= 28);
  assert.ok(listTermsByCategory('牙牌').length >= 29);

  // 修复回归：塔罗小牌不得误命中紫微「化权」或仅花色总纲
  assert.equal(lookupMetaphysicsTerm('权杖十')?.term, '权杖十');
  assert.equal(lookupMetaphysicsTerm('权杖十', { category: '塔罗' })?.term, '权杖十');
  assert.equal(lookupMetaphysicsTerm('圣杯五')?.term, '圣杯五');
  assert.equal(lookupMetaphysicsTerm('圣杯五', { category: '塔罗' })?.term, '圣杯五');

  // 分类优先防串味：同名术语按术数体系分流
  assert.equal(lookupMetaphysicsTerm('腾蛇', { category: '奇门' })?.category, '奇门');
  assert.equal(lookupMetaphysicsTerm('腾蛇', { category: '六壬' })?.category, '六壬');
  assert.equal(lookupMetaphysicsTerm('螣蛇', { category: '六爻' })?.category, '六爻');
  assert.equal(lookupMetaphysicsTerm('太阳', { category: '塔罗' })?.category, '塔罗');
  assert.equal(lookupMetaphysicsTerm('太阳', { category: '占星' })?.term, '太阳（行星）');

  // 基础与新增各系统核心术语精确查找
  assert.equal(lookupMetaphysicsTerm('甲')?.term, '甲木');
  assert.equal(lookupMetaphysicsTerm('子')?.term, '子水');
  assert.equal(lookupMetaphysicsTerm('cross')?.term, '十字架');
  assert.equal(lookupMetaphysicsTerm('【紫微星】')?.term, '紫微星');
  assert.equal(lookupMetaphysicsTerm('生年紫微星')?.term, '紫微星');
  assert.equal(lookupMetaphysicsTerm('开门', { category: '奇门' })?.category, '奇门');
  assert.equal(lookupMetaphysicsTerm('贼克课', { category: '六壬' })?.category, '六壬');
  assert.equal(lookupMetaphysicsTerm('上升点', { category: '占星' })?.category, '占星');
  assert.equal(lookupMetaphysicsTerm('罗睺', { category: '七政宿曜' })?.category, '七政宿曜');
  assert.equal(lookupMetaphysicsTerm('生气', { category: '风水' })?.category, '风水');
  assert.equal(lookupMetaphysicsTerm('生产者', { category: '人类图与玛雅' })?.category, '人类图与玛雅');
  assert.equal(lookupMetaphysicsTerm('费胡', { category: '卢恩' })?.category, '卢恩');
  assert.equal(lookupMetaphysicsTerm('不同', { category: '牙牌' })?.category, '牙牌');

  const baziTerms = listTermsByCategory('八字');
  assert.ok(baziTerms.length > 0);
  assert.ok(baziTerms.every((item) => item.category === '八字'));

  const searched = searchMetaphysicsTerms('滴天髓', { category: '八字', limit: 5 });
  assert.ok(searched.length > 0 && searched.length <= 5);
  assert.ok(searched.every((item) => item.category === '八字'));
});
