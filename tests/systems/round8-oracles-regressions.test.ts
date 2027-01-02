import assert from 'node:assert/strict';
import test from 'node:test';
import { mountains } from '../../src/systems/compass';
import { xuankong } from '../../src/systems/xuankong';
import { allowsTwoNineFlowCombo, hasFlowDangerInPalace } from '../../src/systems/xuankong/flow-alerts';
import { hasResidentialFlowSha } from '../../src/systems/residential/flow-view';
import { almanac } from '../../src/systems/almanac';

test('Round 8 P1: 七星打劫入囚双派口径遇五黄居中应标免囚而非第5运入囚区间', () => {
  const sample = xuankong({
    question: '看打劫入囚',
    construction: { year: 1869 },
    orientation: { kind: 'mountain', sitMountain: '子' },
    flow: { kind: 'year', year: 2026 },
  });
  assert.match(sample.prompt.text, /坐宫向星第9运入囚［2024–2043］/);
  assert.match(sample.prompt.text, /中宫向星第5运免囚（五黄当令居中不入囚）/);
  assert.doesNotMatch(sample.prompt.text, /第5运入囚［\d+–\d+］/);

  for (let y = 1; y <= 9; y++) {
    const year = 1864 + (y - 1) * 20 + 5;
    for (const sitMountain of mountains) {
      const res = xuankong({
        question: '看打劫入囚',
        construction: { year },
        orientation: { kind: 'mountain', sitMountain },
        flow: { kind: 'year', year: 2026 },
      });
      assert.doesNotMatch(
        res.prompt.text,
        /第5运入囚［\d+–\d+］/,
        `${y}运${sitMountain}山不应输出虚假第5运入囚区间`,
      );
    }
  }
});

test('Round 8 P1: hasFlowDangerInPalace 与 hasResidentialFlowSha 对齐非九运29/92及5/2兜底', () => {
  assert.equal(allowsTwoNineFlowCombo(2, 9), true);
  assert.equal(allowsTwoNineFlowCombo(9, 9), false);
  assert.equal(allowsTwoNineFlowCombo(9, 8), true);

  const xk8 = xuankong({
    question: '看2015年',
    construction: { year: 2010 },
    orientation: { kind: 'mountain', sitMountain: '艮' },
    flow: { kind: 'year', year: 2015 },
  });
  const kun = xk8.data.charts[0]!.palaces.find((p) => p.name === '坤' && p.yearStar === 9 && (p.mountain === 2 || p.water === 2));
  assert.ok(kun, '应命中 8 运艮山坤向 2015 年坤宫年9叠2');
  assert.match(xk8.prompt.text, /二九/);
  assert.equal(hasFlowDangerInPalace(kun, false, false, 8), true);
  assert.equal(hasFlowDangerInPalace(kun, false, false, 9), false);
  assert.equal(hasFlowDangerInPalace(kun, false, false), false);

  const base = { direction: '正东', gua: '震', ming: '伏位', house: '伏位', yunStar: 8, shanStar: 2, xiangStar: 8, yearStar: 9 };
  assert.equal(hasResidentialFlowSha(base), true);
  assert.equal(hasResidentialFlowSha(base, 9), false);
  assert.equal(hasResidentialFlowSha({ ...base, yunStar: 9 }), false);
  assert.equal(hasResidentialFlowSha({ ...base, yunStar: 9 }, 8), true);
  assert.equal(hasResidentialFlowSha({ ...base, yunStar: 9, shanStar: 9, xiangStar: 8, yearStar: 2 }), true);

  // 五黄与二黑显式兜底（覆盖原表未逐一列出的 51/28/21 等组合）
  assert.equal(hasResidentialFlowSha({ ...base, yunStar: 9, shanStar: 1, xiangStar: 1, yearStar: 5 }), true);
  assert.equal(hasResidentialFlowSha({ ...base, yunStar: 9, shanStar: 8, xiangStar: 8, yearStar: 2 }), true);
  assert.equal(hasResidentialFlowSha({ ...base, yunStar: 9, shanStar: 1, xiangStar: 1, yearStar: 2 }), true);
  assert.equal(hasResidentialFlowSha({ ...base, yunStar: 9, shanStar: 4, xiangStar: 6, yearStar: 1, monthStar: 5 }), true);
  assert.equal(hasResidentialFlowSha({ ...base, yunStar: 9, shanStar: 6, xiangStar: 8, yearStar: 1, dayStar: 2 }), true);
  assert.equal(hasResidentialFlowSha({ ...base, yunStar: 9, shanStar: 9, xiangStar: 9, yearStar: 1, monthStar: 6 }), false);
});

test('Round 8 P1: almanac 缓存 getHourTaboos 保持 60 日轮回结果一致且无对象别名污染', async () => {
  const res = await almanac({
    topic: 'opening',
    startDate: '2026-06-01',
    endDate: '2026-08-05',
    question: '开业择日',
  });
  const day0 = res.data.days[0]!;
  const day60 = res.data.days[60]!;
  assert.equal(day0.ganzhi.day, day60.ganzhi.day);
  assert.deepEqual(
    day0.hours.map((h) => ({ ganzhi: h.ganzhi, recommends: h.recommends, avoids: h.avoids, match: h.match })),
    day60.hours.map((h) => ({ ganzhi: h.ganzhi, recommends: h.recommends, avoids: h.avoids, match: h.match })),
  );

  // 验证浅拷贝隔离，修改前日数组不得污染 60 日后缓存复用结果
  const origLen = day60.hours[0]!.recommends.length;
  day0.hours[0]!.recommends.push('TEST_MUTATION');
  assert.equal(day60.hours[0]!.recommends.length, origLen);

  // 确认闰月交界神煞无重复名称
  const leap = await almanac({
    topic: 'opening',
    startDate: '2025-07-24',
    endDate: '2025-07-26',
    question: '闰六月核验',
  });
  for (const day of leap.data.days) {
    const names = day.gods.map((g) => g.name);
    assert.equal(new Set(names).size, names.length, `${day.date} 神煞不应重复`);
  }
});
