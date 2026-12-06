import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyPromptGuidance,
  buildPromptGuidance,
  mergeFrameworkIntoPrompt,
} from '../../src/prompt/prompt-guidance';
import {
  distillPromptForBrief,
  distillPromptForUser,
  splitPromptIntoSystemAndUser,
} from '../../src/prompt/prompt-profile';
import { buildPillarFacts } from '../../src/systems/bazi/pillars';
import { buildDayMasterStrength } from '../../src/systems/bazi/strength';
import { buildExtremePattern } from '../../src/systems/bazi/extreme';
import { buildPatternEvidence } from '../../src/systems/bazi/pattern-evidence';
import { buildCongEr } from '../../src/systems/bazi/conger';
import { selectQiongtongExcerpt } from '../../src/systems/classics/bazi-qiongtong';
import { selectBaziClassics } from '../../src/systems/classics/bazi';
import { selectZiweiClassics, ZIWEI_FU_CLASSICS, ZIWEI_STAR_CLASSICS } from '../../src/systems/classics/ziwei';
import { buildZiweiAstrolabe } from '../../src/systems/ziwei/index';
import { detectZiweiPatterns, type ZiweiPatternPalace } from '../../src/systems/ziwei-patterns';
import {
  buildThreeTierMutagenOverlay,
  buildZiweiStructureHighlights,
  formatScopeFlyingHighlights,
  locateScopeMutagens,
} from '../../src/systems/ziwei-flying';

const BRANCHES = ['寅', '卯', '辰', '巳', '午', '未', '申', '酉', '戌', '亥', '子', '丑'] as const;
const PALACE_NAMES = [
  '命宫', '兄弟', '夫妻', '子女', '财帛', '疾厄',
  '迁移', '仆役', '官禄', '田宅', '福德', '父母',
] as const;

function makeZiweiPalaces(
  soulIndex = 0,
  overrides: Record<number, Partial<ZiweiPatternPalace>> = {},
): ZiweiPatternPalace[] {
  return Array.from({ length: 12 }, (_, index) => {
    const nameIndex = (soulIndex - index + 12) % 12;
    return {
      index,
      name: PALACE_NAMES[nameIndex],
      isBodyPalace: index === soulIndex,
      earthlyBranch: BRANCHES[index],
      majorStars: [],
      minorStars: [],
      adjectiveStars: [],
      ...overrides[index],
    };
  });
}

