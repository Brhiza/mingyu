import * as React from 'react';
import { ChevronDown, FileText } from 'lucide-react';
import { parseAiReport } from '../../../lib/ai-report-structure';
import { cn } from '../../../lib/utils';
import { AgentMarkdown } from '../AgentMarkdown';

const MAX_TOC_ITEMS = 10;

/**
 * 首轮 AI 报告正文：将回答解析为顶部结论摘要卡、吸顶章节目录与可折叠分节卡片，
 * 流式输出阶段同步实时成卡且已输出分节不重复重绘。
 */
export function AiReportMessageBody({
  content,
  streaming,
  className,
}: {
  content: string;
  streaming: boolean;
  className?: string;
}) {
  const parsed = React.useMemo(() => parseAiReport(content), [content]);
  const [activeSection, setActiveSection] = React.useState(0);
  const [collapsed, setCollapsed] = React.useState<Record<number, boolean>>({});
  const rootRef = React.useRef<HTMLDivElement>(null);

  const tocSections = parsed.sections.slice(0, MAX_TOC_ITEMS);
  const resolvedActive = tocSections.some((sec) => sec.index === activeSection)
    ? activeSection
    : (tocSections[0]?.index ?? 0);

  const toggleSection = (index: number) => {
    setActiveSection(index);
    setCollapsed((prev) => ({ ...prev, [index]: !prev[index] }));
  };

  const jumpToSection = (index: number) => {
    setActiveSection(index);
    setCollapsed((prev) => (prev[index] ? { ...prev, [index]: false } : prev));
    const scrollTarget = () => {
      const target = rootRef.current?.querySelector<HTMLElement>(`[data-report-section="${index}"]`);
      target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    };
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(scrollTarget);
    else scrollTarget();
  };

  const statText = !streaming && parsed.charCount > 0
    ? parsed.sections.length >= 2
      ? `${parsed.sections.length} 节 · ${parsed.charCount.toLocaleString('zh-CN')} 字`
      : `${parsed.charCount.toLocaleString('zh-CN')} 字`
    : '';

  return (
    <div ref={rootRef} className="ai-report-shell">
      <div className="ai-report-header">
        <span className="inline-flex min-w-0 items-center gap-1.5 font-semibold text-foreground">
          <FileText className="size-3.5 shrink-0 text-primary-strong" aria-hidden="true" />
          <span className="truncate">{streaming ? '正在生成报告…' : (parsed.reportTitle || '解读报告')}</span>
        </span>
        {statText ? (
          <span className="shrink-0 text-[11.5px] tabular-nums text-muted-foreground">{statText}</span>
        ) : null}
      </div>

      {tocSections.length >= 2 ? (
        <nav className="ai-report-toc no-scrollbar" aria-label="报告目录">
          {tocSections.map((section) => {
            const active = resolvedActive === section.index;
            return (
              <button
                key={section.index}
                type="button"
                title={section.title}
                aria-current={active ? 'location' : undefined}
                onClick={() => jumpToSection(section.index)}
                className={cn(
                  'ai-report-toc-pill max-w-40 shrink-0 cursor-pointer truncate rounded-full border px-2.5 py-1 text-[11.5px] leading-none transition-colors',
                  active
                    ? 'border-border-contrast bg-accent font-semibold text-primary-strong'
                    : 'border-border/70 bg-muted/70 text-content-secondary hover:border-border-contrast hover:text-foreground',
                )}
              >
                <span className="mr-1 opacity-65 tabular-nums">{section.number}</span>
                <span>{section.title}</span>
              </button>
            );
          })}
        </nav>
      ) : null}

      {parsed.summary ? (
        <section className="ai-report-summary" aria-label="核心结论">
          <div className="ai-report-summary-label">核心结论</div>
          <AgentMarkdown
            content={parsed.summary}
            streaming={streaming && parsed.sections.length === 0 && !parsed.fallbackBody}
            className={cn('ai-report-body ai-report-summary-body', className)}
          />
        </section>
      ) : null}

      {parsed.sections.length > 0 ? (
        <div className="ai-report-sections">
          {parsed.sections.map((section, idx) => {
            const isCollapsed = Boolean(collapsed[section.index]);
            const isLast = idx === parsed.sections.length - 1;
            return (
              <section
                key={section.index}
                data-report-section={section.index}
                className={cn(
                  'ai-report-section-card',
                  section.isLead && 'is-lead',
                  isCollapsed && 'is-collapsed',
                )}
              >
                <button
                  type="button"
                  className="ai-report-section-head"
                  aria-expanded={!isCollapsed}
                  onClick={() => toggleSection(section.index)}
                >
                  <span className="ai-report-section-num">{section.number}</span>
                  <span className="ai-report-section-title">{section.title}</span>
                  <ChevronDown
                    className={cn(
                      'size-4 shrink-0 text-muted-foreground transition-transform duration-150',
                      isCollapsed && '-rotate-90',
                    )}
                    aria-hidden="true"
                  />
                </button>
                {!isCollapsed ? (
                  section.body ? (
                    <div className="ai-report-section-body">
                      <AgentMarkdown
                        content={section.body}
                        streaming={streaming && isLast}
                        className={cn('ai-report-body', className)}
                      />
                    </div>
                  ) : streaming && isLast ? (
                    <div className="ai-report-section-body text-xs text-muted-foreground">正在整理…</div>
                  ) : null
                ) : null}
              </section>
            );
          })}
        </div>
      ) : parsed.fallbackBody ? (
        <section className="ai-report-section-card">
          <div className="ai-report-section-body">
            <AgentMarkdown
              content={parsed.fallbackBody}
              streaming={streaming}
              className={cn('ai-report-body', className)}
            />
          </div>
        </section>
      ) : null}
    </div>
  );
}
