import type { PromptBlock } from '../../prompt/prompt-blocks';

/**
 * Deduplicate repeated `【...】` block headings across range branches by prefixing
 * subsequent occurrences with `分支 N · `.
 */
export function dedupeRangeBlockHeader(
  block: Pick<PromptBlock, 'header' | 'body'>,
  seenHeaders: Set<string>,
  branchIndex: number,
): Pick<PromptBlock, 'header' | 'body'> {
  if (!block.header) return block;
  if (!seenHeaders.has(block.header)) {
    seenHeaders.add(block.header);
    return block;
  }
  const title = block.header.startsWith('【') && block.header.endsWith('】')
    ? block.header.slice(1, -1)
    : block.header;
  return { header: `【分支 ${branchIndex + 1} · ${title}】`, body: block.body };
}
