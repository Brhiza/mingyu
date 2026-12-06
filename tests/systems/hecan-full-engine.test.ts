import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ALL_HECAN_SYSTEMS,
  calculateFullHecan,
} from '../../src/systems/hecan/index';
import { suyao } from '../../src/systems/suyao';
import { evaluateHecanCorroborations } from '../../src/systems/hecan/corroboration';
import { buildCrossTopicMatrix, buildEvidenceCard, extractHecanAnchor } from '../../src/systems/hecan/evidence';
import type { HecanComputedEntry, HecanSystemId } from '../../src/systems/hecan/meta';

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

test('合参宿曜保留跨午夜的中国夏令时出生日期及真实瞬时', async () => {
  const birth = { year: 1990, month: 7, day: 12, clock: { kind: 'exact', hour: 0, minute: 30, second: 0 } } as const;
  const referenceTime = '2026-07-11T23:45:00+08:00';
  const { year, month, day, clock: { hour, minute, second } } = birth;
  const standalone = await suyao({
    question: '宿曜本命', person1: { year, month, day, hour, minute, second, timeZoneId: 'Asia/Shanghai' },
  }, referenceTime);
  for (const zone of [{ timeZoneId: 'Asia/Shanghai' }, { timezone: 8, applyChinaDst: true }]) {
    const { computedMap, omitted } = await calculateFullHecan({
      question: '宿曜本命', birth: { ...birth, ...zone }, systems: ['suyao'], referenceTime,
    });
    assert.deepEqual(omitted, []);
    const { person1, timing } = computedMap.suyao!.result.data as {
      person1: { solarDate: string; utcDateTime: string; lunarDate: { day: number }; dualCaliberMatch: boolean };
      timing: { referenceDate: unknown };
    };
    assert.deepEqual(person1, standalone.data.person1);
    assert.equal(person1.solarDate, '1990-07-12');
    assert.equal(person1.utcDateTime, '1990-07-11T15:30:00.000Z');
    assert.equal(person1.lunarDate.day, 20);
    assert.equal(person1.dualCaliberMatch, false);
    assert.deepEqual(timing.referenceDate, { year: 2026, month: 7, day: 11 });
  }
});

test('合参奇门终身局以所选流年标记当前大限', async () => {
  const { computedMap, omitted } = await calculateFullHecan({
    question: '今年运势如何？',
    birth: { year: 1990, month: 7, day: 12, timezone: 8, clock: { kind: 'exact', hour: 12, minute: 0, second: 0 } },
    gender: 'male', systems: ['qimen-lifetime'], flowYear: 2045, currentTime: '2026-12-05T00:00:00Z',
  });
  assert.deepEqual(omitted, []);
  const prompt = computedMap['qimen-lifetime']!.result.prompt!.text;
  const lines = prompt.split('\n');
  assert.match(lines.find((line) => line.startsWith('流年：')) ?? '', /^流年：2045年立春后（乙丑）/);
  assert.match(lines.find((line) => line.startsWith('阶段：')) ?? '', /第5步·戊子\(48-58·当前\)/);
});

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
  const skyDomains = result.data.pairedCorroborations!.find((pair) => pair.id === 'astro-trinity')!
    .items.filter(({ topic }) => topic.startsWith('星历同域实星聚焦'));
  assert.ok(!skyDomains.some(({ topic }) => topic.includes('资源财富域')));
  assert.doesNotMatch(skyDomains.flatMap(({ signals }) => signals).join('、'), /计都|罗睺|紫炁|月孛/);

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

