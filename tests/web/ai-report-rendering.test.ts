import assert from 'node:assert/strict';
import { describe, it, type TestContext } from 'node:test';
import React, { type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { AgentMarkdown, extractMarkdownSectionHeadings, type MarkdownSectionHeading } from '../../src/app/components/AgentMarkdown';
import { AiMessageList } from '../../src/app/components/shared/AiReadingBlocks';
import { ONLINE_REPORT_FORMAT_RULE, chartPromptMessages } from '../../src/app/components/shared/useStreamingChartReading';
import { parseAiReport } from '../../src/lib/ai-report-structure';
import { renderMarkdownContent } from '../../src/web/markdown-renderer';

class MockText {
  nodeType = 3;
  constructor(public textContent: string) {}
}

class MockFragment {
  children: Array<MockElement | MockText> = [];
  append(...nodes: Array<MockElement | MockText>) {
    this.children.push(...nodes);
  }
}

class MockElement {
  nodeType = 1;
  tagName: string;
  className = '';
  children: Array<MockElement | MockText> = [];
  attributes = new Map<string, string>();
  dataset: Record<string, string> = new Proxy({}, {
    set: (target, prop: string, val: string) => {
      target[prop] = String(val);
      const attr = `data-${prop.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`)}`;
      this.attributes.set(attr, String(val));
      return true;
    },
  });
  ownerDocument: { createDocumentFragment(): MockFragment };

  constructor(tag: string, ownerDoc: { createDocumentFragment(): MockFragment }) {
    this.tagName = tag.toUpperCase();
    this.ownerDocument = ownerDoc;
  }

  get textContent(): string {
    return this.children.map((c) => c.textContent).join('');
  }
  set textContent(value: string) {
    this.children = value ? [new MockText(value)] : [];
  }
  get lastElementChild(): MockElement | null {
    for (let i = this.children.length - 1; i >= 0; i--) {
      if (this.children[i] instanceof MockElement) return this.children[i] as MockElement;
    }
    return null;
  }
  append(...nodes: Array<MockElement | MockText>) {
    this.children.push(...nodes);
  }
  replaceChildren(...nodes: Array<MockElement | MockText | MockFragment>) {
    this.children = [];
    for (const node of nodes) {
      if (node instanceof MockFragment) this.children.push(...node.children);
      else this.children.push(node);
    }
  }
  setAttribute(name: string, value: string) {
    this.attributes.set(name, value);
  }
}

function createMockDocument() {
  const doc = {
    createElement(tag: string) {
      return new MockElement(tag, doc);
    },
    createTextNode(text: string) {
      return new MockText(text);
    },
    createDocumentFragment() {
      return new MockFragment();
    },
  };
  return doc;
}

function installMockDom(t: TestContext) {
  const doc = createMockDocument();
  const prevDoc = (globalThis as { document?: unknown }).document;
  (globalThis as { document: unknown }).document = doc;
  t.after(() => {
    if (prevDoc === undefined) delete (globalThis as { document?: unknown }).document;
    else (globalThis as { document?: unknown }).document = prevDoc;
  });
  return doc;
}

function createHookRunner() {
  const slots: any[] = [];
  const pending: Array<() => void> = [];
  const cleanups = new Map<number, () => void>();
  let cursor = 0;
  function useMemo<T>(fn: () => T, deps?: readonly unknown[]) {
    const index = cursor++;
    const previous = slots[index];
    if (previous && deps && deps.length === previous.deps?.length && deps.every((d, i) => Object.is(d, previous.deps[i]))) {
      return previous.value as T;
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
  };
  const dispatcher = (React as unknown as { __CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE: { H: unknown } })
    .__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE;
  return {
    render<T>(fn: () => T) {
      cursor = 0;
      const prev = dispatcher.H;
      dispatcher.H = hooks;
      try {
        const tree = fn();
        for (const run of pending.splice(0)) run();
        return tree;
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

function collectTags(node: MockElement): string[] {
  const tags: string[] = [];
  for (const child of node.children) {
    if (child instanceof MockElement) tags.push(child.tagName, ...collectTags(child));
  }
  return tags;
}

describe('AI 流式报告排版与目录提取', () => {
  it('AiMessageList 保持无顶层 Hook 直接可调，区分首轮报告与后续追问区', () => {
    const directTree = AiMessageList({
      messages: [{ role: 'user', content: '原始提示词', displayContent: '今年事业怎么走？' }],
      variant: 'result',
    });
    assert.ok(directTree);

    const html = renderToStaticMarkup(
      React.createElement(AiMessageList, {
        variant: 'result',
        messages: [
          { role: 'user', content: '原始提示词', displayContent: '今年事业怎么走？' },
          { role: 'assistant', content: '> 今年事业整体稳中有进，重点把握秋分前后节奏。\n\n## 核心判断\n今年**稳中有进**。\n\n## 行动建议\n- 先稳主业' },
          { role: 'user', content: '几月份适合变动？' },
          { role: 'assistant', content: '农历八月前后机会较明显。' },
        ],
      }),
    );

    assert.match(html, /ai-message-user/);
    assert.match(html, /ai-report-article/);
    assert.match(html, /ai-report-header/);
    assert.match(html, /解读报告/);
    assert.match(html, /ai-report-toc/);
    assert.match(html, /ai-report-summary/);
    assert.match(html, /ai-report-section-card/);
    assert.match(html, /data-report-section="0"/);
    assert.match(html, />01<\/span>/);
    assert.match(html, />02<\/span>/);
    assert.match(html, /ai-report-body/);
    assert.match(html, /ai-followup-divider/);
    assert.match(html, /追问/);
    assert.match(html, /ai-followup-body/);
    assert.match(html, /复制回复/);
  });

  it('chartPromptMessages 统一在 system 注入轻量在线报告排版约定', () => {
    const bare = chartPromptMessages('仅盘面事实');
    assert.equal(bare[0]?.role, 'system');
    assert.equal(bare[0]?.content, ONLINE_REPORT_FORMAT_RULE);
    assert.equal(bare[1]?.role, 'user');
  });

  it('AgentMarkdown 流式阶段实时输出结构化 DOM，并正确提取顶层章节目录', async (t) => {
    const doc = installMockDom(t);
    const runner = createHookRunner();
    t.after(() => runner.dispose());

    const host = doc.createElement('div');
    let latestSections: ReadonlyArray<MarkdownSectionHeading> = [];

    const streamEl = runner.render(() => AgentMarkdown({
      content: '',
      streaming: true,
      onSectionsChange: (sections) => { latestSections = sections; },
    })) as ReactElement<{ className?: string }>;

    assert.match(streamEl.props.className ?? '', /is-streaming-md/);
    const divRef = (streamEl as unknown as { ref?: (node: unknown) => void }).ref;
    assert.equal(typeof divRef, 'function');
    divRef!(host as unknown as HTMLDivElement);

    const chunk1 = '## 局势总断\n**核心结论**：宜守不宜躁。\n- 关键一：稳住节奏\n\n## 应期判断\n> 留意秋分前后。\n\n```md\n## 代码块内假标题\n```';
    runner.render(() => AgentMarkdown({
      content: chunk1,
      streaming: true,
      onSectionsChange: (sections) => { latestSections = sections; },
    }));

    const tags = collectTags(host);
    assert.ok(tags.includes('H2'), '流式阶段应直接渲染 h2');
    assert.ok(tags.includes('STRONG'), '流式阶段应直接渲染加粗');
    assert.ok(tags.includes('UL'), '流式阶段应直接渲染列表');
    assert.ok(tags.includes('PRE'), '流式阶段应直接渲染代码块');
    assert.doesNotMatch(host.textContent, /\*\*|##\s*局势总断|##\s*应期判断/);

    assert.deepEqual(latestSections, [
      { index: 0, level: 2, text: '局势总断' },
      { index: 1, level: 2, text: '应期判断' },
    ]);
    assert.equal(host.children[0] instanceof MockElement ? host.children[0].dataset.reportSection : undefined, '0');

    // 验证 75ms 节流窗内新到达的流式增量会在尾随定时器后自动刷新
    const chunk2 = `${chunk1}\n\n## 应对策略\n- 稳扎稳打`;
    runner.render(() => AgentMarkdown({
      content: chunk2,
      streaming: true,
      onSectionsChange: (sections) => { latestSections = sections; },
    }));
    await new Promise((resolve) => setTimeout(resolve, 95));
    assert.equal(latestSections.length, 3);
    assert.equal(latestSections[2]?.text, '应对策略');
  });

  it('extractMarkdownSectionHeadings 支持【小标题】清洗、H3 回退及单标题不生成目录', (t) => {
    const doc = installMockDom(t);

    // 单标题返回空目录
    const singleRoot = doc.createElement('div');
    const h2Only = doc.createElement('h2');
    h2Only.textContent = '唯一章节';
    singleRoot.append(h2Only);
    assert.deepEqual(extractMarkdownSectionHeadings(singleRoot as unknown as HTMLElement), []);

    // H3 回退 + 【小标题】去括弧
    const multiRoot = doc.createElement('div');
    const pSub = doc.createElement('p');
    pSub.className = 'report-subheading';
    pSub.textContent = '【用神取象】';
    const h3Second = doc.createElement('h3');
    h3Second.textContent = '流月走势';
    multiRoot.append(pSub, h3Second);

    const extracted = extractMarkdownSectionHeadings(multiRoot as unknown as HTMLElement);
    assert.deepEqual(extracted, [
      { index: 0, level: 2, text: '用神取象' },
      { index: 1, level: 3, text: '流月走势' },
    ]);
  });

  it('识别模型常见的圈号与中文序号分节标题并提取完整目录，同时不误伤普通列表与句子', (t) => {
    const doc = installMockDom(t);
    const root = doc.createElement('div');
    const modelOutput = [
      '**① 核心结论**',
      '此卦整体偏稳，下半年见成效。',
      '',
      '② 关键依据：',
      '1. **世应比和**：适合稳步推进合作，不宜仓促定案。',
      '① 这是一句带句号的普通提示语，不该被误判成标题。',
      '',
      '**三、阻力与反转征兆**',
      '留意八月前后的节奏调整。',
      '',
      '### 四、具体建议',
      '- 先落书面边界，再谈后续投入。',
    ].join('\n');

    renderMarkdownContent(root as unknown as HTMLElement, modelOutput);
    const headings = extractMarkdownSectionHeadings(root as unknown as HTMLElement);
    assert.deepEqual(headings, [
      { index: 0, level: 2, text: '① 核心结论' },
      { index: 1, level: 2, text: '② 关键依据' },
      { index: 2, level: 2, text: '三、阻力与反转征兆' },
      { index: 3, level: 3, text: '四、具体建议' },
    ]);
  });

  it('parseAiReport 稳定解析标准格式、同行冒号格式、防误切嵌套列表与无标题长文兜底', () => {
    // 1. 标准 > 摘要 + ## 分节 + 防误切建议内序号列表
    const standard = [
      '# 事业变动深度解读',
      '',
      '> 上半年机会虽多但谈成阻力偏大，先稳住现岗再图突破。',
      '',
      '## 核心依据',
      '世爻临静而官鬼伏藏，短期时机未熟。',
      '',
      '### 盘面细节',
      '- 子孙持世利于积累',
      '',
      '## 阻力与反转征兆',
      '留意八月申酉金旺之后的转折窗口。',
      '',
      '## 具体建议',
      '1. **稳住现岗**：先把手头项目做出可量化成果。',
      '2. **拓展渠道**：九月后再主动对接外部机会。',
    ].join('\n');
    const parsedStd = parseAiReport(standard);
    assert.equal(parsedStd.reportTitle, '事业变动深度解读');
    assert.equal(parsedStd.summary, '上半年机会虽多但谈成阻力偏大，先稳住现岗再图突破。');
    assert.deepEqual(parsedStd.sections.map((s) => [s.number, s.title]), [
      ['01', '核心依据'],
      ['02', '阻力与反转征兆'],
      ['03', '具体建议'],
    ]);
    assert.match(parsedStd.sections[0]!.body, /### 盘面细节/);
    assert.match(parsedStd.sections[2]!.body, /1\. \*\*稳住现岗\*\*/);

    // 2. 真实豆包同行冒号格式
    const doubaoInline = [
      '① 核心结论：你这次换工作上半年机会看起来多，但实际谈成阻力偏大，建议先稳住现有岗位。',
      '② 关键依据：世爻逢空而动爻生克交错，表面邀约多但核心条件尚未落定。',
      '③ 阻力与反转征兆：若对方连续两次推迟终面或薪资压低两成以上，说明窗口未开。',
      '④ 具体建议：先打磨作品集，等到秋季金旺之时再择优谈判。',
    ].join('\n');
    const parsedInline = parseAiReport(doubaoInline);
    assert.equal(parsedInline.summary, '');
    assert.equal(parsedInline.sections.length, 4);
    assert.equal(parsedInline.sections[0]?.isLead, true);
    assert.deepEqual(parsedInline.sections.map((s) => [s.number, s.title]), [
      ['01', '核心结论'],
      ['02', '关键依据'],
      ['03', '阻力与反转征兆'],
      ['04', '具体建议'],
    ]);
    assert.match(parsedInline.sections[0]!.body, /^你这次换工作/);

    // 3. 编号加粗同行格式
    const numberedBold = [
      '1. **核心结论**：整体走势偏稳，重在积蓄势能。',
      '2. **关键依据**：主星得地，贵人助力集中在下季度。',
    ].join('\n');
    const parsedNumBold = parseAiReport(numberedBold);
    assert.deepEqual(parsedNumBold.sections.map((s) => s.title), ['核心结论', '关键依据']);
    assert.match(parsedNumBold.sections[0]!.body, /整体走势偏稳/);

    // 4. 代码块内 ## 不触发分节
    const withCode = [
      '## 概述',
      '先看整体框架。',
      '```md',
      '## 假标题',
      '```',
      '## 建议',
      '谨慎推进。',
    ].join('\n');
    const parsedCode = parseAiReport(withCode);
    assert.deepEqual(parsedCode.sections.map((s) => s.title), ['概述', '建议']);
    assert.match(parsedCode.sections[0]!.body, /## 假标题/);

    // 5. 纯段落无标题长文自动提炼首段作摘要
    const plainParagraphs = [
      '这一阶段整体气机偏向收敛与蓄力，先稳固基本盘比盲目扩张更容易获得长期回报。',
      '从细节来看，目前内部协作仍存在磨合成本，贸然变更赛道容易分散精力，先把核心交付跑顺更为稳妥。',
    ].join('\n\n');
    const parsedPlain = parseAiReport(plainParagraphs);
    assert.equal(parsedPlain.sections.length, 0);
    assert.match(parsedPlain.summary, /^这一阶段整体气机/);
    assert.match(parsedPlain.fallbackBody, /^从细节来看/);
  });
});
