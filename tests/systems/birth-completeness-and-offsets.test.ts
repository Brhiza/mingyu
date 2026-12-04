import assert from 'node:assert/strict';
import test from 'node:test';
import { calculate } from '../../src/core';
import { inputSchemas } from '../../src/schemas/index';
import {
  evaluateCompatMethodReadiness,
  evaluatePersonalMethodReadiness,
  inspectPersonBirthCompleteness,
  summarizeAllCompatReadiness,
  summarizeAllPersonalReadiness,
} from '../../src/web/workspace/birth-completeness';
import { createDefaultPersonalCase } from '../../src/web/workspace/cases-store';
import {
  buildCompatibilityChartPayload,
  buildPersonalChartPayload,
} from '../../src/web/workspace/chart-payloads';
import { COMPATIBILITY_CHART_TABS, PERSONAL_CHART_TABS } from '../../src/web/workspace/chart-tabs';
import { ALL_COMPAT_SYSTEMS, assembleMultiCompatResult, restoreMultiCompatData, runMultiCompat, type CompatComputedEntry } from '../../src/web/workspace/multi-compat';

test('统一出生资料完善度检测：仅生日 / 缺出生地 / 完整资料逐项提示与全盘兼容校验', () => {
  const dateOnly = createDefaultPersonalCase({
    name: '小满',
    year: '1996',
    month: '5',
    day: '21',
    timeIndex: 'unknown',
    birthHour: '',
    birthMinute: '',
    birthPlace: '',
  });

  const infoMin = inspectPersonBirthCompleteness(dateOnly);
  assert.equal(infoMin.hasDate, true);
  assert.equal(infoMin.hasAnyTime, false);
  assert.equal(infoMin.hasBirthPlace, false);

  assert.equal(evaluatePersonalMethodReadiness(dateOnly, 'maya').bannerText, null);
  assert.ok(evaluatePersonalMethodReadiness(dateOnly, 'human-design').bannerText?.includes('正午'));
  assert.ok(evaluatePersonalMethodReadiness(dateOnly, 'astrolabe').bannerText?.includes('12:00'));
  assert.match(summarizeAllPersonalReadiness(dateOnly).summaryText, /仅填公\/农历生日/);

  // 最小化资料必须能让全部 10 项个人排盘都产出合法入参且不崩溃
  for (const tab of PERSONAL_CHART_TABS) {
    const payload = buildPersonalChartPayload(dateOnly, tab.id, '请解析核心特点');
    assert.doesNotThrow(
      () => inputSchemas[tab.id].parse(payload),
      `个人排盘 ${tab.id} 对仅生日输入应兼容`,
    );
  }

  const fullPerson = createDefaultPersonalCase({
    name: '立夏',
    year: '1994',
    month: '5',
    day: '6',
    birthHour: '08',
    birthMinute: '30',
    birthPlace: '北京市 东城区',
    latitude: 39.9042,
    longitude: 116.4074,
  });

  for (const tab of PERSONAL_CHART_TABS) {
    assert.equal(
      evaluatePersonalMethodReadiness(fullPerson, tab.id).bannerText,
      null,
      `${tab.id} 资料完整时不应出现补齐提示`,
    );
  }
  const fullSummary = summarizeAllPersonalReadiness(fullPerson);
  assert.deepEqual(fullSummary.preciseLabels, ['全部 10 项个人排盘']);
  assert.match(fullSummary.summaryText, /资料完整.*均可精确排盘/);

  // 双人合盘全部 7 项体系（含印占与人类图合图）对最小输入同样兼容
  for (const tab of COMPATIBILITY_CHART_TABS) {
    const compatPayload = buildCompatibilityChartPayload(dateOnly, fullPerson, tab.id, '双方关系如何？');
    assert.doesNotThrow(
      () => inputSchemas[tab.id].parse(compatPayload),
      `双人合盘 ${tab.id} 对宽容输入应兼容`,
    );
  }
  const vedic = inputSchemas.vedic.parse(buildCompatibilityChartPayload(dateOnly, fullPerson, 'vedic'));
  assert.deepEqual([vedic.birth.hour, vedic.birth.minute], [12, 0]);
  assert.deepEqual([vedic.birth2?.hour, vedic.birth2?.minute], [8, 30]);
  assert.equal(vedic.referenceTime, undefined);
  assert.deepEqual(evaluateCompatMethodReadiness(dateOnly, fullPerson, 'vedic').missing, ['time', 'birthPlace']);
  assert.match(evaluateCompatMethodReadiness(dateOnly, fullPerson, 'vedic').bannerText ?? '', /八部合婚分值/);
  assert.equal(evaluateCompatMethodReadiness(fullPerson, fullPerson, 'vedic').status, 'precise');
  const timedVedic = inputSchemas.vedic.parse(buildCompatibilityChartPayload(fullPerson, fullPerson, 'vedic', '感情如何', { flowYear: 2027 }));
  assert.equal(timedVedic.referenceTime, '2027-06-15T12:00:00+08:00');

  assert.ok(evaluateCompatMethodReadiness(dateOnly, fullPerson, 'overview').bannerText?.includes('出生时间'));
  assert.equal(evaluateCompatMethodReadiness(fullPerson, fullPerson, 'overview').bannerText, null);
  const compatSummary = summarizeAllCompatReadiness(fullPerson, fullPerson);
  assert.deepEqual(compatSummary.preciseLabels, ['全部 7 大合盘体系']);
  assert.match(compatSummary.summaryText, /双方资料完整.*均可精准出盘/);
});

