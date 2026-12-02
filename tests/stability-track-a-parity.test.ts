import assert from 'node:assert/strict';
import test from 'node:test';
import { calculate, reprompt } from '../src/core';
import { toCompactResult } from '../src/compact';
import { normalizeAgentToolInput } from '../src/tool-input-normalizer';
import { buildPersonalChartPayload } from '../src/v2-ui/chart-payloads';
import { toV2BirthPayload, validatePersonalCase } from '../src/v2-ui/case-birth';
import { applyGlobalRulesToPayload, DEFAULT_GLOBAL_RULES } from '../src/web-settings';
import type { PersonalCase } from '../src/v2-ui/cases-store';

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

test('Track A-5 (Phase 3 回归): 奇门终身局/八字范围上海DST、归档DST与隐式流日兼容、运势防伪、阳宅工作台与缺时字符串', async () => {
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

  // 3. 归档 Asia/Shanghai DST（未投影 UTC+9）及旧版紫微 DST 提示词可追问
  const { resolveBirthClock } = await import('../src/systems/birth-time');
  const legacyClock = resolveBirthClock(
    { year: 1990, month: 5, day: 15, hour: 15, minute: 30, second: 0, timeZoneId: 'Asia/Shanghai' },
    { legacyAsiaShanghaiDst: true },
  );
  assert.equal(legacyClock.timezone, 9);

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

  const simulatedArchived = structuredClone(modernMismatch) as {
    currentTime: string;
    data: { chart: { natalFacts: { relations: Array<{ kind?: unknown }> } }; dailyRange: { endDate: string; anchorDate?: unknown } };
  };
  for (const rel of simulatedArchived.data.chart.natalFacts.relations) delete rel.kind;
  delete simulatedArchived.data.dailyRange.anchorDate;
  const resumedArchived = await reprompt({ method: 'bazi', result: simulatedArchived, question: '复问归档周运' });
  assert.match(resumedArchived.prompt.text, /6\/15/);

  const forgedWeek = structuredClone(simulatedArchived);
  (forgedWeek.data as { dailyRange: { endDate: string } }).dailyRange.endDate = '2026-06-30';
  await assert.rejects(() => reprompt({ method: 'bazi', result: forgedWeek, question: '篡改结束日' }));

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
  const { personalCaseToResident } = await import('../src/app/components/fengshui/fengshui-store');
  const { computeWorkbenchSnapshot } = await import('../src/app/components/fengshui/fengshui-engine');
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
