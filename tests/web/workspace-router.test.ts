import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildWorkspaceUrl,
  parseWorkspaceLocation,
  resolveResultFallbackTarget,
  resolveWorkspaceDocumentTitle,
  type WorkspaceRouterDefaults,
} from '../../src/app/workspace-router';

const defaults: WorkspaceRouterDefaults = {
  defaultChartFeature: 'bazi',
  defaultDivinationFeature: 'liuyao',
};

describe('workspace-router', () => {
  it('解析首页与各主功能路径并保持规范化往返一致', () => {
    const cases = [
      { input: '/', expectedRoute: 'home', expectedCanonical: '/' },
      { input: '/fortune', expectedRoute: 'fortune', expectedCanonical: '/fortune' },
      { input: '/fortune/daily', expectedRoute: 'fortune', expectedCanonical: '/fortune' },
      { input: '/fortune/monthly', expectedRoute: 'fortune', expectedCanonical: '/fortune/monthly' },
      { input: '/fortune/yearly', expectedRoute: 'fortune', expectedCanonical: '/fortune/yearly' },
      { input: '/chart', expectedRoute: 'chart-input', expectedCanonical: '/chart' },
      { input: '/chart/compat', expectedRoute: 'chart-input', expectedCanonical: '/chart/compat' },
      { input: '/chart/compatibility', expectedRoute: 'chart-input', expectedCanonical: '/chart/compat' },
      { input: '/chart/range', expectedRoute: 'chart-input', expectedCanonical: '/chart/range' },
      { input: '/chart/time-reverse', expectedRoute: 'time-reverse', expectedCanonical: '/chart/time-reverse' },
      { input: '/divination/qimen', expectedRoute: 'divination-input', expectedCanonical: '/divination/qimen' },
      { input: '/divination/taiyi', expectedRoute: 'divination-input', expectedCanonical: '/divination/taiyi' },
      { input: '/divination/kongming', expectedRoute: 'divination-input', expectedCanonical: '/divination/zhuge' },
      { input: '/divination/number-energy', expectedRoute: 'utilities', expectedCanonical: '/utilities/number-energy' },
      { input: '/utilities', expectedRoute: 'utilities', expectedCanonical: '/utilities/almanac' },
      { input: '/utilities/calendar', expectedRoute: 'utilities', expectedCanonical: '/utilities/calendar' },
      { input: '/utilities/residential', expectedRoute: 'utilities', expectedCanonical: '/utilities/residential' },
      { input: '/utilities/name-char', expectedRoute: 'utilities', expectedCanonical: '/utilities/chinese-name' },
      { input: '/utilities/zhouyi', expectedRoute: 'utilities', expectedCanonical: '/utilities/zhouyi' },
      { input: '/history', expectedRoute: 'history', expectedCanonical: '/history' },
      { input: '/cases', expectedRoute: 'cases', expectedCanonical: '/cases' },
      { input: '/tools', expectedRoute: 'tools', expectedCanonical: '/tools' },
      { input: '/me', expectedRoute: 'me', expectedCanonical: '/me' },
      { input: '/connect', expectedRoute: 'connect', expectedCanonical: '/connect' },
      { input: '/chat?session=abc123&from=history', expectedRoute: 'chat', expectedCanonical: '/chat?session=abc123&from=history' },
      { input: '/unknown/foo/bar', expectedRoute: 'home', expectedCanonical: '/' },
    ] as const;

    for (const tc of cases) {
      const url = new URL(`https://example.com${tc.input}`);
      const parsed = parseWorkspaceLocation(url.pathname, url.search, defaults);
      assert.equal(parsed.route, tc.expectedRoute, `route mismatch for ${tc.input}`);
      assert.equal(parsed.canonicalPath, tc.expectedCanonical, `canonicalPath mismatch for ${tc.input}`);
    }
  });

  it('区分工具箱独立数术归属与常规占卜归属', () => {
    const utilCalendar = parseWorkspaceLocation('/utilities/calendar', '', defaults);
    assert.equal(utilCalendar.utilityMainTab, 'almanac');
    assert.equal(utilCalendar.almanacSubTab, 'calendar');

    const taiyi = parseWorkspaceLocation('/divination/taiyi', '', defaults);
    assert.equal(taiyi.domainHint, 'tools');
    assert.equal(taiyi.method, 'taiyi');

    const qimen = parseWorkspaceLocation('/divination/qimen', '', defaults);
    assert.equal(qimen.domainHint, 'divination');
    assert.equal(qimen.method, 'qimen');
  });

  it('解析并构建结果页路径与参数（个人命盘 / 合盘 / 占卜 / 即时起盘 / 实用工具）', () => {
    const personal = parseWorkspaceLocation('/result/bazi', '?case=case_1', defaults);
    assert.equal(personal.route, 'result');
    assert.equal(personal.resultRef?.mode, 'personal');
    assert.equal(personal.resultRef?.caseId, 'case_1');
    assert.equal(personal.canonicalPath, '/result/bazi?case=case_1');

    const instant = parseWorkspaceLocation('/result/bazi', '?mode=divination&feature=instant&record=rec_9', defaults);
    assert.equal(instant.resultRef?.mode, 'divination');
    assert.equal(instant.featureId, 'instant');
    assert.equal(instant.resultRef?.recordId, 'rec_9');
    assert.equal(instant.canonicalPath, '/result/bazi?mode=divination&feature=instant&record=rec_9');

    const compat = parseWorkspaceLocation('/result/ziwei-synastry', '?record=cmp_1', defaults);
    assert.equal(compat.resultRef?.mode, 'compatibility');
    assert.equal(compat.domainHint, 'personal-chart');
    assert.equal(compat.canonicalPath, '/result/ziwei-synastry?record=cmp_1');

    const utilBazhai = parseWorkspaceLocation('/result/bazhai', '?domain=utilities&record=rec_2', defaults);
    assert.equal(utilBazhai.resultRef?.mode, 'divination');
    assert.equal(utilBazhai.domainHint, 'utilities');
    assert.equal(utilBazhai.canonicalPath, '/result/bazhai?domain=utilities&record=rec_2');

    const hecanCanonical = parseWorkspaceLocation('/result/hecan', '?case=case_1', defaults);
    assert.equal(hecanCanonical.method, 'bazi-ziwei');
    assert.equal(hecanCanonical.resultRef?.mode, 'personal');
    assert.equal(hecanCanonical.canonicalPath, '/result/hecan?case=case_1');

    const hecanLegacy = parseWorkspaceLocation('/result/bazi-ziwei', '?case=case_1', defaults);
    assert.equal(hecanLegacy.method, 'bazi-ziwei');
    assert.equal(hecanLegacy.canonicalPath, '/result/hecan?case=case_1');

    const suyaoPersonal = parseWorkspaceLocation('/result/suyao', '', defaults);
    assert.equal(suyaoPersonal.resultRef?.mode, 'personal');
    assert.equal(suyaoPersonal.canonicalPath, '/result/suyao?mode=personal');

    const suyaoCompat = parseWorkspaceLocation('/result/suyao', '?mode=compatibility&record=cmp_2', defaults);
    assert.equal(suyaoCompat.resultRef?.mode, 'compatibility');
    assert.equal(suyaoCompat.canonicalPath, '/result/suyao?mode=compatibility&record=cmp_2');

    const invalidMethod = parseWorkspaceLocation('/result/not-a-method', '', defaults);
    assert.equal(invalidMethod.route, 'home');
    assert.equal(invalidMethod.canonicalPath, '/');
  });

  it('构建临时档案结果页 URL 时不包含 temporary 占位 ID', () => {
    const built = buildWorkspaceUrl({
      route: 'result',
      method: 'bazi',
      domainHint: 'personal-chart',
      featureId: 'bazi',
      resultRef: { mode: 'personal', caseId: 'temporary' },
    });
    assert.equal(built, '/result/bazi');
  });

  it('当结果页无法从本地记录恢复时回退到对应输入页', () => {
    assert.equal(
      resolveResultFallbackTarget({ method: 'qimen', mode: 'divination' }).route,
      'divination-input',
    );
    assert.equal(
      resolveResultFallbackTarget({ method: 'bazi', mode: 'personal' }).route,
      'chart-input',
    );
    assert.equal(
      resolveResultFallbackTarget({ method: 'bazi-synastry', mode: 'compatibility' }).featureId,
      'compatibility',
    );
    assert.equal(
      resolveResultFallbackTarget({ method: 'astrolabe-range', mode: 'divination', featureId: 'range' }).featureId,
      'range',
    );
    assert.equal(
      resolveResultFallbackTarget({ method: 'zhouyi', mode: 'divination' }).utilityMainTab,
      'name-char',
    );
    const calendarFallback = resolveResultFallbackTarget({ method: 'calendar', mode: 'divination' });
    assert.equal(calendarFallback.utilityMainTab, 'almanac');
    assert.equal(calendarFallback.almanacSubTab, 'calendar');
  });

  it('根据当前路由生成清晰可读的页面标题', () => {
    assert.equal(
      resolveWorkspaceDocumentTitle({
        route: 'home',
        activeDomain: 'home',
        activeFeatureId: 'home',
        activeMethod: 'bazi',
        currentUtilityMainTab: 'almanac',
        currentNameCharSubTab: 'chinese-name',
      }),
      '命语',
    );
    assert.equal(
      resolveWorkspaceDocumentTitle({
        route: 'fortune',
        activeDomain: 'fortune',
        activeFeatureId: 'fortune',
        activeMethod: 'fortune',
        fortuneScope: 'monthly',
        currentUtilityMainTab: 'almanac',
        currentNameCharSubTab: 'chinese-name',
      }),
      '月运 · 命语',
    );
    assert.equal(
      resolveWorkspaceDocumentTitle({
        route: 'result',
        activeDomain: 'personal-chart',
        activeFeatureId: 'bazi-ziwei',
        activeMethod: 'bazi-ziwei',
        currentUtilityMainTab: 'almanac',
        currentNameCharSubTab: 'chinese-name',
      }),
      '多术数合参 · 命语',
    );
    assert.equal(
      resolveWorkspaceDocumentTitle({
        route: 'divination-input',
        activeDomain: 'divination',
        activeFeatureId: 'qimen',
        activeMethod: 'qimen',
        currentUtilityMainTab: 'almanac',
        currentNameCharSubTab: 'chinese-name',
      }),
      '奇门遁甲 · 命语',
    );
    assert.equal(
      resolveWorkspaceDocumentTitle({
        route: 'utilities',
        activeDomain: 'utilities',
        activeFeatureId: 'zhouyi',
        activeMethod: 'zhouyi',
        currentUtilityMainTab: 'name-char',
        currentNameCharSubTab: 'zhouyi',
      }),
      '周易经文 · 命语',
    );
    assert.equal(
      resolveWorkspaceDocumentTitle({
        route: 'utilities',
        activeDomain: 'utilities',
        activeFeatureId: 'almanac',
        activeMethod: 'almanac',
        currentUtilityMainTab: 'almanac',
        currentNameCharSubTab: 'chinese-name',
      }),
      '万年历 · 命语',
    );
    assert.equal(
      resolveWorkspaceDocumentTitle({
        route: 'tools',
        activeDomain: 'tools',
        activeFeatureId: 'tools',
        activeMethod: 'bazi',
        currentUtilityMainTab: 'almanac',
        currentNameCharSubTab: 'chinese-name',
      }),
      '工具箱 · 命语',
    );
    assert.equal(
      resolveWorkspaceDocumentTitle({
        route: 'me',
        activeDomain: 'me',
        activeFeatureId: 'me',
        activeMethod: 'bazi',
        currentUtilityMainTab: 'almanac',
        currentNameCharSubTab: 'chinese-name',
      }),
      '我的 · 命语',
    );
  });

  it('出生范围扫描结果路由（qizheng-range / astrolabe-range）应归属命盘排盘域', () => {
    const qzRange = parseWorkspaceLocation('/result/qizheng-range', '', defaults);
    assert.equal(qzRange.route, 'result');
    assert.equal(qzRange.domainHint, 'personal-chart');
    assert.equal(qzRange.featureId, 'range');
    assert.equal(qzRange.method, 'qizheng-range');

    const astroRange = parseWorkspaceLocation('/result/astrolabe-range', '', defaults);
    assert.equal(astroRange.route, 'result');
    assert.equal(astroRange.domainHint, 'personal-chart');
    assert.equal(astroRange.featureId, 'range');
    assert.equal(astroRange.method, 'astrolabe-range');
  });

  it('工具箱独立术数与实用姓名汉字结果路由应归属工具箱域并正确回退', () => {
    for (const m of ['taiyi', 'huangji-jingshi', 'wuyun-liuqi', 'zhuge'] as const) {
      const parsedInput = parseWorkspaceLocation(`/divination/${m}`, '', defaults);
      assert.equal(parsedInput.domainHint, 'tools');
      const parsedResult = parseWorkspaceLocation(`/result/${m}`, '', defaults);
      assert.equal(parsedResult.domainHint, 'tools');
      const fb = resolveResultFallbackTarget({ method: m, mode: 'divination' });
      assert.equal(fb.domain, 'tools');
      assert.equal(fb.route, 'divination-input');
    }

    for (const nm of ['chinese-name', 'chinese-naming', 'character-query'] as const) {
      const parsedResult = parseWorkspaceLocation(`/result/${nm}`, '', defaults);
      assert.equal(parsedResult.domainHint, 'utilities');
      const fb = resolveResultFallbackTarget({ method: nm, mode: 'divination' });
      assert.equal(fb.route, 'utilities');
      assert.equal(fb.domain, 'utilities');
      assert.equal(fb.utilityMainTab, 'name-char');
      assert.equal(fb.nameCharSubTab, nm);
    }
  });
});
