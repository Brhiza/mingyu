import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  applyDocumentFaviconLink,
  BUILT_IN_FAVICON_PALETTE,
  buildSealFaviconDataUrl,
  inferFaviconMimeType,
  resetFaviconSyncStateForTests,
  resolveThemeFaviconColors,
  syncDocumentFavicon,
} from '../../src/app/theme-favicon';
import { loadAssetManifest, setCustomAssetOriginOverride } from '../../src/web/remote-assets';

interface MockLinkNode {
  tagName: string;
  attrs: Map<string, string>;
  parent: MockHeadNode | null;
  getAttribute(name: string): string | null;
  setAttribute(name: string, value: string): void;
  remove(): void;
}

class MockHeadNode {
  children: MockLinkNode[] = [];

  appendChild(node: MockLinkNode): MockLinkNode {
    node.parent = this;
    this.children.push(node);
    return node;
  }

  insertBefore(newNode: MockLinkNode, refNode: MockLinkNode | null): MockLinkNode {
    newNode.parent = this;
    if (!refNode) {
      this.children.push(newNode);
      return newNode;
    }
    const idx = this.children.indexOf(refNode);
    if (idx === -1) {
      this.children.push(newNode);
    } else {
      this.children.splice(idx, 0, newNode);
    }
    return newNode;
  }

  querySelectorAll<T = MockLinkNode>(selector: string): T[] {
    if (selector !== 'link[rel="icon"]') {
      return [];
    }
    return this.children.filter(
      (node) => node.tagName === 'link' && node.getAttribute('rel') === 'icon',
    ) as unknown as T[];
  }
}

function createMockLink(rel: string, href: string, type?: string): MockLinkNode {
  const attrs = new Map<string, string>([
    ['rel', rel],
    ['href', href],
  ]);
  if (type) attrs.set('type', type);
  const node: MockLinkNode = {
    tagName: 'link',
    attrs,
    parent: null,
    getAttribute(name: string) {
      return attrs.get(name) ?? null;
    },
    setAttribute(name: string, value: string) {
      attrs.set(name, value);
    },
    remove() {
      if (!node.parent) return;
      const idx = node.parent.children.indexOf(node);
      if (idx !== -1) node.parent.children.splice(idx, 1);
      node.parent = null;
    },
  };
  return node;
}

function createMockDocument(initialLinks: MockLinkNode[] = []): {
  doc: Document;
  head: MockHeadNode;
} {
  const head = new MockHeadNode();
  for (const link of initialLinks) {
    head.appendChild(link);
  }
  const doc = {
    head,
    documentElement: {},
    createElement(tag: string) {
      return createMockLink('', '');
      void tag;
    },
  } as unknown as Document;
  return { doc, head };
}

afterEach(() => {
  setCustomAssetOriginOverride(null);
  resetFaviconSyncStateForTests();
});

async function enableSkinArtwork(t: import('node:test').TestContext, ...ids: string[]) {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { serviceWorker: { controller: {} } } });
  t.after(() => {
    if (descriptor) Object.defineProperty(globalThis, 'navigator', descriptor);
    else Reflect.deleteProperty(globalThis, 'navigator');
  });
  const hash = 'a'.repeat(20);
  setCustomAssetOriginOverride('https://assets.example.com');
  await loadAssetManifest({ forceRefresh: true, fetcher: async () => Response.json({
    version: 1,
    packages: Object.fromEntries(ids.map((id) => [`theme:${id}`, {
      fingerprint: hash, files: [{ path: `/divination-themes/${id}/logo.webp`, hash, bytes: 1 }],
    }])),
  }) });
}
  
