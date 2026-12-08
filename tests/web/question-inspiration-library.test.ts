import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import React, { type ReactElement } from 'react';
import {
  loadInspirationLibrary,
  resolveInspirationTabs,
  searchInspirationTabs,
} from '../../src/app/components/QuestionInspirationModal';
import { inferInspirationMode } from '../../src/web/workspace/supplementary-info';
import type { InspirationEntry, InspirationMethod } from '../../src/web/workspace/inspiration-library-data';
import { SYNASTRY_RELATIONSHIP_OPTIONS } from '../../src/systems/focus-presets';
import { parseQuestionContext } from '../../src/systems/question-context';
import { isReadingMessageList } from '../../src/lib/reading-messages';
import { buildMarkdownExport } from '../../src/app/components/SingleChartAiPanel';
import {
  ChartAiReadingPanel,
  resolveComposerSubmission,
} from '../../src/app/components/shared/ChartAiReadingPanel';
import { AiFollowupComposer, AiMessageList } from '../../src/app/components/shared/AiReadingBlocks';
import { setWebAiMode, writeWebAiConfig } from '../../src/web/web-ai';

describe('问题灵感场景化题库与检索', () => {
  it('能够准确推断本命、合盘、占卜与工具 4 种场景模式', () => {
    assert.equal(inferInspirationMode('bazi'), 'natal');
    assert.equal(inferInspirationMode('ziwei'), 'natal');
    assert.equal(inferInspirationMode('bazi-ziwei'), 'natal');
    assert.equal(inferInspirationMode('astrolabe'), 'natal');
    assert.equal(inferInspirationMode('bazi-synastry'), 'compatibility');
    assert.equal(inferInspirationMode('ziwei-synastry'), 'compatibility');
    assert.equal(inferInspirationMode('liuren'), 'divination');
    assert.equal(inferInspirationMode('custom-oracle'), 'divination');
    assert.equal(inferInspirationMode('tarot'), 'divination');
    assert.equal(inferInspirationMode('almanac'), 'tool');
    assert.equal(inferInspirationMode('residential'), 'tool');
    assert.equal(inferInspirationMode('chinese-naming'), 'tool');
    assert.equal(inferInspirationMode('taiyi'), 'tool');
    assert.equal(inferInspirationMode('bazi', 'divination'), 'divination');
  });

  it('覆盖断事大库 9 大分类、本命大库 7 大专题与 10 类合盘关系场景', async () => {
    const { MATTER_INSPIRATION_TABS, NATAL_INSPIRATION_TABS, COMPAT_INSPIRATION_TABS } = await loadInspirationLibrary();
    assert.equal(MATTER_INSPIRATION_TABS.length, 9);
    assert.equal(NATAL_INSPIRATION_TABS.length, 7);
    assert.deepEqual(
      COMPAT_INSPIRATION_TABS.map((t) => t.id),
      SYNASTRY_RELATIONSHIP_OPTIONS.map((o) => o.value),
    );

    const matterCount = MATTER_INSPIRATION_TABS.reduce(
      (sum, tab) => sum + tab.sections.reduce((s, sec) => s + sec.items.length, 0),
      0,
    );
    const natalCount = NATAL_INSPIRATION_TABS.reduce(
      (sum, tab) => sum + tab.sections.reduce((s, sec) => s + sec.items.length, 0),
      0,
    );
    const compatCount = COMPAT_INSPIRATION_TABS.reduce(
      (sum, tab) => sum + tab.sections.reduce((s, sec) => s + sec.items.length, 0),
      0,
    );
    assert.ok(matterCount >= 320, `expected matterCount >= 320, got ${matterCount}`);
    assert.ok(natalCount >= 65, `expected natalCount >= 65, got ${natalCount}`);
    assert.ok(compatCount >= 60, `expected compatCount >= 60, got ${compatCount}`);
  });

  it('合盘模式下根据当前关系自动置顶并激活对应场景标签', async () => {
    const library = await loadInspirationLibrary();
    for (const rel of SYNASTRY_RELATIONSHIP_OPTIONS) {
      const resolved = resolveInspirationTabs(library, {
        mode: 'compatibility',
        method: 'bazi-synastry',
        compatRelationship: rel.value,
      });
      assert.equal(resolved.canSwitchToMatter, true);
      assert.equal(resolved.primaryLabel, '合盘场景');
      assert.equal(resolved.defaultTabId, rel.value);
      assert.equal(resolved.tabs[0]?.id, rel.value);
      assert.equal(resolved.tabs.length, SYNASTRY_RELATIONSHIP_OPTIONS.length);
    }

    const matterSwitch = resolveInspirationTabs(library, {
      mode: 'compatibility',
      method: 'bazi-synastry',
      compatRelationship: 'career',
      libraryView: 'matter',
    });
    assert.deepEqual(
      matterSwitch.tabs.map((t) => t.id),
      library.MATTER_INSPIRATION_TABS.map((t) => t.id),
    );
  });

  it('全部 46 项非合盘术数与工具页均挂载专属灵感页签且支持视角切换', async () => {
    const library = await loadInspirationLibrary();
    const expectedMethods: InspirationMethod[] = [
      'bazi',
      'ziwei',
      'bazi-ziwei',
      'minglu',
      'fortune',
      'astrolabe',
      'astrolabe-range',
      'qizheng',
      'qizheng-range',
      'vedic',
      'suyao',
      'human-design',
      'maya',
      'qimen-lifetime',
      'bazi-reverse',
      'qimen',
      'liuren',
      'jinkoujue',
      'xiaoliuren',
      'meihua',
      'liuyao',
      'horary',
      'instant',
      'random-divination',
      'tarot',
      'lenormand',
      'runes',
      'ziwei-cards',
      'yapai',
      'ssgw',
      'sanshan-shengbei',
      'zhuge',
      'custom-oracle',
      'almanac',
      'calendar',
      'bazhai',
      'xuankong',
      'residential',
      'chinese-name',
      'chinese-naming',
      'character-query',
      'zhouyi',
      'number-energy',
      'taiyi',
      'huangji-jingshi',
      'wuyun-liuqi',
    ];

    for (const method of expectedMethods) {
      const mode = inferInspirationMode(method);
      const resolved = resolveInspirationTabs(library, { mode, method });
      assert.equal(resolved.defaultTabId, 'special', `method=${method}`);
      assert.equal(resolved.tabs[0]?.id, 'special', `method=${method}`);
      assert.ok((resolved.tabs[0]?.sections.length ?? 0) > 0, `method=${method}`);
    }

    const natalBazi = resolveInspirationTabs(library, { mode: 'natal', method: 'bazi' });
    assert.equal(natalBazi.canSwitchToMatter, true);
    assert.equal(natalBazi.primaryLabel, '本命专题');
    assert.ok(natalBazi.tabs.map((t) => t.id).includes('natal-core'));
    assert.ok(natalBazi.tabs.map((t) => t.id).includes('natal-study-growth'));

    const divLiuren = resolveInspirationTabs(library, { mode: 'divination', method: 'liuren' });
    assert.equal(divLiuren.canSwitchToMatter, false);
    assert.equal(divLiuren.tabs[0]?.label, '六壬断课');
  });

  it('全量题库符合简洁展示、详细解析维度与 Prompt 安全格式要求', async () => {
    const library = await loadInspirationLibrary();
    const allSections: Array<{ scope: string; secId: string; items: readonly InspirationEntry[] }> = [];

    for (const tab of library.MATTER_INSPIRATION_TABS) {
      for (const sec of tab.sections) allSections.push({ scope: `matter:${tab.id}:${sec.id}`, secId: sec.id, items: sec.items });
    }
    for (const tab of library.NATAL_INSPIRATION_TABS) {
      for (const sec of tab.sections) allSections.push({ scope: `natal:${tab.id}:${sec.id}`, secId: sec.id, items: sec.items });
    }
    for (const tab of library.COMPAT_INSPIRATION_TABS) {
      for (const sec of tab.sections) allSections.push({ scope: `compat:${tab.id}:${sec.id}`, secId: sec.id, items: sec.items });
    }
    for (const [method, group] of Object.entries(library.METHOD_SPECIAL_INSPIRATION)) {
      if (!group) continue;
      for (const sec of group.sections) allSections.push({ scope: `method:${method}:${sec.id}`, secId: sec.id, items: sec.items });
    }

    const reservedHeadingPattern = /【(?:问题|所问|用户问题|用户具体问题|求测背景|求测人|补充背景)】/;
    for (const { scope, items } of allSections) {
      const seenLabels = new Set<string>();
      for (const entry of items) {
        assert.ok(entry.label.length >= 2 && entry.label.length <= 12, `${scope} label="${entry.label}" length=${entry.label.length}`);
        assert.ok(!seenLabels.has(entry.label), `${scope} duplicate label="${entry.label}"`);
        seenLabels.add(entry.label);
        assert.ok(entry.question.length >= 8 && entry.question.length <= 34, `${scope} "${entry.label}" summary length=${entry.question.length}`);
        assert.ok(entry.dimensions.length >= 3, `${scope} "${entry.label}" dimensions=${entry.dimensions.length}`);
        assert.ok(entry.prompt.length >= 90 && entry.prompt.length <= 650, `${scope} "${entry.label}" prompt length=${entry.prompt.length}`);
        assert.ok(!entry.prompt.includes('\n\n'), `${scope} "${entry.label}" prompt must not contain double newlines`);
        assert.ok(!reservedHeadingPattern.test(entry.prompt), `${scope} "${entry.label}" prompt contains reserved heading`);
      }
    }

    const lostItem = library.MATTER_INSPIRATION_TABS
      .flatMap((t) => t.sections)
      .find((s) => s.id === 'matter-lost')?.items.find((i) => i.label === '寻找失物');
    assert.ok(lostItem);
    assert.equal(parseQuestionContext(lostItem.prompt).inferredTopic, 'lost');

    const studyItem = library.MATTER_INSPIRATION_TABS
      .flatMap((t) => t.sections)
      .find((s) => s.id === 'matter-study')?.items.find((i) => i.label === '考公考编');
    assert.ok(studyItem);
    assert.equal(parseQuestionContext(studyItem.prompt).inferredTopic, 'academic');
  });

  it('支持跨分类与跨视角全局搜索、同义词命中且结果不重复', async () => {
    const library = await loadInspirationLibrary();
    const matterResolved = resolveInspirationTabs(library, { mode: 'divination', method: 'liuren' });
    const natalResolved = resolveInspirationTabs(library, { mode: 'natal', method: 'bazi' });
    const compatResolved = resolveInspirationTabs(library, {
      mode: 'compatibility',
      method: 'bazi-synastry',
      compatRelationship: 'marriage',
    });

    const queriesInMatter = ['裸辞', '二胎', '试管', '官司', '封号', '正缘', '失物', '摇号', '解梦'];
    for (const kw of queriesInMatter) {
      const sections = searchInspirationTabs(matterResolved.tabs, 'special', kw);
      const items = sections.flatMap((s) => s.items);
      assert.ok(items.length > 0, `matter keyword=${kw}`);
      const uniqueKeys = new Set(items.map((i) => `${i.label}::${i.question}`));
      assert.equal(uniqueKeys.size, items.length);
      assert.ok(items.every((i) => (i.dimensions?.length ?? 0) >= 3));
    }

    const natalHits = searchInspirationTabs(natalResolved.tabs, 'special', '正缘');
    assert.ok(natalHits.flatMap((s) => s.items).length > 0);

    const compatHits = searchInspirationTabs(compatResolved.tabs, 'marriage', '合婚');
    assert.ok(compatHits.flatMap((s) => s.items).length > 0);

    const multiTokenHits = searchInspirationTabs(matterResolved.tabs, 'special', '事业 跳槽');
    assert.ok(multiTokenHits.flatMap((s) => s.items).some((i) => i.label === '离职时机'));

    const crossViewHits = searchInspirationTabs(
      [...natalResolved.tabs, ...library.MATTER_INSPIRATION_TABS],
      'special',
      '裸辞',
    );
    const crossItems = crossViewHits.flatMap((s) => s.items);
    assert.ok(crossItems.some((i) => i.label === '离职时机'));
    const crossKeys = new Set(crossItems.map((i) => `${i.label}::${i.question}`));
    assert.equal(crossKeys.size, crossItems.length);
  });
});

