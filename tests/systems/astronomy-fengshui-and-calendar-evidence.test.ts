import assert from 'node:assert/strict';
import test from 'node:test';
import { SolarDay } from 'tyme4ts';
import { calculate } from '../../src/core';
import { selectQizhengClassics } from '../../src/systems/classics/qizheng';
import { selectBazhaiClassics, selectXuankongClassics } from '../../src/systems/classics/fengshui';
import { selectAlmanacClassics } from '../../src/systems/classics/almanac';
import { selectWuyunClassics } from '../../src/systems/classics/wuyun';
import { selectHuangjiClassics } from '../../src/systems/classics/huangji';
import { isPublishableClassicExcerpt } from '../../src/systems/classics/types';
import { ascendantLongitude, sampleLongitudes } from '../../src/systems/qizheng/positions';
import { scanPeriodEvents } from '../../src/systems/qizheng/period-events';
import { qizhengEnNan } from '../../src/systems/qizheng/tradition';
import { calculateFirdaria } from '../../src/systems/astrology/firdaria';
import { solarNoons } from '../../src/systems/astronomy/solar-noon';
import { calculateXuanKongPlate, solarTermYearCandidates } from '../../src/systems/xuankong/foundation';
import { detectXuankongCombinations } from '../../src/systems/xuankong/combinations';
import { getAlmanacDayGods, getAlmanacSolarDayGods } from '../../src/systems/almanac/gods';
import { evaluateBaziElementMatch } from '../../src/systems/almanac/screening';
import { calculateWuyunLiuqi, formatWuyunLiuqiFacts } from '../../src/systems/wuyun/index';
import { resolveCalendar } from '../../src/systems/huangji/datetime';
import { evaluateHuangjiEraTrend } from '../../src/systems/huangji/trend';
import { calculateStandardHuangjiForecast } from '../../src/systems/huangji/standard';
import { resolveCivilTime } from '../../src/systems/shared/civil-time';

test('Wave 3A 七政四余、西洋星盘、天文历算与古籍修复', async () => {
  // 1. 十干化曜全表修复（甲干天禄火、天暗孛、天囚计、天权罗，不含太阳）
  const qzRes: any = await calculate('qizheng', {
    question: '看看命主格局与余奴关系',
    birth: { year: 1994, month: 5, day: 15, hour: 12, minute: 0, second: 0, latitude: 31.23, longitude: 121.47, timezone: 8 },
    prompt: { includeClassics: true },
  });
  assert.match(qzRes.prompt.text, /天禄（爵禄主）＝火星[^。\n]*、天暗（暗昧耗）＝月孛/);
  assert.match(qzRes.prompt.text, /天囚（羁绊困）＝计都[^。\n]*、天权（威权柄）＝罗睺/);
  assert.doesNotMatch(qzRes.prompt.text, /生年（[^）]+）十干化曜：[^。\n]*太阳/);

  // 2. nodeModel: 'mean' 周期采样与扫描一致，不报罗睺停逆，otherBodies 含计都与紫炁
  const ts = Date.UTC(2025, 0, 1, 0, 0, 0);
  const meanSample = sampleLongitudes(ts, ['罗睺(火余)', '计都(土余)'], { nodeModel: 'mean' });
  const trueSample = sampleLongitudes(ts, ['罗睺(火余)', '计都(土余)'], { nodeModel: 'true' });
  assert.notEqual(meanSample[0].longitude, trueSample[0].longitude);
  const palaces = [...'戌酉申未午巳辰卯寅丑子亥'].map((signBranch, signIndex) => ({
    palace: `宫${signIndex}`,
    signIndex,
    signBranch,
  }));
  const meanEvents = scanPeriodEvents({
    startUtcMs: Date.UTC(2025, 0, 1),
    endUtcMs: Date.UTC(2025, 6, 1),
    mode: 'monthly',
    timezone: 8,
    nodeModel: 'mean',
    natalStars: [{ name: '太阳', longitude: 280 }],
    palaces,
  });
  assert.ok(meanEvents.movingStars.includes('计都(土余)'));
  assert.ok(meanEvents.movingStars.includes('紫炁(木余)'));
  assert.equal(
    meanEvents.events.some((e) => e.kind === '停逆' && (e.movingStar === '罗睺(火余)' || e.movingStar === '计都(土余)')),
    false,
  );

  // 3. 恩难仇用显式检出同五行余奴（木命见紫炁）
  const enNanWood = qizhengEnNan({
    daylight: true,
    mingZhu: '木',
    stars: [{ name: '岁星(木)', longitude: 10 }, { name: '紫炁(木余)', longitude: 12 }],
    aspects: [],
  });
  assert.deepEqual(enNanWood.yuNuStars, ['紫炁']);

  // 4. ascendantLongitude 与 solarNoons 极区边界防护
  assert.throws(() => ascendantLongitude(ts, 90, 120), /极点/);
  assert.throws(() => solarNoons(ts, ts + 86_400_000, -90, 120, 8), /极点/);

  // 5. selectQizhengClassics 支持 岁星(木)/镇星(土)/辰星(水) 别名并输出已核《星学大成》verbatim
  const qzClassics = selectQizhengClassics(['岁星(木)', '镇星(土)', '辰星(水)', '罗睺(火余)']);
  assert.equal(qzClassics.length, 4);
  assert.equal(qzClassics.slice(0, 3).every((c) => c.textType === 'verbatim' && c.provenance?.status === 'verified'), true);
  assert.equal(qzClassics[3]?.textType, 'paraphrase');

  // 6. Firdaria 支持 bonatti 夜盘口径并输出副限起止岁数
  const bonattiNight = calculateFirdaria('1990-05-15T14:30:00Z', '2031-05-15T14:30:00Z', false, 'bonatti');
  assert.ok(bonattiNight);
  assert.equal(bonattiNight.majorRuler, '北交点');
  const alBiruniNight = calculateFirdaria('1990-05-15T14:30:00Z', '2031-05-15T14:30:00Z', false, 'al-biruni');
  assert.ok(alBiruniNight);
  assert.equal(alBiruniNight.majorRuler, '太阳');
  assert.ok(typeof alBiruniNight.subStartAge === 'number' && typeof alBiruniNight.subEndAge === 'number');
});

