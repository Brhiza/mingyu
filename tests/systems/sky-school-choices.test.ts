import assert from 'node:assert/strict';
import test from 'node:test';
import { methodExamples } from '../../scripts/method-examples.mjs';
import { calculate, reprompt } from '../../src/core';
import { packRepromptToken } from '../../src/core/compact';
import { calculateAstroZodiacalReleasing } from '../../src/systems/astrology/advanced';
import { timestampToJulianDay } from '../../src/systems/astronomy/ephemeris';
import { instantSkyRules } from '../../src/systems/shared/instant-sky-rules';
import { createResultState } from '../../src/app/components/result/result-state';
import { repromptResult } from '../../src/app/components/result/result-calculation-flow';
import { transformResultPrompt } from '../../src/app/components/result/result-prompt';
import { buildInstantPayload } from '../../src/app/workspace-catalog';
import { applyGlobalRulesToPayload, normalizeGlobalRules } from '../../src/web/web-settings';
import { loadBrowserStyles, renderBoard } from '../web/render-board';


const currentTime = '2026-06-15T04:00:00Z';
const question = '按原时刻核同一张盘';
const changed = '新题，请核各家取法';
const birth = { ...methodExamples.astrolabe.birth, hour: 0, second: 0 };
const at = '1990-05-14T16:30:00Z';
const place = { displayName: '北京', latitude: 39.9, longitude: 116.4 };
const astro = { houseSystem: 'whole_sign', termsMode: 'ptolemaic', lotOfFortuneMode: 'ptolemy-constant' } as const;
const qizheng = { mingGongMethod: 'ascendant', nodeModel: 'mean' } as const;
const rules = normalizeGlobalRules({
  astro: { ...astro, firdariaSchool: 'bonatti' }, qizheng,
  vedic: { ayanamsa: 'raman', nodeModel: 'mean', perspective: 'p1_as_groom' },
  humanDesign: { nodeModel: 'mean' }, suyao: { leapMonthPolicy: 'split_15', oxMergeRule: 'all-nv' },
  prompt: { schoolSelections: { instant: { schools: ['qintang', 'western-classical', 'guolao', 'western-modern', 'ziping', 'sanhe'] } } },
});
const flow = { reference: { kind: 'day', year: 2026, month: 6, day: 15 }, techniques: ['zodiacal-releasing'] };
const instant = (type: Parameters<typeof buildInstantPayload>[0], settings = rules) => ({
  ...buildInstantPayload(type, 'beijing', place, question, settings).payload, currentTime, at,
});
const circle = (degrees: number) => (degrees % 360 + 360) % 360;

test('恒昼式只切换福点。原盘、阿拉伯点表、合盘、即时盘、范围及两条黄道释放路径同度', async () => {
  for (const hour of [0, 14]) for (const fixed of [false, true]) {
    const input = { question, currentTime, birth: { ...birth, hour }, flow, options: fixed ? astro : undefined };
    const { data, prompt } = await calculate('astrolabe', input);
    const day = hour === 14;
    assert.equal(data.basis.dayChart, day);
    const asc = data.angles.find(p => p.id === 'asc')!.longitude;
    const sun = data.points.find(p => p.id === 'sun')!.longitude;
    const moon = data.points.find(p => p.id === 'moon')!.longitude;
    const direct = calculateAstroZodiacalReleasing(data.basis.julianDay, timestampToJulianDay(Date.parse(currentTime)),
      birth.latitude, birth.longitude, 'tropical', undefined, input.options?.lotOfFortuneMode);
    const zr = data.flow!.zodiacalReleasing!;
    for (const [id, degrees] of [
      ['fortune', circle(asc + (day || fixed ? moon - sun : sun - moon))],
      ['spirit', circle(asc + (day ? sun - moon : moon - sun))],
    ] as const) {
      const sign = Math.floor(degrees / 30);
      assert.ok(Math.abs(data.derived.find(p => p.id === id)!.longitude - degrees) < 1e-8);
      assert.ok(Math.abs(data.classicalDignities.arabicParts[id].longitude - degrees) < .000051);
      assert.equal(direct[id].lotSignIndex, sign);
      assert.equal(zr[id].lotSignIndex, sign);
      const coincident = Math.floor(circle(asc + moon - sun) / 30) === Math.floor(circle(asc + sun - moon) / 30) || (!day && fixed);
      const start = id === 'spirit' && coincident ? (sign + 1) % 12 : sign;
      assert.equal(zr.schedule![id].l1Periods[0].signIndex, start);
    }
    if (fixed && !day) {
      assert.match(prompt.text, /恒定昼式福点/u);
      const chart = await calculate('instant', instant('astrolabe'));
      assert.deepEqual(chart.data.astrolabe?.derived, data.derived);
      const pair = await calculate('astrolabe-synastry', { ...methodExamples['astrolabe-synastry'], person1: birth, currentTime, options: astro });
      assert.deepEqual(pair.data.charts.person1.derived, data.derived);
      const range = await calculate('astrolabe-range', { ...input,
        range: { start: at, end: '1990-05-14T16:30:02Z' } });
      assert.deepEqual(range.data.branches[0].first.derived, data.derived);
    }
  }
});

