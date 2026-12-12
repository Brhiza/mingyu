import assert from 'node:assert/strict';
import test from 'node:test';
import { calculate, reprompt } from '../../src/core';
import { parsePromptDocument } from '../../src/prompt/prompt-document';
import { webExamples } from '../../src/web/web-examples';
import { computeWorkbenchSnapshot } from '../../src/app/components/fengshui/fengshui-engine';
import { createDefaultHouseProfile } from '../../src/app/components/fengshui/fengshui-store';
import { buildPillarFacts } from '../../src/systems/bazi/pillars';
import { buildNatalFacts } from '../../src/systems/bazi/natal-facts';
import { buildDayMasterStrength } from '../../src/systems/bazi/strength';
import { buildOrdinaryPattern, summarizePattern } from '../../src/systems/bazi/pattern';
import { buildTransformation } from '../../src/systems/bazi/transformation';
import { buildQuzhi } from '../../src/systems/bazi/quzhi';
import { buildCongEr } from '../../src/systems/bazi/conger';
import { buildExtremePattern } from '../../src/systems/bazi/extreme';
import { buildUsefulBaseline } from '../../src/systems/bazi/useful-baseline';
import { buildClimateCandidates, ensureClimateRulesLoaded } from '../../src/systems/bazi/climate';
import { resolveClimate } from '../../src/systems/bazi/climate-decision';
import { buildPatternEvidence } from '../../src/systems/bazi/pattern-evidence';
import { determineUsefulGod } from '../../src/systems/bazi/useful-god';
import { buildSchoolConsensusSummary, evaluateBaziSchoolAlgorithms } from '../../src/systems/bazi/school-algorithms';
import {
  evaluateLiurenSchoolAlgorithms,
  evaluateLiuyaoSchoolAlgorithms,
  evaluateMeihuaSchoolAlgorithms,
  evaluateQimenSchoolAlgorithms,
  evaluateZiweiSchoolAlgorithms,
  formatSchoolAlgorithmSection,
  evaluateAstrolabeSchoolAlgorithms,
  evaluateBazhaiSchoolAlgorithms,
  evaluateJinkoujueSchoolAlgorithms,
  evaluateLenormandSchoolAlgorithms,
  evaluateQizhengSchoolAlgorithms,
  evaluateRunesSchoolAlgorithms,
  evaluateTaiyiSchoolAlgorithms,
  evaluateTarotSchoolAlgorithms,
  evaluateVedicSchoolAlgorithms,
  evaluateWuyunSchoolAlgorithms,
  evaluateXiaoliurenSchoolAlgorithms,
  evaluateXuankongSchoolAlgorithms,
} from '../../src/systems/school-algorithms';
import { generateQimen } from '../../src/systems/qimen/chart';
import { generateTaiyi } from '../../src/systems/taiyi/chart';
import { calculateWuyunLiuqi } from '../../src/systems/wuyun/index';
import { RUNE_MAP } from '../../src/systems/runes-meta';
import tarotData from '../../src/systems/tarot-data.json';
import lenormandData from '../../src/systems/lenormand-data.json';
import { evaluateBaziZiweiTiming } from '../../src/systems/bazi-ziwei-corroboration';
import { getElementLifeStage, classifySanheRelation, isHalfSanhe } from '../../src/systems/ganzhi-foundation';
import { scoreDayMonthBranchRelation } from '../../src/systems/fortune/calibration';
import { evaluateHecanCorroborations } from '../../src/systems/hecan/corroboration';
import { QIMEN_PALACE_ELEMENTS, QIMEN_PUNISHMENTS, stemTombs } from '../../src/systems/qimen/palace';
import { estimateYingQi } from '../../src/systems/qimen/ying-qi';
import { SANHE_SHENSHA, tianyiBranches, wenchangBranch } from '../../src/systems/shared/shensha-tables';
import { ziweiIndependent } from '../../src/systems/ziwei';
import { qimen } from '../../src/systems/qimen';
import { liuyao } from '../../src/systems/liuyao';
import { liuren } from '../../src/systems/liuren';
import { meihua } from '../../src/systems/meihua';
import { describe } from 'node:test';

await ensureClimateRulesLoaded();






test('七政郭老派按所选范围取行限，本命段不引用流曜行限', async () => {
  const base = {
    ...webExamples.qizheng, currentTime: '2026-06-15T04:00:00Z',
    flow: { kind: 'year', year: 2026 },
  };
  const natal = await calculate('qizheng', { ...base, prompt: { scope: 'natal', schools: ['guolao'] } });
  const yearly = await calculate('qizheng', { ...base, prompt: { scope: 'yearly', schools: ['guolao'] } });
  const schoolEvidence = (text: string) => parsePromptDocument(text).sections.find(({ id }) => id === 'school-evidence')!.body;
  assert.match(schoolEvidence(natal.prompt.text), /大限资料未列/);
  assert.doesNotMatch(schoolEvidence(natal.prompt.text), /，小限/);
  assert.match(schoolEvidence(yearly.prompt.text), /当前行限：[^；\n]+本命守宫[^；\n]+，小限/);
});

test('中州派只在兄弟与父母各有一颗配对星时判为夹命', async () => {
  const { data } = await calculate('ziwei', {
    question: '夹命核验', gender: 'male',
    birth: { year: 1992, month: 8, day: 28, clock: { kind: 'exact', hour: 6, minute: 30, second: 0 }, timezone: 8 },
  });
  const [same] = evaluateZiweiSchoolAlgorithms(data, ['zhongzhou']);
  assert.equal(same.structuredVerdict?.score, 70);
  assert.doesNotMatch(same.structuredVerdict!.stance, /吉曜夹命/);

  const split = structuredClone(data);
  const parents = split.natal.palaces.find(({ name }) => name === '父母')!;
  const siblings = split.natal.palaces.find(({ name }) => name === '兄弟')!;
  const [wenQu] = parents.minorStars.splice(parents.minorStars.findIndex(({ name }) => name === '文曲'), 1);
  assert.equal(wenQu.name, '文曲');
  siblings.minorStars.push(wenQu);
  const [oppositeSides] = evaluateZiweiSchoolAlgorithms(split, ['zhongzhou']);
  assert.equal(oppositeSides.structuredVerdict?.score, 88);
  assert.match(oppositeSides.structuredVerdict!.stance, /吉曜夹命/);
});

test('钦天四化按受冲对宫判定是否冲我宫', async () => {
  const { data } = await calculate('ziwei', {
    question: '生年忌对宫核验', gender: 'male',
    birth: { year: 1992, month: 8, day: 1, clock: { kind: 'exact', hour: 20, minute: 30, second: 0 }, timezone: 8 },
  });
  const [other] = evaluateZiweiSchoolAlgorithms(data, ['sihua']);
  assert.match(other.findings.join('\n'), /武曲化忌落兄弟[\s\S]*忌冲他宫仆役/);
  assert.doesNotMatch(other.structuredVerdict!.riskSignals.join('、'), /冲我宫/);

  const selfOpposite = structuredClone(data);
  const servants = selfOpposite.natal.palaces.find(({ name }) => name === '仆役')!;
  const career = selfOpposite.natal.palaces.find(({ name }) => name === '官禄')!;
  [servants.name, career.name] = [career.name, servants.name];
  selfOpposite.natal.palaces.reverse();
  const [self] = evaluateZiweiSchoolAlgorithms(selfOpposite, ['sihua']);
  assert.ok(self.structuredVerdict?.riskSignals.includes('生年忌落兄弟，冲我宫官禄'));
});

test('奇门宫位派显示值使宫实际命中的休门', async () => {
  const { data } = await calculate('qimen', {
    question: '吉门核验', divinationTime: '2026-06-01T00:30:00+08:00',
    qimen: { method: 'zhuanpan', scope: 'hour', juMethod: 'chaibu' },
  }) as { data: Parameters<typeof evaluateQimenSchoolAlgorithms>[0] };
  const [palace] = evaluateQimenSchoolAlgorithms(data, ['gongwei']);
  assert.match(palace.findings.join('\n'), /时干.*震.*死门/);
  const doors = palace.structuredVerdict?.favorableSignals.filter((item) => item.startsWith('得三吉门'));
  assert.deepEqual(doors, ['得三吉门（休门）']);
});

test('六壬课体派三传相克兼看两个方向', async () => {
  const { data } = await calculate('liuren', {
    question: '三传核验', divinationTime: '2026-06-01T02:30:00+08:00',
  });
  assert.deepEqual(data.threeTransmissions.map(({ branch }) => branch), ['子', '未', '寅']);
  const [reversedControl] = evaluateLiurenSchoolAlgorithms(data, ['keti']);
  assert.match(reversedControl.findings.join('\n'), /传间见克/);
  assert.equal(reversedControl.structuredVerdict?.score, 58);
  const [forwardControl] = evaluateLiurenSchoolAlgorithms({
    ...data, threeTransmissions: [...data.threeTransmissions].reverse(),
  }, ['keti']);
  assert.match(forwardControl.findings.join('\n'), /传间见克/);
});

