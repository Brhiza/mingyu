import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { calculate } from '../../src/core';
import {
  BOARD_DENSITY_STORAGE_KEY,
  readBoardDensity,
  writeBoardDensity,
} from '../../src/app/components/boards/shared/board-density';
import { buildBaziRelationGraph } from '../../src/app/components/boards/natal-east/bazi-relations-graph';
import { createDefaultPersonalCase } from '../../src/web/workspace/case-codec';
import { buildCompatibilityChartPayload, buildPersonalChartPayload } from '../../src/web/workspace/case-payload-adapters';
import {
  DEFAULT_COMPAT_SYSTEMS, assembleMultiCompatResult, readSavedCompatSystems, type CompatComputedEntry,
} from '../../src/web/workspace/multi-compat';
import { hydrateResultState } from '../../src/app/components/result/restore-result-state';
import { transformResultPrompt } from '../../src/app/components/result/result-prompt';
import { createResultState } from '../../src/app/components/result/result-state';
import { loadBrowserStyles, renderBoard } from './render-board';

function installMemoryStorage(t: TestContext) {
  const map = new Map<string, string>();
  const storage: Storage = {
    get length() { return map.size; },
    clear() { map.clear(); },
    key: (index) => Array.from(map.keys())[index] ?? null,
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => { map.set(key, value); },
    removeItem: (key) => { map.delete(key); },
  };
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { value: storage, configurable: true, writable: true });
  t.after(() => {
    writeBoardDensity('simple', storage);
    if (original) Object.defineProperty(globalThis, 'localStorage', original);
    else Reflect.deleteProperty(globalThis, 'localStorage');
  });
  return storage;
}

test('buildBaziRelationGraph 识别干支合冲刑害破、去重半合并保证轨道不重叠', () => {
  const graph = buildBaziRelationGraph([
    { key: 'year', label: '年柱', gan: '甲', zhi: '申' },
    { key: 'month', label: '月柱', gan: '己', zhi: '子' },
    { key: 'day', label: '日柱', gan: '庚', zhi: '辰' },
    { key: 'hour', label: '时柱', gan: '乙', zhi: '酉' },
    { key: 'dayun', label: '大运', gan: '辛', zhi: '午' },
    { key: 'liunian', label: '流年', gan: '甲', zhi: '午' },
    { key: 'liuyue', label: '流月', gan: '癸', zhi: '未' },
  ]);

  const stemLabels = graph.stemEdges.map((edge) => edge.label);
  assert.ok(stemLabels.includes('合化土'));
  assert.ok(stemLabels.includes('合化金'));
  assert.ok(stemLabels.includes('相冲'));

  const branchLabels = graph.branchEdges.map((edge) => edge.label);
  assert.ok(branchLabels.includes('三合水'));
  assert.ok(!branchLabels.includes('半合水'), '三合已覆盖同五行半合时不再重复');
  assert.ok(branchLabels.includes('六合土'));
  assert.ok(branchLabels.includes('相冲'));
  assert.ok(branchLabels.includes('相破'));
  assert.ok(branchLabels.includes('自刑'));
  assert.ok(branchLabels.includes('相害'));

  assert.ok(graph.stemNotes.some((note) => note.includes('甲己可合化为土')));
  assert.ok(graph.branchNotes.some((note) => note.includes('申子辰三合水局')));

  for (const edges of [graph.stemEdges, graph.branchEdges]) {
    const byTrack = new Map<number, typeof edges>();
    for (const edge of edges) {
      const list = byTrack.get(edge.track) ?? [];
      list.push(edge);
      byTrack.set(edge.track, list);
    }
    for (const list of byTrack.values()) {
      const ordered = [...list].sort((a, b) => a.minCol - b.minCol);
      for (let i = 1; i < ordered.length; i++) {
        assert.ok(
          ordered[i]!.minCol > ordered[i - 1]!.maxCol,
          `轨道 ${ordered[i]!.track} 发生重叠: ${ordered[i - 1]!.id} vs ${ordered[i]!.id}`,
        );
      }
    }
  }
});

