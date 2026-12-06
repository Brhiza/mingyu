import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { calculate } from '../../src/core';
import type { RawCharacterIndex } from '../../src/data/loaders/character-data';
import { loadCharacterDictionary, lookupCharacters, searchCharacters } from '../../src/systems/characters';
import { chineseNaming } from '../../src/systems/chinese-naming';
import { evaluateStrokeScore, getSurnameReading, splitSurname } from '../../src/systems/naming-foundation';

const question = '核对姓名与字库资料。';

test('拼音搜索兼容 ɑ、ɡ 及其声调形式', async () => {
  const dictionary = await loadCharacterDictionary();
  for (const [pinyin, char] of [
    ['ba', '扒'], ['zhan', '蘸'], ['gun', '衮'], ['qiang', '羟'], ['hang', '颃'],
    ['ying', '颍'], ['zhai', '瘵'], ['ta', '遢'], ['sang', '颡'],
  ]) {
    const id = dictionary.recordId(char)!;
    assert.ok(dictionary.searchReadings(id).includes(pinyin), char);
    const result = await searchCharacters({ pinyin, strokes: dictionary.detailAt(id).kangxiStrokes, commonOnly: false });
    assert.ok(result.items.some((item) => item.char === char), char);
  }
  for (const [pinyin, char] of [['Bɑ̌3', '扒'], ['ꞬǓN3', '衮'], ['QIǍNɡ3', '羟']]) {
    const result = await searchCharacters({ pinyin, commonOnly: false, limit: 100 });
    assert.ok(result.items.some((item) => item.char === char), pinyin);
  }
});

test('单字起名按全量候选的最终分取前 N 名', async () => {
  const input = { surname: '舒', givenNameLength: 1, question } as const;
  const result = await calculate('chinese-naming', { ...input, limit: 50 });
  const candidates = result.data.candidates.map(({ fullName }) => fullName);
  assert.equal(candidates.length, 50);
  assert.ok(candidates.includes('舒巴'));
  const short = await calculate('chinese-naming', { ...input, limit: 15 });
  assert.deepEqual(short.data.candidates.map(({ fullName }) => fullName), candidates.slice(0, 15));
  assert.equal(result.data.selectedCharacters.length, 80);
  assert.ok(result.data.candidates.every(({ givenName }) => result.data.selectedCharacters.includes(givenName)));

  type Row = RawCharacterIndex['records'][number];
  const row = (char: string, strokes: number, radical: string, pinyin: string): Row =>
    [char, char, char, strokes, radical, '水', pinyin, strokes, strokes, '独体', null, null, true];
  const fillers = Array.from({ length: 90 }, (_, offset) => String.fromCodePoint(0x3400 + offset));
  const run = (fillerStrokes: number, fillerRadical: string, fillerReading: string) => {
    const records = [row('舒', 12, '口', 'shū'), ...fillers.map((char) => row(char, fillerStrokes, fillerRadical, fillerReading)),
      row('巴', 4, '口', 'bā')];
    const glyphs = Object.fromEntries(records.map(([char], id) => [char, id]));
    const searchOrder = records.slice(1).map((_, index) => index + 1);
    return chineseNaming({ ...input, limit: 1 }, async () => ({}), async () => ({ index: { glyphs, records }, searchOrder }));
  };
  assert.equal(evaluateStrokeScore([12], [4]) - evaluateStrokeScore([12], [12]), 3);
  const grids = await run(12, '木', 'bā');
  assert.equal(grids.data.candidates[0].fullName, '舒巴');
  const homophones = await run(4, '口', 'shū');
  assert.equal(homophones.data.candidates[0].fullName, '舒巴');
});

test('单姓读音与复姓拆分、分析和起名共享字形归一', async () => {
  for (const [surname, reading] of [['谌', 'shèn、chén'], ['諶', 'shèn、chén'], ['卜', 'bǔ'], ['覃', 'qín']]) {
    assert.equal(getSurnameReading([surname], 0), reading);
    const result = await calculate('chinese-name', { fullName: surname + '安', question });
    assert.equal(result.data.analysis.chars[0].surnameReading, reading);
  }
  for (const [surname, readings] of [
    ['尉遲', ['yù', 'chí']], ['鍾離', ['zhōng', 'lí']], ['锺离', ['zhōng', 'lí']], ['澹臺', ['tán', 'tái']],
  ] as const) {
    assert.equal(splitSurname(surname + '安').surname, surname);
    assert.deepEqual([...surname].map((_, index) => getSurnameReading([...surname], index)), readings);
    const analyzed = await calculate('chinese-name', { fullName: surname + '安', question });
    const generated = await calculate('chinese-naming', { surname, givenNameLength: 1, generationCharacter: '安', question });
    for (const analysis of [analyzed.data.analysis, generated.data.candidates[0].analysis]) {
      assert.equal(analysis.surname, surname);
      assert.equal(analysis.given, '安');
      assert.deepEqual(analysis.chars.filter((char) => char.isSurname).map((char) => char.surnameReading), readings);
    }
  }
  assert.equal(splitSurname('澹檯安').surname, '澹');
  assert.equal(getSurnameReading(['澹', '檯'], 0), undefined);
  const analyzed = await calculate('chinese-name', { fullName: '澹檯安', question });
  assert.equal(analyzed.data.analysis.given, '檯安');
});

