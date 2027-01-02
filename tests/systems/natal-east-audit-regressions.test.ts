import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { buildSchoolChart, climateRules, evaluateChart } from '../fixtures/bazi';
import { buildPatternRelations } from '../../src/systems/bazi/pattern-relations';
import { evaluateTaiyiSchoolAlgorithms } from '../../src/systems/school-algorithms';
import { generateTaiyi } from '../../src/systems/taiyi/chart';
import { calculateDecadalRange, calculateDecadalTimeline } from '../../src/systems/luck';
import { getSolarTermBoundaries } from '../../src/systems/calendar';
import { evaluateXinpaiFacts } from '../../src/systems/bazi/school-xinpai';
import { noblemanDayNightRange } from '../../src/systems/nobleman-day-night';
import { buildDayPeriodRhythm } from '../../src/systems/fortune/scenarios';
import { pairedAgeAnchor } from '../../src/systems/shared/natal-age';
import { HEAVENLY_STEMS } from '../../src/systems/ganzhi-foundation';
import { YANG_REN_GUANDAI } from '../../src/systems/shared/shensha-tables';
import { EARTHLY_BRANCHES } from '../../src/systems/ziwei/constants';
import { fixIndex } from '../../src/systems/ziwei/calendar';
import { getLuYangTuoMaIndex } from '../../src/systems/ziwei/stars';
import { buildClimateCandidates } from '../../src/systems/bazi/climate';
import { buildPillarFact } from '../../src/systems/bazi/pillars';
import { createUtcTimestamp } from '../../src/systems/shared/civil-time';