test('梅花爻辞派将动爻得中和阴阳得位分别判定', async () => {
  const { data } = await calculate('meihua', {
    question: '动爻核验', divinationTime: '2026-11-19T14:30:00+08:00', meihua: { method: 'number', number: 3 },
  }) as { data: Parameters<typeof evaluateMeihuaSchoolAlgorithms>[0] };
  const [fifth] = evaluateMeihuaSchoolAlgorithms(data, ['yaoci']);
  assert.match(fifth.findings.join('\n'), /第5爻得中失位/);
  assert.ok(fifth.structuredVerdict?.riskSignals.includes('第5爻得中失位'));
  const [second] = evaluateMeihuaSchoolAlgorithms({ ...data, movingYao: { position: 2 } }, ['yaoci']);
  assert.ok(second.structuredVerdict?.favorableSignals.includes('第2爻得中得位'));
  const [first] = evaluateMeihuaSchoolAlgorithms({
    ...data, movingYao: { position: 1 }, yaosDetail: [{ position: 1, yaoType: '阳' }],
  }, ['yaoci']);
  assert.ok(first.structuredVerdict?.favorableSignals.includes('第1爻得位'));
});

test('风水工作台按流年节气年评估飞星、正零照与本命二黑', () => {
  const profile = createDefaultHouseProfile({ orientationKind: 'mountain', sitMountain: '子', constructionYear: 2005, flowYear: 2025 });
  const snapshot = computeWorkbenchSnapshot(profile);
  assert.equal(snapshot.yun, 8);
  assert.equal(snapshot.evaluationYun, 9);
  assert.equal(snapshot.zhengLing.zheng, '离（正南）');
  assert.equal(snapshot.palaces.find(({ direction }) => direction === '东北')?.xuankong?.waterTimeliness, '旺');
  const northwest = snapshot.palaces.find(({ direction }) => direction === '西北')?.xuankong;
  assert.equal(northwest?.waterTimeliness, '进气');
  assert.equal(northwest.hasTwoSha, false);

  const beforeLichun = computeWorkbenchSnapshot({ ...profile, flowGranularity: 'date', flowDate: '2024-01-15' });
  assert.equal(beforeLichun.evaluationYun, 8);
  assert.equal(beforeLichun.zhengLing.zheng, '艮（东北）');
});

test('风水工作台罗盘跨界时使用中心读数盘与同坐山八宅', () => {
  const snapshot = computeWorkbenchSnapshot(createDefaultHouseProfile({
    orientationKind: 'degree', degreeReading: 'sit', degree: 23, uncertaintyDegrees: 1, constructionYear: 2005, flowYear: 2025,
  }));
  assert.deepEqual([snapshot.sitMountain, snapshot.facingMountain, snapshot.houseGua, snapshot.formation], ['丑', '未', '艮', '旺山旺向']);
  assert.equal(snapshot.palaces.find(({ direction }) => direction === '东北')?.bazhai?.houseLabel, '伏位');
  assert.deepEqual(snapshot.rawResidentialResult.data.xuankong?.charts.map(({ sitMountain }) => sitMountain), ['癸', '丑']);
});

test('风水工作台住户卡、八宅比较与九宫落星采用同一立春候选', () => {
  const snapshot = computeWorkbenchSnapshot(createDefaultHouseProfile({
    orientationKind: 'mountain', sitMountain: '子', constructionYear: 2005, flowYear: 2025, primaryResidentId: 'primary',
    residents: [{ id: 'other', name: '家人', birthYear: 1991, gender: 'female' }, { id: 'primary', name: '宅主', birthYear: 1990, gender: 'male' }],
  }));
  const [resident] = snapshot.residentAnalyses;
  assert.equal(resident.member.id, 'primary');
  assert.equal(resident.mingGua, '坎');
  assert.equal(resident.selectedBirthYear, 1990);
  assert.deepEqual(resident.candidateYears, [1989, 1990]);
  assert.match(resident.layeredAdvice, /1989年坤命、1990年坎命/);
  const north = snapshot.palaces.find(({ direction }) => direction === '北')?.bazhai;
  assert.equal(north?.mingLabel, '伏位');
  assert.equal(north.starName, '左辅');
});

function buildBaziChart(
  names: { year: string; month: string; day: string; hour: string },
  commanderStem: string,
  overrides?: {
    strengthStatus?: string;
    currentJieqi?: string;
  },
) {
  const pillars = buildPillarFacts(names);
  const natalFacts = buildNatalFacts(pillars, commanderStem);
  const strength = {
    ...buildDayMasterStrength(pillars, commanderStem),
    ...(overrides?.strengthStatus ? { status: overrides.strengthStatus } : {}),
  };
  const ordinaryPattern = buildOrdinaryPattern(pillars, commanderStem);
  const transformation = buildTransformation(pillars, strength);
  const quzhi = buildQuzhi(pillars);
  const conger = buildCongEr(pillars, strength, commanderStem);
  const extreme = buildExtremePattern(pillars, strength, commanderStem, quzhi, conger);
  const patternOverview = summarizePattern(ordinaryPattern, transformation, quzhi, conger, extreme);
  const patternEvidence = buildPatternEvidence(pillars, patternOverview, commanderStem, strength.status);
  const usefulBaseline = buildUsefulBaseline(pillars, strength, patternOverview, transformation);
  const climate = buildClimateCandidates(pillars, strength, patternOverview, overrides?.currentJieqi);
  const climateDecision = resolveClimate(climate.candidates, usefulBaseline);
  const usefulGod = determineUsefulGod({
    pillars,
    strength,
    patternOverview,
    patternEvidence,
    transformation,
    climate,
    climateDecision,
    monthCommander: { stem: commanderStem },
  });
  return {
    pillars,
    monthCommander: { branch: pillars.month.zhi, stem: commanderStem },
    natalFacts,
    strength,
    ordinaryPattern,
    patternOverview,
    patternEvidence,
    climate,
    usefulGod,
  };
}

test('同盘五流派各自产出独立 structuredVerdict 且焦点与立场真正分化', () => {
  const chart = buildBaziChart(
    { year: '丙寅', month: '戊辰', day: '甲戌', hour: '丁卯' },
    '戊',
  );
  const evals = evaluateBaziSchoolAlgorithms(chart, ['ziping', 'geju', 'tiaohou', 'mangpai', 'xinpai']);
  assert.equal(evals.length, 5);

  const focuses = new Set<string>();
  const stances = new Set<string>();
  for (const item of evals) {
    assert.ok(item.structuredVerdict, `${item.school} 应包含 structuredVerdict`);
    assert.equal(typeof item.structuredVerdict.score, 'number');
    assert.ok(item.structuredVerdict.score! >= 10 && item.structuredVerdict.score! <= 98);
    assert.ok(item.structuredVerdict.keyConclusion.length > 5);
    focuses.add(item.structuredVerdict.primaryFocus);
    stances.add(item.structuredVerdict.stance);
  }
  assert.equal(focuses.size, 5, '五大流派应有各自独立的算法焦点');
  assert.equal(stances.size, 5, '五大流派应算出各自独立的立场裁定');

  const consensus = buildSchoolConsensusSummary(evals);
  assert.ok(consensus.formattedText.includes('【跨流派共识与分歧研判】'));
  assert.ok(consensus.consensus.length > 0 || consensus.divergences.length > 0);

  const section = formatSchoolAlgorithmSection(evals, consensus.formattedText);
  assert.match(section, /结构化裁定：立场：/);
  assert.match(section, /【跨流派共识与分歧研判】/);
});

test('新派月令空亡反断重算：月支落日空改看年支引发旺衰反转，并与子平派产出分歧根因', () => {
  // 甲子日旬空戌、亥；月柱乙亥（月支亥水生木、传统可判身强），年柱庚申（年支申金克甲木），日支子虽生但设时柱辛酉强克
  // 在传统强行设身强对照下，新派因月支亥落日空改看年支申金（七杀克身）+ 时干辛（正官克身），重算转为新派身弱！
  const chart = buildBaziChart(
    { year: '庚申', month: '乙亥', day: '甲戌', hour: '辛未' },
    '壬',
    { strengthStatus: '身强' },
  );
  // 校验甲戌日旬空为申、酉；改为甲子日（旬空戌、亥）确保月支亥落日空，年支申金克身、日支子虽生但时干辛酉克身
  const chartVoidMonth = buildBaziChart(
    { year: '庚申', month: '己亥', day: '甲子', hour: '辛酉' },
    '壬',
    { strengthStatus: '身强' },
  );
  // 确认 chart 未报错且 chartVoidMonth 月支亥在甲子日旬空
  assert.ok(chart.pillars.month.zhi);
  assert.ok(chartVoidMonth.pillars.day.voidBranches.includes('亥'));

  const evals = evaluateBaziSchoolAlgorithms(chartVoidMonth, ['ziping', 'xinpai']);
  const ziping = evals.find((e) => e.school === 'ziping')!;
  const xinpai = evals.find((e) => e.school === 'xinpai')!;

  assert.match(ziping.structuredVerdict!.stance, /扶抑抑强/);
  assert.match(xinpai.structuredVerdict!.stance, /新派身弱.*月空改看年支/);
  assert.ok(
    xinpai.structuredVerdict!.riskSignals.some((r) => r.includes('反转')),
    '新派应明确标出旺衰反转风险信号',
  );

  const summary = buildSchoolConsensusSummary(evals);
  const strengthDiff = summary.divergences.find((d) => d.topic.includes('旺衰与喜用五行立场相反'));
  assert.ok(strengthDiff, '共识分歧汇总应检出子平与新派旺衰立场相反');
  assert.match(strengthDiff.rootCause, /月令空亡反断机制差异/);
});

