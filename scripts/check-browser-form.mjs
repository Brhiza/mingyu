import { launchHeadlessChrome } from './browser-cdp.mjs';
import { writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';

const pageUrl = process.env.MINGYU_BROWSER_TEST_URL ?? 'http://127.0.0.1:4173/';
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

let browser;
try {
  browser = await launchHeadlessChrome({ userDataDirPrefix: 'mingyu-browser-' });
  const { send, runtimeErrors } = browser.cdp;
  await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
  const navigation = await send('Page.navigate', { url: pageUrl });
  assert.ok(!navigation.errorText, navigation.errorText);

  const evaluate = async (expression) => {
    const r = await send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    if (r.exceptionDetails) {
      throw Error(`${r.exceptionDetails.text} ${r.exceptionDetails.exception?.description ?? ''}`);
    }
    return r.result.value;
  };

  const waitFor = async (expression, message, attempts = 120) => {
    for (let i = 0; i < attempts; i++) {
      try {
        if (await evaluate(expression)) return;
      } catch (error) {
        if (!/context.*(?:destroyed|not found)|Cannot find context/i.test(String(error))) throw error;
      }
      await pause(100);
    }
    throw new Error(message);
  };

  const reloadPage = async () => {
    const previousDocument = await evaluate('performance.timeOrigin');
    await send('Page.reload');
    await waitFor(`performance.timeOrigin !== ${previousDocument}`, '未完成页面刷新');
  };

  const clickByText = (selector, text) =>
    evaluate(`(() => {
      const list = [...document.querySelectorAll(${JSON.stringify(selector)})];
      const el = list.find((node) => node.textContent?.trim().includes(${JSON.stringify(text)}));
      if (!el) return false;
      el.click();
      return true;
    })()`);

  // 1. 验证 React 根挂载、PWA/图标 Meta 与无遗留测试外壳
  await waitFor(
    "Boolean(document.querySelector('#v2-workspace-root .workspace-shell'))",
    'React 主工作台未挂载',
  );
  const headCheck = await evaluate(`({
    hasLegacyHarness: Boolean(document.querySelector('#legacy-test-harness')),
    hasManifest: Boolean(document.querySelector('link[rel="manifest"]')),
    hasFavicon: Boolean(document.querySelector('link[rel="icon"]')),
  })`);
  assert.equal(headCheck.hasLegacyHarness, false, '生产页面不应再挂载 #legacy-test-harness');
  assert.equal(headCheck.hasManifest, true, '缺少 manifest 声明');
  assert.equal(headCheck.hasFavicon, true, '缺少站点图标声明');

  // 2. 个人命盘全流程（八字 -> 流年年份切换；确认八宅已移出个人命盘标签栏）
  assert.equal(await clickByText('.workspace-topbar-tab', '命盘排盘'), true);
  await waitFor(
    "Boolean([...document.querySelectorAll('button')].find((b) => b.textContent?.trim() === '开始排盘'))",
    '命盘输入表单未渲染',
  );
  // 为依赖精准时分的紫微运限录入实际出生时间。
  assert.equal(await clickByText('label', '精准时间与出生地'), true);
  await waitFor(`Boolean(document.querySelector('button[aria-label="精准时分"]'))`, '精准出生时间模式未启用');
  await evaluate(`document.querySelector('button[aria-label="精准时分"]')?.click()`);
  await waitFor(
    `Boolean(document.querySelector('input[aria-label="选择精准出生时分快捷输入"]'))`,
    '精准时分录入框未出现',
  );
  await evaluate(`(() => {
    const input = document.querySelector('input[aria-label="选择精准出生时分快捷输入"]');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, '14:30');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  await evaluate(`document.querySelector('input[aria-label="选择精准出生时分快捷输入"]')
    .dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))`);
  await waitFor(`Boolean(document.querySelector('button[data-time-value="14:30"]'))`, '精准时分未保存');
  assert.equal(await clickByText('label', '真太阳时'), true);
  assert.equal(await clickByText('button', '开始排盘'), true);
  await waitFor(
    "Boolean(document.querySelector('.workspace-result-page-shell:not([hidden]) .board-view svg, .workspace-result-page-shell:not([hidden]) .board-view > *'))",
    '八字结果盘面未渲染',
  );
  const openPromptEditor = async () => {
    await waitFor("[...document.querySelectorAll('button')].some((b) => b.textContent === '预览与编辑提示词')", '提示词编辑入口未显示');
    assert.equal(await clickByText('button', '预览与编辑提示词'), true);
    await waitFor("[...document.querySelectorAll('button')].some((b) => !b.disabled && b.textContent.startsWith('预览提示词'))", '提示词预览入口未就绪');
    assert.equal(await clickByText('button', '预览提示词'), true);
    await waitFor("(document.querySelector('.workspace-prompt-preview-body pre')?.textContent ?? '').length > 40", '提示词未加载');
  };
  assert.equal(await evaluate("Boolean(document.querySelector('.workspace-prompt-preview-body pre'))"), false);
  await openPromptEditor();

  const hasBazhaiInPersonalNav = await evaluate(`(() => {
    return [...document.querySelectorAll('.workspace-result-navigation button')].some((b) =>
      b.textContent?.trim().includes('八宅'),
    );
  })()`);
  assert.equal(hasBazhaiInPersonalNav, false, '八宅不应再出现在个人命盘结果导航栏中');

  // 紫微运限使用自定义下拉，选项列表挂在 document.body。
  assert.equal(await evaluate(`(() => {
    const next = [...document.querySelectorAll('.workspace-result-navigation button')]
      .find((button) => button.textContent?.includes('紫微'));
    if (!next) return false;
    next.click();
    return !document.querySelector('.workspace-prompt-preview-body pre')?.textContent &&
      document.querySelector('button.is-hero-copy')?.disabled === true;
  })()`), true, '切盘时旧提示词和复制入口应同步失效');
  const yearTrigger = 'button[role="combobox"][aria-label="选择推运年份"]';
  await waitFor(`Boolean(document.querySelector('.board-view:not([hidden]) .ziwei-board-shell') && document.querySelector('${yearTrigger}'))`, '流年年份选择器未出现');
  await evaluate(`document.querySelector('${yearTrigger}').click()`);
  assert.equal(await clickByText('[role="listbox"][aria-label="选择推运年份"] [role="option"]', '2028 年'), true);
  await waitFor(
    `document.querySelector('${yearTrigger}')?.textContent?.includes('2028 年') &&
      (document.querySelector('.workspace-prompt-preview-body pre')?.textContent ?? '').includes('2028')`,
    '切换流年年份后未更新 2028 岁运',
  );
  await evaluate("[...document.querySelectorAll('summary')].find((item) => item.textContent.includes('高级推运与周期扫描')).click()");
  const dailyRange = '[role="combobox"][aria-label="选择手动流日区间"]';
  await waitFor(`Boolean(document.querySelector('${dailyRange}'))`, '展开后未加载高级推运设置');
  await evaluate(`document.querySelector('${dailyRange}').click()`);
  assert.equal(await clickByText('[role="listbox"] [role="option"]', '整周（7天）'), true);
  const dateTrigger = 'button[aria-label="流日起始日期"]';
  await waitFor(`Boolean(document.querySelector('${dateTrigger}'))`, '流日日期入口未显示');
  assert.equal(await evaluate("performance.getEntriesByType('resource').some(({ name }) => name.includes('/date-field-dialog-'))"), false);
  await evaluate(`document.querySelector('${dateTrigger}').click()`);
  await waitFor("Boolean(document.querySelector('input[aria-label=\"流日起始日期快捷输入\"]'))", '点击后未加载日期选择器');
  assert.equal(await clickByText('[role="dialog"] button', '取消'), true);

  // 3b. 双人合盘：合盘场景切换与分析侧重点联动验证
  assert.equal(await clickByText('.workspace-topbar-tab', '命盘排盘'), true);
  assert.equal(await clickByText('.ws-page-tabs button', '双人合盘'), true);
  await waitFor(
    "Boolean([...document.querySelectorAll('button')].some((b) => b.textContent?.trim() === '事业合伙'))",
    '双人合盘场景选择器未渲染',
  );
  assert.equal(await clickByText('button', '事业合伙'), true);
  assert.equal(await clickByText('button', '开始合盘'), true);
  await openPromptEditor();
  await waitFor(
    "Boolean(document.querySelector('.workspace-result-page-shell:not([hidden])') && !document.querySelector('.compat-overview-board-shell') && (document.querySelector('.workspace-prompt-preview-body pre')?.textContent ?? '').includes('【合伙重点】'))",
    '双人合盘默认未进入单盘或未使用事业合伙场景',
  );
  assert.equal(await clickByText('.workspace-ui-tab', '综合合盘'), true);
  await waitFor(
    "Boolean(document.querySelector('.compat-overview-board-shell')?.textContent?.includes('事业合伙') && (document.querySelector('.workspace-prompt-preview-body pre')?.textContent ?? '').includes('关系场景：事业合伙'))",
    '综合合盘标签页未渲染事业合伙总览',
  );

  await reloadPage();
  await waitFor(
    "Boolean(document.querySelector('.compat-overview-board-shell')?.textContent?.includes('事业合伙'))",
    '刷新后未恢复事业合伙总览',
  );
  assert.equal(await clickByText('.compat-overview-board-shell button', '查看完整盘面'), true);
  await waitFor(
    "Boolean(document.querySelector('.board-view:not([hidden]) > *') && !document.querySelector('.compat-overview-board-shell'))",
    '合盘分项未打开',
  );
  await reloadPage();
  await waitFor(
    "Boolean(document.querySelector('.board-view:not([hidden]) > *') && !document.querySelector('.compat-overview-board-shell'))",
    '刷新后未恢复合盘分项',
  );

  // 4. 出生范围扫描（直达 /chart/range 并验证 Web Worker 异步扫描）
  await send('Page.navigate', { url: new URL('/chart/range', pageUrl).toString() });
  await waitFor(
    "Boolean([...document.querySelectorAll('button')].some((b) => b.textContent?.includes('开始扫描')))",
    '出生范围扫描表单未就绪',
  );
  assert.equal(await clickByText('button', '开始扫描'), true);
  await openPromptEditor();
  await waitFor(
    "Boolean(document.querySelector('.workspace-result-page-shell:not([hidden])') && (document.querySelector('.workspace-prompt-preview-body pre')?.textContent ?? '').length > 40)",
    '出生范围扫描结果未打开',
    240,
  );

  // 工具箱是万年历、风水和经籍工具的桌面入口。
  const openStandaloneUtility = async (cardLabel) => {
    assert.equal(await clickByText('.workspace-topbar-tab', '工具箱'), true);
    await waitFor(`Boolean(document.querySelector('[data-testid="tools-hub-page"] button'))`, '工具箱入口未渲染');
    assert.equal(await clickByText('[data-testid="tools-hub-page"] button', cardLabel), true, `未找到工具「${cardLabel}」`);
  };

  await openStandaloneUtility('万年历');
  await waitFor("Boolean([...document.querySelectorAll('button')].some((b) => b.textContent?.includes('天文历法')))", '天文历法入口按钮未加载');
  assert.equal(await clickByText('button', '天文历法'), true);
  await waitFor("Boolean(document.querySelector('[role=\"dialog\"] .workspace-calendar-page .almanac-astro-panel'))", '天文历法弹窗未加载');
  const astro = '[role="dialog"] .workspace-calendar-page .almanac-astro-panel';
  assert.equal(await evaluate(`getComputedStyle(document.querySelector('${astro} .culture-tools-tabbar')).display`),
    'grid', '天文历法未加载工具页样式');
  assert.equal(await clickByText(astro + ' button', '公农历互查'), true);
  await waitFor(`document.querySelector('${astro} dl')?.textContent.includes('香港天文台')`, '未显示公农历双表结果');
  const setConversionDate = async (values) => {
    for (const [index, value] of values.entries()) {
      await evaluate(`(() => {
        const field = document.querySelectorAll('${astro} input[inputmode="numeric"]')[${index}];
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(field, '${value}');
        field.dispatchEvent(new Event('input', { bubbles: true }));
      })()`);
    }
  };
  await setConversionDate([2057, 9, 28]);
  assert.equal(await clickByText(astro + ' button', '立即换算'), true);
  await waitFor(`document.querySelector('${astro} dl')?.textContent.includes('相差一天')`, '未显示 2057 年历表分歧');
  await evaluate(`(() => {
    const field = document.querySelector('${astro} select');
    field.value = 'lunar';
    field.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  await setConversionDate([2033, 11, 1]);
  await evaluate(`document.querySelector('${astro} input[type="checkbox"]').click()`);
  assert.equal(await clickByText(astro + ' button', '立即换算'), true);
  await waitFor(`document.querySelector('${astro} dl')?.textContent.includes('2033-12-22')`, '闰十一月初一反查公历失败');
  assert.equal(await clickByText('[role="dialog"] .workspace-calendar-page .almanac-astro-panel button', '天文时间尺度'), true);
  await waitFor(
    "(() => { const t = document.querySelector('[role=\"dialog\"] .workspace-calendar-page .almanac-astro-panel')?.textContent ?? ''; return t.includes('JD_TT') && t.includes('JD_UT1') && t.includes('换算依据'); })()",
    '天文时间尺度计算结果未展示',
  );
  assert.equal(
    await evaluate(`(() => { const btn = document.querySelector('[role="dialog"] [aria-label="关闭窗口"]'); if (!btn) return false; btn.click(); return true; })()`),
    true,
    '未能关闭天文历法弹窗',
  );
  await waitFor(
    "location.pathname === '/utilities/almanac' && Boolean(document.querySelector('.almanac-topic-grid'))",
    '关闭天文历法弹窗后未回到万年历页面',
  );

  await openStandaloneUtility('周易经文');
  await waitFor("Boolean(document.querySelector('[aria-label=\"汉字经籍子模块\"]'))", '汉字经籍子模块未加载');
  await waitFor(
    "Boolean([...document.querySelectorAll('button')].some((b) => b.textContent?.includes('查询经文')))",
    '周易经文检索界面未就绪',
  );
  assert.equal(await clickByText('button', '查询经文'), true);
  await waitFor(
    "(document.body.innerText ?? '').includes('大哉乾元')",
    '周易经文检索结果未显示《彖传》经文',
  );

  // 6. 已纯 React 化的关键交互模块端到端回归：新建档案、六爻、塔罗、择吉万年历、阳宅风水、汉字字典
  const openUtilitiesTab = openStandaloneUtility;

  // 6a. CaseEditorModal 新建与保存个人档案
  assert.equal(await clickByText('.workspace-topbar-tab', '命盘排盘'), true);
  await waitFor("Boolean(document.querySelector('.ws-page-tabs'))", '命盘工作区未加载');
  assert.equal(await clickByText('.ws-page-tabs button', '双人合盘'), true);
  await waitFor("Boolean(document.querySelector('.person-form-workspace.is-compatibility'))", '双人合盘表单未加载');
  assert.equal(await clickByText('.person-form-workspace button', '选择档案'), true);
  await waitFor(
    "Boolean([...document.querySelectorAll('button')].some((b) => b.textContent?.includes('新建档案')))",
    '个人档案抽屉未打开',
  );
  assert.equal(await clickByText('button', '新建档案'), true);
  await waitFor(
    "Boolean([...document.querySelectorAll('[role=\"dialog\"] button')].some((b) => b.textContent?.includes('保存档案')))",
    '新建档案弹窗未打开',
  );
  await evaluate(`(() => {
    const dlg = [...document.querySelectorAll('[role="dialog"]')].find((node) =>
      node.textContent?.includes('保存档案'),
    );
    const nameInput = dlg?.querySelector('input[placeholder="请输入姓名"]');
    if (!nameInput) throw new Error('未找到档案姓名输入框');
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    setter.call(nameInput, '自动化测试命例');
    nameInput.dispatchEvent(new Event('input', { bubbles: true }));
    nameInput.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  assert.equal(await clickByText('[role="dialog"] button', '保存档案'), true);
  await waitFor(
    "!([...document.querySelectorAll('[role=\"dialog\"] button')].some((b) => b.textContent?.includes('保存档案')))",
    '新建档案弹窗未关闭',
  );
  await waitFor(
    "(document.body.textContent ?? '').includes('自动化测试命例')",
    '新建的个人档案未出现在列表中',
  );
  await evaluate(`(() => {
    const closeBtn = document.querySelector('[data-testid="cases-drawer"] [aria-label="收起抽屉"]');
    if (closeBtn) closeBtn.click();
  })()`);
  await waitFor("!document.querySelector('[data-testid=\"cases-drawer\"]')", '个人档案抽屉未关闭');

  // 6b. 六爻连摇六次并起卦
  assert.equal(await clickByText('.workspace-topbar-tab', '占卜起卦'), true);
  await waitFor("Boolean(document.querySelector('[role=\"tablist\"][aria-label=\"占卜术数选择\"]'))", '占卜输入页未加载');
  assert.equal(await clickByText('[role="tablist"][aria-label="占卜术数选择"] button', '六爻'), true);
  await waitFor("Boolean([...document.querySelectorAll('button')].find((b) => b.textContent?.trim() === '摇钱'))", '六爻起卦方式未渲染');
  assert.equal(await clickByText('button', '摇钱'), true);
  await waitFor("Boolean([...document.querySelectorAll('button')].find((b) => b.textContent?.includes('一键连摇')))", '六爻三钱摇卦工作台未加载');
  assert.equal(await clickByText('button', '一键连摇'), true);
  await waitFor("document.querySelector('.manual-progress-pill')?.textContent === '6 / 6'", '六爻未完成 6 爻连摇');
  assert.equal(await clickByText('button', '开始占卜'), true);
  await openPromptEditor();
  await waitFor(
    "Boolean(document.querySelector('.workspace-result-page-shell:not([hidden])') && (document.querySelector('.workspace-prompt-preview-body pre')?.textContent ?? '').length > 40)",
    '六爻占卜结果未生成',
  );

  // 6c. 塔罗牌阵抽牌与起卦
  assert.equal(await clickByText('.workspace-topbar-tab', '占卜起卦'), true);
  await waitFor("Boolean(document.querySelector('[role=\"tablist\"][aria-label=\"占卜术数选择\"]'))", '返回占卜页面失败');
  assert.equal(await clickByText('[role="tablist"][aria-label="占卜术数选择"] button', '抽牌占卜'), true);
  await waitFor("Boolean(document.querySelector('[data-testid=\"divination-sub-nav\"]'))", '抽牌二级导航未加载');
  assert.equal(await clickByText('[data-testid="divination-sub-nav"] button', '塔罗占卜'), true);
  await waitFor("Boolean(document.querySelector('.card-studio-table .tarot-preview-cards-row'))", '塔罗工作台未渲染');
  assert.equal(await clickByText('.card-table-actions button', '一键抽牌'), true);
  await waitFor(
    "Boolean(document.querySelector('.card-table-board-stage .live-chart-board-host > *'))",
    '塔罗占卜结果未生成',
  );

  // 6d. 万年历择日提交
  await openUtilitiesTab('万年历');
  await waitFor("Boolean(document.querySelector('.almanac-topic-grid'))", '择吉事项选择器未加载');
  assert.equal(await clickByText('button', '开始择日'), true);
  await openPromptEditor();
  await waitFor(
    "Boolean(document.querySelector('.workspace-result-page-shell:not([hidden])') && (document.querySelector('.workspace-prompt-preview-body pre')?.textContent ?? '').length > 40)",
    '择吉日历结果未生成',
  );

  // 6e. 阳宅风水引导式体检：第1步朝向示意图与指南针角度 -> 第2步年份居住人 -> 第3步房间点选 -> 体检报告与户型图弹窗 -> AI 深度解读
  await openUtilitiesTab('阳宅风水');
  await waitFor(
    "Boolean(document.querySelector('[data-testid=\"fengshui-workbench\"] .fs-orientation-diagram'))",
    '阳宅风水引导第1步朝向示意图未渲染',
  );
  await evaluate(`(() => {
    const inp = document.querySelector('[data-testid="fengshui-workbench"] input[aria-label="指南针角度"]');
    if (!inp) throw new Error('指南针角度输入框缺失');
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    setter.call(inp, '270');
    inp.dispatchEvent(new Event('input', { bubbles: true }));
    inp.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  await waitFor(
    "(document.querySelector('.fs-orientation-diagram')?.textContent ?? '').includes('坐东朝西')",
    '输入 270° 后示意图未联动为坐东朝西',
  );
  assert.equal(await clickByText('button', '下一步'), true);
  await waitFor("Boolean(document.body.textContent?.includes('谁来住这套房'))", '第2步未渲染');
  assert.equal(await clickByText('button', '下一步'), true);
  await waitFor("Boolean(document.querySelector('.fs-room-grid'))", '第3步房间网格未渲染');
  assert.equal(await clickByText('.fs-room-grid button', '正南'), true);
  assert.equal(await clickByText('button', '生成报告'), true);
  await waitFor(
    "Boolean(document.body.textContent?.includes('你家房间位置诊断') && document.querySelector('.fs-plain-cards-grid'))",
    '住宅体检报告未渲染',
  );
  assert.equal(await clickByText('button', '户型图 / 手绘体检'), true);
  await waitFor("Boolean(document.querySelector('[role=\"dialog\"][aria-label=\"户型图与手绘体检\"]'))", '户型图弹窗未打开');
  const fsDialog = '[role="dialog"][aria-label="户型图与手绘体检"]';
  await waitFor(
    `Boolean([...document.querySelectorAll('${fsDialog} button')].find((b) => b.textContent?.trim() === '租房单间'))`,
    '户型图上传面板速画模板入口未渲染',
  );
  assert.equal(await clickByText(`${fsDialog} button`, '租房单间'), true);
  const templateTrigger = `${fsDialog} button[role="combobox"][aria-label="套用户型模板"]`;
  await waitFor(`Boolean(document.querySelector('${templateTrigger}'))`, '户型模板选择器未渲染');
  await evaluate(`document.querySelector('${templateTrigger}')?.click()`);
  assert.equal(await clickByText('[role="listbox"][aria-label="套用户型模板"] [role="option"]', 'L型缺角户型'), true);
  await waitFor(
    `Boolean(document.querySelector('${fsDialog} svg[aria-label="户型图矢量编辑画布"] polygon')) &&
      (document.querySelector('${fsDialog}')?.textContent ?? '').includes('明显缺角')`,
    'L 型缺角户型模板未渲染缺角几何体检结果',
  );
  assert.equal(await clickByText(`${fsDialog} button`, '同步标点'), true);
  await waitFor(
    `(document.querySelector('${fsDialog}')?.textContent ?? '').includes('同步为罗盘标点') &&
      document.querySelectorAll('${fsDialog} .fs-marker-pin').length >= 4`,
    'L 型户型未同步生成罗盘标点',
  );
  await evaluate(`(() => {
    const btn = document.querySelector('[role="dialog"] [aria-label="关闭窗口"]');
    if (btn) btn.click();
  })()`);
  assert.equal(await clickByText('button', 'AI 解读'), true);
  await openPromptEditor();
  await waitFor(
    "Boolean(document.querySelector('.workspace-result-page-shell:not([hidden])') && (document.querySelector('.workspace-prompt-preview-body pre')?.textContent ?? '').length > 40)",
    '阳宅风水结果未生成',
  );

  // 6f. 汉字字典查询
  await openUtilitiesTab('汉字字典');
  const hanziInput = 'input[placeholder="输入待查询的汉字"]';
  await waitFor(`Boolean(document.querySelector('${hanziInput}'))`, '汉字字典输入框未就绪');
  await evaluate(`(() => {
    const input = document.querySelector('${hanziInput}');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, '易');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  assert.equal(await clickByText('.culture-tools-input-panel button', '解析汉字'), true);
  await waitFor(
    "(document.querySelector('.culture-tools-result-panel')?.textContent ?? '').includes('易')",
    '汉字字典查询结果未显示「易」字内容',
  );

  // 6g. 每日运势页面冒烟（周期切换）
  await send('Page.navigate', { url: new URL('/fortune', pageUrl).toString() });
  await waitFor(
    "Boolean(document.querySelector('[aria-label=\"运势周期切换\"]')) && (document.body.textContent ?? '').includes('每日运势')",
    '每日运势页面未渲染',
  );
  assert.equal(await clickByText('[aria-label="运势周期切换"] button', '本月'), true);
  await waitFor(
    "Boolean([...document.querySelectorAll('[aria-label=\"运势周期切换\"] button')].find((b) => b.textContent?.includes('本月') && (b.getAttribute('aria-selected') === 'true' || b.getAttribute('aria-pressed') === 'true')))",
    '每日运势未能切换至本月',
  );
  assert.equal(await clickByText('[aria-label="运势周期切换"] button', '今年'), true);
  await waitFor(
    "Boolean([...document.querySelectorAll('[aria-label=\"运势周期切换\"] button')].find((b) => b.textContent?.includes('今年') && (b.getAttribute('aria-selected') === 'true' || b.getAttribute('aria-pressed') === 'true')))",
    '每日运势未能切换至今年',
  );

  // 6h. AI 对话页面冒烟（侧栏收起与展开）
  await send('Page.navigate', { url: new URL('/chat', pageUrl).toString() });
  await waitFor(
    "Boolean(document.querySelector('aside[aria-label=\"历史对话列表\"]')) && Boolean(document.querySelector('textarea'))",
    'AI 对话页面未渲染',
  );
  assert.equal(await clickByText('button', '收起列表'), true);
  await waitFor("!document.querySelector('aside[aria-label=\"历史对话列表\"]')", 'AI 对话列表未能收起');
  assert.equal(await clickByText('button', '会话列表'), true);
  await waitFor("Boolean(document.querySelector('aside[aria-label=\"历史对话列表\"]'))", 'AI 对话列表未能重新展开');

  // 6i. 中屏折叠屏 FoldableDuoDock 冒烟（800×900）
  await send('Emulation.setDeviceMetricsOverride', { width: 800, height: 900, deviceScaleFactor: 2, mobile: false });
  await send('Page.navigate', { url: pageUrl });
  await waitFor(
    "Boolean(document.querySelector('[data-testid=\"foldable-duo-dock\"] nav[aria-label=\"折叠屏主导航\"]'))",
    '中屏折叠屏悬浮导航未渲染',
  );
  const duoUtilBtn = '[data-testid="foldable-duo-dock"] button[aria-label="档案与快捷功能"]';
  await evaluate(`document.querySelector('${duoUtilBtn}')?.click()`);
  await waitFor(
    `document.querySelector('${duoUtilBtn}')?.getAttribute('aria-expanded') === 'true'`,
    '折叠屏伴生快捷面板未展开',
  );
  await evaluate(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`);
  await waitFor(
    `document.querySelector('${duoUtilBtn}')?.getAttribute('aria-expanded') === 'false'`,
    '折叠屏伴生快捷面板未响应 Escape 关闭',
  );
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });

  if (process.env.MINGYU_BROWSER_SCREENSHOT) {
    const shot = await send('Page.captureScreenshot', { format: 'png' });
    await writeFile(process.env.MINGYU_BROWSER_SCREENSHOT, Buffer.from(shot.data, 'base64'));
  }

  // 7. 用可控事件隔离浏览器本身的安装策略。
  await send('Page.enable');
  await send('Page.addScriptToEvaluateOnNewDocument', {
    source: `window.addEventListener('beforeinstallprompt', event => {
      if (event.isTrusted) { event.preventDefault(); event.stopImmediatePropagation(); }
    }, true);`,
  });
  const systemTheme = value => send('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-color-scheme', value }],
  });
  await evaluate("localStorage.removeItem('mingyu-theme-mode')");
  await systemTheme('dark');
  await send('Page.navigate', { url: new URL('/me', pageUrl).toString() });
  const picker = '[data-testid="me-page"] [aria-label="主题模式"]';
  const selected = `document.querySelector('${picker} [aria-pressed="true"]')?.textContent`;
  const scheme = 'getComputedStyle(document.documentElement).colorScheme';
  // 检查与设置提示相同的 Tailwind 组合，防止手动主题只改变页面底色。
  const noticeColor = () => evaluate(`(() => {
    const probe = document.createElement('span');
    probe.className = 'text-emerald-700 dark:text-emerald-400';
    document.body.append(probe);
    const color = getComputedStyle(probe).color;
    probe.remove();
    return color;
  })()`);
  await waitFor(`${selected} === '自动' && ${scheme} === 'dark'`, '初次访问应默认跟随系统深色');
  const darkNotice = await noticeColor();
  assert.equal(await clickByText(picker + ' button', '浅色'), true);
  await waitFor(`${scheme} === 'light' && localStorage.getItem('mingyu-theme-mode') === 'light'`, '浅色覆盖未保存');
  const lightNotice = await noticeColor();
  assert.notEqual(lightNotice, darkNotice, '手动浅色未覆盖系统深色的局部配色');
  assert.equal(await clickByText(picker + ' button', '自动'), true);
  await waitFor(`${scheme} === 'dark' && !document.documentElement.hasAttribute('data-theme')`, '自动模式未解除浅色覆盖');
  await systemTheme('light');
  await waitFor(`${selected} === '自动' && ${scheme} === 'light'`, '系统切换浅色后未自动跟随');
  assert.equal(await noticeColor(), lightNotice);

  const mePage = '[data-testid="me-page"]';
  const installVisible = `document.querySelector('${mePage}').textContent.includes('添加到主屏幕')`;
  assert.equal(await evaluate(installVisible), false);
  await evaluate("window.dispatchEvent(new Event('beforeinstallprompt'))");
  assert.equal(await evaluate(installVisible), false);
  await evaluate(`window.dispatchEvent(Object.assign(new Event('beforeinstallprompt', { cancelable: true }), {
    prompt: async () => { window.installCalls = (window.installCalls || 0) + 1; },
    userChoice: Promise.resolve({ outcome: 'dismissed', platform: 'web' }),
  }))`);
  await waitFor(installVisible, '收到有效安装提示后未显示入口');
  assert.equal(await clickByText(mePage + ' button', '添加到主屏幕'), true);
  await waitFor(`window.installCalls === 1 && !${installVisible}`, '安装提示使用后未隐藏入口');

  // 设置与个人中心应共用偏好，刷新后也要保留显式选择。
  const settings = '.workspace-settings-modal';
  const settingsPicker = settings + ' [aria-label="主题模式"]';
  assert.equal(await clickByText(mePage + ' button', '外观与排盘设置'), true);
  await waitFor(`document.querySelector('${settingsPicker} [aria-pressed="true"]')?.textContent === '自动'`, '设置未同步自动模式');
  assert.equal(await clickByText(settingsPicker + ' button', '深色'), true);
  await waitFor(`${selected} === '深色' && ${scheme} === 'dark'`, '设置修改未同步至个人中心');
  assert.equal(await noticeColor(), darkNotice, '手动深色未覆盖系统浅色的局部配色');
  assert.equal(await clickByText(settings + ' nav button', '应用与数据'), true);
  const settingsText = `document.querySelector('${settings}')?.textContent`;
  await waitFor(`${settingsText}?.includes('导出备份')`, '应用与数据未加载');
  assert.equal(await evaluate(`${settingsText}.includes('安装应用')`), false);
  assert.equal(await clickByText(settings + ' button', '完成'), true);
  await waitFor(`!document.querySelector('${settings}')`, '设置未关闭');
  await reloadPage();
  await waitFor(`${selected} === '深色' && ${scheme} === 'dark'`, '刷新丢失手动深色模式');
  assert.equal(await clickByText(picker + ' button', '自动'), true);
  await waitFor(`${scheme} === 'light' && localStorage.getItem('mingyu-theme-mode') === 'auto'`, '自动模式未保存');
  await send('Emulation.setDeviceMetricsOverride', { width: 320, height: 640, deviceScaleFactor: 2, mobile: true });
  await waitFor(`[...document.querySelectorAll('${picker} button')].filter(button => {
    const rect = button.getBoundingClientRect();
    return rect.width > 0 && rect.left >= 0 && rect.right <= window.innerWidth && button.scrollWidth <= button.clientWidth;
  }).length === 3`, '窄屏主题选项被裁切');

  // 同源的第二个文档触发浏览器原生 storage 事件，覆盖切换与清除两条路径。
  await evaluate(`(() => {
    const frame = document.createElement('iframe');
    frame.id = 'theme-peer';
    frame.hidden = true;
    document.body.append(frame);
    frame.contentWindow.localStorage.setItem('mingyu-theme-mode', 'dark');
  })()`);
  await waitFor(`${selected} === '深色' && ${scheme} === 'dark'`, '未同步其他页面的深色偏好');
  await evaluate(`document.getElementById('theme-peer').contentWindow.localStorage.removeItem('mingyu-theme-mode')`);
  await waitFor(`${selected} === '自动' && ${scheme} === 'light'`, '其他页面清除偏好后未恢复自动模式');
  await evaluate("document.getElementById('theme-peer').remove()");
  // 生产预览用实际安装的 SW 验证缓存，开发服务器不注册离线应用。
  if (await evaluate(`Boolean(document.querySelector('script[type="module"][src^="/assets/index-"]'))`)) {
    await waitFor('Boolean(navigator.serviceWorker?.controller)', '没有接管页面的 Service Worker');
    const ready = await evaluate(`new Promise(resolve => {
      const { port1, port2 } = new MessageChannel();
      const timer = setTimeout(() => { port1.close(); resolve(false); }, 5000);
      port1.onmessage = ({ data }) => {
        clearTimeout(timer);
        port1.close();
        const files = [...document.querySelectorAll('script[type="module"][src^="/assets/index-"], link[rel="stylesheet"][href^="/assets/index-"]')];
        resolve(data.shell === true && files.length >= 2 &&
          files.every(file => data.shellAssets.includes(new URL(file.src || file.href).pathname)));
      };
      navigator.serviceWorker.controller.postMessage({ type: 'CHECK_OFFLINE_SHELL' }, [port2]);
    })`);
    assert.equal(ready, true, '离线壳与当前脚本或样式表不一致');
    const offline = value => send('Network.emulateNetworkConditions', {
      offline: value, latency: 0, downloadThroughput: -1, uploadThroughput: -1,
    });
    await send('Network.enable');
    await offline(true);
    try {
      await reloadPage();
      await waitFor(`!navigator.onLine && ${selected} === '自动' && ${scheme} === 'light'`, '断网后无法恢复个人中心及主题');
    } finally {
      await offline(false);
    }
  }
  await evaluate("window.dispatchEvent(new Event('appinstalled'))");
  await evaluate(`window.dispatchEvent(Object.assign(new Event('beforeinstallprompt'), {
    prompt: async () => {}, userChoice: Promise.resolve({ outcome: 'accepted' }),
  }))`);
  await waitFor("document.body.textContent.includes('已安装为独立应用')", '未收到安装完成事件');
  assert.equal(await evaluate(installVisible), false);

  assert.deepEqual(runtimeErrors, [], `页面运行产生未捕获异常：${runtimeErrors.join('; ')}`);
  console.log('真实 React 工作台端到端浏览器检查通过。');
} finally {
  await browser?.cleanup();
}
