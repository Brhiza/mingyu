import assert from 'node:assert/strict';
import test from 'node:test';
import { SolarDay, SolarTime } from 'tyme4ts';
import { calculate, reprompt } from '../src/core';
import { buildBaziDynamicTriggers, formatBaziDynamicTriggers } from '../src/systems/bazi/dynamic-triggers';
import { getFlowDayHours, getFlowDayHoursForDay, getFlowMonthDays } from '../src/systems/bazi/flow-calendar';
import { buildFortuneEvidence } from '../src/systems/bazi/fortune-evidence';
import { buildPillarFact, buildPillarFacts } from '../src/systems/bazi/pillars';
import { loadCharacterDictionary, type CharacterDetail } from '../src/systems/characters';
import { evaluateNamingHomophonePenalty, rankFreeDoubleNames } from '../src/systems/chinese-naming';
import { getFortuneCalendar, getMonthlyWuyunStep, getYearlyWuyun } from '../src/systems/fortune/calendar';
import { getLiurenGuaTiFacts } from '../src/systems/liuren/transmission';
import { buildShenShaFacts, legacyLiurenMonthVirtue } from '../src/systems/liuren/shensha';
import { createSurnameStrokeScorer, getSurnameReading } from '../src/systems/naming-foundation';
import { getQimenLunarPhase, getQimenSolarTerm } from '../src/systems/qimen/calendar-cache';
import { buildSeasonality } from '../src/systems/qimen/seasonality';
import { generateTaiyi } from '../src/systems/taiyi/chart';
import { evaluateTaiyiAdjudication, formatTaiyiAdjudication } from '../src/systems/taiyi/adjudication';
import { xuankong } from '../src/systems/xuankong';
import { calculateXuanKongPlate } from '../src/systems/xuankong/foundation';
import { buildZiweiFlyingTrace, formatZiweiFlyingTrace } from '../src/systems/ziwei/flying-trace';

const currentTime = '2026-03-01T04:00:00Z';
const question = '复核此盘';
const birth = { year: 1990, month: 5, day: 15, timezone: 8,
  clock: { kind: 'exact', hour: 14, minute: 30, second: 0 } };
const birth2 = { ...birth, year: 1992, day: 29 };
const clone = (value: unknown): any => JSON.parse(JSON.stringify(value));
const tampered = { code: 'REPROMPT_SNAPSHOT_TAMPERED' };

test('八字本命、未知时辰与双盘快照兼容旧关系，同时核验关系成员和已提供的 kind', async () => {
  const cases = [
    { method: 'bazi', input: { birth, gender: 'male', referenceTime: currentTime }, facts: (data: any) => [data.chart.natalFacts] },
    { method: 'bazi', input: { birth: { ...birth, clock: { kind: 'unknown' } }, gender: 'male' },
      facts: (data: any) => data.unknown.segments.map((segment: any) => segment.natalFacts) },
    { method: 'bazi-synastry', input: { person1: { ...birth, gender: 'male' }, person2: { ...birth2, gender: 'female' } },
      facts: (data: any) => [data.charts.person1.natalFacts, data.charts.person2.natalFacts] },
  ] as const;
  for (const { method, input, facts } of cases) {
    const saved = clone(await calculate(method, { ...input, currentTime, question }));
    const getRelations = (result: any) => facts(result.data).flatMap((item: any) => item.relations);
    const changed = getRelations(saved).findIndex((item: any) => item.kind);
    assert.ok(changed >= 0);
    for (const relation of getRelations(saved)) delete relation.kind;
    const follow = (result: any) => reprompt({ method, result, currentTime, question });
    assert.match((await follow(saved)).prompt.text, /复核此盘/);
    const wrongKind = clone(saved);
    getRelations(wrongKind)[changed].kind = '伪造';
    await assert.rejects(() => follow(wrongKind), tampered);
    const wrongMember = clone(saved);
    getRelations(wrongMember)[changed].values[0] = '伪造';
    await assert.rejects(() => follow(wrongMember), tampered);
  }
});