test('格局派独立算法：区分上格清纯 vs 破格待救，且独立算出相神与破格忌神', () => {
  // 正官格配财印无伤官七杀：上格清纯（甲日主生于酉月正官，年干己正财、时干癸正印护官）
  const pureChart = buildBaziChart(
    { year: '己丑', month: '癸酉', day: '甲辰', hour: '丁卯' },
    '辛',
  );
  // 改为无伤官丁火的版本，彻底清纯：时柱壬申/癸亥
  const pureOfficer = buildBaziChart(
    { year: '己丑', month: '癸酉', day: '甲子', hour: '己巳' },
    '辛',
  );
  // 正官格见伤官丁火且无印星救应：破格待救
  const brokenOfficer = buildBaziChart(
    { year: '丙午', month: '丁酉', day: '甲午', hour: '丁卯' },
    '辛',
  );
  assert.ok(pureChart.pillars.day.gan);

  const [pureGeju] = evaluateBaziSchoolAlgorithms(pureOfficer, ['geju']);
  const [brokenGeju] = evaluateBaziSchoolAlgorithms(brokenOfficer, ['geju']);

  assert.match(pureGeju.structuredVerdict!.stance, /上格清纯|成格微瑕/);
  assert.match(brokenGeju.structuredVerdict!.stance, /破格待救/);
  assert.ok(
    (pureGeju.structuredVerdict!.score ?? 0) > (brokenGeju.structuredVerdict!.score ?? 0) + 20,
    '上格清纯格局分应显著高于破格待救',
  );
  assert.ok(brokenGeju.structuredVerdict!.riskSignals.some((r) => r.includes('伤官')));
});

test('调候派独立算法：冬令极寒(极急喜火) vs 夏令极燥(极急喜水) vs 仲春(从缓)，并检出调候与扶抑冲突', () => {
  // 冬令子月极寒
  const winterChart = buildBaziChart({ year: '壬子', month: '壬子', day: '甲子', hour: '癸酉' }, '癸');
  // 夏令午月极燥，庚金身弱（扶抑喜土金忌水，但调候极急喜水）
  const summerConflict = buildBaziChart(
    { year: '丙午', month: '甲午', day: '庚寅', hour: '丁亥' },
    '丁',
    { strengthStatus: '身弱', currentJieqi: '芒种' },
  );
  // 仲春卯月从缓
  const springChart = buildBaziChart({ year: '乙卯', month: '己卯', day: '甲午', hour: '丙寅' }, '乙');

  const [winterTiaohou] = evaluateBaziSchoolAlgorithms(winterChart, ['tiaohou']);
  const [springTiaohou] = evaluateBaziSchoolAlgorithms(springChart, ['tiaohou']);
  const summerEvals = evaluateBaziSchoolAlgorithms(summerConflict, ['ziping', 'tiaohou']);
  const summerTiaohou = summerEvals.find((e) => e.school === 'tiaohou')!;

  assert.match(winterTiaohou.structuredVerdict!.stance, /调候极急.*冬令极寒.*首选火/);
  assert.match(summerTiaohou.structuredVerdict!.stance, /调候极急.*夏令极燥.*首选水/);
  assert.match(springTiaohou.structuredVerdict!.stance, /调候从缓/);
  assert.ok(
    (winterTiaohou.structuredVerdict!.score ?? 100) < (springTiaohou.structuredVerdict!.score ?? 0),
    '冬令缺火极寒调候分应低于仲春平和盘',
  );

  const summary = buildSchoolConsensusSummary(summerEvals);
  assert.ok(
    summary.divergences.some((d) => d.topic.includes('调候主药与扶抑喜忌冲突')),
    '夏燥身弱庚金应检出调候喜水与扶抑忌水冲突',
  );
});

test('盲派做功量化评分引擎：主位开财库+化用高分 vs 宾位冲穿反制扣分', () => {
  // 壬水日主：戌为火库即主位财库，辰戌冲开财库 + 食伤生财化用
  const highWorkChart = buildBaziChart({ year: '丙寅', month: '戊辰', day: '壬戌', hour: '丁卯' }, '戊');
  // 甲木日主：戌为火库(食伤库)、辰为水库(印库)，不误归为财官库，主轴落入以体冲穿制用做功
  const tombTypeChart = buildBaziChart({ year: '丙寅', month: '戊辰', day: '甲戌', hour: '丁卯' }, '戊');
  // 宾位子水与主位未土相穿（子未害），且无开库制宾
  const lowWorkChart = buildBaziChart({ year: '壬子', month: '壬子', day: '甲寅', hour: '甲子' }, '癸');

  const [highMang] = evaluateBaziSchoolAlgorithms(highWorkChart, ['mangpai']);
  const [tombMang] = evaluateBaziSchoolAlgorithms(tombTypeChart, ['mangpai']);
  const [lowMang] = evaluateBaziSchoolAlgorithms(lowWorkChart, ['mangpai']);

  assert.match(highMang.structuredVerdict!.stance, /主位开财官库做功/);
  assert.match(tombMang.structuredVerdict!.stance, /以体冲穿制用做功/);
  assert.match(tombMang.findings.join('\n'), /日支戌\(主位火库\/食伤库\)/);
  assert.ok((highMang.structuredVerdict!.score ?? 0) >= 75);
  assert.ok(
    (highMang.structuredVerdict!.score ?? 0) > (lowMang.structuredVerdict!.score ?? 0) + 25,
    '开财库+化用做功分应远高于无做功盘',
  );
});

test('端到端八字五流派提示词渲染包含结构化裁定与跨流派共识分歧研判', async () => {
  const result = (await calculate('bazi', {
    question: '多流派对比分析事业财运',
    birth: { year: 1990, month: 5, day: 15, clock: { kind: 'exact', hour: 14, minute: 30, second: 0 }, timezone: 8 },
    gender: 'male',
    prompt: { schools: ['ziping', 'geju', 'tiaohou', 'mangpai', 'xinpai'] },
  })) as { prompt: { text: string } };

  assert.match(result.prompt.text, /结构化裁定：立场：/);
  assert.match(result.prompt.text, /【跨流派共识与分歧研判】/);
});

