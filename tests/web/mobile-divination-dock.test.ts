import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createElement, Fragment } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ResultMobileDock } from '../../src/app/components/shared/ResultMobileDock';
import { MobilePromptPanel, PromptSettingRow, useIsMobileViewport } from '../../src/app/components/shared/MobilePromptPanel';
import { PromptContextDrawer } from '../../src/app/components/shared/PromptContextDrawer';
import { DEFAULT_SUPPLEMENTARY_VALUES } from '../../src/web/workspace/supplementary-info';

describe('mobile divination dock & CSS layer precedence', () => {
  it('live 模式底栏抬高至主导航上方并提升层级，非 live 模式贴底显示', () => {
    const liveHtml = renderToStaticMarkup(
      createElement(ResultMobileDock, {
        live: true,
        assistantOpen: false,
        assistantLabel: '提示词',
        onSelect: () => {},
        action: createElement('button', { type: 'button' }, '复制提示词'),
      }),
    );

    assert.match(liveHtml, /\blive-divination-mobile-dock\b/);
    assert.ok(liveHtml.includes('bottom-[calc(52px+env(safe-area-inset-bottom,0px))]'));
    assert.match(liveHtml, /\bz-880\b/);
    assert.match(liveHtml, /\bpb-2\b/);
    assert.doesNotMatch(liveHtml, /\bbottom-0\b/);
    assert.doesNotMatch(liveHtml, /\bz-820\b/);

    const resultHtml = renderToStaticMarkup(
      createElement(ResultMobileDock, {
        assistantOpen: false,
        assistantLabel: '提示词',
        onSelect: () => {},
        action: createElement('button', { type: 'button' }, '复制提示词'),
      }),
    );

    assert.doesNotMatch(resultHtml, /\blive-divination-mobile-dock\b/);
    assert.match(resultHtml, /\bbottom-0\b/);
    assert.match(resultHtml, /\bz-820\b/);
    assert.ok(resultHtml.includes('pb-[calc(8px+env(safe-area-inset-bottom,0px))]'));
  });

  it('app.css 中的移动端占卜底栏、操作栏、提示词切页与留白规则位于 @layer utilities 而非 @layer components.base', () => {
    const css = readFileSync(join(process.cwd(), 'src/styles/app.css'), 'utf8');
    const utilitiesMarker = '@layer utilities {';
    const utilitiesStart = css.indexOf(utilitiesMarker);
    assert.notEqual(utilitiesStart, -1, 'app.css must contain @layer utilities');

    const beforeUtilities = css.slice(0, utilitiesStart);
    const insideUtilities = css.slice(utilitiesStart);

    const migratedSelectors = [
      '.live-divination-mobile-dock',
      '.ritual-stage-actions.is-mobile-action-dock',
      '.live-prompt-dock.is-mobile-active',
      '.has-mobile-assistant:has(.live-prompt-dock.is-mobile-active)',
      '.workspace-main:not(.is-home):has(.workspace-divination-page) .workspace-page',
    ];

    for (const selector of migratedSelectors) {
      assert.equal(
        beforeUtilities.includes(selector),
        false,
        `${selector} must not remain before @layer utilities`,
      );
      assert.equal(
        insideUtilities.includes(selector),
        true,
        `${selector} must be placed inside @layer utilities`,
      );
    }

    // .workspace-ui-form-actions.is-sticky-mobile (通用表单) 需留在 @layer components.base，以免覆盖 ChartInputView 的 static 类
    assert.equal(
      beforeUtilities.includes('.workspace-ui-form-actions.is-sticky-mobile {'),
      true,
      'general .workspace-ui-form-actions.is-sticky-mobile rule should stay before @layer utilities',
    );
  });

  it('图标按钮使用 inline-flex 同行排布，移动端分段控件禁止孤立换行', () => {
    const drawerHtml = renderToStaticMarkup(
      createElement(PromptContextDrawer, {
        values: DEFAULT_SUPPLEMENTARY_VALUES,
        onChange: () => {},
        open: false,
        onToggle: () => {},
      }),
    );

    assert.match(drawerHtml, /class="live-dock-guide-trigger inline-flex\b/);
    assert.match(drawerHtml, /class="live-dock-guide-trigger-main inline-flex\b/);
    assert.match(drawerHtml, /class="live-dock-guide-trigger-action inline-flex\b/);

    const studioCss = readFileSync(join(process.cwd(), 'src/styles/divination-studio.css'), 'utf8');
    assert.match(studioCss, /\.live-dock-guide-trigger\s*\{\s*@apply inline-flex\b/);
    assert.match(
      studioCss,
      /\.divination-prompt-dock\s*:is\([^)]*\.live-dock-inspiration-btn[^)]*\.live-dock-starter-btn[^)]*\)\s*\{\s*@apply inline-flex\b/,
    );

    const appCss = readFileSync(join(process.cwd(), 'src/styles/app.css'), 'utf8');
    const segmentedBlock = appCss.match(/@media\s*\(max-width:\s*768px\)\s*\{[\s\S]*?\.workspace-ui-segmented[\s\S]*?\n\s*\}/)?.[0] ?? '';
    assert.ok(segmentedBlock.includes('flex-nowrap'), 'mobile .workspace-ui-segmented must use flex-nowrap');
    assert.ok(segmentedBlock.includes('overflow-x-auto'), 'mobile .workspace-ui-segmented must allow horizontal overflow');
    assert.equal(segmentedBlock.includes('flex-wrap'), false, 'mobile .workspace-ui-segmented must not wrap into orphan rows');
  });

  it('MobilePromptPanel 统一移动端提示词页面正常渲染并与占卜/结果页接线完整', () => {
    assert.equal(typeof MobilePromptPanel, 'function');
    assert.equal(typeof PromptSettingRow, 'function');
    assert.equal(typeof useIsMobileViewport, 'function');

    const panelHtml = renderToStaticMarkup(
      createElement(MobilePromptPanel, {
        promptText: '测试提示词正文',
        promptMeta: '~120 tok',
        tier: 'standard',
        tiers: [
          { id: 'brief', label: '精简' },
          { id: 'standard', label: '标准' },
          { id: 'deep', label: '典籍' },
        ],
        onChangeTier: () => {},
        question: '近期事业如何',
        onChangeQuestion: () => {},
        onOpenInspiration: () => {},
        supplementary: DEFAULT_SUPPLEMENTARY_VALUES,
        onChangeSupplementary: () => {},
        settingRows: createElement(
          Fragment,
          null,
          createElement(PromptSettingRow, { label: '问测人性别' }, '男'),
        ),
      }),
    );

    for (const token of ['mobile-prompt-panel', '专属提示词', '精简', '标准', '典籍', '补充背景', '问题灵感', '问测人性别', '预览提示词', '复制到常用 AI', '清空问题']) {
      assert.ok(panelHtml.includes(token), `MobilePromptPanel HTML must include ${token}`);
    }

    const liveDockSource = readFileSync(join(process.cwd(), 'src/app/components/LivePromptAiDock.tsx'), 'utf8');
    assert.ok(liveDockSource.includes('<MobilePromptPanel'), 'LivePromptAiDock must render MobilePromptPanel');
    assert.equal(liveDockSource.includes('MobilePromptSheet'), false);

    const resultDrawerSource = readFileSync(join(process.cwd(), 'src/app/components/result/ResultPromptDrawer.tsx'), 'utf8');
    assert.ok(resultDrawerSource.includes('<MobilePromptPanel'), 'ResultPromptDrawer must render MobilePromptPanel');
    assert.equal(resultDrawerSource.includes('MobilePromptSheet'), false);

    const workbenchSource = readFileSync(join(process.cwd(), 'src/app/components/result/ResultWorkbench.tsx'), 'utf8');
    assert.equal(workbenchSource.includes('MobilePromptSheet'), false);

    const studioCss = readFileSync(join(process.cwd(), 'src/styles/divination-studio.css'), 'utf8');
    assert.equal(
      studioCss.includes('.has-mobile-assistant:has(.live-prompt-dock.is-mobile-active)'),
      false,
      'divination-studio.css must not keep @layer components.responsive rule overridden by utilities',
    );
  });
});
