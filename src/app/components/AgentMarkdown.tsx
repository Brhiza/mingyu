import * as React from 'react';
import { renderMarkdownContent } from '../../web/markdown-renderer';
import { cn } from '../../lib/utils';
import { warnDev } from '../../lib/dev-log';

const STREAM_RENDER_INTERVAL_MS = 75;
const MAX_REPORT_SECTIONS = 10;
const MAX_MARKDOWN_LENGTH = 64 * 1024;
const FENCE_RE = /^(\s*)(`{3,}|~{3,})(.*)$/;

export interface MarkdownSectionHeading {
  index: number;
  text: string;
  level: 1 | 2 | 3;
}

export interface AgentMarkdownProps {
  content: string;
  className?: string;
  streaming?: boolean;
  contentRef?: React.RefObject<HTMLDivElement | null>;
  onSectionsChange?: (sections: ReadonlyArray<MarkdownSectionHeading>) => void;
}

function isReportSubheadingNode(node: Element): boolean {
  if (node.tagName !== 'P') return false;
  return node.className.split(/\s+/).includes('report-subheading');
}

/**
 * 扫描顶层渲染结果中的标题节点（忽略代码块和引用块内部标题），写入锚点序号并返回目录列表。
 */
export function extractMarkdownSectionHeadings(root: HTMLElement): MarkdownSectionHeading[] {
  const major: Array<{ node: HTMLElement; level: 1 | 2; text: string }> = [];
  const all: Array<{ node: HTMLElement; level: 1 | 2 | 3; text: string }> = [];
  let h12Count = 0;

  for (const child of Array.from(root.children)) {
    const el = child as HTMLElement;
    const tag = el.tagName;
    const isH1 = tag === 'H1';
    const isH2 = tag === 'H2';
    const isSub = isReportSubheadingNode(el);
    const isH3 = tag === 'H3';
    if (!isH1 && !isH2 && !isSub && !isH3) continue;

    const text = (el.textContent ?? '').replace(/^【+|】+$/g, '').replace(/[：:]\s*$/, '').trim();
    if (!text) continue;

    if (isH1 || isH2) h12Count++;
    if (isH1 || isH2 || isSub) {
      const level = isH1 ? 1 : 2;
      major.push({ node: el, level, text });
      all.push({ node: el, level, text });
    } else {
      all.push({ node: el, level: 3, text });
    }
  }

  const chosen = h12Count >= 2 ? major : all;
  if (chosen.length < 2) return [];

  return chosen.slice(0, MAX_REPORT_SECTIONS).map((item, index) => {
    if (item.node.dataset) {
      item.node.dataset.reportSection = String(index);
    } else {
      item.node.setAttribute?.('data-report-section', String(index));
    }
    return { index, text: item.text, level: item.level };
  });
}

function findStableMarkdownSplit(text: string): number {
  let fenceChar = '';
  let fenceLen = 0;
  let lastSplit = 0;
  let pos = 0;
  while (pos < text.length) {
    const nl = text.indexOf('\n', pos);
    const lineEnd = nl === -1 ? text.length : nl;
    const line = text.slice(pos, lineEnd);
    const fence = line.match(FENCE_RE);
    if (fence) {
      const marker = fence[2]!;
      const ch = marker[0]!;
      if (!fenceLen) {
        fenceChar = ch;
        fenceLen = marker.length;
      } else if (ch === fenceChar && marker.length >= fenceLen && !fence[3]!.trim()) {
        fenceChar = '';
        fenceLen = 0;
      }
    } else if (!fenceLen && line.trim().length === 0 && nl !== -1) {
      lastSplit = nl + 1;
    }
    if (nl === -1) break;
    pos = nl + 1;
  }
  return lastSplit;
}

export const AgentMarkdown = React.memo(function AgentMarkdown({
  content,
  className,
  streaming = false,
  contentRef,
  onSectionsChange,
}: AgentMarkdownProps) {
  React.useEffect(() => {
    if ((import.meta as ImportMeta & { env?: unknown }).env) void import('../../styles/app-ai-report.css').catch((error) => {
      warnDev('agent-markdown', '报告样式加载失败', error);
    });
  }, []);
  const containerRef = React.useRef<HTMLDivElement>(null);
  const stableStateRef = React.useRef<{ prefixText: string; tailNodes: ChildNode[] } | null>(null);
  const latestContentRef = React.useRef(content);
  const latestStreamingRef = React.useRef(streaming);
  const onSectionsChangeRef = React.useRef(onSectionsChange);
  const lastRenderAtRef = React.useRef(0);
  const lastSectionsSigRef = React.useRef('');
  const timerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  latestContentRef.current = content;
  latestStreamingRef.current = streaming;
  onSectionsChangeRef.current = onSectionsChange;

  const setRefs = React.useCallback((node: HTMLDivElement | null) => {
    containerRef.current = node;
    if (contentRef) contentRef.current = node;
  }, [contentRef]);

  const commitRender = React.useCallback((text: string, isStreaming = false) => {
    const el = containerRef.current;
    if (!el) return;
    if (isStreaming && text && text.length <= MAX_MARKDOWN_LENGTH) {
      const canSplice = typeof el.appendChild === 'function' && typeof el.removeChild === 'function';
      const split = canSplice ? findStableMarkdownSplit(text) : 0;
      if (canSplice && split > 0 && split < text.length) {
        const doc = el.ownerDocument;
        let state = stableStateRef.current;
        const prefixText = text.slice(0, split);
        if (!state || split < state.prefixText.length || !text.startsWith(state.prefixText)) {
          const prefixDraft = doc.createDocumentFragment();
          renderMarkdownContent(prefixDraft, prefixText);
          const tailDraft = doc.createDocumentFragment();
          renderMarkdownContent(tailDraft, text.slice(split));
          const tailNodes = Array.from(tailDraft.childNodes ?? tailDraft.children ?? []);
          el.replaceChildren(prefixDraft, tailDraft);
          stableStateRef.current = { prefixText, tailNodes };
        } else {
          for (const node of state.tailNodes) {
            if (node.parentNode === el) el.removeChild(node);
          }
          if (split > state.prefixText.length) {
            const chunkDraft = doc.createDocumentFragment();
            renderMarkdownContent(chunkDraft, text.slice(state.prefixText.length, split));
            el.appendChild(chunkDraft);
            state.prefixText = prefixText;
          }
          const tailDraft = doc.createDocumentFragment();
          renderMarkdownContent(tailDraft, text.slice(split));
          state.tailNodes = Array.from(tailDraft.childNodes ?? tailDraft.children ?? []);
          el.appendChild(tailDraft);
        }
        lastRenderAtRef.current = Date.now();
      } else {
        stableStateRef.current = null;
        const draft = el.ownerDocument.createDocumentFragment();
        renderMarkdownContent(draft, text);
        el.replaceChildren(draft);
        lastRenderAtRef.current = Date.now();
      }
    } else {
      stableStateRef.current = null;
      const draft = el.ownerDocument.createDocumentFragment();
      if (text) renderMarkdownContent(draft, text);
      el.replaceChildren(draft);
      lastRenderAtRef.current = Date.now();
    }

    const notifySections = onSectionsChangeRef.current;
    if (notifySections) {
      const nextSections = text ? extractMarkdownSectionHeadings(el) : [];
      const sig = nextSections.map((s) => `${s.index}:${s.level}:${s.text}`).join('\n');
      if (sig !== lastSectionsSigRef.current) {
        lastSectionsSigRef.current = sig;
        notifySections(nextSections);
      }
    }
  }, []);

  React.useEffect(() => () => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  React.useEffect(() => {
    if (!streaming) {
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      commitRender(content, false);
      return;
    }

    const elapsed = Date.now() - lastRenderAtRef.current;
    if (elapsed >= STREAM_RENDER_INTERVAL_MS) {
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      commitRender(content, true);
      return;
    }

    if (timerRef.current === null) {
      timerRef.current = setTimeout(() => {
        timerRef.current = null;
        commitRender(latestContentRef.current, latestStreamingRef.current);
      }, Math.max(0, STREAM_RENDER_INTERVAL_MS - elapsed));
    }
  }, [content, streaming, commitRender]);

  return (
    <div
      ref={setRefs}
      className={cn(
        'ai-analysis-content markdown-body agent-markdown-body wrap-anywhere text-card-foreground',
        streaming && 'is-streaming-md',
        className,
      )}
    />
  );
});