test('非八字核心术数（紫微/奇门/六爻/大六壬/梅花）流派均产出差异化 structuredVerdict 与量化分', async () => {
  // 1. 紫微斗数四流派
  const zw = (await calculate('ziwei', {
    question: '综合看命局',
    birth: { year: 1990, month: 5, day: 15, clock: { kind: 'exact', hour: 14, minute: 30, second: 0 }, timezone: 8 },
    gender: 'male',
  })) as { data: Parameters<typeof evaluateZiweiSchoolAlgorithms>[0] };
  const zwEvals = evaluateZiweiSchoolAlgorithms(zw.data, ['sanhe', 'feixing', 'sihua', 'zhongzhou']);
  assert.equal(zwEvals.length, 4);
  assert.equal(new Set(zwEvals.map((e) => e.structuredVerdict?.primaryFocus)).size, 4);
  for (const e of zwEvals) {
    assert.equal(typeof e.structuredVerdict?.score, 'number');
  }

  // 2. 奇门遁甲三流派（门迫/击刑/入墓/空亡扣分）
  const qm = (await calculate('qimen', {
    question: '项目推进成败',
    divinationTime: '2026-11-19T14:30:00+08:00',
  })) as { data: Parameters<typeof evaluateQimenSchoolAlgorithms>[0] };
  const qmEvals = evaluateQimenSchoolAlgorithms(qm.data, ['gongwei', 'geju', 'zhuke']);
  assert.equal(qmEvals.length, 3);
  assert.equal(new Set(qmEvals.map((e) => e.structuredVerdict?.primaryFocus)).size, 3);
  for (const e of qmEvals) {
    assert.equal(typeof e.structuredVerdict?.score, 'number');
  }

  // 3. 六爻三流派（《增删卜易》 vs 《卜筮正宗》 vs 《火珠林》）
  const lyEvals = evaluateLiuyaoSchoolAlgorithms(
    {
      focusRelative: '妻财',
      yaosDetail: [
        { position: 1, sixRelative: '子孙', sixGod: '青龙', najiaDizhi: '寅', wuxing: '木', isChanging: true, changeDirection: '化进神', seasonState: '旺' },
        { position: 2, sixRelative: '妻财', sixGod: '朱雀', najiaDizhi: '午', wuxing: '火', isWorld: true, seasonState: '相' },
        { position: 5, sixRelative: '兄弟', sixGod: '白虎', najiaDizhi: '子', wuxing: '水', isResponse: true, seasonState: '休', isMonthBreak: false },
      ],
    },
    ['zengshanbuyi', 'bushizhengzong', 'huozhulin'],
  );
  assert.equal(lyEvals.length, 3);
  assert.equal(new Set(lyEvals.map((e) => e.structuredVerdict?.primaryFocus)).size, 3);
  // 世爻午火受应爻子水相克：《火珠林》重世应应克世得分低于《增删卜易》重旺相动进
  const zengshan = lyEvals.find((e) => e.school === 'zengshanbuyi')!;
  const huozhulin = lyEvals.find((e) => e.school === 'huozhulin')!;
  assert.ok(
    (zengshan.structuredVerdict!.score ?? 0) > (huozhulin.structuredVerdict!.score ?? 0),
    '用神旺相动进而应克世时，《增删卜易》评分应高于重世应主客的《火珠林》',
  );

  const realLiuyao = await calculate('liuyao', {
    question: '求财如何',
    divinationTime: '2026-11-19T14:30:00+08:00',
    liuyao: { method: 'manual', yaos: [7, 8, 9, 7, 6, 8] },
    prompt: { schools: ['zengshanbuyi', 'bushizhengzong', 'huozhulin'] },
  });
  assert.match(realLiuyao.prompt.text, /主用妻财（第4爻午/);
  assert.match(realLiuyao.prompt.text, /世爻第5爻.+应爻第2爻.+应生世/);

  // 4. 大六壬三流派（三传走势评分 vs 四课交涉分 vs 天将神煞分）
  const lr = (await calculate('liuren', {
    question: '合作前景',
    divinationTime: '2026-11-19T14:30:00+08:00',
  })) as { data: Parameters<typeof evaluateLiurenSchoolAlgorithms>[0] };
  const lrEvals = evaluateLiurenSchoolAlgorithms(lr.data, ['keti', 'bifafu', 'leishen']);
  assert.equal(lrEvals.length, 3);
  assert.equal(new Set(lrEvals.map((e) => e.structuredVerdict?.primaryFocus)).size, 3);
  for (const e of lrEvals) {
    assert.equal(typeof e.structuredVerdict?.score, 'number');
  }

  // 5. 梅花易数三流派（本互变三段体用走势评分）
  const mh = (await calculate('meihua', {
    question: '近期求财走势',
    divinationTime: '2026-11-19T14:30:00+08:00',
  })) as { data: Parameters<typeof evaluateMeihuaSchoolAlgorithms>[0] };
  const mhEvals = evaluateMeihuaSchoolAlgorithms(mh.data, ['tiyong', 'xiangshu', 'yaoci']);
  assert.equal(mhEvals.length, 3);
  assert.equal(new Set(mhEvals.map((e) => e.structuredVerdict?.primaryFocus)).size, 3);
  for (const e of mhEvals) {
    assert.equal(typeof e.structuredVerdict?.score, 'number');
  }
});

test('跨流派共识摘要优先读取 structuredVerdict.signals，改写立场文案仍准确检出冲突', () => {
  const summary = buildSchoolConsensusSummary([
    {
      school: 'ziping',
      label: '子平扶抑',
      ruleFocus: '平衡',
      findings: [],
      structuredVerdict: {
        stance: '完全改写后的子平文案',
        primaryFocus: '平衡',
        favorableSignals: [],
        riskSignals: [],
        score: 72,
        keyConclusion: '改写结论',
        signals: {
          favorableElements: ['金'],
          avoidElements: ['火'],
          strengthBias: 'suppress-strong',
        },
      },
    },
    {
      school: 'xinpai',
      label: '新派',
      ruleFocus: '反断',
      findings: [],
      structuredVerdict: {
        stance: '完全改写后的新派文案',
        primaryFocus: '反断',
        favorableSignals: [],
        riskSignals: [],
        score: 52,
        keyConclusion: '改写结论',
        signals: {
          favorableElements: ['木'],
          xinpaiStrength: 'weak',
          monthVoidFallbackToYear: true,
        },
      },
    },
    {
      school: 'tiaohou',
      label: '调候派',
      ruleFocus: '寒暖',
      findings: [],
      structuredVerdict: {
        stance: '完全改写后的调候文案',
        primaryFocus: '寒暖',
        favorableSignals: [],
        riskSignals: [],
        score: 48,
        keyConclusion: '改写结论',
        signals: {
          favorableElements: ['火'],
          primaryClimateElement: '火',
          climateUrgency: '极急',
        },
      },
    },
  ]);

  assert.ok(summary.divergences.some((d) => d.topic.includes('旺衰与喜用五行立场相反')));
  assert.ok(summary.divergences.some((d) => d.topic.includes('调候主药与扶抑喜忌冲突')));
});

const birth = {
  year: 1990,
  month: 5,
  day: 15,
  hour: 14,
  minute: 30,
  second: 0,
  timezone: 8,
  latitude: 31.23,
  longitude: 121.47,
} as const;
const exactClockBirth = {
  year: 1990,
  month: 5,
  day: 15,
  clock: { kind: 'exact', hour: 14, minute: 30, second: 0 },
  timezone: 8,
} as const;
const referenceTime = '2026-06-15T10:30:00+08:00';
const divinationTime = '2026-11-19T14:30:00+08:00';

test('V5 西占流派：五层互容、定位星链、阿拉伯点昼夜、经典恒星岁差与黄道释放ZR', async () => {
  const res = await calculate('astrolabe', {
    birth,
    question: '综合看星盘运限',
    flow: { reference: { kind: 'instant', at: referenceTime }, techniques: ['zodiacal-releasing', 'profection', 'firdaria'] },
    prompt: { schools: ['modern', 'traditional', 'hellenistic', 'timing'] },
  });
  const evals = evaluateAstrolabeSchoolAlgorithms(res.data as any, ['modern', 'traditional', 'hellenistic', 'timing']);
  const bySchool = Object.fromEntries(evals.map((e) => [e.school, e.findings.join('\n')]));
  assert.match(bySchool.traditional, /五层互容接纳/);
  assert.match(bySchool.traditional, /定位星链/);
  assert.match(bySchool.traditional, /经典恒星\(50\.29″\/年岁差\)/);
  assert.match(bySchool.hellenistic, /福点落位/);
  assert.match(bySchool.hellenistic, /阿拉伯点\((?:昼式|夜式翻转)\)/);
  assert.match(bySchool.timing, /黄道释放\(ZR\)/);
  assert.match(bySchool.modern, /元素重心/);
});

test('V5 七政流派：顶度夹辅与五星伏留疾迟接通果老与琴堂派', async () => {
  const res = await calculate('qizheng', {
    birth,
    gender: 'male',
    question: '七政流派',
    flow: { kind: 'instant', at: referenceTime },
    prompt: { schools: ['guolao', 'qintang'] },
  });
  const baseEvals = evaluateQizhengSchoolAlgorithms(res.data, ['guolao', 'qintang']);
  assert.ok(baseEvals.every((e) => e.findings.some((f) => f.includes('顶度紧贴(≤3°)') && f.includes('五星伏留疾迟') === false) || e.findings.some((f) => f.includes('顶度紧贴'))));
  assert.match(baseEvals[1]!.findings.join('\n'), /邻宫夹辅.*三方朝拱/);

  // 构造一星紧贴命度且逆留的对照盘
  const patched = structuredClone(res.data);
  const saturn = patched.stars.find((s) => s.name.includes('土星') || s.name.includes('镇星'))!;
  saturn.longitude = (patched.mingDu.longitude + 0.6) % 360;
  saturn.retrograde = true;
  (saturn as { motionState?: string }).motionState = '留';
  delete (patched as { dingDuFlanking?: unknown }).dingDuFlanking;
  const patchedEvals = evaluateQizhengSchoolAlgorithms(patched, ['guolao', 'qintang']);
  assert.match(patchedEvals[0]!.findings.join('\n'), /顶命度/);
  assert.match(patchedEvals[0]!.findings.join('\n'), /逆留/);
  assert.match(patchedEvals[1]!.findings.join('\n'), /顶命度/);
});

