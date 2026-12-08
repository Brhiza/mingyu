import assert from 'node:assert/strict';
import test from 'node:test';
import { calculate, reprompt } from '../../src/core';
import definitions from '../../src/systems/school-algorithms/definitions.json';
import { classicalRulersAt } from '../../src/systems/astrology/dignities';
import { formatAstrolabeClassics } from '../../src/systems/astrolabe/prompt';
import { formatHoraryClassics } from '../../src/systems/horary/prompt';
import { formatSuyaoClassics } from '../../src/systems/suyao/prompt';
import { formatVedicClassics } from '../../src/systems/vedic/prompt';
import {
  isPublishableClassicExcerpt,
  selectBaziClassics,
  selectLiurenClassics,
  selectQimenClassics,
  selectWuyunClassics,
  selectXuankongClassics,
  selectZiweiClassics,
} from '../../src/systems/classics/index';
import { resolveClassicProvenanceTier } from '../../src/systems/classics/types';
import {
  getKuiYueIndex,
  getStarBrightness,
  getTianshiTianshangIndex,
} from '../../src/systems/ziwei/stars';

const sampleSolarBirth = {
  calendar: 'solar' as const,
  year: 1991, // 辛未年（阴年），测试辛年魁钺与阴女/阳男天伤天使
  month: 6,
  day: 12,
  timezone: 8,
  clock: { kind: 'exact' as const, hour: 14, minute: 20, second: 0 },
};

const nightAstroBirth = {
  year: 1990,
  month: 5,
  day: 15,
  hour: 22,
  minute: 30,
  second: 0,
  latitude: 31.23,
  longitude: 121.47,
  timezone: 8,
};

test('P0：琴堂派锚定《星学大成》，西占/印度/宿曜/卢恩典籍与流派算法结构化输出', async () => {
  assert.match(definitions.qizheng.qintang.label, /琴堂派/);
  assert.match(definitions.qizheng.qintang.label, /星学大成/);

  const qz = await calculate('qizheng', {
    birth: { year: 1990, month: 5, day: 15, hour: 10, minute: 30, second: 0, timezone: 8, latitude: 31.23, longitude: 121.47 },
    question: '事业格局如何',
    prompt: { schools: ['qintang'] },
  });
  assert.match(qz.prompt.text, /琴堂派（《星学大成》）口径/);

  const astroText = formatAstrolabeClassics(true, undefined, ['hellenistic']);
  assert.match(astroText, /【典籍片段】/);
  assert.match(astroText, /编者释义（非原文）/);

  const horaryText = formatHoraryClassics(true);
  assert.match(horaryText, /基督教占星学/);

  const vedicText = formatVedicClassics(true);
  assert.match(vedicText, /波罗奢罗/);

  const suyaoText = formatSuyaoClassics(true);
  assert.match(suyaoText, /宿曜经/);
  assert.match(suyaoText, /cbetaonline\.dila\.edu\.tw/);

  const horaryRes = await calculate('horary', {
    question: '此项目合作能否谈成？',
    divinationTime: '2026-06-15T10:30:00+08:00',
    horary: { latitude: 31.23, longitude: 121.47, quesitedHouse: 7 },
    prompt: { schools: ['lilly', 'modern-horary'] },
  });
  assert.match(horaryRes.prompt.text, /【流派算法口径核验】/);
  assert.match(horaryRes.prompt.text, /William Lilly 古典卜卦派口径/);

  const vedicRes = await calculate('vedic', {
    question: '事业运势如何？',
    birth: { year: 1992, month: 8, day: 18, hour: 9, minute: 15, second: 0, latitude: 31.23, longitude: 121.47, timezone: 8 },
    referenceTime: '2026-06-15T10:30:00+08:00',
    prompt: { schools: ['parashari', 'jaimini', 'timing'] },
  });
  assert.match(vedicRes.prompt.text, /【流派算法口径核验】/);
  assert.match(vedicRes.prompt.text, /Parashari/);
  assert.match(vedicRes.prompt.text, /Jaimini/);

  const suyaoRes = await calculate('suyao', {
    question: '近期学业与合作运如何？',
    person1: { year: 1995, month: 3, day: 10, hour: 10, minute: 0, timezone: 8 },
    targetDate: { year: 2026, month: 6, day: 15 },
    prompt: { schools: ['lunar', 'sidereal'], includeClassics: true },
  });
  assert.match(suyaoRes.prompt.text, /【流派算法口径核验】/);
  assert.match(suyaoRes.prompt.text, /T21n1299/);

  const runesRes = await calculate('runes', {
    question: '当前抉择倾向如何？',
    runes: { spread: 'three', threeMode: 'situation' },
    prompt: { schools: ['elder-futhark', 'aettir'] },
  });
  assert.match(runesRes.prompt.text, /【流派算法口径核验】/);
  assert.match(runesRes.prompt.text, /三埃特与自然元素流变派口径/);
});

