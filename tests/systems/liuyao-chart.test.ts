import assert from 'node:assert/strict';
import test from 'node:test';
import { generateLiuyaoChart, getLiuyaoFanFuRelations } from '../../src/systems/liuyao/chart';
import { castLiuyao } from '../../src/systems/liuyao/cast';
import { getLiuyaoInHexagramSanhe } from '../../src/systems/liuyao/sanhe';
import { getDivinationTime } from '../../src/systems/calendar';

import { calculate, reprompt } from '../../src/core';

test('反吟排除巽震、兑艮相变，保留乾坤卦例', () => {
  const date = new Date('2024-01-06T12:00:00+08:00');
  for (const yaos of [[7, 8, 8, 6, 9, 9], [9, 9, 6, 9, 9, 6]]) {
    const { originalName, changedName, fanfuRelations } = generateLiuyaoChart(
      date, castLiuyao(date.getTime(), { method: 'manual', yaos }),
    );
    assert.deepEqual(fanfuRelations?.fanyin, []);
    assert.deepEqual(getLiuyaoFanFuRelations(changedName!, originalName, true).fanyin, []);
  }
  assert.deepEqual(getLiuyaoFanFuRelations('乾为天', '坤为地', true).labels, ['内外反吟']);
});

test('萃之革的三合木局待未填实，月破与入墓也可延迟成局', () => {
  const date = new Date('2020-04-14T12:00:00+08:00');
  const chart = generateLiuyaoChart(date, castLiuyao(date.getTime(), { method: 'manual', yaos: [6, 8, 6, 7, 7, 8] }));
  assert.equal(chart.originalName, '泽地萃');
  assert.equal(chart.changedName, '泽火革');
  assert.equal(chart.sanheInHexagram?.group, '木局');
  assert.match(chart.sanheInHexagram!.description, /亥卯未齐，待未填实/);
  assert.match(chart.sanheWithDay!.description, /待未填实/);

  const result = getLiuyaoInHexagramSanhe([
    { position: 1, branch: '申', isChanging: true, isBroken: true },
    { position: 3, branch: '子', isChanging: true, isTomb: true },
    { position: 5, branch: '辰', isChanging: true },
  ]);
  assert.match(result!.description, /待申填实、待子冲墓/);
});

test('全部 4096 种手工爻值保留六爻、动爻和世应位置', () => {
  const date = new Date('2024-02-19T04:13:12Z');
  for (let id = 0; id < 4096; id++) {
    let encoded = id;
    const yaos: number[] = [];
    for (let position = 0; position < 6; position++) { yaos.push(6 + encoded % 4); encoded = Math.floor(encoded / 4); }
    const chart = generateLiuyaoChart(date, castLiuyao(date.getTime(), { method: 'manual', yaos }), 480);
    assert.deepEqual(chart.yaoArray, yaos, String(id));
    assert.deepEqual(chart.yaosDetail.map((line) => line.rawValue), yaos, String(id));
    assert.deepEqual(chart.changingYaos.map((line) => line.position), yaos.flatMap((value, index) => value === 6 || value === 9 ? [index + 1] : []), String(id));
    assert.equal(chart.yaosDetail.filter((line) => line.isWorld).length, 1, String(id));
    assert.equal(chart.yaosDetail.filter((line) => line.isResponse).length, 1, String(id));
    assert.ok(chart.yaosDetail.every((line) => !(line.isWorld && line.isResponse)), String(id));
    assert.ok(chart.yaosDetail.every((line) => !Object.hasOwn(line, 'isYueMu')), String(id));
  }
});

test('起卦时区接受合法边界并拒绝越界及小数', () => {
  const date = new Date('2025-01-01T16:00:00Z');
  for (const offset of [-720, -300, 0, 330, 480, 840]) assert.equal(getDivinationTime(date, offset).timezoneOffsetMinutes, offset);
  for (const offset of [-721, 841, 0.5]) assert.throws(() => getDivinationTime(date, offset));
});

test('地风升的月卦身同时落在三爻和上爻，沿用首个落点字段', async () => {
  const divinationTime = '2024-02-19T04:13:12Z';
  const date = new Date(divinationTime);
  const liuyao = { method: 'manual' as const, yaos: [8, 7, 7, 8, 8, 8] };
  const chart = generateLiuyaoChart(date, castLiuyao(date.getTime(), liuyao));
  const matches = [3, 6].map((position) => ({ branch: '酉', sixRelative: '官鬼', position }));
  assert.equal(chart.originalName, '地风升');
  assert.deepEqual(chart.guaShen, matches[0]);
  assert.deepEqual(chart.guaShenAll, matches);

  const prompt = { schools: ['bushizhengzong', 'huozhulin'] };
  const result = await calculate('liuyao', { question: '工作如何', divinationTime, liuyao, prompt });
  const saved = JSON.parse(JSON.stringify(result));
  assert.deepEqual(saved.data.evidenceAnalysis.guaShenAll, matches);
  for (const position of [3, 6]) {
    assert.ok(saved.prompt.text.includes(`月卦身：酉（官鬼），落第${position}爻`));
    for (const school of saved.data.evidenceAnalysis.schoolAlgorithms) {
      assert.ok(school.findings.some((finding: string) => finding.includes('月卦身酉') && finding.includes(`落第${position}爻`)));
    }
  }
  delete saved.data.evidenceAnalysis.guaShenAll;
  const follow = await reprompt({ method: 'liuyao', result: saved, question: '追问' });
  assert.match(follow.prompt.text, /月卦身：酉（官鬼），落第6爻/);
});

test('六爻统一支持真太阳时经度校正与追问核验', async () => {
  const currentTime = '2025-05-01T15:30:00Z';
  const beijing = await calculate('liuyao', { question: '出行顺遂否', currentTime, liuyao: { method: 'time', timeStandard: 'beijing' } });
  const kashgar = await calculate('liuyao', { question: '出行顺遂否', currentTime, liuyao: { method: 'time', timeStandard: 'true-solar', longitude: 76 } });
  assert.equal(beijing.data.timeContext, undefined);
  assert.equal(kashgar.data.timeContext?.standard, 'true-solar');
  assert.notEqual(kashgar.data.ganzhi.hour, beijing.data.ganzhi.hour);
  const next = await reprompt({ method: 'liuyao', result: kashgar, question: '再问细节' });
  assert.match(next.prompt.text, /真太阳时/);
  await assert.rejects(() => calculate('liuyao', { question: '缺经度', currentTime, liuyao: { method: 'time', timeStandard: 'true-solar' } }));
  await assert.rejects(() => calculate('liuyao', { question: '多经度', currentTime, liuyao: { method: 'time', timeStandard: 'beijing', longitude: 116 } }));
});
