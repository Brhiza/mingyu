import { warnDev } from '../lib/dev-log';
export { renderMarkdownContent } from './markdown-renderer';

export interface ReportSection {
  id?: string;
  title: string;
  markdown: string;
}

interface ReportSummary {
  title?: string;
  tags?: string[];
  lines?: string[];
}

export function extractReportSections(value: unknown): ReportSection[] | undefined {
  if (!value || typeof value !== 'object' || !('data' in value)) return undefined;
  const data = value.data;
  if (!data || typeof data !== 'object' || !('sections' in data) || !Array.isArray(data.sections)) return undefined;
  const sections = data.sections.filter(
    (item): item is ReportSection =>
      !!item && typeof item === 'object' && typeof item.title === 'string' && typeof item.markdown === 'string',
  );
  return sections.length ? sections : undefined;
}

function hasReportSummary(value: unknown): boolean {
  if (!value || typeof value !== 'object' || !('summary' in value) ||
      !value.summary || typeof value.summary !== 'object') return false;
  const { title, tags, lines } = value.summary as ReportSummary;
  const hasText = (text: unknown) => typeof text === 'string' && text.length > 0;
  return hasText(title) || [tags, lines].some((entries) => Array.isArray(entries) && entries.some(hasText));
}

export async function loadReportDigest(value: unknown, method: string, question: string): Promise<string[]> {
  const rawData =
    value && typeof value === 'object' && 'data' in value ? (value as { data: unknown }).data : value;
  if (!rawData || typeof rawData !== 'object') return [];
  try {
    const { buildMethodSituationDigest } = await import('../systems/situation-digest');
    return buildMethodSituationDigest(method, rawData, question);
  } catch (error) {
    warnDev('web-report', '加载局势摘要失败', error);
    return [];
  }
}

interface ReportOptions {
  digestLines?: readonly string[];
  method?: string;
  question?: string;
}

export function hasReportContent(value: unknown, options?: ReportOptions): boolean {
  return Boolean(extractReportSections(value) || hasReportSummary(value) || options?.digestLines?.length);
}