test('盘面详略偏好默认 simple 且可通过 localStorage 持久化并联动五大重型盘面', async (t) => {
  const storage = installMemoryStorage(t);
  loadBrowserStyles(t);

  assert.equal(readBoardDensity(storage), 'simple');
  assert.equal(writeBoardDensity('detailed', storage), true);
  assert.equal(storage.getItem(BOARD_DENSITY_STORAGE_KEY), 'detailed');
  assert.equal(readBoardDensity(storage), 'detailed');
  writeBoardDensity('simple', storage);

  const [
    { BaziBoard },
    { ZiweiBoard },
    { QimenBoard },
    { HexagramBoard },
    { AstrolabeBoard },
  ] = await Promise.all([
    import('../../src/app/components/boards/natal-east/BaziBoard'),
    import('../../src/app/components/boards/natal-east/ZiweiBoard'),
    import('../../src/app/components/boards/traditional/QimenBoard'),
    import('../../src/app/components/boards/traditional/HexagramBoard'),
    import('../../src/app/components/boards/astro/AstrolabeBoard'),
  ]);

  const sample = createDefaultPersonalCase({
    name: '白术',
    gender: 'male',
    calendar: 'solar',
    year: '1990',
    month: '1',
    day: '1',
    birthHour: '12',
    birthMinute: '0',
    birthSecond: '0',
    birthPlace: '北京市',
    longitude: 116.4,
    latitude: 39.9,
    timezone: 8,
  });

  const [baziRes, ziweiRes, astroRes, qimenRes, liuyaoRes] = await Promise.all([
    calculate('bazi', buildPersonalChartPayload(sample, 'bazi', '八字详略测试')),
    calculate('ziwei', buildPersonalChartPayload(sample, 'ziwei', '紫微详略测试')),
    calculate('astrolabe', buildPersonalChartPayload(sample, 'astrolabe', '星盘详略测试')),
    calculate('qimen', {
      question: '奇门详略测试',
      divinationTime: '2026-06-15T12:00:00+08:00',
      qimen: { method: 'zhuanpan', scope: 'hour', juMethod: 'chaibu' },
    }),
    calculate('liuyao', {
      question: '六爻详略测试',
      divinationTime: '2026-06-15T12:00:00+08:00',
      liuyao: { method: 'manual', yaos: [7, 8, 9, 7, 8, 6] },
    }),
  ]);

  writeBoardDensity('simple', storage);
  const baziSimple = await renderBoard(BaziBoard, { method: 'bazi', data: baziRes.data, result: baziRes, personName: '白术' });
  assert.match(baziSimple, /排盘详略切换/);
  assert.match(baziSimple, /合化冲关系图/);
  assert.match(baziSimple, /日主强弱/);
  assert.doesNotMatch(baziSimple, /含藏干五行力量分布/);
  assert.doesNotMatch(baziSimple, /胎元/);
  assert.doesNotMatch(baziSimple, />纳音</);

  const ziweiSimple = await renderBoard(ZiweiBoard, { method: 'ziwei', data: ziweiRes.data, result: ziweiRes, personName: '白术' });
  assert.match(ziweiSimple, /排盘详略切换/);
  assert.doesNotMatch(ziweiSimple, /aria-label="生年四化总览"/);

  const qimenSimple = await renderBoard(QimenBoard, { method: 'qimen', data: qimenRes.data });
  assert.match(qimenSimple, /排盘详略切换/);
  assert.match(qimenSimple, /忌避方位/);
  assert.doesNotMatch(qimenSimple, /应期参考/);
  assert.doesNotMatch(qimenSimple, /吉门：开\/休\/生/);
  assert.doesNotMatch(qimenSimple, /暗癸/);

  const liuyaoSimple = await renderBoard(HexagramBoard, { method: 'liuyao', data: liuyaoRes.data });
  assert.match(liuyaoSimple, /排盘详略切换/);
  assert.match(liuyaoSimple, /hx-ly-overview-grid/);
  assert.match(liuyaoSimple, /本卦 · 主/);
  assert.match(liuyaoSimple, /变卦 · 变/);
  assert.doesNotMatch(liuyaoSimple, /旺衰 \/ 神态/);
  assert.doesNotMatch(liuyaoSimple, /互卦 · 中/);
  assert.doesNotMatch(liuyaoSimple, /常用神煞/);

  const astroSimple = await renderBoard(AstrolabeBoard, { method: 'astrolabe', data: astroRes.data, result: astroRes, personName: '白术' });
  assert.match(astroSimple, /排盘详略切换/);
  assert.match(astroSimple, /太阳/);
  assert.doesNotMatch(astroSimple, /十二宫宫头星座与宫主飞宫/);
  assert.doesNotMatch(astroSimple, /南交点/);

  writeBoardDensity('detailed', storage);
  const baziDetailed = await renderBoard(BaziBoard, { method: 'bazi', data: baziRes.data, result: baziRes, personName: '白术' });
  assert.match(baziDetailed, /合化冲关系图/);
  assert.match(baziDetailed, /含藏干五行力量分布/);
  assert.match(baziDetailed, /胎元/);
  assert.match(baziDetailed, />纳音</);
  assert.match(baziDetailed, /bazi-hidden-item grid grid-cols-/);
  assert.match(baziDetailed, /bazi-stem-revealed/);

  const ziweiDetailed = await renderBoard(ZiweiBoard, { method: 'ziwei', data: ziweiRes.data, result: ziweiRes, personName: '白术' });
  assert.match(ziweiDetailed, /aria-label="生年四化总览"/);

  const qimenDetailed = await renderBoard(QimenBoard, { method: 'qimen', data: qimenRes.data });
  assert.match(qimenDetailed, /吉门：开\/休\/生/);
  assert.match(qimenDetailed, /应期参考/);
  assert.match(qimenDetailed, /暗癸/);

  const liuyaoDetailed = await renderBoard(HexagramBoard, { method: 'liuyao', data: liuyaoRes.data });
  assert.match(liuyaoDetailed, /旺衰 \/ 神态/);
  assert.match(liuyaoDetailed, /常用神煞/);
  assert.match(liuyaoDetailed, /天乙贵人/);
  assert.match(liuyaoDetailed, /本卦 · 主[\s\S]*互卦 · 中[\s\S]*变卦 · 变/);

  const astroDetailed = await renderBoard(AstrolabeBoard, { method: 'astrolabe', data: astroRes.data, result: astroRes, personName: '白术' });
  assert.match(astroDetailed, /十二宫宫头星座与宫主飞宫/);
  assert.match(astroDetailed, /南交点/);
});

