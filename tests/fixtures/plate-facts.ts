import assert from 'node:assert/strict';
import type { MethodDataMap } from '../../src/calculate';
import type { Method } from '../../src/method-meta';

// 核对可追溯的盘面事实，不用摘要或原提示词充当期望结果。
export const facts: { [M in Method]: (data: MethodDataMap[M]) => string[] } = {
  instant(d) {
    assert.ok(d.ziwei);
    return [d.ziwei.chineseDate, '命宫' + d.ziwei.soulBranch, d.ziwei.fiveElementsClass];
  },
  'random-divination'(d) {
    assert.equal(d.selectedMethod, d.result.method);
    const chart = d.result.data as MethodDataMap['liuyao'];
    assert.ok('originalName' in chart && chart.changedName);
    return [chart.originalName, chart.changedName];
  },
  calendar(d) {
    assert.equal(d.result.kind, 'solar-term');
    return d.result.terms.flatMap(t => [t.name, t.targetLongitudeDegrees + '°',
      new Date(t.utcTimestamp + 8 * 3600000).toISOString().slice(0, 19).replace('T', ' ')]);
  },
  zhouyi(d) {
    assert.equal(d.result.kind, 'hexagram');
    const h = d.result.hexagram;
    return ['第' + h.id + '卦', h.name, '上卦' + h.upper, '下卦' + h.lower];
  },
  'number-energy': d => [d.energySequence, ...d.energyPairs.map(p => p.pair + '：' + p.name)],
  'character-query'(d) {
    assert.ok('characters' in d.result);
    return d.result.characters.flatMap(c => ['【' + c.char + '】', '康熙笔画' + c.detail!.kangxiStrokes]);
  },
  'chinese-name': d => [d.input.fullName, d.analysis.sancai.combo, '总格：' + d.analysis.rawGrids.zong],
  'chinese-naming': d => d.candidates.flatMap(c => [c.fullName, c.analysis.sancai.combo]),
  'bazi-reverse': d => [Object.values(d.input.pillars).join(' '), d.candidates[0].start, d.candidates.at(-1)!.end],
  tarot: d => d.cards.flatMap(c => [c.position, c.name + (c.reversed ? '（逆位）' : '（正位）')]),
  lenormand: d => d.cards.flatMap(c => [c.position, c.name + '（#' + c.id + '）']),
  xiaoliuren(d) {
    assert.ok('sequence' in d);
    return ['月宫（初/起因）：' + d.sequence.month.name, '日宫（中/过程）：' + d.sequence.day.name,
      '时宫（末/主占）：' + d.primary.name, d.calculation.dayBoundary];
  },
  ssgw: d => ['第' + d.number + '签', d.title],
  'sanshan-shengbei': d => ['第' + d.base.juNumber + '局', '第' + d.target.juNumber + '局', d.target.tripod.name],
  zhuge(d) {
    assert.ok('digits' in d && 'chars' in d && 'strokes' in d);
    return ['第' + d.number + '签', ...d.chars.map((c, i) => c + '(康熙' + d.strokes[i] + '画→' + d.digits[i])];
  },
  runes: d => d.drawn.map(x => x.rune.symbol + x.rune.nameOldNorse),
  'ziwei-cards': d => [d.siHuaStem + '干四化', ...d.drawn.map(x => x.card.nameZh)],
  yapai: d => ['总' + d.totalPips + '点', '红' + d.redPips + '/黑' + d.blackPips, ...d.groups.map(g => g.result.nameZh)],
  horary: d => [d.asc!.formattedDeg, d.mc!.formattedDeg, '第' + d.quesitedHouse + '宫'],
  'wuyun-liuqi': ({ chart }) => [chart.annualMovement.element + chart.annualMovement.strength,
    chart.sitian.name + '司天', chart.zaiquan.name + '在泉'],
  'huangji-jingshi'(d) {
    assert.ok('chart' in d);
    const h = d.chart.forecast!.hexagrams;
    return [h.annual.name, h.annual.ganzhi, h.decade.hexagram.name, h.sixtyYear.hexagram.name];
  },
  jinkoujue(d) {
    assert.ok('positions' in d);
    return ['人元' + d.positions.renYuan.stem, '将神' + d.positions.jiangShen.stem + d.positions.jiangShen.branch,
      '地分' + d.diFenBranch, '以' + d.yinYangUse.usePosition + '发用'];
  },
  liuren(d) {
    assert.ok('threeTransmissions' in d && d.transmissionRule);
    return [d.transmissionRule, ...d.threeTransmissions.map(t => t.stage + t.branch + '乘' + t.god)];
  },
  meihua(d) {
    assert.ok('originalName' in d);
    return [d.originalName, d.interName, d.changedName, '第' + d.movingYao.position + '爻动', d.analysis.timelineTrend.trend];
  },
  liuyao(d) {
    assert.ok('originalName' in d && d.changedName);
    return [d.originalName, d.changedName, ...d.worldAndResponse.flatMap((r, i) => r ? [r + (i + 1) + d.sixRelatives[i] + d.najiaDizhi[i] + d.wuxing[i]] : [])];
  },
  taiyi(d) {
    assert.ok('chart' in d);
    const c = d.chart;
    return [c.yinYang + c.bureau + '局', '主算' + c.lordCount, '客算' + c.guestCount, '定算' + c.setCount];
  },
  qimen(d) {
    assert.ok('juShu' in d);
    return [(d.isYangDun ? '阳遁' : '阴遁') + d.juShu + '局', '值符 ' + d.zhiFu, '值使 ' + d.zhiShi];
  },
  'qimen-lifetime': ({ baseChart: c }) => [Object.values(c.ganzhi).join(' '), '值符' + c.zhiFu, '值使' + c.zhiShi],
  bazi(d) {
    assert.ok(d.chart);
    return [d.chart.pillars.day.ganZhi, d.chart.strength.status, d.chart.ordinaryPattern.candidate];
  },
  'bazi-synastry': d => [d.charts.person1, d.charts.person2].map(c => '日柱' + c!.pillars.day.ganZhi),
  bazhai: d => d.comparisons.map(c => c.sitMountain + '山' + c.houseGua + '宅'),
  xuankong: d => d.charts.flatMap(c => [c.period.yun + '运', c.sitMountain + '山' + c.facingMountain + '向', c.formation]),
  residential: d => d.xuankong!.charts.flatMap(c => [c.period.yun + '运', c.sitMountain + '山' + c.facingMountain + '向', c.formation]),
  almanac: d => d.days.flatMap(day => [day.date, day.ganzhi.day + '日', day.dayOfficer + '日', day.twelveStar]),
  qizheng: d => ['命主' + d.mingZhu, '命度' + d.mingDu.xiu + '宿', ...d.stars.slice(0, 2).map(s => s.name + '：' + s.xiu + '宿')],
  'qizheng-range': d => ['共 ' + d.range.totalSeconds + ' 秒',
    ...d.branches.map((b, i) => `分支${i + 1}(${b.startIndex}–${b.endIndex - 1}秒)`)],
  ziwei(d) {
    assert.ok('natal' in d);
    return [d.natal.chineseDate, '命宫' + d.natal.soulBranch, '身宫' + d.natal.bodyBranch, d.natal.fiveElementsClass];
  },
  'ziwei-synastry': d => [d.charts.person1, d.charts.person2].map(c => {
    assert.ok('natal' in c);
    return c.natal.chineseDate;
  }),
  'bazi-ziwei'(d) {
    assert.ok(d.charts.bazi.chart && 'natal' in d.charts.ziwei);
    return [d.charts.bazi.chart.strength.status, '命宫' + d.charts.ziwei.natal.soulBranch, d.charts.ziwei.natal.fiveElementsClass];
  },
  astrolabe: d => d.points.slice(0, 2).map(p => p.name + p.sign + p.degreeInSign.toFixed(2) + '°，第' + p.house + '宫'),
  'astrolabe-synastry': d => ['命中 ' + d.counts.matchedAspects + ' 条', '返回 ' + d.aspects.length + ' 条'],
  'astrolabe-range': d => ['共 ' + d.range.totalSeconds + ' 秒',
    ...d.branches.flatMap(b => [`第 ${b.startIndex} 至 ${b.endIndex - 1} 秒`, '太阳' + b.first.points[0].sign])],
  vedic: d => [d.grahas.moon.nakshatra.zhCN + '第' + d.grahas.moon.nakshatra.pada + '足',
    d.synastry!.totalScore + '/' + d.synastry!.maxScore + ' 分'],
  suyao: d => [d.person1.lunarMansion.fullName, d.person1.siderealMansion.fullName, d.synastry!.lunarRelation.relationType],
  'human-design': d => [d.type.nameZh, d.authority.nameZh, d.profile.code],
  maya: d => ['Kin ' + d.kin, d.fullName],
  minglu(d) {
    assert.ok(d.bazi.chart && d.ziwei && 'natal' in d.ziwei && d.astrolabe);
    return [d.bazi.chart.strength.status, '命宫' + d.ziwei.natal.soulBranch, '太阳' + d.astrolabe.points[0].sign];
  },
  fortune: d => [d.targetLabel, d.overview.overallTier, '综合分 ' + d.overview.overallScore, d.calendar.ganzhi.day],
};
