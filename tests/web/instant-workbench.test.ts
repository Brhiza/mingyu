import test from 'node:test';
import assert from 'node:assert/strict';
import { calculate, reprompt } from '../../src/core';
import { buildInstantPayload } from '../../src/app/workspace-catalog';
import { instantChoices, instantChoiceForQuestion, instantTileId } from '../../src/app/instant-choices';
import { recommendMethods } from '../../src/router-model';
import { DEFAULT_GLOBAL_RULES } from '../../src/web/web-settings';
import { resolveResultFallbackTarget } from '../../src/app/workspace-router';
import { instantInput } from '../../src/schemas/reference';

const place = { displayName: '纽约', longitude: -74, latitude: 40.7 };
const question = '保留原问题并核对观测地';
const at = '2024-05-15T04:30:00Z';
const groups = {
  bazi: ['ziping', 'tiaohou'], ziwei: ['feixing', 'sanhe'],
  'bazi-ziwei': ['ziping', 'feixing', 'sanhe', 'tiaohou'],
  astrolabe: ['western-classical', 'western-modern'], qizheng: ['guolao', 'qintang'],
};

test('工具箱五入口与即时盘输入一致，每种只接收本盘流派，复盘保留整秒、原问题与观测地夏令时', async () => {
  const settings = structuredClone(DEFAULT_GLOBAL_RULES);
  settings.time.defaultPlaceTimeZoneId = 'America/New_York';
  settings.time.defaultPlaceTimezone = -5;
  settings.bazi.solarTermMode = 'civil-day';
  settings.prompt.schoolSelections = { instant: { schools: [...groups['bazi-ziwei'], ...groups.astrolabe, ...groups.qizheng] } };
  assert.deepEqual(instantChoices.map(i => i.type), Object.keys(groups));
  for (const { type, label } of instantChoices) {
    assert.equal(recommendMethods({ query: label }).recommendations[0]?.method, 'instant');
    assert.equal(instantTileId(instantChoiceForQuestion(label)), 'instant-' + type);
    const generated = buildInstantPayload(type, 'true-solar', place, question, settings);
    assert.equal(generated.method, 'instant');
    const payload = instantInput.parse(generated.payload);
    assert.equal(payload.type, type);
    assert.ok(payload.at && Date.parse(payload.at) % 1000 === 0);
    assert.deepEqual(payload.prompt?.schools, groups[type]);
    assert.equal(payload.observer?.timeZoneId, 'America/New_York');
    assert.equal(payload.observer?.timezone, undefined);
    const result = await calculate('instant', { ...payload, at });
    assert.equal(result.data.basis.timezone, -4);
    assert.equal(result.data.basis.localDateTime, '2024-05-15T00:30:00');
    assert.equal(result.data.basis.trueSolarDateTime, '2024-05-14T23:37:38');
    assert.match(result.prompt.text, /纽约，经度-74°，纬度40.7°，America\/New_York/);
    assert.ok(result.prompt.text.includes(question));
    assert.doesNotMatch(result.prompt.text, /运限分界=/);
    if (result.data.bazi) assert.match(result.prompt.text, /交节所在民用日整日换节/);
    const next = await reprompt({ method: 'instant', result: JSON.parse(JSON.stringify(result)), question });
    assert.equal(next.prompt.text, result.prompt.text);
  }
});

test('本地钟表受观测地控制，非真太阳时的八字、紫微、合盘不套用地点', async () => {
  const settings = structuredClone(DEFAULT_GLOBAL_RULES);
  settings.time.defaultPlaceTimezone = -5;
  for (const { type } of instantChoices) {
    const generated = buildInstantPayload(type, 'beijing', place, question, settings);
    const input = instantInput.parse(generated.payload);
    const astro = type === 'astrolabe' || type === 'qizheng';
    assert.equal(input.observer?.timezone, astro ? -5 : undefined);
    const result = await calculate('instant', { ...input, at });
    assert.equal(result.data.basis.timezone, astro ? -5 : 8);
    assert.equal(result.data.basis.localDateTime, astro ? '2024-05-14T23:30:00' : '2024-05-15T12:30:00');
    assert.equal(result.data.basis.trueSolarDateTime, undefined);
  }
  assert.deepEqual(resolveResultFallbackTarget({ method: 'instant', mode: 'divination' }), { route: 'tools', domain: 'tools' });
});

test('指定其他术数优先于泛称的即时起盘', () => {
  for (const [query, expected] of [
    ['按现在起一个奇门盘', 'qimen'], ['即时起盘用六爻', 'liuyao'],
    ['即时盘用大六壬', 'liuren'], ['即时盘算塔罗牌', 'tarot'],
    ['按现在时间即时起盘看走势', 'instant'],
  ]) assert.equal(recommendMethods({ query }).recommendations[0]?.method, expected);
});