test('P1：紫微、八字、奇门、大六壬、玄空《葬书》、五运平气公开古籍 verbatim+verified 核验升级', () => {
  const starNames = ['七杀', '文昌', '文曲', '右弼', '天魁', '天钺', '擎羊', '左辅', '陀罗'];
  const zwStars = selectZiweiClassics(starNames, 10, {
    hasChangQuOrFuBiFocus: false,
    hasYangTuoJiaJi: false,
    hasLuMaFocus: false,
    hasVoidStarFocus: false,
  });
  assert.equal(zwStars.length, 9);
  for (const item of zwStars) {
    assert.equal(item.textType, 'verbatim', `${item.title} 应升级为 verbatim`);
    assert.equal(resolveClassicProvenanceTier(item), 'verbatim');
    assert.equal(isPublishableClassicExcerpt(item), true);
  }

  const zwFu = selectZiweiClassics(['禄存'], 6, { hasLuMaFocus: true, hasVoidStarFocus: true });
  assert.ok(zwFu.some((e) => e.book === '紫微斗数全书' && e.chapter === '太微赋' && e.textType === 'verbatim' && e.quote.includes('禄马最喜交驰')));
  assert.ok(zwFu.some((e) => e.book === '紫微斗数全书' && e.chapter === '谈星要论' && e.textType === 'verbatim' && e.quote.includes('天空截空最紧')));

  const bz = selectBaziClassics('甲', '七杀格', undefined, { patternStatus: '成格' });
  assert.ok(bz.some((e) => e.book === '渊海子平' && e.textType === 'verbatim' && e.quote.includes('如抱虎而眠')));
  assert.ok(bz.some((e) => e.book === '神峰通考' && e.textType === 'verbatim' && e.quote.includes('有病方为贵')));

  const qm = selectQimenClassics({ hitPatterns: ['五不遇时'] });
  assert.ok(qm.some((e) => e.book === '烟波钓叟歌' && e.textType === 'verbatim' && e.quote.includes('五不遇时龙不精')));

  const lr = selectLiurenClassics({ lessonPatterns: ['两蛇夹墓', '干传支'] });
  assert.ok(lr.some((e) => e.book === '六壬大全' && e.chapter?.includes('毕法赋') && e.quote.includes('两蛇夹墓多凶危')));
  assert.ok(lr.some((e) => e.book === '六壬大全' && e.chapter?.includes('毕法赋') && e.quote.includes('我求彼事干传支')));

  const xk = selectXuankongClassics([8], { includeZangshu: true });
  assert.ok(xk.some((e) => e.book === '葬书' && e.textType === 'verbatim' && e.quote.includes('气乘风则散，界水则止')));

  const wy = selectWuyunClassics(['五运平气']);
  assert.equal(wy.length, 1);
  assert.equal(wy[0].textType, 'verbatim');
  assert.equal(resolveClassicProvenanceTier(wy[0]), 'verbatim');
  assert.match(wy[0].quote, /木曰敷和.*水曰静顺/);
});

