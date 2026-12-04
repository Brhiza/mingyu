import assert from 'node:assert/strict';
import test from 'node:test';
import { calculate } from '../../src/core';
import { getNoblemanBranch } from '../../src/systems/liuren/plate';
import { getJinkouNoblemanBranch } from '../../src/systems/jinkoujue/utils';
import { buildShenShaFacts } from '../../src/systems/liuren/shensha';
import { getLiurenGuaTiFacts } from '../../src/systems/liuren/transmission';
import { selectLiurenClassics } from '../../src/systems/classics/liuren';
import { selectQimenClassics } from '../../src/systems/classics/qimen';
import { formatClassicExcerpts } from '../../src/systems/classics/types';
import { arrangeJiuGongGe, checkSpecialHourConditions } from '../../src/systems/qimen/layout';
import { buildSeasonality } from '../../src/systems/qimen/seasonality';
import { analyzeQimenPatternRelations } from '../../src/systems/qimen/patterns';
import { generateTaiyi } from '../../src/systems/taiyi/chart';
import {
  classifyLiuyaoVoidStatus,
  evaluateLiuyaoMonthBreakStatus,
  generateLiuyaoChart,
  getLiuyaoFanFuRelations,
  isLiuyaoHiddenMove,
} from '../../src/systems/liuyao/chart';
import { getLiuyaoInHexagramSanhe, getLiuyaoSanheWithTriggerFromEntries } from '../../src/systems/liuyao/sanhe';
import { resolveNumberMethod } from '../../src/systems/meihua/methods';
import { selectMeihuaClassics } from '../../src/systems/classics/meihua';
import { explainYilinTone, normalizeYilinHexagramName, selectYilinClassic } from '../../src/systems/classics/yilin';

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

  // 8. 梅花经典 URL 不再中英文重复输出两次，且保留《体用论》/《体用生克篇之一》版本说明
  const mhClassics = selectMeihuaClassics({ supportPartyCount: 2, drainPartyCount: 0 });
  assert.equal(mhClassics[0]?.chapter, '卷二·体用论');
  assert.match(mhClassics[0]?.variantNote ?? '', /体用生克篇之一/);
  const mhFormatted = formatClassicExcerpts(mhClassics);
  const urlOccurrences = mhFormatted.match(/https:\/\/zh\.wikisource\.org/g) ?? [];
  assert.equal(urlOccurrences.length, 1);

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
