import assert from 'node:assert/strict';
import test from 'node:test';
import { calculate, reprompt } from '../../src/core';
import { evaluateLiurenBifa } from '../../src/systems/liuren/bifa-rules';
import type { LiurenData } from '../../src/systems/liuren/types';

test('实盘辛酉日寅将卯时，盘内夹克与题中金日逢丁分开核实，切派不沿用旧命年', async () => {
  const currentTime = '2026-12-13T05:01:00+08:00';
  const male = '我是男士，出生于1990年，问工作';
  const female = '我是女士，出生于1991年，问工作';
  const result = await calculate('liuren', { currentTime, question: male });
  const d = result.data as LiurenData;
  const snapshot = JSON.stringify(d);
  assert.deepEqual([d.ganzhi.day, d.monthLeader, d.divinationBranch], ['辛酉', '寅', '卯']);
  // 寅将加卯，天盘退一支。辛寄戌，干上得酉禄。丑乘青龙木，临地盘寅木，两木夹克丑土。
  const sky = Object.fromEntries(d.heavenlyPlate.map(p => [p.under, p.branch]));
  assert.equal(sky.戌, '酉');
  assert.equal(sky.寅, '丑');
  assert.deepEqual(d.threeTransmissions.map(p => p.branch), ['丑', '酉', '酉']);
  assert.equal(d.threeTransmissions[0]!.god, '青龙');
  assert.deepEqual(d.xunKong, ['子','丑']);
  const panel = evaluateLiurenBifa(d);
  assert.deepEqual(panel.matches.map(item => item.number), [7, 85, 94]);
  assert.match(panel.matches.find(m => m.number === 85)!.summary, /寅与青龙木夹克.*父母.*丑旬空/);
  // 辛酉属甲寅旬，旬丁为巳。1990 庚午生，午上即巳，故问此人增第25条。
  assert.equal(sky.午, '巳');
  assert.match(evaluateLiurenBifa(d, male).matches.find(m => m.number === 25)!.summary, /辛日旬丁巳见本命午上/);
  const ask = async (question: string, schools = ['bifafu']) =>
    (await reprompt({ method: 'liuren', currentTime, result, question, prompt: { schools } })).prompt.text;
  const first = await ask(male);
  assert.match(first, /男命行年.*壬寅/);
  assert.match(first, /第25条金日逢丁/);
  const second = await ask(female);
  assert.match(second, /女命行年.*丁酉/);
  assert.doesNotMatch(second, /第25条金日逢丁|本命年柱：庚午/);
  assert.doesNotMatch(await ask('代问朋友出生于1990年，问工作'), /本命年柱：|第25条金日逢丁/);
  assert.doesNotMatch(await ask(male, ['keti']), /《毕法赋》选条核验|第25条金日逢丁/);
  assert.equal(JSON.stringify(d), snapshot);
});
