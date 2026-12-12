import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { calculate, reprompt } from '../../src/core';
import { generateLiurenChart } from '../../src/systems/liuren/chart';
import { PROMPT_CATALOG as catalog } from '../../src/prompt/prompt-catalog';
import worker from '../../src/worker';
import { SolarTerm } from 'tyme4ts';
import { getDivinationTime, getMonthLeaderByZhongqi, getSolarTermName } from '../../src/systems/calendar';
import { trueSolarTime } from '../../src/systems/astronomy/true-solar';
import { TIANJIANG } from '../../src/systems/liuren/plate';
import promptTopics from '../../src/systems/liuren/prompt-topics.json';
import { buildLiurenTopicFocusBlock } from '../../src/systems/liuren/topic-focus';
import type { LiurenData } from '../../src/systems/liuren/types';

const currentTime = '2025-01-01T00:00:00Z';
const base = { question: '事业如何', currentTime };

test('大六壬保留涉害与八专宗门并分别标记缀瑕、独足', () => {
  for (const [instant, day, monthLeader, hourBranch, rule, mainTag, subTag, branches] of [
    ['2024-01-04T00:00:00+08:00', '丁卯', '丑', '子', '涉害法', '涉害', '缀瑕', ['辰', '巳', '午']],
    ['2025-08-18T08:00:00+08:00', '己未', '午', '辰', '八专法', '八专', '独足', ['酉', '酉', '酉']],
  ] as const) {
    const chart = generateLiurenChart(new Date(instant));
    assert.deepEqual([chart.ganzhi.day, chart.monthLeader, chart.divinationBranch], [day, monthLeader, hourBranch]);
    assert.equal(chart.transmissionRule, rule);
    assert.deepEqual(chart.threeTransmissions.map(({ branch }) => branch), branches);
    assert.ok(chart.patternTags?.includes(mainTag));
    assert.ok(chart.patternTags?.includes(subTag));
  }
});

test('大六壬各传同时保留日干十二长生和月令旺衰', () => {
  const chart = generateLiurenChart(new Date('2026-01-10T03:00:00+08:00'));
  assert.equal(chart.ganzhi.day, '甲申');
  assert.deepEqual(chart.threeTransmissions.map(({ branch, dayStemStage }) => [branch, dayStemStage]),
    [['子', '沐浴'], ['亥', '长生'], ['戌', '养']]);
  const { seasonState, dayStemRelation, xunStem } = chart.threeTransmissions[1];
  assert.deepEqual([seasonState, dayStemRelation, xunStem], ['死', '水生木', '丁']);
});

test('大六壬在月将、中气和昼夜样例中保留天地盘、四课、三传和证据', async () => {
  const instants = ['2024-02-04T08:20:00Z', '2024-02-04T08:30:00Z', '2024-02-19T04:00:00Z', '2024-02-19T06:00:00Z'];
  for (let month = 1; month <= 12; month++) for (const hour of ['00', '12']) instants.push(`2025-${String(month).padStart(2, '0')}-15T${hour}:00:00Z`);
  const rules = new Set<string>();
  for (const instant of instants) {
    const result = await calculate('liuren', { ...base, divinationTime: instant });
    assert.equal(result.data.heavenlyPlate.length, 12);
    assert.equal(result.data.fourLessons.length, 4);
    assert.equal(result.data.threeTransmissions.length, 3);
    assert.equal(result.data.evidenceAnalysis?.plateFact.status, '完整');
    assert.equal('evidence' in result.data.evidenceAnalysis!, false);
    assert.equal('promptText' in result.data.evidenceAnalysis!, false);
    assert.equal(result.data.evidenceAnalysis!.platePositionFacts.length, 12);
    assert.equal(result.data.evidenceAnalysis!.lessons.length, 4);
    assert.ok(result.data.evidenceAnalysis!.calculationSteps.length > 0);
    assert.ok(result.data.evidenceAnalysis!.ordinaryTransmissionAdjudicationFact);
    assert.ok(result.data.evidenceAnalysis!.traditionalFacts.length > 0);
    assert.ok(result.prompt.text.includes(result.data.transmissionRule!));
    assert.ok(result.data.evidenceAnalysis!.transmissions.every((item) => result.prompt.text.includes(item.promptText)));
    rules.add(result.data.transmissionRule!);
  }
  assert.ok(rules.size >= 4, `样例仅覆盖 ${[...rules].join('、')}`);
});

test('天后入传时将性为阴水', async () => {
  const { data } = await calculate('liuren', { ...base, divinationTime: '2025-01-01T13:00:00+08:00' });
  for (const index of [0, 2]) {
    assert.equal(data.threeTransmissions[index].god, '天后');
    assert.equal(data.threeTransmissions[index].branch, '寅');
  }
  assert.equal(data.tianJiangProps?.天后.wuxing, '水');
  assert.equal(data.tianJiangProps?.天后.yinYang, '阴');
});

