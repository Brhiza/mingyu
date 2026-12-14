import assert from 'node:assert/strict';
import test from 'node:test';
import { calculate, reprompt } from '../../src/core';
import { calculateHoraryData, renderHoraryPrompt } from '../../src/systems/horary';

const horary = { latitude: 39.9042, longitude: 116.4074, quesitedHouse: 7, houseSystem: 'regiomontanus' as const };
const question = '合作是否有进展？';
const prompt = { schools: ['lilly', 'modern-horary'] as ('lilly' | 'modern-horary')[] };
const chart = (divinationTime: string) => calculate('horary', { horary, question, divinationTime, prompt });

test('月亮只对1宫主成相不证明主客接触，出座前未成也不得报直成', async () => {
  const result = await chart('2026-01-10T16:00:00Z');
  const { querentToQuesited, moonToQuesited, moonToQuerent } = result.data.significatorAspects;
  assert.equal(querentToQuesited?.phase, 'separating');
  assert.equal(moonToQuesited?.phase, 'separating');
  assert.equal(moonToQuerent?.perfection?.status, 'perfects');
  assert.match(result.prompt.text, /成事路径总断：主征象星间未见/);
  assert.doesNotMatch(result.prompt.text, /有入相成事路径|征象成事有力/);
  const blocked = await chart('2026-01-25T16:00:00Z');
  assert.equal(blocked.data.significatorAspects.moonToQuesited?.perfection?.status, 'sign_exit_before_perfection');
  assert.match(blocked.prompt.text, /成事路径总断：.*先行换座出界/);
  assert.match(blocked.prompt.text, /成相前先换座，本座内未成/);
  assert.match(blocked.prompt.text, /立场：推进受阻/);
  assert.equal((await reprompt({ method: 'horary', result: blocked, question })).prompt.text, blocked.prompt.text);
});

test('既往传光不冒充后续路径，收集和传光各有真实可达盘例', async () => {
  const old = await chart('2026-01-08T16:00:00Z');
  assert.equal(old.data.lightTransfers[0]?.status, 'completed');
  assert.match(old.prompt.text, /已完成传光1条，仅作前情/);
  assert.doesNotMatch(old.prompt.text, /间接促成|间接牵线|成局在望/);
  const active = await chart('2026-02-09T08:00:00Z');
  assert.equal(active.data.lightTransfers[0]?.status, 'ongoing');
  assert.match(active.prompt.text, /经第三星光线传递间接牵线/);
  assert.doesNotMatch(active.prompt.text, /孤悬无援/);
  const collection = await chart('2026-01-16T00:00:00Z');
  assert.equal(collection.data.lightTransfers[0]?.collectionEvidence?.receptions.length, 2);
  assert.match(collection.prompt.text, /经第三星光线收集间接牵线/);
});

test('互容强弱和面、三分不能互换', async () => {
  const mixed = await chart('2026-01-01T08:00:00Z');
  assert.ok(mixed.data.mutualReceptions.some(m => m.type === 'mixed_mutual'));
  assert.match(mixed.prompt.text, /支持条件：混合互容\(1组\)/);
  const face = await chart('2026-01-01T16:00:00Z');
  assert.deepEqual(face.data.receptions.find(r => r.from === 'moon' && r.to === 'mars')?.dignitiesHeld, ['face']);
  assert.match(face.prompt.text, /主征象接纳与排斥：.*月亮\(双子座\).*火星面位/);
});

test('精确相不再折算未来应期，入相扫描无结果时保持待核；底层指定容许度对全盘生效', () => {
  const divinationTime = '2026-01-10T16:00:00Z';
  const data = calculateHoraryData({ divinationTime, horary });
  const asp = data.significatorAspects.querentToQuesited!;
  data.significatorAspects.querentToQuesited = { ...asp, phase: 'exact', orb: 0 };
  const exact = renderHoraryPrompt(data, question, prompt).text;
  assert.match(exact, /起盘时已精确成相/);
  assert.doesNotMatch(exact, /象征应期参考/);
  data.significatorAspects.querentToQuesited = { ...asp, phase: 'applying', perfection: null };
  const pending = renderHoraryPrompt(data, question, prompt).text;
  assert.match(pending, /未检出成相或阻断时刻/);
  assert.doesNotMatch(pending, /有入相成事路径|入相成相路径|可达正相/);
  const aspectOrbs = { conjunction: 0, sextile: 0, square: 0, trine: 0, opposition: 0 };
  const narrow = calculateHoraryData({ divinationTime, horary: { ...horary, aspectOrbs } });
  assert.match(exact, /全盘主要出离\/入相补充/);
  assert.doesNotMatch(renderHoraryPrompt(narrow, question, prompt).text, /全盘主要出离\/入相补充/);
});
