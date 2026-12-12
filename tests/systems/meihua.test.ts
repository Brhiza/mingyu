import assert from 'node:assert/strict';
import test from 'node:test';
import { calculate, reprompt } from '../../src/core';
import { generateMeihuaChart } from '../../src/systems/meihua/chart';
import { analyzeMeihuaEvidence } from '../../src/systems/meihua/evidence';
import worker from '../../src/worker';
import { PROMPT_CATALOG as catalog } from '../../src/prompt/prompt-catalog';
import { buildJinkoujueTopicFocusBlock } from '../../src/systems/jinkoujue/topic-focus';
import { buildMeihuaTopicFocusBlock } from '../../src/systems/meihua/topic-focus';
import { buildTaiyiTopicFocusBlock } from '../../src/systems/taiyi/topic-focus';

const currentTime = '2025-01-01T00:00:00Z';
const base = { question: '工作如何', currentTime };
const examples = [
  { method: 'time' }, { method: 'number', number: 135 }, { method: 'sound', soundCount: 5 },
  { method: 'character', characterText: '明', characterLeftStrokes: 4, characterRightStrokes: 4 },
  { method: 'character', characterText: '天地', characterStrokeCounts: [4, 6] },
  { method: 'character', characterText: '天地玄黄', characterTones: [1, 2, 3, 4] },
  { method: 'character', characterCount: 11 },
  { method: 'direction', direction: 'east', objectType: 'fire' },
] as const;

test('天风姤的两个乾金互卦都克原体巽木', () => {
  const chart = generateMeihuaChart(new Date('2025-01-16T16:00:00+08:00'), { method: 'random' }, {
    upperTrigramIndex: 1, lowerTrigramIndex: 5, movingYaoIndex: 4,
  });
  const evidence = analyzeMeihuaEvidence(chart);
  const process = evidence.stages.find(({ stage }) => stage === 'process');
  assert.equal(chart.originalName, '天风姤');
  assert.ok(process);
  assert.deepEqual([process.ti.name, process.yong.name], ['乾', '乾']);
  assert.equal(process.relation, '体互克原体、用互克原体');
  assert.deepEqual(process.support, []);
  assert.deepEqual(process.constraints, ['体互克原体', '用互克原体']);
  assert.ok(evidence.counterEvidenceFacts.some(({ stage, detail }) => stage === 'process' && detail.includes('用互克原体')));
});

test('观梅先天应期取兑卦庚辛、申酉卦气', async () => {
  const { data } = await calculate('meihua', {
    ...base, currentTime: '2025-01-16T16:00:00+08:00', meihua: { method: 'time' },
  });
  assert.equal(data.originalName, '泽火革');
  assert.equal(data.changedName, '泽山咸');
  const [first] = data.evidenceAnalysis.candidateTriggers;
  assert.equal(first.kind, '先天卦气');
  assert.equal(first.trigram, '兑');
  assert.deepEqual(first.stems, ['庚', '辛']);
  assert.deepEqual(first.branches, ['申', '酉']);
  assert.ok(data.evidenceAnalysis.candidateTriggers.every((trigger) => !('base' in trigger)));
});

test('后天方位保留卦数加时数，整除六标明余零取上爻', async () => {
  const { data, prompt } = await calculate('meihua', {
    ...base, currentTime: '2025-01-16T12:00:00+08:00',
    meihua: { method: 'direction', objectType: 'heaven', direction: 'east' },
  });
  const { calculationFact, candidateTriggers } = data.evidenceAnalysis;
  const [first] = candidateTriggers;
  assert.equal(first.kind, '方位数基数');
  assert.equal(first.base, 12);
  assert.equal(first.timeZhiIndex, 7);
  const step = calculationFact.steps.find(({ target }) => target === '动爻');
  assert.ok(step);
  assert.equal(step.remainder, 0);
  assert.equal(step.result, 6);
  assert.match(step.promptText, /余 0，取第 6 爻/);
  assert.ok(calculationFact.promptText.includes(step.promptText));
});

