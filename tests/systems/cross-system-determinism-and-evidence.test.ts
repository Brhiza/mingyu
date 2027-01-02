import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { calculate, reprompt, calculate as calculateMethod, inputSchemas } from '../../src/core';
import { webExamples as methodExamples } from '../../src/web/web-examples';
import { detectBaziSpecialPatterns, formatBaziSpecialPatterns } from '../../src/systems/bazi/special-patterns';
import { type BaziPillar, buildPillarFacts } from '../../src/systems/bazi/pillars';
import { getBranchWuxing, getHiddenStems, getStemWuxing, getTenStar, getLifeStage } from '../../src/systems/ganzhi-foundation';
import { scoreLocalMethodHistory } from '../../src/router-model/local-preferences';
import { recommendMethods, resetLocalRouterPreferences, recordLocalRouterMethodChoice, loadLocalRouterPreferences } from '../../src/router-model/index';
import {
  activateWebAiProfile,
  deleteWebAiProfile,
  diagnoseWebAiConnection,
  loadWebAiProfiles,
  readWebAiConfig,
  saveWebAiProfile,
  WEB_AI_STORAGE_KEYS,
} from '../../src/web/web-ai';
import { parsePromptBlocks } from '../../src/prompt/prompt-blocks';
import { distillPromptForBrief, splitPromptIntoSystemAndUser } from '../../src/prompt/prompt-profile';
import { buildAstrolabeSynastryTopicBlock } from '../../src/systems/astrolabe/synastry-topic';
import { buildAstrolabeTopicFocusBlock } from '../../src/systems/astrolabe/topic-focus';
import { getFortuneCalendar } from '../../src/systems/fortune/calendar';
import { scoreBazi } from '../../src/systems/fortune/scoring/bazi';
import { buildFortuneOverview } from '../../src/systems/fortune/scoring/overview';
import { createScoreState } from '../../src/systems/fortune/scoring/state';
import { buildFortuneTopicLens } from '../../src/systems/fortune/topic-focus';
import { buildCrossTopicMatrix, buildMultiHecanTopicFocus, resolveHecanIsMinor } from '../../src/systems/hecan/evidence';
import { assembleFullHecanResult } from '../../src/systems/hecan/assemble';
import { buildJinkoujueTopicFocusBlock } from '../../src/systems/jinkoujue/topic-focus';
import { buildLiurenTopicFocusBlock } from '../../src/systems/liuren/topic-focus';
import { buildMayaTopicFocusBlock } from '../../src/systems/maya/topic-focus';
import { computeMinglu } from '../../src/systems/minglu/chart-cache';
import { computeBirthClockSplitNotice } from '../../src/systems/minglu/chapter-trimmer';
import { buildMingluQuestionTopicLens } from '../../src/systems/minglu/topic-synthesis';
import { civilYmdFromIso, hasMinorTextCue, isMinorAge } from '../../src/systems/minor-guard';
import { buildChineseNameTopicFocus, buildChineseNamingTopicFocus } from '../../src/systems/naming/topic-focus';
import { isGenericOverviewOnly, parseQuestionContext, stripNegatedClauses } from '../../src/systems/question-context';
import { buildQizhengTopicFocusBlock } from '../../src/systems/qizheng/topic-focus';
import { buildResidentialTopicFocus } from '../../src/systems/residential/topic-focus';
import { buildSuyaoTopicFocusBlock } from '../../src/systems/suyao/topic-focus';
import { buildVedicTopicFocusBlock } from '../../src/systems/vedic/topic-focus';
import { resolveZiweiAgeInfo, resolveZiweiFocusContext } from '../../src/systems/ziwei/rules-and-boundary';
import { buildZiweiTopicFocusBlock, GENERIC_ZIWEI_TOPICS } from '../../src/systems/ziwei/topic-focus';
import { analyzeQimenPatternRelations, formatQimenPatternRelations } from '../../src/systems/qimen/patterns';
import { analyzeMagneticChainRelations, numberEnergy } from '../../src/systems/number-energy';
import { calculateAstroZodiacalReleasing, computeLoosingOfBondTimeline } from '../../src/systems/astrology/advanced';
import { houseAt } from '../../src/systems/astrology/geometry';
import { normalizeLongitude, shortestArcDegrees, zodiacSignIndex } from '../../src/systems/astronomy/circle-math';
import { timestampToJulianDay } from '../../src/systems/astronomy/ephemeris';
import { calculateQizhengData } from '../../src/systems/qizheng';
import { createQizhengMoonPhaseCalculator, qizhengMoonPhase } from '../../src/systems/qizheng/moon-phase';
import { calculateShadbala } from '../../src/systems/vedic/shadbala';
import { loadStaticDataset } from '../../src/systems/static-data-loader';
import { type StaticDatasetLoader, type StaticDatasetName } from '../../src/data/loaders/static-data';
import { buildZiweiAstrolabe, buildZiweiHoroscope } from '../../src/systems/ziwei/chart';
import { getAdjectiveStars } from '../../src/systems/ziwei/stars';
import { parseSolarDate } from '../../src/systems/ziwei/calendar';
import { buildUsefulBaseline } from '../../src/systems/bazi/useful-baseline';
import { buildUsefulStrategy } from '../../src/systems/bazi/useful-strategy';
import { buildPatternPaths } from '../../src/systems/bazi/pattern-paths';
import { evaluateTaiyiConditions } from '../../src/systems/taiyi/conditions';
import { alignBaziZiweiCharts } from '../../src/systems/bazi-ziwei-alignment';
import type { BaziZiweiData } from '../../src/systems/bazi-ziwei';
import { evaluateGuiRenCorroboration } from '../../src/systems/bazi-ziwei-corroboration';
import { buildZiweiSynastryFlyingBalance } from '../../src/systems/ziwei-synastry';
import { SolarTerm } from 'tyme4ts';
import { type z } from 'zod';
import { type baziIndependent } from '../../src/systems/bazi';
import { type baziReverse } from '../../src/systems/bazi-reverse';
import { type fortune } from '../../src/systems/fortune';
import { type liuyao } from '../../src/systems/liuyao';
import { type LiuyaoData } from '../../src/systems/liuyao/types';
import { type qimen } from '../../src/systems/qimen';
import { type QimenData } from '../../src/systems/qimen/types';
import { type calculateSanshanShengbei } from '../../src/systems/sanshan-shengbei';
import { type suyao, calculateSuyaoData } from '../../src/systems/suyao';
import { type calculateXiaoliuren } from '../../src/systems/xiaoliuren';
import { type ziweiIndependent } from '../../src/systems/ziwei';
import { type zhouyi } from '../../src/systems/zhouyi';
import { suyaoInput } from '../../src/schemas/birth';
import { baziBirthRange } from '../../src/schemas/shared';
import { buildClimateCandidates, ensureClimateRulesLoaded } from '../../src/systems/bazi/climate';
import { termTimestamp } from '../../src/systems/bazi/season';
import { buildDayMasterStrength } from '../../src/systems/bazi/strength';
import { resolveBirthClock } from '../../src/systems/birth-time';
import { getQimenJuShu } from '../../src/systems/qimen/jushu';
import { randomContext } from '../../src/systems/random';
import { calculateWuyunLiuqi } from '../../src/systems/wuyun/index';
import { findHexagram } from '../../src/systems/zhouyi-text';

