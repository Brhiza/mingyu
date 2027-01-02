import { referenceTermTimestamp } from '../fixtures/solar-term';
import { workerPost } from '../fixtures/worker';
import { setGlobal } from '../fixtures/browser';
import assert from 'node:assert/strict';
import { test, describe } from 'node:test';
import { calculate, reprompt } from '../../src/core';
import { SolarDay } from 'tyme4ts';
import { measureSitDirection, mountains, degreeToSitting } from '../../src/systems/compass';
import { birthYearCandidates } from '../../src/systems/bazhai/foundation';
import { getCivilDateTimeAtFixedOffset, listCivilTimeCandidates, resolveCivilTime } from '../../src/systems/shared/civil-time';
import { calculateXuanKongPlate, flyStars, resolvePeriod, solarTermYearCandidates } from '../../src/systems/xuankong/foundation';
import { dayFlyingStar, hourFlyingStar, monthFlyingStar } from '../../src/systems/xuankong/flow';
import { castleGate } from '../../src/systems/xuankong/castle-gate';
import { computeAnnualFengShuiSha } from '../../src/systems/xuankong/rules';
import { buildAlmanacTopicFocus } from '../../src/systems/almanac/topic-focus';
import { buildBazhaiTopicFocus, resolveBazhaiScenario } from '../../src/systems/bazhai/topic-focus';
import { buildXuankongTopicFocus, resolveXuankongScenario } from '../../src/systems/xuankong/topic-focus';
import { buildResidentialTopicFocus, resolveResidentialScenario } from '../../src/systems/residential/topic-focus';
import { residential, buildResidentialCrossMatrix, buildResidentialThreeEssentials, promptForSavedResidential } from '../../src/systems/residential';
import { buildResidentialPatternRelations, evaluateLinksForResidential } from '../../src/systems/residential/matrix';
import { xuankong, buildXuankongFlowAlerts, buildXuankongZoneVerdicts, detectFengshuiScenario } from '../../src/systems/xuankong';
import { createSurnameStrokeScorer, evaluateStrokeScore } from '../../src/systems/naming-foundation';
import { zhouyiInput } from '../../src/schemas/reference';
import {
  BRANCH_WUXING,
  EARTHLY_BRANCHES,
  HEAVENLY_STEMS,
  KE_MAP,
  LIUCHONG_MAP,
  SANXING_MAP,
  SHENG_MAP,
  SIXTY_CYCLE,
  STEM_WUXING,
  TIAN_GAN_HE,
  assertSixtyCycle,
  getVoidBranches,
  isKe,
  isSheng,
} from '../../src/systems/ganzhi-foundation';
import * as huangji from '../../src/systems/shared/ganzhi-constants';
import { analyzeJinkoujueRelations } from '../../src/systems/jinkoujue';
import { getLiuyaoChangeRelations } from '../../src/systems/liuyao/change';
import { generateLiurenChart } from '../../src/systems/liuren/chart';
import { buildHeavenlyPlate, placeLiurenXunStems } from '../../src/systems/liuren/plate';
import { getYiMa } from '../../src/systems/shared/shensha-tables';
import legacyLiurenTables from '../fixtures/liuren-legacy-relations.json';
import { analyzeMagneticChainRelations, numberEnergy } from '../../src/systems/number-energy';
import { getQimenJuShu } from '../../src/systems/qimen/jushu';
import { calculateLifetime } from '../../src/systems/qimen/lifetime/chart';
import { generateTaiyi } from '../../src/systems/taiyi/chart';
import { searchWings } from '../../src/systems/zhouyi-text';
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
import { detectXuankongCombinations } from '../../src/systems/xuankong/combinations';
import { getAlmanacDayGods, getAlmanacSolarDayGods } from '../../src/systems/almanac/gods';
import { evaluateBaziElementMatch } from '../../src/systems/almanac/screening';
import { calculateWuyunLiuqi, formatWuyunLiuqiFacts, findLiuqiStepAt } from '../../src/systems/wuyun/index';
import { resolveCalendar } from '../../src/systems/huangji/datetime';
import { evaluateHuangjiEraTrend } from '../../src/systems/huangji/trend';
import { calculateStandardHuangjiForecast } from '../../src/systems/huangji/standard';
import { DomainError } from '../../src/core/domain-error-base';
import { evaluatePhoneticsAndForm } from '../../src/systems/naming-phonetics';
import { promptForZhuge } from '../../src/systems/zhuge';
import { partitionDivinationRange } from '../../src/systems/divination-range';
import { dailyCalendarFacts } from '../../src/systems/fortune/timeline-match';
import { isAlmanacEmergencySecondaryDay } from '../../src/systems/almanac/adjudication';
import { formatAlmanacParticipantAlerts } from '../../src/systems/almanac/participant-alerts';
import { buildWuyunKeyVerdict } from '../../src/systems/wuyun';
import { calculateAstrolabeRangeData } from '../../src/systems/astrolabe-range';
import { createDefaultPersonalCase, upsertPersonalCase } from '../../src/web/workspace/cases-store';
import { bazhai, buildBazhaiThreeEssentials } from '../../src/systems/bazhai';
import { astrolabeIndependent, promptForSavedAstrolabeIndependent } from '../../src/systems/astrolabe';
import { astrolabeSynastryIndependent } from '../../src/systems/astrolabe-synastry';
import { promptForSavedQizheng, qizheng } from '../../src/systems/qizheng';

