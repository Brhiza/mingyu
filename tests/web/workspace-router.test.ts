import { describe, it, test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildWorkspaceUrl,
  parseWorkspaceLocation,
  resolveResultFallbackTarget,
  resolveWorkspaceDocumentTitle,
  type WorkspaceRouterDefaults,
} from '../../src/app/workspace-router';
import { CandidateRow } from '../../src/app/components/person/BaziReverseCandidate';
import { resolveTimeReversePatch } from '../../src/app/hooks/time-reverse-persistence';
import { calculate, reprompt } from '../../src/core';
import { extractBirthProfiles } from '../../src/router-model/birth-extractor';
import { inferFortuneScope } from '../../src/router-model/fortune-scope';
import { runLocalAgentPlan } from '../../src/router-model/local-agent';
import { runAgentTurn } from '../../src/web/web-agent';
import { DEFAULT_GLOBAL_RULES } from '../../src/web/web-settings';
import { buildCompatibilityChartPayload, buildPersonalChartPayload } from '../../src/web/workspace/chart-payloads';
import { importLocalDataBackupAsync } from '../../src/web/workspace/data-backup';
import {
  COMPATIBILITY_RECORDS_STORAGE_KEY,
  createDefaultPersonalCase,
  decodePersonalCase,
  DIVINATION_RECORDS_STORAGE_KEY,
  PERSONAL_CASES_STORAGE_KEY,
} from '../../src/web/workspace/case-codec';
import { encodeBackupPayload } from '../../src/web/workspace/workspace-migrations';
import { importLegacySydfDataAsync } from '../../src/web/workspace/legacy-sydf-import';
import { normalizeCompatibilityPayload } from '../../src/web/workspace/multi-compat';
import { runMultiHecan, type HecanComputedEntry } from '../../src/web/workspace/multi-hecan';
import { computeTimeReverseCandidates, createEmptyTimeReverseDraft } from '../../src/web/workspace/time-reverse';
import React, { createElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { AgentChatPanel } from '../../src/app/components/AgentChatPanel';
import { HomePage } from '../../src/app/components/HomePage';
import { LivePromptAiDock } from '../../src/app/components/LivePromptAiDock';
import { SingleChartAiPanel } from '../../src/app/components/SingleChartAiPanel';
import { ChartAiReadingPanel } from '../../src/app/components/shared/ChartAiReadingPanel';
import { FortuneAiReportSection } from '../../src/app/components/fortune/FortuneAiReportSection';
import { TimeReversePage } from '../../src/app/components/TimeReversePage';
import { TimeReverseResultPanel } from '../../src/app/components/time-reverse/TimeReverseResultPanel';
import { useResultCalculation } from '../../src/app/components/result/useResultCalculation';
import { applyLocalAgentRecommendationAction } from '../../src/app/workspace-agent-actions';
import { createEmptyAgentSession, type AgentChatSession } from '../../src/web/web-agent-storage';
import { setWebAiEnabled, setWebAiMode, writeWebAiConfig } from '../../src/web/web-ai';
import { SINGLE_READINGS_STORAGE_KEY } from '../../src/web/workspace/single-reading-storage';
import {
  createChartReadingRuntime,
  flushPartialStreamSnapshot,
  resolveComposerSubmission,
  resolveStreamTerminalStatus,
  runVersionedPersistence,
} from '../../src/app/components/shared/chart-reading-session';
import { preserveLocalDraftSessions, reconcileStoredAttachmentsState, replayPendingTurnWrites, type PendingTurnWrite } from '../../src/app/hooks/agent-chat-reconcile';
import { type AttachmentOverride } from '../../src/app/hooks/agent-chat-turn';
import { AGENT_TOOL_CALL_LIMIT_FINISH_REASON, createToolCallAccumulator } from '../../src/lib/ai-completion-tools';
import { subscribePageHideRescue } from '../../src/lib/page-lifecycle';
import { findEdgeEnabledOptionIndex, findNextEnabledOptionIndex, groupSelectOptions } from '../../src/components/ui/select-options';
import { daysInMonth, parseDateParts, parseQuickDateTime, parseTimeParts } from '../../src/components/ui/date-picker-utils';
import {
  flushTimeReverseStreamSnapshot,
  resolveTimeReverseTerminalStatus,
  toTimeReverseReadingTurns,
  type TimeReverseStreamSnapshot,
} from '../../src/app/components/time-reverse/time-reverse-reading';
import { builtinAiAvailability, builtinMaxTokens, builtinTemperature, resolveBuiltinModels, resolveBuiltinStreamMode } from '../../src/workers/builtin-ai-policy';
import {
  readBrowserStorage,
  readSessionStorage,
  readSessionValue,
  requireBrowserStorage,
  writeBrowserValue,
  writeSessionValue,
} from '../../src/web/browser-storage';
import { createAgentChatController, type AgentChatViewSnapshot } from '../../src/app/hooks/agent-chat-controller';
import { buildDailyHexagramPrompt, isFortuneCurrentTarget, resolveInitialFortuneCaseId, stepFortuneTargetDate } from '../../src/app/components/fortune/fortune-page-helpers';
import { formatUtcZh } from '../../src/app/components/boards/astro/AstroLayout';
import { numberedCardArtworkUrl } from '../../src/app/components/shared/card-artwork-url';
import { downloadBlob } from '../../src/lib/download-blob';
import { isQuotaExceededError } from '../../src/lib/storage-quota';

describe("workspace router", () => {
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

  function memoryStorage(initial: Record<string, string> = {}): Storage {
    const values = new Map(Object.entries(initial));
    return {
      get length() { return values.size; },
      clear: () => values.clear(),
      getItem: (key) => values.get(key) ?? null,
      key: (index) => [...values.keys()][index] ?? null,
      removeItem: (key) => { values.delete(key); },
      setItem: (key, value) => { values.set(key, String(value)); },
    };
  }

  const date = { year: 1990, month: 6, day: 15 };
  const clock = { kind: 'exact' as const, hour: 23, minute: 30, second: 0 };
  const birth = { ...date, timezone: 8, clock };
  const question = '请按实际盘面分析。';
  const rules = { ziHourMode: 'split-zi', nightZiStemMode: 'next-day' } as const;
  const person = createDefaultPersonalCase({
    id: 'r4-person', name: '林明', gender: 'female', year: '1990', month: '6', day: '15',
    timeIndex: 12, birthHour: '23', birthMinute: '30', birthSecond: '0', timezone: 8,
  });

  test('旧史可迁移 daily、bazi 与 type/timestamp，并按源键验证后清理', async () => {
    const daily = { id: 'daily', kind: 'daily', createdAt: '2024-02-01T12:00:00Z', result: { title: '每日运势' } };
    const bazi = { id: 'bazi', kind: 'bazi', createdAt: '2024-02-02T12:00:00Z' };
    const sydf = { id: 'tarot', type: 'tarot', timestamp: Date.parse('2024-02-03T12:00:00Z') };
    const unmapped = JSON.stringify([{ id: 'unknown', kind: 'unsupported' }]);
    const storage = memoryStorage({
      'shiyue-history': JSON.stringify([daily, bazi]),
      'sydf-history': JSON.stringify([sydf]),
      'guangxing-history': unmapped,
    });
    const report = await importLegacySydfDataAsync({ storage });
    const records = JSON.parse(storage.getItem(DIVINATION_RECORDS_STORAGE_KEY)!);
    assert.equal(report.historyAdded, 3);
    assert.deepEqual(records.map(({ method }: { method: string }) => method).sort(), ['bazi', 'fortune', 'tarot']);
    assert.equal(records.find(({ id }: { id: string }) => id === 'tarot').createdAt, '2024-02-03T12:00:00.000Z');
    assert.equal(storage.getItem('shiyue-history'), null);
    assert.equal(storage.getItem('sydf-history'), null);
    assert.equal(storage.getItem('guangxing-history'), unmapped);
  });

  test('旧史部分失败、相同 ID 内容冲突及零新增均保留源键', async () => {
    const existing = { id: 'shared', kind: 'bazi', createdAt: '2024-02-01T12:00:00Z', question };
    const storage = memoryStorage({ 'shiyue-history': JSON.stringify([existing]) });
    assert.equal((await importLegacySydfDataAsync({ storage, cleanupLegacy: false })).historyAdded, 1);
    const identical = await importLegacySydfDataAsync({ storage });
    assert.equal(identical.historyAdded, 0);
    assert.equal(identical.legacyKeysCleaned, false);
    assert.equal(storage.getItem('shiyue-history'), JSON.stringify([existing]));

    const conflict = JSON.stringify([{ ...existing, result: { title: '另一份盘面' } }, { ...existing, id: 'new' }]);
    const partial = JSON.stringify([null, { ...existing, id: 'partial' }]);
    storage.setItem('sydf-history', conflict);
    storage.setItem('guangxing-history', partial);
    const report = await importLegacySydfDataAsync({ storage });
    assert.equal(report.historyAdded, 2);
    assert.equal(report.historyConflicts, 1);
    assert.equal(storage.getItem('shiyue-history'), null);
    assert.equal(storage.getItem('sydf-history'), conflict);
    assert.equal(storage.getItem('guangxing-history'), partial);
  });

  test('同一旧史键内重复 ID 的不同内容不会随成功写入的首条被清理', async () => {
    const row = { id: 'duplicate', kind: 'daily', timestamp: Date.parse('2024-02-03T12:00:00Z') };
    const raw = JSON.stringify([row, { ...row, payload: '另一份原盘' }]);
    const storage = memoryStorage({ 'shiyue-history': raw });
    const report = await importLegacySydfDataAsync({ storage });
    assert.equal(report.historyAdded, 1);
    assert.equal(report.historyConflicts, 1);
    assert.equal(storage.getItem('shiyue-history'), raw);
  });

  test('历史写入失败时保留源键', async () => {
    const raw = JSON.stringify([{ id: 'write-fail', kind: 'bazi' }]);
    const storage = memoryStorage({ 'shiyue-history': raw });
    const setItem = storage.setItem;
    storage.setItem = (key, value) => {
      if (key === DIVINATION_RECORDS_STORAGE_KEY) throw new Error('storage full');
      setItem(key, value);
    };
    const report = await importLegacySydfDataAsync({ storage });
    assert.equal(report.historyAdded, 0);
    assert.ok(report.failedItems.includes(DIVINATION_RECORDS_STORAGE_KEY));
    assert.equal(storage.getItem('shiyue-history'), raw);
  });

  test('四柱反推候选通过回填与存档保留分子时规则，旧候选仍可生成载荷', async () => {
    const natal = await calculate('bazi', { birth, question, rules });
    const chart = natal.data.chart!;
    const pillars = {
      year: chart.pillars.year.ganZhi, month: chart.pillars.month.ganZhi,
      day: chart.pillars.day.ganZhi, hour: chart.pillars.hour.ganZhi,
    };
    const reversed = await calculate('bazi-reverse', { pillars, startYear: 1990, endYear: 1990, rules });
    const candidate = reversed.data.candidates.find(({ start }) => start.startsWith('1990-06-15T23:'));
    assert.ok(candidate?.birthRange);
    const selections: Array<Parameters<Parameters<typeof CandidateRow>[0]['onSelect']>[0]> = [];
    const row = CandidateRow({ item: candidate, index: 0, pillars, onSelect: (selection) => selections.push(selection) });
    row.props.children[1].props.onClick();
    const selected = selections[0]!;
    const saved = decodePersonalCase(JSON.parse(JSON.stringify({ ...person, ...selected, reverseSource: selected.source })), true);
    assert.ok(saved);
    const payload = buildPersonalChartPayload(saved, 'bazi');
    assert.deepEqual((payload.birthRange as { rules?: unknown }).rules, rules);
    const result = await calculate('bazi', payload);
    assert.ok(result.data.unknown!.segments.every(({ pillars: actual }) => actual.day.ganZhi === pillars.day));

    const legacySource = { ...selected.source, rules: undefined };
    const legacy = buildPersonalChartPayload({ ...saved, reverseSource: legacySource }, 'bazi');
    assert.equal(Object.hasOwn(legacy.birthRange as object, 'rules'), false);
  });

  test('逆推计算与档案回填保留明确关闭的真太阳时设置', async () => {
    const civilPerson = { ...person, longitude: 104.0665, latitude: 30.5728, birthPlace: '四川省 成都市', useTrueSolarTime: false };
    const { known } = createEmptyTimeReverseDraft(civilPerson);
    assert.equal(known.useTrueSolarTime, false);
    const result = await computeTimeReverseCandidates(known);
    assert.ok(result?.candidates.length);
    assert.equal(result.known?.useTrueSolarTime, false);
    assert.ok(result.candidates.every(({ birthRange }) => birthRange.timeStandard === 'civil'));
    const selectedCandidate = result.candidates[0]!;
    const patch = await resolveTimeReversePatch(civilPerson, { ...result.known!, selectedCandidate }, selectedCandidate.shichenIndex);
    assert.equal(patch.useTrueSolarTime, false);
    assert.equal(patch.longitude, civilPerson.longitude);

    const solarResult = await computeTimeReverseCandidates({ ...known, useTrueSolarTime: true });
    assert.ok(solarResult?.candidates.length);
    assert.ok(solarResult.candidates.every(({ birthRange }) => birthRange.timeStandard === 'true-solar'));
  });

  test('玛雅个人盘和合盘均保留已知时分秒及时区并区分闰日正午', async () => {
    const morning = createDefaultPersonalCase({
      ...person, year: '2000', month: '2', day: '29', timeIndex: 4,
      birthHour: '8', birthMinute: '12', birthSecond: '34', timezone: 8,
    });
    const afternoon = { ...morning, timeIndex: 7, birthHour: '13', timeZoneId: 'Asia/Shanghai' };
    const time = { hour: 8, minute: 12, second: 34 };
    const morningPayload = buildPersonalChartPayload(morning, 'maya', question, { flowYear: 2026 });
    assert.deepEqual(morningPayload.person1, { name: person.name, year: 2000, month: 2, day: 29, ...time, timezone: 8 });
    assert.equal((await calculate('maya', morningPayload)).data.kin, 211);
    assert.equal((await calculate('maya', buildPersonalChartPayload(afternoon, 'maya'))).data.kin, 212);
    const pair = buildCompatibilityChartPayload(morning, afternoon, 'maya', question, { flowYear: 2026 });
    assert.deepEqual(pair.person2, {
      name: person.name, year: 2000, month: 2, day: 29, ...time, hour: 13, timeZoneId: 'Asia/Shanghai',
    });
    const synastry = await calculate('maya', pair);
    assert.equal(synastry.data.composite?.partnerKin, 212);
    const unknown = await calculate('maya', buildPersonalChartPayload({ ...morning, timeIndex: 'unknown' }, 'maya'));
    assert.deepEqual(unknown.data.natalKinCandidates?.map(({ kin }) => kin), [211, 212]);
  });

  test('八字合盘将显式与全局规则贯穿精确盘、候选组合及追问', async () => {
    const settings = structuredClone(DEFAULT_GLOBAL_RULES);
    settings.bazi.ziHourMode = 'split-zi';
    settings.bazi.nightZiStemMode = 'current-day';
    const raw = buildCompatibilityChartPayload(person, person, 'bazi-synastry', question, {
      flowYear: null, syncYears: null, referenceTime: '2026-06-15T12:00:00+08:00',
    });
    const payload = normalizeCompatibilityPayload('bazi-synastry', { ...raw, rules: { nightZiStemMode: 'next-day' } }, false, settings);
    assert.deepEqual(payload.rules, rules);
    const exact = await calculate('bazi-synastry', payload);
    const single = await calculate('bazi', { birth, question, rules });
    assert.deepEqual(exact.data.input.rules, rules);
    assert.deepEqual(exact.data.charts.person1?.pillars, single.data.chart?.pillars);

    const unknown = { ...birth, clock: { kind: 'shichen' as const, index: 12 } };
    const inRange = await calculate('bazi', { birth: unknown, question, rules });
    const ranged = await calculate('bazi-synastry', { question, person1: unknown, person2: unknown, rules });
    assert.ok(ranged.data.candidateComparison?.total);
    assert.deepEqual(ranged.data.candidates.person1.map(({ pillars }) => pillars.day),
      inRange.data.unknown?.segments.map(({ pillars }) => pillars.day.ganZhi));
    const followup = await reprompt({ method: 'bazi-synastry', result: JSON.parse(JSON.stringify(ranged)), question: '追问双方候选。' });
    assert.match(followup.prompt.text, /追问双方候选/);
  });

  test('合参跳过无法定位或越界的出生地，地点可解析时沿用真实坐标', async () => {
    const systems = ['astrolabe', 'qizheng', 'vedic'] as const;
    const missing = await runMultiHecan({
      person: { ...person, birthPlace: 'UnresolvedTownQZX' }, selectedSystems: systems, question,
      options: { missingLocationPolicy: 'skip-coord-systems' },
    });
    assert.deepEqual(missing.omitted.map(({ id }) => id).sort(), [...systems].sort());
    const invalid = await runMultiHecan({
      person: { ...person, latitude: 91, longitude: 181 }, selectedSystems: ['astrolabe'], question,
    });
    assert.equal(invalid.omitted[0]?.id, 'astrolabe');
    const valid = await runMultiHecan({
      person: { ...person, birthPlace: '四川省 成都市' }, selectedSystems: ['astrolabe'], question,
      options: { missingLocationPolicy: 'skip-coord-systems' },
    });
    assert.equal(valid.omitted.length, 0);
    const chartBirth = valid.computedMap.astrolabe?.payload.birth as { longitude: number };
    assert.ok(chartBirth.longitude > 103 && chartBirth.longitude < 105);
  });

  test('同盘换问题时合参重新计算八字流日与子提示词', async () => {
    const cache = new Map<string, HecanComputedEntry>();
    const config = {
      person, selectedSystems: ['bazi', 'ziwei'] as const,
      options: { cache, referenceTime: '2026-02-01T12:00:00+08:00' },
    };
    const first = await runMultiHecan({ ...config, question: '3月1日到3月5日每天运势' });
    const second = await runMultiHecan({ ...config, question: '4月1日到4月5日每天运势' });
    assert.equal(cache.size, 4);
    for (const method of config.selectedSystems) {
      assert.match(second.computedMap[method]!.result.prompt!.text, /4月1日到4月5日每天运势/);
      assert.notEqual(first.computedMap[method], second.computedMap[method]);
      assert.equal(second.computedMap[method]!.result.data, first.computedMap[method]!.result.data);
    }
    const march = first.computedMap.bazi!.result.prompt!.text;
    const april = second.computedMap.bazi!.result.prompt!.text;
    assert.match(march.split('\n').find((line) => line.startsWith('流日：')) ?? '', /3\/5/);
    const aprilDays = april.split('\n').find((line) => line.startsWith('流日：')) ?? '';
    assert.match(aprilDays, /4\/5/);
    assert.doesNotMatch(aprilDays, /3\/5/);
    const repeated = await runMultiHecan({ ...config, selectedSystems: ['bazi'], question: '4月1日到4月5日每天运势' });
    assert.equal(repeated.computedMap.bazi, second.computedMap.bazi);
    assert.equal(cache.size, 4);
  });

  test('连续日期优先于整月，去年和明年按指定参考年锚定', () => {
    const reference = { year: 2026, month: 2, day: 1 };
    const scope = (text: string) => inferFortuneScope(text, undefined, reference);
    const range = scope('3月1日到3月5日每天运势');
    assert.equal(range.focus, 'explicit-dates');
    assert.deepEqual(range.dates, [1, 2, 3, 4, 5].map((day) => ({ year: 2026, month: 3, day })));
    assert.deepEqual(scope('明年12月30日到1月2日每天运势').dates, [
      { year: 2027, month: 12, day: 30 }, { year: 2027, month: 12, day: 31 },
      { year: 2028, month: 1, day: 1 }, { year: 2028, month: 1, day: 2 },
    ]);
    assert.deepEqual(scope('2027-03-01至2027-03-05每日运势').dates, [1, 2, 3, 4, 5].map((day) => ({ year: 2027, month: 3, day })));
    assert.deepEqual(scope('去年10月31日财运').anchorDate, { year: 2025, month: 10, day: 31 });
    assert.deepEqual(scope('明年运势').explicitYears, [2027]);
    assert.deepEqual(scope('去年运势').explicitYears, [2025]);
    assert.equal(scope('3月每天运势').dates.length, 31);
  });

  test('问事日期不识别为双人，明确的生时段路由到星盘和七政区间', async () => {
    const retrospective = '复盘2020年3月4日和2021年4月5日的运势';
    for (const query of [retrospective, retrospective.slice(2)]) {
      assert.deepEqual(extractBirthProfiles(query).profiles, []);
      const plan = await runLocalAgentPlan(query, { referenceYear: 2026 });
      assert.equal(plan.analysis.extractedBirth.isTwoPerson, false);
      assert.equal(plan.routing.recommendations[0]?.method, 'fortune');
      assert.deepEqual(plan.analysis.fortuneScope.explicitYears, [2020, 2021]);
    }
    const mixed = extractBirthProfiles(`本人1990年6月15日出生，${retrospective}`);
    assert.deepEqual(mixed.profiles.map(({ year }) => year), [1990]);
    assert.equal(extractBirthProfiles('男1990年6月15日，女1991年7月15日，合盘').profiles.length, 2);
    for (const [method, expected] of [['西洋星盘', 'astrolabe-range'], ['七政四余', 'qizheng-range']]) {
      const plan = await runLocalAgentPlan(`女，1990年6月15日上午9-11点出生于成都，请用${method}排盘`);
      const profile = plan.analysis.extractedBirth.profiles[0]!;
      assert.equal(profile.timeKind, 'range');
      assert.equal(profile.timeIndex, 5);
      assert.equal(plan.routing.recommendations[0]?.method, expected);
    }
    assert.equal(extractBirthProfiles('查看1990年6月15日11点的八字').profiles[0]?.timeKind, 'exact');
    assert.equal(extractBirthProfiles('查看1990年6月15日9-11点的星盘').profiles[0]?.timeKind, 'range');
    assert.equal(extractBirthProfiles('1990年6月15日23-24点出生').profiles[0]?.timeIndex, 12);
  });

  test('Agent 使用附加案例计算个性化运势并应用显式 scope 与 target', async (context) => {
    const target = { year: 2027, month: 4 };
    const toolCall = {
      index: 0, id: 'attached-fortune', type: 'function',
      function: { name: 'calculate', arguments: JSON.stringify({
        method: 'fortune', input: { caseId: person.id, question, scope: 'monthly', target },
      }) },
    };
    const stream = (delta: object, finish_reason: string) => new Response(
      `data: ${JSON.stringify({ choices: [{ delta, finish_reason }] })}\n\ndata: [DONE]\n\n`,
      { headers: { 'content-type': 'text/event-stream' } },
    );
    const fetch = context.mock.method(globalThis, 'fetch', async (_url, init) => {
      const { messages } = JSON.parse(String(init?.body));
      return messages.some(({ role }: { role: string }) => role === 'tool')
        ? stream({ content: '已分析。' }, 'stop') : stream({ tool_calls: [toolCall] }, 'tool_calls');
    });
    const agent = await runAgentTurn({
      userText: '请看附加档案的四月运势', attachedCase: person, priorApiHistory: [],
      config: { baseUrl: 'https://mock.local/v1', apiKey: 'k', model: 'mock-agent' },
      callbacks: { onAssistantUpdate() {} },
    });
    assert.equal(fetch.mock.callCount(), 2);
    const trace = agent.toolTraces[0]!;
    assert.equal(trace.status, 'success');
    assert.deepEqual(trace.payload?.target, target);
    const data = trace.fullResult?.data as { mode: string; scope: string; targetLabel: string; caseName: string };
    assert.equal(data.mode, 'personalized');
    assert.equal(data.scope, 'monthly');
    assert.equal(data.targetLabel, '2027年4月');
    assert.equal(data.caseName, person.name);
  });

  test('备份拒绝 DST 跳时落空的个人与合盘档案，并在预检时保留现有历史', async () => {
    const nonexistent = createDefaultPersonalCase({
      ...person, id: 'dst-gap', year: '2024', month: '3', day: '10', timeIndex: 1, birthHour: '2',
      birthMinute: '30', timeZoneId: 'America/New_York', timezone: -5,
    });
    const valid = { ...nonexistent, id: 'valid-clock', birthHour: '3' };
    const asBackup = (items: Record<string, string>) => JSON.stringify(encodeBackupPayload(items));
    const cases = JSON.stringify([nonexistent, valid]);
    const local = memoryStorage();
    const direct = await importLocalDataBackupAsync(asBackup({ [PERSONAL_CASES_STORAGE_KEY]: cases }), local);
    assert.equal(direct.personalCasesAdded, 1);
    assert.equal(direct.invalidCaseRecords?.[0]?.id, 'dst-gap');
    assert.match(direct.invalidCaseRecords?.[0]?.message ?? '', /不存在/);

    const compatibility = JSON.stringify([{ id: 'compat-dst-gap', person1: valid, person2: nonexistent }]);
    const raw = asBackup({
      [PERSONAL_CASES_STORAGE_KEY]: cases,
      [COMPATIBILITY_RECORDS_STORAGE_KEY]: compatibility,
      [DIVINATION_RECORDS_STORAGE_KEY]: JSON.stringify([{ id: 'history', method: 'bazi', question }]),
    });
    const storage = memoryStorage();
    const result = await importLocalDataBackupAsync(raw, storage);
    assert.deepEqual(result.invalidCaseRecords?.map(({ id, index }) => [id, index]), [['dst-gap', 0], ['compat-dst-gap', 0]]);
    assert.deepEqual(result.failedItems, [PERSONAL_CASES_STORAGE_KEY, COMPATIBILITY_RECORDS_STORAGE_KEY]);
    assert.equal(result.historyAdded, 0);
    assert.equal(storage.length, 0);
  });
});

describe("home router and ai panel", () => {
  function createMemoryStorage(): Storage {
    const map = new Map<string, string>();
    return {
      get length() {
        return map.size;
      },
      clear() {
        map.clear();
      },
      getItem(key: string) {
        return map.get(key) ?? null;
      },
      key(index: number) {
        return [...map.keys()][index] ?? null;
      },
      removeItem(key: string) {
        map.delete(key);
      },
      setItem(key: string, value: string) {
        map.set(key, String(value));
      },
    };
  }

  function installBrowserEnv(t: TestContext, aiConfigured: boolean) {
    const localStorage = createMemoryStorage();
    const prevWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
    const mockWindow = {
      localStorage,
      innerWidth: 1280,
      innerHeight: 800,
      matchMedia: () => ({
        matches: false,
        addEventListener() {},
        removeEventListener() {},
      }),
      addEventListener() {},
      removeEventListener() {},
      dispatchEvent() {
        return true;
      },
    };
    Object.defineProperty(globalThis, 'window', { value: mockWindow, configurable: true });
    t.after(() => {
      if (prevWindow) Object.defineProperty(globalThis, 'window', prevWindow);
      else Reflect.deleteProperty(globalThis, 'window');
    });

    if (aiConfigured) {
      writeWebAiConfig({
        baseUrl: 'https://api.example.com/v1',
        apiKey: 'sk-test',
        model: 'gpt-test',
      });
      setWebAiEnabled(true);
    }
  }

  const noop = () => {};

  test('首页即使已配置并启用自定义 AI 也始终走本地智能路由且不展示历史聊天气泡', (t) => {
    installBrowserEnv(t, true);
    const session: AgentChatSession = {
      ...createEmptyAgentSession(null),
      title: '旧会话标题',
      messages: [
        { id: 'u1', role: 'user', content: '历史问题内容', createdAt: '2026-12-01T00:00:00Z' },
        { id: 'a1', role: 'assistant', content: '历史回复内容', createdAt: '2026-12-01T00:00:01Z', toolTraces: [], status: 'done' },
      ],
    };

    const panelHtml = renderToStaticMarkup(
      createElement(AgentChatPanel, {
        variant: 'home-hero',
        session,
        cases: [],
        isRunning: false,
        statusText: '',
        onSendMessage: noop,
        onStop: noop,
        onNewChat: noop,
        onSelectAttachedCase: noop,
        onOpenConnect: noop,
        onOpenVisualResult: noop,
        onApplyLocalAgentRecommendation: noop,
      }),
    );

    assert.ok(panelHtml.includes('aria-label="智能路由"'));
    assert.ok(panelHtml.includes('今天想问什么？'));
    assert.ok(panelHtml.includes('输入想问的事，或贴入生辰…'));
    assert.equal(panelHtml.includes('历史问题内容'), false);
    assert.equal(panelHtml.includes('历史回复内容'), false);

    const homeHtml = renderToStaticMarkup(
      createElement(HomePage, {
        caseCount: 0,
        onOpenChartInput: noop,
        onOpenCasesDrawer: noop,
        onOpenCustomShortcutTarget: noop,
        agentChat: {
          session,
          cases: [],
          isRunning: false,
          statusText: '',
          onSendMessage: noop,
          onStop: noop,
          onNewChat: noop,
          onSelectAttachedCase: noop,
          onOpenConnect: noop,
          onOpenVisualResult: noop,
          onApplyLocalAgentRecommendation: noop,
        },
      }),
    );

    assert.ok(homeHtml.includes('data-testid="desktop-home-core"'));
    assert.ok(homeHtml.includes('data-testid="mobile-home-shortcuts"'));
    assert.equal(homeHtml.includes('历史回复内容'), false);

    // 独立 /chat 对话详情页仍完整保留多轮聊天消息视图
    const chatPageHtml = renderToStaticMarkup(
      createElement(AgentChatPanel, {
        variant: 'full-page',
        session,
        cases: [],
        isRunning: false,
        statusText: '',
        onSendMessage: noop,
        onStop: noop,
        onNewChat: noop,
        onSelectAttachedCase: noop,
        onOpenConnect: noop,
        onOpenVisualResult: noop,
      }),
    );
    assert.ok(chatPageHtml.includes('aria-label="对话详情"'));
    assert.ok(chatPageHtml.includes('旧会话标题'));
    assert.ok(chatPageHtml.includes('输入想问的事…'));
  });

  test('启用 AI 后结果页与占卜工作舱替换掉提示词与补充背景，仅保留极简复制提示词按钮', (t) => {
    installBrowserEnv(t, true);

    const singleHtml = renderToStaticMarkup(
      createElement(SingleChartAiPanel, {
        prompt: '测试命盘提示词',
        method: 'bazi',
        onConfigure: noop,
      }),
    );
    assert.ok(singleHtml.includes('整体解读当前盘面'));
    assert.equal(singleHtml.includes('补充背景'), false);

    const dockAiHtml = renderToStaticMarkup(
      createElement(LivePromptAiDock, {
        method: 'liuyao',
        rawPromptText: '测试六爻提示词',
        question: '',
        onChangeQuestion: noop,
        promptTier: 'standard',
        onChangePromptTier: noop,
        supportsClassics: true,
        isUpdatingPrompt: false,
        boardSignature: 'sig-1',
      }),
    );
    assert.ok(dockAiHtml.includes('AI 对话'));
    assert.ok(dockAiHtml.includes('复制提示词'));
    assert.equal(dockAiHtml.includes('提示词详略'), false);
    assert.equal(dockAiHtml.includes('补充背景'), false);
    assert.equal(dockAiHtml.includes('补充性别 / 出生日期'), false);
    assert.equal(dockAiHtml.includes('预览提示词'), false);

    const dockExportHtml = renderToStaticMarkup(
      createElement(ChartAiReadingPanel, {
        variant: 'dock',
        prompt: '测试六爻提示词',
        initialReading: {
          context: '',
          turns: [{ role: 'user', content: '测试问题' }, { role: 'assistant', content: '测试解读正文' }],
        },
        onExport: noop,
        onConfigure: noop,
      }),
    );
    assert.ok(dockExportHtml.includes('>导出<'));
    assert.ok(dockExportHtml.includes('aria-label="配置 AI"'));

    const fortuneAiHtml = renderToStaticMarkup(
      createElement(FortuneAiReportSection, {
        aiReady: true,
        promptText: '测试运势提示词',
        computing: false,
        aiStatus: '',
        aiStreaming: false,
        aiMessages: [{ role: 'assistant', content: '运势解读内容' }],
        followupDraft: '',
        onChangeFollowupDraft: noop,
        onGenerateReport: noop,
        onStopStreaming: noop,
        onClearReport: noop,
        onSendFollowup: noop,
        onConfigure: noop,
      }),
    );
    assert.ok(fortuneAiHtml.includes('AI 运势对话'));
    assert.ok(fortuneAiHtml.includes('复制提示词'));
    assert.ok(fortuneAiHtml.includes('>重解<'));
    assert.ok(fortuneAiHtml.includes('aria-label="配置 AI"'));
    assert.equal(fortuneAiHtml.includes('复制到常用 AI'), false);

    const reversePageAiHtml = renderToStaticMarkup(
      createElement(TimeReversePage, {
        initialPerson: {},
        role: 'self',
        birthPlaceModal: { open: noop, destroy: noop },
        onBackToChartInput: noop,
        onApplyShichen: noop,
      }),
    );
    assert.ok(reversePageAiHtml.includes('AI 逆推时辰'));
    assert.equal(reversePageAiHtml.includes('生成提示词'), false);

    const reverseAiHtml = renderToStaticMarkup(
      createElement(TimeReverseResultPanel, {
        outputSectionRef: { current: null },
        generatedPrompt: '测试逆推提示词',
        webAiEnabled: true,
        aiConfigured: true,
        aiModelName: 'gpt-test',
        isStreaming: false,
        isComputing: false,
        aiStatus: '',
        visibleMessages: [],
        streamingContent: '',
        followupDraft: '',
        onChangeFollowupDraft: noop,
        onStopStreaming: noop,
        onStartAiFromPrompt: noop,
        onSendFollowup: noop,
        candidatesResult: null,
        draftKnown: {
          gender: 'male',
          calendarType: 'solar',
          year: 1995,
          month: 1,
          day: 1,
          isLeapMonth: false,
          birthPlace: '',
          useTrueSolarTime: false,
          profile: { appearance: '', personality: '', siblings: '', parents: '' },
          milestones: [],
          extraNote: '',
        },
        onApplyShichen: noop,
      }),
    );
    assert.ok(reverseAiHtml.includes('AI 逆推解读'));
    assert.ok(reverseAiHtml.includes('复制提示词'));
    assert.equal(reverseAiHtml.includes('约 7 字'), false);
  });

  test('未启用 AI 时占卜工作舱、运势与时辰逆推保留完整提示词页面', (t) => {
    installBrowserEnv(t, false);

    const dockPromptHtml = renderToStaticMarkup(
      createElement(LivePromptAiDock, {
        method: 'liuyao',
        rawPromptText: '测试六爻提示词',
        question: '',
        onChangeQuestion: noop,
        promptTier: 'standard',
        onChangePromptTier: noop,
        supportsClassics: true,
        isUpdatingPrompt: false,
        boardSignature: 'sig-2',
      }),
    );
    assert.ok(dockPromptHtml.includes('专属提示词'));
    assert.ok(dockPromptHtml.includes('提示词详略'));
    assert.ok(dockPromptHtml.includes('预览提示词'));
    assert.ok(dockPromptHtml.includes('补充背景'));

    const fortunePromptHtml = renderToStaticMarkup(
      createElement(FortuneAiReportSection, {
        aiReady: false,
        promptText: '测试运势提示词',
        computing: false,
        aiStatus: '',
        aiStreaming: false,
        aiMessages: [],
        followupDraft: '',
        onChangeFollowupDraft: noop,
        onGenerateReport: noop,
        onStopStreaming: noop,
        onClearReport: noop,
        onSendFollowup: noop,
      }),
    );
    assert.ok(fortunePromptHtml.includes('AI 提示词'));
    assert.ok(fortunePromptHtml.includes('复制提示词'));
    assert.ok(fortunePromptHtml.includes('预览提示词'));

    const reversePagePromptHtml = renderToStaticMarkup(
      createElement(TimeReversePage, {
        initialPerson: {},
        role: 'self',
        birthPlaceModal: { open: noop, destroy: noop },
        onBackToChartInput: noop,
        onApplyShichen: noop,
      }),
    );
    assert.ok(reversePagePromptHtml.includes('生成提示词'));
    assert.equal(reversePagePromptHtml.includes('AI 逆推时辰'), false);

    const reversePromptHtml = renderToStaticMarkup(
      createElement(TimeReverseResultPanel, {
        outputSectionRef: { current: null },
        generatedPrompt: '测试逆推提示词',
        webAiEnabled: false,
        aiConfigured: false,
        aiModelName: '',
        isStreaming: false,
        isComputing: false,
        aiStatus: '',
        visibleMessages: [],
        streamingContent: '',
        followupDraft: '',
        onChangeFollowupDraft: noop,
        onStopStreaming: noop,
        onStartAiFromPrompt: noop,
        onSendFollowup: noop,
        candidatesResult: null,
        draftKnown: {
          gender: 'male',
          calendarType: 'solar',
          year: 1995,
          month: 1,
          day: 1,
          isLeapMonth: false,
          birthPlace: '',
          useTrueSolarTime: false,
          profile: { appearance: '', personality: '', siblings: '', parents: '' },
          milestones: [],
          extraNote: '',
        },
        onApplyShichen: noop,
      }),
    );
    assert.ok(reversePromptHtml.includes('时辰逆推提示词'));
    assert.ok(reversePromptHtml.includes('约 7 字'));
  });

  function createHookRunner() {
    const slots: any[] = [];
    const pending: Array<() => void> = [];
    const cleanups = new Map<number, () => void>();
    let cursor = 0;
    function useMemo<T>(fn: () => T, deps?: readonly unknown[]) {
      const index = cursor++;
      const prev = slots[index];
      if (prev && deps && deps.length === prev.deps?.length && deps.every((d, i) => Object.is(d, prev.deps[i]))) {
        return prev.value as T;
      }
      const value = fn();
      slots[index] = { deps, value };
      return value;
    }
    function useEffect(effect: () => (() => void) | void, deps?: readonly unknown[]) {
      const index = cursor;
      useMemo(() => pending.push(() => {
        cleanups.get(index)?.();
        const dispose = effect();
        if (dispose) cleanups.set(index, dispose);
        else cleanups.delete(index);
      }), deps);
    }
    const hooks = {
      useContext: () => ({ close() {} }),
      useEffect,
      useLayoutEffect: useEffect,
      useMemo,
      useCallback: <T>(fn: T, deps?: readonly unknown[]) => useMemo(() => fn, deps),
      useRef: <T>(current: T) => useMemo(() => ({ current }), []),
      useState<T>(initial: T | (() => T)) {
        const index = cursor++;
        if (!(index in slots)) slots[index] = typeof initial === 'function' ? (initial as () => T)() : initial;
        return [slots[index], (next: T | ((cur: T) => T)) => {
          slots[index] = typeof next === 'function' ? (next as (cur: T) => T)(slots[index]) : next;
        }];
      },
      useSyncExternalStore: (_: unknown, getSnapshot: () => unknown) => getSnapshot(),
    };
    const dispatcher = (React as unknown as { __CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE: { H: unknown } })
      .__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE;
    return {
      render<T>(fn: () => T): T {
        cursor = 0;
        const prev = dispatcher.H;
        dispatcher.H = hooks;
        try {
          const result = fn();
          for (const run of pending.splice(0)) run();
          return result;
        } finally {
          dispatcher.H = prev;
        }
      },
      dispose() {
        for (const cleanup of cleanups.values()) cleanup();
        slots.length = 0;
        cleanups.clear();
      },
    };
  }

  function findNodeProps(tree: unknown, match: (props: Record<string, any>) => boolean): Record<string, any> | undefined {
    if (Array.isArray(tree)) {
      for (const child of tree) {
        const found = findNodeProps(child, match);
        if (found) return found;
      }
    } else if (tree && typeof tree === 'object' && 'props' in tree) {
      const props = (tree as { props: Record<string, any> }).props;
      return match(props) ? props : findNodeProps(props.children, match);
    }
  }

  test('applyLocalAgentRecommendationAction 在 autoStartAi 为 true 时透传自动开聊、年份、求测人背景与运势周期', async (t) => {
    installBrowserEnv(t, true);
    const openedResults: any[] = [];
    const quickCasts: any[] = [];
    const fortuneOpens: any[] = [];
    const pendingChartQuestionRef = { current: '' };
    const pendingChartAutoAiRef = { current: false };
    const seededPerson = createDefaultPersonalCase({ id: 'seed-1', name: '默认命主', gender: 'male' });

    const makeDeps = () => ({
      isCurrent: () => true,
      seededPerson,
      compatRelationship: 'general' as const,
      pendingChartQuestionRef,
      pendingChartAutoAiRef,
      setPartnerSeed: noop,
      setCompatRelationship: noop,
      setCompatibilityMethod: noop,
      setPreferredPersonalChartTab: noop,
      openHomeTileWorkbench: noop,
      executeDivination: async () => {},
      quickExecuteHomeTile: async (method: string, q?: string, nums?: number[], opts?: { autoStartAi?: boolean }) => {
        quickCasts.push({ method, q, nums, opts });
      },
      onOpenFortuneAutoAi: (opts: unknown) => {
        fortuneOpens.push(opts);
      },
      navigateToRoute: noop,
      openResult: async (ctx: unknown) => {
        openedResults.push(ctx);
      },
    });

    // 1. 个人命盘 + 显式流年
    await applyLocalAgentRecommendationAction(makeDeps(), {
      method: 'bazi',
      query: '2027年事业走势如何',
      profiles: [{
        year: 1995, month: 8, day: 12, calendarType: 'solar', timeKind: 'exact', timeIndex: 1,
        hour: 2, minute: 0, second: 0, gender: 'female', summary: '1995-08-12 02:00 女',
      }],
      isTwoPerson: false,
      structured: {},
      explicitYear: 2027,
      autoStartAi: true,
    });
    assert.equal(openedResults[0]?.mode, 'personal');
    assert.equal(openedResults[0]?.autoStartAi, true);
    assert.equal(openedResults[0]?.viewState?.flowYear, 2027);

    // 2. 双人合盘 + 显式流年
    await applyLocalAgentRecommendationAction(makeDeps(), {
      method: 'bazi-synastry',
      query: '2026年感情契合度',
      profiles: [
        { year: 1995, month: 5, day: 1, calendarType: 'solar', timeKind: 'exact', timeIndex: 4, hour: 8, minute: 0, second: 0, gender: 'male', summary: '男' },
        { year: 1997, month: 9, day: 15, calendarType: 'solar', timeKind: 'exact', timeIndex: 6, hour: 12, minute: 0, second: 0, gender: 'female', summary: '女' },
      ],
      isTwoPerson: true,
      relationship: 'love',
      structured: {},
      explicitYear: 2026,
      autoStartAi: true,
    });
    assert.equal(openedResults[1]?.mode, 'compatibility');
    assert.equal(openedResults[1]?.autoStartAi, true);
    assert.equal(openedResults[1]?.viewState?.flowYear, 2026);
    assert.equal(openedResults[1]?.viewState?.relationship, 'love');

    // 3. 占卜起卦携带提取出的求测人性别与出生年份
    await applyLocalAgentRecommendationAction(makeDeps(), {
      method: 'liuyao',
      query: '这次面试能过吗',
      profiles: [{
        year: 1998, month: 3, day: 20, calendarType: 'solar', timeKind: 'unknown', timeIndex: 'unknown',
        gender: 'female', summary: '1998年女',
      }],
      isTwoPerson: false,
      structured: {},
      autoStartAi: true,
    });
    assert.equal(quickCasts[0]?.method, 'liuyao');
    assert.equal(quickCasts[0]?.opts?.autoStartAi, true);
    assert.ok(quickCasts[0]?.q?.includes('这次面试能过吗'));
    assert.ok(quickCasts[0]?.q?.includes('性别：女'));
    assert.ok(quickCasts[0]?.q?.includes('出生年：1998年'));

    // 4. 运势直达并触发自动开聊
    await applyLocalAgentRecommendationAction(makeDeps(), {
      method: 'fortune',
      query: '今年整体运势如何',
      profiles: [],
      isTwoPerson: false,
      structured: {},
      fortuneScope: 'yearly',
      autoStartAi: true,
    });
    assert.deepEqual(fortuneOpens[0], { scope: 'yearly', question: '今年整体运势如何', autoStartAi: true });
  });

  test('SingleChartAiPanel 收到 autoStartToken 时自动且仅发起一次 AI 请求，并展示初始提问气泡', async (t) => {
    installBrowserEnv(t, true);
    assert.equal(setWebAiMode('custom', true), true);
    assert.equal(writeWebAiConfig({ baseUrl: 'https://model.example/v1', apiKey: 'sk-test', model: 'gpt-test' }), true);

    const parent = createHookRunner();
    const panel = createHookRunner();
    const parent2 = createHookRunner();
    const panel2 = createHookRunner();
    t.after(() => {
      panel2.dispose();
      parent2.dispose();
      panel.dispose();
      parent.dispose();
    });

    const prevRaf = Object.getOwnPropertyDescriptor(globalThis, 'requestAnimationFrame');
    const prevCancelRaf = Object.getOwnPropertyDescriptor(globalThis, 'cancelAnimationFrame');
    globalThis.requestAnimationFrame = () => 1;
    globalThis.cancelAnimationFrame = () => {};
    t.after(() => {
      if (prevRaf) Object.defineProperty(globalThis, 'requestAnimationFrame', prevRaf);
      else Reflect.deleteProperty(globalThis, 'requestAnimationFrame');
      if (prevCancelRaf) Object.defineProperty(globalThis, 'cancelAnimationFrame', prevCancelRaf);
      else Reflect.deleteProperty(globalThis, 'cancelAnimationFrame');
    });

    const requests: Array<{ messages: Array<{ role: string; content: string }> }> = [];
    t.mock.method(globalThis, 'fetch', async (_url: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? '{}'));
      requests.push({ messages: body.messages });
      const frame = { choices: [{ delta: { content: '测试首轮 AI 解读完成' }, finish_reason: 'stop' }] };
      return new Response(`data: ${JSON.stringify(frame)}\n\ndata: [DONE]\n\n`, {
        headers: { 'content-type': 'text/event-stream' },
      });
    });

    const consumedTokens: number[] = [];
    let tokenValue = 1;
    const promptText = '【命盘资料】\n测试八字盘面\n\n【用户具体问题】\n今年事业走势如何';
    const renderTree = () => {
      const element = parent.render(() => SingleChartAiPanel({
        prompt: promptText,
        method: 'bazi',
        onConfigure: noop,
        initialQuestion: '今年事业走势如何',
        autoStartToken: tokenValue,
        autoStartPending: false,
        onAutoStartConsumed: (token) => {
          consumedTokens.push(token);
          tokenValue = 0;
        },
      })) as ReactElement<Parameters<typeof ChartAiReadingPanel>[0]>;
      return panel.render(() => ChartAiReadingPanel(element.props));
    };

    renderTree();
    await new Promise((resolve) => setTimeout(resolve, 25));

    assert.equal(requests.length, 1);
    assert.deepEqual(consumedTokens, [1]);
    // 提示词里已有用户问题，不应再重复拼接第二条 user 消息
    const userMessages = requests[0]!.messages.filter((m) => m.role === 'user');
    assert.equal(userMessages.length, 1);

    const treeAfter = renderTree();
    const outputNode = findNodeProps(treeAfter, (props) => props.id === 'ai-output');
    assert.ok(outputNode);
    const bubbleNode = findNodeProps(outputNode.children, (props) => typeof props.className === 'string' && props.className.includes('ai-message-user'));
    assert.ok(bubbleNode);
    const storedRaw = window.localStorage.getItem(SINGLE_READINGS_STORAGE_KEY);
    assert.ok(storedRaw && storedRaw.includes('测试首轮 AI 解读完成'));

    // 相同盘面已有保存记录时，即使再次挂载新 token 也不会重复消费额度
    const element2 = parent2.render(() => SingleChartAiPanel({
      prompt: promptText,
      method: 'bazi',
      onConfigure: noop,
      initialQuestion: '今年事业走势如何',
      autoStartToken: 2,
      onAutoStartConsumed: (token) => consumedTokens.push(token),
    })) as ReactElement<Parameters<typeof ChartAiReadingPanel>[0]>;
    panel2.render(() => ChartAiReadingPanel(element2.props));
    await new Promise((resolve) => setTimeout(resolve, 25));
    assert.equal(requests.length, 1);
  });

  test('useResultCalculation 在 autoStartAi 为 true 时立即打开移动端 AI 聊天并在发布盘面后生成单次 autoStartAiToken', async (t) => {
    installBrowserEnv(t, true);
    assert.equal(setWebAiMode('custom', true), true);
    assert.equal(writeWebAiConfig({ baseUrl: 'https://model.example/v1', apiKey: 'sk-test', model: 'gpt-test' }), true);

    const runner = createHookRunner();
    t.after(() => runner.dispose());
    const callbacksRef = { current: {} as any };
    const renderSession = () => runner.render(() => useResultCalculation(callbacksRef, true));

    const session = renderSession();
    await session.controller.openWithContext({
      mode: 'divination',
      activeMethod: 'liuyao',
      question: '近期财运如何',
      autoStartAi: true,
      initialPayload: { question: '近期财运如何' },
      initialResult: {
        summary: { title: '六爻测试盘' },
        prompt: { text: '【六爻盘面】\n测试用神与世应\n\n【用户具体问题】\n近期财运如何' },
      },
    });

    const afterPublish = renderSession();
    assert.equal(afterPublish.state.mobileAssistantOpen, true);
    assert.equal(afterPublish.state.autoStartAiPending, false);
    assert.equal(afterPublish.state.autoStartAiToken, 1);

    afterPublish.consumeAutoStartAi(1);
    afterPublish.setQuestion('补充问题', false);
    assert.equal(renderSession().state.autoStartAiToken, 0);
  });
});