test('太乙单盘、范围盘重算历史缺项，仍拒绝核心宫位及主算篡改', async () => {
  for (const range of [undefined, { start: currentTime, end: '2026-03-01T06:00:00Z' }]) {
    const saved = clone(await calculate('taiyi', { question, currentTime, range,
      taiyi: { scope: 'hour', ...(!range && { date: currentTime }) } }));
    const charts = range ? saved.data.branches.map((branch: any) => branch.chart) : [saved.data.chart];
    for (const chart of charts) {
      delete chart.adjudication;
      delete chart.hourDirectGate;
    }
    const follow = () => reprompt({ method: 'taiyi', result: saved, currentTime, question });
    assert.match((await follow()).prompt.text, /上目无迫/);
    charts[0].lordCount++;
    await assert.rejects(follow, tampered);
  }
});

test('太乙分别标记前后辰、内外宫，且始击不作主目迫', () => {
  const chart = generateTaiyi({ scope: 'hour', date: new Date(currentTime) });
  const { conditions } = chart;
  assert.ok(conditions);
  const relation = { relation: '击', left: '始击', leftPalace: 1, right: '太乙', rightPalace: 8, kind: '始击掩/击' } as const;
  // 《太乙金镜式经》卷三《推击法》：艮前为寅、卯，艮后为丑、子。
  for (const [shiJiPosition, classification] of [['丑', '后辰击'], ['寅', '前辰击'], ['子', '内宫击'], ['卯', '外宫击']]) {
    const result = evaluateTaiyiAdjudication({ ...chart, taiyiPosition: '艮', shiJiPosition, conditions: {
      ...conditions, fiveGenerals: { ...conditions.fiveGenerals, relations: [relation] },
    } });
    assert.equal(result.formations[0].classification, classification);
    assert.ok(formatTaiyiAdjudication(result).includes(classification));
    assert.match(result.ruleBasis[0], /始击为上目.*文昌为下目/);
  }
});

test('六壬单盘及范围盘重算旧取传轨迹与月德，三传和其他神煞篡改仍被拒绝', async () => {
  for (const range of [undefined, { start: currentTime, end: '2026-03-01T06:00:00Z' }]) {
    const saved = clone(await calculate('liuren', { question, currentTime, range, ...(!range && { divinationTime: currentTime }) }));
    const charts = range ? saved.data.branches.map((branch: any) => branch.data) : [saved.data];
    for (const chart of charts) {
      delete chart.ordinaryTransmissionAdjudication;
      const virtue = chart.shenShaFacts.find((fact: any) => fact.name === '月德');
      virtue.target = legacyLiurenMonthVirtue(chart.ganzhi.month[1]);
      virtue.targetType = '地支';
      virtue.sources = ['《六壬大全》卷一逐月表'];
      virtue.rule = '按逐月神煞表定位';
      chart.shenShaFacts = chart.shenShaFacts.filter((fact: any) => fact.ruleId !== 'di-wang-day-branch-ahead');
      const net = chart.shenShaFacts.find((fact: any) => fact.name === '地网');
      delete net.ruleId;
      net.rule = '天罗对冲之支为地网（另有日支前一位为地网一说）';
    }
    const follow = () => reprompt({ method: 'liuren', result: saved, currentTime, question });
    assert.match((await follow()).prompt.text, /复核此盘/);
    const initial = charts[0].threeTransmissions[0];
    const previous = initial.branch;
    initial.branch = '伪造';
    await assert.rejects(follow, tampered);
    initial.branch = previous;
    charts[0].shenShaFacts.find((fact: any) => fact.name === '天德').target = '伪造';
    await assert.rejects(follow, tampered);
  }
});