test('扩展盘面与合盘详略开关联动：其余重型盘面与双人合盘只留单一详略切换且合图分壳', async (t) => {
  const storage = installMemoryStorage(t);
  loadBrowserStyles(t);

  const [
    { QizhengBoard },
    { VedicBoard },
    { HumanDesignBoard },
    { MayaBoard },
    { LiurenBoard },
    { TaiyiBoard },
    { MingluWikiBoard },
    { BaziSynastryBoard },
  ] = await Promise.all([
    import('../../src/app/components/boards/astro/QizhengBoard'),
    import('../../src/app/components/boards/astro/VedicBoard'),
    import('../../src/app/components/boards/astro/HumanDesignBoard'),
    import('../../src/app/components/boards/astro/MayaBoard'),
    import('../../src/app/components/boards/traditional/LiurenBoard'),
    import('../../src/app/components/boards/traditional/TaiyiBoard'),
    import('../../src/app/components/boards/natal-east/MingluWikiBoard'),
    import('../../src/app/components/boards/natal-east/SynastryBoards'),
  ]);

  const p1 = createDefaultPersonalCase({
    name: '甲方', gender: 'male', calendar: 'solar',
    year: '1990', month: '5', day: '15', birthHour: '12', birthMinute: '0', birthSecond: '0',
    birthPlace: '北京市', longitude: 116.4, latitude: 39.9, timezone: 8,
  });
  const p2 = createDefaultPersonalCase({
    name: '乙方', gender: 'female', calendar: 'solar',
    year: '1992', month: '8', day: '12', birthHour: '10', birthMinute: '30', birthSecond: '0',
    birthPlace: '上海市', longitude: 121.4737, latitude: 31.2304, timezone: 8,
  });

  const [qzRes, vedicRes, hdRes, mayaRes, lrRes, taiyiRes, mingluRes, baziSynRes] = await Promise.all([
    calculate('qizheng', buildPersonalChartPayload(p1, 'qizheng', '七政测试')),
    calculate('vedic', buildPersonalChartPayload(p1, 'vedic', '印占测试')),
    calculate('human-design', buildCompatibilityChartPayload(p1, p2, 'human-design', '人类图合图测试')),
    calculate('maya', buildCompatibilityChartPayload(p1, p2, 'maya', '玛雅合盘测试')),
    calculate('liuren', { question: '六壬测试', divinationTime: '2026-06-15T12:00:00+08:00' }),
    calculate('taiyi', { question: '太乙测试', currentTime: '2026-06-15T04:00:00Z', taiyi: { scope: 'hour' } }),
    calculate('minglu', { question: '命录测试', ...buildPersonalChartPayload(p1, 'bazi', '命录测试') }),
    calculate('bazi-synastry', buildCompatibilityChartPayload(p1, p2, 'bazi-synastry', '八字合盘测试')),
  ]);

  writeBoardDensity('simple', storage);
  const qzSimple = await renderBoard(QizhengBoard, { method: 'qizheng', data: qzRes.data, result: qzRes, personName: '甲方' });
  assert.match(qzSimple, /排盘详略切换/);
  assert.doesNotMatch(qzSimple, /十干化曜/);
  assert.doesNotMatch(qzSimple, /小限年份对照/);

  const vedicSimple = await renderBoard(VedicBoard, { method: 'vedic', data: vedicRes.data, result: vedicRes, personName: '甲方' });
  assert.match(vedicSimple, /排盘详略切换/);
  assert.doesNotMatch(vedicSimple, /八分格力量/);

  const hdSimple = await renderBoard(HumanDesignBoard, { method: 'human-design', data: hdRes.data, result: hdRes, personName: '甲方' });
  assert.match(hdSimple, /human-design-composite-shell/);
  assert.match(hdSimple, /human-design-board-shell/);
  assert.equal((hdSimple.match(/排盘详略切换/g) ?? []).length, 1);

  const mayaSimple = await renderBoard(MayaBoard, { method: 'maya', data: mayaRes.data, result: mayaRes, personName: '甲方' });
  assert.ok(mayaSimple.indexOf('双人合盘') > 0 && mayaSimple.indexOf('双人合盘') < mayaSimple.indexOf('太阳图腾'));
  assert.doesNotMatch(mayaSimple, /排盘详略切换/);
  assert.match(mayaSimple, /地球家族/);

  const lrSimple = await renderBoard(LiurenBoard, { method: 'liuren', data: lrRes.data });
  assert.doesNotMatch(lrSimple, /排盘详略切换/);
  assert.match(lrSimple, /神煞摘要/);

  const taiyiSimple = await renderBoard(TaiyiBoard, { method: 'taiyi', data: taiyiRes.data });
  assert.doesNotMatch(taiyiSimple, /排盘详略切换/);
  assert.match(taiyiSimple, /十六神方位/);

  const mingluSimple = await renderBoard(MingluWikiBoard, { method: 'minglu', data: mingluRes.data });
  assert.match(mingluSimple, /排盘详略切换/);
  assert.match(mingluSimple, /<details[^>]*class="group"/);

  const baziSynSimple = await renderBoard(BaziSynastryBoard, { method: 'bazi-synastry', data: baziSynRes.data, result: baziSynRes });
  assert.equal((baziSynSimple.match(/排盘详略切换/g) ?? []).length, 1);
  assert.doesNotMatch(baziSynSimple, /跨盘合会成局/);

  writeBoardDensity('detailed', storage);
  const qzDetailed = await renderBoard(QizhengBoard, { method: 'qizheng', data: qzRes.data, result: qzRes, personName: '甲方' });
  assert.match(qzDetailed, /十干化曜/);
});

