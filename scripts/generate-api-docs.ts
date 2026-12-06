import { resolveApiOrigin } from '../src/brand-config';
import { renderApiDocsHtml } from './api-docs/html';
import { renderApiDocsMarkdown } from './api-docs/markdown';
import { buildApiDocsModel } from './api-docs/schema-fields';

export function generateApiDocsMarkdown(baseUrl = resolveApiOrigin()): string {
  return renderApiDocsMarkdown(buildApiDocsModel(), baseUrl);
}

export function generateApiDocsHtml(baseUrl = resolveApiOrigin()): string {
  const model = buildApiDocsModel();
  const markdownContent = renderApiDocsMarkdown(model, baseUrl);
  return renderApiDocsHtml(model, markdownContent, baseUrl);
}
