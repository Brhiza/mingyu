import assert from 'node:assert/strict';
import test from 'node:test';
import { calculate } from '../../src/calculate';
import { applyPromptGuidance } from '../../src/prompt/prompt-guidance';
import { classifyLiuyaoVoidStatus } from '../../src/systems/liuyao/line-strength';
import { evaluateLiuyaoSchoolAlgorithms } from '../../src/systems/school-algorithms/liuyao';
import { evaluateQimenSchoolAlgorithms } from '../../src/systems/school-algorithms/qimen';
import { evaluateZiweiSchoolAlgorithms } from '../../src/systems/school-algorithms/ziwei';
import { buildMethodSituationDigest } from '../../src/systems/situation-digest/dispatch';
import { generateQimen } from '../../src/systems/qimen/chart';

test('Pass4 #1: locateBaziFortune 在晚子时遵守 split-zi 与 nightZiStemMode（单盘与合盘）', async () => {
  // 2026-06-15 23:30:00+08:00 = 2026-06-15T15:30:00Z；当日 12:00 为庚申日，次日为辛酉日
  const nightZiRef = '2026-06-15T15:30:00Z';
  const noonRef = '2026-06-15T04:00:00Z';
  const baseInput = {
    birth: {
      calendar: 'solar' as const,
      year: 1990,
      month: 5,
      day: 15,
      clock: { kind: 'exact' as const, hour: 10, minute: 30, second: 0 },
      timeZoneId: 'Asia/Shanghai',
    },
    gender: 'male' as const,
    question: '查看晚子时流日流时。',
  };

  const noonRes = await calculate('bazi', { ...baseInput, referenceTime: noonRef });
  const defaultNight = await calculate('bazi', { ...baseInput, referenceTime: nightZiRef });
  const splitNextDay = await calculate('bazi', {
    ...baseInput,
    referenceTime: nightZiRef,
    rules: { ziHourMode: 'split-zi', nightZiStemMode: 'next-day' },
  });
  const splitCurrentDay = await calculate('bazi', {
    ...baseInput,
    referenceTime: nightZiRef,
    rules: { ziHourMode: 'split-zi', nightZiStemMode: 'current-day' },
  });

  const noonDay = (noonRes.data as { located: { day: { ganZhi: string } } }).located.day.ganZhi;
  const defLoc = (defaultNight.data as { located: { day: { ganZhi: string }; hour: { ganZhi: string }; limitation: string } }).located;
  const nextLoc = (splitNextDay.data as { located: { day: { ganZhi: string }; hour: { ganZhi: string }; limitation: string } }).located;
  const curLoc = (splitCurrentDay.data as { located: { day: { ganZhi: string }; hour: { ganZhi: string }; limitation: string } }).located;

  // 默认 23:00 换日：流日进次日（辛酉），流时依次日干（戊子）
  assert.equal(noonDay, '庚申');
  assert.equal(defLoc.day.ganZhi, '辛酉');
  assert.equal(defLoc.hour.ganZhi, '戊子');
  assert.equal(defLoc.limitation, '流年按立春、流月按交节定位；流日与流时按北京时间计算。小运按本命时柱与所列虚岁顺逆推算。');

  // split-zi + next-day：流日留当日（庚申），流时仍依次日干（戊子）
  assert.equal(nextLoc.day.ganZhi, '庚申');
  assert.equal(nextLoc.hour.ganZhi, '戊子');
  assert.match(nextLoc.limitation, /分早晚子时（晚子时干依次日干）/);

  // split-zi + current-day：流日留当日（庚申），流时依当日干庚起五鼠遁（丙子）
  assert.equal(curLoc.day.ganZhi, '庚申');
  assert.equal(curLoc.hour.ganZhi, '丙子');
  assert.match(curLoc.limitation, /分早晚子时（晚子时干依当日干）/);

  // 八字合盘同步生效
  const synastryRes = await calculate('bazi-synastry', {
    person1: {
      name: '甲',
      calendar: 'solar' as const,
      year: 1990,
      month: 5,
      day: 15,
      clock: { kind: 'exact' as const, hour: 10, minute: 30, second: 0 },
      timeZoneId: 'Asia/Shanghai',
      gender: 'male' as const,
    },
    person2: {
      name: '乙',
      calendar: 'solar' as const,
      year: 1992,
      month: 8,
      day: 20,
      clock: { kind: 'exact' as const, hour: 14, minute: 0, second: 0 },
      timeZoneId: 'Asia/Shanghai',
      gender: 'female' as const,
    },
    relationship: 'marriage' as const,
    referenceTime: nightZiRef,
    rules: { ziHourMode: 'split-zi', nightZiStemMode: 'current-day' },
    question: '核对双人晚子时岁运。',
  });
  const synData = synastryRes.data as {
    charts: {
      person1: { located?: { day: { ganZhi: string }; hour: { ganZhi: string } } };
      person2: { located?: { day: { ganZhi: string }; hour: { ganZhi: string } } };
    };
  };
  assert.equal(synData.charts.person1.located?.day.ganZhi, '庚申');
  assert.equal(synData.charts.person1.located?.hour.ganZhi, '丙子');
  assert.equal(synData.charts.person2.located?.day.ganZhi, '庚申');
  assert.equal(synData.charts.person2.located?.hour.ganZhi, '丙子');
});

