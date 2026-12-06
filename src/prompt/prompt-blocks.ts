export interface PromptBlock {
  header: string;
  lines: string[];
  body: string;
}

export interface ParsePromptBlocksOptions {
  maxInlineHeaderLength?: number;
  inlineRootHeaderPattern?: RegExp;
}

/** Parse Chinese `【...】` sections (standalone or inline headings) into structured block records. */
export function parsePromptBlocks(rawText: string, options: ParsePromptBlocksOptions = {}): PromptBlock[] {
  const maxInlineHeaderLength = options.maxInlineHeaderLength ?? 18;
  const inlineRegex = new RegExp(`^(【[^】\\n]{1,${maxInlineHeaderLength}}】)(.+)$`);
  const normalized = rawText.replace(/\r\n/g, '\n').trim();
  const blocks: Array<{ header: string; lines: string[] }> = [];

  for (const line of normalized.split('\n')) {
    const trimmed = line.trim();
    const standalone = /^(【[^】\n]+】)\s*$/.exec(trimmed);
    const inlineHeading = !standalone ? inlineRegex.exec(trimmed) : null;
    if (standalone) {
      blocks.push({ header: standalone[1]!, lines: [] });
    } else if (
      inlineHeading &&
      !/^[，。；：、）】》]/.test(inlineHeading[2]!.trim()) &&
      (blocks.length === 0 ||
        blocks[blocks.length - 1]!.lines.length === 0 ||
        Boolean(options.inlineRootHeaderPattern?.test(inlineHeading[1]!)))
    ) {
      blocks.push({ header: inlineHeading[1]!, lines: [inlineHeading[2]!.trim()] });
    } else if (blocks.length === 0) {
      blocks.push({ header: '', lines: [line] });
    } else {
      blocks[blocks.length - 1]!.lines.push(line);
    }
  }

  return blocks.map((b) => ({
    header: b.header,
    lines: b.lines,
    body: b.lines.join('\n').trim(),
  }));
}

export function renderPromptBlocks(blocks: readonly Pick<PromptBlock, 'header' | 'body'>[]): string {
  return blocks
    .map(({ header, body }) => (header ? (body ? `${header}\n${body}` : header) : body))
    .filter(Boolean)
    .join('\n\n');
}