describe("cross system determinism and evidence", () => {
  function makePillar(gz: string, dayStem: string, isDay = false): BaziPillar {
    const gan = gz[0]!;
    const zhi = gz[1]!;
    return {
      ganZhi: gz,
      gan,
      zhi,
      stemElement: getStemWuxing(gan),
      branchElement: getBranchWuxing(zhi),
      stemYinYang: '阳',
      branchYinYang: '阳',
      tenGod: isDay ? '日主' : getTenStar(dayStem, gan),
      hiddenStems: getHiddenStems(zhi).map((stem, idx) => ({
        stem,
        role: idx === 0 ? ('本气' as const) : idx === 1 ? ('中气' as const) : ('余气' as const),
        tenGod: getTenStar(dayStem, stem),
      })),
      naYin: '',
      voidBranches: [],
      lifeStage: '',
      selfLifeStage: '',
    };
  }

  function makeFakePillars(year: string, month: string, day: string, hour: string) {
    const dayStem = day[0]!;
    return {
      year: makePillar(year, dayStem),
      month: makePillar(month, dayStem),
      day: makePillar(day, dayStem, true),
      hour: makePillar(hour, dayStem),
    };
  }

  function installMemoryLocalStorage() {
    const store = new Map<string, string>();
    const mockStorage = {
      getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
      setItem: (k: string, v: string) => {
        store.set(k, String(v));
      },
      removeItem: (k: string) => {
        store.delete(k);
      },
      clear: () => store.clear(),
    };
    const g = globalThis as unknown as { window?: Record<string, unknown> };
    const prevWindow = g.window;
    g.window = {
      localStorage: mockStorage,
      dispatchEvent: () => true,
    };
    return {
      store,
      restore: () => {
        if (prevWindow === undefined) delete g.window;
        else g.window = prevWindow;
      },
    };
  }

  test('八字特殊外格引擎精准识别两神成象/魁罡/金神/日贵/日禄归时/拱禄/六阴朝阳/井栏叉/壬骑龙背与破格反证', () => {
    // 1. 两神成象（木火通明）
    const muhuo = detectBaziSpecialPatterns(makeFakePillars('甲寅', '丙午', '甲午', '丙寅'));
    assert.ok(muhuo.some((m) => m.id === 'liang-shen-cheng-xiang' && m.name.includes('木火通明')));

    // 2. 魁罡格（庚辰日，见戌冲辰应报破格）
    const kuigangBroken = detectBaziSpecialPatterns(makeFakePillars('庚戌', '戊寅', '庚辰', '丙子'));
    const kg = kuigangBroken.find((m) => m.id === 'kui-gang');
    assert.ok(kg, '应识别庚辰魁罡格');
    assert.equal(kg.status, '成中有破');
    assert.ok(kg.breakingFactors.some((f) => f.includes('刑冲') || f.includes('官杀')));

    // 3. 金神格（乙丑时）
    const jinshen = detectBaziSpecialPatterns(makeFakePillars('甲午', '丙午', '甲寅', '乙丑'));
    assert.ok(jinshen.some((m) => m.id === 'jin-shen' && m.status === '条件成立'));

    // 4. 日贵格 + 拱禄格（丁未日丁未时？拱禄测试丁巳/丁未暗拱午）
    const gonglu = detectBaziSpecialPatterns(makeFakePillars('甲寅', '乙亥', '丁巳', '丁未'));
    const gl = gonglu.find((m) => m.id === 'gong-lu');
    assert.ok(gl && gl.name.includes('午'), '丁巳日丁未时应暗拱午禄');
    assert.equal(gl.status, '条件成立');

    // 拱禄遇填实破格
    const gongluFilled = detectBaziSpecialPatterns(makeFakePillars('甲午', '乙亥', '丁巳', '丁未'));
    const glf = gongluFilled.find((m) => m.id === 'gong-lu');
    assert.ok(glf && glf.status === '成中有破' && glf.breakingFactors.some((b) => b.includes('填实')));

    // 5. 日贵格（丁酉日）+ 日禄归时（甲日寅时）
    const rigui = detectBaziSpecialPatterns(makeFakePillars('甲子', '丙寅', '丁酉', '甲辰'));
    assert.ok(rigui.some((m) => m.id === 'ri-gui'));
    const rilu = detectBaziSpecialPatterns(makeFakePillars('乙丑', '己卯', '甲午', '丙寅'));
    assert.ok(rilu.some((m) => m.id === 'ri-lu-gui-shi'));

    // 6. 六阴朝阳（辛日戊子时）
    const liuyin = detectBaziSpecialPatterns(makeFakePillars('庚申', '己丑', '辛酉', '戊子'));
    assert.ok(liuyin.some((m) => m.id === 'liu-yin-zhao-yang' && m.status === '条件成立'));

    // 7. 井栏叉（庚日申子辰全无丙丁巳午）
    const jinglan = detectBaziSpecialPatterns(makeFakePillars('庚申', '戊子', '庚辰', '庚辰'));
    assert.ok(jinglan.some((m) => m.id === 'jing-lan-cha' && m.status === '条件成立'));

    // 8. 壬骑龙背（壬辰日多辰无戌）
    const renqi = detectBaziSpecialPatterns(makeFakePillars('壬辰', '甲辰', '壬辰', '甲辰'));
    assert.ok(renqi.some((m) => m.id === 'ren-qi-long-bei'));

    // 9. 普通平局不应强行套特殊外格
    const ordinary = detectBaziSpecialPatterns(makeFakePillars('乙丑', '己丑', '丙申', '戊戌'));
    assert.equal(ordinary.length, 0, `普通盘不应误命中外格，实际命中：${ordinary.map((x) => x.name).join(',')}`);
    assert.equal(formatBaziSpecialPatterns(ordinary), '');
  });

  test('奇门内外盘与四害核查、大六壬按题定类神、命录分体系独立对照与八字紫微专用互证均进入提示词', async () => {
    // 奇门内外盘与四害核查
    const qm = await calculate('qimen', {
      ...methodExamples.qimen,
      question: '这个合作项目什么时候能落地，对方靠谱吗？',
    });
    assert.ok(qm.prompt.text.includes('内外盘与节奏'), '奇门提示词应包含内外盘与节奏判定');
    assert.ok(qm.prompt.text.includes('四害核查'), '奇门提示词应包含九宫四害分级核查');

    // 大六壬按题自动定位类神天将
    const lr = await calculate('liuren', {
      ...methodExamples.liuren,
      prompt: undefined,
      question: '我今年跳槽换工作升职机会大吗？',
    });
    assert.ok(lr.prompt.text.includes('问事类神自动定位（事业职场）'), '大六壬提示词应按事业问题自动标出类神天将');

    // 命录不再使用跨体系硬编码投票共振，改为分体系独立呈现 + 同确切出生时刻八字×紫微专用结构化互证
    const ml = await calculate('minglu', {
      ...methodExamples.minglu,
      question: '请综合看看我的人生格局与事业财运走向。',
    });
    assert.ok(ml.prompt.text.includes('【跨体系同题合参对照（'), '命录应按同题并列呈现各体系独立盘面');
    assert.ok(ml.prompt.text.includes('【八字×紫微专用结构化互证（同确切出生时刻）】'), '命录确切时刻应保留八字×紫微专用结构化互证');
    assert.ok(ml.prompt.text.includes('无共同量纲（无法比较/依据不足）'), '命录应明确其他体系不作跨术数投票或共振打分');
    assert.equal(ml.prompt.text.includes('【跨体系自动共振与分歧核验】'), false, '不得再输出跨体系硬编码自动投票共振块');
  });

  test('端侧小模型 int8 量化推理正常且本机偏好学习严格有界并支持重置', async () => {
    const env = installMemoryLocalStorage();
    try {
      await resetLocalRouterPreferences();
      // 预热懒加载权重解码，避免并发测试冷启动波动
      recommendMethods({ query: '预热' });
      // 推理结果按问题缓存，计时必须使用不同输入。
      const samples = ['帮我看看近期整体走向和关键节点', '最近的工作变化会有什么影响', '今年人际关系有哪些转折']
        .map((query) => recommendMethods({ query }));
      const base = samples[0];
      assert.equal(base.recommendations.length, 3);
      const median = samples.map(({ latencyMs }) => latencyMs).sort((a, b) => a - b)[1];
      assert.ok(median < 20, `预热后推理耗时中位数 ${median} ms`);

      for (let i = 0; i < 6; i++) await recordLocalRouterMethodChoice('ziwei');
      const { counts } = loadLocalRouterPreferences();
      assert.equal(counts.ziwei, 6);
      assert.ok(scoreLocalMethodHistory('ziwei', counts) > 0);
      assert.equal(scoreLocalMethodHistory('ziwei', { ziwei: 50 }), 0.18);
      const explicit = recommendMethods({ query: '请帮我排奇门遁甲局' });
      assert.equal(explicit.recommendations[0]?.method, 'qimen', '明确点名术数不得被本地习惯覆盖');

      await resetLocalRouterPreferences();
      assert.deepEqual(loadLocalRouterPreferences().counts, {});
      const afterReset = recommendMethods({ query: '帮我看看近期整体走向和关键节点' });
      assert.equal(afterReset.recommendations[0]?.method, base.recommendations[0]?.method);
    } finally {
      env.restore();
    }
  });

  test('多组 API 配置平滑迁移、切换、删除与连通性中文诊断正常工作', async () => {
    const env = installMemoryLocalStorage();
    try {
      // 1. 模拟旧版单组配置，loadWebAiProfiles 应自动迁移为方案 1
      env.store.set(WEB_AI_STORAGE_KEYS.baseUrl, 'https://api.deepseek.com/v1');
      env.store.set(WEB_AI_STORAGE_KEYS.apiKey, 'sk-old');
      env.store.set(WEB_AI_STORAGE_KEYS.model, 'deepseek-chat');

      const seeded = loadWebAiProfiles();
      assert.equal(seeded.length, 1);
      assert.ok(seeded[0]!.name.includes('DeepSeek'));

      // 2. 新增第二组配置并切换
      const second = saveWebAiProfile({
        name: '本地 Ollama',
        baseUrl: 'http://localhost:11434/v1',
        apiKey: '',
        model: 'qwen2.5',
      });
      assert.equal(loadWebAiProfiles().length, 2);
      assert.equal(readWebAiConfig().model, 'qwen2.5');

      // 切回第一组
      activateWebAiProfile(seeded[0]!.id);
      assert.equal(readWebAiConfig().model, 'deepseek-chat');

      // 删除第二组
      const remaining = deleteWebAiProfile(second.id);
      assert.equal(remaining.length, 1);

      // 3. 连通性中文诊断（成功 / 401 / 402 / 404 / CORS）
      const okDiag = await diagnoseWebAiConnection(
        { baseUrl: 'https://api.example.com/v1', apiKey: 'sk-test', model: 'deepseek-chat' },
        async () =>
          new Response(JSON.stringify({ data: [{ id: 'deepseek-chat' }, { id: 'deepseek-reasoner' }] }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          }),
      );
      assert.equal(okDiag.ok, true);
      assert.equal(okDiag.modelFound, true);
      assert.ok(okDiag.message.includes('连通正常'));

      const authDiag = await diagnoseWebAiConnection(
        { baseUrl: 'https://api.example.com/v1', apiKey: 'bad', model: 'deepseek-chat' },
        async () => new Response('Unauthorized', { status: 401 }),
      );
      assert.equal(authDiag.ok, false);
      assert.ok(authDiag.message.includes('401'));

      const corsDiag = await diagnoseWebAiConnection(
        { baseUrl: 'https://api.example.com/v1', apiKey: '', model: 'deepseek-chat' },
        async () => {
          throw new TypeError('Failed to fetch');
        },
      );
      assert.equal(corsDiag.ok, false);
      assert.ok(corsDiag.message.includes('跨域'));
    } finally {
      env.restore();
    }
  });

  test('全方向术数确定性内核与局势要点完整覆盖（八字合并特殊格/紫微夹宫自化/六爻六壬应期/奇门主客链/全系局势要点）', async () => {
    // 1. 八字：不再单独输出【特殊外格与古法格局核验】，用神喜忌进入【局势要点】，不再含过时免责声明
    const baziRes = await calculate('bazi', methodExamples.bazi as any);
    assert.equal(baziRes.prompt.text.includes('【特殊外格与古法格局核验】'), false);
    assert.ok(baziRes.prompt.text.includes('【局势要点】'));
    assert.ok(baziRes.prompt.text.includes('用神喜忌：'));
    assert.equal(baziRes.prompt.text.includes('其他特殊格、完整格局成败、最终用神和具体事件应期尚未计算'), false);

    // 2. 紫微：默认输出【局势要点】与夹宫/空宫借星/自化核验（无需显式开 feixing 流派）
    const ziweiRes = await calculate('ziwei', methodExamples.ziwei as any);
    assert.ok(ziweiRes.prompt.text.includes('【局势要点】'));
    assert.ok(ziweiRes.prompt.text.includes('【空宫借星、夹宫与核心自化核验】'));

    // 3. 六爻与大六壬：均输出确定性应期地支候选窗
    const liuyaoRes = await calculate('liuyao', methodExamples.liuyao as any);
    assert.ok(liuyaoRes.prompt.text.includes('应期地支候选窗'));
    const liurenRes = await calculate('liuren', methodExamples.liuren as any);
    assert.ok(liurenRes.prompt.text.includes('应期地支候选窗'));

    // 4. 奇门遁甲：【事项用神落宫】带真实宫名与主客生克链
    const qimenRes = await calculate('qimen', {
      ...(methodExamples.qimen as any),
      question: '下个月跳槽求职顺利吗？',
    });
    assert.ok(qimenRes.prompt.text.includes('【事项用神落宫】'));
    assert.ok(qimenRes.prompt.text.includes('主客与用神生克链'));

    // 5. 星盘、七政、牌阵、风水、择吉、姓名、数字、小六壬、金口诀、太乙、五运、皇极、灵签、诸葛全部具备【局势要点】
    const methodsToVerify = [
      'astrolabe',
      'qizheng',
      'tarot',
      'lenormand',
      'xiaoliuren',
      'jinkoujue',
      'taiyi',
      'bazhai',
      'xuankong',
      'almanac',
      'chinese-name',
      'chinese-naming',
      'number-energy',
      'wuyun-liuqi',
      'huangji-jingshi',
      'ssgw',
      'zhuge',
    ] as const;
    for (const method of methodsToVerify) {
      const example = (methodExamples as Record<string, unknown>)[method];
      assert.ok(example, `缺少 ${method} 示例`);
      const res = await calculate(method as any, example as any);
      assert.ok(
        res.prompt.text.includes('【局势要点】'),
        `${method} 提示词缺少【局势要点】`,
      );
    }
  });

  test('11 项实测提示词质量修复回归核验（太乙/金口诀/七政/星盘/合盘置顶/聚合去重/运势）', async () => {
    const getSections = (text: string) => [...text.matchAll(/^【([^】]+)】/gm)].map((m) => m[1]);
    const getDigest = (text: string) => {
      const m = text.match(/【局势要点】\n([\s\S]*?)(?:\n\n【|$)/);
      return m ? m[1].trim() : '';
    };

    // 1. 太乙摘要包含局数、主算、客算、定算
    const taiyiRes = await calculate('taiyi', methodExamples.taiyi as any);
    const taiyiDigest = getDigest(taiyiRes.prompt.text);
    assert.match(taiyiDigest, /局.*主算\d+.*客算\d+.*定算\d+/);

    // 2. 金口诀摘要精炼，不抄长流程且无重复词
    const jkjRes = await calculate('jinkoujue', methodExamples.jinkoujue as any);
    const jkjDigest = getDigest(jkjRes.prompt.text);
    assert.ok(jkjDigest.includes('四位与发用：'));
    assert.equal(jkjDigest.includes('三阳一阴，三阳一阴'), false);
    assert.ok(jkjDigest.length < 180, `金口诀局势要点应精炼（实际 ${jkjDigest.length}）`);

    // 3. 七政最紧本命吊照不包含罗睺↔计都
    const qizhengRes = await calculate('qizheng', methodExamples.qizheng as any);
    const qzDigest = getDigest(qizhengRes.prompt.text);
    assert.equal(/罗睺[^；。\n]*计都|计都[^；。\n]*罗睺/.test(qzDigest.split('最紧本命吊照：')[1] ?? ''), false);

    // 4. 西洋星盘最紧核心相位优先五大主相位
    const astroRes = await calculate('astrolabe', methodExamples.astrolabe as any);
    const astroTight = getDigest(astroRes.prompt.text).split('最紧核心相位：')[1] ?? '';
    assert.equal(/补八分相|五分相|半刑/.test(astroTight), false);

    // 5. 5 个合盘/复合盘【局势要点】全部置顶（bazi-ziwei 在双盘概要内含 2 个标题后第 4 段即 index=3）
    for (const m of ['bazi-synastry', 'ziwei-synastry', 'astrolabe-synastry', 'bazi-ziwei', 'qimen-lifetime'] as const) {
      const res = await calculate(m as any, (methodExamples as Record<string, unknown>)[m] as any);
      const idx = getSections(res.prompt.text).indexOf('局势要点');
      const maxIdx = m === 'bazi-ziwei' ? 3 : 2;
      assert.ok(idx >= 0 && idx <= maxIdx, `${m} 的【局势要点】应置顶（实际 index=${idx}）`);
    }

    // 6. 阳宅风水全篇仅 1 次【局势要点】且在前 3 段；个人命录不含重复子盘【局势要点】
    const resRes = await calculate('residential', methodExamples.residential as any);
    const resDigestCount = (resRes.prompt.text.match(/^【局势要点】/gm) ?? []).length;
    assert.equal(resDigestCount, 1, `阳宅风水【局势要点】应只有 1 次（实际 ${resDigestCount}）`);
    assert.ok(getSections(resRes.prompt.text).indexOf('局势要点') <= 2);

    const mlRes = await calculate('minglu', methodExamples.minglu as any);
    assert.equal((mlRes.prompt.text.match(/^【局势要点】/gm) ?? []).length, 1, '个人命录应只保留 1 份顶层【局势要点】');

    // 7. 三山灵签不重复「第70签 第七十签」；运势含【局势要点】
    const ssgwRes = await calculate('ssgw', methodExamples.ssgw as any);
    assert.equal(/第\d+签\s*第[一二三四五六七八九十百]+签/.test(getDigest(ssgwRes.prompt.text)), false);

    const fortuneRes = await calculate('fortune', methodExamples.fortune as any);
    assert.ok(getSections(fortuneRes.prompt.text).includes('局势要点'));
  });

  const ADULT_BIRTH = {
    year: 1990, month: 5, day: 15, hour: 14, minute: 30,
    latitude: 39.9042, longitude: 116.4074, timezone: 8, coordinateAccuracy: 'user-provided' as const,
  };
  const REF_2026 = '2026-06-15T12:00:00Z';

  test('P0-1: 印度占星与全局 minor-guard 精确年龄判定及误伤文本豁免', async () => {
    const adultVedic = await calculate('vedic', {
      birth: ADULT_BIRTH,
      referenceTime: REF_2026,
      question: '我今年感情婚恋怎么看？',
    });
    const block = buildVedicTopicFocusBlock(adultVedic.data, '我今年感情婚恋怎么看？');
    assert.match(block, /【印占占事专轴·感情婚恋】/u);
    assert.doesNotMatch(block, /同伴人际/u);

    const classmateAdult = await calculate('vedic', {
      birth: ADULT_BIRTH,
      referenceTime: REF_2026,
      question: '小学同学聚会后想和她恋爱婚姻怎么看？',
    });
    assert.match(buildVedicTopicFocusBlock(classmateAdult.data, '小学同学聚会后想和她恋爱婚姻怎么看？'), /【印占占事专轴·感情婚恋】/u);

    assert.equal(hasMinorTextCue('中学同学婚恋怎么看？'), false);
    assert.equal(hasMinorTextCue('亲子育儿之余夫妻感情怎么看？'), false);
    assert.equal(hasMinorTextCue('8岁小孩明年运势'), true);
    assert.equal(isMinorAge({ year: 2010, month: 6, day: 16 }, civilYmdFromIso(REF_2026)), true);
    assert.equal(isMinorAge({ year: 2010, month: 6, day: 14 }, civilYmdFromIso(REF_2026)), false);
  });

  test('P0-2 & P2: 运势月年评分不被日值破日污染、封顶封底有序，天克地冲按五行相克识别', () => {
    const cal = {
      ...getFortuneCalendar(2026, 6, 15),
      dayOfficer: '破',
      twelveStar: '青龙',
      twentyEightStar: '房',
      twentyEightStarLuck: '吉' as const,
      ganzhi: { year: '丙午', month: '庚午', day: '甲寅' },
      gods: [],
    };
    const bazi = {
      dayMaster: '甲',
      dayMasterElement: '木',
      strengthStatus: '身弱',
      pattern: '正印格',
      useful: '水木',
      favorableWuxing: ['水', '木'],
      unfavorableWuxing: ['金', '火'],
      natalPillars: { year: '甲午', month: '甲午', day: '甲子', hour: '庚午' },
      dayunGanZhi: '庚申',
      flowYearGanZhi: '庚申',
      flowMonthGanZhi: '庚子',
      flowDayGanZhi: '甲寅',
      flowTenGods: { year: '七杀', month: '七杀', day: '比肩' },
      shenshaHits: [] as string[],
      relations: ['流年天克地冲'],
    };
    const dailyState = createScoreState('daily');
    scoreBazi({
      scope: 'daily',
      calendar: cal,
      bazi: {
        ...bazi,
        flowMonthGanZhi: '庚申',
        flowDayGanZhi: '甲寅',
      },
    }, dailyState);
    assert.equal(dailyState.factors.some((f) => f.label.includes('天克地冲（月破）')), true);

    const monthlyOverview = buildFortuneOverview({ scope: 'monthly', calendar: cal, bazi });
    assert.equal(monthlyOverview.scoreFactors.some((f) => f.label.includes('破日')), false);
    assert.ok(monthlyOverview.overallScore >= 20 && monthlyOverview.overallScore <= 95);
  });

  test('P0-3: question-terms 男/女朋友归婚姻、转折否定只截到转折点、带背景泛问归 general', () => {
    assert.equal(parseQuestionContext('我和男朋友合适结婚合婚吗？').synastryRelationship, 'marriage');
    assert.equal(parseQuestionContext('我和女朋友相处怎么样？').synastryRelationship, 'marriage');

    const negPivot = parseQuestionContext('不看财运只看事业怎么发展？');
    assert.equal(negPivot.inferredTopic, 'shiye');
    assert.match(stripNegatedClauses('不看财运只看事业'), /只看事业/);

    const bgGeneric = '帮我看看玄空的整体情况\n【求测背景】最近工作中需要调整办公布局与预算。';
    assert.equal(isGenericOverviewOnly(bgGeneric), true);
    assert.equal(parseQuestionContext(bgGeneric).inferredTopic, 'general');
  });

  test('P0-4: 星盘无 flow 询问当前单年（2026年运势）全量扫描至年底仅限问期', async () => {
    const res = await calculate('astrolabe', {
      birth: ADULT_BIRTH,
      currentTime: '2026-06-15T12:00:00Z',
      question: '2026年运势走势怎么样？',
    });
    assert.match(res.prompt.text, /所问区间（仅取参考时刻起的区间内过境）重点过境触发/);
    assert.match(res.prompt.text, /2026-12-05 04:01:48\(共2次，另见12-21 13:35:50\)行运木星六合本命天顶/);
    assert.doesNotMatch(res.prompt.text, /2027-\d\d-\d\d \d\d:\d\d:\d\d行运/);
  });

  test('P1 命理合盘与未成年护栏：紫微/星盘/七政/八字合参/命录/宿曜/人类图/玛雅全面根治', async () => {
    // 1. 紫微精确年龄边界 + GENERIC_ZIWEI_TOPICS
    const zwRes = await calculate('ziwei', {
      birth: { year: 2010, month: 6, day: 16, clock: { kind: 'exact', hour: 12, minute: 0, second: 0 }, timezone: 8 },
      gender: 'male',
      referenceTime: REF_2026,
      question: '看看感情桃花',
    });
    const ageBoundary = resolveZiweiAgeInfo(zwRes.data as never, REF_2026);
    assert.equal(ageBoundary.isMinor, true);
    const ctxRecent = resolveZiweiFocusContext('随便聊聊近况', { topic: 'recent' }, false);
    assert.equal(GENERIC_ZIWEI_TOPICS.has(ctxRecent.topic), true);
    assert.equal(buildZiweiTopicFocusBlock({
      data: zwRes.data as never,
      question: '随便聊聊近况',
      focusTopic: ctxRecent.focusTopic,
      hasExplicitTopic: !GENERIC_ZIWEI_TOPICS.has(ctxRecent.topic),
      inferredQuestionTopic: ctxRecent.inferredQuestionTopic,
      allQuestionTopics: ctxRecent.allQuestionTopics,
      isMinor: false,
    }), '');
    assert.match(zwRes.prompt.text, /【问事专轴聚焦·成长课题】/u);

    // 2. 星盘本命双主题先脱敏再去重再截断 + 合盘显式婚恋降格未成年
    const astroMinor = await calculate('astrolabe', {
      birth: { ...ADULT_BIRTH, year: 2016 },
      currentTime: REF_2026,
      question: '孩子以后人际社交、恋爱桃花与学业怎么样？',
    });
    const astroFocus = buildAstrolabeTopicFocusBlock(astroMinor.data, '孩子以后人际社交、恋爱桃花与学业怎么样？', undefined, { referenceTime: REF_2026 });
    assert.match(astroFocus, /【星盘占事专轴·社交贵人】/);
    assert.match(astroFocus, /兼看专轴·学业考证/);
    assert.doesNotMatch(astroFocus, /婚恋|伴侣/);

    const synMinor = await calculate('astrolabe-synastry', {
      person1: { name: '甲', gender: 'male', ...ADULT_BIRTH },
      person2: { name: '小宝', gender: 'male', ...ADULT_BIRTH, year: 2018 },
      referenceTime: REF_2026,
      question: '看看俩人感情相处',
    });
    const synBlock = buildAstrolabeSynastryTopicBlock(synMinor.data, 'romance', '看看俩人感情相处');
    assert.match(synBlock, /【星盘关系专轴·亲子育儿】/u);
    assert.doesNotMatch(synBlock, /伴侣|情侣|暧昧|婚姻点/u);

    // 3. 七政未成年抑制建配偶专论 + 子集宫位兼看仍保留
    const qzMinor = await calculate('qizheng', {
      birth: { year: 2015, month: 5, day: 15, hour: 14, minute: 30, latitude: 39.9, longitude: 116.4, timezone: 8 },
      gender: 'female',
      flow: { kind: 'year', year: 2026 },
      question: '她以后感情婚姻怎么样？',
    });
    assert.doesNotMatch(qzMinor.prompt.text, /妻妾宫|坤造夫星|乾造妻星/u);

    const qzAdult = await calculate('qizheng', {
      birth: { year: 1990, month: 5, day: 15, hour: 14, minute: 30, latitude: 39.9, longitude: 116.4, timezone: 8 },
      gender: 'male',
      flow: { kind: 'year', year: 2026 },
      question: '明年事业升职与考研学业怎么样？',
    });
    const qzDualBlock = buildQizhengTopicFocusBlock(qzAdult.data, '明年事业升职与考研学业怎么样？', qzAdult.data.timeLords);
    assert.match(qzDualBlock, /兼看专轴·学业功名/u);
    assert.ok(qzDualBlock.split('\n').length >= 2 && qzDualBlock.split('\n').length <= 4);

    // 4. Hecan 未成年精确日期与 layer4 脱敏 + 双主题
    assert.equal(resolveHecanIsMinor({ birth: { year: 2010, month: 6, day: 16 }, referenceDate: { year: 2026, month: 6, day: 15 } }), true);
    assert.equal(resolveHecanIsMinor({ birth: { year: 2010, month: 6, day: 14 }, referenceDate: { year: 2026, month: 6, day: 15 } }), false);
    assert.match(buildMultiHecanTopicFocus('shiye', ['bazi', 'ziwei'], true, false, false, 'caifu'), /兼看：财运焦点/u);

    const baziMinorRes = await calculate('bazi', { birth: { year: 2016, month: 5, day: 15, clock: { kind: 'exact', hour: 12, minute: 0, second: 0 }, timezone: 8 }, gender: 'male', question: '看看性格和感情', currentTime: REF_2026 });
    const hecanRes = assembleFullHecanResult({
      person: { gender: 'male', birth: { year: 2016, month: 5, day: 15, hour: 12, minute: 0 } },
      options: { referenceTime: REF_2026 },
      selectedSystems: ['bazi'],
      computedMap: { bazi: { systemId: 'bazi', payload: { question: '性格' }, result: baziMinorRes } },
      omitted: [],
      question: '看看以后感情婚恋',
    });
    assert.match(hecanRes.prompt.text, /【一、八字精要】[\s\S]*未成年人仅作同伴交往/);
    assert.doesNotMatch(hecanRes.prompt.text, /【一、八字精要】[\s\S]*夫妻宫/u);
    assert.equal(buildCrossTopicMatrix(['bazi', 'ziwei'], {}, 'ganqing', true), '');

    // 5. 命录：跨午夜真太阳时对照 + 未成年 11 宫与全本脱敏 + 运势未成年学业去重
    const westLateNightComputed = await computeMinglu(
      {
        birth: { year: 1990, month: 5, day: 15, clock: { kind: 'exact', hour: 0, minute: 15, second: 0 }, timezone: 8 },
        gender: 'male',
        location: { latitude: 30.6, longitude: 104.06, locationName: '成都' },
        referenceTime: REF_2026,
        include: { all: true },
      },
      '今年事业怎么样？',
      undefined,
      REF_2026,
      'auto',
    );
    const splitNotice = computeBirthClockSplitNotice(
      {
        birth: { year: 1990, month: 5, day: 15, clock: { kind: 'exact', hour: 0, minute: 15, second: 0 }, timezone: 8 },
        gender: 'male',
        location: { latitude: 30.6, longitude: 104.06, locationName: '成都' },
        referenceTime: REF_2026,
      } as never,
      westLateNightComputed,
    );
    // 1990-05-15 00:15 退真太阳时 ~23:11 (前一公历日 1990-05-14 亥时/前移子亥) — 确属前一日干支或亥时，不能按当日日干起时
    assert.match(splitNotice, /时柱/);

    const minorMinglu = await calculate('minglu', {
      birth: { year: 2016, month: 5, day: 15, clock: { kind: 'exact', hour: 14, minute: 30, second: 0 }, timezone: 8 },
      gender: 'female',
      location: { latitude: 39.9, longitude: 116.4, locationName: '北京' },
      referenceTime: REF_2026,
      question: '看看感情桃花和学业',
      include: { all: true },
    });
    assert.doesNotMatch(minorMinglu.prompt.text, /星盘金[\s\S]*7宫|印占D9升/u);

    const minorLens = buildMingluQuestionTopicLens(westLateNightComputed, '明年事业和考研学业怎么平衡？', true, 'compact', 'shiye', ['shiye', 'academic']);
    assert.doesNotMatch(minorLens, /兼看\(学业/u);

    const minorFortuneLens = buildFortuneTopicLens(
      { overview: { overallScore: 70, scoreFactors: [{ label: '食伤吐秀', impact: 8, category: 'academic' }] }, timeline: {}, scope: 'yearly' } as never,
      '孩子明年事业目标和学业考试怎么安排？',
      undefined,
      true,
    );
    assert.ok(minorFortuneLens);
    assert.equal(minorFortuneLens.lines.some((l) => l.includes('兼看专轴·学业考运')), false);

    // 6. 宿曜/人类图/玛雅否定剥离、双主题与非医疗护栏
    const suyaoSyn = await calculate('suyao', {
      person1: { name: '甲', year: 1990, month: 5, day: 15 },
      person2: { name: '乙', year: 1991, month: 7, day: 20 },
      targetDate: { year: 2026, month: 6, day: 15 },
      question: '不是问亲子育儿，只看合伙事业协作',
    });
    const suyaoBlock = buildSuyaoTopicFocusBlock(suyaoSyn.data, '不是问亲子育儿，只看合伙事业协作');
    assert.doesNotMatch(suyaoBlock, /亲子/u);
    assert.match(suyaoBlock, /职场共创|事业/u);

    const mayaRes = await calculate('maya', {
      person1: { name: '甲', year: 1990, month: 5, day: 15 },
      targetDate: { year: 2026, month: 6, day: 15 },
      question: '今年事业晋升和财运理财怎么样？',
    });
    const mayaBlock = buildMayaTopicFocusBlock(mayaRes.data, '今年事业晋升和财运理财怎么样？');
    assert.match(mayaBlock, /｜兼看·财富/u);
  });

  test('P1 术数与 PromptProfile：阳宅岁煞/金口诀鬼动/起名核名与免责/五运与皇极/玄空月界/Profile 归位', async () => {
    // 1. 阳宅合参：双吉但犯流年岁煞不可列为无风险吉方
    const resFocus = buildResidentialTopicFocus(
      {
        bazhai: null,
        xuankong: {
          flow: { year: { year: 2026 } },
          charts: [{
            period: { yun: 9 },
            palaces: [{ direction: '正南', earth: 9, name: '离', mountain: 9, water: 9 }],
          }],
        },
        links: [{
          index: 0,
          xuanChartIndex: 0,
          sitMountain: '壬',
          facingMountain: '丙',
          mingGua: '坎',
          houseGua: '离',
          yun: 9,
          directions: [
            { direction: '正南', ming: '生气', house: '延年', shanStar: 9, xiangStar: 9 },
          ],
        }],
      } as never,
      '准备动土装修卧室与客厅，怎么布局安全？',
    );
    assert.match(resFocus, /暂无纯净共吉位|调和位/u);
    assert.match(resFocus, /严忌动土/u);

    // 2. 金口诀失物同时报鬼动
    const jkBase = await calculate('jinkoujue', {
      question: '钥匙丢了找不到在哪里？',
      divinationTime: '2026-06-15T04:00:00Z',
      currentTime: '2026-06-15T04:00:00Z',
      jinkoujue: { method: 'time' },
    });
    const jkLost = buildJinkoujueTopicFocusBlock(
      { ...(jkBase.data as object), movements: [{ name: '鬼动', description: '官鬼动' }] } as never,
      '钥匙丢了找不到在哪里？',
    );
    assert.match(jkLost, /鬼动/u);

    // 3. 起名/姓名：公司核名、成人核名不再错归新生儿，未成年+健康双护栏并存
    const coName = buildChineseNameTopicFocus(
      {
        input: { fullName: '星辰' },
        birthContext: null as never,
        preference: { stable: [], conditional: [], source: '未指定' },
        analysis: {
          chars: [{ char: '星', simplified: '星', traditional: '星', kangxiStrokes: 9, simplifiedStrokes: 9, traditionalStrokes: 9, wuxing: '火', common: true, structure: '上下', pinyin: 'xīng', radical: '日', kangxiVolume: null, kangxiSection: null }, { char: '辰', simplified: '辰', traditional: '辰', kangxiStrokes: 7, simplifiedStrokes: 7, traditionalStrokes: 7, wuxing: '土', common: true, structure: '单一', pinyin: 'chén', radical: '辰', kangxiVolume: null, kangxiSection: null }],
          grids: {
            tian: { num: 2, wuxing: '木', level: '平' },
            ren: { num: 10, wuxing: '水', level: '凶' },
            di: { num: 16, wuxing: '土', level: '吉' },
            wai: { num: 8, wuxing: '金', level: '吉' },
            zong: { num: 16, wuxing: '土', level: '吉' },
          },
          sancai: { level: '平' },
          sancaiEvidence: { combo: '木水土' },
        } as never,
      },
      { sancaiFlow: '相生', homophones: [], crossHomophones: [], tabooWarnings: [], toneSummary: '平稳', charFavorableHits: [], charAvoidHits: [], charConditionalAvoidHits: [], gridCoordination: [] },
      '公司品牌核名好不好？\n【求测背景】孩子上学预算。',
    );
    assert.match(coName, /^【姓名占事专轴·艺名商业名】/u);
    assert.doesNotMatch(coName, /新生儿/u);

    const adultCheck = buildChineseNameTopicFocus(
      {
        input: { fullName: '张三' },
        birthContext: null as never,
        preference: { stable: [], conditional: [], source: '未指定' },
        analysis: {
          chars: [{ char: '张', simplified: '张', traditional: '張', kangxiStrokes: 11, simplifiedStrokes: 7, traditionalStrokes: 11, wuxing: '火', common: true, structure: '左右', pinyin: 'zhāng', radical: '弓', kangxiVolume: null, kangxiSection: null }, { char: '三', simplified: '三', traditional: '三', kangxiStrokes: 3, simplifiedStrokes: 3, traditionalStrokes: 3, wuxing: '金', common: true, structure: '单一', pinyin: 'sān', radical: '一', kangxiVolume: null, kangxiSection: null }],
          grids: {
            tian: { num: 12, wuxing: '木', level: '凶' },
            ren: { num: 14, wuxing: '火', level: '凶' },
            di: { num: 4, wuxing: '火', level: '凶' },
            wai: { num: 2, wuxing: '木', level: '凶' },
            zong: { num: 14, wuxing: '火', level: '凶' },
          },
          sancai: { level: '平' },
          sancaiEvidence: { combo: '木火火' },
        } as never,
      },
      { sancaiFlow: '平', homophones: [], crossHomophones: [], tabooWarnings: [], toneSummary: '平', charFavorableHits: [], charAvoidHits: [], charConditionalAvoidHits: [], gridCoordination: [] },
      '个人成人核名合不合适？',
    );
    assert.match(adultCheck, /^【姓名占事专轴·成人改名】/u);

    const namingMinorHealth = buildChineseNamingTopicFocus(
      {
        input: { surname: '林', gender: 'female' },
        birthContext: null as never,
        preference: { stable: [], conditional: [], source: '未指定' },
        candidates: [],
      } as never,
      { smoothSancaiCount: 0, crossHomophoneCandidates: [], tabooAlerts: [] },
      '宝宝健康平安起名',
    );
    assert.match(namingMinorHealth.text, /^【起名占事专轴·新生女宝起名】/u);

    // 4. 五运六气：健康+雨水不误入农事，单季“春季气候”命中
    const wyHealth = await calculate('wuyun-liuqi', {
      wuyun: { year: 2026 },
      currentTime: '2026-06-15T04:00:00Z',
      question: '今年雨水多湿气重，脾胃健康怎么调养？',
    });
    assert.match(wyHealth.prompt.text, /【运气占事专轴·体质与季节调养防病】/u);
    const wySpring = await calculate('wuyun-liuqi', {
      wuyun: { year: 2026 },
      currentTime: '2026-06-15T04:00:00Z',
      question: '春季调养要注意什么？\n【求测背景】农业工作。',
    });
    assert.match(wySpring.prompt.text, /【运气占事专轴·体质与季节调养防病】/u);

    // 5. 皇极健康补充关键词识别（手术/康复）
    const hjRes = await calculate('huangji-jingshi', {
      huangji: { mode: 'year', year: 2026 },
      currentTime: REF_2026,
      question: '今年手术康复周期要注意什么？',
    });
    assert.match(hjRes.prompt.text, /不替代医疗诊断/u);

    // 6. 大六壬不再自称日主
    const lrRes = await calculate('liuren', { divinationTime: '2026-06-15T04:00:00Z', question: '今年考研学业考运如何？' });
    assert.doesNotMatch(buildLiurenTopicFocusBlock(lrRes.data as never, '今年考研学业考运如何？'), /克日主/u);

    // 7. 玄空节气月界（2026-02-02 与 2026-02-04 01:00 立春前精确标注前之己丑月，2026-11-08 保持原金标准）及否定流月过滤
    const xkFeb2 = await calculate('xuankong', {
      construction: { year: 2024 },
      orientation: { kind: 'mountain', sitMountain: '子' },
      flow: { kind: 'date', year: 2026, month: 2, day: 2, hour: 12 },
      question: '看看2026年2月流月风水',
    });
    const lichunMonth = /立春交节秒起换盘，含起不含止.*北京2026-02-01 00:00:00～02-04 04:02:08\)2025年盘·己丑月（九紫入中）〔所选时点〕.*北京2026-02-04 04:02:08～03-01 00:00:00\)2026年盘·庚寅月/u;
    assert.match(xkFeb2.prompt.text, lichunMonth);

    const xkNegMonth = await calculate('xuankong', {
      construction: { year: 2024 },
      orientation: { kind: 'mountain', sitMountain: '子' },
      flow: { kind: 'date', year: 2026, month: 2, day: 2, hour: 12 },
      question: '不看流月只看2026年运势',
    });
    assert.doesNotMatch(xkNegMonth.prompt.text, /【流年流月】|节气月界/u);

    const xkFeb4Early = await calculate('xuankong', {
      construction: { year: 2024 },
      orientation: { kind: 'mountain', sitMountain: '子' },
      flow: { kind: 'date', year: 2026, month: 2, day: 4, hour: 1 },
      question: '看看流月风水',
    });
    assert.match(xkFeb4Early.prompt.text, lichunMonth);

    const xkNov8 = await calculate('xuankong', {
      construction: { year: 2024 },
      orientation: { kind: 'mountain', sitMountain: '子' },
      flow: { kind: 'date', year: 2026, month: 11, day: 8, hour: 12 },
      question: '看看流月风水',
    });
    assert.match(xkNov8.prompt.text, /立冬交节秒起换盘.*北京2026-11-01 00:00:00～11-07 17:52:05\)2026年盘·戊戌月（九紫入中）.*北京2026-11-07 17:52:05～12-01 00:00:00\)2026年盘·己亥月（八白入中）〔所选时点〕/u);

    // 8. PromptProfile 分类与 brief 裁剪 + parsePromptBlocks 无状态 /g 匹配 + Yogini [start, end)
    const samplePrompt = [
      '【解读与交付契约】\n保持专业客观。',
      '【八字命盘】\n甲子 乙丑 丙寅 丁卯',
      '【固定三柱专轴聚焦·事业仕途】\n三柱主轴。',
      '【双盘喜忌互补与干支制衡关系】\n互补 detail。',
      '【跨盘互证条件】\n需同时满足条件。',
      '【问题】\n如何？',
    ].join('\n\n');
    const split = splitPromptIntoSystemAndUser(samplePrompt);
    const adj = split.user.match(/<adjudication>([\s\S]*?)<\/adjudication>/)?.[1] ?? '';
    assert.ok(adj.includes('【固定三柱专轴聚焦·事业仕途】'));
    assert.ok(adj.includes('【双盘喜忌互补与干支制衡关系】'));
    assert.ok(adj.includes('【跨盘互证条件】'));
    const brief = distillPromptForBrief(samplePrompt);
    assert.doesNotMatch(brief, /固定三柱专轴聚焦|双盘喜忌互补与干支制衡关系/u);

    const parsedBlocks = parsePromptBlocks('【甲】第一段\n【乙】第二段\n【丙】第三段', {
      maxInlineHeaderLength: 10,
      inlineRootHeaderPattern: /^【[\u4e00-\u9fa5]】$/gu,
    });
    assert.equal(parsedBlocks.length, 3);

    // Yogini 精确半开边界 [start, end)：恰处于第一段 end === 第二段 start 时应落入下一段
    const vAt2026 = await calculate('vedic', { birth: ADULT_BIRTH, referenceTime: REF_2026, question: '整体运势' });
    const endIso = vAt2026.data.dashas.active!.yogini.mahaPeriod!.endIso;
    assert.ok(endIso);
    const vAtBoundary = await calculate('vedic', { birth: ADULT_BIRTH, referenceTime: endIso, question: '整体运势' });
    assert.notEqual(vAtBoundary.data.dashas.active!.yogini.maha, vAt2026.data.dashas.active!.yogini.maha);
  });
});

