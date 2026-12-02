import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import test from 'node:test';
import { calculate } from '../src/calculate';
import { packRepromptToken, unpackRepromptToken } from '../src/compact';
import { domainErrorBodySchema } from '../src/domain-error';
import type { QizhengPeriodShard } from '../src/qizheng-period-data';
import { prepareReprompt, reprompt, repromptPrepared } from '../src/reprompt';
import {
  getDefaultFortuneTimingModeProvider, getTransientFortuneTimingMode,
  setDefaultFortuneTimingModeProvider, setTransientFortuneTimingMode,
} from '../src/router-model/fortune-timing-provider';
import type { StaticDatasetName } from '../src/static-data';
import { calculateAstrolabeIndependentData } from '../src/systems/astrolabe';
import { createAstrolabePeriodCache, scanAstrolabePeriod, scanLegacyAstrolabePeriod } from '../src/systems/astrolabe-period';
import { BAZI_COMPACT_TIMING_HEADING } from '../src/systems/bazi';
import { legacyUnwrappedBirthClock } from '../src/systems/birth-time';
import { civilDateTimeToUtcTimestamp, getCivilDateTimeAtFixedOffset } from '../src/systems/huangji/civil-time';
import { localStaticDataset } from '../src/systems/static-data-local';
import worker from '../src/worker';
import { checkRemoteBudget, DEFAULT_ASTROLABE_PERIOD_BODIES } from '../src/worker-budget';

const currentTime = '2026-06-15T04:00:00Z';
const nextYear = '2027-06-15T04:00:00Z';
const question = '原盘总览';
const birth = { year: 1990, month: 6, day: 15, timezone: 8, clock: { kind: 'exact', hour: 11, minute: 15, second: 0 } };
const location = { latitude: 39.9, longitude: 116.4 };
const mingluInput = { currentTime, question, birth, gender: 'male', location, include: { all: true }, prompt: { detailMode: 'full' } };
const tampered = { code: 'REPROMPT_SNAPSHOT_TAMPERED', status: 400 };
const baziHeading = `${BAZI_COMPACT_TIMING_HEADING}\n`;
const timingBlock = (text: string) => text.split('\n\n').find((block) => block.startsWith(baziHeading));
const ziweiTimingBlock = (text: string) => text.split('\n\n').find((block) =>
  block.startsWith('【运限动态与流年四化（压平精要）】\n'));
type Period = Parameters<typeof scanAstrolabePeriod>[0];
const astroBirth = { year: 1990, month: 5, day: 15, hour: 14, minute: 30, timezone: 8, ...location };

test('Minglu full and d2 HTTP follow-ups retain the saved BaZi and Ziwei windows after rollover', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date(currentTime) });
  const result = await calculate('minglu', { ...mingluInput, currentTime: undefined });
  assert.equal(result.currentTime, new Date(currentTime).toISOString());
  assert.equal(result.data.sections.length, 10);
  assert.equal(result.data.input.referenceTime, undefined);
  const baziSection = result.data.sections.find(({ id }) => id === 'bazi')!;
  const ziweiSection = result.data.sections.find(({ id }) => id === 'ziwei')!;
  const baziTiming = timingBlock(baziSection.markdown)!;
  const ziweiTiming = ziweiTimingBlock(ziweiSection.markdown)!;
  assert.match(baziTiming, /\(2026-2028\)/u);
  assert.deepEqual(ziweiTiming.match(/(?:流年：|｜)(\d{4})/gu), ['流年：2026', '｜2027', '｜2028']);
  const token = await packRepromptToken(result, 64 * 1024);
  assert.match(token, /^mingyu:v2:d2:/u);
  t.mock.timers.setTime(Date.parse(nextYear));
  assert.equal(new Date().toISOString(), new Date(nextYear).toISOString());
  assert.deepEqual((await calculate('minglu', { ...mingluInput, currentTime: result.currentTime })).data, result.data);
  for (const followup of [question, '再问事业']) {
    for (const body of [{ method: 'minglu', result }, { repromptToken: token }]) {
      const response = await worker.fetch(promptRequest({ ...body, question: followup }), mingluEnv);
      assert.equal(response.status, 200, await response.clone().text());
      const { prompt } = await response.json() as { prompt: { text: string } };
      assert.equal(timingBlock(prompt.text), baziTiming, followup);
      assert.equal(ziweiTimingBlock(prompt.text), ziweiTiming, followup);
    }
  }

  const standalone = await calculate('bazi', { currentTime, question, birth, gender: 'male' });
  const { prompt } = await reprompt({ method: 'bazi', result: standalone, question });
  assert.match(timingBlock(standalone.prompt.text)!, /\(2026-2028\)/u);
  assert.equal(timingBlock(prompt.text), timingBlock(standalone.prompt.text));
  const explicit = await calculate('bazi', { currentTime, referenceTime: nextYear, question, birth, gender: 'male' });
  assert.match(timingBlock(explicit.prompt.text)!, /\(2027-2029\)/u);
});