test('P2.1：紫微三大争议口径开关（庙旺表、辛年魁钺、天伤天使）精确生效且向后兼容', async () => {
  // 1. 庙旺表口径差异
  assert.equal(getStarBrightness('文曲', 4, 'default'), '陷');
  assert.equal(getStarBrightness('文曲', 4, 'quanshu'), '庙');
  assert.equal(getStarBrightness('文曲', 4, 'zhongzhou'), '陷');
  assert.equal(getStarBrightness('文昌', 1, 'zhongzhou'), '平');
  assert.equal(getStarBrightness('紫微', 0, 'quanshu'), '庙');

  // 2. 辛年魁钺异说
  const defaultXin = getKuiYueIndex('辛', 'default');
  const quanshuXin = getKuiYueIndex('辛', 'quanshu');
  assert.equal(defaultXin.kuiIndex, quanshuXin.yueIndex);
  assert.equal(defaultXin.yueIndex, quanshuXin.kuiIndex);

  // 3. 天伤天使阴男阳女互换开关
  const fixedOpposite = getTianshiTianshangIndex('男', '丑', 0, 'default', 'fixed');
  const zhongzhouOpposite = getTianshiTianshangIndex('男', '丑', 0, 'default', 'zhongzhou');
  assert.equal(fixedOpposite.tianshangIndex, zhongzhouOpposite.tianshiIndex);
  assert.equal(fixedOpposite.tianshiIndex, zhongzhouOpposite.tianshangIndex);

  // 4. 完整 calculate + reprompt 链路验证
  const resQuanshu: any = await calculate('ziwei', {
    birth: sampleSolarBirth,
    gender: 'female',
    question: '命盘格局评估',
    rules: {
      brightnessSchool: 'quanshu',
      kuiYueMode: 'quanshu',
      shangShiMode: 'zhongzhou',
    },
  });
  assert.equal(resQuanshu.data.basis.rules.brightnessSchool, 'quanshu');
  assert.equal(resQuanshu.data.basis.rules.kuiYueMode, 'quanshu');
  assert.equal(resQuanshu.data.basis.rules.shangShiMode, 'zhongzhou');
  assert.match(resQuanshu.prompt.text, /《全书》庙旺口径/);
  assert.match(resQuanshu.prompt.text, /《全书》辛年魁寅钺午/);
  assert.match(resQuanshu.prompt.text, /伤使阴男阳女互换/);

  // 验证辛未年：天魁在寅(index 0)、天钺在午(index 4)
  const yinPalace = resQuanshu.data.natal.palaces[0];
  const wuPalace = resQuanshu.data.natal.palaces[4];
  assert.ok(yinPalace.minorStars.some((s: any) => s.name === '天魁'));
  assert.ok(wuPalace.minorStars.some((s: any) => s.name === '天钺'));

  const follow = await reprompt({
    method: 'ziwei',
    result: JSON.parse(JSON.stringify(resQuanshu)),
    question: '再看事业',
  });
  assert.match(follow.prompt.text, /《全书》庙旺口径/);
});

test('P2.2：西洋星盘埃及界/托勒密界与福点分昼夜/恒定昼式切换（含缓存隔离与 reprompt）', async () => {
  // 白羊 13°（6°–14°）：埃及界 mercury，托勒密界 venus
  assert.equal(classicalRulersAt(13, true, 'egyptian').term, 'mercury');
  assert.equal(classicalRulersAt(13, true, 'ptolemaic').term, 'venus');
  // 金牛 25°（lon = 55）：埃及界 saturn(22..27)，托勒密界 mars(24..30)
  assert.equal(classicalRulersAt(55, true, 'egyptian').term, 'saturn');
  assert.equal(classicalRulersAt(55, true, 'ptolemaic').term, 'mars');

  const baseNight: any = await calculate('astrolabe', {
    birth: nightAstroBirth,
    question: '命主福点与界主星',
  });
  assert.equal(baseNight.data.basis.dayChart, false);
  const baseFortuneLon = baseNight.data.derived.find((p: any) => p.id === 'fortune')!.longitude;

  // 同一个出生时刻连续用不同 lotOfFortuneMode 调用，检验 WeakMap 缓存不串味
  const ptolemyNight: any = await calculate('astrolabe', {
    birth: nightAstroBirth,
    question: '切换托勒密界与恒定昼式福点',
    options: { termsMode: 'ptolemaic', lotOfFortuneMode: 'ptolemy-constant' },
  });
  const ptolemyFortuneLon = ptolemyNight.data.derived.find((p: any) => p.id === 'fortune')!.longitude;
  assert.notEqual(ptolemyFortuneLon, baseFortuneLon);
  assert.match(ptolemyNight.prompt.text, /托勒密界/);
  assert.match(ptolemyNight.prompt.text, /恒定昼式福点/);

  // 再次用默认参数调用，确认未被污染
  const baseNightAgain: any = await calculate('astrolabe', {
    birth: nightAstroBirth,
    question: '恢复默认核验',
  });
  assert.equal(baseNightAgain.data.derived.find((p: any) => p.id === 'fortune')!.longitude, baseFortuneLon);

  const follow = await reprompt({
    method: 'astrolabe',
    result: JSON.parse(JSON.stringify(ptolemyNight)),
    question: '再核福点',
  });
  assert.match(follow.prompt.text, /恒定昼式福点/);
});

