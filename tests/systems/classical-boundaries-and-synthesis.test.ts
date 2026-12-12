import assert from 'node:assert/strict';
import { test, describe } from 'node:test';
import { buildPillarFacts } from '../../src/systems/bazi/pillars';
import { buildDayMasterStrength } from '../../src/systems/bazi/strength';
import { buildBaziSynastryBalance, baziSynastryIndependent } from '../../src/systems/bazi-synastry';
import { selectBazhaiClassics, selectXuankongClassics } from '../../src/systems/classics/fengshui';
import { generateLiurenChart, resolveLiurenLessonChart } from '../../src/systems/liuren/chart';
import { evaluateTaiyiConditions } from '../../src/systems/taiyi/conditions';
import { buildZiweiAstrolabe, buildZiweiHoroscope, resolveZiweiEffectiveCalendar, STEM_MUTAGENS_BY_SCHOOL } from '../../src/systems/ziwei/index';
import { buildZiweiSynastryFlyingBalance, ziweiSynastryIndependent } from '../../src/systems/ziwei-synastry';
import { calculate, reprompt } from '../../src/core';
import { getVoidBranches, getBranchWuxing, getSeasonState, isKe, EARTHLY_BRANCHES, HEAVENLY_STEMS } from '../../src/systems/calendar';
import { calculateHuangjiGuayi, locateHuangjiGuayiPosition } from '../../src/systems/huangji/guayi';
import { SIXTY_CYCLE } from '../../src/systems/shared/ganzhi-constants';
import { calculateTaiyiBureau, calculateTaiyiSixteenGodPositions, positiveOneBased } from '../../src/systems/taiyi/bureau';
import { generateTaiyi, readTaiyiBureauTable, buildTaiyiChart } from '../../src/systems/taiyi/chart';
import { analyzeLiurenBalance } from '../../src/systems/liuren/balance';
import {
  buildHeavenlyPlate,
  DIZHI,
  getDayStemResidence,
  getGanZhiWuxing,
  getNoblemanBranch,
  isLiurenNoblemanReversed,
  placeLiurenXunStems,
} from '../../src/systems/liuren/plate';
import { getLiurenGuaTiFacts, getTransmissionPattern } from '../../src/systems/liuren/transmission';
import yilinData from '../../src/data/yilin.json';
import tarotData from '../../src/systems/tarot-data.json';
import { explainYilinTone, getYilinEntry, normalizeYilinHexagramName, selectYilinClassic } from '../../src/systems/classics/yilin';
import { selectMeihuaClassics } from '../../src/systems/classics/meihua';
import { meihua } from '../../src/systems/meihua';
import { liuyao } from '../../src/systems/liuyao';
import {
  generateLiuyaoChart,
  classifyLiuyaoVoidStatus,
  evaluateLiuyaoMonthBreakStatus,
  getLiuyaoFanFuRelations,
  isLiuyaoHiddenMove,
} from '../../src/systems/liuyao/chart';
import { collectLiuyaoInHexagramSanhe, getLiuyaoInHexagramSanhe, getLiuyaoSanheWithTriggerFromEntries } from '../../src/systems/liuyao/sanhe';
import { evaluateLiuyaoSchoolAlgorithms } from '../../src/systems/school-algorithms/liuyao';
import { evaluateTarotSchoolAlgorithms } from '../../src/systems/school-algorithms/cards';
import { MAJOR_ARCANA_ELEMENTS } from '../../src/systems/tarot';
import { getJinkouNoblemanBranch, getGuiShenOnDiFen, getYuanStemOnBranch } from '../../src/systems/jinkoujue/utils';
import { buildShenShaFacts } from '../../src/systems/liuren/shensha';
import { selectLiurenClassics } from '../../src/systems/classics/liuren';
import { selectQimenClassics } from '../../src/systems/classics/qimen';
import { formatClassicExcerpts, resolveClassicProvenanceTier } from '../../src/systems/classics/types';
import {
  arrangeJiuGongGe,
  checkSpecialHourConditions,
  getDunJiaStem,
  getZhiFuZhiShiByGanZhi,
  resolveCenterPalaceTarget,
  resolveZhiShiLandingPalace,
} from '../../src/systems/qimen/layout';
import { buildSeasonality } from '../../src/systems/qimen/seasonality';
import { analyzeQimenPatternRelations, getQimenPatternTags } from '../../src/systems/qimen/patterns';
import { resolveNumberMethod } from '../../src/systems/meihua/methods';
import definitions from '../../src/systems/school-algorithms/definitions.json';
import { classicalRulersAt } from '../../src/systems/astrology/dignities';
import { formatAstrolabeClassics } from '../../src/systems/astrolabe/prompt';
import { formatHoraryClassics } from '../../src/systems/horary/prompt';
import { formatSuyaoClassics } from '../../src/systems/suyao/prompt';
import { formatVedicClassics } from '../../src/systems/vedic/prompt';
import {
  isPublishableClassicExcerpt,
  selectBaziClassics,
  selectWuyunClassics,
  selectZiweiClassics,
  ensureYilinLoaded,
  getBaziQiongtongAdvice,
  selectLiuyaoClassics,
} from '../../src/systems/classics/index';
import { getKuiYueIndex, getStarBrightness, getTianshiTianshangIndex } from '../../src/systems/ziwei/stars';
import { ensureZhouyiLoaded } from '../../src/systems/zhouyi-text';
import { parseQuestionContext } from '../../src/systems/question-context';
import { buildMethodSituationDigest } from '../../src/systems/situation-digest';
import { resolveFocusPresetsForContext } from '../../src/systems/focus-presets';
import { applyGlobalRulesToPayload, applyPromptPresetToSettings, DEFAULT_GLOBAL_RULES, saveGlobalRules } from '../../src/web/web-settings';
import { baziIndependent } from '../../src/systems/bazi';
import { ziweiIndependent } from '../../src/systems/ziwei';
import { qizheng } from '../../src/systems/qizheng';
import { qizhengRange } from '../../src/systems/qizheng-range';
import { readFileSync } from 'node:fs';
import { TERM_CATEGORIES } from '../../src/systems/terms';
import { calculateSolarTermEvidence } from '../../src/systems/astronomy/solar-term-evidence';
import { CHINA_DST_RANGES, checkChinaDst, resolveBirthClock } from '../../src/systems/birth-time';
import { methodExamples } from '../../scripts/method-examples.mjs';
import { type Method } from '../../src/schemas/index';
import { getSixtyCycleIndex } from '../../src/systems/ganzhi-foundation';
import { generateJinkoujue } from '../../src/systems/jinkoujue/chart';
import { analyzeFourGreatVoid } from '../../src/systems/jinkoujue/evidence';
import hexagramsData from '../../src/systems/huangji-hexagrams.json';
import liuyaoTables from '../../src/systems/liuyao/data/tables.json';
import { palaceHexagrams } from '../../src/systems/liuyao/hexagram';
import { generateMeihuaChart } from '../../src/systems/meihua/chart';
import { getQimenJuShu } from '../../src/systems/qimen/jushu';
import { hasTianPanStar, palaceStars } from '../../src/systems/qimen/palace';
import { indexQimenPalaces } from '../../src/systems/qimen/palace-index';

describe("classical boundaries and synthesis", () => {
  test('第一性原理底层重构（一）：紫微统一晚子换日与王亭之正宗中州四化', () => {
    // 1. 农历除夕 2025-01-28（甲辰年腊月廿九）晚子时（23:xx），dayDivide='forward' 必须整盘推进至 2025-01-29 正月初一
    const resolvedEve = resolveZiweiEffectiveCalendar({ year: 2025, month: 1, day: 28 }, 12, 'forward');
    assert.deepEqual(resolvedEve.effectiveDate, { year: 2025, month: 1, day: 29 });
    assert.equal(resolvedEve.effectiveTimeIndex, 0);
    assert.equal(resolvedEve.shiftedToNextDay, true);

    const lateEve = buildZiweiAstrolabe({
      solarDate: '2025-01-28',
      timeIndex: 12,
      gender: 'male',
      rules: { dayDivide: 'forward', yearDivide: 'normal' },
    });
    const earlyNewYear = buildZiweiAstrolabe({
      solarDate: '2025-01-29',
      timeIndex: 0,
      gender: 'male',
      rules: { dayDivide: 'forward', yearDivide: 'normal' },
    });
    assert.equal(lateEve.solarDate, '2025-01-29');
    assert.equal(lateEve.rawDates.lunarDate.lunarYear, 2025);
    assert.equal(lateEve.rawDates.lunarDate.lunarMonth, 1);
    assert.equal(lateEve.rawDates.lunarDate.lunarDay, 1);
    assert.equal(lateEve.chineseDate, earlyNewYear.chineseDate);
    assert.equal(lateEve.earthlyBranchOfSoulPalace, earlyNewYear.earthlyBranchOfSoulPalace);
    assert.deepEqual(lateEve.palaces, earlyNewYear.palaces);

    // 2. 运限除夕晚子时（2025-01-28 timeIndex=12）同步进正月初一，虚岁与流月不再停留旧岁廿九
    const horoLateEve = buildZiweiHoroscope(earlyNewYear, '2025-01-28', 12);
    const horoEarlyDay1 = buildZiweiHoroscope(earlyNewYear, '2025-01-29', 0);
    assert.equal(horoLateEve.solarDate, '2025-01-29');
    assert.equal(horoLateEve.age.nominalAge, horoEarlyDay1.age.nominalAge);
    assert.equal(horoLateEve.monthly.index, horoEarlyDay1.monthly.index);
    assert.equal(horoLateEve.daily.index, horoEarlyDay1.daily.index);

    // 3. 闰月十五（2023-04-05 闰二月十五）晚子时 split-15 + forward 真实跨入十六，触发闰月折算次月
    const leap15Late = buildZiweiAstrolabe({
      solarDate: '2023-04-05',
      timeIndex: 12,
      gender: 'female',
      rules: { leapMonthMode: 'split-15', dayDivide: 'forward' },
    });
    const leap16Early = buildZiweiAstrolabe({
      solarDate: '2023-04-06',
      timeIndex: 0,
      gender: 'female',
      rules: { leapMonthMode: 'split-15', dayDivide: 'forward' },
    });
    assert.equal(leap15Late.earthlyBranchOfSoulPalace, leap16Early.earthlyBranchOfSoulPalace);

    // 4. 王亭之《中州派紫微斗数初级讲义》四化 vs 占验四化
    assert.deepEqual(STEM_MUTAGENS_BY_SCHOOL.zhongzhou['戊'], ['贪狼', '太阴', '太阳', '天机']);
    assert.deepEqual(STEM_MUTAGENS_BY_SCHOOL.zhongzhou['庚'], ['太阳', '武曲', '天府', '天同']);
    assert.deepEqual(STEM_MUTAGENS_BY_SCHOOL.zhongzhou['壬'], ['天梁', '紫微', '天府', '武曲']);
    assert.deepEqual(STEM_MUTAGENS_BY_SCHOOL.zhanyan['庚'], ['太阳', '武曲', '天同', '天相']);
  });

  test('第一性原理底层重构（二）：八字旺衰区分实根/虚透、重权月令与成势印局', () => {
    // 1. 丙戌、辛卯、甲寅、丁卯：月令卯木+日寅+时卯，辛仅余气虚透，必须判为身强
    const strongWood = buildPillarFacts({ year: '丙戌', month: '辛卯', day: '甲寅', hour: '丁卯' });
    const strongRes = buildDayMasterStrength(strongWood, '乙');
    assert.equal(strongRes.status, '身强');
    assert.equal(strongRes.support.length + strongRes.roots.length > 0, true);
    assert.equal(strongRes.constraint.find((c) => c.value === '辛' && c.source === 'visible-stem')?.solidRoot, false);

    // 2. 日干无强根（无本气实根），月令与地支三合印局成势扶身（申子辰水局扶甲木）：不得判为身弱
    const sealFormationPillars = buildPillarFacts({ year: '壬申', month: '庚子', day: '甲辰', hour: '癸酉' });
    const sealFormationRes = buildDayMasterStrength(sealFormationPillars, '癸');
    assert.equal(sealFormationRes.strongRoot, false);
    assert.ok(sealFormationRes.formations.some((f) => f.established && f.effect === '生身'));
    assert.notEqual(sealFormationRes.status, '身弱');
  });

  test('第一性原理底层重构（三）：大六壬初传五行直接归位日干，不受寄宫土气污染', () => {
    // 寻找乙日课例验证：relation 与 dayStemRelation 一致（均直接比较日干乙木，而非寄宫辰土）
    const stemToNativeBranch: Record<string, string> = {
      甲: '寅', 乙: '卯', 丙: '巳', 丁: '午', 戊: '辰', 己: '未', 庚: '申', 辛: '酉', 壬: '亥', 癸: '子',
    };
    let verified陰干Case = false;
    for (let day = 1; day <= 31; day++) {
      const dt = new Date(`2026-06-${String(day).padStart(2, '0')}T12:00:00+08:00`);
      const chart = generateLiurenChart(dt);
      const dayStem = chart.ganzhi.day.charAt(0);
      const chu = chart.threeTransmissions[0];
      assert.equal(chu.relation, chu.dayStemRelation);
      assert.ok(chu.note.startsWith('初传与日干的五行关系为'));
      assert.ok(chu.residenceRelation);
      if (['乙', '丁', '己', '辛', '癸'].includes(dayStem) && chart.dayStemResidence !== stemToNativeBranch[dayStem]) {
        verified陰干Case = true;
      }
    }
    assert.equal(verified陰干Case, true);
  });

  test('第一性原理底层重构（四）：太乙中宫杜塞真阻断发将、十六神环口径统一与时计八门标识', () => {
    // 1. 中宫 5 杜塞必须直接阻断 launched
    const blocked = evaluateTaiyiConditions({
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
    assert.equal(blocked.fiveGenerals.noCenterBlockage, false);
    assert.equal(blocked.fiveGenerals.launched, false);
    assert.equal(blocked.threeGates.gateMethod, '时计240周对照（卷一另有时节起门法）');

    // 2. 十六神间辰不折入八宫对冲判“格”（太乙在子 8 宫，始击在巳 2 宫间辰，十六神距为 7 != 8，不得判格）
    const intercardinal = evaluateTaiyiConditions({
      scope: 'year',
      ganZhi: '甲子',
      accumulatedValue: 61,
      taiyiPosition: '子',
      taiyiPalace: 8,
      wenChangPosition: '卯',
      wenChangPalace: 4,
      shiJiPosition: '巳',
      shiJiPalace: 2,
      lordCount: 7,
      guestCount: 9,
      lordGeneral: 7,
      lordAssistant: 1,
      guestGeneral: 9,
      guestAssistant: 2,
    });
    assert.equal(intercardinal.fiveGenerals.shiJiRelationToTaiyi, undefined);
    assert.equal(intercardinal.threeGates.gateMethod, '积数240周起门');
    assert.equal(intercardinal.fiveGenerals.launched, true);
  });

  test('第一性原理底层重构（五）：八字与紫微合盘一等状态不再退化折叠', () => {
    // 1. 巳申合兼刑 -> '日柱合刑并见'；天干甲庚冲+地支未丑以外之子午之外平支 -> '日干相冲（支平）'
    const mkChart = (dayGanZhi: string) => ({
      pillars: {
        year: { gan: '甲', zhi: '子', ganZhi: '甲子', stemElement: '木', branchElement: '水' },
        month: { gan: '丙', zhi: '寅', ganZhi: '丙寅', stemElement: '火', branchElement: '木' },
        day: {
          gan: dayGanZhi[0],
          zhi: dayGanZhi[1],
          ganZhi: dayGanZhi,
          stemElement: '木',
          branchElement: '水',
        },
        hour: { gan: '戊', zhi: '辰', ganZhi: '戊辰', stemElement: '土', branchElement: '土' },
      },
      usefulGod: { favorableWuxing: ['水'], unfavorableWuxing: ['土'] },
    });
    const siShenBal = buildBaziSynastryBalance({
      person1: mkChart('甲巳') as any,
      person2: mkChart('丙申') as any,
      comparisons: [
        {
          person1Pillar: 'day',
          person2Pillar: 'day',
          person1GanZhi: '甲巳',
          person2GanZhi: '丙申',
          relations: [{ kind: 'liuhe', name: '六合' }, { kind: 'xing', name: '相刑', subtype: '无恩之刑' }],
        },
      ] as any,
      combinations: [],
      spousePalaceDeep: { isTianDeHe: false, isTianKeDiChong: false, stemRelation: '相生' } as any,
      usefulGodComplementarity: {
        dataStatus: '完整',
        person1CoveredByPerson2Count: 1,
        person2CoveredByPerson1Count: 1,
        person1AvoidCountInPerson2: 0,
        person2AvoidCountInPerson1: 0,
      } as any,
    });
    assert.equal(siShenBal.dayPillarPattern, '日柱合刑并见');

    const stemChongBal = buildBaziSynastryBalance({
      person1: mkChart('甲子') as any,
      person2: mkChart('庚辰') as any,
      comparisons: [
        {
          person1Pillar: 'day',
          person2Pillar: 'day',
          person1GanZhi: '甲子',
          person2GanZhi: '庚辰',
          relations: [{ kind: 'tianchong', name: '天干相冲' }],
        },
      ] as any,
      combinations: [],
      spousePalaceDeep: { isTianDeHe: false, isTianKeDiChong: false, stemRelation: '天干冲' } as any,
      usefulGodComplementarity: {
        dataStatus: '完整',
        person1CoveredByPerson2Count: 1,
        person2CoveredByPerson1Count: 1,
        person1AvoidCountInPerson2: 0,
        person2AvoidCountInPerson1: 0,
      } as any,
    });
    assert.equal(stemChongBal.dayPillarPattern, '日干相冲（支平）');

    // 2. 紫微合盘中性互禄标签 + 飞忌四态（叠忌承压 vs 有缓冲 vs 吉煞并见）
    const mkNatal = (withWenqu: boolean, withJi: boolean) => ({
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
        majorStars: index === 0 ? [{ name: '天机', type: 'major', ...(withJi ? { mutagen: '忌' } : {}) }] : [],
        minorStars: index === 0 && withWenqu ? [{ name: '文曲', type: 'soft' }] : [],
        adjectiveStars: [],
      })),
    });
    const stackedOnly = buildZiweiSynastryFlyingBalance(mkNatal(false, true) as any, mkNatal(false, true) as any, 'marriage', {
      paths: [
        { sourcePerson: 'person1', sourcePalace: '夫妻', targetPerson: 'person2', targetPalace: '福德', targetBranch: '子', targetBody: false, star: '紫微', mutagen: '禄' },
        { sourcePerson: 'person1', sourcePalace: '福德', targetPerson: 'person2', targetPalace: '夫妻', targetBranch: '辰', targetBody: false, star: '太阳', mutagen: '忌' },
        { sourcePerson: 'person1', sourcePalace: '夫妻', targetPerson: 'person2', targetPalace: '命宫', targetBranch: '寅', targetBody: true, star: '太阴', mutagen: '忌' },
      ],
    } as any, [] as any);
    assert.equal(stackedOnly.luPattern, '单向飞禄牵引（第一人→第二人）');
    const mingJi = stackedOnly.jiModulations.find((m) => m.targetPalace === '命宫');
    const fuqiJi = stackedOnly.jiModulations.find((m) => m.targetPalace === '夫妻');
    assert.equal(mingJi?.status, '叠忌承压');
    assert.equal(fuqiJi?.status, '无明解');
  });

  test('第一性原理底层重构（六）：风水已核 verbatim 原典默认生效，无需开关补丁', () => {
    const bzDefault = selectBazhaiClassics(['生气']);
    assert.ok(bzDefault.some((c) => c.book === '阳宅十书' && c.textType === 'verbatim'));
    assert.ok(bzDefault.some((c) => c.textType === 'paraphrase'));

    const xkDefault = selectXuankongClassics([8]);
    assert.equal(xkDefault.filter((c) => c.textType === 'verbatim').length, 3);
    assert.equal(xkDefault.filter((c) => c.textType === 'paraphrase').length, 1);

    const bzOptOut = selectBazhaiClassics(['生气'], { includeVerifiedAnchors: false });
    assert.equal(bzOptOut.some((c) => c.textType === 'verbatim'), false);
  });
});

