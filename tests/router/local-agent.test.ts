import assert from 'node:assert/strict';
import test from 'node:test';
import { baziSynastryIndependent } from '../../src/systems/bazi-synastry';
import { extractBirthProfiles } from '../../src/router-model/birth-extractor';
import {
  analyzeUserQuery,
  formatFrameworkPromptBlock,
  generateChartFollowUps,
  inspectQuestionQuality,
  runLocalAgentPlan,
} from '../../src/router-model/local-agent';

test('extractBirthProfiles 能准确提取单人公历/农历与双人合盘生辰信息', () => {
  const single = extractBirthProfiles('女，1995年阴历八月十二下午两点半出生在成都，看看明年事业');
  assert.equal(single.profiles.length, 1);
  assert.equal(single.isTwoPerson, false);
  const p = single.profiles[0]!;
  assert.equal(p.gender, 'female');
  assert.equal(p.calendarType, 'lunar');
  assert.equal(p.year, 1995);
  assert.equal(p.month, 8);
  assert.equal(p.day, 12);
  assert.equal(p.hour, 14);
  assert.equal(p.minute, 30);
  assert.ok(p.birthPlace?.includes('成都'));

  const pair = extractBirthProfiles(
    '男1990年5月15日14:30北京，女1992年8月12日9点上海，合盘看2028年适合结婚吗',
  );
  assert.equal(pair.profiles.length, 2);
  assert.equal(pair.isTwoPerson, true);
  assert.equal(pair.relationship, 'marriage');
  assert.equal(pair.profiles[0]!.gender, 'male');
  assert.ok(pair.profiles[0]!.birthPlace?.includes('北京'));
  assert.equal(pair.profiles[1]!.gender, 'female');
  assert.ok(pair.profiles[1]!.birthPlace?.includes('上海'));
  assert.equal(pair.profiles[1]!.hour, 9);
});

test('inspectQuestionQuality 对简短或缺乏背景的问题给出精准补全胶囊', () => {
  const briefCompat = inspectQuestionQuality('看看合不合', { mode: 'compatibility' });
  assert.equal(briefCompat.level, 'brief');
  assert.ok(briefCompat.quickFixes.length >= 2);

  const briefLove = inspectQuestionQuality('今年感情怎么样', { mode: 'personal' });
  assert.ok(briefLove.quickFixes.some((f) => f.label.includes('单身') || f.label.includes('伴侣')));

  const rich = inspectQuestionQuality(
    '目前在职考虑跳槽，请重点分析2027年上半年换工作的利弊时机与风险',
    { mode: 'personal', hasLifeStage: true, hasTimeHorizon: true },
  );
  assert.equal(rich.level, 'rich');
  assert.equal(rich.quickFixes.length, 0);
});

test('generateChartFollowUps 能基于真实八字合盘结果生成定制追问胶囊', async () => {
  const res = await baziSynastryIndependent({
    question: '查看双方未来几年合盘流年走势',
    person1: {
      name: '甲',
      gender: 'male',
      year: 1990,
      month: 5,
      day: 15,
      clock: { kind: 'exact', hour: 14, minute: 30, second: 0 },
      timezone: 8,
    },
    person2: {
      name: '乙',
      gender: 'female',
      year: 1992,
      month: 8,
      day: 12,
      clock: { kind: 'exact', hour: 9, minute: 0, second: 0 },
      timezone: 8,
    },
    relationship: 'marriage',
    referenceTime: '2026-06-15T12:00:00+08:00',
    syncYears: { startYear: 2026, endYear: 2030 },
  });

  const followUps = generateChartFollowUps('bazi-synastry', res, {
    relationship: 'marriage',
    currentYear: 2026,
  });
  assert.ok(followUps.length >= 2);
  assert.ok(followUps.some((f) => f.question.includes('甲') || f.question.includes('夫妻宫') || f.targetYear));
});

