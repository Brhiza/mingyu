import assert from 'node:assert/strict';
import test from 'node:test';
import { calculate } from '../../src/calculate';
import { reprompt } from '../../src/reprompt';
import { applyPromptGuidance } from '../../src/prompt/prompt-guidance';
import { classifyLiuyaoVoidStatus } from '../../src/systems/liuyao/line-strength';
import { evaluateLiuyaoSchoolAlgorithms } from '../../src/systems/school-algorithms/liuyao';
import { evaluateQimenSchoolAlgorithms } from '../../src/systems/school-algorithms/qimen';
import { evaluateZiweiSchoolAlgorithms } from '../../src/systems/school-algorithms/ziwei';
import { resolveQimenMatterFocus } from '../../src/systems/situation-digest/qimen';
import { generateQimen } from '../../src/systems/qimen/chart';
import { withQimenFeipanMode } from '../../src/systems/qimen/layout';
import ashtakavargaData from '../../src/systems/vedic/data/ashtakavarga.json';
import { calculateWuyunLiuqi } from '../../src/systems/wuyun/index';
import { EARTHLY_BRANCHES, getSixtyCycleName } from '../../src/systems/ganzhi-foundation';
import { resolveLiurenLessonChart } from '../../src/systems/liuren/chart';
import { buildHeavenlyPlate, getDayStemResidence, getNoblemanBranch } from '../../src/systems/liuren/plate';
import { webExamples } from '../../src/web/web-examples';
import type { Method } from '../../src/schemas/index';

test('Pass3 #1: 六尧忌神休囚动化回头克无力克用（卜筮正宗 + 旬空判定对称）', () => {
  const makeYaos = (jiSeason: string, jiChangeRelations: string[]) => [
    { position: 1, sixRelative: '官鬼', najiaDizhi: '寅', wuxing: '木', isWorld: true, seasonState: '休' },
    { position: 2, sixRelative: '妻财', najiaDizhi: '子', wuxing: '水', seasonState: '休' },
    { position: 3, sixRelative: '子孙', najiaDizhi: '申', wuxing: '金', isChanging: true, seasonState: jiSeason, changeRelations: jiChangeRelations },
    { position: 4, sixRelative: '父母', najiaDizhi: '午', wuxing: '火', isResponse: true, seasonState: '休' },
    { position: 5, sixRelative: '兄弟', najiaDizhi: '辰', wuxing: '土', seasonState: '休' },
    { position: 6, sixRelative: '父母', najiaDizhi: '巳', wuxing: '火', seasonState: '休' },
  ];

  // 忌神（子孙申金）休囚且动化回头克：无力克用神（官鬼寅木）
  const [weakBlocked] = evaluateLiuyaoSchoolAlgorithms(
    { focusRelative: '官鬼', yaosDetail: makeYaos('休', ['回头克']) },
    ['bushizhengzong'],
  );
  assert.ok(weakBlocked.findings.some((f) => f.includes('忌神子孙(安静)')));
  assert.ok(!weakBlocked.structuredVerdict!.riskSignals.some((s) => s.includes('忌神子孙发动克制用神')));

  // 忌神旺相动化回头克，或休囚未化回头克：仍为有效动克
  const [strongMover] = evaluateLiuyaoSchoolAlgorithms(
    { focusRelative: '官鬼', yaosDetail: makeYaos('旺', ['回头克']) },
    ['bushizhengzong'],
  );
  assert.ok(strongMover.findings.some((f) => f.includes('忌神子孙(发动克用)')));
  assert.ok(strongMover.structuredVerdict!.riskSignals.some((s) => s.includes('忌神子孙发动克制用神')));

  const [weakUnblocked] = evaluateLiuyaoSchoolAlgorithms(
    { focusRelative: '官鬼', yaosDetail: makeYaos('休', []) },
    ['bushizhengzong'],
  );
  assert.ok(weakUnblocked.findings.some((f) => f.includes('忌神子孙(发动克用)')));

  // 旬空判定：休囚动化回头克之动爻不应计入“受动爻克制”
  const voidYao = {
    position: 1, najiaDizhi: '寅', wuxing: '木', isChanging: false,
    isHiddenMove: false, isMonthBreak: false, isDayClash: false, seasonState: '休',
  };
  const ineffectiveKe = classifyLiuyaoVoidStatus({
    yao: voidYao,
    monthBranch: '午',
    dayBranch: '未',
    activeYaos: [{ position: 3, wuxing: '金', isChanging: true, seasonState: '休', changeRelations: ['回头克'] }],
  });
  assert.ok(!ineffectiveKe.reasons.includes('受动爻克制'));

  const effectiveKe = classifyLiuyaoVoidStatus({
    yao: voidYao,
    monthBranch: '午',
    dayBranch: '未',
    activeYaos: [{ position: 3, wuxing: '金', isChanging: true, seasonState: '旺', changeRelations: ['回头克'] }],
  });
  assert.ok(effectiveKe.reasons.includes('受动爻克制'));
});