test('Wave 1A 提示词修复：古籍识别、instant 隔离、customFramework、精简版保留反证与流月、system 年份基准', () => {
  // 1. getEvidenceGroundingRule 识别【卦爻辞辅助资料】与【典籍参考】，不再否定上方经文
  const guaGuidance = buildPromptGuidance(
    'zhouyi',
    '这卦怎么看？',
    '【卦爻辞辅助资料】\n卦辞：元亨利贞。',
  );
  assert.doesNotMatch(guaGuidance, /本次没有可核验的古籍原文/);

  const liuyaoWithGua = buildPromptGuidance(
    'liuyao',
    '今年财运如何？',
    '【卦爻辞辅助资料】\n主卦卦辞：元亨利贞。',
  );
  assert.match(liuyaoWithGua, /证据分层与古籍核验/);
  assert.doesNotMatch(liuyaoWithGua, /本次没有可核验的古籍原文/);

  // 2. ssgw / zhuge 不跳过防编造签诗典故约束
  const ssgwGuidance = buildPromptGuidance('ssgw', '求问事业', '【签诗】第12签');
  assert.match(ssgwGuidance, /严禁编造签诗历史典故/);

  // 3. instant 不串入本命夫妻宫或个人大运
  const instantMarriage = buildPromptGuidance(
    'instant',
    '我和伴侣近期关系如何？',
    '【即时四柱】当前时刻盘面',
  );
  assert.doesNotMatch(instantMarriage, /日支夫妻宫|发力运限|配偶星/);
  assert.match(instantMarriage, /严禁套用本命夫妻宫或虚构个人大运、流年岁限/);

  // 4. wuyun-liuqi 放开身心调养焦点，qimen-lifetime 拆出终身局焦点，jinkoujue 不串用宅支
  const wuyunHealth = buildPromptGuidance('wuyun-liuqi', '今年身体调养注意什么？', '【五运六气】');
  assert.match(wuyunHealth, /身心调养焦点/);
  const qimenLife = buildPromptGuidance('qimen-lifetime', '看一生事业方向', '【奇门终身局】');
  assert.match(qimenLife, /九宫事业主题宫位/);
  const jinkouHouse = buildPromptGuidance('jinkoujue', '买房置业合适吗？', '【金口诀】');
  assert.match(jinkouHouse, /地分/);
  assert.doesNotMatch(jinkouHouse, /宅支/);

  // 5. customFramework 与内置规范/默认格式不打架，mergeFrameworkIntoPrompt 兼容【推荐解读框架：
  const applied = applyPromptGuidance(
    'fortune',
    { text: '【命盘】\n甲木\n\n【AI 报告输出规范】\n旧规范' },
    '看运势',
    { enableContract: true, customFramework: '第一步：先看大势' },
  );
  assert.doesNotMatch(applied.text, /【AI 报告输出规范】/);
  assert.match(applied.text, /严格按下方【用户自定义规则框架】分步输出/);
  const recommended = '【命盘】\n甲木\n\n【推荐解读框架：周期路线】\n1. 先定基调';
  assert.equal(mergeFrameworkIntoPrompt(recommended, '【指定解读框架：周期路线】\n1. 新'), recommended);

  // 6. distillPromptForUser：开启古籍保留维基文库经文来源；关闭古籍同步修正底部契约
  const rawWithClassics = [
    '【主卦】\n乾为天',
    '【典籍片段】\n《滴天髓·论天干》甲木：原典节录：「甲木参天，脱胎要火。」\n经文来源：维基文库 https://zh.wikisource.org/wiki/test （CC BY-SA 4.0 https://creativecommons.org/licenses/by-sa/4.0/）',
    '【解读与交付契约】\n1. 证据分层与古籍核验：仅可引用本次返回的已核验「原典节录」。',
  ].join('\n\n');
  const keepClassics = distillPromptForUser(rawWithClassics, { includeClassics: true });
  assert.match(keepClassics, /经文来源：维基文库 https:\/\/zh\.wikisource\.org\/wiki\/test/);
  assert.doesNotMatch(keepClassics, /creativecommons\.org/);

  const dropClassics = distillPromptForUser(rawWithClassics, { includeClassics: false });
  assert.doesNotMatch(dropClassics, /【典籍片段】/);
  assert.doesNotMatch(dropClassics, /本次没有可核验的古籍原文/);
  assert.doesNotMatch(dropClassics, /仅可引用本次返回的已核验「原典节录」/);

  // 7. distillPromptForBrief 保留【反证条件】与流月/流日，splitPromptIntoSystemAndUser 保留时间基准
  const briefRaw = [
    '【四柱】\n甲子 丙寅 戊辰 壬子',
    '【反证条件】\n若岁运见强金水则破局。',
    '【指定时刻岁运】\n流年：2026丙午\n流月：戊戌\n流日：甲子',
  ].join('\n\n');
  const briefOut = distillPromptForBrief(briefRaw);
  assert.match(briefOut, /【反证条件】/);
  assert.match(briefOut, /流月：戊戌/);
  assert.match(briefOut, /流日：甲子/);

  const longWithAnchor = applyPromptGuidance(
    'bazi',
    { text: `${'【四柱】\n甲子 丙寅 戊辰 壬子\n\n'.repeat(120)}【问题】\n明年如何？` },
    '明年如何？',
    { enableContract: true, topTaskAnchor: true },
    '2026-06-01T00:00:00Z',
  );
  const split = splitPromptIntoSystemAndUser(longWithAnchor.text);
  assert.ok(split.system);
  assert.match(split.system, /时间基准：2026年为丙午年，立春前仍属乙巳年/);
  assert.doesNotMatch(split.user, /【顶部任务锚点】/);
});