test('Minglu verifies archived BaZi timing windows without a saved timing question', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date(currentTime) });
  const input = { currentTime, birth, gender: 'male', include: { ziwei: false, astrolabe: false, bazhai: false },
    prompt: { detailMode: 'full' } };
  const followup = '2032年事业如何？';
  const submit = (result: Awaited<ReturnType<typeof calculate<'minglu'>>>, question: string) =>
    worker.fetch(promptRequest({ method: 'minglu', result, question }), mingluEnv);

  for (const [originalQuestion, window, savedTime = currentTime] of [
    ['2029年事业如何？', '指定年份（2029）'],
    ['2029年至2031年事业如何？', '指定年份（2029、2030、2031）'],
    ['未来五年事业如何？', '中期多年流年（5年窗）(2026-2030)'],
    ['2029年5月事业如何？', '近期流月窗（4个月）'],
    ['2028年12月和2029年5月事业如何？', '近期流月窗（2个月）'],
    ['39岁那年事业如何？', '指定年龄换算流年（2029）'],
    ['下月每天事业如何？', '整月流日窗（2026年7月共31天）'],
    ['下周每天事业如何？', '整周流日窗（7天）'],
    ['下个星期三事业如何？', '指定星期流日窗（3天）'],
    ['大前天事业如何？', '近日/择日流日窗（4天+3月）'],
    ['2029年5月3日和2032年5月3日事业如何？', '指定日期流日窗（5月3日、5月3日）'],
    ['近期事业如何？', '近期流月与今明流年（3月+3年窗）'],
    ['一生事业如何？', '长期大运走势（附近期3年流年）'],
    ['事业如何？', '常规默认近期流年（3年窗）'],
    ['今年冬天事业如何？', '近期流月窗（1个月）(1900)', '1899-12-01T00:00:00Z'],
  ]) {
    const archive = await calculate('minglu', { ...input, currentTime: savedTime, question: originalQuestion });
    if (!window.startsWith('常规默认')) assert.equal(archive.data.baziTimingQuestion, originalQuestion);
    assert.deepEqual(archive.data.sections.map(({ id }) => id), ['bazi']);
    // a791a181 stored the timing paragraph without its originating question.
    delete archive.data.baziTimingQuestion;
    const original = timingBlock(archive.data.sections[0].markdown)!;
    assert.ok(original.includes(`窗：${window}`), originalQuestion);
    t.mock.timers.setTime(Date.parse(nextYear));
    const sameQuestion = await submit(archive, originalQuestion);
    assert.equal(sameQuestion.status, 200, await sameQuestion.clone().text());
    assert.equal(timingBlock((await sameQuestion.json()).prompt.text), original);
    const newQuestion = await submit(archive, followup);
    assert.equal(newQuestion.status, 200, await newQuestion.clone().text());
    const updated = timingBlock((await newQuestion.json()).prompt.text)!;
    assert.match(updated, /指定年份（2032）/u);

    for (const rewritten of ['未生成的岁运结论', `${baziHeading}未生成的岁运结论`,
      original.replace(/流年：[^\n]*/u, '流年：未生成的岁运结论'), `${original}\n\n未生成的岁运结论`]) {
      const forged = structuredClone(archive);
      forged.data.sections[0].markdown = forged.data.sections[0].markdown.replace(original, rewritten);
      forged.data.markdown = forged.data.markdown.replace(original, rewritten);
      const response = await submit(forged, followup);
      assert.equal(response.status, tampered.status);
      assert.equal(domainErrorBodySchema.parse(await response.json()).code, tampered.code);
    }

    const wrongChart = structuredClone(archive);
    wrongChart.data.bazi.fortune!.cycles[0].ganZhi = '伪造干支';
    const response = await submit(wrongChart, followup);
    assert.equal(response.status, tampered.status);
    assert.equal(domainErrorBodySchema.parse(await response.json()).code, tampered.code);
    t.mock.timers.setTime(Date.parse(currentTime));
  }
});

