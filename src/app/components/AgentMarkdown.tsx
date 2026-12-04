import * as React from 'react';
import { renderMarkdownContent } from '../../web/markdown-renderer';
import { cn } from '../../lib/utils';

export interface AgentMarkdownProps {
  content: string;
  className?: string;
}

export function AgentMarkdown({ content, className }: AgentMarkdownProps) {
  const containerRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const draft = el.ownerDocument.createDocumentFragment();
    if (content) renderMarkdownContent(draft, content);
    el.replaceChildren(draft);
  }, [content]);

  return (
    <div
      ref={containerRef}
      className={cn('ai-analysis-content markdown-body agent-markdown-body wrap-anywhere text-[14.5px] leading-relaxed text-card-foreground', className)}
    />
  );
}
