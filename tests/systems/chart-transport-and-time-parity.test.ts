import assert from 'node:assert/strict';
import { test, describe } from 'node:test';
import { calculate, reprompt } from '../../src/core';
import { toCompactResult, packRepromptToken, unpackRepromptToken } from '../../src/core/compact';
import { normalizeAgentToolInput } from '../../src/core/tool-input-normalizer';
import { buildPersonalChartPayload } from '../../src/web/workspace/chart-payloads';
import { toV2BirthPayload, validatePersonalCase } from '../../src/web/workspace/case-birth';
import { applyGlobalRulesToPayload, DEFAULT_GLOBAL_RULES } from '../../src/web/web-settings';
import { type PersonalCase, loadCompatibilityRecords, upsertCompatibilityRecord } from '../../src/web/workspace/cases-store';
import { collectAstrolabeRange } from '../../src/core/astrolabe-range-client';
import { collectQizhengRange } from '../../src/core/qizheng-range-client';
import { mergeRangeMetrics } from '../../src/core/range-metrics';
import { prepareRemoteCalculationInput, remoteAstrolabeRangePageSize } from '../../src/core/worker-budget';
import { astrolabeRangeInput } from '../../src/schemas';
import { calculateAstrolabeRangeData } from '../../src/systems/astrolabe-range';
import { trueSolarTime } from '../../src/systems/astronomy/true-solar';
import { projectTrueSolarClock } from '../../src/systems/shared/divination-clock';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { deflateRawSync } from 'node:zlib';
import { DomainError, domainErrorBodySchema } from '../../src/core/domain-error';
import { type QizhengPeriodShard } from '../../src/data/loaders/qizheng-period-data';
import { staticDataVersion, browserStaticDataset, parseStaticDataset, type StaticDatasetName } from '../../src/data/loaders/static-data';
import { Astronomy } from '../../src/systems/astronomy/engine';
import worker from '../../src/worker';
import { SolarTerm } from 'tyme4ts';
import { inferFortuneScope } from '../../src/router-model/fortune-scope';
import { ensureClimateRulesLoaded } from '../../src/systems/bazi/climate';
import { getFlowDayHours, getFlowMonthDays } from '../../src/systems/bazi/flow-calendar';
import { getDivinationTime } from '../../src/systems/calendar';
import { localStaticDataset } from '../../src/systems/static-data-local';
import { calculateWuyunLiuqi } from '../../src/systems/wuyun/index';
import { buildPillarFacts, buildPillarFact } from '../../src/systems/bazi/pillars';
import { buildDayMasterStrength } from '../../src/systems/bazi/strength';
import { buildNatalDirections, buildNatalPatterns } from '../../src/systems/bazi/natal-analysis';
import { buildPatternEvidence } from '../../src/systems/bazi/pattern-evidence';
import { determineUsefulGod } from '../../src/systems/bazi/useful-god';
import { buildExtremePattern } from '../../src/systems/bazi/extreme';
import { buildBaziDynamicTriggers, formatBaziLayerMatrix } from '../../src/systems/bazi/dynamic-triggers';
import { buildFortuneEvidence } from '../../src/systems/bazi/fortune-evidence';
import { evaluateBaziElementMatch } from '../../src/systems/almanac/screening';
import { castLiuyao } from '../../src/systems/liuyao/cast';
import { generateLiuyaoChart } from '../../src/systems/liuyao/chart';
import { locateMansion, mansionBoundaries } from '../../src/systems/qizheng/mansions';

const climateRules = await ensureClimateRulesLoaded();