test('随机起卦覆盖六十四卦与六个动爻，结果不暴露内部随机轨迹', () => {
  const date = new Date(currentTime), names = new Set<string>();
  for (let upper = 1; upper <= 8; upper++) for (let lower = 1; lower <= 8; lower++) for (let moving = 1; moving <= 6; moving++) {
    const chart = generateMeihuaChart(date, { method: 'random' }, { upperTrigramIndex: upper, lowerTrigramIndex: lower, movingYaoIndex: moving });
    names.add(chart.originalName);
    assert.equal(chart.calculation.upperTrigramIndex, upper);
    assert.equal(chart.calculation.lowerTrigramIndex, lower);
    assert.equal(chart.movingYao.position, moving);
    assert.doesNotMatch(JSON.stringify(chart), /"(?:seed|samples|randomTrace|replay)"/i);
  }
  assert.equal(names.size, 64);
});

test('每种起法的提示词引用实际卦爻证据、经典和所选口径', async () => {
  for (const settings of examples) {
    const result = await calculate('meihua', { ...base, meihua: settings, prompt: { schools: ['tiyong', 'xiangshu'], includeClassics: true } });
    const evidence = result.data.evidenceAnalysis;
    for (const field of ['hexagramStructureFacts', 'yaoStructureFacts', 'stages', 'transitionFacts', 'traditionalFacts'] as const) {
      for (const fact of evidence[field]) assert.ok(result.prompt.text.includes(fact.promptText), `${settings.method}/${field}`);
    }
    for (const fact of evidence.counterEvidenceFacts.filter((item) => item.type !== '体用关系限制' && item.type !== '体卦月令限制')) {
      assert.ok(result.prompt.text.includes(fact.promptText), `${settings.method}/counterEvidenceFacts`);
    }
    assert.ok(evidence.timingFacts.length > 0 && result.prompt.text.includes('【应期条件】'));
    assert.equal(evidence.yaoStructureFacts.length, 6); assert.equal(evidence.stages.length, 3);
    assert.match(result.prompt.text, /多口径合参/); assert.match(result.prompt.text, /经典依据/);
  }
});

test('随机原卦追问和主题选项使用同一卦面', async () => {
  const random = await calculate('meihua', { ...base, meihua: { method: 'random' } });
  assert.doesNotMatch(JSON.stringify(random), /"(?:seed|samples|randomTrace|randomTraceStatus)"|随机轨迹|随机种子|\breplay\b|重放/i);
  for (const topic of catalog.meihua.topicIds) {
    for (const subtopic of (catalog.meihua.subtopics as Record<string, { id: string; label: string }[]>)[topic] ?? []) {
      const next = await reprompt({ method: 'meihua', result: random, question: '接下来怎么做', prompt: { topicId: topic, subtopicId: subtopic.id } });
      assert.ok(next.prompt.text.includes(random.data.originalName));
      assert.ok(next.prompt.text.split('【解读选择】')[1].includes(subtopic.label));
      assert.doesNotMatch(JSON.stringify(next), /随机轨迹|随机种子|\breplay\b|重放/i);
    }
  }
  for (const scope of catalog.meihua.scopeIds) {
    const next = await reprompt({ method: 'meihua', result: random, question: '追问', prompt: { scope } });
    assert.match(next.prompt.text, /未提供对应时间资料时明确说明缺口/);
  }
});

test('每种起法的保存盘面可追问，并拒绝修改的计算资料', async () => {
  for (const settings of [...examples, { method: 'random' } as const]) {
    const result = JSON.parse(JSON.stringify(await calculate('meihua', { ...base, meihua: settings })));
    const next = await reprompt({ method: 'meihua', result, question: '原卦追问' });
    assert.match(next.prompt.text, /原卦追问/);
    assert.ok(next.prompt.text.includes(result.data.originalName));
    const altered = structuredClone(result);
    altered.data.analysis.tiSeasonState = '伪造';
    await assert.rejects(() => reprompt({ method: 'meihua', result: altered, question: '追问' }));
  }
});