test('Minglu replays archived manual BaZi windows under the current automatic timing mode', async () => {
  const input = { currentTime, birth, gender: 'male', include: { ziwei: false, astrolabe: false, bazhai: false },
    prompt: { detailMode: 'full' } };
  for (const [mode, label] of [
    ['years', '大运与近3年流年（手动）'],
    ['months', '近4个月流月与流年（手动）'],
    ['days', '近7天流日与流月（手动）'],
  ] as const) {
    const previousMode = getTransientFortuneTimingMode();
    setTransientFortuneTimingMode(mode);
    let archive;
    try {
      archive = await calculate('minglu', { ...input, question: '2029年事业如何？' });
    } finally {
      setTransientFortuneTimingMode(previousMode);
    }
    assert.equal(archive.data.baziTimingQuestion, undefined);
    assert.ok(timingBlock(archive.data.sections[0].markdown)?.includes(`窗：${label}`));
    const replay = { method: 'minglu', result: archive, question: '2032年事业如何？' };
    const { prompt } = await reprompt(replay);
    assert.match(timingBlock(prompt.text)!, /指定年份（2032）/u);
    assert.equal(getTransientFortuneTimingMode(), previousMode);

    const forged = structuredClone(archive);
    forged.data.sections[0].markdown = forged.data.sections[0].markdown.replace('流年：', '流年：未生成的岁运结论');
    forged.data.markdown = forged.data.markdown.replace('流年：', '流年：未生成的岁运结论');
    await assert.rejects(reprompt({ ...replay, result: forged }), tampered);
  }
});

test('Minglu verifies a full archived natal BaZi section before rendering auto timing', async () => {
  const previousMode = getTransientFortuneTimingMode();
  const followup = '2032年事业如何？';
  setTransientFortuneTimingMode('natal');
  try {
    const archive = await calculate('minglu', { ...mingluInput, question: '事业如何？' });
    assert.equal(archive.data.baziTimingQuestion, undefined);
    const section = archive.data.sections[0];
    assert.equal(section.id, 'bazi');
    assert.equal(timingBlock(section.markdown), undefined);
    assert.match(section.markdown, /；12：/u);

    setTransientFortuneTimingMode('auto');
    const submit = (result: typeof archive) =>
      worker.fetch(promptRequest({ method: 'minglu', result, question: followup }), mingluEnv);
    const response = await submit(archive);
    assert.equal(response.status, 200, await response.clone().text());
    assert.match(timingBlock((await response.json()).prompt.text)!, /指定年份（2032）/u);
    assert.equal(getTransientFortuneTimingMode(), 'auto');

    const auto = await calculate('minglu', { ...mingluInput, question: '事业如何？' });
    const autoSection = auto.data.sections[0].markdown;
    for (const edited of [section.markdown.replace(/；12：[^\n]+/u, '；12：伪造大运结论'),
      autoSection.replace(`\n\n${timingBlock(autoSection)!}`, '')]) {
      assert.notEqual(edited, section.markdown);
      const forged = structuredClone(archive);
      forged.data.sections[0].markdown = edited;
      forged.data.markdown = forged.data.markdown.replace(section.markdown, edited);
      const rejected = await submit(forged);
      assert.equal(rejected.status, tampered.status);
      assert.equal(domainErrorBodySchema.parse(await rejected.json()).code, tampered.code);
    }
  } finally {
    setTransientFortuneTimingMode(previousMode);
  }
});