describe("chart transport and time parity", () => {
  test('Track A-1: qimen-lifetime / chinese-name / synastry / bazhai 宽松工具入参归一化全端打通', async () => {
    // 1. qimen-lifetime 扁平入参 & 嵌套 clock 均应成功
    const qmFlat = normalizeAgentToolInput('qimen-lifetime', {
      question: '事业格局如何',
      birth: { year: 1992, month: 5, day: 12, hour: 10, minute: 30, second: 0, timezone: 8 },
      gender: '男',
    });
    const qmRes = await calculate('qimen-lifetime', qmFlat);
    assert.ok(qmRes.data);

    const qmNestedClock = normalizeAgentToolInput('qimen-lifetime', {
      question: '事业格局如何',
      birth: {
        year: 1992, month: 5, day: 12,
        clock: { kind: 'exact', hour: 10, minute: 30, second: 0 },
        timezone: 8, latitude: 39.9,
      },
      gender: 'male',
    });
    const qmNestedRes = await calculate('qimen-lifetime', qmNestedClock);
    assert.ok(qmNestedRes.data);

    // 2. chinese-name 扁平钟表归一化
    const cnFlat = normalizeAgentToolInput('chinese-name', {
      fullName: '张知远',
      birth: { year: 1995, month: 6, day: 15, hour: 9, minute: 20, timezone: 8 },
    });
    const cnRes = await calculate('chinese-name', cnFlat);
    assert.ok(cnRes.data);

    // 3. bazi-synastry & ziwei-synastry 保留 candidateIndex / rules
    const baziSyn = normalizeAgentToolInput('bazi-synastry', {
      person1: { name: '甲', gender: '男', candidateIndex: 0, birth: { year: 1990, month: 5, day: 15, clock: { kind: 'unknown' }, timezone: 8 } },
      person2: { name: '乙', gender: '女', candidateIndex: 0, birth: { year: 1992, month: 8, day: 12, clock: { kind: 'unknown' }, timezone: 8 } },
      compareCandidates: false,
    });
    const baziSynRes = await calculate('bazi-synastry', baziSyn);
    assert.ok(baziSynRes.data);

    const ziweiSyn = normalizeAgentToolInput('ziwei-synastry', {
      person1: { name: '甲', gender: '男', candidateIndex: 0, rules: { mutagenSchool: 'zhongzhou' }, year: 1990, month: 5, day: 15, clock: { kind: 'unknown' }, timezone: 8 },
      person2: { name: '乙', gender: '女', candidateIndex: 0, year: 1992, month: 8, day: 12, clock: { kind: 'unknown' }, timezone: 8 },
      compareCandidates: false,
    });
    const ziweiSynRes = await calculate('ziwei-synastry', ziweiSyn);
    assert.ok(ziweiSynRes.data);

    // 4. bazhai person.gender 中文归一化
    const bzNorm = normalizeAgentToolInput('bazhai', {
      person: { kind: 'birth', year: 1990, month: 5, day: 15, gender: '男' },
    });
    const bzRes = await calculate('bazhai', bzNorm);
    assert.ok(bzRes.data);
  });

  test('Track A-2: 1986–1991 中国历史夏令时 Asia/Shanghai 与 applyChinaDst 排盘一致，且命录 00:30 不再双重回拨八宅', async () => {
    const dstApply = { year: 1986, month: 7, day: 15, clock: { kind: 'exact' as const, hour: 0, minute: 30, second: 0 }, timezone: 8, applyChinaDst: true };
    const dstIana = { year: 1986, month: 7, day: 15, clock: { kind: 'exact' as const, hour: 0, minute: 30, second: 0 }, timeZoneId: 'Asia/Shanghai' };

    const [bApply, bIana, zApply, zIana] = await Promise.all([
      calculate('bazi', { question: '测试', birth: dstApply, gender: 'male' }),
      calculate('bazi', { question: '测试', birth: dstIana, gender: 'male' }),
      calculate('ziwei', { question: '测试', birth: dstApply, gender: 'male' }),
      calculate('ziwei', { question: '测试', birth: dstIana, gender: 'male' }),
    ]);
    assert.deepEqual(
      ['year', 'month', 'day', 'hour'].map((k) => bApply.data.chart!.pillars[k as 'year'].ganZhi),
      ['year', 'month', 'day', 'hour'].map((k) => bIana.data.chart!.pillars[k as 'year'].ganZhi),
    );
    assert.equal(bIana.data.chart!.pillars.hour.zhi, '子');
    assert.equal(zApply.data.basis.effectiveTimeIndex, zIana.data.basis.effectiveTimeIndex);
    assert.equal(zApply.data.natal.soulBranch, zIana.data.natal.soulBranch);

    // 命录 00:30 夏令时回拨到 1986-07-14 23:30 CST 后，八宅人元输入应保持 1986-07-14 23:30（不二度回拨到 7 月 13 日）
    const mingluRes = await calculate('minglu', {
      question: '测试',
      birth: dstApply,
      gender: 'male',
      include: { bazhai: true },
    });
    const bazhaiPerson = mingluRes.data.bazhai?.input.person;
    assert.equal(bazhaiPerson?.kind, 'birth');
    if (bazhaiPerson?.kind === 'birth') {
      assert.equal(bazhaiPerson.year, 1986);
      assert.equal(bazhaiPerson.month, 7);
      assert.equal(bazhaiPerson.day, 14);
      assert.equal((bazhaiPerson.clock as { hour?: number })?.hour, 23);
    }
  });

  test('Track A-3: bazi / ziwei dailyRange 跨日追问不误判篡改，ziwei dailyRange 按流派化忌，fortune 篡改校验完整，bazi-synastry 精简分页保留', async () => {
    // 1. bazi / ziwei dailyRange preset: week 显式不同 currentTime 追问不误报 REPROMPT_SNAPSHOT_TAMPERED
    const birth = { year: 1990, month: 5, day: 15, clock: { kind: 'exact' as const, hour: 14, minute: 30, second: 0 }, timezone: 8 };
    const baziWeek = await calculate('bazi', {
      question: '本周运势',
      birth,
      gender: 'male',
      dailyRange: { preset: 'week' },
      currentTime: '2026-06-15T04:00:00Z',
    });
    const baziFollow = await reprompt({
      method: 'bazi',
      result: baziWeek,
      question: '补充下周重点',
      currentTime: '2026-06-17T04:00:00Z',
    });
    assert.match(baziFollow.prompt.text, /6\/15/);

    const ziweiWeek = await calculate('ziwei', {
      question: '本周流日',
      birth,
      gender: 'male',
      rules: { mutagenSchool: 'zhanyan' },
      dailyRange: { startDate: '2025-06-10', endDate: '2025-06-10' },
      currentTime: '2025-06-10T04:00:00Z',
    });
    assert.match(ziweiWeek.prompt.text, /6\/10庚戌\([^)]*忌天相\)/);
    const ziweiFollow = await reprompt({
      method: 'ziwei',
      result: ziweiWeek,
      question: '细看流日',
      currentTime: '2025-06-15T04:00:00Z',
    });
    assert.match(ziweiFollow.prompt.text, /6\/10庚戌/);

    // 2. fortune 篡改 mode / timeline / personal 应被拒绝
    const fort = await calculate('fortune', {
      question: '今日运势',
      scope: 'daily',
      currentTime: '2026-06-15T04:00:00Z',
    });
    const fortFollowSame = await reprompt({
      method: 'fortune',
      result: fort,
      question: '次日追问今天保存的盘面',
      currentTime: '2026-06-16T04:00:00Z',
    });
    assert.match(fortFollowSame.prompt.text, /次日追问今天保存的盘面/);

    const fortTampered = structuredClone(fort);
    (fortTampered.data as { mode: string }).mode = 'personalized';
    await assert.rejects(
      () => reprompt({ method: 'fortune', result: fortTampered, question: '篡改测试' }),
      (err: unknown) => err instanceof Error && (('code' in err && err.code === 'REPROMPT_SNAPSHOT_TAMPERED') || /不一致/.test(err.message)),
    );

    // 3. bazi-synastry compact pagination
    const syn = await calculate('bazi-synastry', {
      question: '合盘测试',
      person1: { year: 1990, month: 5, day: 15, clock: { kind: 'unknown' }, timezone: 8 },
      person2: { year: 1992, month: 8, day: 12, clock: { kind: 'unknown' }, timezone: 8 },
      comparisonPage: { offset: 0, limit: 2 },
    });
    const compactSyn = await toCompactResult(syn);
    assert.ok((compactSyn as { pagination?: { comparison?: { nextOffset?: number } } }).pagination?.comparison?.nextOffset === 2);
  });

  test('Track A-4: 命录农历 2100-12-20（转公历 2101）不崩溃，网页端八宅/2057农历/皇极参考表典籍护栏生效', async () => {
    const minglu2101 = await calculate('minglu', {
      question: '综合命盘',
      birth: { year: 2100, month: 12, day: 20, calendar: 'lunar', clock: { kind: 'exact', hour: 12, minute: 0, second: 0 }, timezone: 8 },
      gender: 'male',
      include: { all: true },
      location: { latitude: 39.9, longitude: 116.4 },
    });
    assert.ok(minglu2101.data.ziwei);
    assert.ok(minglu2101.data.omitted.some((o: { system: string; reason: string }) => o.system === '八宅命卦' && o.reason.includes('2100')));

    // 网页端 bazhai 保留精确时分秒与 IANA 时区，正确核定奥克兰立春前年份
    const aucklandCase: PersonalCase = {
      id: 'test-auckland',
      name: '奥克兰样本',
      gender: 'male',
      calendar: 'solar',
      year: 2025,
      month: 2,
      day: 4,
      birthHour: '01',
      birthMinute: '00',
      birthSecond: '00',
      birthPlace: '奥克兰',
      latitude: -36.8485,
      longitude: 174.7633,
      timeZoneId: 'Pacific/Auckland',
      updatedAt: 1,
    };
    const bazhaiPayload = buildPersonalChartPayload(aucklandCase, 'bazhai', '测八宅');
    const bazhaiRes = await calculate('bazhai', bazhaiPayload);
    assert.deepEqual(bazhaiRes.data.persons.map((p: { year: number | null }) => p.year), [2024]);

    // 2057 农历八月三十/九月在前端校验和转换时均拒绝静默回退
    const lunar2057Case: PersonalCase = {
      id: 'test-2057',
      name: '2057样本',
      gender: 'male',
      calendar: 'lunar',
      year: 2057,
      month: 8,
      day: 30,
      birthHour: '12',
      birthMinute: '00',
      updatedAt: 1,
    };
    assert.equal(validatePersonalCase(lunar2057Case).ok, false);
    assert.throws(() => toV2BirthPayload(lunar2057Case, { method: 'astrolabe' }), /2057/);

    // 皇极经世 reference 模式不注入 prompt.includeClassics
    const rulesWithClassics = {
      ...DEFAULT_GLOBAL_RULES,
      prompt: { ...DEFAULT_GLOBAL_RULES.prompt, includeClassics: true },
    };
    const hjRef = applyGlobalRulesToPayload(
      'huangji-jingshi',
      { question: '查声律表', huangji: { mode: 'reference', table: 'sound-rhythm' } },
      true,
      rulesWithClassics,
    ) as { prompt?: unknown };
    assert.equal(hjRef.prompt, undefined);
    const hjRes = await calculate('huangji-jingshi', hjRef);
    assert.ok(hjRes.data);
  });

  test('奇门终身局和八字范围上海夏令时、流日和运势防伪、阳宅与缺时输入', async () => {
    // 1. qimen-lifetime Asia/Shanghai 1990-05-15 15:30 decadalGanzhi 不报错，且与 applyChinaDst 一致
    const qmShanghai = await calculate('qimen-lifetime', {
      question: '大运如何',
      birth: { year: 1990, month: 5, day: 15, hour: 15, minute: 30, second: 0, timeZoneId: 'Asia/Shanghai' },
      gender: 'male',
      stagePolicy: { model: 'decadalGanzhi' },
    });
    assert.equal(qmShanghai.data.basis.timezone, 8);
    assert.ok(qmShanghai.data.stages.length > 0);
    const qmReprompt = await reprompt({ method: 'qimen-lifetime', result: qmShanghai, question: '追问大运' });
    assert.match(qmReprompt.prompt.text, /追问大运/);

    // 2. bazi exact vs 1-second birthRange in Asia/Shanghai 1990-05-15 15:30 (06:30Z) 产出一致时柱
    const bzExactSh = await calculate('bazi', {
      question: '时柱测试',
      birth: { year: 1990, month: 5, day: 15, clock: { kind: 'exact', hour: 15, minute: 30, second: 0 }, timeZoneId: 'Asia/Shanghai' },
      gender: 'male',
    });
    const bzRangeSh = await calculate('bazi', {
      question: '范围测试',
      birthRange: { start: '1990-05-15T06:30:00Z', end: '1990-05-15T06:30:01Z', timeZoneId: 'Asia/Shanghai' },
      gender: 'male',
    });
    assert.equal(
      bzExactSh.data.chart!.pillars.hour.ganZhi,
      bzRangeSh.data.unknown!.segments[0]!.pillars.hour.ganZhi,
    );

    // 4. 归档隐式 dailyRange preset (week) 可通过 startDate 锚点复问并拦截篡改
    const baziWeekNew = await calculate('bazi', {
      question: '周运',
      birth: { year: 1990, month: 5, day: 15, clock: { kind: 'exact', hour: 14, minute: 30, second: 0 }, timezone: 8 },
      gender: 'male',
      dailyRange: { preset: 'week' },
      currentTime: '2026-06-15T04:00:00Z',
    });
    const modernMismatch = structuredClone(baziWeekNew);
    (modernMismatch as { currentTime: string }).currentTime = '2026-06-10T04:00:00Z';
    await assert.rejects(() => reprompt({ method: 'bazi', result: modernMismatch, question: '新版换周应拒' }));

    const forgedWeek = structuredClone(baziWeekNew);
    (forgedWeek.data as { dailyRange: { endDate: string } }).dailyRange.endDate = '2026-06-30';
    await assert.rejects(() => reprompt({ method: 'bazi', result: forgedWeek, question: '篡改结束日' }), { code: 'REPROMPT_SNAPSHOT_TAMPERED' });

    // 5. fortune 拦截伪造 actionGuide.suitable & 单独篡改 data.input.caseName
    const fortPersonal = await calculate('fortune', {
      question: '今日运势',
      scope: 'daily',
      caseName: '原始姓名',
      birth: { year: 1990, month: 5, day: 15, clock: { kind: 'exact', hour: 14, minute: 30, second: 0 }, timezone: 8 },
      gender: 'male',
      currentTime: '2026-06-15T04:00:00Z',
    });
    const forgedSuitable = structuredClone(fortPersonal);
    (forgedSuitable.data as { overview: { actionGuide: { suitable: string[] } } }).overview.actionGuide.suitable = ['FORGED'];
    await assert.rejects(() => reprompt({ method: 'fortune', result: forgedSuitable, question: '伪造宜事' }));

    const forgedCaseName = structuredClone(fortPersonal);
    (forgedCaseName.data as { input: { caseName: string } }).input.caseName = '冒充他人';
    await assert.rejects(() => reprompt({ method: 'fortune', result: forgedCaseName, question: '篡改姓名' }));

    // 6. 阳宅工作台 personalCaseToResident + computeWorkbenchSnapshot 保留奥克兰时钟与时区
    const { personalCaseToResident } = await import('../../src/app/components/fengshui/fengshui-store');
    const { computeWorkbenchSnapshot } = await import('../../src/app/components/fengshui/fengshui-engine');
    const aucklandCase: PersonalCase = {
      id: 'test-auckland-fs',
      name: '奥克兰住户',
      gender: 'male',
      calendar: 'solar',
      year: 2025,
      month: 2,
      day: 4,
      birthHour: '01',
      birthMinute: '00',
      birthSecond: '00',
      birthPlace: '奥克兰',
      latitude: -36.8485,
      longitude: 174.7633,
      timeZoneId: 'Pacific/Auckland',
      updatedAt: 1,
    };
    const resident = personalCaseToResident(aucklandCase);
    assert.equal(resident.timeZoneId, 'Pacific/Auckland');
    assert.deepEqual(resident.clock, { hour: 1, minute: 0, second: 0 });
    const snap = computeWorkbenchSnapshot({
      id: 'house-1',
      name: '测试宅',
      location: '',
      floor: '',
      notes: '',
      orientationKind: 'mountain',
      sitMountain: '子',
      degree: 0,
      degreeReading: 'sit',
      measurementTarget: 'door',
      northReference: 'true',
      magneticDeclination: 0,
      uncertaintyDegrees: 2,
      constructionYear: 2020,
      mode: '下卦',
      hourDunMode: 'solstice',
      confirmJianXiang: false,
      flowGranularity: 'year',
      flowYear: 2026,
      flowDate: '2026-06-15',
      residents: [resident],
      primaryResidentId: resident.id,
      roomAssignments: {},
      floorPlan: {
        imageName: '',
        imageWidth: 0,
        imageHeight: 0,
        compassCenterX: 50,
        compassCenterY: 50,
        compassRadius: 38,
        compassRotation: 0,
        fineAngle: 0,
        showCompass: true,
        showBazhaiLayer: true,
        showXuankongLayer: true,
        showNineGrid: true,
        showMarkers: true,
        markers: [],
      },
      updatedAt: 1,
    });
    assert.equal(snap.residentAnalyses[0]?.mingGua, '震');
    assert.deepEqual(snap.residentAnalyses[0]?.candidateYears, [2024]);

    // 7. qimen-lifetime 纯日期字符串不得凭空补成 12:00:00
    assert.throws(
      () => normalizeAgentToolInput('qimen-lifetime', { question: '测终身局', birth: '1990-05-15', gender: 'male' }),
      /精确的出生时分秒/,
    );
  });

  const newYorkFold = { year: 2024, month: 11, day: 3, timeZoneId: 'America/New_York' };
  const shanghai = { latitude: 31.2304, longitude: 121.4737, timeZoneId: 'Asia/Shanghai' };
  const shanghaiDst = { year: 1986, month: 7, day: 15, hour: 0, minute: 30, timeZoneId: shanghai.timeZoneId };
  const midnight = { year: 2024, month: 3, day: 21, hour: 0, minute: 0, second: 0 };

  test('出生时间字符串的偏移为平面和嵌套钟表的 IANA 回拨消歧', async () => {
    for (const [timezone, utc] of [[-4, '05:30'], [-5, '06:30']] as const) {
      const birth = { ...newYorkFold, clock: `01:30:00${timezone === -4 ? '-04:00' : '-05:00'}` };
      const expected = `2024-11-03T${utc}:00.000Z`;
      const astro = await calculate('astrolabe', normalizeAgentToolInput('astrolabe', { birth }));
      const bazi = await calculate('bazi', normalizeAgentToolInput('bazi', { birth, gender: 'female' }));
      assert.equal(astro.data.basis.utcDateTime, expected);
      assert.equal(bazi.data.chart?.basis.utcTimestamp, Date.parse(expected));
    }
    for (const method of ['astrolabe', 'bazi'] as const) {
      const birth = { ...newYorkFold, clock: '01:30:00-05:00', timezone: -4 };
      assert.throws(() => normalizeAgentToolInput(method, { birth }), /clock 内的 UTC 偏移与显式 timezone 冲突/);
      assert.doesNotThrow(() => normalizeAgentToolInput(method, { birth: { ...birth, timezone: -5 } }));
    }
  });

  test('合盘历史保留双方的有效回拨偏移，重复保存同一瞬时仍查重', (t) => {
    const entries = new Map<string, string>();
    const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
      getItem: (key: string) => entries.get(key) ?? null,
      setItem: (key: string, value: string) => entries.set(key, value),
    } });
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, 'localStorage', previous);
      else Reflect.deleteProperty(globalThis, 'localStorage');
    });
    const first = { name: '甲', year: '2024', month: '11', day: '03', timeZoneId: newYorkFold.timeZoneId,
      birthTimeKind: 'exact' as const, birthHour: '01', birthMinute: '30', birthSecond: '00' };
    const second = { ...first, name: '乙' };
    const early = upsertCompatibilityRecord({ ...first, timezone: -4 }, { ...second, timezone: -4 });
    const lateFirst = upsertCompatibilityRecord({ ...first, timezone: -5 }, { ...second, timezone: -4 });
    const lateSecond = upsertCompatibilityRecord({ ...first, timezone: -4 }, { ...second, timezone: -5 });
    assert.equal(new Set([early.id, lateFirst.id, lateSecond.id]).size, 3);
    assert.equal(upsertCompatibilityRecord({ ...first, timezone: -5 }, { ...second, timezone: -4 }).id, lateFirst.id);
    assert.equal(loadCompatibilityRecords().length, 3);

    const unambiguous = { ...first, birthHour: '03' };
    const ordinary = upsertCompatibilityRecord(unambiguous, second);
    assert.equal(upsertCompatibilityRecord({ ...unambiguous, timezone: -5 }, second).id, ordinary.id);
  });

  test('上海历史夏令时午夜后按实际民用日期计算光照和正午', async () => {
    const { data } = await calculate('calendar', { calendar: { kind: 'solar-illumination', time: shanghaiDst,
      latitude: shanghai.latitude, longitude: shanghai.longitude } });
    const result = data.result;
    assert.equal(result.kind, 'solar-illumination');
    assert.equal(result.utcDateTime, '1986-07-14T15:30:00.000Z');
    assert.equal(result.localDateTime, '1986-07-15T00:30:00');
    assert.equal(result.timezone, 9);
    assert.equal(result.window.startUtcMs, Date.parse('1986-07-14T15:00:00Z'));
    assert.equal(result.window.endUtcMs, Date.parse('1986-07-15T15:00:00Z'));
    assert.equal(result.sunriseSunset.crossings.length, 2);
    assert.ok(result.sunriseSunset.crossings.every((event) => event.localDateTime.startsWith('1986-07-15T')));
    assert.equal(result.apparentSolarNoons.length, 1);
    assert.match(result.apparentSolarNoons[0].localDateTime, /^1986-07-15T/);
  });

  test('南北地理极点保留完整光照及阈值状态，视太阳正午为空', async () => {
    for (const [latitude, status] of [[90, '全天高于阈值'], [-90, '全天低于阈值']] as const) {
      const { data } = await calculate('calendar', { calendar: { kind: 'solar-illumination',
        time: { year: 2024, month: 6, day: 21, hour: 12, minute: 0, timezone: 0 }, latitude, longitude: 0 } });
      const result = data.result;
      assert.equal(result.kind, 'solar-illumination');
      assert.equal(result.sunriseSunset.status, status);
      assert.equal(result.daylight, latitude > 0);
      assert.ok(Number.isFinite(result.sun.geometricAltitudeDegrees));
      assert.deepEqual(result.apparentSolarNoons, []);
      assert.match(data.limitations.join('\n'), /地理极点.*不支持视太阳正午/);
    }
  });

  test('西洋即时盘的上海真太阳时按排盘偏移投影，保留原民用钟表', async () => {
    const { data } = await calculate('instant', { type: 'astrolabe', question: '核对时刻',
      at: '1986-07-14T15:30:00Z', timeStandard: 'true-solar', observer: { ...shanghai, longitude: 121 } });
    assert.equal(data.basis.utcDateTime, '1986-07-14T15:30:00.000Z');
    assert.equal(data.basis.localDateTime, '1986-07-15T00:30:00');
    assert.equal(data.basis.timezone, 9);
    assert.equal(data.astrolabe?.basis.timezone, 8);
    assert.equal(data.basis.trueSolarDateTime, '1986-07-14T23:28:11');
  });

  test('西洋与七政范围的近似整分钟固定偏移正确投影午夜首秒并可追问', async () => {
    const question = '核对午夜';
    const birth = { ...midnight, latitude: shanghai.latitude, longitude: shanghai.longitude, timezone: 7.99999999 };
    const input = { question, birth, range: { start: '2024-03-20T16:00:00Z', end: '2024-03-20T16:00:02Z' } };
    const astro = await calculate('astrolabe-range', input);
    const qizheng = await calculate('qizheng-range', input);
    for (const result of [astro, qizheng] as const) {
      const first = result.data.branches[0].first;
      assert.deepEqual(first.input.birth, { ...birth, timezone: 8 });
      assert.equal(first.basis.utcDateTime, '2024-03-20T16:00:00.000Z');
      assert.equal(first.basis.timezone, 8);
      assert.equal(result.data.branches.at(-1)?.last.basis.utcDateTime, '2024-03-20T16:00:01.000Z');
      const reply = await reprompt({ method: result.method, result, question: '继续核对午夜' });
      assert.match(reply.prompt.text, /继续核对午夜/);
    }
    assert.equal(qizheng.data.branches[0].first.basis.localDateTime, '2024-03-21T00:00:00');
  });

  test('七政收集器在上海夏令时民用午夜保留前后两个光照窗口', async () => {
    const input = { question: '核对民用日', birth: { ...shanghai, year: 1986, month: 7, day: 14,
      hour: 23, minute: 59, second: 59, timeStandard: 'true-solar' as const },
    range: { start: '1986-07-14T14:59:59Z', end: '1986-07-14T15:00:01Z', pageSize: 1 } };
    const pages = await collectQizhengRange(input, async (page) => (await calculate('qizheng-range', page)).data);
    const direct = await calculate('qizheng-range', { ...input, range: { ...input.range, pageSize: 2 } });
    const { branches } = pages.data;
    assert.deepEqual(branches, direct.data.branches);
    assert.deepEqual(branches.map(({ startIndex, endIndex }) => [startIndex, endIndex]), [[0, 1], [1, 2]]);
    assert.deepEqual(branches.map(({ first }) => first.basis.localDateTime.slice(0, 10)), ['1986-07-14', '1986-07-14']);
    assert.deepEqual(branches.map(({ first }) => first.illumination.window.startUtcMs),
      ['1986-07-13T15:00:00Z', '1986-07-14T15:00:00Z'].map(Date.parse));
    assert.deepEqual(branches.map(({ first }) => first.illumination.sunriseSunset.crossings[0].localDateTime.slice(0, 10)),
      ['1986-07-14', '1986-07-15']);
    assert.match((await reprompt({ method: 'qizheng-range', result: pages, question: '核对两天日出' })).prompt.text, /核对两天日出/);

    const [first, second] = branches;
    const fingerprint = JSON.parse(first.fingerprint);
    delete fingerprint.illumination.dayStartUtcMs;
    const archived = { ...pages, data: { ...pages.data, branches: [{
      ...first, fingerprint: JSON.stringify(fingerprint), endIndex: second.endIndex, last: second.last,
      metrics: mergeRangeMetrics(first.metrics, second.metrics),
    }] } };
    await assert.rejects(() => reprompt({ method: 'qizheng-range', result: archived, question: '恢复旧版范围' }), /不一致/);
  });

  test('六爻真太阳午夜以盘面和历法背景共同跨日的首个整秒切分', async () => {
    const almostMidnight = Date.parse('1969-12-31T14:40:50Z');
    const longitude = 140.56320313287088;
    const solar = trueSolarTime(new Date(almostMidnight), longitude);
    assert.equal(projectTrueSolarClock(almostMidnight, longitude, solar.equationOfTimeMinutes).clockTimestamp, -1000);
    const liuyao = { method: 'manual' as const, yaos: [7, 8, 7, 8, 7, 8], timeStandard: 'true-solar' as const,
      longitude, ziHourMode: '00:00' as const };
    const range = { start: '1969-12-31T14:40:48Z', end: '1969-12-31T14:40:53Z' };
    const { data } = await calculate('liuyao', { question: '核对换日', range, liuyao });
    assert.equal(data.kind, 'range');
    assert.deepEqual(data.branches.map(({ startTimestamp, endTimestamp }) => [startTimestamp, endTimestamp]),
      [[Date.parse(range.start), almostMidnight + 1000], [almostMidnight + 1000, Date.parse(range.end)]]);
    assert.deepEqual(data.branches.map(({ background }) => background.solar),
      [{ year: 1969, month: 12, day: 31 }, { year: 1970, month: 1, day: 1 }]);
    assert.notEqual(data.branches[0].data.ganzhi.day, data.branches[1].data.ganzhi.day);
    for (const timestamp of [almostMidnight, almostMidnight + 1000]) {
      const single = await calculate('liuyao', { question: '核对单盘', divinationTime: new Date(timestamp).toISOString(), liuyao });
      assert.ok('ganzhi' in single.data);
      assert.deepEqual(single.data.ganzhi, data.branches[timestamp === almostMidnight ? 0 : 1].data.ganzhi);
    }
  });

  test('远程西洋星盘小行星范围默认按 4 秒分页并可完整收集', async () => {
    const input = { question: '核对分页', birth: { ...midnight, ...shanghai }, options: { includeAsteroids: true },
      range: { start: '2024-03-20T16:00:00Z', end: '2024-03-20T16:00:09Z' } };
    const prepare = (value: unknown) => astrolabeRangeInput.parse(
      prepareRemoteCalculationInput('astrolabe-range', value, (source) => astrolabeRangeInput.parse(source)),
    );
    assert.equal(remoteAstrolabeRangePageSize(input), 4);
    assert.equal(remoteAstrolabeRangePageSize({ ...input, options: undefined }), 10);
    assert.equal(remoteAstrolabeRangePageSize({ birth: { timezone: 8 } }), 12);
    assert.equal(remoteAstrolabeRangePageSize({ flow: {} }), 2);
    assert.equal(remoteAstrolabeRangePageSize({ flow: { period: {} } }), 1);
    assert.equal(prepare({ ...input, options: undefined }).range.pageSize, undefined);
    assert.equal(prepare({ ...input, range: { ...input.range, pageSize: 2 } }).range.pageSize, 2);
    assert.throws(() => prepare({ ...input, range: { ...input.range, pageSize: 5 } }), /每页最多 4 秒/);
    const progress: number[] = [];
    const collected = await collectAstrolabeRange(input, (page) => {
      const prepared = prepare(page);
      assert.equal(prepared.range.pageSize, 4);
      return calculateAstrolabeRangeData(prepared);
    }, { onProgress: (completed) => progress.push(completed) });
    assert.deepEqual(progress, [4, 8, 9]);
    const local = await calculateAstrolabeRangeData(astrolabeRangeInput.parse(input));
    assert.deepEqual(collected.data.branches, local.branches);
  });
});