test('Wave 3B 八宅、玄空、阳宅合参、黄历与古籍修复', async () => {
  // 1. 乾/兑宅伏位不误判为吉星受泄克，双候选命卦均列出指引，无宿命医疗断言
  const bzRes: any = await calculate('bazhai', {
    question: '看看命宅配合',
    person: { kind: 'birth', year: 1990, month: 2, day: 4, gender: 'male' },
    house: { kind: 'mountain', sitMountain: '乾' },
    prompt: { includeClassics: true },
  });
  assert.match(bzRes.prompt.text, /名虽木克实作本宫归位纯气/);
  assert.match(bzRes.prompt.text, /1989年命卦|1990年命卦/);
  assert.doesNotMatch(bzRes.prompt.text, /意外伤病|肠胃水厄|病者尤为适宜/);
  assert.match(bzRes.prompt.text, /《阳宅十书·卷一·论宅外形第一》.*原典节录：「/);

  // 2. 玄空：6运/4运全盘伏吟阻断假打劫；cross-yun 7运卯山酉向至9运触发向星入囚；全盘反吟阻断假打劫；1884年带月日正常排盘
  const plate4Qian = calculateXuanKongPlate(1930, '乾', '下卦', 9);
  const daJieFuYin = plate4Qian.combinations.find((c) => c.name === '七星假打劫');
  assert.ok(daJieFuYin);
  assert.equal(daJieFuYin.kind, 'inauspicious');
  assert.match(daJieFuYin.note, /全盘伏吟/);

  const plate7Mao = calculateXuanKongPlate(1990, '卯', '下卦', 9);
  assert.ok(plate7Mao.combinations.some((c) => c.name === '向星入囚'));

  const plate7Wu = calculateXuanKongPlate(1990, '午', '下卦', 7);
  const syntheticFanYinPalaces = plate7Wu.palaces.map((p) => ({ ...p, mountain: 10 - p.earth }));
  const fanYinCombs = detectXuankongCombinations(7, '双星到向', 'kan', syntheticFanYinPalaces, 7);
  const daJieFanYin = fanYinCombs.find((c) => c.name === '七星假打劫');
  assert.ok(daJieFanYin);
  assert.equal(daJieFanYin.kind, 'inauspicious');
  assert.match(daJieFanYin.note, /全盘反吟/);

  assert.deepEqual(solarTermYearCandidates({ year: 1884, month: 5, day: 1 }), {
    years: [1884],
    status: '已核定',
  });
  assert.equal(calculateXuanKongPlate(1884, '子', '下卦').period.yun, 2);

  const xk1904: any = await calculate('xuankong', {
    question: '评估老宅运势',
    construction: { year: 1904, month: 5, day: 1 },
    orientation: { kind: 'mountain', sitMountain: '子' },
    prompt: { includeClassics: true },
  });
  assert.equal(xk1904.data.charts[0].period.yun, 3);
  assert.match(xk1904.prompt.text, /《青囊奥语.*原典节录：「/);

  // 3. residential 人宅异组冲突不再误进同向叠加吉位
  const resMixed: any = await calculate('residential', {
    question: '八宅与玄空合参',
    person: { kind: 'gua', mingGua: '坎' },
    orientation: { kind: 'mountain', sitMountain: '乾' },
    construction: { year: 2024, month: 6, day: 1 },
  });
  assert.match(resMixed.prompt.text, /同向叠加吉位：无八宅与玄空同向纯净吉位/);
  assert.match(resMixed.prompt.text, /人宅异组冲突/);

  // 4. 黄历：四仲月天德/天德合、动态四绝/岁破、多人八字防抵消及《协纪》卷三/五/三十三
  const maoMonthGods = getAlmanacDayGods('丁卯', '甲申');
  assert.ok(maoMonthGods.some((g) => g.name === '天德'));
  const maoHeGods = getAlmanacDayGods('丁卯', '乙巳');
  assert.ok(maoHeGods.some((g) => g.name === '天德合'));
  const liChunEve = getAlmanacSolarDayGods(SolarDay.fromYmd(2026, 2, 3));
  assert.ok(liChunEve.some((g) => g.name === '四绝'));
  const suiPoDay = getAlmanacSolarDayGods(SolarDay.fromYmd(2026, 2, 7)); // 丙午年壬子日（子午岁破）
  assert.ok(suiPoDay.some((g) => g.name === '岁破'));

  const mixedBazi = evaluateBaziElementMatch('甲寅', [
    {
      name: '甲方',
      relationsByBranch: [],
      baziUsefulGod: { favorable: ['木'], primaryUnfavorable: [], unfavorable: [] },
    } as any,
    {
      name: '乙方',
      relationsByBranch: [],
      baziUsefulGod: { favorable: [], primaryUnfavorable: ['木'], unfavorable: ['木'] },
    } as any,
  ]);
  assert.ok(mixedBazi);
  assert.equal(mixedBazi.hasPrimaryUnfavorable, true);
  assert.ok(mixedBazi.scoreDelta < 0);

  const almClassics = selectAlmanacClassics(['成'], { gods: ['天德', '岁破'] });
  assert.ok(almClassics.some((c) => c.book === '钦定协纪辨方书' && c.chapter?.includes('卷五') && c.textType === 'verbatim'));
  assert.ok(almClassics.some((c) => c.book === '钦定协纪辨方书' && c.chapter?.includes('卷三') && c.textType === 'verbatim'));
  assert.equal(
    selectBazhaiClassics(['生气']).some((c) => c.textType === 'verbatim'),
    true,
  );
  assert.equal(
    selectXuankongClassics([9], { isSubstitutePlate: true }).filter((c) => c.textType === 'verbatim').length,
    4,
  );
});