test('V5 印占流派：Panchanga、BhavaBala、ShodhyaPinda、Gochara Vedha 及可选 Jaimini/KP 兼容', async () => {
  const res = await calculate('vedic', {
    birth,
    question: '印占流派',
    referenceTime,
    prompt: { schools: ['parashari', 'kp', 'jaimini', 'timing'] },
  });
  const evals = evaluateVedicSchoolAlgorithms(res.data, ['parashari', 'kp', 'jaimini', 'timing']);
  const map = Object.fromEntries(evals.map((e) => [e.school, e]));
  assert.match(map.parashari!.findings.join('\n'), /五要历\(Panchanga\)/);
  assert.match(map.parashari!.findings.join('\n'), /十二宫力\(Bhava Bala\)/);
  assert.match(map.parashari!.findings.join('\n'), /八分约简净积\(Shodhya Pinda\)/);
  assert.match(map.parashari!.findings.join('\n'), /上升功能主星/);
  assert.match(map.timing!.findings.join('\n'), /Shodhya Pinda 总净积/);
  assert.equal(typeof map.kp!.structuredVerdict?.score, 'number');
  assert.equal(typeof map.jaimini!.structuredVerdict?.score, 'number');

  // 验证并行开发的新可选 Jaimini / KP / 9-graha Vedha 字段可类型安全读取
  const withV5Optional = {
    ...res.data,
    kp: { lagna: { subLordZh: '木星' }, houses: Array.from({ length: 12 }, () => ({ subLordZh: '金星' })) },
    jaimini: {
      arudhaLagna: { signZh: '狮子座', houseD1: 5 },
      upapadaLagna: { signZh: '天秤座', houseD1: 7 },
      eightKarakas: [{ role: 'BK/PK', key: 'rahu' }],
    },
    gochara: {
      ...res.data.gochara,
      mars: { houseFromMoon: 3, vedhaActive: true, vedhaHouse: 12, vedhaPlanets: ['saturn'] },
    },
  };
  const v5Evals = evaluateVedicSchoolAlgorithms(withV5Optional as any, ['kp', 'jaimini', 'timing']);
  assert.match(v5Evals.find((e) => e.school === 'kp')!.findings.join('\n'), /KP 1\/249 宿分主：上升Sub-lord=木星/);
  assert.match(v5Evals.find((e) => e.school === 'jaimini')!.findings.join('\n'), /AL\(Arudha Lagna\)落狮子座第5宫/);
  assert.match(v5Evals.find((e) => e.school === 'timing')!.structuredVerdict!.riskSignals.join('\n'), /火星过境受土星Vedha阻滞/);
});

test('V5 紫微流派：三合/飞星/钦天四化接通运曜流曜叠宫（双禄交流/羊陀夹忌/禄马交驰/运流忌叠冲）', async () => {
  const res = await calculate('ziwei', {
    birth: exactClockBirth,
    gender: 'male',
    question: '紫微运曜叠宫',
    referenceTime,
    prompt: { schools: ['sanhe', 'feixing', 'sihua', 'zhongzhou'] },
  });
  assert.ok('natal' in res.data && res.data.reference);
  const patched = structuredClone(res.data);
  const dec = patched.reference!.layers.decadal;
  const yr = patched.reference!.layers.yearly;
  // 在第0宫构造叠禄/禄马，并在命宫(indexOf soulBranch)邻宫构造羊陀夹忌与对宫叠忌冲
  const soulIdx = patched.natal.palaces.findIndex((p) => p.earthlyBranch === patched.natal.soulBranch);
  const prevIdx = (soulIdx + 11) % 12;
  const nextIdx = (soulIdx + 1) % 12;
  const oppIdx = (soulIdx + 6) % 12;
  dec.stars = Array.from({ length: 12 }, () => [] as any[]);
  yr.stars = Array.from({ length: 12 }, () => [] as any[]);
  dec.stars[0].push({ name: '运禄', type: 'lucun', scope: 'decadal' });
  yr.stars[0].push({ name: '流禄', type: 'lucun', scope: 'yearly' }, { name: '流马', type: 'tianma', scope: 'yearly' });
  dec.stars[prevIdx].push({ name: '运羊', type: 'tough', scope: 'decadal' });
  yr.stars[nextIdx].push({ name: '流陀', type: 'tough', scope: 'yearly' });
  dec.mutagenPlacements[3] = {
    mutagen: '忌',
    star: '武曲',
    targetIndex: soulIdx,
    natalPalace: patched.natal.palaces[soulIdx]!.name,
    targetBranch: patched.natal.palaces[soulIdx]!.earthlyBranch,
    scopePalace: dec.palaceNames[soulIdx]!,
  };
  yr.mutagenPlacements[3] = {
    mutagen: '忌',
    star: '太阳',
    targetIndex: oppIdx,
    natalPalace: patched.natal.palaces[oppIdx]!.name,
    targetBranch: patched.natal.palaces[oppIdx]!.earthlyBranch,
    scopePalace: yr.palaceNames[oppIdx]!,
  };

  const singleEval = evaluateZiweiSchoolAlgorithms(patched, ['sanhe'])[0]!;
  const singleText = singleEval.findings.join('\n');
  assert.match(singleText, /运曜流曜叠宫：/);
  assert.match(singleText, /双禄|叠禄/);
  assert.match(singleText, /禄.*马交驰/);
  assert.match(singleText, /羊陀夹忌/);
  assert.ok(singleEval.structuredVerdict!.favorableSignals.some((s) => /禄|马/.test(s)));
  assert.ok(singleEval.structuredVerdict!.riskSignals.some((s) => /羊陀夹忌|忌冲/.test(s)));

  const evals = evaluateZiweiSchoolAlgorithms(patched, ['sanhe', 'feixing', 'sihua']);
  assert.match(evals[0]!.findings.join('\n'), /运曜叠：/);
  assert.doesNotMatch(evals[1]!.findings.join('\n'), /运曜叠：/);
});

test('V5 奇门、六爻、大六壬、金口诀、太乙、梅花流派深层接轨', async () => {
  // 1. 奇门：统宗日家对照 + 六合解空
  const qmDay = generateQimen(new Date('2026-06-15T04:00:00Z'), 'zhuanpan', 'day', 'chaibu');
  const qmEvals = evaluateQimenSchoolAlgorithms(
    { ...qmDay, voidBranches: ['戌', '亥'], voidPalaces: [{ branch: '戌', palace: 6, name: '乾六宫' }] },
    ['gongwei', 'zhuke'],
  );
  for (const e of qmEvals) {
    assert.match(e.findings.join('\n'), /《统宗》日家对照/);
    assert.match(e.findings.join('\n'), /六合解空/);
  }
  const gejuEval = evaluateQimenSchoolAlgorithms(
    { ...qmDay, voidBranches: ['戌', '亥'], voidPalaces: [{ branch: '戌', palace: 6, name: '乾六宫' }] },
    ['geju'],
  );
  assert.equal(gejuEval.length, 1);

  // 2. 六爻：用神两现主用 + 三合虚一待用
  const lyRes = await calculate('liuyao', {
    question: '事业如何',
    divinationTime,
    liuyao: { method: 'manual', yaos: [7, 8, 9, 7, 6, 6] },
    prompt: { schools: ['zengshanbuyi', 'bushizhengzong'] },
  });
  const lyEvals = evaluateLiuyaoSchoolAlgorithms(
    {
      ...lyRes.data,
      yaosDetail: [
        { position: 1, sixRelative: '父母', najiaDizhi: '申', wuxing: '金', isChanging: true, seasonState: '旺' },
        { position: 2, sixRelative: '官鬼', najiaDizhi: '子', wuxing: '水', isChanging: false, seasonState: '休' },
        { position: 3, sixRelative: '兄弟', najiaDizhi: '子', wuxing: '水', isChanging: true, seasonState: '旺' },
        { position: 4, sixRelative: '妻财', najiaDizhi: '午', wuxing: '火', isWorld: true, seasonState: '相' },
        { position: 5, sixRelative: '官鬼', najiaDizhi: '寅', wuxing: '木', isChanging: true, seasonState: '旺' },
        { position: 6, sixRelative: '子孙', najiaDizhi: '巳', wuxing: '火', isResponse: true, seasonState: '相' },
      ],
      focusRelative: '官鬼',
      evidenceAnalysis: undefined,
    },
    ['zengshanbuyi', 'bushizhengzong'],
  );
  assert.match(lyEvals[0]!.findings.join('\n'), /用神两现主用：主取第5爻寅（明动优先）/);
  assert.match(lyEvals[0]!.findings.join('\n'), /三合虚一待用：.*缺辰成三合水局/);

  // 3. 大六壬：三传步长 + 伏吟转冲
  const lrMock = {
    transmissionRule: '伏吟法',
    transmissionPattern: '伏吟',
    ganzhi: { day: '甲子', month: '戊午', hour: '己巳' },
    fourLessons: [
      { upper: '亥', lower: '甲', god: '贵人' },
      { upper: '亥', lower: '亥', god: '贵人' },
      { upper: '子', lower: '子', god: '青龙' },
      { upper: '子', lower: '子', god: '青龙' },
    ],
    threeTransmissions: [
      { branch: '亥', god: '贵人' },
      { branch: '寅', god: '青龙' },
      { branch: '申', god: '白虎' },
    ],
  };
  const lrEvals = evaluateLiurenSchoolAlgorithms(lrMock, ['keti', 'bifafu']);
  assert.match(lrEvals[0]!.findings.join('\n'), /三传步长：亥→寅→申·非等步递传\(步长3\/6\)/);
  assert.match(lrEvals[0]!.findings.join('\n'), /伏吟转冲核验：初传亥自刑借他课，中传寅转冲末传申（伏吟转冲）/);

  // 4. 金口诀：四位发用真源
  const jk = await calculate('jinkoujue', {
    question: '此行利否',
    divinationTime,
    prompt: { schools: ['siwei', 'fayong', 'wudong'] },
  });
  const jkEvals = evaluateJinkoujueSchoolAlgorithms(jk.data, ['siwei', 'fayong', 'wudong']);
  assert.match(jkEvals[0]!.findings.join('\n'), /主客\(人元对地分\)/);
  assert.match(jkEvals[1]!.findings.join('\n'), /四位发用真源：/);

  // 5. 太乙：主客算
  const ty = generateTaiyi({ scope: 'year', year: 2025 });
  const tyEvals = evaluateTaiyiSchoolAlgorithms(ty, ['zhuke', 'gongwei']);
  assert.match(tyEvals[0]!.findings.join('\n'), /主客算析：/);
  assert.match(tyEvals[0]!.findings.join('\n'), /四将落宫：/);

  // 6. 梅花：体用旺衰对照与应期触发因子
  const mh = await calculate('meihua', {
    question: '求财',
    divinationTime,
    meihua: { method: 'number', number: 46 },
  });
  const mhEvals = evaluateMeihuaSchoolAlgorithms(mh.data, ['tiyong', 'xiangshu']);
  assert.match(mhEvals[0]!.findings.join('\n'), /体用旺衰对照：/);
  assert.match(mhEvals[0]!.findings.join('\n'), /应期触发因子：/);
});