test('综合合盘总览聚合：汇总 7 项分盘结果与提示词且不编造跨体系百分比', async () => {
  const p1 = createDefaultPersonalCase({
    name: '甲方',
    year: '1990',
    month: '5',
    day: '15',
    birthHour: '14',
    birthMinute: '30',
    birthPlace: '北京市 东城区',
    latitude: 39.9042,
    longitude: 116.4074,
  });
  const p2 = createDefaultPersonalCase({
    name: '乙方',
    year: '1992',
    month: '8',
    day: '12',
    birthHour: '09',
    birthMinute: '00',
    birthPlace: '上海市 黄浦区',
    latitude: 31.2304,
    longitude: 121.4737,
  });

  const selected = COMPATIBILITY_CHART_TABS.map((t) => t.id);
  assert.equal(selected.length, 7);
  assert.deepEqual(new Set(selected), new Set(ALL_COMPAT_SYSTEMS));
  const computedMap: Partial<Record<(typeof selected)[number], CompatComputedEntry>> = {};
  for (const id of selected) {
    const payload = buildCompatibilityChartPayload(p1, p2, id, '适合合伙或婚姻吗？', {
      relationship: 'marriage',
    });
    const res = await calculate(id, payload);
    computedMap[id] = { systemId: id, payload, result: res as CompatComputedEntry['result'] };
  }

  const assembled = assembleMultiCompatResult({
    person1: p1,
    person2: p2,
    selectedSystems: selected,
    computedMap,
    relationship: 'marriage',
    question: '适合长期相处吗？',
  });

  assert.equal(assembled.data.kind, 'multi-compat');
  assert.equal(assembled.data.cards.length, 7);
  const vedic = assembled.data.cards.find((card) => card.systemId === 'vedic');
  assert.match(vedic?.headline ?? '', /八部合婚 \d+(?:\.5)?\/36/);
  assert.match(vedic?.highlights.join('\n') ?? '', /月宿脉系[\s\S]*火星煞/);
  assert.match(assembled.prompt.text, /【合盘总览原则】/);
  assert.match(assembled.prompt.text, /【人类图合图】/);
  assert.match(assembled.prompt.text, /【印占合盘】[\s\S]*【双人八部合婚】/);
  assert.match(assembled.prompt.text, /严禁编造跨体系百分比或打分公式/);
});

test('印占极点拒算时保留其他卡片，单项重试复用成功结果', async () => {
  const polar = createDefaultPersonalCase({ latitude: 90, longitude: 0 });
  const partner = createDefaultPersonalCase();
  const opts = { cache: new Map<string, CompatComputedEntry>() };
  const params = {
    person1: polar,
    person2: partner,
    selectedSystems: ['vedic', 'maya'] as ['vedic', 'maya'],
    relationship: 'general' as const,
    question: '相处建议',
  };
  const initial = await runMultiCompat({ ...params, options: opts });
  assert.deepEqual(initial.result.data.cards.map(({ systemId }) => systemId), ['maya']);
  assert.deepEqual(initial.result.data.errors.map(({ systemId }) => systemId), ['vedic']);
  assert.match(initial.result.data.errors[0]!.reason, /地理极点/);
  assert.deepEqual(restoreMultiCompatData(initial.result.data, polar, partner), initial.result.data);
  opts.cache.clear();
  const retried = await runMultiCompat({
    ...params, options: { ...opts, retry: { systemId: 'vedic', previous: initial.result.data } },
  });
  assert.equal(retried.computedMap.maya, initial.computedMap.maya);
  assert.equal(opts.cache.size, 0);
  assert.deepEqual(retried.result.data.errors, initial.result.data.errors);
});

test('模糊时辰和缺坐标保留在印占总览与提示词，残缺快照须重算', () => {
  const person = createDefaultPersonalCase({ birthTimeKind: 'range', timeIndex: 7 });
  const entry: CompatComputedEntry = { systemId: 'vedic', payload: {}, result: { summary: { lines: ['八部合婚'] } } };
  const { data, prompt } = assembleMultiCompatResult({
    person1: person, person2: person, relationship: 'marriage', question: '相处建议',
    selectedSystems: ['vedic'], computedMap: { vedic: entry },
  });
  const card = data.cards[0]!;
  assert.match(card.precisionNote ?? '', /按时辰估算，地点为估算，宫位与合婚分数可能变化/);
  assert.ok(prompt.text.includes(card.precisionNote!));
  assert.ok(restoreMultiCompatData(data, person, person));
  assert.equal(restoreMultiCompatData({ ...data, cards: undefined }), undefined);
  assert.equal(restoreMultiCompatData({ ...data, selectedSystems: undefined }), undefined);
  assert.equal(restoreMultiCompatData({ ...data, cards: [{ ...card, headline: undefined }] }), undefined);
  assert.equal(restoreMultiCompatData({ ...data, cards: [{ ...card, precisionNote: undefined }] }, person, person), undefined);
});