test('Minglu recovers the Beijing month in an archived BaZi wall-clock window', async () => {
  const question = '近期事业如何？';
  const input = { currentTime, question, birth, gender: 'male',
    include: { ziwei: false, astrolabe: false, bazhai: false }, prompt: { detailMode: 'full' } };
  const saved = await calculate('minglu', input);
  const wallClock = new Date(saved.data.bazi.fortune!.cycles[3].startTimestamp).toISOString();
  const archive = await calculate('minglu', { ...input, currentTime: wallClock });
  // a791a181 used the wall clock for this paragraph while retaining currentTime in the envelope.
  archive.currentTime = saved.currentTime;
  delete archive.data.baziTimingQuestion;
  assert.equal(archive.data.input.referenceTime, undefined);
  const original = timingBlock(archive.data.sections[0].markdown)!;
  assert.match(original, /近期流月与今明流年（3月\+3年窗）/u);
  assert.notEqual(original, timingBlock(saved.data.sections[0].markdown));
  const submit = (result: typeof archive, question: string) =>
    worker.fetch(promptRequest({ method: 'minglu', result, question }), mingluEnv);

  for (const followup of [question, '2032年事业如何？']) {
    const response = await submit(archive, followup);
    assert.equal(response.status, 200, await response.clone().text());
    const timing = timingBlock((await response.json()).prompt.text)!;
    if (followup === question) assert.equal(timing, timingBlock(saved.data.sections[0].markdown));
    else assert.match(timing, /指定年份（2032）/u);
  }

  const explicit = await calculate('minglu', { ...input, referenceTime: currentTime });
  for (const [forged, edited] of [
    [structuredClone(archive), original.replace(/流年：[^\n]+/u, '流年：伪造的岁运结论')],
    [explicit, original],
  ] as const) {
    delete forged.data.baziTimingQuestion;
    const section = forged.data.sections[0];
    const before = timingBlock(section.markdown)!;
    assert.notEqual(before, edited);
    section.markdown = section.markdown.replace(before, edited);
    forged.data.markdown = forged.data.markdown.replace(before, edited);
    const rejected = await submit(forged, question);
    assert.equal(rejected.status, tampered.status);
    assert.equal(domainErrorBodySchema.parse(await rejected.json()).code, tampered.code);
  }
});

test('Minglu accepts a791a181 hard-aspect reception prose and rejects edited clauses', async () => {
  const originalQuestion = '2029年事业如何？';
  const result = await calculate('minglu', { ...mingluInput, question: originalQuestion, include: { ziwei: false, bazhai: false } });
  const archive = structuredClone(result);
  delete archive.data.baziTimingQuestion;
  const astrolabe = archive.data.astrolabe!;
  assert.equal(astrolabe.flow, undefined, 'a791a181 combined the natal astrology chart without flow');
  Reflect.deleteProperty(astrolabe, 'classicalDignities');
  assert.deepEqual(archive.data.sections.map(({ id }) => id), ['bazi', 'astrolabe']);
  const section = archive.data.sections[1];
  const currentMarkdown = section.markdown;
  const hardLine = /^核心困难相位与出口：[^\n]+$/mu;
  // Rendered by a791a181 for the verified birth and location in mingluInput.
  const archivedHardLine = '核心困难相位与出口：' + [
    '火星刑相天王星（偏差2.60°）→火星接纳天王星；单边和谐出口：天王星→月亮（六合，偏差2.33°）',
    '金星冲相冥王星（偏差2.94°）→第三方调解星（拱/六合双联）：木星、海王星',
    '火星刑相海王星（偏差2.95°）→火星接纳海王星；单边和谐出口：海王星→月亮（六合，偏差3.22°）',
    '木星冲相海王星（偏差2.08°）→第三方调解星（拱/六合双联）：月亮、金星、冥王星',
  ].join('；') + '。';
  assert.match(currentMarkdown, hardLine);
  assert.notEqual(currentMarkdown.match(hardLine)?.[0], archivedHardLine);
  section.markdown = currentMarkdown
    .replace(/\n\n【古典先天尊贵】\n[\s\S]*?(?=\n\n【)/u, '')
    .replace(/【十大星体格局】\n[\s\S]*?(?=\n\n【)/u, (block) => [
      block,
      '互溶结构：月亮（双鱼第6宫）与金星（金牛第9宫）曜升互溶',
      '互溶结构：月亮（双鱼第6宫）与木星（巨蟹第11宫）入庙守护互溶',
    ].join('\n'))
    .replace(hardLine, archivedHardLine);
  archive.data.markdown = archive.data.markdown.replace(currentMarkdown, section.markdown);
  const submit = (result: typeof archive, question: string) =>
    worker.fetch(promptRequest({ method: 'minglu', result, question }), mingluEnv);

  for (const [followup, year] of [[originalQuestion, 2029], ['2032年事业如何？', 2032]] as const) {
    const response = await submit(archive, followup);
    assert.equal(response.status, 200, await response.clone().text());
    const { prompt } = await response.json();
    assert.ok(timingBlock(prompt.text)?.includes(`指定年份（${year}）`));
    assert.equal(prompt.text.match(hardLine)?.[0], currentMarkdown.match(hardLine)?.[0]);

    for (const edited of ['核心困难相位与出口：未生成的相位结论。', archivedHardLine.replace('火星接纳天王星', '天王星接纳火星')]) {
      const forged = structuredClone(archive);
      forged.data.sections[1].markdown = section.markdown.replace(archivedHardLine, edited);
      forged.data.markdown = archive.data.markdown.replace(archivedHardLine, edited);
      const rejected = await submit(forged, followup);
      assert.equal(rejected.status, tampered.status);
      assert.equal(domainErrorBodySchema.parse(await rejected.json()).code, tampered.code);
    }
  }
});

