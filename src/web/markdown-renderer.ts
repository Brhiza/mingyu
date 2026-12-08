const MAX_MARKDOWN_LENGTH = 64 * 1024;
const MAX_INLINE_LENGTH = 4096;
const MAX_MARKDOWN_NODES = 4000;
const MAX_MARKDOWN_DEPTH = 12;
const MAX_TABLE_COLUMNS = 40;
const MAX_TABLE_ROWS = 400;
const FALLBACK_LENGTH = 4000;

class MarkdownLimitError extends Error {}

class MarkdownBudget {
  private nodes = 0;
  checkNodes(count: number) {
    if (this.nodes + count > MAX_MARKDOWN_NODES) throw new MarkdownLimitError();
  }
  private countNode() {
    this.checkNodes(1);
    this.nodes++;
  }
  element<K extends keyof HTMLElementTagNameMap>(tag: K, ...children: Node[]): HTMLElementTagNameMap[K] {
    this.countNode();
    const node = document.createElement(tag);
    if (children.length) node.append(...children);
    return node;
  }
  text(value: string): Text {
    this.countNode();
    return document.createTextNode(value);
  }
  inline<K extends keyof HTMLElementTagNameMap>(tag: K, value: string | readonly string[], inTable = false) {
    const node = this.element(tag);
    for (const [index, line] of (typeof value === 'string' ? [value] : value).entries()) {
      if (index) node.append(this.element('br'));
      appendInlineMarkdown(node, line, this, inTable);
    }
    return node;
  }
}

function checkDepth(depth: number) {
  if (depth > MAX_MARKDOWN_DEPTH) throw new MarkdownLimitError();
}

const INLINE = /\\([\\`*_{}[\]()#+\-.!~|>])|(`[^`\n]+`)|(\[[^\]\n]+\]\([^)\n]+\))|(\*\*\*[^\n]+?\*\*\*|___[^\n]+?___)|(\*\*[^\n]+?\*\*|__[^\n]+?__)|(~~[^\n]+?~~)|(\*(?!\s)[^*\n]+?(?<!\s)\*)|((?:^|[\s(（【「『])_(?!\s)[^_\n]+?(?<!\s)_(?=$|[\s.,;:!?，。；：！？)）】」』]))/g;
const INLINE_STYLE = [
  { tag: 'strong', width: 3, nested: 'em' },
  { tag: 'strong', width: 2 },
  { tag: 'del', width: 2 },
  { tag: 'em', width: 1 },
  { tag: 'em', width: 1 },
] as const;

function appendInlineMarkdown(target: HTMLElement, line: string, budget: MarkdownBudget, inTable = false, depth = 0) {
  checkDepth(depth);
  if (line.length > MAX_INLINE_LENGTH) throw new MarkdownLimitError();
  let cursor = 0;
  for (const match of line.matchAll(INLINE)) {
    const start = match.index! + (match[8] ? match[0].indexOf('_') : 0);
    if (start > cursor) target.append(budget.text(line.slice(cursor, start)));
    cursor = match.index! + match[0].length;
    const token = line.slice(start, cursor);
    const render = (parent: HTMLElement, content: string) => appendInlineMarkdown(parent, content, budget, inTable, depth + 1);
    if (match[1]) target.append(budget.text(match[1]));
    else if (match[2]) {
      const content = token.slice(1, -1);
      const value = inTable ? content.replace(/\\\|/g, '|') : content;
      target.append(budget.element('code', budget.text(value)));
    } else if (match[3]) {
      const split = token.indexOf('](');
      const href = token.slice(split + 2, -1).trim();
      const label = token.slice(1, split);
      if (!/^(https?:\/\/|mailto:)/i.test(href)) render(target, label);
      else {
        const link = budget.element('a');
        Object.assign(link, { href, target: '_blank', rel: 'noopener noreferrer' });
        render(link, label);
        target.append(link);
      }
    } else {
      const style = INLINE_STYLE[INLINE_STYLE.findIndex((_, index) => match[index + 4])];
      const element = budget.element(style.tag);
      const inner = 'nested' in style ? budget.element(style.nested) : element;
      render(inner, token.slice(style.width, -style.width));
      if (inner !== element) element.append(inner);
      target.append(element);
    }
  }
  if (cursor < line.length) target.append(budget.text(line.slice(cursor)));
}