test('V5 风水、历法、牌阵与小六壬深层接轨', async () => {
  // 1. 八宅：大游年翻卦 + 阳宅三要禁忌
  const bz = await calculate('bazhai', {
    person: { kind: 'gua', mingGua: '坎' },
    house: { kind: 'mountain', sitMountain: '子' },
    question: '门主灶布局',
    prompt: { schools: ['bazhaimingjing', 'yangzhaisanyao'] },
  });
  const bzEvals = evaluateBazhaiSchoolAlgorithms(bz.data as any, ['bazhaimingjing', 'yangzhaisanyao']);
  assert.match(bzEvals[0]!.findings.join('\n'), /大游年翻卦（坎宅）/);
  assert.match(bzEvals[1]!.findings.join('\n'), /阳宅三要禁忌/);

  // 2. 玄空：城门诀
  const xk = await calculate('xuankong', {
    orientation: { kind: 'mountain', sitMountain: '子' },
    construction: { year: 2005 },
    question: '宅运',
    prompt: { schools: ['shenshi', 'wuchang'] },
  });
  const xkEvals = evaluateXuankongSchoolAlgorithms(xk.data as any, ['shenshi', 'wuchang']);
  assert.match(xkEvals[0]!.findings.join('\n'), /城门诀：/);

  // 3. 五运六气：五郁治则与胜复机制（2025 乙巳年：乙庚化金不及，治则「金郁泄之」）
  const wy = calculateWuyunLiuqi({ year: 2025 });
  const wyEvals = evaluateWuyunSchoolAlgorithms(wy, ['yunqi', 'sitian', 'kezhu']);
  assert.match(wyEvals[0]!.findings.join('\n'), /五郁治则「金郁泄之」/);
  assert.match(wyEvals[0]!.findings.join('\n'), /胜复规律：/);
  assert.match(wyEvals[1]!.findings.join('\n'), /岁运司天关系：/);

  // 4. 塔罗：大牌占比与结构留白（保留 yuansu findings[0] 精确契约）
  const cards = [tarotData.cards[0]!, tarotData.cards[22]!, tarotData.cards[23]!].map((c, idx) => ({
    id: c.number,
    name: c.name,
    position: `P${idx + 1}`,
    reversed: false,
    element: c.element,
  }));
  const tarotEvals = evaluateTarotSchoolAlgorithms({ spreadName: '圣三角', cards }, ['yuansu', 'rws', 'marseille']);
  assert.equal(tarotEvals[0]!.findings[0], '元素分布：风1张、火2张');
  assert.match(tarotEvals[0]!.findings.join('\n'), /大牌占比：1\/3（33%）/);
  assert.match(tarotEvals[0]!.findings.join('\n'), /结构留白：.*缺水.*缺土/);

  // 5. 雷诺曼：大桌36张中心定调与闭环宫位链
  const gtCards = lenormandData.cards.slice(0, 36).map((c, idx) => ({
    id: c.id,
    name: c.name,
    position: `第${idx + 1}宫`,
    house: lenormandData.cards[idx]!.name,
    row: Math.floor(idx / 9) + 1,
    column: (idx % 9) + 1,
  }));
  const lenEvals = evaluateLenormandSchoolAlgorithms({ spreadType: 'grandTableau', cards: gtCards }, 10, ['eventline', 'significator']);
  assert.match(lenEvals[0]!.findings.join('\n'), /大桌中心定调（9x4）/);
  assert.match(lenEvals[0]!.findings.join('\n'), /闭环宫位链：.*自闭环/);

  // 6. 卢恩：光火交互（Sowilo 光/火 + Isa 冰）
  const sowilo = RUNE_MAP.get('sowilo')!;
  const isa = RUNE_MAP.get('isa')!;
  const runesEvals = evaluateRunesSchoolAlgorithms(
    {
      spreadNameZh: '双符对照',
      allowReversed: false,
      drawn: [
        { positionName: '核心', reversed: false, rune: sowilo },
        { positionName: '阻力', reversed: false, rune: isa },
      ],
    },
    ['elder-futhark', 'aettir'],
  );
  assert.match(runesEvals[0]!.findings.join('\n'), /元素与光火交互：光火遇冰\/水/);
  assert.match(runesEvals[1]!.findings.join('\n'), /元素与光火交互：光火遇冰\/水/);

  // 7. 小六壬：三宫生克链与主占神煞方位
  const xlr = await calculate('xiaoliuren', { question: '出行', divinationTime });
  const xlrEvals = evaluateXiaoliurenSchoolAlgorithms(xlr.data as any, ['shunshu', 'gongjue', 'daoliu']);
  assert.match(formatSchoolAlgorithmSection(xlrEvals), /主占时宫神煞方位：/);
});