test('Pass4 #2: 六爻《增删卜易》流派评分与标签与 classifyLiuyaoVoidStatus 严格一致，并计入化绝/化破', () => {
  const baseLine = (overrides: Record<string, unknown>) => ({
    position: 1,
    sixRelative: '官鬼',
    najiaDizhi: '寅',
    wuxing: '木',
    isWorld: true,
    seasonState: '休',
    isVoid: true,
    ...overrides,
  });
  const filler = [
    { position: 2, sixRelative: '妻财', najiaDizhi: '辰', wuxing: '土', seasonState: '相' },
    { position: 3, sixRelative: '子孙', najiaDizhi: '巳', wuxing: '火', seasonState: '旺' },
    { position: 4, sixRelative: '父母', najiaDizhi: '亥', wuxing: '水', isResponse: true, seasonState: '囚' },
    { position: 5, sixRelative: '兄弟', najiaDizhi: '卯', wuxing: '木', seasonState: '休' },
    { position: 6, sixRelative: '妻财', najiaDizhi: '丑', wuxing: '土', seasonState: '相' },
  ];

  // 1) 休囚明动未化坏（无回头克/化退/化绝）：classifyLiuyaoVoidStatus -> 假空，评分与标签必须同判假空
  const movingClean = baseLine({ isChanging: true, changeRelations: [] });
  assert.equal(
    classifyLiuyaoVoidStatus({ yao: movingClean as Parameters<typeof classifyLiuyaoVoidStatus>[0]['yao'], monthBranch: '午', dayBranch: '酉', activeYaos: [] }).status,
    '假空',
  );
  const [cleanRes] = evaluateLiuyaoSchoolAlgorithms(
    { focusRelative: '官鬼', ganzhi: { month: '壬午', day: '丁酉' }, yaosDetail: [movingClean, ...filler] },
    ['zengshanbuyi'],
  );
  assert.ok(cleanRes.structuredVerdict!.riskSignals.some((s) => s.includes('假空待填实')));
  assert.ok(!cleanRes.structuredVerdict!.riskSignals.some((s) => s.includes('偏真空')));

  // 2) 休囚动化回头克：classifyLiuyaoVoidStatus -> 真空，评分与标签必须同判真空且分数低于假空
  const movingKe = baseLine({ isChanging: true, changeRelations: ['回头克'] });
  assert.equal(
    classifyLiuyaoVoidStatus({ yao: movingKe as Parameters<typeof classifyLiuyaoVoidStatus>[0]['yao'], monthBranch: '午', dayBranch: '酉', activeYaos: [] }).status,
    '真空',
  );
  const [keRes] = evaluateLiuyaoSchoolAlgorithms(
    { focusRelative: '官鬼', ganzhi: { month: '壬午', day: '丁酉' }, yaosDetail: [movingKe, ...filler] },
    ['zengshanbuyi'],
  );
  assert.ok(keRes.structuredVerdict!.riskSignals.some((s) => s.includes('偏真空')));
  assert.ok(keRes.structuredVerdict!.score < cleanRes.structuredVerdict!.score);

  // 3) 休囚静爻逢日辰生扶（子水生寅木）：classifyLiuyaoVoidStatus -> 假空，不再误判偏真空
  const staticDayAid = baseLine({ isChanging: false });
  assert.equal(
    classifyLiuyaoVoidStatus({ yao: staticDayAid as Parameters<typeof classifyLiuyaoVoidStatus>[0]['yao'], monthBranch: '午', dayBranch: '子', activeYaos: [] }).status,
    '假空',
  );
  const [aidRes] = evaluateLiuyaoSchoolAlgorithms(
    { focusRelative: '官鬼', ganzhi: { month: '壬午', day: '甲子' }, yaosDetail: [staticDayAid, ...filler] },
    ['zengshanbuyi'],
  );
  assert.ok(aidRes.structuredVerdict!.riskSignals.some((s) => s.includes('假空待填实')));

  // 4) 动而化绝（无回头生）与动而化破（变爻冲月建）均计入 badMoves
  const huaJueLine = baseLine({ isVoid: false, isChanging: true, changedLifeStage: '绝', changeRelations: [] });
  const huaPoLine = { position: 2, sixRelative: '妻财', najiaDizhi: '辰', wuxing: '土', isChanging: true, seasonState: '相', changedYao: { dizhi: '子', isVoid: false }, changeRelations: [] };
  const [badRes] = evaluateLiuyaoSchoolAlgorithms(
    { focusRelative: '官鬼', ganzhi: { month: '壬午', day: '丁酉' }, yaosDetail: [huaJueLine, huaPoLine, ...filler.slice(1)] },
    ['zengshanbuyi'],
  );
  assert.ok(badRes.structuredVerdict!.riskSignals.some((s) => s.includes('动变退克受制(2爻)')));
});