const FENCE_RE = /^(\s*)(`{3,}|~{3,})(.*)$/;
const HEADING_RE = /^\s*(#{1,6})(?:\s+|(?=\S)(?!\d+\b))(.+?)\s*#*\s*$/;
const HR_RE = /^\s*(?:[-*_]\s*){3,}$/;
const BLOCKQUOTE_RE = /^\s*>\s?(.*)$/;
const UNORDERED_LIST_RE = /^(\s*)[-*+•]\s+(.*)$/;
const ORDERED_LIST_RE = /^(\s*)\d+[.)]\s+(.*)$/;

function splitTableCells(row: string): string[] {
  const trimmed = row.trim();
  const cells: string[] = [];
  const offset = trimmed.startsWith('|') ? 1 : 0;
  let start = offset;
  // Consume an escape pair before looking for the next separator.
  for (const token of trimmed.slice(start).matchAll(/\\.|\|/g)) {
    if (token[0] !== '|') continue;
    const index = token.index! + offset;
    cells.push(trimmed.slice(start, index).trim());
    start = index + 1;
  }
  if (start < trimmed.length || cells.length === 0) cells.push(trimmed.slice(start).trim());
  return cells;
}

const isTableSeparator = (row: string) => row.includes('-') && splitTableCells(row).every((cell) => /^:?-{2,}:?$/.test(cell));

export function renderMarkdownContent(container: HTMLElement | DocumentFragment, markdown: string) {
  try {
    if (markdown.length > MAX_MARKDOWN_LENGTH) throw new MarkdownLimitError();
    const nodes: Node[] = [];
    renderMarkdownBlocks({ append: (node) => nodes.push(node) }, markdown, new MarkdownBudget(), 0);
    container.append(...nodes);
  } catch (error) {
    if (!(error instanceof MarkdownLimitError)) throw error;
    const preview = document.createElement('pre');
    preview.className = 'markdown-truncated';
    preview.style?.setProperty('white-space', 'pre-wrap');
    const text = markdown.slice(0, FALLBACK_LENGTH);
    preview.textContent = `内容超出 Markdown 渲染上限，以下为纯文本预览。\n\n${text}${markdown.length > text.length ? '…' : ''}`;
    container.append(preview);
  }
}

const CIRCLED_SUBHEADING_RE = /^(?:\*\*|__)?[①②③④⑤⑥⑦⑧⑨⑩]\s*[^。！？?!；;]{1,28}(?:\*\*|__)?$/;
const BOLD_INDEXED_SUBHEADING_RE = /^(?:\*\*|__)(?:[一二三四五六七八九十]+[、.．]|第[一二三四五六七八九十\d]+[部分节章点]|\d+[、.．])\s*[^。！？?!；;]{1,28}(?:\*\*|__)$/;
const CN_INDEXED_SUBHEADING_RE = /^[一二三四五六七八九十]+[、.．]\s*[^。！？?!；;：:]{2,20}$/;

function isReportSubheadingLine(trimmed: string): boolean {
  return (
    /^【[^】]{1,28}】$/.test(trimmed) ||
    CIRCLED_SUBHEADING_RE.test(trimmed) ||
    BOLD_INDEXED_SUBHEADING_RE.test(trimmed) ||
    CN_INDEXED_SUBHEADING_RE.test(trimmed)
  );
}

const blockPatterns = [FENCE_RE, HEADING_RE, HR_RE, BLOCKQUOTE_RE, UNORDERED_LIST_RE, ORDERED_LIST_RE];
const startsTable = (line: string, next?: string) => line.includes('|') && next !== undefined && isTableSeparator(next);
function isBlockStarter(line: string, next?: string): boolean {
  const trimmed = line.trim();
  return !trimmed || isReportSubheadingLine(trimmed) || blockPatterns.some((pattern) => pattern.test(line)) || startsTable(line, next);
}

type ListItem = { indent: number; ordered: boolean; lines: string[] };
function readListItem(line: string): ListItem | null {
  const unordered = line.match(UNORDERED_LIST_RE);
  const match = unordered ?? line.match(ORDERED_LIST_RE);
  return match && { indent: match[1].replace(/\t/g, '  ').length, ordered: !unordered, lines: [match[2]] };
}

function renderList(items: readonly ListItem[], cursor: { index: number }, budget: MarkdownBudget, depth: number) {
  checkDepth(depth);
  const { indent, ordered } = items[cursor.index];
  const list = budget.element(ordered ? 'ol' : 'ul');
  while (cursor.index < items.length) {
    const item = items[cursor.index];
    if (item.indent < indent || (item.indent === indent && item.ordered !== ordered)) break;
    if (item.indent > indent) (list.lastElementChild ?? list).append(renderList(items, cursor, budget, depth + 1));
    else {
      list.append(budget.inline('li', item.lines));
      cursor.index++;
    }
  }
  return list;
}

function renderMarkdownBlocks(container: { append(node: Node): void }, markdown: string, budget: MarkdownBudget, depth: number) {
  checkDepth(depth);
  const lines = markdown.replace(/\r\n?/g, '\n').split('\n');
  const headings = ['h1', 'h2', 'h3', 'h4'] as const;
  let index = 0;
  const take = (predicate: (line: string, next?: string) => boolean) => {
    const rows: string[] = [];
    while (index < lines.length && predicate(lines[index], lines[index + 1])) rows.push(lines[index++]);
    return rows;
  };
  while (index < lines.length) {
    const line = lines[index];
    const trimmed = line.trim();
    if (!trimmed) {
      index++;
      continue;
    }
    const fence = line.match(FENCE_RE);
    const heading = line.match(HEADING_RE);
    if (fence) {
      index++;
      const rows = take((row) => {
        const close = row.match(FENCE_RE);
        return !close || close[2][0] !== fence[2][0] || close[2].length < fence[2].length || Boolean(close[3].trim());
      });
      if (index < lines.length) index++;
      container.append(budget.element('pre', budget.element('code', budget.text(rows.join('\n')))));
    } else if (HR_RE.test(trimmed)) {
      container.append(budget.element('hr'));
      index++;
    } else if (heading || isReportSubheadingLine(trimmed)) {
      const node = heading ? budget.inline(headings[Math.min(heading[1].length, 4) - 1], heading[2])
        : budget.inline('p', trimmed);
      if (!heading) node.className = 'report-subheading';
      container.append(node);
      index++;
    } else if (BLOCKQUOTE_RE.test(line)) {
      const quote = budget.element('blockquote');
      const rows = take((row) => BLOCKQUOTE_RE.test(row)).map((row) => row.match(BLOCKQUOTE_RE)![1]);
      renderMarkdownBlocks(quote, rows.join('\n'), budget, depth + 1);
      container.append(quote);
    } else if (startsTable(line, lines[index + 1])) {
      const headers = splitTableCells(line);
      if (Math.max(headers.length, splitTableCells(lines[index + 1]).length) > MAX_TABLE_COLUMNS) throw new MarkdownLimitError();
      index += 2;
      const rows = take((row, next) => row.includes('|') && !isBlockStarter(row, next)).map(splitTableCells);
      if (rows.length >= MAX_TABLE_ROWS || rows.some((cells) => cells.length > MAX_TABLE_COLUMNS)) throw new MarkdownLimitError();
      // Include the empty cells added when a row is shorter than the header.
      budget.checkNodes(4 + headers.length + (rows.length ? 1 + rows.length * (1 + headers.length) : 0));
      const row = (tag: 'td' | 'th', cells: readonly string[]) =>
        budget.element('tr', ...headers.map((_, i) => budget.inline(tag, cells[i] ?? '', true)));
      const table = budget.element('table', budget.element('thead', row('th', headers)));
      if (rows.length) table.append(budget.element('tbody', ...rows.map((cells) => row('td', cells))));
      const wrap = budget.element('div', table);
      wrap.className = 'markdown-table-wrap';
      container.append(wrap);
    } else if (readListItem(line)) {
      const items: ListItem[] = [];
      take((row, next) => {
        const item = readListItem(row);
        if (item) items.push(item);
        else if (!isBlockStarter(row, next)) items.at(-1)!.lines.push(row.trim());
        else return false;
        return true;
      });
      const cursor = { index: 0 };
      while (cursor.index < items.length) container.append(renderList(items, cursor, budget, depth));
    } else {
      container.append(budget.inline('p', take((row, next) => !isBlockStarter(row, next)).map((row) => row.trimEnd())));
    }
  }
}