describe('natal-east audit regressions', () => {
  test('evaluateXinpaiFacts compares wuxing elements instead of ten-god labels for clarityProfile checks', () => {
    // 甲辰旬空寅卯：新派重算（年支子生扶/日支辰比和/月干丙/时干庚）
    // 明确测试 avoidControlStatus 与 truthStatus 与 primaryUnfavorableWuxing/primaryFavorableWuxing 的五行比较
    const chartSame = buildSchoolChart(
      { year: '甲子', month: '丙寅', day: '甲午', hour: '庚午' },
      '甲',
      { strengthStatus: '身强' },
    );
    // 甲午日旬空辰巳：月支寅未落空，仍判身强 -> xinpaiFavElements = ['火','土','金']
    const baseChart = chartSame;
    const chartReversedAvoid = {
      ...baseChart,
      usefulGod: {
        ...baseChart.usefulGod,
        useful: '比劫',
        avoid: '食伤',
        favorableWuxing: ['木', '水'],
        unfavorableWuxing: ['火', '土'],
        primaryFavorableWuxing: '木',
        primaryUnfavorableWuxing: '火',
        clarityProfile: {
          truthStatus: '虚浮无根' as const,
          clarityStatus: '微浊有救' as const,
          avoidControlStatus: '忌神受制' as const,
          primaryVisiblePillars: [],
          solidRootPositions: [],
          evidence: ['测试参验'],
          summary: '测试',
        },
      },
    };
    const reversed = evaluateXinpaiFacts(chartReversedAvoid);
    assert.ok(!reversed.structuredVerdict.favorableSignals.includes('原盘主忌神受制（参验）'));
    assert.ok(!reversed.structuredVerdict.riskSignals.includes('主用神虚浮无根待岁运引实'));

    const chartAligned = {
      ...baseChart,
      usefulGod: {
        ...chartReversedAvoid.usefulGod,
        useful: '正财',
        avoid: '印星',
        favorableWuxing: ['土', '金'],
        unfavorableWuxing: ['水', '木'],
        primaryFavorableWuxing: '土',
        primaryUnfavorableWuxing: '水',
      },
    };
    const aligned = evaluateXinpaiFacts(chartAligned);
    assert.ok(aligned.structuredVerdict.favorableSignals.includes('原盘主忌神受制（参验）'));
    assert.ok(aligned.structuredVerdict.riskSignals.includes('主用神虚浮无根待岁运引实'));
  });

  test('noblemanDayNightRange rejects invalid coordinates and non-finite bounds instead of looping', () => {
    const start = Date.UTC(2026, 5, 15, 0, 0, 0);
    const end = start + 3_600_000;
    assert.throws(() => noblemanDayNightRange(start, end, { dayNightMode: 'sunrise-sunset', latitude: NaN, longitude: 116 }));
    assert.throws(() => noblemanDayNightRange(start, end, { dayNightMode: 'sunrise-sunset', latitude: 95, longitude: 116 }));
    assert.throws(() => noblemanDayNightRange(start, end, { dayNightMode: 'sunrise-sunset', latitude: 39, longitude: 181 }));
    assert.throws(() => noblemanDayNightRange(NaN, end, { dayNightMode: 'sunrise-sunset', latitude: 39, longitude: 116 }));
  });

  test('calculateDecadalRange stays bounded across leap-year February 29 boundary instants', () => {
    const birth = createUtcTimestamp(1996, 1, 29, 4, 0, 0); // 1996-02-29 12:00 CST (leap day)
    const { active, next } = getSolarTermBoundaries(birth, 'jie');
    const liChun = { name: active!.term.getName(), timestamp: active!.utcTimestamp };
    const jingZhe = { name: next!.term.getName(), timestamp: next!.utcTimestamp };
    const single = calculateDecadalTimeline(birth, 'male', {
      yearStem: '丙',
      monthPillar: '庚寅',
      monthCommander: { previousJie: liChun, nextJie: jingZhe },
      fortuneRule: 'exact-3days',
    });
    const range = calculateDecadalRange(
      [{ startTimestamp: birth - 10_000, endTimestamp: birth + 10_000, monthCommander: { previousJie: liChun, nextJie: jingZhe } }],
      'male',
      { yearStem: '丙', monthPillar: '庚寅', fortuneRule: 'exact-3days' },
    );
    assert.equal(single.cycles.length, 12);
    assert.ok(range.cycles.every((c) => Number.isFinite(c.startTimestamp) && c.startTimestamp <= c.latestStartTimestamp && c.earliestEndTimestamp <= c.endTimestamp));
  });

  test('buildDayPeriodRhythm skips zero-duration period slices instead of emitting NaN', () => {
    const periods = buildDayPeriodRhythm([
      {
        name: '辰时',
        range: '07:00-09:00',
        shichenRange: '07:00-09:00',
        ganzhi: '戊辰',
        twelveStar: '司命',
        score: 72,
        rating: '平',
        note: '零时长边界',
        durationSeconds: 0,
      },
      {
        name: '巳时',
        range: '09:00-11:00',
        shichenRange: '09:00-11:00',
        ganzhi: '己巳',
        twelveStar: '青龙',
        score: 82,
        rating: '吉',
        note: '正常时段',
        durationSeconds: 0,
      },
    ]);
    assert.deepEqual(periods, []);
  });

  test('pairedAgeAnchor retains explicit numeric zero values and formats mismatched sources', () => {
    assert.equal(pairedAgeAnchor('2026-06-15', true, 0, 0, 1), '；基准2026-06-15（0周岁/八字虚岁0岁/紫微虚岁1岁）·未成年');
    assert.equal(pairedAgeAnchor('2026-06-15', false, 1, 2, 2), '；基准2026-06-15（1周岁/虚岁2岁）');
  });

  test('Ziwei yang blade branch helper matches all 10 heavenly stems of YANG_REN_GUANDAI', () => {
    for (const stem of HEAVENLY_STEMS) {
      const ziweiBranch = EARTHLY_BRANCHES[fixIndex(getLuYangTuoMaIndex(stem, '子').yangIndex + 2)];
      assert.equal(ziweiBranch, YANG_REN_GUANDAI[stem], stem);
    }
  });

  test('buildPatternRelations checks actual month-controls-year for unseatingFood rescue blockage', () => {
    // 1. 月干壬(水)贴克年干丙(火)，财星戊仅遥透于时干 -> 遥透微救且文案标「贴克」
    const controlled = evaluateChart({ year: '丙午', month: '壬申', day: '甲寅', hour: '戊辰' });
    const controlledChain = buildPatternRelations(controlled).conflictChains.find((c) => c.conflict.includes('枭神夺食'));
    assert.ok(controlledChain, '应检出枭神夺食冲突链');
    assert.equal(controlledChain.rescueStatus, '原局遥透微救（待运补药）');
    assert.match(controlledChain.evidence, /年丙受月壬贴克/);

    // 2. 月干辛近合年干丙，月支亥本气壬为偏印 -> 遥透微救且文案标「近合」
    const combined = evaluateChart({ year: '丙午', month: '辛亥', day: '甲寅', hour: '戊辰' });
    const combinedChain = buildPatternRelations(combined).conflictChains.find((c) => c.conflict.includes('枭神夺食'));
    assert.ok(combinedChain, '应检出枭神夺食冲突链');
    assert.equal(combinedChain.rescueStatus, '原局遥透微救（待运补药）');
    assert.match(combinedChain.evidence, /年丙受月辛近合/);

    // 3. 月干乙(木)生年干丙(火)，既不合也不克年干 -> 不误标「贴克」
    const friendly = evaluateChart({ year: '丙午', month: '乙亥', day: '甲寅', hour: '戊辰' });
    const friendlyChain = buildPatternRelations(friendly).conflictChains.find((c) => c.conflict.includes('枭神夺食'));
    assert.ok(friendlyChain, '应检出枭神夺食冲突链');
    assert.equal(friendlyChain.rescueStatus, '原局明透已救');
    assert.doesNotMatch(friendlyChain.evidence, /贴克/);
  });

  test('evaluateTaiyiSchoolAlgorithms zhuke detail completes trailing wording', () => {
    const chart = generateTaiyi({ scope: 'year', year: 2026 });
    const [zhuke] = evaluateTaiyiSchoolAlgorithms(chart, ['zhuke']);
    assert.match(zhuke.findings.join('\n'), /长算取缓深入、短算取急浅为要/);
  });

  test('buildClimateCandidates clones policy fields without mutating caller rule objects', () => {
    const pillars = {
      year: buildPillarFact('甲子', '甲', false),
      month: buildPillarFact('丙寅', '甲', false),
      day: buildPillarFact('甲辰', '甲', true),
      hour: buildPillarFact('戊辰', '甲', false),
    };
    const clonedRules = structuredClone(climateRules) as Array<Record<string, unknown>>;
    const res = buildClimateCandidates(
      pillars,
      { status: '身强', formations: [] } as never,
      { source: '普通月令取格候选', pattern: '建禄格' } as never,
      '立春',
      clonedRules as never,
    );
    const hit = res.candidates.find((item) => 'source' in item && item.source && typeof item.source === 'object');
    assert.ok(hit, '应命中带 policy.source 的真实调候规则');
    const sourceRule = clonedRules.find((rule) => rule.id === hit.id)! as {
      policy: { source: Record<string, unknown>; effects: Array<Record<string, unknown>> };
    };
    const origSource = JSON.stringify(sourceRule.policy.source);
    const origEffects = JSON.stringify(sourceRule.policy.effects);
    const candidate = hit as unknown as { source: Record<string, unknown>; effects: Array<Record<string, unknown>> };
    candidate.source.__mutated = true;
    if (candidate.effects[0]) candidate.effects[0].__mutated = true;
    assert.equal(JSON.stringify(sourceRule.policy.source), origSource);
    assert.equal(JSON.stringify(sourceRule.policy.effects), origEffects);
  });
});