describe('theme-favicon', () => {
  it('生成带渐变色和 XML 转义的印章 SVG Data URL', () => {
    const url = buildSealFaviconDataUrl({
      char: '时月',
      accent: '#1f6f5b',
      accentStrong: '#185c4b',
      contrast: '#ffffff',
    });
    assert.ok(url.startsWith('data:image/svg+xml;charset=utf-8,'));
    const decoded = decodeURIComponent(url.slice('data:image/svg+xml;charset=utf-8,'.length));
    assert.ok(decoded.includes('viewBox="0 0 64 64"'));
    assert.ok(decoded.includes('stop-color="#1f6f5b"'));
    assert.ok(decoded.includes('stop-color="#185c4b"'));
    assert.ok(decoded.includes('>时</text>'));
    assert.ok(!decoded.includes('>时月</text>'));

    const escaped = buildSealFaviconDataUrl({
      char: '<&>',
      accent: '#111',
      accentStrong: '#222',
    });
    const decodedEscaped = decodeURIComponent(
      escaped.slice('data:image/svg+xml;charset=utf-8,'.length),
    );
    assert.ok(decodedEscaped.includes('>&lt;</text>'));
  });

  it('按内置色表和计算样式解析主题颜色并保留兜底', () => {
    assert.deepEqual(resolveThemeFaviconColors('jade'), BUILT_IN_FAVICON_PALETTE.jade);
    assert.deepEqual(resolveThemeFaviconColors('unknown-theme'), BUILT_IN_FAVICON_PALETTE.blossom);

    const mockStyle = {
      getPropertyValue(name: string) {
        if (name === '--accent') return ' #d95d48 ';
        if (name === '--accent-strong') return ' #9e2d20 ';
        if (name === '--accent-contrast') return ' #faf6ee ';
        return '';
      },
    };
    assert.deepEqual(resolveThemeFaviconColors('blossom', mockStyle), {
      accent: '#d95d48',
      accentStrong: '#9e2d20',
      contrast: '#faf6ee',
    });
  });

  it('推断图标 MIME 类型并在替换 icon 时保留 apple-touch-icon 与 manifest', () => {
    assert.equal(inferFaviconMimeType('data:image/svg+xml;charset=utf-8,abc'), 'image/svg+xml');
    assert.equal(inferFaviconMimeType('https://assets.example.com/logo.webp?asset=123'), 'image/webp');
    assert.equal(inferFaviconMimeType('/favicon.ico'), 'image/x-icon');
    assert.equal(inferFaviconMimeType('/favicon.png'), 'image/png');

    const iconLink = createMockLink('icon', '/favicon.png', 'image/png');
    const appleLink = createMockLink('apple-touch-icon', '/apple-touch-icon.png');
    const manifestLink = createMockLink('manifest', '/manifest.webmanifest');
    const { doc, head } = createMockDocument([iconLink, appleLink, manifestLink]);

    const changed = applyDocumentFaviconLink('https://assets.example.com/logo.webp', 'image/webp', doc);
    assert.equal(changed, true);
    assert.equal(head.children.length, 3);
    assert.equal(head.children[0].getAttribute('rel'), 'icon');
    assert.equal(head.children[0].getAttribute('type'), 'image/webp');
    assert.equal(head.children[0].getAttribute('href'), 'https://assets.example.com/logo.webp');
    assert.equal(head.children[1], appleLink);
    assert.equal(head.children[2], manifestLink);

    const duplicate = applyDocumentFaviconLink('https://assets.example.com/logo.webp', 'image/webp', doc);
    assert.equal(duplicate, false);
  });

  it('内置纯色主题同步设置印章 SVG 图标', () => {
    const iconLink = createMockLink('icon', '/favicon.png', 'image/png');
    const { doc, head } = createMockDocument([iconLink]);

    syncDocumentFavicon('indigo', { doc, sealChar: '命' });
    const icon = head.children[0];
    assert.equal(icon.getAttribute('type'), 'image/svg+xml');
    const href = icon.getAttribute('href') ?? '';
    assert.ok(href.startsWith('data:image/svg+xml;charset=utf-8,'));
    assert.ok(decodeURIComponent(href).includes('#2b5b84'));
  });

  it('远程皮肤先印章兜底、加载成功后切到 logo.webp 且再次切回命中缓存', async (t) => {
    await enableSkinArtwork(t, 'leopard');
    const iconLink = createMockLink('icon', '/favicon.png', 'image/png');
    const { doc, head } = createMockDocument([iconLink]);

    let resolveLoad!: (ok: boolean) => void;
    let loadCalls = 0;
    syncDocumentFavicon('leopard', {
      doc,
      sealChar: '时',
      preloadImage: () => {
        loadCalls += 1;
        return new Promise<boolean>((resolve) => {
          resolveLoad = resolve;
        });
      },
    });

    assert.equal(loadCalls, 1);
    assert.equal(head.children[0].getAttribute('type'), 'image/svg+xml');

    resolveLoad(true);
    await Promise.resolve();
    await Promise.resolve();

    assert.equal(head.children[0].getAttribute('type'), 'image/webp');
    assert.equal(
      head.children[0].getAttribute('href'),
      `/_mingyu/remote-image?src=${encodeURIComponent('https://assets.example.com/divination-themes/leopard/logo.webp?asset=' + 'a'.repeat(20))}`,
    );

    syncDocumentFavicon('jade', { doc, sealChar: '时' });
    assert.equal(head.children[0].getAttribute('type'), 'image/svg+xml');

    syncDocumentFavicon('leopard', {
      doc,
      sealChar: '时',
      preloadImage: () => {
        loadCalls += 1;
        return Promise.resolve(true);
      },
    });
    assert.equal(loadCalls, 1);
    assert.equal(head.children[0].getAttribute('type'), 'image/webp');
  });

  it('远程皮肤预加载失败保留印章，且快速切走时旧异步结果不会覆盖新主题', async (t) => {
    await enableSkinArtwork(t, 'broken-skin', 'slow-skin');
    const { doc, head } = createMockDocument([createMockLink('icon', '/favicon.png', 'image/png')]);

    syncDocumentFavicon('broken-skin', {
      doc,
      sealChar: '命',
      preloadImage: () => Promise.resolve(false),
    });
    await Promise.resolve();
    await Promise.resolve();
    assert.equal(head.children[0].getAttribute('type'), 'image/svg+xml');

    let resolveSlowSkin!: (ok: boolean) => void;
    syncDocumentFavicon('slow-skin', {
      doc,
      sealChar: '命',
      preloadImage: () =>
        new Promise<boolean>((resolve) => {
          resolveSlowSkin = resolve;
        }),
    });
    syncDocumentFavicon('amber', { doc, sealChar: '命' });
    const amberHref = head.children[0].getAttribute('href');

    resolveSlowSkin(true);
    await Promise.resolve();
    await Promise.resolve();

    assert.equal(head.children[0].getAttribute('type'), 'image/svg+xml');
    assert.equal(head.children[0].getAttribute('href'), amberHref);
  });
});