test('星历同域互证保留七政和印占的实体七曜，并排除四余及月交点', () => {
  const utcDateTime = '1990-05-15T06:30:00Z';
  const entry = (systemId: HecanSystemId, data: unknown): HecanComputedEntry => ({
    systemId, payload: {}, result: { data },
  });
  const { pairedCorroborations } = evaluateHecanCorroborations({
    computedSystems: ['astrolabe', 'qizheng', 'vedic'],
    computedMap: {
      astrolabe: entry('astrolabe', {
        basis: { utcDateTime }, angles: [{ id: 'asc' }],
        points: [{ id: 'mercury', name: '水星', house: 2 }],
      }),
      qizheng: entry('qizheng', {
        basis: { utcTimestamp: Date.parse(utcDateTime) },
        twelvePalaces: [{ palace: '命宫', signBranch: '子' }],
        stars: [
          { key: '日', name: '太阳', palace: '官禄', dignity: '旺' },
          { key: null, name: '紫炁', palace: '官禄' },
        ],
      }),
      vedic: entry('vedic', {
        basis: { utcDateTime }, lagna: {},
        grahas: {
          sun: { key: 'sun', zhName: '太阳', houseD1: 10, dignityZh: '旺' },
          rahu: { key: 'rahu', zhName: '罗睺', houseD1: 10 },
          ketu: { key: 'ketu', zhName: '计都', houseD1: 2 },
        },
      }),
    },
  });
  const domains = pairedCorroborations.find(({ id }) => id === 'astro-trinity')?.items
    .filter(({ topic }) => topic.startsWith('星历同域实星聚焦'));
  assert.equal(domains?.length, 1);
  assert.match(domains[0].topic, /事业名望域/);
  assert.deepEqual(domains[0].signals, ['七政[太阳(旺)]', '印占[太阳(旺)]']);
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

test('P1 #15: 合参宿曜未知时辰严禁泄露正午近似的恒星真宿与双口径偏差说明', async () => {
  const { result, computedMap } = await calculateFullHecan({
    question: '综合分析性格与大方向',
    gender: 'female',
    birth: {
      year: 1990,
      month: 5,
      day: 15,
      clock: { kind: 'unknown' },
      timezone: 8,
    },
    systems: ['bazi', 'suyao'],
    includeClassics: false,
  });
  const syData = computedMap.suyao!.result.data as { person1: { clockProvided: boolean; siderealMansion: { fullName: string; nakshatraSanskrit: string }; mismatchReason?: string } };
  assert.equal(syData.person1.clockProvided, false);
  const anchor = extractHecanAnchor('suyao', syData);
  assert.doesNotMatch(anchor, /恒星/);
  const matrix = buildCrossTopicMatrix(['bazi', 'suyao'], computedMap, 'general');
  assert.doesNotMatch(matrix, /恒星/);
  const card = buildEvidenceCard('suyao', computedMap.suyao!);
  assert.match(card, /未提供准确出生时间/);
  assert.equal(card.includes(syData.person1.siderealMansion.nakshatraSanskrit), false);
  if (syData.person1.mismatchReason) {
    assert.equal(card.includes(syData.person1.mismatchReason), false);
  }
  assert.doesNotMatch(result.data.anchors.suyao, /恒星/);
});

test('P1 #16: 合参精要卡正确读取奇门马星/空亡 .name 及七政 shenGong 身宫地支', async () => {
  const { computedMap } = await calculateFullHecan({
    ...exactInput,
    systems: ['qizheng', 'qimen-lifetime'],
    includeClassics: false,
  });
  const qzCard = buildEvidenceCard('qizheng', computedMap.qizheng!);
  assert.match(qzCard, /身宫[子丑寅卯辰巳午未申酉戌亥]/, `七政精要卡应解析身宫地支：${qzCard}`);

  const qmData = computedMap['qimen-lifetime']!.result.data as { baseChart: { horseStar?: { name: string }; voidPalaces?: Array<{ name: string }> } };
  const qmCard = buildEvidenceCard('qimen-lifetime', computedMap['qimen-lifetime']!);
  if (qmData.baseChart.horseStar?.name) {
    assert.ok(qmCard.includes(`马星${qmData.baseChart.horseStar.name}`), `奇门精要卡应含马星全称：${qmCard}`);
  }
  for (const vp of qmData.baseChart.voidPalaces ?? []) {
    assert.ok(qmCard.includes(vp.name), `奇门精要卡应含空亡宫名 ${vp.name}：${qmCard}`);
  }
});