test('Wave 3C 五运六气、皇极经世与古籍修复', async () => {
  // 1. 甲辰年(2024)客运「重角羽」：四运太角、五运少徵；四间气提示；在泉资助参考
  const wy2024 = calculateWuyunLiuqi({ year: 2024 });
  assert.equal(wy2024.movementSteps[3].guestMovement.toneName, '太角');
  assert.equal(wy2024.movementSteps[4].guestMovement.toneName, '少徵');
  const wyFacts = formatWuyunLiuqiFacts(wy2024);
  assert.match(wyFacts, /在泉左间/);
  assert.match(wyFacts, /司天右间/);

  const wyDingChou = calculateWuyunLiuqi({ yearGanZhi: '丁丑' });
  assert.ok(wyDingChou.pathomechanism.pingQiConditions.some((c) => c.includes('在泉资助参考')));

  // 契约红线：少阴君火司天 与 厥阴风木在泉 仍保持 pending/unverified
  const lockedWuyun = selectWuyunClassics(['少阴君火司天', '厥阴风木在泉']);
  assert.equal(lockedWuyun.every((e) => e.textType === 'pending' && e.provenance?.status === 'unverified' && !isPublishableClassicExcerpt(e)), true);

  // 2. 皇极经世：夬卦极盛防变、公元1年初清晰边界报错、LMT容差、观物外篇下 verbatim
  const guaForecast = calculateStandardHuangjiForecast(1943); // 核查夬或用已知夬卦年份推算
  const trendFromGuai = evaluateHuangjiEraTrend({
    ...guaForecast,
    hexagrams: {
      ...guaForecast.hexagrams,
      annual: {
        ...guaForecast.hexagrams.annual,
        id: 43,
        name: '泽天夬',
        shortName: '夬',
        upper: '兑',
        lower: '乾',
      },
    },
  });
  assert.equal(trendFromGuai.phase, '极盛防变');

  assert.throws(() => resolveCalendar(new Date('0001-01-03T12:00:00Z')), /公元 1 年小寒起/);

  const lmtResolved = resolveCivilTime({
    year: 1890,
    month: 6,
    day: 15,
    hour: 12,
    minute: 0,
    second: 0,
    timezone: 8.0953,
    timeZoneId: 'Asia/Shanghai',
  });
  assert.ok(Number.isFinite(lmtResolved.utcTimestamp));

  const hjDatetime: any = await calculate('huangji-jingshi', {
    question: '节气时段如何',
    currentTime: '2025-01-01T00:00:00Z',
    huangji: { mode: 'datetime', date: '2026-08-24T15:30:00+08:00' },
    prompt: { includeClassics: true },
  });
  assert.match(hjDatetime.prompt.text, /《皇极经世书·卷十四·观物外篇下》/);

  const hjCoord: any = await calculate('huangji-jingshi', {
    question: '周期坐标如何',
    currentTime: '2025-01-01T00:00:00Z',
    huangji: { mode: 'coordinate', epochYear: 500, elapsedYears: 360 },
    prompt: { includeClassics: true },
  });
  assert.doesNotMatch(hjCoord.prompt.text, /年 · 经世层次/);
  assert.equal(selectHuangjiClassics(['元', '观物外篇']).every((e) => e.textType === 'verbatim'), true);
});
