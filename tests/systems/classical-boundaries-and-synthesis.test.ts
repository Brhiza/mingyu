import assert from 'node:assert/strict';
import test from 'node:test';
import { buildPillarFacts } from '../../src/systems/bazi/pillars';
import { buildDayMasterStrength } from '../../src/systems/bazi/strength';
import { buildBaziSynastryBalance } from '../../src/systems/bazi-synastry';
import { selectBazhaiClassics, selectXuankongClassics } from '../../src/systems/classics/fengshui';
import { generateLiurenChart } from '../../src/systems/liuren/chart';
import { evaluateTaiyiConditions } from '../../src/systems/taiyi/conditions';
import {
  buildZiweiAstrolabe,
  buildZiweiHoroscope,
  resolveZiweiEffectiveCalendar,
  STEM_MUTAGENS_BY_SCHOOL,
} from '../../src/systems/ziwei/index';
import { buildZiweiSynastryFlyingBalance } from '../../src/systems/ziwei-synastry';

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