describe("chart determinism and bazi", () => {
  const currentTime = '2026-06-15T04:00:00Z';
  const followup = { question: '继续分析原盘', currentTime };
  const tampered = { code: 'REPROMPT_SNAPSHOT_TAMPERED', status: 400 };
  const wallis = { year: 1990, month: 6, day: 15, timeZoneId: 'Pacific/Wallis', longitude: -176.2, timeStandard: 'true-solar' } as const;
  const exact = { kind: 'exact', hour: 11, minute: 15, second: 0 } as const;
  const { kind: _exact, ...clockTime } = exact;
  const wallisUtc = Date.parse('1990-06-14T23:15:00Z');
  const sha256 = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');

  function replay(result: { method: string }, extra?: { prompt: Record<string, unknown> }) {
    return reprompt({ ...followup, method: result.method, result, ...extra });
  }

  function postPrompt(payload: unknown, env: Parameters<typeof worker.fetch>[1] = { ASSETS: { fetch: async () => new Response(null, { status: 404 }) } }) {
    return worker.fetch(new Request('https://worker.example/api/prompt', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload),
    }), env);
  }

  async function assertWorkerTampered(response: Response) {
    assert.equal(response.status, 400);
    assert.equal(domainErrorBodySchema.parse(await response.json()).code, tampered.code);
  }

  test('BaZi 戊癸化火格 identifies 壬 as a blocker and uses 印星', async () => {
    const { data } = await calculate('bazi', { ...followup, gender: 'male', birth: {
      year: 1990, month: 6, day: 7, timezone: 8, clock: { ...exact, hour: 12, minute: 0 },
    } });
    assert.ok(data.chart?.transformation);
    assert.equal(data.chart.transformation.pattern, '戊癸化火格');
    assert.deepEqual(data.chart.transformation.controlsFound, [{ position: 'month', type: '天干', value: '壬' }]);
    assert.equal(data.chart.transformation.status, '合绊（合而不化）');
    assert.equal(data.chart.usefulGod.useful, '印星');
  });

  test('astronomy uses the exact TT after neighboring samples, including after a sidereal search', () => {
    const time = Astronomy.MakeTime(new Date(wallisUtc));
    const sample = () => ({
      tilt: Astronomy.e_tilt(time), rotation: Astronomy.Rotation_EQJ_EQD(time), sidereal: Astronomy.SiderealTime(time),
      correction: trueSolarTime(time.date, wallis.longitude),
    });
    const expected = sample();
    assert.equal(expected.tilt.tt, time.tt);
    const observer = new Astronomy.Observer(-13.3, wallis.longitude, 0);
    for (const distance of [-75, 75]) {
      const neighbor = Astronomy.MakeTime(new Date(wallisUtc + distance));
      Astronomy.SearchHourAngle(Astronomy.Body.Sun, observer, 0, neighbor);
      assert.deepEqual(sample(), expected);
      Astronomy.SiderealTime(neighbor);
      Astronomy.Rotation_EQJ_ECT(neighbor);
      assert.deepEqual(sample(), expected);
    }
  });

  test('Wallis Minglu is exactly repeatable and both replay formats work in fresh processes', async () => {
    const input = {
      question: '请综合全量体系看本命特征', currentTime, referenceTime: currentTime, gender: 'male',
      birth: { ...wallis, clock: exact }, location: { latitude: -13.3, longitude: wallis.longitude },
      include: { all: true }, prompt: { detailMode: 'full' },
    };
    const result = await calculate('minglu', input);
    assert.equal(result.data.sections.length, 10);
    const token = await packRepromptToken(result);
    assert.match(token, /^mingyu:v2:d2:/);
    const request = { ...followup, prompt: { detailMode: 'full', topic: 'career' } };
    const expectedPrompt = await reprompt({ ...request, method: 'minglu', result });
    assert.match(expectedPrompt.prompt.text, /七政四余/);
    assert.deepEqual(await reprompt({ ...request, repromptToken: token }), expectedPrompt);

    const child = `
    const assert = require('node:assert/strict');
    const { createHash } = require('node:crypto');
    const { readFileSync } = require('node:fs');
    const { calculate } = require('./src/calculate.ts');
    const { packRepromptToken } = require('./src/core/compact.ts');
    const { reprompt } = require('./src/reprompt.ts');
    const { trueSolarTime } = require('./src/systems/astronomy/true-solar.ts');
    const fixture = JSON.parse(readFileSync(0, 'utf8'));
    const { input, result, token, request, orders, utc } = fixture;
    const birth = { ...input.birth, hour: 11, minute: 15, second: 0, latitude: input.location.latitude };
    delete birth.clock;
    const warm = {
      bazi: () => calculate('bazi', { ...request, prompt: undefined, birth: input.birth, gender: input.gender }),
      qizheng: () => calculate('qizheng', { ...request, prompt: undefined, birth }),
    };
    (async () => {
      const hashes = [];
      for (const order of orders) {
        for (const [method, offset] of order) {
          await warm[method]();
          trueSolarTime(new Date(utc + offset), birth.longitude);
        }
        const fresh = await calculate('minglu', input);
        hashes.push(createHash('sha256').update(JSON.stringify(fresh.data)).digest('hex'));
        assert.equal(await packRepromptToken(fresh), token);
        trueSolarTime(new Date(utc + order[0][1]), birth.longitude);
        const full = await reprompt({ ...request, method: 'minglu', result });
        trueSolarTime(new Date(utc + order[1][1]), birth.longitude);
        const compact = await reprompt({ ...request, repromptToken: token });
        assert.deepEqual(full, compact);
        assert.equal(createHash('sha256').update(JSON.stringify(full)).digest('hex'), fixture.promptHash);
      }
      console.log(JSON.stringify(hashes));
    })().catch((error) => { console.error(error); process.exitCode = 1; });
  `;
    const forward = [['bazi', -75], ['qizheng', 75]];
    const reverse = [...forward].reverse();
    const orders = [forward, reverse];
    const { status, stdout, stderr, error } = spawnSync(process.execPath, ['--import', 'tsx', '-e', child], {
      cwd: new URL('../..', import.meta.url), encoding: 'utf8', timeout: 30_000,
      input: JSON.stringify({ input, result, token, request, orders, utc: wallisUtc, promptHash: sha256(expectedPrompt) }),
    });
    assert.ifError(error);
    assert.equal(status, 0, stderr);
    assert.deepEqual(JSON.parse(stdout), [sha256(result.data), sha256(result.data)]);
  });

  test('local d2 decoding sanitizes invalid saved input and prompt fields', async () => {
    const birth = { ...wallis, clock: exact };
    for (const [method, input, extras] of [
      ['bazi-ziwei', { birth, gender: 'male', prompt: { candidateIndex: 'private_marker' } }, {}],
      ['bazi-ziwei', { birth: { ...birth, month: 'private_marker' }, gender: 'male' }, {}],
      ['minglu', { birth, gender: 'male', prompt: { detailMode: 'private_marker' } },
        { snapshotQuestion: '原问题', promptOptions: { detailMode: 'full' } }],
    ] as const) {
      const recipe = { version: '2.0.0', method, currentTime, rebuildVersion: 2, staticDataVersion, digest: 'a'.repeat(43), input, ...extras };
      const repromptToken = `mingyu:v2:d2:${deflateRawSync(JSON.stringify(recipe)).toString('base64url')}`;
      const safeError = (error: unknown) => {
        assert.ok(error instanceof DomainError);
        assert.equal(error.code, 'REPROMPT_TOKEN_INVALID');
        assert.equal(error.message, '追问令牌中的原盘资料无效，请重新排盘。');
        assert.equal(error.path, 'repromptToken');
        assert.equal(error.cause, undefined);
        assert.doesNotMatch(JSON.stringify(error), /private_marker|ZodError|invalid_type|Invalid input/);
        return true;
      };
      await assert.rejects(unpackRepromptToken(repromptToken), safeError);
      await assert.rejects(reprompt({ ...followup, repromptToken }), safeError);
    }
  });

  test('astrocartography rejects null and non-object body lines with HTTP 400', async () => {
    const result = await calculate('astrolabe', { ...followup,
      birth: { year: 1990, month: 6, day: 15, ...clockTime, timezone: 8, latitude: 31.2, longitude: 121.5 },
      options: { includeAsteroids: false },
      flow: { reference: { kind: 'instant', at: currentTime }, techniques: ['astrocartography'] },
    });
    const archive = result.data;
    assert.equal((await postPrompt({ ...followup, method: result.method, result: { ...result, data: archive } })).status, 200);
    for (const invalid of [null, 4, []]) {
      const data = structuredClone(archive);
      const acg = data.flow?.astrocartography;
      assert.ok(acg?.status === 'calculated' && acg.bodyLines.length);
      Reflect.set(acg.bodyLines, 0, invalid);
      await assertWorkerTampered(await postPrompt({ ...followup, method: result.method, result: { ...result, data } }));
    }
  });

  test('Qizheng range verifies both natal endpoints before fetching any annual ephemeris shard', async () => {
    const shardJson = await readFile(new URL('../../src/systems/qizheng/period-data/shard-2025-2049.json', import.meta.url), 'utf8');
    const shard: QizhengPeriodShard = JSON.parse(shardJson);
    const result = await calculate('qizheng-range', { ...followup,
      birth: { ...wallis, ...clockTime, latitude: -13.3 },
      range: { start: new Date(wallisUtc).toISOString(), end: new Date(wallisUtc + 2000).toISOString(), pageSize: 2 },
      flow: { kind: 'year', year: 2026 }, periodEvents: true, options: { nodeModel: 'mean' },
    }, { qizhengPeriodData: async () => shard });
    const requests: string[] = [];
    const submit = (saved: typeof result, scope: string) => postPrompt({ ...followup, method: saved.method, result: saved }, {
      MINGYU_ASSET_CACHE_SCOPE: `r7-qizheng-range-${scope}`,
      ASSETS: { fetch: async (request) => {
        const path = new URL(request.url).pathname;
        requests.push(path);
        return path.endsWith('/shard-2025-2049.json')
          ? new Response(shardJson, { headers: { 'content-type': 'application/json' } })
          : new Response(null, { status: 404 });
      } },
    });
    assert.ok(result.data.branches.at(-1)?.last.flowing?.period);
    for (const endpoint of ['first', 'last'] as const) {
      const bad = structuredClone(result);
      bad.data.branches.at(-1)![endpoint].stars[0].longitude += 1;
      await assertWorkerTampered(await submit(bad, endpoint));
      assert.deepEqual(requests, []);
    }
    const valid = await submit(result, 'valid');
    assert.equal(valid.status, 200, await valid.text());
    assert.equal(requests.length, 1);
    assert.match(requests[0], /\/qizheng-period-data\/[^/]+\/shard-2025-2049\.json$/);
  });
});