function findElements(tree: unknown, match: (element: ReactElement<any>) => boolean, out: ReactElement<any>[] = []): ReactElement<any>[] {
  if (Array.isArray(tree)) {
    for (const child of tree) findElements(child, match, out);
  } else if (tree && typeof tree === 'object' && 'type' in tree && 'props' in tree) {
    const el = tree as ReactElement<any>;
    if (match(el)) out.push(el);
    findElements(el.props.children, match, out);
  }
  return out;
}

describe('问题灵感发送标题与内容分离', () => {
  it('resolveComposerSubmission 正确处理标题直发、标题附加补充与改写文本', () => {
    const bound = {
      label: '离职时机',
      prompt: '我想占断「离职时机」（现在适不适合离职跳槽）。请直接依据当前盘面深入解析。',
    };

    assert.deepEqual(resolveComposerSubmission('离职时机', bound), {
      content: bound.prompt,
      displayContent: '离职时机',
    });

    assert.deepEqual(resolveComposerSubmission('离职时机，', bound), {
      content: bound.prompt,
      displayContent: '离职时机',
    });

    assert.deepEqual(resolveComposerSubmission('离职时机，目前在考虑转去外企', bound), {
      content: `${bound.prompt}\n用户补充：目前在考虑转去外企`,
      displayContent: '离职时机，目前在考虑转去外企',
    });

    assert.deepEqual(resolveComposerSubmission('今天适合面试吗', bound), {
      content: '今天适合面试吗',
    });
  });

  it('持久化校验与 Markdown 导出优先使用简短展示标题', () => {
    assert.equal(isReadingMessageList([
      { role: 'user', content: '完整提示词内容', displayContent: '离职时机' },
      { role: 'assistant', content: '解析结果' },
    ]), true);

    assert.equal(isReadingMessageList([
      { role: 'user', content: '普通提问' },
    ]), true);

    assert.equal(isReadingMessageList([
      { role: 'user', content: '完整提示词内容', displayContent: 123 },
    ]), false);

    const exported = buildMarkdownExport([
      { role: 'user', content: '我想占断「离职时机」……（此处省略五百字完整提示词）', displayContent: '离职时机' },
      { role: 'assistant', content: '建议先骑驴找马。' },
    ]);
    assert.ok(exported.includes('## 追问 1\n\n离职时机\n'));
    assert.ok(!exported.includes('此处省略五百字完整提示词'));
  });

  it('AI 对话选择灵感后输入框和气泡仅展示简单标题，实际请求仍发送完整指令', async (t) => {
    const values = new Map<string, string>();
    const storage = {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => { values.set(key, value); },
      removeItem: (key: string) => { values.delete(key); },
    } as unknown as Storage;
    const windowTarget = new EventTarget();
    const descriptors = new Map<string, PropertyDescriptor | undefined>();
    const setGlobal = (name: string, value: unknown) => {
      descriptors.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
      Object.defineProperty(globalThis, name, { configurable: true, value });
    };
    setGlobal('localStorage', storage);
    setGlobal('window', Object.assign(windowTarget, { localStorage: storage }));
    setGlobal('requestAnimationFrame', () => 1);
    setGlobal('cancelAnimationFrame', () => {});

    const sentRequests: Array<{ body: any }> = [];
    setGlobal('fetch', async (_url: unknown, init?: RequestInit) => {
      sentRequests.push({ body: JSON.parse(String(init?.body ?? '{}')) });
      const sse = [
        'data: {"choices":[{"delta":{"content":"简明结论"}}]}\n\n',
        'data: {"choices":[{"delta":{},"finish_reason":"stop"}]}\n\n',
        'data: [DONE]\n\n',
      ].join('');
      return new Response(sse, { status: 200, headers: { 'content-type': 'text/event-stream' } });
    });

    t.after(() => {
      for (const [name, desc] of descriptors) {
        if (desc) Object.defineProperty(globalThis, name, desc);
        else Reflect.deleteProperty(globalThis, name);
      }
    });

    setWebAiMode('custom');
    writeWebAiConfig({ baseUrl: 'https://example.com/v1', apiKey: 'test-key', model: 'test-model' });

    let capturedOnSelect: ((q: string, item?: { label?: string; question: string; prompt: string }) => void) | undefined;
    const modalActions = {
      close() {},
      openInspiration(opts: any) {
        capturedOnSelect = opts.onSelect;
        return 1;
      },
    };

    const slots: any[] = [];
    const pending: Array<() => void> = [];
    let cursor = 0;
    const hooks = {
      useContext: () => modalActions,
      useEffect(fn: () => void, deps?: readonly unknown[]) {
        const index = cursor;
        hooks.useMemo(() => pending.push(fn), deps);
        void index;
      },
      useLayoutEffect(fn: () => void, deps?: readonly unknown[]) {
        hooks.useMemo(() => pending.push(fn), deps);
      },
      useMemo<T>(fn: () => T, deps?: readonly unknown[]) {
        const index = cursor++;
        const prev = slots[index];
        if (prev && deps && deps.length === prev.deps?.length && deps.every((d, i) => Object.is(d, prev.deps[i]))) {
          return prev.value as T;
        }
        const value = fn();
        slots[index] = { deps, value };
        return value;
      },
      useCallback<T>(fn: T, deps?: readonly unknown[]) { return hooks.useMemo(() => fn, deps); },
      useRef<T>(current: T) { return hooks.useMemo(() => ({ current }), []); },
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
    const render = () => {
      cursor = 0;
      const previous = dispatcher.H;
      dispatcher.H = hooks;
      try {
        const tree = ChartAiReadingPanel({
          variant: 'result',
          prompt: '测试八字盘面提示词',
          inspiration: { method: 'bazi', mode: 'natal' },
        });
        for (const run of pending.splice(0)) run();
        return tree;
      } finally {
        dispatcher.H = previous;
      }
    };

    let tree = render();
    const composer = () => findElements(tree, (el) => el.type === AiFollowupComposer)[0]!;
    const inspButton = findElements(composer().props.leftAction, (el) => typeof el.props.onClick === 'function')[0]!;
    inspButton.props.onClick();
    assert.ok(capturedOnSelect);

    const fullPrompt = '请结合我的本命盘与岁运节奏，围绕「正缘画像与婚恋时机」做系统深入解读。1. 性格特征\n2. 相识途径';
    capturedOnSelect!(fullPrompt, {
      label: '正缘画像',
      question: '真正适合相守的正缘是什么样、通过什么途径相遇',
      prompt: fullPrompt,
    });

    tree = render();
    assert.equal(composer().props.value, '正缘画像');

    composer().props.onSend();
    await new Promise((resolve) => setTimeout(resolve, 20));
    tree = render();

    assert.equal(sentRequests.length, 1);
    const sentUserMessage = sentRequests[0]!.body.messages.find((m: any) => m.role === 'user')?.content ?? '';
    assert.ok(sentUserMessage.includes(fullPrompt));

    const msgList = findElements(tree, (el) => el.type === AiMessageList)[0]!;
    assert.equal(msgList.props.messages[0]?.role, 'user');
    assert.equal(msgList.props.messages[0]?.displayContent, '正缘画像');
    assert.equal(msgList.props.messages[0]?.content, fullPrompt);

    const renderedBubble = AiMessageList({ messages: msgList.props.messages, variant: 'result' });
    const userParagraph = findElements(renderedBubble, (el) => el.type === 'p')[0]!;
    assert.equal(userParagraph.props.children, '正缘画像');
  });
});