test('Pass3 #2: 紫微飞星 keyConclusion 在存在对宫化忌冲本宫时如实披露冲忌数量', () => {
  const branches = ['子', '丑', '寅', '卯', '辰', '巳', '午', '未', '申', '酉', '戌', '亥'];
  const names = ['命宫', '兄弟', '夫妻', '子女', '财帛', '疾厄', '迁移', '奴仆', '官禄', '田宅', '福德', '父母'];
  const makePalaces = (withOppositeJi: boolean) => names.map((name, index) => ({
    name,
    index,
    heavenlyStem: '甲',
    earthlyBranch: branches[index]!,
    majorStars: [{ name: '紫微', brightness: '庙' }],
    minorStars: [],
    flyingTransformations: withOppositeJi && (index === 0 || index === 4)
      ? [{ mutagen: '忌', star: '太阳', relation: 'opposite', targetName: names[(index + 6) % 12] }]
      : [],
  }));

  const [withJi] = evaluateZiweiSchoolAlgorithms(
    { natal: { chineseDate: '甲子 丙寅 戊辰 庚申', palaces: makePalaces(true) } },
    ['feixing'],
  );
  assert.match(withJi.structuredVerdict!.stance, /对宫化忌冲本宫\(2处\)/);
  assert.match(withJi.structuredVerdict!.keyConclusion, /对宫化忌冲本宫2处/);

  const [withoutJi] = evaluateZiweiSchoolAlgorithms(
    { natal: { chineseDate: '甲子 丙寅 戊辰 庚申', palaces: makePalaces(false) } },
    ['feixing'],
  );
  assert.doesNotMatch(withoutJi.structuredVerdict!.keyConclusion, /对宫化忌冲本宫/);
});

test('Pass3 #3: 奇门 resolveQimenMatterFocus 正确标记驿马并按排盘层级（年/月/日/时）取主干', () => {
  const sampleGongs = [
    { gong: 8, name: '艮八宫', tianPan: { stem: '乙', star: '天任' }, diPan: { stem: '戊' }, renPan: { door: '生门' }, shenPan: { god: '值符' } },
    { gong: 2, name: '坤二宫', tianPan: { stem: '丙', star: '天芮' }, diPan: { stem: '庚' }, renPan: { door: '开门' }, shenPan: { god: '太阴' } },
    { gong: 4, name: '巽四宫', tianPan: { stem: '丁', star: '天辅' }, diPan: { stem: '辛' }, renPan: { door: '休门' }, shenPan: { god: '六合' } },
    { gong: 6, name: '乾六宫', tianPan: { stem: '戊', star: '天心' }, diPan: { stem: '壬' }, renPan: { door: '景门' }, shenPan: { god: '九天' } },
  ];

  // horsePalace=8 应给艮八宫打上“带驿马”
  const hourFocus = resolveQimenMatterFocus(
    '今年求财怎么样？',
    sampleGongs,
    [],
    '天任',
    { year: '丙午', month: '丁未', day: '乙卯', hour: '戊寅' },
    8,
    'hour',
  );
  assert.match(hourFocus.text, /求测人\/日干（乙）落艮八宫：[^\n]*带驿马/);
  assert.match(hourFocus.text, /事体\/时干（戊）落乾六宫/);

  // 年家奇门应取年干，不泄露时干
  const yearFocus = resolveQimenMatterFocus(
    '今年财运如何？',
    sampleGongs,
    [],
    '天任',
    { year: '丙午', month: '丁未', day: '乙卯', hour: '戊寅' },
    2,
    'year',
  );
  assert.match(yearFocus.text, /当年\/年干（丙）落坤二宫：[^\n]*带驿马/);
  assert.doesNotMatch(yearFocus.text, /时干|求测人\/日干/);

  // 月家奇门取月干
  const monthFocus = resolveQimenMatterFocus(
    '本月事业如何？',
    sampleGongs,
    [],
    '天任',
    { year: '丙午', month: '丁未', day: '乙卯', hour: '戊寅' },
    4,
    'month',
  );
  assert.match(monthFocus.text, /当月\/月干（丁）落巽四宫：[^\n]*带驿马/);
  assert.doesNotMatch(monthFocus.text, /时干|日干/);
});

