import assert from 'node:assert/strict';
import test from 'node:test';
import { calculate, reprompt } from '../../src/core';
import { generateQimen as generateV2Qimen } from '../../src/systems/qimen/chart';
import { getMonthQimenJuShu, getYearQimenJuShu } from '../../src/systems/qimen/year-month';
import { arrangeJiuGongGe, resolveZhiShiLandingPalace, getZhiFuZhiShiByGanZhi as newFuShi, checkSpecialHourConditions, getDunJiaStem } from '../../src/systems/qimen/layout';
import { analyzeQimenPatternRelations, getQimenPatternTags, buildPatternDetails, buildPalaceInsights } from '../../src/systems/qimen/patterns';
import { getStemRelations } from '../../src/systems/qimen/stem-relations';
import { getClassicPatterns } from '../../src/systems/qimen/classic-patterns';
import { detectQimenPatternCombos } from '../../src/systems/qimen/pattern-combos';
import { branchPalaces } from '../../src/systems/qimen/palace';
import { getQimenJuShu } from '../../src/systems/qimen/jushu';
import { buildQimenStarDoorStateSummary, getQimenActiveSpecialConditionText } from '../../src/systems/qimen/evidence';
import { getDivinationTime, getSolarTermName, getVoidBranches } from '../../src/systems/calendar';
import { SolarTerm } from 'tyme4ts';
import { estimateYingQi } from '../../src/systems/qimen/ying-qi';
import { analyzeGanzhiInteractions } from '../../src/systems/qimen/interactions';
import { buildSeasonality } from '../../src/systems/qimen/seasonality';
import { trueSolarTime } from '../../src/systems/astronomy/true-solar';
import { PROMPT_CATALOG as catalog } from '../../src/prompt/prompt-catalog';
import worker from '../../src/worker';

const currentTime = '2025-01-01T00:00:00Z';
const input = { question: '工作如何', currentTime, qimen: { scope: 'hour', method: 'zhuanpan', juMethod: 'chaibu' } };

test('真太阳时跨交节、日界和年界时保留真实瞬时', async () => {
  const cases = [
    ['2024-02-04T08:30:00Z', 116.4], ['2024-02-04T08:20:00Z', 135],
    ['2024-06-20T14:55:00Z', 75], ['2024-12-31T15:50:00Z', 150],
    ['2025-01-01T15:10:00Z', 60], ['2025-06-21T02:00:00Z', 0],
  ] as const;
  for (const [instant, longitude] of cases) {
    const actual = new Date(instant), correction = trueSolarTime(actual, longitude), timestamp = correction.effectiveTimestamp;
    for (const scope of ['hour', 'day', 'month', 'year'] as const) for (const method of ['zhuanpan', 'feipan'] as const) {
      const juMethod = scope === 'hour' || scope === 'day' ? 'zhirun' as const : undefined;
      const corrected = new Date(timestamp);
      const chart = generateV2Qimen(corrected, method, scope, juMethod, actual);
      assert.equal(chart.timeInfo.solarTerm, getSolarTermName(actual.getTime()));
      assert.deepEqual([chart.ganzhi.year, chart.ganzhi.month], [getDivinationTime(actual).ganzhi.year, getDivinationTime(actual).ganzhi.month]);
    }
    const saved = JSON.parse(JSON.stringify(await calculate('qimen', { question: '工作', divinationTime: instant, qimen: { timeStandard: 'true-solar', longitude, method: 'feipan', juMethod: 'zhirun' } })));
    assert.equal(saved.data.timestamp, timestamp);
    assert.match(saved.prompt.text, /真太阳时/);
    assert.match((await reprompt({ method: 'qimen', result: saved, question: '追问' })).prompt.text, /追问/);
    for (const change of [
      (data: any) => { data.timeContext.longitude += 1; },
      (data: any) => { data.termReferenceTimestamp += 1000; },
      (data: any) => { data.timeContext.totalCorrectionMinutes += 1; },
    ]) {
      const altered = structuredClone(saved); change(altered.data);
      await assert.rejects(() => reprompt({ method: 'qimen', result: altered, question: '追问' }));
    }
  }
  await assert.rejects(() => calculate('qimen', { question: '问题', qimen: { timeStandard: 'true-solar' } }));
  await assert.rejects(() => calculate('qimen', { question: '问题', qimen: { timeStandard: 'beijing', longitude: 116 } }));
});

