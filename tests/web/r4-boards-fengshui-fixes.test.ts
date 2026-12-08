import assert from 'node:assert/strict';
import test from 'node:test';
import React, { type ReactElement } from 'react';
import { calculate } from '../../src/core';
import { CLASSICAL_PLANETS, WESTERN_PLANET_NAMES_ZH } from '../../src/systems/astrology/constants';
import { calculateHoraryData } from '../../src/systems/horary';
import { generateMeihuaChart } from '../../src/systems/meihua/chart';
import { calculateWuyunLiuqi } from '../../src/systems/wuyun/index';
import { selectHuangjiClassics } from '../../src/systems/classics/huangji';
import { selectWuyunClassics } from '../../src/systems/classics/wuyun';
import { getHexagramNajiaStems, getMonthBreakBranch } from '../../src/systems/liuyao/hexagram';
import { formatAstroHouseSystem } from '../../src/systems/prompt-format';
import { formatQimenXunHead } from '../../src/systems/qimen/layout';
import { getQimenStemHarm, inspectQimenPalaceObstructions, isQimenGateHarm } from '../../src/systems/qimen/palace';
import { starTimeliness } from '../../src/systems/xuankong/rules';
import { DIVINATION_FORM_METHODS } from '../../src/web/workspace/chart-tabs';
import { getDefaultQuestionForMethod } from '../../src/app/components/divination/divination-catalog';
import { DEFAULT_RESULT_QUESTIONS } from '../../src/app/components/result/result-state';
import { setGlobal } from '../fixtures/board-dom';
import { loadBrowserStyles, renderBoard } from './render-board';

const currentTime = '2026-01-15T04:00:00Z';
const question = '核对盘面';
const props = (method: string, data: unknown) => ({ method, data, result: undefined });

test('卜卦退化盘显示七星与审盘原因，只有真实宫头才绘制盘轮', async (t) => {
  loadBrowserStyles(t);
  const { HoraryBoard } = await import('../../src/app/components/boards/astro/HoraryBoard');
  const horary = { houseSystem: 'whole_sign', quesitedHouse: 7 } as const;
  const degenerate = calculateHoraryData({ divinationTime: '2024-01-01T00:00:00Z', horary: {
    ...horary, latitude: 66.56159081410838, longitude: 169.84873659211394,
  } });
  assert.equal(degenerate.asc, null);
  const html = await renderBoard(HoraryBoard, props('horary', degenerate));
  assert.match(html, /黄道与地平重合/);
  assert.match(html, /古典七星落位与尊贵表/);
  assert.doesNotMatch(html, /古典卜卦十二宫星盘图/);
  for (const key of CLASSICAL_PLANETS) assert.ok(html.includes(WESTERN_PLANET_NAMES_ZH[key]), key);

  const regular = calculateHoraryData({ divinationTime: currentTime, horary: { ...horary, latitude: 39.9, longitude: 116.4 } });
  const aspect = { aspect: 'trine', phase: 'applying', orb: 2.25 };
  const chart = { ...regular, significatorAspects: { querentToQuesited: aspect } };
  const regularHtml = await renderBoard(HoraryBoard, props('horary', chart));
  assert.match(regularHtml, /古典卜卦十二宫星盘图/);
  assert.match(regularHtml, /三合（入相，相位偏差 2\.25°）/);
  assert.doesNotMatch(regularHtml, /容许度/);
  assert.doesNotMatch(await renderBoard(HoraryBoard, props('horary', { ...chart, cusps: [] })), /古典卜卦十二宫星盘图/);
});