test('Pass3 #4: 奇门流派算法按年/月/日/时层级切换主干并干净处理飞盘中五宫无门', () => {
  const dt = new Date('2026-06-15T04:00:00Z');

  for (const [scope, expectedStemLabel] of [['year', '年干'], ['month', '月干'], ['day', '日干']] as const) {
    const chart = generateQimen(dt, 'zhuanpan', scope, scope === 'day' ? 'chaibu' : undefined);
    const evals = evaluateQimenSchoolAlgorithms(chart, ['gongwei', 'geju', 'zhuke']);
    const combined = JSON.stringify(evals);
    assert.match(combined, new RegExp(expectedStemLabel), `${scope} 级奇门应以${expectedStemLabel}为主干`);
    assert.doesNotMatch(combined, /时干|时克日|五不遇时/, `${scope} 级奇门不应混入时干或五不遇时`);
  }

  // 飞盘 star-only 模式下即便主干落中五宫（renPan.door === ''），也不应输出“(·”或“()”
  const feipanChart = withQimenFeipanMode('star-only', () => generateQimen(dt, 'feipan', 'hour', 'chaibu'));
  const center = feipanChart.jiuGongGe.find((g) => g.gong === 5)!;
  assert.equal(center.renPan.door, '');
  const evals = evaluateQimenSchoolAlgorithms(feipanChart, ['gongwei', 'geju', 'zhuke']);
  const combined = JSON.stringify(evals);
  assert.doesNotMatch(combined, /\(·|\(\)/, '中五宫无门时不应产生孤立分隔符或空括号');
});

test('Pass3 #5: 【顶部任务锚点】精确覆盖宿曜/小六壬/紫微牌/牙牌/皇极/双轨合参的换年基准', () => {
  const longBody = `${'【盘面】\n示例盘面内容。\n\n'.repeat(120)}【问题】\n如何看待今年？`;
  const opts = { enableContract: true, topTaskAnchor: true };
  const refTime = '2026-06-15T04:00:00Z';

  for (const lunarMethod of ['suyao', 'xiaoliuren'] as const) {
    const out = applyPromptGuidance(lunarMethod, { text: longBody }, '如何看待今年？', opts, refTime);
    assert.match(out.text, /农历正月初一前仍属乙巳年/, `${lunarMethod} 应按农历正月初一换年`);
    assert.doesNotMatch(out.text, /立春前仍属/);
  }

  for (const cardMethod of ['ziwei-cards', 'yapai'] as const) {
    const out = applyPromptGuidance(cardMethod, { text: longBody }, '如何看待今年？', opts, refTime);
    assert.match(out.text, /（时间基准：2026年，次年为2027年）/, `${cardMethod} 应采用公历时间基准`);
    assert.doesNotMatch(out.text, /立春前仍属/);
  }

  const hj = applyPromptGuidance('huangji-jingshi', { text: longBody }, '如何看待今年？', opts, refTime);
  assert.match(hj.text, /2026年为丙午年，以公历年定值年卦/);
  assert.doesNotMatch(hj.text, /立春前仍属/);

  for (const multiMethod of ['bazi-ziwei', 'minglu'] as const) {
    const out = applyPromptGuidance(multiMethod, { text: longBody }, '如何看待今年？', opts, refTime);
    assert.match(out.text, /八字以立春换年、紫微以农历正月初一换年/, `${multiMethod} 应明示双轨换年口径`);
  }
});

test('Pass3 #6: bazi-synastry reprompt 完整透传 rules 并生成干净提示词', async () => {
  const res = await calculate('bazi-synastry', {
    ...webExamples['bazi-synastry'],
    rules: { ziHourMode: 'split-zi' },
  });
  const follow = await reprompt({
    method: 'bazi-synastry',
    result: res,
    question: '再细看两人长期磨合与财务协作。',
  });
  assert.ok(follow.prompt.text.includes('长期磨合与财务协作'));
  assert.doesNotMatch(follow.prompt.text, /\b(undefined|NaN|null)\b|\[object Object\]/);
});

test('Pass3 #7: 核心数理/历法/典籍表不变量（印占BAV 337点、五运六气六十甲子同化数、大六壬720课全扫）', () => {
  // 1. 印占 BAV 经典总点数 = 337
  const expectedBav: Record<string, number> = {
    sun: 48, moon: 49, mars: 39, mercury: 54, jupiter: 56, venus: 52, saturn: 39,
  };
  let grandTotal = 0;
  for (const [planet, expected] of Object.entries(expectedBav)) {
    const table = ashtakavargaData[planet as keyof typeof ashtakavargaData];
    const sum = Object.values(table).reduce((acc, houses) => acc + houses.length, 0);
    assert.equal(sum, expected, `BAV ${planet} 总点数应为 ${expected}`);
    grandTotal += sum;
  }
  assert.equal(grandTotal, 337);

  // 2. 五运六气六十甲子岁运同化统计（《素问》经典分布）
  const conformCounts: Record<string, number> = {};
  for (let y = 1984; y < 2044; y++) {
    const w = calculateWuyunLiuqi({ year: y });
    for (const name of w.annualConformities.names) {
      conformCounts[name] = (conformCounts[name] ?? 0) + 1;
    }
  }
  assert.equal(conformCounts['天符'], 12);
  assert.equal(conformCounts['岁会'], 8);
  assert.equal(conformCounts['太乙天符'], 4);
  assert.equal(conformCounts['同天符'], 6);
  assert.equal(conformCounts['同岁会'], 6);

  // 3. 大六壬 720 课（60甲子×12月将加时）全量无错且古典课体分布精确
  const ruleCounts: Record<string, number> = {};
  for (let idx = 0; idx < 60; idx++) {
    const dayGz = getSixtyCycleName(idx);
    const dayStem = dayGz[0]!;
    const dayBranch = dayGz[1]!;
    const dayStemResidence = getDayStemResidence(dayStem);
    const nobleBranch = getNoblemanBranch(dayStem, '昼占');
    for (let shift = 0; shift < 12; shift++) {
      const hourBranch = EARTHLY_BRANCHES[0]!;
      const monthLeader = EARTHLY_BRANCHES[shift]!;
      const heavenlyPlate = buildHeavenlyPlate({
        monthLeader,
        divinationBranch: hourBranch,
        noblemanBranch: nobleBranch,
        dayNight: '昼占',
      });
      const { initialResult, transmissionBranches } = resolveLiurenLessonChart(
        { heavenlyPlate, dayStem, dayBranch, dayStemResidence, shehaiMode: 'traditional' },
        [],
      );
      assert.equal(transmissionBranches.length, 3);
      const bucket = initialResult.rule.startsWith('伏吟') ? '伏吟'
        : initialResult.rule.startsWith('返吟') ? '返吟'
          : initialResult.rule.startsWith('别责') ? '别责'
            : initialResult.rule.startsWith('八专') ? '八专'
              : initialResult.rule.startsWith('昴星') ? '昴星'
                : initialResult.rule;
      ruleCounts[bucket] = (ruleCounts[bucket] ?? 0) + 1;
    }
  }
  assert.equal(ruleCounts['伏吟'], 60);
  assert.equal(ruleCounts['返吟'], 60);
  assert.equal(ruleCounts['别责'], 9);
  assert.equal(ruleCounts['八专'], 16);
  assert.equal(ruleCounts['昴星'], 16);
});

test('Pass3 #8: 全 48 项术数多语种输出（en / zh-TW）完整无脏占位符', async () => {
  const badTokenRe = /\b(undefined|NaN|null)\b|\[object Object\]|\{[a-zA-Z0-9_.]+\}/;
  for (const method of Object.keys(webExamples) as Method[]) {
    const ex = webExamples[method];
    for (const lang of ['en', 'zh-TW'] as const) {
      const res = await calculate(method, { ...ex, outputLanguage: lang });
      const text = res.prompt.text;
      assert.ok(text.length > 50, `${method} (${lang}) prompt 不应为空`);
      if (lang === 'en') assert.match(text, /English/, `${method} (en) 缺少英文输出指令`);
      if (lang === 'zh-TW') assert.match(text, /繁體中文/, `${method} (zh-TW) 缺少繁体输出指令`);
      assert.doesNotMatch(text, badTokenRe, `${method} (${lang}) 存在脏占位符`);
    }
  }
});