test('Minglu verifies the complete saved BaZi timing paragraph and allows a new timing question', async () => {
  const result = await calculate('minglu', { ...mingluInput, question: '2029年事业如何？' });
  const original = timingBlock(result.data.sections[0].markdown)!;
  assert.match(original, /指定年份（2029）/u);
  const followup = { method: 'minglu', question: '2032年事业如何？', currentTime };
  const good = await reprompt({ ...followup, result });
  assert.match(timingBlock(good.prompt.text)!, /指定年份（2032）/u);
  const token = await packRepromptToken(result, 64 * 1024);
  assert.match(token, /^mingyu:v2:d2:/u);
  assert.equal(timingBlock((await reprompt({ question: followup.question, currentTime, repromptToken: token })).prompt.text),
    timingBlock(good.prompt.text));

  for (const rewritten of [`${baziHeading}任意改写的应期结论。`, original.replace('喜忌：', '重新裁定：'),
    timingBlock(good.prompt.text)!]) {
    const forged = structuredClone(result);
    forged.data.sections[0].markdown = forged.data.sections[0].markdown.replace(original, rewritten);
    forged.data.markdown = forged.data.markdown.replace(original, rewritten);
    await assert.rejects(reprompt({ ...followup, result: forged }), tampered);
  }
});

test('a prepared Minglu d2 replay retains the issued data and uses the timing mode active when rendered', async () => {
  const previous = getTransientFortuneTimingMode();
  const previousProvider = getDefaultFortuneTimingModeProvider();
  const followup = '2032年事业如何？';
  try {
    setTransientFortuneTimingMode('months');
    const saved = await calculate('minglu', { ...mingluInput, referenceTime: currentTime });
    const repromptToken = await packRepromptToken(saved, 4096);
    assert.match(repromptToken, /^mingyu:v2:d2:/u);
    const prepared = await prepareReprompt({ repromptToken, question: followup, currentTime });
    assert.equal(getTransientFortuneTimingMode(), 'months');
    assert.match(timingBlock((await repromptPrepared(prepared)).prompt.text)!, /近4个月流月与流年（手动）/u);

    setTransientFortuneTimingMode('auto');
    const restored = await unpackRepromptToken(repromptToken, 4096);
    assert.deepEqual(restored.data, saved.data);
    const rendered = await repromptPrepared(prepared);
    assert.match(timingBlock(rendered.prompt.text)!, /指定年份（2032）/u);
    const expected = await calculate('minglu', { ...mingluInput, referenceTime: currentTime, question: followup });
    assert.equal(rendered.prompt.text, expected.prompt.text);
    assert.equal(getTransientFortuneTimingMode(), 'auto');

    const autoToken = await packRepromptToken(expected, 4096);
    setTransientFortuneTimingMode(undefined);
    setDefaultFortuneTimingModeProvider(() => 'days');
    assert.deepEqual((await unpackRepromptToken(autoToken, 4096)).data, expected.data);
    const withDefault = await calculate('minglu', { ...mingluInput, referenceTime: currentTime, question: followup });
    const defaultToken = await packRepromptToken(withDefault, 4096);
    setDefaultFortuneTimingModeProvider(() => 'auto');
    assert.deepEqual((await unpackRepromptToken(defaultToken, 4096)).data, withDefault.data);
    assert.equal(getTransientFortuneTimingMode(), undefined);

    const args = { repromptToken: defaultToken, question: followup, currentTime };
    const http = await worker.fetch(promptRequest(args), mingluEnv);
    assert.equal(http.status, 200, await http.clone().text());
    assert.equal((await http.json()).prompt.text, expected.prompt.text);
    const mcp = await worker.fetch(new Request('https://local/mcp?mode=router', {
      method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'reprompt', arguments: args } }),
    }), mingluEnv);
    assert.equal(mcp.status, 200, await mcp.clone().text());
    const { result } = await mcp.json();
    assert.equal(result.isError, undefined, result.structuredContent?.message);
    assert.equal(result.structuredContent.prompt.text, expected.prompt.text);
    const cli = spawnSync(process.execPath, ['--import', 'tsx', 'src/cli.ts', 'reprompt', '--stdin'], {
      input: JSON.stringify(args), encoding: 'utf8',
    });
    assert.equal(cli.status, 0, cli.stderr);
    assert.equal(JSON.parse(cli.stdout).prompt.text, expected.prompt.text);
  } finally {
    setTransientFortuneTimingMode(previous);
    setDefaultFortuneTimingModeProvider(previousProvider);
  }
});