test('合盘默认进入单盘、精选 2 项总览体系并精简提示词', async (t) => {
  installMemoryStorage(t);
  assert.deepEqual(DEFAULT_COMPAT_SYSTEMS, ['bazi-synastry', 'ziwei-synastry']);
  assert.deepEqual(readSavedCompatSystems(), DEFAULT_COMPAT_SYSTEMS);

  const p1 = createDefaultPersonalCase({
    name: '甲方', gender: 'male', calendar: 'solar',
    year: '1990', month: '5', day: '15', birthHour: '12', birthMinute: '0', birthSecond: '0',
    birthPlace: '北京市', longitude: 116.4, latitude: 39.9, timezone: 8,
  });
  const p2 = createDefaultPersonalCase({
    name: '乙方', gender: 'female', calendar: 'solar',
    year: '1992', month: '8', day: '12', birthHour: '10', birthMinute: '30', birthSecond: '0',
    birthPlace: '上海市', longitude: 121.4737, latitude: 31.2304, timezone: 8,
  });

  const state = createResultState();
  assert.equal(state.compatViewMode, 'single');
  hydrateResultState(state, {
    mode: 'compatibility',
    activeMethod: 'bazi-synastry',
    person: p1,
    partner: p2,
    question: '相处重点？',
  });
  assert.equal(state.compatViewMode, 'single');

  hydrateResultState(state, {
    mode: 'compatibility',
    activeMethod: 'bazi-synastry',
    person: p1,
    partner: p2,
    question: '相处重点？',
    viewState: { compatibilityView: 'overview' },
  });
  assert.equal(state.compatViewMode, 'overview');

  const entries: Partial<Record<(typeof DEFAULT_COMPAT_SYSTEMS)[number], CompatComputedEntry>> = {};
  for (const id of DEFAULT_COMPAT_SYSTEMS) {
    const payload = buildCompatibilityChartPayload(p1, p2, id, '适合长期相处吗？', { relationship: 'general' });
    const res = await calculate(id, payload);
    entries[id] = { systemId: id, payload, result: res as CompatComputedEntry['result'] };
  }
  const assembled = assembleMultiCompatResult({
    person1: p1,
    person2: p2,
    selectedSystems: [...DEFAULT_COMPAT_SYSTEMS],
    computedMap: entries,
    relationship: 'general',
    question: '适合长期相处吗？',
  });
  assert.equal(assembled.data.cards.length, 2);
  assert.doesNotMatch(assembled.prompt.text, /【输出要求】|【解读与交付契约】/);

  const overviewPrompt = transformResultPrompt(assembled.prompt.text, 'bazi-synastry', {
    ...state,
    promptDensityTier: 'standard',
    questionDraft: '适合长期相处吗？',
    isCompatOverviewMode: () => true,
  });
  assert.doesNotMatch(overviewPrompt, /【指定解读框架：/);
});