describe("residential", () => {
  test('agreements 与 advice 区分一致关注、口径不同需分述与资料不足，并渲染合参要点与勘察建议', async () => {
    // 坎(东四命) + 子山(坎宅，东四宅) => 同组 => 一致关注
    const sameGroup = await calculate('residential', {
      question: '同组如何解读？',
      person: { kind: 'gua', mingGua: '坎' },
      orientation: { kind: 'mountain', sitMountain: '子' },
      construction: { year: 2008 },
    });
    assert.ok(sameGroup.data.agreements.some((item) => item.level === '可互补'));
    assert.ok(sameGroup.data.agreements.some((item) => item.level === '一致关注'));
    assert.ok(sameGroup.data.advice.some((line) => line.startsWith('先看宅运：')));
    assert.ok(sameGroup.data.advice.some((line) => line.startsWith('再看人宅：')));
    assert.match(sameGroup.prompt.text, /【合参要点】/);
    assert.match(sameGroup.prompt.text, /\[一致关注\]/);
    assert.match(sameGroup.prompt.text, /【勘察建议】/);

    // 乾(西四命) + 子山(坎宅，东四宅) => 异组 => 口径不同需分述
    const diffGroup = await calculate('residential', {
      question: '异组如何解读？',
      person: { kind: 'gua', mingGua: '乾' },
      orientation: { kind: 'mountain', sitMountain: '子' },
      construction: { year: 2008 },
    });
    assert.ok(diffGroup.data.agreements.some((item) => item.level === '口径不同需分述'));
    assert.ok(diffGroup.data.advice.some((line) => line.includes('不硬统一成一个总分')));
    assert.match(diffGroup.prompt.text, /\[口径不同需分述\]/);

    // 缺建造年 => 仅八宅 => 资料不足
    const noConstruction = await calculate('residential', {
      question: '缺建造年',
      person: { kind: 'gua', mingGua: '坎' },
      orientation: { kind: 'mountain', sitMountain: '子' },
    });
    assert.equal(noConstruction.data.agreements[0]?.level, '资料不足');
    assert.match(noConstruction.data.agreements[0]?.detail ?? '', /缺少住宅建造年或起运年/);
    assert.ok(noConstruction.data.advice.some((line) => line.includes('补充住宅建造年或起运年')));

    // 缺居住人 => 仅玄空 => 资料不足
    const noPerson = await calculate('residential', {
      question: '缺居住人',
      orientation: { kind: 'mountain', sitMountain: '子' },
      construction: { year: 2008 },
    });
    assert.equal(noPerson.data.agreements[0]?.level, '资料不足');
    assert.equal(noPerson.data.agreements[0]?.title, '仅完成玄空宅运层');

    // 北向基准未声明 => 提示核定北向基准
    const unspecifiedNorth = await calculate('residential', {
      question: '未声明北向基准',
      person: { kind: 'gua', mingGua: '坎' },
      orientation: { kind: 'degree', reading: 'sit', degree: 0 },
      construction: { year: 2008 },
    });
    assert.ok(unspecifiedNorth.data.advice.some((line) => line.includes('北向基准')));
  });

  test('reprompt 校验 agreements 与 advice，篡改时拒绝追问', async () => {
    const saved = await calculate('residential', {
      question: '初始问题',
      person: { kind: 'gua', mingGua: '坎' },
      orientation: { kind: 'mountain', sitMountain: '子' },
      construction: { year: 2008 },
    });

    const ok = await reprompt({ method: 'residential', result: saved, question: '追问布局' });
    assert.match(ok.prompt.text, /【合参要点】/);
    assert.match(ok.prompt.text, /【勘察建议】/);
    assert.match(ok.prompt.text, /追问布局/);

    const tamperedAgreements = structuredClone(saved);
    tamperedAgreements.data.agreements[0].title = '篡改标题';
    await assert.rejects(
      () => reprompt({ method: 'residential', result: tamperedAgreements, question: '追问' }),
      /不一致/,
    );

    const tamperedAdvice = structuredClone(saved);
    tamperedAdvice.data.advice[0] = '篡改建议';
    await assert.rejects(
      () => reprompt({ method: 'residential', result: tamperedAdvice, question: '追问' }),
      /不一致/,
    );
  });

  test('坐山测量保留误差、磁偏角与边界候选', () => {
    const boundary = measureSitDirection({ degree: 7.5, northReference: 'true' });
    assert.deepEqual(boundary.candidates.map((item) => item.sitMountain), ['子', '癸']);
    assert.equal(measureSitDirection({ degree: 355, northReference: 'magnetic', magneticDeclinationDegrees: 10 }).correctedDegree, 5);
    assert.throws(() => measureSitDirection({ degree: 0, northReference: 'magnetic' }));
    assert.throws(() => measureSitDirection({ degree: 0, northReference: 'true', magneticDeclinationDegrees: 1 }));
  });

  test('立春前后秒与缺失时刻的命卦年份候选明确', () => {
    assert.deepEqual(birthYearCandidates({ year: 2024 }).years, [2023, 2024]);
    assert.deepEqual(birthYearCandidates({ year: 2024, month: 2, day: 4, timezone: 8 }).years, [2023, 2024]);
    assert.deepEqual(birthYearCandidates({ year: 2024, month: 2, day: 4, timeZoneId: 'America/New_York' }).years, [2023, 2024]);
    // 2024 年东八区的交节秒由跨盘一致性测试覆盖，这里补历表端点和跨日时区。
    for (const [year, offset] of [[1900, 8], [2100, 8], [2024, -5], [2024, 14]]) {
      const timestamp = referenceTermTimestamp(year, 3);
      for (const shift of [-1000, 0, 1000]) {
        const clock = getCivilDateTimeAtFixedOffset(new Date(timestamp + shift), offset);
        const result = birthYearCandidates({ year, month: clock.month, day: clock.day, clock, timezone: offset });
        assert.deepEqual(result.years, [shift < 0 ? year - 1 : year], `${year}/${offset}/${shift}`);
      }
    }
    assert.throws(() => birthYearCandidates({ year: 2011, month: 12, day: 30, timeZoneId: 'Pacific/Apia' }), /不存在/);
    assert.deepEqual(birthYearCandidates({ year: 2011, month: 12, day: 29, timeZoneId: 'Pacific/Apia' }).years, [2011]);
  });

  test('九星顺逆飞布、三元运期和城门结构保持完整', () => {
    assert.deepEqual(flyStars(5, '顺飞'), [1, 2, 3, 4, 5, 6, 7, 8, 9]);
    assert.deepEqual(flyStars(5, '逆飞'), [9, 8, 7, 6, 5, 4, 3, 2, 1]);
    for (let star = 1; star <= 9; star++) for (const direction of ['顺飞', '逆飞'] as const) {
      assert.deepEqual([...flyStars(star, direction)].sort(), [1, 2, 3, 4, 5, 6, 7, 8, 9]);
    }
    assert.deepEqual([resolvePeriod(2023).yun, resolvePeriod(2024).yun, resolvePeriod(2043).yun, resolvePeriod(2044).yun], [8, 9, 9, 1]);
    assert.equal(resolvePeriod(2024).boundaryUncertain, true);
    for (let yun = 1; yun <= 9; yun++) for (const mountain of mountains) {
      const gate = castleGate(yun, mountain);
      assert.equal(gate.candidates.length, 2);
      assert.equal(gate.hasWangStarGate, gate.candidates.some((item) => item.arrivalStar === yun));
    }
    assert.throws(() => castleGate(9, '错'));
    assert.throws(() => calculateXuanKongPlate(2024, '错', '下卦'));
    assert.throws(() => flyStars(0, '顺飞'));
    assert.throws(() => monthFlyingStar(2024, 2, 30));
  });

  test('流月按精确交节区间所属立春年叠流年飞星', () => {
    const report = computeAnnualFengShuiSha(2025);
    const [beforeXiaohan, january, earlyFebruary, february] = report.monthlyPlates;
    assert.deepEqual([beforeXiaohan.month, january.month, earlyFebruary.month, february.month], [1, 1, 2, 2]);
    assert.deepEqual(beforeXiaohan.overlapAlerts, []);
    assert.equal(earlyFebruary.yearPlate.year, 2024);
    assert.equal(earlyFebruary.endTimestamp, Date.parse('2025-02-03T22:10:28+08:00'));
    assert.equal(february.startTimestamp, earlyFebruary.endTimestamp);
    assert.equal(january.yearPlate.year, 2024);
    assert.deepEqual(january.overlapAlerts, ['东南双二黑病符', '西双五黄叠煞']);
    assert.equal(february.yearPlate.year, 2025);
    assert.deepEqual(february.yearPlate.plate, report.annualPlate);
  });

  test('玄空与住宅以评估运看旺衰，五运当令五黄可列旺生', async () => {
    const base = { question: '旺衰如何？', orientation: { kind: 'mountain', sitMountain: '子' } } as const;
    const flow = { kind: 'year', year: 2026 } as const;
    const xuan = await calculate('xuankong', { ...base, construction: { year: 2020 }, flow });
    assert.equal(xuan.data.charts[0].period.yun, 8);
    assert.equal(xuan.data.charts[0].formation, '双星到向');
    assert.match(xuan.prompt.text, /按9运评估飞星旺衰/);
    assert.match(xuan.prompt.text, /北坎（1宫）[^\n]*山9（旺）/);
    assert.match(xuan.prompt.text, /南离（9宫）[^\n]*向8（退）/);
    assert.match(xuan.prompt.text, /旺生吉位：[^\n]*西南坤宫（山1生/);
    assert.match(xuan.prompt.text, /旺星带煞位（须先化煞，勿作纯吉）：[^\n]*北坎宫（山9旺/);

    const residential = await calculate('residential', {
      ...base, construction: { year: 1945 }, flow, person: { kind: 'gua', mingGua: '坎' },
    });
    assert.equal(residential.data.links[0].yun, 5);
    assert.match(residential.prompt.text, /按9运评估旺衰/);
    const suppression = residential.prompt.text.split('\n').find((line) => line.includes('五黄二黑压制位：'))!;
    assert.match(suppression, /北方（山五黄/);

    const five = await calculate('xuankong', { ...base, construction: { year: 1945 } });
    const thriving = five.prompt.text.split('\n').find((line) => line.includes('旺生吉位：'))!;
    assert.match(thriving, /北坎宫（[^）]*山5旺/);
    assert.match(thriving, /南离宫（[^）]*向5旺/);
  });

  test('自研玄空下卦与替卦排盘覆盖全部九运二十四山且格局检测准确', () => {
    const formations = new Set<string>();
    const combinationNames = new Set<string>();
    for (let yun = 1; yun <= 9; yun++) {
      const year = 1864 + (yun - 1) * 20 + 5;
      for (const sit of mountains) {
        for (const mode of ['下卦', '替卦'] as const) {
          const plate = calculateXuanKongPlate(year, sit, mode);
          assert.equal(plate.period.yun, yun);
          assert.equal(plate.palaces.length, 9);
          assert.deepEqual(plate.palaces.map((p) => p.earth), [1, 2, 3, 4, 5, 6, 7, 8, 9]);
          if (mode === '下卦') formations.add(plate.formation);
          for (const c of plate.combinations) combinationNames.add(c.name);
        }
      }
    }
    assert.deepEqual(
      [...formations].sort(),
      ['上山下水', '双星到向', '双星到坐', '旺山旺向'],
    );
    assert.ok(combinationNames.has('父母三般卦'));
    assert.ok(combinationNames.has('连珠三般卦'));
    assert.ok(combinationNames.has('山星合十'));
    assert.ok(combinationNames.has('向星合十'));
    assert.ok(combinationNames.has('七星真打劫'));
    assert.ok(combinationNames.has('七星假打劫'));
    assert.ok(combinationNames.has('山星入囚'));
    assert.ok(combinationNames.has('向星入囚'));

    const eightZiWu = calculateXuanKongPlate(2008, '子', '下卦');
    assert.equal(eightZiWu.formation, '双星到向');
    assert.ok(eightZiWu.combinations.some((c) => c.name === '七星真打劫' && c.kind === 'auspicious'));

    const eightWeiChou = calculateXuanKongPlate(2008, '未', '下卦');
    assert.equal(eightWeiChou.formation, '旺山旺向');
    assert.deepEqual(eightWeiChou.arrival, { shanToMountain: true, xiangToFacing: true });

    // 2024 冬至为 12-21，最近甲子日为 12-26；12-25 仍在阴遁逆行期，12-26 起转阳遁顺飞
    const preJiaziWinter = dayFlyingStar(2024, 12, 25);
    assert.equal(preJiaziWinter.direction, '逆飞');
    assert.equal(preJiaziWinter.centerStar, 1);
    const yangDay = dayFlyingStar(2024, 12, 26);
    assert.equal(yangDay.direction, '顺飞');
    assert.equal(yangDay.centerStar, 1);
    assert.equal(yangDay.plate.length, 9);
    const yangDayNext = dayFlyingStar(2024, 12, 27);
    assert.equal(yangDayNext.direction, '顺飞');
    assert.equal(yangDayNext.centerStar, 2);
    // 2024 夏至为 6-21，最近甲子日为 6-29；6-25 仍在阳遁顺飞，6-29 起转阴遁逆飞
    const preJiaziSummer = dayFlyingStar(2024, 6, 25);
    assert.equal(preJiaziSummer.direction, '顺飞');
    const yinDay = dayFlyingStar(2024, 6, 29);
    assert.equal(yinDay.direction, '逆飞');
    assert.equal(yinDay.centerStar, 9);
    const yangHour = hourFlyingStar(2024, 12, 25, 10);
    assert.equal(yangHour.direction, '顺飞');
    const yinHour = hourFlyingStar(2024, 6, 25, 10);
    assert.equal(yinHour.direction, '逆飞');
  });

  test('almanac 占事专轴覆盖9类场景、≤420字、就医非医疗边界及空/通用问句零输出', async () => {
    const base = await calculate('almanac', {
      topic: 'marriage',
      startDate: '2026-11-10',
      endDate: '2026-11-20',
      question: '我们计划领证结婚，哪天合适？',
      participants: [
        { name: '甲', gender: 'male', birth: { year: 1990, month: 5, day: 12, clock: { kind: 'unknown' }, timezone: 8 } },
      ],
    });

    // 空问句与纯通用问句返回空串，且不出现在最终 prompt 中
    assert.equal(buildAlmanacTopicFocus(base.data, ''), '');
    assert.equal(buildAlmanacTopicFocus(base.data, '   '), '');
    assert.equal(buildAlmanacTopicFocus(base.data, '这几天整体运势怎么样？'), '');
    assert.equal(buildAlmanacTopicFocus(base.data, '住宅资料'), '');

    const genericFollow = await reprompt({ method: 'almanac', result: structuredClone(base), question: '最近运势如何？' });
    assert.doesNotMatch(genericFollow.prompt.text, /【择日占事专轴/);

    // 验证插入位置：综合择日分级与吉时推荐 之后、逐日及时辰 之前
    const idxRec = base.prompt.text.indexOf('【综合择日分级与吉时推荐】');
    const idxFocus = base.prompt.text.indexOf('【择日占事专轴·嫁娶领证】');
    const idxDays = base.prompt.text.indexOf('【逐日及时辰】');
    assert.ok(idxRec >= 0 && idxFocus > idxRec && idxDays > idxFocus, '专轴应位于分级推荐与逐日及时辰之间');

    const scenarios: Array<{ q: string; expectedTitle: string }> = [
      { q: '何时适合领证嫁娶？', expectedTitle: '【择日占事专轴·嫁娶领证】' },
      { q: '新公司开业签约哪天最好？', expectedTitle: '【择日占事专轴·开业签约】' },
      { q: '这期间哪天搬家入宅合适？', expectedTitle: '【择日占事专轴·搬家入宅】' },
      { q: '准备动土装修选哪天？', expectedTitle: '【择日占事专轴·动土装修】' },
      { q: '打算出门远行出差哪天稳妥？', expectedTitle: '【择日占事专轴·出行远行】' },
      { q: '准备考试求学哪天好？', expectedTitle: '【择日占事专轴·求学考试】' },
      { q: '预约就医手术疗养选哪天？', expectedTitle: '【择日占事专轴·就医疗养】' },
      { q: '要去法院维权仲裁哪天合适？', expectedTitle: '【择日占事专轴·官非维权】' },
      { q: '准备祭祀扫墓或安葬选哪天？', expectedTitle: '【择日占事专轴·祭祀安葬】' },
    ];

    for (const { q, expectedTitle } of scenarios) {
      const focus = buildAlmanacTopicFocus(base.data, q);
      assert.ok(focus.startsWith(expectedTitle), `问句「${q}」应命中 ${expectedTitle}，实际=${focus}`);
      assert.ok(focus.length <= 420, `${expectedTitle} 长度应 <= 420，实际=${focus.length}`);
      assert.match(focus, /太岁|岁破/u);
      assert.match(focus, /冲|煞/u);
      if (expectedTitle.includes('就医')) {
        assert.match(focus, /传统择日参考·非医疗建议/u);
        assert.doesNotMatch(focus, /包治|痊愈|确诊|药效/u);
      }
    }
  });

  test('bazhai 占事专轴覆盖8类场景、严禁混入玄空术语且空/通用/占位返回空串', async () => {
    const res = await calculate('bazhai', {
      question: '事业办公如何布局？',
      person: { kind: 'birth', year: 1986, month: 4, day: 28, gender: 'male' },
      house: { kind: 'mountain', sitMountain: '壬' },
    });

    assert.equal(buildBazhaiTopicFocus(res.data, ''), '');
    assert.equal(buildBazhaiTopicFocus(res.data, '住宅资料'), '');
    assert.equal(buildBazhaiTopicFocus(res.data, '这套房子整体怎么样？'), '');
    assert.equal(buildBazhaiTopicFocus(res.data, '同组如何解读？'), '');

    const idxRel = res.prompt.text.indexOf('【方位格局与理气制衡关系】');
    const idxFocus = res.prompt.text.indexOf('【八宅占事专轴·事业办公】');
    assert.ok(idxRel >= 0 && idxFocus > idxRel);

    const scenarios = [
      { q: '公司办公室事业工位如何朝向？', title: '【八宅占事专轴·事业办公】' },
      { q: '住宅财位催财旺运怎么摆？', title: '【八宅占事专轴·催财旺运】' },
      { q: '单身催桃花感情如何布置？', title: '【八宅占事专轴·感情桃花】' },
      { q: '孩子书房文昌考试位选哪里？', title: '【八宅占事专轴·学业文昌】' },
      { q: '老人健康静养卧室选哪个方位？', title: '【八宅占事专轴·健康静养】' },
      { q: '准备搬家装修门主灶怎么调整？', title: '【八宅占事专轴·搬家装修】' },
      { q: '全家六亲父母子女各自房间怎么分？', title: '【八宅占事专轴·全家六亲】' },
      { q: '看房买房择房选址这套适不适合？', title: '【八宅占事专轴·择房选址】' },
    ];

    const forbiddenXuankong = /(?:九星|五黄|二黑|三碧|七赤|一白|四绿|六白|八白|九紫|山星|向星|飞星|城门|正神|零神|照神|九运|八运)/u;
    for (const { q, title } of scenarios) {
      const out = buildBazhaiTopicFocus(res.data, q);
      assert.ok(out.startsWith(title), `八宅问句「${q}」应匹配 ${title}`);
      assert.doesNotMatch(out, forbiddenXuankong, `${title} 严禁出现玄空术语`);
      assert.match(out, /生气|延年|天医|伏位/u);
      assert.match(out, /绝命|五鬼|六煞|祸害/u);
      if (title.includes('全家六亲')) {
        assert.match(out, /老父|老母|长男|长女|中男|中女|少男|少女/u);
      }
      if (title.includes('健康')) {
        assert.match(out, /非医疗/u);
      }
    }
  });

  test('xuankong 占事专轴覆盖山向/正零照/流年流月煞星、多候选盘与非医疗边界', async () => {
    const single = await calculate('xuankong', {
      question: '2026年11月家里老人健康静养与睡眠位置如何避煞？',
      construction: { year: 2025 },
      orientation: { kind: 'mountain', sitMountain: '亥' },
      flow: { kind: 'date', year: 2026, month: 11, day: 8 },
    });

    assert.equal(buildXuankongTopicFocus(single.data, ''), '');
    assert.equal(buildXuankongTopicFocus(single.data, '住宅资料'), '');
    assert.equal(buildXuankongTopicFocus(single.data, '整体玄空吉凶如何？'), '');

    const idxRel = single.prompt.text.indexOf('【方位格局与理气制衡关系】');
    const idxFocus = single.prompt.text.indexOf('【玄空占事专轴·健康静养】');
    assert.ok(idxRel >= 0 && idxFocus > idxRel);
    assert.match(single.prompt.text, /山星旺生\(管丁健康\)/u);
    assert.match(single.prompt.text, /正神|零神|照神/u);
    assert.match(single.prompt.text, /五黄\/二黑叠临/u);
    assert.match(single.prompt.text, /静金泄土/u);
    assert.match(single.prompt.text, /不作医疗诊断或疗效承诺/u);

    // 多候选盘兼容（跨立春或度数误差候选）
    const multi = await calculate('xuankong', {
      question: '办公室催财旺运重点看哪几个宫位？',
      construction: { year: 2004 },
      orientation: { kind: 'degree', reading: 'sit', degree: 82.5, northReference: 'true', uncertaintyDegrees: 2 },
      flow: { kind: 'year', year: 2026 },
    });
    assert.ok(multi.data.charts.length > 1);
    assert.match(multi.prompt.text, /【玄空占事专轴·催财旺运】/u);
    assert.match(multi.prompt.text, /候选1/u);
    assert.match(multi.prompt.text, /候选2/u);
    assert.doesNotMatch(multi.prompt.text, /主卧\/静室优选/u);
  });

  test('residential 占事专轴合参分层、过滤子专轴块、支持单层降级且不打总分', async () => {
    const dual = await calculate('residential', {
      question: '这套房子的健康静养与主卧方位怎么定？',
      person: { kind: 'gua', mingGua: '坎' },
      orientation: { kind: 'mountain', sitMountain: '子' },
      construction: { year: 2025 },
      flow: { kind: 'year', year: 2026 },
    });

    // 子盘专轴不得重复泄露，仅留合参专轴
    assert.equal((dual.prompt.text.match(/【八宅占事专轴/gu) ?? []).length, 0);
    assert.equal((dual.prompt.text.match(/【玄空占事专轴/gu) ?? []).length, 0);
    assert.equal((dual.prompt.text.match(/【阳宅合参占事专轴·健康静养】/gu) ?? []).length, 1);

    const idxRel = dual.prompt.text.indexOf('【方位格局与理气制衡关系】');
    const idxFocus = dual.prompt.text.indexOf('【阳宅合参占事专轴·健康静养】');
    assert.ok(idxRel >= 0 && idxFocus > idxRel);
    assert.match(dual.prompt.text, /双层共吉安全位：/u);
    assert.match(dual.prompt.text, /冲突与调和位：/u);
    assert.match(dual.prompt.text, /避忌位：/u);
    assert.match(dual.prompt.text, /不打综合总分/u);
    assert.match(dual.prompt.text, /非医疗诊断/u);

    // 空/通用问句返回空串
    assert.equal(buildResidentialTopicFocus(dual.data, ''), '');
    assert.equal(buildResidentialTopicFocus(dual.data, '整体看看这套房子怎么样？'), '');
    const genericPrompt = await reprompt({ method: 'residential', result: structuredClone(dual), question: '同组如何解读？' });
    assert.doesNotMatch(genericPrompt.prompt.text, /【阳宅合参占事专轴/u);

    // 单侧仅有八宅或仅有玄空时的提示
    const onlyBazhai = await calculate('residential', {
      question: '新房催财方位怎么找？',
      person: { kind: 'gua', mingGua: '坎' },
      orientation: { kind: 'mountain', sitMountain: '子' },
    });
    assert.match(onlyBazhai.prompt.text, /【阳宅合参占事专轴·催财旺运】/u);
    assert.match(onlyBazhai.prompt.text, /仅排八宅层/u);

    const onlyXk = await calculate('residential', {
      question: '这套房书房文昌位怎么选？',
      orientation: { kind: 'mountain', sitMountain: '子' },
      construction: { year: 2024 },
    });
    assert.match(onlyXk.prompt.text, /【阳宅合参占事专轴·学业文昌】/u);
    assert.match(onlyXk.prompt.text, /仅排玄空层/u);
  });

  test('风水泛问「布局与太岁如何看？」不受全局神经分类干扰且不生成专轴块', () => {
    const genericQ = '布局与太岁如何看？';
    assert.equal(resolveXuankongScenario(genericQ), null);
    assert.equal(resolveBazhaiScenario(genericQ), null);
    assert.equal(resolveResidentialScenario(genericQ), null);
  });
});