describe('eastern school depth', () => {
  const birth = { year: 1990, month: 5, day: 15, clock: { kind: 'exact', hour: 14, minute: 30, second: 0 }, timezone: 8 } as const;
  const lifetimeBirth = { year: 1990, month: 5, day: 15, hour: 14, minute: 30, second: 0, timezone: 8 };
  const referenceTime = '2030-06-15T04:00:00Z';
  const divinationTime = '2026-11-19T14:30:00+08:00';

  test('三合、半合与拱合分型，运势权重有别，神煞保留辛文昌与庚天乙异文', () => {
    assert.deepEqual(classifySanheRelation(['申', '子', '辰']), { kind: '全三合', element: '水', bureau: '水局' });
    assert.equal(classifySanheRelation(['子', '申', '申'])?.kind, '生旺半合');
    assert.equal(classifySanheRelation(['辰', '子'])?.kind, '旺墓半合');
    for (const [outer, end] of [['申', '辰'], ['亥', '未'], ['寅', '戌'], ['巳', '丑']]) {
      const pair = [outer, end];
      assert.equal(classifySanheRelation(pair)?.kind, '拱合');
      assert.equal(isHalfSanhe(pair), null);
      assert.equal(isHalfSanhe(pair, { allowGongHe: true }), classifySanheRelation(pair)?.bureau);
    }
    assert.ok(scoreDayMonthBranchRelation('申', '子').delta > scoreDayMonthBranchRelation('申', '辰').delta);
    assert.equal(tianyiBranches('庚'), '丑未');
    assert.equal(tianyiBranches('庚', 'classical-geng-yinwu'), '寅午');
    assert.equal(wenchangBranch('辛'), '子');
    assert.equal(wenchangBranch('辛', 'qizheng-xin-xu'), '戌');
    assert.equal(SANHE_SHENSHA.申?.yima, '寅');
    assert.equal(getElementLifeStage('土', '申', 'follow-water'), '长生');
  });

  test('紫微实盘可追溯本命飞化与大限流年各自宫名', async () => {
    const first = await calculate('ziwei', { birth, gender: 'male', referenceTime, question: '飞星运限' });
    const second = await calculate('ziwei', { birth: { ...birth, day: 16 }, gender: 'male', referenceTime, question: '飞星运限' });
    assert.ok('natal' in first.data && 'natal' in second.data);
    const [a] = evaluateZiweiSchoolAlgorithms(first.data, ['feixing']);
    const [b] = evaluateZiweiSchoolAlgorithms(second.data, ['feixing']);
    const facts = a.findings.join('\n');
    const self = first.data.natal.palaces.flatMap((p) => p.flyingTransformations).find((f) => f.relation === 'self');
    const lu = first.data.reference?.layers.decadal.mutagenPlacements.find((f) => f.mutagen === '禄');
    assert.ok(self && facts.includes('离心自化' + self.mutagen + '(' + self.star + ')'));
    assert.match(facts, /入对宫.+向心冲照/);
    assert.match(facts, /核心三方禄忌飞向：.+化[禄忌]入/);
    assert.ok(lu && facts.includes('大限禄入' + lu.natalPalace + '（限' + lu.scopePalace + '）'));
    assert.notEqual(a.structuredVerdict?.score, b.structuredVerdict?.score);
  });

  test('六爻用神两现优先动爻，世应仍取实际世爻，复问拒绝改爻', async () => {
    const result = await calculate('liuyao', {
      question: '事业如何', divinationTime,
      liuyao: { method: 'manual', yaos: [7, 8, 9, 7, 6, 6] },
      prompt: { schools: ['zengshanbuyi', 'huozhulin'] },
    });
    const refs = result.data.evidenceAnalysis.selectedCandidate?.references ?? [];
    assert.deepEqual(refs.map((ref) => ref.position), [2, 6]);
    assert.match(result.prompt.text, /主用官鬼（第6爻/);
    assert.match(result.prompt.text, /世爻第5爻.+应爻第2爻.+应生世/);
    const saved = JSON.parse(JSON.stringify(result));
    delete saved.data.evidenceAnalysis;
    const next = await reprompt({ method: 'liuyao', result: saved, question: '事业如何', prompt: { schools: ['zengshanbuyi'] } });
    assert.match(next.prompt.text, /主用官鬼（第6爻/);
    saved.data.yaosDetail[4].isWorld = false;
    await assert.rejects(() => reprompt({ method: 'liuyao', result: saved, question: '事业如何' }), /不一致/);
  });

  test('梅花月令使用实盘旺衰，候选应期附先天数、主变窗口及互卦转折', async () => {
    const { data, prompt } = await calculate('meihua', {
      question: '求财时机', divinationTime, meihua: { method: 'number', number: 46 },
    });
    const score = (season?: '旺' | '死') => evaluateMeihuaSchoolAlgorithms({
      ...data, analysis: { ...data.analysis, tiSeasonState: season },
    }, ['tiyong'])[0].structuredVerdict!.score!;
    assert.equal(score('旺') - score(), 8);
    assert.equal(score() - score('死'), 8);
    const triggers = data.evidenceAnalysis.candidateTriggers;
    assert.ok(triggers.some((trigger) => trigger.kind === '先天卦气' && trigger.trigram === data.tiGua.name));
    assert.ok(triggers.some((trigger) => trigger.kind === '用卦当令' && trigger.stage === '变卦' && trigger.branches.length));
    assert.ok(triggers.some((trigger) => trigger.kind === '互卦转折'));
    assert.match(prompt.text, /【应期条件】/);
    assert.ok(Array.isArray(data.analysis.yingQi));
  });

  test('奇门按吉凶格净值评分，事项宫应期候选含冲合、制约与马星', async () => {
    const result = await calculate('qimen', { question: '求财如何', divinationTime });
    assert.ok('jiuGongGe' in result.data);
    const chart = result.data;
    const pattern = { name: '飞鸟跌穴', summary: '测例', palaces: [2], type: 'good' as const };
    const compare = (classicPatterns: typeof chart.classicPatterns, patternTags: string[] = []) =>
      evaluateQimenSchoolAlgorithms({ ...chart, classicPatterns, patternTags }, ['geju'])[0].structuredVerdict!;
    assert.ok(compare([pattern]).score! > compare([{ ...pattern, name: '荧入太白', type: 'bad' }]).score!);
    assert.equal(compare([]).score, compare([], ['青龙逃走']).score);
    assert.equal(stemTombs.辛.palace, 8);
    assert.equal(stemTombs.乙.palace, 2);
    assert.equal(QIMEN_PUNISHMENTS.辛, 9);
    assert.equal(chart.jiuGongGe[1].element, QIMEN_PALACE_ELEMENTS[2]);
    const timing = estimateYingQi({
      isYangDun: chart.isYangDun, zhiFuLandingPalace: 8, zhiShiLandingPalace: 2,
      isFuyin: false, isFanyin: false, hasHorse: true, hasVoid: true, classicPatterns: [], voidBranches: [],
    }, {
      chart: { ...chart, voidPalaces: [{ branch: '未', palace: 2, name: '坤二宫' }] },
      yongShenPalace: 2,
    });
    for (const kind of ['用神冲合', '填实', '冲空', '冲墓', '值使宫数', '马星冲动']) {
      assert.ok(timing.candidateTriggers.some((candidate) => candidate.kind === kind), kind);
    }
    assert.match(timing.boundary, /不据此确定应验时间/);
    assert.ok(chart.evidenceAnalysis?.candidateTriggers?.some((candidate) => candidate.kind === '用神冲合'));
    assert.match(result.prompt.text, /【应期条件】/);
  });

  test('七政与太乙各流派据实产生不同的结构化裁定', async () => {
    const qz = await calculate('qizheng', {
      question: '行限', birth: { ...lifetimeBirth, latitude: 39.9, longitude: 116.4 },
      gender: 'male', flow: { kind: 'instant', at: referenceTime }, prompt: { schools: ['guolao', 'qintang'] },
    });
    const [guolao, qintang] = evaluateQizhengSchoolAlgorithms(qz.data, ['guolao', 'qintang']);
    assert.match(guolao.findings.join(' '), /十干化曜.+当前行限/);
    assert.match(qintang.findings.join(' '), /度主.+命度同宫、三方与对照/);
    assert.notEqual(guolao.structuredVerdict?.primaryFocus, qintang.structuredVerdict?.primaryFocus);
    const ty = await calculate('taiyi', { question: '主客筹算', taiyi: { scope: 'year', year: 2025 } });
    assert.ok('chart' in ty.data);
    const taiyi = ty.data.chart;
    const [zhuke, gongwei, jisuan] = evaluateTaiyiSchoolAlgorithms(taiyi, ['zhuke', 'gongwei', 'jisuan']);
    assert.equal(zhuke.structuredVerdict?.stance, taiyi.adjudication.outcome);
    assert.ok(gongwei.findings[0].includes(taiyi.conditions.threeGates.directGate));
    assert.match(jisuan.findings.join(' '), /余数.+阴阳配算/);
  });

  test('同瞬八字与紫微对照禄忌实证，八字与奇门校准大运，命录读真实宫主', async () => {
    const combined = await calculate('bazi-ziwei', { birth, referenceTime, gender: 'male', question: '同瞬行运' });
    const timing = combined.data.corroboration?.timing;
    assert.equal(timing?.timestamp, Date.parse(referenceTime));
    assert.match(timing?.triggerText ?? '', /墓库|反吟|冲本命/);
    assert.ok(timing?.comparisons.some((item) => item.label === '双禄叠加'));
    assert.ok(timing?.comparisons.some((item) => item.label === '双忌叠冲'));
    const { bazi, ziwei } = combined.data.charts;
    assert.ok('natal' in ziwei && ziwei.reference);
    assert.equal(evaluateBaziZiweiTiming(bazi, { ...ziwei, reference: { ...ziwei.reference, utcTimestamp: 0 } }), undefined);
    const saved = JSON.parse(JSON.stringify(combined));
    delete saved.data.corroboration.timing;
    assert.match((await reprompt({ method: 'bazi-ziwei', result: combined, question: '再看行运' })).prompt.text, /同瞬岁运/);
    saved.data.corroboration.timing = { ...timing, timestamp: 0 };
    await assert.rejects(() => reprompt({ method: 'bazi-ziwei', result: saved, question: '再看行运' }), /不一致/);
    const qm = await calculate('qimen-lifetime', {
      birth: lifetimeBirth, gender: 'male', stagePolicy: { model: 'decadalGanzhi' }, question: '行运',
    });
    const pairs = evaluateHecanCorroborations({
      computedSystems: ['bazi', 'qimen-lifetime'], computedMap: {
        bazi: { systemId: 'bazi', payload: {}, result: { ...combined, data: bazi } },
        'qimen-lifetime': { systemId: 'qimen-lifetime', payload: {}, result: qm },
      },
    }).pairedCorroborations;
    const pair = pairs.find((item) => item.id === 'bazi-qimen');
    assert.ok(pair?.items.find((item) => item.topic === '日干与年干天盘宫格制约')?.signals.length);
    assert.equal(pair?.items.find((item) => item.topic === '同瞬大运干支与落宫')?.kind, 'corroboration');
    const minglu = await calculate('minglu', {
      birth, referenceTime, gender: 'male', question: '事业财运与婚姻',
      location: { latitude: 39.9, longitude: 116.4 }, include: { qizheng: true, qimenLifetime: true },
    });
    const dims = minglu.data.crossSynthesis.dimensions;
    assert.match(dims.find((dim) => dim.id === 'career-wealth')?.qizhengFocus ?? '', /官禄.+宫）主.+守宫.+财帛.+宫）主/);
    assert.match(dims.find((dim) => dim.id === 'relationships')?.qizhengFocus ?? '', /妻妾.+宫）主/);
    assert.match(dims.find((dim) => dim.id === 'timing')?.qimenFocus ?? '', /中年阶段.+庚戌流年太岁落乾六宫/);
    const tampered = structuredClone(minglu);
    tampered.data.qimenLifetime!.stages[1].supportFacts.push('伪造');
    await assert.rejects(() => reprompt({ method: 'minglu', result: tampered, question: '复核' }), /不一致/);
  });
});

