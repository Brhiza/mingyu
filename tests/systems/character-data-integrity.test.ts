import assert from 'node:assert/strict';
import test from 'node:test';
import { verifyCharacterData } from '../../scripts/check-character-data.mjs';
import { searchCharacters } from '../../src/systems/characters';

test('字库全量离线质检不变量通过（版本、字形映射、康熙显式笔画、三才125、数理81、姓氏专读）', () => {
  const report = verifyCharacterData();
  assert.ok(report.activeCount >= 9855);
  assert.equal(report.sancaiCount, 125);
  assert.equal(report.shuliCount, 81);
  assert.ok(report.explicitKangxiChecked >= 55);
});

test('拼音查询兼容拉丁声调变体 ɑ/ɡ 不漏常用字', async () => {
  for (const [pinyin, expectedChar] of [
    ['ba', '扒'],
    ['zhan', '蘸'],
    ['gun', '衮'],
    ['qiang', '羟'],
    ['hang', '颃'],
    ['ying', '颍'],
    ['zhai', '瘵'],
    ['ta', '遢'],
    ['sang', '颡'],
  ] as const) {
    const res = await searchCharacters({ pinyin, limit: 200, commonOnly: false });
    assert.ok(
      res.items.some((item) => item.char === expectedChar),
      `pinyin="${pinyin}" 应包含「${expectedChar}」`,
    );
  }
});