test('runLocalAgentPlan 离线输出完整选盘、生辰提取与解读框架', async () => {
  const plan = await runLocalAgentPlan(
    '男1990年5月15日14:30北京，女1992年8月12日9点上海，合盘看2028年适合结婚吗',
    { referenceYear: 2026 },
  );
  assert.ok(plan.routing.recommendations.length >= 3);
  assert.equal(plan.analysis.extractedBirth.profiles.length, 2);
  assert.equal(plan.analysis.fortuneScope.explicitYears[0], 2028);
  assert.equal(plan.analysis.recommendedFramework.id, 'relationship-diagnosis');

  const block = formatFrameworkPromptBlock(plan.analysis.recommendedFramework.id);
  assert.ok(block.includes('【指定解读框架：'));

  const analysis = analyzeUserQuery('未来几年事业发展怎么样？', {
    method: 'bazi',
    referenceYear: 2026,
  });
  assert.equal(analysis.fortuneScope.focus, 'medium-term');
});

test('多行常用模板（姓名/性别/日期/点号时间/省市区/问题）完整解析并正确路由到八字排盘', async () => {
  const tpl = `姓名 王洋
性别 女
公历出生日期 2000 年 5 月 20 日
出生时间 12.00
出生地 广东省 广州市 天河区
问题 我适合这份工作吗、今年财运怎么样、我和他能不能在一起`;

  const extracted = extractBirthProfiles(tpl);
  assert.equal(extracted.profiles.length, 1);
  assert.equal(extracted.isTwoPerson, false);
  const p = extracted.profiles[0]!;
  assert.equal(p.name, '王洋');
  assert.equal(p.gender, 'female');
  assert.equal(p.calendarType, 'solar');
  assert.equal(p.year, 2000);
  assert.equal(p.month, 5);
  assert.equal(p.day, 20);
  assert.equal(p.hour, 12);
  assert.equal(p.minute, 0);
  assert.equal(p.birthPlace, '广东省 广州市 天河区');
  assert.equal(extracted.question, '我适合这份工作吗、今年财运怎么样、我和他能不能在一起');

  const plan = await runLocalAgentPlan(tpl);
  assert.equal(plan.routing.recommendations[0]?.method, 'bazi');
  assert.equal(plan.query, '我适合这份工作吗、今年财运怎么样、我和他能不能在一起');
});

test('复杂野生输入压力测试：全国区县/海外城市、双人分块防串台、紧凑日期、指定术数与专项号码', async () => {
  // 1. 全国区县 + 海外城市双人分块模板（一方未知时辰）
  const complexPair = `男方：陈明
1991-07-08 08:15 江苏省 南通市 如皋市
女方：林雪
1994年农历闰四月初八 不知道时辰 美国 纽约
问题：我们俩准备合伙开公司，未来三年顺不顺？`;
  const pairPlan = await runLocalAgentPlan(complexPair);
  assert.equal(pairPlan.analysis.extractedBirth.profiles.length, 2);
  assert.equal(pairPlan.analysis.extractedBirth.relationship, 'career');
  assert.equal(pairPlan.routing.recommendations[0]?.method, 'bazi-synastry');
  const [m1, m2] = pairPlan.analysis.extractedBirth.profiles;
  assert.equal(m1!.name, '陈明');
  assert.equal(m1!.gender, 'male');
  assert.equal(m1!.hour, 8);
  assert.equal(m1!.minute, 15);
  assert.ok(m1!.longitude && m1!.longitude > 119 && m1!.longitude < 122);
  assert.equal(m2!.name, '林雪');
  assert.equal(m2!.gender, 'female');
  assert.equal(m2!.calendarType, 'lunar');
  assert.equal(m2!.timeIndex, 'unknown');
  assert.equal(m2!.timeZoneId, 'America/New_York');

  // 2. 8 位紧凑日期 + 明确指定紫微斗数
  const compactZiwei = await runLocalAgentPlan('19960308 女 下午3点40 温州，用紫微斗数帮我看看今年事业');
  assert.equal(compactZiwei.routing.recommendations[0]?.method, 'ziwei');
  const zp = compactZiwei.analysis.extractedBirth.profiles[0]!;
  assert.equal(zp.year, 1996);
  assert.equal(zp.month, 3);
  assert.equal(zp.day, 8);
  assert.equal(zp.hour, 15);
  assert.equal(zp.minute, 40);
  assert.ok(zp.birthPlace?.includes('温州'));

  // 3. 手机号数字能量
  const phonePlan = await runLocalAgentPlan('帮我测一下手机号 13812345678 的磁场吉凶');
  assert.equal(phonePlan.routing.recommendations[0]?.method, 'number-energy');
  assert.equal(phonePlan.analysis.extractedBirth.structured.numberEnergy, '13812345678');

  // 4. 报数起卦 + 明确指定梅花易数
  const castPlan = await runLocalAgentPlan('报数 3、8、5，用梅花易数看看这个合作能不能谈成');
  assert.equal(castPlan.routing.recommendations[0]?.method, 'meihua');
  assert.deepEqual(castPlan.analysis.extractedBirth.structured.castNumbers, [3, 8, 5]);
});