describe("traditional engine parity", () => {
  const question = '我的事业和未来大运如何？';
  const currentTime = '2025-01-10T13:00:00+08:00';
  const iso = (ts: number) => new Date(ts).toISOString();
  const manual = { method: 'manual', yaos: [6, 7, 8, 9, 7, 8] };

  test('六爻范围与单点使用同一真太阳时口径，交节按真实瞬时', async () => {
    const settings = { ...manual, timeStandard: 'true-solar', longitude: 90 };
    const start = '2024-02-09T16:30:00+08:00';
    const end = '2024-02-09T18:30:00+08:00';
    const single = await calculate('liuyao', { question, currentTime, divinationTime: start, liuyao: settings });
    assert.equal(single.data.ganzhi.hour, '己未');
    for (const timezoneOffsetMinutes of [480, 345, 330]) {
      const liuyao = { ...settings, timezoneOffsetMinutes };
      const range = await calculate('liuyao', { question, currentTime, range: { start, end }, liuyao });
      const branches = range.data.branches;
      assert.equal(branches[0].startTimestamp, Date.parse(start));
      assert.equal(branches.at(-1).endTimestamp, Date.parse(end));
      assert.equal(branches[0].data.ganzhi.hour, '己未');
      for (const branch of branches) {
        for (const timestamp of [branch.startTimestamp, branch.endTimestamp - 1000]) {
          const point = await calculate('liuyao', { question, currentTime, divinationTime: iso(timestamp), liuyao });
          assert.deepEqual(point.data.ganzhi, branch.data.ganzhi);
          assert.deepEqual(point.data.yaoArray, branch.data.yaoArray);
        }
      }
      assert.match((await reprompt({ method: 'liuyao', result: range, question })).prompt.text, /真太阳时/);
    }
    const boundary = Date.parse('2024-02-04T16:27:07+08:00');
    const cross = await calculate('liuyao', { question, currentTime, liuyao: settings, range: { start: iso(boundary - 1000), end: iso(boundary + 1000) } });
    assert.deepEqual(cross.data.branches.map((branch: any) => branch.data.ganzhi.month), ['乙丑', '丙寅']);
    assert.equal(cross.data.branches[1].startTimestamp, boundary);
  });

  test('奇门瞬时大运在交运秒切换，日期级阶段在出生地零点切换', async () => {
    const birth = { year: 1990, month: 6, day: 16, hour: 15, minute: 30, second: 0, timezone: 8 };
    const input = { question, birth, gender: 'male', stagePolicy: { model: 'decadalGanzhi' } };
    const first = Date.parse('1997-06-24T04:26:00+08:00');
    const before = await calculate('qimen-lifetime', { ...input, currentTime: iso(first - 1000) });
    const after = await calculate('qimen-lifetime', { ...input, currentTime: iso(first) });
    assert.equal(before.data.basis.decadalLuck.startDateTime, '1997-06-24T04:26:00+08:00');
    assert.match(before.prompt.text, /童限·起运前\(0-7·当前\)/);
    assert.match(after.prompt.text, /第1步·癸未\(7-17·当前\)/);

    const local = { ...input, birth: { ...birth, timezone: -4, timeZoneId: 'America/New_York' }, stagePolicy: { model: 'palaceWalk', yearsPerStage: 10 } };
    const beforeDate = await calculate('qimen-lifetime', { ...local, currentTime: '2000-06-16T03:59:59Z' });
    const afterDate = await calculate('qimen-lifetime', { ...local, currentTime: '2000-06-16T04:00:00Z' });
    assert.equal(beforeDate.data.stages[1].calendarStart, '2000-06-16');
    assert.match(beforeDate.prompt.text, /阶段：[^｜]+\(0-9·当前\)/);
    assert.match(afterDate.prompt.text, /阶段：[^｜]+\(0-9\)｜[^｜]+\(10-19·当前\)/);
  });

  test('奇门终身局以洛杉矶后天的年份起算，保留流日窗口及两种追问回放', async () => {
    const method = 'qimen-lifetime';
    const question = '后天运势';
    const result = await calculate(method, {
      question, currentTime: '2025-12-31T02:00:00Z', gender: 'male',
      birth: { year: 1990, month: 6, day: 16, hour: 15, minute: 30, second: 0, timeZoneId: 'America/Los_Angeles' },
    });
    const repromptToken = await packRepromptToken(result);
    assert.match(repromptToken, /^mingyu:v2:d1:/);
    for (const replay of [
      result,
      await reprompt({ method, result: JSON.parse(JSON.stringify(result)), question }),
      await reprompt({ repromptToken, question }),
    ]) {
      const annualLine = replay.prompt.text.split('\n').find((line) => line.startsWith('流年：'));
      assert.match(annualLine ?? '', /^流年：2026年立春前（乙巳）.+2026-01-01T08:00:00\.000Z 至 2026-01-02T08:00:00\.000Z.+｜2027丁未/u);
    }

    const reference = { year: 2025, month: 12, day: 30 };
    const scope = inferFortuneScope(question, undefined, reference);
    assert.deepEqual(scope.dates, [
      { year: 2025, month: 12, day: 31 }, { year: 2026, month: 1, day: 1 },
      { year: 2026, month: 1, day: 2 }, { year: 2026, month: 1, day: 3 },
    ]);
    assert.deepEqual(scope.anchorDate, { year: 2026, month: 1, day: 1 });
    assert.deepEqual(inferFortuneScope('大后天运势', undefined, reference).anchorDate, { year: 2026, month: 1, day: 2 });
    assert.deepEqual(inferFortuneScope('下周三运势', undefined, reference).anchorDate, { year: 2026, month: 1, day: 7 });
  });

  test('岁运推断区分带历法前缀的出生日期与推运日期', () => {
    const reference = { year: 2026, month: 6, day: 15 };
    for (const question of [
      '公历1990年5月15日出生今年运势',
      '阳历1992年3月8日今年运势',
      '农历2014年5月15日生人，今年运势',
      '生于阴历2014年5月15日，今年运势',
      '公历 2024-05-15T19:00:00-07:00 出生，今年运势',
      '出生日期：公历2014年5月15日，想看今年运势',
      '公历2014年5月15日上午9点出生，想看今年运势',
      '农历五月初五巳时出生，今年运势',
    ]) {
      const scope = inferFortuneScope(question, undefined, reference);
      assert.equal(scope.focus, 'short-term', question);
      assert.equal(scope.years[0], 2026, question);
      assert.deepEqual(scope.explicitYears, [], question);
      assert.deepEqual(scope.dates, [], question);
    }
    for (const year of [2012, 2014]) {
      assert.deepEqual(
        inferFortuneScope('看阳历' + year + '年5月15日运势', undefined, reference).anchorDate,
        { year, month: 5, day: 15 },
      );
    }
  });

  test('岁运推断按公历日期锚定明示、相对年份和无年份的农历目标', () => {
    const reference = { year: 2026, month: 6, day: 15 };
    for (const [question, year, month, day] of [
      ['看农历2026年5月15日运势', 2026, 6, 29],
      ['看阴历2026年5月15日运势', 2026, 6, 29],
      ['看农历5月15日运势', 2026, 6, 29],
      ['看农历五月初五运势', 2026, 6, 19],
      ['看农历正月十五运势', 2027, 2, 20],
      ['看明年农历五月十五运势', 2027, 6, 19],
      ['看农历2025年闰6月1日运势', 2025, 7, 25],
    ] as const) {
      const scope = inferFortuneScope(question, undefined, reference);
      assert.equal(scope.focus, 'explicit-dates', question);
      assert.deepEqual(scope.anchorDate, { year, month, day }, question);
    }
    for (const question of ['看农历2026年2月30日运势', '看阴历2026年闰5月15日运势']) {
      const scope = inferFortuneScope(question, undefined, reference);
      assert.deepEqual(scope.dates, [], question);
      assert.deepEqual(scope.explicitYears, [], question);
    }
  });

  const ziweiBirth = { year: 2024, month: 1, day: 1, clock: { kind: 'exact', hour: 12, minute: 0, second: 0 }, timezone: 8 };
  const ziweiInput = { question, currentTime, birth: ziweiBirth, gender: 'male', includeTimeline: true };

  test('紫微时间线从实际童限或大限区间取年', async () => {
    const child = await calculate('ziwei', { ...ziweiInput, referenceTime: currentTime });
    assert.equal(child.data.reference.layers.age.nominalAge, 2);
    assert.equal(child.data.reference.layers.decadal.name, '童限');
    assert.deepEqual(child.data.reference.decadalPeriod, { kind: 'childhood', range: [1, 5] });
    assert.deepEqual(child.data.reference.yearlyTimeline.map((year: any) => year.age), [1, 2, 3, 4, 5]);
    assert.match(child.prompt.text, /当前童限流年时间线/);
    assert.match(child.prompt.text, /2024年（虚岁2岁，当前）甲辰/);
    const adult = await calculate('ziwei', { ...ziweiInput, referenceTime: '2151-03-01T13:00:00+08:00' });
    const { decadalPeriod, yearlyTimeline } = adult.data.reference;
    assert.equal(decadalPeriod.kind, 'decadal');
    assert.equal(yearlyTimeline[0].age, decadalPeriod.range[0]);
    assert.equal(yearlyTimeline.at(-1).age, decadalPeriod.range[1]);
    assert.equal(yearlyTimeline.length, 10);
    assert.ok(yearlyTimeline[0].age > 120);
  });

  test('紫微交节流月与农历闰月分别标注', async () => {
    const exact = await calculate('ziwei', { ...ziweiInput, rules: { horoscopeDivide: 'exact' }, referenceTime: '2024-02-05T12:00:00+08:00' });
    assert.equal(exact.data.reference.monthLabel, '节气寅月');
    assert.equal(exact.data.reference.monthlyTimeline[0].solarTermMonth, 1);
    assert.match(exact.prompt.text, /节气寅月（丙寅）/);
    assert.doesNotMatch(exact.prompt.text, /农历1月（丙寅）/);
    for (const [leapMonthMode, expected] of [['same', ['乙卯']], ['next', ['丙辰']], ['split-15', ['乙卯', '丙辰']]] as const) {
      const normal = await calculate('ziwei', { ...ziweiInput, birth: { ...ziweiBirth, year: 2000 },
        rules: { horoscopeDivide: 'normal', leapMonthMode }, referenceTime: '2023-04-09T12:00:00+08:00' });
      const leap = normal.data.reference.monthlyTimeline.filter((item: any) => item.isLeapMonth);
      assert.deepEqual(leap.map((item: any) => item.heavenlyStem + item.earthlyBranch), [...expected]);
      assert.match(normal.prompt.text, /农历闰2月/);
      if (leapMonthMode === 'split-15') {
        assert.deepEqual(leap.map((item: any) => item.monthLabel), ['农历闰2月（初一至十五）', '农历闰2月（十六至月末）']);
        assert.equal(normal.data.reference.monthLabel, leap[1].monthLabel);
        assert.equal(normal.data.reference.layers.monthly.index, leap[1].index);
      }
    }
  });

  test('八字流日及流时用半开区间表达立春和晚子时', () => {
    const jie = Date.parse('2024-02-04T16:27:07+08:00');
    const before = getFlowMonthDays(2023, 11).at(-1)!;
    const after = getFlowMonthDays(2024, 0)[0];
    assert.equal(before.key, '2024-02-04');
    assert.equal(after.key, before.key);
    assert.equal(before.monthOverlap.endTimestamp, jie);
    assert.equal(after.monthOverlap.startTimestamp, jie);
    assert.deepEqual(after.segments.map(({ dayGanZhi, monthGanZhi }) => [dayGanZhi, monthGanZhi]), [
      ['戊戌', '乙丑'], ['戊戌', '丙寅'], ['己亥', '丙寅'],
    ]);
    const hours = getFlowDayHours(after);
    assert.deepEqual(hours[8].segments?.map((item) => item.monthGanZhi), ['乙丑', '丙寅']);
    assert.equal(hours[8].segments?.[0].endTimestamp, jie);
    assert.equal(hours[0].ganZhi, '壬子');
    assert.deepEqual([hours[12].range, hours[12].dayGanZhi, hours[12].ganZhi], ['23-24', '己亥', '甲子']);
    for (const hour of hours) for (const segment of hour.segments ?? []) {
      for (const ts of [segment.startTimestamp, segment.endTimestamp - 1000]) {
        const actual = getDivinationTime(new Date(ts)).ganzhi;
        assert.deepEqual([hour.ganZhi, segment.dayGanZhi, segment.monthGanZhi], [actual.hour, actual.day, actual.month]);
      }
    }
  });

  test('小六壬农历与日柱同换日，晚子时干及追问设置可核验', async () => {
    const base = { question, currentTime, divinationTime: '2024-02-09T23:15:00+08:00' };
    const midnight = await calculate('xiaoliuren', { ...base, xiaoliuren: { ziHourMode: '00:00' } });
    const lateZi = await calculate('xiaoliuren', { ...base, xiaoliuren: { ziHourMode: '23:00' } });
    const newDay = await calculate('xiaoliuren', { ...base, divinationTime: '2024-02-10T00:00:00+08:00' });
    assert.deepEqual([midnight.data.lunarMonth, midnight.data.lunarDay, midnight.data.ganzhi.day, midnight.data.ganzhi.hour], [12, 30, '癸卯', '甲子']);
    for (const result of [lateZi, newDay]) assert.deepEqual([result.data.lunarMonth, result.data.lunarDay, result.data.ganzhi.day, result.data.ganzhi.hour], [1, 1, '甲辰', '甲子']);
    const corrected = await calculate('xiaoliuren', { ...base, divinationTime: '2024-02-10T00:05:00+08:00',
      xiaoliuren: { timeStandard: 'true-solar', longitude: 120, ziHourMode: '00:00' } });
    assert.deepEqual([corrected.data.lunarDay, corrected.data.ganzhi.day, corrected.data.ganzhi.hour], [30, '癸卯', '甲子']);
    assert.match((await reprompt({ method: 'xiaoliuren', result: midnight, question })).prompt.text, /晚子时.*甲子/);
    for (const settings of [{ leapMonthMode: 'typo' }, { ziHourMode: '' }, { numbers: [0, 1, 2] }]) {
      const invalid = { ...midnight, data: { ...midnight.data, ...settings } };
      await assert.rejects(reprompt({ method: 'xiaoliuren', result: invalid, question }));
    }
  });

  test('静态调候拒绝空表、坏字段和重复规则，失败后重试可缓存有效数据', async (t) => {
    const good = await ensureClimateRulesLoaded();
    assert.equal(good.length, 368);
    for (const invalid of [[], [{}], [{ ...good[0], months: '子' }], [{ ...good[0], policy: { mode: 'conditional' } }], [good[0], good[0]]]) {
      await assert.rejects(parseStaticDataset(Response.json(invalid), 'bazi-climate-rules'), /格式无效/);
      await assert.rejects(ensureClimateRulesLoaded(async () => invalid), /格式无效/);
    }
    let attempts = 0;
    t.mock.method(globalThis, 'fetch', async () => Response.json(++attempts <= 2 ? [] : [good[0]]));
    await assert.rejects(browserStaticDataset('bazi-climate-rules'), /格式无效/);
    const loaded = await browserStaticDataset('bazi-climate-rules');
    assert.equal(await browserStaticDataset('bazi-climate-rules'), loaded);
    assert.equal(attempts, 3);
    for (const name of ['yilin', 'zhuge-signs', 'ssgw-data', 'bazi-climate-rules', 'bazi-climate-details', 'zhouyi-texts', 'zhouyi-wings'] as const satisfies readonly StaticDatasetName[]) {
      const dataset = await localStaticDataset(name);
      assert.deepEqual(await parseStaticDataset(Response.json(dataset), name), dataset);
      await assert.rejects(parseStaticDataset(Response.json(Array.isArray(dataset) ? [] : {}), name), /格式无效/);
    }
  });

  test('五运按年干报告客运太少与直替法的实际分歧步序', async () => {
    for (const [year, divergent] of [[2024, [4, 5]], [2025, [3, 4, 5]], [2026, [2, 3, 4, 5]], [2027, []], [2028, [5]],
      [2029, [4, 5]], [2030, [3, 4, 5]], [2031, [2, 3, 4, 5]], [2032, []], [2033, [5]]] as const) {
      const chart = calculateWuyunLiuqi({ year });
      assert.deepEqual(chart.guestMovementDivergentSteps, [...divergent]);
      assert.equal(chart.movementSteps[0].guestMovement.toneStrength, chart.annualMovement.toneStrength);
    }
    const result = await calculate('wuyun-liuqi', { question: `重角羽对照：${question}`, currentTime, wuyun: { year: 2025 } });
    assert.match(result.prompt.text, /第3、4、5运太少不同/);
  });

  function solarTermTimestamp(year: number, index: number) {
    const term = SolarTerm.fromIndex(year, index).getJulianDay().getSolarTime();
    return Date.UTC(term.getYear(), term.getMonth() - 1, term.getDay(), term.getHour() - 8, term.getMinute(), term.getSecond());
  }

  test('太乙时计在实际二至起直门，其后每三十时辰轮转', async () => {
    for (const [year, index, gates] of [
      [2025, 0, ['开门', '生门', '惊门', '休门']],
      [2024, 12, ['杜门', '死门', '伤门', '景门']],
    ] as const) {
      const start = solarTermTimestamp(year, index);
      const point = (timestamp: number, settings = {}) => calculate('taiyi', { question, currentTime, taiyi: { scope: 'hour', date: iso(timestamp), ...settings } });
      const before = await point(start - 1000);
      const origin = await point(start);
      assert.notEqual(before.data.chart.yinYang, origin.data.chart.yinYang);
      assert.equal(origin.data.chart.hourDirectGate.startTimestamp, start);
      assert.equal(origin.data.chart.hourDirectGate.accumulatedHours, 1);
      assert.equal(origin.data.chart.hourDirectGate.gate, gates[0]);
      assert.match(origin.prompt.text, new RegExp(`${gates[0]}直使`));
      const firstClock = Math.floor((start + 3_600_000) / 7_200_000) * 7_200_000 - 3_600_000;
      for (let i = 1; i <= 4; i++) {
        const cut = firstClock + i * 30 * 7_200_000;
        const prior = await point(cut - 1000);
        const next = await point(cut);
        assert.equal(prior.data.chart.hourDirectGate.gate, gates[i - 1]);
        assert.equal(prior.data.chart.hourDirectGate.hourInGate, 30);
        assert.equal(next.data.chart.hourDirectGate.gate, gates[i % 4]);
        assert.equal(next.data.chart.hourDirectGate.hourInGate, 1);
      }
      const corrected = await point(start, { timeStandard: 'true-solar', longitude: 30 });
      assert.equal(corrected.data.chart.hourDirectGate.startTimestamp, start);
      assert.equal(corrected.data.chart.hourDirectGate.accumulatedHours, 1);
      assert.notEqual(trueSolarTime(new Date(start), 30).effectiveTimestamp, start);
    }
    const earliest = await calculate('taiyi', { question, currentTime, taiyi: { scope: 'hour', date: '0001-02-04T04:00:00Z' } });
    assert.equal(earliest.data.chart.hourDirectGate.solstice, '冬至');
    assert.ok(earliest.data.chart.hourDirectGate.accumulatedHours > 0);
    const other = await calculate('taiyi', { question, currentTime, taiyi: { scope: 'day', date: currentTime } });
    assert.equal(other.data.chart.hourDirectGate, undefined);
  });

  test('六爻逐伏神给出可用、待时与难出裁决，并复算追问证据', async () => {
    for (const [yaos, verdict, pending] of [
      [[7, 7, 7, 8, 8, 7], '有用', undefined],
      [[7, 8, 8, 8, 8, 8], '待时出用', '待伏神出空、填实或冲实'],
      [[8, 8, 7, 8, 8, 8], '难出或无用', '待伏神得日月或有效动爻生扶'],
    ] as const) {
      const result = await calculate('liuyao', { question, currentTime, divinationTime: '2024-02-01T12:00:00+08:00', liuyao: { method: 'manual', yaos } });
      const rulings = result.data.evidenceAnalysis.hiddenSpiritVerdicts;
      assert.equal(rulings.length, result.data.hiddenSpirits.length);
      const ruling = rulings.find((item: any) => item.position === 2);
      assert.equal(ruling.verdict, verdict);
      assert.ok(ruling.conditions.length);
      assert.ok(ruling.counters.length);
      if (pending) assert.ok(ruling.pending.includes(pending));
      else assert.deepEqual(ruling.pending, []);
      assert.match(result.prompt.text, /伏神出用裁决/);
      result.data.evidenceAnalysis.hiddenSpiritVerdicts = [];
      assert.match((await reprompt({ method: 'liuyao', result, question })).prompt.text, /伏神出用裁决/);
    }
    const classic = await calculate('liuyao', { question: '占妻财', currentTime, divinationTime: '2024-02-05T12:00:00+08:00',
      liuyao: { method: 'manual', yaos: [8, 7, 7, 7, 7, 7] } });
    const wifeWealth = classic.data.evidenceAnalysis.hiddenSpiritVerdicts[0];
    assert.equal(classic.data.originalName, '天风姤');
    assert.deepEqual([wifeWealth.sixRelative, wifeWealth.branch, wifeWealth.verdict], ['妻财', '寅', '有用']);
    assert.ok(wifeWealth.conditions.includes('伏神于飞神得长生'));
    const clean = await calculate('liuyao', { question, currentTime, liuyao: { method: 'manual', yaos: [7, 7, 7, 7, 7, 7] } });
    assert.deepEqual(clean.data.evidenceAnalysis.hiddenSpiritVerdicts, []);
  });

  test('金口诀四大空亡六旬表逐位复核，并独立标明发用及日旬空', async () => {
    for (const [offset, head, element] of [[4, '甲午', '水'], [10, '甲辰', null], [20, '甲寅', '金'],
      [30, '甲子', '水'], [40, '甲戌', null], [50, '甲申', '金']] as const) {
      const result = await calculate('jinkoujue', { question, currentTime, divinationTime: iso(Date.UTC(2024, 1, offset, 4)), jinkoujue: { method: 'branch', branch: element === '金' ? '申' : '子' } });
      const evidence = result.data.evidenceAnalysis.fourGreatVoid;
      assert.deepEqual([evidence.xunHead, evidence.voidElement, evidence.positions.length], [head, element, 4]);
      assert.equal(evidence.positions.filter((pos: any) => pos.isUsePosition).length, 1);
      for (const pos of evidence.positions) assert.equal(pos.isVoid, pos.element === element);
      assert.equal(evidence.usePositionIsVoid, offset === 4 || offset === 50);
      if (element === '金') assert.deepEqual(evidence.positions.filter((pos: any) => pos.isVoid).map((pos: any) => pos.name), ['贵神', '地分']);
      assert.match(result.prompt.text, /【四大空亡】/);
      assert.match(result.prompt.text, /日旬空/);
      if (offset === 4) {
        assert.deepEqual(evidence.positions.filter((pos: any) => pos.isVoid).map((pos: any) => pos.name), ['人元', '贵神', '地分']);
        assert.match((await reprompt({ method: 'jinkoujue', result, question })).prompt.text, /发用位落四大空亡/);
      }
    }
  });


  function evaluateUsefulGod(
    names: { year: string; month: string; day: string; hour: string },
    commanderStem: string,
    currentJieqi: string,
  ) {
    const pillars = buildPillarFacts(names);
    const nat = buildNatalPatterns(pillars, commanderStem, 'standard');
    const ev = buildPatternEvidence(pillars, nat.patternOverview, commanderStem, nat.strength.status);
    const dir = buildNatalDirections(pillars, nat, commanderStem, currentJieqi, climateRules);
    const ug = determineUsefulGod({ pillars, ...nat, ...dir, patternEvidence: ev, monthCommander: { stem: commanderStem } });
    return { pillars, ...nat, ...dir, usefulGod: ug };
  }

  test('八字主忌神按五行实际力量裁定，不被首项余气短路锁死', () => {
    const case1 = evaluateUsefulGod({ year: '庚申', month: '庚申', day: '甲戌', hour: '乙亥' }, '庚', '处暑');
    assert.equal(case1.usefulGod.primaryUnfavorableWuxing, '金');

    const case2 = evaluateUsefulGod({ year: '壬申', month: '壬子', day: '丙寅', hour: '甲午' }, '癸', '冬至');
    assert.equal(case2.usefulGod.primaryUnfavorableWuxing, '水');
  });

  test('八字印重无根（水旺木漂）不误判偏强且不将日主比劫列为忌神', () => {
    const res = evaluateUsefulGod({ year: '庚子', month: '戊子', day: '乙酉', hour: '癸未' }, '癸', '冬至');
    assert.equal(res.strength.status, '偏弱');
    assert.ok(!res.usefulGod.unfavorableWuxing.includes('木'));
    assert.ok(res.usefulGod.favorableWuxing.includes('木'));
  });

  test('八字未月燥土遇火局脆金（仅存申中微水余气）正确移火入忌并先取水润泽', () => {
    const res = evaluateUsefulGod({ year: '丙午', month: '乙未', day: '庚申', hour: '丙戌' }, '己', '大暑');
    assert.equal(res.strength.status, '偏弱');
    assert.equal(res.usefulGod.favorableWuxing[0], '水');
    assert.ok(!res.usefulGod.favorableWuxing.includes('火'));
    assert.ok(res.usefulGod.unfavorableWuxing.includes('火'));
    assert.ok(!res.usefulGod.unfavorableWuxing.includes('水'));
  });

  test('八字年时隔两柱遥冲且旺相不弱时保留可用强根', () => {
    const pillars = buildPillarFacts({ year: '甲寅', month: '丙子', day: '甲午', hour: '壬申' });
    const strength = buildDayMasterStrength(pillars, '癸');
    const yinRoot = strength.roots.find((r) => r.position === 'year' && r.branch === '寅');
    assert.ok(yinRoot);
    assert.equal(yinRoot.actionable, true);
    assert.equal(yinRoot.clashStatus, '年时遥冲减力有限（根气犹存）');
    assert.equal(strength.strongRoot, true);
  });

  test('八字调候规则全覆盖 120 组日干×月令（含丙日亥月）并传导条件喜忌到岁运与择吉', () => {
    const stems = [...'甲乙丙丁戊己庚辛壬癸'];
    const months = [...'寅卯辰巳午未申酉戌亥子丑'];
    const covered = new Set<string>();
    for (const rule of climateRules) {
      for (const m of rule.months ?? []) {
        for (const s of rule.dayStems ?? []) covered.add(`${s}:${m}`);
      }
    }
    for (const s of stems) {
      for (const m of months) {
        assert.ok(covered.has(`${s}:${m}`), `缺少调候规则覆盖: ${s}:${m}`);
      }
    }

    // 庚金午月全无壬癸触及新增条件调候（壬水润燥淘洗）
    const res = evaluateUsefulGod({ year: '丙午', month: '甲午', day: '庚戌', hour: '丙戌' }, '丁', '芒种');
    assert.ok(res.climateDecision.applied.includes('geng-summer-no-water-wash'));

    // 乙木子月无丙触及条件调候，下游动态引动矩阵与择吉匹配均识别条件喜用与条件忌
    const winterYi = evaluateUsefulGod({ year: '庚子', month: '戊子', day: '乙酉', hour: '癸未' }, '癸', '冬至');
    assert.ok(winterYi.usefulGod.conditionalFavorableStems?.includes('丙'));
    assert.ok(winterYi.usefulGod.conditionalFavorableWuxing?.includes('火'));

    const bingWu = buildPillarFact('丙午', '乙');
    const dingWei = buildPillarFact('丁未', '乙');
    const trig = buildBaziDynamicTriggers(winterYi.pillars, { dayun: bingWu, year: dingWei }, winterYi.usefulGod);
    assert.equal(trig.concurrence, null);
    const evidence = buildFortuneEvidence(winterYi.pillars, [
      { id: 'dayun', pillar: bingWu },
      { id: 'year', pillar: dingWei },
    ]);
    const matrix = formatBaziLayerMatrix(
      winterYi.pillars,
      [{ id: 'dayun', pillar: bingWu }, { id: 'year', pillar: dingWei }],
      evidence,
      winterYi.usefulGod,
    );
    assert.match(matrix, /干丙伤官\(条件喜用\)\/支午食神\(调候喜用\)/);
    assert.match(matrix, /干丁食神\(条件忌\)/);

    const almanacMatch = evaluateBaziElementMatch('丙寅', [
      {
        name: '冬乙',
        relationsByBranch: [],
        baziUsefulGod: {
          favorable: ['木'],
          conditionalFavorable: ['火'],
          primaryUnfavorable: ['土'],
          unfavorable: ['土', '金'],
        },
      } as never,
    ]);
    assert.ok(almanacMatch?.summary.includes('干丙(火)调候喜用'));
  });

  test('八字假从扩展：唯一微弱印比根遭相邻月支直冲破根时准确标出假从候选', () => {
    // 己亥 己巳 乙酉 丙戌：年支亥为唯一印比根，遭月支巳直冲破根
    const pillars = buildPillarFacts({ year: '己亥', month: '己巳', day: '乙酉', hour: '丙戌' });
    const strength = buildDayMasterStrength(pillars, '丙');
    const ext = buildExtremePattern(pillars, strength, '丙', null, null);
    assert.ok(ext);
    assert.equal(ext.status, '假从候选（独根受邻支冲破）');
    assert.match(ext.fakeFollowHint ?? '', /年柱亥.*遭月柱巳直接六冲受破/);
  });

  test('六爻修复：丑土化辰土化进神不误判化墓/入墓、辰土发动不误标动墓及晚子时五鼠遁一致', () => {
    // 兑为泽(兑宫): 六爻全兑, 3爻为阴(6)老阴变阳 -> 泽天夬(下卦乾, 3爻为甲辰土), 丑土化辰土
    const date = new Date('2026-02-15T04:00:00Z');
    const duiToGuai = castLiuyao(date.getTime(), { method: 'manual', yaos: [7, 7, 6, 8, 7, 8] });
    const chart = generateLiuyaoChart(date, duiToGuai);
    const yao3 = chart.yaosDetail[2]!;
    assert.equal(yao3.najiaDizhi, '丑');
    assert.equal(yao3.changedYao?.dizhi, '辰');
    assert.equal(yao3.changeDirection, '化进神');
    assert.equal(yao3.isHuaMu, false);
    assert.equal(yao3.isRuMu, false);

    // 地天泰(下乾初子二寅三辰, 上坤四丑五亥六酉): 3爻老阳(9)辰土发动, 4爻丑土静爻
    const taiCast = castLiuyao(date.getTime(), { method: 'manual', yaos: [7, 7, 9, 8, 8, 8] });
    const taiChart = generateLiuyaoChart(date, taiCast);
    assert.equal(taiChart.yaosDetail[2]!.najiaDizhi, '辰');
    assert.equal(taiChart.yaosDetail[3]!.najiaDizhi, '丑');
    assert.equal(taiChart.yaosDetail[3]!.isDongMu, false);

    // 00:00 晚子时日柱与时柱符合五鼠遁
    const lateZi = generateLiuyaoChart(new Date('2026-02-15T15:30:00Z'), castLiuyao(0, { method: 'manual', yaos: [8, 8, 8, 8, 8, 8] }), 480, '00:00');
    // 2026-02-15 23:30+08:00 00:00模式退回 2026-02-15 庚申日 -> 五鼠遁乙庚日起丙子时，非次日辛酉的戊子时
    assert.equal(lateZi.ganzhi.day, '庚申');
    assert.equal(lateZi.ganzhi.hour, '丙子');
  });

  test('七政二十八宿距星计入恒星周年光行差并保持 360° 连续覆盖', () => {
    const vernal = mansionBoundaries(new Date('2024-03-20T03:06:00Z'));
    const autumnal = mansionBoundaries(new Date('2024-09-22T12:43:00Z'));
    assert.equal(vernal.length, 28);
    assert.ok(Math.abs(vernal.reduce((sum, item) => sum + item.widthDegrees, 0) - 360) < 1e-7);
    // 角宿(黄经约204°)在春分(Δλ≈+18.7")到秋分(Δλ≈-18.7")期间，反向周年光行差(-37")压过半年岁差(+25")，经度净变化为负；而壁宿(黄经约9°)呈正向叠加(+60"以上)
    const jiaoVernal = vernal.find((m) => m.mansion === '角')!;
    const jiaoAutumn = autumnal.find((m) => m.mansion === '角')!;
    const jiaoDiffArcsec = (jiaoAutumn.longitude - jiaoVernal.longitude) * 3600;
    assert.ok(jiaoDiffArcsec < -5 && jiaoDiffArcsec > -20, `角宿半年经度变化应体现反向周年光行差，实际 ${jiaoDiffArcsec.toFixed(2)}″`);
    const biVernal = vernal.find((m) => m.mansion === '壁')!;
    const biAutumn = autumnal.find((m) => m.mansion === '壁')!;
    const biDiffArcsec = (biAutumn.longitude - biVernal.longitude) * 3600;
    assert.ok(biDiffArcsec > 50 && biDiffArcsec < 85, `壁宿半年经度变化应体现正向周年光行差，实际 ${biDiffArcsec.toFixed(2)}″`);
    assert.equal(locateMansion(jiaoVernal.longitude, vernal).xiu, '角');
  });

  test('天文月相文案、西洋占星次限回归年口径与印占 Shadbala 真黄赤交角校验', async () => {
    const [moonPhase, astrolabe, vedic] = await Promise.all([
      calculate('calendar', { calendar: { kind: 'moon-phase', at: '2026-06-15T12:00:00Z' } }),
      calculate('astrolabe', {
        birth: { year: 1990, month: 5, day: 15, hour: 14, minute: 30, latitude: 39.9, longitude: 116.4, timezone: 8 },
        question: '次限年份长度校验',
        flow: { reference: { kind: 'day', year: 2025, month: 5, day: 15 }, techniques: ['secondary'] },
      }),
      calculate('vedic', {
        birth: { year: 1990, month: 5, day: 15, hour: 14, minute: 30, latitude: 39.9, longitude: 116.4, timezone: 8 },
        question: 'Shadbala 校验',
      }),
    ]);
    assert.ok(moonPhase.data.limitations.some((l: string) => l.includes('Astronomy Engine')));
    assert.equal(astrolabe.data.flow?.secondary?.status, 'calculated');
    if (astrolabe.data.flow?.secondary?.status === 'calculated') {
      assert.equal(astrolabe.data.flow.secondary.yearLengthDays, 365.24219);
    }
    assert.ok(Number.isFinite(vedic.data.shadbala.ranking[0]?.totalVirupas));
  });
});