test('P2.3：卢恩历史无逆位口径开关（全24符禁逆位、拒绝手工逆位、默认快照兼容）', async () => {
  const defaultRes: any = await calculate('runes', {
    question: '默认模式快照字段不变',
    runes: { spread: 'single', manualRunes: [{ id: 'fehu', reversed: true }] },
  });
  assert.equal('orientationMode' in defaultRes.data, false);
  assert.equal(defaultRes.data.allowReversed, true);
  assert.equal(defaultRes.data.drawn[0].reversed, true);

  const histRes: any = await calculate('runes', {
    question: '历史纯正位推演',
    runes: { spread: 'nine', orientationMode: 'historical-upright' },
  });
  assert.equal(histRes.data.allowReversed, false);
  assert.equal(histRes.data.orientationMode, 'historical-upright');
  assert.ok(histRes.data.drawn.every((d: any) => d.reversed === false));
  assert.match(histRes.prompt.text, /历史无逆位口径/);

  await assert.rejects(
    () =>
      calculate('runes', {
        question: '手工逆位在历史模式须拦截',
        runes: {
          spread: 'single',
          orientationMode: 'historical-upright',
          manualRunes: [{ id: 'fehu', reversed: true }],
        },
      }),
    /禁止逆位/,
  );

  const follow = await reprompt({
    method: 'runes',
    result: JSON.parse(JSON.stringify(histRes)),
    question: '续问整体符阵',
  });
  assert.match(follow.prompt.text, /历史无逆位口径/);
});

