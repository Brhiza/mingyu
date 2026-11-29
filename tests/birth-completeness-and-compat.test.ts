import assert from 'node:assert/strict';
import test from 'node:test';
import { calculate } from '../src/core';
import { inputSchemas } from '../src/schemas';
import {
  evaluateCompatMethodReadiness,
  evaluatePersonalMethodReadiness,
  inspectPersonBirthCompleteness,
  summarizeAllCompatReadiness,
  summarizeAllPersonalReadiness,
} from '../src/v2-ui/birth-completeness';
import { createDefaultPersonalCase } from '../src/v2-ui/cases-store';
import {
  buildCompatibilityChartPayload,
  buildPersonalChartPayload,
} from '../src/v2-ui/chart-payloads';
import { COMPATIBILITY_CHART_TABS, PERSONAL_CHART_TABS } from '../src/v2-ui/chart-tabs';
import { assembleMultiCompatResult, type CompatComputedEntry } from '../src/v2-ui/multi-compat';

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

  // 双人合盘全部 6 项体系（含人类图合图）对最小输入同样兼容
  for (const tab of COMPATIBILITY_CHART_TABS) {
    const compatPayload = buildCompatibilityChartPayload(dateOnly, fullPerson, tab.id, '双方关系如何？');
    assert.doesNotThrow(
      () => inputSchemas[tab.id].parse(compatPayload),
      `双人合盘 ${tab.id} 对宽容输入应兼容`,
    );
  }

  assert.ok(evaluateCompatMethodReadiness(dateOnly, fullPerson, 'overview').bannerText?.includes('出生时间'));
  assert.equal(evaluateCompatMethodReadiness(fullPerson, fullPerson, 'overview').bannerText, null);
  const compatSummary = summarizeAllCompatReadiness(fullPerson, fullPerson);
  assert.deepEqual(compatSummary.preciseLabels, ['全部 6 大合盘体系']);
  assert.match(compatSummary.summaryText, /双方资料完整.*均可精准出盘/);
});

test('综合合盘总览聚合：汇总 6 项分盘结果与提示词且不编造跨体系百分比', async () => {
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
  assert.equal(assembled.data.cards.length, 6);
  assert.match(assembled.prompt.text, /【合盘总览原则】/);
  assert.match(assembled.prompt.text, /【人类图合图】/);
  assert.match(assembled.prompt.text, /严禁编造跨体系百分比或打分公式/);
});
