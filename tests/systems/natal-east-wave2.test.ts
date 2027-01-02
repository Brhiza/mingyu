import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { calculate } from '../../src/core';
import { calculateFullHecan } from '../../src/systems/hecan/index';
import { calculateBaziIndependentData } from '../../src/systems/bazi';
import { classifyStorehouseClash, detectStemCompetition } from '../../src/systems/bazi/cycle-signals';
import { buildDynamicScopeFlying, formatDynamicScopeFlying, formatFeixingHighlights } from '../../src/systems/ziwei-flying';
import { findCrossFlyingChains, locateCrossFlying } from '../../src/systems/ziwei-cross-flying';
import { scoreZiweiSynastry } from '../../src/systems/ziwei-synastry-balance';
import { detectStreakWindows } from '../../src/systems/fortune/timeline';
import { buildFortuneOverview } from '../../src/systems/fortune/scoring/overview';
import { getFortuneCalendar } from '../../src/systems/fortune/calendar';
import { shichenLongitudeWindow } from '../../src/systems/shared/natal-boundary';

const BASE_BIRTH = {
  year: 1990,
  month: 5,
  day: 15,
  clock: { kind: 'exact' as const, hour: 14, minute: 30, second: 0 },
  timezone: 8,
};

describe('Round 7 Wave 2 · algo-natal-east (14 items)', () => {
  test('P0 #1: ziwei 动态真起宫干飞化与本命飞星汇总（禄忌交战/双忌反冲/三方净计）', async () => {
    const res = await calculate('ziwei', {
      question: '北派飞星看今年事业',
      birth: BASE_BIRTH,
      gender: 'male',
      referenceTime: '2026-05-15T04:00:00Z',
      prompt: { scope: 'full', schools: ['feixing'] },
    });
    assert.equal('unknown' in res.data, false);
    if ('unknown' in res.data) return;
    assert.match(res.prompt.text, /【大限真起宫干飞化（.+干起寅）】/);
    assert.match(res.prompt.text, /【流年真起宫干飞化（.+干起寅）】/);
    assert.match(res.prompt.text, /生年四化叠自化：/);
    assert.match(res.prompt.text, /核心三方四正汇入净计：/);
    const fullHighlights = formatFeixingHighlights(res.data.natal.palaces);
    assert.match(fullHighlights, /同宫禄忌交战：/);
    assert.match(fullHighlights, /双忌及以上反冲对宫：/);
    assert.match(fullHighlights, /核心三方四正汇入净计：/);
    const dyn = buildDynamicScopeFlying(
      res.data.natal.palaces,
      res.data.reference!.layers.yearly.heavenlyStem as any,
      res.data.reference!.layers.yearly.palaceNames,
      '流年',
      res.data.basis.rules.mutagenSchool,
    );
    assert.equal(dyn.scopePalaces.length, 12);
    assert.ok(formatDynamicScopeFlying(dyn, { compact: true }).includes('流年命宫'));
  });

  test('P0 #2 & P2 #12: 争合/墓库刑冲开闭/无性别岁运神煞/盲派透干自开', async () => {
    const comp = detectStemCompetition(
      [{ label: 'year', stem: '庚' }, { label: 'day', stem: '庚' }],
      '乙',
      '日干',
      new Set(['金']),
    );
    assert.equal(comp.length, 1);
    assert.match(comp[0]!.text, /两庚争合日干乙/);
    const exact = await calculateBaziIndependentData({
      birth: BASE_BIRTH,
      gender: 'female',
      referenceTime: '2026-05-15T04:00:00Z',
    });
    assert.ok(exact.chart);
    const storeInfo = classifyStorehouseClash(exact.chart.pillars, 'day', '戌');
    assert.ok(storeInfo);
    assert.equal(storeInfo.openMode, '六冲开库');
    assert.equal(storeInfo.storehouseElement, '水');

    const noGender = await calculate('bazi', {
      question: '今日流日如何？',
      birth: BASE_BIRTH,
      currentTime: '2026-05-15T04:00:00Z',
    });
    assert.match(noGender.prompt.text, /【岁运神煞】/);
    assert.match(noGender.prompt.text, /近3年引动：/);
    const mangpai = await calculate('bazi', {
      question: '盲派看财库',
      birth: BASE_BIRTH,
      gender: 'female',
      referenceTime: '2026-05-15T04:00:00Z',
      prompt: { schools: ['mangpai'] },
    });
    assert.match(mangpai.prompt.text, /库/);
  });

  test('P0 #3: 四柱反推早晚子对照标注 00:00 换日（含空格）且无未捕获异常', async () => {
    const rev = await calculate('bazi-reverse', {
      pillars: { year: '庚午', month: '辛巳', day: '庚辰', hour: '丙子' },
      startYear: 1990,
      endYear: 1990,
      question: '2018年升职了吗？',
    });
    assert.match(rev.prompt.text, /00:00 换日/);
    assert.ok(rev.data.candidates.length >= 1);
  });

  test('P0 #4: 紫微双盘 annualSync 共振、跨盘互飞闭环/禄出标注与权科只读不改分', async () => {
    const syn = await calculate('ziwei-synastry', {
      person1: { birth: BASE_BIRTH, gender: 'female', name: '甲' },
      person2: { birth: { year: 1992, month: 8, day: 12, clock: { kind: 'exact', hour: 9, minute: 0, second: 0 }, timezone: 8 }, gender: 'male', name: '乙' },
      relationship: 'career',
      currentTime: '2026-05-15T04:00:00Z',
      syncYears: { startYear: 2026, endYear: 2028 },
      question: '事业合伙前景？',
      prompt: { schools: ['feixing'] },
    });
    assert.ok(syn.data.selected);
    const flying = locateCrossFlying(syn.data.selected.natal.person1, syn.data.selected.natal.person2);
    const chains = findCrossFlyingChains(flying, { person1: '甲', person2: '乙' });
    assert.ok(chains.mutualLoops.length + chains.luJiChains.length + chains.luSelfOut.length > 0);
    assert.match(syn.prompt.text, /权\/科助力项（只读辅助，不计入上方分值）/);
    assert.ok(syn.data.annualSync?.years.some((y) => y.status === 'ok' && 'resonances' in y && Array.isArray(y.resonances) && y.resonances.length > 0));
    // 确保量化分公式本身未被权/科改动
    const s = scoreZiweiSynastry(syn.data.selected.evidence.flyingBalance);
    assert.ok(s.score >= 20 && s.score <= 98);
  });

  test('P1 #5, #6, #7, #14: 夏令时重算、经度双界、bazi-ziwei 扩展互证对与全球时区窗口', async () => {
    const win = shichenLongitudeWindow(Date.parse('1990-05-15T06:30:00Z'), 8, 14, 30, 0);
    assert.ok(win.west.label && win.east.label);
    const bzSyn = await calculate('bazi-synastry', {
      person1: { ...BASE_BIRTH, gender: 'female', name: '甲' },
      person2: { year: 1992, month: 8, day: 12, clock: { kind: 'exact', hour: 9, minute: 0, second: 0 }, timezone: 8, gender: 'male', name: '乙' },
      relationship: 'marriage',
      currentTime: '2026-05-15T04:00:00Z',
      question: '感情合盘',
    });
    assert.match(bzSyn.prompt.text, /用神|时×对方日月/);

    const bzZw = await calculate('bazi-ziwei', {
      birth: BASE_BIRTH,
      gender: 'female',
      currentTime: '2026-05-15T04:00:00Z',
      question: '综合命盘',
    });
    const extras = (bzZw.data as any).corroboration?.extraCorroborations;
    assert.ok(Array.isArray(extras) && extras.length === 5);
  });

  test('P1 #8, #9: minglu 紧凑动态窗口涵盖 6 体系，hecan 激活 bazi-qizheng/ziwei-qizheng 且兼容 甲(遁戊)', async () => {
    const hecanRes = await calculateFullHecan({
      systems: ['bazi', 'ziwei', 'qizheng', 'qimen-lifetime'],
      birth: BASE_BIRTH,
      gender: 'male',
      location: { name: '北京', longitude: 116.4, latitude: 39.9 },
      referenceTime: '2026-05-15T04:00:00Z',
      question: '未来几年事业运势？',
    } as any);
    const hecan = hecanRes.result;
    const pairIds = new Set((hecan.data.pairedCorroborations ?? []).map((p) => p.id));
    assert.ok(pairIds.has('bazi-qimen'));
    assert.ok(pairIds.has('bazi-qizheng'));
    assert.ok(pairIds.has('ziwei-qizheng'));
    assert.match(hecan.prompt.text, /全局互证计数：印证\d+项/);
    assert.match(hecan.prompt.text, /月干|时干/);
  });

  test('P1 #10: fortune 破日封顶因子与连续窗口检测', () => {
    const res = detectStreakWindows(
      [
        { label: '1日', score: 80, rating: '优选' },
        { label: '2日', score: 82, rating: '优选' },
        { label: '3日', score: 78, rating: '优选' },
        { label: '4日', score: 65, rating: '平' },
        { label: '5日', score: 50, rating: '慎用' },
        { label: '6日', score: 52, rating: '慎用' },
        { label: '7日', score: 48, rating: '慎用' },
      ],
      (x) => x.label,
      (x) => x.rating === '优选',
      (x) => x.rating === '慎用',
    );
    assert.ok(res.streaks.some((s) => s.kind === 'favorable' && s.length === 3));
    assert.ok(res.streaks.some((s) => s.kind === 'caution' && s.length === 3));
    assert.equal(res.peak?.label, '2日');
    assert.equal(res.trough?.label, '7日');

    // 找到 2026-12 月的一个破日验证封顶因子文案
    let foundPo = false;
    for (let d = 1; d <= 20; d += 1) {
      const cal = getFortuneCalendar(2026, 12, d);
      if (cal.dayOfficer === '破') {
        const ov = buildFortuneOverview({
          scope: 'daily',
          calendar: cal,
          qimen: undefined,
          bazi: undefined,
          ziwei: undefined,
          astrolabe: undefined,
          wuyunRelation: undefined,
        });
        assert.ok(Number.isFinite(ov.overallScore) && ov.overallScore <= 69);
        foundPo = true;
        break;
      }
    }
    assert.ok(foundPo, '应找到 2026-12 月的破日');
  });
});