test('六壬《大全》三交随四仲日、支辰阴阳和乘将独立判定，地网两法各有规则键', () => {
  const transmissionBranches = ['卯', '午', '卯'];
  const transmissionGods = ['太阴', '勾陈', '太阴'];
  const fourLessons = [{ upper: '辰', lower: '戊' }, { upper: '申', lower: '辰' },
    { upper: '寅', lower: '子' }, { upper: '午', lower: '寅' }];
  const facts = (overrides = {}) => getLiurenGuaTiFacts({
    transmissionBranches, transmissionGods, fourLessons, dayBranch: '子', ...overrides,
  }).filter(({ id }) => id.startsWith('san-jiao')).map(({ id }) => id);
  assert.deepEqual(facts(), ['san-jiao', 'san-jiao-daquan']);
  assert.deepEqual(facts({ dayBranch: '辰' }), ['san-jiao']);
  assert.deepEqual(facts({ transmissionGods: ['青龙', '勾陈', '青龙'] }), ['san-jiao']);
  assert.deepEqual(facts({ transmissionBranches: ['卯', '巳', '酉'] }), []);
  assert.deepEqual(buildShenShaFacts('寅', '子', '甲').filter(({ name }) => name === '地网').map(({ ruleId, target }) => [ruleId, target]), [
    ['di-wang-tian-luo-opposite', '酉'], ['di-wang-day-branch-ahead', '丑'],
  ]);
});

test('惊蛰当日两侧均按 monthOverlap 裁剪，寅月无晚子时', () => {
  const prior = getFlowMonthDays(2026, 0).at(-1)!;
  const next = getFlowMonthDays(2026, 1)[0];
  assert.equal(prior.key, next.key);
  assert.equal(getFlowDayHours(prior).length, 13);
  const before = getFlowDayHoursForDay(prior), after = getFlowDayHoursForDay(next);
  assert.ok(before.every(({ index }) => index !== 12));
  assert.equal(after.at(-1)!.index, 12);
  const cut = prior.monthOverlap.endTimestamp;
  assert.equal(before.at(-1)!.segments!.at(-1)!.endTimestamp, cut);
  assert.equal(after[0].segments![0].startTimestamp, cut);
  assert.ok(before.flatMap(({ segments }) => segments!).every(({ endTimestamp }) => endTimestamp <= cut));
});

test('八字同支运年归并、双层补局，墓库冲按原局柱位归并', () => {
  const natal = buildPillarFacts({ year: '甲子', month: '丙寅', day: '甲辰', hour: '壬戌' });
  const pillar = (ganZhi: string) => buildPillarFact(ganZhi, natal.day.gan);
  const same = buildBaziDynamicTriggers(natal, { dayun: pillar('戊申'), year: pillar('戊申') });
  assert.deepEqual(same.formations.filter(({ element }) => element === '水').map(({ layers }) => layers), [['dayun', 'year']]);
  assert.ok(same.concurrence?.stableKey);
  const original = { ...natal, year: pillar('乙丑') };
  const active = { dayun: pillar('戊申'), year: pillar('甲子') };
  const dual = buildBaziDynamicTriggers(original, active);
  const formation = dual.formations.find(({ branches }) => branches.join('') === '申子辰')!;
  assert.deepEqual(formation.layers, ['dayun', 'year']);
  assert.doesNotMatch(formatBaziDynamicTriggers(dual, 0), /申子辰/);
  assert.match(formatBaziDynamicTriggers(dual, 1), /申子辰/);
  const evidence = buildFortuneEvidence(original, [
    { id: 'dayun', ganZhi: active.dayun.ganZhi, pillar: active.dayun }, { id: 'year', ganZhi: active.year.ganZhi, pillar: active.year },
  ]);
  assert.deepEqual(evidence.formations.find(({ branches }) => branches.join('') === '申子辰')?.triggers, [
    { layer: 'dayun', branch: '申' }, { layer: 'year', branch: '子' },
  ]);
  const clashing = buildBaziDynamicTriggers(natal, { dayun: pillar('丙戌'), year: pillar('戊戌') }).storehouseClashes;
  assert.equal(clashing.length, 1);
  assert.deepEqual(clashing[0].layers, ['dayun', 'year']);
  assert.ok(clashing[0].stableKey);
});