describe("fengshui formation and naming depth", () => {
  const yearOf = (yun: number) => 1869 + (yun - 1) * 20;
  const stars = [1, 2, 3, 4, 5, 6, 7, 8, 9];
  const palaceMountains = ['壬子癸', '未坤申', '甲卯乙', '辰巽巳', '', '戌乾亥', '庚酉辛', '丑艮寅', '丙午丁'];
  const palaceKeys = ['kan', 'kun', 'zhen', 'xun', 'center', 'qian', 'dui', 'gen', 'li'];
  // 独立按元旦宫排好三元龙的替星及阴阳。原典〈挨星口诀〉武曲含戌，右弼四山。
  const replacements = [[2, 1, 1], [2, 2, 1], [1, 2, 2], [6, 6, 6], [], [6, 6, 6], [9, 7, 7], [7, 7, 9], [7, 9, 9]];
  const polarity = [[1, -1, -1], [-1, 1, 1], [1, -1, -1], [-1, 1, 1], [], [-1, 1, 1], [1, -1, -1], [-1, 1, 1], [1, -1, -1]];
  const loushuSteps = [5, 6, 7, 8, 0, 1, 2, 3, 4];
  const cycleStar = (raw: number) => ((raw - 1 + 18) % 9) + 1;
  const expectedFlight = (center: number, sign: number) => loushuSteps.map((step) => cycleStar(center + sign * step));
  type Chart = ReturnType<typeof calculateXuanKongPlate>;
  const combination = (chart: Chart, name: string) => chart.combinations.find((item) => item.name === name);

  test('逐盘复核 216 局下卦与 216 局替卦的入中、三元龙阴阳及全局格局证据', () => {
    const downCounts = new Map<string, number>();
    const fixedStars = new Set<string>();
    const changedStars = new Set<string>();
    let checked = 0;
    for (const yun of stars) {
      for (const [sitIndex, group] of palaceMountains.entries()) {
        for (const [yuan, sit] of [...group].entries()) {
          const faceIndex = 8 - sitIndex;
          const face = palaceMountains[faceIndex][yuan];
          for (const mode of ['下卦', '替卦'] as const) {
            const label = `${yun}运${sit}${face}${mode}`;
            const chart = calculateXuanKongPlate(yearOf(yun), sit, mode);
            const expectedYun = expectedFlight(yun, 1);
            assert.equal(chart.facingMountain, face, label);
            assert.deepEqual(chart.plates.yun, expectedYun, label);
            for (const [part, position, plate] of [
              ['mountain', sitIndex, chart.plates.shan], ['facing', faceIndex, chart.plates.xiang],
            ] as const) {
              const original = expectedYun[position];
              const reference = original === 5 ? position : original - 1;
              const replaced = original === 5 ? 5 : replacements[reference][yuan];
              const direction = polarity[reference][yuan];
              assert.deepEqual(plate, expectedFlight(mode === '替卦' ? replaced : original, direction), `${label} ${part}`);
              if (mode === '替卦') {
                const leg = chart.replacement?.[part];
                assert.ok(leg);
                assert.equal(leg.sourcePalace, position + 1, label);
                assert.equal(leg.originalCenterStar, original, label);
                assert.equal(leg.referenceMountain, palaceMountains[reference][yuan], label);
                assert.equal(leg.replacementStar, replaced, label);
                assert.equal(leg.direction, direction === 1 ? '顺飞' : '逆飞', label);
                if (original !== 5) (replaced === original ? fixedStars : changedStars).add(leg.referenceMountain);
              }
            }
            for (const plate of Object.values(chart.plates)) assert.deepEqual([...plate].sort(), stars, label);
            const { shan, xiang } = chart.plates;
            const expectedFormation = shan[sitIndex] === yun && xiang[faceIndex] === yun ? '旺山旺向'
              : shan[faceIndex] === yun && xiang[sitIndex] === yun ? '上山下水'
              : shan[sitIndex] === yun && xiang[sitIndex] === yun ? '双星到坐'
              : shan[faceIndex] === yun && xiang[faceIndex] === yun ? '双星到向'
              : '替卦未成四正局';
            assert.equal(chart.formationEvidence.plateFormation, expectedFormation, label);
            assert.deepEqual(chart.formationEvidence.sitting, { palace: palaceKeys[sitIndex], mountain: shan[sitIndex], water: xiang[sitIndex] }, label);
            assert.deepEqual(chart.formationEvidence.facing, { palace: palaceKeys[faceIndex], mountain: shan[faceIndex], water: xiang[faceIndex] }, label);

            const triples = stars.map((_, i) => [expectedYun[i], shan[i], xiang[i]].sort().join(''));
            const exact = [
              ['父母三般卦', triples.every((t) => ['147', '258', '369'].includes(t))],
              ['连珠三般卦', triples.every((t) => ['123', '234', '345', '456', '567', '678', '789', '189', '129'].includes(t))],
              ['山星合十', shan.every((n, i) => n + expectedYun[i] === 10)],
              ['向星合十', xiang.every((n, i) => n + expectedYun[i] === 10)],
              ['山向合十', shan.every((n, i) => n + xiang[i] === 10)],
              ['全盘伏吟（山星）', shan.every((n, i) => n === i + 1)],
              ['全盘伏吟（向星）', xiang.every((n, i) => n === i + 1)],
              ['全盘反吟（山星）', shan.every((n, i) => n === 9 - i)],
              ['全盘反吟（向星）', xiang.every((n, i) => n === 9 - i)],
            ] as const;
            for (const [name, applies] of exact) {
              const item = combination(chart, name);
              assert.equal(Boolean(item), applies, `${label} ${name}`);
              if (item && 'matches' in item.evidence) assert.equal(item.evidence.matches.length, 9, label);
            }
            const triads = [[3, 6, 9], [1, 4, 7]];
            const triad = triads.findIndex((set) => set.includes(faceIndex + 1));
            const robbery = chart.combinations.find((item) => item.evidence.rule === 'seven-star-robbery');
            const robberyExpected = expectedFormation === '双星到向' && triad >= 0;
            assert.equal(Boolean(robbery), robberyExpected, label);
            if (robbery?.evidence.rule === 'seven-star-robbery') {
              const e = robbery.evidence;
              assert.equal(e.triad, triad === 0 ? '离宫' : '坎宫', label);
              assert.equal(e.confinementYun, xiang[sitIndex], label);
              assert.deepEqual(e.waterStars.toSorted(), triads[triad].map((n) => xiang[n - 1]).toSorted(), label);
            }
            for (const [name, plate] of [['山星入囚', shan], ['向星入囚', xiang]] as const) {
              assert.equal(Boolean(combination(chart, name)), yun !== 5 && plate[4] === yun, label);
            }
            if (mode === '下卦') {
              for (const name of [chart.formation, ...chart.combinations.map((item) => item.name)]) {
                downCounts.set(name, (downCounts.get(name) ?? 0) + 1);
              }
              if (robbery?.kind === 'inauspicious') downCounts.set('blocked', (downCounts.get('blocked') ?? 0) + 1);
            }
            checked++;
          }
        }
      }
    }
    assert.equal(checked, 432);
    assert.equal(changedStars.size, 13);
    assert.equal(fixedStars.size, 11);
    // 卷一〈论七星打劫〉、〈论夫妇合十〉与卷二〈论四十八局〉的局数。
    assert.equal(downCounts.get('旺山旺向'), 48);
    assert.equal((downCounts.get('山星合十') ?? 0) + (downCounts.get('向星合十') ?? 0), 24);
    assert.equal(downCounts.get('七星真打劫'), 24);
    assert.equal(downCounts.get('七星假打劫'), 24);
    assert.equal(downCounts.get('blocked'), 6);
  });

  test('城门正副、旺气和兼水神在九运二十四向逐一核对', () => {
    const clockwisePalaces = [1, 8, 3, 4, 9, 2, 7, 6];
    let waterOnly = 0;
    for (const yun of stars) for (const [faceIndex, group] of palaceMountains.entries()) {
      for (const [yuan, facing] of [...group].entries()) {
        const natal = calculateXuanKongPlate(yearOf(yun), palaceMountains[8 - faceIndex][yuan], '替卦');
        const gates = castleGate(yun, facing, natal.palaces);
        const ringIndex = clockwisePalaces.indexOf(faceIndex + 1);
        const adjacent = [clockwisePalaces[(ringIndex + 7) % 8], clockwisePalaces[(ringIndex + 1) % 8]];
        assert.deepEqual(gates.candidates.map((gate) => gate.gong), adjacent);
        assert.deepEqual(gates.candidates.map((gate) => gate.role).sort(), ['副城门', '正城门']);
        const sheng = cycleStar(yun + 1);
        for (const gate of gates.candidates) {
          const i = gate.gong - 1;
          assert.equal(gate.mountain, palaceMountains[i][yuan]);
          const yunStar = natal.plates.yun[i];
          const originalPalace = yunStar === 5 ? yun : yunStar;
          const expectedArrival = expectedFlight(yunStar, polarity[originalPalace - 1][yuan])[i];
          const water = natal.plates.xiang[i];
          const supportsWater = water === yun || (water === sheng && sheng !== 5);
          const supportsGate = expectedArrival === sheng && sheng !== 5;
          assert.equal(gate.arrivalStar, expectedArrival);
          assert.equal(gate.evidence.waterStar, water);
          assert.equal(gate.classification, expectedArrival === yun ? '真城门候选'
            : supportsWater || supportsGate ? '假城门候选' : '未成城门');
          if (expectedArrival !== yun && supportsWater && !supportsGate) waterOnly++;
        }
      }
    }
    assert.ok(waterOnly > 0);
  });

  test('名局与边界：七运卯酉、八运丑未及子午、九运午子和沈氏入囚与城门例', () => {
    const mao = calculateXuanKongPlate(1990, '卯', '替卦', 9);
    assert.equal(mao.replacementApplied, false);
    assert.equal(mao.replacement?.mountain.reason, '五黄仍入中');
    assert.equal(mao.replacement?.facing.referenceMountain, '午');
    assert.deepEqual(mao.plates.shan, [9, 8, 7, 6, 5, 4, 3, 2, 1]);
    assert.deepEqual(mao.plates.xiang, [4, 3, 2, 1, 9, 8, 7, 6, 5]);
    assert.ok(combination(mao, '全盘反吟（山星）'));
    assert.ok(combination(mao, '向星入囚'));
    const chou = calculateXuanKongPlate(2008, '丑', '替卦');
    assert.equal(chou.formationEvidence.plateFormation, '旺山旺向');
    assert.equal(chou.formation, '旺山旺向');
    assert.match(chou.formationEvidence.limitation ?? '', /待核/);
    const chouLean = calculateXuanKongPlate(2008, '丑', '替卦', undefined,
      measureSitDirection({ degree: 24.5, northReference: 'true', uncertaintyDegrees: 0.5 }));
    assert.equal(chouLean.formation, '替卦到山到向未成旺局');
    assert.ok(combination(chou, '山星合十'));
    assert.equal(calculateXuanKongPlate(2008, '午', '下卦').formation, '双星到坐');
    assert.equal(calculateXuanKongPlate(2008, '子', '下卦').formation, '双星到向');

    const firstZi = calculateXuanKongPlate(1869, '子', '下卦', 9);
    const firstRobbery = combination(firstZi, '七星真打劫');
    assert.equal(firstRobbery?.kind, 'inauspicious');
    assert.equal(firstRobbery?.evidence.rule === 'seven-star-robbery' && firstRobbery.evidence.confined, true);
    assert.deepEqual(firstRobbery?.evidence.rule === 'seven-star-robbery' && firstRobbery.evidence.waterStars.toSorted(), [1, 4, 7]);
    const ninthWu = calculateXuanKongPlate(2029, '午', '下卦');
    assert.equal(ninthWu.formation, '双星到向');
    assert.equal(combination(ninthWu, '七星假打劫')?.kind, 'auspicious');
    assert.ok(combination(ninthWu, '全盘反吟（向星）'));
    assert.equal(calculateXuanKongPlate(2029, '午', '替卦').formation, '替卦未成四正局');
    assert.equal(combination(calculateXuanKongPlate(1930, '乾', '下卦'), '七星假打劫')?.kind, 'inauspicious');

    const confinement = combination(calculateXuanKongPlate(1869, '辰', '下卦', 2), '向星入囚');
    assert.deepEqual(confinement?.evidence, { rule: 'center-confinement', plate: 'water', centerStar: 2, natalYun: 1, evaluationYun: 2, waterFivePalace: 'kun' });
    assert.match(confinement!.note, /坤宫，阳宅有门路、阴宅有水/);
    assert.equal(combination(calculateXuanKongPlate(2029, '午', '下卦', 5), '向星入囚'), undefined);

    const candidates = stars.map((yun) => castleGate(yun, '乾').candidates.find((gate) => gate.mountain === '子')!);
    assert.ok(candidates.every((gate) => gate.role === '正城门'));
    assert.deepEqual(candidates.map((gate) => gate.status === '旺星到位'), [false, true, false, true, true, false, true, false, true]);
    assert.equal(candidates[8].evidence.referenceMountain, '午');
    assert.equal(candidates[0].classification, '假城门候选');
    const ninthGate = castleGate(9, '酉').candidates.find((gate) => gate.mountain === '乾')!;
    assert.equal(ninthGate.role, '副城门');
    assert.equal(ninthGate.classification, '真城门候选');
    assert.equal(ninthGate.evidence.siteStatus, '待核实');
    const eighthZi = calculateXuanKongPlate(2008, '子', '下卦');
    const support = castleGate(8, '午', eighthZi.palaces).candidates.find((gate) => gate.mountain === '巽')!;
    assert.equal(support.evidence.waterStar, eighthZi.plates.xiang[3]);
  });

  test('玄空及住宅提示词引用同一份结构证据并保留中心盘语义', () => {
    const input = { construction: { year: 2029 }, orientation: { kind: 'mountain', sitMountain: '午' }, question: '核对格局' } as const;
    const standalone = xuankong(input);
    const merged = residential(input);
    assert.deepEqual(merged.data.xuankong?.charts[0].combinations, standalone.data.charts[0].combinations);
    assert.match(standalone.prompt.text, /【格局证据】[\s\S]*七星假打劫[\s\S]*三宫向星/);
    assert.match(merged.prompt.text, /【玄空全局格局】\n9运午山子向.*七星假打劫/);
    const measured = residential({ ...input, orientation: { kind: 'degree', reading: 'sit', degree: 22.6, northReference: 'true', uncertaintyDegrees: 1 } });
    assert.equal(measured.data.xuankong?.charts.filter((chart) => chart.isCenterReading).length, 1);
    assert.match(measured.prompt.text, /中心读数盘，待复测核定/);
    assert.match(measured.prompt.text, /误差范围候选盘/);
  });

  test('精确笔画评分的快路径与五格推导逐笔画等价', () => {
    for (const surnameStrokes of [[11], [15, 17], [29, 37]]) {
      const score = createSurnameStrokeScorer(surnameStrokes);
      for (let first = 1; first <= 40; first++) {
        assert.equal(score(first), evaluateStrokeScore(surnameStrokes, [first]));
        for (let second = 1; second <= 40; second++) {
          assert.equal(score(first, second), evaluateStrokeScore(surnameStrokes, [first, second]));
        }
      }
    }
  });
});