test('超多野生简写与口语输入覆盖矩阵：6/7位紧凑日期、空格日期、全中文年份、4位时钟、测名与车牌', async () => {
  // 6 位紧凑日期 199638
  const d6 = extractBirthProfiles('男 199638 下午两点 杭州 看看今年事业');
  assert.equal(d6.profiles[0]?.year, 1996);
  assert.equal(d6.profiles[0]?.month, 3);
  assert.equal(d6.profiles[0]?.day, 8);
  assert.equal(d6.profiles[0]?.hour, 14);

  // 7 位紧凑日期 1996315
  const d7 = extractBirthProfiles('女 1996315 0930 成都 看看感情');
  assert.equal(d7.profiles[0]?.year, 1996);
  assert.equal(d7.profiles[0]?.month, 3);
  assert.equal(d7.profiles[0]?.day, 15);
  assert.equal(d7.profiles[0]?.hour, 9);
  assert.equal(d7.profiles[0]?.minute, 30);

  // 点号日期 + 4位紧凑时钟
  const dotTime = extractBirthProfiles('1996.3.8 1430 男 北京');
  assert.equal(dotTime.profiles[0]?.year, 1996);
  assert.equal(dotTime.profiles[0]?.month, 3);
  assert.equal(dotTime.profiles[0]?.day, 8);
  assert.equal(dotTime.profiles[0]?.hour, 14);
  assert.equal(dotTime.profiles[0]?.minute, 30);

  // 空格分隔日期 + 模糊时段
  const spaced = extractBirthProfiles('女 1996 3 8 中午 上海');
  assert.equal(spaced.profiles[0]?.year, 1996);
  assert.equal(spaced.profiles[0]?.month, 3);
  assert.equal(spaced.profiles[0]?.day, 8);
  assert.equal(spaced.profiles[0]?.timeIndex, 6);

  // 全中文年份 + 口语双数字区间「早上七八点」
  const cnYear = extractBirthProfiles('我叫王洋，女，二零零零年五月二十 早上七八点 广州');
  assert.equal(cnYear.profiles[0]?.name, '王洋');
  assert.equal(cnYear.profiles[0]?.year, 2000);
  assert.equal(cnYear.profiles[0]?.month, 5);
  assert.equal(cnYear.profiles[0]?.day, 20);
  assert.equal(cnYear.profiles[0]?.hour, 7);
  assert.equal(cnYear.profiles[0]?.minute, 30);

  // 测名口语表达
  const namePlan = await runLocalAgentPlan('王洋这个名字怎么样？');
  assert.equal(namePlan.routing.recommendations[0]?.method, 'chinese-name');
  assert.equal(namePlan.analysis.extractedBirth.structured.targetName, '王洋');

  // 车牌号数字能量（覆盖含津/冀/赣与分隔符/小写车牌的统一正则）
  const platePlan = await runLocalAgentPlan('帮我看下车牌 粤B8899A 吉利吗');
  assert.equal(platePlan.routing.recommendations[0]?.method, 'number-energy');
  assert.equal(platePlan.analysis.extractedBirth.structured.numberEnergy, '粤B8899A');
  for (const plate of ['津A·12345', '冀b88888', '赣C66666']) {
    const plan = await runLocalAgentPlan(`测一下车牌 ${plate}`);
    assert.equal(plan.routing.recommendations[0]?.method, 'number-energy', plate);
    assert.equal(plan.analysis.extractedBirth.structured.numberEnergy, plate, plate);
  }

  // 口语心里想数字
  const freeCast = extractBirthProfiles('心里想了两个数 17 和 42，看看这次面试能不能过');
  assert.deepEqual(freeCast.structured.castNumbers, [17, 42]);
});