test('Qimen lifetime resolves tomorrow in Los Angeles across the local New Year on calculation and replay', async () => {
  const method = 'qimen-lifetime';
  const currentTime = '2026-01-01T02:00:00Z';
  const tomorrow = '明天运势';
  const explicit = '2026年1月1日运势';
  const input = { birth: { year: 1990, month: 6, day: 15, hour: 14, minute: 30, second: 0,
    timeZoneId: 'America/Los_Angeles' }, gender: 'male', currentTime };
  const annual = (text: string) => text.match(/【阶段运限与流年落宫（压平精要）】\n[^\n]+\n流年：([^\n]+)/u)?.[1];
  const expected = await calculate(method, { ...input, question: explicit });
  const expectedYears = annual(expected.prompt.text)!;
  assert.match(expectedYears, /^2026丙午.+｜2027丁未/u);
  const result = await calculate(method, { ...input, question: tomorrow });
  assert.equal(annual(result.prompt.text), expectedYears);
  const repromptToken = await packRepromptToken(result);
  assert.match(repromptToken, /^mingyu:v2:d1:/u);
  for (const archive of [{ method, result }, { repromptToken }]) {
    for (const question of [tomorrow, explicit]) {
      const replay = await reprompt({ ...archive, question, currentTime });
      assert.equal(annual(replay.prompt.text), expectedYears);
    }
  }
});

test('BaZi and Minglu anchor age questions to the Los Angeles civil birth year', async () => {
  const question = '39岁那年事业如何？';
  const localBirth = { ...birth, month: 12, day: 31, timezone: undefined, timeZoneId: 'America/Los_Angeles',
    clock: { ...birth.clock, hour: 14, minute: 30 } };
  const input = { birth: localBirth, gender: 'male', currentTime };
  const bazi = await calculate('bazi', { ...input, question });
  assert.match(bazi.data.chart!.basis.localDateTime, /^1990-12-31T14:30:00/u);
  assert.equal(getCivilDateTimeAtFixedOffset(new Date(bazi.data.chart!.basis.utcTimestamp)).year, 1991);
  assert.match(timingBlock(bazi.prompt.text)!, /指定年龄换算流年（2029）/u);
  const minglu = await calculate('minglu', { ...input, question, prompt: { detailMode: 'full' } });
  assert.equal(timingBlock(minglu.prompt.text), timingBlock(bazi.prompt.text));
});