test('首页五种即时盘只带本类参数与选派，西洋与七政原盘改题、清选、压缩恢复不借新偏好', async () => {
  const types = ['astrolabe', 'qizheng', 'bazi', 'ziwei', 'bazi-ziwei'] as const;
  const wanted = [['western-classical', 'western-modern'], ['qintang', 'guolao'], ['ziping'], ['sanhe'], ['ziping', 'sanhe']];
  for (const [i, type] of types.entries()) {
    const input = instant(type);
    const saved = await calculate('instant', input);
    const source = saved.data.input;
    assert.deepEqual(source.astroOptions, type === 'astrolabe' ? astro : undefined);
    assert.deepEqual(source.qizhengOptions, type === 'qizheng' ? qizheng : undefined);
    assert.deepEqual(saved.promptOptions?.schools, wanted[i]);
    await assert.rejects(calculate('instant', { ...input, ...(i ? { astroOptions: astro } : { qizhengOptions: qizheng }) }));
    if (i >= 2) continue;
    const line = instantSkyRules(saved.data);
    assert.ok(saved.prompt.text.includes(line));
    if (type === 'astrolabe') {
      assert.match(line, /托勒密界：太阳入土星界/u);
      assert.match(line, /整宫宫位制，夜盘。福点取恒定昼式/u);
    } else {
      const single = await calculate('qizheng', { birth, currentTime, question, options: qizheng });
      assert.deepEqual(saved.data.qizheng?.mingDu, single.data.mingDu);
      assert.deepEqual(saved.data.qizheng?.stars, single.data.stars);
      assert.match(line, /地平真上升点.*命度牛宿3\.5825°.*平均月交点/u);
      assert.match(single.prompt.text, /罗计取平均月交点/u);
    }
    const state = createResultState();
    state.currentCtx = { activeMethod: 'instant', mode: 'divination' };
    state.questionDraft = changed;
    const repromptToken = await packRepromptToken(saved);
    for (const schools of [wanted[i].slice().reverse(), []]) {
      state.schoolOverride = { schools };
      const refreshed = await repromptResult(state, saved, input, 'instant', changed, new AbortController().signal);
      const next = await reprompt({ repromptToken, question: changed, currentTime, prompt: { schools } });
      assert.equal(refreshed.result.prompt!.text, next.prompt.text);
      for (const promptDensityTier of ['brief', 'standard', 'deep'] as const) {
        const text = transformResultPrompt(next.prompt.text, 'instant', { ...state, promptDensityTier });
        assert.ok(text.includes(line) && text.includes(changed));
        assert.equal(text.includes('解读次序：'), Boolean(schools.length));
      }
    }
    const bad = structuredClone(saved);
    if (bad.data.input.qizhengOptions) bad.data.input.qizhengOptions.nodeModel = 'true';
    else bad.data.input.astroOptions!.houseSystem = 'placidus';
    await assert.rejects(reprompt({ method: 'instant', result: bad, question, currentTime }));
  }
});

test('宿曜旧偏好保留日女年斗，2010 年牛宿同日显式归一。2025 年闰六月十六分月', async t => {
  loadBrowserStyles(t);
  const { decodeSuyaoBoard } = await import('../../src/app/components/boards/astro/suyao-board-decode');
  const targetDate = { year: 2010, month: 7, day: 23 };
  const input = { person1: { ...targetDate, timezone: 8 }, targetDate, question, currentTime };
  for (const [value, day, year] of [[undefined, '女', '斗'], ['nv', '女', '斗'], ['all-nv', '女', '女'], ['dou', '斗', '斗']] as const) {
    const settings = normalizeGlobalRules({ suyao: { oxMergeRule: value } });
    const r = await calculate('suyao', applyGlobalRulesToPayload('suyao', input, true, settings));
    assert.equal(r.data.person1.dutyMansion.mergedName27, day + '宿');
    assert.equal(r.data.timing.year.mansion.name, year);
    const line = '牛宿值日归' + day + '、值年归' + year;
    assert.ok(r.prompt.text.includes(line));
    const board = decodeSuyaoBoard({ method: 'suyao', data: r.data });
    assert.ok(board?.ruleSummary.includes(line));
  }
  const leap = { ...input, person1: { year: 2025, month: 8, day: 9, timezone: 8 } };
  const r = await calculate('suyao', applyGlobalRulesToPayload('suyao', leap, true, rules));
  assert.equal(r.data.person1.lunarDate.rawMonth, -6);
  assert.equal(r.data.person1.lunarDate.day, 16);
  assert.equal(r.data.person1.lunarDate.effectiveMonth, 7);
  assert.match(r.prompt.text, /闰月十六日起按下月查表/u);
});