test('Pass4 #3: 紫微飞星对宫化忌措辞与反冲本宫方向一致', () => {
  const branches = ['子', '丑', '寅', '卯', '辰', '巳', '午', '未', '申', '酉', '戌', '亥'];
  const names = ['命宫', '兄弟', '夫妻', '子女', '财帛', '疾厄', '迁移', '奴仆', '官禄', '田宅', '福德', '父母'];
  const palaces = names.map((name, index) => ({
    index,
    name,
    heavenlyStem: '甲',
    earthlyBranch: branches[index]!,
    majorStars: [{ name: index === 6 ? '太阳' : '紫微', brightness: '旺' }],
    minorStars: [],
    flyingTransformations: index === 0
      ? [{ mutagen: '忌', star: '太阳', targetName: '迁移', relation: 'opposite' }]
      : [],
  }));
  const [feixing] = evaluateZiweiSchoolAlgorithms(
    { natal: { palaces, chineseDate: '甲子 丙寅 戊辰 庚申' } },
    ['feixing'],
  );
  assert.ok(feixing.findings.some((f) => f.includes('命宫(甲)化忌(太阳)入对宫迁移反冲本宫')));
  assert.ok(!feixing.findings.some((f) => f.includes('冲对宫迁移')));
  assert.match(feixing.structuredVerdict!.keyConclusion, /对宫化忌冲本宫1处/);
});

test('Pass4 #4: 【顶部任务锚点】覆盖圣筶/周易、皇极冬至模式、运势通用vs个人、即时起盘分型与梅花双轨', async () => {
  const longBody = `${'【盘面】\n示例盘面内容。\n\n'.repeat(120)}【问题】\n如何判断？`;
  const opts = { enableContract: true, topTaskAnchor: true };
  const refTime = '2026-06-15T04:00:00Z';

  // 1) 三山圣筶、周易经文：公历时间基准，无立春换年
  for (const method of ['sanshan-shengbei', 'zhouyi'] as const) {
    const out = applyPromptGuidance(method, { text: longBody }, '如何判断？', opts, refTime);
    assert.match(out.text, /（时间基准：2026年，次年为2027年）/, `${method} 应采用公历时间基准`);
    assert.doesNotMatch(out.text, /立春前仍属/);
  }

  // 2) 皇极经世：年/坐标模式按公历年；datetime 与 six-day 模式按冬至换年
  const hjYear = applyPromptGuidance('huangji-jingshi', { text: longBody }, '如何判断？', opts, refTime);
  assert.match(hjYear.text, /2026年为丙午年，以公历年定值年卦/);
  const hjSixDay = await calculate('huangji-jingshi', {
    huangji: {
      mode: 'six-day',
      calendarModel: 'six-day-seven-part',
      dateTime: '2026-06-15T12:00:00+08:00',
    },
    question: '查看六日逐爻。',
  });
  const hjSixDayGuided = applyPromptGuidance('huangji-jingshi', { text: `${hjSixDay.prompt.text}\n${longBody}` }, '查看六日逐爻。', opts, refTime);
  assert.match(hjSixDayGuided.text, /按冬至换年定值年卦（冬至后入次年岁周）/);
  assert.doesNotMatch(hjSixDayGuided.text, /以公历年定值年卦/);

  const hjDateTime = await calculate('huangji-jingshi', {
    huangji: {
      mode: 'datetime',
      date: '2026-06-15T12:00:00+08:00',
    },
    question: '查看年月日时卦。',
  });
  const hjDateTimeGuided = applyPromptGuidance('huangji-jingshi', { text: `${hjDateTime.prompt.text}\n${longBody}` }, '查看年月日时卦。', opts, refTime);
  assert.match(hjDateTimeGuided.text, /按冬至换年定值年卦（冬至后入次年岁周）/);

  // 3) 综合运势：通用每日运势无紫微，不误报双轨；含紫微个人运势标双轨
  const genericFortune = applyPromptGuidance('fortune', { text: longBody }, '今日运势如何？', opts, refTime);
  assert.match(genericFortune.text, /立春前仍属乙巳年/);
  assert.doesNotMatch(genericFortune.text, /紫微以农历正月初一换年/);

  const personalFortuneBody = `【盘面】\n- **紫微流运**：流年入命宫\n\n${longBody}`;
  const personalFortune = applyPromptGuidance('fortune', { text: personalFortuneBody }, '今年运势如何？', opts, refTime);
  assert.match(personalFortune.text, /八字以立春换年、紫微以农历正月初一换年/);

  // 4) 即时起盘按具体子类型精准区分换年基准
  const instAstro = applyPromptGuidance('instant', { text: longBody }, '看当下？', opts, refTime, { instantType: 'astrolabe' });
  assert.match(instAstro.text, /（时间基准：2026年，次年为2027年）/);

  const instZiwei = applyPromptGuidance('instant', { text: longBody }, '看当下？', opts, refTime, { instantType: 'ziwei' });
  assert.match(instZiwei.text, /农历正月初一前仍属乙巳年/);

  const instBoth = applyPromptGuidance('instant', { text: longBody }, '看当下？', opts, refTime, { instantType: 'bazi-ziwei' });
  assert.match(instBoth.text, /八字以立春换年、紫微以农历正月初一换年/);

  const instBazi = applyPromptGuidance('instant', { text: longBody }, '看当下？', opts, refTime, { instantType: 'bazi' });
  assert.match(instBazi.text, /立春前仍属乙巳年/);

  // 5) 梅花易数明确区分四柱月令（立春）与时间起卦年数（农历正月初一）
  const mh = applyPromptGuidance('meihua', { text: longBody }, '此事如何？', opts, refTime);
  assert.match(mh.text, /四柱与月令以立春换年、时间起卦年数依农历正月初一，界前仍属乙巳年/);
});