test('笔画修订保留既有字目数量、排序文件和诸葛取数', async () => {
  const dictionary = await loadCharacterDictionary();
  const expected = { 王: 4, 卜: 2, 扎: 5, 捻: 12, 涌: 11, 沓: 8, 憷: 17, 苘: 11, 莜: 13, 攥: 24,
    咸: 9, 鹹: 20, 药: 19, 藥: 19, 葯: 15, 脏: 24, 臟: 24 };
  for (const [char, strokes] of Object.entries(expected)) {
    assert.equal(dictionary.metadata(char)?.kangxiStrokes, strokes, char);
  }
  assert.equal(dictionary.rows.length, 9947);
  assert.equal(dictionary.recordId('咸'), 3602);
  assert.notEqual(dictionary.recordId('咸'), dictionary.recordId('鹹'));
  const order = readFileSync(new URL('../../src/data/characters/search-order.json', import.meta.url));
  assert.equal(createHash('sha256').update(order).digest('hex'), '92485af19c68f832fc2e30cf0b19531f805f060f791caa6a166a4a8c5c08aa39');
  assert.equal(dictionary.searchOrder.at(-1), dictionary.recordId('鹹'));
  assert.deepEqual(new Set(dictionary.searchOrder), new Set(Object.values(dictionary.glyphs)));
  const result = await searchCharacters({ pinyin: 'bo', strokes: 2, commonOnly: false });
  assert.ok(result.items.some((item) => item.char === '卜'));
  const salty = await searchCharacters({ pinyin: 'xian', strokes: 20, commonOnly: false });
  assert.ok(salty.items.some((item) => item.char === '鹹'));
  const zhuge = await calculate('zhuge', { zhuge: { text: '卜王咸' }, question });
  assert.deepEqual(zhuge.data.strokes, [2, 4, 20]);
});

test('纠正错配原文并分开咸鹹、藥葯的字义', async () => {
  const dictionary = await loadCharacterDictionary();
  for (const [char, id] of [['开', 1836], ['沪', 2712], ['历', 3015], ['镚', 9087], ['茍', 5509], ['苟', 1438]] as const) {
    assert.equal(dictionary.recordId(char), id);
  }
  const { characters, unknownCharacters } = await lookupCharacters('開滬曆鏰茍苟咸鹹药藥葯脏臟', true);
  assert.deepEqual(unknownCharacters, []);
  const byChar = Object.fromEntries(characters.map(({ char, detail }) => [char, detail]));
  const reference = (char: string) => (byChar[char] as { kangxiText: string | null }).kangxiText;
  for (const [char, headword, body] of [
    ['開', '門字部', '苦哀切'], ['滬', '水字部', '列竹於海澨曰滬'], ['曆', '日字部', '曆象日月星辰'],
    ['茍', '艸字部', '紀力切'], ['苟', '艸字部', '古厚切'], ['咸', '口字部', '庶績咸熙'],
    ['鹹', '鹵字部', '潤下作鹹'], ['藥', '艸字部', '治病草'], ['葯', '艸字部', '辛夷楣兮葯房'],
    ['臟', '肉字部', '五臟也'],
  ]) {
    const text = reference(char);
    assert.ok(text?.split('\n')[0].endsWith(`【${headword}】 ${char} `), char);
    assert.ok(text.includes(body), char);
  }
  assert.equal(reference('鏰'), null);
  assert.equal(reference('药'), reference('藥'));
  assert.equal(reference('脏'), reference('臟'));
  assert.doesNotMatch(reference('茍')!, /古厚切/);
  assert.doesNotMatch(reference('苟')!, /紀力切/);
  assert.match(byChar['咸']!.definition!, /咸受其益/);
  assert.match(byChar['鹹']!.definition!, /咸味/);
  assert.match(byChar['葯']!.definition!, /白芷/);
});

test('18 个补齐字形可用于字库及姓名查询', async () => {
  const variants = '羋奼餚痾弒穭紲廝謚賾鯽鎸繮贋鰲鰐歷臺';
  const simplified = '芈姹肴疴弑稆绁厮谥赜鲫镌缰赝鳌鳄历台';
  const result = await lookupCharacters(variants, false);
  assert.deepEqual(result.unknownCharacters, []);
  assert.equal(result.characters.map(({ detail }) => detail?.simplified).join(''), simplified);
  for (const variant of variants) {
    const name = await calculate('chinese-name', { fullName: '王' + variant, question });
    assert.equal(name.data.analysis.given, variant);
    assert.ok(name.data.analysis.chars[1].kangxiStrokes > 0);
  }
});

test('姓名五格显示数理 46 和 73 的修订文案', async () => {
  const first = await calculate('chinese-name', { fullName: '王碍变', question });
  const second = await calculate('chinese-name', { fullName: '爨蔼蔼', question });
  const grids = [...Object.values(first.data.analysis.grids), ...Object.values(second.data.analysis.grids)];
  const net = grids.find(({ num }) => num === 46);
  const ambition = grids.find(({ num }) => num === 73);
  assert.equal(net?.poem, '罗网系身');
  assert.equal(net?.level, '大凶');
  assert.equal(ambition?.keywords, '志高力微 天赋平安 吉');
  assert.equal(ambition?.level, '吉');
});