test('梅花复用盘面重新验证取数和关键事实，不接受无效输入', async () => {
  const saved = JSON.parse(JSON.stringify(await calculate('meihua', { ...base, meihua: { method: 'number', number: 135 } })));
  saved.data.evidenceAnalysis.stages[0].promptText = '伪造证据';
  const next = await reprompt({ method: 'meihua', result: saved, question: '追问', prompt: { topicId: 'career', subtopicId: 'job-change', schools: ['yaoci'] } });
  assert.doesNotMatch(next.prompt.text, /伪造证据/);
  assert.match(next.prompt.text, /工作变动/);
  for (const mutate of [
    (d: any) => { d.originalName = '伪造卦名'; },
    (d: any) => { d.calculation.upperTrigramIndex = 2; },
    (d: any) => { d.tiGua.element = '火'; },
    (d: any) => { d.ganzhi.day = '甲子'; },
  ]) {
    const altered = structuredClone(saved); mutate(altered.data);
    await assert.rejects(() => reprompt({ method: 'meihua', result: altered, question: '追问' }));
  }
  for (const meihua of [{ method: 'number' }, { method: 'time', number: 2 }, { method: 'direction', direction: 'east' }, { method: 'character', characterText: '天地' }, { method: 'random', seed: 'x' }]) {
    await assert.rejects(() => calculate('meihua', { ...base, meihua }));
  }
});

test('Worker 的 HTTP 和 MCP 使用相同梅花盘面与提示词', async () => {
  const env = { ASSETS: { fetch: async () => new Response('asset') }, ENABLED_METHODS: 'meihua' };
  const send = (path: string, body: unknown) => worker.fetch(new Request(`https://local${path}`, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify(body) }), env);
  const input = { ...base, meihua: { method: 'number', number: 135 } };
  const http = await send('/api/calculate', { method: 'meihua', input });
  assert.equal(http.status, 200);
  const result = await http.json();
  const next = await send('/api/prompt', { method: 'meihua', result, question: '追问' });
  assert.equal(next.status, 200);
  const mcp = await send('/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'meihua', arguments: input } });
  assert.equal(mcp.status, 200);
  assert.equal((await mcp.json()).result.structuredContent.data.originalName, result.data.originalName);
});

test('梅花易数支持真太阳时经度校正与追问复算', async () => {
  const iso = '2025-05-01T15:30:00Z';
  const beijing = await calculate('meihua', { question: '合作前景', currentTime: iso, meihua: { method: 'time', timeStandard: 'beijing' } });
  const kashgar = await calculate('meihua', { question: '合作前景', currentTime: iso, meihua: { method: 'time', timeStandard: 'true-solar', longitude: 76 } });
  assert.notEqual(kashgar.data.ganzhi.hour, beijing.data.ganzhi.hour);
  assert.equal(kashgar.data.calculation.timeStandard, 'true-solar');
  const next = await reprompt({ method: 'meihua', result: JSON.parse(JSON.stringify(kashgar)), question: '继续问' });
  assert.match(next.prompt.text, /真太阳时/);
  await assert.rejects(() => calculate('meihua', { question: '缺经度', currentTime: iso, meihua: { method: 'time', timeStandard: 'true-solar' } }));
  await assert.rejects(() => calculate('meihua', { question: '多经度', currentTime: iso, meihua: { method: 'time', timeStandard: 'beijing', longitude: 116 } }));
});