test('玄空两侧分别核邻山与卦界，1800 立春前可回推节气年', () => {
  for (const [year, sitMountain, center, left, right] of [[1928, '甲', 75, '寅', '卯'], [2008, '丑', 30, '癸', '艮']] as const) {
    const bare = calculateXuanKongPlate(year, sitMountain, '替卦');
    assert.equal(bare.formation, '旺山旺向');
    assert.match(bare.formationEvidence.limitation!, /待核/);
    for (const [offset, neighbor, cross] of [[-5.5, left, true], [5.5, right, false]] as const) {
      const chart = xuankong({ question, construction: { year }, mode: '替卦', confirmJianXiang: true, orientation: {
        kind: 'degree', degree: center + offset + 180, reading: 'facing', northReference: 'true', uncertaintyDegrees: 0.2,
      } }).data.charts[0];
      assert.deepEqual(chart.plates, bare.plates);
      assert.equal(chart.formation, '替卦到山到向未成旺局');
      assert.equal(chart.formationEvidence.substituteSide?.sittingNeighbor, neighbor);
      assert.equal(chart.formationEvidence.substituteSide?.adjacentTrigramDiffers, cross);
      assert.equal(chart.formationEvidence.substituteSide?.crossesTrigram, false);
      assert.equal(chart.formationEvidence.substituteSide?.mixesPolarity, !cross);
    }
  }
  const historic = xuankong({ question, construction: { year: 1800, month: 1, day: 1 }, orientation: { kind: 'mountain', sitMountain: '甲' } });
  assert.deepEqual(historic.data.periodYears, [1799]);
  assert.throws(() => xuankong({ question, construction: { year: 1799 }, orientation: { kind: 'mountain', sitMountain: '甲' } }));
});

test('固定辈分足额 50，复姓末字读音统一，字库缓存不可改写', async () => {
  for (const generationPosition of ['first', 'second'] as const) {
    const result = await calculate('chinese-naming', { surname: '诸葛', generationCharacter: '安', generationPosition, limit: 50, question, currentTime });
    assert.equal(result.data.candidates.length, 50);
    for (const candidate of result.data.candidates) {
      assert.notEqual(candidate.givenName, '安安');
      assert.equal([...candidate.givenName][generationPosition === 'first' ? 0 : 1], '安');
      assert.equal(candidate.analysis.chars[1].surnameReading, 'gě');
    }
  }
  assert.equal(getSurnameReading(['诸', '葛'], 1), 'gě');
  const dictionary = await loadCharacterDictionary();
  assert.ok(Object.isFrozen(dictionary.rows) && Object.isFrozen(dictionary.rows[0]));
  assert.ok(Object.isFrozen(dictionary.searchOrder) && Object.isFrozen(dictionary.detailAt(0)));
});

test('自由双字分桶与全枚举一致，字形笔画异体共享首字名额', () => {
  const readings = ['ān', 'àn', 'níng', 'gě', 'gé', 'yú'];
  for (const seed of [3, 12, 27]) {
    const entries = Array.from({ length: 100 }, (_, i) => {
      const char = String.fromCodePoint(0x4e00 + i), simplified = String.fromCodePoint(0x4e00 + i % 91);
      const first = readings[(i * i + seed) % readings.length];
      const meta = { simplified, kangxiStrokes: 2 + (i * seed + i * i) % 27,
        structure: ['上下', '左右', '独体', ''][i % 4] } as CharacterDetail;
      return { char, meta, key: char, score: (i * seed + i % 7) % 58, reading: { first, base: first.normalize('NFD').replace(/\p{M}/gu, '') } };
    }).sort((a, b) => b.score - a.score);
    const scorer = createSurnameStrokeScorer([16, 15]);
    const surname = { first: 'gě', base: 'ge' };
    const pairs = entries.flatMap((a, firstIndex) => entries.flatMap((b, secondIndex) => {
      if (a.meta.simplified === b.meta.simplified) return [];
      const bonus = a.meta.structure && b.meta.structure && a.meta.structure !== b.meta.structure ? 6 : 0;
      return [{ given: a.char + b.char, firstIndex, secondIndex, score: a.score + b.score + bonus
        + scorer(a.meta.kangxiStrokes, b.meta.kangxiStrokes) * 2 + evaluateNamingHomophonePenalty(surname.first, a.reading.first)
        + evaluateNamingHomophonePenalty(a.reading.first, b.reading.first) }];
    })).sort((a, b) => b.score - a.score);
    for (const limit of [1, 17, 50]) {
      const counts = new Map<string, number>();
      const expected = pairs.filter(({ firstIndex }) => {
        const glyph = entries[firstIndex].meta.simplified;
        const count = counts.get(glyph) ?? 0;
        counts.set(glyph, count + 1);
        return count < 2;
      }).slice(0, limit);
      assert.deepEqual(rankFreeDoubleNames(entries, scorer, surname, limit), expected);
    }
  }
});

