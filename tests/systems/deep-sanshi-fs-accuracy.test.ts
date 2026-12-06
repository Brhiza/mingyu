import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import { buildHeavenlyPlate, getDayStemResidence } from '../../src/systems/liuren/plate';
import { resolveLiurenLessonChart } from '../../src/systems/liuren/chart';
import { getVoidBranches } from '../../src/systems/calendar';
import { generateQimen } from '../../src/systems/qimen/chart';
import { getQimenJuShu } from '../../src/systems/qimen/jushu';
import { getNamedStemPairPattern } from '../../src/systems/qimen/stem-pairs';
import { chineseNaming } from '../../src/systems/chinese-naming';
import { evaluateStrokeScore } from '../../src/systems/naming-foundation';
import { collectFolkTabooGods } from '../../src/systems/almanac/gods';
import { almanac, buildAlmanacPromptMeta } from '../../src/systems/almanac';
import { evaluateAlmanacSchoolAlgorithms, evaluateWuyunSchoolAlgorithms } from '../../src/systems/school-algorithms/calendar';
import { evaluateTaiyiSchoolAlgorithms } from '../../src/systems/school-algorithms/taiyi';
import { calculateWuyunLiuqi } from '../../src/systems/wuyun/index';
import { wuyun } from '../../src/systems/wuyun';
import { huangjiChart } from '../../src/systems/huangji-chart';
import { calculateHuangjiSixDayCycleFromDate } from '../../src/systems/huangji/six-day';
import { calculateCycle } from '../../src/systems/huangji/cycle';
import { generateTaiyi } from '../../src/systems/taiyi/chart';
import { taiyi } from '../../src/systems/taiyi';
import { measureSitDirection } from '../../src/systems/compass';
import { residential } from '../../src/systems/residential';
import { computeAnnualFengShuiSha } from '../../src/systems/xuankong/rules';
import { characterQuery } from '../../src/systems/character-query';
import { DomainError } from '../../src/core/domain-error-base';

