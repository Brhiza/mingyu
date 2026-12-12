import * as React from 'react';
import { Download } from 'lucide-react';
import { APP_NAME } from '../../../brand-config';
import { downloadBlob } from '../../../lib/download-blob';
import { methodLabels, type Method } from '../../../method-meta';
import { toast } from '../../../components/ui/toast';
import { asRecord } from '../../../lib/record-coerce';
import type { ResultSessionState } from './result-session-runtime';

export interface ChartExportPayload {
  method: Method;
  title?: string;
  personName?: string;
  partnerName?: string;
  summary?: { title?: string; lines?: string[] };
  promptText?: string;
  outputLanguage?: string;
  currentTime?: string;
  data?: unknown;
  payload?: Record<string, unknown>;
}

function safeFileSegment(raw: string): string {
  return raw.trim().replace(/[\s/\\:*?"<>|]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '') || 'chart';
}

export function buildChartReportFilename(
  method: Method,
  ext: 'md' | 'json',
  personName?: string,
  partnerName?: string,
): string {
  const parts = [
    method,
    personName ? safeFileSegment(personName) : '',
    partnerName ? safeFileSegment(partnerName) : '',
    new Date().toISOString().slice(0, 10),
  ].filter(Boolean);
  return `mingyu-${parts.join('-')}.${ext}`;
}

export function buildChartReportMarkdown(input: ChartExportPayload): string {
  const methodLabel = input.title || methodLabels[input.method] || input.method;
  const now = new Date().toLocaleString('zh-CN', { hour12: false });
  const lines: string[] = [
    `# ${APP_NAME} · ${methodLabel} 排盘报告`,
    '',
    `- 体系：${methodLabel}（\`${input.method}\`）`,
    `- 导出时间：${now}`,
  ];
  if (input.currentTime) lines.push(`- 排盘基准时刻：${input.currentTime}`);
  if (input.personName) {
    lines.push(`- 档案对象：${input.personName}${input.partnerName ? ` × ${input.partnerName}` : ''}`);
  }
  if (input.outputLanguage && input.outputLanguage !== 'zh-CN') {
    lines.push(`- 输出语言：${input.outputLanguage}`);
  }
  lines.push('');

  if (input.summary?.title || input.summary?.lines?.length) {
    lines.push(`## ${input.summary.title || '盘面摘要'}`, '');
    for (const item of input.summary.lines ?? []) {
      lines.push(`- ${item}`);
    }
    lines.push('');
  }

  const body = input.promptText?.trim();
  if (body) {
    lines.push('## 结构化盘面明细', '', body, '');
  } else if (input.data !== undefined) {
    lines.push('## 原始盘面数据', '', '```json', JSON.stringify(input.data, null, 2), '```', '');
  }

  return `${lines.join('\n').trim()}\n`;
}

export function buildChartReportJson(input: ChartExportPayload): string {
  return `${JSON.stringify({
    app: APP_NAME,
    exportedAt: new Date().toISOString(),
    method: input.method,
    title: input.title || methodLabels[input.method] || input.method,
    ...(input.personName ? { personName: input.personName } : {}),
    ...(input.partnerName ? { partnerName: input.partnerName } : {}),
    ...(input.currentTime ? { currentTime: input.currentTime } : {}),
    ...(input.outputLanguage ? { outputLanguage: input.outputLanguage } : {}),
    summary: input.summary ?? null,
    promptText: input.promptText ?? '',
    input: input.payload ?? null,
    data: input.data ?? null,
  }, null, 2)}\n`;
}

export function downloadChartReport(format: 'markdown' | 'json', input: ChartExportPayload): void {
  const ext = format === 'markdown' ? 'md' : 'json';
  const content = format === 'markdown' ? buildChartReportMarkdown(input) : buildChartReportJson(input);
  const mime = format === 'markdown' ? 'text/markdown;charset=utf-8' : 'application/json;charset=utf-8';
  downloadBlob(
    new Blob([content], { type: mime }),
    buildChartReportFilename(input.method, ext, input.personName, input.partnerName),
    1200,
  );
  toast.success(format === 'markdown' ? '已导出 Markdown 排盘报告' : '已导出结构化 JSON 数据');
}

export function ResultExportMenu({
  state,
  promptText,
  title,
}: {
  state: ResultSessionState;
  promptText: string;
  title?: string;
}) {
  const [open, setOpen] = React.useState(false);
  const containerRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    if (!open) return;
    const handlePointer = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) setOpen(false);
    };
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handlePointer);
    window.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handlePointer);
      window.removeEventListener('keydown', handleKey);
    };
  }, [open]);

  const data = state.board?.result.data ?? state.latestResult?.data;
  if (!data && !promptText.trim()) return null;

  const rawSummary = asRecord(state.board?.result.summary ?? state.latestResult?.summary);
  const summary = rawSummary ? {
    ...(typeof rawSummary.title === 'string' ? { title: rawSummary.title } : {}),
    ...(Array.isArray(rawSummary.lines)
      ? { lines: rawSummary.lines.filter((line): line is string => typeof line === 'string') }
      : {}),
  } : undefined;

  const triggerExport = (format: 'markdown' | 'json') => {
    setOpen(false);
    downloadChartReport(format, {
      method: state.activeMethod,
      title,
      personName: state.currentCtx?.person?.name,
      partnerName: state.currentCtx?.partner?.name,
      summary,
      promptText,
      outputLanguage: state.selectedOutputLanguage,
      currentTime: state.latestResult?.currentTime,
      data,
      payload: state.latestPayload,
    });
  };

  return (
    <div ref={containerRef} className="relative inline-flex">
      <button
        type="button"
        className="workspace-ui-button is-secondary is-small gap-1 min-[680px]:max-lg:min-h-7.5"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="导出排盘报告"
        onClick={() => setOpen((prev) => !prev)}
      >
        <Download size={13} aria-hidden="true" />
        <span>导出</span>
      </button>
      {open ? (
        <div
          role="menu"
          className="absolute right-0 top-full z-40 mt-1 grid min-w-40 gap-0.5 rounded-lg border border-border bg-popover p-1 shadow-lg"
        >
          <button
            type="button"
            role="menuitem"
            className="flex w-full cursor-pointer items-center justify-between rounded-md px-2.5 py-1.5 text-left text-xs font-medium text-foreground hover:bg-accent"
            onClick={() => triggerExport('markdown')}
          >
            <span>Markdown 报告</span>
            <span className="text-[11px] text-muted-foreground">.md</span>
          </button>
          <button
            type="button"
            role="menuitem"
            className="flex w-full cursor-pointer items-center justify-between rounded-md px-2.5 py-1.5 text-left text-xs font-medium text-foreground hover:bg-accent"
            onClick={() => triggerExport('json')}
          >
            <span>结构化数据</span>
            <span className="text-[11px] text-muted-foreground">.json</span>
          </button>
        </div>
      ) : null}
    </div>
  );
}