test('奇门与年运热态深层事实保持隔离', () => {
  const day = SolarDay.fromYmd(2026, 3, 1);
  const time = SolarTime.fromYmdHms(2026, 3, 1, 12, 0, 0);
  const phase = getQimenLunarPhase(day), term = getQimenSolarTerm(time);
  const termName = term.getName();
  assert.equal(Reflect.set(phase, 'name', '伪造'), false);
  assert.equal(Reflect.set(term, 'index', 0), false);
  assert.equal(Reflect.set((term as any).names, term.getIndex(), '伪造'), false);
  assert.equal(getQimenSolarTerm(time).getName(), termName);
  const gz = { year: '丙午', month: '庚寅', day: '甲子', hour: '庚午' };
  const season = () => buildSeasonality(gz, new Date(currentTime));
  const first = season();
  const moonBefore = structuredClone(first.moonPhaseEvidence);
  Reflect.set(first.moonPhaseEvidence, 'eightPhaseName', '伪造');
  assert.deepEqual(season().moonPhaseEvidence, moonBefore);
  const year = getYearlyWuyun(2026);
  const anchor = year.qiSteps[0].boundaryTime!.startTimestamp + 1_000;
  const before = getMonthlyWuyunStep(2026, anchor);
  assert.equal(Reflect.set(year.qiSteps[0].hostGuestRelation, 'kind', '伪造'), false);
  assert.equal(getMonthlyWuyunStep(2026, anchor), before);
  const calendar = getFortuneCalendar(2026, 3, 1);
  calendar.ganzhi.day = '伪造';
  assert.notEqual(getFortuneCalendar(2026, 3, 1).ganzhi.day, '伪造');
});

test('紫微十二宫发现旋转等价闭环、自化与非核心入口，提示词保持命财官夫优先', () => {
  const names = ['命宫', '兄弟', '夫妻', '子女', '财帛', '疾厄', '迁移', '交友', '官禄', '田宅', '福德', '父母'];
  const palaces = names.map((name, index) => ({ name, index, earthlyBranch: '子', heavenlyStem: '甲', flyingTransformations: [
    { mutagen: '禄' as const, star: '文昌', targetIndex: index === 1 ? 3 : index === 3 ? 5 : index === 5 ? 1 : index },
  ] }));
  const trace = buildZiweiFlyingTrace(palaces, 'default');
  assert.deepEqual(trace.sources.map(({ palace }) => palace.name), ['命宫', '财帛', '官禄', '夫妻']);
  assert.equal(trace.cycles.filter(({ stableKey }) => stableKey === '禄:1,3,5').length, 1);
  assert.ok(trace.cycles.some(({ stableKey, path }) => stableKey === '禄:11' && path.length === 1));
  const prompt = formatZiweiFlyingTrace(trace);
  assert.match(prompt, /^命宫/);
  assert.match(prompt, /兄弟化禄回路：兄弟→子女→疾厄→兄弟/);
});
