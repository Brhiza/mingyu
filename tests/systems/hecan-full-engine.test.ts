import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ALL_HECAN_SYSTEMS,
  calculateFullHecan,
} from '../../src/systems/hecan/index';

const exactInput = {
  question: '请综合研判事业发展、财运与感情人际，并在可比较维度核对。',
  gender: 'female' as const,
  name: '林测试',
  birth: {
    year: 1990,
    month: 5,
    day: 15,
    clock: { kind: 'exact' as const, hour: 14, minute: 30, second: 0 },
    timezone: 8,
    timeStandard: 'true-solar' as const,
    longitude: 116.4,
  },
  location: {
    latitude: 39.9,
    longitude: 116.4,
    locationName: '北京市',
  },
  flowYear: 2028,
};

test('calculateFullHecan 纯后端并行跑通全量 8 大本命体系并激活全部 5 大同源互证插件', async () => {
  const { result, computedMap, omitted } = await calculateFullHecan({
    ...exactInput,
    systems: ALL_HECAN_SYSTEMS,
    includeClassics: true,
  });

  assert.deepEqual(omitted, []);
  assert.deepEqual(result.data.computedSystems, [
    'bazi',
    'ziwei',
    'astrolabe',
    'qizheng',
    'qimen-lifetime',
    'vedic',
    'suyao',
    'human-design',
  ]);
  assert.equal(Object.keys(result.data.charts).length, 8);
  assert.equal(Object.keys(result.data.anchors).length, 8);
  const suyao = computedMap.suyao!.result.data as { timing: { referenceDate: unknown } };
  const hd = computedMap['human-design']!.result.data as { lifeReturns: { solarReturn: { year: number } } };
  assert.deepEqual(suyao.timing.referenceDate, { year: 2028, month: 6, day: 15 });
  assert.equal(hd.lifeReturns.solarReturn.year, 2028);

  // 5 大同源插件全部到位
  assert.ok(result.data.corroboration);
  const pairIds = new Set(result.data.pairedCorroborations?.map((p) => p.id) ?? []);
  assert.deepEqual(
    [...pairIds].sort(),
    ['astro-trinity', 'bazi-qimen', 'human-design-astrolabe', 'vedic-suyao'],
  );

  // 宿曜与印占：同一恒星月亮二十七宿 1:1 吻合
  const vedicSuyao = result.data.pairedCorroborations!.find((p) => p.id === 'vedic-suyao')!;
  assert.equal(vedicSuyao.items[0].kind, 'corroboration');
  assert.match(vedicSuyao.items[0].condition, /重合/);

  // 人类图与西洋星盘：回归太阳黄经实测误差 < 0.1°
  const hdAstro = result.data.pairedCorroborations!.find((p) => p.id === 'human-design-astrolabe')!;
  assert.equal(hdAstro.items[0].kind, 'corroboration');
  assert.match(hdAstro.items[0].condition, /误差 0\./);

  // 全量 8 张中文编号精要卡 + 主题矩阵 + 典籍参考
  for (const heading of [
    '【一、八字精要】',
    '【二、紫微斗数精要】',
    '【三、西洋星盘精要】',
    '【四、七政四余精要】',
    '【五、奇门终身局精要】',
    '【六、印度占星精要】',
    '【七、宿曜占星精要】',
    '【八、人类图精要】',
  ]) {
    assert.ok(result.prompt.text.includes(heading), `缺少 ${heading}`);
  }
  assert.match(result.prompt.text, /【跨体系主题矩阵】/);
  assert.match(result.prompt.text, /【跨体系共振与分歧预筛】/);
  assert.match(result.prompt.text, /【典籍参考】/);
  assert.match(result.prompt.text, /【解读与交付契约】/);
});

test('无同源量纲组合（八字+西洋星盘 / 紫微+人类图）严格禁止自创映射或投票', async () => {
  const bzAstro = await calculateFullHecan({
    ...exactInput,
    systems: ['bazi', 'astrolabe'],
    includeClassics: false,
  });
  assert.deepEqual(bzAstro.result.data.computedSystems, ['bazi', 'astrolabe']);
  assert.equal(bzAstro.result.data.corroboration, undefined);
  assert.equal(bzAstro.result.data.pairedCorroborations, undefined);
  assert.deepEqual(bzAstro.result.data.unpairedSystems, ['bazi', 'astrolabe']);
  assert.match(bzAstro.result.prompt.text, /【跨体系对照说明】/);
  assert.match(bzAstro.result.prompt.text, /无法比较\/依据不足/);
  assert.equal(bzAstro.result.prompt.text.includes('【典籍参考】'), false);

  const zwHd = await calculateFullHecan({
    ...exactInput,
    systems: ['ziwei', 'human-design'],
    includeClassics: false,
  });
  assert.deepEqual(zwHd.result.data.computedSystems, ['ziwei', 'human-design']);
  assert.equal(zwHd.result.data.pairedCorroborations, undefined);
  assert.match(zwHd.result.prompt.text, /【一、紫微斗数精要】/);
  assert.match(zwHd.result.prompt.text, /【二、人类图精要】/);
  assert.match(zwHd.result.prompt.text, /【跨体系对照说明】/);
});

test('未知时辰全选 8 体系时：自动计算八字/紫微/宿曜，省略需精确时辰的 5 项且不输出单盘互证', async () => {
  const { result, omitted } = await calculateFullHecan({
    question: '综合分析性格与大方向',
    gender: 'female',
    birth: {
      year: 2024,
      month: 2,
      day: 4,
      clock: { kind: 'unknown' },
      timezone: 8,
    },
    systems: ALL_HECAN_SYSTEMS,
    includeClassics: false,
  });

  assert.deepEqual(result.data.computedSystems, ['bazi', 'ziwei', 'suyao']);
  assert.deepEqual(
    omitted.map((o) => o.id),
    ['astrolabe', 'qizheng', 'qimen-lifetime', 'vedic', 'human-design'],
  );
  assert.equal(result.data.alignment?.kind, 'candidates');
  assert.equal(result.data.corroboration, undefined);
  assert.equal(result.data.pairedCorroborations, undefined);
  assert.match(result.prompt.text, /【出生时间交集】/);
  assert.match(result.prompt.text, /【三、宿曜占星精要】/);
  assert.match(result.prompt.text, /【跨体系对照说明】/);
});