test('DivinationStudioFallback 渲染骨架屏而非纯文本占位', async (t) => {
  loadBrowserStyles(t);
  const { DivinationStudioFallback } = await import('../../src/app/components/divination/DivinationMethodRenderer');
  const markup = await renderBoard(DivinationStudioFallback, { question: '测试问事' });
  assert.match(markup, /ws-skeleton-block/);
  assert.match(markup, /aria-busy="true"/);
  assert.doesNotMatch(markup, /正在加载占卜工作台/);
});

test('BaziFortuneFlow 交节流日流时精简显示并保留完整提示', async () => {
  const { formatFlowDayChoice, formatFlowHourChoice } = await import(
    '../../src/app/components/boards/natal-east/BaziFortuneFlow'
  );

  const daySolar = formatFlowDayChoice('12/7（10:52:32起）', '廿九');
  assert.equal(daySolar.title, '12/7');
  assert.equal(daySolar.subtitle, '10:52起');
  assert.equal(daySolar.tooltip, '12/7（10:52:32起） · 廿九');
  assert.equal(daySolar.solarNote, '流日交节 12/7（10:52:32起）');

  const dayNormal = formatFlowDayChoice('12/8', '三十');
  assert.equal(dayNormal.title, '12/8');
  assert.equal(dayNormal.subtitle, '三十');
  assert.equal(dayNormal.tooltip, undefined);

  const hourStart = formatFlowHourChoice('巳时', '10:52:32–11:00:00');
  assert.equal(hourStart.subtitle, '10:52起');
  assert.equal(hourStart.tooltip, '巳时 10:52:32–11:00:00（交节）');

  const hourEnd = formatFlowHourChoice('巳时', '09:00:00–10:52:32');
  assert.equal(hourEnd.subtitle, '10:52前');
  assert.equal(hourEnd.tooltip, '巳时 09:00:00–10:52:32（交节）');

  const hourNormal = formatFlowHourChoice('午时', '11-13');
  assert.equal(hourNormal.subtitle, '11-13');
  assert.equal(hourNormal.tooltip, undefined);
});