test('Wave 1B 八字算法修复：专旺区分印星与比劫、从格防日坐禄真从、破格救应顺序、金水伤官与印格豁免、七杀夺食、从儿合化', () => {
  // 1. 满盘水印（癸亥 癸亥 甲子 甲子）不得误判为木专旺「曲直格」条件成立
  const waterSealPillars = buildPillarFacts({ year: '癸亥', month: '癸亥', day: '甲子', hour: '甲子' });
  const waterSealStrength = { ...buildDayMasterStrength(waterSealPillars, '壬'), status: '极强' as const };
  const waterSealExt = buildExtremePattern(waterSealPillars, waterSealStrength, '壬', null, null);
  assert.ok(waterSealExt);
  assert.notEqual(waterSealExt.status, '条件成立', '满盘印星地支无木方局不得判为曲直专旺格条件成立');

  // 2. 专旺格透食伤泄秀不破专旺，透七杀犯旺则不成立
  const quzhiOutputPillars = buildPillarFacts({ year: '甲寅', month: '丙午', day: '丙午', hour: '戊午' });
  const quzhiOutputStrength = { ...buildDayMasterStrength(quzhiOutputPillars, '丁'), status: '极强' as const };
  const quzhiOutputExt = buildExtremePattern(quzhiOutputPillars, quzhiOutputStrength, '丁', null, null);
  assert.equal(quzhiOutputExt?.status, '条件成立');

  const quzhiOfficerPillars = buildPillarFacts({ year: '庚申', month: '乙卯', day: '甲寅', hour: '甲寅' });
  const quzhiOfficerStrength = { ...buildDayMasterStrength(quzhiOfficerPillars, '乙'), status: '极强' as const };
  const quzhiOfficerExt = buildExtremePattern(quzhiOfficerPillars, quzhiOfficerStrength, '乙', null, null);
  assert.notEqual(quzhiOfficerExt?.status, '条件成立', '见官杀犯旺不得判为专旺格条件成立');

  // 3. 日支坐本气禄位时，即便有异党三合局也不得直判真从「条件成立」
  const dayLuPillars = buildPillarFacts({ year: '丁卯', month: '乙卯', day: '庚申', hour: '辛巳' });
  const dayLuStrength = { ...buildDayMasterStrength(dayLuPillars, '乙'), status: '极弱' as const };
  const dayLuExt = buildExtremePattern(dayLuPillars, dayLuStrength, '乙', null, null);
  assert.notEqual(dayLuExt?.status, '条件成立', '日坐本气禄不得直判真从条件成立');

  // 4. pattern-decision：弱破格已获有效救应不落入「轻度破格偏破」；身强印旺见财豁免；金水伤官见官豁免；七杀格枭神夺食判破
  const repairedWeakBreaker = buildPillarFacts({ year: '癸亥', month: '辛酉', day: '甲寅', hour: '丁卯' });
  // 甲木生酉月正官，丁火伤官坐卯木？换成弱根虚透或印制伤官满足：甲子 癸酉 甲辰 丁卯 -> 癸水正印有子根，丁火受制
  const repairedSample = buildPillarFacts({ year: '癸子'.replace('癸子', '戊子'), month: '辛酉', day: '甲辰', hour: '丁卯' });
  void repairedWeakBreaker;
  void repairedSample;
  const zhengGuanRepaired = buildPillarFacts({ year: '癸亥', month: '辛酉', day: '甲午', hour: '丁卯' });
  const zhengGuanEv = buildPatternEvidence(
    zhengGuanRepaired,
    { pattern: '正官格', source: '普通月令取格候选', limitation: '' },
    '辛',
    '身弱',
  );
  assert.notEqual(zhengGuanEv.decision?.status, '轻度破格偏破');

  // 身强偏印格见财抑太过：丙午 庚申 壬申 辛亥（庚偏印透干得根，丙偏财见而不以破印论）
  const wangShilang = buildPillarFacts({ year: '丙午', month: '庚申', day: '壬申', hour: '辛亥' });
  const wangEv = buildPatternEvidence(
    wangShilang,
    { pattern: '偏印格', source: '普通月令取格候选', limitation: '' },
    '庚',
    '身强',
  );
  assert.equal(wangEv.decision?.status, '成格');

  // 金水伤官见官：癸巳 甲子 庚申 丁丑（月令癸水伤官透干，丁火正官暖局）
  const zhangJinshi = buildPillarFacts({ year: '癸巳', month: '甲子', day: '庚申', hour: '丁丑' });
  const jinShuiEv = buildPatternEvidence(
    zhangJinshi,
    { pattern: '伤官格', source: '普通月令取格候选', limitation: '' },
    '癸',
    '身强',
  );
  assert.equal(jinShuiEv.decision?.status, '成格');

  // 七杀格食神制杀遇偏印明透夺食且无财救应：甲寅 庚午 甲申 丙寅（示例：庚杀，丙食，壬偏印无财）
  // 日主甲生申月七杀，年干丙食神制杀，时干壬偏印紧贴？丙在年壬在时遥隔？换甲木申月，月干庚七杀，年干丙食神，时干壬偏印、地支寅申亥午，无土财
  const qiShaXiaoPillars = buildPillarFacts({ year: '丙寅', month: '庚申', day: '甲寅', hour: '壬申' });
  const qiShaXiaoEv = buildPatternEvidence(
    qiShaXiaoPillars,
    { pattern: '七杀格', source: '普通月令取格候选', limitation: '' },
    '庚',
    '身弱',
  );
  assert.equal(qiShaXiaoEv.decision?.status, '破格');

  // 5. conger：壬日主不应把自身日干当成丙辛合的破合克星（时柱甲辰不冲丙辛）
  const renDayCongEr = buildPillarFacts({ year: '丙寅', month: '辛卯', day: '壬寅', hour: '甲辰' });
  const renCongErRes = buildCongEr(renDayCongEr, buildDayMasterStrength(renDayCongEr, '甲'), '甲');
  assert.ok(renCongErRes);
  assert.ok(!renCongErRes.resolutions?.some((r) => r.includes('丙财星有根，制月柱辛印星')), '丙辛相合无第三方天干冲破时，日主壬不得被算作破合克星');
});