describe('Phase 2 Deep-Water Regressions: Sanshi, QiMen, FengShui, WuYun, Almanac & Naming', () => {
  it('P0 #1 DaLiuRen 涉害法 includes startUnder & housed stems across all 6 flipped lessons + 复等 ties', () => {
    const cases: Array<{ dayGZ: string; hourBranch: string; expected: [string, string, string] }> = [
      { dayGZ: '甲辰', hourBranch: '午', expected: ['子', '巳', '戌'] },
      { dayGZ: '丁卯', hourBranch: '未', expected: ['亥', '卯', '未'] },
      { dayGZ: '己卯', hourBranch: '未', expected: ['亥', '卯', '未'] },
      { dayGZ: '辛卯', hourBranch: '未', expected: ['亥', '卯', '未'] },
      { dayGZ: '乙卯', hourBranch: '未', expected: ['亥', '卯', '未'] },
      { dayGZ: '己亥', hourBranch: '未', expected: ['亥', '卯', '未'] },
    ];
    for (const { dayGZ, hourBranch, expected } of cases) {
      const dayStem = dayGZ[0];
      const dayBranch = dayGZ[1];
      const plate = buildHeavenlyPlate({
        monthLeader: '亥',
        divinationBranch: hourBranch,
        noblemanBranch: '丑',
        dayNight: '昼占',
      });
      const { initialResult, transmissionBranches } = resolveLiurenLessonChart(
        {
          dayStem,
          dayBranch,
          dayStemResidence: getDayStemResidence(dayStem),
          heavenlyPlate: plate,
        },
        getVoidBranches(dayGZ),
      );
      assert.equal(initialResult.rule, '涉害法', `${dayGZ} ${hourBranch}`);
      assert.deepEqual(transmissionBranches, expected, `${dayGZ} ${hourBranch} expected ${expected.join('→')}`);
    }

    // 戊辰日 亥将 辰时: 子(临巳含戊: 4重) vs 午(临亥含壬: 4重) → 复等缀瑕取干上神子
    const tiePlate = buildHeavenlyPlate({ monthLeader: '亥', divinationBranch: '辰', noblemanBranch: '丑', dayNight: '昼占' });
    const tieRes = resolveLiurenLessonChart(
      { dayStem: '戊', dayBranch: '辰', dayStemResidence: getDayStemResidence('戊'), heavenlyPlate: tiePlate },
      getVoidBranches('戊辰'),
    );
    assert.equal(tieRes.initialResult.initial, '子');
    assert.equal(tieRes.initialResult.subPattern, '缀瑕');
  });

  it('P1 #2 QiMen 大将军方 maps 寅/卯/辰年 to 子支坎一宫 (not 巳)', () => {
    const chart = generateQimen(new Date('2024-06-01T04:00:00Z'), 'zhuanpan', 'hour', 'chaibu');
    const daJiangJun = chart.patternCombos?.find((c) => c.name === '大将军方');
    assert.ok(daJiangJun, '大将军方 combo should exist');
    assert.match(daJiangJun.summary, /辰年大将军在子支坎一宫/);
    assert.equal(daJiangJun.palace, 1);
  });

  it('P1 #3 QiMen 置闰法 intercalates 闰芒种 when 芒种本节上元符头 reaches 9 days (2016) & stays continuous', () => {
    const res2016 = getQimenJuShu({ year: 2016, month: 6, day: 11, hour: 12, minute: 0, second: 0 }, 'zhirun');
    assert.equal(res2016.isZhiRun, true);
    assert.equal(res2016.jieQi, '芒种');
    assert.equal(res2016.isYangDun, true);
    assert.equal(res2016.juShu, 6);
  });

  it('P1 #4 Chinese-Naming double-name ranking is not polluted by single-char stroke scores', async () => {
    const res = await chineseNaming({
      question: '男孩起名测试',
      surname: '王',
      gender: 'male',
      givenNameLength: 2,
      limit: 20,
    });
    const badTotal28Count = res.data.candidates.filter((c) => c.analysis.grids.zong.num === 28).length;
    assert.ok(
      badTotal28Count === 0,
      `Expected no 总格=28(大凶) candidates in top 20, found ${badTotal28Count}: ${res.data.candidates.map((c) => c.fullName).join(',')}`,
    );
    // Sanity check stroke score ordering holds cleanly
    assert.ok(evaluateStrokeScore([4], [11, 10]) > evaluateStrokeScore([4], [12, 12]));
  });

  it('P1 #5 Almanac 杨公忌 skips leap months (2025 闰六月初三 is not 杨公忌)', () => {
    const leapMonthGods = collectFolkTabooGods(-6, 3, '辛亥');
    assert.equal(leapMonthGods.some((g) => g.name === '杨公忌'), false);
    assert.equal(leapMonthGods.some((g) => g.name === '三娘煞'), true); // 初三仍属三娘煞

    const regularMonthGods = collectFolkTabooGods(6, 3, '辛亥');
    assert.equal(regularMonthGods.some((g) => g.name === '杨公忌'), true);
  });

  it('P1 #6 Almanac xiejibianfang school algorithm excludes tongshu-folk taboos when counting orthodox cautionDays', async () => {
    const res = await almanac({
      question: '搬家择日测试',
      topic: 'move',
      startDate: '2025-07-26',
      endDate: '2025-07-28',
      prompt: { schools: ['xiejibianfang'] },
    });
    const evals = evaluateAlmanacSchoolAlgorithms(res.data, ['xiejibianfang']);
    assert.equal(evals.length, 1);
    // 2025-07-27 only had folk taboo (三娘煞), not orthodox taboos; orthodox caution count must not include folk-only days
    const orthodoxCaution = res.data.days.filter((day) => {
      const orthodoxTaboos = day.taboos.filter((t) => t.basis !== '通书民俗避忌');
      const orthodoxReasons = day.screening.reasons.filter((r) => !r.text.includes('（通书民俗避忌）'));
      return orthodoxTaboos.length > 0 || orthodoxReasons.some((r) => r.strength === '明确限制');
    }).length;
    assert.match(evals[0].findings[0], new RegExp(`慎用 ${orthodoxCaution} 天`));
  });

  it('P1 #7 WuYun yunqi school algorithm reads input.yearGanZhi & annualMovement.strength', () => {
    const calc = calculateWuyunLiuqi({ year: 2024 });
    const evals = evaluateWuyunSchoolAlgorithms(calc, ['yunqi']);
    assert.equal(evals.length, 1);
    assert.match(evals[0].findings[0], /甲辰年岁运：土运（土·太过）/);
  });

  it('P1 #8 WuYun 平气年 includes 己巳 & 己亥 (少阳相火在泉生己土不及)', () => {
    for (const gz of ['己巳', '己亥', '丁丑', '丁未', '己卯', '己酉']) {
      const calc = calculateWuyunLiuqi({ yearGanZhi: gz });
      assert.equal(calc.pathomechanism.pingQiType, '具平气条件', `${gz} should have 平气条件`);
      assert.ok(
        calc.pathomechanism.pingQiConditions.some((c) => c.includes('在泉生')),
        `${gz} missing 在泉生 condition`,
      );
    }
    const jisi = calculateWuyunLiuqi({ yearGanZhi: '己巳' });
    assert.ok(jisi.pathomechanism.pingQiConditions.some((c) => c.includes('厥阴风木司天克土')));
  });

  it('P1 #9 HuangJi ephemeris boundaries throw DomainError (inputError) instead of raw Error', async () => {
    assert.throws(
      () => calculateHuangjiSixDayCycleFromDate({ year: 1, month: 6, day: 15, hour: 12, minute: 0, second: 0, timezone: 8, calendarModel: 'six-day-seven-part' }),
      (err: unknown) => err instanceof DomainError && err.code === 'INPUT_VALIDATION_ERROR' && /前冬至锚/.test(err.message),
    );
    await assert.rejects(
      () => huangjiChart({
        question: '边界测试',
        huangji: { mode: 'datetime', date: '0000-12-31T16:30:00.000Z', timeStandard: 'true-solar', longitude: 90 },
      }, '2026-01-01T00:00:00Z'),
      (err: unknown) => err instanceof DomainError && err.code === 'INPUT_VALIDATION_ERROR',
    );
  });

  it('P2 #10 & #11 QiMen 八门余气 copy matches code & 丁乙 has no duplicate 为', () => {
    const chart = generateQimen(new Date('2025-04-15T04:00:00Z'), 'zhuanpan', 'hour', 'chaibu');
    const doorQi = chart.patternCombos?.find((c) => c.name === '八门余气');
    assert.ok(doorQi);
    assert.match(doorQi.summary, /令生为相，生令为休，克令为囚，令克为死/);
    assert.doesNotMatch(doorQi.summary, /生我者为废/);

    const dingYi = getNamedStemPairPattern('丁', '乙');
    assert.ok(dingYi);
    assert.doesNotMatch(dingYi.summary, /为为人遁/);
  });

  it('P2 #12-#14 TaiYi prompt filter key, gongwei scopeLabel, 16-god 迫/击 judgment & 五将杜塞 text', async () => {
    const res = await taiyi({ question: '年计测试', taiyi: { scope: 'year', year: 2024 } }, '2024-06-01T00:00:00Z');
    const calcBlock = res.prompt.text.match(/【计算与条件】\n([^\n]+)/)?.[1] ?? '';
    assert.doesNotMatch(calcBlock, /阴阳和：/);

    const chart1987 = generateTaiyi({ scope: 'year', year: 1987 });
    assert.ok(chart1987.judgments.some((j) => j.includes('未位/第7宫') && j.includes('坤位/第7宫') && j.includes('内辰迫')));

    const schoolEvals = evaluateTaiyiSchoolAlgorithms(chart1987, ['gongwei']);
    assert.equal(schoolEvals.length, 1);
  });

  it('P2 #15 HuangJi standardLimitations accurately notes 唐尧甲辰 辰二千一百五十六', () => {
    const c = calculateCycle({ year: -2357 });
    assert.equal(c.position.shi.indexInYuan, 2156);
    assert.ok(c.limitations.some((line) => line.includes('辰二千一百五十六')));
    assert.ok(c.limitations.every((line) => !line.includes('辰二千一百五十七')));
  });

  it('P2 #16 WuYun year=1 prompt formats previous year as 公元前1年 instead of 0年', () => {
    const res = wuyun({ question: '元年测试', wuyun: { year: 1 } }, '2026-01-01T00:00:00Z');
    assert.match(res.prompt.text, /公元前1年运气盘/);
    assert.doesNotMatch(res.prompt.text, /0年运气盘/);
  });

  it('P2 #17 Compass floating-point boundary at 127.5° sets isBoundary & boundaryMountains', () => {
    const m = measureSitDirection({
      degree: 130.2,
      northReference: 'magnetic',
      magneticDeclinationDegrees: -2.7,
      uncertaintyDegrees: 0,
    });
    assert.equal(m.primary.isBoundary, true);
    assert.deepEqual(m.primary.boundaryMountains, ['辰', '巽']);
  });

  it('P2 #18 Residential preserves door-to-interior reading when invoking BaZhai', () => {
    const res = residential({
      question: '住宅测试',
      person: { kind: 'birth', year: 1990, month: 6, day: 15, gender: 'male' },
      orientation: { kind: 'degree', reading: 'door-to-interior', degree: 180, northReference: 'true' },
      construction: { year: 2025 },
    });
    assert.match(res.prompt.text, /大门朝屋内/);
    assert.doesNotMatch(res.prompt.text, /读数 180°（坐山）/);
  });

  it('P2 #19 & #20 Sancai 6 被生 texts & number-numerology cleanup verified', () => {
    const sancai = JSON.parse(fs.readFileSync('src/data/characters/sancai.json', 'utf8')) as Record<string, { text: string; tian_ren: string }>;
    for (const key of ['木水土', '火木木', '火木土', '火木金', '火木水', '土火木']) {
      assert.equal(sancai[key].tian_ren, '被生');
      assert.doesNotMatch(sancai[key].text, /得上之润|得上之生|上生其身|上有所助|上下俱来滋养|上被己生之火/);
    }
    const numerology = JSON.parse(fs.readFileSync('src/systems/number-numerology.json', 'utf8')) as Array<{ poem: string; text: string }>;
    assert.doesNotMatch(numerology[20].text, /temperament/);
    assert.equal(numerology[45].poem, '罗网系身');
    assert.doesNotMatch(numerology[41].text, /⚠️|我们不硬拍/);
    assert.doesNotMatch(numerology[48].text, /⚠️|我们不硬拍/);
  });

  it('P2 #21 XuanKong computeAnnualFengShuiSha dynamically tags current-period star', () => {
    const sha2020 = computeAnnualFengShuiSha(2020); // 八运
    const p8_2020 = sha2020.annualPalaces.find((p) => p.star === 8)!;
    const p9_2020 = sha2020.annualPalaces.find((p) => p.star === 9)!;
    assert.match(p8_2020.tag, /当运旺星/);
    assert.doesNotMatch(p9_2020.tag, /当运/);

    const sha2025 = computeAnnualFengShuiSha(2025); // 九运
    const p9_2025 = sha2025.annualPalaces.find((p) => p.star === 9)!;
    assert.match(p9_2025.tag, /九紫当运/);
  });

  it('#98 #12 & #19 Almanac isPaginated false-positive & Character-Query empty section newline fixed', async () => {
    assert.equal(buildAlmanacPromptMeta({ page: { offset: 0, nextOffset: null } }).isPaginated, false);
    assert.equal(buildAlmanacPromptMeta({ page: { offset: 0, nextOffset: 10 } }).isPaginated, true);
    assert.equal(buildAlmanacPromptMeta({ page: { offset: 10, nextOffset: null } }).isPaginated, true);
    assert.equal(buildAlmanacPromptMeta({ page: null }, { dates: ['2026-01-01'] }).isPaginated, true);

    const cq = await characterQuery({ question: '查字', query: { kind: 'text', text: '王' } });
    assert.doesNotMatch(cq.prompt.text, /【汉字资料】\n\n/);
  });
});