test('梅花时间起卦晚子时 23:00 子初换日同步推进农历日与 00:00 零点换日对比', () => {
  const lateZi = new Date('2025-01-16T23:30:00+08:00');
  const forward = generateMeihuaChart(lateZi, { method: 'time', ziHourMode: '23:00' });
  const zeroHour = generateMeihuaChart(lateZi, { method: 'time', ziHourMode: '00:00' });
  assert.equal(forward.calculation.timeZhi, '子');
  assert.equal(zeroHour.calculation.timeZhi, '子');
  assert.equal(forward.calculation.day, 18);
  assert.equal(zeroHour.calculation.day, 17);
  const todayNoon = generateMeihuaChart(new Date('2025-01-16T12:00:00+08:00'), { method: 'time' });
  const nextNoon = generateMeihuaChart(new Date('2025-01-17T12:00:00+08:00'), { method: 'time' });
  assert.equal(forward.ganzhi.day, nextNoon.ganzhi.day);
  assert.equal(zeroHour.ganzhi.day, todayNoon.ganzhi.day);
  const defaultChart = generateMeihuaChart(lateZi, { method: 'time' });
  assert.equal(defaultChart.calculation.day, forward.calculation.day);
  assert.equal(defaultChart.ganzhi.day, forward.ganzhi.day);
});

const NOW = '2026-06-15T04:00:00Z';

const TOPIC_CASES = [
  { topic: '健康', question: '最近总是失眠乏力、身体不太舒服，健康调养需要注意什么？' },
  { topic: '失物', question: '昨晚家门钥匙和证件弄丢了，还能找回来吗？' },
  { topic: '抉择', question: '眼下有两个方案摆在面前，该留还是该转，怎么抉择？' },
] as const;

function extractBlock(text: string, headerPrefix: string): string {
  const start = text.indexOf(headerPrefix);
  assert.notEqual(start, -1, `缺少专轴标题：${headerPrefix}`);
  const rest = text.slice(start);
  const end = rest.indexOf('\n\n');
  return (end === -1 ? rest : rest.slice(0, end)).trim();
}

function assertCompactAndSafe(label: string, block: string, expectedTitle: string) {
  const lines = block.split('\n');
  assert.equal(lines.length, 3, `${label} 应为紧凑 3 行`);
  assert.ok(lines[0]!.startsWith(expectedTitle), `${label} 首行应为 ${expectedTitle}`);
  assert.doesNotMatch(block, /总分|成功率|确诊|处方|用药/u, `${label} 不得输出总分、成功率或医疗诊断词`);
}

test('通用与空问题在梅花/金口诀/太乙专轴中零输出', async () => {
  const genericQ = '最近整体情况怎么样？';
  const [mh, jk, ty] = await Promise.all([
    calculate('meihua', { question: genericQ, divinationTime: NOW, currentTime: NOW, meihua: { method: 'time' } }),
    calculate('jinkoujue', { question: genericQ, divinationTime: NOW, currentTime: NOW, jinkoujue: { method: 'time' } }),
    calculate('taiyi', { question: genericQ, currentTime: NOW, taiyi: { scope: 'hour', date: NOW } }),
  ]);

  assert.equal(buildMeihuaTopicFocusBlock(mh.data as never, ''), '');
  assert.equal(buildMeihuaTopicFocusBlock(mh.data as never, genericQ), '');
  assert.equal(buildJinkoujueTopicFocusBlock(jk.data as never, '   '), '');
  assert.equal(buildJinkoujueTopicFocusBlock(jk.data as never, genericQ), '');
  assert.equal(buildTaiyiTopicFocusBlock(ty.data.chart as never, ''), '');
  assert.equal(buildTaiyiTopicFocusBlock(ty.data.chart as never, genericQ), '');

  assert.doesNotMatch(mh.prompt.text, /【梅花占事专轴/u);
  assert.doesNotMatch(jk.prompt.text, /【金口诀占事专轴/u);
  assert.doesNotMatch(ty.prompt.text, /【太乙占事专轴/u);
});