test('四种断课模板及全部口径进入提示词并与课盘位置一致', async () => {
  for (const template of ['general', 'ganqing', 'shiye', 'caifu'] as const) {
    const result = await calculate('liuren', { ...base, prompt: { liurenTemplate: template, schools: ['keti', 'bifafu', 'leishen'], includeClassics: true } });
    const labels = { general: '通用', ganqing: '感情关系', shiye: '事业工作', caifu: '财富财运' };
    assert.ok(result.prompt.text.includes(`【类神定位】\n${labels[template]}（类神定位）`));
    for (const label of ['课体法', '《毕法赋》法', '类神神将法', '多口径', '经典依据']) assert.ok(result.prompt.text.includes(label));
  }
  await assert.rejects(() => calculate('liuren', { ...base, prompt: { liurenTemplate: 'bad' } }));
  await assert.rejects(() => calculate('liuren', { ...base, divinationTime: '2025-01-01' }));
});

test('原课追问重建证据并校验盘面，主题与细项进入任务', async () => {
  const saved = JSON.parse(JSON.stringify(await calculate('liuren', base)));
  saved.data.evidenceAnalysis = { injected: '伪造证据' };
  const result = await reprompt({ method: 'liuren', result: saved, question: '是否适合跳槽', prompt: { liurenTemplate: 'shiye', topicId: 'career', subtopicId: 'job-change' } });
  assert.match(result.prompt.text, /是否适合跳槽/);
  assert.match(result.prompt.text.split('【解读选择】')[1], /工作变动/);
  assert.doesNotMatch(result.prompt.text, /伪造证据/);
  for (const mutate of [
    (data: any) => { data.heavenlyPlate[0].god = '伪造'; },
    (data: any) => { data.fourLessons[0].upper = '伪造'; },
    (data: any) => { data.threeTransmissions[0].branch = '伪造'; },
    (data: any) => { data.timestamp += 3600_000; },
  ]) {
    const bad = structuredClone(saved); mutate(bad.data);
    await assert.rejects(() => reprompt({ method: 'liuren', result: bad, question: '追问' }), /不一致/);
  }
  const baseline = JSON.parse(readFileSync(new URL('../fixtures/prompt-capabilities-baseline.json', import.meta.url), 'utf8'));
  const original = baseline.promptCapabilities.find((item: any) => item.methodId === 'liuren');
  assert.deepEqual(catalog.liuren.topicIds, original.topicIds);
  assert.deepEqual(catalog.liuren.subtopics, original.subtopics);
  for (const [topicId, choices] of Object.entries(catalog.liuren.subtopics)) for (const choice of choices as { id: string; label: string }[]) {
    const response = await reprompt({ method: 'liuren', result: saved, question: '追问', prompt: { topicId, subtopicId: choice.id } });
    assert.ok(response.prompt.text.split('【解读选择】')[1].includes(choice.label));
  }
});

test('Worker HTTP 与 MCP 使用同一大六壬盘面和提示词', async () => {
  const env = { ASSETS: { fetch: async () => new Response('asset') }, ENABLED_METHODS: 'liuren' };
  const send = (path: string, body: unknown) => worker.fetch(new Request(`https://local${path}`, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify(body) }), env);
  const response = await send('/api/calculate', { method: 'liuren', input: base });
  assert.equal(response.status, 200);
  const saved = await response.json();
  assert.equal((await send('/api/prompt', { method: 'liuren', result: saved, question: '追问' })).status, 200);
  const mcp = await send('/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'liuren', arguments: base } });
  assert.equal(mcp.status, 200);
  assert.deepEqual((await mcp.json()).result.structuredContent.data.threeTransmissions, saved.data.threeTransmissions);
});