describe("traditional and western evidence", () => {
  const exactBirth = {
    year: 1990,
    month: 5,
    day: 15,
    clock: { kind: 'exact' as const, hour: 14, minute: 30, second: 0 },
    timezone: 8,
  };

  test('minglu 精简与完整模式下均透传八字【格局组合与互制关系】且不重复', async () => {
    const compact = await calculate('minglu', {
      question: '请综合分析命盘结构与制衡。',
      birth: exactBirth,
      gender: 'female',
      location: { latitude: 39.9, longitude: 116.4, locationName: '北京' },
      house: { kind: 'mountain', sitMountain: '子' },
      prompt: { topic: 'overview', detailMode: 'compact' },
    });

    const baziSection = compact.data.sections.find((s: { id: string }) => s.id === 'bazi');
    assert.ok(baziSection, '应包含八字资料分节');
    assert.match(baziSection.markdown, /【格局组合与互制关系】/);
    assert.match(baziSection.markdown, /主格定位：/);
    assert.match(baziSection.markdown, /层级优先级：/);
    assert.doesNotMatch(baziSection.markdown, /破格因子与救应链：无显性破格/);
    assert.equal(compact.prompt.text.match(/【格局组合与互制关系】/g)?.length, 1);

    const full = await calculate('minglu', {
      question: '请综合分析命盘结构与制衡。',
      birth: exactBirth,
      gender: 'female',
      location: { latitude: 39.9, longitude: 116.4, locationName: '北京' },
      house: { kind: 'mountain', sitMountain: '子' },
      prompt: { topic: 'overview', detailMode: 'full' },
    });
    assert.equal(full.prompt.text.match(/【格局组合与互制关系】/g)?.length, 1);
    assert.match(full.prompt.text, /【格局组合与互制关系】/);
  });

  test('qimen-lifetime 紧随【盘面格局】原生输出【格局叠加与吉凶制衡关系】', async () => {
    const res = await calculate('qimen-lifetime', {
      question: '请看终身局格局叠加与制衡关系。',
      birth: {
        year: 1990,
        month: 5,
        day: 15,
        hour: 14,
        minute: 30,
        second: 0,
        timezone: 8,
      },
      gender: 'male',
      prompt: { scope: 'natal', detailMode: 'compact' },
    });

    const text = res.prompt.text;
    const relBlockIdx = text.indexOf('【格局叠加与吉凶制衡关系】');
    assert.ok(relBlockIdx > -1, '应输出【格局叠加与吉凶制衡关系】');
    const patternBlockIdx = text.indexOf('【盘面格局】');
    if (patternBlockIdx > -1) {
      assert.ok(patternBlockIdx < relBlockIdx, '【格局叠加与吉凶制衡关系】应紧随【盘面格局】之后');
      const between = text.slice(patternBlockIdx, relBlockIdx);
      assert.equal((between.match(/\n\n【/g) ?? []).length, 0, '【盘面格局】与【格局叠加与吉凶制衡关系】之间不应插入其他区块');
    }

    const structured = analyzeQimenPatternRelations(res.data.baseChart);
    assert.ok(Array.isArray(structured.damagedGoodPalaces));
    assert.ok(Array.isArray(structured.badRescuePalaces));
    assert.ok(Array.isArray(structured.globalConstraints));

    const expectedFormatted = formatQimenPatternRelations(res.data.baseChart, { compact: true });
    assert.ok(text.includes(expectedFormatted), '提示词内容应直接复用 formatQimenPatternRelations 输出');
    assert.match(text, /吉格折损\/反凶检查：/);
    assert.match(text, /凶格救应\/通关检查：/);
    assert.match(text, /全局约束：/);
  });

  test('number-energy 输出【磁场衔接与制化关系】并准确检出占比、制化链与连续考验风险段', () => {
    // 12(绝命) -> 27(天医), 18(五鬼) -> 82(生气) -> 27(天医), 16(六煞) -> 62(延年), 17(祸害) -> 78(延年)
    const res1 = numberEnergy({ value: '127', question: '测试绝命天医' });
    const rel1 = analyzeMagneticChainRelations(res1.data);
    assert.equal(rel1.totalPairs, 2);
    assert.equal(rel1.supportiveCount, 1);
    assert.equal(rel1.challengingCount, 1);
    assert.equal(rel1.supportiveRatio, 50);
    assert.equal(rel1.challengingRatio, 50);
    assert.ok(rel1.remedyLinks.some((item) => item.pattern === '绝命→天医'));
    assert.equal(rel1.unrescuedRiskSegments.length, 0);
    assert.match(res1.prompt.text, /【八星配对】[\s\S]*\n\n【磁场衔接与制化关系】/);
    assert.match(res1.prompt.text, /绝命→天医/);

    // 绝命→生气 (12 -> 28)
    const resJueSheng = numberEnergy({ value: '128', question: '测试绝命生气' });
    assert.ok(analyzeMagneticChainRelations(resJueSheng.data).remedyLinks.some((item) => item.pattern === '绝命→生气'));

    // 五鬼→生气→天医 (18 -> 82 -> 27)
    const resWugui3 = numberEnergy({ value: '1827', question: '测试五鬼生气天医' });
    assert.ok(analyzeMagneticChainRelations(resWugui3.data).remedyLinks.some((item) => item.pattern === '五鬼→生气→天医'));

    // 五鬼→延年 (18 -> 87) & 五鬼→天医 (18 -> 86)
    assert.ok(analyzeMagneticChainRelations(numberEnergy({ value: '187', question: '五鬼延年' }).data).remedyLinks.some((item) => item.pattern === '五鬼→延年'));
    assert.ok(analyzeMagneticChainRelations(numberEnergy({ value: '186', question: '五鬼天医' }).data).remedyLinks.some((item) => item.pattern === '五鬼→天医'));

    // 六煞→延年 (16 -> 62) & 六煞→生气 (16 -> 67)
    assert.ok(analyzeMagneticChainRelations(numberEnergy({ value: '162', question: '六煞延年' }).data).remedyLinks.some((item) => item.pattern === '六煞→延年'));
    assert.ok(analyzeMagneticChainRelations(numberEnergy({ value: '167', question: '六煞生气' }).data).remedyLinks.some((item) => item.pattern === '六煞→生气'));

    // 祸害→生气 (17 -> 76) & 祸害→延年 (17 -> 78)
    assert.ok(analyzeMagneticChainRelations(numberEnergy({ value: '176', question: '祸害生气' }).data).remedyLinks.some((item) => item.pattern === '祸害→生气'));
    assert.ok(analyzeMagneticChainRelations(numberEnergy({ value: '178', question: '祸害延年' }).data).remedyLinks.some((item) => item.pattern === '祸害→延年'));

    // 连续考验星无吉星衔接风险段：12(绝命) -> 21(绝命) -> 18(五鬼) 落末尾
    const resRiskTail = numberEnergy({ value: '1218', question: '测试连续考验星末尾' });
    const relRiskTail = analyzeMagneticChainRelations(resRiskTail.data);
    assert.equal(relRiskTail.unrescuedRiskSegments.length, 1);
    assert.equal(relRiskTail.unrescuedRiskSegments[0].length, 3);
    assert.match(resRiskTail.prompt.text, /连续考验无吉星衔接风险段：.*连续3组考验星.*落于序列末尾/);

    // 连续考验星后接伏位（守成，非助益星）：12(绝命) -> 21(绝命) -> 11(伏位)
    const resRiskFuwei = numberEnergy({ value: '1211', question: '测试连续考验接伏位' });
    const relRiskFuwei = analyzeMagneticChainRelations(resRiskFuwei.data);
    assert.equal(relRiskFuwei.unrescuedRiskSegments.length, 1);
    assert.match(relRiskFuwei.unrescuedRiskSegments[0].tailReason, /伏位/);

    // 有效卦数不足（仅 0 和 5）
    const resEmpty = numberEnergy({ value: '505', question: '仅0和5' });
    assert.match(resEmpty.prompt.text, /【磁场衔接与制化关系】\n有效卦数不足，未形成磁场衔接与制化关系，不计算位置加权分。/);
  });

  const question = '核对盘面依据';
  const beijing = { year: 1990, month: 5, day: 15, hour: 14, minute: 30, latitude: 39.9, longitude: 116.4, timezone: 8 };
  const jd = (iso: string) => timestampToJulianDay(Date.parse(iso));
  const close = (actual: number, expected: number, tolerance = 1e-8) => assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} ≈ ${expected}`);

  test('极区两种宫制的天顶天底与十、四宫一致，保留原始子午圈交点', async () => {
    for (const [latitude, month] of [[67, 6], [-68, 12], [-34, 12]]) {
      const birth = { year: 2024, month, day: 21, hour: 0, minute: 0, longitude: 0, latitude, timezone: 0 };
      for (const houseSystem of ['regiomontanus', 'campanus'] as const) {
        const { data } = await calculate('astrolabe', { question, birth, options: { houseSystem },
          flow: { reference: { kind: 'instant', at: `2024-${String(month).padStart(2, '0')}-21T00:00:00Z` }, techniques: ['solar-return'] } });
        const cusps = data.houses.map(({ longitude }: { longitude: number }) => longitude);
        const mc = data.angles.find(({ id }: { id: string }) => id === 'mc');
        const ic = data.angles.find(({ id }: { id: string }) => id === 'ic');
        close(mc.longitude, cusps[9]);
        close(ic.longitude, cusps[3]);
        assert.equal(houseAt(mc.longitude, cusps), 10);
        assert.equal(houseAt(ic.longitude, cusps), 4);
        close(shortestArcDegrees(mc.longitude, data.rawMeridian.mc), Math.abs(latitude) > 66 ? 180 : 0);
        assert.equal(data.flow.solarReturn.status, 'calculated');
        for (const chart of data.flow.solarReturn.charts) {
          close(chart.angles.find(({ id }: { id: string }) => id === 'mc').longitude, chart.houses[9]);
          close(chart.angles.find(({ id }: { id: string }) => id === 'ic').longitude, chart.houses[3]);
        }
      }
      const { data } = await calculate('horary', { question, divinationTime: `2024-${String(month).padStart(2, '0')}-21T00:00:00Z`, horary: { latitude, longitude: 0 } });
      assert.equal(data.mc.lon, data.cusps[9]);
      assert.equal(data.ic.lon, data.cusps[3]);
    }
  });

  test('时空极点盘保留星位和相位，马克思盘沿真实球面向量取中点', async () => {
    for (const latitude of [45, -45]) {
      const person1 = { year: 2000, month: 6, day: 21, hour: 0, minute: 0, latitude, longitude: 0, timezone: 0 };
      const at = (longitude: number) => calculate('astrolabe-synastry', { question, person1, person2: { ...person1, longitude } });
      const plus = await at(180), minus = await at(-180);
      const { davison, marks, composite } = plus.data;
      assert.deepEqual(davison, minus.data.davison);
      assert.deepEqual(marks, minus.data.marks);
      assert.equal(davison.coordinates.latitude, Math.sign(latitude) * 90);
      assert.equal(davison.axisStatus, 'degenerate');
      assert.equal(davison.houseSystem, null);
      assert.equal(davison.ascendant, null);
      assert.equal(davison.mc, null);
      assert.deepEqual(davison.angles, []);
      assert.deepEqual(davison.houses, []);
      assert.equal(davison.points.length, 10);
      assert.ok(davison.points.every((point: { house?: number }) => point.house === undefined));
      assert.ok(davison.tightAspects.length && davison.tightAspects.every((aspect: { type?: string }) => aspect.type));
      close(marks.person1ToPerson2.coordinates.latitude, Math.sign(latitude) * 67.5);
      close(marks.person2ToPerson1.coordinates.latitude, Math.sign(latitude) * 67.5);
      assert.ok(marks.person1ToPerson2.houseSystem);
      assert.equal(composite.houseSystem, 'equal');
      assert.ok(composite.aspects.every((aspect: { type?: string }) => aspect.type));
      const followup = await reprompt({ method: 'astrolabe-synastry', result: plus, question });
      assert.match(followup.prompt.text, /地理极点处四轴与宫位退化/);
    }
  });

  test('太阳弧按推进经度重建星座与本命落宫', async () => {
    const { data } = await calculate('astrolabe', { question, birth: beijing, flow: {
      reference: { kind: 'instant', at: '2030-05-15T06:30:00Z' }, techniques: ['solar-arc'],
    } });
    const { points, arcDegrees } = data.flow.solarArc;
    const cusps = data.houses.map(({ longitude }: { longitude: number }) => longitude);
    for (const point of points) {
      const natal = [...data.points, ...data.angles].find(({ id }) => id === point.id);
      close(point.longitude, normalizeLongitude(natal.longitude + arcDegrees));
      assert.equal(point.signIndex, zodiacSignIndex(point.longitude));
      close(point.degreeInSign, point.longitude - point.signIndex * 30);
      assert.equal(point.natalHouse, houseAt(point.longitude, cusps));
      assert.equal(point.house, undefined);
    }
    assert.equal(points.find(({ id }: { id: string }) => id === 'sun').signZh, '巨蟹');
    assert.equal(points.find(({ id }: { id: string }) => id === 'asc').signZh, '天蝎');
  });

  test('Valens 同座释放保留落座，精神点的四层周期及解绑以次座起算', () => {
    const natal = jd('2024-04-08T18:18:00Z');
    const result = calculateAstroZodiacalReleasing(natal, natal + 1 / 24, 0, 0);
    assert.equal(result.fortune.lotSignIndex, 6);
    assert.equal(result.spirit.lotSignIndex, 6);
    assert.equal(result.fortune.releasingStartSignIndex, 6);
    assert.equal(result.spirit.releasingStartSignIndex, 7);
    assert.deepEqual(result.spirit.activeLevels.map(({ level, signIndex }) => [level, signIndex]), [[1, 7], [2, 7], [3, 7], [4, 7]]);
    assert.deepEqual(result.fortune.activeLevels.map(({ signIndex }) => signIndex), [6, 6, 6, 6]);
    assert.deepEqual(result.spirit.loosingOfBondEvents, computeLoosingOfBondTimeline(7, natal));
    assert.notDeepEqual(result.spirit.loosingOfBondEvents, result.fortune.loosingOfBondEvents);
  });

  test('七政跨命度宿界拆分，连续洞微限度进入范围指标', async () => {
    const crossed = await calculate('qizheng-range', { question, birth: { ...beijing, hour: 15, minute: 36, second: 20 },
      options: { mingGongMethod: 'ascendant' }, range: { start: '1990-05-15T07:36:20Z', end: '1990-05-15T07:36:22Z' } });
    assert.deepEqual(crossed.data.branches.map(({ first }: { first: Awaited<ReturnType<typeof calculateQizhengData>> }) =>
      [first.mingDu.xiu, first.mingDu.duZhu]), [['翼', '火'], ['轸', '水']]);
    assert.match(crossed.prompt.text, /度主火/);
    assert.match(crossed.prompt.text, /度主水/);
    const { data } = await calculate('qizheng-range', { question, birth: beijing, gender: 'male', flow: { kind: 'year', year: 2025 },
      range: { start: '1990-05-15T06:30:00Z', end: '1990-05-15T06:30:10Z' } });
    assert.equal(data.branches.length, 1);
    const { first, last, metrics } = data.branches[0];
    const metric = metrics['timeLords.currentMajorLimit.limitLongitude'];
    assert.equal(metric.first, first.timeLords.currentMajorLimit.limitLongitude);
    assert.equal(metric.last, last.timeLords.currentMajorLimit.limitLongitude);
    assert.ok(metric.max > metric.min);
  });

  test('七政 IANA 范围复用已解析瞬时，保留历史回拨、真太阳时和逐秒盘面', async () => {
    const input = { question, birth: { year: 2024, month: 11, day: 3, hour: 1, minute: 59, second: 45,
      latitude: 40.7, longitude: -74, timeZoneId: 'America/New_York', timezone: -4, timeStandard: 'true-solar' },
      flow: { kind: 'day', year: 2025, month: 1, day: 10 },
      range: { start: '2024-11-03T05:59:45Z', end: '2024-11-03T06:00:15Z' } };
    const original = Intl.DateTimeFormat.prototype.formatToParts;
    let probes = 0;
    Intl.DateTimeFormat.prototype.formatToParts = function (...args: Parameters<typeof original>) {
      probes++;
      return original.apply(this, args);
    };
    const result = await calculate('qizheng-range', input).finally(() => { Intl.DateTimeFormat.prototype.formatToParts = original; });
    assert.ok(probes < 700, `范围产生 ${probes} 次钟表探测`);
    assert.deepEqual([...new Set(result.data.branches.map(({ first }: { first: { basis: { timezone: number } } }) => first.basis.timezone))], [-4, -5]);
    for (const { first, last } of result.data.branches) {
      assert.deepEqual(first, await calculateQizhengData(first.input));
      assert.deepEqual(last, await calculateQizhengData(last.input));
    }
  });

  test('七政四正月相复用保持字节一致，返回对象互不污染', () => {
    const birth = Date.parse('1990-05-15T06:30:00Z');
    const phaseAt = createQizhengMoonPhaseCalculator();
    const expected = qizhengMoonPhase(birth);
    const bytes = JSON.stringify(expected);
    expected.previous.utcTimestamp = 0;
    assert.equal(JSON.stringify(qizhengMoonPhase(birth)), bytes);
    for (let index = 0; index < 30; index++) {
      const time = birth + index * 1000;
      assert.equal(JSON.stringify(phaseAt(time)), JSON.stringify(qizhengMoonPhase(time)));
    }
  });

  test('七政中国夏令时用民用钟表判神煞子初及小限生日', async () => {
    const shanghai = { ...beijing, latitude: 31.2, longitude: 121.5, timezone: undefined, timeZoneId: 'Asia/Shanghai' };
    const { data: late } = await calculate('qizheng', { question, birth: { ...shanghai, year: 1988, month: 7, day: 14, hour: 23 } });
    assert.equal(late.basis.timezone, 8);
    assert.equal(late.basis.civilTimezone, 9);
    assert.equal(late.shensha.basis.dayGanZhi, '辛未');
    assert.equal(late.shensha.stars.find(({ name }: { name: string }) => name === '玉堂贵人').value, '未');
    const minorAt = async (at: string) => (await calculate('qizheng', { question, birth: { ...shanghai, month: 6 },
      gender: 'male', flow: { kind: 'instant', at } })).data.timeLords.currentMinorLimit;
    assert.equal((await minorAt('2025-06-15T06:29:59Z')).completedAge, 34);
    assert.equal((await minorAt('2025-06-15T06:30:00Z')).completedAge, 35);
  });

  test('印度占星实盘按 BPHS 36.3 排除无吉曜支持及敌座的象狮格', async () => {
    const { data } = await calculate('vedic', { question, birth: beijing, referenceTime: '2025-01-01T00:00:00Z' });
    const yoga = data.yogas.verifiedList.find(({ id }: { id: string }) => id === 'gajakesari');
    assert.equal(yoga.status, 'absent');
    assert.deepEqual(yoga.counterevidence.map(({ code }: { code: string }) => code), ['enemy_sign', 'no_benefic_support']);
  });

  test('卜卦整宫主星、地点时区和映点证据经过公开排盘与追问', async () => {
    for (const [quesitedHouse, expected] of [[9, 'venus'], [12, 'sun']] as const) {
      const { data } = await calculate('horary', { question, divinationTime: '2024-05-15T06:30:00Z',
        horary: { latitude: 39.9, longitude: 116.4, houseSystem: 'whole_sign', quesitedHouse } });
      assert.equal(data.quesitedLord, expected);
      assert.ok(data.cusps.every((longitude: number) => longitude % 30 === 0));
    }
    for (const zone of [{ timeZoneId: 'Pacific/Apia' }, { timezone: 13 }]) {
      const result = await calculate('horary', { question, divinationTime: '2024-05-14T23:00:00Z',
        horary: { latitude: -13.83, longitude: -171.77, ...zone } });
      assert.equal(result.data.planetaryHour.dayRuler, 'mercury');
      assert.equal(result.data.planetaryHour.ruler, 'sun');
      await reprompt({ method: 'horary', result, question });
    }
    const { data, prompt } = await calculate('horary', { question, divinationTime: '2024-01-08T18:00:00Z',
      horary: { latitude: 35, longitude: -75, houseSystem: 'whole_sign', quesitedHouse: 4 } });
    const hit = data.significatorAntiscia.antiscia.find(({ source, target }: { source: string; target: string }) => source === 'sun' && target === 'venus');
    close(hit.deviation, 0.00243831677963, 1e-8);
    close(hit.deviation, Math.abs((data.planets.sun.lon + data.planets.venus.lon) % 360 - 180), 1e-9);
    const contra = await calculate('horary', { question, divinationTime: '2024-02-10T00:00:00Z',
      horary: { latitude: 35, longitude: -75, houseSystem: 'whole_sign', quesitedHouse: 4 } });
    const [reflected] = contra.data.significatorAntiscia.contraAntiscia;
    assert.deepEqual([reflected.source, reflected.target], ['jupiter', 'moon']);
    close(reflected.deviation, 0.36054167939960, 1e-8);
    const { jupiter, moon } = contra.data.planets;
    close(reflected.deviation, Math.abs((moon.lon + jupiter.lon + 180) % 360 - 180), 1e-9);
    assert.match(contra.prompt.text, /反映点：木星 → 月亮/);
    assert.match(prompt.text, /映点：太阳 → 金星/);
  });

  test('西占年小限按纽约当地正午的周岁边界换宫', async () => {
    const birth = { year: 2023, month: 3, day: 10, hour: 12, minute: 0, latitude: 40.7, longitude: -74, timeZoneId: 'America/New_York' };
    const chartAt = async (at: string) => (await calculate('astrolabe', { question, birth,
      flow: { reference: { kind: 'instant', at }, techniques: ['profection'] } })).data.flow.profection;
    const prior = await chartAt('2024-03-10T15:59:59Z'), exact = await chartAt('2024-03-10T16:00:00Z');
    assert.deepEqual([prior.ageYears, prior.annual.house], [0, 1]);
    assert.deepEqual([exact.ageYears, exact.annual.house, exact.monthly.house], [1, 2, 2]);
  });

  test('公开星盘事件扫描返回真北交点停逆', async () => {
    const start = '2024-01-03T17:00:00Z', end = '2024-01-04T17:00:00Z';
    const { data } = await calculate('astrolabe', { question, birth: beijing, flow: {
      reference: { kind: 'instant', at: start }, techniques: ['transit'],
      period: { start, end, bodies: ['true_node'], kinds: ['station'] },
    } });
    assert.equal(data.flow.period.events.length, 1);
    const [event] = data.flow.period.events;
    assert.equal(event.kind, 'station');
    assert.equal(event.moving, 'true_node');
    assert.equal(event.direction, 'direct');
  });

  test('Vimshottari 三层公布边界按毫秒闭开区间回查', async () => {
    const at = async (referenceTime: string) => (await calculate('vedic', { question, birth: beijing, referenceTime })).data.dashas;
    const first = await at('1994-08-05T11:37:16.519Z');
    const boundary = first.vimshottariTimeline.find((period: { isActive: boolean }) => period.isActive).endIso;
    assert.equal(boundary, '1994-08-05T11:37:16.520Z');
    const second = await at(boundary);
    assert.equal(second.active.vimshottari.mahaKey, 'moon');
    assert.equal(second.active.vimshottari.mahaPeriod.startIso, boundary);
    for (const [key, periodKey] of [['antarKey', 'antarPeriod'], ['pratyantarKey', 'pratyantarPeriod']] as const) {
      const active = second.active.vimshottari;
      const end = active[periodKey].endIso;
      const before = await at(new Date(Date.parse(end) - 1).toISOString());
      const after = await at(end);
      assert.equal(before.active.vimshottari[key], active[key]);
      assert.notEqual(after.active.vimshottari[key], active[key]);
      assert.equal(after.active.vimshottari[periodKey].startIso, end);
    }
  });

  test('宿曜闰二月十六三条路径共用有效三月', async () => {
    const chartAt = async (day: number, leapMonthPolicy: string) => (await calculate('suyao', { question,
      person1: { year: 1990, month: 5, day: 15 }, targetDate: { year: 2023, month: 4, day },
      options: { leapMonthPolicy },
    })).data.timing;
    const [early, late, base] = await Promise.all([chartAt(5, 'split_15'), chartAt(6, 'split_15'), chartAt(6, 'base_month')]);
    assert.equal(early.month.lunarMonth, 2);
    assert.equal(late.month.lunarMonth, 3);
    assert.equal(late.month.mansion.name, '胃');
    assert.equal(late.day.mansion.name, '房');
    assert.deepEqual(late.month.ryohan, { startLunarDay: 16, endLunarDay: 29 });
    assert.equal(late.day.isRyohan, true);
    assert.equal(base.month.lunarMonth, 2);
    assert.equal(base.day.isRyohan, false);
  });

  test('人类图历史夏令时在本命 UTC 和当地 ISO 表示同一瞬时', async () => {
    const { data } = await calculate('human-design', { question, birth: { ...beijing, month: 6, latitude: 31.2,
      longitude: 121.5, timezone: undefined, timeZoneId: 'Asia/Shanghai' } });
    assert.equal(data.basis.natalLocalIso, '1990-06-15T14:30:00.000+09:00');
    assert.equal(Date.parse(data.basis.natalLocalIso), Date.parse(data.basis.natalUtcIso));
    close(Date.parse(data.basis.designLocalIso), Date.parse(data.basis.designUtcIso), 1000);
  });

  test('玛雅闰日本命按正午区分，日历仍为 Hunab Ku', async () => {
    const person1 = { year: 2000, month: 2, day: 29 };
    const chartAt = (hour?: number) => calculate('maya', { question, person1: { ...person1, hour }, targetDate: person1 });
    const [before, noon, unknown] = await Promise.all([chartAt(11), chartAt(12), chartAt()]);
    assert.equal(before.data.kin, 211);
    assert.equal(noon.data.kin, 212);
    assert.deepEqual(unknown.data.natalKinCandidates.map(({ kin }: { kin: number }) => kin), [211, 212]);
    assert.equal(noon.data.thirteenMoon.specialDay, 'hunab_ku_0');
    assert.equal(noon.data.dailyTransit.dayKin, 211);
    assert.match(unknown.prompt.text, /正午前取 Kin 211，正午起取 Kin 212/);
    await reprompt({ method: 'maya', result: noon, question });
  });

  test('塔罗逐张抽牌持久化正逆位约束，缺失正逆位的逐张盘拒绝', async () => {
    const tarot = { spread: 'single', selectionMode: 'interactive', reversalMode: 'upright-only', manualCards: [{ id: 1, reversed: false }] };
    await assert.rejects(() => calculate('tarot', { question, tarot: { ...tarot, manualCards: [{ id: 1, reversed: true }] } }), /仅正位/);
    const result = await calculate('tarot', { question, tarot });
    assert.equal(result.data.draw.reversalMode, 'upright-only');
    const old = structuredClone(result);
    delete old.data.draw.reversalMode;
    await assert.rejects(reprompt({ method: 'tarot', result: old, question }), /正逆位配置不一致/);
    assert.equal((await reprompt({ method: 'tarot', result, question })).prompt.text, result.prompt.text);
    const altered = structuredClone(result);
    altered.data.cards[0].reversed = true;
    altered.data.draw.order[0].orientation = '逆位';
    await assert.rejects(() => reprompt({ method: 'tarot', result: altered, question }), /仅正位/);
  });

  test('印占三分力无日出日落弧回退从地方视太阳时 06:00 起算（正午归太阳）', () => {
    // BPHS 27.12: Mercury/Sun/Saturn by day, Moon/Venus/Mars by night.
    const cases = [
      [6.5, 'mercury'],
      [12.0, 'sun'],
      [15.0, 'saturn'],
      [20.0, 'moon'],
      [0.5, 'venus'],
      [4.0, 'mars'],
    ] as const;
    for (const [apparentSolarHour, expectedLord] of cases) {
      const out = calculateShadbala({
        julianDay: 2460482.5,
        longitude: 0,
        apparentSolarHour,
        ascendant: 0,
        midheaven: 270,
        solarArc: null,
        planets: {
          sun: { lon: 90, speed: 0.95, dec: 23.4 },
          moon: { lon: 180, speed: 13.2, dec: 5 },
          mars: { lon: 30, speed: 0.65, dec: 12 },
          mercury: { lon: 100, speed: 1.4, dec: 20 },
          jupiter: { lon: 45, speed: 0.2, dec: 16 },
          venus: { lon: 110, speed: 1.2, dec: 21 },
          saturn: { lon: 330, speed: 0.08, dec: -10 },
        },
        navamshaSigns: { sun: 0, moon: 3, mars: 2, mercury: 1, jupiter: 4, venus: 5, saturn: 9 },
        nodes: { rahu: 10, ketu: 190 },
        moonLatitude: 2,
        eclipseAtBirth: null,
      });
      assert.equal(out.tribhaga.basis, 'fixed-apparent-solar-06-18-fallback');
      assert.equal(out.tribhaga.lord, expectedLord, `apparentSolarHour=${apparentSolarHour}`);
      if (apparentSolarHour === 12.0) {
        const sun = out.ranking.find((entry) => entry.key === 'sun')!;
        const venus = out.ranking.find((entry) => entry.key === 'venus')!;
        assert.equal(sun.details.kala.tribhaga, 60);
        assert.equal(venus.details.kala.tribhaga, 0);
      }
    }
  });

  test('梅花与六爻同进程连续切换 staticDataset 底本时按当前上下文引用周易经文与十翼', async () => {
    const realTexts = await loadStaticDataset<Array<Record<string, unknown>>>('zhouyi-texts');
    const realWings = await loadStaticDataset<Array<Record<string, unknown>>>('zhouyi-wings');
    const realYilin = await loadStaticDataset<Record<string, unknown>>('yilin');

    const makeLoader = (tag: string): StaticDatasetLoader => async (name: StaticDatasetName) => {
      if (name === 'zhouyi-texts') {
        return realTexts.map((h) => ({ ...h, guaCi: `[${tag}卦辞] ${String(h.guaCi)}` }));
      }
      if (name === 'zhouyi-wings') {
        return realWings.map((w) =>
          w.id === 'wenyan-qian' ? { ...w, text: `[${tag}十翼] ${String(w.text)}` } : w,
        );
      }
      return realYilin;
    };

    const ctxA = { staticDataset: makeLoader('版本甲') };
    const ctxB = { staticDataset: makeLoader('版本乙') };

    // 梅花：西北天象取乾为天（含乾卦文言与乾卦卦辞）
    const meihuaInput = {
      question: '请问所测之事如何？',
      divinationTime: '2026-06-15T04:00:00Z',
      meihua: { method: 'direction' as const, direction: 'northwest' as const, objectType: 'heaven' as const },
      prompt: { includeClassics: true },
    };
    const mA = await calculate('meihua', meihuaInput, ctxA);
    const mB = await calculate('meihua', meihuaInput, ctxB);
    assert.ok(mA.prompt.text.includes('[版本甲卦辞]'));
    assert.ok(mA.prompt.text.includes('[版本甲十翼]'));
    assert.ok(mB.prompt.text.includes('[版本乙卦辞]'));
    assert.ok(mB.prompt.text.includes('[版本乙十翼]'));
    assert.equal(mB.prompt.text.includes('[版本甲'), false);

    // 六爻：全阳（初九动，乾为天变天风姤，含乾卦文言与乾卦卦辞）
    const liuyaoInput = {
      question: '近期求谋如何？',
      divinationTime: '2026-06-15T04:00:00Z',
      liuyao: { method: 'manual' as const, yaos: [9, 7, 7, 7, 7, 7] as [number, number, number, number, number, number] },
      prompt: { includeClassics: true },
    };
    const lA = await calculate('liuyao', liuyaoInput, ctxA);
    const lB = await calculate('liuyao', liuyaoInput, ctxB);
    assert.ok(lA.prompt.text.includes('[版本甲卦辞]'));
    assert.ok(lA.prompt.text.includes('[版本甲十翼]'));
    assert.ok(lB.prompt.text.includes('[版本乙卦辞]'));
    assert.ok(lB.prompt.text.includes('[版本乙十翼]'));
    assert.equal(lB.prompt.text.includes('[版本甲'), false);
  });
});

describe("eastern engines and cross chart parity", () => {
  test('Wave 4A 紫微、八字、大六壬与太乙核心算法修复', async () => {
    // 1. 紫微：晦日（廿九）晚子时三台/八座按次月初一回绕，本命盘不用流年立春干支，exact 流月对齐寅月
    const eveDate = parseSolarDate('2025-01-28'); // 农历腊月廿九（小月）
    const adjForward = getAdjectiveStars({
      solarDate: eveDate,
      timeIndex: 12,
      dayDivide: 'forward',
      leapMonthMode: 'normal',
      gender: '男',
      algorithm: 'default',
      soulIndex: 0,
      bodyIndex: 0,
      natalYearBranch: '辰',
      horoscopeYearStem: '甲',
      horoscopeYearBranch: '辰',
      suiqian12: Array(12).fill('太岁'),
    });
    const adjFirstDay = getAdjectiveStars({
      solarDate: parseSolarDate('2025-01-29'), // 正月初一
      timeIndex: 0,
      dayDivide: 'forward',
      leapMonthMode: 'normal',
      gender: '男',
      algorithm: 'default',
      soulIndex: 0,
      bodyIndex: 0,
      natalYearBranch: '辰',
      horoscopeYearStem: '甲',
      horoscopeYearBranch: '辰',
      suiqian12: Array(12).fill('太岁'),
    });
    const findStarPalace = (buckets: ReturnType<typeof getAdjectiveStars>, name: string) =>
      buckets.findIndex((list) => list.some((s) => s.name === name));
    const adjCurrent = getAdjectiveStars({
      solarDate: eveDate,
      timeIndex: 12,
      dayDivide: 'current',
      leapMonthMode: 'normal',
      gender: '男',
      algorithm: 'default',
      soulIndex: 0,
      bodyIndex: 0,
      natalYearBranch: '辰',
      horoscopeYearStem: '甲',
      horoscopeYearBranch: '辰',
      suiqian12: Array(12).fill('太岁'),
    });
    // 廿九晚子时（进次日初一）与 dayDivide='current'（廿九本天）的日系三台、八座必分处不同宫位
    assert.equal(findStarPalace(adjFirstDay, '三台') >= 0, true);
    assert.notEqual(findStarPalace(adjForward, '三台'), findStarPalace(adjCurrent, '三台'));

    // 2024-02-05：yearDivide='normal'（癸卯阴男）vs horoscopeDivide='exact'（立春后甲辰），中州本命天使/天伤须依癸卯阴男对调
    const natalNormalExact = buildZiweiAstrolabe({
      solarDate: '2024-02-05',
      timeIndex: 5,
      gender: '男',
      rules: { algorithm: 'zhongzhou', yearDivide: 'normal', horoscopeDivide: 'exact' },
    });
    const tianShangIdx = natalNormalExact.palaces.findIndex((p) =>
      p.adjectiveStars.some((s) => s.name === '天伤'),
    );
    const tianShiIdx = natalNormalExact.palaces.findIndex((p) =>
      p.adjectiveStars.some((s) => s.name === '天使'),
    );
    // 癸卯阴年男命依中州派顺逆，天伤/天使互换（天伤不再在固定仆役索引 +5）
    assert.equal(natalNormalExact.palaces[tianShangIdx].name, '疾厄');
    assert.equal(natalNormalExact.palaces[tianShiIdx].name, '仆役');

    // horoscopeDivide='exact' 在 2024-02-05（立春次日、农历腊月廿六）流月为丙寅正月，流月宫位与正月初二(丙寅月同寅月)月支逻辑一致，不落十二月
    const hAfterLichun = buildZiweiHoroscope(natalNormalExact, '2024-02-05', 5);
    assert.equal(hAfterLichun.monthly.calendarGanZhi?.slice(-1), '寅');
    assert.equal(hAfterLichun.monthly.earthlyBranch, natalNormalExact.palaces[hAfterLichun.monthly.index].earthlyBranch);
    const hInLunar1 = buildZiweiHoroscope(natalNormalExact, '2024-02-11', 5);
    assert.equal(hAfterLichun.monthly.index, hInLunar1.monthly.index);

    // 2. 八字：冬夏中和取向不自相矛盾、通关过滤忌神、pattern-paths 补伤官佩印/食神制杀/阳刃格
    const winterMetalPillars: any = {
      year: { gan: '辛', zhi: '亥', ganZhi: '辛亥', stemElement: '金', branchElement: '水', tenGod: '比肩', hiddenStems: [{ stem: '壬', tenGod: '伤官' }], selfLifeStage: '沐浴' },
      month: { gan: '己', zhi: '亥', ganZhi: '己亥', stemElement: '土', branchElement: '水', tenGod: '正印', hiddenStems: [{ stem: '壬', tenGod: '伤官' }], selfLifeStage: '沐浴' },
      day: { gan: '辛', zhi: '丑', ganZhi: '辛丑', stemElement: '金', branchElement: '土', tenGod: '日主', hiddenStems: [{ stem: '己', tenGod: '正印' }], selfLifeStage: '养' },
      hour: { gan: '丙', zhi: '申', ganZhi: '丙申', stemElement: '火', branchElement: '金', tenGod: '正官', hiddenStems: [{ stem: '庚', tenGod: '劫财' }], selfLifeStage: '帝旺' },
    };
    const balancedStrength: any = { status: '中和', support: [{}], constraint: [], roots: [{ actionable: true }] };
    const ordinaryPat: any = { pattern: '伤官格', source: '普通月令取格候选' };
    const winterBaseline = buildUsefulBaseline(winterMetalPillars, balancedStrength, ordinaryPat, null as any);
    assert.equal(winterBaseline.favorable.includes('水'), false);
    assert.equal(winterBaseline.favorable.includes('火'), true);

    const strategyNoBadBridge = buildUsefulStrategy(
      winterMetalPillars,
      { ...balancedStrength, status: '身强' },
      ordinaryPat,
      '壬',
      {
        favorable: ['木', '火', '土'],
        unfavorable: ['金', '水'],
        conditionalFavorableStems: [],
        conditionalUnfavorableStems: [],
      } as any,
    );
    // 土与水对立时，桥接五行为「金」，但「金」在 unfavorable 内，不得推荐「金」作通关候选
    assert.equal(strategyNoBadBridge.bridges.some((b) => b.bridge === '金'), false);

    const shangGuanPaths = buildPatternPaths(
      winterMetalPillars,
      '伤官',
      [{ position: 'month', stem: '己', tenGod: '正印', rooted: true, actionable: true, monthControlled: false, effective: true }] as any,
      [],
    );
    assert.ok(shangGuanPaths.some((p) => p.key === '印配伤官'));
    const yangRenPaths = buildPatternPaths(
      winterMetalPillars,
      'month-blade',
      [{ position: 'hour', stem: '丙', tenGod: '正官', rooted: true, actionable: true, monthControlled: false, effective: true }] as any,
      [],
    );
    assert.ok(yangRenPaths.some((p) => p.key === '官杀制比劫'));

    // 3. 大六壬：乙日初传补充 dayStemRelation（日干五行），不与寄宫辰土混淆
    const lrRes: any = await calculate('liuren', {
      question: '看看日干生克',
      currentTime: '2026-06-15T12:00:00+08:00',
    });
    assert.ok(lrRes.data.threeTransmissions[0].dayStemRelation);

    // 4. 太乙：主大将入中宫 5 检测杜塞，且时计盘注明卷一时计八门边界
    const tyCond = evaluateTaiyiConditions({
      scope: 'hour',
      ganZhi: '甲子',
      accumulatedValue: 15,
      taiyiPosition: '乾',
      taiyiPalace: 1,
      wenChangPosition: '坤',
      wenChangPalace: 7,
      shiJiPosition: '巽',
      shiJiPalace: 9,
      lordCount: 15,
      guestCount: 12,
      lordGeneral: 5,
      lordAssistant: 6,
      guestGeneral: 2,
      guestAssistant: 6,
    });
    assert.equal(tyCond.fiveGenerals.blockedInCenterPalace?.[0]?.role, '主大将');
    assert.match(tyCond.fiveGenerals.basis, /杜塞/);
    assert.match(tyCond.threeGates.basis, /时计盘/);
  });

  test('Wave 4B-1 跨体系对齐、八字紫微互证与命录综合修复', async () => {
    // 1. alignBaziZiweiCharts 拦截乱序段与 timeStandard 不一致
    const badOrder = alignBaziZiweiCharts(
      {
        unknown: {
          source: { startTimestamp: 0, endTimestamp: 7200_000, excludedSeconds: 0, timeStandard: 'civil' },
          segments: [
            { startTimestamp: 3600_000, endTimestamp: 7200_000, timezone: 8 },
            { startTimestamp: 0, endTimestamp: 3600_000, timezone: 8 },
          ],
        },
      },
      {
        unknown: {
          source: { startTimestamp: 0, endTimestamp: 7200_000, excludedSeconds: 0, timeStandard: 'civil' },
          candidates: [{ startTimestamp: 0, endTimestamp: 7200_000, timezone: 8 }],
        },
      },
    );
    assert.equal(badOrder.kind, 'incompatible');

    // 2. evaluateCrossSystemBalance 不把“八字兼有协同与未救破格”误判为“格局清纯”；
    //    evaluateGuiRenCorroboration 透传 reference 运限化忌，使贵人运限化忌被拦为 conflict / 不满足
    const mkPalace = (idx: number, name: string, major: any[] = [], minor: any[] = []) => ({
      index: idx,
      name,
      isBodyPalace: idx === 0,
      earthlyBranch: '寅',
      majorStars: major,
      minorStars: minor,
      adjectiveStars: [],
    });
    const palaces12 = [
      mkPalace(0, '命', [{ name: '紫微', type: 'major', brightness: '庙' }], [{ name: '右弼', type: 'soft', scope: 'origin' }]),
      mkPalace(1, '兄弟'),
      mkPalace(2, '夫妻'),
      mkPalace(3, '子女'),
      mkPalace(4, '财帛'),
      mkPalace(5, '疾厄'),
      mkPalace(6, '迁移'),
      mkPalace(7, '交友'),
      mkPalace(8, '官禄', [{ name: '天府', type: 'major', brightness: '庙' }]),
      mkPalace(9, '田宅'),
      mkPalace(10, '福德'),
      mkPalace(11, '父母'),
    ];
    const guiRes = evaluateGuiRenCorroboration(
      {
        isThreePillars: false,
        pillars: {
          year: { gan: '甲', zhi: '子' },
          month: { gan: '丙', zhi: '寅' },
          day: { gan: '甲', zhi: '寅' },
          hour: { gan: '庚', zhi: '午' },
        },
        shensha: { entries: [{ name: '天乙贵人', position: 'day' }] },
      },
      {
        natal: { palaces: palaces12, patterns: [] },
        reference: {
          localDateTime: '2026-06-15T12:00',
          layers: {
            decadal: {
              index: 8,
              name: '大限',
              mutagenPlacements: [{ star: '右弼', mutagen: '忌', targetIndex: 0, natalPalace: '命' }],
            },
          },
        },
      },
    );
    assert.equal(guiRes.relation, 'conflict');
    assert.equal(guiRes.effectConditions.find((c) => c.key === 'timing.period')?.status, '不满足');

    const balanceAt = async (month: number, day: number) => {
      const result = await calculate('bazi-ziwei', {
        birth: { year: 1990, month, day, clock: { kind: 'exact', hour: 14, minute: 30, second: 0 }, timezone: 8 },
        gender: 'male', question: '格局协同如何？', currentTime: '2026-10-18T08:15:00Z',
      });
      const balance = (result.data as BaziZiweiData).corroboration!.crossSystemBalance;
      assert.equal(balance.dataStatus, '双盘格局资料完整');
      return balance;
    };
    const pure = (await balanceAt(4, 12)).resonances;
    assert.ok(pure.some(r => r.topic === '格局清纯与协同增力'));
    const mixed = await balanceAt(6, 14);
    assert.ok(mixed.tensions.some(t => t.topic.includes('协同与病灶并存') && /伤官佩印.*七杀格破格/.test(t.baziSignal)));
    assert.ok(!mixed.resonances.some(r => r.topic === '格局清纯与协同增力'));

    // 3. minglu 全量开启七政四余 + 真太阳时 + 跨年本地年份 + 缺坐山边界提示
    const mlRes: any = await calculate('minglu', {
      question: '综合全盘看看',
      gender: 'male',
      birth: { year: 1990, month: 5, day: 15, timezone: 8, longitude: 87.61, timeStandard: 'true-solar', clock: { kind: 'exact', hour: 12, minute: 0, second: 0 } },
      location: { latitude: 43.82, longitude: 87.61, locationName: '乌鲁木齐' },
      referenceTime: '2026-01-01T01:00:00+08:00',
      include: { all: true },
    });
    assert.ok(mlRes.summary.tags.includes('七政四余'));
    assert.ok(mlRes.summary.tags.includes('奇门终身局'));
    assert.deepEqual(mlRes.data.qizheng.input.flow, { kind: 'instant', at: '2026-01-01T01:00:00+08:00' });
    assert.equal(mlRes.data.qizheng.flowing.time.flowYear, 2026);
    assert.ok(mlRes.data.qizheng.timeLords);
    assert.equal(mlRes.data.qizheng.basis.palaceTimeStandard, 'true-solar');
    assert.match(mlRes.prompt.text, /八宅资料边界/);
  });

  test('Wave 4B-2 八字/紫微/西占双人合盘对称与边界修复', async () => {
    // 1. bazi-synastry：姓名包含"第二人"时不交叉损坏；且缺参考时刻时如实标明未展开
    const bzSyn: any = await calculate('bazi-synastry', {
      question: '双方契合如何？',
      relationship: 'marriage',
      person1: { name: '第二人(甲)', gender: 'male', year: 1990, month: 5, day: 15, timezone: 8, clock: { kind: 'exact', hour: 10, minute: 0, second: 0 } },
      person2: { name: '乙造', gender: 'female', year: 1992, month: 8, day: 12, timezone: 8, clock: { kind: 'exact', hour: 9, minute: 0, second: 0 } },
      referenceTime: '2026-06-15T12:00:00+08:00',
    });
    assert.equal(bzSyn.prompt.text.includes('乙造(甲)'), false);
    assert.equal(bzSyn.prompt.text.includes('第二人(甲)'), true);
    assert.match(bzSyn.prompt.text, /参考时刻：2026-06-15/);
    assert.match(bzSyn.prompt.text, /流年：丙午/);

    // 2. ziwei-synastry：annualSync 含 decadalOverlap 互落宫且无“流年同支叠合”共振标签；飞忌平衡检出叠忌/煞星
    const zwSyn: any = await calculate('ziwei-synastry', {
      question: '看看多年同步和大限互落',
      relationship: 'marriage',
      person1: { name: '甲方', gender: 'female', birth: { year: 1990, month: 5, day: 15, timezone: 8, clock: { kind: 'exact', hour: 14, minute: 30, second: 0 } } },
      person2: { name: '乙方', gender: 'male', birth: { year: 1992, month: 8, day: 12, timezone: 8, clock: { kind: 'exact', hour: 9, minute: 0, second: 0 } } },
      syncYears: { startYear: 2026, endYear: 2027 },
    });
    assert.ok(zwSyn.data.annualSync.years[0].decadalOverlap);
    assert.equal(zwSyn.prompt.text.includes('流年同支叠合'), false);
    assert.match(zwSyn.prompt.text, /大限互落：/);

    const mkZwNatal = (jiAtZi: boolean) => ({
      soulBranch: '子',
      bodyBranch: '寅',
      fiveElementsClass: '水二局',
      soul: '贪狼',
      body: '火星',
      palaces: [...'寅卯辰巳午未申酉戌亥子丑'].map((earthlyBranch, index) => ({
        index,
        name: ['命宫', '兄弟', '夫妻', '子女', '财帛', '疾厄', '迁移', '交友', '官禄', '田宅', '福德', '父母'][index],
        isBodyPalace: index === 0,
        heavenlyStem: '甲',
        earthlyBranch,
        majorStars: index === 0 ? [{ name: '天机', type: 'major', ...(jiAtZi ? { mutagen: '忌' } : {}) }] : [],
        minorStars: index === 0 ? [{ name: '文曲', type: 'soft' }, { name: '擎羊', type: 'tough' }] : [],
        adjectiveStars: [],
      })),
    });
    const flyBal = buildZiweiSynastryFlyingBalance(mkZwNatal(true) as any, mkZwNatal(true) as any, 'marriage', {
      paths: [
        { sourcePerson: 'person1', sourcePalace: '夫妻', targetPerson: 'person2', targetPalace: '命宫', targetBranch: '寅', targetBody: true, star: '太阳', mutagen: '忌' },
      ],
    } as any, [] as any);
    assert.ok(flyBal.jiModulations[0].aggravationFactors?.some((f) => f.includes('叠忌')));
    assert.equal(flyBal.jiModulations[0].status, '吉煞并见（须防叠忌/交战）');

    // 3. astrolabe-synastry：比较盘不再重复生成 desc/ic/south_node 等对立镜像点相位
    const astSyn: any = await calculate('astrolabe-synastry', {
      question: '看看比较盘相位',
      person1: { name: '甲', year: 1990, month: 5, day: 15, hour: 12, minute: 0, second: 0, latitude: 31.23, longitude: 121.47, timezone: 8 },
      person2: { name: '乙', year: 1992, month: 8, day: 12, hour: 9, minute: 0, second: 0, latitude: 39.9, longitude: 116.4, timezone: 8 },
      options: { maxAspects: 200 },
    });
    assert.equal(astSyn.data.aspects.some((a: any) => ['desc', 'ic', 'south_node'].includes(a.person1Point) || ['desc', 'ic', 'south_node'].includes(a.person2Point)), false);
  });

  describe('eastern chart calendar and evidence', () => {
    type Results = {
      bazi: Awaited<ReturnType<typeof baziIndependent>>;
      'bazi-reverse': ReturnType<typeof baziReverse>;
      fortune: Awaited<ReturnType<typeof fortune>>;
      liuyao: Extract<Awaited<ReturnType<typeof liuyao>>, { data: LiuyaoData }>;
      qimen: Extract<Awaited<ReturnType<typeof qimen>>, { data: QimenData }>;
      'sanshan-shengbei': Awaited<ReturnType<typeof calculateSanshanShengbei>>;
      suyao: Awaited<ReturnType<typeof suyao>>;
      xiaoliuren: ReturnType<typeof calculateXiaoliuren>;
      ziwei: Awaited<ReturnType<typeof ziweiIndependent>>;
      zhouyi: Awaited<ReturnType<typeof zhouyi>>;
    };

    async function calculate<M extends keyof Results>(method: M, input: z.input<(typeof inputSchemas)[M]>) {
      const result = await calculateMethod(method, input);
      assert.equal(result.method, method);
      return result as unknown as Results[M] & { method: M };
    }

    async function calculateExactZiwei(input: z.input<typeof inputSchemas.ziwei>) {
      const { data } = await calculate('ziwei', input);
      assert.ok('reference' in data);
      return data;
    }

    const question = '东方术数审计回归';
    const clock = (hour: number, minute = 0, second = 0) => ({ kind: 'exact' as const, hour, minute, second });
    const birth = { year: 1990, month: 1, day: 27, clock: clock(10), timezone: 8 };
    const lichun = Date.parse('2025-02-03T22:10:28+08:00');
    const exactZiwei = { yearDivide: 'exact', horoscopeDivide: 'exact' } as const;

    test('数字能量只把连续考验星计入风险段，伏位单列为后接星', () => {
      const result = (value: string) => analyzeMagneticChainRelations(numberEnergy({ value, question }).data).unrescuedRiskSegments[0];
      assert.deepEqual(result('1211'), {
        startIndex: 1, endIndex: 2, length: 2, stars: ['绝命', '绝命'], spans: ['12', '21'],
        tailReason: '后接伏位（守成），无助益星直接衔接',
      });
      assert.equal(result('1218').length, 3);
      assert.equal(result('1218').tailReason, '落于序列末尾，无助益星衔接');
    });

    test('个人运势的西占、八字和紫微使用同一个夏令时校正瞬时', async () => {
      const source = {
        question,
        scope: 'daily' as const,
        target: { year: 2025, month: 2, day: 3 },
        gender: 'female' as const,
        location: { latitude: 39.9, longitude: 116.4 },
      };
      const summer = { ...birth, month: 7, day: 15, clock: clock(9) };
      const [dst, equivalent, uncorrected] = await Promise.all([
        calculate('fortune', { ...source, birth: { ...summer, applyChinaDst: true } }),
        calculate('fortune', { ...source, birth: { ...summer, clock: clock(8) } }),
        calculate('fortune', { ...source, birth: summer }),
      ]);
      assert.ok(dst.data.baziSummary && dst.data.ziweiSummary && dst.data.astrolabeSummary);
      assert.deepEqual(dst.data.baziSummary.natalPillars, equivalent.data.baziSummary!.natalPillars);
      assert.deepEqual(dst.data.ziweiSummary, equivalent.data.ziweiSummary);
      assert.deepEqual(dst.data.astrolabeSummary, equivalent.data.astrolabeSummary);
      assert.notEqual(dst.data.astrolabeSummary.ascSign, uncorrected.data.astrolabeSummary!.ascSign);
    });

    test('年运十二节气月逐段定位气步与紫微实际农历月，兼顾闰月和次年大寒', async () => {
      const localBirth = { ...birth, timezone: -5 };
      const { data, prompt } = await calculate('fortune', {
        question, scope: 'yearly', target: { year: 2025 }, birth: localBirth, gender: 'female',
      });
      const months = data.timeline.months!;
      assert.equal(months.length, 12);
      const qiSteps = [2025, 2026].flatMap((year) => calculateWuyunLiuqi({ year }).qiSteps);
      const firstTerm = SolarTerm.fromIndex(2025, 3);
      for (const [index, month] of months.entries()) {
        const start = termTimestamp(firstTerm.next(index * 2));
        const end = termTimestamp(firstTerm.next(index * 2 + 2));
        assert.equal(month.startTimestamp, start);
        assert.equal(month.endTimestamp, end);
        let cursor = start;
        for (const segment of month.segments) {
          assert.equal(segment.startTimestamp, cursor);
          assert.ok(segment.endTimestamp > cursor);
          assert.ok(prompt.text.includes(segment.span), segment.span);
          for (const t of [cursor, segment.endTimestamp - 1000]) {
            const step = qiSteps.find(({ boundaryTime }) => boundaryTime!.startTimestamp <= t && t < boundaryTime!.endTimestampExclusive)!;
            assert.equal(segment.wuyunQiStep, step.label);
            assert.equal(segment.wuyunQiRelation, step.hostGuestRelation.kind);
            const ziwei = await calculateExactZiwei({ question, birth: localBirth, gender: 'female', referenceTime: new Date(t).toISOString() });
            const flowMonth = ziwei.reference!.layers.monthly;
            assert.equal(segment.ziweiPalace, ziwei.natal!.palaces[flowMonth.index].name);
            assert.deepEqual(segment.ziweiMutagens, flowMonth.mutagenPlacements.map(
              ({ star, mutagen, natalPalace }) => `${star}化${mutagen}→${natalPalace}`,
            ));
          }
          cursor = segment.endTimestamp;
        }
        assert.equal(cursor, end);
      }
      const leapMidpoint = (months[6].startTimestamp + months[6].endTimestamp) / 2;
      const leap = await calculateExactZiwei({ question, birth: localBirth, gender: 'female', referenceTime: new Date(leapMidpoint).toISOString() });
      assert.match(leap.reference!.lunarDate, /闰六月廿九/);
      assert.equal(months[6].segments.find(s => s.startTimestamp <= leapMidpoint && s.endTimestamp > leapMidpoint)?.ziweiPalace, '疾厄');
      assert.deepEqual([...new Set(months[1].segments.map(s => s.wuyunQiStep))], ['初之气', '二之气']);
      assert.deepEqual([...new Set(months[11].segments.map(s => s.wuyunQiStep))], ['终之气', '初之气']);
    });

    test('紫微本命和流盘按真实瞬时跨立春，安星时辰仍用当地或真太阳时', async () => {
      const common = { question, gender: 'female' as const, rules: exactZiwei };
      const date = { year: 2025, month: 2, day: 3 };
      const [before, after, apparent] = await Promise.all([
        calculateExactZiwei({ ...common, birth: { ...date, timezone: -5, clock: clock(9, 10, 27) } }),
        calculateExactZiwei({ ...common, birth: { ...date, timezone: -5, clock: clock(9, 11) }, referenceTime: '2025-02-03T09:11:00-05:00' }),
        calculateExactZiwei({ ...common, birth: { ...date, timezone: 8, clock: clock(22, 11), timeStandard: 'true-solar', longitude: 75 }, referenceTime: '2025-02-03T22:11:00+08:00' }),
      ]);
      assert.match(before.natal!.chineseDate, /^甲辰 丁丑 /);
      assert.match(after.natal!.chineseDate, /^乙巳 戊寅 .*丁巳$/);
      assert.notEqual(after.natal!.fiveElementsClass, before.natal!.fiveElementsClass);
      assert.equal(after.natal!.fiveElementsClass, '水二局');
      assert.equal(apparent.natal!.chineseDate, '乙巳 戊寅 癸卯 辛酉');
      assert.equal(apparent.natal!.fiveElementsClass, '金四局');
      assert.equal(apparent.reference!.timeIndex, 9);
      for (const data of [after, apparent]) {
        const { yearly, monthly } = data.reference!.layers;
        assert.equal(yearly.heavenlyStem + yearly.earthlyBranch, '乙巳');
        assert.equal(monthly.calendarGanZhi, '戊寅');
        assert.equal(monthly.earthlyBranch, data.natal!.palaces[monthly.index].earthlyBranch);
      }
    });

    test('紫微亥时候选在立春交节秒拆成两盘，按各段首秒排盘', async () => {
      const date = { year: 2025, month: 2, day: 3, timezone: 8 };
      const { data } = await calculate('ziwei', {
        question, birth: { ...date, clock: { kind: 'shichen', index: 11 } }, gender: 'female', rules: exactZiwei,
      });
      assert.ok('unknown' in data);
      const candidates = data.unknown.candidates;
      assert.deepEqual(candidates.map(({ startTimestamp, endTimestamp }) => [startTimestamp, endTimestamp]), [
        [Date.parse('2025-02-03T21:00:00+08:00'), lichun],
        [lichun, Date.parse('2025-02-03T23:00:00+08:00')],
      ]);
      assert.deepEqual(candidates.map(({ chart }) => chart.natal.chineseDate), [
        '甲辰 丁丑 癸卯 癸亥', '乙巳 戊寅 癸卯 癸亥',
      ]);
      assert.deepEqual(candidates.map(({ chart }) => chart.natal.fiveElementsClass), ['火六局', '土五局']);
      assert.equal(candidates[1].chart.basis.utcDateTime, new Date(lichun).toISOString());
    });

    test('紫微按公历生日换岁，跨春节保持生日虚岁，normal 保持农历年差', async () => {
      const ageAt = async (referenceTime: string, ageDivide: 'normal' | 'birthday') => (await calculateExactZiwei({
        question, birth, gender: 'female', referenceTime, rules: { ageDivide },
      })).reference!.layers.age.nominalAge;
      assert.equal(await ageAt('1991-01-26T12:00:00+08:00', 'birthday'), 1);
      assert.equal(await ageAt('1991-01-27T12:00:00+08:00', 'birthday'), 2);
      assert.equal(await ageAt('1991-02-16T12:00:00+08:00', 'birthday'), 2);
      assert.equal(await ageAt('1991-01-27T12:00:00+08:00', 'normal'), 1);
      assert.equal(await ageAt('1991-02-16T12:00:00+08:00', 'normal'), 2);

      const lateZi = buildZiweiAstrolabe({
        solarDate: '2024-12-31', timeIndex: 12, gender: 'female', rules: { ageDivide: 'birthday', dayDivide: 'forward' },
      });
      assert.equal(buildZiweiHoroscope(lateZi, '2024-12-31', 12).age.nominalAge, 1);
      assert.equal(buildZiweiHoroscope(lateZi, '2025-12-31', 6).age.nominalAge, 2);
    });

    test('紫微流年表当前行复用参考瞬时，并将 126 虚岁所在大限平移 120 年', async () => {
      const early = (await calculateExactZiwei({
        question, birth, gender: 'female', referenceTime: '2024-06-15T12:00:00+08:00', includeTimeline: true,
      })).reference!;
      const current = early.yearlyTimeline!.find((row) => row.isReferenceAge)!;
      assert.equal(current.solarYear, 2024);
      assert.equal(current.ganZhi, '甲辰');
      assert.equal(current.index, early.layers.yearly.index);
      assert.deepEqual(current.mutagen, early.layers.yearly.mutagen);

      const older = await calculateExactZiwei({
        question, birth: { ...birth, year: 1900, month: 5, day: 15 }, gender: 'female',
        referenceTime: '2025-06-15T12:00:00+08:00', includeTimeline: true,
      });
      const ref = older.reference!;
      const [start, end] = older.natal!.palaces[ref.layers.decadal.index].decadal.range;
      assert.equal(ref.layers.age.nominalAge, 126);
      assert.deepEqual(ref.yearlyTimeline!.map(({ age }) => age), Array.from({ length: 10 }, (_, i) => start + 120 + i));
      assert.equal(ref.yearlyTimeline!.at(-1)!.age, end + 120);
      assert.equal(ref.yearlyTimeline!.find((row) => row.isReferenceAge)!.ganZhi, '乙巳');
    });

    test('八字时辰候选复用晚子五鼠遁、神煞、格局和土行长生规则', async () => {
      const date = { ...birth, month: 5, day: 15 };
      const rules = {
        ziHourMode: 'split-zi', nightZiStemMode: 'current-day', patternMode: 'main-qi-first',
        kongWangMode: 'day-and-year', yangRenMode: 'yang-only', shenshaBaseMode: 'day-only', earthRule: 'follow-water',
      } as const;
      const [candidate, exact] = await Promise.all([
        calculate('bazi', { question, birth: { ...date, clock: { kind: 'shichen', index: 12 } }, gender: 'male', rules }),
        calculate('bazi', { question, birth: { ...date, clock: clock(23) }, gender: 'male', rules }),
      ]);
      assert.equal(candidate.data.unknown!.segments.length, 1);
      const segment = candidate.data.unknown!.segments[0];
      assert.equal(segment.pillars.day.ganZhi, '庚辰');
      assert.equal(segment.pillars.hour.ganZhi, '丙子');
      assert.deepEqual(segment.pillars, exact.data.chart!.pillars);
      assert.deepEqual(segment.shensha, exact.data.chart!.shensha);
      assert.deepEqual(segment.patternOverview, exact.data.chart!.patternOverview);
      assert.match(segment.shensha.rule, /羊刃仅取五阳干/);
    });

    test('八字范围按所选规则跨冬至、春节、立春和子时界', async () => {
      const winterSolstice = termTimestamp(SolarTerm.fromIndex(2025, 0));
      const winter = (await calculate('bazi', {
        question, rules: { yearBoundary: 'dongzhi' },
        birthRange: { start: new Date(winterSolstice - 1000).toISOString(), end: new Date(winterSolstice + 1000).toISOString() },
      })).data.unknown!.segments;
      assert.deepEqual(winter.map((segment) => segment.startTimestamp), [winterSolstice - 1000, winterSolstice]);
      assert.deepEqual(winter.map((segment) => segment.pillars.year.ganZhi), ['甲辰', '乙巳']);

      const lunarMidnight = '2025-01-29T00:00:00+08:00';
      const lny = (await calculate('bazi', {
        question, rules: { yearBoundary: 'lunar-new-year', ziHourMode: 'split-zi', nightZiStemMode: 'current-day' },
        birthRange: { start: '2025-01-28T22:59:59+08:00', end: '2025-01-29T00:00:01+08:00' },
      })).data.unknown!.segments;
      assert.deepEqual(lny.map((segment) => segment.startTimestamp), [
        Date.parse('2025-01-28T22:59:59+08:00'), Date.parse('2025-01-28T23:00:00+08:00'), Date.parse(lunarMidnight),
      ]);
      assert.deepEqual(lny.map((segment) => segment.pillars.year.ganZhi), ['甲辰', '甲辰', '乙巳']);
      assert.equal(lny[0].pillars.day.ganZhi, lny[1].pillars.day.ganZhi);
      assert.notEqual(lny[1].pillars.day.ganZhi, lny[2].pillars.day.ganZhi);

      const birthRange = { start: '2025-02-03T22:00:00+08:00', end: '2025-02-03T22:30:00+08:00' };
      const [exact, byDay] = await Promise.all([
        calculate('bazi', { question, birthRange }),
        calculate('bazi', { question, birthRange, rules: { solarTermMode: 'civil-day', commanderMode: 'yuanhai' } }),
      ]);
      assert.deepEqual(exact.data.unknown!.segments.map((segment) => segment.pillars.month.ganZhi), ['丁丑', '戊寅']);
      assert.equal(exact.data.unknown!.segments[1].startTimestamp, lichun);
      assert.deepEqual(byDay.data.unknown!.segments.map((segment) => segment.pillars.month.ganZhi), ['戊寅']);
      assert.match(byDay.data.unknown!.segments[0].monthCommander.rule, /渊海子平/);
    });

    test('八字冬至同步换本命年柱与流年柱，小运出生瞬时为一岁，大运与流柱共用土行规则', async () => {
      const { data } = await calculate('bazi', {
        question, birth: { year: 2024, month: 12, day: 22, clock: clock(12), timezone: 8 },
        gender: 'female', referenceTime: '2024-12-22T12:00:00+08:00', timelineYear: 2024,
        rules: { yearBoundary: 'dongzhi', earthRule: 'follow-water' },
      });
      assert.equal(data.chart!.pillars.year.ganZhi, '乙巳');
      assert.equal(data.fortune!.direction, 'forward');
      const flow = data.located!;
      assert.equal(flow.year.ganZhi, '乙巳');
      assert.equal(flow.smallFortune.nominalAge, 1);
      assert.equal(flow.smallFortune.pillar.ganZhi, '癸未');
      assert.ok('timeline' in data && data.timeline);
      const pillars = [
        flow.year, flow.month, flow.day, flow.hour, flow.smallFortune.pillar,
        ...data.fortune!.cycles.map(({ pillar }) => pillar),
        ...data.timeline.segments.flatMap(({ year, month }) => [year, month]),
      ];
      for (const { gan, zhi, lifeStage, selfLifeStage } of pillars) {
        assert.equal(lifeStage, getLifeStage(data.chart!.pillars.day.gan, zhi, { earthRule: 'follow-water' }));
        assert.equal(selfLifeStage, getLifeStage(gan, zhi, { earthRule: 'follow-water' }));
      }
      assert.ok(pillars.some(({ gan, zhi, selfLifeStage }) => selfLifeStage !== getLifeStage(gan, zhi)));
    });

    test('八字反推真太阳时的 7201 秒区间可以正排，民用区间仍限 7200 秒', async () => {
      const pillars = { year: '乙巳', month: '壬午', day: '辛酉', hour: '甲午' };
      const { data } = await calculate('bazi-reverse', { question, pillars, longitude: 120, startYear: 2025, endYear: 2025 });
      const [candidate] = data.candidates;
      assert.equal(candidate.start, '2025-06-21T11:01:47+08:00');
      assert.equal(candidate.end, '2025-06-21T13:01:48+08:00');
      assert.equal(candidate.endTimestamp - candidate.startTimestamp, 7_201_000);
      assert.ok(baziBirthRange.safeParse(candidate.birthRange).success);
      const { data: forward } = await calculate('bazi', { question, birthRange: candidate.birthRange });
      assert.deepEqual(forward.unknown!.common, pillars);

      const civil = { start: candidate.start, end: candidate.end, timezone: 8 };
      assert.equal(baziBirthRange.safeParse(civil).success, false);
      await assert.rejects(() => calculate('bazi', { question, birthRange: civil }), /两小时/);
    });

    test('八字调候 DTO 的推荐干、喜用顺序和政策对象与资料源隔离', async () => {
      const rules = await ensureClimateRulesLoaded();
      const pillars = buildPillarFacts({ year: '壬子', month: '戊子', day: '甲子', hour: '壬申' });
      const strength = buildDayMasterStrength(pillars, '癸');
      const pattern = { pattern: '正官格', source: '普通月令取格候选', limitation: '' };
      const build = () => buildClimateCandidates(pillars, strength, pattern, '冬至', rules);
      const baseline = build();
      const item = build().candidates.find((candidate) => candidate.id === 'jia-zi-ren-repeated-no-fire')!;
      item.recommendationStems.push('伪造天干');
      item.favorableOrder.push('伪造元素');
      item.source!.title = '伪造出处';
      item.effects![0].stem = '伪造天干';
      assert.deepEqual(build(), baseline);
      assert.ok(Object.isFrozen(rules));
      assert.ok(Object.isFrozen(rules.find((rule) => rule.id === item.id)!.recommendationStems));
    });

    test('周易全卦与单爻 DTO 修改后，原始爻辞和后续查询保持一致', async () => {
      const read = async (line?: number) => {
        const { data } = await calculate('zhouyi', { question, query: { kind: 'hexagram', id: 1, line } });
        assert.equal(data.result.kind, 'hexagram');
        return data.result.hexagram;
      };
      const baseline = await read();
      const result = await read();
      result.yaos[0].yaoCi = '伪造爻辞';
      result.yaos.pop();
      const single = await read(1);
      assert.deepEqual(single.yaos, baseline.yaos.slice(0, 1));
      single.yaos[0].xiaoXiang = '伪造小象';
      assert.deepEqual(await read(), baseline);
      assert.ok(Object.isFrozen(findHexagram(1)!.yaos[0]));
    });

    test('奇门全飞值使直落中五，人盘、格局、应期和证据一致', async () => {
      const dataAt = async (divinationTime: string) => (await calculate('qimen', {
        question, divinationTime, qimen: { method: 'feipan', feipanMode: 'all-fly' },
      })).data;
      const center = await dataAt('2025-02-06T04:00:00Z');
      const palace = center.jiuGongGe.find(({ renPan }) => renPan.door === center.zhiShi)!;
      assert.equal(center.zhiShi, '中门');
      assert.equal(palace.gong, 5);
      assert.ok(center.patternTags!.some((tag) => tag.includes('符使同宫') && tag.includes('中五宫')));
      assert.ok(center.patternTags!.includes('门伏吟'));
      assert.ok(!center.yingQi!.sources.some((source) => source.includes('值使落2宫')));
      const evidence = center.evidenceAnalysis!.calculationEvidenceFacts.find(({ key }) => key === 'qimen:calculation:zhishi')!;
      assert.equal(evidence.result.palace, 5);
      assert.ok((await dataAt('2025-02-04T10:00:00Z')).patternTags!.includes('门伏吟'));
      assert.ok(!(await dataAt('2025-07-01T20:00:00Z')).patternTags!.includes('门反吟'));
      const starOnlyYin = (await calculate('qimen', {
        question, divinationTime: '2025-07-01T20:00:00Z', qimen: { method: 'feipan', feipanMode: 'star-only' },
      })).data;
      assert.ok(starOnlyYin.patternTags!.includes('门反吟'));
    });

    test('奇门茅山法按交节秒起算，满五日与十日的首秒切换到下一元', () => {
      const yuan = (day: number, second: number) => getQimenJuShu({ year: 2025, month: 2, day, hour: 22, minute: 10, second }, 'maoshan');
      assert.equal(yuan(3, 27).jieQi, '大寒');
      assert.equal(yuan(3, 28).jieQi, '立春');
      assert.equal(yuan(3, 28).yuan, '上元');
      assert.equal(yuan(8, 27).yuan, '上元');
      assert.equal(yuan(8, 28).yuan, '中元');
      assert.equal(yuan(13, 27).yuan, '中元');
      assert.equal(yuan(13, 28).yuan, '下元');
    });

    test('奇门月相接受本地 1900 与 2200 年合法边缘偏移', async () => {
      for (const [local, timezone, expected] of [
        ['1900-01-01T00:30:00+14:00', 14, '1899-12-31T10:30:00.000Z'],
        ['2200-12-31T23:59:59-12:00', -12, '2201-01-01T11:59:59.000Z'],
      ] as const) {
        const { data } = await calculate('qimen', { question, divinationTime: local, qimen: { timeStandard: 'civil', timezone } });
        assert.equal(data.seasonality!.moonPhaseEvidence.utcDateTime, expected);
      }
    });

    test('宿曜以月望起例日宿查甘露、金刚峰和罗刹，跳过二十八宿值日索引', async () => {
      for (const [month, day, mansion, tag, weekday] of [
        [9, 21, '轸', '甘露吉祥日', 0],
        [2, 15, '亢', '金刚峰日', 6],
        [1, 31, '奎', '罗刹日', 5],
      ] as const) {
        const date = { year: 2025, month, day };
        const { data, prompt } = await calculate('suyao', { question, person1: date, targetDate: date });
        assert.equal(data.person1.lunarMansion.name, mansion);
        assert.equal(data.targetDay!.lunarMansion.name, mansion);
        assert.equal(data.targetDay!.weekday.index, weekday);
        assert.notEqual(data.targetDay!.dutyMansion.mergedIndex27, data.targetDay!.lunarMansion.index27);
        assert.deepEqual(data.targetDay!.specialDayTags, [tag]);
        assert.ok(data.person1.specialDayTags[0].startsWith(tag));
        assert.match(prompt.text, /月望起例日宿/);
      }
    });

    test('宿曜目标公历日期在儒略日换算前拒绝 2100 年 2 月 29 日', async () => {
      const input = { question, person1: { year: 1990, month: 5, day: 15 }, targetDate: { year: 2100, month: 2, day: 29 } };
      assert.equal(suyaoInput.safeParse(input).success, false);
      assert.ok(suyaoInput.safeParse({ ...input, targetDate: { ...input.targetDate, year: 2000 } }).success);
      await assert.rejects(() => calculateSuyaoData(input), /2100年2月不存在第29日/);
    });

    test('六爻离之坤同时保留内卦木局和外卦金局及原爻位置', async () => {
      const result = await calculate('liuyao', {
        question, divinationTime: '2025-02-18T04:00:00Z', liuyao: { method: 'manual', yaos: [9, 8, 9, 9, 8, 9] },
      });
      const { data, prompt } = result;
      assert.equal(data.originalName, '离为火');
      assert.equal(data.changedName, '坤为地');
      assert.equal(data.sanheInHexagramAll[0]?.group, '木局');
      assert.deepEqual(data.sanheInHexagramAll!.map(({ trigram, group, positions }) => [trigram, group, positions]), [
        ['内卦', '木局', [1, 3]], ['外卦', '金局', [4, 6]],
      ]);
      assert.match(prompt.text, /内卦木局.*外卦金局/);
      const saved = structuredClone(result);
      assert.match((await reprompt({ method: 'liuyao', result: saved, question })).prompt.text, /内卦木局.*外卦金局/);
      saved.data.sanheInHexagramAll.pop();
      await assert.rejects(reprompt({ method: 'liuyao', result: saved, question }), { code: 'REPROMPT_SNAPSHOT_TAMPERED' });
      delete saved.data.sanheInHexagramAll;
      await assert.rejects(reprompt({ method: 'liuyao', result: saved, question }), { code: 'INPUT_VALIDATION_ERROR', path: 'result.data.sanheInHexagramAll' });
    });

    test('小六壬对三个大整数分别按通行掌诀和隔宫起日精确取模', async () => {
      for (const [rule, index] of [['common', 1], ['duoneng', 2]] as const) {
        const { data } = await calculate('xiaoliuren', {
          question, currentTime: '2025-02-18T04:00:00Z',
          xiaoliuren: { rule, numbers: [9007199254740991, 9007199254740991, 2] },
        });
        assert.equal(data.calculation.monthPalaceIndex, 0);
        assert.equal(data.calculation.dayPalaceIndex, index - 1);
        assert.equal(data.primary.index, index);
        assert.equal(data.evidenceAnalysis.steps[2].index, index);
      }
    });

    test('出生钟表容忍整分钟偏移的浮点误差，拒绝真实秒级偏移', () => {
      const civil = { year: 1970, month: 1, day: 1, hour: 0, minute: 31, second: 0 };
      assert.equal(resolveBirthClock({ ...civil, timezone: 31 / 60 }).utcTimestamp, 0);
      assert.throws(() => resolveBirthClock({ ...civil, timezone: 31 / 60 + 1 / 3600 }), /整分钟/);
    });

    test('三山圣杯应期节点只随实际复掷生成，保留无复掷观测窗', async () => {
      const common = { question, currentTime: '2025-02-19T04:00:00Z' };
      const { data: noRecast } = await calculate('sanshan-shengbei', {
        ...common, sanshanShengbei: { method: 'manual', casts: ['sacred', 'yin', 'yin', 'sacred'] },
      });
      assert.equal(noRecast.timingClues.milestones.length, 2);
      assert.match(noRecast.timingClues.milestones[0], /下一节气观测窗.*惊蛰/);
      const { data: withRecast } = await calculate('sanshan-shengbei', {
        ...common, sanshanShengbei: {
          method: 'manual', casts: ['sacred', 'yin', 'laugh', 'laugh'],
          recasts: [{ slot: 2, throws: ['sacred'] }, { slot: 3, throws: ['sacred'] }],
        },
      });
      assert.equal(withRecast.timingClues.milestones.length, 3);
      assert.match(withRecast.timingClues.milestones[0], /^独山位活眼/);
      assert.match(withRecast.timingClues.milestones[1], /^巡境位活眼/);
      assert.match(withRecast.timingClues.milestones[2], /^两局衡平平均值的绝对值为1，四舍五入后以5减之，衡平参考数：4。$/);
    });

    test('随机整数上限只接受 1 到 2^32 的整数，并在取样前拒绝非法上限', () => {
      let samples = 0;
      const rng = randomContext(() => { samples++; return 1 - 2 ** -32; });
      for (const max of [0, -1, 1.5, NaN, Infinity, 2 ** 32 + 1]) assert.throws(() => rng.integer(max), RangeError);
      assert.equal(samples, 0);
      assert.equal(rng.integer(1), 0);
      assert.equal(rng.integer(2 ** 32), 2 ** 32 - 1);
    });
  });
});