test('梅花本互变卦按动爻标示上下卦体用，重复卦名不影响位置', async (t) => {
  loadBrowserStyles(t);
  const { HexagramBoard } = await import('../../src/app/components/boards/traditional/HexagramBoard');
  for (const [upperTrigramIndex, lowerTrigramIndex, movingYaoIndex, original] of [
    [1, 1, 1, '乾为天'], [4, 4, 5, '震为雷'], [1, 5, 1, '天风姤'],
  ] as const) {
    const data = generateMeihuaChart(new Date(currentTime), { method: 'random' }, { upperTrigramIndex, lowerTrigramIndex, movingYaoIndex });
    assert.equal(data.originalName, original);
    for (const snapshot of [data, { ...data, yaosDetail: undefined }]) {
      const html = await renderBoard(HexagramBoard, props('meihua', snapshot));
      const cards = [...html.matchAll(/<article class="hx-mh-card[\s\S]*?<\/article>/g)];
      assert.equal(cards.length, 3);
      for (const [card] of cards) {
        const roles = [...card.matchAll(/<small class="[^"]*\btext-primary-strong\b[^"]*">([体用])/g)].map((match) => match[1]);
        assert.deepEqual(roles, [data.yaosDetail[5].tiYong, data.yaosDetail[0].tiYong], original);
      }
    }
  }
});

test('大六壬十二宫仅给天盘旬空落点加虚线', async (t) => {
  loadBrowserStyles(t);
  const { LiurenBoard } = await import('../../src/app/components/boards/traditional/LiurenBoard');
  const { data } = await calculate('liuren', { question, divinationTime: '2026-01-20T12:00:00+08:00' });
  const html = await renderBoard(LiurenBoard, props('liuren', data));
  const cells = [...html.matchAll(/<div style="grid-column:\d;grid-row:\d" class="([^"]*)">[\s\S]*?<small class="text-muted-foreground">([子丑寅卯辰巳午未申酉戌亥])<\/small>/g)];
  assert.equal(cells.length, 12);
  const dashed = cells.filter(([, style]) => style.includes('border-dashed')).map(([, , under]) => under).sort();
  assert.deepEqual(dashed, data.heavenlyPlate.filter(({ isVoid }) => isVoid).map(({ under }) => under).sort());
  assert.notDeepEqual(dashed, [...data.xunKong].sort());
});

test('八宅按年份和坐山匹配不同顺序的候选，并提供命卦单盘八方', async (t) => {
  loadBrowserStyles(t);
  const { TraditionBoard } = await import('../../src/app/components/boards/traditional/TraditionBoards');
  const person = { kind: 'birth', year: 2024, month: 2, day: 4, gender: 'female', timezone: 8 };
  const { data } = await calculate('bazhai', { question, person,
    house: { kind: 'measurement', reading: 'sit', degree: 22.5, northReference: 'true', uncertaintyDegrees: 1 },
  });
  const comparisons = [...data.comparisons].reverse();
  const selected = comparisons[0];
  const house = data.houses.find(({ sitMountain }) => sitMountain === selected.sitMountain)!;
  const mingPalace = data.mingPalaces.find(({ year }) => year === selected.year)!;
  const html = await renderBoard(TraditionBoard, props('bazhai', { ...data, comparisons }));
  assert.ok(html.includes(`${selected.year}年 · 女命 · 坐${house.sitMountain}向${house.facingMountain}`));
  for (const candidate of comparisons) assert.ok(html.includes(`${candidate.year}年 · 坐${candidate.sitMountain}`));
  const differentStar = mingPalace.starPalaces.find((slot) => data.mingPalaces[0].starPalaces
    .some((other) => slot.direction === other.direction && slot.relation !== other.relation));
  assert.ok(differentStar);
  assert.ok(html.includes(`<small>${differentStar.relation}</small>`));

  const personal = await calculate('bazhai', { question, person: { kind: 'gua', mingGua: '坎' } });
  const personalHtml = await renderBoard(TraditionBoard, props('bazhai', personal.data));
  assert.match(personalHtml, /bz-eight-grid/);
  assert.equal([...personalHtml.matchAll(/>命 [^<]+·[吉凶]</g)].length, 8);
  for (const { label, direction, luck } of personal.data.mingPalaces[0].palaces) {
    assert.ok(personalHtml.includes(`${direction} · `));
    assert.ok(personalHtml.includes(`命 ${label}·${luck}`));
  }
});

test('小六壬未选宫复用引擎方位与吉、迟滞、凶阻三态', async (t) => {
  loadBrowserStyles(t);
  const { TraditionBoard } = await import('../../src/app/components/boards/traditional/TraditionBoards');
  const { data } = await calculate('xiaoliuren', { question, divinationTime: currentTime });
  const html = await renderBoard(TraditionBoard, props('xiaoliuren', { ...data, sequence: undefined }));
  assert.match(html, /wb-badge-neutral">迟滞<\/span><\/div><small>玄武 · 土 · 西南／东北 · 平迟/);
  assert.match(html, /六合 · 水 · 正北／西南 · 吉/);
  assert.match(html, /wb-badge-good">吉</);
  assert.match(html, /wb-badge-warn">凶阻</);
  assert.doesNotMatch(html, /玄武\/螣蛇/);
});

test('姓名读取喜用命中字与三才运势，字典搜索显示 items', async (t) => {
  loadBrowserStyles(t);
  const { TraditionBoard } = await import('../../src/app/components/boards/traditional/TraditionBoards');
  const { data: name } = await calculate('chinese-name', { question, fullName: '李清海', preferredElements: ['水'] });
  const html = await renderBoard(TraditionBoard, props('chinese-name', name));
  assert.match(html, /喜水（命中清、海）/);
  assert.ok(html.includes(name.analysis.sancaiEvidence.relations.map(({ explanation }) => explanation).join(' ｜ ')));
  const { data: dictionary } = await calculate('character-query', { question, query: { kind: 'search', radical: '木', limit: 3 } });
  assert.ok('items' in dictionary.result);
  const dictionaryHtml = await renderBoard(TraditionBoard, props('character-query', dictionary));
  assert.match(dictionaryHtml, /汉字解析[\s\S]*?共 3 字/);
  for (const { char, kangxiStrokes } of dictionary.result.items) {
    assert.ok(dictionaryHtml.includes(`>${char}</strong>`));
    assert.ok(dictionaryHtml.includes(`康熙${kangxiStrokes}画`));
  }
});

test('皇极年月日时和六日逐爻主盘同时保留值年背景与当盘各卦', async (t) => {
  loadBrowserStyles(t);
  const { TaiyiBoard } = await import('../../src/app/components/boards/traditional/TaiyiBoard');
  for (const huangji of [
    { mode: 'datetime', date: currentTime },
    { mode: 'six-day', dateTime: '2026-08-24T15:30:00+08:00', calendarModel: 'six-day-seven-part' },
  ] as const) {
    const { data } = await calculate('huangji-jingshi', { question, huangji });
    const html = await renderBoard(TaiyiBoard, props('huangji-jingshi', data));
    assert.match(html, /值卦层级与卦变/);
    const labels = huangji.mode === 'datetime' ? ['值年卦', '月经卦', '旬纬卦', '日卦', '时经卦'] : ['经卦', '当日变卦', '时变卦'];
    const hexagrams = huangji.mode === 'datetime' ? data.chart.dateTimeForecast.hexagrams : data.chart.sixDayCycle.hexagrams;
    for (const [index, { name }] of Object.values(hexagrams).entries()) {
      assert.ok(html.includes(`<b>${labels[index]}</b>`));
      assert.ok(html.includes(`<strong>${name}</strong>`));
    }
  }
});

test('太乙和皇极范围盘列出半开时段，默认展示首个分支的单盘', async (t) => {
  loadBrowserStyles(t);
  const { TaiyiBoard } = await import('../../src/app/components/boards/traditional/TaiyiBoard');
  const range = { start: '2024-02-19T02:30:00Z', end: '2024-02-19T04:30:00Z' };
  const input = { question, currentTime, range };
  const taiyi = await calculate('taiyi', { ...input, taiyi: { scope: 'hour' } });
  const huangji = await calculate('huangji-jingshi', { ...input, huangji: { mode: 'datetime' } });
  for (const [method, { data }, title] of [
    ['taiyi', taiyi, '太乙神数九宫盘'], ['huangji', huangji, '年月日时经纬卦'],
  ] as const) {
    assert.ok('branches' in data);
    assert.ok(data.branches.length >= 2);
    const html = await renderBoard(TaiyiBoard, props(method, data));
    assert.match(html, /起点含、终点不含/);
    assert.match(html, /aria-pressed="true">分支 1 \[2024-02-19 10:30:00, 2024-02-19 \d\d:00:00\)/);
    assert.match(html, /aria-pressed="false">分支 2 \[/);
    assert.ok(html.includes(title));
    for (const branch of [data.branches[0], data.branches.at(-1)!]) {
      const branchHtml = await renderBoard(TaiyiBoard, props(method, { ...data, branches: [branch] }));
      const singleHtml = await renderBoard(TaiyiBoard, props(method, { chart: branch.chart }));
      assert.ok(branchHtml.endsWith(singleHtml));
    }
  }
});

test('看板典籍从皇极 position 与五运司天在泉的规范键取得相同摘录', async () => {
  const { resolveBoardClassicsData } = await import('../../src/app/components/boards/shared/board-classics');
  const { data } = await calculate('huangji-jingshi', { question, huangji: { mode: 'year', year: 2026 } });
  const huangji = await resolveBoardClassicsData('huangji-jingshi', data);
  assert.deepEqual(huangji?.excerpts, selectHuangjiClassics(['元', '会', '运', '世']));
  const chart = calculateWuyunLiuqi({ year: 2026 });
  const expected = selectWuyunClassics(['丙辛化水', '少阴君火司天', '阳明燥金在泉']);
  assert.equal(expected.length, 3);
  for (const annualMovement of [chart.annualMovement, { name: chart.annualMovement.name }]) {
    const wuyun = await resolveBoardClassicsData('wuyun-liuqi', { chart: { ...chart, annualMovement } });
    assert.deepEqual(wuyun?.excerpts, expected);
  }
});

test('数字能量优先读取 formula，兼容保存结果 energyFormula', async () => {
  const { NumberEnergyResult } = await import('../../src/app/views/NumberEnergyResult');
  const { data } = await calculate('number-energy', { question, value: '102503' });
  assert.ok(data.formula);
  const fresh = await renderBoard(NumberEnergyResult, { data: { ...data, energyFormula: '旧规则' }, value: '102503' });
  assert.ok(fresh.includes(data.formula));
  assert.doesNotMatch(fresh, /旧规则/);
  assert.match(await renderBoard(NumberEnergyResult, { data: { energyFormula: '旧规则' }, value: '102503' }), /换算规则<\/strong><span>旧规则/);
});

test('牙牌古法三轮仅在有总等级时为总开数加分隔符', async (t) => {
  loadBrowserStyles(t);
  const { YapaiBoard } = await import('../../src/app/components/boards/cards/YapaiBoard');
  const { data } = await calculate('yapai', { question, currentTime, yapai: { spread: 'classical-full', selectionMode: 'random' } });
  assert.ok(data.classical);
  const html = await renderBoard(YapaiBoard, props('yapai', data));
  assert.ok(html.includes(`<p>三轮合计 ${data.classical.totalOpenings} 开</p>`));
  const graded = await renderBoard(YapaiBoard, props('yapai', { ...data, classical: { ...data.classical, grade: '上上' } }));
  assert.ok(graded.includes(`<p>三轮合计 ${data.classical.totalOpenings} 开 · 上上</p>`));
});

test('紫微合盘表头区分宫数和双向叠宫条数', async (t) => {
  loadBrowserStyles(t);
  const { ZiweiSynastryBoard } = await import('../../src/app/components/boards/natal-east/ZiweiSynastryBoard');
  const person1 = { gender: 'female', birth: { year: 1990, month: 5, day: 15, clock: { kind: 'exact', hour: 14, minute: 30, second: 0 }, timezone: 8 } };
  const person2 = { gender: 'male', birth: { year: 1992, month: 8, day: 12, clock: { kind: 'exact', hour: 9, minute: 0, second: 0 }, timezone: 8 } };
  const { data } = await calculate('ziwei-synastry', { question, person1, person2 });
  const html = await renderBoard(ZiweiSynastryBoard, props('ziwei-synastry', data));
  assert.match(html, /同支叠宫 12 宫 · 双向 24 条/);
  assert.match(html, /同支叠宫与流年同步[\s\S]*?12宫/);
});

test('宿曜 28 年条默认取斗，兼容显式归并并优先读取流年规则', async (t) => {
  loadBrowserStyles(t);
  const { SuyaoBoard } = await import('../../src/app/components/boards/astro/SuyaoBoard');
  const input = { question, person1: { year: 1990, month: 5, day: 15, timezone: 8 }, targetDate: { year: 2011, month: 6, day: 1 } };
  const { data } = await calculate('suyao', input);
  assert.equal(data.timing.year.oxMergeRule, 'dou');
  const defaultHtml = await renderBoard(SuyaoBoard, props('suyao', data));
  assert.equal(defaultHtml.match(/2010年<\/small><strong>([^<]+)/)?.[1], '斗宿');
  for (const [yearRule, optionRule, expected] of [
    [undefined, undefined, '斗宿'], [undefined, 'nv', '女宿'], [undefined, 'dou', '斗宿'],
    ['nv', 'dou', '女宿'], ['dou', 'nv', '斗宿'],
  ] as const) {
    const snapshot = { ...data, options: { oxMergeRule: optionRule }, timing: { ...data.timing, year: { ...data.timing.year, oxMergeRule: yearRule } } };
    const html = await renderBoard(SuyaoBoard, props('suyao', snapshot));
    assert.equal(html.match(/2010年<\/small><strong>([^<]+)/)?.[1], expected);
  }
});

test('立春前住宅向导、报告和户型图提示词共用流年，房间参考真北朝向', async (t) => {
  loadBrowserStyles(t);
  const { default: Workbench } = await import('../../src/app/components/fengshui/FengShuiWorkbench');
  const { FloorPlanOverlayTab } = await import('../../src/app/components/fengshui/FloorPlanOverlayTab');
  const { RoomDirectionPicker } = await import('../../src/app/components/fengshui/RoomDirectionPicker');
  const { createDefaultHouseProfile, PROFILES_STORAGE_KEY } = await import('../../src/app/components/fengshui/fengshui-store');
  const { computeAnnualFengShuiSha, computeWorkbenchSnapshot } = await import('../../src/app/components/fengshui/fengshui-engine');
  const profile = createDefaultHouseProfile({ constructionYear: 2020, orientationKind: 'degree', degreeReading: 'facing',
    degree: 20, northReference: 'magnetic', magneticDeclination: 10, flowGranularity: 'date', flowDate: '2026-01-15', flowYear: 2026 });
  const snapshot = computeWorkbenchSnapshot(profile);
  assert.equal(snapshot.correctedDegree, 210);
  assert.equal(snapshot.rawResidentialResult.data.xuankong?.flow?.year.year, 2025);
  const annual = computeAnnualFengShuiSha(2025);
  for (const palace of annual.annualPalaces) assert.equal(snapshot.palaces.find(({ earth }) => earth === palace.earth)?.xuankong?.yearStar, palace.star);

  setGlobal(t, 'window', { localStorage: { getItem: (key: string) => key === PROFILES_STORAGE_KEY
    ? JSON.stringify({ version: 1, activeId: profile.id, profiles: [profile] }) : null } });
  const workbenchProps = { personalCases: [], onExecuteDivination() {}, onOpenAlmanacPreset() {} };
  const wizard = await renderBoard(Workbench, workbenchProps);
  assert.match(wizard, /指南针角度[^>]*value="20"/);
  assert.match(wizard, /rotate\(30 130 130\)/);
  assert.match(wizard, /2025忌动土/);
  assert.doesNotMatch(wizard, /2026忌动土/);
  const rooms = findRenderProps(renderHookTree(() => Workbench(workbenchProps), [undefined, 3]),
    (element) => element.type === RoomDirectionPicker);
  assert.equal(rooms?.facingSideDir, '东北');

  profile.hasCompletedWizard = true;
  const report = await renderBoard(Workbench, workbenchProps);
  assert.match(report, /面向 30°/);
  assert.match(report, /2025年（乙巳）动土与旺位/);
  assert.doesNotMatch(report, /2026年（丙午）动土与旺位/);
  const overlay = renderHookTree(() => FloorPlanOverlayTab({ profile, snapshot, async onUpdateProfile() { return true; } }));
  const copy = findRenderProps(overlay, (element) => element.props.label === '复制提示词');
  assert.match(String(copy?.text), /2025（乙巳）年流年神煞/);
  assert.doesNotMatch(String(copy?.text), /2026（丙午）年流年神煞/);
  const direction = annual.annualPalaces.find(({ star }) => star === 5)?.direction;
  assert.ok(String(copy?.text).includes(`流年五黄：${direction}`));
});

test('奇门与六爻看板直接复用引擎口径，九宫击刑入墓门迫与纳甲月破零分歧', () => {
  const stems = ['乙', '丙', '丁', '戊', '己', '庚', '辛', '壬', '癸'] as const;
  for (let gong = 1; gong <= 9; gong++) {
    for (const stem of stems) {
      const checks = inspectQimenPalaceObstructions({
        gong,
        name: `${gong}宫`,
        direction: '',
        element: '',
        diPan: { stem: '戊' },
        tianPan: { star: '天蓬', stem },
        renPan: { door: '休门' },
        shenPan: { god: '值符' },
      });
      const expected = checks.punishments.includes(stem) && checks.tombs.some((t) => t.stem === stem) ? '刑墓'
        : checks.punishments.includes(stem) ? '击刑'
        : checks.tombs.some((t) => t.stem === stem) ? '入墓' : '';
      assert.equal(getQimenStemHarm(stem, gong), expected);
    }
    assert.equal(isQimenGateHarm('伤门', gong), gong === 2 || gong === 5 || gong === 8);
    assert.equal(isQimenGateHarm('开门', gong), gong === 3 || gong === 4);
  }
  assert.equal(getQimenStemHarm('己', 8), '入墓');
  assert.equal(getQimenStemHarm('庚', 8), '刑墓');
  assert.equal(getQimenStemHarm('癸', 2), '入墓');
  assert.equal(formatQimenXunHead('丙寅'), '甲子戊');
  assert.equal(formatQimenXunHead('癸未'), '甲戌己');
  assert.deepEqual(getHexagramNajiaStems('乾', '坤'), { inner: '甲', outer: '癸' });
  assert.equal(getMonthBreakBranch('丙子'), '午');
  assert.equal(starTimeliness(5, 4), '五黄煞');
  assert.equal(formatAstroHouseSystem('regiomontanus'), '雷吉奥蒙塔努斯');
  assert.equal(formatAstroHouseSystem('alcabitius'), '阿尔卡比特');
  for (const method of DIVINATION_FORM_METHODS) {
    assert.ok(DEFAULT_RESULT_QUESTIONS.has(getDefaultQuestionForMethod(method)), method);
  }
});

function renderHookTree(render: () => ReactElement, state: unknown[] = []) {
  const dispatcher = (React as unknown as { __CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE: { H: unknown } })
    .__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE;
  let index = 0;
  const original = dispatcher.H;
  dispatcher.H = {
    useState: (initial: unknown) => [state[index++] ?? (typeof initial === 'function' ? initial() : initial), () => {}],
    useMemo: (factory: () => unknown) => factory(),
    useCallback: (callback: unknown) => callback,
    useRef: (current: unknown) => ({ current }),
    useEffect() {},
    useLayoutEffect() {},
    useSyncExternalStore: <T>(_subscribe: unknown, getSnapshot: () => T) => getSnapshot(),
  };
  try { return render(); } finally { dispatcher.H = original; }
}

function findRenderProps(tree: unknown, matches: (node: ReactElement<Record<string, unknown>>) => boolean): Record<string, unknown> | undefined {
  if (Array.isArray(tree)) {
    for (const child of tree) {
      const props = findRenderProps(child, matches);
      if (props) return props;
    }
  } else if (React.isValidElement<Record<string, unknown>>(tree)) {
    return matches(tree) ? tree.props : findRenderProps(tree.props.children, matches);
  }
}
