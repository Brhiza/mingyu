import assert from 'node:assert/strict';
import test from 'node:test';
import { calculate, reprompt } from '../../src/core';
import { evaluateLiuyaoSchoolAlgorithms } from '../../src/systems/school-algorithms/liuyao';

test('增删术语对旬空日破的亥水统一作真空', async () => {
  const { data } = await calculate('liuyao', {
    question: '财运如何？', divinationTime: '2024-01-06T12:00:00+08:00',
    liuyao: { method: 'manual', yaos: [8, 8, 8, 8, 8, 8] },
    prompt: { liuyaoTemplate: 'caifu', schools: ['zengshanbuyi'] },
  });
  const { constraints } = data.evidenceAnalysis.lineFacts[4];
  assert.ok(constraints.some((item) => item.includes('真空')));
  assert.ok(constraints.includes('日破'));
  const findings = data.evidenceAnalysis.schoolAlgorithms[0].findings.join('\n');
  assert.match(findings, /第5爻妻财亥属真空/);
  assert.doesNotMatch(findings, /假空|亥旬空待出空、填实或冲实/);
});

test('家人之贲休囚巳火动化回头克，丑财没有这项原神生扶', async () => {
  const { data } = await calculate('liuyao', {
    question: '财运如何？', divinationTime: '2022-05-02T12:00:00+08:00',
    liuyao: { method: 'manual', yaos: [7, 8, 7, 8, 9, 7] },
    prompt: { liuyaoTemplate: 'caifu', schools: ['bushizhengzong'] },
  });
  const [wealth, source] = [data.evidenceAnalysis.lineFacts[1], data.evidenceAnalysis.lineFacts[4]];
  assert.equal(source.monthState.seasonState, '休');
  assert.ok(source.changedYao?.relations.includes('回头克'));
  assert.ok(wealth.constraints.some((item) => item.includes('假空')));
  assert.ok(wealth.constraints.every((item) => !item.includes('卦中动爻生扶')));
  const [evaluation] = evaluateLiuyaoSchoolAlgorithms(data, ['bushizhengzong']);
  assert.equal(evaluation.structuredVerdict?.score, 64);
  assert.ok(evaluation.structuredVerdict.favorableSignals.every((signal) => !signal.includes('原神')));
});

test('liuyao schools 生成结构化流派算法口径核验并在追问时生效', async () => {
  const result = await calculate('liuyao', {
    question: '此事近况如何？',
    divinationTime: '2026-10-15T10:00:00+08:00',
    liuyao: {
      method: 'manual',
      yaos: [7, 8, 9, 7, 6, 8],
    },
    prompt: {
      schools: ['zengshanbuyi', 'bushizhengzong', 'huozhulin'],
    },
  });

  const algs = (result.data as any).evidenceAnalysis.schoolAlgorithms;
  assert.ok(Array.isArray(algs) && algs.length === 3, '应生成三个流派的算法口径核验');
  assert.deepEqual(algs.map((a: any) => a.school), ['zengshanbuyi', 'bushizhengzong', 'huozhulin']);
  assert.ok(algs.every((a: any) => Array.isArray(a.findings) && a.findings.length > 0));
  assert.match(result.prompt.text, /【流派算法口径核验】/);
  assert.match(result.prompt.text, /增删卜易口径/);
  assert.match(result.prompt.text, /卜筮正宗口径/);
  assert.match(result.prompt.text, /火珠林口径/);

  const reprompted = await reprompt({
    method: 'liuyao',
    result,
    question: '换卜筮正宗口径再看一次',
    prompt: { schools: ['bushizhengzong'] },
  });
  assert.match(reprompted.prompt.text, /卜筮正宗口径/);
  assert.doesNotMatch(reprompted.prompt.text, /增删卜易口径/);
});