test('Pass4 #5: 非时家奇门在无空墓迫刑与驿马时，默认应期文案不再泄露“日时落宫”', () => {
  let matchedClean = false;
  for (let offset = 0; offset < 60; offset++) {
    const dt = new Date(Date.UTC(2026, 5, 1 + offset, 4, 0, 0));
    const baseDayChart = generateQimen(dt, 'zhuanpan', 'day', 'chaibu');
    const cleanDayChart = {
      ...baseDayChart,
      horseStar: undefined,
      voidBranches: [],
      specialConditions: { isWuBuYuShi: false, isRiGanRuMu: false, isShiGanRuMu: false },
    };
    const [gongwei] = evaluateQimenSchoolAlgorithms(cleanDayChart, ['gongwei']);
    assert.ok(!gongwei.findings.some((f) => f.includes('日时落宫')), '日家奇门不应泄露“日时落宫”');
    if (gongwei.findings.some((f) => f.includes('未见空墓滞阻'))) {
      assert.ok(gongwei.findings.some((f) => f.includes('日干落宫')));
      matchedClean = true;
      break;
    }
  }
  assert.ok(matchedClean, '60 天内应能构造无空墓迫刑驿马的日家奇门盘以验证默认应期分支');
});

test('Pass4 #6: 皇极经世 six-day 模式【局势要点】完整提取六日经卦、当日变卦与时变卦（含外层 data.chart 解包）', async () => {
  const res = await calculate('huangji-jingshi', {
    huangji: {
      mode: 'six-day',
      calendarModel: 'six-day-seven-part',
      dateTime: '2026-06-15T12:00:00+08:00',
    },
    question: '查看六日逐爻变卦摘要。',
  });
  const data = res.data as Record<string, unknown> & {
    chart: Record<string, unknown> & {
      sixDayCycle: { hexagrams: { jing: { name: string }; daily: { name: string }; hourly: { name: string } } };
    };
  };
  const h = data.chart.sixDayCycle.hexagrams;
  // 既支持直接传 chart，也支持传 calculate 返回的 { chart } 外层对象
  for (const target of [data, data.chart]) {
    const joined = buildMethodSituationDigest('huangji-jingshi', target, '查看六日逐爻变卦摘要。').join('\n');
    assert.ok(joined.includes(`六日经卦「${h.jing.name}」`));
    assert.ok(joined.includes(`当日变卦「${h.daily.name}」`));
    assert.ok(joined.includes(`时变卦「${h.hourly.name}」`));
  }
  assert.ok(res.prompt.text.includes(`六日经卦「${h.jing.name}」`));
  assert.ok(res.prompt.text.includes(`当日变卦「${h.daily.name}」`));
  assert.ok(res.prompt.text.includes(`时变卦「${h.hourly.name}」`));
});