test('紫微斗数四流派深度推演：三合强弱救应、飞星离心向心、钦天我他宫与运限叠宫，且无待核占位', async () => {
  const result = await ziweiIndependent({
    birth: {
      year: 1992,
      month: 8,
      day: 15,
      calendar: 'solar',
      timezone: 8,
      clock: { kind: 'exact', hour: 10, minute: 30, second: 0 },
    },
    gender: 'male',
    referenceTime: '2026-06-15T10:00:00+08:00',
    question: '综合评估事业与财运结构及流年走势',
    prompt: {
      schools: ['sanhe', 'feixing', 'sihua', 'zhongzhou'],
      scope: 'full',
    },
  });

  assert.ok(!('unknown' in result.data));
  const evals = evaluateZiweiSchoolAlgorithms(result.data, ['sanhe', 'feixing', 'sihua', 'zhongzhou']);
  assert.equal(evals.length, 4);

  const sanhe = evals.find((e) => e.school === 'sanhe')!;
  assert.ok(sanhe.findings.some((f) => f.includes('吉煞与四化配置')));
  assert.ok(sanhe.findings.some((f) => f.includes('成败裁定')));
  assert.ok(sanhe.findings.some((f) => f.includes('运限叠宫裁定')));

  const feixing = evals.find((e) => e.school === 'feixing')!;
  assert.ok(feixing.findings.some((f) => f.includes('离心自化')));
  assert.ok(feixing.findings.some((f) => f.includes('对宫冲照（向心）')));
  assert.ok(feixing.findings.some((f) => f.includes('飞星裁定')));
  assert.ok(feixing.findings.some((f) => f.includes('运限叠宫飞化')));

  const sihua = evals.find((e) => e.school === 'sihua')!;
  assert.ok(sihua.findings.some((f) => f.includes('我宫') && f.includes('他宫')));
  assert.ok(sihua.findings.some((f) => f.includes('四化裁定')));

  const zhongzhou = evals.find((e) => e.school === 'zhongzhou')!;
  assert.ok(zhongzhou.findings.some((f) => f.includes('邻宫夹辅')));
  assert.ok(zhongzhou.findings.some((f) => f.includes('运限叠宫')));

  const rendered = formatSchoolAlgorithmSection(evals);
  assert.doesNotMatch(rendered, /待核|待判/);
});

test('奇门遁甲三流派深度推演：盘式、值符值使、日干时干生克、门迫击刑入墓空亡与应期指向', async () => {
  const result = await qimen(
    {
      datetime: '2026-06-15T10:30:00+08:00',
      qimen: { method: 'zhuanpan', scope: 'hour', juMethod: 'chaibu' },
      question: '此次合作推进是否顺利？',
      prompt: { schools: ['gongwei', 'geju', 'zhuke'] },
    },
    '2026-06-15T10:30:00+08:00',
  );

  assert.ok(!('kind' in result.data));
  const evals = evaluateQimenSchoolAlgorithms(result.data, ['gongwei', 'geju', 'zhuke']);
  assert.equal(evals.length, 3);

  const gongwei = evals.find((e) => e.school === 'gongwei')!;
  assert.ok(gongwei.findings.some((f) => f.includes('转盘法')));
  assert.ok(gongwei.findings.some((f) => f.includes('日干') && f.includes('时干')));
  assert.ok(gongwei.findings.some((f) => f.includes('成败裁定') && f.includes('应期指向')));

  const geju = evals.find((e) => e.school === 'geju')!;
  assert.ok(geju.findings.some((f) => f.includes('关键弊病核验')));

  const zhuke = evals.find((e) => e.school === 'zhuke')!;
  assert.ok(zhuke.findings.some((f) => f.includes('值符') && f.includes('值使')));

  const rendered = formatSchoolAlgorithmSection(evals);
  assert.doesNotMatch(rendered, /待核|待判/);
});

test('六爻《增删卜易》深化推演：月建日辰生克冲合、动变回头生克/进退、暗动日破旬空与吉凶应期', async () => {
  const result = await liuyao(
    {
      datetime: '2026-06-15T10:30:00+08:00',
      liuyao: { method: 'manual', yaos: [7, 8, 9, 7, 6, 8], usefulGodRelative: '妻财' },
      question: '这笔投资近期能否见利？',
      prompt: { schools: ['zengshanbuyi', 'bushizhengzong', 'huozhulin'] },
    },
    '2026-06-15T10:30:00+08:00',
  );

  assert.ok(!('kind' in result.data));
  const algos = result.data.evidenceAnalysis?.schoolAlgorithms ?? [];
  assert.equal(algos.length, 3);

  const zengshan = algos.find((a) => a.school === 'zengshanbuyi')!;
  assert.ok(zengshan.findings.some((f) => f.includes('月建') && f.includes('日辰')));
  assert.ok(zengshan.findings.some((f) => f.includes('动变')));
  assert.ok(zengshan.findings.some((f) => f.includes('吉凶倾向') && f.includes('应期条件')));
  assert.doesNotMatch(result.prompt.text, /待核实|待核|待判/);
});

test('大六壬与梅花易数流派深度推演：三传初末走势、体用生克比和与互变转折', async () => {
  const lr = await liuren(
    {
      datetime: '2026-06-15T10:30:00+08:00',
      question: '此事后续发展如何？',
      prompt: { schools: ['keti', 'bifafu', 'leishen'] },
    },
    '2026-06-15T10:30:00+08:00',
  );
  assert.ok(!('kind' in lr.data));
  const lrEvals = evaluateLiurenSchoolAlgorithms(lr.data, ['keti', 'bifafu', 'leishen']);
  assert.equal(lrEvals.length, 3);
  assert.ok(lrEvals[0].findings.some((f) => f.includes('初末走势')));
  assert.ok(lrEvals[0].findings.some((f) => f.includes('断语要点')));
  assert.ok(lrEvals[1].findings.some((f) => f.includes('干上') && f.includes('支上')));
  assert.ok(lrEvals[2].findings.some((f) => f.includes('三传天将权重')));

  const mh = await meihua(
    {
      datetime: '2026-06-15T10:30:00+08:00',
      meihua: { method: 'time' },
      question: '项目能否按期落地？',
      prompt: { schools: ['tiyong', 'xiangshu', 'yaoci'] },
    },
    '2026-06-15T10:30:00+08:00',
  );
  const mhEvals = evaluateMeihuaSchoolAlgorithms(mh.data, ['tiyong', 'xiangshu', 'yaoci']);
  assert.equal(mhEvals.length, 3);
  assert.ok(mhEvals[0].findings.some((f) => f.includes('过程与终局') && f.includes('互卦')));
  assert.ok(mhEvals[0].findings.some((f) => f.includes('综合裁定')));
  assert.ok(mhEvals[1].findings.some((f) => f.includes('转折要点')));
  assert.ok(mhEvals[2].findings.some((f) => f.includes('动变指向')));
});

test('太乙与塔罗流派兜底不再输出待核', () => {
  const taiyiText = formatSchoolAlgorithmSection(
    evaluateTaiyiSchoolAlgorithms(generateTaiyi({ scope: 'year', year: 2025 }), ['gongwei']),
  );
  const tarotText = formatSchoolAlgorithmSection(
    evaluateTarotSchoolAlgorithms({ spreadName: '三牌阵', cards: [] }, ['yuansu']),
  );
  assert.doesNotMatch(taiyiText, /待核|待判/);
  assert.doesNotMatch(tarotText, /待核|待判/);
});