test('真太阳时跨节气、中气和日时边界时，年月与月将仍取实际起课时刻', () => {
  let differentDayOrHour = 0, crossedTerm = 0;
  for (let index = 0; index < 24; index++) {
    const term = SolarTerm.fromIndex(2024, index).getJulianDay().getSolarTime();
    const instant = Date.UTC(term.getYear(), term.getMonth() - 1, term.getDay(), term.getHour() - 8, term.getMinute(), term.getSecond());
    for (const delta of [-1000, 1000]) for (const longitude of [75, 116.4, 150]) {
      const date = new Date(instant + delta), correction = trueSolarTime(date, longitude), adjusted = new Date(correction.effectiveTimestamp);
      const actual = generateLiurenChart(adjusted, date);
      assert.deepEqual([actual.ganzhi.year, actual.ganzhi.month], [getDivinationTime(date).ganzhi.year, getDivinationTime(date).ganzhi.month]);
      assert.deepEqual([actual.ganzhi.day, actual.ganzhi.hour], [getDivinationTime(adjusted).ganzhi.day, getDivinationTime(adjusted).ganzhi.hour]);
      assert.equal(actual.monthLeader, getMonthLeaderByZhongqi(date.getTime()));
      assert.ok(actual.lessonSummary?.includes(getSolarTermName(date.getTime())));
      if (actual.ganzhi.day !== getDivinationTime(date).ganzhi.day || actual.ganzhi.hour !== getDivinationTime(date).ganzhi.hour) differentDayOrHour++;
      if (getSolarTermName(adjusted.getTime()) !== getSolarTermName(date.getTime())) crossedTerm++;
    }
  }
  assert.ok(differentDayOrHour > 0 && crossedTerm > 0);
});

test('真太阳时起课及追问保留实际占时、经度并拒绝篡改', async () => {
  const input = { question: '工作如何', divinationTime: '2024-02-19T04:10:00Z', liuren: { timeStandard: 'true-solar', longitude: 75 } };
  const saved = JSON.parse(JSON.stringify(await calculate('liuren', input)));
  assert.equal(saved.data.timeContext.referenceTimestamp, Date.parse(input.divinationTime));
  assert.equal(saved.data.termReferenceTimestamp, Date.parse(input.divinationTime));
  assert.match(saved.prompt.text, /年月及节气依实际起课时刻，日时依真太阳时/);
  assert.match((await reprompt({ method: 'liuren', result: saved, question: '继续问' })).prompt.text, /继续问/);
  for (const mutate of [
    (data: any) => { data.timeContext.longitude += 1; },
    (data: any) => { data.timeContext.totalCorrectionMinutes += 1; },
    (data: any) => { data.termReferenceTimestamp += 1000; },
    (data: any) => { data.timestamp += 1000; },
    (data: any) => { delete data.timeContext; },
  ]) {
    const bad = structuredClone(saved); mutate(bad.data);
    await assert.rejects(() => reprompt({ method: 'liuren', result: bad, question: '追问' }));
  }
  await assert.rejects(() => calculate('liuren', { question: '问题', liuren: { timeStandard: 'true-solar' } }));
  await assert.rejects(() => calculate('liuren', { question: '问题', liuren: { longitude: 116 } }));
  await assert.rejects(() => calculate('liuren', { question: '问题', liuren: { timeStandard: 'beijing', longitude: 116 } }));
});

test('Worker HTTP 与 MCP 使用同一真太阳时课盘和原课追问', async () => {
  const env = { ASSETS: { fetch: async () => new Response('asset') }, ENABLED_METHODS: 'liuren' };
  const send = (path: string, body: unknown) => worker.fetch(new Request(`https://local${path}`, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify(body) }), env);
  const input = { question: '工作如何', divinationTime: '2024-02-19T04:10:00Z', currentTime: '2025-01-01T00:00:00Z', liuren: { timeStandard: 'true-solar', longitude: 116.4 } };
  const response = await send('/api/calculate', { method: 'liuren', input });
  assert.equal(response.status, 200);
  const saved = await response.json();
  assert.equal((await send('/api/prompt', { method: 'liuren', result: saved, question: '追问' })).status, 200);
  const mcp = await send('/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'liuren', arguments: input } });
  assert.deepEqual((await mcp.json()).result.structuredContent.data, saved.data);
});

const NOW = '2026-09-21T07:15:00Z';

test('prompt-topics.json 补齐全部 12 类占事且天将名与盘面表一致', () => {
  const topics = promptTopics.LIUREN_TOPIC_CLASS_GODS;
  const expectedKeys = [
    'caifu', 'shiye', 'ganqing', 'guaishen', 'lost', 'travel',
    'litigation', 'house', 'academic', 'family', 'social', 'decision',
  ];
  assert.deepEqual(Object.keys(topics).sort(), [...expectedKeys].sort());
  const validGods = new Set<string>(TIANJIANG);
  for (const key of expectedKeys) {
    const entry = topics[key as keyof typeof topics];
    assert.ok(typeof entry.label === 'string' && entry.label.length > 0, `${key} 缺少 label`);
    assert.ok(Array.isArray(entry.generals) && entry.generals.length > 0, `${key} 缺少 generals`);
    assert.ok(typeof entry.tip === 'string' && entry.tip.length > 0, `${key} 缺少 tip`);
    for (const god of entry.generals) {
      assert.ok(validGods.has(god), `${key} 天将「${god}」不在 TIANJIANG 中`);
    }
  }
  for (const god of ['贵人', '太常', '青龙', '白虎']) {
    assert.ok(topics.decision.generals.includes(god), `decision 应包含 ${god}`);
  }
});