describe("refactored controllers", () => {
  function makeSession(id: string, overrides: Partial<AgentChatSession> = {}): AgentChatSession {
    const now = '2026-12-09T00:00:00.000Z';
    return {
      id,
      title: '新算命对话',
      createdAt: now,
      updatedAt: now,
      attachedCaseId: null,
      attachmentVersion: 0,
      messages: [],
      apiHistory: [],
      ...overrides,
    };
  }

  test('chart-reading-session: flushPartialStreamSnapshot 节流与 rescue 抢救', () => {
    const runtime = createChartReadingRuntime('k1', 1);
    runtime.activeStream = {
      turns: [{ role: 'user', content: '看事业' }],
      context: '',
      model: 'test-model',
      restart: true,
      targetKey: 'k1',
      content: '初步',
      reasoning: '',
      lastSavedFingerprint: '',
      lastSavedAt: Date.now(),
    };

    const savedCalls: Array<{ content: string; reasoning?: string; restarted?: boolean }> = [];
    const onSave = (memory: { context: string; turns: Array<{ content: string; reasoning?: string; restarted?: boolean }> }) => {
      const last = memory.turns.at(-1)!;
      savedCalls.push({ content: last.content, reasoning: last.reasoning, restarted: last.restarted });
      return true;
    };

    // Within 1500ms checkpoint throttle window -> skipped
    flushPartialStreamSnapshot(runtime, 'checkpoint', () => ({ content: '初步内容', reasoning: '思考' }), onSave);
    assert.equal(savedCalls.length, 0);

    // Rescue bypasses throttle and pulls longer buffered text from peekText
    flushPartialStreamSnapshot(runtime, 'rescue', () => ({ content: '初步完整抢救文本', reasoning: '完整思考' }), onSave);
    assert.equal(savedCalls.length, 1);
    assert.equal(savedCalls[0].content, '初步完整抢救文本');
    assert.equal(savedCalls[0].reasoning, '完整思考');
    assert.equal(savedCalls[0].restarted, true);

    // Same fingerprint is deduplicated
    flushPartialStreamSnapshot(runtime, 'rescue', () => ({ content: '初步完整抢救文本', reasoning: '完整思考' }), onSave);
    assert.equal(savedCalls.length, 1);
  });

  test('chart-reading-session: runVersionedPersistence 丢弃乱序旧版本并在失败时回调', async () => {
    const runtime = createChartReadingRuntime('k1', 0);
    const events: string[] = [];

    let resolveOld!: (ok: boolean) => void;
    const oldPromise = new Promise<boolean>((resolve) => { resolveOld = resolve; });
    runVersionedPersistence(runtime, () => oldPromise, {
      onAsyncSuccess: () => events.push('old-ok'),
      onFailure: () => events.push('old-fail'),
    });

    // Newer sync persistence invalidates old async token
    runVersionedPersistence(runtime, () => true, {
      onSyncSuccess: () => events.push('new-ok'),
      onFailure: () => events.push('new-fail'),
    });

    resolveOld(false);
    await Promise.resolve();
    assert.deepEqual(events, ['new-ok']);

    // Sync false failure
    runVersionedPersistence(runtime, () => false, {
      onSyncSuccess: () => events.push('sync-ok'),
      onFailure: () => events.push('sync-fail'),
    });
    assert.deepEqual(events, ['new-ok', 'sync-fail']);
  });

  test('chart-reading-session: resolveStreamTerminalStatus 与 resolveComposerSubmission', () => {
    assert.equal(resolveStreamTerminalStatus('stopped', undefined, true, true), '已停止，已收到的内容已保存。');
    assert.equal(resolveStreamTerminalStatus('stopped', undefined, false, true), '已停止。');
    assert.equal(resolveStreamTerminalStatus('incomplete', undefined, true, false), '回答未完整结束，已保留并保存本次内容，可重试或继续追问。');
    assert.equal(resolveStreamTerminalStatus('incomplete', undefined, false, false), '回答未完整结束，请重试。');
    assert.equal(resolveStreamTerminalStatus('failed', new TypeError('net'), false, true), '无法连接模型服务，请检查地址和网络。');

    const bound = { label: '今年事业走势', prompt: '请详批今年事业运势' };
    assert.deepEqual(resolveComposerSubmission('今年事业走势', bound), {
      content: '请详批今年事业运势',
      displayContent: '今年事业走势',
    });
    assert.deepEqual(resolveComposerSubmission('今年事业走势：重点看跳槽', bound), {
      content: '请详批今年事业运势\n用户补充：重点看跳槽',
      displayContent: '今年事业走势：重点看跳槽',
    });
  });

  test('agent-chat-reconcile: 版本覆盖退役、草稿保留与已删会话过滤、顺序重放', () => {
    const persisted = new Set<string>();
    const pendingNew = new Set<string>(['s1']);
    const overrides = new Map<string, AttachmentOverride>([
      ['s1', { caseId: 'c2', baseAttachmentVersion: 1, baseAttachedCaseId: 'c1' }],
      ['s2', { caseId: 'c3', baseAttachmentVersion: 2, baseAttachedCaseId: 'c1' }],
    ]);
    const stored = [
      makeSession('s1', { attachedCaseId: 'c1', attachmentVersion: 2 }), // version changed -> superseded
      makeSession('s2', { attachedCaseId: 'c1', attachmentVersion: 2 }), // still matches base -> kept
    ];

    reconcileStoredAttachmentsState(stored, persisted, pendingNew, overrides);
    assert.equal(persisted.has('s1'), true);
    assert.equal(pendingNew.has('s1'), false);
    assert.equal(overrides.has('s1'), false);
    assert.equal(overrides.has('s2'), true);

    const draftKeep = makeSession('draft-keep', {
      messages: [{ id: 'u1', role: 'user', content: 'hi', createdAt: '2026-12-09T00:00:00.000Z' }],
    });
    const draftDeleted = makeSession('draft-del', {
      messages: [{ id: 'u2', role: 'user', content: 'bye', createdAt: '2026-12-09T00:00:00.000Z' }],
    });
    const preserved = preserveLocalDraftSessions(
      stored,
      [...stored, draftKeep, draftDeleted],
      persisted,
      overrides,
      pendingNew,
      new Map(),
      'draft-del',
    );
    assert.deepEqual(preserved.map((s) => s.id), ['s1', 's2', 'draft-keep']);

    const writes: PendingTurnWrite[] = [
      {
        sessionId: 's1',
        update: (cur) => cur.map((s) => (s.id === 's1' ? { ...s, title: 'step1' } : s)),
      },
      {
        sessionId: 'missing',
        update: (cur) => cur, // no-op should be retired
      },
      {
        sessionId: 's1',
        update: (cur) => cur.map((s) => (s.id === 's1' ? { ...s, title: `${s.title}-step2` } : s)),
      },
    ];
    const replayed = replayPendingTurnWrites(stored, writes);
    assert.equal(replayed.sessions[0].title, 'step1-step2');
    assert.equal(replayed.remaining.length, 2);
  });

  test('ai-completion-tools: 分片合并、超 8 调用拦截与超长参数拦截', () => {
    const acc = createToolCallAccumulator(true);
    // Late index tying to an id-only fragment
    assert.deepEqual(
      acc.consume([{ id: 'call_1', function: { name: 'calc', arguments: '{"a":' } }], true),
      { changed: 1 },
    );
    assert.deepEqual(
      acc.consume([{ index: 0, id: 'call_1', function: { name: '', arguments: '1}' } }], true),
      { changed: 1 },
    );
    const snap = acc.snapshot();
    assert.equal(snap.length, 1);
    assert.equal(snap[0].id, 'call_1');
    assert.equal(snap[0].function.name, 'calc');
    assert.equal(snap[0].function.arguments, '{"a":1}');

    // Exceeding MAX_AGENT_TOOL_CALLS_PER_ROUND (8)
    const overAcc = createToolCallAccumulator(true);
    const nine = Array.from({ length: 9 }, (_, index) => ({
      index,
      id: `c_${index}`,
      function: { name: 'fn', arguments: '{}' },
    }));
    assert.equal(overAcc.consume(nine, true).rejectedReason, AGENT_TOOL_CALL_LIMIT_FINISH_REASON);
    assert.equal(overAcc.size(), 0);

    // Oversized argument (>256 KiB)
    const bigAcc = createToolCallAccumulator(true);
    const bigArgs = 'x'.repeat(256 * 1024 + 1);
    assert.equal(
      bigAcc.consume([{ index: 0, id: 'big', function: { name: 'fn', arguments: bigArgs } }], true).rejectedReason,
      AGENT_TOOL_CALL_LIMIT_FINISH_REASON,
    );
    assert.equal(bigAcc.size(), 0);
  });

  test('page-lifecycle: 监听 pagehide 与 hidden 可见性切换并在卸载后停止触发', (t) => {
    const prevWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
    const prevDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
    t.after(() => {
      if (prevWindow) Object.defineProperty(globalThis, 'window', prevWindow);
      else delete (globalThis as Record<string, unknown>).window;
      if (prevDocument) Object.defineProperty(globalThis, 'document', prevDocument);
      else delete (globalThis as Record<string, unknown>).document;
    });

    const windowListeners = new Map<string, Set<() => void>>();
    const docListeners = new Map<string, Set<() => void>>();
    const fakeDoc = {
      visibilityState: 'visible',
      addEventListener(event: string, fn: () => void) {
        if (!docListeners.has(event)) docListeners.set(event, new Set());
        docListeners.get(event)!.add(fn);
      },
      removeEventListener(event: string, fn: () => void) {
        docListeners.get(event)?.delete(fn);
      },
    };
    const fakeWindow = {
      addEventListener(event: string, fn: () => void) {
        if (!windowListeners.has(event)) windowListeners.set(event, new Set());
        windowListeners.get(event)!.add(fn);
      },
      removeEventListener(event: string, fn: () => void) {
        windowListeners.get(event)?.delete(fn);
      },
    };
    Object.defineProperty(globalThis, 'window', { value: fakeWindow, configurable: true, writable: true });
    Object.defineProperty(globalThis, 'document', { value: fakeDoc, configurable: true, writable: true });

    let calls = 0;
    const unsubscribe = subscribePageHideRescue(() => {
      calls += 1;
    });

    for (const fn of windowListeners.get('pagehide') ?? []) fn();
    assert.equal(calls, 1);

    fakeDoc.visibilityState = 'visible';
    for (const fn of docListeners.get('visibilitychange') ?? []) fn();
    assert.equal(calls, 1);

    fakeDoc.visibilityState = 'hidden';
    for (const fn of docListeners.get('visibilitychange') ?? []) fn();
    assert.equal(calls, 2);

    unsubscribe();
    for (const fn of windowListeners.get('pagehide') ?? []) fn();
    for (const fn of docListeners.get('visibilitychange') ?? []) fn();
    assert.equal(calls, 2);
  });

  test('select-options: 分组归并、跳过禁用项与首尾边界定位', () => {
    const options = [
      { value: 'a', label: 'A', disabled: true, group: 'G1' },
      { value: 'b', label: 'B', disabled: false, group: 'G1' },
      { value: 'c', label: 'C', disabled: true, group: 'G2' },
      { value: 'd', label: 'D', disabled: false, group: 'G2' },
      { value: 'e', label: 'E', disabled: true },
    ];

    const blocks = groupSelectOptions(options);
    assert.equal(blocks.length, 3);
    assert.equal(blocks[0].group, 'G1');
    assert.deepEqual(
      blocks[0].items.map((item) => item.flatIdx),
      [0, 1],
    );
    assert.equal(blocks[1].group, 'G2');
    assert.equal(blocks[2].group, undefined);

    assert.equal(findEdgeEnabledOptionIndex(options, 'first'), 1);
    assert.equal(findEdgeEnabledOptionIndex(options, 'last'), 3);
    assert.equal(findNextEnabledOptionIndex(options, 1, 1), 3);
    assert.equal(findNextEnabledOptionIndex(options, 3, 1), 1);
    assert.equal(findNextEnabledOptionIndex(options, 1, -1), 3);
    assert.equal(findEdgeEnabledOptionIndex([{ value: 'x', label: 'X', disabled: true }], 'first'), -1);
    assert.equal(findNextEnabledOptionIndex([], 0, 1), -1);
  });

  test('date-picker-utils: 闰年天数、日期时间解析与快捷输入校验', () => {
    assert.equal(daysInMonth(2024, 2), 29);
    assert.equal(daysInMonth(1900, 2), 28);
    assert.equal(daysInMonth(2000, 2), 29);
    assert.equal(daysInMonth(2025, 4), 30);
    assert.equal(daysInMonth(2025, 1), 31);

    assert.deepEqual(parseDateParts('2025-2-30', 1900, 2100, false), ['2025', '02', '28']);
    assert.equal(parseDateParts('2025-2-30', 1900, 2100, true), null);
    assert.deepEqual(parseDateParts('20240229', 1900, 2100, true), ['2024', '02', '29']);

    assert.deepEqual(parseTimeParts('9:5'), ['09', '05']);
    assert.deepEqual(parseTimeParts('0830', true), ['08', '30']);
    assert.deepEqual(parseTimeParts('9时5分', true), ['09', '05']);
    assert.equal(parseTimeParts('24:00', true), null);

    assert.deepEqual(parseQuickDateTime('202402291430'), ['2024', '02', '29', '14', '30']);
    assert.deepEqual(parseQuickDateTime('2024-02-29T09:05'), ['2024', '02', '29', '09', '05']);
    assert.equal(parseQuickDateTime('2023-02-29 12:00'), null);
  });

  test('time-reverse-reading: 快照节流/抢救去重、轮次转换与终止状态文案', () => {
    const snapshot: TimeReverseStreamSnapshot = {
      readingKey: 'tr:test',
      messages: [{ role: 'user', content: '基础提示词' }],
      content: '   ',
      lastSavedFingerprint: '',
      lastSavedAt: 0,
    };

    flushTimeReverseStreamSnapshot(snapshot, 'checkpoint');
    assert.equal(snapshot.lastSavedFingerprint, '');

    snapshot.content = '第一段';
    flushTimeReverseStreamSnapshot(snapshot, 'checkpoint');
    assert.equal(snapshot.lastSavedFingerprint, '3');
    const firstSavedAt = snapshot.lastSavedAt;

    // 1500ms 内 checkpoint 应节流跳过
    snapshot.content = '第一段第二段';
    flushTimeReverseStreamSnapshot(snapshot, 'checkpoint');
    assert.equal(snapshot.lastSavedFingerprint, '3');

    // rescue 绕过 1500ms 节流立即刷新
    flushTimeReverseStreamSnapshot(snapshot, 'rescue');
    assert.equal(snapshot.lastSavedFingerprint, '6');

    // 同指纹 rescue 去重跳过
    const beforeDedupAt = snapshot.lastSavedAt;
    flushTimeReverseStreamSnapshot(snapshot, 'rescue');
    assert.equal(snapshot.lastSavedAt, beforeDedupAt);

    // 超过 1500ms 后 checkpoint 恢复放行
    snapshot.lastSavedAt = firstSavedAt - 2000;
    snapshot.content = '第一段第二段第三段';
    flushTimeReverseStreamSnapshot(snapshot, 'checkpoint');
    assert.equal(snapshot.lastSavedFingerprint, '9');

    const turns = toTimeReverseReadingTurns(
      [
        { role: 'user', content: '系统上下文' },
        { role: 'assistant', content: '初判' },
        { role: 'user', content: '追问' },
        { role: 'assistant', content: '续答' },
      ],
      'stopped',
    );
    assert.equal(turns.length, 3);
    assert.equal(turns[0].status, undefined);
    assert.equal(turns[2].status, 'stopped');

    assert.match(resolveTimeReverseTerminalStatus('completed', true), /逆推分析完成/);
    assert.equal(resolveTimeReverseTerminalStatus('stopped', true), '已停止生成，已收到的内容已保存。');
    assert.equal(resolveTimeReverseTerminalStatus('stopped', false), '已停止生成。');
    assert.match(resolveTimeReverseTerminalStatus('incomplete', true, 'length'), /length/);
    assert.match(resolveTimeReverseTerminalStatus('failed', false, undefined, new TypeError('Failed')), /无法连接模型服务/);
    assert.equal(resolveTimeReverseTerminalStatus('failed', false, undefined, new Error('上游超时')), '上游超时');
  });

  test('builtin-ai-policy: 模型回退去重、流模式、Token 上限、温度与来源可用性', () => {
    assert.deepEqual(
      resolveBuiltinModels({ AI_MODEL: 'deepseek-chat', AI_FALLBACK_MODEL: 'deepseek-chat, qwen-plus, qwen-plus' }),
      ['deepseek-chat', 'qwen-plus'],
    );
    assert.equal(resolveBuiltinStreamMode(undefined), 'stream');
    assert.equal(resolveBuiltinStreamMode('fallback-stream'), 'fallback-stream');
    assert.throws(() => resolveBuiltinStreamMode('invalid-mode'));

    assert.equal(builtinMaxTokens(undefined, '2048'), 2048);
    assert.equal(builtinMaxTokens(9999, '2048'), 2048);
    assert.equal(builtinMaxTokens(undefined, '999999'), 32_768);
    assert.throws(() => builtinMaxTokens(0, '2048'));

    assert.equal(builtinTemperature(undefined, 'gemini-2.5-flash-lite'), 0.35);
    assert.equal(builtinTemperature(undefined, 'deepseek-chat'), undefined);
    assert.equal(builtinTemperature('off', 'gemini-2.5-flash-lite'), undefined);
    assert.equal(builtinTemperature('0.7', 'deepseek-chat'), 0.7);
    assert.throws(() => builtinTemperature('2.5', 'deepseek-chat'));

    const disabled = builtinAiAvailability(new Request('https://sydf.cc/api/ai'), {}, false);
    assert.equal(disabled.configured, false);
    assert.equal(disabled.error?.code, 'FORBIDDEN');

    const untrusted = builtinAiAvailability(
      new Request('https://evil.example/api/ai', { headers: { origin: 'https://evil.example' } }),
      { AI_BUILTIN_ENABLED: 'true', AI_API_KEY: 'sk-test', AI_TRUSTED_ORIGINS: 'https://*.sydf.cc' },
      false,
    );
    assert.equal(untrusted.configured, true);
    assert.equal(untrusted.error?.code, 'FORBIDDEN');

    const trustedWildcard = builtinAiAvailability(
      new Request('https://app.sydf.cc/api/ai', { headers: { origin: 'https://app.sydf.cc' } }),
      { AI_BUILTIN_ENABLED: 'true', AI_API_KEY: 'sk-test', AI_TRUSTED_ORIGINS: 'https://*.sydf.cc', AI_BASE_URL: 'https://api.example.com/v1' },
      false,
    );
    assert.equal(trustedWildcard.error, undefined);
    assert.equal(trustedWildcard.upstreamUrl, 'https://api.example.com/v1/chat/completions');
  });

  function createMemoryStorage(): Storage {
    const map = new Map<string, string>();
    return {
      get length() {
        return map.size;
      },
      clear() {
        map.clear();
      },
      getItem(key: string) {
        return map.get(key) ?? null;
      },
      key(index: number) {
        return [...map.keys()][index] ?? null;
      },
      removeItem(key: string) {
        map.delete(key);
      },
      setItem(key: string, value: string) {
        map.set(key, String(value));
      },
    };
  }

  test('browser-storage: 安全降级读写、受限抛错传播与会话存储隔离', (t) => {
    const prevWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
    const prevLocal = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    const prevSession = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage');
    t.after(() => {
      if (prevWindow) Object.defineProperty(globalThis, 'window', prevWindow);
      else Reflect.deleteProperty(globalThis, 'window');
      if (prevLocal) Object.defineProperty(globalThis, 'localStorage', prevLocal);
      else Reflect.deleteProperty(globalThis, 'localStorage');
      if (prevSession) Object.defineProperty(globalThis, 'sessionStorage', prevSession);
      else Reflect.deleteProperty(globalThis, 'sessionStorage');
    });

    const local = createMemoryStorage();
    const session = createMemoryStorage();
    Object.defineProperty(globalThis, 'window', {
      value: { localStorage: local, sessionStorage: session },
      configurable: true,
      writable: true,
    });

    assert.equal(readBrowserStorage(), local);
    assert.equal(requireBrowserStorage(), local);
    assert.equal(readSessionStorage(), session);

    assert.equal(writeBrowserValue('k_local', 'v1', local), true);
    assert.equal(local.getItem('k_local'), 'v1');
    assert.equal(writeBrowserValue('k_local', null, local), true);
    assert.equal(local.getItem('k_local'), null);

    assert.equal(writeSessionValue('k_sess', 's1', session), true);
    assert.equal(readSessionValue('k_sess', session), 's1');
    assert.equal(writeSessionValue('k_sess', null, session), true);
    assert.equal(readSessionValue('k_sess', session), null);

    const fullStorage = {
      ...local,
      setItem() {
        throw new Error('QuotaExceededError');
      },
    } as unknown as Storage;
    assert.equal(writeBrowserValue('k_quota', 'x', fullStorage), false);
    assert.equal(writeSessionValue('k_quota', 'x', fullStorage), false);

    const blockedWindow = {};
    Object.defineProperty(blockedWindow, 'localStorage', {
      get() {
        throw new DOMException('Blocked by policy', 'SecurityError');
      },
    });
    Object.defineProperty(globalThis, 'window', { value: blockedWindow, configurable: true, writable: true });
    assert.equal(readBrowserStorage(), undefined);
    assert.throws(() => requireBrowserStorage(), /SecurityError|Blocked/);
  });

  test('agent-chat-controller: 快照维护、Ref 引用稳定、草稿增删与卸载中止活动轮次', async (t) => {
    const prevWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
    const prevLocal = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    t.after(() => {
      if (prevWindow) Object.defineProperty(globalThis, 'window', prevWindow);
      else Reflect.deleteProperty(globalThis, 'window');
      if (prevLocal) Object.defineProperty(globalThis, 'localStorage', prevLocal);
      else Reflect.deleteProperty(globalThis, 'localStorage');
    });

    const local = createMemoryStorage();
    const fakeWindow = {
      localStorage: local,
      history: { state: null, replaceState() {} },
      addEventListener() {},
      removeEventListener() {},
    };
    Object.defineProperty(globalThis, 'window', { value: fakeWindow, configurable: true, writable: true });
    Object.defineProperty(globalThis, 'localStorage', { value: local, configurable: true, writable: true });

    const controller = createAgentChatController({
      activeRoute: 'home',
      activeDomainHint: 'home',
      personalCases: [],
      loadAgent: async () => ({
        runAgentTurn: async () => ({ finalContent: 'ok', finishReason: 'stop', toolTraces: [], nextApiHistory: [] }),
        compressApiHistoryToolOutputs: (messages: unknown) => messages,
      }) as never,
    });

    const initialSnap = controller.getSnapshot();
    assert.equal(initialSnap.agentSessions.length, 1);
    assert.equal(initialSnap.agentRunning, false);

    const sessionsRef = controller.agentSessionsRef;
    const runningRef = controller.agentRunningRef;
    const snapshots: AgentChatViewSnapshot[] = [];
    controller.setSnapshotListener((snap) => snapshots.push(snap));

    const unmount = controller.mountAndSubscribe();
    controller.syncActiveSessionEffect();
    controller.syncPersonalCasesDrafts();

    const firstId = controller.getSnapshot().activeAgentSessionId;
    controller.handleAgentNewChat();
    assert.equal(controller.agentSessionsRef, sessionsRef);
    assert.equal(controller.agentRunningRef, runningRef);
    assert.equal(controller.getSnapshot().agentSessions.length, 2);
    const secondId = controller.getSnapshot().activeAgentSessionId;
    assert.notEqual(secondId, firstId);

    controller.updateOptions({ activeRoute: 'chat', activeDomainHint: 'history', personalCases: [] });
    controller.handleAgentSelectSession(firstId);
    assert.equal(controller.getSnapshot().activeAgentSessionId, firstId);

    controller.handleAgentDeleteSession(secondId);
    assert.equal(controller.getSnapshot().agentSessions.length, 1);
    assert.ok(snapshots.length >= 3);

    const sendPromise = controller.handleAgentSendMessage('测试卸载自动中止');
    assert.equal(controller.agentRunningRef.current, true);
    unmount();
    assert.equal(controller.agentRunningRef.current, false);
    await sendPromise;
  });

  test('fortune-page-helpers: 当期判断、日期步进边界、初始命主定位与每日一卦提示词注入', () => {
    const today = { year: 2026, month: 12, day: 9 };
    assert.equal(isFortuneCurrentTarget({ year: 2026, month: 12, day: 9 }, today, 'daily'), true);
    assert.equal(isFortuneCurrentTarget({ year: 2026, month: 12, day: 8 }, today, 'daily'), false);
    assert.equal(isFortuneCurrentTarget({ year: 2026, month: 12, day: 1 }, today, 'monthly'), true);
    assert.equal(isFortuneCurrentTarget({ year: 2026, month: 1, day: 1 }, today, 'yearly'), true);

    assert.deepEqual(stepFortuneTargetDate({ year: 2026, month: 12, day: 31 }, 'daily', 1), {
      year: 2027,
      month: 1,
      day: 1,
    });
    assert.deepEqual(stepFortuneTargetDate({ year: 2026, month: 1, day: 15 }, 'monthly', -1), {
      year: 2025,
      month: 12,
      day: undefined,
    });
    assert.deepEqual(stepFortuneTargetDate({ year: 2026, month: 12, day: 9 }, 'yearly', 1), {
      year: 2027,
      month: undefined,
      day: undefined,
    });
    assert.equal(stepFortuneTargetDate({ year: 1900, month: 1, day: 1 }, 'yearly', -1), null);
    assert.equal(stepFortuneTargetDate({ year: 2100, month: 12, day: 31 }, 'daily', 1), null);

    const c1 = createDefaultPersonalCase({ id: 'c1', name: '甲' });
    const c2 = createDefaultPersonalCase({ id: 'c2', name: '乙' });
    assert.equal(resolveInitialFortuneCaseId([c1, c2], undefined), 'c1');
    assert.equal(resolveInitialFortuneCaseId([c1, c2], 'c2'), 'c2');
    assert.equal(resolveInitialFortuneCaseId([c1, c2], 'missing'), null);
    assert.equal(resolveInitialFortuneCaseId([], undefined), null);

    const hex = {
      date: '2026-12-09',
      name: '乾为天',
      changedName: '天风姤',
      yaoArray: [9, 7, 7, 7, 7, 7],
      promptText: 'raw',
      drawnAt: 1,
    };
    const injected = buildDailyHexagramPrompt('原提示词', 'daily', true, hex);
    assert.match(injected, /今日一卦/);
    assert.match(injected, /动爻：第1爻/);
    assert.equal(buildDailyHexagramPrompt('原提示词', 'monthly', true, hex), '原提示词');
    assert.equal(buildDailyHexagramPrompt('原提示词', 'daily', false, hex), '原提示词');
  });

  test('AstroLayout & card-art: 世界时统一格式化与牌面路径补零', () => {
    assert.equal(formatUtcZh(undefined), '—');
    assert.equal(formatUtcZh(''), '—');
    assert.equal(formatUtcZh('2026-12-09T08:05:30.123Z'), '2026-12-09 08:05（世界时）');
    assert.equal(formatUtcZh('2026-12-09 18:45:00'), '2026-12-09 18:45（世界时）');
    assert.equal(formatUtcZh('未知时间T文本Z'), '未知时间 文本');

    assert.equal(numberedCardArtworkUrl('tarot', 0), '/cards/tarot/000.webp');
    assert.equal(numberedCardArtworkUrl('lenormand', 7), '/cards/lenormand/007.webp');
    assert.equal(numberedCardArtworkUrl('runes', 24), '/cards/runes/024.webp');
  });

  test('download-blob: 挂载下载链接、触发点击并在指定延迟后释放临时 URL', (t) => {
    const prevDoc = Object.getOwnPropertyDescriptor(globalThis, 'document');
    const prevWin = Object.getOwnPropertyDescriptor(globalThis, 'window');
    t.after(() => {
      if (prevDoc) Object.defineProperty(globalThis, 'document', prevDoc);
      else Reflect.deleteProperty(globalThis, 'document');
      if (prevWin) Object.defineProperty(globalThis, 'window', prevWin);
      else Reflect.deleteProperty(globalThis, 'window');
    });

    const events: string[] = [];
    const fakeLink = {
      href: '',
      download: '',
      click() {
        events.push('click');
      },
      remove() {
        events.push('remove');
      },
    };
    const timers: Array<{ fn: () => void; delay: number }> = [];
    const fakeDoc = {
      body: {
        appendChild(el: unknown) {
          assert.equal(el, fakeLink);
          events.push('append');
        },
      },
      createElement(tag: string) {
        assert.equal(tag, 'a');
        return fakeLink;
      },
    };
    const fakeWin = {
      setTimeout(fn: () => void, delay: number) {
        timers.push({ fn, delay });
        return 1;
      },
    };
    Object.defineProperty(globalThis, 'document', { value: fakeDoc, configurable: true, writable: true });
    Object.defineProperty(globalThis, 'window', { value: fakeWin, configurable: true, writable: true });

    const createMock = t.mock.method(URL, 'createObjectURL', () => 'blob:mock-download');
    const revokeMock = t.mock.method(URL, 'revokeObjectURL', () => {});

    downloadBlob(new Blob(['hello'], { type: 'text/plain' }), 'demo.txt', 12345);
    assert.equal(createMock.mock.callCount(), 1);
    assert.equal(fakeLink.href, 'blob:mock-download');
    assert.equal(fakeLink.download, 'demo.txt');
    assert.deepEqual(events, ['append', 'click', 'remove']);
    assert.equal(timers.length, 1);
    assert.equal(timers[0]!.delay, 12345);
    assert.equal(revokeMock.mock.callCount(), 0);
    timers[0]!.fn();
    assert.equal(revokeMock.mock.callCount(), 1);
    assert.equal(revokeMock.mock.calls[0]!.arguments[0], 'blob:mock-download');
  });

  test('storage-quota: 兼容各浏览器 QuotaExceeded 异常名称与历史错误码', () => {
    assert.equal(isQuotaExceededError(new DOMException('full', 'QuotaExceededError')), true);
    assert.equal(isQuotaExceededError(new DOMException('full', 'NS_ERROR_DOM_QUOTA_REACHED')), true);
    assert.equal(isQuotaExceededError({ code: 22 }), true);
    assert.equal(isQuotaExceededError({ code: 1014 }), true);

    assert.equal(isQuotaExceededError(new Error('network error')), false);
    assert.equal(isQuotaExceededError({ code: 500 }), false);
    assert.equal(isQuotaExceededError(null), false);
    assert.equal(isQuotaExceededError('QuotaExceededError'), false);
  });
});