test('BoardDetailCollectorStore 与 BoardModalTrigger 统一收集口径与无 Provider 回退行为', async (t) => {
  loadBrowserStyles(t);
  const React = await import('react');
  const { renderToStaticMarkup } = await import('react-dom/server');
  const { WorkspaceModalProvider } = await import('../../src/app/contexts/WorkspaceModalContext');
  const {
    BoardDetailCollectorProvider,
    BoardDetailCollectorStore,
    BoardModalTrigger,
  } = await import('../../src/app/components/boards/shared/BoardPrimitives');

  const store = new BoardDetailCollectorStore();
  let notifications = 0;
  const unsub = store.subscribe(() => { notifications += 1; });
  store.upsert({ id: 'a', label: '时间依据', title: '时间依据', render: () => 'v1' });
  assert.equal(notifications, 1);
  assert.equal(store.getSnapshot().length, 1);
  store.upsert({ id: 'a', label: '时间依据', title: '时间依据', render: () => 'v2' });
  assert.equal(notifications, 1, '仅更新 render 时不重复触发通知');
  store.upsert({ id: 'b', label: '根气与取用依据', title: '根气依据', render: () => 'r1' });
  assert.equal(notifications, 2);
  assert.equal(store.getSnapshot().map((item) => item.label).join(','), '时间依据,根气与取用依据');
  store.remove('a');
  assert.equal(notifications, 3);
  assert.equal(store.getSnapshot().length, 1);
  unsub();

  const standaloneMarkup = renderToStaticMarkup(
    React.createElement(
      WorkspaceModalProvider,
      null,
      React.createElement(BoardModalTrigger, {
        label: '时间依据',
        facts: [['真太阳时', '12:00']],
      }),
    ),
  );
  assert.match(standaloneMarkup, /wb-detail-trigger-btn/);
  assert.match(standaloneMarkup, /时间依据/);

  const collectedMarkup = renderToStaticMarkup(
    React.createElement(
      WorkspaceModalProvider,
      null,
      React.createElement(
        BoardDetailCollectorProvider,
        null,
        React.createElement(BoardModalTrigger, {
          label: '时间依据',
          facts: [['真太阳时', '12:00']],
        }),
        React.createElement(BoardModalTrigger, {
          label: '经典古籍参断',
          facts: [['来源', '渊海子平']],
        }),
      ),
    ),
  );
  assert.doesNotMatch(collectedMarkup, /wb-detail-trigger-btn/);
});

test('getMethodSchoolRuleSections / countCustomizedMethodSchoolRules / resetMethodSchoolRules 按页筛选与局部重置流派规则', async () => {
  const { DEFAULT_GLOBAL_RULES } = await import('../../src/web/web-settings');
  const {
    countCustomizedMethodSchoolRules,
    getMethodSchoolRuleSections,
    resetMethodSchoolRules,
  } = await import('../../src/web/method-school-rules');

  const liurenSections = getMethodSchoolRuleSections('liuren');
  assert.equal(liurenSections.length, 1);
  assert.deepEqual(
    liurenSections[0]!.fields.map((field) => `${field.group}.${field.key}`),
    ['liuren.guiRenTable', 'liuren.dayNightMode', 'liuren.shehaiMode'],
  );

  const qimenZhuanpan = getMethodSchoolRuleSections('qimen', { rules: DEFAULT_GLOBAL_RULES });
  assert.deepEqual(
    qimenZhuanpan[0]!.fields.map((field) => `${field.group}.${field.key}`),
    ['casting.qimenDefaultMethod', 'qimen.juMethod', 'qimen.centerPalace'],
  );
  const qimenFeipan = getMethodSchoolRuleSections('qimen', {
    rules: { ...DEFAULT_GLOBAL_RULES, casting: { ...DEFAULT_GLOBAL_RULES.casting, qimenDefaultMethod: 'feipan' } },
  });
  assert.deepEqual(
    qimenFeipan[0]!.fields.map((field) => `${field.group}.${field.key}`),
    ['casting.qimenDefaultMethod', 'qimen.juMethod', 'qimen.centerPalace', 'qimen.feipanMode'],
  );

  const baziSections = getMethodSchoolRuleSections('bazi');
  assert.equal(baziSections.length, 2);
  assert.equal(baziSections.reduce((sum, sec) => sum + sec.fields.length, 0), 17);

  assert.deepEqual(getMethodSchoolRuleSections('taiyi'), []);
  assert.deepEqual(getMethodSchoolRuleSections('meihua'), []);

  const customRules = {
    ...DEFAULT_GLOBAL_RULES,
    liuren: { ...DEFAULT_GLOBAL_RULES.liuren, guiRenTable: 'jia-yang-wu-geng-niu' as const },
    ziwei: { ...DEFAULT_GLOBAL_RULES.ziwei, algorithm: 'zhongzhou' as const },
  };
  assert.equal(countCustomizedMethodSchoolRules(liurenSections, customRules), 1);

  const resetLiuren = resetMethodSchoolRules(customRules, liurenSections);
  assert.equal(resetLiuren.liuren.guiRenTable, DEFAULT_GLOBAL_RULES.liuren.guiRenTable);
  assert.equal(resetLiuren.ziwei.algorithm, 'zhongzhou', '重置六壬本页流派不得误伤紫微流派');
  assert.equal(countCustomizedMethodSchoolRules(liurenSections, resetLiuren), 0);
});