test('设置导出：卜卦/双人西占透传、全局规则归一化与自动注入、表单默认值与覆盖优先级', async () => {
  const {
    applyGlobalRulesToPayload,
    DEFAULT_GLOBAL_RULES,
    normalizeGlobalRules,
  } = await import('../../src/web/web-settings');
  const { GLOBAL_RULE_SECTIONS } = await import('../../src/web/web-settings-ui');

  // 1. 卜卦支持 horary.termsMode 并影响界主星得分与 reprompt 防篡改（2026-01-01 木星在巨蟹 21°21'：埃及界为木星得+2，托勒密界为金星得0）
  const horaryEq: any = await calculate('horary', {
    question: '合作成败',
    divinationTime: '2026-01-01T10:30:00+08:00',
    horary: { latitude: 31.23, longitude: 121.47, quesitedHouse: 7 },
  });
  const horaryPt: any = await calculate('horary', {
    question: '合作成败',
    divinationTime: '2026-01-01T10:30:00+08:00',
    horary: { latitude: 31.23, longitude: 121.47, quesitedHouse: 7, termsMode: 'ptolemaic' },
  });
  assert.equal(horaryEq.data.input.horary.termsMode, undefined);
  assert.equal(horaryPt.data.input.horary.termsMode, 'ptolemaic');
  assert.equal(horaryEq.data.planets.jupiter.dignityBreakdown.term, 2);
  assert.equal(horaryPt.data.planets.jupiter.dignityBreakdown.term, 0);
  assert.match(horaryPt.prompt.text, /托勒密界/);
  const tamperedHorary = JSON.parse(JSON.stringify(horaryPt));
  tamperedHorary.data.input.horary.termsMode = 'egyptian';
  await assert.rejects(() =>
    reprompt({
      method: 'horary',
      result: tamperedHorary,
      question: '再核',
    }),
  );
  const horaryFollow = await reprompt({
    method: 'horary',
    result: JSON.parse(JSON.stringify(horaryPt)),
    question: '再核',
  });
  assert.match(horaryFollow.prompt.text, /托勒密界/);

  // 2. 西洋双盘支持 options.termsMode / lotOfFortuneMode，并在夜盘福点上生效
  const synDefault: any = await calculate('astrolabe-synastry', {
    person1: nightAstroBirth,
    person2: nightAstroBirth,
    question: '双盘契合',
  });
  const synPtolemy: any = await calculate('astrolabe-synastry', {
    person1: nightAstroBirth,
    person2: nightAstroBirth,
    question: '双盘契合',
    options: { termsMode: 'ptolemaic', lotOfFortuneMode: 'ptolemy-constant' },
  });
  assert.notEqual(
    synPtolemy.data.charts.person1.derived.find((p: any) => p.id === 'fortune')!.longitude,
    synDefault.data.charts.person1.derived.find((p: any) => p.id === 'fortune')!.longitude,
  );
  assert.match(synPtolemy.prompt.text, /托勒密界；恒定昼式福点/);
  const synFollow = await reprompt({
    method: 'astrolabe-synastry',
    result: JSON.parse(JSON.stringify(synPtolemy)),
    question: '再看双盘',
  });
  assert.match(synFollow.prompt.text, /恒定昼式福点/);

  // 3. 全局设置面板已全部注册 5 项流派下拉项 + 归一化默认值 + 非法值回退
  const sectionFieldKeys = new Set(GLOBAL_RULE_SECTIONS.flatMap((s) => s.fields.map((f) => `${f.group}.${f.key}`)));
  for (const expectedKey of [
    'ziwei.brightnessSchool',
    'ziwei.kuiYueMode',
    'ziwei.shangShiMode',
    'astro.termsMode',
    'astro.lotOfFortuneMode',
  ]) {
    assert.ok(sectionFieldKeys.has(expectedKey), `设置界面缺少 ${expectedKey}`);
  }
  assert.equal(DEFAULT_GLOBAL_RULES.ziwei.brightnessSchool, 'default');
  assert.equal(DEFAULT_GLOBAL_RULES.ziwei.kuiYueMode, 'default');
  assert.equal(DEFAULT_GLOBAL_RULES.ziwei.shangShiMode, 'auto');
  assert.equal(DEFAULT_GLOBAL_RULES.astro.termsMode, 'egyptian');
  assert.equal(DEFAULT_GLOBAL_RULES.astro.lotOfFortuneMode, 'sect-reversed');
  assert.equal(DEFAULT_GLOBAL_RULES.casting.runesOrientationMode, 'modern-reversal');

  const invalidNormalized = normalizeGlobalRules({
    ziwei: { brightnessSchool: 'unknown', kuiYueMode: 'bad', shangShiMode: 'bad' },
    astro: { termsMode: 'bad', lotOfFortuneMode: 'bad' },
    casting: { runesOrientationMode: 'bad' },
  });
  assert.equal(invalidNormalized.ziwei.brightnessSchool, 'default');
  assert.equal(invalidNormalized.ziwei.kuiYueMode, 'default');
  assert.equal(invalidNormalized.ziwei.shangShiMode, 'auto');
  assert.equal(invalidNormalized.astro.termsMode, 'egyptian');
  assert.equal(invalidNormalized.astro.lotOfFortuneMode, 'sect-reversed');
  assert.equal(invalidNormalized.casting.runesOrientationMode, 'modern-reversal');

  // 4. applyGlobalRulesToPayload 自动注入且不覆盖显式值，也不把 houseSystem/lotOfFortuneMode 漏给 horary
  const custom = normalizeGlobalRules({
    ziwei: { brightnessSchool: 'quanshu', kuiYueMode: 'quanshu', shangShiMode: 'zhongzhou' },
    astro: { houseSystem: 'whole_sign', termsMode: 'ptolemaic', lotOfFortuneMode: 'ptolemy-constant' },
    casting: { runesOrientationMode: 'historical-upright' },
  });

  const zwInjected = applyGlobalRulesToPayload('ziwei', { birth: sampleSolarBirth, gender: 'female', question: '总论' }, false, custom) as any;
  assert.equal(zwInjected.rules.brightnessSchool, 'quanshu');
  assert.equal(zwInjected.rules.kuiYueMode, 'quanshu');
  assert.equal(zwInjected.rules.shangShiMode, 'zhongzhou');

  const mingluInjected = applyGlobalRulesToPayload('minglu', { question: '合参', birth: sampleSolarBirth }, false, custom) as any;
  assert.equal(mingluInjected.ziweiRules.brightnessSchool, 'quanshu');
  assert.equal(mingluInjected.astroOptions.termsMode, 'ptolemaic');
  assert.equal(mingluInjected.astroOptions.lotOfFortuneMode, 'ptolemy-constant');

  const horaryInjected = applyGlobalRulesToPayload('horary', { question: '卜卦' }, false, custom) as any;
  assert.equal(horaryInjected.horary.termsMode, 'ptolemaic');
  assert.equal('houseSystem' in horaryInjected.horary, false);
  assert.equal('lotOfFortuneMode' in horaryInjected.horary, false);

  const runesInjected = applyGlobalRulesToPayload('runes', { question: '卢恩' }, false, custom) as any;
  assert.equal(runesInjected.runes.orientationMode, 'historical-upright');

  // 显式手工或 allowReversed=true 不被全局 historical-upright 覆盖
  const runesExplicit = applyGlobalRulesToPayload('runes', { question: '卢恩', runes: { allowReversed: true } }, false, custom) as any;
  assert.equal(runesExplicit.runes.orientationMode, undefined);
});