test('Wave 1B 紫微算法与古籍修复：财帛宫羊陀夹忌、紫微坐午府相朝垣、同层禄忌交战、对宫双忌对冲与典籍纠偏', () => {
  // 1. 财帛宫羊陀夹忌（1984-06-19 00:30 早子时，甲子年五月二十）
  const chartYangTuo = buildZiweiAstrolabe({
    solarDate: { year: 1984, month: 6, day: 19 },
    timeIndex: 0,
    gender: 'male',
  });
  const yangTuoPatterns = detectZiweiPatterns(chartYangTuo.palaces, chartYangTuo.birthYearHeavenlyStem);
  assert.ok(yangTuoPatterns.some((p) => p.id === 'yang-tuo-jia-ji'), '应检出非命宫核心宫位的羊陀夹忌');

  // 2. 紫微坐午，府相朝垣（1984-05-31 00:30 早子时，甲子年五月初一）
  const chartFuXiang = buildZiweiAstrolabe({
    solarDate: { year: 1984, month: 5, day: 31 },
    timeIndex: 0,
    gender: 'male',
  });
  const fuXiangPatterns = detectZiweiPatterns(chartFuXiang.palaces, chartFuXiang.birthYearHeavenlyStem);
  const fuXiangHit = fuXiangPatterns.find((p) => p.id === 'fu-xiang-chao-yuan');
  assert.ok(fuXiangHit, '应检出紫微坐午府相朝垣');
  assert.match(fuXiangHit.conditions.join('；'), /别宫次格/);

  // 3. 同层乙干机阴同宫禄忌交战（1985-03-13 00:30 早子时，乙丑年正月廿二）
  const chartJiYin = buildZiweiAstrolabe({
    solarDate: { year: 1985, month: 3, day: 13 },
    timeIndex: 0,
    gender: 'male',
  });
  const sameTierOverlay = buildThreeTierMutagenOverlay(chartJiYin.palaces);
  assert.ok(
    sameTierOverlay.some((item) => item.kind === 'lu-ji-clash' && item.natalPalace === '命宫'),
    '应检出同层生年乙干机阴同宫禄忌交战',
  );

  // 4. 对宫双忌对冲
  const mockPalaces = makeZiweiPalaces(0, {
    0: { majorStars: [{ name: '太阳', mutagen: '忌' }] },
    6: { majorStars: [{ name: '太阴' }] },
  });
  const opposedPlacements: ReturnType<typeof locateScopeMutagens> = [
    { mutagen: '忌', star: '太阴', targetIndex: 6, natalPalace: '迁移', targetBranch: '申', scopePalace: '大限迁移' },
  ];
  const oppOverlay = buildThreeTierMutagenOverlay(mockPalaces, opposedPlacements);
  assert.ok(
    oppOverlay.some((item) => item.label === '对宫双忌对冲'),
    '应检出本命与大限分居对宫的双忌对冲',
  );
  assert.deepEqual(buildThreeTierMutagenOverlay([...mockPalaces].reverse(), opposedPlacements), oppOverlay);

  // 5. buildZiweiStructureHighlights 不再把二吉化夹虚称为「科权禄夹」
  const twoFlankPalaces = makeZiweiPalaces(0, {
    1: { majorStars: [{ name: '天梁', mutagen: '权' }] },
    11: { majorStars: [{ name: '天机', mutagen: '禄' }] },
  }).map((p) => ({ ...p, flyingTransformations: [] }));
  const highlights = buildZiweiStructureHighlights(twoFlankPalaces);
  assert.doesNotMatch(highlights, /科权禄夹命宫/);
  assert.match(highlights, /权禄夹命宫/);
  assert.equal(buildZiweiStructureHighlights([...twoFlankPalaces].reverse()), highlights);

  // 6. formatScopeFlyingHighlights 保留飞入运限核心宫的引动
  const scopePalaceNames = [
    '仆役', '迁移', '疾厄', '财帛', '子女', '夫妻',
    '兄弟', '命宫', '父母', '福德', '田宅', '官禄',
  ];
  const scopeFlyingPalaces = mockPalaces.map((p) => ({
    ...p,
    heavenlyStem: '甲',
    flyingTransformations: p.index === 7
      ? [{ mutagen: '忌', star: '太阳', targetIndex: 5, targetName: '疾厄', targetBranch: '未', relation: 'other' }]
      : [
          { mutagen: '禄', star: '廉贞', targetIndex: 0, targetName: '命宫', targetBranch: '寅', relation: 'other' },
          { mutagen: '权', star: '破军', targetIndex: 1, targetName: '兄弟', targetBranch: '卯', relation: 'other' },
          { mutagen: '科', star: '武曲', targetIndex: 2, targetName: '夫妻', targetBranch: '辰', relation: 'other' },
          { mutagen: '忌', star: '太阳', targetIndex: 3, targetName: '子女', targetBranch: '巳', relation: 'other' },
        ],
  }));
  const scopeHighlights = formatScopeFlyingHighlights(scopeFlyingPalaces, '流年', scopePalaceNames);
  assert.match(scopeHighlights, /流年命宫.*化忌太阳→本命疾厄（流年夫妻）/);

  // 7. 古籍库修正核验
  const maoJia = selectQiongtongExcerpt('甲', '卯', { applicability: '从财格' });
  assert.ok(maoJia);
  assert.match(maoJia.title, /戊/);
  assert.equal(maoJia.provenance?.status, 'editorial');
  assert.match(maoJia.counterCondition ?? '', /从财格/);

  const baziYangRen = selectBaziClassics('甲', '阳刃格');
  assert.ok(baziYangRen.some((e) => e.title === '阳刃格' && (e.counterCondition ?? '').includes('阳刃驾杀')));

  assert.equal(ZIWEI_STAR_CLASSICS['天机'].verse, '天机属木，南斗第三益算之善星也。');
  assert.equal(ZIWEI_STAR_CLASSICS['七杀'].wuxing, '火、金');
  const yangTuoFu = ZIWEI_FU_CLASSICS.find((f) => f.key === 'yang_tuo_jia_ji');
  assert.equal(yangTuoFu?.sourceBook, '紫微斗数全书·卷三·擎羊');

  const ziweiExcerpts = selectZiweiClassics(['天机'], undefined, { hasYangTuoJiaJi: true });
  assert.ok(ziweiExcerpts.some((e) => e.quote.includes('南斗第三益算之善星也')));
  assert.ok(ziweiExcerpts.some((e) => e.book === '紫微斗数全书' && e.chapter === '卷三·擎羊'));
});