test('端侧 Slot NER 支持纯口语双人相对年龄、节假日与防误召回', async () => {
  await import('../../src/router-model/slot-ner-engine');

  // 1. 口语双人合盘：汉语年份缩写 + 农历腊月初八 + 相对年龄 + 阳历国庆 + 非省会地级市
  const spokenPair = await runLocalAgentPlan(
    '我九五腊月初八半夜生在老家衡阳，对象比我小两岁阳历国庆那天在岳阳，想看明年买房顺不顺',
  );
  const { extractedBirth } = spokenPair.analysis;
  assert.equal(extractedBirth.isTwoPerson, true);
  assert.equal(extractedBirth.profiles.length, 2);
  const p1 = extractedBirth.profiles[0]!;
  const p2 = extractedBirth.profiles[1]!;
  assert.equal(p1.year, 1995);
  assert.equal(p1.calendarType, 'lunar');
  assert.equal(p1.month, 12);
  assert.equal(p1.day, 8);
  assert.ok(p1.birthPlace?.includes('衡阳'));
  assert.equal(p2.year, 1997);
  assert.equal(p2.calendarType, 'solar');
  assert.equal(p2.month, 10);
  assert.equal(p2.day, 1);
  assert.ok(p2.birthPlace?.includes('岳阳'));
  assert.ok(extractedBirth.question?.includes('明年买房'));

  // 2. 去向城市抗干扰：只识别出生地衡阳，不把意向城市深圳当作出生籍贯
  const distractor = extractBirthProfiles('1995年3月8日老家衡阳，明年想去深圳发展合适吗');
  assert.equal(distractor.profiles.length, 1);
  assert.ok(distractor.profiles[0]!.birthPlace?.includes('衡阳'));
  assert.ok(!distractor.profiles[0]!.birthPlace?.includes('深圳'));

  // 3. 无生辰纯占卜：绝不误召回假出生档案
  const noBirth = extractBirthProfiles('明天去面试能不能过');
  assert.equal(noBirth.profiles.length, 0);
  assert.equal(noBirth.isTwoPerson, false);

  // 4. 仅说相对年龄而无月日：保留完整命主一并生成 partnerHint.year=1997，不伪造假月日
  const yearHintOnly = await runLocalAgentPlan('我95年国庆节在衡阳出生的，对象比我小两岁，看看合盘');
  assert.equal(yearHintOnly.analysis.extractedBirth.isTwoPerson, true);
  assert.equal(yearHintOnly.analysis.extractedBirth.profiles.length, 1);
  assert.equal(yearHintOnly.analysis.extractedBirth.profiles[0]?.year, 1995);
  assert.equal(yearHintOnly.analysis.extractedBirth.profiles[0]?.month, 10);
  assert.equal(yearHintOnly.analysis.extractedBirth.profiles[0]?.day, 1);
  assert.ok(yearHintOnly.analysis.extractedBirth.profiles[0]?.birthPlace?.includes('衡阳'));
  assert.equal(yearHintOnly.analysis.extractedBirth.partnerHint?.year, 1997);
});