test('宿曜合盘未知时辰显示全部真宿组合，命业胎不虚构距离', async t => {
  loadBrowserStyles(t);
  const { decodeSuyaoBoard } = await import('../../src/app/components/boards/astro/suyao-board-decode');
  const { buildSuyaoBoardModel, formatSuyaoCycleRelation } = await import('../../src/app/components/boards/astro/suyao-board-model');
  const r = await calculate('suyao', { question, currentTime, person1: { year: 2026, month: 1, day: 2, timezone: 8 },
    person2: { year: 2026, month: 11, day: 1, timeZoneId: 'America/New_York' } });
  const model = buildSuyaoBoardModel(decodeSuyaoBoard({ method: 'suyao', data: r.data })!);
  assert.equal(model.clockNotes.length, 4);
  assert.match(model.clockNotes[3], /恒星真宿：.*ΔT.*IERS.*USNO.*外推/u);
  assert.ok(r.prompt.text.includes(model.clockNotes[3]));
  assert.match(model.clockNotes[0], /毕宿.*觜宿.*参宿/u);
  assert.match(model.clockNotes[2], /毕×鬼.*参×柳/u);
  assert.match(model.heading.badges[1].text, /正午示例/u);
  assert.ok(r.prompt.text.includes(model.clockNotes[2]));
  const p = await calculate('suyao', { question, currentTime, person1: { year: 2010, month: 7, day: 23, hour: 12, minute: 0, timezone: 8 } });
  assert.equal(formatSuyaoCycleRelation(p.data.timing.year.relation), '胎');
});

test('命录按已开启章节传入三科单人规则，切换、缓存、旧题与改题不串值', async t => {
  loadBrowserStyles(t);
  const { buildMingluChapters, buildMingluMarkdown } = await import('../../src/app/components/boards/natal-east/MingluChapters');
  const src = { ...methodExamples.minglu, currentTime, referenceTime: '2010-07-23T04:00:00Z' };
  const disabled = applyGlobalRulesToPayload('minglu', src, true, rules) as Record<string, unknown>;
  for (const k of ['vedicOptions', 'suyaoOptions', 'humanDesignOptions']) assert.equal(disabled[k], undefined);
  const include = { vedic: true, suyao: true, humanDesign: true, qizheng: true };
  await assert.rejects(calculate('minglu', { ...src, include, vedicOptions: { perspective: 'p1_as_groom' } }));
  for (const use of [true, false, true]) {
    const input = applyGlobalRulesToPayload('minglu', { ...src, include }, true, use ? rules : normalizeGlobalRules(null));
    const r = await calculate('minglu', input);
    const copy = buildMingluMarkdown(buildMingluChapters(r.data));
    for (const text of ['平均月交点', '牛宿值日归女、值年归女', '平交点', '托勒密界', '恒定昼式', '拉曼体系']) {
      assert.equal(copy.includes(text), use, text);
    }
    assert.equal(r.data.vedic?.basis.ayanamsaLabel.includes('Raman'), use);
    assert.equal(r.data.suyao?.timing.year.mansion.name, use ? '女' : '斗');
    assert.equal(r.data.humanDesign?.basis.nodeModel, use ? 'mean' : 'true');
    const repromptToken = await packRepromptToken(r);
    for (const source of [{ result: r }, { repromptToken }]) {
      const next = await reprompt({ method: 'minglu', ...source, currentTime, question: changed });
      assert.equal(next.prompt.text.includes('拉曼体系'), use);
      assert.equal(next.prompt.text.includes('牛宿值日归女、值年归女'), use);
      assert.equal(next.prompt.text.includes('七政罗计取平均月交点'), use);
    }
  }
});

test('即时现代先取日月与天海冥，前三辅助相位不能顶替主证。显式小行星扩展照常生效', async () => {
  const current = '2026-12-12T21:34:03Z';
  for (const includeAsteroids of [false, true]) {
    const input = instant('astrolabe', normalizeGlobalRules({ ...rules, astro: { ...astro, includeAsteroids } }));
    const r = await calculate('instant', { ...input, at: current });
    const chart = r.data.astrolabe!;
    assert.equal(chart.points.filter(p => ['ceres', 'pallas', 'juno', 'vesta'].includes(p.id)).length, includeAsteroids ? 4 : 0);
    const lines = r.prompt.text.split('\n');
    const line = lines.find(l => l.startsWith('即时星盘·现代：'))!;
    assert.match(line, /月亮与天王星拱相偏0\.29°（容许8°）.*月亮与海王星六合偏1\.08°.*月亮与冥王星合相偏1\.14°.*全盘格局.*辅助相位共.*金星与火星六合/u);
    assert.match(lines.find(l => l.startsWith('即时星盘·古典：'))!, /七曜主要相位\d+项/u);
  }
});
