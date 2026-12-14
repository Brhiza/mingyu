// 从项目《周易》经文生成同步排盘使用的轻量表。无需打包彖、象、十翼或在热路径发网络请求。
// 在仓库目录执行 node --import tsx scripts/offline-generators/project-zhouyi.ts
import { writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import texts from '../../src/data/zhouyi/texts.json';
import { trigrams } from '../../src/systems/trigrams';
import { palaceHexagrams } from '../../src/systems/liuyao/data/tables.json';

const trigramsByName = new Map(Object.values(trigrams).map(t => [t.name, t]));
const byName = new Map(texts.map(t => [t.name, t]));
const rows = Object.values(palaceHexagrams).flat().map(name => {
  const text = byName.get(name);
  assert.ok(text, name);
  const { id, lower, upper, guaCi, yaos } = text;
  const top = trigramsByName.get(upper), bottom = trigramsByName.get(lower);
  assert.ok(top && bottom, name);
  assert.deepEqual(yaos.map(y => y.position), [1, 2, 3, 4, 5, 6]);
  assert.ok(guaCi && yaos.every(y => y.yaoCi), name);
  return { id, name, symbol: top.symbol + bottom.symbol,
    binarySymbol: [...top.lines, ...bottom.lines].join(''), upper, lower,
    description: guaCi, yaoCi: yaos.map(y => y.yaoCi) };
});
assert.equal(rows.length, 64);
assert.equal(new Set(rows.map(r => r.binarySymbol)).size, 64);
assert.deepEqual(rows.map(r => r.id).sort((a,b) => a - b), Array.from({ length: 64 }, (_, i) => i + 1));
writeFileSync(new URL('../../src/systems/huangji-hexagrams.json', import.meta.url), JSON.stringify(rows) + '\n');