test('true-node periods match unculled bisection across multiple reversals in a grid cell', async () => {
  const natal = await calculateAstrolabeIndependentData({ birth: astroBirth });
  for (const [date, stations] of [
    ['1904-03-19', []],
    ['2082-02-26', ['2082-02-26T02:27:06.000Z']],
  ] as const) {
    const start = `${date}T00:00:00Z`;
    const period: Period = { start, end: new Date(Date.parse(start) + 86_400_000).toISOString(), pageDays: 1,
      bodies: ['true_node', 'saturn'], kinds: ['station', 'sign_ingress', 'house_ingress', 'transit_aspect', 'sky_aspect'] };
    // A caller-provided sampler bypasses the culling and secant shortcuts.
    const unculled = scanAstrolabePeriod(period, astroBirth, natal, { ...createAstrolabePeriodCache() });
    assert.deepEqual(unculled.events.filter((event) => event.kind === 'station' && event.moving === 'true_node')
      .map((event) => event.utcDateTime), stations, date);
    assert.deepEqual(scanAstrolabePeriod(period, astroBirth, natal, createAstrolabePeriodCache()), unculled, date);
  }
});

async function archivedAstrolabe(period: Period) {
  const result = await calculate('astrolabe', { birth: astroBirth, question, currentTime,
    flow: { reference: { kind: 'instant', at: period.start }, techniques: ['transit'], period } });
  const { classicalDignities: _dignities, flow, ...natal } = result.data;
  const legacy = scanLegacyAstrolabePeriod(period, astroBirth, result.data);
  assert.notDeepEqual(legacy, flow?.period, 'exercise the historical scanner during replay');
  return { ...result, data: { ...natal, flow: { ...flow!, period: legacy } } };
}

function promptRequest(body: unknown) {
  return new Request('https://local/api/prompt', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  });
}

const mingluEnv = { ENABLED_METHODS: 'minglu', ASSETS: { async fetch(request: Request) {
  const name = new URL(request.url).pathname.split('/').at(-1)?.replace(/\.json$/, '') as StaticDatasetName;
  return Response.json(await localStaticDataset(name));
} } };

async function loadMinifiedWorker(): Promise<typeof worker> {
  const require = createRequire(import.meta.url);
  const { build } = createRequire(require.resolve('wrangler/package.json'))('esbuild') as {
    build(options: Record<string, unknown>): Promise<{ outputFiles: [{ contents: Uint8Array }] }>;
  };
  const { outputFiles: [bundle] } = await build({
    entryPoints: ['src/worker.ts'], bundle: true, minify: true, write: false,
    platform: 'node', format: 'esm', target: 'es2022',
    define: { __MINGYU_WORKER_ASSETS__: 'true', __MINGYU_BROWSER_ASSETS__: 'false' },
    plugins: [{ name: 'zod-locales-stub', setup(build: {
      onResolve(options: { filter: RegExp }, load: () => { path: string }): void;
    }) {
      build.onResolve({ filter: /^\.\.\/locales\/index\.js$/ }, () => ({ path: resolve('scripts/stubs/zod-locales.ts') }));
    } }],
  });
  return (await import(`data:text/javascript;base64,${Buffer.from(bundle.contents).toString('base64')}`)).default;
}

