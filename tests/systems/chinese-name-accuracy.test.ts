import assert from 'node:assert/strict';
import test from 'node:test';
import { calculate } from '../../src/core';
import { loadCharacterDictionary, lookupCharacters, searchCharacters } from '../../src/systems/characters';

test('姓名分析使用独立字头的笔画并保留王姓四画', async () => {
  for (const [fullName, tian, zong] of [
    ['王安', 5, 10], ['曹安', 12, 17], ['岳安', 9, 14], ['朴安', 7, 12],
    ['万安', 4, 9], ['萬安', 16, 21], ['蘇安', 23, 28],
  ] as const) {
    const { data } = await calculate('chinese-name', { question: '核对五格', fullName });
    assert.equal(data.analysis.rawGrids.tian, tian, fullName);
    assert.equal(data.analysis.rawGrids.zong, zong, fullName);
  }
  const { data } = await calculate('chinese-naming', { question: '起名', surname: '蘇', limit: 1 });
  assert.equal(data.candidates[0].analysis.rawGrids.tian, 23);
});

test('字库按字头返回笔画、部首和原文，範可筛选并带释义', async () => {
  const { characters } = await lookupCharacters('王曹珉璇狍肷岳嶽朴樸万萬苏蘇簡標親範', true);
  assert.deepEqual(characters.map(({ detail }) => detail?.kangxiStrokes),
    [4, 11, 10, 16, 9, 10, 8, 17, 6, 16, 3, 15, 22, 22, 18, 15, 16, 15]);
  const byChar = Object.fromEntries(characters.map(({ char, detail }) => [char, detail]));
  assert.equal(byChar.苏?.traditional, '蘇');
  for (const [char, volume, section] of [
    ['朴', '辰集中', '木字部'], ['樸', '辰集中', '木字部'],
    ['万', '子集上', '一字部'], ['萬', '申集上', '艸字部'], ['蘇', '申集上', '艸字部'],
    ['簡', '未集上', '竹字部'], ['標', '辰集中', '木字部'],
    ['親', '酉集上', '見字部'], ['範', '未集上', '竹字部'],
  ] as const) {
    const detail = byChar[char];
    assert.equal(detail?.kangxiVolume, volume, char);
    assert.equal(detail.kangxiSection, section, char);
    assert.ok(detail.kangxiText?.startsWith(`【${volume}】【${section}】 ${char} `), char);
    assert.ok(detail.definition, char);
  }
  assert.doesNotMatch(byChar.万?.kangxiText ?? '', /\n（萬）/);
  assert.equal(byChar.親?.radical, '见');
  const dictionary = await loadCharacterDictionary();
  assert.equal(dictionary.recordId('範'), 9850);
  assert.deepEqual(new Set(dictionary.searchOrder), new Set(Object.values(dictionary.glyphs)));
  const { items } = await searchCharacters({ strokes: 15, radical: '竹', pinyin: 'fan', commonOnly: false });
  assert.ok(items.some((detail) => detail.char === '範' && detail.definition));
});

test('姓名分析与起名按范、範和蘢的准确字头取康熙笔画', async () => {
  const question = '按康熙笔画核对五格';
  for (const [fullName, rawGrids] of [
    ['范冰冰', { tian: 12, ren: 17, di: 12, wai: 7, zong: 23 }],
    ['範冰冰', { tian: 16, ren: 21, di: 12, wai: 7, zong: 27 }],
    ['李蘢', { tian: 8, ren: 30, di: 24, wai: 2, zong: 30 }],
  ] as const) {
    const { data } = await calculate('chinese-name', { question, fullName });
    assert.deepEqual(data.analysis.rawGrids, rawGrids);
  }
  const { data } = await calculate('chinese-naming', { question, surname: '范', limit: 1 });
  assert.equal(data.candidates[0].analysis.rawGrids.tian, 12);
});

test('手动五行覆盖八字喜用，用字与人格总格采用同一口径', async () => {
  const input = {
    question: '名字用字是否补益喜用？', fullName: '李清海',
    birth: { year: 1990, month: 7, day: 12, timezone: 8, clock: { kind: 'exact', hour: 12, minute: 0, second: 0 } },
  } as const;
  const automatic = await calculate('chinese-name', input);
  assert.match(automatic.prompt.text, /名字补益喜用：清（水）、海（水）/);
  const manual = await calculate('chinese-name', { ...input, preferredElements: ['木'] });
  assert.equal(manual.data.preference.source, '用户指定');
  assert.deepEqual(manual.data.analysis.preferredElements, ['木']);
  assert.deepEqual(manual.data.analysis.elementMatches, []);
  assert.match(manual.prompt.text, /名字补益喜用：无/);
  assert.doesNotMatch(manual.prompt.text, /(?:人|总)格水合喜用/);
});