test('追问核对原始盘面，忽略缓存证据并拒绝被修改的盘面', async () => {
  const saved = JSON.parse(JSON.stringify(await calculate('qimen', input)));
  saved.data.evidenceAnalysis.palaceFacts[0].promptText = '伪造证据';
  const next = await reprompt({ method: 'qimen', result: saved, question: '追问', prompt: { topicId: 'career', subtopicId: 'job-change', schools: ['gongwei', 'geju'], includeClassics: true } });
  assert.doesNotMatch(next.prompt.text, /伪造证据/);
  assert.match(next.prompt.text, /工作变动/);
  assert.match(next.prompt.text, /多口径合参/);
  assert.match(next.prompt.text, /经典依据/);
  for (const mutate of [
    (d: any) => { d.jiuGongGe[0].renPan.door = '伪造门'; },
    (d: any) => { d.zhiFu = '伪造值符'; },
    (d: any) => { d.ganzhi.day = '甲子'; },
    (d: any) => { d.timestamp += 86400000; },
    (d: any) => { d.patternTags.push('伪造格局'); },
    (d: any) => { d.directions.goodDirections.push({ gong: 1, name: '伪造方位', direction: '北', use: '伪造', reasons: [] }); },
    (d: any) => { d.specialConditions.description = '伪造特殊条件'; },
  ]) {
    const altered = structuredClone(saved); mutate(altered.data);
    await assert.rejects(() => reprompt({ method: 'qimen', result: altered, question: '追问' }));
  }
  for (const topic of catalog.qimen.topicIds) {
    const subtopics = (catalog.qimen.subtopics as Record<string, { id: string; label: string }[]>)[topic] ?? [];
    for (const subtopic of subtopics) {
      const selected = await reprompt({ method: 'qimen', result: saved, question: '追问', prompt: { topicId: topic, subtopicId: subtopic.id } });
      assert.ok(selected.prompt.text.split('【任务】')[1].includes(subtopic.label), `${topic}/${subtopic.id}`);
    }
  }
});

test('Worker HTTP 和 MCP 计算及复用奇门盘面', async () => {
  const env = { ASSETS: { fetch: async () => new Response('asset') }, ENABLED_METHODS: 'qimen' };
  const send = (path: string, body: unknown) => worker.fetch(new Request(`https://local${path}`, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify(body) }), env);
  const http = await send('/api/calculate', { method: 'qimen', input });
  assert.equal(http.status, 200);
  const saved = await http.json();
  const next = await send('/api/prompt', { method: 'qimen', result: saved, question: '追问' });
  assert.equal(next.status, 200);
  const mcp = await send('/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'qimen', arguments: input } });
  assert.equal(mcp.status, 200);
  assert.equal((await mcp.json()).result.structuredContent.data.zhiFu, saved.data.zhiFu);
});
test('六十干支、九局和阴阳遁的转飞盘均有九个不同宫位', () => {
  const stems = '甲乙丙丁戊己庚辛壬癸', branches = '子丑寅卯辰巳午未申酉戌亥';
  for (let i = 0; i < 60; i++) for (let juShu = 1; juShu <= 9; juShu++) for (const isYangDun of [true, false]) {
    const hour = stems[i % 10] + branches[i % 12];
    const { zhiFu, zhiShi, xunShouPalace } = newFuShi(hour, { juShu, isYangDun });
    for (const method of ['zhuanpan', 'feipan'] as const) {
      const board = arrangeJiuGongGe(isYangDun, juShu, zhiFu, zhiShi, { hour }, method);
      assert.equal(board.length, 9);
      assert.deepEqual(board.map((palace) => palace.gong).sort(), [1, 2, 3, 4, 5, 6, 7, 8, 9]);
      assert.ok(board.some((palace) => palace.tianPan.star === zhiFu || palace.tianPan.companionStar === zhiFu));
      assert.ok(board.some((palace) => palace.gong === resolveZhiShiLandingPalace(isYangDun, zhiShi, hour, xunShouPalace, method)));
    }
  }
  assert.throws(() => arrangeJiuGongGe(true, 0, '天蓬', '休门', { hour: '甲子' }));
});

test('奇门阴遁八局甲子时两种飞盘星门伏吟，乙丑时星门各随落宫飞移', () => {
  const ju = { isYangDun: false, juShu: 8 };
  const stars = ['天蓬', '天芮', '天冲', '天辅', '天禽', '天心', '天柱', '天任', '天英'];
  const doors = ['休门', '死门', '伤门', '杜门', '中门', '开门', '惊门', '生门', '景门'];
  for (const mode of ['star-only', 'all-fly'] as const) {
    const { zhiFu, zhiShi } = newFuShi('甲子', ju, 'kun2', mode);
    const board = arrangeJiuGongGe(false, 8, zhiFu, zhiShi, { hour: '甲子' }, 'feipan', 'kun2', mode);
    assert.deepEqual(board.map(({ tianPan }) => tianPan.star), stars);
    assert.deepEqual(board.map(({ renPan }) => renPan.door), mode === 'all-fly' ? doors : doors.with(4, ''));
    const tags = getQimenPatternTags({ zhiFu, zhiShi, zhiFuLandingPalace: 8, zhiShiLandingPalace: 8,
      jiuGongGe: board, activeGanForFind: '戊', activeGanLabel: '时干' });
    assert.ok(tags.includes('星伏吟') && tags.includes('门伏吟'));
  }
  const shifted = arrangeJiuGongGe(false, 8, '天任', '生门', { hour: '乙丑' }, 'feipan', 'kun2', 'all-fly');
  assert.deepEqual(shifted.map(({ tianPan }) => tianPan.star), [stars[8], ...stars.slice(0, 8)]);
  assert.deepEqual(shifted.map(({ renPan }) => renPan.door), [...doors.slice(1), doors[0]]);
});