test('梅花易数 代表性占事专轴真实联动体用旺衰、方位与象意', async () => {
  for (const { topic, question } of TOPIC_CASES) {
    const res = await calculate('meihua', {
      question,
      divinationTime: NOW,
      currentTime: NOW,
      meihua: { method: 'number', number: 18 },
    });
    const block = extractBlock(res.prompt.text, '【梅花占事专轴·');
    assertCompactAndSafe(`梅花·${topic}`, block, `【梅花占事专轴·${topic}】`);
    if (topic === '失物') {
      assert.match(block, /(?:西北|正北|东北|正东|东南|正南|西南|正西)/u);
      assert.match(block, /动/u);
    }
    if (topic === '健康') {
      assert.match(block, /非医疗诊断/u);
      assert.match(block, /(?:肝胆|心血|脾胃|肺系|肾泌)/u);
    }
  }
});

test('金口诀 代表性占事专轴真实联动四位、空亡、五动三动与四大空亡', async () => {
  for (const { topic, question } of TOPIC_CASES) {
    const res = await calculate('jinkoujue', {
      question,
      divinationTime: NOW,
      currentTime: NOW,
      jinkoujue: { method: 'branch', branch: '午' },
    });
    const block = extractBlock(res.prompt.text, '【金口诀占事专轴·');
    assertCompactAndSafe(`金口诀·${topic}`, block, `【金口诀占事专轴·${topic}】`);
    assert.match(block, /用爻/u);
    if (topic === '失物') {
      assert.match(block, /地分午\(正南\)/u);
    }
    if (topic === '健康') {
      assert.match(block, /非医疗诊断/u);
      assert.match(block, /(?:肝胆|心血|脾胃|肺系|肾泌)/u);
    }
  }
});

test('太乙神数 代表性占事专轴真实联动主客算、攻守定势、十六神与避阻方位', async () => {
  for (const { topic, question } of TOPIC_CASES) {
    const res = await calculate('taiyi', {
      question,
      currentTime: NOW,
      taiyi: { scope: 'hour', date: NOW },
    });
    const block = extractBlock(res.prompt.text, '【太乙占事专轴·');
    assertCompactAndSafe(`太乙·${topic}`, block, `【太乙占事专轴·${topic}】`);
    assert.match(block, /(?:主算|太乙)/u);
    if (topic === '抉择') {
      assert.match(block, /(?:利主守|利客攻|主客)/u);
      assert.match(block, /十六神/u);
    }
    if (topic === '健康') {
      assert.match(block, /非医疗诊断/u);
    }
  }
});

test('梅花、金口诀、太乙 promptFor* 快照重生成与首算完全一致', async () => {
  const mhQ = '昨晚背包和身份证丢失了，去哪个方向能找回？';
  const mh = await calculate('meihua', { question: mhQ, divinationTime: NOW, currentTime: NOW, meihua: { method: 'time' } });
  const mhFollow = await reprompt({ method: 'meihua', result: JSON.parse(JSON.stringify(mh)), question: mhQ, currentTime: NOW });
  assert.equal(mhFollow.prompt.text, mh.prompt.text);

  const jkQ = '这次合同纠纷起诉维权能占主动吗？';
  const jk = await calculate('jinkoujue', { question: jkQ, divinationTime: NOW, currentTime: NOW, jinkoujue: { method: 'time' } });
  const jkFollow = await reprompt({ method: 'jinkoujue', result: JSON.parse(JSON.stringify(jk)), question: jkQ, currentTime: NOW });
  assert.equal(jkFollow.prompt.text, jk.prompt.text);

  const tyQ = '今年是守住本盘还是主动开拓新赛道？';
  const ty = await calculate('taiyi', { question: tyQ, currentTime: NOW, taiyi: { scope: 'year', year: 2026 } });
  const tyFollow = await reprompt({ method: 'taiyi', result: JSON.parse(JSON.stringify(ty)), question: tyQ, currentTime: NOW });
  assert.equal(tyFollow.prompt.text, ty.prompt.text);
});