test('通用与空问题零开销零输出', async () => {
  const res = await calculate('liuren', {
    question: '最近整体运势如何？',
    divinationTime: NOW,
    currentTime: NOW,
  });
  const data = res.data as LiurenData;
  assert.doesNotMatch(res.prompt.text, /【六壬占事专轴】/);
  assert.equal(buildLiurenTopicFocusBlock(data, ''), '');
  assert.equal(buildLiurenTopicFocusBlock(data, '   '), '');
  assert.equal(buildLiurenTopicFocusBlock(data, '最近整体运势如何？'), '');
  assert.equal(buildLiurenTopicFocusBlock(data, '综合看看近况'), '');
});

const TOPIC_CASES: Array<{
  key: string;
  question: string;
  divinationTime?: string;
  expected: RegExp[];
}> = [
  {
    key: 'shiye',
    question: '我想跳槽晋升，这个新岗位能拿下吗？',
    expected: [/专轴（事业职场）：官鬼/, /父母/, /贵人/, /朱雀/, /青龙/, /德禄：/],
  },
  {
    key: 'guaishen',
    question: '最近身体总不舒服，去医院体检看病走势如何？',
    expected: [/专轴（健康疾厄）：病机官鬼/, /白虎/, /子孙医药/, /天医「[^」]+」/, /不做医疗诊断/],
  },
  {
    key: 'decision',
    question: '这件事目前二选一该怎么抉择，现在适合行动吗？',
    expected: [/专轴（抉择行动）：初「[^」]+」\((?:生我|克我|我生|我克|比和)\)→末「[^」]+」/, /主客与课体：主干上/, /vs 客支上/],
  },
];

for (const item of TOPIC_CASES) {
  test(`大六壬占事深适配 · ${item.key}`, async () => {
    const dt = item.divinationTime ?? NOW;
    const res = await calculate('liuren', {
      question: item.question,
      divinationTime: dt,
      currentTime: dt,
    });
    const block = buildLiurenTopicFocusBlock(res.data as LiurenData, item.question);
    const lines = block.split('\n');
    assert.ok(lines.length >= 2 && lines.length <= 4, `${item.key} 专轴应紧凑为 2-4 行，实际 ${lines.length} 行`);
    assert.equal(lines[0], '【六壬占事专轴】');
    assert.ok(res.prompt.text.includes(block), `${item.key} 应已接入 prompt.text`);
    assert.doesNotMatch(res.prompt.text, /(?:上神|初传|中传|末传)未落/);
    for (const re of item.expected) {
      assert.match(block, re, `${item.key} 缺少 ${re}`);
    }
    const saved = JSON.parse(JSON.stringify(res));
    const follow = await reprompt({ method: 'liuren', result: saved, question: item.question, currentTime: dt });
    assert.equal(follow.prompt.text, res.prompt.text);
  });
}

test('大六壬专轴特殊分支：伏吟/反吟课体提示与家庭子女用神切换', async () => {
  const base = await calculate('liuren', {
    question: '这件事该不该现在行动？',
    divinationTime: NOW,
    currentTime: NOW,
  });
  const baseData = base.data as LiurenData;

  const fuyinBlock = buildLiurenTopicFocusBlock(
    { ...baseData, transmissionPattern: '伏吟', transmissionRule: '伏吟法' },
    '这件事该不该现在行动？',
  );
  assert.match(fuyinBlock, /伏吟课体（宜静不宜动）/);

  const fanyinBlock = buildLiurenTopicFocusBlock(
    { ...baseData, transmissionPattern: '反吟', transmissionRule: '返吟法' },
    '这件事该不该现在行动？',
  );
  assert.match(fanyinBlock, /反吟课体（防反复生变）/);

  const shehaiBlock = buildLiurenTopicFocusBlock(
    { ...baseData, transmissionPattern: '递传', transmissionRule: '涉害法' },
    '这件事该不该现在行动？',
  );
  assert.match(shehaiBlock, /涉害取传（多端牵涉，宜先清障碍）/);

  const childFamilyBlock = buildLiurenTopicFocusBlock(baseData, '孩子备孕亲子家庭关系如何？');
  assert.match(childFamilyBlock, /专轴（家庭亲属·重子孙）：子孙/);

  const docLostBlock = buildLiurenTopicFocusBlock(baseData, '我的护照证件遗失了能找回吗？');
  assert.match(docLostBlock, /父母用神/);
});
