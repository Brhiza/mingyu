import assert from 'node:assert/strict';
import test from 'node:test';
import { methodExamples } from '../../scripts/method-examples.mjs';
import { calculate, reprompt } from '../../src/core';
import { packRepromptToken } from '../../src/core/compact';
import { schoolGroups } from '../../src/prompt/schools';
import { instantSchoolApplies } from '../../src/systems/shared/instant-schools';

const currentTime = '2026-02-10T12:15:00+08:00';

// 取实体盘内的计算结果，逐项伪造一个同类型值。只改问法和流派应允许，换算过的原始事实被改则应拒绝。
const controls = {
  instant: 'bazi.pillars.year.ganZhi',
  calendar: 'result.terms.0.utcTimestamp',
  'character-query': 'result.characters.0.detail.kangxiStrokes',
  'chinese-name': 'analysis.chars.0.kangxiStrokes',
  'chinese-naming': 'candidates.0.analysis.chars.1.kangxiStrokes',
  'bazi-reverse': 'candidates.0.startTimestamp',
  bazi: 'chart.pillars.month.ganZhi',
  'bazi-synastry': 'compatibility.dayMasterRelation.person1Stem',
  bazhai: 'mingPalaces.0.palaces.0.label',
  xuankong: 'charts.0.period.yun',
  residential: 'links.0.sitMountain',
  almanac: 'days.0.lunarDate',
  ziwei: 'natal.chineseDate',
  'ziwei-synastry': 'charts.person2.natal.chineseDate',
  'bazi-ziwei': 'alignment.timestamp',
  fortune: 'overview.overallScore',
  astrolabe: 'angles.0.longitude',
  'astrolabe-synastry': 'scores.overall',
  qizheng: 'mingDu.longitude',
  'qizheng-range': 'branches.0.first.mingDu.longitude',
  horary: 'asc.lon',
  vedic: 'lagna.lon',
  suyao: 'person1.siderealMansion.moonSiderealLon',
  'human-design': 'design.0.lon',
} as const;

for (const method of Object.keys(controls) as Array<keyof typeof controls>) {
  test('选派初盘→保留、换题换派、清空与拒绝篡改 · ' + method, async () => {
    const example = methodExamples[method];
    const groups = schoolGroups(method).map(({ field, options }) => ({
      field, ids: options.map(o => o.id).filter(id => method !== 'instant' || instantSchoolApplies(example.type, id)),
    }));
    const select = (which: 'all' | 'first' | 'none') => groups.length ? {
      prompt: { ...example.prompt, ...Object.fromEntries(groups.map(({ field, ids }) =>
        [field, which === 'all' ? [...ids].reverse() : ids.slice(0, which === 'first' ? 1 : 0)])) },
    } : {};
    const request = { ...example, currentTime, ...select('all') };
    const initial = await calculate(method, request);
    const result = JSON.parse(JSON.stringify(initial));
    const repromptToken = await packRepromptToken(initial);
    const next = { currentTime, question: '公历2030年1月1日和2月，合作关系如何？' };
    const saved = { method, result };
    for (const stage of ['retain', 'first', 'none'] as const) {
      if (stage === 'none' && !groups.length) continue;
      const args = stage === 'retain' ? { currentTime, question: request.question } : { ...next, ...select(stage) };
      const first = stage === 'retain' ? initial : await calculate(method, { ...request, ...args });
      const full = await reprompt({ ...saved, ...args });
      const token = await reprompt({ repromptToken, ...args });
      assert.ok(first.prompt.text === full.prompt.text, `${stage} 重新出盘与完整原盘分歧`);
      assert.ok(full.prompt.text === token.prompt.text, `${stage} 完整原盘与令牌追问分歧`);
    }
    assert.deepEqual(result, JSON.parse(JSON.stringify(initial)), '换派不得修改原盘');
    const keys = controls[method].split('.');
    const field = keys.pop()!;
    const parent = keys.reduce((node, key) => node[key], result.data);
    const value = parent[field];
    assert.ok(typeof value === 'string' || typeof value === 'number');
    parent[field] = typeof value === 'number' ? value + 1 : value + '乙';
    await assert.rejects(reprompt({ ...saved, ...next, ...select('first') }), { code: 'REPROMPT_SNAPSHOT_TAMPERED' });
  });
}