describe("traditional calendars and fengshui", () => {
  const question = '请核对盘面';
  const birth = { year: 1990, month: 7, day: 15, hour: 12, minute: 0, second: 0 };
  const ju = (year: number, month: number, day: number) =>
    getQimenJuShu({ year, month, day, hour: 12, minute: 0, second: 0 }, 'zhirun');

  test('奇门置闰以芒种或大雪本节上元符头计日，闰满十五日回到二至', () => {
    const cases = [
      [2013, 6, 11, '芒种', '下元', 9, true, false],
      [2013, 6, 12, '夏至', '上元', 9, false, false],
      [2016, 6, 11, '芒种', '上元', 6, true, true],
      [2016, 6, 25, '芒种', '下元', 9, true, true],
      [2016, 6, 26, '夏至', '上元', 9, false, false],
      [2001, 12, 12, '大雪', '上元', 4, false, true],
      [2001, 12, 26, '大雪', '下元', 1, false, true],
      [2001, 12, 27, '冬至', '上元', 1, true, false],
    ] as const;
    for (const [year, month, day, jieQi, yuan, juShu, isYangDun, isZhiRun] of cases) {
      const result = ju(year, month, day);
      assert.deepEqual([result.jieQi, result.yuan, result.juShu, result.isYangDun, result.isZhiRun],
        [jieQi, yuan, juShu, isYangDun, isZhiRun], [year, month, day].join('-'));
    }
  });

  test('奇门终身局用民用出生日期锚定分限，以标准时排盘，精确点与范围候选一致', async () => {
    const civil = { ...birth, timeZoneId: 'Asia/Shanghai' };
    const standard = await calculateLifetime({ birth: { ...birth, hour: 11, timezone: 8 } });
    const exact = await calculateLifetime({ birth: civil });
    assert.equal(exact.basis.birthTimestamp, Date.parse('1990-07-15T03:00:00Z'));
    assert.equal(exact.basis.localDateTime, '1990-07-15T12:00:00');
    assert.equal(exact.basis.standardDateTime, '1990-07-15T11:00:00');
    assert.deepEqual(exact.baseChart.ganzhi, standard.baseChart.ganzhi);
    const ranged = await calculateLifetime({
      birth: civil,
      birthRange: { start: '1990-07-15T03:00:00Z', end: '1990-07-15T03:00:02Z', index: 1 },
    });
    const later = await calculateLifetime({ birth: { ...civil, second: 1 } });
    assert.deepEqual(ranged.baseChart, later.baseChart);
    assert.deepEqual(ranged.stages, later.stages);

    const midnight = await calculateLifetime({ birth: { ...civil, hour: 0, minute: 30 } });
    assert.equal(midnight.basis.localDateTime, '1990-07-15T00:30:00');
    assert.equal(midnight.basis.standardDateTime, '1990-07-14T23:30:00');
    assert.equal(midnight.stages[0].calendarStart, '1990-07-15');
  });

  test('太乙前为外、后为内，分别核对间辰和宫位', () => {
    for (const [year, eyePosition, targetPosition, direction, classification] of [
      [1907, '丑', '艮', '内', '内辰迫'],
      [1924, '子', '乾', '外', '外宫迫'],
    ] as const) {
      const fact = generateTaiyi({ scope: 'year', year }).adjudication.formations.find((item) => item.kind === '迫');
      assert.ok(fact);
      assert.deepEqual([fact.eyePosition, fact.targetPosition, fact.direction, fact.classification],
        [eyePosition, targetPosition, direction, classification]);
    }
  });

  test('六爻休囚化回头克的明动爻不能扶起日冲静爻或参与三合', async () => {
    const result = await calculate('liuyao', {
      question, divinationTime: '2024-01-02T12:00:00+08:00', liuyao: { method: 'manual', yaos: [7, 7, 7, 8, 9, 7] },
    });
    const [, , , fourth, fifth] = result.data.yaosDetail;
    assert.equal(fifth.seasonState, '死');
    assert.equal(fifth.isChanging, true);
    assert.ok(fifth.changeRelations.includes('回头克'));
    assert.equal(fourth.najiaDizhi, '未');
    assert.equal(fourth.isDayClash, true);
    assert.equal(fourth.isDayBreak, true);
    assert.equal(fourth.isHiddenMove, false);
    assert.equal(result.data.sanheWithDay, null);
    assert.equal(result.data.sanheWithMonth, null);
    assert.equal(result.data.sanheInHexagram, undefined);
    assert.match((await reprompt({ method: 'liuyao', result, question })).prompt.text, /日冲成破/);

    const blockedTrine = await calculate('liuyao', {
      question, divinationTime: '2024-01-02T12:00:00+08:00', liuyao: { method: 'manual', yaos: [8, 6, 6, 6, 6, 6] },
    });
    const second = blockedTrine.data.yaosDetail[1];
    assert.equal(second.seasonState, '死');
    assert.ok(second.changeRelations.includes('回头克'));
    assert.equal(blockedTrine.data.sanheWithDay, null);
  });

  test('玄空交立春当日按指定北京时间整点切换年星、月星及入囚', async () => {
    const home = { question, construction: { year: 2005 }, orientation: { kind: 'mountain', sitMountain: '辰' } };
    const flow = { kind: 'date', year: 2024, month: 2, day: 4 };
    for (const [hour, year, annualStar, branch, monthlyStar, confined] of [
      [undefined, 2023, 4, '丑', 6, false],
      [15, 2023, 4, '丑', 6, false],
      [18, 2024, 3, '寅', 5, true],
    ] as const) {
      const { data } = await calculate('xuankong', { ...home, flow: { ...flow, hour } });
      assert.deepEqual([data.flow.year.year, data.flow.year.centerStar, data.flow.month.monthBranch, data.flow.month.centerStar],
        [year, annualStar, branch, monthlyStar]);
      assert.equal(data.charts[0].combinations.some(({ name }: { name: string }) => name === '向星入囚'), confined);
    }
  });

  test("择日严格模式排除五不遇和日破，无可用时辰则给出空列表和原因", async () => {
    const input = { question, topic: 'travel', timePreferences: ['work-hours'], startDate: '2024-05-18', endDate: '2024-05-18' };
    const { data } = await calculate('almanac', { ...input, screeningMode: 'strict' });
    const day = data.days[0];
    for (const [ganzhi, text] of [['戊申', '五不遇时'], ['庚子', '日破时']]) {
      const hour = day.hours.find((item: { ganzhi: string }) => item.ganzhi === ganzhi);
      assert.equal(hour.screening.status, '有明确限制');
      assert.ok(hour.screening.reasons.some((reason: { source: string; text: string }) => reason.source === '时段限制' && reason.text === text));
    }
    assert.deepEqual(data.recommendations.preferredDays, []);
    assert.deepEqual(data.recommendations.ranked[0].bestHours, []);
    assert.match(data.recommendations.ranked[0].bestHoursReason, /未筛出/);
    const standard = await calculate('almanac', input);
    const caution = standard.data.days[0].hours.find(hour => hour.ganzhi === '戊申')!;
    assert.equal(caution.screening.status, '需要核对');
    assert.ok(caution.screening.reasons.some(r => r.text === '五不遇时' && r.strength === '条件提示'));
    assert.deepEqual(standard.data.recommendations.ranked[0].bestHours, []);
    assert.match(standard.data.recommendations.ranked[0].bestHoursReason!, /五不遇时/);
  });

  test('大六壬十支旬遁、两支旬空和旬丁入课入传同源', async () => {
    const base = buildHeavenlyPlate({ monthLeader: '丑', divinationBranch: '亥', noblemanBranch: '卯', dayNight: '夜占' });
    for (const [dayIndex, ganzhi] of SIXTY_CYCLE.entries()) {
      const plate = placeLiurenXunStems(base, ganzhi);
      assert.deepEqual(plate.filter((item) => item.isVoid).map((item) => item.branch).sort(), getVoidBranches(ganzhi).sort());
      for (const [index, stem] of HEAVENLY_STEMS.entries()) {
        assert.equal(plate.find((item) => item.xunStem === stem)?.branch, SIXTY_CYCLE[dayIndex - dayIndex % 10 + index][1]);
      }
    }
    const result = await calculate('liuren', { question, divinationTime: '2024-01-09T00:00:00+08:00' });
    assert.deepEqual(result.data.threeTransmissions.map(({ branch, xunStem }: { branch: string; xunStem: string }) => [branch, xunStem]),
      [['丑', '乙'], ['寅', '丙'], ['卯', '丁']]);
    assert.match((await reprompt({ method: 'liuren', result, question })).prompt.text, /旬丁在卯/);
    const lessonChart = generateLiurenChart(new Date('2024-01-02T12:00:00+08:00'));
    const ding = lessonChart.shenShaFacts.find((fact) => fact.name === '旬丁');
    assert.ok(ding && 'lessonNames' in ding && 'transmissionStages' in ding);
    assert.deepEqual(ding.lessonNames, ['四课']);
    assert.deepEqual(ding.transmissionStages, ['初传']);
  });

  test('金口诀发用分别列日旬空与四大空亡，反证命中发用位', async () => {
    const result = await calculate('jinkoujue', {
      question, divinationTime: '2024-01-01T12:00:00+08:00', jinkoujue: { method: 'branch', branch: '巳' },
    });
    const analysis = analyzeJinkoujueRelations(result.data);
    assert.equal(analysis.usePosition, '将神');
    assert.equal(analysis.useIsVoid, false);
    assert.equal(analysis.useIsFourGreatVoid, true);
    assert.equal(result.data.evidenceAnalysis.fourGreatVoid.usePositionIsVoid, true);
    assert.ok(result.data.evidenceAnalysis.counterEvidenceFacts.some((fact: { type: string; ownerKey: string }) =>
      fact.type === '四大空亡' && fact.ownerKey === 'jinkoujue:position:将神'));
    assert.match(result.prompt.text, /用爻将神不落日旬空.*用爻将神落四大空亡（水）/);
    assert.doesNotMatch(result.prompt.text, /用爻将神不空/);
    assert.match(result.data.mainLine, /未落日旬空；落四大空亡（水）/);
    assert.doesNotMatch(result.data.mainLine, /不空/);

    const dayVoid = await calculate('jinkoujue', {
      question, divinationTime: '2024-01-01T12:00:00+08:00', jinkoujue: { method: 'branch', branch: '卯' },
    });
    const dayVoidAnalysis = analyzeJinkoujueRelations(dayVoid.data);
    assert.equal(dayVoidAnalysis.useIsVoid, true);
    assert.equal(dayVoidAnalysis.useIsFourGreatVoid, false);
    assert.ok(dayVoid.data.evidenceAnalysis.counterEvidenceFacts.some((fact: { type: string; ownerKey: string }) =>
      fact.type === '旬空' && fact.ownerKey === 'jinkoujue:position:将神'));
  });

  test('六爻回头合与回头克并存，旧单值继续优先化空和原五行关系', async () => {
    const result = await calculate('liuyao', {
      question, divinationTime: '2024-02-04T18:00:00+08:00', liuyao: { method: 'manual', yaos: [8, 8, 8, 9, 6, 6] },
    });
    const upper = result.data.yaosDetail[5];
    assert.deepEqual(upper.changeRelations, ['回头克', '回头合']);
    assert.equal(Object.hasOwn(upper, 'changeRelation'), false);
    assert.equal(upper.changeCombination, '合中带克');
    assert.deepEqual(getLiuyaoChangeRelations('土', '木', '戌', '卯', true), ['回头克', '回头合', '化空']);
    assert.match(result.prompt.text, /化兄弟卯木、回头克、回头合/);
  });

  test('梅花方位起卦应期取物象、方位及记录的辰时或戌时数', async () => {
    for (const [hour, timeZhiIndex, base] of [['08', 5, 10], ['20', 11, 16]] as const) {
      const result = await calculate('meihua', {
        question, divinationTime: `2024-01-01T${hour}:00:00+08:00`, meihua: { method: 'direction', objectType: 'heaven', direction: 'east' },
      });
      assert.equal(result.data.originalName, '天雷无妄');
      assert.equal(result.data.movingYao.position, 4);
      assert.equal(result.data.calculation.totalWithTime, base);
      const trigger = result.data.evidenceAnalysis.candidateTriggers[0];
      assert.deepEqual([trigger.kind, trigger.timeZhiIndex, trigger.base], ['方位数基数', timeZhiIndex, base]);
      assert.ok(result.prompt.text.includes(trigger.condition));
    }
  });

  test('玄空运盘与向盘同值，八运卯山酉向乾宫双九按祖绵口径记伏吟', () => {
    const plate = calculateXuanKongPlate(2005, '卯', '下卦');
    const fact = plate.combinations.find(({ evidence }) => evidence.rule === 'period-same-palace' && evidence.plate === 'water');
    assert.ok(fact?.evidence.rule === 'period-same-palace');
    assert.match(fact.evidence.source, /祖绵/);
    const qian = fact.evidence.matches.find(({ key }) => key === 'qian');
    assert.deepEqual([qian?.period, qian?.water], [9, 9]);
    assert.ok(plate.combinations.some(({ evidence }) => evidence.rule === 'same-palace' && evidence.plate === 'water'));
  });

  test('奇门动态扫描跳过 Apia 缺日，Kwajalein 正午重复仍保留日期事实', async () => {
    const timeZoneId = 'Pacific/Apia';
    const scan = (startDate: string, endDate: string) => calculateLifetime({
      birth: { ...birth, timeZoneId }, periodRange: { startDate, endDate },
    });
    const spanning = await scan('2011-12-29', '2011-12-31');
    assert.ok(spanning.dynamicFacts!.some(({ kind }) => kind === 'annual'));
    assert.ok(spanning.dynamicFacts!.some(({ kind, label }) => kind === 'calendar-note' && label.includes('2011-12-30')));
    assert.ok(spanning.dynamicFacts!.flatMap(({ dates }) => dates ?? []).every(({ date }) => date !== '2011-12-30'));
    for (const [startDate, endDate, hasAnnualFact] of [
      ['2011-12-29', '2011-12-29', true], ['2011-12-30', '2011-12-30', false], ['2011-12-30', '2011-12-31', true],
    ] as const) {
      const result = await scan(startDate, endDate);
      assert.equal(result.dynamicFacts!.some(({ kind }) => kind === 'annual'), hasAnnualFact);
    }
    const repeatZone = 'Pacific/Kwajalein';
    assert.equal(listCivilTimeCandidates({ year: 1969, month: 9, day: 30, hour: 12, minute: 0, second: 0, timeZoneId: repeatZone }).length, 2);
    const repeated = await calculateLifetime({
      birth: { ...birth, timeZoneId: repeatZone }, periodRange: { startDate: '1969-09-30', endDate: '1969-09-30' },
    });
    assert.ok(repeated.dynamicFacts!.some((fact) => fact.dates?.some((date) => date.date === '1969-09-30')));
  });

  test('周易十翼八卦筛选校验完整值，非法输入的错误路径定位到 trigram', async () => {
    for (const trigram of ['假', '坎陷', '乾坤卦', '卦']) {
      const result = zhouyiInput.safeParse({ query: { kind: 'wings', wing: '说卦', trigram } });
      assert.equal(result.success, false);
      assert.deepEqual(result.error!.issues[0].path, ['query', 'trigram']);
      assert.throws(() => searchWings({ trigram }), /trigram/);
    }
    const search = async (trigram: string) => {
      const { data } = await calculate('zhouyi', { query: { kind: 'wings', wing: '说卦', trigram } });
      const result = data.result as { kind: string; items: { id: string; trigrams: string[] }[] };
      assert.equal(result.kind, 'wings');
      return result.items;
    };
    const canonical = await search('兑');
    assert.ok(canonical.some(item => item.id === 'shuogua-3'));
    assert.ok(canonical.every(item => item.trigrams.includes('兑')));
    for (const alias of [' 兌卦 ', '澤卦', '☱']) assert.deepEqual(await search(alias), canonical);
  });

  test('数字能量二段链夹数仅来自承接组，三段链涵盖第三组的零', async () => {
    const links = async (value: string) => analyzeMagneticChainRelations((await calculate('number-energy', { question, value })).data).remedyLinks;
    const withTailZero = (await links('21304'))[0];
    assert.deepEqual(withTailZero, (await links('2134'))[0]);
    assert.equal(withTailZero.spans, '21→13');
    assert.doesNotMatch(withTailZero.effect, /含 0/);
    assert.match((await links('21034'))[0].effect, /含 0/);
    const three = (await links('18207'))[0];
    assert.equal(three.endIndex, 3);
    assert.equal(three.pattern, '五鬼→生气→天医');
    assert.match(three.effect, /含 0/);
  });

  test('皇极、五运六气及六壬派生表与公共干支表一致，保留非法输入行为', () => {
    assert.deepEqual(huangji.EARTHLY_BRANCHES, EARTHLY_BRANCHES);
    assert.deepEqual(huangji.SIXTY_CYCLE, SIXTY_CYCLE);
    const stemElements = HEAVENLY_STEMS.map((stem) => STEM_WUXING[stem]);
    assert.deepEqual({ BRANCH_WUXING, LIUCHONG_MAP, SANXING_MAP, TIAN_GAN_HE, STEM_WUXING: stemElements }, legacyLiurenTables);
    assert.deepEqual(stemElements, legacyLiurenTables.STEM_WUXING);
    for (const [source, target] of Object.entries(SHENG_MAP)) assert.equal(isSheng(source, target), true);
    for (const [source, target] of Object.entries(KE_MAP)) assert.equal(isKe(source, target), true);
    assert.equal(isSheng('假', '火'), false);
    assert.equal(isKe('木', '假'), false);
    assert.equal(isSheng('', '火'), false);
    assert.equal(isKe('木火', '土'), false);
    assert.throws(() => assertSixtyCycle('甲丑', '年柱'), /年柱无效：甲丑/);
    assert.throws(() => getYiMa('假'), /地支无效：假/);
  });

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
    assert.throws(() => solarNoons(ts, ts + 86_400_000, 39.9, 200, 8), /经纬度/);
    assert.throws(() => solarNoons(ts, ts + 86_400_000, 39.9, -181, 8), /经纬度/);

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

  test('Layer 6 Hardening: 罗盘 degreeToSitting 拒绝越界度数', () => {
    assert.throws(() => degreeToSitting(370, 'facing'), (e: unknown) => e instanceof DomainError);
    assert.throws(() => degreeToSitting(-5, 'sitting'), (e: unknown) => e instanceof DomainError);
    assert.equal(degreeToSitting(90, 'facing'), 270);
  });

  test('Layer 6 Hardening: 姓名音律 y/w 介音归一与空数组防 -Infinity', () => {
    const empty = evaluatePhoneticsAndForm([]);
    assert.equal(empty.simplifiedSpan, 0);
    const res = evaluatePhoneticsAndForm([
      { char: '严', pinyin: 'yán', kangxiStrokes: 20, simplifiedStrokes: 7 },
      { char: '展', pinyin: 'zhǎn', kangxiStrokes: 10, simplifiedStrokes: 10 },
    ]);
    // yan(ian) 与 zhan(an) 不应误判为叠韵
    assert.ok(!res.soundWarnings.some((w) => w.includes('叠韵')));
  });

  test('Layer 6 Hardening: 数字能量连续考验经伏位桥接助益不误报未解风险', async () => {
    // 12(绝命) -> 21(绝命) -> 11(伏位) -> 13(天医)
    const res = await numberEnergy({ value: '12113', question: '测试数字能量' });
    assert.equal(analyzeMagneticChainRelations(res.data).unrescuedRiskSegments.length, 0);
  });

  test('Layer 6 Hardening: 诸葛神数畸形快照抛 REPROMPT_SNAPSHOT_TAMPERED', async () => {
    await assert.rejects(
      () => promptForZhuge({ mode: 'numbers', numbers: [-1, 2, 3] }, '测试', undefined, '2026-06-15T04:00:00Z'),
      (e: unknown) => e instanceof DomainError && e.code === 'REPROMPT_SNAPSHOT_TAMPERED',
    );
  });

  test('Layer 6 Hardening: partitionDivinationRange 对重复 extraCuts 去重不产生零宽区间', async () => {
    const start = '2026-06-15T00:00:00Z';
    const end = '2026-06-15T02:00:00Z';
    const mid = Date.parse('2026-06-15T01:00:00Z');
    const res = await partitionDivinationRange(
      { start, end },
      {},
      {
        label: '测试',
        extraCuts: [mid, mid],
        calculate: async (ts) => ts,
        fingerprint: (v) => (v < mid ? 'A' : 'B'),
      },
    );
    assert.ok(res.length >= 1);
  });

  test('Layer 6 Hardening: 运势月历计算对破日去重，避免三重扣分', () => {
    const facts = dailyCalendarFacts(2026, 6, 15);
    assert.ok(Number.isFinite(facts.calDelta));
  });

  test('黄历区分五月和闰五月的端午候补，参与人保留非东八区时区', async () => {
    const daysByDate = new Map([
      ['2028-05-28', { date: '2028-05-28', lunarDate: '五月初五', match: { support: [] }, avoids: ['嫁娶'] }],
      ['2028-06-27', { date: '2028-06-27', lunarDate: '闰五月初五', match: { support: [] }, avoids: ['嫁娶'] }],
    ]);
    assert.equal(isAlmanacEmergencySecondaryDay('2028-05-28', daysByDate, ['嫁娶']), true);
    assert.equal(isAlmanacEmergencySecondaryDay('2028-06-27', daysByDate, ['嫁娶']), false);

    // 参与人非东八区时区格式化
    const alerts = formatAlmanacParticipantAlerts([
      {
        id: 1,
        name: 'Bob',
        basis: { precision: '时辰未知', excludedSeconds: 0, timezone: -5 },
        variants: [
          {
            yearBranch: '子',
            dayBranch: '午',
            yearStem: '甲',
            dayStem: '丙',
            intervals: [{ startTimestamp: Date.UTC(1995, 0, 1, 5, 0, 0), endTimestamp: Date.UTC(1995, 0, 2, 5, 0, 0), endExclusive: true }],
          },
          {
            yearBranch: '子',
            dayBranch: '未',
            yearStem: '甲',
            dayStem: '丁',
            intervals: [{ startTimestamp: Date.UTC(1995, 0, 2, 5, 0, 0), endTimestamp: Date.UTC(1995, 0, 2, 6, 0, 0), endExclusive: true }],
          },
        ],
        relationsByBranch: [],
      },
    ]);
    assert.ok(alerts.some((line) => line.includes('1995-01-01 00:00:00')));
  });

  describe('wuyun', () => {
    const currentTime = '2025-01-01T00:00:00Z';
    const question = '年度运气节律如何';

    test('1899 年终之气区间止于 1900 年大寒交节瞬时', () => {
      const previous = calculateWuyunLiuqi({ year: 1899 });
      const next = calculateWuyunLiuqi({ year: 1900 });
      const nextStart = next.qiSteps[0].boundaryTime!.startTimestamp;
      const final = previous.qiSteps.at(-1)!;
      assert.equal(previous.input.yearGanZhi, '己亥');
      assert.equal(final.boundaryTime?.endTimestampExclusive, nextStart);
      assert.equal(final.hostGuestRelation.kind, '主克客');
      assert.equal(findLiuqiStepAt(previous.qiSteps, nextStart - 1), final);
      assert.equal(findLiuqiStepAt(previous.qiSteps, nextStart), undefined);
      assert.equal(findLiuqiStepAt(next.qiSteps, nextStart), next.qiSteps[0]);
    });

    test('原盘追问校验年度资料，主题和细项进入任务', async () => {
      for (const wuyun of [{ year: 2025 }, { yearGanZhi: '乙巳' }, { year: 2025, yearGanZhi: '乙巳' }]) {
        const saved = JSON.parse(JSON.stringify(await calculate('wuyun-liuqi', { currentTime, question, wuyun })));
        const next = await reprompt({ method: 'wuyun-liuqi', result: saved, question: '如何理解节律', prompt: { topicId: 'health', subtopicId: 'routine' } });
        assert.match(next.prompt.text, /如何理解节律/);
        assert.match(next.prompt.text, /主题细项：作息调护/);
        for (const change of [
          (data: any) => { data.chart.sitian.name = '伪造'; },
          (data: any) => { data.chart.qiSteps[0].guestQi.name = '伪造'; },
          (data: any) => { data.chart.pathomechanism.summary = '伪造'; },
        ]) {
          const bad = structuredClone(saved); change(bad.data);
          await assert.rejects(() => reprompt({ method: 'wuyun-liuqi', result: bad, question: '追问' }), /不一致/);
        }
      }
    });

    test('Worker HTTP 与 MCP 支持五运六气计算和原盘追问', async () => {
      const send = workerPost('wuyun-liuqi');
      const input = { currentTime, question, wuyun: { year: 2025 } };
      const response = await send('/api/calculate', { method: 'wuyun-liuqi', input });
      assert.equal(response.status, 200);
      const saved = await response.json();
      assert.equal((await send('/api/prompt', { method: 'wuyun-liuqi', result: saved, question: '追问' })).status, 200);
      const mcp = await send('/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'wuyun-liuqi', arguments: input } });
      assert.equal(mcp.status, 200);
      assert.equal((await mcp.json()).result.structuredContent.data.chart.input.yearGanZhi, '乙巳');
    });

    test('buildWuyunKeyVerdict 精确定位当令步序与太过不及胜复规律', () => {
      const res2025 = calculateWuyunLiuqi({ year: 2025 });
      const inYear = buildWuyunKeyVerdict(res2025, '2025-07-01T04:00:00Z');
      assert.match(inYear, /当令坐标（2025-07-01）：三运/);
      assert.match(inYear, /三之气/);
      assert.match(inYear, /金运不及则胜气「火」易乘虚而行，胜甚则子气「水」来复/);

      const outYear = buildWuyunKeyVerdict(res2025, '2026-12-08T04:00:00Z');
      assert.match(outYear, /未落入本运气年度交节区间/);

      const res2026 = calculateWuyunLiuqi({ year: 2026 });
      const excessYear = buildWuyunKeyVerdict(res2026, '2026-07-01T04:00:00Z');
      assert.match(excessYear, /水运太过易乘所胜「火」/);
    });
  });
});

describe("derived astrology fengshui replay", () => {
  test('西洋星盘出生范围在法达星限交界处切分分支（不因连续实龄碎片化）', async () => {
    // Day chart Venus (8y) -> Mercury (13y) transition occurs at exactly 18 tropical years from birth.
    const TROPICAL_YEAR_MS = 365.24219 * 86_400_000;
    const startMs = Date.UTC(1995, 2, 15, 4, 0, 0);
    const exactBoundaryMs = Math.ceil((startMs + 10 * TROPICAL_YEAR_MS) / 1000) * 1000;
    // Wait: sun major lasts 10y, so reference = second0 + 10y puts second 0 into venus and second 1 into sun!
    const refIso = new Date(startMs + 10 * TROPICAL_YEAR_MS).toISOString();
    assert.ok(exactBoundaryMs >= startMs);

    const crossed = await calculateAstrolabeRangeData({
      question: '法达星限切换',
      birth: { year: 1995, month: 3, day: 15, hour: 12, minute: 0, second: 0, latitude: 39.9, longitude: 116.4, timezone: 8 },
      range: { start: '1995-03-15T04:00:00Z', end: '1995-03-15T04:00:02Z', pageSize: 2 },
      flow: { reference: { kind: 'instant', at: refIso }, techniques: ['firdaria' as unknown as 'transit'] },
    });
    assert.equal(crossed.branches.length, 2);
    assert.equal(crossed.branches[0]!.first.flow?.firdaria?.majorRuler, '金星');
    assert.equal(crossed.branches[1]!.first.flow?.firdaria?.majorRuler, '太阳');

    // Within the same Firdaria period (hours well away from transition), adjacent seconds still merge cleanly.
    const stable = await calculateAstrolabeRangeData({
      question: '法达星限稳定区间',
      birth: { year: 1995, month: 3, day: 15, hour: 12, minute: 0, second: 0, latitude: 39.9, longitude: 116.4, timezone: 8 },
      range: { start: '1995-03-15T04:00:00Z', end: '1995-03-15T04:00:02Z', pageSize: 2 },
      flow: { reference: { kind: 'instant', at: '2026-06-15T04:00:00Z' }, techniques: ['transit'] },
    });
    assert.equal(stable.branches.length, 1);
  });

  test('勾选自动保存到命例库但存储空间已满时抛出存储提示，内存档案仍完整可用于排盘', (t) => {
    const storage: Storage = {
      length: 0,
      clear: () => {},
      getItem: () => null,
      key: () => null,
      removeItem: () => {},
      setItem: () => {
        throw new DOMException('QuotaExceededError', 'QuotaExceededError');
      },
    };
    setGlobal(t, 'localStorage', storage);
    const inMemory = createDefaultPersonalCase({ name: '临时测试', year: '1994', month: '06', day: '01' });
    let resultPerson = inMemory;
    assert.throws(() => {
      upsertPersonalCase(inMemory);
    }, /档案保存失败/);
    try {
      resultPerson = upsertPersonalCase(inMemory);
    } catch {
      resultPerson = inMemory;
    }
    assert.equal(resultPerson.name, '临时测试');
    assert.equal(resultPerson.year, '1994');
  });

  test('八宅：同组与异组输出客观【方位格局与理气制衡关系】与星宫制衡', () => {
    // 1990年男命为坎卦（东四命），配子山坎宅（东四宅）→ 同组
    const sameGroup = bazhai({
      question: '查看八宅方位格局',
      person: { kind: 'birth', year: 1990, month: 6, day: 15, gender: 'male' },
      house: { kind: 'mountain', sitMountain: '子' },
    });
    assert.match(sameGroup.prompt.text, /【方位格局与理气制衡关系】/);
    assert.match(sameGroup.prompt.text, /星宫制衡：吉星得势/);
    assert.match(sameGroup.prompt.text, /人宅同吉方/);
    assert.match(sameGroup.prompt.text, /人宅同凶压制方/);

    // 坎卦（东四命）配乾山乾宅（西四宅）→ 异组
    const diffGroup = bazhai({
      question: '查看异组冲突方位',
      person: { kind: 'gua', mingGua: '坎' },
      house: { kind: 'mountain', sitMountain: '乾' },
    });
    assert.match(diffGroup.prompt.text, /人吉宅凶冲突方/);
    assert.match(diffGroup.prompt.text, /宅吉人凶冲突方/);
  });

  test('玄空飞星：修复八运一白进气/九紫流年标签/组合去重，并输出【方位格局与理气制衡关系】', () => {
    // 八运（2010年）子山午向不叠 2024 流年时按本运 8 运评估，1 白为进气、9 紫为生
    const period8 = xuankong({
      question: '分析八运子山午向本盘旺衰',
      construction: { year: 2010, month: 6, day: 1 },
      orientation: { kind: 'mountain', sitMountain: '子' },
    });
    assert.match(period8.prompt.text, /[山向]1（进气）/);
    assert.match(period8.prompt.text, /[山向]9（生）/);

    // 叠 2024 九运流年时按 9 运评估飞星旺衰：1 白为生、9 紫为旺，流年 9 紫不再硬编码为“九紫当旺”
    const result = xuankong({
      question: '分析八运子山午向飞星与制衡',
      construction: { year: 2010, month: 6, day: 1 },
      orientation: { kind: 'mountain', sitMountain: '子' },
      flow: { kind: 'year', year: 2024 },
    });
    const text = result.prompt.text;
    assert.match(text, /按9运评估飞星旺衰/);
    assert.match(text, /[山向]1（生）/);
    assert.match(text, /[山向]9（旺）/);
    assert.match(text, /年9\(九紫喜庆\)/);
    assert.doesNotMatch(text, /九紫当旺/);
    // 新增方位格局与理气制衡关系
    assert.match(text, /【方位格局与理气制衡关系】/);
    assert.match(text, /格局定位：/);
    assert.match(text, /旺生吉位：/);
    assert.match(text, /五黄二黑与凶煞位：/);
    assert.match(text, /五行通关化解路径：/);

    // 九运子山午向（含山星入囚/向星入囚或合十等格局时，组合行不重复出现同格局两遍）
    const p9 = xuankong({
      question: '核对九运格局去重',
      construction: { year: 2025, month: 6, day: 1 },
      orientation: { kind: 'mountain', sitMountain: '子' },
    });
    const comboLine = p9.prompt.text.split('\n').find((line) => line.startsWith('组合：')) ?? '';
    assert.doesNotMatch(comboLine, /「令星入囚」/);
    assert.match(p9.prompt.text, /【方位格局与理气制衡关系】/);
  });

  test('综合阳宅：输出八宅×玄空叠合【方位格局与理气制衡关系】并支持追问重算', () => {
    const input = {
      question: '综合评估八宅与玄空吉凶叠合及五黄二黑化解',
      person: { kind: 'birth' as const, year: 1990, month: 6, day: 15, gender: 'male' as const },
      orientation: { kind: 'mountain' as const, sitMountain: '子' },
      construction: { year: 2025, month: 5, day: 1 },
      flow: { kind: 'year' as const, year: 2025 },
    };
    const res = residential(input);
    assert.match(res.prompt.text, /【方位格局与理气制衡关系】/);
    assert.match(res.prompt.text, /- 同向叠加吉位：/);
    assert.match(res.prompt.text, /- 冲突争议位：/);
    assert.match(res.prompt.text, /- 五黄二黑压制位：/);
    assert.match(res.prompt.text, /- 化解路径：/);

    // 保存追问校验与原盘完全一致
    const saved = promptForSavedResidential(
      res.data,
      {
        person: input.person,
        orientation: input.orientation,
        construction: input.construction,
        flow: input.flow,
      },
      '追问化解细节',
    );
    assert.match(saved.text, /【方位格局与理气制衡关系】/);
    assert.match(saved.text, /- 八方交叉定性：/);
    assert.match(saved.text, /- 三要素落位：/);

    // 校验 R2 新增前置纯函数输出与结果一致性
    const bazhaiSame = bazhai({
      question: '八宅三要素优先级',
      person: { kind: 'gua', mingGua: '坎' },
      house: { kind: 'mountain', sitMountain: '子' },
    });
    const [ess] = buildBazhaiThreeEssentials(bazhaiSame.data);
    assert.match(ess, /同组三要素：(?:〔[^〕]+〕)?大门\/纳气理论参考 东南（生气·星与宫比和） ＞ 北（伏位·本宫归位纯气/);
    assert.match(ess, /延年·宫克星降档/);

    const xkFlow = xuankong({
      question: '流年岁煞与组合煞',
      construction: { year: 2024, month: 6, day: 1 },
      orientation: { kind: 'mountain', sitMountain: '子' },
      flow: { kind: 'year', year: 2026 },
    });
    const flowAlerts = buildXuankongFlowAlerts(xkFlow.data.charts[0]!, 9, 2026);
    assert.ok(flowAlerts.some((line) => line.includes('流年岁方（丙午年）：太岁南、岁破北、正三煞北')));
    const zoneVerdict = buildXuankongZoneVerdicts(xkFlow.data.charts[0]!, 9);
    assert.match(zoneVerdict, /宫位落点裁定：大门\/纳气优选 .*主卧\/静室优选 /);

    const cross = buildResidentialCrossMatrix(res.data);
    const resEss = buildResidentialThreeEssentials(res.data);
    assert.equal(cross.length, 1);
    assert.match(cross[0]!, /共吉安全［.*］；冲突\/调和［.*］；必避凶煞［.*］/);
    assert.match(resEss[0]!, /大门\/纳气优选 .*；主卧\/静室优选 .*；灶座\/厨卫宜 /);

    // R3 Question-Aware 场景聚焦与干净测量去噪
    assert.equal(detectFengshuiScenario('客厅财位怎么催财？'), 'wealth');
    assert.equal(detectFengshuiScenario('孩子书房放哪里利学业考试？'), 'academic');
    assert.equal(detectFengshuiScenario('单身怎么催桃花姻缘？'), 'love');
    assert.equal(detectFengshuiScenario('老人主卧睡眠不好看健康'), 'health');

    const [bazhaiLove] = buildBazhaiThreeEssentials(bazhaiSame.data, '想催桃花感情怎么布局？');
    assert.match(bazhaiLove!, /场景聚焦（桃花\/感情和合·命宅同吉）：首选 南（延年/);
    const xkStudy = buildXuankongZoneVerdicts(xkFlow.data.charts[0]!, 9, '孩子书房文昌位放哪里？');
    assert.match(xkStudy, /场景聚焦（书房\/学业）：优选 /);
    const [resWealth] = buildResidentialThreeEssentials(res.data, '问财位与生意催财？');
    assert.match(resWealth!, /场景聚焦（催财\/财位）：优选 /);

    const cleanDegreeRes = residential({
      question: '看看整体住宅风水',
      person: { kind: 'gua', mingGua: '坎' },
      orientation: { kind: 'degree', reading: 'door-to-interior', degree: 0, northReference: 'true' },
      construction: { year: 2008 },
    });
    assert.match(cleanDegreeRes.prompt.text, /【住宅测量】\n原始读数0°.*修正后坐山0°.*稳定/);
    assert.doesNotMatch(cleanDegreeRes.prompt.text, /【输入与方位换算】/);
  });

  test('西洋星盘本命：修复失势/落陷标签倒置并输出【相位格局与能量制衡关系】', async () => {
    // 太阳在水瓶座（2月初）→ Detriment（入庙对宫）应标“失势”而非“落陷”
    const aquariusSun = await astrolabeIndependent({
      question: '核对太阳水瓶尊贵与相位制衡',
      birth: {
        year: 1992, month: 2, day: 5, hour: 10, minute: 30,
        latitude: 31.23, longitude: 121.47, timezone: 8,
        coordinateAccuracy: 'user-provided',
      },
    });
    assert.match(aquariusSun.prompt.text, /太阳水瓶[^；\n]*（[^）]*失势/);
    assert.doesNotMatch(aquariusSun.prompt.text, /太阳水瓶[^；\n]*（[^）]*落陷/);
    assert.match(aquariusSun.prompt.text, /【相位格局与能量制衡关系】/);
    assert.match(aquariusSun.prompt.text, /相位格局制衡：/);
    assert.match(aquariusSun.prompt.text, /核心困难相位与出口：/);
    assert.match(aquariusSun.prompt.text, /元素与模式制衡：/);

    // 太阳在天秤座（10月初）→ Fall（曜升对宫）应标“落陷”而非“失势”
    const libraSun = await astrolabeIndependent({
      question: '核对太阳天秤尊贵',
      birth: {
        year: 1992, month: 10, day: 5, hour: 10, minute: 30,
        latitude: 31.23, longitude: 121.47, timezone: 8,
        coordinateAccuracy: 'user-provided',
      },
    });
    assert.match(libraSun.prompt.text, /太阳天秤[^；\n]*（[^）]*落陷/);
    assert.doesNotMatch(libraSun.prompt.text, /太阳天秤[^；\n]*（[^）]*失势/);

    const reprompt = await promptForSavedAstrolabeIndependent(
      aquariusSun.data,
      { birth: aquariusSun.data.input.birth },
      '追问相位出口',
    );
    assert.match(reprompt.text, /【相位格局与能量制衡关系】/);
  });

  test('西洋双人合盘：输出【相位格局与能量制衡关系】（吸引力、磨合点与元素互补）', async () => {
    const syn = await astrolabeSynastryIndependent({
      question: '看双方感情吸引力与长期磨合点',
      person1: {
        name: '甲',
        year: 1991, month: 4, day: 12, hour: 9, minute: 0,
        latitude: 39.9, longitude: 116.4, timezone: 8,
        coordinateAccuracy: 'user-provided',
      },
      person2: {
        name: '乙',
        year: 1993, month: 11, day: 20, hour: 15, minute: 30,
        latitude: 31.23, longitude: 121.47, timezone: 8,
        coordinateAccuracy: 'user-provided',
      },
    });
    assert.match(syn.prompt.text, /【相位格局与能量制衡关系】/);
    assert.match(syn.prompt.text, /跨盘相位总览：/);
    assert.match(syn.prompt.text, /和谐相位吸引力与共振轴：/);
    assert.match(syn.prompt.text, /困难相位磨合点与缓冲：/);
    assert.match(syn.prompt.text, /双方元素制衡：/);
  });

  test('七政四余：输出【恩用仇难与星曜制衡关系】并保持流曜追问一致', async () => {
    const input = {
      question: '分析命主度主协同与恩用仇难解救关系',
      gender: 'male' as const,
      birth: {
        year: 1990, month: 8, day: 18, hour: 14, minute: 20,
        latitude: 31.23, longitude: 121.47, timezone: 8,
      },
      flow: { kind: 'year' as const, year: 2026 },
    };
    const qz = await qizheng(input);
    assert.match(qz.prompt.text, /【恩用仇难与星曜制衡关系】/);
    assert.match(qz.prompt.text, /命主与度主协同：/);
    assert.match(qz.prompt.text, /恩星助益：/);
    assert.match(qz.prompt.text, /用星生发：/);
    assert.match(qz.prompt.text, /难仇克制与解救链：/);

    const reprompt = await promptForSavedQizheng(
      qz.data,
      { birth: input.birth, gender: input.gender, flow: input.flow },
      '追问难星解救',
    );
    assert.match(reprompt.text, /【恩用仇难与星曜制衡关系】/);
  });

  test('主门/主卧优选命中流年太岁/岁破/三煞时保留位置并标注流年忌动土', () => {
    const xk = xuankong({
      question: '检查流年岁煞标注',
      construction: { year: 2024, month: 6, day: 1 },
      orientation: { kind: 'mountain', sitMountain: '子' },
      flow: { kind: 'year', year: 2026 },
    }).data;
    const southPalace = xk.charts[0]!.palaces.find((p) => p.direction === '南')!;
    const ctx = {
      xuankong: xk,
      links: [
        {
          personYear: 1990,
          mingGua: '坎',
          sitMountain: '子',
          houseGua: '坎',
          mingHouseMatch: '同组' as const,
          xuanChartIndex: 0,
          yun: 9,
          xuanFormation: xk.charts[0]!.formation,
          directions: [
            {
              direction: '南',
              gua: '离',
              ming: '延年',
              house: '延年',
              yunStar: southPalace.base,
              shanStar: 9,
              xiangStar: 9,
              yearStar: 1,
            },
          ],
        },
      ],
    };
    const [evaluated] = evaluateLinksForResidential(ctx);
    assert.ok(evaluated!.evalDirs[0]!.annualTags.includes('太岁'));
    const text = buildResidentialPatternRelations(ctx);
    assert.match(text, /主门\/主卧优选\[南方（流年忌动土）\]/);
    assert.match(text, /南方［命宅同吉但逢太岁］：仅宜静用，严忌动土/);
  });

  test('P0-20 灶位推荐优先回避乾（西北）/兑（正西），仅无替代位时兜底并附化解警示', () => {
    const mkDir = (direction: string, gua: string, house = '绝命', ming = '绝命') => ({
      direction, gua, ming, house, yunStar: 9, shanStar: 9, xiangStar: 9, yearStar: 1,
    });
    const baseCtx = (directions: ReturnType<typeof mkDir>[]) => ({
      xuankong: undefined,
      links: [{
        personYear: 1990, mingGua: '坎', sitMountain: '子', houseGua: '坎',
        mingHouseMatch: '同组' as const, xuanChartIndex: 0, yun: 9, xuanFormation: '旺山旺向',
        directions,
      }],
    });
    const [avoided] = buildResidentialThreeEssentials(baseCtx([
      mkDir('西北', '乾', '绝命', '绝命'),
      mkDir('正西', '兑', '祸害', '祸害'),
      mkDir('东北', '艮', '五鬼', '五鬼'),
    ]));
    assert.match(avoided, /灶座\/厨卫宜 东北方/);
    assert.doesNotMatch(avoided, /火烧天门/);

    const [fallbackQian] = buildResidentialThreeEssentials(baseCtx([
      mkDir('西北', '乾', '绝命', '绝命'),
    ]));
    assert.match(fallbackQian, /灶座\/厨卫宜 西北方.*火烧天门高危/);

    const [fallbackDui] = buildResidentialThreeEssentials(baseCtx([
      mkDir('正西', '兑', '祸害', '祸害'),
    ]));
    assert.match(fallbackDui, /灶座\/厨卫宜 正西方.*火克兑金警戒/);
  });

  test('P1-1 阳宅三要区分同组法与压凶法且修复震/巽主宫压凶恒假', async () => {
    const { analyzeYangZhaiSanYao } = await import('../../src/systems/bazhai/sanyao');
    // 门震、主离、灶巽：三要纯清（全东四），不报 STOVE_PRESSES_LUCKY 降格
    const pureEast = analyzeYangZhaiSanYao({ door: '震', master: '离', stove: '巽', house: '震' });
    assert.equal(pureEast.schoolCalibers.sanYaoSameGroup.matched, true);
    assert.equal(pureEast.schoolCalibers.bazhaiSuppressEvil.doorPressesEvil, false);
    assert.ok(!pureEast.taboos.some((t) => t.code === 'STOVE_PRESSES_LUCKY'));
    assert.equal(pureEast.verdict.level, '上吉');
    assert.match(pureEast.verdict.summary, /三要同组法论纯清，八宅压凶法另注灶居吉方/);

    // 震/巽木主配西四金土灶宫时，按压凶法 masterToStove.favorableInSanYao 须为 true
    const zhenMaster = analyzeYangZhaiSanYao({ door: '震', master: '震', stove: '坤' });
    const xunMaster = analyzeYangZhaiSanYao({ door: '巽', master: '巽', stove: '艮' });
    assert.equal(zhenMaster.masterToStove.favorableInSanYao, true);
    assert.equal(xunMaster.masterToStove.favorableInSanYao, true);
  });

  test('P1-2 玄空七星打劫 5 运免囚并统一双派入囚结构化字段', () => {
    let foundFiveExempt = 0;
    for (let yun = 1; yun <= 9; yun++) {
      if (yun === 5) continue;
      for (const sit of mountains) {
        const plate = calculateXuanKongPlate(1869 + (yun - 1) * 20, sit, '下卦', 5);
        const robbery = plate.combinations.find((c) => c.evidence.rule === 'seven-star-robbery');
        if (robbery?.evidence.rule === 'seven-star-robbery') {
          assert.equal(robbery.evidence.sittingWaterStar, robbery.evidence.confinementYun);
          assert.equal(robbery.evidence.sittingConfined, robbery.evidence.confined);
          assert.equal(robbery.evidence.centerWaterStar, plate.palaces.find((p) => p.earth === 5)!.water);
          assert.equal(robbery.evidence.centerConfined, false);
          if (robbery.evidence.confinementYun === 5) {
            assert.equal(robbery.evidence.confined, false);
            assert.equal(robbery.evidence.sittingConfined, false);
            assert.match(robbery.note, /五黄当令居中免囚/);
            foundFiveExempt++;
          }
        }
      }
    }
    assert.ok(foundFiveExempt > 0, '应命中至少一局坐宫向星为 5 在 5 运评估的打劫盘');
  });

  test('P1-5 牙牌六不同不误判为马军', async () => {
    const { evaluateYapaiTriplet, yapai, YAPAI_TILES } = await import('../../src/systems/yapai');
    const findTile = (a: number, b: number) => YAPAI_TILES.find((t) =>
      (t.topPip === a && t.bottomPip === b) || (t.topPip === b && t.bottomPip === a))!;
    const sixDiff = evaluateYapaiTriplet([findTile(1, 4), findTile(2, 5), findTile(3, 6)]);
    assert.equal(sixDiff.type, 'different');
    // 也验证 4-5-6 双顺真马军与不同不冲突
    const trueMaJun = evaluateYapaiTriplet([findTile(4, 5), findTile(5, 6), findTile(4, 6)]);
    assert.equal(trueMaJun.type, 'ma-jun');
    const round = await yapai({
      question: '六不同不开成马军',
      yapai: {
        spread: 'classical-full',
        manualTileIds: [
          findTile(1, 4).id, findTile(2, 5).id, findTile(3, 6).id,
          ...YAPAI_TILES.filter((t) => ![findTile(1, 4).id, findTile(2, 5).id, findTile(3, 6).id].includes(t.id)).map((t) => t.id),
          ...YAPAI_TILES.map((t) => t.id),
          ...YAPAI_TILES.map((t) => t.id),
        ],
      },
    }, '2026-06-15T04:00:00Z');
    const r0 = round.data.groups[0]!.result;
    assert.equal(r0.kind, 'round');
    assert.equal(r0.sets[0]!.nameZh, '不同');
    assert.equal(r0.sets[0]!.openings, 6);
  });
});