describe("classical divination and huangji depth", () => {
  test('挂一图 384 位穷举，240 正卦、16 闰卦和 24 气首', () => {
    const regularEntries = new Set<number>();
    const intercalaryEntries = new Set<number>();
    const lineKeys = new Set<string>();
    const normalHexagrams = new Set<string>();
    const leapHexagrams = new Set<string>();
    const regularIndices: number[] = [];
    const intercalaryIndices: number[] = [];
    for (let index = 1; index <= 384; index++) {
      const position = locateHuangjiGuayiPosition(index);
      const offset = index - 1;
      assert.equal(position.qiIndex, Math.floor(offset / 16) + 1);
      assert.equal(position.isIntercalary, offset % 16 === 0);
      if (position.regularIndex === null) intercalaryIndices.push(index);
      else regularIndices.push(position.regularIndex);
      assert.equal(position.lines.length, 4);
      for (const line of position.lines) {
        assert.equal(line.isIntercalary, position.isIntercalary);
        assert.equal(line.middleLine, line.divisionIndex + 1);
        assert.equal(line.division, '日月星辰'[line.divisionIndex - 1]);
        (line.isIntercalary ? intercalaryEntries : regularEntries).add(line.sequence);
        lineKeys.add(`${line.hexagram}/${line.middleLine}/${line.line}`);
        (line.isIntercalary ? leapHexagrams : normalHexagrams).add(line.hexagram);
      }
    }
    assert.equal(regularEntries.size, 240);
    assert.equal(intercalaryEntries.size, 16);
    assert.equal(new Set([...regularEntries, ...intercalaryEntries]).size, 256);
    assert.equal(lineKeys.size, 1536);
    assert.equal(normalHexagrams.size, 60);
    assert.deepEqual(leapHexagrams, new Set(['乾', '坤', '坎', '离']));
    assert.deepEqual(regularIndices, Array.from({ length: 360 }, (_, index) => index + 1));
    assert.deepEqual(intercalaryIndices, Array.from({ length: 24 }, (_, index) => index * 16 + 1));
    assert.throws(() => locateHuangjiGuayiPosition(385), /1至384/);
    for (let offset = 0; offset < 129600; offset += 30) {
      const guayi = calculateHuangjiGuayi(offset);
      assert.equal(guayi.hui.regularIndex, Math.floor(offset / 10800) * 30 + 1);
      assert.equal(guayi.yun.regularIndex, Math.floor(offset / 360) + 1);
      assert.equal(guayi.shi.indexInYun, offset % 360 / 30 + 1);
      assert.equal(guayi.shi.line, guayi.yun.lines[Math.floor(offset % 360 / 90)].line);
      const lastYear = calculateHuangjiGuayi(offset + 29);
      assert.deepEqual(lastYear.shi, guayi.shi);
      assert.equal(lastYear.year.regularIndex, offset % 360 + 30);
      assert.equal(guayi.qiIntercalary.qiIndex, guayi.yun.qiIndex);
    }
  });

  test('太乙阴阳遁各 72 局以独立逐宫公式校核立成表', () => {
    const expectedGods = '地主 阳德 和德 吕申 高丛 太阳 大炅 大神 大威 天道 大武 武德 太簇 阴主 阴德 大义'.split(' ');
    for (const dun of ['阳遁', '阴遁'] as const) {
      for (let bureau = 1; bureau <= 72; bureau++) {
        const { sixteenGods, ...table } = readTaiyiBureauTable(bureau, dun);
        const { setEyePosition, ...formula } = calculateTaiyiBureau(bureau, dun);
        assert.deepEqual(formula, table, `${dun}${bureau}`);
        assert.ok('子丑艮寅卯辰巽巳午未坤申酉戌乾亥'.includes(setEyePosition));
        const deityPositions = calculateTaiyiSixteenGodPositions();
        assert.deepEqual(sixteenGods, deityPositions.map(({ position, palace }, index) => ({
          branch: position, palace, name: expectedGods[index],
        })), `${dun}${bureau}十六神`);
      }
    }
    // 《武备志》庚午、辛未两例，分别检验间辰起一与定目六合加支。
    assert.deepEqual(calculateTaiyiBureau(31, '阳遁'), {
      taiyiPosition: '艮', taiyiPalace: 3, wenChangPosition: '巽', jiShenPosition: '申',
      shiJiPosition: '戌', setEyePosition: '辰', lordCount: 33, guestCount: 10, setCount: 34,
    });
    const xinWei = calculateTaiyiBureau(32, '阳遁');
    assert.equal(xinWei.setEyePosition, '午');
    assert.equal(xinWei.setCount, 24);
    for (const scope of ['year', 'month', 'day', 'hour'] as const) {
      const chart = generateTaiyi(scope === 'year' ? { scope, year: 2025 } : { scope, date: new Date('2025-07-03T04:00:00Z') });
      const formula = calculateTaiyiBureau(chart.bureau, chart.yinYang, chart.ganZhi[1]);
      for (const key of Object.keys(formula) as (keyof typeof formula)[]) assert.equal(chart[key], formula[key]);
      const { host, guest, formations } = chart.adjudication;
      for (const side of [host, guest]) {
        assert.equal(side.length, side.count >= 11 ? '长算' : '短算');
        assert.equal(side.parity, side.count % 2 ? '奇' : '偶');
        assert.equal(side.harmonized, side.pairs.every((pair) => pair.matched));
      }
      for (const fact of formations) {
        if (fact.kind === '掩' || fact.kind === '囚' || fact.kind === '关') assert.equal(fact.offset, 0);
        if (fact.kind === '击' || fact.kind === '迫') assert.ok(fact.direction === '外' || fact.direction === '内');
      }
    }
  });

  function family(rule: string) {
    if (rule.startsWith('伏吟')) return '伏吟';
    if (rule.startsWith('返吟')) return '返吟';
    if (rule.startsWith('遥克')) return '遥克';
    if (rule === '重审法' || rule === '元首法') return '贼克';
    return rule.replace(/法$/, '');
  }

  test('大六壬 60 日干支 × 12 位移穷举，九宗门与别责九课', (t) => {
    const totals: Record<string, number> = {};
    const distinctCharts = new Set<string>();
    const voidKinds = new Set<string>();
    const intersectingPatterns = new Set<string>();
    for (const day of SIXTY_CYCLE) {
      const [dayStem, dayBranch] = day;
      const dayStemResidence = getDayStemResidence(dayStem);
      const xunKong = getVoidBranches(day);
      for (let step = 0; step < 12; step++) {
        const label = `${day}/${step}`;
        const hourBranch = DIZHI[6];
        const upper = (branch: string) => DIZHI[(DIZHI.indexOf(branch) + step) % 12];
        const heavenlyPlate = buildHeavenlyPlate({
          monthLeader: upper(hourBranch), divinationBranch: hourBranch,
          noblemanBranch: getNoblemanBranch(dayStem, '昼占'), dayNight: '昼占',
        });
        assert.equal(new Set(heavenlyPlate.map(({ branch }) => branch)).size, 12, label);
        assert.equal(new Set(heavenlyPlate.map(({ god }) => god)).size, 12, label);
        assert.ok(heavenlyPlate.every(({ branch, under }) => branch === upper(under)), label);
        const { fourLessons, initialResult, transmissionBranches } = resolveLiurenLessonChart({
          heavenlyPlate, dayStem, dayBranch, dayStemResidence, hourBranch,
        }, xunKong);
        const uppers = [upper(dayStemResidence), upper(upper(dayStemResidence)), upper(dayBranch), upper(upper(dayBranch))];
        assert.deepEqual(fourLessons.map(({ upper }) => upper), uppers, label);
        assert.deepEqual(fourLessons.map(({ lower }) => lower), [dayStem, uppers[0], dayBranch, uppers[2]], label);
        const [initial, middle, final] = transmissionBranches;
        assert.equal(transmissionBranches.length, 3, label);
        assert.ok(transmissionBranches.every((branch) => DIZHI.includes(branch)), label);
        assert.equal(initial, initialResult.initial, label);
        if (!initialResult.branches) assert.deepEqual([middle, final], [upper(initial), upper(upper(initial))], label);
        const group = family(initialResult.rule);
        totals[group] = (totals[group] ?? 0) + 1;
        distinctCharts.add(`${day}/${heavenlyPlate.map(({ branch }) => branch).join('')}`);
        if (step === 0) assert.equal(group, '伏吟', label);
        if (step === 6) assert.equal(group, '返吟', label);
        if (step !== 0 && step !== 6) {
          const distinct = (a: 'upper' | 'lower', b: 'upper' | 'lower') =>
            new Set(fourLessons.filter((lesson) => isKe(getGanZhiWuxing(lesson[a]), getGanZhiWuxing(lesson[b]))).map((lesson) => lesson.upper));
          const thieves = distinct('lower', 'upper');
          const direct = thieves.size ? thieves : distinct('upper', 'lower');
          if (direct.size) {
            assert.ok(direct.has(initial), label);
            const matched = [...direct].filter((branch) => DIZHI.indexOf(branch) % 2 === '甲乙丙丁戊己庚辛壬癸'.indexOf(dayStem) % 2);
            assert.equal(group, direct.size === 1 ? '贼克' : matched.length === 1 ? '比用' : '涉害', label);
          } else {
            const eightSpecial = dayStemResidence === dayBranch;
            const dayElement = getGanZhiWuxing(dayStem);
            const upperAgainstStem = uppers.slice(1).filter((branch) => isKe(getBranchWuxing(branch), dayElement));
            const stemAgainstUpper = uppers.slice(1).filter((branch) => isKe(dayElement, getBranchWuxing(branch)));
            const remote = upperAgainstStem.length ? upperAgainstStem : stemAgainstUpper;
            const distinctLessons = new Set(fourLessons.map((lesson, index) => [lesson.upper, index ? lesson.lower : dayStemResidence].join('/')));
            const expected = eightSpecial ? '八专' : remote.length ? '遥克' : distinctLessons.size === 3 ? '别责' : '昴星';
            assert.equal(group, expected, label);
            if (group === '遥克') assert.ok(remote.includes(initial), label);
          }
        }
        if (group === '别责' || group === '八专') {
          const lessonKeys = fourLessons.map((lesson, index) => [lesson.upper, index ? lesson.lower : dayStemResidence].join('/'));
          assert.equal(new Set(lessonKeys).size, group === '别责' ? 3 : 2, label);
          assert.deepEqual([middle, final], [uppers[0], uppers[0]], label);
        }
        const balance = analyzeLiurenBalance({
          ganzhi: { year: '甲辰', month: '丙寅', day, hour: '庚午' },
          dayStemResidence, heavenlyPlate, fourLessons, xunKong,
          transmissionRule: initialResult.rule,
          guaTiFacts: getLiurenGuaTiFacts({ transmissionBranches }),
          transmissionPattern: getTransmissionPattern(initial, middle, final, initialResult.rule),
          threeTransmissions: transmissionBranches.map((branch, index) => ({
            stage: (['初传', '中传', '末传'] as const)[index], branch,
            god: heavenlyPlate.find((item) => item.branch === branch)!.god,
            note: '', relation: '', seasonState: getSeasonState(getBranchWuxing(branch), '寅'),
          })),
        });
        for (const check of balance.checks) intersectingPatterns.add(check.name);
        assert.equal(balance.checks.some((check) => check.name === '天罗'), step === 1, label);
        assert.equal(balance.checks.some((check) => check.name === '地网'), step === 1, label);
        for (const item of balance.stages) {
          assert.equal(upper(item.ground), item.branch, label);
          assert.equal(item.heavenVoid, xunKong.includes(item.branch), label);
          assert.equal(item.groundVoid, xunKong.includes(item.ground), label);
          voidKinds.add(item.voidStatus);
        }
      }
    }
    assert.equal(distinctCharts.size, 720);
    assert.deepEqual(totals, { 贼克: 337, 比用: 81, 涉害: 76, 遥克: 65, 昴星: 16, 别责: 9, 八专: 16, 伏吟: 60, 返吟: 60 });
    assert.deepEqual(voidKinds, new Set(['实', '旬空', '陷空', '空上乘空']));
    for (const pattern of ['三交', '伏吟', '返吟', '重审', '知一', '天罗', '地网']) assert.ok(intersectingPatterns.has(pattern), pattern);
    t.diagnostic(JSON.stringify(totals));
  });

  const currentTime = '2025-07-03T04:00:00Z';
  const question = '如何研判';
  test('新证据进入真实起盘与追问，校验改写的核心数据', async () => {
    const huangji = await calculate('huangji-jingshi', { currentTime, question, huangji: { mode: 'year', year: 2025 } });
    const taiyi = await calculate('taiyi', { currentTime, question, taiyi: { scope: 'hour', date: currentTime } });
    const liuren = await calculate('liuren', { currentTime, question });
    for (const [method, result, marker] of [
      ['huangji-jingshi', huangji, '挂一图'], ['taiyi', taiyi, '主客判据'], ['liuren', liuren, '三传制衡判据'],
    ] as const) {
      const saved = JSON.parse(JSON.stringify(result));
      assert.ok(result.prompt.text.includes(marker));
      assert.ok((await reprompt({ method, result: saved, question: '续问' })).prompt.text.includes(marker));
    }
    const badHuangji = structuredClone(huangji);
    badHuangji.data.chart.guayi.year.lines[0].sequence++;
    await assert.rejects(reprompt({ method: 'huangji-jingshi', result: badHuangji, question }), /不一致/);
    const badTaiyi = structuredClone(taiyi);
    badTaiyi.data.chart.adjudication.host.count++;
    await assert.rejects(reprompt({ method: 'taiyi', result: badTaiyi, question }), /不一致/);
    const savedLiuren = structuredClone(liuren);
    savedLiuren.data.evidenceAnalysis!.transmissionBalance.limitation = '被改写的缓存证据';
    const rebuilt = await reprompt({ method: 'liuren', result: savedLiuren, question });
    assert.match(rebuilt.prompt.text, /初传[^\n]+（(?:旬空|陷空|实)）/);
    assert.doesNotMatch(rebuilt.prompt.text, /被改写的缓存证据/);
  });

  test('P1 #1: explainYilinTone 识别繁体字（樂興貴豐歸 / 憂災難訟敗傷驚）与全库 4096 卦辞一致', () => {
    const qianLv = getYilinEntry('乾为天', '天泽履', yilinData.entries)!;
    const qianQian = getYilinEntry('乾为天', '地山谦', yilinData.entries)!;
    assert.match(explainYilinTone(qianLv.text), /偏吉顺畅达/);
    assert.match(explainYilinTone(qianQian.text), /偏警示阻滞/);

    // 繁体原句与对应简体转写应输出完全一致的基调
    const toSimple = (s: string) => s
      .replace(/樂/g, '乐').replace(/興/g, '兴').replace(/貴/g, '贵').replace(/豐/g, '丰').replace(/歸/g, '归')
      .replace(/憂/g, '忧').replace(/災/g, '灾').replace(/難/g, '难').replace(/訟/g, '讼').replace(/敗/g, '败')
      .replace(/傷/g, '伤').replace(/驚/g, '惊');
    for (const verse of yilinData.entries) {
      assert.equal(explainYilinTone(verse), explainYilinTone(toSimple(verse)));
    }
  });

  test('P1 #2: 梅花易数主卦或主变俱为体用比和时正确命中体用比和典籍片段', async () => {
    // 主卦乾为天(体金用金=比和) -> 变卦泽天夬(体金变用兑金=体用比和)
    const bothBihe = await meihua({
      question: '测事',
      divinationTime: '2024-06-15T16:00:00+08:00',
      meihua: { method: 'number', number: 9 },
      prompt: { includeClassics: true },
    }, '2024-06-15T16:00:00+08:00');
    assert.equal(bothBihe.data.analysis.tiYongRelation, '体用比和');
    assert.equal(bothBihe.data.analysis.changedTiYongRelation, '体用比和');
    assert.match(bothBihe.prompt.text, /体用比和（主卦）/);

    // 主卦比和 -> 变卦用克体（乾为天 -> 天火同人）
    const mainBihe = await meihua({
      question: '测事',
      divinationTime: '2024-06-15T16:00:00+08:00',
      meihua: { method: 'number', number: 17 },
      prompt: { includeClassics: true },
    }, '2024-06-15T16:00:00+08:00');
    assert.match(mainBihe.prompt.text, /体用比和（主卦）/);
    assert.match(mainBihe.prompt.text, /用克体（变卦）/);

    // 直接调用 selectMeihuaClassics 传入简写 "比和" 亦归一化为 "体用比和"
    const direct = selectMeihuaClassics({ relation: '比和', changedRelation: '体用比和' });
    assert.equal(direct.filter((item) => item.title.includes('体用比和')).length, 1);
    assert.equal(direct[0]?.title, '体用比和（主卦）');
  });

  test('P1 #3: liuyao-range 按问题上下文解析主题与用神，证据与提示词口径一致', async () => {
    const question = '我今年事业升职发展如何？';
    const pointRes = await liuyao({
      question,
      divinationTime: '2024-06-15T12:00:00+08:00',
      liuyao: { method: 'manual', yaos: [7, 8, 7, 8, 7, 8] },
    }, '2024-06-15T12:00:00+08:00');
    const rangeRes = await liuyao({
      question,
      range: { start: '2024-06-15T12:00:00+08:00', end: '2024-06-15T12:30:00+08:00' },
      liuyao: { method: 'manual', yaos: [7, 8, 7, 8, 7, 8] },
    }, '2024-06-15T12:00:00+08:00');

    const branchEv = rangeRes.data.branches[0]!.data.evidenceAnalysis;
    assert.equal(branchEv.topic, pointRes.data.evidenceAnalysis.topic);
    assert.equal(branchEv.topic, 'shiye');
    assert.equal(branchEv.selectionFact.status, '已选定候选');
    assert.equal(branchEv.selectedCandidate?.relative, '官鬼');
    assert.ok(branchEv.godChain.length > 0);
    assert.doesNotMatch(rangeRes.prompt.text, /事项用神待按具体问题取用/);
    assert.match(rangeRes.prompt.text, /本次用神取事业用神/);
  });

  test('P1 #4: 《卜筮正宗》流派算法准确识别飞神生伏并计入正面信号与加分', () => {
    // 天风姤（乾宫）：二爻伏神妻财寅木伏于飞神子孙亥水之下（水生木 = 飞神生伏）
    const chart = generateLiuyaoChart(
      new Date('2024-06-15T12:00:00+08:00'),
      { yaos: [8, 7, 7, 7, 7, 7], generation: { method: 'manual' } },
    );
    assert.equal(chart.originalName, '天风姤');
    const hiddenCai = chart.hiddenSpirits.find((hs) => hs.sixRelative === '妻财');
    assert.ok(hiddenCai && hiddenCai.interactionEffect.includes('飞神生伏'));

    const [evalRes] = evaluateLiuyaoSchoolAlgorithms(
      { focusRelative: '妻财', yaosDetail: chart.yaosDetail, hiddenSpirits: chart.hiddenSpirits },
      ['bushizhengzong'],
    );
    assert.ok(evalRes?.structuredVerdict);
    assert.ok(
      evalRes.structuredVerdict.favorableSignals.some((s) => s.includes('伏神妻财') && s.includes('得飞神生扶')),
      `应包含飞神生伏正面信号，实际：${JSON.stringify(evalRes.structuredVerdict.favorableSignals)}`,
    );
    // 对比飞神克伏应明显更高（+8 vs -14）
    const blockedChart = {
      ...chart,
      hiddenSpirits: [{ ...hiddenCai, underYao: { ...hiddenCai.underYao, najiaDizhi: '申', wuxing: '金' }, interactionEffect: '飞神克伏，存在飞神压制条件' }],
    };
    const [blockedEval] = evaluateLiuyaoSchoolAlgorithms(
      { focusRelative: '妻财', yaosDetail: blockedChart.yaosDetail, hiddenSpirits: blockedChart.hiddenSpirits },
      ['bushizhengzong'],
    );
    assert.ok((evalRes.structuredVerdict.score ?? 0) > (blockedEval?.structuredVerdict?.score ?? 0) + 15);
  });

  test('P2 #6: 塔罗四元素能量派按黄金黎明四元素归类大阿卡纳并去除括号说明', () => {
    // 愚者(Air/风), 魔术师(Air/风), 权杖王牌(Fire/火), 钱币王牌(Earth/土)
    const cards = [tarotData.cards[0]!, tarotData.cards[1]!, tarotData.cards[22]!, tarotData.cards[64]!].map((c, i) => ({
      id: c.number, name: c.name, position: `P${i + 1}`, reversed: false, element: c.element,
    }));
    const [yuansu] = evaluateTarotSchoolAlgorithms({ spreadName: '测试阵', cards }, ['yuansu']);
    assert.equal(yuansu?.findings[0], '元素分布：风2张、火1张、土1张');
    assert.doesNotMatch(yuansu?.findings[0] ?? '', /大阿卡纳|（/);
  });

  test('P2 #7: 六爻三合局去除同局动墓伪标与冗余等待子句', () => {
    // 坤为地初三爻动 -> 地火明夷，午月辛亥日（寅卯空）：初爻未->卯、三爻卯->亥，合亥卯未木局
    const chart = generateLiuyaoChart(
      new Date('2024-06-15T12:00:00+08:00'),
      { yaos: [6, 8, 6, 8, 8, 8], generation: { method: 'manual' } },
    );
    assert.equal(chart.sanheInHexagramAll?.length, 1);
    assert.equal(
      chart.sanheInHexagramAll![0]!.description,
      '第1、3两爻动合变爻，亥卯未齐，变爻化空待填或待卯填实后成三合木局',
    );

    // 直接调用 collectLiuyaoInHexagramSanhe 时，严格超集分支也应被精简去重
    const direct = collectLiuyaoInHexagramSanhe([
      { position: 1, branch: '未', isChanging: true, changedEntry: { position: 1, branch: '卯', isVoid: true } },
      { position: 3, branch: '卯', isChanging: true, isVoid: true, isTomb: true, changedEntry: { position: 3, branch: '亥' } },
    ]);
    assert.equal(direct[0]?.description, '第1、3两爻动合变爻，亥卯未齐，待卯填实后成三合木局');
  });

  test('P2 #8: 塔罗大阿卡纳黄金黎明序号（力量=8、正义=11）与马赛/托特序号（正义=8、力量=11）区分准确', () => {
    const strength = MAJOR_ARCANA_ELEMENTS.find((c) => c.nameEn === 'Strength')!;
    const justice = MAJOR_ARCANA_ELEMENTS.find((c) => c.nameEn === 'Justice')!;
    assert.equal(strength.rwsNumber, 8);
    assert.equal(strength.gdNumber, 8);
    assert.equal(strength.marseilleNumber, 11);
    assert.equal(justice.rwsNumber, 11);
    assert.equal(justice.gdNumber, 11);
    assert.equal(justice.marseilleNumber, 8);
  });

  test('Wave 2A 三式与金口诀修复：贵人全十干、天罗地网、课体复活、奇门飞盘/建除/入墓、太乙动态门具与式格', async () => {
    // 1. 甲羊戊庚牛全十干昼夜贵人（大六壬 + 金口诀一致）
    for (const [stem, dayExpected, nightExpected] of [
      ['甲', '未', '丑'],
      ['乙', '申', '子'],
      ['丙', '酉', '亥'],
      ['壬', '卯', '巳'],
      ['辛', '寅', '午'],
    ] as const) {
      assert.equal(getNoblemanBranch(stem, '昼占', 'jia-yang-wu-geng-niu'), dayExpected);
      assert.equal(getNoblemanBranch(stem, '夜占', 'jia-yang-wu-geng-niu'), nightExpected);
      assert.equal(getJinkouNoblemanBranch(stem, '昼占', 'jia-yang-wu-geng-niu'), dayExpected);
      assert.equal(getJinkouNoblemanBranch(stem, '夜占', 'jia-yang-wu-geng-niu'), nightExpected);
    }

    // 2. 大六壬甲子日天罗按日干寄宫（甲寄寅 → 前一位卯），地网对冲酉
    const shenshaFacts = buildShenShaFacts('寅', '子', '甲');
    const tianLuo = shenshaFacts.find((f) => f.name === '天罗');
    const diWang = shenshaFacts.find((f) => f.name === '地网');
    assert.equal(tianLuo?.target, '卯');
    assert.equal(diWang?.target, '酉');
    assert.match((tianLuo?.sources ?? []).join(' '), /罗网课/);

    // 3. 大六壬 14 项已核课体（如三交卦/曲直卦）不再被当作 pending 丢弃，且贵人/天空/天后阴阳统一
    const guaTi = getLiurenGuaTiFacts({ transmissionBranches: ['亥', '卯', '未'] });
    const quZhi = guaTi.find((f) => f.name === '曲直卦');
    assert.ok(quZhi);
    assert.equal(quZhi.sourceQuoteType, 'paraphrase');
    const liurenExcerpts = selectLiurenClassics({
      generals: ['贵人', '天空', '天后'],
      guaTiFacts: guaTi,
    });
    const formattedLiuren = formatClassicExcerpts(liurenExcerpts);
    assert.match(formattedLiuren, /曲直卦/);
    assert.match(formattedLiuren, /贵人（五行土 · 阴/);
    assert.match(formattedLiuren, /天空（五行土 · 阳/);
    assert.match(formattedLiuren, /天后（五行水 · 阳/);

    // 4. 奇门 all-fly 外八宫与中宫不再出现空门 ''；checkSpecialHourConditions 笔误修正
    const allFly = arrangeJiuGongGe(true, 1, '天蓬', '休门', { hour: '丁丑' }, 'feipan', 'kun2', 'all-fly');
    assert.equal(allFly.every((p) => p.renPan.door.length > 0), true, '全飞盘九宫均应有明确门名');
    const yiWei = checkSpecialHourConditions('乙未', '甲子');
    assert.match(yiWei.description, /三奇时干入墓/);
    assert.doesNotMatch(yiWei.description, /三奇日时干入墓/);

    // 5. 奇门 seasonality 从同盘月支与日支推导建除，且修正“宜不宜动土”笔误与 phaseIndex 下界保护
    const earlyDay = buildSeasonality(
      { year: '丙午', month: '丙申', day: '甲子', hour: '甲子' },
      new Date('2026-08-15T14:00:00+08:00'),
    );
    const lateZi = buildSeasonality(
      { year: '丙午', month: '丙申', day: '乙丑', hour: '丙子' },
      new Date('2026-08-15T23:30:00+08:00'),
    );
    assert.equal(earlyDay.dayOfficer, '定');
    assert.equal(lateZi.dayOfficer, '执');
    assert.ok(lateZi.jieQiPhase.phaseIndex >= 0);
    const jianDay = buildSeasonality(
      { year: '丙午', month: '丙申', day: '甲申', hour: '甲子' },
      new Date('2026-08-14T14:00:00+08:00'),
    );
    assert.doesNotMatch(jianDay.dayOfficerAdvice, /宜不宜/);
    assert.doesNotMatch(lateZi.dayOfficerAdvice, /宜不宜/);

    // 6. 奇门 patterns 乙+辛（青龙逃走）不再被地盘六甲三奇得使误报“吉格折损”
    const mockQimenData = {
      jiuGongGe: allFly.map((p) =>
        p.gong === 3
          ? { ...p, tianPan: { ...p.tianPan, star: '天冲', stem: '乙' }, diPan: { stem: '辛' }, renPan: { door: '伤门' } }
          : p,
      ),
      voidPalaces: [],
      patternTags: ['三奇得使（乙奇（日奇）加甲戌/甲午所遁辛于震三宫）'],
      classicPatterns: [
        { name: '青龙逃走', type: 'bad' as const, palaces: [3], summary: '乙+辛' },
      ],
    } as any;
    const qimenRel = analyzeQimenPatternRelations(mockQimenData);
    assert.equal(qimenRel.damagedGoodPalaces.some((g) => g.gong === 3), false);

    const qimenClassics = selectQimenClassics({ hitPatterns: ['入墓（时干乙落坤二宫）'] });
    assert.ok(qimenClassics.some((e) => e.title === '三奇入墓宫位'));

    // 7. 太乙 gateSummary 不再硬编码主门具与反置文案，且 judgments 检出迫/击/关/格/对
    const taiyiRes = generateTaiyi({ scope: 'year', year: 1984 });
    assert.doesNotMatch(taiyiRes.prompt, /未落开休生反为阻吉之限/);
    if (!taiyiRes.conditions.threeGates.complete) {
      assert.match(taiyiRes.prompt, /两门不具|三门不具/);
      assert.doesNotMatch(taiyiRes.prompt, /主门具/);
    }
    const hasExtendedJudgment = taiyiRes.judgments.some((j) => /^(迫|击|关|格|对)：/.test(j));
    assert.equal(hasExtendedJudgment, taiyiRes.conditions.fiveGenerals.relations.some((r) => r.relation !== '同宫' || r.kind === '主客同宫关'));
  });

  test('Wave 2B 占卜与古籍修复：六爻反吟/三合/暗动/化绝/自刑、梅花物数占、易林健壮性、URL 去重', async () => {
    // 1. 六爻先天八卦对冲反吟：乾为天 → 坤为地
    const qianKunFanyin = getLiuyaoFanFuRelations('乾为天', '坤为地', true);
    assert.ok(qianKunFanyin.labels.includes('内外反吟'));

    // 2. 六爻三合局：禁止单动爻+自身变爻+日月误判成局；支持卦内三动爻成局
    const singleLineSanhe = getLiuyaoSanheWithTriggerFromEntries(
      [
        { position: 1, branch: '申' },
        { position: 1, branch: '子' },
      ],
      '辰',
      '日辰',
    );
    assert.equal(singleLineSanhe, null);

    const inHexSanhe = getLiuyaoInHexagramSanhe([
      { position: 1, branch: '申', isChanging: true },
      { position: 3, branch: '子', isChanging: true },
      { position: 5, branch: '辰', isChanging: true },
    ]);
    assert.equal(inHexSanhe?.group, '水局');

    // 3. 六爻暗动与假空解耦：巳月己酉日休囚旬空卯木不循环误判暗动/假空；寅月乙未日动爻生扶丑土判暗动
    assert.equal(isLiuyaoHiddenMove('卯', '巳', '酉', false, true, false), false);
    assert.equal(isLiuyaoHiddenMove('丑', '寅', '未', false, false, true), true);

    const voidAssessment = classifyLiuyaoVoidStatus({
      yao: {
        position: 1,
        najiaDizhi: '卯',
        wuxing: '木',
        isChanging: false,
        isHiddenMove: false,
        isMonthBreak: false,
        isDayClash: true,
        seasonState: '休',
        changeRelations: [],
        changeDirection: null,
      },
      monthBranch: '巳',
      dayBranch: '酉',
    });
    assert.equal(voidAssessment.status, '真空');

    // 4. 土爻动化巳火回头生，不因 changedLifeStage==='绝' 判为真空
    const earthToSiVoid = classifyLiuyaoVoidStatus({
      yao: {
        position: 2,
        najiaDizhi: '未',
        wuxing: '土',
        isChanging: true,
        isHiddenMove: false,
        isMonthBreak: false,
        isDayClash: false,
        seasonState: '休',
        changeRelations: ['回头生'],
        changeDirection: null,
        changedLifeStage: '绝',
      },
      monthBranch: '酉',
      dayBranch: '申',
    });
    assert.equal(earthToSiVoid.status, '假空');

    // 5. 月破明动未化坏具有救应之基
    const monthBreakActive = evaluateLiuyaoMonthBreakStatus({
      yao: {
        position: 1,
        najiaDizhi: '申',
        wuxing: '金',
        isChanging: true,
        changeRelations: [],
        changeDirection: null,
      },
      dayBranch: '亥',
    });
    assert.equal(monthBreakActive.hasRescue, true);

    // 6. 酉月建静爻酉金不误标为自刑
    const liuyaoChart = generateLiuyaoChart(new Date('2025-09-15T12:00:00+08:00'), {
      method: 'manual',
      yaos: [7, 7, 7, 7, 7, 7],
    });
    const youYao = liuyaoChart.yaosDetail.find(
      (y) => y.najiaDizhi === liuyaoChart.ganzhi.month[1] || y.najiaDizhi === liuyaoChart.ganzhi.day[1],
    );
    if (youYao && ['辰', '午', '酉', '亥'].includes(youYao.najiaDizhi)) {
      assert.equal(youYao.isSanxing, false);
    }

    // 7. 梅花数字占按通行契约：resolveNumberMethod(10, '巳') -> upper=2, lower=6, moving=(10+6)%6=4
    const mhNum = resolveNumberMethod(10, '巳');
    assert.equal(mhNum.upperTrigramIndex, 2);
    assert.equal(mhNum.lowerTrigramIndex, 6);
    assert.equal(mhNum.movingYaoIndex, 4);

    // 8. 梅花经典保留《体用论》/《体用生克篇之一》版本说明且不输出外链
    const mhClassics = selectMeihuaClassics({ supportPartyCount: 2, drainPartyCount: 0 });
    assert.equal(mhClassics[0]?.chapter, '卷二·体用论');
    assert.match(mhClassics[0]?.variantNote ?? '', /体用生克篇之一/);
    const mhFormatted = formatClassicExcerpts(mhClassics);
    assert.match(mhFormatted, /维基文库公开转录本/);
    assert.doesNotMatch(mhFormatted, /https?:\/\//);

    // 9. 焦氏易林：繁体全名支持、否定词基调不被反转、带 counterCondition，且未加载前不崩主流程
    assert.equal(normalizeYilinHexagramName('天山遯'), '遯');
    assert.equal(normalizeYilinHexagramName('風天小畜'), '小畜');
    assert.doesNotMatch(explainYilinTone('不吉不利，无福不安'), /偏吉顺畅达/);

    const mhCalc = await calculate('meihua', {
      question: '合作前景',
      currentTime: '2025-01-01T00:00:00Z',
      meihua: { method: 'number', number: 10 },
      prompt: { includeClassics: true },
    });
    assert.ok(mhCalc.prompt.text.includes('【典籍片段】'));
    const yilinHit = selectYilinClassic({ baseHexagram: '乾为天', targetHexagram: '坤为地' });
    if (yilinHit) {
      assert.ok((yilinHit.counterCondition ?? '').includes('焦氏易林'));
    }
  });
});

describe("classics schools and switches upgrade", () => {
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
    assert.match(suyaoText, /大正藏 T21 No\.1299/);
    assert.doesNotMatch(suyaoText, /https?:\/\//);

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
    assert.match(suyaoRes.prompt.text, /大正藏 T21 No\.1299/);
    assert.doesNotMatch(suyaoRes.prompt.text, /https?:\/\//);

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

  const now = '2026-06-15T04:00:00Z';

  test('奇门十干克应支持紧凑双字干组合并命中对应克应条文', () => {
    const excerpts = selectQimenClassics({ stemPairs: ['戊丙', '丙戊'] });
    const joined = excerpts.map((e) => `${e.book}:${e.title}:${e.quote}:${e.explanation ?? ''}`).join('\n');
    assert.match(joined, /青龙返首|飞鸟跌穴/);
  });

  test('六爻经典检索按动爻化象与《黄金策》分类精准匹配，不再全量倾倒', async () => {
    await Promise.all([ensureZhouyiLoaded(), ensureYilinLoaded()]);
    const excerpts = selectLiuyaoClassics({
      category: 'marriage',
      changeTypes: ['化进神'],
      isSixClash: true,
      hasFuShen: true,
    });
    const joined = excerpts.map((e) => `${e.book}:${e.title}:${e.quote}:${e.explanation ?? ''}`).join('\n');
    assert.match(joined, /婚姻取用要旨/);
    assert.match(joined, /动化进神/);
    assert.doesNotMatch(joined, /动化退神|回头克/);
    assert.match(joined, /六冲卦/);
    assert.match(joined, /飞伏神藏透/);
  });

  test('八字古籍覆盖 120 格《穷通宝鉴》与从格/专旺格', () => {
    const stems = ['甲', '乙', '丙', '丁', '戊', '己', '庚', '辛', '壬', '癸'];
    const branches = ['寅', '卯', '辰', '巳', '午', '未', '申', '酉', '戌', '亥', '子', '丑'];
    for (const stem of stems) {
      for (const branch of branches) {
        const entry = getBaziQiongtongAdvice(stem, branch);
        assert.ok(entry, `缺失穷通宝鉴条目: ${stem}日主 ${branch}月`);
        assert.ok(entry.verse.length > 0 && entry.advice.length > 5);
      }
    }
    const baziClassics = selectBaziClassics('甲', '从财格', '子');
    const joined = baziClassics.map((e) => `${e.book}:${e.title}:${e.quote}:${e.explanation ?? ''}`).join('\n');
    assert.match(joined, /滴天髓/);
    assert.match(joined, /穷通宝鉴/);
    assert.match(joined, /从财格/);
  });

  test('《焦氏易林》附带通俗吉凶导读', async () => {
    await ensureYilinLoaded();
    const excerpt = selectYilinClassic({ baseHexagram: '乾', targetHexagram: '坤' });
    assert.ok(excerpt);
    assert.equal(excerpt.book, '焦氏易林');
    assert.match(excerpt.explanation ?? '', /林辞/);
  });

  test('求测背景上下文自动接入六爻用神、六壬金口诀本命行年、奇门事项用神与八字梅花局势要点', async () => {
    const composed = '我和伴侣最近沟通紧张，后续感情走向如何？\n【求测背景】性别：男｜出生年：1995年｜所问对象：伴侣对象｜当前处境：已婚｜关注周期：3个月内';
    const parsed = parseQuestionContext(composed);
    assert.equal(parsed.gender, '男');
    assert.equal(parsed.birthYear, 1995);
    assert.equal(parsed.liuyaoCategory, 'marriage');

    // 1. 六爻：自动锁定妻财用神并保留 reprompt 一致性
    const liuyaoRes: any = await calculate('liuyao', {
      question: composed,
      currentTime: now,
      liuyao: { method: 'manual', yaos: [7, 8, 9, 7, 8, 7] },
      prompt: { includeClassics: true },
    });
    assert.match(liuyaoRes.prompt.text, /【局势要点】/);
    assert.match(liuyaoRes.prompt.text, /妻财/);
    assert.equal(liuyaoRes.data.evidenceAnalysis?.topic, 'ganqing');
    assert.equal(liuyaoRes.data.evidenceAnalysis?.candidates?.[0]?.relative, '妻财');
    const liuyaoFollow = await reprompt({
      method: 'liuyao',
      result: liuyaoRes,
      question: composed,
      currentTime: now,
    });
    assert.equal(liuyaoFollow.prompt.text, liuyaoRes.prompt.text);

    // 2. 大六壬 & 金口诀：注入本命与行年落宫
    const liurenRes: any = await calculate('liuren', {
      question: composed,
      currentTime: now,
      prompt: { includeClassics: true },
    });
    assert.match(liurenRes.prompt.text, /【本命与行年】/);
    assert.match(liurenRes.prompt.text, /乙亥/);
    assert.match(liurenRes.prompt.text, /【局势要点】/);

    const jkjRes: any = await calculate('jinkoujue', {
      question: composed,
      currentTime: now,
      prompt: { includeClassics: true },
    });
    assert.match(jkjRes.prompt.text, /【本命与行年】/);
    assert.match(jkjRes.prompt.text, /乙亥/);

    // 3. 奇门遁甲：注入婚姻/伴侣用神落宫（六合/乙/庚）
    const qimenRes: any = await calculate('qimen', {
      question: composed,
      currentTime: now,
      prompt: { includeClassics: true },
    });
    assert.match(qimenRes.prompt.text, /【事项用神落宫】/);
    assert.match(qimenRes.prompt.text, /六合|乙|庚/);
    assert.match(qimenRes.prompt.text, /【局势要点】/);

    // 4. 梅花易数 & 八字：局势要点摘要与白话报告速览
    const meihuaRes: any = await calculate('meihua', {
      question: composed,
      currentTime: now,
      meihua: { method: 'number', number: 258 },
      prompt: { includeClassics: true },
    });
    assert.match(meihuaRes.prompt.text, /【局势要点】/);
    assert.ok(buildMethodSituationDigest('meihua', meihuaRes.data, composed).length >= 2);

    const baziRes: any = await calculate('bazi', {
      question: composed,
      currentTime: now,
      birth: {
        year: 1995,
        month: 5,
        day: 15,
        clock: { kind: 'exact', hour: 10, minute: 30, second: 0 },
        timezone: 8,
      },
      gender: 'male',
      prompt: { includeClassics: true },
    });
    assert.match(baziRes.prompt.text, /【局势要点】/);
    assert.match(baziRes.prompt.text, /穷通宝鉴/);
    assert.ok(buildMethodSituationDigest('bazi', baziRes.data, composed).length >= 2);
  });

  test('全局规则默认关闭古籍以保持标准简洁；切换典籍模式时才注入且不误注入不支持 classics 的方法', () => {
    assert.equal(DEFAULT_GLOBAL_RULES.prompt.includeClassics, false);
    const defaultLiuyao = applyGlobalRulesToPayload('liuyao', { question: '测试' }, true) as any;
    assert.equal(defaultLiuyao.prompt, undefined);

    const prevStorage = (globalThis as { localStorage?: unknown }).localStorage;
    const store = new Map<string, string>();
    (globalThis as { localStorage?: unknown }).localStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => { store.set(k, String(v)); },
      removeItem: (k: string) => { store.delete(k); },
      clear: () => { store.clear(); },
    };
    try {
      saveGlobalRules({
        ...structuredClone(DEFAULT_GLOBAL_RULES),
        prompt: applyPromptPresetToSettings(DEFAULT_GLOBAL_RULES.prompt, 'classics'),
      });
      const liuyaoPayload = applyGlobalRulesToPayload('liuyao', { question: '测试' }, true) as any;
      assert.equal(liuyaoPayload.prompt?.includeClassics, true);

      const randomPayload = applyGlobalRulesToPayload('random-divination', { question: '测试' }, true) as any;
      assert.equal(randomPayload.prompt, undefined);

      const ziweiWithoutClassicsFlag = applyGlobalRulesToPayload('ziwei', { question: '测试' }, false) as any;
      assert.equal(ziweiWithoutClassicsFlag.prompt, undefined);
    } finally {
      if (prevStorage === undefined) {
        delete (globalThis as { localStorage?: unknown }).localStorage;
      } else {
        (globalThis as { localStorage?: unknown }).localStorage = prevStorage;
      }
    }
  });

  test('分板块分析侧重点按合盘/命盘/占卜/牌卡/择吉/风水各自独立定制', () => {
    const compatPresets = resolveFocusPresetsForContext('compatibility', 'bazi-synastry');
    assert.ok(compatPresets.some((p) => p.label === '合婚配对' && p.relationship === 'marriage'));
    assert.ok(compatPresets.some((p) => p.label === '合伙创业' && p.relationship === 'career'));
    assert.ok(!compatPresets.some((p) => p.label === '用神开运'));

    const liuyaoPresets = resolveFocusPresetsForContext('divination', 'liuyao');
    assert.ok(liuyaoPresets.some((p) => p.label === '综合断事'));
    assert.ok(liuyaoPresets.some((p) => p.label === '应期与行动'));

    const tarotPresets = resolveFocusPresetsForContext('divination', 'tarot');
    assert.ok(tarotPresets.some((p) => p.label === '对方心意'));

    const almanacPresets = resolveFocusPresetsForContext('divination', 'almanac');
    assert.ok(almanacPresets.some((p) => p.label === '嫁娶合婚'));

    const resiPresets = resolveFocusPresetsForContext('divination', 'residential');
    assert.ok(resiPresets.some((p) => p.label === '财位与办公'));
  });

  test('双人合盘（八字/紫微/西洋星盘）按合婚与合伙场景区分任务、经典要点并生成局势要点速览', async () => {
    const person1Base = {
      year: 1995,
      month: 5,
      day: 15,
      clock: { kind: 'exact' as const, hour: 10, minute: 30, second: 0 },
      timezone: 8,
    };
    const person2Base = {
      year: 1996,
      month: 8,
      day: 20,
      clock: { kind: 'exact' as const, hour: 14, minute: 0, second: 0 },
      timezone: 8,
    };
    const person1Astro = { year: 1995, month: 5, day: 15, hour: 10, minute: 30, timezone: 8, latitude: 39.9, longitude: 116.4 };
    const person2Astro = { year: 1996, month: 8, day: 20, hour: 14, minute: 0, timezone: 8, latitude: 31.23, longitude: 121.47 };

    // 八字合婚 vs 八字合伙
    const baziMarriage: any = await calculate('bazi-synastry', {
      question: '请看两人合婚契合度',
      person1: { name: '张三', gender: 'male', ...person1Base },
      person2: { name: '李四', gender: 'female', ...person2Base },
      relationship: 'marriage',
      prompt: { includeClassics: true },
    });
    assert.match(baziMarriage.prompt.text, /【局势要点】/);
    assert.match(baziMarriage.prompt.text, /【婚恋重点】/);
    assert.match(baziMarriage.prompt.text, /三命通会.*夫妻宫|渊海子平/);
    assert.match(baziMarriage.prompt.text, /穷通宝鉴/);
    assert.ok(buildMethodSituationDigest('bazi-synastry', baziMarriage.data, '请看两人合婚契合度').length >= 2);

    const baziCareer: any = await calculate('bazi-synastry', {
      question: '计划共同合伙创业',
      person1: { name: '张三', gender: 'male', ...person1Base },
      person2: { name: '李四', gender: 'female', ...person2Base },
      relationship: 'career',
      prompt: { includeClassics: true },
    });
    assert.match(baziCareer.prompt.text, /【合伙重点】/);
    assert.match(baziCareer.prompt.text, /十神互补/);

    // 紫微合盘合伙场景
    const ziweiCareer: any = await calculate('ziwei-synastry', {
      question: '合作创业分工如何',
      person1: { name: '张三', gender: 'male', birth: person1Base },
      person2: { name: '李四', gender: 'female', birth: person2Base },
      relationship: 'career',
      prompt: { includeClassics: true },
    });
    assert.match(ziweiCareer.prompt.text, /【局势要点】/);
    assert.match(ziweiCareer.prompt.text, /【合作重点】/);
    assert.match(ziweiCareer.prompt.text, /官禄宫/);

    // 星盘合盘：通过【求测背景】识别合盘场景
    const astroCareerQ = '我们适合合作开公司吗？\n\n【求测背景】合盘场景：事业合伙·职场共事｜当前处境：筹备合伙创业';
    const astroCareer: any = await calculate('astrolabe-synastry', {
      question: astroCareerQ,
      person1: { ...person1Astro, name: '张三' },
      person2: { ...person2Astro, name: '李四' },
      prompt: { includeClassics: true },
    });
    assert.match(astroCareer.prompt.text, /【局势要点】/);
    assert.match(astroCareer.prompt.text, /【事业合伙重点】/);
    assert.match(astroCareer.prompt.text, /第十宫/);
    assert.ok(buildMethodSituationDigest('astrolabe-synastry', astroCareer.data, astroCareerQ).length >= 2);
  });

  const solarBirth = {
    calendar: 'solar' as const,
    year: 1990,
    month: 5,
    day: 15,
    timezone: 8,
    clock: { kind: 'exact' as const, hour: 10, minute: 30, second: 0 },
  };

  const astroBirth = {
    year: 1990,
    month: 5,
    day: 15,
    hour: 10,
    minute: 30,
    second: 0,
    latitude: 31.23,
    longitude: 121.47,
    timezone: 8,
  };

  test('bazi 与 bazi-synastry 按需输出【典籍片段】且默认不变', async () => {
    const without = await baziIndependent({ birth: solarBirth, gender: 'male', question: '总论' });
    assert.ok(!without.prompt.text.includes('【典籍片段】'));

    const withClassics = await baziIndependent({
      birth: solarBirth,
      gender: 'male',
      question: '总论',
      prompt: { includeClassics: true },
    });
    assert.ok(withClassics.prompt.text.includes('【典籍片段】'));
    assert.ok(withClassics.prompt.text.includes('《滴天髓·论天干》'));

    const syn = await baziSynastryIndependent({
      person1: solarBirth,
      person2: solarBirth,
      question: '合盘',
      prompt: { includeClassics: true },
    });
    assert.ok(syn.prompt.text.includes('【典籍片段】'));
    assert.equal(syn.prompt.text.match(/《滴天髓·论天干》/g)?.length, 1);
  });

  test('ziwei 与 ziwei-synastry 按需输出【典籍片段】', async () => {
    const without = await ziweiIndependent({ birth: solarBirth, gender: 'male', question: '总论' });
    assert.ok(!without.prompt.text.includes('【典籍片段】'));

    const withClassics = await ziweiIndependent({
      birth: solarBirth,
      gender: 'male',
      question: '总论',
      prompt: { includeClassics: true },
    });
    assert.ok(withClassics.prompt.text.includes('【典籍片段】'));
    assert.ok(withClassics.prompt.text.includes('《紫微斗数全书'));

    const syn = await ziweiSynastryIndependent({
      person1: { birth: solarBirth, gender: 'male' },
      person2: { birth: solarBirth, gender: 'female' },
      question: '合盘',
      prompt: { includeClassics: true },
    });
    assert.ok(syn.prompt.text.includes('【典籍片段】'));
  });

  test('bazi-ziwei 与 minglu 保留可公开八字典籍、已核紫微原典与八宅释义并去重，且绝不泄露伪引文或待核内容', async () => {
    const ziweiExcerpts = selectZiweiClassics(
      ['紫微', '天机', '太阳', '武曲', '天同', '廉贞', '天府', '太阴', '贪狼', '巨门', '天相', '天梁', '七杀', '破军'],
      14,
    );
    assert.ok(ziweiExcerpts.some((item) => item.textType === 'verbatim' && item.title.startsWith('紫微')));
    assert.ok(ziweiExcerpts.every((item) => item.textType !== 'pending'));

    const bazhaiExcerpts = selectBazhaiClassics(['生气', '延年', '天医', '伏位', '绝命', '五鬼', '六煞', '祸害']);
    assert.equal(bazhaiExcerpts.length, 10);
    assert.equal(bazhaiExcerpts.filter((item) => item.textType === 'verbatim').length, 2);
    assert.equal(bazhaiExcerpts.filter((item) => item.textType === 'paraphrase').length, 8);

    const bzZw = await calculate('bazi-ziwei', {
      birth: solarBirth,
      gender: 'male',
      question: '合参',
      prompt: { includeClassics: true },
    });
    assert.ok(bzZw.prompt.text.includes('【典籍片段】'));
    assert.equal(bzZw.prompt.text.match(/《滴天髓·论天干》/g)?.length, 1);
    assert.ok(bzZw.prompt.text.includes('《穷通宝鉴'));
    assert.ok(!bzZw.prompt.text.includes('待考（未核实原典直引）'));
    assert.ok(!bzZw.prompt.text.includes('帝座高居万象尊'));

    const bzZwFollow = await reprompt({
      method: 'bazi-ziwei',
      result: JSON.parse(JSON.stringify(bzZw)),
      question: '追问合参典籍',
      prompt: { includeClassics: true },
    });
    assert.equal(bzZwFollow.prompt.text.match(/《滴天髓·论天干》/g)?.length, 1);
    assert.ok(!bzZwFollow.prompt.text.includes('帝座高居万象尊'));

    const ml = await calculate('minglu', {
      birth: solarBirth,
      gender: 'male',
      question: '命录',
      house: { kind: 'mountain', sitMountain: '壬' },
      include: { ziwei: true, bazhai: true },
      prompt: { includeClassics: true },
    });
    assert.ok(ml.prompt.text.includes('【典籍片段】'));
    assert.equal(ml.prompt.text.match(/《滴天髓·论天干》/g)?.length, 1);
    assert.ok(ml.prompt.text.includes('《穷通宝鉴'));
    assert.ok(!ml.prompt.text.includes('待考（未核实原典直引）'));
    assert.ok(!ml.prompt.text.includes('死丧重重'));
    assert.ok(!ml.prompt.text.includes('大忌大门与主卧'));

    const mlFollow = await reprompt({
      method: 'minglu',
      result: JSON.parse(JSON.stringify(ml)),
      question: '追问命录典籍',
      prompt: { includeClassics: true },
    });
    assert.equal(mlFollow.prompt.text.match(/《滴天髓·论天干》/g)?.length, 1);
    assert.ok(!mlFollow.prompt.text.includes('死丧重重'));
  });

  test('qizheng 与 qizheng-range 支持流派与典籍片段', async () => {
    const without = await qizheng({ birth: astroBirth, question: '本命' });
    assert.ok(!without.prompt.text.includes('【解读口径】'));
    assert.ok(!without.prompt.text.includes('【典籍片段】'));

    const withBoth = await qizheng({
      birth: astroBirth,
      question: '本命',
      prompt: { schools: ['guolao', 'qintang'], includeClassics: true },
    });
    assert.ok(withBoth.prompt.text.includes('【解读口径】'));
    assert.ok(withBoth.prompt.text.includes('果老星宗'));
    assert.ok(withBoth.prompt.text.includes('琴堂派'));
    assert.ok(withBoth.prompt.text.includes('【典籍片段】'));
    assert.ok(withBoth.prompt.text.includes('《星学大成·卷十八·三辰通载·太阳论》太阳'));
    assert.ok(withBoth.prompt.text.includes('原典节录：「太阳日宿'));

    const rangeRes = await qizhengRange({
      birth: astroBirth,
      range: { start: '1990-05-15T02:30:00Z', end: '1990-05-15T02:30:02Z' },
      question: '范围',
      prompt: { schools: ['guolao'], includeClassics: true },
    });
    assert.ok(rangeRes.prompt.text.includes('【解读口径】'));
    assert.equal(rangeRes.prompt.text.match(/【典籍片段】/g)?.length, 1);
  });

  test('astrolabe、astrolabe-range 与 astrolabe-synastry 规范输出编者释义典籍并拦截未分类引文，追问同样一致', async () => {
    const { formatClassicExcerpts } = await import('../../src/systems/classics/index');
    const blockedUnclassified = formatClassicExcerpts([
      { book: '四书（Tetrabiblos）', title: '未分类测试', quote: '未标注 textType 与 provenance 的测试引文。' },
    ], '典籍片段', { showEmptyNote: true, emptyNote: '当前西洋星盘暂未收录已核实底本的可公开原典引文' });
    assert.match(blockedUnclassified, /- 说明：当前西洋星盘暂未收录已核实底本的可公开原典引文/);

    const without = await calculate('astrolabe', { birth: astroBirth, question: '本命' });
    assert.ok(!without.prompt.text.includes('【典籍片段】'));

    const withClassics = await calculate('astrolabe', {
      birth: astroBirth,
      question: '本命',
      prompt: { includeClassics: true, schools: ['traditional', 'hellenistic'] },
    });
    assert.ok(withClassics.prompt.text.includes('【典籍片段】'));
    assert.match(withClassics.prompt.text, /编者释义（非原文）/);
    assert.doesNotMatch(withClassics.prompt.text, /原典节录：「/);
    assert.ok(withClassics.prompt.text.includes('《四书（Tetrabiblos）'));

    const astroFollow = await reprompt({
      method: 'astrolabe',
      result: JSON.parse(JSON.stringify(withClassics)),
      question: '追问星盘典籍',
      prompt: { includeClassics: true, schools: ['traditional'] },
    });
    assert.ok(astroFollow.prompt.text.includes('【典籍片段】'));
    assert.match(astroFollow.prompt.text, /编者释义（非原文）/);
    assert.doesNotMatch(astroFollow.prompt.text, /原典节录：「/);

    const rangeRes = await calculate('astrolabe-range', {
      birth: astroBirth,
      range: { start: '1990-05-15T02:30:00Z', end: '1990-05-15T02:30:02Z' },
      question: '范围',
      prompt: { includeClassics: true },
    });
    assert.equal(rangeRes.prompt.text.match(/【典籍片段】/g)?.length, 1);
    assert.match(rangeRes.prompt.text, /编者释义（非原文）/);

    const rangeFollow = await reprompt({
      method: 'astrolabe-range',
      result: JSON.parse(JSON.stringify(rangeRes)),
      question: '追问范围典籍',
      prompt: { includeClassics: true },
    });
    assert.match(rangeFollow.prompt.text, /编者释义（非原文）/);

    const syn = await calculate('astrolabe-synastry', {
      person1: astroBirth,
      person2: astroBirth,
      question: '合盘',
      prompt: { includeClassics: true },
    });
    assert.ok(syn.prompt.text.includes('【典籍片段】'));
    assert.match(syn.prompt.text, /编者释义（非原文）/);
    assert.doesNotMatch(syn.prompt.text, /原典节录：「/);

    const synFollow = await reprompt({
      method: 'astrolabe-synastry',
      result: JSON.parse(JSON.stringify(syn)),
      question: '追问合盘典籍',
      prompt: { includeClassics: true },
    });
    assert.match(synFollow.prompt.text, /编者释义（非原文）/);
  });
});

describe("classics fixtures", () => {
  test('历法与历史夏令时：1986–1991 全部 6 个起止边界与 2000–2050 闰月及立春分钟边界', async () => {
    // 1. 1986–1991 中国夏令时全部 6 个起止边界
    assert.equal(CHINA_DST_RANGES.length, 6);
    for (const { start, end } of CHINA_DST_RANGES) {
      const [sy, sm, sd, sh] = start;
      const [ey, em, ed, eh] = end;

      // 入夏令时前 1 分钟（正常标准时）
      assert.deepEqual(checkChinaDst(sy, sm, sd, sh - 2, 59), {
        inDst: false,
        offsetMinutes: 0,
        ambiguous: false,
        nonexistent: false,
      });
      // 入夏令时跳时缺口（02:00–02:59 不存在）
      assert.equal(checkChinaDst(sy, sm, sd, sh - 1, 30).nonexistent, true);
      assert.throws(() =>
        resolveBirthClock({ year: sy, month: sm, day: sd, hour: sh - 1, minute: 30, second: 0, applyChinaDst: true }),
      );
      // 入夏令时生效（03:00）
      assert.deepEqual(checkChinaDst(sy, sm, sd, sh, 0), {
        inDst: true,
        offsetMinutes: -60,
        ambiguous: false,
        nonexistent: false,
      });

      // 正常夏令时区间（7 月 15 日 12:00）回拨 1 小时
      const summerClock = resolveBirthClock({ year: sy, month: 7, day: 15, hour: 12, minute: 0, second: 0, applyChinaDst: true });
      assert.equal(summerClock.localDateTime, `${sy}-07-15T11:00:00`);

      // 出夏令时回拨重复时段（01:00–01:59 歧义）
      assert.equal(checkChinaDst(ey, em, ed, eh - 1, 30).ambiguous, true);
      assert.throws(() =>
        resolveBirthClock({ year: ey, month: em, day: ed, hour: eh - 1, minute: 30, second: 0, applyChinaDst: true }),
      );
      // 出夏令时恢复标准时（02:00）
      assert.deepEqual(checkChinaDst(ey, em, ed, eh, 0), {
        inDst: false,
        offsetMinutes: 0,
        ambiguous: false,
        nonexistent: false,
      });
    }

    // 2. 2000–2050 典型闰月初一公历映射核验（2020闰四月、2023闰二月、2025闰六月、2033闰十一月、2050闰三月）
    const leapCases = [
      { year: 2020, month: 4, day: 1, expectedDate: '2020-05-23' },
      { year: 2023, month: 2, day: 1, expectedDate: '2023-03-22' },
      { year: 2025, month: 6, day: 1, expectedDate: '2025-07-25' },
      { year: 2033, month: 11, day: 1, expectedDate: '2033-12-22' },
      { year: 2050, month: 3, day: 1, expectedDate: '2050-04-21' },
    ] as const;
    for (const item of leapCases) {
      const resolved = resolveBirthClock({
        year: item.year,
        month: item.month,
        day: item.day,
        hour: 12,
        minute: 0,
        second: 0,
        timezone: 8,
        calendar: 'lunar',
        leapMonth: true,
      });
      assert.equal(resolved.localDateTime, `${item.expectedDate}T12:00:00`);
    }

    // 3. 2000–2050 立春交节分钟级边界：立春前 1 分钟 vs 立春后 1 分钟年柱与月柱必切换
    for (const year of [2000, 2024, 2033, 2050]) {
      const lichun = calculateSolarTermEvidence(year, 3);
      assert.equal(lichun.name, '立春');
      const before = new Date(lichun.utcTimestamp - 60_000 + 8 * 3_600_000);
      const after = new Date(lichun.utcTimestamp + 60_000 + 8 * 3_600_000);

      const makeBirth = (d: Date) => ({
        year: d.getUTCFullYear(),
        month: d.getUTCMonth() + 1,
        day: d.getUTCDate(),
        clock: { kind: 'exact' as const, hour: d.getUTCHours(), minute: d.getUTCMinutes(), second: d.getUTCSeconds() },
        timezone: 8,
      });
      const baziBefore = await calculate('bazi', { question: '立春前', gender: 'male', birth: makeBirth(before) });
      const baziAfter = await calculate('bazi', { question: '立春后', gender: 'male', birth: makeBirth(after) });
      assert.notEqual(
        baziBefore.data.chart!.pillars.year.ganZhi,
        baziAfter.data.chart!.pillars.year.ganZhi,
        `${year} 立春前后年柱应切换`,
      );
      assert.notEqual(
        baziBefore.data.chart!.pillars.month.ganZhi,
        baziAfter.data.chart!.pillars.month.ganZhi,
        `${year} 立春前后月柱应切换`,
      );
    }
  });

  test('传统典籍核验（八字）：经典正格与从格的四柱、格局、用神方向与大运顺逆', async () => {
    // 正格案例：1990-05-15 10:30 男命（阳男顺行），庚午 辛巳 庚辰 辛巳
    const zhengGe = await calculate('bazi', {
      question: '事业格局',
      gender: 'male',
      birth: { year: 1990, month: 5, day: 15, clock: { kind: 'exact', hour: 10, minute: 30, second: 0 }, timezone: 8 },
    });
    const zc = zhengGe.data.chart!;
    assert.deepEqual(
      [zc.pillars.year.ganZhi, zc.pillars.month.ganZhi, zc.pillars.day.ganZhi, zc.pillars.hour.ganZhi],
      ['庚午', '辛巳', '庚辰', '辛巳'],
    );
    assert.equal(zc.ordinaryPattern.candidate, '七杀格');
    assert.deepEqual(zc.usefulGod.favorableWuxing, ['水', '木', '火']);
    assert.equal(zhengGe.data.fortune.direction, 'forward');

    // 从格案例：1978-06-22 12:00 女命（阳女逆行），戊午 戊午 乙卯 壬午，从儿格
    const congGe = await calculate('bazi', {
      question: '格局喜忌',
      gender: 'female',
      birth: { year: 1978, month: 6, day: 22, clock: { kind: 'exact', hour: 12, minute: 0, second: 0 }, timezone: 8 },
    });
    const cc = congGe.data.chart!;
    assert.deepEqual(
      [cc.pillars.year.ganZhi, cc.pillars.month.ganZhi, cc.pillars.day.ganZhi, cc.pillars.hour.ganZhi],
      ['戊午', '戊午', '乙卯', '壬午'],
    );
    assert.equal(cc.patternOverview.pattern, '从儿格');
    assert.deepEqual(cc.usefulGod.favorableWuxing, ['土', '火']);
    assert.equal(congGe.data.fortune.direction, 'backward');
  });

  test('传统典籍核验（紫微斗数）：命宫星曜、庚年四化与破军子午经典格局', async () => {
    const ziwei = await calculate('ziwei', {
      question: '命盘格局',
      gender: 'male',
      birth: { year: 1990, month: 5, day: 15, clock: { kind: 'exact', hour: 10, minute: 30, second: 0 }, timezone: 8 },
    });
    const ming = ziwei.data.natal.palaces.find((p) => p.name === '命宫');
    assert.ok(ming);
    assert.equal(ming.earthlyBranch, '子');
    assert.ok(ming.majorStars.some((s) => s.name === '破军'));

    const mutagens = ziwei.data.natal.palaces.flatMap((p) =>
      [...p.majorStars, ...p.minorStars].filter((s) => s.mutagen).map((s) => `${s.name}:${s.mutagen}`),
    );
    // 庚年四化：太阳化禄、武曲化权、太阴化科、天同化忌
    for (const expected of ['太阳:禄', '武曲:权', '太阴:科', '天同:忌']) {
      assert.ok(mutagens.includes(expected), `应包含庚年四化 ${expected}`);
    }
    assert.ok(ziwei.data.natal.patterns.some((p) => p.name === '破军子午'));
  });

  test('传统典籍核验（奇门遁甲）：冬至阳遁、夏至阴遁、拆补与茅山定局边界', async () => {
    // 冬至后阳遁：拆补四局 vs 茅山一局
    const winterCB = await calculate('qimen', {
      question: '冬至拆补',
      divinationTime: '2024-12-22T00:00:00Z',
      qimen: { scope: 'hour', method: 'zhuanpan', juMethod: 'chaibu' },
    });
    const winterMS = await calculate('qimen', {
      question: '冬至茅山',
      divinationTime: '2024-12-22T00:00:00Z',
      qimen: { scope: 'hour', method: 'zhuanpan', juMethod: 'maoshan' },
    });
    assert.equal(winterCB.data.isYangDun, true);
    assert.equal(winterCB.data.juShu, 4);
    assert.equal(winterMS.data.isYangDun, true);
    assert.equal(winterMS.data.juShu, 1);

    // 夏至后阴遁：拆补三局 vs 茅山九局
    const summerCB = await calculate('qimen', {
      question: '夏至拆补',
      divinationTime: '2024-06-21T00:00:00Z',
      qimen: { scope: 'hour', method: 'zhuanpan', juMethod: 'chaibu' },
    });
    const summerMS = await calculate('qimen', {
      question: '夏至茅山',
      divinationTime: '2024-06-21T00:00:00Z',
      qimen: { scope: 'hour', method: 'zhuanpan', juMethod: 'maoshan' },
    });
    assert.equal(summerCB.data.isYangDun, false);
    assert.equal(summerCB.data.juShu, 3);
    assert.equal(summerMS.data.isYangDun, false);
    assert.equal(summerMS.data.juShu, 9);

    // 立春交节分钟级边界：2024-02-04T08:25:00Z（大寒）vs 08:30:00Z（立春）
    const preLichun = await calculate('qimen', {
      question: '节前',
      divinationTime: '2024-02-04T08:25:00Z',
      qimen: { scope: 'hour', method: 'zhuanpan', juMethod: 'chaibu' },
    });
    const postLichun = await calculate('qimen', {
      question: '节后',
      divinationTime: '2024-02-04T08:30:00Z',
      qimen: { scope: 'hour', method: 'zhuanpan', juMethod: 'chaibu' },
    });
    assert.equal(preLichun.data.timeInfo.solarTerm, '大寒');
    assert.equal(postLichun.data.timeInfo.solarTerm, '立春');
  });

  test('传统典籍核验（大六壬）：伏吟、反吟与九宗门贼克取传案例', async () => {
    const fuyin = await calculate('liuren', { question: '伏吟', divinationTime: '2025-01-15T18:00:00Z' });
    assert.equal(fuyin.data.transmissionRule, '伏吟重审法');
    assert.ok(fuyin.data.patternTags.includes('伏吟'));
    assert.deepEqual(fuyin.data.threeTransmissions.map((t) => t.branch), ['辰', '酉', '卯']);

    const fanyin = await calculate('liuren', { question: '反吟', divinationTime: '2025-01-15T06:00:00Z' });
    assert.equal(fanyin.data.transmissionRule, '返吟重审法');
    assert.ok(fanyin.data.patternTags.includes('反吟'));
    assert.deepEqual(fanyin.data.threeTransmissions.map((t) => t.branch), ['寅', '申', '寅']);

    const zeike = await calculate('liuren', { question: '贼克', divinationTime: '2025-01-01T00:00:00Z' });
    assert.equal(zeike.data.transmissionRule, '元首法');
    assert.equal(zeike.data.threeTransmissions.length, 3);

    // 伏吟子卯互刑（杜传格）：丁卯/己卯/辛卯日伏吟，初传卯→中传子→末传不回刑卯而取子之冲午
    const { buildHeavenlyPlate, getDayStemResidence } = await import('../../src/systems/liuren/plate');
    const { buildFourLessons, resolveInitialTransmission } = await import('../../src/systems/liuren/lessons');
    const fuyinPlate = buildHeavenlyPlate({ monthLeader: '子', divinationBranch: '子', noblemanBranch: '丑', dayNight: '昼占' });
    for (const dayStem of ['丁', '己', '辛']) {
      const res = getDayStemResidence(dayStem);
      const lessons = buildFourLessons({ heavenlyPlate: fuyinPlate, dayStem, dayBranch: '卯', dayStemResidence: res, xunKong: [] });
      const trans = resolveInitialTransmission(lessons, { dayStem, dayBranch: '卯', dayStemResidence: res, hourStem: '甲', hourBranch: '子', heavenlyPlate: fuyinPlate });
      assert.deepEqual(trans.branches, ['卯', '子', '午'], `${dayStem}卯日伏吟应为卯子午`);
    }
  });

  test('传统典籍核验（六爻）：六冲卦、六合卦、动爻化回头克/生及应期线索', async () => {
    // 六冲卦 + 动爻化回头克：乾为天初爻老阳动化丑土克子水
    const chong = await calculate('liuyao', {
      question: '求财如何',
      currentTime: '2025-01-01T00:00:00Z',
      liuyao: { method: 'manual', yaos: [9, 7, 7, 7, 7, 7] },
    });
    assert.equal(chong.data.originalName, '乾为天');
    assert.equal(chong.data.changedName, '天风姤');
    assert.equal(chong.data.hexagramRelations.original, '六冲卦');
    assert.equal(chong.data.yaosDetail[0].changeRelations?.[0], '回头克');
    assert.ok(chong.data.evidenceAnalysis.timingFacts.length > 0);
    assert.ok(chong.prompt.text.includes('应期'));

    // 六合卦 + 动爻化回头生：天地否五爻老阳动化未土生申金
    const he = await calculate('liuyao', {
      question: '合作如何',
      currentTime: '2025-01-01T00:00:00Z',
      liuyao: { method: 'manual', yaos: [8, 8, 8, 7, 9, 7] },
    });
    assert.equal(he.data.originalName, '天地否');
    assert.equal(he.data.changedName, '火地晋');
    assert.equal(he.data.hexagramRelations.original, '六合卦');
    assert.equal(he.data.yaosDetail[4].changeRelations?.[0], '回头生');
    assert.ok(he.data.evidenceAnalysis.timingFacts.length > 0);
  });

  test('传统典籍核验（梅花易数）：体用生克、互卦与《说卦传》《焦氏易林》引用', async () => {
    const meihua = await calculate('meihua', {
      question: '合作如何',
      currentTime: '2025-01-01T00:00:00Z',
      meihua: { method: 'number', number: 135 },
      prompt: { includeClassics: true },
    });
    assert.equal(meihua.data.originalName, '山风蛊');
    assert.equal(meihua.data.interName, '雷泽归妹');
    assert.equal(meihua.data.changedName, '艮为山');
    assert.equal(meihua.data.tiGua.name, '艮');
    assert.equal(meihua.data.yongGua.name, '巽');
    assert.equal(meihua.data.analysis.tiYongRelation, '用克体');
    assert.ok(meihua.prompt.text.includes('周易·说卦传'));
    assert.ok(meihua.prompt.text.includes('《焦氏易林》'));
  });

  test('传统典籍核验（太乙神数）：年计七十二局与主客定算', async () => {
    const taiyi = await calculate('taiyi', {
      question: '年运如何',
      currentTime: '2025-01-01T00:00:00Z',
      taiyi: { scope: 'year', year: 2025 },
    });
    const chart = taiyi.data.chart;
    assert.equal(chart.ganZhi, '乙巳');
    assert.ok(chart.bureau >= 1 && chart.bureau <= 72);
    assert.equal(chart.bureau, 54);
    assert.equal(chart.yinYang, '阳遁');
    assert.equal(chart.lordCount, 38);
    assert.equal(chart.guestCount, 24);
    assert.equal(chart.setCount, 9);
    assert.deepEqual(chart.countNatures, { lord: '下和', guest: '杂重阴', set: '纯阳' });
  });

  test('基础数据库完整性校验：yilin.json、terms.json、wings.json 与 locations-cn.json', () => {
    const yilin = JSON.parse(readFileSync(new URL('../../src/data/yilin.json', import.meta.url), 'utf8')) as {
      hexagrams: string[];
      entries: string[];
    };
    assert.equal(yilin.hexagrams.length, 64);
    assert.equal(yilin.entries.length, 4096);
    for (let i = 0; i < yilin.entries.length; i++) {
      assert.ok(typeof yilin.entries[i] === 'string' && yilin.entries[i].trim().length > 0, `缺少第 ${i} 条林辞`);
    }

    const terms = JSON.parse(readFileSync(new URL('../../src/data/terms.json', import.meta.url), 'utf8')) as Array<
      Record<string, unknown>
    >;
    assert.ok(terms.length >= 435, `术语库数量异常偏少：${terms.length}`);
    const validCategories = new Set<string>(TERM_CATEGORIES);
    const seenCategories = new Set<string>();
    for (const item of terms) {
      for (const field of ['term', 'category', 'summary', 'positive', 'negative', 'advice', 'detail']) {
        assert.ok(typeof item[field] === 'string' && item[field].trim().length > 0, `术语 ${String(item.term)} 缺少 ${field}`);
      }
      assert.ok(validCategories.has(String(item.category)), `术语 ${String(item.term)} 分类无效：${String(item.category)}`);
      seenCategories.add(String(item.category));
      for (const optionalField of ['pinyin', 'classicRef'] as const) {
        if (item[optionalField] !== undefined) {
          assert.ok(
            typeof item[optionalField] === 'string' && item[optionalField].trim().length > 0,
            `术语 ${String(item.term)} ${optionalField} 无效`,
          );
        }
      }
      if (item.aliases !== undefined) {
        assert.ok(
          Array.isArray(item.aliases) && item.aliases.every((alias) => typeof alias === 'string' && alias.trim().length > 0),
          `术语 ${String(item.term)} aliases 格式无效`,
        );
      }
      assert.ok(
        Array.isArray(item.tags) &&
          item.tags.length > 0 &&
          item.tags.every((tag) => typeof tag === 'string' && tag.trim().length > 0),
        `术语 ${String(item.term)} tags 无效`,
      );
    }
    for (const category of TERM_CATEGORIES) {
      assert.ok(seenCategories.has(category), `术语库缺少分类：${category}`);
    }

    const wings = JSON.parse(readFileSync(new URL('../../src/data/zhouyi/wings.json', import.meta.url), 'utf8')) as Array<{
      id: string;
      wing: string;
      chapter: string;
      title: string;
      text: string;
    }>;
    assert.equal(wings.length, 40);
    for (const expectedWing of ['文言传', '系辞上传', '系辞下传', '说卦传', '序卦传', '杂卦传']) {
      assert.ok(wings.some((w) => w.wing === expectedWing), `十翼缺少 ${expectedWing}`);
    }
    for (const w of wings) {
      assert.ok(w.id && w.title && w.chapter && w.text.trim().length > 0, `十翼条目 ${w.id} 不完整`);
    }

    const locations = JSON.parse(readFileSync(new URL('../../src/data/locations-cn.json', import.meta.url), 'utf8')) as {
      provinces: Array<{
        name: string;
        longitude?: number;
        latitude?: number;
        cities: Array<{
          name: string;
          longitude?: number;
          latitude?: number;
          districts: Array<{ name: string; longitude: number; latitude?: number }>;
        }>;
      }>;
    };
    assert.equal(locations.provinces.length, 34);
    let cityCount = 0;
    let districtCount = 0;
    for (const province of locations.provinces) {
      cityCount += province.cities.length;
      for (const city of province.cities) {
        districtCount += city.districts.length;
        for (const district of city.districts) {
          assert.ok(
            typeof district.longitude === 'number' && district.longitude >= 70 && district.longitude <= 140,
            `${province.name} ${city.name} ${district.name} 经度无效`,
          );
          const lat = district.latitude ?? city.latitude ?? province.latitude;
          assert.ok(
            typeof lat === 'number' && lat >= 3 && lat <= 55,
            `${province.name} ${city.name} ${district.name} 纬度无效`,
          );
        }
      }
    }
    assert.equal(cityCount, 392);
    assert.equal(districtCount, 3210);
  });

  test('风水、黄历与七政新增主流流派可在排盘与追问中生效', async () => {
    const cases: Array<[Method, string[]]> = [
      ['bazhai', ['bazhaimingjing', 'yangzhaisanyao']],
      ['xuankong', ['shenshi', 'wuchang']],
      ['residential', ['bazhaimingjing', 'shenshi', 'hecan']],
      ['almanac', ['xiejibianfang', 'tongshu']],
      ['qizheng', ['guolao', 'qintang']],
      ['qizheng-range', ['guolao', 'qintang']],
    ];
    for (const [method, schools] of cases) {
      const baseInput = methodExamples[method as keyof typeof methodExamples];
      const result = await calculate(method, {
        ...baseInput,
        currentTime: '2026-06-15T04:00:00Z',
        prompt: { schools },
      });
      assert.match(result.prompt.text, /【解读口径】/, `${method} 缺少【解读口径】`);
      assert.match(result.prompt.text, /多口径/, `${method} 多流派应包含多口径合参提示`);
      const followed = await reprompt({
        method,
        result: JSON.parse(JSON.stringify(result)),
        question: '换个问题',
        prompt: { schools: [schools[0]], includeClassics: true },
      });
      assert.match(followed.prompt.text, /【解读口径】/);
      assert.match(followed.prompt.text, /【典籍片段】/);
    }
  });
});

describe("sanshi exhaustive", () => {
  test('奇门 1080 局全穷举（阳1-9/阴1-9 × 60时干支，覆盖转盘/飞盘与寄宫）零错位零重复', () => {
    const instruments = new Set([...'戊己庚辛壬癸丁丙乙']);
    const configs = [
      ['zhuanpan', 'star-only', 'kun2'],
      ['zhuanpan', 'star-only', 'yang-gen8-yin-kun2'],
      ['feipan', 'star-only', 'kun2'],
      ['feipan', 'all-fly', 'kun2'],
    ] as const;

    let checked = 0;
    for (const isYangDun of [true, false]) {
      for (let juShu = 1; juShu <= 9; juShu++) {
        for (const hour of SIXTY_CYCLE) {
          const isJiaHour = SIXTY_CYCLE.indexOf(hour) % 10 === 0;
          const dunStem = getDunJiaStem(hour);
          for (const [method, feipanMode, centerPalace] of configs) {
            checked++;
            const { zhiFu, zhiShi, xunShouPalace } = getZhiFuZhiShiByGanZhi(
              hour,
              { isYangDun, juShu },
              centerPalace,
              feipanMode,
            );
            const board = arrangeJiuGongGe(isYangDun, juShu, zhiFu, zhiShi, { hour }, method, centerPalace, feipanMode);
            assert.equal(board.length, 9);

            const diStems = new Set(board.map((p) => p.diPan.stem));
            const anStems = new Set(board.map((p) => p.anGan.stem));
            assert.equal(diStems.size, 9);
            assert.equal(anStems.size, 9);
            for (const stem of diStems) assert.ok(instruments.has(stem));
            for (const stem of anStems) assert.ok(instruments.has(stem));

            const dunDiPalace = board.find((p) => p.diPan.stem === dunStem)!;
            const target = resolveCenterPalaceTarget(isYangDun, centerPalace);
            const expectedFuGong = method === 'zhuanpan' && dunDiPalace.gong === 5 ? target : dunDiPalace.gong;
            const fuPalace = board.find((p) => hasTianPanStar(p, zhiFu))!;
            assert.equal(fuPalace.gong, expectedFuGong);

            const isAllFly = method === 'feipan' && feipanMode === 'all-fly';
            const expectedShiGong = resolveZhiShiLandingPalace(
              isYangDun,
              zhiShi,
              hour,
              xunShouPalace,
              method,
              centerPalace,
              isAllFly,
            );
            const shiPalace = board.find((p) => p.renPan.door === zhiShi)!;
            assert.equal(shiPalace.gong, expectedShiGong);
            assert.equal(board[expectedShiGong - 1]!.anGan.stem, dunStem);

            for (const p of board) {
              if (p.tianPan.star) {
                const starIdx = palaceStars.indexOf(p.tianPan.star);
                assert.equal(p.tianPan.stem, board[starIdx]!.diPan.stem);
              }
              if (p.tianPan.companionStar) {
                const starIdx = palaceStars.indexOf(p.tianPan.companionStar);
                assert.equal(p.tianPan.companionStem, board[starIdx]!.diPan.stem);
              }
            }

            const index = indexQimenPalaces(board);
            const tags = getQimenPatternTags(
              {
                zhiFu,
                zhiShi,
                zhiFuLandingPalace: fuPalace.gong,
                zhiShiLandingPalace: shiPalace.gong,
                jiuGongGe: board,
                activeGanForFind: dunStem,
                activeGanLabel: '时干',
              },
              index,
            );
            if (isJiaHour) {
              assert.ok(tags.includes('星伏吟'), `甲时缺星伏吟: ${hour} ${method} ${feipanMode}`);
              assert.ok(tags.includes('门伏吟'), `甲时缺门伏吟: ${hour} ${method} ${feipanMode}`);
            }
          }
        }
      }
    }
    assert.equal(checked, 4320);

    // 拆补 / 置闰 / 茅山全年 366 日（2024 含闰奇年）定局无异常，且置闰能触发芒种或大雪闰奇
    let zhiRunDays = 0;
    for (let d = 0; d < 366; d++) {
      const dt = new Date(Date.UTC(2024, 0, 1 + d, 4, 0, 0));
      const solar = { year: dt.getUTCFullYear(), month: dt.getUTCMonth() + 1, day: dt.getUTCDate(), hour: 12, minute: 0, second: 0 };
      for (const juMethod of ['chaibu', 'zhirun', 'maoshan'] as const) {
        const ju = getQimenJuShu(solar, juMethod);
        assert.ok(ju.juShu >= 1 && ju.juShu <= 9);
        if (ju.isZhiRun) zhiRunDays++;
      }
    }
    assert.equal(zhiRunDays, 15);
  });

  test('奇门终身局多年度 periodRange 折行消除超长单行，且九宫游年顺逆与马星标记准确', async () => {
    const decadal = await calculate('qimen-lifetime', {
      question: '终身事业财帛走势与2026–2027关键窗口期在哪里？',
      birth: { year: 1983, month: 8, day: 19, hour: 4, minute: 36, second: 0, timezone: 8 },
      gender: 'female',
      currentTime: '2026-11-17T04:00:00Z',
      stagePolicy: { model: 'decadalGanzhi' },
      periodRange: { startDate: '2026-01-01', endDate: '2027-12-31' },
      prompt: { scope: 'full', detailMode: 'compact' },
    });
    for (const line of decadal.prompt.text.split('\n')) {
      assert.ok(line.length <= 380, `出现超长单行 (${line.length}字): ${line.slice(0, 80)}`);
    }
    assert.match(decadal.prompt.text, /\n流年：2026年立春前（乙巳）/u);

    const walkMale = await calculate('qimen-lifetime', {
      question: '九宫游年顺逆测试',
      birth: { year: 1990, month: 5, day: 15, hour: 14, minute: 30, second: 0, timezone: 8 }, // 庚午阳男顺行
      gender: 'male',
      stagePolicy: { model: 'palaceWalk', yearsPerStage: 10 },
    });
    const walkFemale = await calculate('qimen-lifetime', {
      question: '九宫游年顺逆测试',
      birth: { year: 1990, month: 5, day: 15, hour: 14, minute: 30, second: 0, timezone: 8 }, // 庚午阳女逆行
      gender: 'female',
      stagePolicy: { model: 'palaceWalk', yearsPerStage: 10 },
    });
    // 午年支起离9：阳男顺行 9->2->7；阳女逆行 9->4->3
    assert.deepEqual(walkMale.data.stages.slice(0, 3).map((s: any) => s.dominantPalaces[0].palace), [9, 2, 7]);
    assert.deepEqual(walkFemale.data.stages.slice(0, 3).map((s: any) => s.dominantPalaces[0].palace), [9, 4, 3]);
  });

  test('大六壬 720 课全穷举（60日干支 × 12将时 × 昼夜贵人 × 两口诀 × 涉害口径）全九宗门闭环零异常', () => {
    let count = 0;
    const rulesSeen = new Set<string>();

    for (const dayGanzhi of SIXTY_CYCLE) {
      const dayStem = dayGanzhi[0]!;
      const dayBranch = dayGanzhi[1]!;
      const dayStemResidence = getDayStemResidence(dayStem);
      const xunKong = getVoidBranches(dayGanzhi);

      for (const monthLeader of EARTHLY_BRANCHES) {
        for (const divinationBranch of EARTHLY_BRANCHES) {
          if (monthLeader !== '子' && divinationBranch !== '子') continue;
          for (const dayNight of ['昼占', '夜占'] as const) {
            for (const guiRenTable of ['jia-wu-geng-chou-wei', 'jia-yang-wu-geng-niu'] as const) {
              for (const shehaiMode of ['shendu', 'meng-zhong-ji'] as const) {
                count++;
                const noblemanBranch = getNoblemanBranch(dayStem, dayNight, guiRenTable);
                const rawPlate = buildHeavenlyPlate({ monthLeader, divinationBranch, noblemanBranch, dayNight });
                const plate = placeLiurenXunStems(rawPlate, dayGanzhi);

                assert.equal(new Set(plate.map((p) => p.branch)).size, 12);
                assert.equal(new Set(plate.map((p) => p.under)).size, 12);
                assert.equal(new Set(plate.map((p) => p.god)).size, 12);
                const voids = plate.filter((p) => p.isVoid).map((p) => p.branch);
                assert.equal(voids.length, 2);
                for (const v of xunKong) assert.ok(voids.includes(v));

                assert.equal(plate.find((p) => p.under === divinationBranch)!.branch, monthLeader);
                const nobleItem = plate.find((p) => p.branch === noblemanBranch)!;
                assert.equal(nobleItem.god, '贵人');
                assert.equal(
                  isLiurenNoblemanReversed(nobleItem.under),
                  ['巳', '午', '未', '申', '酉', '戌'].includes(nobleItem.under),
                );

                const res = resolveLiurenLessonChart(
                  { dayStem, dayBranch, dayStemResidence, hourBranch: divinationBranch, heavenlyPlate: plate, shehaiMode: shehaiMode as any },
                  xunKong,
                );
                assert.equal(res.fourLessons.length, 4);
                assert.equal(res.transmissionBranches.length, 3);
                for (const br of res.transmissionBranches) assert.ok(EARTHLY_BRANCHES.includes(br as any));
                rulesSeen.add(res.initialResult.rule);
              }
            }
          }
        }
      }
    }
    assert.equal(count, 11040);
    for (const required of ['元首法', '重审法', '比用法', '涉害法', '遥克法', '昴星法', '别责法', '八专法', '伏吟法', '返吟法']) {
      assert.ok(rulesSeen.has(required), `未覆盖宗门: ${required}`);
    }
  });

  test('太乙神数 144 局与四计积数、十六神避五宫及金口诀 720 课四大空亡全校勘', () => {
    const gods = calculateTaiyiSixteenGodPositions();
    assert.equal(gods.length, 16);
    assert.equal(gods.some((g) => g.palace === 5), false);

    for (const dun of ['阳遁', '阴遁'] as const) {
      for (let b = 1; b <= 72; b++) {
        const calc = calculateTaiyiBureau(b, dun);
        const tbl = readTaiyiBureauTable(b, dun);
        assert.equal(calc.taiyiPosition, tbl.taiyiPosition);
        assert.equal(calc.taiyiPalace, tbl.taiyiPalace);
        assert.notEqual(calc.taiyiPalace, 5);
        assert.equal(calc.wenChangPosition, tbl.wenChangPosition);
        assert.equal(calc.shiJiPosition, tbl.shiJiPosition);
        assert.equal(calc.jiShenPosition, tbl.jiShenPosition);
        assert.equal(calc.lordCount, tbl.lordCount);
        assert.equal(calc.guestCount, tbl.guestCount);
        assert.equal(calc.setCount, tbl.setCount);
      }
    }

    for (let h = 0; h < 60; h++) {
      const dt = new Date(Date.UTC(2026, 4, 15, h * 2, 0, 0));
      const chart = buildTaiyiChart({ scope: 'hour', date: dt }).chart;
      assert.equal(positiveOneBased(chart.accumulatedValue, 60), getSixtyCycleIndex(chart.ganZhi) + 1);
    }

    // 金口诀 10 日干 × 2 昼夜 × 2 贵人表 × 12 地分 = 480 + 720 完整起课
    for (const dayStem of HEAVENLY_STEMS) {
      for (const dayNight of ['昼占', '夜占'] as const) {
        for (const table of ['jia-wu-geng-chou-wei', 'jia-yang-wu-geng-niu'] as const) {
          const noble = getJinkouNoblemanBranch(dayStem, dayNight, table);
          const godsSeen = new Set<string>();
          for (const diFen of EARTHLY_BRANCHES) {
            const gs = getGuiShenOnDiFen(noble, diFen);
            godsSeen.add(gs.god);
            assert.equal(gs.direction, ['亥', '子', '丑', '寅', '卯', '辰'].includes(noble) ? '顺布' : '逆布');
            assert.ok(HEAVENLY_STEMS.includes(getYuanStemOnBranch(dayStem, diFen) as any));
          }
          assert.equal(godsSeen.size, 12);
        }
      }
    }

    const expectedFourGreatVoid: Record<string, '水' | '金' | null> = {
      甲子: '水', 甲午: '水', 甲申: '金', 甲寅: '金', 甲辰: null, 甲戌: null,
    };
    let fullJkj = 0;
    for (let h = 0; h < 60; h++) {
      const dt = new Date(Date.UTC(2026, 4, 15, h * 2, 0, 0));
      for (const branch of EARTHLY_BRANCHES) {
        fullJkj++;
        const chart = generateJinkoujue({ method: 'branch', branch, customDate: dt });
        const fgv = analyzeFourGreatVoid(chart);
        assert.equal(fgv.voidElement, expectedFourGreatVoid[fgv.xunHead]);
        assert.ok(['纯阳', '三阳一阴', '二阴二阳', '三阴一阳', '纯阴'].includes(chart.yinYangUse.pattern));
      }
    }
    assert.equal(fullJkj, 720);
  });

  test('六爻 64×10=640 组合（八宫世应纳甲六亲六神伏神）与梅花 8×8×6=384 组合零误差', () => {
    const INNER: Record<string, string[]> = {
      乾: ['子', '寅', '辰'], 震: ['子', '寅', '辰'], 坎: ['寅', '辰', '午'], 艮: ['辰', '午', '申'],
      坤: ['未', '巳', '卯'], 巽: ['丑', '亥', '酉'], 离: ['卯', '丑', '亥'], 兑: ['巳', '卯', '丑'],
    };
    const OUTER: Record<string, string[]> = {
      乾: ['午', '申', '戌'], 震: ['午', '申', '戌'], 坎: ['申', '戌', '子'], 艮: ['戌', '子', '寅'],
      坤: ['丑', '亥', '酉'], 巽: ['未', '巳', '卯'], 离: ['酉', '未', '巳'], 兑: ['亥', '酉', '未'],
    };
    const byName = new Map(hexagramsData.map((h) => [h.name, h]));
    const byBin = new Map(hexagramsData.map((h) => [h.binarySymbol, h]));
    const linePosToStrIdx = [3, 4, 5, 0, 1, 2];
    const flip = (bin: string, lineIdx: number) => {
      const pos = linePosToStrIdx[lineIdx]!;
      return bin.slice(0, pos) + (bin[pos] === '1' ? '0' : '1') + bin.slice(pos + 1);
    };
    for (const h of hexagramsData) {
      const expected = [...INNER[h.lower]!, ...OUTER[h.upper]!];
      assert.deepEqual((liuyaoTables.hexagramNaJia as Record<string, string[]>)[h.name], expected);
    }
    for (const [, list] of Object.entries(palaceHexagrams)) {
      let b = byName.get(list[0]!)!.binarySymbol;
      const seq = [list[0]!];
      for (const lineIdx of [0, 1, 2, 3, 4]) {
        b = flip(b, lineIdx);
        seq.push(byBin.get(b)!.name);
      }
      b = flip(b, 3);
      seq.push(byBin.get(b)!.name);
      b = flip(flip(flip(b, 0), 1), 2);
      seq.push(byBin.get(b)!.name);
      assert.deepEqual(seq, list);
    }

    const expectedShi: Record<string, number> = { 首卦: 6, 一世: 1, 二世: 2, 三世: 3, 四世: 4, 五世: 5, 游魂: 4, 归魂: 3 };
    const expectedAnimals: Record<string, string> = {
      甲: '青龙', 乙: '青龙', 丙: '朱雀', 丁: '朱雀', 戊: '勾陈', 己: '螣蛇', 庚: '白虎', 辛: '白虎', 壬: '玄武', 癸: '玄武',
    };
    const dayDates = Array.from({ length: 10 }, (_, i) => new Date(Date.UTC(2026, 4, 15 + i, 4, 0, 0)));
    const seenStems = new Set<string>();
    let lyCount = 0;

    for (let bits = 0; bits < 64; bits++) {
      const yaos = Array.from({ length: 6 }, (_, i) => ((bits >> i) & 1 ? 7 : 8));
      for (const dt of dayDates) {
        lyCount++;
        const chart = generateLiuyaoChart(dt, { yaos, generation: { method: 'manual', yaos } });
        seenStems.add(chart.ganzhi.day[0]!);
        const shi = chart.worldAndResponse.indexOf('世') + 1;
        const ying = chart.worldAndResponse.indexOf('应') + 1;
        assert.equal(shi, expectedShi[chart.palaceStage]);
        assert.equal(ying, shi > 3 ? shi - 3 : shi + 3);
        assert.equal(chart.sixGods[0], expectedAnimals[chart.ganzhi.day[0]!]);

        const present = new Set(chart.sixRelatives);
        const hidden = new Set(chart.hiddenSpirits.map((h) => h.sixRelative));
        for (const rel of ['父母', '子孙', '官鬼', '妻财', '兄弟']) {
          assert.equal(present.has(rel) !== hidden.has(rel), true, `${chart.originalName} 六亲 ${rel} 显伏冲突`);
        }
      }
    }
    assert.equal(lyCount, 640);
    assert.equal(seenStems.size, 10);

    let mhCount = 0;
    const mhDate = new Date('2026-05-15T04:00:00Z');
    for (let u = 1; u <= 8; u++) {
      for (let l = 1; l <= 8; l++) {
        for (let m = 1; m <= 6; m++) {
          mhCount++;
          const chart = generateMeihuaChart(mhDate, { method: 'random' }, {
            upperTrigramIndex: u,
            lowerTrigramIndex: l,
            movingYaoIndex: m,
          });
          assert.ok(chart.originalName && chart.interName && chart.changedName && chart.analysis.tiYongRelation);
        }
      }
    }
    assert.equal(mhCount, 384);
  });
});
