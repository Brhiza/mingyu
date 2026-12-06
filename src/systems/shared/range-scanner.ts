import { inputError } from '../../core/domain-error-base';
import type { RangeMetric } from '../../core/range-client';

export interface RangeBranch<Chart> {
  startIndex: number;
  endIndex: number;
  fingerprint: string;
  first: Chart;
  last: Chart;
  metrics: Record<string, RangeMetric>;
}

/** 校验出生范围 [startMs, endMs) 的总秒数位于 1..7200 之间。 */
export function validateRangeSpan(startMs: number, endMs: number, errorMessage: string): number {
  const totalSeconds = (endMs - startMs) / 1000;
  if (!Number.isInteger(totalSeconds) || totalSeconds < 1 || totalSeconds > 7200) {
    throw inputError(errorMessage);
  }
  return totalSeconds;
}

/** 按指纹合并连续秒分支并累加连续数值指标。 */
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

export function pushSecondBranch<Chart>(
  branches: RangeBranch<Chart>[],
  index: number,
  fingerprint: string,
  chart: Chart,
  sampleMetrics: (chart: Chart) => Record<string, RangeMetric>,
  mergeMetrics: (left: Record<string, RangeMetric>, right: Record<string, RangeMetric>) => Record<string, RangeMetric>,
) {
  const last = branches.at(-1);
  const metrics = sampleMetrics(chart);
  if (last?.fingerprint === fingerprint) {
    last.endIndex = index + 1;
    last.last = chart;
    last.metrics = mergeMetrics(last.metrics, metrics);
  } else {
    branches.push({ startIndex: index, endIndex: index + 1, fingerprint, first: chart, last: chart, metrics });
  }
}