test('runLocalAgentPlan 对纯问题仅调用一次端侧多任务推理，并保持显式全局时限口径一致', async () => {
  const { getMultiTaskPredictor, registerMultiTaskPredictor } = await import('../../src/router-model/runtime-hook');
  const { setDefaultFortuneTimingModeProvider } = await import('../../src/router-model/fortune-timing-provider');
  await import('../../src/router-model/neural-engine');
  const original = getMultiTaskPredictor();
  assert.ok(original);
  const calls: string[] = [];
  registerMultiTaskPredictor((query, opts) => {
    calls.push(`${query}|${opts ? 'opts' : 'default'}`);
    return original(query, opts);
  });
  try {
    const rawQuery = '我目前在职，想看2027年下半年跳槽是否合适？';
    const plan = await runLocalAgentPlan(rawQuery, { referenceYear: 2026 });
    assert.ok(plan.analysis.fortuneScope.years.includes(2027));
    assert.equal(plan.quality.level, 'rich');
    const rawDefaultCalls = calls.filter((entry) => entry === `${rawQuery}|default`);
    // 仅 parseQuestionContext 与 runLocalAgentPlan 各触发一次（后者复用给 inferSemanticTimeIntent 与 scoreQuestionQuality）。
    assert.equal(rawDefaultCalls.length, 2, `原问句无选项推理应只调用 2 次，实际：${rawDefaultCalls.join(', ')}`);

    const prevWindow = (globalThis as { window?: unknown }).window;
    (globalThis as { window?: unknown }).window = {};
    try {
      setDefaultFortuneTimingModeProvider(() => 'natal');
      const natalPlan = await runLocalAgentPlan('想看2027年5月10日运势如何？', { referenceYear: 2026 });
      assert.equal(natalPlan.analysis.fortuneScope.focus, 'natal');
    } finally {
      setDefaultFortuneTimingModeProvider(null);
      if (prevWindow === undefined) delete (globalThis as { window?: unknown }).window;
      else (globalThis as { window?: unknown }).window = prevWindow;
    }
  } finally {
    setDefaultFortuneTimingModeProvider(null);
    registerMultiTaskPredictor(original);
  }
});

test('2027 问事日期、农历初十、英文词防误触发、Slot NER 长度/Emoji 与户型图异常输入防护', async () => {
  const { matchExplicitMethod } = await import('../../src/router-model/feature-intents');
  const { extractSlots } = await import('../../src/router-model/slot-ner-inference');
  const { preprocessRgbaToInput } = await import('../../src/app/components/fengshui/floorplan-vision-ops');

  // 未来问事/择日日期及非法历日不被误提为生辰
  assert.equal(extractBirthProfiles('2027年3月15日适不适合签约合作').profiles.length, 0);
  assert.equal(extractBirthProfiles('2027年5月10日搬家好不好').profiles.length, 0);
  assert.equal(extractBirthProfiles('1995年2月31日男').profiles.length, 0);
  assert.equal(extractBirthProfiles('2026年12月20日去相亲能成吗').profiles.length, 0);

  // 农历初十可正确提取（即使未依赖 Slot NER）
  const chushi = extractBirthProfiles('1995年农历正月初十下午3点北京');
  assert.equal(chushi.profiles.length, 1);
  assert.equal(chushi.profiles[0]?.month, 1);
  assert.equal(chushi.profiles[0]?.day, 10);

  // 英文日常词不误触发，否定句不绕过
  assert.equal(matchExplicitMethod('fortune 500公司offer选哪个', 'fortune 500公司offer选哪个'), null);
  assert.equal(matchExplicitMethod('学Maya 3D建模有前途吗', '学maya 3d建模有前途吗'), null);
  assert.equal(matchExplicitMethod('google calendar日程老冲突怎么办', 'google calendar日程老冲突怎么办'), null);
  assert.equal(matchExplicitMethod('不看tarot，用六爻看看', '不看tarot,用六爻看看'), 'liuyao');

  // Emoji 不劈裂代理对，超长文本不崩且快速截断
  const emojiSlots = extractSlots('😀我九五腊月初八在衡阳生');
  assert.ok(emojiSlots.every((sp) => !/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(sp.text)));
  const longText = '测'.repeat(5200);
  const t0 = Date.now();
  extractSlots(longText);
  assert.ok(Date.now() - t0 < 1000, '超长文本 Slot NER 应在 1s 内返回');

  // 户型视觉畸形缓冲区拒绝推理
  assert.throws(() => preprocessRgbaToInput(new Uint8Array(10), 100, 100), /不完整/);
  assert.throws(() => preprocessRgbaToInput(new Uint8Array(0), 0, 100), /尺寸无效/);
});