test('minified Worker bounds cold archived astrolabe replay and accepts a small legacy page', async (t) => {
  const period: Period = { start: '1901-01-01T00:00:00Z', end: '1901-01-06T00:00:00Z', pageDays: 5,
    bodies: DEFAULT_ASTROLABE_PERIOD_BODIES.filter((body) => body !== 'moon' && body !== 'pluto'),
    kinds: ['transit_aspect', 'sky_aspect', 'station', 'sign_ingress', 'house_ingress'] };
  assert.equal(period.bodies!.length, 9);
  const archived = await archivedAstrolabe(period);
  assert.doesNotThrow(() => checkRemoteBudget('astrolabe', archived.data.input));
  const small = await archivedAstrolabe({ start: '2082-02-26T00:00:00Z', end: '2082-02-27T00:00:00Z', pageDays: 1,
    bodies: ['true_node'], kinds: ['station'] });
  const request = (result: typeof archived) => ({ method: 'astrolabe', result, currentTime, question: '复核周期' });
  await reprompt(request(archived));
  const minified = await loadMinifiedWorker();
  const env = { ENABLED_METHODS: 'astrolabe', ASSETS: { fetch: async () => new Response(null, { status: 404 }) } };
  const smallResponse = await minified.fetch(promptRequest(request(small)), env);
  assert.equal(smallResponse.status, 200, await smallResponse.text());
  const cpuUsage = process.threadCpuUsage ?? process.cpuUsage;
  const cold = promptRequest(request(archived));
  const start = cpuUsage();
  const response = await minified.fetch(cold, env);
  const elapsed = cpuUsage(start);
  const ms = (elapsed.user + elapsed.system) / 1_000;
  t.diagnostic(`cold 1901-01-01 archive: HTTP ${response.status}, ${ms.toFixed(3)} ms CPU`);
  assert.equal(response.status, 422);
  assert.equal(domainErrorBodySchema.parse(await response.json()).code, 'REMOTE_BUDGET_EXCEEDED');
});

test('Qizheng annual replay rejects individually valid mixed clock variants before fetching any shard', async () => {
  const shardJson = await readFile(new URL('../src/systems/qizheng/period-data/shard-2025-2049.json', import.meta.url), 'utf8');
  const shard: QizhengPeriodShard = JSON.parse(shardJson);
  type Chart = Awaited<ReturnType<typeof calculate<'qizheng-range'>>>['data']['branches'][number]['first'];
  const unwrap = ({ basis }: Chart) => {
    const timestamp = civilDateTimeToUtcTimestamp(basis.palaceClock, basis.timezone);
    assert.ok(basis.trueSolarCorrection);
    const legacy = legacyUnwrappedBirthClock({ timestamp, correction: basis.trueSolarCorrection, dateLineDays: 1 });
    basis.trueSolarCorrection = legacy.correction!;
    basis.palaceClock = getCivilDateTimeAtFixedOffset(new Date(legacy.timestamp), basis.timezone);
  };
  for (const [hour, minute, second, start, branches] of [
    [11, 15, 0, '1990-06-14T23:15:00Z', 1],
    [12, 45, 4, '1990-06-15T00:45:04Z', 2],
  ] as const) {
    const result = await calculate('qizheng-range', { question, currentTime, birth: {
      year: 1990, month: 6, day: 15, hour, minute, second, timeZoneId: 'Pacific/Wallis',
      latitude: -13.3, longitude: -176.2, timeStandard: 'true-solar',
    }, range: { start, end: new Date(Date.parse(start) + 2000).toISOString(), pageSize: 2 },
    flow: { kind: 'year', year: 2026 }, periodEvents: true, options: { nodeModel: 'mean' },
    }, { qizhengPeriodData: async () => shard });
    assert.equal(result.data.branches.length, branches);
    for (const variant of ['mixed', 'canonical', 'legacy'] as const) {
      const saved = JSON.parse(JSON.stringify(result)) as typeof result;
      if (variant === 'legacy') {
        for (const branch of saved.data.branches) {
          unwrap(branch.first);
          unwrap(branch.last);
        }
      } else if (variant === 'mixed') {
        const last = saved.data.branches.at(-1)!;
        unwrap(last.last);
        if (branches === 2) unwrap(last.first);
      }
      const requests: string[] = [];
      const response = await worker.fetch(promptRequest({ method: 'qizheng-range', result: saved, question, currentTime }), {
        MINGYU_ASSET_CACHE_SCOPE: `r9-clock-${branches}-${variant}`,
        ASSETS: { fetch: async (request) => {
          requests.push(new URL(request.url).pathname);
          return new Response(shardJson, { headers: { 'content-type': 'application/json' } });
        } },
      });
      if (variant === 'mixed') {
        assert.equal(response.status, 400);
        assert.equal(domainErrorBodySchema.parse(await response.json()).code, tampered.code);
        assert.deepEqual(requests, []);
      } else {
        assert.equal(response.status, 200, await response.text());
        assert.equal(requests.length, 1);
        assert.match(requests[0], /\/shard-2025-2049\.json$/u);
      }
    }
  }
});
