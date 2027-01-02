import assert from 'node:assert/strict';
import test from 'node:test';
import { generateLiuyaoChart, getLiuyaoFanFuRelations } from '../../src/systems/liuyao/chart';
import { castLiuyao, castYarrow } from '../../src/systems/liuyao/cast';
import { collectLiuyaoInHexagramSanhe } from '../../src/systems/liuyao/sanhe';
import { getDivinationTime } from '../../src/systems/calendar';
import { calculate, reprompt } from '../../src/core';
import { nowWholeSecondIso, parseWholeSecondIso, toWholeSecondIso } from '../../src/core/whole-second-iso';
import { workerPost } from '../fixtures/worker';
import reference from '../../src/systems/liuyao-reference.json';
import { PROMPT_CATALOG as catalog } from '../../src/prompt/prompt-catalog';
import { evaluateLiuyaoSchoolAlgorithms } from '../../src/systems/school-algorithms/liuyao';
import { analyzeLiuyaoEvidence, type LiuyaoEvidenceTopic } from '../../src/systems/liuyao/evidence';
import { summarizeYaoVerdicts } from '../../src/systems/liuyao/yao-verdicts';
import { collectActiveLineInteractions } from '../../src/systems/liuyao/pattern-chains';
import { buildLiuyaoTopicFocusBlock } from '../../src/systems/liuyao/topic-focus';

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
  assert.equal(chart.sanheInHexagramAll[0]?.group, '木局');
  assert.match(chart.sanheInHexagramAll[0]!.description, /亥卯未齐，待未填实/);
  assert.match(chart.sanheWithDay!.description, /待未填实/);

  const [result] = collectLiuyaoInHexagramSanhe([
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
  assert.equal(chart.guaShenBranch, '酉');
  assert.deepEqual(chart.guaShenAll, matches);

  const prompt = { schools: ['bushizhengzong', 'huozhulin'] };
  const result = await calculate('liuyao', { question: '工作如何', divinationTime, liuyao, prompt });
  const saved = JSON.parse(JSON.stringify(result));
  assert.deepEqual(saved.data.guaShenAll, matches);
  for (const position of [3, 6]) {
    assert.ok(saved.prompt.text.includes(`月卦身：酉（官鬼），落第${position}爻`));
    for (const school of saved.data.evidenceAnalysis.schoolAlgorithms) {
      assert.ok(school.findings.some((finding: string) => finding.includes('月卦身酉') && finding.includes(`落第${position}爻`)));
    }
  }
  const follow = await reprompt({ method: 'liuyao', result: saved, question: '追问' });
  assert.match(follow.prompt.text, /月卦身：酉（官鬼），落第6爻/);
  saved.data.guaShenAll.pop();
  await assert.rejects(reprompt({ method:'liuyao', result:saved, question:'追问' }), { code:'REPROMPT_SNAPSHOT_TAMPERED' });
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

const instant = '2025-01-01T00:00:00Z';

test('随机蓍草分堆能按实际过程核对', () => {
  for (let i = 0; i < 48; i++) {
    const result = castYarrow();
    const splits = result.lines.flatMap((line) => line.changes.map((step) => step.left));
    const reconstructed = castYarrow(splits);
    assert.deepEqual(result.lines, reconstructed.lines);
    assert.deepEqual(result.yaos, reconstructed.yaos);
    assert.equal(result.samplingModel, '余数等概率，类内分堆等概率');
    assert.doesNotMatch(JSON.stringify(result), /"(?:seed|samples|randomTrace|replay)"/i);
  }
  assert.throws(() => castYarrow(Array(18).fill(0)));
  assert.throws(() => castYarrow([1, 2]));
});

test('时间取数、程序模拟三钱与用户提供的三钱在结果和提示词中区分', async () => {
  const question = '原问题';
  const time = await calculate('liuyao', { currentTime: instant, question, liuyao: { method: 'time' } });
  assert.equal(time.data.generation.method, 'time');
  assert.ok(time.data.generation.timeCast);
  assert.equal(time.data.generation.coinThrows, undefined);
  assert.equal(time.data.evidenceAnalysis.generationFact.recordedLineCount, 6);
  assert.equal(time.data.evidenceAnalysis.generationFact.methodLabel, '时间起卦');
  assert.match(time.data.evidenceAnalysis.generationFact.promptText, /农历年支/);
  assert.doesNotMatch(time.data.evidenceAnalysis.generationFact.promptText, /未实摇铜钱|时间戳确定性模拟/);
  const again = await calculate('liuyao', { currentTime: instant, question, liuyao: { method: 'time' } });
  assert.deepEqual(time.data.yaoArray, again.data.yaoArray);
  assert.deepEqual(time.data.generation.timeCast, again.data.generation.timeCast);
  const offset = await calculate('liuyao', { currentTime: instant, question, liuyao: { method: 'time', timezoneOffsetMinutes: -300 } });
  assert.notDeepEqual(time.data.generation.timeCast, offset.data.generation.timeCast);
  assert.ok((await reprompt({ method: 'liuyao', result: JSON.parse(JSON.stringify(time)), question: '追问' })).prompt.text.includes(time.data.originalName));
  assert.ok((await reprompt({ method: 'liuyao', result: JSON.parse(JSON.stringify(offset)), question: '追问' })).prompt.text.includes(offset.data.originalName));

  const throws = Array.from({ length: 6 }, () => ({ coins: [2, 2, 3], total: 7 }));
  const recorded = await calculate('liuyao', { currentTime: instant, question, liuyao: { method: 'coins', coinThrows: throws } });
  const simulated = await calculate('liuyao', { currentTime: instant, question, liuyao: { method: 'coins' } });
  assert.equal(recorded.data.generation.coinSource, 'user-record');
  assert.equal(simulated.data.generation.coinSource, 'simulated');
  assert.match(recorded.data.evidenceAnalysis.generationFact.promptText, /调用方提供/);
  assert.match(simulated.data.evidenceAnalysis.generationFact.promptText, /程序随机模拟/);
  for (const saved of [recorded, simulated]) {
    const reply = await reprompt({ method: 'liuyao', result: JSON.parse(JSON.stringify(saved)), question: '追问' });
    assert.ok(reply.prompt.text.includes(saved.data.originalName));
    assert.match(reply.prompt.text, /追问/);
    const invalid = structuredClone(saved); invalid.data.generation.coinSource = 'unknown' as never;
    await assert.rejects(() => reprompt({ method: 'liuyao', result: invalid, question: '追问' }), /三钱来源/);
  }
});

test('六爻时间起卦与梅花年月日时一致，同辰不变、跨辰切换且拦截篡改', async () => {
  const cases = [
    { label: '北京时间', divinationTime: '2025-05-01T00:30:00Z', liuyao: { method: 'time' as const }, meihua: { method: 'time' as const } },
    { label: '真太阳时', divinationTime: '2025-05-01T15:30:00Z', liuyao: { method: 'time' as const, timeStandard: 'true-solar' as const, longitude: 76 }, meihua: { method: 'time' as const, timeStandard: 'true-solar' as const, longitude: 76 } },
    { label: '晚子时23点换日', divinationTime: '2025-08-10T15:30:00Z', liuyao: { method: 'time' as const, ziHourMode: '23:00' as const }, meihua: { method: 'time' as const, ziHourMode: '23:00' as const } },
    { label: '晚子时00点换日', divinationTime: '2025-08-10T15:30:00Z', liuyao: { method: 'time' as const, ziHourMode: '00:00' as const }, meihua: { method: 'time' as const, ziHourMode: '00:00' as const } },
    { label: '农历闰六月', divinationTime: '2025-08-05T02:15:00Z', liuyao: { method: 'time' as const }, meihua: { method: 'time' as const } },
  ];
  for (const item of cases) {
    const ly = await calculate('liuyao', { question: item.label, divinationTime: item.divinationTime, liuyao: item.liuyao });
    const mh = await calculate('meihua', { question: item.label, divinationTime: item.divinationTime, meihua: item.meihua });
    assert.equal(ly.data.originalName, mh.data.originalName, item.label);
    assert.equal(ly.data.changedName, mh.data.changedName, item.label);
    assert.deepEqual(ly.data.changingYaos.map((line) => line.position), [mh.data.movingYao.position], item.label);
    if (item.label === '农历闰六月') assert.equal(ly.data.generation.timeCast?.isLeapMonth, true);
  }
  const sameA = await calculate('liuyao', { question: '同辰A', divinationTime: '2025-05-01T08:00:00+08:00', liuyao: { method: 'time' } });
  const sameB = await calculate('liuyao', { question: '同辰B', divinationTime: '2025-05-01T08:45:37+08:00', liuyao: { method: 'time' } });
  assert.deepEqual(sameA.data.yaoArray, sameB.data.yaoArray);
  assert.deepEqual(sameA.data.generation.timeCast, sameB.data.generation.timeCast);

  const before = await calculate('liuyao', { question: '辰末', divinationTime: '2025-05-01T08:59:59+08:00', liuyao: { method: 'time' } });
  const after = await calculate('liuyao', { question: '巳初', divinationTime: '2025-05-01T09:00:00+08:00', liuyao: { method: 'time' } });
  assert.notEqual(before.data.generation.timeCast?.timeZhi, after.data.generation.timeCast?.timeZhi);
  assert.notDeepEqual(before.data.yaoArray, after.data.yaoArray);

  const tampered = JSON.parse(JSON.stringify(sameA));
  tampered.data.generation.timeCast.movingYaoIndex = (tampered.data.generation.timeCast.movingYaoIndex % 6) + 1;
  await assert.rejects(() => reprompt({ method: 'liuyao', result: tampered, question: '追问' }), { code: 'REPROMPT_SNAPSHOT_TAMPERED' });
});

test('时间、手摇、随机三钱、手工爻及随机与手工蓍草均可保存追问', async () => {
  const yarrow = castYarrow();
  const yarrowSplits = yarrow.lines.flatMap((line) => line.changes.map((step) => step.left));
  const coinThrows = Array.from({ length: 6 }, () => ({ coins: [2, 2, 3], total: 7 }));
  const methods = [
    { method: 'time' }, { method: 'manual', yaos: [6, 7, 8, 9, 7, 8] },
    { method: 'coins' }, { method: 'coins', coinThrows },
    { method: 'yarrow' }, { method: 'yarrow', yarrowSplits },
  ];
  for (const liuyao of methods) {
    const saved = JSON.parse(JSON.stringify(await calculate('liuyao', { currentTime: instant, question: '原问题', liuyao })));
    const reply = await reprompt({ method: 'liuyao', result: saved, question: '继续追问' });
    assert.match(reply.prompt.text, /继续追问/);
    assert.ok(reply.prompt.text.includes(saved.data.originalName));
    assert.doesNotMatch(JSON.stringify(saved), /"(?:seed|samples|randomTrace|randomTraceStatus)"|随机轨迹|随机种子|\breplay\b|重放/i);
    assert.doesNotMatch(JSON.stringify(reply), /随机轨迹|随机种子|\breplay\b|重放/i);
    if (liuyao.method === 'coins') {
      const altered = structuredClone(saved);
      altered.data.generation.coinThrows[0].total = altered.data.generation.coinThrows[0].total === 6 ? 7 : 6;
      await assert.rejects(() => reprompt({ method: 'liuyao', result: altered, question: '追问' }));
    }
    if (liuyao.method === 'yarrow') {
      assert.match(saved.data.evidenceAnalysis.generationFact.promptText, 'yarrowSplits' in liuyao ? /调用方提供的蓍草分堆/ : /程序随机模拟蓍草分堆/);
      const altered = structuredClone(saved);
      altered.data.generation.yarrow.lines[0].changes[0].remaining++;
      await assert.rejects(() => reprompt({ method: 'liuyao', result: altered, question: '追问' }));
    }
  }
  await assert.rejects(() => calculate('liuyao', { currentTime: instant, question: '问题', liuyao: { method: 'coins', coinThrows: coinThrows.map((item, i) => i ? item : { ...item, total: 8 }) } }));
});

test('Worker HTTP 与 MCP 使用 V2 起卦并复用保存的卦', async () => {
  const send = workerPost('liuyao');
  for (const method of ['time', 'coins', 'yarrow']) {
    const response = await send('/api/calculate', { method: 'liuyao', input: { question: '问题', currentTime: instant, liuyao: { method } } });
    assert.equal(response.status, 200, method);
    const result = await response.json();
    assert.equal(result.data.generation.method, method);
    if (method === 'time') { assert.equal(result.data.generation.coinThrows, undefined); assert.equal(result.data.evidenceAnalysis.generationFact.methodLabel, '时间起卦'); }
    if (method === 'coins') { assert.equal(result.data.generation.coinSource, 'simulated'); assert.match(result.data.evidenceAnalysis.generationFact.promptText, /程序随机模拟/); }
    assert.equal((await send('/api/prompt', { method: 'liuyao', result, question: '继续追问' })).status, 200);
  }
  const response = await send('/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'liuyao', arguments: { currentTime: instant, question: '问题', liuyao: { method: 'yarrow' } } } });
  assert.equal(response.status, 200);
  assert.equal((await response.json()).result.structuredContent.data.generation.yarrow.lines.length, 6);
  const time = await send('/mcp', { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'liuyao', arguments: { currentTime: instant, question: '问题' } } });
  const timeResult = (await time.json()).result.structuredContent;
  assert.equal(timeResult.data.generation.coinThrows, undefined);
  assert.ok(timeResult.data.generation.timeCast);
  assert.equal(timeResult.data.evidenceAnalysis.generationFact.methodLabel, '时间起卦');
  assert.match(timeResult.data.evidenceAnalysis.generationFact.promptText, /农历年月日时|农历年支/);
  assert.doesNotMatch(timeResult.data.evidenceAnalysis.generationFact.promptText, /时间戳确定性模拟/);
});

const currentTime = '2025-01-01T00:00:00Z';
const liuyao = { method: 'manual', yaos: [6, 7, 8, 9, 7, 8] };
const input = { currentTime, question: '工作如何', liuyao };
const staticKun = { method: 'manual' as const, yaos: [8, 8, 8, 8, 8, 8] };

test('飞神旬空可使山火贲的申金伏神出用', async () => {
  const { data } = await calculate('liuyao', {
    ...input, divinationTime: '2024-01-01T12:00:00+08:00',
    liuyao: { method: 'manual', yaos: [7, 8, 7, 8, 8, 7] },
  });
  const ruling = data.evidenceAnalysis.hiddenSpiritVerdicts?.find(({ position }) => position === 3);
  assert.equal(ruling?.branch, '申');
  assert.ok(ruling?.conditions.includes('飞神旬空'));
  assert.equal(ruling.verdict, '有用');
});

test('值月与日刑独立判定，逐爻证据与盘面一致', async () => {
  const { data } = await calculate('liuyao', {
    ...input, divinationTime: '2024-05-08T12:00:00+08:00', liuyao: staticKun,
  });
  const fire = data.yaosDetail[1];
  const fact = data.evidenceAnalysis.lineFacts[1];
  assert.equal(fire.najiaDizhi, '巳');
  assert.equal(fire.isSanxing, true);
  assert.equal(fact.traditionalRelations.sanxingType, '无恩之刑');
  assert.ok(fact.monthState.relations.includes('值月建'));
  assert.ok(fact.dayState.relations.includes('与日辰成刑'));
});

test('丑土遇巳日保留原始绝位，得令论生，休囚无气仍论绝', async () => {
  const at = async (divinationTime: string) => (await calculate('liuyao', {
    ...input, divinationTime, liuyao: staticKun,
  })).data.evidenceAnalysis.lineFacts[3];
  const strong = await at('2024-01-06T12:00:00+08:00');
  assert.equal(strong.traditionalRelations.dayLifeStage, '绝');
  assert.ok(strong.support.includes('日辰巳火生扶'));
  assert.ok(!strong.constraints.includes('日辰逢绝'));
  assert.match(strong.promptText, /日辰巳火生扶/);
  const weak = await at('2024-03-18T12:00:00+08:00');
  assert.equal(weak.traditionalRelations.dayLifeStage, '绝');
  assert.ok(weak.constraints.includes('日辰逢绝'));
});

test('五种六爻问事模板保留盘面证据和提示词的对应关系', async () => {
  for (const topic of ['general', 'ganqing', 'shiye', 'caifu', 'guaishen'] as const) {
    const result = await calculate('liuyao', { ...input, prompt: { topicId: ({ general: 'general', ganqing: 'relationship', shiye: 'career', caifu: 'wealth', guaishen: 'health' } as const)[topic], includeClassics: true, schools: ['huozhulin', 'zengshanbuyi'] } });
    const evidence = result.data.evidenceAnalysis;
    assert.equal(evidence.topic, topic);
    for (const field of ['generationFacts', 'timingConditions', 'counterEvidence', 'calculationChain', 'limitationFacts', 'summaryFact']) assert.ok(!(field in evidence), field);
    for (const field of ['lineFacts', 'hiddenSpiritFacts', 'candidates', 'structureFacts', 'counterEvidenceFacts', 'timingFacts'] as const) {
      for (const item of evidence[field]) assert.ok(result.prompt.text.includes(item.promptText), `${topic}: ${field}`);
    }
    for (const item of evidence.godChain) assert.ok(result.prompt.text.includes(`${item.role}${item.wuxing}：`), `${topic}: godChain`);
    assert.equal(evidence.lineFacts.length, 6);
    assert.equal(evidence.calculationSteps.length, 7);
    assert.ok(evidence.limitations.length >= 6);
    assert.equal(evidence.topic, topic);
    if (topic !== 'general') assert.ok(evidence.candidates.length > 0 && result.prompt.text.includes(evidence.candidates[0].promptText));
    assert.match(result.prompt.text, /多口径合参/);
    for (const classic of reference.classics) assert.ok(result.prompt.text.includes(classic.book));
    assert.doesNotMatch(JSON.stringify(result), /"(?:seed|samples|randomTrace)"|随机轨迹|随机种子|\bseed\b|\breplay\b|重放/i);
  }
});

test('保存六爻盘面可切换问题与模板，伪造盘面会被拒绝', async () => {
  const saved = JSON.parse(JSON.stringify(await calculate('liuyao', input)));
  saved.data.evidenceAnalysis.lineFacts[0].promptText = '伪造证据';
  const next = await reprompt({ method: 'liuyao', result: saved, question: '财务如何', prompt: { topicId: 'wealth' } });
  assert.ok(next.prompt.text.includes('财务如何'));
  assert.ok(next.prompt.text.includes(reference.templates.caifu.split('；')[0]));
  assert.ok(next.prompt.text.includes(saved.data.originalName));
  assert.ok(!next.prompt.text.includes('伪造证据'));
  for (const mutate of [
    (data: any) => { data.originalName = '伪造卦名'; },
    (data: any) => { data.ganzhi.day = '甲子'; },
    (data: any) => { data.yaosDetail[0].sixRelative = '伪造六亲'; },
    (data: any) => { data.timestamp += 3600_000; },
    (data: any) => { data.yaoArray[0] = 7; },
    (data: any) => { data.timezoneOffsetMinutes = 0; },
  ]) {
    const altered = structuredClone(saved);
    mutate(altered.data);
    await assert.rejects(() => reprompt({ method: 'liuyao', result: altered, question: '追问' }));
  }
});

test('六爻全部主题、子主题及时间范围进入任务要求', async () => {
  const result = await calculate('liuyao', input);
  for (const topic of catalog.liuyao.topicIds) {
    const subtopics = (catalog.liuyao.subtopics as Record<string, { id: string; label: string }[]>)[topic] ?? [];
    for (const subtopic of subtopics) {
      const next = await reprompt({ method: 'liuyao', result, question: '追问', prompt: { topicId: topic, subtopicId: subtopic.id } });
      assert.ok(next.prompt.text.split('【解读选择】')[1].includes(subtopic.label), `${topic}/${subtopic.id}`);
    }
  }
  for (const scope of catalog.liuyao.scopeIds) {
    const next = await reprompt({ method: 'liuyao', result, question: '追问', prompt: { scope } });
    assert.match(next.prompt.text, /未提供对应时间资料时明确说明缺口/);
  }
});

test('增删术语对旬空日破的亥水统一作真空', async () => {
  const { data } = await calculate('liuyao', {
    question: '财运如何？', divinationTime: '2024-01-06T12:00:00+08:00',
    liuyao: { method: 'manual', yaos: [8, 8, 8, 8, 8, 8] },
    prompt: { topicId: 'wealth', schools: ['zengshanbuyi'] },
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
    prompt: { topicId: 'wealth', schools: ['bushizhengzong'] },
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
  assert.match(result.prompt.text, /《增删卜易》口径/);
  assert.match(result.prompt.text, /《卜筮正宗》口径/);
  assert.match(result.prompt.text, /《火珠林》口径/);

  const reprompted = await reprompt({
    method: 'liuyao',
    result,
    question: '换卜筮正宗口径再看一次',
    prompt: { schools: ['bushizhengzong'] },
  });
  assert.match(reprompted.prompt.text, /《卜筮正宗》口径/);
  assert.doesNotMatch(reprompted.prompt.text, /《增删卜易》口径/);
});

const NOW = '2026-06-15T08:00:00.000Z';
const ALL_TOPICS: readonly LiuyaoEvidenceTopic[] = [
  'general', 'ganqing', 'shiye', 'caifu', 'guaishen', 'litigation',
  'academic', 'house', 'lost', 'travel', 'family', 'social', 'decision',
];

test('全 13 个 LiuyaoEvidenceTopic 在 analyzeLiuyaoEvidence 中稳定运行且新增主题候选完整', () => {
  const date = new Date(NOW);
  const chart = generateLiuyaoChart(date, castLiuyao(date.getTime(), { method: 'manual', yaos: [6, 7, 8, 9, 7, 6] }), 480);

  for (const topic of ALL_TOPICS) {
    const ev = analyzeLiuyaoEvidence(chart, { topic });
    assert.equal(ev.topic, topic);
    assert.equal(ev.lineFacts.length, 6);
    assert.ok(ev.candidates.length >= 2, `${topic} 应至少包含 2 项候选`);
    if (topic === 'general' || topic === 'guaishen') {
      assert.equal(ev.selectedCandidate, null);
    } else {
      assert.ok(ev.selectedCandidate, `${topic} 应选定主轴候选`);
    }
  }

  const travelEv = analyzeLiuyaoEvidence(chart, { topic: 'travel' });
  assert.equal(travelEv.selectedCandidate?.label, '世爻主轴');
  assert.deepEqual(travelEv.candidates.map((c) => c.label), ['世爻主轴', '应爻辅轴', '车船文书', '旅途平安']);

  const familyEv = analyzeLiuyaoEvidence(chart, { topic: 'family' });
  assert.deepEqual(familyEv.candidates.slice(0, 3).map((c) => c.relative), ['父母', '子孙', '兄弟']);

  const socialEv = analyzeLiuyaoEvidence(chart, { topic: 'social' });
  assert.deepEqual(socialEv.candidates.slice(0, 3).map((c) => c.relative), ['兄弟', '官鬼', '妻财']);

  const decisionEv = analyzeLiuyaoEvidence(chart, { topic: 'decision' });
  assert.equal(decisionEv.selectedCandidate?.label, '我方方案');
  assert.ok(decisionEv.candidates.some((c) => c.label === '彼方方案'));
});

test('general 主题 buildLiuyaoTopicFocusBlock 零输出，且不注入【占事专轴核验】', async () => {
  const res = await calculate('liuyao', {
    question: '整体看看近期运势如何？',
    divinationTime: NOW,
    currentTime: NOW,
    liuyao: { method: 'manual', yaos: [7, 8, 7, 8, 7, 8] },
  });
  assert.equal(res.data.evidenceAnalysis.topic, 'general');
  assert.equal(buildLiuyaoTopicFocusBlock(res.data, res.data.evidenceAnalysis, 'general', '整体看看'), '');
  assert.doesNotMatch(res.prompt.text, /【占事专轴核验】/);
});

test('六爻事业、家宅与健康专轴取用爻、宅位和病神并保持简洁', async () => {
  const cases: Array<{ question: string; yaos: number[]; topic: LiuyaoEvidenceTopic; patterns: RegExp[] }> = [
    {
      question: '今年工作事业升职机会如何？',
      yaos: [6, 7, 8, 9, 7, 6],
      topic: 'shiye',
      patterns: [/官：官3午/, /父\d|父缺|父伏/, /世1妻寅/, /子4动/],
    },
    {
      question: '这套房子买房装修搬家适合居住吗？',
      yaos: [7, 8, 7, 8, 7, 8],
      topic: 'house',
      patterns: [/屋宅与资金：父母/, /资金妻财/, /二爻宅位/, /五爻人位/, /二五|二生五|五生二|二克五|五克二/],
    },
    {
      question: '最近身体失眠生病调理恢复情况如何？',
      yaos: [6, 7, 8, 9, 7, 6],
      topic: 'guaishen',
      patterns: [/主轴与病象：自占世/, /官鬼属/, /非医学诊断或超自然归因/, /医药与制约：.*子孙/],
    },
  ];

  const blocks: string[] = [];
  for (const item of cases) {
    const res = await calculate('liuyao', {
      question: item.question,
      divinationTime: NOW,
      currentTime: NOW,
      liuyao: { method: 'manual', yaos: item.yaos },
    });
    assert.equal(res.data.evidenceAnalysis.topic, item.topic, item.question);
    const block = res.prompt.text.match(/【占事专轴核验】\n[\s\S]*?(?=\n\n【)/)?.[0] ?? '';
    assert.ok(block, `${item.topic} 应输出【占事专轴核验】`);
    const lineCount = block.split('\n').length;
    assert.ok(lineCount >= 2 && lineCount <= 4, `${item.topic} 应保持 2–4 行，实际 ${lineCount} 行`);
    for (const pat of item.patterns) {
      assert.match(block, pat, `${item.topic} 缺少 ${pat}: ${block}`);
    }
    assert.doesNotMatch(block, /成功率|吉凶总分|必然|必定|确诊|鬼神作祟/, `${item.topic} 含禁忌断言`);
    assert.doesNotMatch(block, /\)\)|。。|；；/, `${item.topic} 含重复标点或嵌套括号`);
    blocks.push(block);
  }
  assert.equal(new Set(blocks).size, cases.length, '各主题应呈现不同的盘面证据');
});

test('感情双看分支、失物动静不同盘面差异、以及 reprompt 追问切换主题均正常', async () => {
  const date = new Date(NOW);
  const chart = generateLiuyaoChart(date, castLiuyao(date.getTime(), { method: 'manual', yaos: [7, 8, 7, 8, 7, 8] }), 480);
  const ganqingEv = analyzeLiuyaoEvidence(chart, { topic: 'ganqing' });

  const femaleBlock = buildLiuyaoTopicFocusBlock(chart, ganqingEv, 'ganqing', '我和男朋友最近吵架了能和好吗？');
  const unknownGenderBlock = buildLiuyaoTopicFocusBlock(chart, ganqingEv, 'ganqing', '这段感情后续缘分如何？');
  assert.match(femaleBlock, /女占取官鬼：/);
  assert.match(unknownGenderBlock, /性别未明双看：/);

  const lostEv = analyzeLiuyaoEvidence(chart, { topic: 'lost' });
  const walletBlock = buildLiuyaoTopicFocusBlock(chart, lostEv, 'lost', '钱包丢了能找回吗？');
  const passportBlock = buildLiuyaoTopicFocusBlock(chart, lostEv, 'lost', '护照证件丢了能找回吗？');
  assert.match(walletBlock, /失物定位：妻财/);
  assert.match(passportBlock, /失物定位：父母/);

  const base = await calculate('liuyao', {
    question: '整体看看',
    divinationTime: NOW,
    currentTime: NOW,
    liuyao: { method: 'manual', yaos: [6, 7, 8, 9, 7, 6] },
  });
  assert.doesNotMatch(base.prompt.text, /【占事专轴核验】/);

  const followDecision = await reprompt({
    method: 'liuyao',
    result: JSON.parse(JSON.stringify(base)),
    question: '现在是留任还是换城市二选一做决定？',
    currentTime: NOW,
  });
  assert.match(followDecision.prompt.text, /【占事专轴核验】\n- 双案对照：/);

  const followFamily = await reprompt({
    method: 'liuyao',
    result: JSON.parse(JSON.stringify(base)),
    question: '家里孩子学业之外亲子关系怎么样？',
    currentTime: NOW,
    prompt: { topicId: 'family' },
  });
  assert.match(followFamily.prompt.text, /【占事专轴核验】\n- 亲缘定位：子孙/);
});

test('整秒 ISO 工具与默认 currentTime 均去除毫秒部分', async () => {
  const sample = toWholeSecondIso(new Date('2025-05-01T08:09:10.987Z'));
  assert.equal(sample, '2025-05-01T08:09:10Z');
  assert.equal(parseWholeSecondIso(sample), Date.parse('2025-05-01T08:09:10Z'));
  const nowIso = nowWholeSecondIso();
  assert.match(nowIso, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
  assert.ok(Number.isFinite(parseWholeSecondIso(nowIso)));

  const res = await calculate('liuyao', { question: '默认整秒时间' });
  assert.match(res.currentTime, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
  assert.equal(res.data.timestamp % 1000, 0);
});

test('自刑仅单支在动爻另一支由变爻带出时归类为跨爻变刑', () => {
  const date = new Date('2024-01-06T12:00:00+08:00');
  const chart = generateLiuyaoChart(date, castLiuyao(date.getTime(), { method: 'manual', yaos: [7, 7, 7, 7, 7, 7] }));
  const base = chart.yaosDetail[0]!;
  const res = collectActiveLineInteractions({
    activeYaos: [
      { ...base, position: 1, najiaDizhi: '辰', wuxing: '土', isChanging: false, isHiddenMove: true },
      { ...base, position: 2, najiaDizhi: '卯', wuxing: '木', isChanging: true, isHiddenMove: false, changedYao: { ...base.changedYao!, dizhi: '辰', wuxing: '土' } },
    ],
    monthBranch: '丑',
    dayBranch: '子',
    targetElem: '水',
  });
  assert.ok(res.secondaryChains.some((item) => item.includes('跨爻变刑') && item.includes('辰辰')));
  assert.ok(!res.primaryChains.some((item) => item.includes('动变刑') && item.includes('辰辰')));
});

test('回头生不受空亡、月破或休囚回头克动爻误报受制', () => {
  const date = new Date('2024-01-06T12:00:00+08:00');
  const baseChart = generateLiuyaoChart(date, castLiuyao(date.getTime(), { method: 'manual', yaos: [7, 7, 7, 7, 7, 7] }));
  const yao0 = baseChart.yaosDetail[0]!;
  const yao1 = baseChart.yaosDetail[1]!;
  const targetYao = {
    ...yao0,
    position: 1,
    sixRelative: '妻财',
    najiaDizhi: '寅',
    wuxing: '木',
    seasonState: '旺',
    isChanging: true,
    isHiddenMove: false,
    isVoid: false,
    isMonthBreak: false,
    isDayBreak: false,
    isRiMu: false,
    isDongMu: false,
    isRiJue: false,
    isHuaMu: false,
    isHuaJue: false,
    changeDirection: undefined,
    changeRelations: ['回头生'],
    changedYao: { ...yao0.changedYao!, dizhi: '子', wuxing: '水', isVoid: false },
  };
  const ineffectiveVoidMover = {
    ...yao1,
    position: 2,
    najiaDizhi: '午',
    wuxing: '火',
    seasonState: '旺',
    isChanging: true,
    isVoid: true,
    isMonthBreak: false,
    changeRelations: [],
  };
  const ineffectiveBreakMover = {
    ...yao1,
    position: 3,
    najiaDizhi: '丑',
    wuxing: '土',
    seasonState: '休',
    isChanging: true,
    isVoid: false,
    isMonthBreak: true,
    changeRelations: [],
  };
  const ineffectiveWeakCountered = {
    ...yao1,
    position: 4,
    najiaDizhi: '午',
    wuxing: '火',
    seasonState: '休',
    isChanging: true,
    isVoid: false,
    isMonthBreak: false,
    changeRelations: ['回头克'],
  };
  const makeVerdict = (other: typeof ineffectiveVoidMover) => {
    const chart = {
      ...baseChart,
      yaosDetail: [targetYao, other, ...baseChart.yaosDetail.slice(2).map((y) => ({ ...y, isChanging: false, isHiddenMove: false }))],
    };
    const ev = analyzeLiuyaoEvidence(chart, { topic: 'caifu' });
    return summarizeYaoVerdicts(chart, ev);
  };
  assert.doesNotMatch(makeVerdict(ineffectiveVoidMover), /回头生\(受/);
  assert.doesNotMatch(makeVerdict(ineffectiveBreakMover), /回头生\(受/);
  assert.doesNotMatch(makeVerdict(ineffectiveWeakCountered), /回头生\(受/);
  const effectiveMover = { ...ineffectiveVoidMover, isVoid: false };
  assert.match(makeVerdict(effectiveMover), /回头生\(受2午冲制\)/);
});