test('奇门全飞盘中五取中门，三参数定值使仍可与旧排盘配合', async () => {
  const ju = { isYangDun: true, juShu: 4 };
  const { zhiFu, zhiShi } = newFuShi('甲戌', ju, 'kun2');
  assert.equal(zhiShi, '死门');
  const legacy = arrangeJiuGongGe(true, 4, zhiFu, zhiShi, { hour: '甲戌' }, 'feipan', 'kun2', 'all-fly');
  assert.equal(legacy[4].renPan.door, zhiShi);
  assert.equal(legacy[4].anGan.stem, '己');
  assert.equal(newFuShi('甲戌', ju, 'kun2', 'all-fly').zhiShi, '中门');

  const divinationTime = '2026-01-14T23:00:00+08:00';
  for (const centerPalace of ['kun2', 'yang-gen8-yin-kun2'] as const) {
    const result = await calculate('qimen', { ...input, divinationTime,
      qimen: { ...input.qimen, method: 'feipan', feipanMode: 'all-fly', centerPalace } });
    const { data, prompt } = result;
    assert.deepEqual([data.isYangDun, data.juShu, data.ganzhi.hour], [true, 5, '甲子']);
    assert.deepEqual([data.zhiShi, data.jiuGongGe[4].renPan.door, data.jiuGongGe[4].anGan?.stem], ['中门', '中门', '戊']);
    assert.ok(data.patternTags?.includes('门伏吟'));
    assert.match(prompt.text, /值使中门/u);
    const followed = await reprompt({ method: 'qimen', result: JSON.parse(JSON.stringify(result)), question: '追问' });
    assert.match(followed.prompt.text, /值使中门/u);
  }
  assert.equal(newFuShi('甲戌', ju, 'yang-gen8-yin-kun2').zhiShi, '生门');
});

test('奇门门迫的开门不计救应，同宫三奇仍可救应', () => {
  const chart = generateV2Qimen(new Date('2026-01-02T05:00:00+08:00'));
  assert.equal(chart.jiuGongGe[3].renPan.door, '开门');
  const rescue = () => analyzeQimenPatternRelations(chart).badRescuePalaces.find(({ gong }) => gong === 4);
  assert.deepEqual(rescue()?.badPatterns, ['门迫', '癸击刑']);
  assert.deepEqual(rescue()?.rescueFactors, []);
  assert.equal(rescue()?.hasRescue, false);

  chart.jiuGongGe[3].tianPan.stem = '乙';
  assert.deepEqual(rescue()?.rescueFactors, ['天盘乙奇']);
  assert.equal(rescue()?.hasRescue, true);
});

test('奇门旺衰摘要收录转盘寄星与全飞盘中五的天禽', async () => {
  const divinationTime = '2026-01-14T23:00:00+08:00';
  const rotating = generateV2Qimen(new Date(divinationTime));
  assert.match(buildQimenStarDoorStateSummary(rotating), /坤二宫［天芮\(相\)\/天禽\(相\)\//u);
  const { prompt } = await calculate('qimen', { ...input, divinationTime,
    qimen: { ...input.qimen, method: 'feipan', feipanMode: 'all-fly' } });
  assert.match(prompt.text, /中五宫［天禽\(相\)］/u);
});

test('奇门置闰法按主流满九日门槛：2015 大雪超神 8 天不置闰，2016 芒种超神 10 天闰芒种', async () => {
  const { getQimenJuShu } = await import('../../src/systems/qimen/jushu');
  const dec2015 = getQimenJuShu({ year: 2015, month: 12, day: 15, hour: 12, minute: 0, second: 0 }, 'zhirun');
  assert.equal(dec2015.isZhiRun, false);
  const jun2016 = getQimenJuShu({ year: 2016, month: 6, day: 12, hour: 12, minute: 0, second: 0 }, 'zhirun');
  assert.equal(jun2016.isZhiRun, true);
  assert.equal(jun2016.jieQi, '芒种');
});
